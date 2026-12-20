"""Multi-root symlink-safe local music library scanner with incremental metadata caching."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from py_modules.features.local_music.metadata import (
    SUPPORTED_EXTENSIONS,
    find_folder_cover,
    parse_audio_metadata,
)
from py_modules.integrations.images.proxy import LOCAL_COVER_PREFIX, store_local_cover


def get_default_music_dirs() -> list[str]:
    """Return default expanded music directories for SteamOS/Linux/desktop."""
    home = Path.home()
    return [
        str(home / "Music"),
        str(home / ".local" / "share" / "Steam" / "steamapps" / "music"),
    ]


def is_path_within_roots(candidate: Path, resolved_roots: list[Path]) -> Path | None:
    """Return the containing resolved root if ``candidate`` resolves inside any root."""
    try:
        resolved = candidate.resolve(strict=False)
    except OSError:
        return None
    for root in resolved_roots:
        if resolved.is_relative_to(root):
            return root
    return None


def _normalize_cached_index(raw: Any) -> dict[str, tuple[int, float]]:
    """Normalize duck-typed storage index output into {path: (size_bytes, mtime)}."""
    index: dict[str, tuple[int, float]] = {}
    if not raw:
        return index
    if isinstance(raw, dict):
        items = raw.items()
        for path, val in items:
            if isinstance(val, dict):
                index[str(path)] = (int(val.get("size_bytes") or -1), float(val.get("mtime") or -1.0))
            elif isinstance(val, (tuple, list)) and len(val) >= 2:
                index[str(path)] = (int(val[0]), float(val[1]))
    elif isinstance(raw, list):
        for row in raw:
            if isinstance(row, dict) and row.get("path"):
                index[str(row["path"])] = (int(row.get("size_bytes") or -1), float(row.get("mtime") or -1.0))
    return index


class LocalMusicScanner:
    """Walks configured music roots safely, caching metadata & covers incrementally."""

    def __init__(self, storage: Any = None, extra_dirs: list[str] | None = None) -> None:
        self._storage = storage
        self._extra_dirs = list(extra_dirs or [])

    def get_configured_roots(self, extra_dirs: list[str] | None = None) -> list[dict[str, Any]]:
        """Return deduplicated folder entries: [{path, exists, is_default}]."""
        defaults = get_default_music_dirs()
        default_keys = {os.path.normcase(os.path.normpath(d)) for d in defaults}
        extras = extra_dirs if extra_dirs is not None else self._extra_dirs

        seen: set[str] = set()
        folders: list[dict[str, Any]] = []
        for raw_dir in [*defaults, *extras]:
            if not isinstance(raw_dir, str) or not raw_dir.strip():
                continue
            expanded = os.path.normpath(os.path.expanduser(raw_dir.strip()))
            key = os.path.normcase(expanded)
            if key in seen:
                continue
            seen.add(key)
            folders.append(
                {
                    "path": expanded,
                    "exists": os.path.isdir(expanded),
                    "is_default": key in default_keys,
                }
            )
        return folders

    def _load_index(self) -> dict[str, tuple[int, float]]:
        if self._storage is None or not hasattr(self._storage, "get_local_tracks_index"):
            return {}
        try:
            return _normalize_cached_index(self._storage.get_local_tracks_index())
        except Exception:
            return {}

    def scan(
        self,
        extra_dirs: list[str] | None = None,
        force: bool = False,
        include_defaults: bool = True,
    ) -> dict[str, Any]:
        """Scan music roots incrementally and return a summary dict."""
        if include_defaults:
            folders = self.get_configured_roots(extra_dirs=extra_dirs)
        else:
            extras = extra_dirs if extra_dirs is not None else self._extra_dirs
            seen: set[str] = set()
            folders = []
            for raw_dir in extras:
                if not isinstance(raw_dir, str) or not raw_dir.strip():
                    continue
                expanded = os.path.normpath(os.path.expanduser(raw_dir.strip()))
                key = os.path.normcase(expanded)
                if key in seen:
                    continue
                seen.add(key)
                folders.append(
                    {
                        "path": expanded,
                        "exists": os.path.isdir(expanded),
                        "is_default": False,
                    }
                )

        resolved_roots: list[Path] = []
        for entry in folders:
            if entry["exists"]:
                try:
                    resolved_roots.append(Path(entry["path"]).resolve(strict=False))
                except OSError:
                    continue

        cached_index = self._load_index()
        discovered_paths: set[str] = set()
        changed_rows: list[dict[str, Any]] = []

        scanned = 0
        added = 0
        updated = 0
        skipped = 0

        for root in resolved_roots:
            for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
                current_dir = Path(dirpath)
                # Prune any directory symlinks or entries resolving outside configured roots.
                safe_dirs: list[str] = []
                for dname in dirnames:
                    cand_dir = current_dir / dname
                    if cand_dir.is_symlink():
                        continue
                    if is_path_within_roots(cand_dir, resolved_roots) is not None:
                        safe_dirs.append(dname)
                dirnames[:] = safe_dirs

                for fname in filenames:
                    ext = os.path.splitext(fname)[1].lower()
                    if ext not in SUPPORTED_EXTENSIONS:
                        continue
                    file_path = current_dir / fname
                    containing_root = is_path_within_roots(file_path, resolved_roots)
                    if containing_root is None:
                        skipped += 1
                        continue
                    try:
                        st = file_path.stat()
                    except OSError:
                        skipped += 1
                        continue
                    if not file_path.is_file():
                        skipped += 1
                        continue

                    path_str = str(file_path)
                    discovered_paths.add(path_str)
                    scanned += 1

                    cached = cached_index.get(path_str)
                    if not force and cached is not None:
                        cached_size, cached_mtime = cached
                        if cached_size == st.st_size and abs(cached_mtime - st.st_mtime) < 1e-6:
                            continue

                    meta = parse_audio_metadata(file_path, containing_root)
                    if meta is None:
                        skipped += 1
                        continue

                    cover_uri: str | None = None
                    cover_bytes = meta.cover_bytes
                    cover_mime = meta.cover_mime
                    if cover_bytes is None or cover_mime is None:
                        folder_cover = find_folder_cover(file_path, resolved_roots)
                        if folder_cover is not None:
                            cover_bytes, cover_mime = folder_cover
                    if cover_bytes is not None and cover_mime is not None:
                        try:
                            seed = f"local:{path_str}:{st.st_size}:{st.st_mtime}"
                            digest = store_local_cover(seed, cover_mime, cover_bytes, storage=self._storage)
                            cover_uri = f"{LOCAL_COVER_PREFIX}{digest}"
                        except (OSError, ValueError):
                            cover_uri = None

                    row = {
                        "path": meta.path,
                        "root_dir": meta.root_dir,
                        "title": meta.title,
                        "artist": meta.artist,
                        "album": meta.album,
                        "album_artist": meta.album_artist,
                        "track_number": meta.track_number,
                        "year": meta.year,
                        "duration_ms": meta.duration_ms,
                        "format": meta.format,
                        "size_bytes": meta.size_bytes,
                        "mtime": meta.mtime,
                        "cover_uri": cover_uri,
                    }
                    changed_rows.append(row)
                    if cached is None:
                        added += 1
                    else:
                        updated += 1

        if changed_rows and self._storage is not None and hasattr(self._storage, "upsert_local_tracks"):
            self._storage.upsert_local_tracks(changed_rows)

        removed_paths = [p for p in cached_index if p not in discovered_paths]
        if removed_paths and self._storage is not None and hasattr(self._storage, "delete_local_tracks_by_paths"):
            self._storage.delete_local_tracks_by_paths(removed_paths)

        return {
            "scanned": scanned,
            "added": added,
            "updated": updated,
            "removed": len(removed_paths),
            "skipped": skipped,
            "folders": folders,
        }
