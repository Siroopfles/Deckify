"""Unit tests for SQLite schema v3 profile isolation, local_tracks, backup redaction, and Factory Reset."""

from __future__ import annotations

import asyncio
import json
import sqlite3
import types
import zipfile
from pathlib import Path

from py_modules.core.privacy import (
    export_diagnostics_zip,
    factory_reset,
    get_local_data_inventory,
)
from py_modules.core.profiles import ProfileManager
from py_modules.core.storage import SCHEMA_VERSION, StorageService
from py_modules.features.backup import REDACTED_SETTING_KEYS, ProfileBackupManager


def _create_v2_database(db_path: Path) -> None:
    """Create a realistic schema v2 SQLite database with pre-existing rows."""
    conn = sqlite3.connect(str(db_path))
    with conn:
        conn.execute(
            "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at REAL NOT NULL)"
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
            CREATE TABLE lyrics_offsets (
                track_id TEXT PRIMARY KEY,
                offset_ms INTEGER NOT NULL,
                updated_at REAL NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE queue_metadata (
                key TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE session_bookmarks (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                payload_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE cache_index (
                cache_key TEXT PRIMARY KEY,
                category TEXT NOT NULL,
                file_path TEXT,
                size_bytes INTEGER NOT NULL,
                last_accessed_at REAL NOT NULL,
                expires_at REAL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE offline_mutation_outbox (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                mutation_type TEXT NOT NULL,
                resource_key TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                created_at REAL NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                attempts INTEGER NOT NULL DEFAULT 0,
                last_error TEXT,
                http_status INTEGER
            )
            """
        )
        conn.execute("INSERT INTO schema_migrations (version, applied_at) VALUES (1, 1000.0)")
        conn.execute("INSERT INTO schema_migrations (version, applied_at) VALUES (2, 1001.0)")
        conn.execute(
            "INSERT INTO listening_stats_daily VALUES (?, ?, ?, ?, ?)",
            ("2026-12-01", 60000, 10000, json.dumps({"music_ms": 60000, "podcast_ms": 10000}), 1002.0),
        )
        conn.execute("INSERT INTO lyrics_offsets VALUES (?, ?, ?)", ("track_legacy", 250, 1002.0))
        conn.execute(
            "INSERT INTO session_bookmarks VALUES (1, ?, ?)",
            (json.dumps({"track_uri": "spotify:track:legacy", "position_ms": 42000}), 1002.0),
        )
        conn.execute(
            """
            INSERT INTO offline_mutation_outbox
                (mutation_type, resource_key, payload_json, created_at, status, attempts)
            VALUES ('like_track', 'track_legacy', '{}', 1002.0, 'pending', 0)
            """
        )
    conn.close()


class TestStorageV2ToV3Migration:
    def test_v2_to_v3_migration_preserves_existing_rows_under_default(self, tmp_path: Path) -> None:
        db_path = tmp_path / "deckify.db"
        _create_v2_database(db_path)

        assert SCHEMA_VERSION >= 3
        with StorageService(str(db_path)) as store:
            assert "local_tracks" in store.list_tables()
            assert store.get_lyrics_offset("track_legacy") == 250
            assert store.get_lyrics_offset("track_legacy", profile_id="default") == 250
            stats = store.get_stats_payload()
            assert "2026-12-01" in stats["days"]
            assert stats["days"]["2026-12-01"]["music_ms"] == 60000
            bookmark = store.get_session_bookmark()
            assert bookmark is not None
            assert bookmark["track_uri"] == "spotify:track:legacy"
            outbox = store.list_outbox_mutations()
            assert len(outbox) == 1
            assert outbox[0]["profile_id"] == "default"
            assert outbox[0]["resource_key"] == "track_legacy"


class TestLocalTracksCrud:
    def test_upsert_index_list_filter_and_delete(self, tmp_path: Path) -> None:
        with StorageService(str(tmp_path / "deckify.db")) as store:
            count = store.upsert_local_tracks(
                [
                    {
                        "path": "/music/a/01.mp3",
                        "root_dir": "/music",
                        "title": "Midnight Drive",
                        "artist": "Synthwave",
                        "album": "Night Run",
                        "track_number": 1,
                        "year": 2024,
                        "duration_ms": 180000,
                        "format": "mp3",
                        "size_bytes": 4096000,
                        "mtime": 1700000001.5,
                        "cover_key": "a" * 64,
                    },
                    {
                        "path": "/music/b/02.flac",
                        "root_dir": "/music",
                        "title": "Morning Coffee",
                        "artist": "LoFi Beats",
                        "album": "Calm Days",
                        "track_number": 2,
                        "year": 2025,
                        "duration_ms": 210000,
                        "format": "flac",
                        "size_bytes": 18000000,
                        "mtime": 1700000002.0,
                        "cover_key": None,
                    },
                ]
            )
            assert count == 2

            idx = store.get_local_tracks_index()
            assert idx["/music/a/01.mp3"] == (1700000001.5, 4096000)
            assert idx["/music/b/02.flac"] == (1700000002.0, 18000000)

            all_tracks = store.list_local_tracks()
            assert len(all_tracks) == 2

            filtered = store.list_local_tracks("midnight")
            assert len(filtered) == 1
            assert filtered[0]["title"] == "Midnight Drive"

            deleted = store.delete_local_tracks_by_paths(["/music/a/01.mp3"])
            assert deleted == 1
            assert len(store.list_local_tracks()) == 1


class TestProfileIsolationInStorage:
    def test_alice_and_bob_are_isolated_and_delete_preserves_bob_and_local(self, tmp_path: Path) -> None:
        with StorageService(str(tmp_path / "deckify.db")) as store:
            # Shared local track
            store.upsert_local_tracks(
                [
                    {
                        "path": "/music/shared.mp3",
                        "root_dir": "/music",
                        "title": "Shared Song",
                        "artist": "Device Artist",
                        "album": "Shared",
                        "format": "mp3",
                        "size_bytes": 1000,
                        "mtime": 1.0,
                    }
                ]
            )

            # Alice data
            store.set_active_profile_id("alice")
            store.set_lyrics_offset("t1", 300)
            store.save_stats_payload({"days": {"2026-12-10": {"music_ms": 12000, "podcast_ms": 0}}})
            store.save_session_bookmark({"track_uri": "spotify:track:alice"})
            store.enqueue_outbox_mutation("like_track", "t1", {"liked": True})

            # Bob data
            store.set_active_profile_id("bob")
            store.set_lyrics_offset("t1", -150)
            store.save_stats_payload({"days": {"2026-12-10": {"music_ms": 99000, "podcast_ms": 500}}})
            store.save_session_bookmark({"track_uri": "spotify:track:bob"})
            store.enqueue_outbox_mutation("unlike_track", "t1", {"liked": False})

            # Verify isolation
            assert store.get_lyrics_offset("t1", profile_id="alice") == 300
            assert store.get_lyrics_offset("t1", profile_id="bob") == -150
            assert store.get_stats_payload(profile_id="alice")["days"]["2026-12-10"]["music_ms"] == 12000
            assert store.get_stats_payload(profile_id="bob")["days"]["2026-12-10"]["music_ms"] == 99000
            assert store.get_session_bookmark(profile_id="alice")["track_uri"] == "spotify:track:alice"  # type: ignore[index]
            assert store.get_session_bookmark(profile_id="bob")["track_uri"] == "spotify:track:bob"  # type: ignore[index]

            alice_summary = store.get_outbox_summary(profile_id="alice")
            bob_summary = store.get_outbox_summary(profile_id="bob")
            assert alice_summary["pending_count"] == 1
            assert bob_summary["pending_count"] == 1
            assert alice_summary["pending_items"][0]["mutation_type"] == "like_track"
            assert bob_summary["pending_items"][0]["mutation_type"] == "unlike_track"

            # Compacting Bob must NOT touch Alice's opposing mutation on same resource_key
            store.compact_outbox_mutations(profile_id="bob")
            assert store.get_outbox_summary(profile_id="alice")["pending_count"] == 1
            assert store.get_outbox_summary(profile_id="bob")["pending_count"] == 1

            # Delete Alice -> Bob and shared local_tracks remain intact
            deleted = store.delete_profile_data("alice")
            assert deleted["outbox"] == 1
            assert deleted["stats"] == 1
            assert deleted["lyrics_offsets"] == 1
            assert deleted["session_bookmarks"] == 1

            assert store.get_outbox_summary(profile_id="alice")["pending_count"] == 0
            assert store.get_outbox_summary(profile_id="bob")["pending_count"] == 1
            assert store.get_lyrics_offset("t1", profile_id="bob") == -150
            assert store.get_session_bookmark(profile_id="bob")["track_uri"] == "spotify:track:bob"  # type: ignore[index]
            assert len(store.list_local_tracks()) == 1


class TestBackupRedactionAndPrivacyReset:
    def test_backup_redacts_profiles_and_active_profile_id(self, tmp_path: Path) -> None:
        assert "profiles" in REDACTED_SETTING_KEYS
        assert "active_profile_id" in REDACTED_SETTING_KEYS

        mgr = ProfileBackupManager(backups_dir=str(tmp_path / "backups"))
        res = mgr.create_backup(
            settings={
                "accent_theme": "spotify_green",
                "profiles": {"alice": {"access_token": "SECRET_TOKEN"}},
                "active_profile_id": "alice",
                "access_token": "SECRET_ROOT_TOKEN",
            },
            source="backups",
        )
        assert res["ok"] is True
        backup_file = tmp_path / "backups" / res["filename"]
        raw = backup_file.read_text(encoding="utf-8")
        assert "SECRET_TOKEN" not in raw
        assert "SECRET_ROOT_TOKEN" not in raw
        payload = json.loads(raw)
        assert "profiles" not in payload["settings"]
        assert "active_profile_id" not in payload["settings"]

    def test_privacy_inventory_factory_reset_and_diagnostics_zip(self, tmp_path: Path) -> None:
        cfg_dir = tmp_path / "config"
        cache_dir = tmp_path / "cache"
        backups_dir = tmp_path / "backups"
        cfg_dir.mkdir()
        cache_dir.mkdir()
        backups_dir.mkdir()

        # Populate legacy tokens + migrate to create profiles.json, profiles/default/tokens.json, .migrated.bak
        (cfg_dir / "tokens.json").write_text(
            json.dumps({"access_token": "SECRET_TOK_XYZ", "refresh_token": "SECRET_REF_XYZ"}),
            encoding="utf-8",
        )
        (cfg_dir / "settings.json").write_text(json.dumps({"accent_theme": "blue"}), encoding="utf-8")
        pm = ProfileManager(str(cfg_dir))
        pm.load_or_migrate()
        assert (cfg_dir / "profiles.json").is_file()
        assert (cfg_dir / "tokens.json.migrated.bak").is_file()
        assert (cfg_dir / "profiles" / "default" / "tokens.json").is_file()

        inv = get_local_data_inventory(
            config_dir=str(cfg_dir),
            cache_dir=str(cache_dir),
            db_path=str(cfg_dir / "deckify.db"),
            backups_dir=str(backups_dir),
        )
        assert inv["profiles"]["exists"] is True
        assert inv["profiles"]["bytes"] > 0

        # Diagnostics zip never includes profile files or credentials
        fake_plugin = types.SimpleNamespace(
            _settings={
                "accent_theme": "blue",
                "profiles": {"default": {"access_token": "SECRET_TOK_XYZ"}},
                "active_profile_id": "default",
            },
            _tokens={"access_token": "SECRET_TOK_XYZ"},
            _access_token="SECRET_TOK_XYZ",
            _profiles_manager=pm,
            _storage=None,
        )
        diag = asyncio.run(
            export_diagnostics_zip(
                fake_plugin,
                output_dir=str(tmp_path / "out"),
                log_dir=str(tmp_path / "logs"),
            )
        )
        assert diag["ok"] is True
        with zipfile.ZipFile(diag["path"], "r") as zf:
            names = zf.namelist()
            assert not any("profile" in n.lower() or "token" in n.lower() for n in names)
            for name in names:
                content = zf.read(name).decode("utf-8", errors="replace")
                assert "SECRET_TOK_XYZ" not in content
                assert "SECRET_REF_XYZ" not in content

        # Factory Reset wipes profiles.json, tokens.json.migrated.bak, profiles/ and clears manager
        reset_res = asyncio.run(
            factory_reset(
                fake_plugin,
                preserve_backups=True,
                paths={
                    "config_dir": str(cfg_dir),
                    "cache_dir": str(cache_dir),
                    "db_path": str(cfg_dir / "deckify.db"),
                    "backups_dir": str(backups_dir),
                },
            )
        )
        assert reset_res["ok"] is True
        assert not (cfg_dir / "profiles.json").exists()
        assert not (cfg_dir / "tokens.json.migrated.bak").exists()
        assert not (cfg_dir / "profiles").exists()
        assert pm.get_active_profile_id() is None
        assert pm.list_profiles() == []
