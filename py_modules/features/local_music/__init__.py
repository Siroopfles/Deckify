"""Pure-stdlib local music metadata parser and symlink-safe library scanner."""

from __future__ import annotations

import os
import threading
from typing import Any

from py_modules.features.local_music.metadata import (
    FOLDER_COVER_NAMES,
    MAX_FLAC_BLOCK_BYTES,
    MAX_LOCAL_COVER_BYTES,
    MAX_TAG_BYTES,
    SUPPORTED_EXTENSIONS,
    LocalTrackMetadata,
    decode_synchsafe,
    find_folder_cover,
    parse_audio_metadata,
)
from py_modules.features.local_music.metadata import _has_oversized_flac_block as _has_oversized_flac_block
from py_modules.features.local_music.scanner import (
    LocalMusicScanner as _BaseLocalMusicScanner,
)
from py_modules.features.local_music.scanner import (
    get_default_music_dirs,
    is_path_within_roots,
)


class _UnmountedPreservingStorage:
    """Proxy storage that skips deleting indexed rows under unmounted scan roots."""

    def __init__(self, inner: Any, unmounted_roots: list[str]) -> None:
        self._inner = inner
        self._unmounted_prefixes = [
            os.path.normcase(os.path.normpath(r)).rstrip(os.sep) + os.sep for r in unmounted_roots if r
        ]

    def _is_under_unmounted(self, path: str) -> bool:
        norm = os.path.normcase(os.path.normpath(path))
        return any(norm.startswith(prefix) or norm == prefix.rstrip(os.sep) for prefix in self._unmounted_prefixes)

    def delete_local_tracks_by_paths(self, paths: list[str]) -> Any:
        filtered = [p for p in paths if not self._is_under_unmounted(p)]
        if not filtered:
            return None
        return self._inner.delete_local_tracks_by_paths(filtered)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)


class LocalMusicScanner(_BaseLocalMusicScanner):
    """Thread-safe scanner preventing duplicate scans and unmounted SD index wipes."""

    def __init__(self, storage: Any = None, extra_dirs: list[str] | None = None) -> None:
        super().__init__(storage=storage, extra_dirs=extra_dirs)
        self._scan_lock = threading.Lock()
        self._scanning = False

    def scan(
        self,
        extra_dirs: list[str] | None = None,
        force: bool = False,
        include_defaults: bool = True,
    ) -> dict[str, Any]:
        with self._scan_lock:
            if self._scanning:
                return {
                    "scanned": 0,
                    "added": 0,
                    "updated": 0,
                    "removed": 0,
                    "skipped": 0,
                    "folders": [],
                    "busy": True,
                }
            self._scanning = True

        orig_storage = self._storage
        try:
            if include_defaults:
                folders = self.get_configured_roots(extra_dirs=extra_dirs)
            else:
                extras = extra_dirs if extra_dirs is not None else self._extra_dirs
                folders = [
                    {
                        "path": os.path.normpath(os.path.expanduser(d.strip())),
                        "exists": os.path.isdir(os.path.normpath(os.path.expanduser(d.strip()))),
                        "is_default": False,
                    }
                    for d in extras
                    if isinstance(d, str) and d.strip()
                ]
            unmounted = [entry["path"] for entry in folders if not entry.get("exists")]
            if unmounted and orig_storage is not None and hasattr(orig_storage, "delete_local_tracks_by_paths"):
                self._storage = _UnmountedPreservingStorage(orig_storage, unmounted)
            return super().scan(extra_dirs=extra_dirs, force=force, include_defaults=include_defaults)
        finally:
            self._storage = orig_storage
            with self._scan_lock:
                self._scanning = False


__all__ = [
    "FOLDER_COVER_NAMES",
    "MAX_FLAC_BLOCK_BYTES",
    "MAX_LOCAL_COVER_BYTES",
    "MAX_TAG_BYTES",
    "SUPPORTED_EXTENSIONS",
    "LocalMusicScanner",
    "LocalTrackMetadata",
    "decode_synchsafe",
    "find_folder_cover",
    "get_default_music_dirs",
    "is_path_within_roots",
    "parse_audio_metadata",
]
