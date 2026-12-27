"""Pure filesystem and cache-directory scan/clear helpers for settings RPC."""

from __future__ import annotations

import os

from py_modules.core.paths import resolve_safe_cache_path


def _scan_cache_dir(path: str) -> dict[str, int]:
    """Sum regular-file sizes/counts under ``path`` without following symlinks (read-only)."""
    total = 0
    count = 0
    stack = [path]
    while stack:
        current = stack.pop()
        try:
            with os.scandir(current) as it:
                for entry in it:
                    try:
                        if entry.is_symlink():
                            continue
                        if entry.is_dir(follow_symlinks=False):
                            stack.append(entry.path)
                        elif entry.is_file(follow_symlinks=False):
                            total += entry.stat(follow_symlinks=False).st_size
                            count += 1
                    except OSError:
                        continue
        except OSError:
            continue
    return {"bytes": total, "files": count}


def _clear_dir_safely(cache_dir: str) -> tuple[int, int, list[str]]:
    """Delete top-level regular files in ``cache_dir`` validated via resolve_safe_cache_path."""
    deleted = 0
    freed = 0
    removed: list[str] = []
    try:
        names = os.listdir(cache_dir)
    except OSError:
        return 0, 0, removed
    for name in names:
        try:
            safe = resolve_safe_cache_path(cache_dir, name)
            if not safe.is_file():
                continue
            size = safe.stat().st_size
            safe.unlink()
            deleted += 1
            freed += size
            removed.append(str(safe))
        except (OSError, ValueError):
            continue
    return deleted, freed, removed


__all__ = [
    "_clear_dir_safely",
    "_scan_cache_dir",
]
