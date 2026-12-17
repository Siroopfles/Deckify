"""UID 1000 deck Spotify Flatpak detection, command building, and progress parsing (ECO-06).

Pure Python stdlib only. All subprocess commands are constructed via
``_build_deck_command()`` so they execute in UID 1000 ``deck`` user space with
``LD_LIBRARY_PATH`` stripped, never using ``sudo`` or ``shell=True``.
"""

from __future__ import annotations

import asyncio
import os
import re
import signal
import subprocess
import time
from collections.abc import Callable
from typing import Any

from py_modules.core.config import SPOTIFY_FLATPAK_ID
from py_modules.core.decky_shim import decky
from py_modules.core.process import _build_deck_command
from py_modules.core.supervisor import spawn_supervised

FLATHUB_REMOTE_NAME = "flathub"
FLATHUB_REMOTE_URL = "https://dl.flathub.org/repo/flathub.flatpakrepo"
DEFAULT_CMD_TIMEOUT_SEC = 5
FLATPAK_PROGRESS_EVENT = "flatpak_install_progress"
MAX_ERROR_LEN = 240
FLATPAK_BIN = "/usr/bin/flatpak"

_PERCENT_RE = re.compile(r"(\d{1,3})\s*%")
_SPEED_RE = re.compile(r"([\d.]+\s*(?:B|kB|KB|MB|GB)/s)")
_STEP_RE = re.compile(
    r"\b(Looking for matches|Installing|Updating|Downloading)\b",
    re.IGNORECASE,
)
_STEP_CANONICAL = {
    "looking for matches": "Looking for matches",
    "installing": "Installing",
    "updating": "Updating",
    "downloading": "Downloading",
}
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")

RunCmdFn = Callable[..., Any]
EmitFn = Callable[[str, dict[str, Any]], Any]
SubprocessExecFn = Callable[..., Any]


def _default_run_cmd(argv: list[str], *, env: dict[str, str], timeout: int) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        argv,
        env=env,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
        shell=False,
    )


def build_flatpak_install_cmd() -> tuple[list[str], dict[str, str]]:
    """Build UID 1000 user-scope command to install ``com.spotify.Client`` from Flathub."""
    return _build_deck_command(
        [FLATPAK_BIN, "install", "--user", "-y", FLATHUB_REMOTE_NAME, SPOTIFY_FLATPAK_ID]
    )


def build_flathub_remote_add_cmd() -> tuple[list[str], dict[str, str]]:
    """Build UID 1000 user-scope command to register the official Flathub remote."""
    return _build_deck_command(
        [
            FLATPAK_BIN,
            "remote-add",
            "--user",
            "--if-not-exists",
            FLATHUB_REMOTE_NAME,
            FLATHUB_REMOTE_URL,
        ]
    )


def detect_spotify_flatpak(*, run_cmd: RunCmdFn | None = None) -> dict[str, Any]:
    """Check whether ``com.spotify.Client`` is installed in user or system Flatpak scope."""
    runner = run_cmd or _default_run_cmd
    for scope, scope_flag in (("user", "--user"), ("system", "--system")):
        argv, env = _build_deck_command([FLATPAK_BIN, "info", scope_flag, SPOTIFY_FLATPAK_ID])
        try:
            res = runner(argv, env=env, timeout=DEFAULT_CMD_TIMEOUT_SEC)
        except (FileNotFoundError, OSError):
            return {
                "installed": False,
                "scope": "none",
                "app_id": SPOTIFY_FLATPAK_ID,
                "flatpak_available": False,
            }
        except subprocess.TimeoutExpired:
            return {
                "installed": False,
                "scope": "none",
                "app_id": SPOTIFY_FLATPAK_ID,
                "flatpak_available": True,
            }
        if getattr(res, "returncode", 1) == 0:
            return {
                "installed": True,
                "scope": scope,
                "app_id": SPOTIFY_FLATPAK_ID,
                "flatpak_available": True,
            }
    return {
        "installed": False,
        "scope": "none",
        "app_id": SPOTIFY_FLATPAK_ID,
        "flatpak_available": True,
    }


def check_flathub_remote(*, run_cmd: RunCmdFn | None = None) -> bool:
    """Return True if the user-scope ``flathub`` Flatpak remote is configured."""
    runner = run_cmd or _default_run_cmd
    argv, env = _build_deck_command([FLATPAK_BIN, "remotes", "--user", "--columns=name"])
    try:
        res = runner(argv, env=env, timeout=DEFAULT_CMD_TIMEOUT_SEC)
    except (FileNotFoundError, OSError, subprocess.TimeoutExpired):
        return False
    if getattr(res, "returncode", 1) != 0:
        return False
    stdout = getattr(res, "stdout", "") or ""
    for line in str(stdout).splitlines():
        if line.strip().lower() == FLATHUB_REMOTE_NAME:
            return True
    return False


def parse_flatpak_progress_line(line: str) -> dict[str, Any] | None:
    """Parse a Flatpak stdout/stderr line into ``{step, percent, speed}`` or ``None``."""
    if not isinstance(line, str) or not line.strip():
        return None

    segments = [seg.strip() for seg in line.split("\r") if seg.strip()]
    for segment in reversed(segments):
        step_match = _STEP_RE.search(segment)
        percent_match = _PERCENT_RE.search(segment)
        speed_match = _SPEED_RE.search(segment)

        if step_match is None and percent_match is None and speed_match is None:
            continue

        step: str | None = None
        if step_match is not None:
            step = _STEP_CANONICAL.get(step_match.group(1).lower(), step_match.group(1))

        percent: int | None = None
        if percent_match is not None:
            raw_pct = int(percent_match.group(1))
            percent = max(0, min(100, raw_pct))

        speed: str | None = speed_match.group(1).strip() if speed_match is not None else None

        return {
            "step": step,
            "percent": percent,
            "speed": speed,
        }

    return None


def _sanitize_error(text: str, max_len: int = MAX_ERROR_LEN) -> str:
    """Collapse control characters/whitespace and truncate error text safely."""
    cleaned = _CONTROL_CHARS_RE.sub(" ", text or "")
    cleaned = " ".join(cleaned.split())
    if len(cleaned) > max_len:
        return cleaned[: max_len - 3].rstrip() + "..."
    return cleaned


class FlatpakInstallerService:
    """Single-flight, cancelable async Spotify Flatpak installer service."""

    def __init__(
        self,
        *,
        emit_fn: EmitFn | None = None,
        subprocess_exec: SubprocessExecFn | None = None,
        run_cmd: RunCmdFn | None = None,
        min_emit_interval_sec: float = 0.25,
        cancel_timeout_sec: float = 3.0,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self._emit_fn: EmitFn = emit_fn or decky.emit
        self._subprocess_exec: SubprocessExecFn = subprocess_exec or asyncio.create_subprocess_exec
        self._run_cmd: RunCmdFn | None = run_cmd
        self._min_emit_interval_sec = max(0.0, float(min_emit_interval_sec))
        self._cancel_timeout_sec = max(0.0, float(cancel_timeout_sec))
        self._clock: Callable[[], float] = clock or time.monotonic

        self._state: str = "idle"
        self._step: str | None = None
        self._percent: int = 0
        self._speed: str | None = None
        self._error: str | None = None
        self._installed: bool = False
        self._scope: str = "none"
        self._flatpak_available: bool = True

        self._task: asyncio.Task[None] | None = None
        self._proc: Any | None = None
        self._cancel_requested: bool = False
        self._last_emit_ts: float = float("-inf")
        self._terminal_emitted: bool = False

    def _apply_detection(self, info: dict[str, Any]) -> None:
        self._installed = bool(info.get("installed", False))
        self._scope = str(info.get("scope", "none"))
        self._flatpak_available = bool(info.get("flatpak_available", True))

    def get_status(self, refresh: bool = False) -> dict[str, Any]:
        """Return current installer status snapshot, optionally refreshing detection."""
        if refresh:
            self._apply_detection(detect_spotify_flatpak(run_cmd=self._run_cmd))
        return {
            "state": self._state,
            "step": self._step,
            "percent": self._percent,
            "speed": self._speed,
            "error": self._error,
            "installed": self._installed,
            "scope": self._scope,
            "app_id": SPOTIFY_FLATPAK_ID,
            "flatpak_available": self._flatpak_available,
            "running": self._task is not None and not self._task.done(),
        }

    async def _emit(self, *, force: bool = False) -> None:
        now = self._clock()
        if not force and (now - self._last_emit_ts) < self._min_emit_interval_sec:
            return
        self._last_emit_ts = now
        payload = self.get_status(refresh=False)
        try:
            res = self._emit_fn(FLATPAK_PROGRESS_EVENT, payload)
            if asyncio.iscoroutine(res):
                await res
        except Exception:
            # Event delivery failures must not break installer state transitions.
            return

    async def _emit_terminal(self, state: str, *, error: str | None = None) -> None:
        if self._terminal_emitted:
            return
        self._terminal_emitted = True
        self._state = state
        self._speed = None
        if error is not None:
            self._error = _sanitize_error(error)
        if state == "completed":
            self._percent = 100
            self._step = "Completed"
            self._error = None
        await self._emit(force=True)

    def _is_running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def start_install(self) -> dict[str, Any]:
        """Start a single-flight background Spotify Flatpak installation."""
        if self._is_running():
            return {"ok": False, "reason": "already_running", "state": self._state}

        self._cancel_requested = False
        self._terminal_emitted = False
        self._state = "installing"
        self._step = "Checking Flathub remote"
        self._percent = 0
        self._speed = None
        self._error = None
        self._last_emit_ts = float("-inf")

        self._task = spawn_supervised(self, "flatpak_install", self._run_install)
        return {"ok": True, "state": "installing"}

    async def _spawn_and_drain(self, argv: list[str], env: dict[str, str], *, parse_progress: bool) -> tuple[int, str]:
        proc = await self._subprocess_exec(
            *argv,
            env=env,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            start_new_session=True,
        )
        self._proc = proc
        last_line = ""
        buffer = ""

        try:
            if proc.stdout is not None:
                while True:
                    chunk = await proc.stdout.read(1024)
                    if not chunk:
                        break
                    text = chunk.decode("utf-8", errors="replace") if isinstance(chunk, (bytes, bytearray)) else str(chunk)
                    buffer += text
                    parts = re.split(r"[\r\n]+", buffer)
                    buffer = parts.pop()
                    for part in parts:
                        stripped = part.strip()
                        if not stripped:
                            continue
                        last_line = stripped
                        if parse_progress:
                            await self._handle_progress_line(stripped)

                trailing = buffer.strip()
                if trailing:
                    last_line = trailing
                    if parse_progress:
                        await self._handle_progress_line(trailing)

            returncode = await proc.wait()
            return int(returncode if returncode is not None else 0), last_line
        except asyncio.CancelledError:
            # Never orphan the runuser/flatpak child group on cancellation.
            await self._terminate_proc_group(proc)
            raise
        finally:
            self._proc = None

    @staticmethod
    async def _terminate_proc_group(proc: Any) -> None:
        if proc is None or getattr(proc, "returncode", None) is not None:
            return
        pid = getattr(proc, "pid", None)
        for sig, fallback in ((signal.SIGTERM, "terminate"), (signal.SIGKILL, "kill")):
            try:
                if isinstance(pid, int) and pid > 1:
                    os.killpg(os.getpgid(pid), sig)
                else:
                    getattr(proc, fallback)()
            except (ProcessLookupError, OSError, AttributeError):
                pass
            try:
                await asyncio.wait_for(proc.wait(), timeout=1.0)
                return
            except TimeoutError:
                continue
            except Exception:
                return

    async def _handle_progress_line(self, line: str) -> None:
        parsed = parse_flatpak_progress_line(line)
        if parsed is None:
            return
        if parsed["step"] is not None:
            self._step = parsed["step"]
        if parsed["percent"] is not None:
            self._percent = parsed["percent"]
        if parsed["speed"] is not None:
            self._speed = parsed["speed"]
        await self._emit(force=False)

    async def _run_install(self) -> None:
        try:
            self._state = "checking"
            self._step = "Checking Flathub remote"
            await self._emit(force=True)

            has_flathub = await asyncio.to_thread(check_flathub_remote, run_cmd=self._run_cmd)
            if self._cancel_requested:
                await self._emit_terminal("cancelled")
                return

            if not has_flathub:
                self._step = "Adding Flathub remote"
                await self._emit(force=True)
                remote_argv, remote_env = build_flathub_remote_add_cmd()
                rc, last_line = await self._spawn_and_drain(remote_argv, remote_env, parse_progress=False)
                if self._cancel_requested:
                    await self._emit_terminal("cancelled")
                    return
                if rc != 0:
                    await self._emit_terminal(
                        "error",
                        error=last_line or f"Failed to add Flathub remote (exit code {rc})",
                    )
                    return

            self._state = "installing"
            self._step = "Installing"
            await self._emit(force=True)

            argv, env = build_flatpak_install_cmd()
            rc, last_line = await self._spawn_and_drain(argv, env, parse_progress=True)
            if self._cancel_requested:
                await self._emit_terminal("cancelled")
                return

            if rc == 0:
                info = await asyncio.to_thread(detect_spotify_flatpak, run_cmd=self._run_cmd)
                self._apply_detection(info)
                await self._emit_terminal("completed")
            else:
                await self._emit_terminal(
                    "error",
                    error=last_line or f"flatpak exited with code {rc}",
                )
        except asyncio.CancelledError:
            await self._emit_terminal("cancelled")
        except (FileNotFoundError, OSError) as exc:
            self._flatpak_available = False
            await self._emit_terminal("error", error=str(exc) or "flatpak is unavailable")
        except Exception as exc:
            await self._emit_terminal("error", error=str(exc) or "flatpak install failed")

    async def cancel_install(self) -> dict[str, Any]:
        """Cancel an active installation: terminate, wait up to timeout, then kill."""
        task = self._task
        proc = self._proc
        if (task is None or task.done()) and (proc is None or getattr(proc, "returncode", None) is not None):
            return {"ok": False, "reason": "not_running", "state": self._state}

        self._cancel_requested = True

        if proc is not None and getattr(proc, "returncode", None) is None:
            await self._terminate_proc_group(proc)

        if task is not None and not task.done():
            try:
                await asyncio.wait_for(task, timeout=1.0)
            except TimeoutError:
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass

        await self._emit_terminal("cancelled")
        return {"ok": True, "state": "cancelled"}
