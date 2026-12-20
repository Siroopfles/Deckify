"""Persistent JSON cache helpers for CDP discovery mixes and offline downloads."""

import contextlib
import json
import math
import os
import threading

from py_modules.core.config import DECK_HOME
from py_modules.core.decky_shim import decky

DISCOVERY_MIXES_CACHE_FILE = os.path.join(DECK_HOME, ".cache", "deckify", "discovery_mixes.json")
OFFLINE_DOWNLOADS_CACHE_FILE = os.path.join(DECK_HOME, ".cache", "deckify", "offline_downloads.json")
_DISCOVERY_CACHE_LOCK = threading.Lock()
_OFFLINE_CACHE_LOCK = threading.RLock()


def load_discovery_mixes_cache(cache_file: str | None = None) -> dict:
    """Load persisted discovery mixes cache from disk, returning {} on missing/corrupt data."""
    target = cache_file or DISCOVERY_MIXES_CACHE_FILE
    with _DISCOVERY_CACHE_LOCK:
        if not os.path.exists(target):
            return {}
        try:
            with open(target, encoding="utf-8") as f:
                data = json.load(f)
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}


def save_discovery_mixes_cache(data: dict, cache_file: str | None = None) -> None:
    """Atomically persist discovery mixes cache to disk via lock + .tmp + os.replace."""
    target = cache_file or DISCOVERY_MIXES_CACHE_FILE
    parent = os.path.dirname(target)
    if parent:
        os.makedirs(parent, exist_ok=True)
    tmp_path = f"{target}.{os.getpid()}.{threading.get_ident()}.tmp"
    with _DISCOVERY_CACHE_LOCK:
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(data if isinstance(data, dict) else {}, f, indent=2)
            os.replace(tmp_path, target)
        except Exception:
            if os.path.exists(tmp_path):
                with contextlib.suppress(OSError):
                    os.remove(tmp_path)
            raise



_VALID_OFFLINE_STATES = frozenset({"not_downloaded", "downloading", "downloaded", "paused_low_space"})


def _normalize_offline_progress(raw) -> int:
    try:
        num = float(raw)
        if not math.isfinite(num):
            return 0
        val = int(round(num))
    except (TypeError, ValueError, OverflowError):
        return 0
    return max(0, min(100, val))


def _normalize_offline_state(raw, progress: int = 0) -> str:
    s = str(raw or "").strip().lower()
    if s in _VALID_OFFLINE_STATES:
        return s
    if s in ("available", "complete", "completed", "synced", "offline", "yes"):
        return "downloaded"
    if s in ("in_progress", "syncing", "pending", "queued", "waiting"):
        return "downloading"
    if s in ("paused", "low_space", "paused_low_space"):
        return "paused_low_space"
    if progress >= 100:
        return "downloaded"
    if progress > 0:
        return "downloading"
    return "not_downloaded"


def load_offline_downloads_cache(cache_file: str | None = None) -> dict:
    """Load persisted offline downloads cache from disk, returning {} on missing/corrupt data."""
    target = cache_file or OFFLINE_DOWNLOADS_CACHE_FILE
    if not os.path.exists(target):
        return {}
    try:
        with open(target, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _write_offline_cache_unlocked(data: dict, target: str) -> bool:
    parent = os.path.dirname(target)
    if parent:
        os.makedirs(parent, exist_ok=True)
    tmp_path = f"{target}.{os.getpid()}.{threading.get_ident()}.tmp"
    try:
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(data if isinstance(data, dict) else {}, f, indent=2)
        os.replace(tmp_path, target)
        return True
    except Exception as e:
        decky.logger.error("Failed to save offline downloads cache %s: %s", target, e)
        if os.path.exists(tmp_path):
            with contextlib.suppress(OSError):
                os.remove(tmp_path)
        return False


def save_offline_downloads_cache(data: dict, cache_file: str | None = None) -> bool:
    """Atomically persist offline downloads cache to disk via .tmp + os.replace."""
    target = cache_file or OFFLINE_DOWNLOADS_CACHE_FILE
    with _OFFLINE_CACHE_LOCK:
        return _write_offline_cache_unlocked(data, target)


def _update_offline_cache_entry(
    uri: str,
    entry: dict | None,
    cache_file: str | None = None,
) -> bool:
    target = cache_file or OFFLINE_DOWNLOADS_CACHE_FILE
    with _OFFLINE_CACHE_LOCK:
        current = load_offline_downloads_cache(target)
        if entry is None:
            current.pop(uri, None)
        else:
            existing = current.get(uri) if isinstance(current.get(uri), dict) else {}
            merged = {**existing, **entry, "uri": uri}
            current[uri] = merged
        return _write_offline_cache_unlocked(current, target)


