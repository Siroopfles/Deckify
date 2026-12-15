"""Symlink-root-preserving path-traversal guards for Deckify cache and user directories."""
from __future__ import annotations

import os
from pathlib import Path

ALLOWED_USER_DIR_ROOTS: tuple[Path, ...] = (
    Path("/home/deck"),
    Path("/run/media/deck"),
)

_FORBIDDEN_SYSTEM_PREFIXES: tuple[str, ...] = (
    "/etc",
    "/usr",
    "/var",
    "/root",
    "/proc",
    "/sys",
    "/dev",
    "/boot",
    "/bin",
    "/sbin",
    "/lib",
    "/lib64",
)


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


def resolve_allowed_user_dir(
    raw_path: str,
    allowed_roots: tuple[Path, ...] | None = None,
    must_exist: bool = True,
) -> Path:
    """Validate and canonicalize a user-supplied directory inside allowed user roots (D-07).

    Resolves all symlinks via ``os.path.realpath``, rejects NUL bytes, empty strings,
    system directory targets, and paths outside ``allowed_roots`` (default:
    ``/home/deck`` and ``/run/media/deck``).
    """
    if not isinstance(raw_path, str) or not raw_path.strip():
        raise ValueError("Directory path must be a non-empty string")
    if "\x00" in raw_path:
        raise ValueError("Invalid NUL byte in directory path")

    resolved_str = os.path.realpath(raw_path.strip())
    resolved = Path(resolved_str)
    resolved_posix = resolved.as_posix()
    posix_no_drive = (
        resolved_posix[2:]
        if len(resolved_posix) >= 2 and resolved_posix[1] == ":" and resolved_posix[0].isalpha()
        else resolved_posix
    )
    for prefix in _FORBIDDEN_SYSTEM_PREFIXES:
        if posix_no_drive == prefix or posix_no_drive.startswith(prefix + "/"):
            raise ValueError(f"System directory path is not allowed: {prefix}")

    roots = allowed_roots if allowed_roots is not None else ALLOWED_USER_DIR_ROOTS
    resolved_roots = [Path(os.path.realpath(str(r))) for r in roots]
    if not any(resolved == root or resolved.is_relative_to(root) for root in resolved_roots):
        raise ValueError("Directory path is outside allowed user roots")

    if must_exist:
        if not resolved.exists():
            raise ValueError("Directory does not exist")
        if not resolved.is_dir():
            raise ValueError("Path is not a directory")

    return resolved
