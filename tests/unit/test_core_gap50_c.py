"""Phase 50-19 coverage gap tests for resilience, settings_rpc*, and storage* (batch C)."""

from __future__ import annotations

import asyncio
import json
import sqlite3
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import (
    config,
    resilience,
    settings_rpc,
    settings_rpc_groups,
    storage,
    storage_schema,
)
from py_modules.core.resilience import SessionBookmarkManager
from py_modules.core.storage import StorageService

# ---------------------------------------------------------------------------
# resilience.py
# ---------------------------------------------------------------------------


def test_resilience_probe_format_and_bookmark_branches(tmp_path: Path) -> None:
    # _probe_network_sync when socket.create_connection is a mock
    mock_conn = MagicMock()
    with patch("py_modules.core.resilience.socket.create_connection", return_value=mock_conn) as mock_sc:
        assert resilience._probe_network_sync() is True
    mock_sc.assert_called_once()
    mock_conn.close.assert_called_once()

    # _format_track_uri with empty/whitespace and valid/normalized id
    assert resilience._format_track_uri("   ") == ""
    assert resilience._format_track_uri("spotify:track:") == ""
    assert resilience._format_track_uri("spotify:track:4uLU6hMCjMI75M1A2tKUQC") == (
        "spotify:track:4uLU6hMCjMI75M1A2tKUQC"
    )

    # SessionBookmarkManager load/write/clear
    bm_file = tmp_path / "bookmark.json"
    bm_file.write_text(json.dumps({"track_uri": "spotify:track:"}), encoding="utf-8")
    plugin = SimpleNamespace(
        _settings={},
        _storage=None,
        _ctx=SimpleNamespace(save_settings=None),
        _is_librespot_running=lambda: True,
        _last_event={"event": "playing"},
    )
    mgr = SessionBookmarkManager(plugin, bookmark_file=str(bm_file))
    assert mgr.load_bookmark() is None

    # Corrupt JSON triggers exception branch
    bm_file.write_text("{corrupt", encoding="utf-8")
    assert mgr.load_bookmark() is None

    # Write bookmark atomic OSError branch
    with patch("py_modules.core.resilience.os.replace", side_effect=OSError("disk full")):
        mgr._write_bookmark_atomic({"track_uri": "spotify:track:4uLU6hMCjMI75M1A2tKUQC"})
    assert mgr._bookmark is None

    # Flush snapshot with existing bookmark writes it
    mgr._bookmark = {"track_uri": "spotify:track:4uLU6hMCjMI75M1A2tKUQC", "position_ms": 10}
    res = mgr.flush_snapshot()
    assert res is not None and res["position_ms"] == 10

    # on_onevent with session_disconnected and track_changed/seeked
    asyncio.run(mgr.on_onevent({"event": "session_disconnected"}))
    assert mgr._network_lost_session is True
    asyncio.run(mgr.on_onevent({"event": "seeked", "track_id": "4uLU6hMCjMI75M1A2tKUQC", "position_ms": 500}))
    assert mgr._bookmark["position_ms"] == 500

    # on_poll_network_result recovery after wifi drop
    mgr._network_lost_session = False
    mgr._wifi_drop_started_at = 1.0
    grace_res = asyncio.run(mgr.on_poll_network_result(True))
    assert grace_res is not None and grace_res["ok"] is True

    # _notify_travel_mode_changed when callback returns coroutine outside running loop
    async def _cb(state: dict[str, object]) -> None:
        return None

    mgr._on_travel_mode_changed = _cb
    mgr.set_manual_travel_mode(True)
    assert mgr.travel_mode_enabled is True

    # emit_status handles decky.emit raising
    with patch("py_modules.core.resilience.decky.emit", side_effect=RuntimeError("emit fail")):
        asyncio.run(mgr.emit_status())


def test_resilience_network_wait_and_player_fetch(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(
        _settings={"audio_backend": "librespot"},
        _access_token="tok",
        _ensure_token=AsyncMock(return_value="refreshed"),
        _fetch_current_player=AsyncMock(return_value={"is_playing": True}),
    )
    mgr = SessionBookmarkManager(plugin, bookmark_file=str(tmp_path / "bm.json"))
    assert asyncio.run(mgr._fetch_current_player("tok")) == {"is_playing": True}

    # _wait_for_network_and_token with no _ensure_token attr
    plugin2 = SimpleNamespace(_settings={}, _access_token="abc")
    mgr2 = SessionBookmarkManager(plugin2, bookmark_file=str(tmp_path / "bm2.json"))
    monkeypatch.setattr(resilience, "_exec", AsyncMock(return_value=True))
    assert asyncio.run(mgr2._wait_for_network_and_token()) == "abc"


# ---------------------------------------------------------------------------
# settings_rpc.py
# ---------------------------------------------------------------------------


def test_settings_rpc_storage_and_backup_error_branches(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # _scan_cache_dir skips symlinks and handles OSError
    d = tmp_path / "scan"
    d.mkdir()
    real_f = d / "file.bin"
    real_f.write_bytes(b"abc")
    sym_f = d / "sym.bin"
    sym_f.symlink_to(real_f)
    res = settings_rpc._scan_cache_dir(str(d))
    assert res == {"bytes": 3, "files": 1}

    with patch("py_modules.core.settings_rpc.os.scandir", side_effect=OSError("perm")):
        assert settings_rpc._scan_cache_dir(str(d)) == {"bytes": 0, "files": 0}

    # get_storage_usage with voice_models error fallback
    plugin = SimpleNamespace(_settings={"offline_storage_path": str(tmp_path)})
    monkeypatch.setattr(settings_rpc, "_image_cache_dir", lambda: str(d))
    monkeypatch.setattr(settings_rpc, "_lyrics_cache_dir", lambda: str(d))
    monkeypatch.setattr(settings_rpc, "_spotify_cache_dirs", lambda: [str(d)])
    usage = asyncio.run(settings_rpc.get_storage_usage(plugin))
    assert usage["ok"] is True

    # clear_image_cache with storage index cleanup error
    class _BadStorage:
        _lock = MagicMock()

        def _require_conn(self) -> sqlite3.Connection:
            raise RuntimeError("db err")

    plugin_img = SimpleNamespace(_storage=_BadStorage())
    monkeypatch.setattr(settings_rpc, "_clear_dir_safely", lambda path: (1, 3, [str(real_f)]))
    clr = asyncio.run(settings_rpc.clear_image_cache(plugin_img))
    assert clr["ok"] is True

    # clear_spotify_cache error path
    monkeypatch.setattr(settings_rpc, "_exec", AsyncMock(side_effect=RuntimeError("boom")))
    assert asyncio.run(settings_rpc.clear_spotify_cache(plugin))["ok"] is False

    # get_decky_health when socket probe raises
    health = asyncio.run(settings_rpc.get_decky_health(plugin))
    assert health["ok"] is True and health["cef_cdp_reachable"] is False

    # backup error paths when manager is None
    assert asyncio.run(settings_rpc.preview_profile_backup(plugin, "f.json"))["ok"] is False
    assert asyncio.run(settings_rpc.list_profile_backups(plugin))["ok"] is False
    assert asyncio.run(settings_rpc.create_profile_backup(plugin))["ok"] is False


# ---------------------------------------------------------------------------
# settings_rpc_groups.py
# ---------------------------------------------------------------------------


def test_settings_rpc_groups_validation_error_branches(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(_settings={})

    # local_music_dirs invalid path raises ValueError inside resolve_allowed_user_dir
    val, err = settings_rpc_groups._normalize_collection_setting(plugin, "local_music_dirs", ["/etc/passwd"])
    assert val is None and err is not None

    # safe_mode_snapshot non-bool entry
    val, err = settings_rpc_groups._normalize_collection_setting(
        plugin, "safe_mode_snapshot", {"spectrum": "not-bool"}
    )
    assert val is None and err is not None

    # spotify_client_id invalid format
    val, err = settings_rpc_groups._normalize_string_and_path_setting("spotify_client_id", "bad id!")
    assert val is None and err is not None

    # soundtrack_default_playlist invalid format
    val, err = settings_rpc_groups._normalize_string_and_path_setting("soundtrack_default_playlist", "bad uri!!")
    assert val is None and err is not None

    # voice_search_language invalid
    val, err = settings_rpc_groups._normalize_string_and_path_setting("voice_search_language", "invalid_lang_12345")
    assert val is None and err is not None

    # voice_search_binary_path with no parent dir
    val, err = settings_rpc_groups._normalize_string_and_path_setting("voice_search_binary_path", "whisper")
    assert val is None and err is not None

    # voice_search_binary_path outside allowed roots
    val, err = settings_rpc_groups._normalize_string_and_path_setting("voice_search_binary_path", "/etc/whisper")
    assert val is None and err is not None

    # offline_storage_path outside allowed roots
    val, err = settings_rpc_groups._normalize_string_and_path_setting("offline_storage_path", "/etc/offline")
    assert val is None and err is not None

    # run_safe_mode_diagnostics exception branch
    monkeypatch.setattr(settings_rpc_groups, "_exec", AsyncMock(side_effect=RuntimeError("diag boom")))
    res = asyncio.run(settings_rpc_groups.run_safe_mode_diagnostics(plugin))
    assert res["ok"] is False


# ---------------------------------------------------------------------------
# storage.py / storage_cache.py / storage_schema.py
# ---------------------------------------------------------------------------


def test_storage_and_cache_edge_branches(tmp_path: Path) -> None:
    db_file = tmp_path / "storage.db"
    svc = StorageService(str(db_file), cache_root=str(tmp_path / "cache"))
    try:
        # __getattr__ unknown attribute
        with pytest.raises(AttributeError):
            _ = storage.NONEXISTENT_ATTR
        assert storage._ACTIVE_STORAGE is storage_schema._ACTIVE_STORAGE

        svc.initialize()
        # save_stats_payload skips non-dict day values
        svc.save_stats_payload({"days": {"2026-01-01": "not-a-dict", "2026-01-02": {"music_ms": 100}}})
        loaded = svc.get_stats_payload()
        assert "2026-01-02" in loaded["days"]

        # get_session_bookmark with non-dict JSON returns None
        conn = svc._require_conn()
        with conn:
            conn.execute(
                "INSERT OR REPLACE INTO session_bookmarks (profile_id, payload_json, updated_at) "
                "VALUES (?, ?, ?)",
                ("default", "[1, 2, 3]", 1.0),
            )
        assert svc.get_session_bookmark() is None

        # delete_profile_data rejects empty profile_id
        with pytest.raises(ValueError, match="non-empty"):
            svc.delete_profile_data("   ")

        # get_queue_metadata with invalid JSON returns None
        with conn:
            conn.execute(
                "INSERT OR REPLACE INTO queue_metadata (key, payload_json, updated_at) VALUES (?, ?, ?)",
                ("bad_json", "{oops", 1.0),
            )
        assert svc.get_queue_metadata("bad_json") is None
        assert svc.get_queue_metadata("") is None

        # set_queue_metadata rejects empty key
        with pytest.raises(ValueError, match="non-empty"):
            svc.set_queue_metadata("", {"a": 1})

        # delete_queue_metadata empty key is a safe no-op
        svc.delete_queue_metadata("")

        # storage_cache: _is_safe_cache_file rejects symlink and non-file
        cache_dir = tmp_path / "cache"
        cache_dir.mkdir(exist_ok=True)
        real_c = cache_dir / "a.bin"
        real_c.write_bytes(b"123")
        sym_c = cache_dir / "sym.bin"
        sym_c.symlink_to(real_c)
        assert svc._is_safe_cache_file(str(sym_c)) is None
        assert svc._is_safe_cache_file(str(cache_dir)) is None
        assert svc._is_safe_cache_file(None) is None

        # evict_cache when category is empty / total_bytes <= limit
        ev = svc.evict_cache(max_bytes=1024 * 1024, category="images")
        assert ev["freed_bytes"] == 0

        # storage_schema: __enter__ when already initialized
        with svc as same:
            assert same is svc
    finally:
        svc.close()

    # Keep config referenced for lint clarity
    assert isinstance(config.DEFAULT_SETTINGS, dict)
