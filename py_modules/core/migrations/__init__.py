"""SQLite schema migrations for Deckify storage."""

from __future__ import annotations

import sqlite3
import time

from py_modules.core.migrations import v1, v2, v3, v4

SCHEMA_VERSION = 4
MIGRATIONS = (
    (1, v1.apply),
    (2, v2.apply),
    (3, v3.apply),
    (4, v4.apply),
)


def apply_migrations(conn: sqlite3.Connection) -> None:
    """Apply all pending SQLite schema migrations inside a transaction."""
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

        for version, apply_fn in MIGRATIONS:
            if current_version < version:
                apply_fn(conn)
                conn.execute(
                    "INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                    (version, time.time()),
                )


__all__ = ["MIGRATIONS", "SCHEMA_VERSION", "apply_migrations"]
