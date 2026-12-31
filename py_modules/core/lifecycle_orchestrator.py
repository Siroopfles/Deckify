"""Startup, periodic maintenance, sleep/resume and teardown orchestration for ``main.Plugin``.

Dependencies that tests monkeypatch on ``main`` (``decky``, settings I/O, ``_exec``, ...) are passed
in explicitly by the thin delegators on ``Plugin`` so behaviour is identical to the former inline code.
"""

import asyncio
import os
from collections.abc import Awaitable, Callable
from typing import Any

from py_modules.core import config as common
from py_modules.core import resilience
from py_modules.core.decky_shim import DECK_HOME
from py_modules.core.logging import setup_logging
from py_modules.core.profiles import ProfileManager
from py_modules.core.storage import StorageService, set_active_storage
from py_modules.core.supervisor import TaskSupervisor
from py_modules.domains.playback import volume
from py_modules.domains.playback.local_player import LocalPlayerManager
from py_modules.features.local_music.scanner import LocalMusicScanner

_UNSAFE_LOG_SETTING_KEYS = (
    "access_token",
    "refresh_token",
    "token_expires_at",
    "spotify_client_id",
    "spotify_folder_tree",
    "ha_webhook_token",
    "ha_mqtt_username",
    "ha_mqtt_password",
)


async def run_plugin_main(
    plugin: Any,
    *,
    decky_mod: Any,
    load_settings_fn: Callable[[], dict[str, Any]],
    save_settings_fn: Callable[[dict[str, Any]], None],
    exec_fn: Callable[..., Awaitable[Any]],
    settings_file: str,
    pid_file: str,
    suspend_monitor_cls: Callable[..., Any],
) -> None:
    """Full plugin startup sequence (formerly ``Plugin._main``)."""
    log_dir = getattr(decky_mod, "DECKY_PLUGIN_LOG_DIR", None) or os.path.join(DECK_HOME, "homebrew", "logs", "Deckify")
    try:
        setup_logging(log_dir)
    except Exception as exc:
        decky_mod.logger.warning("setup_logging failed: %s", exc)
    plugin._token_refresh_lock = asyncio.Lock()
    plugin._poll_wake_event = asyncio.Event()
    plugin._crash_timestamps = []
    plugin._settings = load_settings_fn()
    plugin._init_app_context()
    plugin._supervisor = TaskSupervisor()
    await plugin._supervisor.start()
    plugin._ctx.services["supervisor"] = plugin._supervisor
    try:
        runtime_dir = os.path.dirname(os.path.abspath(pid_file))
        await exec_fn(resilience.cleanup_stale_runtime_files, runtime_dir, [pid_file])
    except Exception as exc:
        decky_mod.logger.debug("Startup stale runtime cleanup failed: %s", exc)
    try:
        plugin._get_pocket_mode().restore_if_stale()
    except Exception as exc:
        decky_mod.logger.debug("Pocket Mode stale restore failed: %s", exc)
    settings_dir = os.path.dirname(os.path.abspath(settings_file))
    _init_storage(plugin, decky_mod, settings_dir)
    if getattr(plugin, "_playback_fsm", None) is not None:
        backend = plugin._settings.get("audio_backend", "librespot")
        plugin._playback_fsm._audio_backend = backend if backend in ("librespot", "spotify_client") else "librespot"
    plugin._cache_evict_task = plugin._supervisor.spawn(
        "cache_eviction", plugin._periodic_cache_eviction, restart=True, base_backoff_s=5.0, max_backoff_s=60.0
    )
    plugin._watchdog_task = plugin._supervisor.spawn(
        "periodic_watchdog", plugin._periodic_watchdog, restart=True, base_backoff_s=5.0, max_backoff_s=60.0
    )
    for _entry in plugin._feature_registry._entries.values():
        _entry.running = False

    stale_snapshot = plugin._settings.get("active_game_override_snapshot")
    _init_profiles_and_local_media(plugin, decky_mod, settings_dir)
    safe_keys = {k: v for k, v in plugin._settings.items() if k not in _UNSAFE_LOG_SETTING_KEYS}
    decky_mod.logger.info("Deckify loaded, settings: %s", safe_keys)

    plugin._suspend_monitor = suspend_monitor_cls(on_sleep=plugin._on_deck_sleep, on_resume=plugin._on_deck_resume)
    plugin._suspend_monitor.start()
    plugin._volume_fader = volume.VolumeFader(plugin)
    plugin._voice_detector = volume.VoiceActivityDetector(plugin, plugin._volume_fader)
    plugin._voice_detector.start()
    plugin._bookmark_manager = plugin._create_bookmark_manager()
    try:
        if getattr(plugin._bookmark_manager, "bookmark_file", None):
            await exec_fn(resilience.quarantine_corrupt_json, plugin._bookmark_manager.bookmark_file)
    except Exception as exc:
        decky_mod.logger.debug("Startup bookmark quarantine failed: %s", exc)
    plugin._bookmark_manager.load_bookmark()
    plugin._event_server = resilience.LibrespotEventServer(plugin)
    await plugin._event_server.start()

    # Start all optional subsystems via FeatureRegistry with per-feature quarantine
    await plugin._feature_registry.start_all()

    if plugin._access_token or plugin._refresh_token:
        plugin._start_api_poll()
        _schedule_legacy_profile_backfill(plugin, decky_mod)
    await plugin._sync_native_spotify_folders()
    if plugin._settings.get("audio_backend") == "spotify_client":
        await plugin.start_spotify_client()
    else:
        await plugin.start_librespot()
    await _restore_audio_state(plugin, decky_mod, save_settings_fn, stale_snapshot)


def _init_storage(plugin: Any, decky_mod: Any, settings_dir: str) -> None:
    try:
        storage = StorageService(
            os.path.join(settings_dir, "deckify.db"),
            cache_quota_mb=int(plugin._settings.get("cache_quota_mb", 500) or 500),
        )
        storage.initialize()
        storage.migrate_legacy_json(settings_dir)
        storage.evict_cache()
        set_active_storage(storage)
        plugin._storage = storage
        plugin._ctx.services["storage"] = storage
    except Exception as exc:
        decky_mod.logger.warning("StorageService initialization failed: %s", exc)


def _init_profiles_and_local_media(plugin: Any, decky_mod: Any, settings_dir: str) -> None:
    plugin._profiles_manager = ProfileManager(settings_dir)
    active_profile: dict[str, Any] | None = None
    try:
        plugin._profiles_manager.load_or_migrate(legacy_settings=plugin._settings)
        active_pid = plugin._profiles_manager.get_active_profile_id()
        if active_pid and getattr(plugin, "_storage", None) is not None:
            plugin._storage.set_active_profile_id(active_pid)
        active_tokens = plugin._profiles_manager.get_tokens(active_pid) if active_pid else {}
        active_profile = plugin._profiles_manager.get_active_profile() if active_pid else None
    except Exception as exc:
        decky_mod.logger.warning("ProfileManager initialization failed: %s", exc)
        active_tokens = {}
    if isinstance(active_profile, dict):
        if "scopes_version" in active_profile and not isinstance(active_profile.get("scopes_version"), bool):
            plugin._settings["scopes_version"] = int(active_profile.get("scopes_version") or 0)
        profile_client_id = str(active_profile.get("spotify_client_id") or "").strip()
        if profile_client_id:
            plugin._settings["spotify_client_id"] = profile_client_id
    plugin._access_token = active_tokens.get("access_token") or plugin._settings.get("access_token")
    plugin._refresh_token = active_tokens.get("refresh_token") or plugin._settings.get("refresh_token")
    plugin._token_expires_at = active_tokens.get("token_expires_at") or plugin._settings.get("token_expires_at", 0)
    plugin._local_scanner = LocalMusicScanner(
        storage=getattr(plugin, "_storage", None),
        extra_dirs=list(plugin._settings.get("local_music_dirs") or []),
    )
    plugin._local_player = LocalPlayerManager(plugin)
    if getattr(plugin, "_ctx", None) is not None:
        plugin._ctx.services["local_player"] = plugin._local_player


def _schedule_legacy_profile_backfill(plugin: Any, decky_mod: Any) -> None:
    """Schedule one-shot /v1/me metadata backfill for legacy-migrated 'default' profiles."""
    pm = getattr(plugin, "_profiles_manager", None)
    backfill_fn = getattr(plugin, "_backfill_active_profile_metadata", None)
    if pm is None or not callable(backfill_fn):
        return
    try:
        active_profile = pm.get_active_profile()
    except Exception as exc:
        decky_mod.logger.debug("Legacy profile lookup failed: %s", exc)
        return
    if (
        isinstance(active_profile, dict)
        and active_profile.get("profile_id") == "default"
        and not active_profile.get("spotify_user_id")
    ):
        supervisor = getattr(plugin, "_supervisor", None)
        if supervisor is not None and hasattr(supervisor, "spawn"):
            supervisor.spawn("legacy_profile_backfill", backfill_fn, restart=False)
        else:
            asyncio.create_task(backfill_fn())


async def _restore_audio_state(
    plugin: Any,
    decky_mod: Any,
    save_settings_fn: Callable[[dict[str, Any]], None],
    stale_snapshot: Any,
) -> None:
    initial_eq = plugin._settings.get("eq_preset", "flat")
    eq_mgr = getattr(plugin, "_equalizer_manager", None)
    sm = getattr(plugin, "_soundtrack_manager", None)
    if isinstance(stale_snapshot, dict) and (sm is None or sm._active_game_app_id != stale_snapshot.get("app_id")):
        decky_mod.logger.info(
            "Recovering stale game audio override snapshot for app_id=%s",
            stale_snapshot.get("app_id"),
        )
        plugin._settings["active_game_override_snapshot"] = None
        save_settings_fn(plugin._settings)
        if eq_mgr is not None:
            await plugin._feature_registry.run_guarded_async("equalizer", eq_mgr.apply_preset, initial_eq)
        if getattr(plugin._volume_fader, "_sleep_locked", False) is not True:
            plugin._volume_fader._duck_reasons.clear()
            plugin._volume_fader._game_override = None
            plugin._volume_fader._cached_sink_input_id = None
            baseline = 150.0 if getattr(plugin, "_pa_volume_boosted", False) else 100.0
            await plugin._volume_fader.fade_to(baseline, 0.0)
    elif initial_eq != "flat" and eq_mgr is not None:
        await plugin._feature_registry.run_guarded_async("equalizer", eq_mgr.apply_preset, initial_eq)

    if getattr(plugin, "_dock_switcher", None) is not None:
        await plugin._feature_registry.run_guarded_async("dock", plugin._dock_switcher.evaluate_now)


async def run_periodic_cache_eviction(plugin: Any, *, decky_mod: Any) -> None:
    """Periodically evict expired/LRU entries from StorageService cache_index."""
    while True:
        try:
            await asyncio.sleep(3600)
            if getattr(plugin, "_storage", None) is not None:
                plugin._storage.evict_cache()
        except asyncio.CancelledError:
            break
        except Exception as exc:
            decky_mod.logger.debug("Periodic cache eviction error: %s", exc)


def _restart_failed(decky_mod: Any, attempts: dict[str, int], key: str, label: str, exc: Exception) -> None:
    attempts[key] += 1
    backoff = resilience.compute_watchdog_backoff(attempts[key])
    decky_mod.logger.warning("%s watchdog restart failed (next in %.1fs): %s", label, backoff, exc)


async def _watchdog_tick(plugin: Any, decky_mod: Any, attempts: dict[str, int]) -> None:
    dock_sw = getattr(plugin, "_dock_switcher", None)
    if dock_sw is not None and bool(plugin._settings.get("dock_auto_switch_enabled", False)):
        dock_task = getattr(dock_sw, "_monitor_task", None)
        if dock_task is not None and dock_task.done():
            try:
                dock_sw.start()
                attempts["dock"] = 0
            except Exception as exc:
                _restart_failed(decky_mod, attempts, "dock", "DockAudioSwitcher", exc)

    susp = getattr(plugin, "_suspend_monitor", None)
    if susp is not None and not getattr(susp, "_running", True):
        try:
            susp.start()
            attempts["suspend"] = 0
        except Exception as exc:
            _restart_failed(decky_mod, attempts, "suspend", "SuspendResumeMonitor", exc)

    ev_srv = getattr(plugin, "_event_server", None)
    if ev_srv is not None and getattr(ev_srv, "_server", None) is None:
        try:
            await ev_srv.start()
            attempts["event_server"] = 0
        except Exception as exc:
            _restart_failed(decky_mod, attempts, "event_server", "LibrespotEventServer", exc)


async def run_periodic_watchdog(plugin: Any, *, decky_mod: Any) -> None:
    """Periodically verify critical subsystem liveness with bounded backoff."""
    attempts = {"dock": 0, "suspend": 0, "event_server": 0}
    while True:
        try:
            await asyncio.sleep(45)
            await _watchdog_tick(plugin, decky_mod, attempts)
        except asyncio.CancelledError:
            break
        except Exception as exc:
            decky_mod.logger.debug("Periodic watchdog error: %s", exc)


async def _flush_persistent_state(plugin: Any, decky_mod: Any, reason: str, label: str) -> None:
    stats = getattr(plugin, "_stats_tracker", None)
    if stats is not None and hasattr(stats, "flush"):
        try:
            stats.flush(reason=reason)
        except Exception as exc:
            decky_mod.logger.debug("%s stats flush failed: %s", label, exc)
    storage = getattr(plugin, "_storage", None)
    if storage is not None and hasattr(storage, "flush_all_coalesced"):
        try:
            storage.flush_all_coalesced(reason=reason)
        except Exception as exc:
            decky_mod.logger.debug("%s coalesced flush failed: %s", label, exc)


async def teardown_plugin_subsystems(plugin: Any, *, decky_mod: Any, include_supervisor_and_timers: bool) -> None:
    """Shared teardown sequence for ``_unload`` (full) and ``_uninstall`` (reduced)."""
    # Always shut down TaskSupervisor and background maintenance tasks before closing storage (CORE-10).
    if getattr(plugin, "_supervisor", None) is not None:
        await plugin._supervisor.shutdown(timeout=5.0)
        plugin._supervisor = None
    if getattr(plugin, "_cache_evict_task", None) and not plugin._cache_evict_task.done():
        plugin._cache_evict_task.cancel()
    plugin._cache_evict_task = None
    if getattr(plugin, "_watchdog_task", None) and not plugin._watchdog_task.done():
        plugin._watchdog_task.cancel()
    plugin._watchdog_task = None
    if getattr(plugin, "_feature_registry", None):
        await plugin._feature_registry.stop_all()
    if getattr(plugin, "_equalizer_manager", None) is not None:
        await plugin._stop_equalizer_subsystem()
    if getattr(plugin, "_cutscene_detector", None) is not None:
        await plugin._cutscene_detector.stop()
        plugin._cutscene_detector = None
    if getattr(plugin, "_dock_switcher", None) is not None:
        await plugin._stop_dock_subsystem()
    if getattr(plugin, "_event_server", None):
        await plugin._event_server.stop()
        plugin._event_server = None
    if include_supervisor_and_timers and plugin._sleep_timer_task and not plugin._sleep_timer_task.done():
        plugin._sleep_timer_task.cancel()
        plugin._sleep_timer_task = None
    if getattr(plugin, "_suspend_monitor", None):
        await plugin._suspend_monitor.stop()
        plugin._suspend_monitor = None
    if include_supervisor_and_timers:
        if getattr(plugin, "_voice_detector", None):
            await plugin._voice_detector.stop()
            plugin._voice_detector = None
        if getattr(plugin, "_volume_fader", None):
            if plugin._volume_fader._fade_task and not plugin._volume_fader._fade_task.done():
                plugin._volume_fader._fade_task.cancel()
            plugin._volume_fader = None
    await plugin._stop_monitor()
    if getattr(plugin, "_local_player", None) is not None:
        try:
            await plugin._local_player.save_suspend_bookmark()
        except Exception as exc:
            decky_mod.logger.debug("Unload local suspend bookmark failed: %s", exc)
    await plugin._kill_librespot()
    await plugin._kill_spotify_client()
    await plugin._stop_oauth_server()
    await plugin._stop_api_poll()
    await _flush_persistent_state(plugin, decky_mod, "unload", "Unload")
    plugin._close_storage()


async def handle_deck_sleep(plugin: Any, *, decky_mod: Any) -> None:
    decky_mod.logger.info("Deck entering sleep")
    if getattr(plugin, "_bookmark_manager", None):
        plugin._bookmark_manager.flush_snapshot()
    await _flush_persistent_state(plugin, decky_mod, "sleep", "Sleep")


async def handle_deck_resume(plugin: Any, *, decky_mod: Any) -> None:
    decky_mod.logger.info("Deck resumed from suspend - recovering token and audio state")
    try:
        if not getattr(plugin, "_bookmark_manager", None):
            plugin._bookmark_manager = plugin._create_bookmark_manager()
        await plugin._bookmark_manager.handle_wake_recovery(source="dbus")
        await plugin._refresh_audio_stream_info()
        if getattr(plugin, "_input_watcher", None):
            plugin._input_watcher.rescan()
        await decky_mod.emit("deck_resumed")
    except Exception as e:
        decky_mod.logger.warning("Resume handler error: %s", e)


async def run_plugin_migration(plugin: Any, *, decky_mod: Any, settings_file: str) -> None:
    decky_mod.logger.info("Deckify migrating")
    decky_mod.migrate_logs(os.path.join(decky_mod.DECKY_USER_HOME, ".config", "deckify", "deckify.log"))
    decky_mod.migrate_settings(
        os.path.join(decky_mod.DECKY_HOME, "settings", "deckify.json"),
        os.path.join(decky_mod.DECKY_USER_HOME, ".config", "deckify"),
    )
    decky_mod.migrate_runtime(os.path.join(decky_mod.DECKY_HOME, "deckify"))
    os.makedirs(common.CACHE_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(settings_file), exist_ok=True)
