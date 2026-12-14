"""Plugin status, settings retrieval, and validated settings mutation handlers."""

import asyncio
import contextlib
import os
import sys
from typing import Any

from py_modules.core import config as common
from py_modules.core import privacy
from py_modules.core.config import (
    DEFAULT_SETTINGS,
    LIBRESPOT_BIN,
    MAX_PINNED_PLAYLISTS,
    VALID_AUDIO_BACKENDS,
    VALID_LIBRESPOT_QUALITIES,
    VALID_SPOTIFY_CLIENT_QUALITIES,
    _sanitize_pinned_playlists,
    _save_settings,
    _validate_chord_bindings,
    flat_to_v2,
    resolve_setting_key,
)
from py_modules.core.decky_shim import decky
from py_modules.core.deprecation import DeprecationRegistry
from py_modules.core.process import _exec
from py_modules.domains.playback import controls as rpc_playback
from py_modules.domains.playback import lyrics_offsets
from py_modules.domains.playback.fsm import get_playback_fsm
from py_modules.features import backup, dock, equalizer, safe_mode
from py_modules.integrations.mpris import service as mpris
from py_modules.integrations.steam import vdf_parser

_INTERNAL_SETTING_KEYS = frozenset(
    {
        "access_token",
        "refresh_token",
        "token_expires_at",
        "active_game_override_snapshot",
    }
)

_DEFAULT_DEPRECATIONS = DeprecationRegistry()


def _get_deprecation_registry(self: Any) -> DeprecationRegistry:
    reg = getattr(self, "_deprecation_registry", None)
    if isinstance(reg, DeprecationRegistry):
        return reg
    return _DEFAULT_DEPRECATIONS


def _m(name: str, default: Any) -> Any:
    mod = sys.modules.get("main")
    return getattr(mod, name, default) if mod is not None else default


async def get_status(self: Any) -> dict[str, Any]:
    running = self._is_engine_running()
    is_playing = self._poll_play_state == "playing"
    position_ms = self._last_event.get("position_ms", 0) if self._last_event else 0
    duration_ms = self._last_event.get("duration_ms", 0) if self._last_event else 0
    fsm = get_playback_fsm(self)
    if fsm is not None:
        fsm_snap = fsm.snapshot()
        fsm_state = fsm_snap["state"]
        fsm_seq = fsm_snap["seq"]
        fsm_boot_id = fsm_snap["boot_id"]
        fsm_device_scope = fsm_snap["device_scope"]
        fsm_error_message = fsm_snap["error_message"]
        fsm_device_name = fsm_snap.get("device_name")
        if fsm_seq > 0 or self._poll_play_state is None:
            is_playing = bool(fsm_snap["is_playing"])
            if not self._last_event:
                position_ms = int(fsm_snap.get("position_ms") or 0)
                duration_ms = int(fsm_snap.get("duration_ms") or 0)
    else:
        fsm_state = "playing" if is_playing else ("paused" if self._poll_play_state == "paused" else "idle")
        fsm_seq = 0
        fsm_boot_id = None
        fsm_device_scope = "local"
        fsm_error_message = None
        fsm_device_name = None
    active_dev = getattr(self, "_active_device", None)
    device_name = fsm_device_name or (active_dev.get("name") if isinstance(active_dev, dict) else None)
    public_keys = (
        "device_name",
        "audio_backend",
        "audio_quality",
        "bitrate",
        "bit_perfect_clock",
        "spotify_client_id",
        "normalisation",
        "normalisation_pregain",
        "gapless",
        "crossfade_seconds",
        "autoplay",
        "playlist_folders",
        "spotify_folder_tree",
        "game_audio_profiles",
        "auto_ducking",
        "auto_ducking_volume",
        "gamepad_chords_enabled",
        "silent_banner_enabled",
        "silent_banner_position",
        "gamepad_chord_bindings",
        "toast_enabled",
        "toast_sound_enabled",
        "toast_position",
        "overlay_enabled",
        "overlay_position",
        "overlay_autohide",
        "overlay_show_progress",
        "overlay_lyrics_enabled",
        "overlay_lyrics_offset_ms",
        "overlay_autohide_duration_s",
        "romanize_lyrics_enabled",
        "romanize_display_style",
        "romanize_overlay_enabled",
        "eq_preset",
        "eq_custom_bands",
        "trigger_nav_enabled",
        "trigger_seek_seconds",
        "trigger_page_size",
        "show_controller_hints",
        "duck_fade_down_duration",
        "duck_fade_up_duration",
        "ducking_mode",
        "ducking_proportional_pct",
        "voice_ducking_enabled",
        "voice_ducking_volume",
        "voice_ducking_hold_delay",
        "pinned_playlists",
        "sleep_timer_fade_enabled",
        "sleep_timer_fade_duration",
        "dock_auto_switch_enabled",
        "dock_target_sink",
        "dock_respect_bluetooth",
        "dock_pause_on_undock",
        "dock_toast_enabled",
        "resilience_auto_resume",
        "resilience_bookmark_expiry_hours",
        "resilience_bookmark_never_expires",
        "resilience_toast_enabled",
        "resilience_prompt_held_enabled",
        "mpris_enabled",
        "mpris_auto_proxy",
        "accent_theme",
        "eco_mode_enabled",
        "eco_timeout_minutes",
        "eco_sleep_spotify_client",
        "preferred_podcast_speed",
        "search_history",
        "travel_mode_enabled",
        "travel_mode_manual",
        "travel_mode_auto_enabled",
        "offline_min_free_gb",
        "offline_storage_path",
        "local_music_dirs",
        "tv_auto_activate_mode",
        "tv_layout_override",
        "tv_visualizer_enabled",
        "tv_visualizer_style",
        "tv_burnin_guard_enabled",
        "stats_tracking_enabled",
        "cache_quota_mb",
        "desktop_chords_opt_in",
        "onboarding_completed",
        "safe_mode_active",
        "safe_mode_snapshot",
    )
    bm = getattr(self, "_bookmark_manager", None)
    travel_state = (
        bm.get_travel_mode_state()
        if bm is not None and callable(getattr(bm, "get_travel_mode_state", None))
        else {
            "travel_mode_enabled": bool(self._settings.get("travel_mode_enabled", False)),
            "travel_mode_manual": bool(self._settings.get("travel_mode_manual", False)),
            "travel_mode_auto_enabled": bool(self._settings.get("travel_mode_auto_enabled", True)),
        }
    )
    eq_mgr = getattr(self, "_equalizer_manager", None)
    raw_app_id = getattr(getattr(self, "_soundtrack_manager", None), "_active_game_app_id", None)
    active_game_app_id = raw_app_id if isinstance(raw_app_id, int) and not isinstance(raw_app_id, bool) else None
    active_game_override = (
        eq_mgr.get_active_override_info()
        if (
            eq_mgr is not None
            and getattr(eq_mgr, "has_ephemeral_override", False) is True
            and callable(getattr(eq_mgr, "get_active_override_info", None))
        )
        else None
    )
    return {
        "authenticated": bool(self._access_token),
        "running": running,
        "librespot_running": self._is_librespot_running(),
        "spotify_client_running": self._is_spotify_client_running(),
        "audio_backend": self._settings.get("audio_backend", "librespot"),
        "binary_found": os.path.isfile(LIBRESPOT_BIN),
        "settings": {k: v for k, v in self._settings.items() if k in public_keys},
        "active_game_app_id": active_game_app_id,
        "active_game_override": active_game_override,
        "last_event": self._last_event,
        "track_meta": self._track_meta,
        "track": self._track_meta,
        "volume": self._poll_volume,
        "active_device": self._active_device,
        "device_name": device_name,
        "is_playing": is_playing,
        "play_state": self._poll_play_state,
        "state": fsm_state,
        "seq": fsm_seq,
        "boot_id": fsm_boot_id,
        "device_scope": fsm_device_scope,
        "error_message": fsm_error_message,
        "position_ms": position_ms,
        "duration_ms": duration_ms,
        "shuffle_state": self._shuffle_state,
        "repeat_state": self._repeat_state,
        "is_liked": self._is_liked,
        "context_uri": self._context_uri,
        "audio_stream_info": self._audio_stream_info,
        "playback_speed": getattr(self, "_playback_speed", 1.0),
        "ai_dj_active": bool(getattr(self, "_ai_dj_active", False)),
        "ai_dj_speaking": bool(getattr(self, "_ai_dj_speaking", False)),
        "travel_mode_enabled": bool(travel_state.get("travel_mode_enabled", False)),
        "travel_mode_manual": bool(travel_state.get("travel_mode_manual", False)),
        "travel_mode_auto_enabled": bool(travel_state.get("travel_mode_auto_enabled", True)),
        "offline_min_free_gb": self._get_offline_min_free_gb(),
        "offline_storage_path": self._get_offline_storage_path(),
        "stats_tracking_enabled": bool(self._settings.get("stats_tracking_enabled", True)),
        "jam_session": dict(getattr(self, "_jam_session", None) or {"active": False}),
        "sleep_timer": self.get_sleep_timer_status(),
        "dock_status": (
            self._dock_switcher.get_status_dict()
            if getattr(self, "_dock_switcher", None)
            else {
                "status": "disabled",
                "active_sink": None,
                "active_sink_label": "",
                "pre_dock_sink": None,
                "manual_override": False,
            }
        ),
        "resilience_status": (
            self._bookmark_manager.get_status_dict(self)
            if getattr(self, "_bookmark_manager", None)
            else {
                "onevent_healthy": False,
                "poll_interval_s": 3.0,
                "polling_mode": "fallback",
                "last_event_at": 0.0,
                "held_bookmark": None,
                "held_reason": None,
                "recovering": False,
            }
        ),
        "mpris_status": (
            self._mpris_bridge.get_status_dict()
            if getattr(self, "_mpris_bridge", None)
            else {
                "enabled": bool(self._settings.get("mpris_enabled", True)),
                "bus_registered": False,
                "proxy_running": False,
                "proxy_managed": False,
                "proxy_available": False,
                "status": "disabled" if not self._settings.get("mpris_enabled", True) else "proxy_unavailable",
                "bus_name": mpris.MPRIS_BUS_NAME,
            }
        ),
        "eco_status": (
            self._power_governor.get_status_dict()
            if getattr(self, "_power_governor", None)
            else {
                "enabled": bool(self._settings.get("eco_mode_enabled", True)),
                "has_battery": False,
                "on_battery": False,
                "is_docked": False,
                "is_game_running": False,
                "animations_suspended": False,
                "engine_sleeping": False,
                "sleep_spotify_client": bool(self._settings.get("eco_sleep_spotify_client", False)),
                "timeout_minutes": int(self._settings.get("eco_timeout_minutes", 15)),
                "paused_seconds": 0,
                "status": "bypassed",
            }
        ),
        "tv_context": dock.build_tv_hardware_context(
            getattr(getattr(self, "_dock_switcher", None), "_last_sinks", []) or [],
            dock_status=getattr(getattr(self, "_dock_switcher", None), "_status", "idle"),
            power_state={"has_battery": getattr(getattr(self, "_power_governor", None), "_has_battery", True)},
            hardware_label=getattr(self, "_host_hardware_label", None) or rpc_playback.detect_host_hardware_label(),
        ),
    }


async def get_settings(self: Any) -> dict[str, Any]:
    return _public_settings_payload(self)


async def get_settings_v2(self: Any) -> dict[str, Any]:
    """Return current settings in SettingsV2 nested domain structure (without tokens)."""
    return flat_to_v2(self._settings)


async def get_deprecation_warnings(self: Any) -> dict[str, Any]:
    """Return deduplicated session deprecation warnings for diagnostics/dev-mode banner."""
    summary = _get_deprecation_registry(self).get_summary()
    return {
        "ok": True,
        "count": summary["unique_count"],
        "warnings": summary["entries"],
        **summary,
    }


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


def _image_cache_dir() -> str:
    from py_modules.integrations.images import proxy

    return str(proxy.IMAGE_CACHE_DIR)


def _lyrics_cache_dir() -> str:
    from py_modules.integrations.spotify import client

    return str(client.LYRICS_CACHE_DIR)


def _spotify_cache_dirs() -> list[str]:
    dirs = [str(common.SPOTIFY_CLIENT_CACHE_DIR)]
    librespot_dir = os.path.join(str(common.CACHE_DIR), "librespot")
    if os.path.isdir(librespot_dir):
        dirs.append(librespot_dir)
    return dirs


async def get_storage_usage(self: Any) -> dict[str, Any]:
    """Lazy, read-only storage breakdown for the Settings storage dashboard."""

    def _run() -> dict[str, Any]:
        image_dir = _image_cache_dir()
        lyrics_dir = _lyrics_cache_dir()
        spotify_dirs = _spotify_cache_dirs()
        spotify_total = {"bytes": 0, "files": 0}
        for d in spotify_dirs:
            part = _scan_cache_dir(d)
            spotify_total["bytes"] += part["bytes"]
            spotify_total["files"] += part["files"]
        settings = getattr(self, "_settings", {}) or {}
        offline_path = str(settings.get("offline_storage_path") or common.SPOTIFY_CLIENT_CACHE_DIR)
        spotify_realpaths = {os.path.realpath(d) for d in spotify_dirs}
        offline = (
            {"bytes": 0, "files": 0}
            if os.path.realpath(offline_path) in spotify_realpaths
            else _scan_cache_dir(offline_path)
        )
        disk_path = offline_path if os.path.isdir(offline_path) else str(common.CACHE_DIR)
        total_bytes = 0
        try:
            import shutil

            probe = disk_path if os.path.exists(disk_path) else os.path.dirname(disk_path) or "."
            total_bytes = int(shutil.disk_usage(probe).total)
        except (OSError, ValueError):
            total_bytes = 0
        voice_dir = os.path.join(str(common.CACHE_DIR), "voice_models")
        try:
            from py_modules.features.voice.models import get_voice_models_usage

            voice_models = get_voice_models_usage(voice_dir)
        except Exception as exc:
            decky.logger.debug("voice_models storage usage skipped: %s", exc)
            voice_models = {"bytes": 0, "files": 0, "path": voice_dir, "models": []}
        payload: dict[str, Any] = {
            "ok": True,
            "image_cache": {**_scan_cache_dir(image_dir), "path": image_dir},
            "lyrics_cache": {**_scan_cache_dir(lyrics_dir), "path": lyrics_dir},
            "spotify_cache": {**spotify_total, "path": spotify_dirs[0]},
            "voice_models": voice_models,
            "offline_summary": {"count": offline["files"], "bytes": offline["bytes"]},
            "disk": {
                "free_bytes": int(common.get_disk_free_bytes(disk_path)),
                "total_bytes": total_bytes,
                "path": disk_path,
            },
        }
        pm = getattr(self, "_profiles_manager", None)
        if pm is not None and callable(getattr(pm, "get_profile_storage_breakdown", None)):
            try:
                breakdown = pm.get_profile_storage_breakdown()
                if isinstance(breakdown, list) and len(breakdown) >= 2:
                    payload["profiles_breakdown"] = breakdown
            except Exception as exc:
                decky.logger.debug("profiles_breakdown skipped: %s", exc)
        return payload

    try:
        res: dict[str, Any] = await _m("_exec", _exec)(_run)
        return res
    except Exception as e:
        decky.logger.error("get_storage_usage failed: %s", e)
        return {"ok": False, "error": str(e)}


def _clear_dir_safely(cache_dir: str) -> tuple[int, int, list[str]]:
    """Delete top-level regular files in ``cache_dir`` validated via resolve_safe_cache_path."""
    from py_modules.core.paths import resolve_safe_cache_path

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


async def clear_image_cache(self: Any) -> dict[str, Any]:
    def _run() -> dict[str, Any]:
        deleted, freed, removed = _clear_dir_safely(_image_cache_dir())
        storage = getattr(self, "_storage", None)
        if storage is not None and removed:
            try:
                with storage._lock:
                    conn = storage._require_conn()
                    with conn:
                        for p in removed:
                            conn.execute("DELETE FROM cache_index WHERE file_path = ?", (p,))
            except Exception as exc:
                decky.logger.debug("clear_image_cache index cleanup error: %s", exc)
        return {"ok": True, "deleted": deleted, "freed_bytes": freed}

    try:
        res: dict[str, Any] = await _m("_exec", _exec)(_run)
        return res
    except Exception as e:
        decky.logger.error("clear_image_cache failed: %s", e)
        return {"ok": False, "error": str(e)}


async def clear_spotify_cache(self: Any) -> dict[str, Any]:
    def _run() -> dict[str, Any]:
        deleted = 0
        freed = 0
        for d in _spotify_cache_dirs():
            n, b, _ = _clear_dir_safely(d)
            deleted += n
            freed += b
        return {"ok": True, "deleted": deleted, "freed_bytes": freed}

    try:
        res: dict[str, Any] = await _m("_exec", _exec)(_run)
        return res
    except Exception as e:
        decky.logger.error("clear_spotify_cache failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_decky_health(self: Any) -> dict[str, Any]:
    """Strictly read-only Decky/CEF health snapshot (no tokens, env, or subprocesses)."""
    import socket

    version = str(getattr(decky, "DECKY_VERSION", "") or "unknown")
    runtime_dir = getattr(decky, "DECKY_PLUGIN_RUNTIME_DIR", None)
    plugin_ok = bool(runtime_dir) and os.path.isdir(str(runtime_dir))

    def _probe() -> bool:
        try:
            with socket.create_connection(("127.0.0.1", 9229), timeout=0.3):
                return True
        except OSError:
            return False

    try:
        cdp = await _m("_exec", _exec)(_probe)
    except Exception:
        cdp = False
    return {
        "ok": True,
        "decky_version": version,
        "plugin_runtime_ok": plugin_ok,
        "cef_cdp_reachable": bool(cdp),
        "cef_port": 9229,
    }


def _public_settings_payload(self: Any) -> dict[str, Any]:
    return {k: v for k, v in self._settings.items() if k not in _INTERNAL_SETTING_KEYS}


async def set_setting(self: Any, key: str, value: Any) -> dict[str, Any]:
    resolved = resolve_setting_key(key, deprecations=_get_deprecation_registry(self))
    if resolved is not None:
        _, canonical_key = resolved
    else:
        canonical_key = key
    key = canonical_key
    if key == "active_game_override_snapshot":
        return {"ok": False, "error": "active_game_override_snapshot is managed internally"}
    if key not in DEFAULT_SETTINGS:
        return {"ok": False, "error": f"unknown setting: {key}"}
    backend_changed = False
    quality_changed = False
    if key == "device_name":
        if not isinstance(value, str) or any(ord(char) < 32 or ord(char) == 127 for char in value):
            return {"ok": False, "error": "Device name must be text without control characters"}
        value = value.strip()
        self._settings["device_name_customized"] = True
    elif key == "audio_backend":
        value = str(value).strip().lower()
        if value not in VALID_AUDIO_BACKENDS:
            return {"ok": False, "error": f"Invalid audio_backend: {value}"}
        prev_backend = self._settings.get("audio_backend", "librespot")
        backend_changed = value != prev_backend
        if value == "librespot" and self._settings.get("audio_quality") == "lossless":
            self._settings["audio_quality"] = "320"
            self._settings["bitrate"] = 320
    elif key == "audio_quality":
        value = str(value).strip().lower()
        current_backend = self._settings.get("audio_backend", "librespot")
        if current_backend == "librespot":
            if value == "lossless":
                return {"ok": False, "error": "Lossless audio requires the Official Spotify Client backend"}
            if value not in VALID_LIBRESPOT_QUALITIES:
                return {"ok": False, "error": f"Invalid audio_quality for librespot: {value}"}
            self._settings["bitrate"] = int(value)
        else:
            if value not in VALID_SPOTIFY_CLIENT_QUALITIES:
                return {"ok": False, "error": f"Invalid audio_quality: {value}"}
            self._settings["bitrate"] = 320 if value == "lossless" else int(value)
        quality_changed = True
    elif key == "bitrate":
        try:
            bval = int(value)
        except (TypeError, ValueError):
            return {"ok": False, "error": "bitrate must be 96, 160, or 320"}
        if bval not in (96, 160, 320):
            return {"ok": False, "error": "bitrate must be 96, 160, or 320"}
        value = bval
        self._settings["audio_quality"] = str(bval)
        quality_changed = True
    elif key == "auto_ducking":
        value = bool(value)
        if not value and hasattr(self, "_volume_fader") and self._volume_fader:
            asyncio.create_task(self._volume_fader.set_ducking(False, reason="game"))
    elif key in (
        "normalisation",
        "gapless",
        "autoplay",
        "bit_perfect_clock",
        "overlay_enabled",
        "toast_enabled",
        "toast_sound_enabled",
        "gamepad_chords_enabled",
        "desktop_chords_opt_in",
        "silent_banner_enabled",
        "overlay_autohide",
        "overlay_show_progress",
        "overlay_lyrics_enabled",
        "romanize_lyrics_enabled",
        "romanize_overlay_enabled",
        "voice_ducking_enabled",
        "sleep_timer_fade_enabled",
        "dock_auto_switch_enabled",
        "dock_respect_bluetooth",
        "dock_pause_on_undock",
        "dock_toast_enabled",
        "resilience_auto_resume",
        "resilience_bookmark_never_expires",
        "resilience_toast_enabled",
        "resilience_prompt_held_enabled",
        "mpris_enabled",
        "mpris_auto_proxy",
        "eco_mode_enabled",
        "eco_sleep_spotify_client",
        "tv_visualizer_enabled",
        "tv_burnin_guard_enabled",
        "stats_tracking_enabled",
    ):
        value = bool(value)
        if key == "gamepad_chords_enabled" and getattr(self, "_input_watcher", None):
            self._input_watcher.set_enabled(value)
        elif (
            key == "desktop_chords_opt_in"
            and getattr(self, "_input_watcher", None)
            and hasattr(self._input_watcher, "set_desktop_opt_in")
        ):
            self._input_watcher.set_desktop_opt_in(value)
    elif key == "romanize_display_style":
        if not isinstance(value, str):
            return {"ok": False, "error": "romanize_display_style must be a string"}
        val = value.strip().lower()
        if val not in ("dual", "romanized_only"):
            return {"ok": False, "error": "romanize_display_style must be 'dual' or 'romanized_only'"}
        value = val
    elif key == "accent_theme":
        if not isinstance(value, str):
            return {"ok": False, "error": "accent_theme must be a string"}
        val = value.strip().lower()
        if val not in ("spotify_green", "dynamic_album", "steamos_blue"):
            return {"ok": False, "error": f"Invalid accent_theme: {value}"}
        value = val
    elif key == "tv_auto_activate_mode":
        if not isinstance(value, str):
            return {"ok": False, "error": "tv_auto_activate_mode must be a string"}
        val = value.strip().lower()
        if val not in ("off", "on_open", "live_hotplug"):
            return {"ok": False, "error": f"Invalid tv_auto_activate_mode: {value}"}
        value = val
    elif key == "tv_layout_override":
        if not isinstance(value, str):
            return {"ok": False, "error": "tv_layout_override must be a string"}
        val = value.strip().lower()
        if val not in ("auto", "tv", "handheld"):
            return {"ok": False, "error": f"Invalid tv_layout_override: {value}"}
        value = val
    elif key == "cache_quota_mb":
        if isinstance(value, bool):
            return {"ok": False, "error": "cache_quota_mb must be an integer between 250 and 1024"}
        try:
            raw_int = int(value)
        except (TypeError, ValueError):
            return {"ok": False, "error": "cache_quota_mb must be an integer between 250 and 1024"}
        value = max(250, min(1024, raw_int))
        storage = getattr(self, "_storage", None)
        if storage is not None:
            try:
                storage.set_cache_quota_mb(value)
                storage.evict_cache(cache_quota_mb=value)
            except Exception as exc:
                decky.logger.debug("cache_quota_mb update error: %s", exc)
    elif key == "tv_visualizer_style":
        if not isinstance(value, str):
            return {"ok": False, "error": "tv_visualizer_style must be a string"}
        val = value.strip().lower()
        if val not in ("left_bars", "bottom_strip", "mirrored_bars"):
            return {"ok": False, "error": f"Invalid tv_visualizer_style: {value}"}
        value = val
    elif key == "eco_timeout_minutes":
        if isinstance(value, bool):
            return {"ok": False, "error": "eco_timeout_minutes must be an integer between 5 and 30"}
        try:
            raw_int = int(value)
        except (TypeError, ValueError):
            return {"ok": False, "error": "eco_timeout_minutes must be an integer between 5 and 30"}
        clamped = max(5, min(30, raw_int))
        value = int(round(clamped / 5.0) * 5)
    elif key == "crossfade_seconds":
        if isinstance(value, bool):
            return {"ok": False, "error": "crossfade_seconds must be an integer between 0 and 12"}
        try:
            raw_int = int(value)
        except (TypeError, ValueError):
            return {"ok": False, "error": "crossfade_seconds must be an integer between 0 and 12"}
        value = max(0, min(12, raw_int))
    elif key == "search_history":
        if not isinstance(value, list):
            return {"ok": False, "error": "search_history must be a list"}
        cleaned_history: list[str] = []
        seen_queries: set[str] = set()
        for item in value:
            if not isinstance(item, str):
                continue
            if any(ord(char) < 32 or ord(char) == 127 for char in item):
                continue
            trimmed = item.strip()[:200]
            if not trimmed or trimmed in seen_queries:
                continue
            seen_queries.add(trimmed)
            cleaned_history.append(trimmed)
            if len(cleaned_history) >= 10:
                break
        value = cleaned_history
    elif key == "gamepad_chord_bindings":
        validated, err = _validate_chord_bindings(value, self._settings.get("gamepad_chord_bindings"))
        if err:
            return {"ok": False, "error": err}
        value = validated
    elif key == "resilience_bookmark_expiry_hours":
        if isinstance(value, bool):
            return {"ok": False, "error": "resilience_bookmark_expiry_hours must be an integer between 1 and 24"}
        try:
            value = max(1, min(24, int(value)))
        except (TypeError, ValueError):
            return {"ok": False, "error": "resilience_bookmark_expiry_hours must be an integer between 1 and 24"}
    elif key == "dock_target_sink":
        if not isinstance(value, str) or any(ord(char) < 32 or ord(char) == 127 for char in value):
            return {"ok": False, "error": "Invalid dock_target_sink"}
        cleaned = value.strip()
        if cleaned.startswith("-"):
            return {"ok": False, "error": "Invalid dock_target_sink"}
        value = cleaned or "auto"
    elif key == "sleep_timer_fade_duration":
        try:
            value = max(5, min(120, int(value)))
        except (TypeError, ValueError):
            return {"ok": False, "error": "sleep_timer_fade_duration must be an integer between 5 and 120"}
    elif key == "overlay_lyrics_offset_ms":
        try:
            value = max(-2000, min(2000, int(value)))
        except (TypeError, ValueError):
            return {"ok": False, "error": "overlay_lyrics_offset_ms must be an integer between -2000 and 2000"}
    elif key == "overlay_autohide_duration_s":
        try:
            value = max(3, min(15, int(value)))
        except (TypeError, ValueError):
            return {"ok": False, "error": "overlay_autohide_duration_s must be an integer between 3 and 15"}
    elif key in ("duck_fade_down_duration", "duck_fade_up_duration", "voice_ducking_hold_delay"):
        try:
            value = max(0.5, min(3.0, float(value)))
        except (TypeError, ValueError):
            return {"ok": False, "error": f"{key} must be a number between 0.5 and 3.0"}
    elif key == "ducking_mode":
        val = str(value).strip().lower()
        if val not in ("proportional", "fixed"):
            return {"ok": False, "error": "ducking_mode must be 'proportional' or 'fixed'"}
        value = val
    elif key == "ducking_proportional_pct":
        try:
            value = max(10, min(90, int(value)))
        except (TypeError, ValueError):
            return {"ok": False, "error": "ducking_proportional_pct must be an integer between 10 and 90"}
    elif key == "voice_ducking_volume":
        try:
            value = max(10, min(50, int(value)))
        except (TypeError, ValueError):
            return {"ok": False, "error": "voice_ducking_volume must be an integer between 10 and 50"}
    elif key == "overlay_position":
        valid_positions = {"top-left", "top-right", "bottom-left", "bottom-right"}
        pos = str(value).strip().lower().replace("_", "-")
        if pos not in valid_positions:
            return {"ok": False, "error": f"Invalid overlay_position: {value}"}
        value = pos
    elif key == "silent_banner_position":
        valid_positions = {"top-left", "top-right", "bottom-left", "bottom-right"}
        pos = str(value).strip().lower().replace("_", "-")
        if pos not in valid_positions:
            return {"ok": False, "error": f"Invalid silent_banner_position: {value}"}
        value = pos
    elif key == "toast_position":
        pos = str(value).strip().lower().replace("-", "_")
        value = pos
    elif key == "auto_ducking_volume":
        try:
            value = max(0, min(100, int(value)))
        except (TypeError, ValueError):
            return {"ok": False, "error": "auto_ducking_volume must be an integer (0-100)"}
    elif key == "eq_preset":
        val = str(value).strip().lower()
        if val not in equalizer.EQ_PRESETS:
            return {"ok": False, "error": f"Invalid eq_preset: {value}"}
        value = val
        res = await self._apply_equalizer_preset(val)
        if isinstance(res, dict) and res.get("ok") is False:
            return res
    elif key == "normalisation_pregain":
        try:
            value = max(-10.0, min(10.0, float(value)))
        except (TypeError, ValueError):
            return {"ok": False, "error": "normalisation_pregain must be a number"}
    elif key == "playlist_folders":
        if not isinstance(value, list):
            return {"ok": False, "error": "playlist_folders must be a list"}
    elif key == "local_music_dirs":
        if not isinstance(value, list):
            return {"ok": False, "error": "local_music_dirs must be a list"}
        cleaned_dirs: list[str] = []
        seen_dirs: set[str] = set()
        for item in value:
            if not isinstance(item, str):
                continue
            if any(ord(char) < 32 or ord(char) == 127 for char in item):
                continue
            trimmed = item.strip()
            if not trimmed or trimmed in seen_dirs:
                continue
            seen_dirs.add(trimmed)
            cleaned_dirs.append(trimmed)
        value = cleaned_dirs
    elif key == "game_audio_profiles":
        if not isinstance(value, dict):
            return {"ok": False, "error": "game_audio_profiles must be a dict"}
    elif key == "pinned_playlists":
        if not isinstance(value, list):
            return {"ok": False, "error": "pinned_playlists must be a list"}
        if len(value) > MAX_PINNED_PLAYLISTS:
            return {"ok": False, "error": "Max 4 pinned items — unpin one first"}
        value = _sanitize_pinned_playlists(value)
    elif key == "offline_min_free_gb":
        value = common.clamp_offline_min_free_gb(value)
    elif key == "travel_mode_auto_enabled":
        value = bool(value)
        if getattr(self, "_bookmark_manager", None):
            self._bookmark_manager.set_auto_travel_mode_enabled(value)
    elif key == "travel_mode_show_when_online":
        value = bool(value)
    self._settings[key] = value
    _m("_save_settings", _save_settings)(self._settings)
    decky.logger.info("Setting updated: %s = %s", key, value)

    if key in (
        "dock_auto_switch_enabled",
        "dock_target_sink",
        "dock_respect_bluetooth",
        "dock_pause_on_undock",
        "dock_toast_enabled",
        "bit_perfect_clock",
    ) and getattr(self, "_dock_switcher", None):
        await self._dock_switcher.on_settings_changed(key, value)

    if key in ("mpris_enabled", "mpris_auto_proxy") and getattr(self, "_mpris_bridge", None):
        await self._mpris_bridge.on_settings_changed(key, value)

    if key.startswith("eco_") and getattr(self, "_power_governor", None):
        asyncio.create_task(self._power_governor.evaluate_now())

    if key == "tv_visualizer_enabled" and getattr(self, "_spectrum_analyzer", None):
        await self._spectrum_analyzer.evaluate_state()

    if backend_changed:
        if getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.stop(reason="closed")
        if getattr(self, "_poll_wake_event", None):
            self._poll_wake_event.set()
        # Cleanly stop the old backend and start the new one
        if value == "spotify_client":
            await self.start_spotify_client()
        else:
            await self.start_librespot()
    elif quality_changed and self._settings.get("audio_backend") == "spotify_client":
        self._write_spotify_client_prefs()
        await self._sync_spotify_client_quality_cdp(str(self._settings.get("audio_quality", "320")))
        await self._configure_pipewire_clock(
            self._settings.get("audio_quality") == "lossless" and bool(self._settings.get("bit_perfect_clock", True))
        )
    elif key == "crossfade_seconds" and self._settings.get("audio_backend") == "spotify_client":
        self._write_spotify_client_prefs()
        await self._sync_spotify_client_crossfade_cdp(int(value))

    public_settings = self._public_settings_payload()
    with contextlib.suppress(Exception):
        await decky.emit("settings_changed", public_settings)

    return {"ok": True, "settings": public_settings}


# ── Playback control callable methods (Delegated to py_modules) ────


async def get_listening_stats(self: Any, time_range: str = "all_time") -> dict[str, Any]:
    tracker = getattr(self, "_stats_tracker", None)
    if tracker is None:
        return {"ok": False, "error": "Stats tracker not initialized"}

    def _run() -> Any:
        games = vdf_parser.get_installed_games()
        catalog = {str(g["app_id"]): g for g in (games or []) if isinstance(g, dict) and g.get("app_id") is not None}
        return tracker.get_stats(time_range=time_range, game_catalog=catalog)

    try:
        res: dict[str, Any] = await _m("_exec", _exec)(_run)
        return res
    except Exception as e:
        decky.logger.error("get_listening_stats failed: %s", e)
        return {"ok": False, "error": str(e)}


async def reset_listening_stats(self: Any) -> dict[str, Any]:
    tracker = getattr(self, "_stats_tracker", None)
    if tracker is None:
        return {"ok": False, "error": "Stats tracker not initialized"}
    try:
        res: dict[str, Any] = await _m("_exec", _exec)(tracker.reset)
        return res
    except Exception as e:
        decky.logger.error("reset_listening_stats failed: %s", e)
        return {"ok": False, "error": str(e)}


async def create_profile_backup(
    self: Any,
    source: str = "backups",
    scope: str = "full",
    ui_state: dict[str, Any] | None = None,
) -> dict[str, Any]:
    mgr = getattr(self, "_backup_manager", None)
    if mgr is None:
        return {"ok": False, "error": "Backup manager not initialized"}
    ver = str(getattr(decky, "DECKY_PLUGIN_VERSION", "") or "")

    def _run() -> Any:
        offsets = lyrics_offsets.load_track_offsets()
        return mgr.create_backup(
            self._settings,
            lyrics_offsets=offsets,
            deckify_version=ver,
            source=source,
            scope=scope,
            ui_state=ui_state,
        )

    try:
        res: dict[str, Any] = await _m("_exec", _exec)(_run)
        return res
    except Exception as e:
        decky.logger.error("create_profile_backup failed: %s", e)
        return {"ok": False, "error": str(e)}


async def list_profile_backups(self: Any, source: str = "backups") -> dict[str, Any]:
    mgr = getattr(self, "_backup_manager", None)
    if mgr is None:
        return {"ok": False, "error": "Backup manager not initialized", "backups": []}
    try:
        backups = await _m("_exec", _exec)(lambda: mgr.list_backups(source=source))
        return {"ok": True, "backups": backups}
    except Exception as e:
        decky.logger.error("list_profile_backups failed: %s", e)
        return {"ok": False, "error": str(e), "backups": []}


async def preview_profile_backup(self: Any, filename: str, source: str = "backups") -> dict[str, Any]:
    mgr = getattr(self, "_backup_manager", None)
    if mgr is None:
        return {"ok": False, "error": "Backup manager not initialized"}

    def _run() -> Any:
        cur_offsets = lyrics_offsets.load_track_offsets()
        return mgr.preview_profile_backup(
            filename,
            current_settings=self._settings,
            current_offsets=cur_offsets,
            source=source,
        )

    try:
        res: dict[str, Any] = await _m("_exec", _exec)(_run)
        return res
    except Exception as e:
        decky.logger.error("preview_profile_backup failed: %s", e)
        return {"ok": False, "error": str(e)}


async def restore_profile_backup(
    self: Any,
    filename: str,
    mode: str = "merge",
    source: str = "backups",
    allow_unverified: bool = False,
) -> dict[str, Any]:
    mgr = getattr(self, "_backup_manager", None)
    if mgr is None:
        return {"ok": False, "error": "Backup manager not initialized"}
    normalized_mode = "replace" if mode == "overwrite" else mode

    def _run() -> Any:
        cur_offsets = lyrics_offsets.load_track_offsets()
        res = mgr.restore_backup(
            filename,
            self._settings,
            mode=normalized_mode,
            current_offsets=cur_offsets,
            source=source,
            allow_unverified=bool(allow_unverified),
        )
        if res.get("ok"):
            _m("_save_settings", _save_settings)(res["settings"])
            with lyrics_offsets._OFFSETS_LOCK:
                backup._write_json_0600(lyrics_offsets.LYRICS_OFFSETS_FILE, res["lyrics_offsets"])
        return res

    try:
        res: dict[str, Any] = await _m("_exec", _exec)(_run)
    except Exception as e:
        decky.logger.error("restore_profile_backup failed: %s", e)
        return {"ok": False, "error": str(e)}

    if not res.get("ok"):
        return res

    self._settings = res["settings"]
    sm = getattr(self, "_soundtrack_manager", None)
    eq_mgr = getattr(self, "_equalizer_manager", None)
    if eq_mgr is not None and not (sm and getattr(sm, "_active_game_app_id", None)):
        try:
            await eq_mgr.apply_preset(self._settings.get("eq_preset", "flat"))
        except Exception as e:
            decky.logger.warning("Re-apply EQ after backup restore failed: %s", e)
    try:
        if getattr(self, "_input_watcher", None):
            self._input_watcher.set_enabled(bool(self._settings.get("gamepad_chords_enabled", True)))
            if hasattr(self._input_watcher, "set_desktop_opt_in"):
                self._input_watcher.set_desktop_opt_in(bool(self._settings.get("desktop_chords_opt_in", False)))
        if getattr(self, "_bookmark_manager", None):
            self._bookmark_manager.set_auto_travel_mode_enabled(
                bool(self._settings.get("travel_mode_auto_enabled", True))
            )
        if getattr(self, "_dock_switcher", None):
            await self._dock_switcher.on_settings_changed(
                "dock_auto_switch_enabled", self._settings.get("dock_auto_switch_enabled")
            )
        if getattr(self, "_mpris_bridge", None):
            await self._mpris_bridge.on_settings_changed("mpris_enabled", self._settings.get("mpris_enabled"))
        if getattr(self, "_power_governor", None):
            asyncio.create_task(self._power_governor.evaluate_now())
        if getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.evaluate_state()
    except Exception as e:
        decky.logger.warning("Re-sync runtime managers after backup restore failed: %s", e)

    public_settings = self._public_settings_payload()
    with contextlib.suppress(Exception):
        await decky.emit("settings_changed", public_settings)
    return {
        "ok": True,
        "mode": res.get("mode", normalized_mode),
        "warnings": res.get("warnings", []),
        "checksum_valid": res.get("checksum_valid", True),
        "version_mismatch": res.get("version_mismatch", False),
        "safety_backup_filename": res.get("safety_backup_filename"),
    }


async def delete_profile_backup(self: Any, filename: str, source: str = "backups") -> dict[str, Any]:
    mgr = getattr(self, "_backup_manager", None)
    if mgr is None:
        return {"ok": False, "error": "Backup manager not initialized"}
    try:
        res: dict[str, Any] = await _m("_exec", _exec)(lambda: mgr.delete_backup(filename, source=source))
        return res
    except Exception as e:
        decky.logger.error("delete_profile_backup failed: %s", e)
        return {"ok": False, "error": str(e)}


async def factory_reset(self: Any, preserve_backups: bool = True) -> dict[str, Any]:
    """Wipe local credentials, settings, database, and caches (optionally preserving backups)."""
    return await privacy.factory_reset(self, preserve_backups=bool(preserve_backups))


async def export_diagnostics_zip(self: Any) -> dict[str, Any]:
    """Export anonymized diagnostics zip bundle with 0o600 permissions."""
    return await privacy.export_diagnostics_zip(self)


async def run_safe_mode_diagnostics(self: Any) -> dict[str, Any]:
    """Run read-only Safe Mode diagnostic checks across subsystems."""
    try:
        res: dict[str, Any] = await _m("_exec", _exec)(lambda: safe_mode.run_diagnostics(self))
        return res
    except Exception as e:
        decky.logger.error("run_safe_mode_diagnostics failed: %s", e)
        return {"ok": False, "error": str(e)}


async def activate_safe_mode(
    self: Any,
    feature_ids: list[str],
    allow_override: bool = False,
) -> dict[str, Any]:
    """Disable confirmed optional subsystems while preserving pre-Safe-Mode snapshot."""
    try:
        return await safe_mode.activate_safe_mode(
            self,
            feature_ids,
            allow_override=bool(allow_override),
        )
    except Exception as e:
        decky.logger.error("activate_safe_mode failed: %s", e)
        return {"ok": False, "error": str(e)}


async def restore_safe_mode_snapshot(self: Any) -> dict[str, Any]:
    """Restore feature_kill_switches from saved pre-Safe-Mode snapshot and exit Safe Mode."""
    try:
        return await safe_mode.restore_safe_mode_snapshot(self)
    except Exception as e:
        decky.logger.error("restore_safe_mode_snapshot failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_safe_mode_status(self: Any) -> dict[str, Any]:
    """Return lightweight read-only Safe Mode status."""
    try:
        return safe_mode.get_safe_mode_status(self)
    except Exception as e:
        decky.logger.error("get_safe_mode_status failed: %s", e)
        return {"ok": False, "error": str(e)}
