"""Branch and line coverage tests for py_modules/core/lifecycle_orchestrator.py."""

from __future__ import annotations

import asyncio
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.core import lifecycle_orchestrator as lo


def _make_decky_stub(tmp_path: Path) -> SimpleNamespace:
    return SimpleNamespace(
        DECKY_PLUGIN_LOG_DIR=str(tmp_path / "logs"),
        DECKY_USER_HOME=str(tmp_path / "home"),
        DECKY_HOME=str(tmp_path / "homebrew"),
        logger=MagicMock(),
        emit=AsyncMock(),
        migrate_logs=MagicMock(),
        migrate_settings=MagicMock(),
        migrate_runtime=MagicMock(),
    )


def _make_plugin(settings: dict | None = None) -> SimpleNamespace:
    registry = SimpleNamespace(_entries={"eq": SimpleNamespace(running=True)})
    registry.start_all = AsyncMock()
    registry.stop_all = AsyncMock()
    registry.run_guarded_async = AsyncMock()

    fader = SimpleNamespace(
        _sleep_locked=False,
        _duck_reasons={"game"},
        _game_override=0.5,
        _cached_sink_input_id=7,
        _fade_task=None,
        fade_to=AsyncMock(),
    )
    plugin = SimpleNamespace(
        _settings=dict(settings or {}),
        _ctx=SimpleNamespace(services={}),
        _feature_registry=registry,
        _playback_fsm=None,
        _volume_fader=fader,
        _pa_volume_boosted=False,
        _init_app_context=MagicMock(),
        _get_pocket_mode=MagicMock(return_value=SimpleNamespace(restore_if_stale=MagicMock())),
        _periodic_cache_eviction=AsyncMock(),
        _periodic_watchdog=AsyncMock(),
        _on_deck_sleep=AsyncMock(),
        _on_deck_resume=AsyncMock(),
        _create_bookmark_manager=MagicMock(
            return_value=SimpleNamespace(
                bookmark_file="",
                load_bookmark=MagicMock(),
                flush_snapshot=MagicMock(),
                handle_wake_recovery=AsyncMock(),
            )
        ),
        _start_api_poll=MagicMock(),
        _sync_native_spotify_folders=AsyncMock(),
        start_librespot=AsyncMock(),
        start_spotify_client=AsyncMock(),
        _stop_equalizer_subsystem=AsyncMock(),
        _stop_dock_subsystem=AsyncMock(),
        _stop_monitor=AsyncMock(),
        _kill_librespot=AsyncMock(),
        _kill_spotify_client=AsyncMock(),
        _stop_oauth_server=AsyncMock(),
        _stop_api_poll=AsyncMock(),
        _close_storage=MagicMock(),
        _refresh_audio_stream_info=AsyncMock(),
        _sleep_timer_task=None,
    )
    return plugin


async def test_run_plugin_main_handles_startup_failures_and_non_flat_eq(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    decky = _make_decky_stub(tmp_path)
    plugin = _make_plugin(
        {
            "audio_backend": "librespot",
            "eq_preset": "bass_boost",
            "access_token": "tok",
        }
    )
    plugin._equalizer_manager = SimpleNamespace(apply_preset=AsyncMock())
    plugin._create_bookmark_manager = MagicMock(
        return_value=SimpleNamespace(
            bookmark_file=str(tmp_path / "bookmark.json"),
            load_bookmark=MagicMock(),
        )
    )

    monkeypatch.setattr(lo, "setup_logging", MagicMock(side_effect=RuntimeError("log fail")))
    monkeypatch.setattr(lo.resilience, "cleanup_stale_runtime_files", MagicMock(side_effect=OSError("clean fail")))
    plugin._get_pocket_mode.return_value.restore_if_stale.side_effect = RuntimeError("pocket fail")
    monkeypatch.setattr(lo, "StorageService", MagicMock(side_effect=RuntimeError("db fail")))

    class FakeProfileMgr:
        def __init__(self, _dir: str) -> None:
            pass

        def load_or_migrate(self, legacy_settings=None) -> None:
            raise RuntimeError("profile fail")

    class FakeSuspend:
        def __init__(self, on_sleep, on_resume) -> None:
            self._running = False

        def start(self) -> None:
            pass

    class FakeEventServer:
        def __init__(self, _plugin) -> None:
            self._server = None

        async def start(self) -> bool:
            return True

    monkeypatch.setattr(lo, "ProfileManager", FakeProfileMgr)
    monkeypatch.setattr(lo.resilience, "LibrespotEventServer", FakeEventServer)
    monkeypatch.setattr(lo.volume, "VolumeFader", MagicMock(return_value=plugin._volume_fader))
    monkeypatch.setattr(lo.volume, "VoiceActivityDetector", MagicMock(return_value=SimpleNamespace(start=MagicMock())))

    async def fake_exec(fn, *args, **kwargs):
        if fn is lo.resilience.quarantine_corrupt_json:
            raise OSError("quarantine fail")
        return fn(*args, **kwargs)

    await lo.run_plugin_main(
        plugin,
        decky_mod=decky,
        load_settings_fn=lambda: dict(plugin._settings),
        save_settings_fn=MagicMock(),
        exec_fn=fake_exec,
        settings_file=str(tmp_path / "settings.json"),
        pid_file=str(tmp_path / "librespot.pid"),
        suspend_monitor_cls=FakeSuspend,
    )
    await plugin._supervisor.shutdown(timeout=1.0)

    plugin._feature_registry.run_guarded_async.assert_awaited_with(
        "equalizer", plugin._equalizer_manager.apply_preset, "bass_boost"
    )
    assert decky.logger.warning.call_count >= 3
    plugin._start_api_poll.assert_called_once()


async def test_restore_audio_state_recovers_stale_snapshot_without_eq(tmp_path: Path) -> None:
    decky = _make_decky_stub(tmp_path)
    save_fn = MagicMock()
    plugin = _make_plugin({"active_game_override_snapshot": {"app_id": 42}, "eq_preset": "flat"})
    plugin._pa_volume_boosted = True

    await lo._restore_audio_state(plugin, decky, save_fn, {"app_id": 42})

    assert plugin._settings["active_game_override_snapshot"] is None
    save_fn.assert_called_once()
    plugin._volume_fader.fade_to.assert_awaited_once_with(150.0, 0.0)


async def test_watchdog_tick_restarts_and_logs_failures(tmp_path: Path) -> None:
    decky = _make_decky_stub(tmp_path)
    done_task = asyncio.create_task(asyncio.sleep(0))
    await done_task

    dock_ok = SimpleNamespace(_monitor_task=done_task, start=MagicMock())
    susp_ok = SimpleNamespace(_running=False, start=MagicMock())
    ev_ok = SimpleNamespace(_server=None, start=AsyncMock())
    plugin = _make_plugin({"dock_auto_switch_enabled": True})
    plugin._dock_switcher = dock_ok
    plugin._suspend_monitor = susp_ok
    plugin._event_server = ev_ok

    attempts = {"dock": 1, "suspend": 1, "event_server": 1}
    await lo._watchdog_tick(plugin, decky, attempts)
    assert attempts == {"dock": 0, "suspend": 0, "event_server": 0}
    dock_ok.start.assert_called_once()
    susp_ok.start.assert_called_once()
    ev_ok.start.assert_awaited_once()

    dock_ok.start.side_effect = RuntimeError("dock boom")
    susp_ok.start.side_effect = RuntimeError("susp boom")
    ev_ok.start.side_effect = RuntimeError("ev boom")
    await lo._watchdog_tick(plugin, decky, attempts)
    assert attempts == {"dock": 1, "suspend": 1, "event_server": 1}
    assert decky.logger.warning.call_count == 3


async def test_periodic_loops_and_flush_errors(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    decky = _make_decky_stub(tmp_path)
    plugin = _make_plugin()
    plugin._storage = SimpleNamespace(
        evict_cache=MagicMock(side_effect=RuntimeError("evict boom")),
        flush_all_coalesced=MagicMock(side_effect=RuntimeError("flush boom")),
    )
    plugin._stats_tracker = SimpleNamespace(flush=MagicMock(side_effect=RuntimeError("stats boom")))

    calls = 0

    async def fake_sleep(_s: float) -> None:
        nonlocal calls
        calls += 1
        if calls >= 2:
            raise asyncio.CancelledError

    monkeypatch.setattr(lo.asyncio, "sleep", fake_sleep)
    await lo.run_periodic_cache_eviction(plugin, decky_mod=decky)
    plugin._storage.evict_cache.assert_called_once()

    calls = 0
    monkeypatch.setattr(lo, "_watchdog_tick", AsyncMock(side_effect=RuntimeError("wd boom")))
    await lo.run_periodic_watchdog(plugin, decky_mod=decky)
    assert calls == 2

    await lo._flush_persistent_state(plugin, decky, "unload", "Unload")
    plugin._stats_tracker.flush.assert_called_once_with(reason="unload")
    plugin._storage.flush_all_coalesced.assert_called_once_with(reason="unload")


async def test_teardown_sleep_resume_and_migration(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    decky = _make_decky_stub(tmp_path)
    plugin = _make_plugin()
    sleep_task = asyncio.create_task(asyncio.sleep(0))
    fade_task = asyncio.create_task(asyncio.sleep(0))
    cache_task = asyncio.create_task(asyncio.sleep(0))
    wd_task = asyncio.create_task(asyncio.sleep(0))
    await asyncio.sleep(0)

    plugin._supervisor = SimpleNamespace(shutdown=AsyncMock())
    plugin._cache_evict_task = cache_task
    plugin._watchdog_task = wd_task
    plugin._equalizer_manager = object()
    plugin._cutscene_detector = SimpleNamespace(stop=AsyncMock())
    plugin._dock_switcher = object()
    plugin._event_server = SimpleNamespace(stop=AsyncMock())
    plugin._sleep_timer_task = sleep_task
    plugin._suspend_monitor = SimpleNamespace(stop=AsyncMock())
    plugin._voice_detector = SimpleNamespace(stop=AsyncMock())
    plugin._volume_fader = SimpleNamespace(_fade_task=fade_task)
    plugin._local_player = SimpleNamespace(save_suspend_bookmark=AsyncMock(side_effect=RuntimeError("bm fail")))

    await lo.teardown_plugin_subsystems(plugin, decky_mod=decky, include_supervisor_and_timers=True)
    assert plugin._supervisor is None
    assert plugin._cutscene_detector is None
    assert plugin._event_server is None
    assert plugin._volume_fader is None
    plugin._close_storage.assert_called_once()

    # Sleep / Resume
    bm = SimpleNamespace(flush_snapshot=MagicMock(), handle_wake_recovery=AsyncMock())
    plugin._bookmark_manager = bm
    await lo.handle_deck_sleep(plugin, decky_mod=decky)
    bm.flush_snapshot.assert_called_once()

    plugin._bookmark_manager = None
    plugin._input_watcher = SimpleNamespace(rescan=MagicMock())
    await lo.handle_deck_resume(plugin, decky_mod=decky)
    plugin._input_watcher.rescan.assert_called_once()
    decky.emit.assert_awaited_with("deck_resumed")

    decky.emit.side_effect = RuntimeError("emit fail")
    await lo.handle_deck_resume(plugin, decky_mod=decky)
    decky.logger.warning.assert_called()

    # Migration
    settings_file = str(tmp_path / "cfg" / "settings.json")
    monkeypatch.setattr(lo.common, "CACHE_DIR", str(tmp_path / "cache"))
    await lo.run_plugin_migration(plugin, decky_mod=decky, settings_file=settings_file)
    assert Path(tmp_path / "cache").is_dir()
    assert Path(tmp_path / "cfg").is_dir()
    decky.migrate_logs.assert_called_once()
    decky.migrate_settings.assert_called_once()
    decky.migrate_runtime.assert_called_once()


async def test_run_plugin_main_routes_boot_to_spotify_client_when_configured(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    decky = _make_decky_stub(tmp_path)
    plugin = _make_plugin({"audio_backend": "spotify_client"})

    class FakeProfileMgr:
        def __init__(self, _dir: str) -> None:
            pass

        def load_or_migrate(self, legacy_settings=None) -> None:
            pass

        def get_active_profile_id(self) -> str:
            return ""

    class FakeSuspend:
        def __init__(self, on_sleep, on_resume) -> None:
            self._running = True

        def start(self) -> None:
            pass

    class FakeEventServer:
        def __init__(self, _plugin) -> None:
            self._server = None

        async def start(self) -> bool:
            return True

    monkeypatch.setattr(lo, "setup_logging", MagicMock())
    monkeypatch.setattr(lo.resilience, "cleanup_stale_runtime_files", MagicMock())
    monkeypatch.setattr(lo, "StorageService", MagicMock())
    monkeypatch.setattr(lo, "ProfileManager", FakeProfileMgr)
    monkeypatch.setattr(lo.resilience, "LibrespotEventServer", FakeEventServer)
    monkeypatch.setattr(lo.volume, "VolumeFader", MagicMock(return_value=plugin._volume_fader))
    monkeypatch.setattr(lo.volume, "VoiceActivityDetector", MagicMock(return_value=SimpleNamespace(start=MagicMock())))

    async def fake_exec(fn, *args, **kwargs):
        return fn(*args, **kwargs)

    await lo.run_plugin_main(
        plugin,
        decky_mod=decky,
        load_settings_fn=lambda: dict(plugin._settings),
        save_settings_fn=MagicMock(),
        exec_fn=fake_exec,
        settings_file=str(tmp_path / "settings.json"),
        pid_file=str(tmp_path / "librespot.pid"),
        suspend_monitor_cls=FakeSuspend,
    )
    await plugin._supervisor.shutdown(timeout=1.0)

    plugin.start_spotify_client.assert_awaited_once()
    plugin.start_librespot.assert_not_awaited()
