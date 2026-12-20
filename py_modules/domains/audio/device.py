import asyncio
import inspect
import os
import socket
import ssl
import subprocess

try:
    import decky
except ImportError:
    from py_modules.core.decky_shim import decky
import contextlib

from py_modules.core.config import SSL_CERT, SSL_KEY
from py_modules.core.process import spawn_deck_subprocess_env
from py_modules.core.supervisor import spawn_supervised


def resolve_device_hostname() -> str:
    try:
        name = socket.gethostname()
        return name if name else "Steam Deck"
    except Exception:
        return "Steam Deck"


def _get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
        finally:
            s.close()
    except Exception:
        return "127.0.0.1"


def _get_mdns_host() -> str:
    try:
        return f"{socket.gethostname()}.local"
    except Exception:
        return _get_lan_ip()


_OPENSSL_BIN = "/usr/bin/openssl"
_SYSTEMCTL_BIN = "/usr/bin/systemctl"
_BUSCTL_CANDIDATES = ("/usr/bin/busctl", "/bin/busctl")


def _enforce_ssl_key_permissions() -> None:
    """DOM-10: SSL private key is always 0o600 (never group/world readable)."""
    if os.path.isfile(SSL_KEY) and not os.path.islink(SSL_KEY):
        os.chmod(SSL_KEY, 0o600)


def _ensure_ssl_cert() -> tuple[ssl.SSLContext, None] | tuple[None, str]:
    if os.path.islink(SSL_CERT) or os.path.islink(SSL_KEY):
        msg = "Refusing symlinked SSL cert/key path"
        decky.logger.error(msg)
        return None, msg
    if not os.path.isfile(SSL_CERT) or not os.path.isfile(SSL_KEY):
        decky.logger.info("SSL cert not found at %s, generating...", SSL_CERT)
        mdns_host = _get_mdns_host()
        os.makedirs(os.path.dirname(SSL_CERT), exist_ok=True)
        try:
            result = subprocess.run(  # nosec B603 B607 - fixed openssl x509 argv with sanitized env
                [
                    _OPENSSL_BIN, "req", "-x509", "-newkey", "rsa:2048",
                    "-keyout", SSL_KEY, "-out", SSL_CERT,
                    "-days", "3650", "-nodes",
                    "-subj", f"/CN={mdns_host}",
                    "-config", "/dev/null",
                ],
                capture_output=True,
                text=True,
                env=spawn_deck_subprocess_env(),
                shell=False,
                timeout=30,
                check=False,
            )
            if result.returncode != 0:
                msg = f"openssl failed (code {result.returncode}): {result.stderr.strip()}"
                decky.logger.error(msg)
                return None, msg
        except Exception as e:
            msg = f"Failed to run openssl: {e}"
            decky.logger.error(msg)
            return None, msg
    else:
        decky.logger.info("SSL cert found at %s", SSL_CERT)
    try:
        _enforce_ssl_key_permissions()
    except OSError as e:
        msg = f"Failed to enforce SSL key permissions: {e}"
        decky.logger.error(msg)
        return None, msg
    try:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(SSL_CERT, SSL_KEY)
        return ctx, None
    except Exception as e:
        msg = f"Failed to load SSL cert: {e}"
        decky.logger.error(msg)
        return None, msg


def shutdown_system_sync() -> None:
    """Power off the Steam Deck cleanly."""
    env = spawn_deck_subprocess_env()
    subprocess.Popen([_SYSTEMCTL_BIN, "poweroff"], shell=False, env=env)  # nosec B603 - intentional root systemctl poweroff, absolute path, fixed argv, stripped env


class SuspendResumeMonitor:
    """Monitors systemd-logind via busctl for SteamOS suspend and resume events."""

    def __init__(self, on_sleep=None, on_resume=None):
        self.on_sleep = on_sleep
        self.on_resume = on_resume
        self._task: asyncio.Task | None = None
        self._proc: asyncio.subprocess.Process | None = None
        self._running = False

    def start(self):
        if self._running:
            return
        self._running = True
        self._task = spawn_supervised(self, "device_monitor", self._monitor_loop)

    async def stop(self):
        self._running = False
        if self._proc:
            try:
                self._proc.terminate()
                await self._proc.wait()
            except Exception as _exc:
                decky.logger.debug(f'[device:112] suppressed error: {_exc}')
            self._proc = None
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    async def _monitor_loop(self):
        """Run busctl monitor loop on system bus for org.freedesktop.login1 PrepareForSleep."""
        busctl_bin = next(
            (c for c in _BUSCTL_CANDIDATES if os.path.isfile(c) and os.access(c, os.X_OK)),
            None,
        )
        if busctl_bin is None:
            decky.logger.debug("busctl not present on host; suspend monitor inactive")
            return

        while self._running:
            try:
                self._proc = await asyncio.create_subprocess_exec(
                    busctl_bin, "--system", "monitor", "org.freedesktop.login1",
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                    env=spawn_deck_subprocess_env(),
                )
                if not self._proc.stdout:
                    break

                while self._running:
                    line = await self._proc.stdout.readline()
                    if not line:
                        break
                    text = line.decode("utf-8", errors="ignore")
                    if "Member=PrepareForSleep" in text or "PrepareForSleep" in text:
                        if "true" in text.lower():
                            decky.logger.info("Steam Deck entering suspend (PrepareForSleep=true)")
                            if self.on_sleep:
                                try:
                                    if inspect.iscoroutinefunction(self.on_sleep):
                                        await self.on_sleep()
                                    else:
                                        self.on_sleep()
                                except Exception as err:
                                    decky.logger.warning("Suspend callback error: %s", err)
                        elif "false" in text.lower():
                            decky.logger.info("Steam Deck woke from suspend (PrepareForSleep=false) - recovering")
                            if self.on_resume:
                                try:
                                    await asyncio.sleep(1.5)
                                    if inspect.iscoroutinefunction(self.on_resume):
                                        await self.on_resume()
                                    else:
                                        self.on_resume()
                                except Exception as err:
                                    decky.logger.warning("Resume recovery callback error: %s", err)
            except asyncio.CancelledError:
                break
            except Exception as e:
                decky.logger.debug("Suspend monitor encountered error: %s, retrying in 10s", e)
                await asyncio.sleep(10)
