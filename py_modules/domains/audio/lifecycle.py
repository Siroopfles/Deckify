"""Audio engine (librespot & Official Spotify Client) process lifecycle and monitoring."""

import asyncio
import contextlib
import glob
import os
import socket
import subprocess
import time

from py_modules.core import resilience
from py_modules.core.config import (
    CACHE_DIR,
    LIBRESPOT_BIN,
    LIBRESPOT_PID_FILE,
    ONEVENT_EMITTER_SCRIPT,
    ONEVENT_SOCK_FILE,
    SPOTIFY_CDP_PORT,
    SPOTIFY_CLIENT_CONFIG_DIR,
    SPOTIFY_FLATPAK_ID,
    VALID_LIBRESPOT_QUALITIES,
)
from py_modules.core.decky_shim import DECK_UID, PULSE_SERVER, decky
from py_modules.core.process import _build_deck_command, _exec
from py_modules.core.supervisor import register_supervised_process, unregister_supervised_process
from py_modules.domains.audio import spotify_client_lifecycle as _spotify_client_lifecycle
from py_modules.domains.audio.engine import _cdp_evaluate, _update_spotify_prefs_content
from py_modules.integrations.cdp import client as _cdp_client


def _m(name: str, default, plugin_or_ctx=None):
    from py_modules.core.app_context import resolve_dep

    return resolve_dep(name, default, plugin_or_ctx)


_KWIN_BIN = _spotify_client_lifecycle._KWIN_BIN
_FLATPAK_BIN = _spotify_client_lifecycle._FLATPAK_BIN


def _is_verified_librespot_pid(pid, proc_root: str = "/proc") -> bool:
    """DOM-01: True only for pid > 1 whose /proc cmdline is Deckify librespot.

    Accepts the direct binary (argv[0] is LIBRESPOT_BIN or named librespot)
    and the runuser/env privilege-drop wrapper from _build_deck_command
    (argv[0] is runuser/env and LIBRESPOT_BIN appears as an exact argv
    element). Anything else -- PID reuse by an unrelated process -- is
    refused, so stale cleanup can never signal init, a process group
    (pid <= 0), or a foreign process.
    """
    if isinstance(pid, bool) or not isinstance(pid, int) or pid <= 1:
        return False
    try:
        with open(os.path.join(proc_root, str(pid), "cmdline"), "rb") as f:
            raw = f.read(8192)
    except OSError:
        return False
    argv = [a.decode("utf-8", errors="replace") for a in raw.split(b"\x00") if a]
    if not argv:
        return False
    bin_path = str(_m("LIBRESPOT_BIN", LIBRESPOT_BIN))
    argv0_base = os.path.basename(argv[0])
    if argv[0] == bin_path or argv0_base == "librespot":
        return True
    return argv0_base in ("runuser", "env") and bin_path in argv[1:]


def _prepare_private_deck_dir(path: str) -> str:
    """Create/force a 0o700 directory owned by deck (UID 1000) when root (D-06).

    Refuses symlinks so a planted link cannot redirect the onevent socket
    or librespot cache into a system directory.
    """
    if os.path.islink(path):
        raise RuntimeError(f"Refusing symlinked private directory: {path}")
    os.makedirs(path, mode=0o700, exist_ok=True)
    if os.path.islink(path) or not os.path.isdir(path):
        raise RuntimeError(f"Private directory is not a real directory: {path}")
    os.chmod(path, 0o700)
    if hasattr(os, "geteuid") and os.geteuid() == 0 and hasattr(os, "chown"):  # pragma: no cover -- root
        os.chown(path, DECK_UID, DECK_UID)
    return path


def _prepare_onevent_socket_dir(sock_file: str | None = None) -> str:
    """0o700 deck-owned --onevent socket dir; socket itself deck-owned 0o600."""
    sock = sock_file or _m("ONEVENT_SOCK_FILE", ONEVENT_SOCK_FILE)
    parent = os.path.dirname(sock)
    if not parent:
        raise RuntimeError("Onevent socket path has no parent directory")
    _prepare_private_deck_dir(parent)
    if os.path.exists(sock) and not os.path.islink(sock):
        # Listener (root) binds 0o600 root-owned; the deck emitter needs
        # write access to connect, so hand the socket file to deck.
        with contextlib.suppress(OSError):
            os.chmod(sock, 0o600)
            if hasattr(os, "geteuid") and os.geteuid() == 0 and hasattr(os, "chown"):  # pragma: no cover -- root
                os.chown(sock, DECK_UID, DECK_UID)
    return parent


def _prepare_librespot_cache_dir(cache_dir: str | None = None) -> str:
    """0o700 deck-owned librespot system-cache (holds Spotify credentials).

    Existing root-created cache entries are handed to deck (no symlink
    following) so the UID-1000 librespot can still read its credentials
    after the D-06 drop instead of forcing a re-login.
    """
    cache = cache_dir or _m("CACHE_DIR", CACHE_DIR)
    _prepare_private_deck_dir(cache)
    if hasattr(os, "geteuid") and os.geteuid() == 0 and hasattr(os, "chown"):  # pragma: no cover -- root
        for dirpath, dirnames, filenames in os.walk(cache):
            dirnames[:] = [d for d in dirnames if not os.path.islink(os.path.join(dirpath, d))]
            for name in dirnames + filenames:
                entry = os.path.join(dirpath, name)
                if os.path.islink(entry):
                    continue
                with contextlib.suppress(OSError):
                    os.chown(entry, DECK_UID, DECK_UID)
    return cache



def _write_spotify_client_prefs(self) -> None:
    """Write audio quality and playback settings to the Official Spotify Client prefs files."""
    return _spotify_client_lifecycle._write_spotify_client_prefs(
        self,
        m_fn=_m,
        os_mod=os,
        decky_mod=decky,
        config_dir=SPOTIFY_CLIENT_CONFIG_DIR,
        update_prefs_fn=_update_spotify_prefs_content,
    )


async def _sync_spotify_client_quality_cdp(self, quality: str) -> None:
    """Apply streaming quality live inside the running Official Spotify Client via SettingsAPI."""
    return await _spotify_client_lifecycle._sync_spotify_client_quality_cdp(
        self,
        quality,
        m_fn=_m,
        decky_mod=decky,
        exec_fn=_exec,
        cdp_eval_fn=_cdp_evaluate,
        cdp_port=SPOTIFY_CDP_PORT,
    )


async def _sync_spotify_client_crossfade_cdp(self, crossfade_seconds: int) -> None:
    """Apply crossfade duration live inside the running Official Spotify Client via SettingsAPI."""
    return await _spotify_client_lifecycle._sync_spotify_client_crossfade_cdp(
        self,
        crossfade_seconds,
        m_fn=_m,
        decky_mod=decky,
        exec_fn=_exec,
        cdp_eval_fn=_cdp_evaluate,
        cdp_port=SPOTIFY_CDP_PORT,
    )


async def start_spotify_client(self) -> dict:
    """Start the Official Spotify Linux Client headless in the background (stopping librespot first)."""
    return await _spotify_client_lifecycle.start_spotify_client(
        self,
        m_fn=_m,
        decky_mod=decky,
        asyncio_mod=asyncio,
        subprocess_mod=subprocess,
        glob_mod=glob,
        build_cmd_fn=_build_deck_command,
        exec_fn=_exec,
        cdp_client_mod=_cdp_client,
        flatpak_id=SPOTIFY_FLATPAK_ID,
        cdp_port=SPOTIFY_CDP_PORT,
    )


async def stop_spotify_client(self) -> dict:
    return await _spotify_client_lifecycle.stop_spotify_client(self, decky_mod=decky)


async def start_librespot(self) -> dict:
    if self._settings.get("audio_backend") == "spotify_client":
        return await self.start_spotify_client()

    # Ensure Official Spotify Client is cleanly stopped before starting librespot
    await self._kill_spotify_client()
    await self._configure_pipewire_clock(False)

    if self._process and self._process.poll() is None:
        return {"ok": True, "message": "already running", "audio_backend": "librespot"}

    self._kill_stale_librespot()

    librespot_bin = str(_m("LIBRESPOT_BIN", LIBRESPOT_BIN))
    if not os.path.isabs(librespot_bin) or not _m("os", os).path.isfile(librespot_bin):
        msg = f"librespot binary not found at {librespot_bin}"
        decky.logger.error(msg)
        await decky.emit("librespot_status", {"running": False, "error": msg})
        return {"ok": False, "error": msg}

    try:
        _prepare_librespot_cache_dir()
        _prepare_onevent_socket_dir()
    except Exception as e:
        msg = f"Failed to prepare private librespot directories: {e}"
        decky.logger.error(msg)
        await decky.emit("librespot_status", {"running": False, "error": msg})
        return {"ok": False, "error": msg}

    settings = self._settings
    bitrate_str = str(settings.get("audio_quality", settings.get("bitrate", 320)))
    if bitrate_str not in VALID_LIBRESPOT_QUALITIES:
        bitrate_str = "320"
    cmd = [
        librespot_bin,
        "--name",
        settings.get("device_name") or _m("socket", socket).gethostname(),
        "--device-type",
        "computer",
        "--bitrate",
        bitrate_str,
        "--backend",
        "pulseaudio",
        "--system-cache",
        _m("CACHE_DIR", CACHE_DIR),
    ]
    if settings.get("normalisation", True):
        gain_type = str(settings.get("normalisation_gain_type", "track")).lower()
        if gain_type not in ("track", "album", "auto"):
            gain_type = "track"
        cmd.extend(
            [
                "--enable-volume-normalisation",
                "--normalisation-method",
                "dynamic",
                "--normalisation-gain-type",
                gain_type,
                "--normalisation-pregain",
                str(float(settings.get("normalisation_pregain", 0.0))),
            ]
        )
    if not settings.get("gapless", True):
        cmd.append("--disable-gapless")
    if "autoplay" in settings:
        cmd.extend(["--autoplay", "on" if settings.get("autoplay") else "off"])

    try:
        emitter_path = resilience.write_onevent_emitter(ONEVENT_EMITTER_SCRIPT)
        cmd.extend(["--onevent", emitter_path])
    except Exception as e:
        decky.logger.warning("Failed to write --onevent emitter script: %s", e)

    # D-06: always drop to deck (UID 1000) via runuser with sanitized env
    # (LD_LIBRARY_PATH etc. stripped by _build_deck_command). Fail closed:
    # if privilege-drop preparation fails as root, never spawn as root.
    try:
        deck_cmd, env = _m("_build_deck_command", _build_deck_command)(
            cmd,
            extra_env={
                "PULSE_SERVER": PULSE_SERVER,
                "DECKIFY_EVENT_SOCK": _m("ONEVENT_SOCK_FILE", ONEVENT_SOCK_FILE),
            },
        )
    except Exception as e:
        msg = f"Refusing to start librespot without UID-1000 privilege drop: {e}"
        decky.logger.error(msg)
        await decky.emit("librespot_status", {"running": False, "error": msg})
        return {"ok": False, "error": msg}
    env.pop("LD_LIBRARY_PATH", None)

    decky.logger.info("Starting librespot: %s", " ".join(deck_cmd))
    try:
        self._process = _m("subprocess", subprocess).Popen(
            deck_cmd,
            env=env,
            shell=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        register_supervised_process(self, self._process)
    except Exception as e:
        msg = f"Failed to start librespot: {e}"
        decky.logger.error(msg)
        await decky.emit("librespot_status", {"running": False, "error": msg})
        return {"ok": False, "error": msg}

    self._last_event = None
    self._pa_volume_boosted = False
    self._stopping = False
    self._write_pid(self._process.pid)
    self._start_monitor()
    eq_mgr = getattr(self, "_equalizer_manager", None)
    if eq_mgr is not None and (
        self._settings.get("eq_preset", "flat") != "flat" or getattr(eq_mgr, "has_ephemeral_override", False) is True
    ):
        await eq_mgr.on_librespot_started()
    await decky.emit("librespot_status", {"running": True, "error": None, "audio_backend": "librespot"})
    decky.logger.info("librespot started, pid=%d", self._process.pid)
    return {"ok": True, "pid": self._process.pid, "audio_backend": "librespot"}


async def stop_librespot(self) -> dict:
    self._stopping = True
    try:
        if getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.stop(reason="closed")
        await self._stop_monitor()
        await self._kill_librespot()
        await self._kill_spotify_client()
        self._last_event = None
        await decky.emit("librespot_status", {"running": False, "error": None})
        return {"ok": True}
    finally:
        self._stopping = False


async def _wait_proc_nonblocking(proc, timeout: float) -> None:
    """Wait for a subprocess off the asyncio event loop."""
    loop = asyncio.get_running_loop()
    await asyncio.wait_for(
        loop.run_in_executor(None, lambda p=proc, t=timeout: p.wait(timeout=t)),
        timeout=timeout + 1.0,
    )


def _kill_stale_kwin_spotify():
    """Terminate orphaned virtual kwin_wayland instances for Deckify's wayland-spotify socket."""
    return _spotify_client_lifecycle._kill_stale_kwin_spotify(
        m_fn=_m,
        os_mod=os,
        decky_mod=decky,
        time_mod=time,
    )


async def _kill_spotify_client(self):
    """Cleanly terminate the Official Spotify Client Flatpak and its virtual KWin display."""
    return await _spotify_client_lifecycle._kill_spotify_client(
        self,
        m_fn=_m,
        decky_mod=decky,
        subprocess_mod=subprocess,
        build_cmd_fn=_build_deck_command,
        exec_fn=_exec,
        wait_proc=_wait_proc_nonblocking,
        kill_stale_fn=_kill_stale_kwin_spotify,
        flatpak_id=SPOTIFY_FLATPAK_ID,
    )


async def _kill_librespot(self):
    proc = self._process
    if proc is None:
        return
    self._process = None
    unregister_supervised_process(self, proc)

    if proc.poll() is not None:
        self._clear_pid()
        return

    decky.logger.info("Stopping librespot pid=%d", proc.pid)
    try:
        proc.terminate()
    except ProcessLookupError:
        self._clear_pid()
        return

    try:
        await _wait_proc_nonblocking(proc, 5)
    except (subprocess.TimeoutExpired, TimeoutError):
        decky.logger.warning("librespot did not exit, sending SIGKILL")
        with contextlib.suppress(ProcessLookupError):
            proc.kill()
        with contextlib.suppress(subprocess.TimeoutExpired, TimeoutError, ProcessLookupError, OSError):
            await _wait_proc_nonblocking(proc, 3)
    self._clear_pid()


def _kill_stale_librespot(self):
    """Kill orphan librespot left by a previous plugin instance via PID file.

    DOM-01: refuse PID <= 1 / negative (never signal init or a process
    group) and verify /proc/<pid>/cmdline is Deckify's librespot (or its
    runuser wrapper) before any signal, so a reused PID is never killed.
    Only the verified PID is signalled -- never killpg.
    """
    try:
        with open(_m("LIBRESPOT_PID_FILE", LIBRESPOT_PID_FILE)) as f:
            old_pid = int(f.read().strip())
    except (FileNotFoundError, ValueError):
        return
    if isinstance(old_pid, bool) or old_pid <= 1:
        decky.logger.warning("Refusing stale-librespot kill for invalid pid=%r", old_pid)
        self._clear_pid()
        return
    if not _is_verified_librespot_pid(old_pid):
        decky.logger.warning(
            "Refusing stale-librespot kill pid=%d: cmdline is not Deckify librespot", old_pid
        )
        self._clear_pid()
        return
    decky.logger.info("Killing stale librespot pid=%d", old_pid)
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.kill(old_pid, 15)  # SIGTERM
    self._clear_pid()


@staticmethod
def _write_pid(pid: int):
    if isinstance(pid, bool) or not isinstance(pid, int) or pid <= 1:
        return
    pid_file = _m("LIBRESPOT_PID_FILE", LIBRESPOT_PID_FILE)
    os.makedirs(os.path.dirname(pid_file), exist_ok=True)
    fd = os.open(pid_file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0), 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(str(pid))
    with contextlib.suppress(OSError):
        os.chmod(pid_file, 0o600)


@staticmethod
def _clear_pid():
    with contextlib.suppress(FileNotFoundError):
        os.remove(_m("LIBRESPOT_PID_FILE", LIBRESPOT_PID_FILE))


async def _monitor_process(self):
    """Monitor active audio engine health and detect system sleep/wake."""
    self._stable_start = time.monotonic()
    last_tick = time.monotonic()
    MAX_CRASHES = 5
    CRASH_WINDOW = 600  # 10 minutes
    STABLE_THRESHOLD = 60  # seconds before resetting crash counter
    SUSPEND_THRESHOLD = 30  # a 3s tick taking >30s means system was suspended

    try:
        while True:
            now = time.monotonic()
            elapsed = now - last_tick
            last_tick = now

            backend = self._settings.get("audio_backend", "librespot")
            active_proc = self._spotify_client_process if backend == "spotify_client" else self._process

            if elapsed > SUSPEND_THRESHOLD and active_proc and active_proc.poll() is None:
                decky.logger.info(
                    "System wake detected (gap=%.0fs), restarting %s",
                    elapsed,
                    backend,
                )
                if not getattr(self, "_bookmark_manager", None):
                    self._bookmark_manager = self._create_bookmark_manager()
                await self._bookmark_manager.handle_wake_recovery(source="watchdog")
                self._crash_timestamps.clear()
                self._stable_start = time.monotonic()
                last_tick = time.monotonic()
                continue

            if active_proc and active_proc.poll() is not None:
                if getattr(self, "_stopping", False):
                    break
                current_backend = self._settings.get("audio_backend", "librespot")
                current_proc = self._spotify_client_process if current_backend == "spotify_client" else self._process
                if current_backend != backend or current_proc is not active_proc:
                    continue
                rc = active_proc.returncode
                if backend == "spotify_client":
                    self._spotify_client_process = None
                else:
                    self._process = None
                msg = f"{backend} exited unexpectedly (code {rc})"
                decky.logger.error(msg)

                now = time.monotonic()
                if now - self._stable_start >= STABLE_THRESHOLD:
                    self._crash_timestamps.clear()
                self._crash_timestamps = [t for t in self._crash_timestamps if now - t < CRASH_WINDOW]
                if len(self._crash_timestamps) < MAX_CRASHES:
                    self._crash_timestamps.append(now)
                    attempt = len(self._crash_timestamps)
                    delay = min(2**attempt, 30)
                    decky.logger.info(
                        "Auto-restart attempt %d/%d in %ds",
                        attempt,
                        MAX_CRASHES,
                        delay,
                    )
                    await decky.emit(
                        "librespot_status",
                        {
                            "running": False,
                            "error": f"Crashed (code {rc}), restarting in {delay}s...",
                            "auto_restarting": True,
                        },
                    )
                    await _m("asyncio", asyncio).sleep(delay)
                    result = (
                        await self.start_spotify_client()
                        if backend == "spotify_client"
                        else await self.start_librespot()
                    )
                    if result.get("ok"):
                        self._stable_start = time.monotonic()
                        continue
                    else:
                        await decky.emit(
                            "librespot_status",
                            {
                                "running": False,
                                "error": f"Auto-restart failed: {result.get('error', 'unknown')}",
                            },
                        )
                        break
                else:
                    decky.logger.error("Max auto-restart attempts reached")
                    await decky.emit(
                        "librespot_status",
                        {
                            "running": False,
                            "error": f"Crashed (code {rc}). Auto-restart limit reached — restart manually.",
                        },
                    )
                    break

            if backend == "librespot" and not self._pa_volume_boosted:
                await self._boost_pa_volume()
            elif backend == "spotify_client" and not self._settings.get("spotify_folder_tree"):
                await self._sync_native_spotify_folders()
                await self._sync_spotify_client_quality_cdp(str(self._settings.get("audio_quality", "320")))

            await self._refresh_audio_stream_info()
            await _m("asyncio", asyncio).sleep(3)
    except asyncio.CancelledError:
        pass
