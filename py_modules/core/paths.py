"""Symlink-root-preserving path-traversal guards for Deckify cache directories."""
from __future__ import annotations

from pathlib import Path


def resolve_safe_cache_path(cache_dir: str | Path, filename: str) -> Path:
    """Resolve ``filename`` inside ``cache_dir`` while preserving a symlinked ``cache_dir``.

    Allows ``cache_dir`` itself to be a symlink (for example ``~/.cache/deckify``
    pointing to an SD card), while rejecting empty names, path separators,
    dot-segments, NUL bytes, inner symlinks, and any resolved path escaping
    ``cache_root``.
    """
    if not isinstance(filename, str) or not filename or not filename.strip():
        raise ValueError("Cache filename must be a non-empty string")
    if "\x00" in filename or "/" in filename or "\\" in filename:
        raise ValueError("Invalid characters in cache filename")
    if filename in (".", ".."):
        raise ValueError("Relative dot-segments are not allowed in cache filename")

    cache_base = Path(cache_dir)
    cache_root = cache_base.resolve()
    candidate = cache_base / filename

    if candidate.is_symlink():
        raise ValueError("Symlinks inside cache directory are not allowed")

    resolved = candidate.resolve()
    if resolved == cache_root or not resolved.is_relative_to(cache_root):
        raise ValueError("Cache path escapes cache_root")

    return resolved
