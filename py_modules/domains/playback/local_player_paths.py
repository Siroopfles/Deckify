"""Pure local audio decoder detection and path validation helpers (LOCAL-01)."""

from __future__ import annotations

import os
import re
import sys
from collections.abc import Callable
from pathlib import Path

from py_modules.core.decky_shim import DECK_HOME

DECODER_PRIORITY: tuple[str, ...] = ("mpv", "ffplay", "gst-launch-1.0", "pw-play", "paplay")
# Absolute decoder paths only (D-02/D-03): never resolved through PATH.
_DECODER_BIN_DIRS: tuple[str, ...] = ("/usr/bin", "/usr/local/bin")
AUDIO_EXTENSIONS: frozenset[str] = frozenset(
    {".mp3", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".wav", ".wma", ".aiff", ".aif"}
)
_SCHEME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*:")
_DECK_UID = 1000
LOCAL_APP_NAME = "deckify_local_player"
LOCAL_PULSE_PROP = f"media.role=music application.name={LOCAL_APP_NAME}"
_IPC_READ_LIMIT = 65536


def _resolve_decoder_bin_dirs() -> tuple[str, ...]:
    """Honor monkeypatches to local_player._DECODER_BIN_DIRS in tests."""
    mod = sys.modules.get("py_modules.domains.playback.local_player")
    dirs = getattr(mod, "_DECODER_BIN_DIRS", None) if mod is not None else None
    return dirs if isinstance(dirs, tuple) else _DECODER_BIN_DIRS


def _decoder_binary(decoder: str, which_fn: Callable[[str], str | None] | None = None) -> str | None:
    """Return the absolute binary path for ``decoder`` or None (no PATH lookup)."""
    if decoder not in DECODER_PRIORITY:
        return None
    bin_dirs = _resolve_decoder_bin_dirs()
    if which_fn is not None:
        resolved = which_fn(decoder)
        if resolved in tuple(os.path.join(d, decoder) for d in bin_dirs):
            return resolved
        return None
    for bin_dir in bin_dirs:
        candidate = os.path.join(bin_dir, decoder)
        if os.path.isfile(candidate) and not os.path.islink(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def detect_decoder(which_fn: Callable[[str], str | None] | None = None) -> str | None:
    """Detect the first available local audio decoder in priority order."""
    mod = sys.modules.get("py_modules.domains.playback.local_player")
    bin_fn = getattr(mod, "_decoder_binary", None) if mod is not None else None
    resolver = bin_fn if callable(bin_fn) else _decoder_binary
    for candidate in DECODER_PRIORITY:
        if resolver(candidate, which_fn):
            return candidate
    return None


def default_music_roots() -> list[str]:
    """Default allowed music folders under the deck home (never /root)."""
    return [
        os.path.join(DECK_HOME, "Music"),
        os.path.join(DECK_HOME, ".local", "share", "Steam", "steamapps", "music"),
    ]


def validate_local_audio_path(file_path: object, allowed_roots: list[str]) -> str | None:
    """Return the canonical path iff it is a real audio file in an allowed folder.

    Rejects any URI scheme (``ytdl://``, ``https://``, ``file://``, ...),
    non-audio extensions, missing/non-regular files, and symlink escapes
    outside ``allowed_roots`` (D-02).
    """
    if not isinstance(file_path, str) or not file_path.strip():
        return None
    cleaned = file_path.strip()
    if "\x00" in cleaned or any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        return None
    if _SCHEME_RE.match(cleaned):
        return None
    if not os.path.isabs(cleaned):
        return None
    if Path(cleaned).suffix.lower() not in AUDIO_EXTENSIONS:
        return None
    canonical = os.path.realpath(cleaned)
    if Path(canonical).suffix.lower() not in AUDIO_EXTENSIONS:
        return None
    roots = [os.path.realpath(r) for r in allowed_roots if isinstance(r, str) and r]
    if not any(
        canonical == root or canonical.startswith(root.rstrip(os.sep) + os.sep) for root in roots
    ):
        return None
    try:
        st = os.stat(canonical)
    except OSError:
        return None
    import stat as _stat

    if not _stat.S_ISREG(st.st_mode):
        return None
    return canonical


def _file_format_label(file_path: str) -> str:
    suffix = Path(file_path).suffix.lstrip(".").upper()
    return suffix or "audio"


def _missing_decoder_error(file_path: str) -> str:
    fmt = _file_format_label(file_path)
    return f"No audio decoder available for {fmt} files. Install mpv, ffplay, or gstreamer."
