"""Crash-safe atomic file I/O primitives and corruption quarantine helpers."""

import contextlib
import json
import os
import tempfile
from datetime import UTC, datetime


def atomic_write_bytes(target_path: str, payload: bytes, mode: int = 0o600) -> None:
    """Write payload bytes atomically using NamedTemporaryFile, fsync, chmod, and os.replace."""
    abs_target = os.path.abspath(target_path)
    parent = os.path.dirname(abs_target)
    if parent:  # pragma: no branch -- POSIX abspath dirname always non-empty
        os.makedirs(parent, exist_ok=True)

    tmp_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=parent,
            prefix=".tmp_",
            delete=False,
        ) as f:
            tmp_path = f.name
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())

        with contextlib.suppress(OSError):
            os.chmod(tmp_path, mode)

        os.replace(tmp_path, abs_target)
        tmp_path = None

        # Best-effort directory entry fsync (not supported on Windows directories).
        if parent:  # pragma: no branch -- POSIX abspath dirname always non-empty
            try:
                dir_fd = os.open(parent, os.O_RDONLY)
                try:
                    os.fsync(dir_fd)
                finally:
                    os.close(dir_fd)
            except OSError:
                pass
    finally:
        if tmp_path is not None and os.path.exists(tmp_path):
            with contextlib.suppress(OSError):
                os.remove(tmp_path)


def atomic_write_json(
    target_path: str,
    data: object,
    mode: int = 0o600,
    indent: int = 2,
    sort_keys: bool = False,
) -> None:
    """Serialize data to JSON in memory and write it atomically to target_path."""
    raw = json.dumps(data, indent=indent, sort_keys=sort_keys)
    atomic_write_bytes(target_path, raw.encode("utf-8"), mode=mode)


def quarantine_corrupt_file(target_path: str, suffix_ts: str | None = None) -> str | None:
    """Move a corrupt file to <target_path>.corrupt.<ts> atomically; never raises."""
    if not target_path or not os.path.exists(target_path):
        return None

    ts = suffix_ts or datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    backup_path = f"{target_path}.corrupt.{ts}"
    try:
        os.replace(target_path, backup_path)
        return backup_path
    except OSError:
        return None
