"""Gentle Sleep Timer optional feature managed via FeatureRegistry."""

import asyncio
import contextlib
import time
from typing import Any

from py_modules.core.app_context import AppContext
from py_modules.core.supervisor import spawn_supervised


def monotonic_now() -> float:
    """Return suspend-aware monotonic clock seconds (CLOCK_BOOTTIME on Linux)."""
    if hasattr(time, "CLOCK_BOOTTIME"):
        try:
            return time.clock_gettime(time.CLOCK_BOOTTIME)
        except OSError:
            pass
    return time.monotonic()


class SleepTimerManager:
    """Manages countdown / end-of-track sleep timer with optional volume fade-out."""

    def __init__(self, ctx: AppContext, plugin: Any = None) -> None:
        self._ctx = ctx
        self._plugin = plugin if plugin is not None else ctx.plugin
        self._running: bool = False
        self._task: asyncio.Task | None = None
        self._end: float = 0.0
        self._shutdown: bool = False
        self._end_of_track: bool = False
        self._initial_track_id: str | None = None
        self._fading: bool = False
        self._lock = asyncio.Lock()
        self._generation: int = 0

    def start(self) -> None:
        """Enable the sleep timer subsystem for runtime scheduling."""
        self._running = True

    async def stop(self) -> None:
        """Disable the sleep timer subsystem and cancel any active timer task."""
        async with self._lock:
            self._running = False
            self._generation += 1
            await self._cancel_active_task()
            self._fading = False
            self._sync_plugin_attrs()

    async def _cancel_active_task(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
        self._task = None

    def _sync_plugin_attrs(self) -> None:
        """Mirror state onto Plugin attributes for backwards-compatible callers/tests."""
        if self._plugin is None:
            return
        self._plugin._sleep_timer_task = self._task
        self._plugin._sleep_timer_end = self._end
        self._plugin._sleep_timer_shutdown = self._shutdown
        self._plugin._sleep_timer_end_of_track = self._end_of_track
        self._plugin._sleep_timer_initial_track_id = self._initial_track_id
        self._plugin._sleep_timer_fading = self._fading

    def get_status(self) -> dict:
        """Return current sleep timer status dictionary."""
        task = self._task
        from_plugin = False
        if task is None and self._plugin is not None:
            task = getattr(self._plugin, "_sleep_timer_task", None)
            from_plugin = task is not None
        if not task or task.done():
            return {
                "active": False,
                "remaining_seconds": 0,
                "shutdown_on_finish": False,
                "end_of_track": False,
                "fading": False,
            }
        end_ts = getattr(self._plugin, "_sleep_timer_end", self._end) if from_plugin else self._end
        shutdown_on_finish = (
            bool(getattr(self._plugin, "_sleep_timer_shutdown", self._shutdown))
            if from_plugin
            else self._shutdown
        )
        end_of_track = (
            bool(getattr(self._plugin, "_sleep_timer_end_of_track", self._end_of_track))
            if from_plugin
            else self._end_of_track
        )
        fading = (
            bool(getattr(self._plugin, "_sleep_timer_fading", self._fading))
            if from_plugin
            else bool(self._fading)
        )
        rem = max(0, int(end_ts - monotonic_now())) if not end_of_track else 0
        if end_of_track and self._plugin is not None:
            last_event = getattr(self._plugin, "_last_event", None)
            dur = last_event.get("duration_ms", 0) if last_event else 0
            pos = last_event.get("position_ms", 0) if last_event else 0
            if dur > pos:
                rem = max(0, int((dur - pos) / 1000))
        return {
            "active": True,
            "remaining_seconds": rem,
            "shutdown_on_finish": shutdown_on_finish,
            "end_of_track": end_of_track,
            "fading": fading,
        }

    async def set_timer(
        self,
        minutes: int | None = None,
        shutdown_on_finish: bool = False,
        end_of_track: bool = False,
    ) -> dict:
        """Configure or cancel the sleep timer."""
        is_cancel = (minutes is None or minutes <= 0) and not end_of_track
        if (
            not is_cancel
            and self._ctx.feature_registry is not None
            and not self._ctx.feature_registry.is_enabled("sleep_timer")
        ):
            return {"ok": False, "error": "Sleep timer module is disabled"}

        async with self._lock:
            self._generation += 1
            gen = self._generation
            await self._cancel_active_task()
            self._fading = False

            if is_cancel:
                fader = getattr(self._plugin, "_volume_fader", None) if self._plugin is not None else None
                if fader is not None and getattr(fader, "_sleep_locked", False):
                    await fader.release_sleep_lock(0.5, wait=False)
                self._sync_plugin_attrs()
                return {"ok": True, "sleep_timer": self.get_status()}

            self._shutdown = bool(shutdown_on_finish)
            self._end_of_track = bool(end_of_track)
            if minutes is not None and minutes > 0:
                self._end = monotonic_now() + (minutes * 60)
            else:
                self._end = 0.0

            self._initial_track_id = (
                getattr(self._plugin, "_poll_track_id", None)
                if self._plugin is not None
                else None
            )
            self._task = spawn_supervised(self._ctx, "sleep_timer", lambda _g=gen: self._worker(_g))
            self._sync_plugin_attrs()
            return {"ok": True, "sleep_timer": self.get_status()}

    async def _worker(self, generation: int | None = None) -> None:
        """Background worker monitoring sleep timer elapsed duration or track end."""
        gen = self._generation if generation is None else generation
        fader = getattr(self._plugin, "_volume_fader", None) if self._plugin is not None else None
        did_fade = False
        try:
            if self._end_of_track and self._plugin is not None:
                start_track = getattr(self._plugin, "_poll_track_id", None)
                while True:
                    if (
                        getattr(self._plugin, "_poll_track_id", None) != start_track
                        or getattr(self._plugin, "_poll_play_state", None) != "playing"
                    ):
                        break
                    duration_ms = getattr(self._plugin, "_poll_duration_ms", 0) or 0
                    progress_ms = getattr(self._plugin, "_poll_progress_ms", 0) or 0
                    updated_at = getattr(self._plugin, "_poll_updated_at", 0.0) or 0.0
                    if (
                        isinstance(duration_ms, (int, float))
                        and duration_ms > 0
                        and isinstance(updated_at, (int, float))
                        and updated_at > 0
                    ):
                        elapsed_ms = max(0.0, (monotonic_now() - updated_at) * 1000.0)
                        remaining_s = (duration_ms - (progress_ms + elapsed_ms)) / 1000.0
                        if remaining_s <= 0.15:
                            break
                        await asyncio.sleep(min(0.5, max(0.05, remaining_s - 0.1)))
                    else:
                        await asyncio.sleep(0.25)
            else:
                settings = self._ctx.settings or {}
                fade_enabled = bool(settings.get("sleep_timer_fade_enabled", True))
                fade_duration = max(5, min(120, int(settings.get("sleep_timer_fade_duration", 30))))

                if fade_enabled and fader is not None:
                    while monotonic_now() < (self._end - fade_duration):
                        await asyncio.sleep(
                            min(1.0, max(0.05, (self._end - fade_duration) - monotonic_now()))
                        )
                    actual_fade = max(0.0, min(float(fade_duration), self._end - monotonic_now()))
                    self._fading = True
                    self._sync_plugin_attrs()
                    await fader.start_sleep_fade(actual_fade)
                    self._fading = False
                    self._sync_plugin_attrs()
                    did_fade = True
                else:
                    while monotonic_now() < self._end:
                        await asyncio.sleep(1)

            self._ctx.logger.info("Sleep timer expired, pausing playback")
            if self._plugin is not None and hasattr(self._plugin, "control_playback"):
                await self._plugin.control_playback("pause")

            if did_fade and fader is not None:
                await asyncio.sleep(1.2)
                await fader.release_sleep_lock(0.0, wait=True)

            if self._shutdown and self._plugin is not None and hasattr(self._plugin, "_shutdown_system"):
                self._ctx.logger.info("Sleep timer triggering system shutdown")
                await self._plugin._shutdown_system()
        except asyncio.CancelledError:
            if gen == self._generation:
                self._fading = False
                self._sync_plugin_attrs()
                if fader is not None and getattr(fader, "_sleep_locked", False):
                    await fader.release_sleep_lock(0.5, wait=False)
            raise
        except Exception as e:
            if gen == self._generation:
                self._fading = False
                self._sync_plugin_attrs()
                if fader is not None and getattr(fader, "_sleep_locked", False):
                    await fader.release_sleep_lock(0.0, wait=False)
            self._ctx.logger.error("Sleep timer error: %s", e)
