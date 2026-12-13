"""Lifecycle registration for all 12 optional subsystems in FeatureRegistry."""

from typing import Any, cast

from py_modules.core.feature_registry import FeatureRegistry
from py_modules.core.process import _exec
from py_modules.features import backup, dock, eco, equalizer, soundtrack, spectrum, stats
from py_modules.integrations.mpris import service as mpris
from py_modules.integrations.steam import input_watch


def register_all_subsystems(plugin: Any, registry: FeatureRegistry) -> None:
    """Register all 12 OPTIONAL_FEATURE_IDS with live start/stop hooks."""

    async def _start_equalizer() -> None:
        if plugin._equalizer_manager is None:
            plugin._equalizer_manager = equalizer.EqualizerManager(plugin)
        await plugin._equalizer_manager.cleanup_stale_process()

    async def _stop_equalizer() -> None:
        if getattr(plugin, "_equalizer_manager", None) is not None:
            await plugin._equalizer_manager.unload()
            plugin._equalizer_manager = None

    async def _start_dock() -> None:
        if plugin._dock_switcher is None:
            plugin._dock_switcher = cast(Any, dock.DockAudioSwitcher)(plugin)
        plugin._dock_switcher.start()

    async def _stop_dock() -> None:
        if getattr(plugin, "_dock_switcher", None) is not None:
            await plugin._dock_switcher.stop()
            plugin._dock_switcher = None

    async def _start_eco() -> None:
        if plugin._power_governor is None:
            plugin._power_governor = eco.PowerGovernor(plugin)
        plugin._power_governor.start()

    async def _stop_eco() -> None:
        if getattr(plugin, "_power_governor", None) is not None:
            await plugin._power_governor.stop()
            plugin._power_governor = None

    async def _start_spectrum() -> None:
        if plugin._spectrum_analyzer is None:
            plugin._spectrum_analyzer = spectrum.SpectrumAnalyzer(plugin)

    async def _stop_spectrum() -> None:
        if getattr(plugin, "_spectrum_analyzer", None) is not None:
            await plugin._spectrum_analyzer.stop(reason="closed")
            plugin._spectrum_analyzer = None

    async def _start_soundtrack() -> None:
        plugin._soundtrack_manager = cast(Any, soundtrack.SoundtrackManager)(plugin)

    async def _stop_soundtrack() -> None:
        if getattr(plugin, "_soundtrack_manager", None) is not None:
            plugin._soundtrack_manager.cancel_all()

    async def _start_mpris() -> None:
        if plugin._mpris_bridge is None:
            plugin._mpris_bridge = mpris.MprisBridge(plugin)
        await plugin._mpris_bridge.start()

    async def _stop_mpris() -> None:
        if getattr(plugin, "_mpris_bridge", None) is not None:
            await plugin._mpris_bridge.stop()
            plugin._mpris_bridge = None

    def _start_stats() -> None:
        if plugin._stats_tracker is None:
            plugin._stats_tracker = stats.StatsTracker()
        if plugin._backup_manager is not None:
            plugin._backup_manager._stats_tracker = plugin._stats_tracker

    async def _stop_stats() -> None:
        if getattr(plugin, "_stats_tracker", None) is not None:
            await _exec(plugin._stats_tracker.flush)

    def _start_backup() -> None:
        if plugin._backup_manager is None:
            plugin._backup_manager = backup.ProfileBackupManager(stats_tracker=plugin._stats_tracker)

    def _stop_backup() -> None:
        plugin._backup_manager = None

    async def _start_input_chords() -> None:
        if plugin._input_watcher is None:
            plugin._input_watcher = input_watch.ControllerInputWatcher(
                on_button_event=plugin._on_controller_input_event,
                logger=plugin._ctx.logger,
            )
        plugin._input_watcher.set_enabled(bool(plugin._settings.get("gamepad_chords_enabled", True)))
        if hasattr(plugin._input_watcher, "set_desktop_opt_in"):
            plugin._input_watcher.set_desktop_opt_in(
                bool(plugin._settings.get("desktop_chords_opt_in", False))
            )
        await plugin._input_watcher.start()

    async def _stop_input_chords() -> None:
        if getattr(plugin, "_input_watcher", None) is not None:
            await plugin._input_watcher.stop()
            plugin._input_watcher = None

    registry.register("cdp_bridge", start_fn=lambda: None, stop_fn=lambda: None)
    registry.register("spectrum", start_fn=_start_spectrum, stop_fn=_stop_spectrum)
    registry.register("eco", start_fn=_start_eco, stop_fn=_stop_eco)
    registry.register("soundtrack", start_fn=_start_soundtrack, stop_fn=_stop_soundtrack)
    registry.register("mpris", start_fn=_start_mpris, stop_fn=_stop_mpris)
    registry.register("equalizer", start_fn=_start_equalizer, stop_fn=_stop_equalizer)
    registry.register("dock", start_fn=_start_dock, stop_fn=_stop_dock)
    registry.register("romanize", start_fn=lambda: None, stop_fn=lambda: None)
    registry.register("stats", start_fn=_start_stats, stop_fn=_stop_stats)
    registry.register("backup", start_fn=_start_backup, stop_fn=_stop_backup)
    registry.register("input_chords", start_fn=_start_input_chords, stop_fn=_stop_input_chords)
    registry.register(
        "sleep_timer",
        start_fn=plugin._sleep_timer_manager.start,
        stop_fn=plugin._sleep_timer_manager.stop,
    )
