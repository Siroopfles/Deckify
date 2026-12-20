"""Schema migration v4: playlist cleaner snapshots, audio features cache, play history, artist releases."""

from __future__ import annotations

import sqlite3


def apply(conn: sqlite3.Connection) -> None:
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
