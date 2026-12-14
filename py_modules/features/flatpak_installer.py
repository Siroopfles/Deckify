"""UID 1000 deck Spotify Flatpak detection, command building, and progress parsing (ECO-06).

Pure Python stdlib only. All subprocess commands are constructed via
``_build_deck_command()`` so they execute in UID 1000 ``deck`` user space with
``LD_LIBRARY_PATH`` stripped, never using ``sudo`` or ``shell=True``.
"""

from __future__ import annotations

import re
import subprocess
from collections.abc import Callable
from typing import Any

from py_modules.core.config import SPOTIFY_FLATPAK_ID
from py_modules.core.process import _build_deck_command

FLATHUB_REMOTE_NAME = "flathub"
FLATHUB_REMOTE_URL = "https://dl.flathub.org/repo/flathub.flatpakrepo"
DEFAULT_CMD_TIMEOUT_SEC = 5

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

RunCmdFn = Callable[..., Any]


def _default_run_cmd(argv: list[str], *, env: dict[str, str], timeout: int) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        argv,
        env=env,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def build_flatpak_install_cmd() -> tuple[list[str], dict[str, str]]:
    """Build UID 1000 user-scope command to install ``com.spotify.Client`` from Flathub."""
    return _build_deck_command(
        ["flatpak", "install", "--user", "-y", FLATHUB_REMOTE_NAME, SPOTIFY_FLATPAK_ID]
    )


def build_flathub_remote_add_cmd() -> tuple[list[str], dict[str, str]]:
    """Build UID 1000 user-scope command to register the official Flathub remote."""
    return _build_deck_command(
        [
            "flatpak",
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
        argv, env = _build_deck_command(["flatpak", "info", scope_flag, SPOTIFY_FLATPAK_ID])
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
    argv, env = _build_deck_command(["flatpak", "remotes", "--user", "--columns=name"])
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
