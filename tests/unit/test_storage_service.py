"""Unit and integration tests for StorageService (Phase 32-05)."""
from __future__ import annotations

import hashlib
import json
import os
import tempfile
import unittest
from unittest import mock

from py_modules.core.paths import resolve_allowed_user_dir
from py_modules.core.storage import (
    DEFAULT_CACHE_QUOTA_MB,
    MAX_CACHE_QUOTA_MB,
    MIN_CACHE_QUOTA_MB,
    StorageService,
    _safe_table_info,
)
from py_modules.domains.playback import lyrics_offsets
from py_modules.features.stats import StatsTracker
from py_modules.integrations.images import proxy as image_proxy


class TestStorageService(unittest.TestCase):
    def test_wal_mode_quick_check_tables_and_close_checkpoint(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            storage = StorageService(db_path)
            try:
                mode = storage.execute_pragma("journal_mode")
                self.assertEqual(str(mode).lower(), "wal")

                sync = storage.execute_pragma("synchronous")
                # NORMAL is 1 in SQLite
                self.assertIn(str(sync).lower(), ("1", "normal"))

                fk = storage.execute_pragma("foreign_keys")
                self.assertEqual(str(fk), "1")

                tables = storage.list_tables()
                for expected in (
                    "schema_migrations",
                    "listening_stats_daily",
                    "lyrics_offsets",
                    "queue_metadata",
                    "session_bookmarks",
                    "cache_index",
                ):
                    self.assertIn(expected, tables)

                # Write data so WAL has frames, then close() runs wal_checkpoint(TRUNCATE)
                storage.set_lyrics_offset("track123", 250)
                self.assertEqual(storage.get_lyrics_offset("track123"), 250)
            finally:
                storage.close()

            wal_path = f"{db_path}-wal"
            if os.path.exists(wal_path):
                self.assertEqual(os.path.getsize(wal_path), 0)

            # Re-open and verify data survived checkpoint
            storage2 = StorageService(db_path)
            try:
                self.assertEqual(storage2.get_lyrics_offset("track123"), 250)
            finally:
                storage2.close()

    def test_corrupt_database_quarantine_and_reinit(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            wal_path = f"{db_path}-wal"
            shm_path = f"{db_path}-shm"

            with open(db_path, "wb") as f:
                f.write(b"not a valid sqlite database header at all" * 10)
            with open(wal_path, "wb") as f:
                f.write(b"corrupt wal")
            with open(shm_path, "wb") as f:
                f.write(b"corrupt shm")

            storage = StorageService(db_path)
            try:
                tables = storage.list_tables()
                self.assertIn("lyrics_offsets", tables)
                storage.set_lyrics_offset("t1", -150)
                self.assertEqual(storage.get_lyrics_offset("t1"), -150)
            finally:
                storage.close()

            files = os.listdir(tmp)
            self.assertTrue(any(f.startswith("deckify.db.corrupt.") for f in files))
            self.assertTrue(any(f.startswith("deckify.db-wal.corrupt.") for f in files))
            self.assertTrue(any(f.startswith("deckify.db-shm.corrupt.") for f in files))

    def test_migrate_legacy_json_to_sqlite_and_rename_migrated_bak(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            stats_payload = {
                "version": 1,
                "days": {
                    "2026-12-01": {
                        "music_ms": 120000,
                        "podcast_ms": 0,
                        "music_tracks": {},
                        "music_artists": {},
                        "podcast_episodes": {},
                        "podcast_shows": {},
                        "games": {},
                    }
                },
            }
            with open(os.path.join(tmp, "listening_stats.json"), "w", encoding="utf-8") as f:
                json.dump(stats_payload, f)
            with open(os.path.join(tmp, "lyrics_offsets.json"), "w", encoding="utf-8") as f:
                json.dump({"track_a": 300, "track_b": -500}, f)
            with open(os.path.join(tmp, "session_bookmark.json"), "w", encoding="utf-8") as f:
                json.dump({"track_id": "track_a", "position_ms": 42000}, f)
            with open(os.path.join(tmp, "discovery_mixes.json"), "w", encoding="utf-8") as f:
                json.dump({"mixes": [{"id": "m1", "name": "Chill"}]}, f)
            with open(os.path.join(tmp, "offline_downloads.json"), "w", encoding="utf-8") as f:
                json.dump({"tracks": ["track_a"]}, f)

            storage = StorageService(db_path)
            try:
                result = storage.migrate_legacy_json(tmp)
                for fname in (
                    "listening_stats.json",
                    "lyrics_offsets.json",
                    "session_bookmark.json",
                    "discovery_mixes.json",
                    "offline_downloads.json",
                ):
                    self.assertEqual(result[fname], "migrated")
                    self.assertFalse(os.path.exists(os.path.join(tmp, fname)))
                    self.assertTrue(os.path.isfile(os.path.join(tmp, f"{fname}.migrated.bak")))

                self.assertEqual(storage.get_lyrics_offset("track_a"), 300)
                self.assertEqual(storage.get_lyrics_offset("track_b"), -500)
                loaded_stats = storage.get_stats_payload()
                self.assertEqual(loaded_stats["days"]["2026-12-01"]["music_ms"], 120000)
                self.assertEqual(storage.get_session_bookmark()["track_id"], "track_a")
                self.assertEqual(storage.get_queue_metadata("discovery_mixes")["mixes"][0]["id"], "m1")
                self.assertEqual(storage.get_queue_metadata("offline_downloads")["tracks"], ["track_a"])

                # Idempotency: second run skips already-migrated files
                result2 = storage.migrate_legacy_json(tmp)
                for fname in result:
                    self.assertEqual(result2[fname], "skipped")
            finally:
                storage.close()

    def test_cache_index_bounded_lru_and_ttl_eviction(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            cache_dir = os.path.join(tmp, "cache", "images")
            os.makedirs(cache_dir, exist_ok=True)

            f_expired = os.path.join(cache_dir, "expired.bin")
            f_old = os.path.join(cache_dir, "old.bin")
            f_new = os.path.join(cache_dir, "new.bin")
            for p in (f_expired, f_old, f_new):
                with open(p, "wb") as f:
                    f.write(b"x" * 100)

            storage = StorageService(db_path, cache_root=cache_dir)
            try:
                now = 1_700_000_000.0
                # Expired entry (ttl expired)
                storage.touch_cache_entry(
                    "k_expired", "images", f_expired, 100, ttl_seconds=10.0, now=now - 100.0
                )
                # Oldest active entry
                storage.touch_cache_entry(
                    "k_old", "images", f_old, 100, ttl_seconds=3600.0, now=now - 20.0
                )
                # Newest active entry
                storage.touch_cache_entry(
                    "k_new", "images", f_new, 100, ttl_seconds=3600.0, now=now - 1.0
                )

                summary = storage.evict_cache(
                    max_bytes=150, category="images", ttl_seconds=3600.0, now=now
                )
                self.assertEqual(summary["evicted_expired"], 1)
                self.assertEqual(summary["evicted_lru"], 1)
                self.assertFalse(os.path.exists(f_expired))
                self.assertFalse(os.path.exists(f_old))
                self.assertTrue(os.path.exists(f_new))
                self.assertIsNone(storage.get_cache_entry("k_expired"))
                self.assertIsNone(storage.get_cache_entry("k_old"))
                self.assertIsNotNone(storage.get_cache_entry("k_new"))
            finally:
                storage.close()

    def test_parameterized_queries_resist_sql_injection(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            storage = StorageService(db_path)
            try:
                malicious_id = "abc'; DROP TABLE lyrics_offsets; --"
                storage.set_lyrics_offset(malicious_id, 400)
                self.assertEqual(storage.get_lyrics_offset(malicious_id), 400)
                self.assertIn("lyrics_offsets", storage.list_tables())
            finally:
                storage.close()

    def test_lyrics_offsets_roundtrip_via_storage(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            storage = StorageService(db_path)
            try:
                saved = lyrics_offsets.set_track_offset("trk_sync", 450, storage=storage)
                self.assertEqual(saved, 450)
                self.assertEqual(lyrics_offsets.get_track_offset("trk_sync", storage=storage), 450)
                self.assertEqual(lyrics_offsets.load_track_offsets(storage=storage), {"trk_sync": 450})

                # Setting 0 prunes the entry
                lyrics_offsets.set_track_offset("trk_sync", 0, storage=storage)
                self.assertEqual(lyrics_offsets.get_track_offset("trk_sync", storage=storage), 0)
                self.assertEqual(lyrics_offsets.load_track_offsets(storage=storage), {})
            finally:
                storage.close()

    def test_stats_tracker_roundtrip_via_storage(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            storage = StorageService(db_path)
            try:
                tracker = StatsTracker(storage=storage)
                tracker.import_data(
                    {
                        "version": 1,
                        "days": {
                            "2026-12-03": {
                                "music_ms": 60000,
                                "podcast_ms": 0,
                                "music_tracks": {},
                                "music_artists": {},
                                "podcast_episodes": {},
                                "podcast_shows": {},
                                "games": {},
                            }
                        },
                    },
                    mode="replace",
                )
                # Re-instantiate against same SQLite DB
                tracker2 = StatsTracker(storage=storage)
                summary = tracker2.get_stats(time_range="all_time")
                self.assertEqual(summary["music_ms"], 60000)
                self.assertEqual(summary["days_tracked"], 1)
            finally:
                storage.close()

    def test_image_proxy_records_cache_index_and_evicts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "deckify.db")
            img_dir = os.path.join(tmp, "images")
            os.makedirs(img_dir, exist_ok=True)
            url = "https://i.scdn.co/image/ab67616d0000b273test"
            url_hash = hashlib.sha256(url.encode("utf-8")).hexdigest()
            cache_path = os.path.join(img_dir, f"{url_hash}.bin")
            meta_path = os.path.join(img_dir, f"{url_hash}.meta")
            with open(meta_path, "w", encoding="utf-8") as f:
                f.write("image/jpeg")
            with open(cache_path, "wb") as f:
                f.write(b"\xff\xd8\xff\xe0" * 16)

            storage = StorageService(db_path)
            try:
                with mock.patch.object(image_proxy, "IMAGE_CACHE_DIR", img_dir):
                    ctype, body = image_proxy._fetch_spotify_image(url, storage=storage)
                self.assertEqual(ctype, "image/jpeg")
                self.assertEqual(len(body), 64)
                entry = storage.get_cache_entry(url_hash)
                self.assertIsNotNone(entry)
                self.assertEqual(entry["category"], "images")
                self.assertEqual(entry["size_bytes"], 64)
            finally:
                storage.close()

    def test_cache_quota_mb_init_and_clamping(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            s_explicit = StorageService(os.path.join(tmp, "explicit.db"), cache_quota_mb=750)
            try:
                self.assertEqual(s_explicit.get_cache_usage()["quota_mb"], 750)
            finally:
                s_explicit.close()

            s_low = StorageService(os.path.join(tmp, "low.db"), cache_quota_mb=100)
            try:
                self.assertEqual(s_low.get_cache_usage()["quota_mb"], MIN_CACHE_QUOTA_MB)
            finally:
                s_low.close()

            s_high = StorageService(os.path.join(tmp, "high.db"), cache_quota_mb=2048)
            try:
                self.assertEqual(s_high.get_cache_usage()["quota_mb"], MAX_CACHE_QUOTA_MB)
            finally:
                s_high.close()

            s_default = StorageService(os.path.join(tmp, "default.db"))
            try:
                self.assertEqual(s_default.get_cache_usage()["quota_mb"], DEFAULT_CACHE_QUOTA_MB)
            finally:
                s_default.close()

    def test_allowed_cache_roots_excludes_settings_dir_fallback(self) -> None:
        from pathlib import Path

        with tempfile.TemporaryDirectory() as tmp:
            settings_dir = os.path.join(tmp, "settings")
            os.makedirs(settings_dir, exist_ok=True)
            db_path = os.path.join(settings_dir, "deckify.db")
            sentinel = os.path.join(settings_dir, "settings.json")
            with open(sentinel, "w", encoding="utf-8") as fh:
                fh.write('{"keep": true}')

            storage = StorageService(db_path)
            try:
                roots = storage._allowed_cache_roots()
                self.assertNotIn(Path(settings_dir).resolve(), roots)
                self.assertIsNone(storage._is_safe_cache_file(sentinel))
                storage.touch_cache_entry("k_settings", "misc", sentinel, 14, ttl_seconds=1.0, now=1.0)
                storage.evict_cache(now=100.0)
                self.assertTrue(os.path.exists(sentinel))
            finally:
                storage.close()

    def test_safe_pragma_table_info_rejects_injection(self) -> None:
        import sqlite3

        from py_modules.core.db import SqliteDatabase
        from py_modules.core.migrations.v3 import _table_has_column as v3_table_has_column

        conn = sqlite3.connect(":memory:")
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("CREATE TABLE tracks (id INTEGER PRIMARY KEY, title TEXT)")
            rows = _safe_table_info(conn, "tracks")
            self.assertEqual([str(r["name"]) for r in rows], ["id", "title"])
            self.assertTrue(SqliteDatabase.table_has_column(conn, "tracks", "title"))
            self.assertTrue(v3_table_has_column(conn, "tracks", "title"))
            for bad in ("tracks; DROP TABLE settings; --", "tracks)", "1abc", "", "a-b"):
                with self.assertRaises(ValueError):
                    _safe_table_info(conn, bad)
                with self.assertRaises(ValueError):
                    SqliteDatabase.table_has_column(conn, bad, "id")
                with self.assertRaises(ValueError):
                    v3_table_has_column(conn, bad, "id")
        finally:
            conn.close()

    def test_resolve_allowed_user_dir_containment(self) -> None:
        from pathlib import Path

        with tempfile.TemporaryDirectory() as tmp:
            home_deck = Path(tmp) / "home" / "deck"
            music = home_deck / "Music"
            sd_music = Path(tmp) / "run" / "media" / "deck" / "SD" / "Music"
            outside = Path(tmp) / "outside"
            music.mkdir(parents=True)
            sd_music.mkdir(parents=True)
            outside.mkdir(parents=True)
            allowed = (home_deck, Path(tmp) / "run" / "media" / "deck")

            self.assertEqual(resolve_allowed_user_dir(str(music), allowed_roots=allowed), Path(os.path.realpath(str(music))))
            self.assertEqual(
                resolve_allowed_user_dir(str(sd_music), allowed_roots=allowed),
                Path(os.path.realpath(str(sd_music))),
            )
            with self.assertRaises(ValueError):
                resolve_allowed_user_dir("/etc")
            with self.assertRaises(ValueError):
                resolve_allowed_user_dir("/root")
            with self.assertRaises(ValueError):
                resolve_allowed_user_dir(str(outside), allowed_roots=allowed)
            with self.assertRaises(ValueError):
                resolve_allowed_user_dir(str(music) + "\x00bad", allowed_roots=allowed)
            with self.assertRaises(ValueError):
                resolve_allowed_user_dir(str(home_deck / "missing"), allowed_roots=allowed, must_exist=True)


if __name__ == "__main__":
    unittest.main()
