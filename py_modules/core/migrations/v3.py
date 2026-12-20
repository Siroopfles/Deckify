"""Schema migration v3: local tracks and profile_id namespacing."""

from __future__ import annotations

import re
import sqlite3

_SQLITE_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _safe_table_info(conn: sqlite3.Connection, table_name: str) -> list[sqlite3.Row]:
    if not isinstance(table_name, str) or not _SQLITE_IDENT_RE.fullmatch(table_name):
        raise ValueError(f"Invalid SQLite table identifier: {table_name!r}")
    return conn.execute(f"PRAGMA table_info({table_name})").fetchall()


def _table_exists(conn: sqlite3.Connection, table_name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        (table_name,),
    ).fetchone()
    return row is not None


def _table_has_column(conn: sqlite3.Connection, table_name: str, column_name: str) -> bool:
    rows = _safe_table_info(conn, table_name)
    return any(str(r["name"]) == column_name for r in rows)


def apply(conn: sqlite3.Connection) -> None:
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

    if not _table_has_column(conn, "offline_mutation_outbox", "profile_id"):
        conn.execute(
            "ALTER TABLE offline_mutation_outbox ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'default'"
        )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_outbox_profile_status "
        "ON offline_mutation_outbox (profile_id, status, created_at)"
    )

    if not _table_exists(conn, "listening_stats_daily"):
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
    elif not _table_has_column(conn, "listening_stats_daily", "profile_id"):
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

    if not _table_exists(conn, "lyrics_offsets"):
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
    elif not _table_has_column(conn, "lyrics_offsets", "profile_id"):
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

    if not _table_exists(conn, "session_bookmarks"):
        conn.execute(
            """
            CREATE TABLE session_bookmarks (
                profile_id TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            )
            """
        )
    elif not _table_has_column(conn, "session_bookmarks", "profile_id"):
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
