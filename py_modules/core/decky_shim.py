"""Decky Loader runtime shim and environment isolation helpers."""

import os
import re
from typing import Any

__all__ = [
    "DBUS_SESSION_BUS_ADDRESS",
    "DECK_HOME",
    "DECK_UID",
    "DECK_USER",
    "PULSE_SERVER",
    "XDG_RUNTIME_DIR",
    "_VALID_USERNAME_RE",
    "_async_noop",
    "decky",
    "strip_ld_library_path",
]

try:
    import pwd
except ImportError:
    pwd = None  # type: ignore[assignment]


async def _async_noop(*a: Any, **k: Any) -> None:
    pass


def strip_ld_library_path() -> None:
    """Strip Decky PyInstaller LD_LIBRARY_PATH so system binaries load system OpenSSL."""
    os.environ.pop("LD_LIBRARY_PATH", None)


# Decky Loader (PyInstaller) injects LD_LIBRARY_PATH pointing to its bundled
# libs which are older than the system's. Subprocesses like openssl and
# librespot then load the wrong libssl/libcrypto and crash. Strip it early.
strip_ld_library_path()

decky: Any
try:
    import decky as _decky

    decky = _decky
except ImportError:
    import tempfile
    from types import SimpleNamespace

    _default_settings_dir = (
        "/home/deck/homebrew/settings/Deckify"
        if os.path.isdir("/home/deck/homebrew/settings/Deckify")
        else tempfile.gettempdir()
    )
    _default_plugin_dir = (
        "/home/deck/homebrew/plugins/Deckify"
        if os.path.isdir("/home/deck/homebrew/plugins/Deckify")
        else tempfile.gettempdir()
    )
    _default_runtime_dir = (
        "/home/deck/homebrew/data/Deckify"
        if os.path.isdir("/home/deck/homebrew/data/Deckify")
        else tempfile.gettempdir()
    )
    decky = SimpleNamespace(
        DECKY_PLUGIN_SETTINGS_DIR=_default_settings_dir,
        DECKY_PLUGIN_DIR=_default_plugin_dir,
        DECKY_PLUGIN_RUNTIME_DIR=_default_runtime_dir,
        logger=SimpleNamespace(
            info=lambda *a, **k: None,
            warning=lambda *a, **k: None,
            error=lambda *a, **k: None,
            debug=lambda *a, **k: None,
        ),
        emit=_async_noop,
    )

# Dynamic Linux user and UID resolution
_VALID_USERNAME_RE = re.compile(r"^[a-z_][a-z0-9_-]{0,31}$")
_raw_deck_user = getattr(decky, "DECKY_USER", None)
if isinstance(_raw_deck_user, str) and _VALID_USERNAME_RE.fullmatch(_raw_deck_user):
    DECK_USER = _raw_deck_user
elif pwd:
    try:
        DECK_USER = pwd.getpwuid(1000).pw_name
    except Exception:
        DECK_USER = "deck"
else:
    DECK_USER = "deck"

DECK_UID = 1000
_raw_deck_home = getattr(decky, "DECKY_USER_HOME", None)
DECK_HOME = (
    _raw_deck_home
    if isinstance(_raw_deck_home, str) and os.path.isabs(_raw_deck_home) and "\x00" not in _raw_deck_home
    else f"/home/{DECK_USER}"
)
if pwd:
    try:
        _pw = pwd.getpwnam(DECK_USER)
        DECK_UID = max(0, int(_pw.pw_uid))
        DECK_HOME = _pw.pw_dir
    except Exception as _exc:
        import sys

        sys.stderr.write(f"[decky_shim] ignored error at line 102: {_exc}\n")

PULSE_SERVER = f"unix:/run/user/{DECK_UID}/pulse/native"
DBUS_SESSION_BUS_ADDRESS = f"unix:path=/run/user/{DECK_UID}/bus"
XDG_RUNTIME_DIR = f"/run/user/{DECK_UID}"
