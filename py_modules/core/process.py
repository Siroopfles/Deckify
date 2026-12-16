"""Async executor and SteamOS user-session subprocess command helpers."""

import asyncio
import functools
import os
import re
from collections.abc import Callable
from typing import Any

from py_modules.core.decky_shim import (
    _VALID_USERNAME_RE,
    DBUS_SESSION_BUS_ADDRESS,
    DECK_HOME,
    DECK_USER,
    PULSE_SERVER,
    XDG_RUNTIME_DIR,
    strip_ld_library_path,
)

_ENV_KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
_STRIPPED_ENV_VARS: tuple[str, ...] = (
    "LD_LIBRARY_PATH",
    "LD_PRELOAD",
    "LD_AUDIT",
    "GCONV_PATH",
    "LOCPATH",
)
_STRIPPED_ENV_VARS_SET = frozenset(_STRIPPED_ENV_VARS)
_SAFE_PATH = "/usr/bin:/bin:/usr/local/bin"
_RUNUSER_CANDIDATES: tuple[str, ...] = ("/usr/sbin/runuser", "/usr/bin/runuser")
_ENV_BIN = "/usr/bin/env"


def _resolve_runuser_bin() -> str:
    """Resolve an absolute executable path for ``runuser`` or fail closed."""
    for candidate in _RUNUSER_CANDIDATES:
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    raise RuntimeError("runuser binary not found at /usr/sbin/runuser or /usr/bin/runuser")


async def _exec_impl(fn: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    timeout = kwargs.pop("timeout", 10) if "timeout" in kwargs else 10
    fn_kwargs = dict(kwargs)
    call_target = functools.partial(fn, *args, **fn_kwargs) if fn_kwargs else functools.partial(fn, *args)
    try:
        loop = asyncio.get_running_loop()
        return await asyncio.wait_for(
            loop.run_in_executor(None, call_target),
            timeout=timeout,
        )
    except TimeoutError as exc:
        raise TimeoutError(f"Request timed out after {timeout}s") from exc


async def _exec(fn: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """Run blocking I/O in executor with asyncio-level timeout (covers DNS)."""
    return await _exec_impl(fn, *args, **kwargs)


def spawn_deck_subprocess_env(extra_env: dict[str, str] | None = None) -> dict[str, str]:
    """Return a clean subprocess environment for Deck user binaries with loader vars stripped and PATH pinned."""
    strip_ld_library_path()
    env = os.environ.copy()
    for var in _STRIPPED_ENV_VARS:
        env.pop(var, None)
    env["PATH"] = _SAFE_PATH
    env["XDG_RUNTIME_DIR"] = XDG_RUNTIME_DIR
    env["DBUS_SESSION_BUS_ADDRESS"] = DBUS_SESSION_BUS_ADDRESS
    env["PULSE_SERVER"] = PULSE_SERVER
    env["HOME"] = DECK_HOME
    if extra_env:
        for k, v in extra_env.items():
            if (
                isinstance(k, str)
                and k not in _STRIPPED_ENV_VARS_SET
                and k != "PATH"
                and _ENV_KEY_RE.fullmatch(k)
                and isinstance(v, str)
                and "\x00" not in v
            ):
                env[k] = v
    return env


def _build_deck_command(cmd: list[str], extra_env: dict[str, str] | None = None) -> tuple[list[str], dict[str, str]]:
    """Ensure user-level graphical/audio processes run as user `DECK_USER` even when Decky runs as root."""
    safe_cmd = [str(arg) for arg in cmd if isinstance(arg, str) and "\x00" not in arg]
    if not safe_cmd or len(safe_cmd) != len(cmd):
        raise ValueError("Invalid command arguments")
    safe_user = DECK_USER if _VALID_USERNAME_RE.fullmatch(DECK_USER) else "deck"

    env = spawn_deck_subprocess_env(extra_env)
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        runuser_bin = _resolve_runuser_bin()
        env_args = [
            f"PATH={_SAFE_PATH}",
            f"XDG_RUNTIME_DIR={XDG_RUNTIME_DIR}",
            f"DBUS_SESSION_BUS_ADDRESS={DBUS_SESSION_BUS_ADDRESS}",
            f"PULSE_SERVER={PULSE_SERVER}",
            f"HOME={DECK_HOME}",
        ]
        if extra_env:
            for k, v in extra_env.items():
                if (
                    isinstance(k, str)
                    and k not in _STRIPPED_ENV_VARS_SET
                    and k != "PATH"
                    and _ENV_KEY_RE.fullmatch(k)
                    and isinstance(v, str)
                    and "\x00" not in v
                ):
                    env_args.append(f"{k}={v}")
        return [runuser_bin, "-u", safe_user, "--", _ENV_BIN, *env_args, *safe_cmd], env
    return safe_cmd, env
