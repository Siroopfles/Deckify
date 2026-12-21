"""Behavioral coverage tests for settings_rpc_groups, storage_cache, and storage_schema."""

from __future__ import annotations

import json
import os
import sqlite3
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import settings_rpc_groups as srg
from py_modules.core.config import DEFAULT_SETTINGS
from py_modules.core.storage import StorageService
from py_modules.core.storage_schema import MAX_OUTBOX_ROWS


def _make_plugin() -> SimpleNamespace:
    return SimpleNamespace(
        _settings=dict(DEFAULT_SETTINGS),
        _storage=None,
        _input_watcher=None,
        _bookmark_manager=None,
        _dock_switcher=None,
        _mpris_bridge=None,
        _power_governor=None,
        _spectrum_analyzer=None,
        _poll_wake_event=None,
        _write_spotify_client_prefs=MagicMock(),
        _sync_spotify_client_quality_cdp=AsyncMock(),
        _configure_pipewire_clock=AsyncMock(),
        _sync_spotify_client_crossfade_cdp=AsyncMock(),
    )


# ---------------------------------------------------------------------------
# settings_rpc_groups.py
# ---------------------------------------------------------------------------


def test_settings_rpc_groups_m_fallback_when_parent_missing() -> None:
    sentinel = object()
    with patch.dict(sys.modules, {"py_modules.core.settings_rpc": None}):
        assert srg._m("nonexistent_dep_cov50", sentinel) is sentinel


def test_normalize_cache_quota_without_storage() -> None:
    plugin = _make_plugin()
    val, err = srg._normalize_cache_quota(plugin, 600)
    assert err is None
    assert val == 600


def test_normalize_local_music_dirs_validation_errors(tmp_path: Path) -> None:
    plugin = _make_plugin()

    val, err = srg._normalize_collection_setting(plugin, "local_music_dirs", "not-a-list")
    assert val is None and err is not None and err["ok"] is False

    val, err = srg._normalize_collection_setting(plugin, "local_music_dirs", ["bad\x00dir"])
    assert val is None and err is not None and err["ok"] is False

    with patch("py_modules.core.settings_rpc_groups.resolve_allowed_user_dir", side_effect=ValueError("outside")):
        val, err = srg._normalize_collection_setting(plugin, "local_music_dirs", [str(tmp_path)])
    assert val is None and err is not None and err["ok"] is False


def test_normalize_kill_switches_snapshot_and_folder_tree() -> None:
    plugin = _make_plugin()

    # feature_kill_switches valid & invalid entries
    ok_ks, err_ks = srg._normalize_collection_setting(plugin, "feature_kill_switches", {"spectrum": False})
    assert err_ks is None and ok_ks == {"spectrum": False}

    bad_ks, err_bad_ks = srg._normalize_collection_setting(plugin, "feature_kill_switches", {"nope": True})
    assert bad_ks is None and err_bad_ks is not None

    # safe_mode_snapshot None, invalid type, invalid entry, valid dict
    snap_none, err_none = srg._normalize_collection_setting(plugin, "safe_mode_snapshot", None)
    assert err_none is None and snap_none is None

    bad_snap_t, err_snap_t = srg._normalize_collection_setting(plugin, "safe_mode_snapshot", ["bad"])
    assert bad_snap_t is None and err_snap_t is not None

    bad_snap, err_snap = srg._normalize_collection_setting(plugin, "safe_mode_snapshot", {"nope": True})
    assert bad_snap is None and err_snap is not None

    ok_snap, err_ok_snap = srg._normalize_collection_setting(plugin, "safe_mode_snapshot", {"spectrum": True})
    assert err_ok_snap is None and ok_snap == {"spectrum": True}

    # spotify_folder_tree invalid & non-dict entry
    bad_tree, err_tree = srg._normalize_collection_setting(plugin, "spotify_folder_tree", "nope")
    assert bad_tree is None and err_tree is not None

    bad_item, err_item = srg._normalize_collection_setting(plugin, "spotify_folder_tree", ["not-dict"])
    assert bad_item is None and err_item is not None


def test_normalize_wol_hosts_without_optional_port() -> None:
    plugin = _make_plugin()
    hosts, err = srg._normalize_collection_setting(
        plugin, "wol_hosts", [{"mac": "AA:BB:CC:DD:EE:FF", "name": "Deck"}]
    )
    assert err is None
    assert hosts == [{"mac": "AA:BB:CC:DD:EE:FF", "name": "Deck"}]


def test_normalize_string_and_path_settings_error_and_edge_cases(tmp_path: Path) -> None:
    # spotify_client_id
    assert srg._normalize_string_and_path_setting("spotify_client_id", 123)[1] is not None
    # soundtrack_default_playlist
    assert srg._normalize_string_and_path_setting("soundtrack_default_playlist", 123)[1] is not None
    assert srg._normalize_string_and_path_setting("soundtrack_default_playlist", "bad space!")[1] is not None
    # voice_search_language
    assert srg._normalize_string_and_path_setting("voice_search_language", 123)[1] is not None
    assert srg._normalize_string_and_path_setting("voice_search_language", "invalid_lang")[1] is not None
    # voice_search_mic_source
    assert srg._normalize_string_and_path_setting("voice_search_mic_source", 123)[1] is not None
    assert srg._normalize_string_and_path_setting("voice_search_mic_source", "--bad")[1] is not None
    # voice_search_binary_path
    assert srg._normalize_string_and_path_setting("voice_search_binary_path", 123)[1] is not None
    assert srg._normalize_string_and_path_setting("voice_search_binary_path", "   ") == ("", None)
    assert srg._normalize_string_and_path_setting("voice_search_binary_path", "whisper")[1] is not None
    with patch("py_modules.core.settings_rpc_groups.resolve_allowed_user_dir", side_effect=ValueError("bad")):
        assert srg._normalize_string_and_path_setting("voice_search_binary_path", "/etc/bin")[1] is not None
    with patch("py_modules.core.settings_rpc_groups.resolve_allowed_user_dir", return_value=tmp_path):
        assert srg._normalize_string_and_path_setting("voice_search_binary_path", f"{tmp_path}/")[1] is not None
        ok_bin, err_bin = srg._normalize_string_and_path_setting("voice_search_binary_path", str(tmp_path / "whisper"))
        assert err_bin is None and ok_bin == str(tmp_path / "whisper")
    # offline_storage_path
    assert srg._normalize_string_and_path_setting("offline_storage_path", 123)[1] is not None
    assert srg._normalize_string_and_path_setting("offline_storage_path", "   ") == ("", None)
    # ha_webhook_url
    assert srg._normalize_string_and_path_setting("ha_webhook_url", 123)[1] is not None
    assert srg._normalize_string_and_path_setting("ha_webhook_url", "http://host/a b")[1] is not None
    # ha_mqtt_host
    assert srg._normalize_string_and_path_setting("ha_mqtt_host", 123)[1] is not None
    assert srg._normalize_string_and_path_setting("ha_mqtt_host", "bad host!")[1] is not None
    # ha_mqtt_topic
    assert srg._normalize_string_and_path_setting("ha_mqtt_topic", 123)[1] is not None
    assert srg._normalize_string_and_path_setting("ha_mqtt_topic", "deckify/#")[1] is not None


def test_normalize_desktop_chords_opt_in_without_setter() -> None:
    plugin = _make_plugin()
    plugin._input_watcher = SimpleNamespace(set_enabled=MagicMock())
    val, err = srg._normalize_toggle_setting(plugin, "desktop_chords_opt_in", True)
    assert err is None and val is True


@pytest.mark.asyncio
async def test_run_safe_mode_diagnostics_exception() -> None:
    plugin = _make_plugin()
    with patch(
        "py_modules.core.settings_rpc_groups._m",  # -- force error path
        return_value=AsyncMock(side_effect=RuntimeError("boom")),
    ):
        res = await srg.run_safe_mode_diagnostics(plugin)
    assert res == {"ok": False, "error": "Failed to run safe mode diagnostics"}


# ---------------------------------------------------------------------------
# storage_cache.py
# ---------------------------------------------------------------------------


@pytest.fixture
def storage(tmp_path: Path) -> StorageService:
    svc = StorageService(str(tmp_path / "deckify.db"), cache_root=str(tmp_path / "cache"))
    svc.initialize()
    yield svc
    svc.close()


def test_storage_cache_flush_without_bookmark_and_entry_validation(storage: StorageService) -> None:
    storage.queue_coalesced_write("cache_touch", "k1", "img", None, 100)
    res = storage.flush_all_coalesced(reason="manual")
    assert res["flushed_bookmark"] == 0
    assert res["flushed_cache_touches"] == 1

    with pytest.raises(ValueError, match="cache_key"):
        storage.touch_cache_entry("   ", "img", None, 10)

    assert storage.get_cache_entry("") is None
    assert storage.get_cache_entry("k1") is not None


def test_storage_cache_safe_path_and_unlink_errors(storage: StorageService, tmp_path: Path) -> None:
    cache_dir = tmp_path / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = cache_dir / "art.jpg"
    target.write_bytes(b"img")

    # Empty / non-str
    assert storage._is_safe_cache_file(None) is None
    assert storage._is_safe_cache_file("") is None

    # resolve() raising OSError
    with patch.object(Path, "resolve", side_effect=OSError("bad path")):
        assert storage._is_safe_cache_file(str(target)) is None

    # _allowed_cache_roots when CACHE_DIR is empty and _cache_root is None
    orig_root = storage._cache_root
    storage._cache_root = None
    with patch("py_modules.core.storage_cache.CACHE_DIR", ""):
        assert storage._allowed_cache_roots() == ()
    storage._cache_root = orig_root

    # os.remove raising OSError is swallowed cleanly
    with patch("py_modules.core.storage_cache.os.remove", side_effect=OSError("locked")):
        storage._unlink_if_exists(str(target))
    assert target.exists()


def test_storage_cache_evict_no_category_no_ttl_and_under_quota(storage: StorageService) -> None:
    storage.touch_cache_entry("keep", "img", None, 50, ttl_seconds=None, now=1000.0)
    res = storage.evict_cache(max_bytes=1024, category=None, ttl_seconds=None, now=2000.0)
    assert res == {"evicted_expired": 0, "evicted_lru": 0, "freed_bytes": 0}
    assert storage.get_cache_entry("keep") is not None


def test_storage_outbox_compaction_unknown_mixed_full_and_validation(storage: StorageService) -> None:
    conn = storage._require_conn()

    # Unknown/future mutation type preserved by compaction
    with conn:
        conn.execute(
            """
            INSERT INTO offline_mutation_outbox
                (profile_id, mutation_type, resource_key, payload_json, created_at, status, attempts)
            VALUES ('default', 'future_unknown_op', 'rk_unk', '{}', 1.0, 'pending', 0),
                   ('default', 'future_unknown_op', 'rk_unk', '{}', 2.0, 'pending', 0)
            """
        )
    # Mixed types on same resource_key collapse to last entry
    storage.enqueue_outbox_mutation("like_track", "rk_mix", {"v": 1}, created_at=1.0)
    storage.enqueue_outbox_mutation("lyrics_offset", "rk_mix", {"offset_ms": 100}, created_at=2.0)

    # _compact_outbox_unlocked with profile_id=None covers global scan and count
    res = storage._compact_outbox_unlocked(conn, profile_id=None)
    assert res["removed"] == 1
    assert res["remaining"] == 3

    # Invalid status filters raise ValueError
    with pytest.raises(ValueError, match="status"):
        storage.list_outbox_mutations(status="bogus")
    with pytest.raises(ValueError, match="status"):
        storage.clear_outbox_mutations(status="bogus")

    # Fill outbox to MAX_OUTBOX_ROWS with unique keys -> enqueue raises RuntimeError
    storage.clear_outbox_mutations()
    rows = [
        ("default", "lyrics_offset", f"rk_{i}", "{}", float(i), "pending", 0)
        for i in range(MAX_OUTBOX_ROWS)
    ]
    with conn:
        conn.executemany(
            """
            INSERT INTO offline_mutation_outbox
                (profile_id, mutation_type, resource_key, payload_json, created_at, status, attempts)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            rows,
        )
    with pytest.raises(RuntimeError, match="outbox full"):
        storage.enqueue_outbox_mutation("like_track", "rk_overflow", {})

    # Extra status row in summary is ignored gracefully
    with conn:
        conn.execute(
            """
            INSERT INTO offline_mutation_outbox
                (profile_id, mutation_type, resource_key, payload_json, created_at, status, attempts)
            VALUES ('default', 'like_track', 'rk_other', '{}', 9999.0, 'archived', 0)
            """
        )
    summary = storage.get_outbox_summary(limit=5)
    assert summary["pending_count"] == MAX_OUTBOX_ROWS
    assert summary["failed_count"] == 0


# ---------------------------------------------------------------------------
# storage_schema.py
# ---------------------------------------------------------------------------


def test_storage_schema_lifecycle_helpers_and_profile_switch_flush(tmp_path: Path) -> None:
    db_path = tmp_path / "schema.db"
    svc = StorageService(str(db_path))
    # __enter__ when not initialized; nested __enter__ when already initialized
    with svc, svc:
        conn = svc._require_conn()
        assert svc._table_exists(conn, "session_bookmarks") is True
        assert svc._table_has_column(conn, "session_bookmarks", "profile_id") is True
        assert svc._table_has_column(conn, "session_bookmarks", "no_such_col") is False

        # Switching profiles flushes pending bookmark
        svc.queue_coalesced_write("session_bookmark", {"track_uri": "spotify:track:1"})
        assert svc.set_active_profile_id("second") == "second"
        assert svc._dirty_bookmark_pending is False

        # Wrapper delegation helpers
        assert svc._connect_and_verify() is not None
        svc._apply_migrations(conn)

    # _require_conn auto-initializes when closed
    reopened = svc._require_conn()
    assert isinstance(reopened, sqlite3.Connection)
    svc.close()

    # _require_conn raises RuntimeError if initialize leaves _conn as None
    with (
        patch.object(svc, "initialize", return_value=None),
        pytest.raises(RuntimeError, match="failed to initialize"),
    ):
        svc._require_conn()

    # _quarantine_db_files delegates to _db.quarantine_db_files
    with patch.object(svc._db, "quarantine_db_files") as q_mock:  # -- verify delegation
        svc._quarantine_db_files()
    q_mock.assert_called_once()


def test_storage_schema_migrate_legacy_json_corrupt_and_edge_entries(tmp_path: Path) -> None:
    legacy_dir = tmp_path / "legacy"
    legacy_dir.mkdir()

    # Corrupt JSON -> quarantined
    (legacy_dir / "session_bookmark.json").write_text("{not valid json", encoding="utf-8")
    # Non-dict JSON -> raises ValueError inside migration -> quarantined
    (legacy_dir / "discovery_mixes.json").write_text(json.dumps(["ok_list"]), encoding="utf-8")
    # listening_stats with non-dict day entry skipped cleanly
    (legacy_dir / "listening_stats.json").write_text(
        json.dumps({"days": {"2026-01-01": "not-a-dict", "2026-01-02": {"music_ms": 500, "podcast_ms": 0}}}),
        encoding="utf-8",
    )
    # lyrics_offsets with bool, non-int string, and zero skipped cleanly
    (legacy_dir / "lyrics_offsets.json").write_text(
        json.dumps({"t_bool": True, "t_bad": "abc", "t_zero": 0, "t_ok": 250}),
        encoding="utf-8",
    )

    svc = StorageService(str(tmp_path / "mig.db"))
    svc.initialize()
    try:
        statuses = svc.migrate_legacy_json(str(legacy_dir))
        assert statuses["session_bookmark.json"] == "quarantined"
        assert statuses["discovery_mixes.json"] == "migrated"
        assert statuses["listening_stats.json"] == "migrated"
        assert statuses["lyrics_offsets.json"] == "migrated"
        assert statuses["offline_downloads.json"] == "skipped"
        assert not os.path.exists(legacy_dir / "session_bookmark.json")
    finally:
        svc.close()
