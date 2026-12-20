"""Privacy controls: local user data inventory, 1-click factory reset, and anonymized diagnostics export."""
from __future__ import annotations

import copy
import inspect
import io
import json
import os
import platform
import shutil
import subprocess  # nosec B404
import sys
import zipfile
from datetime import UTC, datetime
from typing import Any

from py_modules.core.atomic_io import atomic_write_bytes
from py_modules.core.config import DEFAULT_SETTINGS
from py_modules.core.decky_shim import DECK_HOME, decky
from py_modules.core.logging import redact_text
from py_modules.core.process import _build_deck_command, _exec
from py_modules.core.storage import StorageService, get_active_storage, set_active_storage
from py_modules.domains.playback.fsm import get_playback_fsm
from py_modules.features.backup import REDACTED_SETTING_KEYS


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
    resolved_tokens = tokens_path or os.path.join(cfg_dir, "tokens.json")
    return {
        "config_dir": cfg_dir,
        "tokens_path": resolved_tokens,
        "tokens_migrated_bak_path": f"{resolved_tokens}.migrated.bak",
        "profiles_path": os.path.join(cfg_dir, "profiles.json"),
        "profiles_dir": os.path.join(cfg_dir, "profiles"),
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

    tokens_bytes = _file_size(tokens_path)
    cfg_dir = resolved.get("config_dir") or os.path.dirname(tokens_path)
    profiles_path = resolved.get("profiles_path") or os.path.join(cfg_dir, "profiles.json")
    profiles_dir = resolved.get("profiles_dir") or os.path.join(cfg_dir, "profiles")
    tokens_bak_path = resolved.get("tokens_migrated_bak_path") or f"{tokens_path}.migrated.bak"
    profiles_bytes = _file_size(profiles_path) + _file_size(tokens_bak_path) + _dir_size(profiles_dir)
    settings_bytes = _file_size(settings_path)
    cache_bytes = _dir_size(resolved_cache)
    backups_bytes = _dir_size(resolved_backups)

    tokens_entry = {
        "path": tokens_path,
        "exists": os.path.exists(tokens_path),
        "bytes": tokens_bytes,
    }
    profiles_entry = {
        "path": profiles_dir,
        "exists": os.path.exists(profiles_path) or os.path.isdir(profiles_dir) or os.path.exists(tokens_bak_path),
        "bytes": profiles_bytes,
    }
    settings_entry = {
        "path": settings_path,
        "exists": os.path.exists(settings_path),
        "bytes": settings_bytes,
    }
    db_entry = {
        "path": resolved_db,
        "exists": db_exists,
        "bytes": db_bytes,
    }
    cache_entry = {
        "path": resolved_cache,
        "exists": os.path.isdir(resolved_cache),
        "bytes": cache_bytes,
    }
    backups_entry = {
        "path": resolved_backups,
        "exists": os.path.isdir(resolved_backups),
        "bytes": backups_bytes,
    }

    total_bytes = tokens_bytes + profiles_bytes + settings_bytes + db_bytes + cache_bytes + backups_bytes
    return {
        "tokens": tokens_entry,
        "profiles": profiles_entry,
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
    had_storage = plugin is not None and getattr(plugin, "_storage", None) is not None
    if plugin is not None:
        stop_librespot = getattr(plugin, "stop_librespot", None)
        if callable(stop_librespot):
            try:
                res = stop_librespot()
                if inspect.isawaitable(res):
                    await res
            except Exception as exc:
                decky.logger.warning("factory_reset: stop_librespot failed: %s", exc)

        for task_attr in ("_poll_task", "_api_poll_task"):
            task = getattr(plugin, task_attr, None)
            if task is not None:
                try:
                    done_fn = getattr(task, "done", None)
                    if not callable(done_fn) or not done_fn():
                        task.cancel()
                except Exception as exc:
                    decky.logger.debug("factory_reset: task cancel failed: %s", exc)
                setattr(plugin, task_attr, None)

        close_storage = getattr(plugin, "_close_storage", None)
        if callable(close_storage):
            try:
                close_storage()
            except Exception as exc:
                decky.logger.debug("factory_reset: _close_storage failed: %s", exc)

        plugin_storage = getattr(plugin, "_storage", None)
        if plugin_storage is not None:
            try:
                plugin_storage.close()
            except Exception as exc:
                decky.logger.debug("factory_reset: plugin._storage.close failed: %s", exc)
            plugin._storage = None

    active_storage = get_active_storage()
    if active_storage is not None:
        try:
            active_storage.close()
        except Exception as exc:
            decky.logger.debug("factory_reset: active_storage.close failed: %s", exc)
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
    cfg_dir = resolved.get("config_dir") or os.path.dirname(resolved["tokens_path"])
    tokens_bak_path = resolved.get("tokens_migrated_bak_path") or f"{resolved['tokens_path']}.migrated.bak"
    profiles_path = resolved.get("profiles_path") or os.path.join(cfg_dir, "profiles.json")
    profiles_dir = resolved.get("profiles_dir") or os.path.join(cfg_dir, "profiles")
    _safe_unlink(tokens_bak_path, cleared)
    _safe_unlink(profiles_path, cleared)
    if profiles_dir and os.path.abspath(profiles_dir) != os.path.abspath(os.sep):
        if os.path.islink(profiles_dir):
            os.unlink(profiles_dir)
            cleared.append(profiles_dir)
        elif os.path.isdir(profiles_dir):
            shutil.rmtree(profiles_dir)
            cleared.append(profiles_dir)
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
        plugin._access_token = None
        plugin._refresh_token = None
        if hasattr(plugin, "_token_expires"):
            plugin._token_expires = 0
        profiles_mgr = getattr(plugin, "_profiles_manager", None)
        if profiles_mgr is not None:
            if hasattr(profiles_mgr, "_profiles"):
                profiles_mgr._profiles = {}
            if hasattr(profiles_mgr, "_active_profile_id"):
                profiles_mgr._active_profile_id = None
        if had_storage and paths is None:
            try:
                fresh_storage = StorageService(db_path=resolved["db_path"])
                fresh_storage.initialize()
                plugin._storage = fresh_storage
                set_active_storage(fresh_storage)
                ctx = getattr(plugin, "_ctx", None)
                if ctx is not None and isinstance(getattr(ctx, "services", None), dict):
                    ctx.services["storage"] = fresh_storage
            except Exception as exc:
                decky.logger.warning("factory_reset: failed to reinitialize StorageService: %s", exc)

    return {
        "ok": True,
        "cleared": cleared,
        "preserved_backups": preserve_backups,
    }


def _read_os_release() -> dict[str, str]:
    os_release_path = "/etc/os-release"
    result: dict[str, str] = {}
    if not os.path.isfile(os_release_path):
        return result
    try:
        with open(os_release_path, encoding="utf-8", errors="replace") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                if k in ("NAME", "PRETTY_NAME", "VERSION_ID", "BUILD_ID", "VARIANT_ID", "ID"):
                    result[k] = v.strip().strip('"')
    except OSError:
        pass
    return result


def _read_plugin_version() -> str:
    plugin_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    for fname in ("package.json", "plugin.json"):
        fpath = os.path.join(plugin_root, fname)
        if os.path.isfile(fpath):
            try:
                with open(fpath, encoding="utf-8") as f:
                    data = json.load(f)
                ver = data.get("version")
                if ver:
                    return str(ver)
            except Exception as exc:
                decky.logger.debug("_read_plugin_version: failed reading %s: %s", fpath, exc)
    return str(getattr(decky, "DECKY_PLUGIN_VERSION", "") or "")


def _collect_pactl_info_sync() -> str:
    try:
        cmd, env = _build_deck_command(["pactl", "info"])
        proc = subprocess.run(  # nosec B603 - fixed argv list with shell=False and UID 1000 drop for diagnostics
            cmd,
            capture_output=True,
            text=True,
            timeout=3,
            shell=False,
            env=env,
        )
        if proc.returncode == 0 and proc.stdout:
            return redact_text(proc.stdout.strip())
    except Exception as exc:
        decky.logger.debug("_collect_pactl_info_sync failed: %s", exc)
    return ""


def _collect_redacted_logs(resolved_log_dir: str) -> dict[str, str]:
    entries: dict[str, str] = {}
    if resolved_log_dir and os.path.isdir(resolved_log_dir):
        try:
            names = sorted(
                n for n in os.listdir(resolved_log_dir)
                if n == "deckify.log" or n.startswith("deckify.log.")
            )
        except OSError:
            names = []
        for fname in names:
            fpath = os.path.join(resolved_log_dir, fname)
            if not os.path.isfile(fpath) or os.path.islink(fpath):
                continue
            try:
                with open(fpath, encoding="utf-8", errors="replace") as f:
                    lines = [redact_text(line) for line in f]
                entries[f"logs/{fname}"] = "".join(lines)
            except OSError:
                pass
    if "logs/deckify.log" not in entries:
        entries["logs/deckify.log"] = ""
    return entries


def _sanitize_settings_for_diagnostics(raw_settings: Any) -> dict[str, Any]:
    if not isinstance(raw_settings, dict):
        return {}
    sanitized: dict[str, Any] = {}
    for k, v in raw_settings.items():
        if k in REDACTED_SETTING_KEYS:
            continue
        sanitized[k] = copy.deepcopy(v)
    return sanitized


async def export_diagnostics_zip(
    plugin: Any,
    output_dir: str | None = None,
    *,
    log_dir: str | None = None,
) -> dict[str, Any]:
    """Create an anonymized 0o600 diagnostics zip bundle with manifest."""
    target_dir = output_dir or os.path.join(DECK_HOME, "Downloads")
    os.makedirs(target_dir, mode=0o700, exist_ok=True)

    resolved_log_dir = (
        log_dir
        or getattr(decky, "DECKY_PLUGIN_LOG_DIR", None)
        or os.path.join(DECK_HOME, "homebrew", "logs", "Deckify")
    )

    entries: dict[str, str] = {}
    entries.update(_collect_redacted_logs(resolved_log_dir))

    raw_settings = getattr(plugin, "_settings", {}) if plugin is not None else {}
    sanitized_settings = _sanitize_settings_for_diagnostics(raw_settings)
    entries["settings.sanitized.json"] = redact_text(
        json.dumps(sanitized_settings, indent=2, sort_keys=True, default=str)
    )

    feature_registry = getattr(plugin, "_feature_registry", None) if plugin is not None else None
    feature_statuses = (
        feature_registry.get_statuses()
        if feature_registry is not None and callable(getattr(feature_registry, "get_statuses", None))
        else []
    )
    fsm = get_playback_fsm(plugin) if plugin is not None else None
    fsm_snapshot = fsm.snapshot() if fsm is not None else None
    state_payload = {
        "authenticated": bool(getattr(plugin, "_access_token", None)) if plugin is not None else False,
        "audio_backend": sanitized_settings.get("audio_backend", "librespot"),
        "features": feature_statuses,
        "playback_fsm": fsm_snapshot,
    }
    entries["state.json"] = redact_text(
        json.dumps(state_payload, indent=2, sort_keys=True, default=str)
    )

    try:
        pactl_info = await _exec(_collect_pactl_info_sync)
    except Exception:
        pactl_info = ""

    env_payload = {
        "python_version": sys.version.split()[0],
        "platform": platform.platform(),
        "os_release": _read_os_release(),
        "decky_plugin_version": _read_plugin_version(),
        "pipewire_pactl_info": pactl_info,
    }
    entries["environment.json"] = redact_text(
        json.dumps(env_payload, indent=2, sort_keys=True, default=str)
    )

    timestamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    filename = f"deckify-diagnostics-{timestamp}.zip"
    target_path = os.path.join(target_dir, filename)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for arcname in sorted(entries.keys()):
            zf.writestr(arcname, entries[arcname].encode("utf-8"))

    atomic_write_bytes(target_path, buf.getvalue(), mode=0o600)

    return {
        "ok": True,
        "path": target_path,
        "size_bytes": os.path.getsize(target_path),
        "manifest": sorted(entries.keys()),
    }
