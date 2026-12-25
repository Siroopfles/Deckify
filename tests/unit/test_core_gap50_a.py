"""Phase 50-19 coverage gap tests for core modules (batch A)."""

from __future__ import annotations

import asyncio
import importlib
import logging
import os
import sqlite3
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import (
    app_context,
    atomic_io,
    circuit_breaker,
    db,
    decky_shim,
    deprecation,
    feature_registry,
    lifecycle_orchestrator,
    paths,
    process,
    subsystems,
    supervisor,
)
from py_modules.core import logging as core_logging
from py_modules.core.app_context import AppContext, is_feature_enabled, resolve_dep, resolve_plugin_ctx
from py_modules.core.db import SqliteDatabase
from py_modules.core.deprecation import DeprecationRegistry
from py_modules.core.feature_registry import FeatureRegistry
from py_modules.core.migrations import v3 as mig_v3
from py_modules.core.supervisor import TaskSupervisor, spawn_supervised

# ---------------------------------------------------------------------------
# app_context.py
# ---------------------------------------------------------------------------


def test_app_context_properties_and_helpers() -> None:
    saved: list[dict[str, object]] = []
    ctx = AppContext(
        settings={"k": "v"},
        save_settings=None,
        services={"storage": "S", "playback_fsm": "P", "deprecations": "D"},
    )
    assert ctx.storage == "S"
    assert ctx.playback_fsm == "P"
    assert ctx.deprecations == "D"
    # persist_settings is a safe no-op when save_settings is None
    ctx.persist_settings()
    ctx.save_settings = saved.append
    ctx.persist_settings()
    assert saved == [{"k": "v"}]

    # resolve_plugin_ctx with AppContext directly
    p, resolved_ctx = resolve_plugin_ctx(ctx)
    assert p is None
    assert resolved_ctx is ctx

    # resolve_dep: none, service hit, attr hit (non-None), attr None, default
    assert resolve_dep("missing", "def") == "def"
    assert resolve_dep("missing", "def", plugin_or_ctx=SimpleNamespace()) == "def"
    assert resolve_dep("storage", "def", plugin_or_ctx=ctx) == "S"
    assert resolve_dep("settings", "def", plugin_or_ctx=ctx) == {"k": "v"}
    ctx.feature_registry = None
    assert resolve_dep("feature_registry", "def", plugin_or_ctx=ctx) == "def"
    assert resolve_dep("no_such_attr", "def", plugin_or_ctx=ctx) == "def"

    # is_feature_enabled: no reg, enabled, disabled, raising reg
    assert is_feature_enabled(None, "spectrum") is True
    assert is_feature_enabled(ctx, "spectrum") is True
    ctx.feature_registry = SimpleNamespace(is_enabled=lambda fid: fid == "dock")
    assert is_feature_enabled(ctx, "dock") is True
    assert is_feature_enabled(ctx, "spectrum") is False
    ctx.feature_registry = SimpleNamespace(is_enabled=lambda fid: (_ for _ in ()).throw(RuntimeError("boom")))
    assert is_feature_enabled(ctx, "spectrum") is True


# ---------------------------------------------------------------------------
# atomic_io.py
# ---------------------------------------------------------------------------


def test_atomic_write_bytes_handles_dir_fsync_oserror(tmp_path: Path) -> None:
    target = tmp_path / "file.bin"
    with patch("py_modules.core.atomic_io.os.fsync", side_effect=[None, OSError("dir fsync unsupported")]):
        atomic_io.atomic_write_bytes(str(target), b"hello")
    assert target.read_bytes() == b"hello"


# ---------------------------------------------------------------------------
# circuit_breaker.py
# ---------------------------------------------------------------------------


def test_classify_exception_rate_limit_by_attr_and_class_name() -> None:
    class CustomRateLimitError(Exception):
        pass

    code, msg, retryable = circuit_breaker._classify_exception(CustomRateLimitError("slow down"))
    assert code == "RATE_LIMITED"
    assert msg == "slow down"
    assert retryable is True


# ---------------------------------------------------------------------------
# db.py
# ---------------------------------------------------------------------------


def test_sqlite_database_properties_and_error_branches(tmp_path: Path) -> None:
    db_file = tmp_path / "test.db"
    database = SqliteDatabase(str(db_file))
    assert database.db_path == os.path.abspath(str(db_file))
    assert database.conn is None
    assert database.initialized is False

    # connect_and_verify fails when quick_check returns non-ok
    class _BadRowConn:
        row_factory = None

        def execute(self, sql: str, *args: object) -> MagicMock:
            cur = MagicMock()
            if "quick_check" in sql:
                cur.fetchone.return_value = ("corrupt",)
            return cur

        def close(self) -> None:
            pass

    with (
        patch("py_modules.core.db.sqlite3.connect", return_value=_BadRowConn()),
        pytest.raises(sqlite3.DatabaseError, match="quick_check failed"),
    ):
        database.connect_and_verify()

    conn = database.initialize()
    assert database.conn is conn
    assert database.initialized is True
    assert SqliteDatabase.table_exists(conn, "sqlite_master") is False
    assert isinstance(SqliteDatabase.table_has_column(conn, "schema_version", "version"), bool)
    assert database.initialize() is conn
    assert database.require_conn() is conn
    database.close()
    assert database.conn is None
    assert database.initialized is False
    # Calling close() again when already closed hits the False branch
    database.close()

    # connect_and_verify with relative path (parent="") handled via abspath in __init__
    # Non-empty db file triggers header check
    db_file.write_bytes(b"not a sqlite db!!")
    with pytest.raises(sqlite3.DatabaseError, match="Invalid SQLite file header"):
        database.connect_and_verify()


# ---------------------------------------------------------------------------
# decky_shim.py
# ---------------------------------------------------------------------------


def test_decky_shim_strip_and_async_noop(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LD_LIBRARY_PATH", "/tmp/old")
    decky_shim.strip_ld_library_path()
    assert "LD_LIBRARY_PATH" not in os.environ
    asyncio.run(decky_shim._async_noop("a", k=1))
    assert callable(decky_shim._async_noop)


# ---------------------------------------------------------------------------
# deprecation.py
# ---------------------------------------------------------------------------


def test_deprecation_registry_set_logger_and_non_callable_warning() -> None:
    reg = DeprecationRegistry(logger=None)
    logger = MagicMock()
    reg.set_logger(logger)
    assert reg.warn_once("cfg", "old_key", "new_key") is True
    assert logger.warning.call_count == 1
    assert reg.warn_once("cfg", "old_key", "new_key") is False
    assert logger.warning.call_count == 1

    # Logger without callable warning
    reg.set_logger(SimpleNamespace(warning="not-callable"))
    assert reg.warn_once("cfg", "other_key", "new_other") is True
    assert reg.count() == 2


# ---------------------------------------------------------------------------
# feature_registry.py
# ---------------------------------------------------------------------------


def test_feature_registry_branches() -> None:
    ctx = AppContext(settings={}, emit=AsyncMock(return_value=None))
    reg = FeatureRegistry(ctx)

    # _emit_fault when emit returns non-awaitable
    ctx.emit = lambda *a, **k: "sync"
    asyncio.run(reg._emit_fault("spectrum", "err"))
    # Second call returns early (notified_fault True)
    asyncio.run(reg._emit_fault("spectrum", "err2"))
    assert reg._entries["spectrum"].notified_fault is True

    # _quarantine_sync when notified_fault already True skips loop lookup
    reg._quarantine_sync("spectrum", RuntimeError("again"))
    assert reg._entries["spectrum"].quarantined is True

    # run_guarded_async with sync return value
    res = asyncio.run(reg.run_guarded_async("dock", lambda: 42))
    assert res == 42


# ---------------------------------------------------------------------------
# lifecycle_orchestrator.py
# ---------------------------------------------------------------------------


def test_lifecycle_orchestrator_branches(tmp_path: Path) -> None:
    decky_mod = MagicMock()
    decky_mod.logger = MagicMock()

    # _init_storage with existing storage dir and plugin
    plugin = SimpleNamespace(
        _settings={"cache_quota_mb": 100},
        _ctx=AppContext(settings={}),
        _storage=None,
    )
    lifecycle_orchestrator._init_storage(plugin, decky_mod, str(tmp_path))
    assert plugin._storage is not None
    plugin._storage.close()

    # _init_profiles_and_local_media with _storage=None and _ctx=None
    plugin2 = SimpleNamespace(
        _settings={"local_music_dirs": []},
        _storage=None,
        _ctx=None,
    )
    lifecycle_orchestrator._init_profiles_and_local_media(plugin2, decky_mod, str(tmp_path))
    assert plugin2._local_player is not None

    # _restore_audio_state with flat EQ, no stale snapshot, no dock switcher
    plugin3 = SimpleNamespace(
        _settings={"eq_preset": "flat"},
        _equalizer_manager=None,
        _soundtrack_manager=None,
        _dock_switcher=None,
        _feature_registry=SimpleNamespace(run_guarded_async=AsyncMock()),
    )
    asyncio.run(lifecycle_orchestrator._restore_audio_state(plugin3, decky_mod, lambda s: None, None))
    assert plugin3._feature_registry.run_guarded_async.await_count == 0

    # _watchdog_tick when dock_task is None, suspend running, event_server active
    plugin4 = SimpleNamespace(
        _settings={"dock_auto_switch_enabled": True},
        _dock_switcher=SimpleNamespace(_monitor_task=None, start=MagicMock()),
        _suspend_monitor=SimpleNamespace(_running=True, start=MagicMock()),
        _event_server=SimpleNamespace(_server=object(), start=AsyncMock()),
    )
    asyncio.run(
        lifecycle_orchestrator._watchdog_tick(plugin4, decky_mod, {"dock": 0, "suspend": 0, "event_server": 0})
    )
    plugin4._dock_switcher.start.assert_not_called()

    # _watchdog_tick when event_server._server is None triggers start()
    plugin4._event_server._server = None
    asyncio.run(
        lifecycle_orchestrator._watchdog_tick(plugin4, decky_mod, {"dock": 0, "suspend": 0, "event_server": 0})
    )
    plugin4._event_server.start.assert_awaited_once()

    # _flush_persistent_state with no stats/storage
    asyncio.run(lifecycle_orchestrator._flush_persistent_state(SimpleNamespace(), decky_mod, "test", "Test"))

    # teardown_plugin_subsystems with volume_fader having no fade_task and no local_player
    plugin5 = SimpleNamespace(
        _sleep_timer_task=None,
        _voice_detector=None,
        _volume_fader=SimpleNamespace(_fade_task=None),
        _stop_monitor=AsyncMock(),
        _kill_librespot=AsyncMock(),
        _kill_spotify_client=AsyncMock(),
        _stop_oauth_server=AsyncMock(),
        _stop_api_poll=AsyncMock(),
        _close_storage=MagicMock(),
    )
    asyncio.run(
        lifecycle_orchestrator.teardown_plugin_subsystems(
            plugin5, decky_mod=decky_mod, include_supervisor_and_timers=True
        )
    )
    plugin5._close_storage.assert_called_once()


# ---------------------------------------------------------------------------
# logging.py
# ---------------------------------------------------------------------------


def test_logging_filters_and_attach_branches() -> None:
    rf = core_logging.RedactingFilter()
    bad_record = logging.LogRecord("t", logging.INFO, "f", 1, "bad %s format", ("a", "b"), None)
    bad_record.exc_text = "Bearer secret_token_123"
    assert rf.filter(bad_record) is True
    assert "[REDACTED]" in bad_record.exc_text

    # _attach_redaction_filters with None
    core_logging._attach_redaction_filters(None)

    # _attach_redaction_filters with handler already containing filters (idempotency)
    h = logging.NullHandler()
    logger = logging.getLogger("cov50_gap_a_logger")
    logger.addHandler(h)
    try:
        core_logging._attach_redaction_filters(logger)
        core_logging._attach_redaction_filters(logger)
        assert any(isinstance(f, core_logging.CorrelationIdFilter) for f in h.filters)
        assert any(isinstance(f, core_logging.RedactingFilter) for f in h.filters)
    finally:
        logger.removeHandler(h)


# ---------------------------------------------------------------------------
# migrations/v3.py
# ---------------------------------------------------------------------------


def test_migration_v3_branches() -> None:
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    try:
        # Base table offline_mutation_outbox without profile_id
        conn.execute("CREATE TABLE offline_mutation_outbox (id INTEGER PRIMARY KEY, status TEXT, created_at REAL)")
        # Pre-create listening_stats_daily WITH profile_id (takes else/skip branch)
        conn.execute(
            "CREATE TABLE listening_stats_daily "
            "(profile_id TEXT, date_key TEXT, music_ms INT, podcast_ms INT, payload_json TEXT, updated_at REAL)"
        )
        # Pre-create lyrics_offsets WITHOUT profile_id (migrates table)
        conn.execute("CREATE TABLE lyrics_offsets (track_id TEXT, offset_ms INT, updated_at REAL)")
        conn.execute("INSERT INTO lyrics_offsets VALUES ('t1', 50, 1.0)")
        # Pre-create session_bookmarks WITH profile_id (takes else/skip branch)
        conn.execute("CREATE TABLE session_bookmarks (profile_id TEXT PRIMARY KEY, payload_json TEXT, updated_at REAL)")

        mig_v3.apply(conn)
        rows = conn.execute("SELECT profile_id, track_id, offset_ms FROM lyrics_offsets").fetchall()
        assert len(rows) == 1
        assert rows[0]["profile_id"] == "default"
        assert rows[0]["offset_ms"] == 50

        # Running again when offline_mutation_outbox already has profile_id
        mig_v3.apply(conn)
        assert mig_v3._table_has_column(conn, "offline_mutation_outbox", "profile_id") is True
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# paths.py
# ---------------------------------------------------------------------------


def test_paths_resolve_allowed_user_dir_validation_errors(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="non-empty"):
        paths.resolve_allowed_user_dir("   ")
    with pytest.raises(ValueError, match="does not exist"):
        paths.resolve_allowed_user_dir(str(tmp_path / "missing"), allowed_roots=(tmp_path,), must_exist=True)
    f = tmp_path / "not_a_dir.txt"
    f.write_text("x", encoding="utf-8")
    with pytest.raises(ValueError, match="not a directory"):
        paths.resolve_allowed_user_dir(str(f), allowed_roots=(tmp_path,), must_exist=True)


# ---------------------------------------------------------------------------
# process.py
# ---------------------------------------------------------------------------


def test_process_build_deck_command_rejects_invalid_args() -> None:
    with pytest.raises(ValueError, match="Invalid command arguments"):
        process._build_deck_command(["ok", "bad\x00arg"])
    with pytest.raises(ValueError, match="Invalid command arguments"):
        process._build_deck_command([])


# ---------------------------------------------------------------------------
# subsystems.py
# ---------------------------------------------------------------------------


def test_subsystems_register_and_toggle_all_branches() -> None:
    plugin = SimpleNamespace(
        _equalizer_manager=None,
        _dock_switcher=None,
        _power_governor=None,
        _spectrum_analyzer=None,
        _soundtrack_manager=None,
        _mpris_bridge=None,
        _stats_tracker=None,
        _backup_manager=None,
        _input_watcher=None,
        _sleep_timer_manager=SimpleNamespace(start=AsyncMock(), stop=AsyncMock()),
        _on_controller_input_event=MagicMock(),
        _ctx=AppContext(settings={}),
        _settings={"gamepad_chords_enabled": True, "desktop_chords_opt_in": False},
    )
    reg = FeatureRegistry(plugin._ctx)
    subsystems.register_all_subsystems(plugin, reg)

    async def _exercise() -> None:
        # Call stop hooks when managers are None (hits False branches)
        for fid in ("equalizer", "dock", "eco", "spectrum", "soundtrack", "mpris", "stats", "backup", "input_chords"):
            stop_fn = reg._entries[fid].stop_fn
            assert stop_fn is not None
            await reg._invoke_hook(stop_fn)

        # Call start hooks with pre-existing fake managers (skips creation branches)
        plugin._equalizer_manager = SimpleNamespace(cleanup_stale_process=AsyncMock(), unload=AsyncMock())
        plugin._dock_switcher = SimpleNamespace(start=MagicMock(), stop=AsyncMock())
        plugin._power_governor = SimpleNamespace(start=MagicMock(), stop=AsyncMock())
        plugin._spectrum_analyzer = SimpleNamespace(stop=AsyncMock())
        plugin._mpris_bridge = SimpleNamespace(start=AsyncMock(), stop=AsyncMock())
        plugin._stats_tracker = SimpleNamespace(flush=MagicMock())
        plugin._backup_manager = SimpleNamespace(_stats_tracker=None)
        plugin._input_watcher = SimpleNamespace(
            set_enabled=MagicMock(),
            start=AsyncMock(),
            stop=AsyncMock(),
        )

        for fid in ("equalizer", "dock", "eco", "spectrum", "mpris", "stats", "backup", "input_chords"):
            start_fn = reg._entries[fid].start_fn
            assert start_fn is not None
            await reg._invoke_hook(start_fn)

        assert plugin._backup_manager._stats_tracker is plugin._stats_tracker

    asyncio.run(_exercise())


# ---------------------------------------------------------------------------
# supervisor.py
# ---------------------------------------------------------------------------


def test_supervisor_and_process_termination_branches(monkeypatch: pytest.MonkeyPatch) -> None:
    # _is_process_exited with None, returncode=None and poll=None
    assert supervisor._is_process_exited(None) is True
    assert supervisor._is_process_exited(SimpleNamespace(returncode=None, poll=None)) is False

    # terminate_process_tree when killpg is not sent and process has non-callable kill
    class _StubProc:
        returncode = None
        pid = -1

        def poll(self) -> None:
            return None

        def terminate(self) -> None:
            pass

        def kill(self) -> None:
            pass

        def wait(self) -> None:
            raise TimeoutError("wait timed out")

    async def _run_term() -> None:
        calls = 0

        async def _fake_wait(proc: object, timeout: float) -> None:
            nonlocal calls
            calls += 1
            if calls == 1:
                raise TimeoutError()

        monkeypatch.setattr(supervisor, "_wait_process", _fake_wait)
        await supervisor.terminate_process_tree(_StubProc(), timeout=0.05)

    asyncio.run(_run_term())

    # TaskSupervisor edge cases
    async def _run_sup() -> None:
        sup = TaskSupervisor()
        assert sup.is_running is False
        assert sup.cancel_task("missing") is False
        # Spawn before start queues in _pending
        queued = sup.spawn("queued", lambda: asyncio.sleep(0))
        assert queued is None
        await sup.start()
        assert sup.is_running is True
        # Start when already running is a no-op
        await sup.start()
        # Task that raises unhandled exception with restart=False
        async def _boom() -> None:
            raise RuntimeError("task boom")

        sup.spawn("boom", _boom, restart=False)
        await asyncio.sleep(0)
        # spawn_supervised resolving via target directly, plugin, and ctx
        assert supervisor._resolve_supervisor(sup) is sup
        assert supervisor._resolve_supervisor(SimpleNamespace(supervisor=sup)) is sup
        assert supervisor._resolve_supervisor(SimpleNamespace(_plugin=SimpleNamespace(_supervisor=sup))) is sup
        assert (
            supervisor._resolve_supervisor(
                SimpleNamespace(_plugin=SimpleNamespace(_supervisor=None, _ctx=SimpleNamespace(supervisor=sup)))
            )
            is sup
        )
        assert supervisor._resolve_supervisor(SimpleNamespace(_plugin=SimpleNamespace(_supervisor=None, _ctx=None))) is None
        spawn_supervised(SimpleNamespace(), "standalone", lambda: asyncio.sleep(0))
        await asyncio.sleep(0)
        await sup.shutdown(timeout=1.0)
        assert sup.is_running is False

    asyncio.run(_run_sup())
    # Keep unused imports checked via reload sanity? No, just verify module present
    assert importlib.import_module("py_modules.core.supervisor") is supervisor
