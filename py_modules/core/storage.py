"""Unified SQLite WAL storage service with migrations, quarantine, and bounded cache eviction."""

from __future__ import annotations

import contextlib
import json
import os
import secrets
import sqlite3
import threading
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from py_modules.core.atomic_io import quarantine_corrupt_file
from py_modules.core.config import CACHE_DIR
from py_modules.core.decky_shim import decky
from py_modules.core.paths import resolve_safe_cache_path

SCHEMA_VERSION = 4
DEFAULT_PROFILE_ID = "default"
DEFAULT_CACHE_QUOTA_MB = 500
MIN_CACHE_QUOTA_MB = 250
MAX_CACHE_QUOTA_MB = 1024
DEFAULT_TOTAL_CACHE_BYTES = DEFAULT_CACHE_QUOTA_MB * 1024 * 1024  # 500 MB
DEFAULT_IMAGE_CACHE_BYTES = 50 * 1024 * 1024  # 50 MB
DEFAULT_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60  # 30 days
COALESCE_FLUSH_INTERVAL_S = 45.0
MAX_OUTBOX_ROWS = 1000
ALLOWED_OUTBOX_MUTATION_TYPES = frozenset(
    {
        "like_track",
        "unlike_track",
        "playlist_add",
        "playlist_remove",
        "lyrics_offset",
    }
)

LEGACY_JSON_FILES = (
    "listening_stats.json",
    "lyrics_offsets.json",
    "session_bookmark.json",
    "discovery_mixes.json",
    "offline_downloads.json",
)

_ACTIVE_STORAGE_LOCK = threading.Lock()
_ACTIVE_STORAGE: StorageService | None = None


def set_active_storage(storage: StorageService | None) -> None:
    """Register or clear the process-wide StorageService instance."""
    global _ACTIVE_STORAGE
    with _ACTIVE_STORAGE_LOCK:
        _ACTIVE_STORAGE = storage


def get_active_storage() -> StorageService | None:
    """Return the active StorageService instance if registered."""
    with _ACTIVE_STORAGE_LOCK:
        return _ACTIVE_STORAGE


class StorageService:
    """Thread-safe SQLite WAL storage service for Deckify persistent state."""

    def __init__(
        self,
        db_path: str,
        *,
        auto_initialize: bool = True,
        cache_root: str | None = None,
        cache_quota_mb: int | None = None,
    ) -> None:
        self._db_path = os.path.abspath(db_path)
        self._cache_root = os.path.abspath(cache_root) if cache_root else None
        self._cache_quota_mb = (
            self._clamp_quota_mb(cache_quota_mb) if cache_quota_mb is not None else DEFAULT_CACHE_QUOTA_MB
        )
        self._lock = threading.RLock()
        self._conn: sqlite3.Connection | None = None
        self._initialized = False
        self._active_profile_id: str = DEFAULT_PROFILE_ID
        self._dirty_cache_touches: dict[str, tuple[str, str | None, int, float, float | None]] = {}
        self._dirty_bookmark: dict[str, Any] | None = None
        self._dirty_bookmark_pending: bool = False
        self._dirty_queue_meta: dict[str, tuple[str, float]] = {}
        self._last_coalesce_flush_mono: float = time.monotonic()
        if auto_initialize:
            self.initialize()

    @property
    def db_path(self) -> str:
        return self._db_path

    def get_active_profile_id(self) -> str:
        with self._lock:
            return self._active_profile_id

    def set_active_profile_id(self, profile_id: str | None) -> str:
        cleaned = profile_id.strip() if isinstance(profile_id, str) and profile_id.strip() else DEFAULT_PROFILE_ID
        with self._lock:
            self._active_profile_id = cleaned
            return self._active_profile_id

    def _resolve_profile_id(self, profile_id: str | None) -> str:
        if isinstance(profile_id, str) and profile_id.strip():
            return profile_id.strip()
        return self._active_profile_id

    @staticmethod
    def _table_exists(conn: sqlite3.Connection, table_name: str) -> bool:
        row = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
            (table_name,),
        ).fetchone()
        return row is not None

    @staticmethod
    def _table_has_column(conn: sqlite3.Connection, table_name: str, column_name: str) -> bool:
        rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
        return any(str(r["name"]) == column_name for r in rows)

    def __enter__(self) -> StorageService:
        if not self._initialized:
            self.initialize()
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.close()

    def _connect_and_verify(self) -> sqlite3.Connection:
        parent = os.path.dirname(self._db_path)
        if parent:
            os.makedirs(parent, exist_ok=True)
        if os.path.isfile(self._db_path) and os.path.getsize(self._db_path) > 0:
            with open(self._db_path, "rb") as f:
                header = f.read(16)
            if header != b"SQLite format 3\x00":
                raise sqlite3.DatabaseError("Invalid SQLite file header")
        conn = sqlite3.connect(self._db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
            conn.execute("PRAGMA busy_timeout=5000")
            conn.execute("PRAGMA foreign_keys=ON")
            row = conn.execute("PRAGMA quick_check").fetchone()
            if row is None or str(row[0]).lower() != "ok":
                raise sqlite3.DatabaseError(f"PRAGMA quick_check failed: {row[0] if row else 'empty'}")
        except Exception:
            with contextlib.suppress(Exception):
                conn.close()
            raise
        return conn

    def _quarantine_db_files(self) -> None:
        ts = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        for suffix in ("", "-wal", "-shm"):
            target = f"{self._db_path}{suffix}"
            if os.path.exists(target):
                quarantine_corrupt_file(target, suffix_ts=ts)

    def _apply_migrations(self, conn: sqlite3.Connection) -> None:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    version INTEGER PRIMARY KEY,
                    applied_at REAL NOT NULL
                )
                """
            )
            row = conn.execute("SELECT MAX(version) AS v FROM schema_migrations").fetchone()
            current_version = int(row["v"]) if row is not None and row["v"] is not None else 0

            if current_version < 1:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS listening_stats_daily (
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
                    CREATE TABLE IF NOT EXISTS lyrics_offsets (
                        track_id TEXT PRIMARY KEY,
                        offset_ms INTEGER NOT NULL,
                        updated_at REAL NOT NULL
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS queue_metadata (
                        key TEXT PRIMARY KEY,
                        payload_json TEXT NOT NULL,
                        updated_at REAL NOT NULL
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS session_bookmarks (
                        id INTEGER PRIMARY KEY CHECK (id = 1),
                        payload_json TEXT NOT NULL,
                        updated_at REAL NOT NULL
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS cache_index (
                        cache_key TEXT PRIMARY KEY,
                        category TEXT NOT NULL,
                        file_path TEXT,
                        size_bytes INTEGER NOT NULL,
                        last_accessed_at REAL NOT NULL,
                        expires_at REAL
                    )
                    """
                )
                conn.execute("CREATE INDEX IF NOT EXISTS idx_cache_cat_lru ON cache_index (category, last_accessed_at)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_cache_expires ON cache_index (expires_at)")
                conn.execute(
                    "INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                    (1, time.time()),
                )

            if current_version < 2:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS offline_mutation_outbox (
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
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_outbox_status_created ON offline_mutation_outbox (status, created_at)"  # noqa: E501
                )
                conn.execute(
                    "INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                    (2, time.time()),
                )

            if current_version < 3:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS local_tracks (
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
                conn.execute("CREATE INDEX IF NOT EXISTS idx_local_tracks_album ON local_tracks (album, artist)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_local_tracks_artist ON local_tracks (artist)")
                conn.execute("CREATE INDEX IF NOT EXISTS idx_local_tracks_root ON local_tracks (root_dir)")

                if not self._table_has_column(conn, "offline_mutation_outbox", "profile_id"):
                    conn.execute(
                        "ALTER TABLE offline_mutation_outbox ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'default'"
                    )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_outbox_profile_status ON offline_mutation_outbox (profile_id, status, created_at)"  # noqa: E501
                )

                if not self._table_exists(conn, "listening_stats_daily"):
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
                elif not self._table_has_column(conn, "listening_stats_daily", "profile_id"):
                    conn.execute(
                        """
                        CREATE TABLE listening_stats_daily_v3 (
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
                        INSERT INTO listening_stats_daily_v3
                            (profile_id, date_key, music_ms, podcast_ms, payload_json, updated_at)
                        SELECT 'default', date_key, music_ms, podcast_ms, payload_json, updated_at
                        FROM listening_stats_daily
                        """
                    )
                    conn.execute("DROP TABLE listening_stats_daily")
                    conn.execute("ALTER TABLE listening_stats_daily_v3 RENAME TO listening_stats_daily")

                if not self._table_exists(conn, "lyrics_offsets"):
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
                elif not self._table_has_column(conn, "lyrics_offsets", "profile_id"):
                    conn.execute(
                        """
                        CREATE TABLE lyrics_offsets_v3 (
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
                        INSERT INTO lyrics_offsets_v3 (profile_id, track_id, offset_ms, updated_at)
                        SELECT 'default', track_id, offset_ms, updated_at
                        FROM lyrics_offsets
                        """
                    )
                    conn.execute("DROP TABLE lyrics_offsets")
                    conn.execute("ALTER TABLE lyrics_offsets_v3 RENAME TO lyrics_offsets")

                if not self._table_exists(conn, "session_bookmarks"):
                    conn.execute(
                        """
                        CREATE TABLE session_bookmarks (
                            profile_id TEXT PRIMARY KEY,
                            payload_json TEXT NOT NULL,
                            updated_at REAL NOT NULL
                        )
                        """
                    )
                elif not self._table_has_column(conn, "session_bookmarks", "profile_id"):
                    conn.execute(
                        """
                        CREATE TABLE session_bookmarks_v3 (
                            profile_id TEXT PRIMARY KEY,
                            payload_json TEXT NOT NULL,
                            updated_at REAL NOT NULL
                        )
                        """
                    )
                    conn.execute(
                        """
                        INSERT INTO session_bookmarks_v3 (profile_id, payload_json, updated_at)
                        SELECT 'default', payload_json, updated_at
                        FROM session_bookmarks
                        LIMIT 1
                        """
                    )
                    conn.execute("DROP TABLE session_bookmarks")
                    conn.execute("ALTER TABLE session_bookmarks_v3 RENAME TO session_bookmarks")

                conn.execute(
                    "INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                    (3, time.time()),
                )

            if current_version < 4:
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS playlist_cleaner_snapshots (
                        undo_id TEXT PRIMARY KEY,
                        profile_id TEXT NOT NULL DEFAULT 'default',
                        playlist_id TEXT NOT NULL,
                        snapshot_id TEXT NOT NULL DEFAULT '',
                        removed_items_json TEXT NOT NULL,
                        restored INTEGER NOT NULL DEFAULT 0,
                        created_at REAL NOT NULL
                    )
                    """
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_cleaner_snapshots_profile_playlist "
                    "ON playlist_cleaner_snapshots (profile_id, playlist_id, created_at)"
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS audio_features_cache (
                        track_id TEXT PRIMARY KEY,
                        source TEXT NOT NULL DEFAULT '',
                        bpm REAL,
                        energy REAL,
                        pitch_class INTEGER,
                        mode INTEGER,
                        found INTEGER NOT NULL DEFAULT 1,
                        updated_at REAL NOT NULL
                    )
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS play_history (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        profile_id TEXT NOT NULL DEFAULT 'default',
                        track_id TEXT NOT NULL DEFAULT '',
                        track_uri TEXT NOT NULL,
                        played_at REAL NOT NULL
                    )
                    """
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_play_history_profile_time "
                    "ON play_history (profile_id, played_at)"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_play_history_profile_uri "
                    "ON play_history (profile_id, track_uri, played_at)"
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS artist_releases_cache (
                        profile_id TEXT NOT NULL DEFAULT 'default',
                        artist_id TEXT NOT NULL,
                        artist_name TEXT NOT NULL DEFAULT '',
                        releases_json TEXT NOT NULL,
                        checked_at REAL NOT NULL,
                        PRIMARY KEY (profile_id, artist_id)
                    )
                    """
                )
                conn.execute(
                    "INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                    (4, time.time()),
                )

    def initialize(self) -> None:
        """Open SQLite WAL connection, verify integrity (quarantining corrupt DBs), and apply migrations."""
        with self._lock:
            if self._conn is not None and self._initialized:
                return
            try:
                conn = self._connect_and_verify()
            except (sqlite3.DatabaseError, OSError) as exc:
                with contextlib.suppress(Exception):
                    decky.logger.warning(
                        f"[StorageService] Corrupt or unreadable database at {self._db_path}: {exc}; quarantining and reinitializing."  # noqa: E501
                    )
                self._quarantine_db_files()
                conn = self._connect_and_verify()

            try:
                self._apply_migrations(conn)
            except sqlite3.DatabaseError as exc:
                with contextlib.suppress(Exception):
                    conn.close()
                with contextlib.suppress(Exception):
                    decky.logger.warning(
                        f"[StorageService] Schema migration failed on {self._db_path}: {exc}; quarantining and reinitializing."  # noqa: E501
                    )
                self._quarantine_db_files()
                conn = self._connect_and_verify()
                self._apply_migrations(conn)

            self._conn = conn
            self._initialized = True

    def _require_conn(self) -> sqlite3.Connection:
        if self._conn is None or not self._initialized:
            self.initialize()
        if self._conn is None:
            raise RuntimeError("StorageService connection failed to initialize")
        return self._conn

    def close(self) -> None:
        """Flush coalesced writes, run PRAGMA wal_checkpoint(TRUNCATE), and close cleanly."""
        with self._lock:
            if self._conn is not None:
                with contextlib.suppress(Exception):
                    self.flush_all_coalesced(reason="unload")
                with contextlib.suppress(sqlite3.Error):
                    self._conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
                with contextlib.suppress(sqlite3.Error):
                    self._conn.close()
                self._conn = None
                self._initialized = False

    def execute_pragma(self, pragma_name: str) -> Any:
        """Read a SQLite PRAGMA value (allowed fixed set for diagnostics/testing)."""
        allowed = {"journal_mode", "synchronous", "busy_timeout", "foreign_keys", "quick_check"}
        if pragma_name not in allowed:
            raise ValueError(f"Unsupported pragma: {pragma_name}")
        with self._lock:
            conn = self._require_conn()
            row = conn.execute(f"PRAGMA {pragma_name}").fetchone()
            return row[0] if row is not None else None

    def list_tables(self) -> list[str]:
        """Return all user table names in the database."""
        with self._lock:
            conn = self._require_conn()
            rows = conn.execute(
                "SELECT name FROM sqlite_master WHERE type = ? ORDER BY name",
                ("table",),
            ).fetchall()
            return [str(r["name"]) for r in rows]

    # ------------------------------------------------------------------
    # Lyrics Offsets (namespaced by profile_id in v3)
    # ------------------------------------------------------------------

    def get_lyrics_offset(self, track_id: str, *, profile_id: str | None = None) -> int:
        if not isinstance(track_id, str) or not track_id.strip():
            return 0
        tid = track_id.strip()
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            row = conn.execute(
                "SELECT offset_ms FROM lyrics_offsets WHERE profile_id = ? AND track_id = ?",
                (pid, tid),
            ).fetchone()
            return int(row["offset_ms"]) if row is not None else 0

    def set_lyrics_offset(self, track_id: str, offset_ms: int, *, profile_id: str | None = None) -> int:
        if not isinstance(track_id, str) or not track_id.strip():
            raise ValueError("track_id must be a non-empty string")
        tid = track_id.strip()
        val = int(offset_ms)
        now = time.time()
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                if val == 0:
                    conn.execute("DELETE FROM lyrics_offsets WHERE profile_id = ? AND track_id = ?", (pid, tid))
                else:
                    conn.execute(
                        """
                        INSERT INTO lyrics_offsets (profile_id, track_id, offset_ms, updated_at)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(profile_id, track_id) DO UPDATE SET
                            offset_ms = excluded.offset_ms,
                            updated_at = excluded.updated_at
                        """,
                        (pid, tid, val, now),
                    )
        return val

    def get_all_lyrics_offsets(self, *, profile_id: str | None = None) -> dict[str, int]:
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            rows = conn.execute(
                "SELECT track_id, offset_ms FROM lyrics_offsets WHERE profile_id = ?",
                (pid,),
            ).fetchall()
            return {str(r["track_id"]): int(r["offset_ms"]) for r in rows if int(r["offset_ms"]) != 0}

    # ------------------------------------------------------------------
    # Listening Stats (namespaced by profile_id in v3)
    # ------------------------------------------------------------------

    def get_stats_payload(self, *, profile_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            rows = conn.execute(
                "SELECT date_key, payload_json FROM listening_stats_daily WHERE profile_id = ? ORDER BY date_key ASC",
                (pid,),
            ).fetchall()
            days: dict[str, Any] = {}
            for row in rows:
                try:
                    days[str(row["date_key"])] = json.loads(row["payload_json"])
                except (ValueError, TypeError):
                    continue
            return {"version": 1, "days": days}

    def save_stats_payload(self, payload: dict[str, Any], *, profile_id: str | None = None) -> None:
        days = payload.get("days") if isinstance(payload, dict) else {}
        if not isinstance(days, dict):
            days = {}
        now = time.time()
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                conn.execute("DELETE FROM listening_stats_daily WHERE profile_id = ?", (pid,))
                for date_key, day_val in days.items():
                    if not isinstance(date_key, str) or not isinstance(day_val, dict):
                        continue
                    music_ms = int(day_val.get("music_ms", 0) or 0)
                    podcast_ms = int(day_val.get("podcast_ms", 0) or 0)
                    conn.execute(
                        """
                        INSERT INTO listening_stats_daily
                            (profile_id, date_key, music_ms, podcast_ms, payload_json, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (pid, date_key, music_ms, podcast_ms, json.dumps(day_val), now),
                    )

    # ------------------------------------------------------------------
    # Session Bookmarks (namespaced by profile_id in v3)
    # ------------------------------------------------------------------

    def get_session_bookmark(self, *, profile_id: str | None = None) -> dict[str, Any] | None:
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            row = conn.execute(
                "SELECT payload_json FROM session_bookmarks WHERE profile_id = ?",
                (pid,),
            ).fetchone()
            if row is None:
                return None
            try:
                val = json.loads(row["payload_json"])
                return val if isinstance(val, dict) else None
            except (ValueError, TypeError):
                return None

    def save_session_bookmark(self, payload: dict[str, Any], *, profile_id: str | None = None) -> None:
        now = time.time()
        raw = json.dumps(payload)
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                conn.execute(
                    """
                    INSERT INTO session_bookmarks (profile_id, payload_json, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(profile_id) DO UPDATE SET
                        payload_json = excluded.payload_json,
                        updated_at = excluded.updated_at
                    """,
                    (pid, raw, now),
                )

    def clear_session_bookmark(self, *, profile_id: str | None = None) -> None:
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                conn.execute("DELETE FROM session_bookmarks WHERE profile_id = ?", (pid,))

    def delete_profile_data(self, profile_id: str) -> dict[str, int]:
        """Delete all per-profile rows for profile_id without affecting other profiles or local_tracks."""
        if not isinstance(profile_id, str) or not profile_id.strip():
            raise ValueError("profile_id must be a non-empty string")
        pid = profile_id.strip()
        with self._lock:
            conn = self._require_conn()
            with conn:
                outbox_del = conn.execute(
                    "DELETE FROM offline_mutation_outbox WHERE profile_id = ?", (pid,)
                ).rowcount
                stats_del = conn.execute(
                    "DELETE FROM listening_stats_daily WHERE profile_id = ?", (pid,)
                ).rowcount
                offsets_del = conn.execute(
                    "DELETE FROM lyrics_offsets WHERE profile_id = ?", (pid,)
                ).rowcount
                bookmark_del = conn.execute(
                    "DELETE FROM session_bookmarks WHERE profile_id = ?", (pid,)
                ).rowcount
                snapshots_del = conn.execute(
                    "DELETE FROM playlist_cleaner_snapshots WHERE profile_id = ?", (pid,)
                ).rowcount
                history_del = conn.execute(
                    "DELETE FROM play_history WHERE profile_id = ?", (pid,)
                ).rowcount
                releases_del = conn.execute(
                    "DELETE FROM artist_releases_cache WHERE profile_id = ?", (pid,)
                ).rowcount
            return {
                "outbox": int(outbox_del or 0),
                "stats": int(stats_del or 0),
                "lyrics_offsets": int(offsets_del or 0),
                "session_bookmarks": int(bookmark_del or 0),
                "playlist_cleaner_snapshots": int(snapshots_del or 0),
                "play_history": int(history_del or 0),
                "artist_releases_cache": int(releases_del or 0),
            }

    # ------------------------------------------------------------------
    # Queue Metadata (and generic JSON state blobs)
    # ------------------------------------------------------------------

    def get_queue_metadata(self, key: str) -> Any | None:
        if not isinstance(key, str) or not key.strip():
            return None
        with self._lock:
            conn = self._require_conn()
            row = conn.execute(
                "SELECT payload_json FROM queue_metadata WHERE key = ?",
                (key.strip(),),
            ).fetchone()
            if row is None:
                return None
            try:
                return json.loads(row["payload_json"])
            except (ValueError, TypeError):
                return None

    def set_queue_metadata(self, key: str, payload: Any) -> None:
        if not isinstance(key, str) or not key.strip():
            raise ValueError("key must be a non-empty string")
        now = time.time()
        raw = json.dumps(payload)
        with self._lock:
            conn = self._require_conn()
            with conn:
                conn.execute(
                    """
                    INSERT INTO queue_metadata (key, payload_json, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET
                        payload_json = excluded.payload_json,
                        updated_at = excluded.updated_at
                    """,
                    (key.strip(), raw, now),
                )

    def delete_queue_metadata(self, key: str) -> None:
        if not isinstance(key, str) or not key.strip():
            return
        with self._lock:
            conn = self._require_conn()
            with conn:
                conn.execute("DELETE FROM queue_metadata WHERE key = ?", (key.strip(),))

    # ------------------------------------------------------------------
    # SSD Write Coalescing Buffer (DATA-05, D-07)
    # ------------------------------------------------------------------

    def queue_coalesced_write(self, kind: str, *args: Any, **kwargs: Any) -> None:
        """Buffer frequent bookmark, cache-touch, or queue-metadata writes in memory."""
        with self._lock:
            if kind in ("session_bookmark", "bookmark"):
                payload = args[0] if args else kwargs.get("payload")
                if not isinstance(payload, dict):
                    raise ValueError("session_bookmark payload must be a dict")
                self._dirty_bookmark = dict(payload)
                self._dirty_bookmark_pending = True
            elif kind in ("cache_touch", "touch_cache_entry"):
                cache_key = args[0] if len(args) > 0 else kwargs["cache_key"]
                category = args[1] if len(args) > 1 else kwargs["category"]
                file_path = args[2] if len(args) > 2 else kwargs.get("file_path")
                size_bytes = args[3] if len(args) > 3 else kwargs.get("size_bytes", 0)
                ttl_seconds = args[4] if len(args) > 4 else kwargs.get("ttl_seconds", DEFAULT_CACHE_TTL_SECONDS)
                now_val = args[5] if len(args) > 5 else kwargs.get("now")
                if not isinstance(cache_key, str) or not cache_key.strip():
                    raise ValueError("cache_key must be a non-empty string")
                ts = float(now_val if now_val is not None else time.time())
                expires_at = (ts + float(ttl_seconds)) if ttl_seconds is not None else None
                size_val = max(0, int(size_bytes))
                self._dirty_cache_touches[cache_key.strip()] = (
                    category,
                    file_path,
                    size_val,
                    ts,
                    expires_at,
                )
            elif kind in ("queue_metadata", "queue_meta"):
                key = args[0] if len(args) > 0 else kwargs["key"]
                payload = args[1] if len(args) > 1 else kwargs.get("payload")
                if not isinstance(key, str) or not key.strip():
                    raise ValueError("key must be a non-empty string")
                self._dirty_queue_meta[key.strip()] = (json.dumps(payload), time.time())
            else:
                raise ValueError(f"Unsupported coalesced write kind: {kind!r}")

    def maybe_flush_coalesced(self, now: float | None = None) -> dict[str, Any]:
        """Flush coalesced writes if COALESCE_FLUSH_INTERVAL_S has elapsed."""
        current_mono = float(now if now is not None else time.monotonic())
        with self._lock:
            has_dirty = bool(self._dirty_cache_touches or self._dirty_bookmark_pending or self._dirty_queue_meta)
            if not has_dirty or (current_mono - self._last_coalesce_flush_mono) < COALESCE_FLUSH_INTERVAL_S:
                return {
                    "flushed_cache_touches": 0,
                    "flushed_bookmark": 0,
                    "flushed_queue_meta": 0,
                    "reason": "deferred",
                }
            return self.flush_all_coalesced(reason="periodic", now=current_mono)

    def flush_all_coalesced(
        self,
        reason: str = "periodic",
        now: float | None = None,
    ) -> dict[str, Any]:
        """Flush all buffered dirty writes to SQLite in a single transaction."""
        current_mono = float(now if now is not None else time.monotonic())
        with self._lock:
            flushed_touches = len(self._dirty_cache_touches)
            flushed_bookmark = 1 if self._dirty_bookmark_pending else 0
            flushed_meta = len(self._dirty_queue_meta)
            if not (flushed_touches or flushed_bookmark or flushed_meta):
                self._last_coalesce_flush_mono = current_mono
                return {
                    "flushed_cache_touches": 0,
                    "flushed_bookmark": 0,
                    "flushed_queue_meta": 0,
                    "reason": reason,
                }

            conn = self._require_conn()
            wall_now = time.time()
            with conn:
                if self._dirty_bookmark_pending and self._dirty_bookmark is not None:
                    conn.execute(
                        """
                        INSERT INTO session_bookmarks (profile_id, payload_json, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(profile_id) DO UPDATE SET
                            payload_json = excluded.payload_json,
                            updated_at = excluded.updated_at
                        """,
                        (self._active_profile_id, json.dumps(self._dirty_bookmark), wall_now),
                    )
                for cache_key, (category, file_path, size_val, ts, expires_at) in self._dirty_cache_touches.items():
                    conn.execute(
                        """
                        INSERT INTO cache_index (
                            cache_key, category, file_path, size_bytes, last_accessed_at, expires_at
                        )
                        VALUES (?, ?, ?, ?, ?, ?)
                        ON CONFLICT(cache_key) DO UPDATE SET
                            category = excluded.category,
                            file_path = excluded.file_path,
                            size_bytes = excluded.size_bytes,
                            last_accessed_at = excluded.last_accessed_at,
                            expires_at = excluded.expires_at
                        """,
                        (cache_key, category, file_path, size_val, ts, expires_at),
                    )
                for meta_key, (raw_json, updated_at) in self._dirty_queue_meta.items():
                    conn.execute(
                        """
                        INSERT INTO queue_metadata (key, payload_json, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(key) DO UPDATE SET
                            payload_json = excluded.payload_json,
                            updated_at = excluded.updated_at
                        """,
                        (meta_key, raw_json, updated_at),
                    )

            self._dirty_bookmark = None
            self._dirty_bookmark_pending = False
            self._dirty_cache_touches.clear()
            self._dirty_queue_meta.clear()
            self._last_coalesce_flush_mono = current_mono

            return {
                "flushed_cache_touches": flushed_touches,
                "flushed_bookmark": flushed_bookmark,
                "flushed_queue_meta": flushed_meta,
                "reason": reason,
            }

    # ------------------------------------------------------------------
    # Cache Index & Bounded LRU/TTL Eviction
    # ------------------------------------------------------------------

    def touch_cache_entry(
        self,
        cache_key: str,
        category: str,
        file_path: str | None,
        size_bytes: int,
        ttl_seconds: float | None = DEFAULT_CACHE_TTL_SECONDS,
        now: float | None = None,
    ) -> None:
        if not isinstance(cache_key, str) or not cache_key.strip():
            raise ValueError("cache_key must be a non-empty string")
        ts = float(now if now is not None else time.time())
        expires_at = (ts + float(ttl_seconds)) if ttl_seconds is not None else None
        size_val = max(0, int(size_bytes))
        with self._lock:
            conn = self._require_conn()
            with conn:
                conn.execute(
                    """
                    INSERT INTO cache_index (cache_key, category, file_path, size_bytes, last_accessed_at, expires_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(cache_key) DO UPDATE SET
                        category = excluded.category,
                        file_path = excluded.file_path,
                        size_bytes = excluded.size_bytes,
                        last_accessed_at = excluded.last_accessed_at,
                        expires_at = excluded.expires_at
                    """,
                    (cache_key.strip(), category, file_path, size_val, ts, expires_at),
                )

    def get_cache_entry(self, cache_key: str) -> dict[str, Any] | None:
        if not isinstance(cache_key, str) or not cache_key.strip():
            return None
        with self._lock:
            conn = self._require_conn()
            row = conn.execute(
                """
                SELECT cache_key, category, file_path, size_bytes, last_accessed_at, expires_at
                FROM cache_index WHERE cache_key = ?
                """,
                (cache_key.strip(),),
            ).fetchone()
            return dict(row) if row is not None else None

    @staticmethod
    def _clamp_quota_mb(quota_mb: int) -> int:
        return max(MIN_CACHE_QUOTA_MB, min(MAX_CACHE_QUOTA_MB, int(quota_mb)))

    def set_cache_quota_mb(self, quota_mb: int) -> int:
        """Configure the active cache disk quota (clamped to 250..1024 MB)."""
        clamped = self._clamp_quota_mb(quota_mb)
        with self._lock:
            self._cache_quota_mb = clamped
        return clamped

    def get_cache_usage(self, quota_mb: int | None = None) -> dict[str, Any]:
        """Return live disk cache usage statistics for the Settings UI."""
        with self._lock:
            resolved_quota = self._clamp_quota_mb(quota_mb) if quota_mb is not None else self._cache_quota_mb
            conn = self._require_conn()
            row = conn.execute(
                "SELECT COALESCE(SUM(size_bytes), 0) AS total_bytes, COUNT(*) AS entry_count FROM cache_index"
            ).fetchone()
            used_bytes = int(row["total_bytes"]) if row is not None else 0
            entry_count = int(row["entry_count"]) if row is not None else 0
            return {
                "used_bytes": used_bytes,
                "used_mb": round(used_bytes / (1024 * 1024), 2),
                "quota_mb": resolved_quota,
                "entry_count": entry_count,
            }

    def _allowed_cache_roots(self) -> tuple[Path, ...]:
        roots: list[Path] = []
        if CACHE_DIR:
            roots.append(Path(CACHE_DIR).resolve())
        if self._cache_root:
            roots.append(Path(self._cache_root).resolve())
        else:
            roots.append(Path(self._db_path).resolve().parent)
        return tuple(roots)

    def _is_safe_cache_file(self, file_path: str | None) -> Path | None:
        if not file_path or not isinstance(file_path, str):
            return None
        try:
            candidate = Path(file_path)
            if candidate.is_symlink():
                return None
            resolved = candidate.resolve()
            for root in self._allowed_cache_roots():
                if resolved != root and resolved.is_relative_to(root):
                    rel = resolved.relative_to(root)
                    safe_target = resolve_safe_cache_path(resolved.parent, resolved.name)
                    if safe_target == resolved and rel.parts:
                        return resolved
        except (OSError, ValueError):
            return None
        return None

    def _unlink_if_exists(self, file_path: str | None) -> None:
        safe_path = self._is_safe_cache_file(file_path)
        if safe_path is None:
            return
        try:
            if safe_path.is_file():
                os.remove(safe_path)
        except OSError:
            pass

    def clear_all_cache(self) -> dict[str, int]:
        """Clear all indexed cache entries and safely unlink files within Deckify's cache dir."""
        paths_to_unlink: list[str | None] = []
        freed_bytes = 0
        cleared_entries = 0
        with self._lock:
            self._dirty_cache_touches.clear()
            conn = self._require_conn()
            with conn:
                rows = conn.execute("SELECT file_path, size_bytes FROM cache_index").fetchall()
                for row in rows:
                    paths_to_unlink.append(row["file_path"])
                    freed_bytes += int(row["size_bytes"] or 0)
                    cleared_entries += 1
                conn.execute("DELETE FROM cache_index")
        for path in paths_to_unlink:
            self._unlink_if_exists(path)
        return {
            "cleared_entries": cleared_entries,
            "freed_bytes": freed_bytes,
        }

    def evict_cache(
        self,
        max_bytes: int | None = None,
        category: str | None = None,
        ttl_seconds: float | None = DEFAULT_CACHE_TTL_SECONDS,
        now: float | None = None,
        cache_quota_mb: int | None = None,
    ) -> dict[str, int]:
        """Evict expired and LRU cache entries beyond max_bytes, unlinking files from disk."""
        if max_bytes is None:
            if cache_quota_mb is not None:
                effective_max_bytes = self._clamp_quota_mb(cache_quota_mb) * 1024 * 1024
            else:
                effective_max_bytes = self._cache_quota_mb * 1024 * 1024
        else:
            effective_max_bytes = int(max_bytes)

        current_time = float(now if now is not None else time.time())
        cutoff_accessed = (current_time - float(ttl_seconds)) if ttl_seconds is not None else None
        evicted_expired = 0
        evicted_lru = 0
        freed_bytes = 0
        paths_to_unlink: list[str | None] = []

        with self._lock:
            conn = self._require_conn()
            with conn:
                # 1. Expired entries (explicit expires_at or older than ttl_seconds)
                if category is not None:
                    if cutoff_accessed is not None:
                        expired_rows = conn.execute(
                            """
                            SELECT cache_key, file_path, size_bytes FROM cache_index
                            WHERE category = ? AND (
                                (expires_at IS NOT NULL AND expires_at <= ?)
                                OR last_accessed_at <= ?
                            )
                            """,
                            (category, current_time, cutoff_accessed),
                        ).fetchall()
                    else:
                        expired_rows = conn.execute(
                            """
                            SELECT cache_key, file_path, size_bytes FROM cache_index
                            WHERE category = ? AND expires_at IS NOT NULL AND expires_at <= ?
                            """,
                            (category, current_time),
                        ).fetchall()
                else:
                    if cutoff_accessed is not None:
                        expired_rows = conn.execute(
                            """
                            SELECT cache_key, file_path, size_bytes FROM cache_index
                            WHERE (expires_at IS NOT NULL AND expires_at <= ?)
                               OR last_accessed_at <= ?
                            """,
                            (current_time, cutoff_accessed),
                        ).fetchall()
                    else:
                        expired_rows = conn.execute(
                            """
                            SELECT cache_key, file_path, size_bytes FROM cache_index
                            WHERE expires_at IS NOT NULL AND expires_at <= ?
                            """,
                            (current_time,),
                        ).fetchall()

                for row in expired_rows:
                    conn.execute("DELETE FROM cache_index WHERE cache_key = ?", (row["cache_key"],))
                    paths_to_unlink.append(row["file_path"])
                    evicted_expired += 1
                    freed_bytes += int(row["size_bytes"] or 0)

                # 2. Bounded size LRU eviction
                if category is not None:
                    total_row = conn.execute(
                        "SELECT COALESCE(SUM(size_bytes), 0) AS total FROM cache_index WHERE category = ?",
                        (category,),
                    ).fetchone()
                    total_bytes = int(total_row["total"]) if total_row is not None else 0
                    if total_bytes > effective_max_bytes:
                        candidates = conn.execute(
                            """
                            SELECT cache_key, file_path, size_bytes FROM cache_index
                            WHERE category = ?
                            ORDER BY last_accessed_at ASC
                            """,
                            (category,),
                        ).fetchall()
                    else:
                        candidates = []
                else:
                    total_row = conn.execute("SELECT COALESCE(SUM(size_bytes), 0) AS total FROM cache_index").fetchone()
                    total_bytes = int(total_row["total"]) if total_row is not None else 0
                    if total_bytes > effective_max_bytes:
                        candidates = conn.execute(
                            """
                            SELECT cache_key, file_path, size_bytes FROM cache_index
                            ORDER BY last_accessed_at ASC
                            """
                        ).fetchall()
                    else:
                        candidates = []

                for row in candidates:
                    if total_bytes <= effective_max_bytes:
                        break
                    sz = int(row["size_bytes"] or 0)
                    conn.execute("DELETE FROM cache_index WHERE cache_key = ?", (row["cache_key"],))
                    paths_to_unlink.append(row["file_path"])
                    total_bytes -= sz
                    evicted_lru += 1
                    freed_bytes += sz

        for path in paths_to_unlink:
            self._unlink_if_exists(path)

        return {
            "evicted_expired": evicted_expired,
            "evicted_lru": evicted_lru,
            "freed_bytes": freed_bytes,
        }

    # ------------------------------------------------------------------
    # Legacy JSON Migration (*.migrated.bak)
    # ------------------------------------------------------------------

    def migrate_legacy_json(self, settings_dir: str) -> dict[str, str]:
        """Import legacy JSON state files once into SQLite and rename originals to *.migrated.bak."""
        statuses: dict[str, str] = {}
        if not settings_dir or not os.path.isdir(settings_dir):
            return {fname: "skipped" for fname in LEGACY_JSON_FILES}

        for fname in LEGACY_JSON_FILES:
            src = os.path.join(settings_dir, fname)
            bak = f"{src}.migrated.bak"
            if os.path.exists(bak) or not os.path.isfile(src):
                statuses[fname] = "skipped"
                continue

            try:
                with open(src, encoding="utf-8") as f:
                    raw = json.load(f)
            except (OSError, ValueError, TypeError) as exc:
                with contextlib.suppress(Exception):
                    decky.logger.warning(f"[StorageService] Corrupt legacy JSON {src}: {exc}; quarantining.")
                quarantine_corrupt_file(src)
                statuses[fname] = "quarantined"
                continue

            now = time.time()
            try:
                with self._lock:
                    conn = self._require_conn()
                    with conn:
                        if fname == "listening_stats.json":
                            if not isinstance(raw, dict):
                                raise ValueError("listening_stats.json must be a dict")
                            raw_days = raw.get("days")
                            days: dict[str, Any] = raw_days if isinstance(raw_days, dict) else {}
                            for date_key, day_val in days.items():
                                if isinstance(date_key, str) and isinstance(day_val, dict):
                                    music_ms = int(day_val.get("music_ms", 0) or 0)
                                    podcast_ms = int(day_val.get("podcast_ms", 0) or 0)
                                    conn.execute(
                                        """
                                        INSERT OR IGNORE INTO listening_stats_daily
                                            (profile_id, date_key, music_ms, podcast_ms, payload_json, updated_at)
                                        VALUES (?, ?, ?, ?, ?, ?)
                                        """,
                                        (DEFAULT_PROFILE_ID, date_key, music_ms, podcast_ms, json.dumps(day_val), now),
                                    )
                        elif fname == "lyrics_offsets.json":
                            if not isinstance(raw, dict):
                                raise ValueError("lyrics_offsets.json must be a dict")
                            for track_id, offset_val in raw.items():
                                if isinstance(track_id, str) and track_id.strip() and not isinstance(offset_val, bool):
                                    try:
                                        ival = int(offset_val)
                                    except (TypeError, ValueError):
                                        continue
                                    if ival != 0:
                                        conn.execute(
                                            """
                                            INSERT OR IGNORE INTO lyrics_offsets
                                                (profile_id, track_id, offset_ms, updated_at)
                                            VALUES (?, ?, ?, ?)
                                            """,
                                            (DEFAULT_PROFILE_ID, track_id.strip(), ival, now),
                                        )
                        elif fname == "session_bookmark.json":
                            if not isinstance(raw, dict):
                                raise ValueError("session_bookmark.json must be a dict")
                            conn.execute(
                                """
                                INSERT OR IGNORE INTO session_bookmarks (profile_id, payload_json, updated_at)
                                VALUES (?, ?, ?)
                                """,
                                (DEFAULT_PROFILE_ID, json.dumps(raw), now),
                            )
                        elif fname in ("discovery_mixes.json", "offline_downloads.json"):
                            meta_key = fname[:-5]  # strip .json
                            conn.execute(
                                """
                                INSERT OR IGNORE INTO queue_metadata (key, payload_json, updated_at)
                                VALUES (?, ?, ?)
                                """,
                                (meta_key, json.dumps(raw), now),
                            )
                os.replace(src, bak)
                statuses[fname] = "migrated"
            except Exception as exc:
                with contextlib.suppress(Exception):
                    decky.logger.warning(f"[StorageService] Failed migrating {src}: {exc}; quarantining.")
                quarantine_corrupt_file(src)
                statuses[fname] = "quarantined"

        return statuses

    # ------------------------------------------------------------------
    # Offline Mutation Outbox (Schema v2, DATA-01)
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_outbox_dict(row: sqlite3.Row) -> dict[str, Any]:
        raw_payload = row["payload_json"]
        try:
            payload = json.loads(raw_payload) if raw_payload else {}
            if not isinstance(payload, dict):
                payload = {}
        except (ValueError, TypeError):
            payload = {}
        try:
            row_profile_id = str(row["profile_id"] or DEFAULT_PROFILE_ID)
        except (IndexError, KeyError):
            row_profile_id = DEFAULT_PROFILE_ID
        return {
            "id": int(row["id"]),
            "profile_id": row_profile_id,
            "mutation_type": str(row["mutation_type"]),
            "resource_key": str(row["resource_key"]),
            "payload": payload,
            "created_at": float(row["created_at"]),
            "status": str(row["status"]),
            "attempts": int(row["attempts"] or 0),
            "last_error": row["last_error"],
            "http_status": int(row["http_status"]) if row["http_status"] is not None else None,
        }

    @staticmethod
    def _compact_outbox_unlocked(conn: sqlite3.Connection, profile_id: str | None = None) -> dict[str, int]:
        if profile_id is not None:
            rows = conn.execute(
                """
                SELECT id, profile_id, mutation_type, resource_key, created_at
                FROM offline_mutation_outbox
                WHERE status = 'pending' AND profile_id = ?
                ORDER BY created_at ASC, id ASC
                """,
                (profile_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, profile_id, mutation_type, resource_key, created_at
                FROM offline_mutation_outbox
                WHERE status = 'pending'
                ORDER BY created_at ASC, id ASC
                """
            ).fetchall()

        grouped: dict[tuple[str, str], list[sqlite3.Row]] = {}
        for row in rows:
            grouped.setdefault((str(row["profile_id"]), str(row["resource_key"])), []).append(row)

        ids_to_delete: list[int] = []
        for _, group in grouped.items():
            if len(group) < 2:
                continue
            types = [str(r["mutation_type"]) for r in group]
            if all(t in ("like_track", "unlike_track") for t in types) or all(
                t in ("playlist_add", "playlist_remove") for t in types
            ):
                if types[0] != types[-1]:
                    ids_to_delete.extend(int(r["id"]) for r in group)
                else:
                    ids_to_delete.extend(int(r["id"]) for r in group[:-1])
            elif all(t == "lyrics_offset" for t in types):
                ids_to_delete.extend(int(r["id"]) for r in group[:-1])
            else:
                ids_to_delete.extend(int(r["id"]) for r in group[:-1])

        if ids_to_delete:
            conn.executemany(
                "DELETE FROM offline_mutation_outbox WHERE id = ?",
                [(mid,) for mid in ids_to_delete],
            )

        if profile_id is not None:
            remaining_row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM offline_mutation_outbox WHERE status = 'pending' AND profile_id = ?",
                (profile_id,),
            ).fetchone()
        else:
            remaining_row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM offline_mutation_outbox WHERE status = 'pending'"
            ).fetchone()
        remaining = int(remaining_row["cnt"]) if remaining_row is not None else 0
        return {"removed": len(ids_to_delete), "remaining": remaining}

    def enqueue_outbox_mutation(
        self,
        mutation_type: str,
        resource_key: str,
        payload: dict[str, Any] | None = None,
        created_at: float | None = None,
        *,
        profile_id: str | None = None,
    ) -> int:
        if not isinstance(mutation_type, str) or mutation_type not in ALLOWED_OUTBOX_MUTATION_TYPES:
            raise ValueError(f"Unsupported outbox mutation_type: {mutation_type!r}")
        if not isinstance(resource_key, str) or not resource_key.strip():
            raise ValueError("resource_key must be a non-empty string")
        key = resource_key.strip()
        payload_json = json.dumps(payload if isinstance(payload, dict) else {}, sort_keys=True)
        ts = float(created_at) if created_at is not None else time.time()

        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                cnt_row = conn.execute("SELECT COUNT(*) AS cnt FROM offline_mutation_outbox").fetchone()
                total_rows = int(cnt_row["cnt"]) if cnt_row is not None else 0
                if total_rows >= MAX_OUTBOX_ROWS:
                    self._compact_outbox_unlocked(conn)
                    cnt_row = conn.execute("SELECT COUNT(*) AS cnt FROM offline_mutation_outbox").fetchone()
                    total_rows = int(cnt_row["cnt"]) if cnt_row is not None else 0
                    if total_rows >= MAX_OUTBOX_ROWS:
                        raise RuntimeError(f"Offline mutation outbox full (max {MAX_OUTBOX_ROWS})")
                cur = conn.execute(
                    """
                    INSERT INTO offline_mutation_outbox
                        (profile_id, mutation_type, resource_key, payload_json, created_at, status, attempts)
                    VALUES (?, ?, ?, ?, ?, 'pending', 0)
                    """,
                    (pid, mutation_type, key, payload_json, ts),
                )
                return int(cur.lastrowid or 0)

    def list_outbox_mutations(
        self,
        status: str | None = None,
        limit: int = 200,
        *,
        profile_id: str | None = None,
    ) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), MAX_OUTBOX_ROWS))
        if status is not None and status not in ("pending", "failed"):
            raise ValueError(f"Invalid outbox status filter: {status!r}")
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            if status is not None:
                rows = conn.execute(
                    """
                    SELECT id, profile_id, mutation_type, resource_key, payload_json, created_at,
                           status, attempts, last_error, http_status
                    FROM offline_mutation_outbox
                    WHERE profile_id = ? AND status = ?
                    ORDER BY created_at ASC, id ASC
                    LIMIT ?
                    """,
                    (pid, status, safe_limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT id, profile_id, mutation_type, resource_key, payload_json, created_at,
                           status, attempts, last_error, http_status
                    FROM offline_mutation_outbox
                    WHERE profile_id = ?
                    ORDER BY created_at ASC, id ASC
                    LIMIT ?
                    """,
                    (pid, safe_limit),
                ).fetchall()
            return [self._row_to_outbox_dict(r) for r in rows]

    def compact_outbox_mutations(self, *, profile_id: str | None = None) -> dict[str, int]:
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                return self._compact_outbox_unlocked(conn, profile_id=pid)

    def mark_outbox_failed(
        self,
        mutation_id: int,
        http_status: int | None,
        last_error: str,
    ) -> bool:
        with self._lock:
            conn = self._require_conn()
            with conn:
                cur = conn.execute(
                    """
                    UPDATE offline_mutation_outbox
                    SET status = 'failed',
                        attempts = attempts + 1,
                        http_status = ?,
                        last_error = ?
                    WHERE id = ?
                    """,
                    (int(http_status) if http_status is not None else None, str(last_error or ""), int(mutation_id)),
                )
                return cur.rowcount > 0

    def increment_outbox_attempt(
        self,
        mutation_id: int,
        last_error: str = "",
        http_status: int | None = None,
    ) -> bool:
        with self._lock:
            conn = self._require_conn()
            with conn:
                cur = conn.execute(
                    """
                    UPDATE offline_mutation_outbox
                    SET attempts = attempts + 1,
                        http_status = ?,
                        last_error = ?
                    WHERE id = ?
                    """,
                    (int(http_status) if http_status is not None else None, str(last_error or ""), int(mutation_id)),
                )
                return cur.rowcount > 0

    def delete_outbox_mutation(self, mutation_id: int) -> bool:
        with self._lock:
            conn = self._require_conn()
            with conn:
                cur = conn.execute(
                    "DELETE FROM offline_mutation_outbox WHERE id = ?",
                    (int(mutation_id),),
                )
                return cur.rowcount > 0

    def clear_outbox_mutations(self, status: str | None = None, *, profile_id: str | None = None) -> int:
        if status is not None and status not in ("pending", "failed"):
            raise ValueError(f"Invalid outbox status filter: {status!r}")
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                if status is not None:
                    cur = conn.execute(
                        "DELETE FROM offline_mutation_outbox WHERE profile_id = ? AND status = ?",
                        (pid, status),
                    )
                else:
                    cur = conn.execute("DELETE FROM offline_mutation_outbox WHERE profile_id = ?", (pid,))
                return int(cur.rowcount)

    def get_outbox_summary(self, limit: int = 200, *, profile_id: str | None = None) -> dict[str, Any]:
        safe_limit = max(1, min(int(limit), MAX_OUTBOX_ROWS))
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            counts = conn.execute(
                """
                SELECT status, COUNT(*) AS cnt
                FROM offline_mutation_outbox
                WHERE profile_id = ?
                GROUP BY status
                """,
                (pid,),
            ).fetchall()
            pending_count = 0
            failed_count = 0
            for row in counts:
                if row["status"] == "pending":
                    pending_count = int(row["cnt"])
                elif row["status"] == "failed":
                    failed_count = int(row["cnt"])
            pending_rows = conn.execute(
                """
                SELECT id, profile_id, mutation_type, resource_key, payload_json, created_at,
                       status, attempts, last_error, http_status
                FROM offline_mutation_outbox
                WHERE profile_id = ? AND status = 'pending'
                ORDER BY created_at ASC, id ASC
                LIMIT ?
                """,
                (pid, safe_limit),
            ).fetchall()
            failed_rows = conn.execute(
                """
                SELECT id, profile_id, mutation_type, resource_key, payload_json, created_at,
                       status, attempts, last_error, http_status
                FROM offline_mutation_outbox
                WHERE profile_id = ? AND status = 'failed'
                ORDER BY created_at ASC, id ASC
                LIMIT ?
                """,
                (pid, safe_limit),
            ).fetchall()
            return {
                "pending_count": pending_count,
                "failed_count": failed_count,
                "pending_items": [self._row_to_outbox_dict(r) for r in pending_rows],
                "failed_items": [self._row_to_outbox_dict(r) for r in failed_rows],
            }

    # ------------------------------------------------------------------
    # Shared Local Music Library (Schema v3, LOCAL-01)
    # ------------------------------------------------------------------

    def get_local_tracks_index(self) -> dict[str, tuple[float, int]]:
        """Return mapping of path -> (mtime, size_bytes) for incremental scanning."""
        with self._lock:
            conn = self._require_conn()
            rows = conn.execute("SELECT path, mtime, size_bytes FROM local_tracks").fetchall()
            return {str(r["path"]): (float(r["mtime"]), int(r["size_bytes"])) for r in rows}

    def upsert_local_tracks(self, rows: list[dict[str, Any]]) -> int:
        """Insert or update shared local_tracks metadata rows."""
        if not rows:
            return 0
        now = time.time()
        params: list[tuple[Any, ...]] = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            path = str(row.get("path") or "").strip()
            if not path:
                continue
            params.append(
                (
                    path,
                    str(row.get("root_dir") or ""),
                    str(row.get("title") or os.path.splitext(os.path.basename(path))[0]),
                    str(row.get("artist") or ""),
                    str(row.get("album") or ""),
                    str(row.get("album_artist") or ""),
                    int(row.get("track_number") or 0),
                    int(row.get("year") or 0),
                    int(row.get("duration_ms") or 0),
                    str(row.get("format") or ""),
                    int(row.get("size_bytes") or 0),
                    float(row.get("mtime") or 0.0),
                    row.get("cover_key") if row.get("cover_key") else None,
                    float(row.get("updated_at") or now),
                )
            )
        if not params:
            return 0
        with self._lock:
            conn = self._require_conn()
            with conn:
                conn.executemany(
                    """
                    INSERT INTO local_tracks (
                        path, root_dir, title, artist, album, album_artist,
                        track_number, year, duration_ms, format, size_bytes,
                        mtime, cover_key, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(path) DO UPDATE SET
                        root_dir = excluded.root_dir,
                        title = excluded.title,
                        artist = excluded.artist,
                        album = excluded.album,
                        album_artist = excluded.album_artist,
                        track_number = excluded.track_number,
                        year = excluded.year,
                        duration_ms = excluded.duration_ms,
                        format = excluded.format,
                        size_bytes = excluded.size_bytes,
                        mtime = excluded.mtime,
                        cover_key = excluded.cover_key,
                        updated_at = excluded.updated_at
                    """,
                    params,
                )
            return len(params)

    def list_local_tracks(self, query: str = "") -> list[dict[str, Any]]:
        """List shared local tracks, optionally filtered by case-insensitive substring query."""
        q = str(query or "").strip().lower()
        with self._lock:
            conn = self._require_conn()
            if q:
                pattern = f"%{q}%"
                rows = conn.execute(
                    """
                    SELECT path, root_dir, title, artist, album, album_artist,
                           track_number, year, duration_ms, format, size_bytes,
                           mtime, cover_key, updated_at
                    FROM local_tracks
                    WHERE lower(title) LIKE ?
                       OR lower(artist) LIKE ?
                       OR lower(album) LIKE ?
                       OR lower(path) LIKE ?
                    ORDER BY lower(artist) ASC, lower(album) ASC, track_number ASC, lower(title) ASC
                    """,
                    (pattern, pattern, pattern, pattern),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT path, root_dir, title, artist, album, album_artist,
                           track_number, year, duration_ms, format, size_bytes,
                           mtime, cover_key, updated_at
                    FROM local_tracks
                    ORDER BY lower(artist) ASC, lower(album) ASC, track_number ASC, lower(title) ASC
                    """
                ).fetchall()
            return [dict(r) for r in rows]

    def delete_local_tracks_by_paths(self, paths: list[str] | set[str]) -> int:
        """Delete local_tracks rows for the given file paths."""
        clean = [(str(p),) for p in paths if p]
        if not clean:
            return 0
        with self._lock:
            conn = self._require_conn()
            with conn:
                cur = conn.executemany("DELETE FROM local_tracks WHERE path = ?", clean)
                return int(cur.rowcount or 0)

    # ------------------------------------------------------------------
    # Phase 41: Playlist Cleaner Snapshots (Schema v4, LIB-01 / D-04)
    # ------------------------------------------------------------------

    def save_cleaner_snapshot(
        self,
        playlist_id: str,
        removed_items: list[dict[str, Any]],
        snapshot_id: str = "",
        profile_id: str | None = None,
    ) -> str:
        """Persist a one-time undo snapshot for a playlist clean operation and return undo_id."""
        clean_playlist_id = str(playlist_id or "").strip()
        if not clean_playlist_id:
            raise ValueError("playlist_id must be a non-empty string")
        undo_id = secrets.token_hex(8)
        raw_items = json.dumps(list(removed_items or []))
        now = time.time()
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                conn.execute(
                    """
                    INSERT INTO playlist_cleaner_snapshots (
                        undo_id, profile_id, playlist_id, snapshot_id,
                        removed_items_json, restored, created_at
                    )
                    VALUES (?, ?, ?, ?, ?, 0, ?)
                    """,
                    (undo_id, pid, clean_playlist_id, str(snapshot_id or ""), raw_items, now),
                )
        return undo_id

    def get_cleaner_snapshot(self, undo_id: str, profile_id: str | None = None) -> dict[str, Any] | None:
        """Return a cleaner snapshot scoped to the active or given profile_id, or None."""
        clean_undo_id = str(undo_id or "").strip()
        if not clean_undo_id:
            return None
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            row = conn.execute(
                """
                SELECT undo_id, profile_id, playlist_id, snapshot_id,
                       removed_items_json, restored, created_at
                FROM playlist_cleaner_snapshots
                WHERE undo_id = ? AND profile_id = ?
                """,
                (clean_undo_id, pid),
            ).fetchone()
            if row is None:
                return None
            try:
                removed_items = json.loads(row["removed_items_json"])
                if not isinstance(removed_items, list):
                    removed_items = []
            except (ValueError, TypeError):
                removed_items = []
            return {
                "undo_id": str(row["undo_id"]),
                "profile_id": str(row["profile_id"]),
                "playlist_id": str(row["playlist_id"]),
                "snapshot_id": str(row["snapshot_id"] or ""),
                "removed_items": removed_items,
                "restored": bool(row["restored"]),
                "created_at": float(row["created_at"]),
            }

    def mark_cleaner_snapshot_restored(self, undo_id: str, profile_id: str | None = None) -> bool:
        """Atomically mark a snapshot restored (0 -> 1); returns True only on first claim."""
        clean_undo_id = str(undo_id or "").strip()
        if not clean_undo_id:
            return False
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                cur = conn.execute(
                    """
                    UPDATE playlist_cleaner_snapshots
                    SET restored = 1
                    WHERE undo_id = ? AND profile_id = ? AND restored = 0
                    """,
                    (clean_undo_id, pid),
                )
                return int(cur.rowcount or 0) == 1

    # ------------------------------------------------------------------
    # Phase 41: Audio Features Cache (Schema v4, LIB-03 / D-09)
    # ------------------------------------------------------------------

    def get_cached_audio_features(self, track_ids: list[str] | set[str]) -> dict[str, dict[str, Any]]:
        """Return cached audio features (including negative-cache entries) keyed by track_id."""
        clean_ids = list({str(tid).strip() for tid in (track_ids or []) if str(tid or "").strip()})
        if not clean_ids:
            return {}
        result: dict[str, dict[str, Any]] = {}
        with self._lock:
            conn = self._require_conn()
            for idx in range(0, len(clean_ids), 500):
                batch = clean_ids[idx : idx + 500]
                placeholders = ",".join("?" for _ in batch)
                rows = conn.execute(
                    f"""
                    SELECT track_id, source, bpm, energy, pitch_class, mode, found, updated_at
                    FROM audio_features_cache
                    WHERE track_id IN ({placeholders})
                    """,  # nosec B608 - placeholders are generated '?' tokens only
                    tuple(batch),
                ).fetchall()
                for row in rows:
                    tid = str(row["track_id"])
                    result[tid] = {
                        "track_id": tid,
                        "source": str(row["source"] or ""),
                        "bpm": float(row["bpm"]) if row["bpm"] is not None else None,
                        "energy": float(row["energy"]) if row["energy"] is not None else None,
                        "pitch_class": int(row["pitch_class"]) if row["pitch_class"] is not None else None,
                        "mode": int(row["mode"]) if row["mode"] is not None else None,
                        "found": bool(row["found"]),
                        "updated_at": float(row["updated_at"]),
                    }
        return result

    def upsert_audio_features(self, rows: list[dict[str, Any]]) -> None:
        """Insert or update cached audio features rows (supports negative caching with found=False)."""
        if not rows:
            return
        now = time.time()
        params: list[tuple[Any, ...]] = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            tid = str(row.get("track_id") or "").strip()
            if not tid:
                continue
            bpm = float(row["bpm"]) if row.get("bpm") is not None else None
            energy = float(row["energy"]) if row.get("energy") is not None else None
            pitch_class = int(row["pitch_class"]) if row.get("pitch_class") is not None else None
            mode = int(row["mode"]) if row.get("mode") is not None else None
            found = 1 if row.get("found", True) else 0
            params.append(
                (
                    tid,
                    str(row.get("source") or ""),
                    bpm,
                    energy,
                    pitch_class,
                    mode,
                    found,
                    float(row.get("updated_at") or now),
                )
            )
        if not params:
            return
        with self._lock:
            conn = self._require_conn()
            with conn:
                conn.executemany(
                    """
                    INSERT INTO audio_features_cache (
                        track_id, source, bpm, energy, pitch_class, mode, found, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(track_id) DO UPDATE SET
                        source = excluded.source,
                        bpm = excluded.bpm,
                        energy = excluded.energy,
                        pitch_class = excluded.pitch_class,
                        mode = excluded.mode,
                        found = excluded.found,
                        updated_at = excluded.updated_at
                    """,
                    params,
                )

    # ------------------------------------------------------------------
    # Phase 41: Play History for Smart Shuffle (Schema v4, LIB-04 / D-11)
    # ------------------------------------------------------------------

    def record_track_play(
        self,
        track_id: str,
        track_uri: str,
        played_at: float | None = None,
        profile_id: str | None = None,
    ) -> None:
        """Record a played track event for the active or given profile_id."""
        uri = str(track_uri or "").strip()
        tid = str(track_id or "").strip()
        if not uri and tid:
            uri = tid if tid.startswith("spotify:") else f"spotify:track:{tid}"
        if not uri:
            return
        ts = float(played_at if played_at is not None else time.time())
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                conn.execute(
                    """
                    INSERT INTO play_history (profile_id, track_id, track_uri, played_at)
                    VALUES (?, ?, ?, ?)
                    """,
                    (pid, tid, uri, ts),
                )

    def get_recent_play_history(
        self,
        track_uris: list[str] | set[str],
        window_s: float = 86400,
        profile_id: str | None = None,
    ) -> dict[str, float]:
        """Return {track_uri: last_played_at} for tracks played within window_s for the active profile."""
        clean_uris = list({str(u).strip() for u in (track_uris or []) if str(u or "").strip()})
        if not clean_uris:
            return {}
        cutoff = time.time() - max(0.0, float(window_s))
        result: dict[str, float] = {}
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            for idx in range(0, len(clean_uris), 500):
                batch = clean_uris[idx : idx + 500]
                placeholders = ",".join("?" for _ in batch)
                rows = conn.execute(
                    f"""
                    SELECT track_uri, MAX(played_at) AS last_played_at
                    FROM play_history
                    WHERE profile_id = ? AND played_at >= ? AND track_uri IN ({placeholders})
                    GROUP BY track_uri
                    """,  # nosec B608 - placeholders are generated '?' tokens only
                    (pid, cutoff, *batch),
                ).fetchall()
                for row in rows:
                    result[str(row["track_uri"])] = float(row["last_played_at"])
        return result

    # ------------------------------------------------------------------
    # Phase 41: Artist Releases Cache for New Drops (Schema v4, LIB-04 / D-14)
    # ------------------------------------------------------------------

    def get_cached_artist_releases(
        self,
        artist_ids: list[str] | set[str],
        max_age_s: float = 21600,
        profile_id: str | None = None,
    ) -> dict[str, dict[str, Any]]:
        """Return non-expired cached artist releases keyed by artist_id for the active profile."""
        clean_ids = list({str(aid).strip() for aid in (artist_ids or []) if str(aid or "").strip()})
        if not clean_ids:
            return {}
        cutoff = time.time() - max(0.0, float(max_age_s))
        result: dict[str, dict[str, Any]] = {}
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            for idx in range(0, len(clean_ids), 500):
                batch = clean_ids[idx : idx + 500]
                placeholders = ",".join("?" for _ in batch)
                rows = conn.execute(
                    f"""
                    SELECT artist_id, artist_name, releases_json, checked_at
                    FROM artist_releases_cache
                    WHERE profile_id = ? AND checked_at >= ? AND artist_id IN ({placeholders})
                    """,  # nosec B608 - placeholders are generated '?' tokens only
                    (pid, cutoff, *batch),
                ).fetchall()
                for row in rows:
                    aid = str(row["artist_id"])
                    try:
                        releases = json.loads(row["releases_json"])
                        if not isinstance(releases, list):
                            releases = []
                    except (ValueError, TypeError):
                        releases = []
                    result[aid] = {
                        "artist_id": aid,
                        "artist_name": str(row["artist_name"] or ""),
                        "releases": releases,
                        "checked_at": float(row["checked_at"]),
                    }
        return result

    def upsert_artist_releases(
        self,
        artist_id: str,
        artist_name: str,
        releases: list[dict[str, Any]],
        checked_at: float | None = None,
        profile_id: str | None = None,
    ) -> None:
        """Insert or update cached New Drops releases for an artist scoped to profile_id."""
        clean_aid = str(artist_id or "").strip()
        if not clean_aid:
            return
        raw_releases = json.dumps(list(releases or []))
        ts = float(checked_at if checked_at is not None else time.time())
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                conn.execute(
                    """
                    INSERT INTO artist_releases_cache (
                        profile_id, artist_id, artist_name, releases_json, checked_at
                    )
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(profile_id, artist_id) DO UPDATE SET
                        artist_name = excluded.artist_name,
                        releases_json = excluded.releases_json,
                        checked_at = excluded.checked_at
                    """,
                    (pid, clean_aid, str(artist_name or ""), raw_releases, ts),
                )
