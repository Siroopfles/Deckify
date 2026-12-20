"""Thin thread-safe SQLite WAL connection and migration manager."""

from __future__ import annotations

import contextlib
import os
import re
import sqlite3
import threading
from datetime import UTC, datetime
from typing import Any

from py_modules.core.atomic_io import quarantine_corrupt_file
from py_modules.core.decky_shim import decky
from py_modules.core.migrations import apply_migrations

ALLOWED_PRAGMAS = frozenset({"journal_mode", "synchronous", "busy_timeout", "foreign_keys", "quick_check"})
_SQLITE_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _safe_table_info(conn: sqlite3.Connection, table_name: str) -> list[sqlite3.Row]:
    """Run ``PRAGMA table_info(table_name)`` after validating ``table_name`` as a strict SQLite identifier."""
    if not isinstance(table_name, str) or not _SQLITE_IDENT_RE.fullmatch(table_name):
        raise ValueError(f"Invalid SQLite table identifier: {table_name!r}")
    return conn.execute(f"PRAGMA table_info({table_name})").fetchall()


_safe_pragma_table_info = _safe_table_info


class SqliteDatabase:
    """Manages a SQLite WAL connection with integrity verification, quarantine, and migrations."""

    def __init__(self, db_path: str, *, lock: threading.RLock | None = None) -> None:
        self._db_path = os.path.abspath(db_path)
        self._lock = lock if lock is not None else threading.RLock()
        self._conn: sqlite3.Connection | None = None
        self._initialized = False

    @property
    def db_path(self) -> str:
        return self._db_path

    @property
    def conn(self) -> sqlite3.Connection | None:
        return self._conn

    @property
    def initialized(self) -> bool:
        return self._initialized

    @staticmethod
    def table_exists(conn: sqlite3.Connection, table_name: str) -> bool:
        row = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
            (table_name,),
        ).fetchone()
        return row is not None

    @staticmethod
    def table_has_column(conn: sqlite3.Connection, table_name: str, column_name: str) -> bool:
        rows = _safe_table_info(conn, table_name)
        return any(str(r["name"]) == column_name for r in rows)

    def connect_and_verify(self) -> sqlite3.Connection:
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

    def quarantine_db_files(self) -> None:
        ts = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        for suffix in ("", "-wal", "-shm"):
            target = f"{self._db_path}{suffix}"
            if os.path.exists(target):
                quarantine_corrupt_file(target, suffix_ts=ts)

    def initialize(self) -> sqlite3.Connection:
        with self._lock:
            if self._conn is not None and self._initialized:
                return self._conn
            try:
                conn = self.connect_and_verify()
            except (sqlite3.DatabaseError, OSError) as exc:
                with contextlib.suppress(Exception):
                    decky.logger.warning(
                        f"[SqliteDatabase] Corrupt or unreadable database at {self._db_path}: {exc}; "
                        "quarantining and reinitializing."
                    )
                self.quarantine_db_files()
                conn = self.connect_and_verify()

            try:
                apply_migrations(conn)
            except sqlite3.DatabaseError as exc:
                with contextlib.suppress(Exception):
                    conn.close()
                with contextlib.suppress(Exception):
                    decky.logger.warning(
                        f"[SqliteDatabase] Schema migration failed on {self._db_path}: {exc}; "
                        "quarantining and reinitializing."
                    )
                self.quarantine_db_files()
                conn = self.connect_and_verify()
                apply_migrations(conn)

            self._conn = conn
            self._initialized = True
            return conn

    def require_conn(self) -> sqlite3.Connection:
        with self._lock:
            if self._conn is None or not self._initialized:
                self.initialize()
            if self._conn is None:
                raise RuntimeError("SqliteDatabase connection failed to initialize")
            return self._conn

    def close(self) -> None:
        with self._lock:
            if self._conn is not None:
                with contextlib.suppress(sqlite3.Error):
                    self._conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
                with contextlib.suppress(sqlite3.Error):
                    self._conn.close()
                self._conn = None
                self._initialized = False

    def execute_pragma(self, pragma_name: str) -> Any:
        if pragma_name not in ALLOWED_PRAGMAS:
            raise ValueError(f"Unsupported pragma: {pragma_name}")
        with self._lock:
            conn = self.require_conn()
            row = conn.execute(f"PRAGMA {pragma_name}").fetchone()
            return row[0] if row is not None else None

    def list_tables(self) -> list[str]:
        with self._lock:
            conn = self.require_conn()
            rows = conn.execute(
                "SELECT name FROM sqlite_master WHERE type = ? ORDER BY name",
                ("table",),
            ).fetchall()
            return [str(r["name"]) for r in rows]


__all__ = ["ALLOWED_PRAGMAS", "SqliteDatabase", "_SQLITE_IDENT_RE", "_safe_pragma_table_info", "_safe_table_info"]
