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


async def shutdown_system() -> dict:
    """Power off the Steam Deck / Steam Machine cleanly."""
    try:

        def _poweroff():
            subprocess.Popen(["systemctl", "poweroff"], shell=False)  # nosec B603 B607 - intentional root systemctl poweroff with fixed argv

        await _exec(_poweroff, timeout=3)
        return {"ok": True}
    except Exception as e:
        return {"ok": False, "error": str(e)}


async def get_client_auth_status() -> dict:
    """Query official client authentication and CDP connectivity status."""
    try:
        return await _exec(get_spotify_client_auth_status, SPOTIFY_CDP_PORT, timeout=3)
    except Exception as e:
        return {"ok": False, "running": False, "logged_in": False, "error": str(e)}
