"""Unit tests for SQLite schema v4 migration, Phase 41 tables, TTL filtering, and profile isolation."""

from __future__ import annotations

import json
import sqlite3
import time
from pathlib import Path

from py_modules.core.storage import SCHEMA_VERSION, StorageService


def _create_v3_database(db_path: Path) -> None:
    """Create a realistic schema v3 SQLite database with pre-existing rows."""
    conn = sqlite3.connect(str(db_path))
    with conn:
        conn.execute(
            "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at REAL NOT NULL)"
        )
        conn.execute(
            """
            CREATE TABLE listening_stats_daily (
                profile_id TEXT NOT NULL DEFAULT 'default',
                date_key TEXT NOT NULL,
                music_ms INTEGER NOT NULL DEFAULT 0,
                podcast_ms INTEGER NOT NULL DEFAULT 0,
                payload_json TEXT NOT NULL,
                updated_at REAL NOT NULL,
                PRIMARY KEY (profile_id, date_key)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE lyrics_offsets (
                profile_id TEXT NOT NULL DEFAULT 'default',
                track_id TEXT NOT NULL,
                offset_ms INTEGER NOT NULL,
                updated_at REAL NOT NULL,
                PRIMARY KEY (profile_id, track_id)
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
                profile_id TEXT PRIMARY KEY,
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
                profile_id TEXT NOT NULL DEFAULT 'default',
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
        conn.execute(
            """
            CREATE TABLE local_tracks (
                path TEXT PRIMARY KEY,
                root_dir TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                album TEXT NOT NULL,
                album_artist TEXT NOT NULL DEFAULT '',
                track_number INTEGER NOT NULL DEFAULT 0,
                year INTEGER NOT NULL DEFAULT 0,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                format TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                mtime REAL NOT NULL,
                cover_key TEXT,
                updated_at REAL NOT NULL
            )
            """
        )
        conn.execute("INSERT INTO schema_migrations (version, applied_at) VALUES (1, 1000.0)")
        conn.execute("INSERT INTO schema_migrations (version, applied_at) VALUES (2, 1001.0)")
        conn.execute("INSERT INTO schema_migrations (version, applied_at) VALUES (3, 1002.0)")
        conn.execute(
            "INSERT INTO listening_stats_daily VALUES (?, ?, ?, ?, ?, ?)",
            ("alice", "2026-12-10", 120000, 30000, json.dumps({"music_ms": 120000, "podcast_ms": 30000}), 1003.0),
        )
        conn.execute(
            "INSERT INTO lyrics_offsets VALUES (?, ?, ?, ?)",
            ("alice", "track_v3", -200, 1003.0),
        )
        conn.execute(
            "INSERT INTO session_bookmarks VALUES (?, ?, ?)",
            ("alice", json.dumps({"track_uri": "spotify:track:v3", "position_ms": 15000}), 1003.0),
        )
        conn.execute(
            """
            INSERT INTO offline_mutation_outbox
                (profile_id, mutation_type, resource_key, payload_json, created_at, status, attempts)
            VALUES ('alice', 'like_track', 'track_v3', '{}', 1003.0, 'pending', 0)
            """
        )
        conn.execute(
            """
            INSERT INTO local_tracks (
                path, root_dir, title, artist, album, format, size_bytes, mtime, updated_at
            )
            VALUES ('/music/v3.flac', '/music', 'V3 Song', 'Artist', 'Album', 'flac', 2048, 1003.0, 1003.0)
            """
        )
    conn.close()


class TestStorageV3ToV4Migration:
    def test_v3_to_v4_migration_preserves_existing_rows_and_adds_tables(self, tmp_path: Path) -> None:
        db_path = tmp_path / "deckify.db"
        _create_v3_database(db_path)

        assert SCHEMA_VERSION == 4
        with StorageService(str(db_path)) as store:
            tables = set(store.list_tables())
            assert "playlist_cleaner_snapshots" in tables
            assert "audio_features_cache" in tables
            assert "play_history" in tables
            assert "artist_releases_cache" in tables

            assert store.get_lyrics_offset("track_v3", profile_id="alice") == -200
            stats = store.get_stats_payload(profile_id="alice")
            assert stats["days"]["2026-12-10"]["music_ms"] == 120000
            bookmark = store.get_session_bookmark(profile_id="alice")
            assert bookmark is not None
            assert bookmark["track_uri"] == "spotify:track:v3"
            outbox = store.list_outbox_mutations(profile_id="alice")
            assert len(outbox) == 1
            assert len(store.list_local_tracks()) == 1


class TestCleanerSnapshotsCrud:
    def test_save_get_one_time_restore_and_profile_isolation(self, tmp_path: Path) -> None:
        with StorageService(str(tmp_path / "deckify.db")) as store:
            store.set_active_profile_id("alice")
            undo_id = store.save_cleaner_snapshot(
                "pl123",
                [{"uri": "spotify:track:a", "position": 2}, {"uri": "spotify:track:b", "position": 5}],
                snapshot_id="snap-1",
            )
            assert len(undo_id) == 16

            # Bob cannot see or restore Alice's snapshot
            assert store.get_cleaner_snapshot(undo_id, profile_id="bob") is None
            assert store.mark_cleaner_snapshot_restored(undo_id, profile_id="bob") is False

            # Alice sees it and can mark it restored exactly once
            snap = store.get_cleaner_snapshot(undo_id)
            assert snap is not None
            assert snap["playlist_id"] == "pl123"
            assert snap["snapshot_id"] == "snap-1"
            assert snap["restored"] is False
            assert len(snap["removed_items"]) == 2

            assert store.mark_cleaner_snapshot_restored(undo_id) is True
            assert store.mark_cleaner_snapshot_restored(undo_id) is False

            snap_after = store.get_cleaner_snapshot(undo_id)
            assert snap_after is not None
            assert snap_after["restored"] is True


class TestAudioFeaturesCacheCrud:
    def test_round_trip_and_negative_cache(self, tmp_path: Path) -> None:
        with StorageService(str(tmp_path / "deckify.db")) as store:
            store.upsert_audio_features(
                [
                    {
                        "track_id": "t_hit",
                        "source": "spotify",
                        "bpm": 124.5,
                        "energy": 0.82,
                        "pitch_class": 4,
                        "mode": 1,
                        "found": True,
                    },
                    {
                        "track_id": "t_miss",
                        "source": "reccobeats",
                        "bpm": None,
                        "energy": None,
                        "pitch_class": None,
                        "mode": None,
                        "found": False,
                    },
                ]
            )

            cached = store.get_cached_audio_features(["t_hit", "t_miss", "t_unknown"])
            assert "t_unknown" not in cached
            assert cached["t_hit"]["found"] is True
            assert cached["t_hit"]["bpm"] == 124.5
            assert cached["t_hit"]["energy"] == 0.82
            assert cached["t_hit"]["pitch_class"] == 4
            assert cached["t_hit"]["mode"] == 1
            assert cached["t_hit"]["source"] == "spotify"

            assert cached["t_miss"]["found"] is False
            assert cached["t_miss"]["bpm"] is None
            assert cached["t_miss"]["energy"] is None
            assert cached["t_miss"]["source"] == "reccobeats"


class TestPlayHistoryCrud:
    def test_24h_window_filtering_and_profile_isolation(self, tmp_path: Path) -> None:
        now = time.time()
        with StorageService(str(tmp_path / "deckify.db")) as store:
            store.set_active_profile_id("alice")
            store.record_track_play("t1", "spotify:track:t1", played_at=now - 3600)
            store.record_track_play("t1", "spotify:track:t1", played_at=now - 600)
            store.record_track_play("t_old", "spotify:track:t_old", played_at=now - 90000)

            store.set_active_profile_id("bob")
            store.record_track_play("t_bob", "spotify:track:t_bob", played_at=now - 120)

            alice_hist = store.get_recent_play_history(
                ["spotify:track:t1", "spotify:track:t_old", "spotify:track:t_bob"],
                window_s=86400,
                profile_id="alice",
            )
            assert set(alice_hist.keys()) == {"spotify:track:t1"}
            assert abs(alice_hist["spotify:track:t1"] - (now - 600)) < 1.0

            bob_hist = store.get_recent_play_history(
                ["spotify:track:t1", "spotify:track:t_bob"],
                window_s=86400,
                profile_id="bob",
            )
            assert set(bob_hist.keys()) == {"spotify:track:t_bob"}


class TestArtistReleasesCacheCrud:
    def test_6h_ttl_expiry_and_profile_isolation(self, tmp_path: Path) -> None:
        now = time.time()
        with StorageService(str(tmp_path / "deckify.db")) as store:
            store.upsert_artist_releases(
                "a_fresh",
                "Fresh Artist",
                [{"id": "alb1", "name": "New Drop"}],
                checked_at=now - 3600,
                profile_id="alice",
            )
            store.upsert_artist_releases(
                "a_stale",
                "Stale Artist",
                [{"id": "alb2", "name": "Old Drop"}],
                checked_at=now - 25000,
                profile_id="alice",
            )
            store.upsert_artist_releases(
                "a_fresh",
                "Fresh Artist",
                [{"id": "alb_bob", "name": "Bob View"}],
                checked_at=now - 60,
                profile_id="bob",
            )

            alice_cached = store.get_cached_artist_releases(
                ["a_fresh", "a_stale"],
                max_age_s=21600,
                profile_id="alice",
            )
            assert set(alice_cached.keys()) == {"a_fresh"}
            assert alice_cached["a_fresh"]["releases"][0]["id"] == "alb1"

            bob_cached = store.get_cached_artist_releases(
                ["a_fresh"],
                max_age_s=21600,
                profile_id="bob",
            )
            assert bob_cached["a_fresh"]["releases"][0]["id"] == "alb_bob"

    def test_delete_profile_data_removes_v4_rows_only_for_target_profile(self, tmp_path: Path) -> None:
        now = time.time()
        with StorageService(str(tmp_path / "deckify.db")) as store:
            undo_a = store.save_cleaner_snapshot("p1", [{"uri": "spotify:track:1"}], profile_id="alice")
            undo_b = store.save_cleaner_snapshot("p1", [{"uri": "spotify:track:1"}], profile_id="bob")
            store.record_track_play("t1", "spotify:track:1", played_at=now, profile_id="alice")
            store.record_track_play("t1", "spotify:track:1", played_at=now, profile_id="bob")
            store.upsert_artist_releases("a1", "Artist", [], checked_at=now, profile_id="alice")
            store.upsert_artist_releases("a1", "Artist", [], checked_at=now, profile_id="bob")
            store.upsert_audio_features([{"track_id": "t1", "source": "spotify", "bpm": 120.0, "found": True}])

            deleted = store.delete_profile_data("alice")
            assert deleted["playlist_cleaner_snapshots"] == 1
            assert deleted["play_history"] == 1
            assert deleted["artist_releases_cache"] == 1

            assert store.get_cleaner_snapshot(undo_a, profile_id="alice") is None
            assert store.get_cleaner_snapshot(undo_b, profile_id="bob") is not None
            assert store.get_recent_play_history(["spotify:track:1"], profile_id="alice") == {}
            assert "spotify:track:1" in store.get_recent_play_history(["spotify:track:1"], profile_id="bob")
            assert store.get_cached_artist_releases(["a1"], profile_id="alice") == {}
            assert "a1" in store.get_cached_artist_releases(["a1"], profile_id="bob")
            assert "t1" in store.get_cached_audio_features(["t1"])
