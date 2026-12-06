"""Privacy controls: local user data inventory and 1-click factory reset."""
from __future__ import annotations

import copy
import inspect
import os
import shutil
from typing import Any

from py_modules.core.config import DEFAULT_SETTINGS
from py_modules.core.decky_shim import DECK_HOME, decky
from py_modules.core.storage import get_active_storage, set_active_storage


def _resolve_paths(
    *,
    config_dir: str | None = None,
    cache_dir: str | None = None,
    db_path: str | None = None,
    backups_dir: str | None = None,
    tokens_path: str | None = None,
    settings_path: str | None = None,
) -> dict[str, str]:
    cfg_dir = config_dir or decky.DECKY_PLUGIN_SETTINGS_DIR
    return {
        "config_dir": cfg_dir,
        "tokens_path": tokens_path or os.path.join(cfg_dir, "tokens.json"),
        "settings_path": settings_path or os.path.join(cfg_dir, "settings.json"),
        "db_path": db_path or os.path.join(cfg_dir, "deckify.db"),
        "cache_dir": cache_dir or os.path.join(DECK_HOME, ".cache", "deckify"),
        "backups_dir": backups_dir or os.path.join(cfg_dir, "backups"),
    }


def _file_size(path: str) -> int:
    try:
        if os.path.isfile(path):
            return os.path.getsize(path)
    except OSError:
        pass
    return 0


def _dir_size(path: str) -> int:
    total = 0
    if not os.path.isdir(path):
        return 0
    try:
        for root, _, files in os.walk(path, followlinks=False):
            for fname in files:
                total += _file_size(os.path.join(root, fname))
    except OSError:
        pass
    return total


def get_local_data_inventory(
    config_dir: str | None = None,
    cache_dir: str | None = None,
    db_path: str | None = None,
    backups_dir: str | None = None,
) -> dict[str, Any]:
    """Return existence and byte-size summary for local Deckify user data categories."""
    resolved = _resolve_paths(
        config_dir=config_dir,
        cache_dir=cache_dir,
        db_path=db_path,
        backups_dir=backups_dir,
    )

    tokens_path = resolved["tokens_path"]
    settings_path = resolved["settings_path"]
    resolved_db = resolved["db_path"]
    resolved_cache = resolved["cache_dir"]
    resolved_backups = resolved["backups_dir"]

    db_files = (resolved_db, f"{resolved_db}-wal", f"{resolved_db}-shm")
    db_exists = any(os.path.exists(p) for p in db_files)
    db_bytes = sum(_file_size(p) for p in db_files)

    tokens_entry = {
        "path": tokens_path,
        "exists": os.path.exists(tokens_path),
        "bytes": _file_size(tokens_path),
    }
    settings_entry = {
        "path": settings_path,
        "exists": os.path.exists(settings_path),
        "bytes": _file_size(settings_path),
    }
    db_entry = {
        "path": resolved_db,
        "exists": db_exists,
        "bytes": db_bytes,
    }
    cache_entry = {
        "path": resolved_cache,
        "exists": os.path.isdir(resolved_cache),
        "bytes": _dir_size(resolved_cache),
    }
    backups_entry = {
        "path": resolved_backups,
        "exists": os.path.isdir(resolved_backups),
        "bytes": _dir_size(resolved_backups),
    }

    total_bytes = (
        tokens_entry["bytes"]
        + settings_entry["bytes"]
        + db_entry["bytes"]
        + cache_entry["bytes"]
        + backups_entry["bytes"]
    )
    return {
        "tokens": tokens_entry,
        "settings": settings_entry,
        "database": db_entry,
        "cache": cache_entry,
        "backups": backups_entry,
        "total_bytes": total_bytes,
    }


def _safe_unlink(path: str, cleared: list[str]) -> None:
    if not path or os.path.abspath(path) == os.path.abspath(os.sep):
        return
    if os.path.lexists(path):
        os.unlink(path)
        cleared.append(path)


def _clear_directory_contents(directory: str, cleared: list[str]) -> None:
    if not directory or os.path.abspath(directory) == os.path.abspath(os.sep):
        return
    if not os.path.isdir(directory):
        return
    with os.scandir(directory) as entries:
        for entry in entries:
            if entry.is_symlink() or not entry.is_dir(follow_symlinks=False):
                os.unlink(entry.path)
            else:
                shutil.rmtree(entry.path)
            cleared.append(entry.path)


async def factory_reset(
    plugin: Any,
    preserve_backups: bool = True,
    *,
    paths: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Stop runtime tasks, release StorageService, and wipe local user data."""
    if plugin is not None:
        stop_librespot = getattr(plugin, "_stop_librespot", None)
        if callable(stop_librespot):
            try:
                res = stop_librespot()
                if inspect.isawaitable(res):
                    await res
            except Exception as exc:
                decky.logger.warning("factory_reset: _stop_librespot failed: %s", exc)

        for task_attr in ("_poll_task", "_api_poll_task"):
            task = getattr(plugin, task_attr, None)
            if task is not None:
                try:
                    done_fn = getattr(task, "done", None)
                    if not callable(done_fn) or not done_fn():
                        task.cancel()
                except Exception:
                    pass
                setattr(plugin, task_attr, None)

        close_storage = getattr(plugin, "_close_storage", None)
        if callable(close_storage):
            try:
                close_storage()
            except Exception:
                pass

        plugin_storage = getattr(plugin, "_storage", None)
        if plugin_storage is not None:
            try:
                plugin_storage.close()
            except Exception:
                pass
            plugin._storage = None

    active_storage = get_active_storage()
    if active_storage is not None:
        try:
            active_storage.close()
        except Exception:
            pass
    set_active_storage(None)

    overrides = paths or {}
    resolved = _resolve_paths(
        config_dir=overrides.get("config_dir"),
        cache_dir=overrides.get("cache_dir"),
        db_path=overrides.get("db_path"),
        backups_dir=overrides.get("backups_dir"),
        tokens_path=overrides.get("tokens_path"),
        settings_path=overrides.get("settings_path"),
    )

    cleared: list[str] = []
    _safe_unlink(resolved["tokens_path"], cleared)
    _safe_unlink(resolved["settings_path"], cleared)
    _safe_unlink(f"{resolved['settings_path']}.v1.bak", cleared)

    db_path = resolved["db_path"]
    for suffix in ("", "-wal", "-shm"):
        _safe_unlink(f"{db_path}{suffix}", cleared)

    _clear_directory_contents(resolved["cache_dir"], cleared)

    if not preserve_backups:
        backups_dir = resolved["backups_dir"]
        if backups_dir and os.path.abspath(backups_dir) != os.path.abspath(os.sep):
            if os.path.islink(backups_dir):
                os.unlink(backups_dir)
                cleared.append(backups_dir)
            elif os.path.isdir(backups_dir):
                shutil.rmtree(backups_dir)
                cleared.append(backups_dir)

    if plugin is not None:
        plugin._settings = copy.deepcopy(DEFAULT_SETTINGS)
        plugin._tokens = {}

    return {
        "ok": True,
        "cleared": cleared,
        "preserved_backups": preserve_backups,
    }
