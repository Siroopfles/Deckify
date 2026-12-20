import os
import subprocess

from py_modules.core.app_context import AppContext
from py_modules.core.config import (
    SPOTIFY_CDP_PORT,
    _exec,
    decky,
)
from py_modules.domains.audio.engine import (
    get_spotify_client_auth_status,
)
from py_modules.features.sleep_timer import SleepTimerManager


def _get_sleep_timer_manager(plugin) -> SleepTimerManager:
    """Return the plugin's SleepTimerManager, lazily creating one for bare mocks/callers."""
    mgr = getattr(plugin, "_sleep_timer_manager", None)
    if mgr is not None:
        return mgr
    ctx = getattr(plugin, "_ctx", None)
    if ctx is None:
        ctx = AppContext(
            plugin=plugin,
            settings=getattr(plugin, "_settings", {}) or {},
            logger=decky.logger,
        )
    mgr = SleepTimerManager(ctx, plugin=plugin)
    plugin._sleep_timer_manager = mgr
    return mgr


def get_sleep_timer_status(plugin) -> dict:
    """Return status of active sleep timer (delegates to SleepTimerManager)."""
    return _get_sleep_timer_manager(plugin).get_status()


async def set_sleep_timer(
    plugin,
    minutes: int | None = None,
    shutdown_on_finish: bool = False,
    end_of_track: bool = False,
) -> dict:
    """Configure or cancel sleep timer (delegates to SleepTimerManager)."""
    return await _get_sleep_timer_manager(plugin).set_timer(
        minutes=minutes,
        shutdown_on_finish=shutdown_on_finish,
        end_of_track=end_of_track,
    )


SYSTEMCTL_PATH = "/usr/bin/systemctl"


async def shutdown_system() -> dict:
    """Power off the Steam Deck / Steam Machine cleanly."""
    try:

        def _poweroff() -> subprocess.CompletedProcess:
            # Absolute path only (INT-21): as _root, an unqualified name
            # would be resolved through PATH and could be hijacked.
            if not (os.path.isfile(SYSTEMCTL_PATH) and os.access(SYSTEMCTL_PATH, os.X_OK)):
                raise FileNotFoundError(f"{SYSTEMCTL_PATH} is not available")
            env = {k: v for k, v in os.environ.items() if k != "LD_LIBRARY_PATH"}
            return subprocess.run(  # nosec B603 - absolute path, fixed argv, shell=False
                [SYSTEMCTL_PATH, "poweroff"],
                shell=False,
                env=env,
                capture_output=True,
                text=True,
                timeout=2.5,
                check=False,
            )

        result = await _exec(_poweroff, timeout=3)
        if result is None or getattr(result, "returncode", 1) != 0:
            detail = ""
            if result is not None:
                detail = (getattr(result, "stderr", "") or getattr(result, "stdout", "") or "").strip()
            return {"ok": False, "error": detail or "systemctl poweroff failed"}
        return {"ok": True}
    except Exception as e:
        return {"ok": False, "error": str(e)}


async def get_client_auth_status() -> dict:
    """Query official client authentication and CDP connectivity status."""
    try:
        return await _exec(get_spotify_client_auth_status, SPOTIFY_CDP_PORT, timeout=3)
    except Exception as e:
        return {"ok": False, "running": False, "logged_in": False, "error": str(e)}
