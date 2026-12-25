"""SQLite schema lifecycle, connection guards, and legacy JSON migration for StorageService."""

from __future__ import annotations

import contextlib
import json
import os
import sqlite3
import threading
import time
from typing import TYPE_CHECKING, Any, Self

from py_modules.core.atomic_io import quarantine_corrupt_file
from py_modules.core.db import _SQLITE_IDENT_RE as _SQLITE_IDENT_RE
from py_modules.core.db import SqliteDatabase
from py_modules.core.db import _safe_pragma_table_info as _safe_pragma_table_info
from py_modules.core.db import _safe_table_info as _safe_table_info
from py_modules.core.decky_shim import decky
from py_modules.core.migrations import SCHEMA_VERSION as SCHEMA_VERSION
from py_modules.core.migrations import apply_migrations

if TYPE_CHECKING:
    from py_modules.core.storage import StorageService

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


class StorageSchemaMixin:
    """Connection lifecycle, profile scoping, table inspection, and legacy JSON migration."""

    _db_path: str
    _lock: threading.RLock
    _db: SqliteDatabase
    _conn: sqlite3.Connection | None
    _initialized: bool
    _active_profile_id: str

    if TYPE_CHECKING:
        def flush_all_coalesced(self, reason: str = "periodic", now: float | None = None) -> dict[str, Any]: ...

    @property
    def db_path(self) -> str:
        return self._db_path

    def get_active_profile_id(self) -> str:
        with self._lock:
            return self._active_profile_id

    def set_active_profile_id(self, profile_id: str | None) -> str:
        cleaned = profile_id.strip() if isinstance(profile_id, str) and profile_id.strip() else DEFAULT_PROFILE_ID
        with self._lock:
            if (
                cleaned != self._active_profile_id
                and self._initialized
                and self._conn is not None
                and getattr(self, "_dirty_bookmark_pending", False)
            ):
                self.flush_all_coalesced(reason="profile_switch")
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
        rows = _safe_table_info(conn, table_name)
        return any(str(r["name"]) == column_name for r in rows)

    def __enter__(self) -> Self:
        if not self._initialized:
            self.initialize()
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.close()

    def _connect_and_verify(self) -> sqlite3.Connection:
        return self._db.connect_and_verify()

    def _quarantine_db_files(self) -> None:
        self._db.quarantine_db_files()

    def _apply_migrations(self, conn: sqlite3.Connection) -> None:
        apply_migrations(conn)

    def initialize(self) -> None:
        """Open SQLite WAL connection, verify integrity (quarantining corrupt DBs), and apply migrations."""
        with self._lock:
            if self._conn is not None and self._initialized:
                return
            conn = self._db.initialize()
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
                self._db.close()
                self._conn = None
                self._initialized = False

    def execute_pragma(self, pragma_name: str) -> Any:
        """Read a SQLite PRAGMA value (allowed fixed set for diagnostics/testing)."""
        return self._db.execute_pragma(pragma_name)

    def list_tables(self) -> list[str]:
        """Return all user table names in the database."""
        return self._db.list_tables()

    # ------------------------------------------------------------------
    # Legacy JSON Migration (One-Time Import)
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
                        elif fname in ("discovery_mixes.json", "offline_downloads.json"):  # pragma: no branch -- full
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
