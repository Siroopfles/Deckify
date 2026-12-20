"""Unified SQLite WAL storage service with migrations, quarantine, and bounded cache eviction."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from typing import Any

from py_modules.core.db import _SQLITE_IDENT_RE as _SQLITE_IDENT_RE
from py_modules.core.db import SqliteDatabase
from py_modules.core.db import _safe_pragma_table_info as _safe_pragma_table_info
from py_modules.core.db import _safe_table_info as _safe_table_info
from py_modules.core.migrations import SCHEMA_VERSION as SCHEMA_VERSION
from py_modules.core.storage_cache import StorageCacheMixin
from py_modules.core.storage_cleaner import StorageCleanerMixin
from py_modules.core import storage_schema as _storage_schema
from py_modules.core.storage_schema import (
    _ACTIVE_STORAGE_LOCK,
    ALLOWED_OUTBOX_MUTATION_TYPES,
    COALESCE_FLUSH_INTERVAL_S,
    DEFAULT_CACHE_QUOTA_MB,
    DEFAULT_CACHE_TTL_SECONDS,
    DEFAULT_IMAGE_CACHE_BYTES,
    DEFAULT_PROFILE_ID,
    DEFAULT_TOTAL_CACHE_BYTES,
    LEGACY_JSON_FILES,
    MAX_CACHE_QUOTA_MB,
    MAX_OUTBOX_ROWS,
    MIN_CACHE_QUOTA_MB,
    StorageSchemaMixin,
    get_active_storage,
    set_active_storage,
)


class StorageService(StorageSchemaMixin, StorageCacheMixin, StorageCleanerMixin):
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
        self._db = SqliteDatabase(self._db_path, lock=self._lock)
        self._conn: sqlite3.Connection | None = None
        self._initialized = False
        self._active_profile_id: str = DEFAULT_PROFILE_ID
        self._dirty_cache_touches: dict[str, tuple[str, str | None, int, float, float | None]] = {}
        self._dirty_bookmark: dict[str, Any] | None = None
        self._dirty_bookmark_profile_id: str | None = None
        self._dirty_bookmark_pending: bool = False
        self._dirty_queue_meta: dict[str, tuple[str, float]] = {}
        self._last_coalesce_flush_mono: float = time.monotonic()
        if auto_initialize:
            self.initialize()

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


def __getattr__(name: str) -> Any:
    if name == "_ACTIVE_STORAGE":
        return _storage_schema._ACTIVE_STORAGE
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


__all__ = [
    "ALLOWED_OUTBOX_MUTATION_TYPES",
    "COALESCE_FLUSH_INTERVAL_S",
    "DEFAULT_CACHE_QUOTA_MB",
    "DEFAULT_CACHE_TTL_SECONDS",
    "DEFAULT_IMAGE_CACHE_BYTES",
    "DEFAULT_PROFILE_ID",
    "DEFAULT_TOTAL_CACHE_BYTES",
    "LEGACY_JSON_FILES",
    "MAX_CACHE_QUOTA_MB",
    "MAX_OUTBOX_ROWS",
    "MIN_CACHE_QUOTA_MB",
    "SCHEMA_VERSION",
    "StorageCacheMixin",
    "StorageCleanerMixin",
    "StorageSchemaMixin",
    "StorageService",
    "_ACTIVE_STORAGE",
    "_ACTIVE_STORAGE_LOCK",
    "_SQLITE_IDENT_RE",
    "_safe_pragma_table_info",
    "_safe_table_info",
    "get_active_storage",
    "set_active_storage",
]
