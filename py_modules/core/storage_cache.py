"""Coalesced writes, bounded cache eviction, and offline outbox DAOs for StorageService."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any

from py_modules.core.config import CACHE_DIR
from py_modules.core.storage_schema import (
    ALLOWED_OUTBOX_MUTATION_TYPES,
    COALESCE_FLUSH_INTERVAL_S,
    DEFAULT_CACHE_TTL_SECONDS,
    DEFAULT_PROFILE_ID,
    MAX_CACHE_QUOTA_MB,
    MAX_OUTBOX_ROWS,
    MIN_CACHE_QUOTA_MB,
)


class StorageCacheMixin:
    """Coalesced write batching, cache usage/eviction, and outbox mutation queue."""

    _lock: threading.RLock
    _cache_root: str | None
    _cache_quota_mb: int
    _dirty_cache_touches: dict[str, tuple[str, str | None, int, float, float | None]]
    _dirty_bookmark: dict[str, Any] | None
    _dirty_bookmark_profile_id: str | None
    _dirty_bookmark_pending: bool
    _active_profile_id: str
    _dirty_queue_meta: dict[str, tuple[str, float]]
    _last_coalesce_flush_mono: float

    if TYPE_CHECKING:
        def _require_conn(self) -> sqlite3.Connection: ...
        def _resolve_profile_id(self, profile_id: str | None) -> str: ...
        def get_active_profile_id(self) -> str: ...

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
                self._dirty_bookmark_profile_id = self._active_profile_id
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
                        (
                            self._dirty_bookmark_profile_id or self._active_profile_id,
                            json.dumps(self._dirty_bookmark),
                            wall_now,
                        ),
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
            self._dirty_bookmark_profile_id = None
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
                    if rel.parts:  # pragma: no branch -- unreachable after resolved!=root check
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
            if any(t not in ALLOWED_OUTBOX_MUTATION_TYPES for t in types):
                # DOM-04 (47-03): unknown/future mutation types are preserved
                # for manual inspection, never compacted away.
                continue
            if all(t in ("like_track", "unlike_track") for t in types) or all(
                t in ("playlist_add", "playlist_remove") for t in types
            ):
                # Assumption: alternating pairs queued while offline (e.g. like -> unlike)
                # start from the opposite persisted server state, so cancelling the whole
                # group restores the prior state; same-endpoint runs collapse to the last entry.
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
