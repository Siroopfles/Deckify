"""Async executor and SteamOS user-session subprocess command helpers."""

import asyncio
import functools
import os
import re
import sys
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
    main_mod = sys.modules.get("main")
    if main_mod is not None:
        target_exec = getattr(main_mod, "_exec", None)
        default_exec = getattr(main_mod, "_default_exec", None)
        if target_exec is not None and target_exec is not default_exec and target_exec is not _exec:
            res = target_exec(fn, *args, **kwargs) if kwargs else target_exec(fn, *args)
            if asyncio.iscoroutine(res):
                return await res
            return res
    return await _exec_impl(fn, *args, **kwargs)


def spawn_deck_subprocess_env(extra_env: dict[str, str] | None = None) -> dict[str, str]:
    """Return a clean subprocess environment for Deck user binaries with LD_LIBRARY_PATH stripped."""
    strip_ld_library_path()
    env = os.environ.copy()
    env.pop("LD_LIBRARY_PATH", None)
    env["XDG_RUNTIME_DIR"] = XDG_RUNTIME_DIR
    env["DBUS_SESSION_BUS_ADDRESS"] = DBUS_SESSION_BUS_ADDRESS
    env["PULSE_SERVER"] = PULSE_SERVER
    env["HOME"] = DECK_HOME
    if extra_env:
        for k, v in extra_env.items():
            if isinstance(k, str) and _ENV_KEY_RE.fullmatch(k) and isinstance(v, str) and "\x00" not in v:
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
        env_args = [
            f"XDG_RUNTIME_DIR={XDG_RUNTIME_DIR}",
            f"DBUS_SESSION_BUS_ADDRESS={DBUS_SESSION_BUS_ADDRESS}",
            f"PULSE_SERVER={PULSE_SERVER}",
            f"HOME={DECK_HOME}",
        ]
        if extra_env:
            for k, v in extra_env.items():
                if isinstance(k, str) and _ENV_KEY_RE.fullmatch(k) and isinstance(v, str) and "\x00" not in v:
                    env_args.append(f"{k}={v}")
        return ["runuser", "-u", safe_user, "--", "env", *env_args, *safe_cmd], env
    return safe_cmd, env
