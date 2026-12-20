"""Schema migration v1: core stats, lyrics offsets, queue metadata, bookmarks, and cache index."""

from __future__ import annotations

import sqlite3


def apply(conn: sqlite3.Connection) -> None:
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
