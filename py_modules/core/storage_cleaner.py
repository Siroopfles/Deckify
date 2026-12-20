"""Local tracks index, cleaner undo snapshots, audio features, and history DAOs for StorageService."""

from __future__ import annotations

import json
import os
import secrets
import sqlite3
import threading
import time
from typing import TYPE_CHECKING, Any

from py_modules.core.decky_shim import decky


class StorageCleanerMixin:
    """Local tracks, cleaner snapshots (incl. P46-FU-01 trim), audio features, play history, and releases."""

    _lock: threading.RLock

    if TYPE_CHECKING:
        def _require_conn(self) -> sqlite3.Connection: ...
        def _resolve_profile_id(self, profile_id: str | None) -> str: ...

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

    def update_cleaner_snapshot_items(
        self,
        undo_id: str,
        items: list[dict[str, Any]],
        snapshot_id: str | None = None,
        profile_id: str | None = None,
    ) -> bool:
        """Atomically replace removed_items_json (and optional snapshot_id) for an unrestored snapshot (P46-FU-01)."""
        clean_undo_id = str(undo_id or "").strip()
        if not clean_undo_id:
            return False
        raw_items = json.dumps(list(items or []))
        with self._lock:
            pid = self._resolve_profile_id(profile_id)
            conn = self._require_conn()
            with conn:
                if snapshot_id is not None:
                    cur = conn.execute(
                        """
                        UPDATE playlist_cleaner_snapshots
                        SET removed_items_json = ?, snapshot_id = ?
                        WHERE undo_id = ? AND profile_id = ? AND restored = 0
                        """,
                        (raw_items, str(snapshot_id or ""), clean_undo_id, pid),
                    )
                else:
                    cur = conn.execute(
                        """
                        UPDATE playlist_cleaner_snapshots
                        SET removed_items_json = ?
                        WHERE undo_id = ? AND profile_id = ? AND restored = 0
                        """,
                        (raw_items, clean_undo_id, pid),
                    )
                return int(cur.rowcount or 0) == 1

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
