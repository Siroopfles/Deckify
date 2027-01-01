"""Round 7 unit tests targeting remaining reachable lines and branches in py_modules/core/."""

from __future__ import annotations

import asyncio
import importlib
import json
import os
import sqlite3
import subprocess
import sys
import time
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import (
    config,
    db,
    decky_shim,
    deprecation,
    feature_registry,
    lifecycle_orchestrator,
    privacy,
    profiles,
    resilience,
    settings_rpc_groups,
    storage,
    subsystems,
    supervisor,
)
from py_modules.core import (
    logging as core_logging,
)
from py_modules.core.migrations import v3 as migrations_v3

# ---------------------------------------------------------------------------
# settings_rpc_groups.py
# ---------------------------------------------------------------------------


def _make_settings_flags() -> settings_rpc_groups._SettingFlags:
    return settings_rpc_groups._SettingFlags()


@pytest.mark.parametrize(
    ("key", "value", "expected_substr"),
    [
        ("local_music_dirs", ["/etc/passwd"], "allowed user folders"),
        ("spotify_folder_tree", ["not-a-dict"], "must be dicts"),
        ("soundtrack_default_playlist", "not a valid uri!!!", "Invalid soundtrack_default_playlist"),
        ("voice_search_mic_source", "-invalid-flag", "Invalid voice_search_mic_source"),
        ("voice_search_mic_source", "x" * 257, "Invalid voice_search_mic_source"),
        ("ha_webhook_url", "https://example.com/with space", "whitespace"),
        ("ha_mqtt_host", "bad host!!!", "Invalid ha_mqtt_host"),
    ],
)
def test_normalize_setting_validation_errors(key: str, value: object, expected_substr: str) -> None:
    plugin = SimpleNamespace(_bookmark_manager=None, _input_watcher=None, _settings={})
    normalized, err = asyncio.run(
        settings_rpc_groups._normalize_setting(plugin, key, value, _make_settings_flags())
    )
    assert normalized is None
    assert isinstance(err, dict)
    assert err["ok"] is False
    assert expected_substr in err["error"]


def test_normalize_travel_mode_auto_enabled_without_bookmark_manager() -> None:
    plugin = SimpleNamespace(_bookmark_manager=None, _input_watcher=None, _settings={})
    normalized, err = asyncio.run(
        settings_rpc_groups._normalize_setting(plugin, "travel_mode_auto_enabled", 1, _make_settings_flags())
    )
    assert err is None
    assert normalized is True


def test_run_safe_mode_diagnostics_handles_exception() -> None:
    plugin = SimpleNamespace()
    with patch.object(settings_rpc_groups.safe_mode, "run_diagnostics", side_effect=RuntimeError("boom")):
        result = asyncio.run(settings_rpc_groups.run_safe_mode_diagnostics(plugin))
    assert result == {"ok": False, "error": "Failed to run safe mode diagnostics"}


# ---------------------------------------------------------------------------
# storage_cache.py & storage_schema.py
# ---------------------------------------------------------------------------


def test_storage_cache_unlink_missing_safe_file_and_global_lru_eviction(tmp_path: Path) -> None:
    cache_root = tmp_path / "cache"
    cache_root.mkdir()
    db_path = tmp_path / "deckify.db"

    with storage.StorageService(db_path=str(db_path), cache_root=str(cache_root)) as svc:
        # _unlink_if_exists when path is inside cache_root but does not exist as a file
        missing_path = str(cache_root / "does_not_exist.bin")
        svc._unlink_if_exists(missing_path)
        assert not (cache_root / "does_not_exist.bin").exists()

        # Insert two cache entries across different categories to hit category=None LRU branch
        f1 = cache_root / "a.bin"
        f2 = cache_root / "b.bin"
        f1.write_bytes(b"a" * 100)
        f2.write_bytes(b"b" * 100)
        now = 1_700_000_000.0
        conn = svc._require_conn()
        with conn:
            conn.execute(
                """
                INSERT INTO cache_index (cache_key, category, file_path, size_bytes, last_accessed_at, expires_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                ("k1", "cat_a", str(f1), 100, now - 10, None),
            )
            conn.execute(
                """
                INSERT INTO cache_index (cache_key, category, file_path, size_bytes, last_accessed_at, expires_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                ("k2", "cat_b", str(f2), 100, now - 1, None),
            )

        res = svc.evict_cache(category=None, max_bytes=120, now=now)
        assert res["evicted_lru"] == 1
        assert not f1.exists()
        assert f2.exists()


def test_storage_context_manager_initializes_automatically(tmp_path: Path) -> None:
    db_path = tmp_path / "auto_init.db"
    svc = storage.StorageService(db_path=str(db_path), auto_initialize=False)
    assert svc._initialized is False
    with svc as entered:
        assert entered is svc
        assert svc._initialized is True
        assert svc._conn is not None
    assert svc._initialized is False


# ---------------------------------------------------------------------------
# decky_shim.py
# ---------------------------------------------------------------------------


def test_decky_shim_user_resolution_branches(capsys: pytest.CaptureFixture[str]) -> None:
    try:
        # Branch 1: valid DECKY_USER string + getpwnam failure logs to stderr
        fake_decky = SimpleNamespace(
            DECKY_PLUGIN_SETTINGS_DIR="/tmp/s",
            DECKY_PLUGIN_DIR="/tmp/p",
            DECKY_PLUGIN_RUNTIME_DIR="/tmp/r",
            DECKY_USER="validuser",
            DECKY_USER_HOME="/home/validuser",
            logger=SimpleNamespace(
                info=lambda *a, **k: None,
                warning=lambda *a, **k: None,
                error=lambda *a, **k: None,
                debug=lambda *a, **k: None,
            ),
            emit=AsyncMock(),
        )
        fake_pwd_fail = SimpleNamespace(
            getpwuid=MagicMock(side_effect=KeyError("no uid 1000")),
            getpwnam=MagicMock(side_effect=KeyError("no user")),
        )
        with patch.dict(sys.modules, {"decky": fake_decky, "pwd": fake_pwd_fail}):
            importlib.reload(decky_shim)
            assert decky_shim.DECK_USER == "validuser"
            assert "ignored error at line 102" in capsys.readouterr().err

            # Branch 2: no DECKY_USER, pwd.getpwuid raises -> falls back to "deck"
            delattr(fake_decky, "DECKY_USER")
            importlib.reload(decky_shim)
            assert decky_shim.DECK_USER == "deck"

            # Branch 3: pwd module unavailable (None)
            with patch.dict(sys.modules, {"pwd": None}):
                importlib.reload(decky_shim)
                assert decky_shim.DECK_USER == "deck"
                assert decky_shim.DECK_UID == 1000
    finally:
        importlib.reload(decky_shim)


# ---------------------------------------------------------------------------
# config.py
# ---------------------------------------------------------------------------


def test_load_settings_corrupt_json_with_non_dict_v1_bak(tmp_path: Path) -> None:
    settings_path = tmp_path / "settings.json"
    bak_path = tmp_path / "settings.json.v1.bak"
    settings_path.write_text("{corrupt", encoding="utf-8")
    bak_path.write_text(json.dumps(["not", "a", "dict"]), encoding="utf-8")

    loaded = config.load_settings_v2(settings_file=str(settings_path))
    assert isinstance(loaded, dict)
    assert loaded["schema_version"] == 2
    assert loaded["audio"]["audio_backend"] == config.DEFAULT_SETTINGS["audio_backend"]


# ---------------------------------------------------------------------------
# profiles.py
# ---------------------------------------------------------------------------


def test_read_steam_loginusers_empty_content_after_open(tmp_path: Path) -> None:
    vdf_path = tmp_path / "loginusers.vdf"
    vdf_path.write_text('"users" {}', encoding="utf-8")

    class _EmptyReader:
        def __enter__(self) -> _EmptyReader:
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def read(self, _limit: int = -1) -> str:
            return ""

    with patch("py_modules.core.profiles.os.fdopen", return_value=_EmptyReader()):
        # Ensure we close the raw fd returned by os.open inside the test cleanly
        real_open = os.open
        opened_fds: list[int] = []

        def _tracking_open(*args: object, **kwargs: object) -> int:
            fd = real_open(*args, **kwargs)  # type: ignore[arg-type]
            opened_fds.append(fd)
            return fd

        with patch("py_modules.core.profiles.os.open", side_effect=_tracking_open):
            result = profiles.discover_steam_users(str(vdf_path))

        for fd in opened_fds:
            os.close(fd)

    assert result == []


def test_generate_profile_id_falls_back_to_uuid_when_slugs_exhausted(tmp_path: Path) -> None:
    mgr = profiles.ProfileManager(settings_dir=str(tmp_path))
    mgr._profiles["alice"] = {"id": "alice"}
    for idx in range(2, 100):
        pid = f"alice_{idx}"
        mgr._profiles[pid] = {"id": pid}

    generated = mgr._generate_profile_id("alice")
    assert generated.startswith("acct_")
    assert generated not in mgr._profiles



# ---------------------------------------------------------------------------
# lifecycle_orchestrator.py
# ---------------------------------------------------------------------------


def test_lifecycle_startup_skips_quarantine_when_bookmark_file_missing(tmp_path: Path) -> None:
    bm = SimpleNamespace(bookmark_file=None, load_bookmark=MagicMock())
    ev_srv = SimpleNamespace(start=AsyncMock())
    fake_sup = SimpleNamespace(start=AsyncMock(), spawn=MagicMock(return_value=MagicMock()))
    plugin = SimpleNamespace(
        _ctx=SimpleNamespace(services={}),
        _init_app_context=MagicMock(),
        _get_pocket_mode=MagicMock(return_value=SimpleNamespace(restore_if_stale=MagicMock())),
        _periodic_cache_eviction=AsyncMock(),
        _periodic_watchdog=AsyncMock(),
        _feature_registry=SimpleNamespace(_entries={}, start_all=AsyncMock()),
        _settings={"audio_quality": "320"},
        _access_token=None,
        _refresh_token=None,
        _create_bookmark_manager=MagicMock(return_value=bm),
        _on_deck_sleep=AsyncMock(),
        _on_deck_resume=AsyncMock(),
        _start_api_poll=MagicMock(),
        _sync_native_spotify_folders=AsyncMock(),
        start_librespot=AsyncMock(),
        _volume_fader=None,
        _equalizer_manager=None,
        _dock_switcher=None,
    )
    decky_mod = SimpleNamespace(logger=MagicMock(), DECKY_PLUGIN_LOG_DIR=str(tmp_path / "logs"))
    exec_fn = AsyncMock()
    suspend_cls = MagicMock(return_value=SimpleNamespace(start=MagicMock()))

    with (
        patch.object(lifecycle_orchestrator, "setup_logging"),
        patch.object(lifecycle_orchestrator, "TaskSupervisor", return_value=fake_sup),
        patch.object(lifecycle_orchestrator, "_init_storage"),  # -- mock internal seam
        patch.object(lifecycle_orchestrator, "_init_profiles_and_local_media"),  # -- mock internal seam
        patch.object(lifecycle_orchestrator.volume, "VolumeFader", return_value=SimpleNamespace()),
        patch.object(
            lifecycle_orchestrator.volume,
            "VoiceActivityDetector",
            return_value=SimpleNamespace(start=MagicMock()),
        ),
        patch.object(lifecycle_orchestrator.resilience, "LibrespotEventServer", return_value=ev_srv),
        patch.object(lifecycle_orchestrator, "_restore_audio_state", new_callable=AsyncMock),  # -- mock internal seam
    ):
        asyncio.run(
            lifecycle_orchestrator.run_plugin_main(
                plugin,
                decky_mod=decky_mod,
                load_settings_fn=lambda: {"audio_quality": "320"},
                save_settings_fn=MagicMock(),
                exec_fn=exec_fn,
                settings_file=str(tmp_path / "settings.json"),
                pid_file=str(tmp_path / "run" / "librespot.pid"),
                suspend_monitor_cls=suspend_cls,
            )
        )

    assert all(
        call.args[0] is not lifecycle_orchestrator.resilience.quarantine_corrupt_json
        for call in exec_fn.await_args_list
    )
    bm.load_bookmark.assert_called_once()


def test_periodic_cache_eviction_skips_when_storage_is_none() -> None:
    plugin = SimpleNamespace(_storage=None)
    decky_mod = SimpleNamespace(logger=MagicMock())

    sleep_calls = 0

    async def _fake_sleep(_seconds: float) -> None:
        nonlocal sleep_calls
        sleep_calls += 1
        if sleep_calls >= 2:
            raise asyncio.CancelledError

    with patch.object(lifecycle_orchestrator.asyncio, "sleep", side_effect=_fake_sleep):
        asyncio.run(lifecycle_orchestrator.run_periodic_cache_eviction(plugin, decky_mod=decky_mod))

    assert sleep_calls == 2


def test_watchdog_tick_skips_restart_when_dock_task_still_running() -> None:
    dock_sw = SimpleNamespace(_monitor_task=SimpleNamespace(done=lambda: False), start=MagicMock())
    plugin = SimpleNamespace(
        _settings={"dock_auto_switch_enabled": True},
        _dock_switcher=dock_sw,
        _suspend_monitor=None,
        _event_server=None,
    )
    decky_mod = SimpleNamespace(logger=MagicMock())
    attempts = {"dock": 0, "suspend": 0, "event_server": 0}

    asyncio.run(lifecycle_orchestrator._watchdog_tick(plugin, decky_mod, attempts))
    dock_sw.start.assert_not_called()


def test_handle_deck_sleep_without_bookmark_manager() -> None:
    plugin = SimpleNamespace(_bookmark_manager=None)
    decky_mod = SimpleNamespace(logger=MagicMock())
    # -- mock internal seam
    with patch.object(
        lifecycle_orchestrator, "_flush_persistent_state", new_callable=AsyncMock  # -- seam
    ) as flush_mock:
        asyncio.run(lifecycle_orchestrator.handle_deck_sleep(plugin, decky_mod=decky_mod))
    flush_mock.assert_awaited_once_with(plugin, decky_mod, "sleep", "Sleep")


# ---------------------------------------------------------------------------
# resilience.py
# ---------------------------------------------------------------------------


def test_boottime_now_falls_back_to_monotonic_without_clock_boottime() -> None:
    with (
        patch.object(time, "CLOCK_BOOTTIME", None, create=True),
        patch.object(time, "monotonic", return_value=123.45),
    ):
        assert resilience.boottime_now() == 123.45


# ---------------------------------------------------------------------------
# db.py
# ---------------------------------------------------------------------------


def test_sqlite_db_connect_and_verify_relative_filename(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.chdir(tmp_path)
    database = db.SqliteDatabase("rel_only.db")
    conn = database.connect_and_verify()
    try:
        assert (tmp_path / "rel_only.db").exists()
        assert conn.execute("SELECT 1").fetchone()[0] == 1
    finally:
        conn.close()


def test_sqlite_db_require_conn_raises_when_initialize_leaves_conn_none(tmp_path: Path) -> None:
    database = db.SqliteDatabase(str(tmp_path / "never_init.db"))
    with (
        patch.object(database, "initialize", return_value=None),
        pytest.raises(RuntimeError, match="failed to initialize"),
    ):
            database.require_conn()


# ---------------------------------------------------------------------------
# privacy.py
# ---------------------------------------------------------------------------


def test_factory_reset_reinit_storage_without_ctx(tmp_path: Path) -> None:
    db_path = tmp_path / "deckify.db"
    tokens_path = tmp_path / "tokens.json"
    settings_path = tmp_path / "settings.json"
    cache_dir = tmp_path / "cache"
    backups_dir = tmp_path / "backups"
    cache_dir.mkdir()
    backups_dir.mkdir()

    plugin = SimpleNamespace(
        _settings={},
        _access_token="tok",
        _refresh_token="ref",
        _storage=MagicMock(close=MagicMock()),
        _ctx=None,
    )
    resolved = {
        "db_path": str(db_path),
        "tokens_path": str(tokens_path),
        "settings_path": str(settings_path),
        "cache_dir": str(cache_dir),
        "backups_dir": str(backups_dir),
        "config_dir": str(tmp_path),
    }

    with (
        patch.object(privacy, "_resolve_paths", return_value=resolved),  # -- mock internal seam
        patch.object(privacy, "set_active_storage") as set_active_mock,
    ):
        res = asyncio.run(privacy.factory_reset(plugin, paths=None))

    assert res["ok"] is True
    assert isinstance(plugin._storage, storage.StorageService)
    set_active_mock.assert_any_call(plugin._storage)
    plugin._storage.close()


def test_collect_pactl_info_sync_returns_redacted_stdout() -> None:
    fake_proc = subprocess.CompletedProcess(
        args=["pactl", "info"],
        returncode=0,
        stdout="Server Name: PulseAudio\nBearer secret-token-123\n",
        stderr="",
    )
    with (
        patch.object(privacy, "_build_deck_command", return_value=(["pactl", "info"], {})),  # -- mock internal seam
        patch.object(privacy.subprocess, "run", return_value=fake_proc),
    ):
        out = privacy._collect_pactl_info_sync()

    assert "Server Name: PulseAudio" in out
    assert "secret-token-123" not in out


# ---------------------------------------------------------------------------
# logging.py
# ---------------------------------------------------------------------------


def test_attach_redaction_filters_skips_objects_without_add_filter() -> None:
    handler_without_add = SimpleNamespace(filters=[])
    target_without_add = SimpleNamespace(filters=[], handlers=[handler_without_add])
    core_logging._attach_redaction_filters(target_without_add)
    assert handler_without_add.filters == []
    assert target_without_add.filters == []


# ---------------------------------------------------------------------------
# migrations/v3.py
# ---------------------------------------------------------------------------


def test_migration_v3_creates_lyrics_offsets_when_table_missing() -> None:
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    try:
        conn.execute(
            "CREATE TABLE offline_mutation_outbox (id INTEGER PRIMARY KEY, status TEXT, created_at REAL)"
        )
        conn.execute(
            """
            CREATE TABLE listening_stats_daily (
                date_key TEXT PRIMARY KEY,
                music_ms INTEGER NOT NULL DEFAULT 0,
                podcast_ms INTEGER NOT NULL DEFAULT 0,
                payload_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE session_bookmarks (
                profile_id TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            )
            """
        )
        migrations_v3.apply(conn)
        row = conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'lyrics_offsets'"
        ).fetchone()
        assert row is not None
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# subsystems.py
# ---------------------------------------------------------------------------


def test_subsystems_start_mpris_instantiates_bridge() -> None:
    fake_bridge = SimpleNamespace(start=AsyncMock(), stop=AsyncMock())
    plugin = SimpleNamespace(
        _mpris_bridge=None,
        _equalizer_manager=None,
        _dock_switcher=None,
        _power_governor=None,
        _spectrum_analyzer=None,
        _soundtrack_manager=None,
        _stats_tracker=None,
        _backup_manager=None,
        _input_watcher=None,
        _sleep_timer_manager=SimpleNamespace(start=AsyncMock(), stop=AsyncMock()),
        _settings={"feature_kill_switches": {"mpris": True}},
        _ctx=SimpleNamespace(settings={"feature_kill_switches": {"mpris": True}}, logger=MagicMock()),
    )
    registry = feature_registry.FeatureRegistry(plugin._ctx)
    subsystems.register_all_subsystems(plugin, registry)

    with patch.object(subsystems.mpris, "MprisBridge", return_value=fake_bridge) as bridge_cls:
        entry = registry._entries["mpris"]
        assert entry.start_fn is not None
        asyncio.run(entry.start_fn())

    bridge_cls.assert_called_once_with(plugin)
    assert plugin._mpris_bridge is fake_bridge
    fake_bridge.start.assert_awaited_once()


# ---------------------------------------------------------------------------
# deprecation.py
# ---------------------------------------------------------------------------


def test_deprecation_registry_handles_logger_without_callable_warning() -> None:
    reg = deprecation.DeprecationRegistry()
    recorded = reg.warn_once(
        category="rpc",
        key="old_fn",
        replacement="new_fn",
        remove_in="v2.0",
        logger=SimpleNamespace(warning="not-callable"),
    )
    assert recorded is True
    assert reg.get_summary()["unique_count"] == 1


# ---------------------------------------------------------------------------
# feature_registry.py
# ---------------------------------------------------------------------------


def test_feature_registry_stop_all_marks_entry_stopped_without_stop_fn() -> None:
    ctx = SimpleNamespace(settings={}, logger=MagicMock(), save_settings=MagicMock())
    reg = feature_registry.FeatureRegistry(ctx)
    fid = feature_registry.OPTIONAL_FEATURE_IDS[0]
    reg._entries[fid].running = True
    reg._entries[fid].stop_fn = None

    asyncio.run(reg.stop_all())
    assert reg._entries[fid].running is False


# ---------------------------------------------------------------------------
# supervisor.py
# ---------------------------------------------------------------------------


def test_terminate_process_tree_without_group_or_kill_method() -> None:
    wait_calls = 0

    async def _fake_wait(_proc: object, _timeout: float) -> None:
        nonlocal wait_calls
        wait_calls += 1
        if wait_calls == 1:
            raise TimeoutError("still running")

    proc = SimpleNamespace(pid=999999, returncode=None)
    with (
        patch.object(supervisor, "_send_group_signal", return_value=False),  # -- mock internal seam
        patch.object(supervisor, "_wait_process", side_effect=_fake_wait),  # -- mock internal seam
    ):
        asyncio.run(supervisor.terminate_process_tree(proc, timeout=0.1))

    assert wait_calls == 2
