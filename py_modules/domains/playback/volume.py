import asyncio as asyncio
import math
import os
import shutil
import subprocess
import urllib.error

from py_modules.core.config import _save_settings
from py_modules.core.decky_shim import PULSE_SERVER, decky
from py_modules.core.process import _build_deck_command, _exec
from py_modules.core.supervisor import spawn_supervised as spawn_supervised
from py_modules.domains.audio.engine import (
    _parse_pactl_sink_inputs,
    _set_pactl_sink_input,
)
from py_modules.domains.playback.volume_fader import (
    VoiceActivityDetector as VoiceActivityDetector,
)
from py_modules.domains.playback.volume_fader import (
    VolumeFader as VolumeFader,
)
from py_modules.domains.playback.volume_fader import (
    cosine_ease as cosine_ease,
)
from py_modules.integrations.spotify.client import (
    _parse_spotify_error,
    _spotify_api_request,
)


async def set_volume(plugin, volume_percent: int) -> dict:
    """Set Spotify playback volume (0-100%)."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    if isinstance(volume_percent, bool) or not isinstance(volume_percent, (int, float)):
        return {"ok": False, "error": "Invalid volume_percent"}
    val = float(volume_percent)
    if not math.isfinite(val):
        return {"ok": False, "error": "Invalid volume_percent"}

    volume_percent = max(0, min(100, int(round(val))))
    try:
        await _exec(
            _spotify_api_request,
            "me/player/volume",
            token,
            "PUT",
            {"volume_percent": volume_percent},
        )
        return {"ok": True}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {"ok": False, "error": "No active device found"}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("set_volume(%d) failed: %s", volume_percent, e)
        return {"ok": False, "error": str(e)}


async def set_device_volume(plugin, device_id: str, volume_percent: int) -> dict:
    """Set volume (0-100%) on a specific Spotify Connect device."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    if isinstance(volume_percent, bool) or not isinstance(volume_percent, (int, float)):
        return {"ok": False, "error": "Invalid volume_percent"}
    raw_vol = float(volume_percent)
    if not math.isfinite(raw_vol):
        return {"ok": False, "error": "Invalid volume_percent"}

    vol = max(0, min(100, int(round(raw_vol))))
    params: dict = {"volume_percent": vol}
    if isinstance(device_id, str) and device_id.strip():
        params["device_id"] = device_id.strip()

    try:
        await _exec(_spotify_api_request, "me/player/volume", token, "PUT", params)
        return {"ok": True, "volume_percent": vol}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {"ok": False, "error": "No active device found"}
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        decky.logger.error("set_device_volume(%s, %d) failed: %s", device_id, vol, e)
        return {"ok": False, "error": str(e)}


async def set_pa_volume_percent(plugin, percent: int) -> bool:
    """Set librespot's PulseAudio sink-input volume percentage (hard capped 0-100% per D-11)."""
    if not plugin._process:
        return False
    if isinstance(percent, bool) or not isinstance(percent, (int, float)):
        return False
    raw_pct = float(percent)
    if not math.isfinite(raw_pct):
        return False
    clamped_pct = max(0, min(100, int(round(raw_pct))))
    pid = plugin._process.pid
    try:
        env = os.environ.copy()
        env.pop("LD_LIBRARY_PATH", None)
        env["PULSE_SERVER"] = PULSE_SERVER

        def _list_sinks():
            pactl = shutil.which("pactl") or "/usr/bin/pactl"
            return subprocess.run(
                [pactl, "list", "sink-inputs"],
                capture_output=True,
                text=True,
                env=env,
                timeout=2,
            )

        result = await _exec(_list_sinks)
        sink_input_id = None
        current_id = None
        current_is_ignored = False
        current_pid_match = False
        for raw_line in result.stdout.splitlines():
            line = raw_line.strip()
            if line.startswith("Sink Input #"):
                if current_pid_match and not current_is_ignored and current_id and current_id.isdigit():
                    sink_input_id = current_id
                    break
                cand = line.split("#", 1)[1].strip()
                current_id = cand if cand.isdigit() else None
                current_is_ignored = False
                current_pid_match = False
            elif line.startswith(("application.process.binary", "application.name")):
                low = line.lower()
                if "steamwebhelper" in low or "chromium" in low:
                    current_is_ignored = True
            elif "application.process.id" in line and f'"{pid}"' in line:
                current_pid_match = True
        if not sink_input_id and current_pid_match and not current_is_ignored and current_id and current_id.isdigit():
            sink_input_id = current_id

        if sink_input_id and sink_input_id.isdigit():

            def _set_vol():
                pactl = shutil.which("pactl") or "/usr/bin/pactl"
                return subprocess.run(
                    [pactl, "set-sink-input-volume", sink_input_id, f"{clamped_pct}%"],
                    capture_output=True,
                    text=True,
                    env=env,
                    timeout=2,
                )

            await _exec(_set_vol)
            return True
    except Exception as e:
        decky.logger.warning("Failed to set PA volume to %d%%: %s", percent, e)
    return False


def _compute_boost_target(fader) -> float:
    if fader is None:
        return 100.0
    if getattr(fader, "_sleep_locked", False) is True:
        return 0.0
    if hasattr(fader, "_compute_target_sink_volume"):
        return min(100.0, float(fader._compute_target_sink_volume()))
    return 100.0


async def boost_pa_volume(plugin):
    """Set librespot's PulseAudio sink-input to 150% (respecting active fader overrides/locks)."""
    fader = getattr(plugin, "_volume_fader", None)
    prev_boosted = bool(getattr(plugin, "_pa_volume_boosted", False))
    plugin._pa_volume_boosted = True
    try:
        target = _compute_boost_target(fader)
        if await plugin._set_pa_volume_percent(int(round(target))):
            decky.logger.info("PA volume boosted (applied=%d%%)", int(round(target)))
            if fader:
                fade_task = getattr(fader, "_fade_task", None)
                if not (fade_task and not fade_task.done()):
                    latest = _compute_boost_target(fader)
                    if latest != target and await plugin._set_pa_volume_percent(int(round(latest))):
                        target = latest
                    fader._current_sink_volume = target
                    fader._target_sink_volume = target
        else:
            plugin._pa_volume_boosted = prev_boosted
    except Exception:
        plugin._pa_volume_boosted = prev_boosted
        raise


async def apply_equalizer_preset(plugin, preset: str) -> dict:
    """Apply, persist, and emit equalizer preset change."""
    decky.logger.info("Applying EQ preset: %s", preset)
    eq_mgr = getattr(plugin, "_equalizer_manager", None)
    res: dict = {"ok": True, "preset": preset}
    has_game_eq = eq_mgr is not None and getattr(eq_mgr, "has_ephemeral_override", False) is True
    if eq_mgr is not None and not has_game_eq:
        res = await eq_mgr.apply_preset(preset)
        if isinstance(res, dict) and res.get("ok") is False:
            return res
    elif has_game_eq:
        res = {"ok": True, "preset": preset, "deferred_by_game_override": True}
    plugin._settings["eq_preset"] = preset
    _save_settings(plugin._settings)
    await decky.emit("eq_preset_changed", {"preset": preset})
    return res if isinstance(res, dict) else {"ok": True, "preset": preset}


async def configure_pipewire_clock(unlock_lossless: bool) -> None:
    """Unlock 44.1kHz/88.2kHz/96kHz in PipeWire when Lossless is active, or restore default 48kHz."""
    rates = "[ 44100 48000 88200 96000 ]" if unlock_lossless else "[ 48000 ]"
    try:
        cmd, env = _build_deck_command(["pw-metadata", "-n", "settings", "0", "clock.allowed-rates", rates])
        await _exec(lambda: subprocess.run(cmd, env=env, capture_output=True, text=True), timeout=5)
        decky.logger.info("PipeWire clock.allowed-rates set to %s", rates)
    except Exception as e:
        decky.logger.warning("Failed to configure PipeWire clock rates: %s", e)


async def refresh_audio_stream_info(plugin) -> None:
    """Inspect PipeWire/PulseAudio sink-inputs to report live sample rate and bit depth."""
    try:
        env = os.environ.copy()
        env["PULSE_SERVER"] = PULSE_SERVER
        res = await _exec(
            lambda: subprocess.run(
                [shutil.which("pactl") or "/usr/bin/pactl", "list", "sink-inputs"],
                capture_output=True,
                text=True,
                env=env,
            ),
            timeout=4,
        )
        plugin._audio_stream_info = _parse_pactl_sink_inputs(res.stdout)
    except Exception as _exc:
        decky.logger.debug(f'[volume:200] suppressed error: {_exc}')


async def get_audio_sinks(plugin=None) -> dict:
    """List available audio output sinks via pactl."""
    try:
        from py_modules.features import dock

        res = await _exec(dock.get_detailed_sinks, timeout=3)
        sinks = res[0] if isinstance(res, tuple) else res
        if not isinstance(sinks, list):
            sinks = []

        active_sink = getattr(plugin, "_active_audio_sink", None) if plugin is not None else None
        if not active_sink and plugin is not None:
            eq_mgr = getattr(plugin, "_equalizer_manager", None)
            active_sink = getattr(eq_mgr, "_target_hardware_sink", None) if eq_mgr is not None else None

        return {
            "ok": True,
            "has_acp5x": any("acp5x" in str(s.get("name", "")).lower() for s in sinks if isinstance(s, dict)),
            "sinks": [
                {
                    "name": s["name"],
                    "description": s.get("description", s["name"]),
                    "is_default": bool(s.get("is_default", False)),
                    "is_active": (s["name"] == active_sink) if active_sink else bool(s.get("is_default", False)),
                }
                for s in sinks
                if isinstance(s, dict) and s.get("name")
            ],
        }
    except Exception as e:
        return {"ok": False, "error": str(e)}


async def set_audio_sink(sink_name: str, plugin=None, is_auto_dock: bool = False) -> dict:
    """Switch active sink input to specified sink name (EQ-isolated when EQ is active)."""
    if not sink_name or not isinstance(sink_name, str) or not sink_name.strip() or sink_name.strip().startswith("-"):
        return {"ok": False, "error": "Invalid sink_name"}
    target = sink_name.strip()
    try:
        eq_mgr = getattr(plugin, "_equalizer_manager", None) if plugin is not None else None
        if eq_mgr is not None:
            if eq_mgr.is_active:
                res = await eq_mgr.on_sink_changed(target)
            else:
                eq_mgr._target_hardware_sink = target
                ok = await _exec(_set_pactl_sink_input, target, timeout=4)
                res = {"ok": ok}
        else:
            ok = await _exec(_set_pactl_sink_input, target, timeout=4)
            res = {"ok": ok}

        if plugin is not None and isinstance(res, dict) and res.get("ok"):
            plugin._active_audio_sink = target
            if not is_auto_dock:
                dock_switcher = getattr(plugin, "_dock_switcher", None)
                if dock_switcher is not None and hasattr(dock_switcher, "on_manual_sink_selected"):
                    dock_switcher.on_manual_sink_selected(target)

        return res
    except Exception as e:
        return {"ok": False, "error": str(e)}


def validate_eq_bands(bands: list[float]) -> tuple[list[float] | None, str | None]:
    """Validate and clamp a 10-band equalizer gain list."""
    if not isinstance(bands, list) or len(bands) != 10:
        return None, "bands must be a list of 10 numbers"
    validated: list[float] = []
    for item in bands:
        if isinstance(item, bool) or not isinstance(item, (int, float)):
            return None, "All band gains must be numeric"
        val = float(item)
        if not math.isfinite(val):
            return None, "Band gain must be finite"
        validated.append(round(max(-12.0, min(12.0, val)), 2))
    return validated, None


async def set_eq_bands_rpc(plugin, bands: list[float]) -> dict:
    validated, err = validate_eq_bands(bands)
    if err is not None or validated is None:
        return {"ok": False, "error": err or "Invalid bands"}
    try:
        eq_mgr = getattr(plugin, "_equalizer_manager", None)
        if eq_mgr is None:
            return {"ok": False, "error": "EqualizerManager not initialized"}
        return await eq_mgr.set_bands(validated)
    except Exception as e:
        decky.logger.error("Failed to set EQ bands: %s", e)
        return {"ok": False, "error": str(e)}


async def preview_eq_bands_rpc(plugin, bands: list[float]) -> dict:
    validated, err = validate_eq_bands(bands)
    if err is not None or validated is None:
        return {"ok": False, "error": err or "Invalid bands"}
    try:
        eq_mgr = getattr(plugin, "_equalizer_manager", None)
        if eq_mgr is None:
            return {"ok": False, "error": "EqualizerManager not initialized"}
        return await eq_mgr.preview_bands(validated)
    except Exception as e:
        decky.logger.error("Failed to preview EQ bands: %s", e)
        return {"ok": False, "error": str(e)}


async def clear_eq_preview_rpc(plugin) -> dict:
    try:
        eq_mgr = getattr(plugin, "_equalizer_manager", None)
        if eq_mgr is None:
            return {"ok": False, "error": "EqualizerManager not initialized"}
        return await eq_mgr.clear_preview()
    except Exception as e:
        decky.logger.error("Failed to clear EQ preview: %s", e)
        return {"ok": False, "error": str(e)}


async def trigger_ducking_rpc(plugin, active: bool, reason: str = "game", app_id: int | None = None) -> dict:
    if not hasattr(plugin, "_volume_fader") or not plugin._volume_fader:
        plugin._volume_fader = VolumeFader(plugin)
    if not active and reason == "game":
        manager = getattr(plugin, "_soundtrack_manager", None)
        if (
            manager is not None
            and callable(getattr(manager, "_pending", None))
            and manager._pending(getattr(manager, "_exit_task", None)) is True
        ):
            return {
                "ok": True,
                "skipped": "exit_debounce_pending",
                "is_ducked": plugin._volume_fader.is_ducked,
                "effective_volume": plugin._volume_fader.effective_volume,
                "has_game_override": getattr(plugin._volume_fader, "has_game_override", False) is True,
            }
    if active:
        if reason == "game" and not plugin._settings.get("auto_ducking", True):
            return {"ok": True, "ducked": False, "skipped": "auto_ducking_disabled"}
        if reason == "voice" and not plugin._settings.get("voice_ducking_enabled", True):
            return {"ok": True, "ducked": False, "skipped": "voice_ducking_disabled"}
    await plugin._volume_fader.set_ducking(bool(active), reason=str(reason))
    return {
        "ok": True,
        "is_ducked": plugin._volume_fader.is_ducked,
        "effective_volume": plugin._volume_fader.effective_volume,
        "has_game_override": getattr(plugin._volume_fader, "has_game_override", False) is True,
    }


async def get_ducking_state_rpc(plugin) -> dict:
    if not hasattr(plugin, "_volume_fader") or not plugin._volume_fader:
        plugin._volume_fader = VolumeFader(plugin)
    return {
        "is_ducked": plugin._volume_fader.is_ducked,
        "effective_volume": plugin._volume_fader.effective_volume,
        "base_volume": 80 if plugin._poll_volume is None else plugin._poll_volume,
        "duck_reasons": list(plugin._volume_fader._duck_reasons),
        "has_game_override": getattr(plugin._volume_fader, "has_game_override", False) is True,
    }


async def set_overlay_muted_rpc(plugin, active: bool) -> dict:
    """Handle external overlay / Alt-Tab auto-mute (DSP-03)."""
    is_active = bool(active)
    settings = getattr(plugin, "_settings", None) or {}
    global_enabled = bool(settings.get("auto_mute_on_overlay", False))

    override: bool | None = None
    soundtrack_mgr = getattr(plugin, "_soundtrack_manager", None)
    if soundtrack_mgr is not None:
        active_app_id = getattr(soundtrack_mgr, "_active_game_app_id", None)
        if active_app_id is not None and hasattr(soundtrack_mgr, "get_profile"):
            profile = soundtrack_mgr.get_profile(active_app_id)
            if isinstance(profile, dict):
                raw_ov = profile.get("auto_mute_overlay_override")
                if isinstance(raw_ov, bool):
                    override = raw_ov

    effective_enabled = override if override is not None else global_enabled
    if is_active and not effective_enabled:
        return {"ok": True, "muted": False, "reason": "disabled"}

    action = str(settings.get("auto_mute_action", "fade_mute") or "fade_mute")
    if action not in ("fade_mute", "pause"):
        action = "fade_mute"

    if action == "pause":
        ctrl = getattr(plugin, "control_playback", None)
        if is_active:
            plugin._paused_by_overlay = True
            if callable(ctrl):
                await ctrl("pause")
            return {"ok": True, "muted": True, "action": "pause"}
        if getattr(plugin, "_paused_by_overlay", False) is True:
            plugin._paused_by_overlay = False
            if callable(ctrl):
                await ctrl("play")
            return {"ok": True, "muted": False, "action": "pause", "resumed": True}
        return {"ok": True, "muted": False, "action": "pause", "resumed": False}

    if not hasattr(plugin, "_volume_fader") or not plugin._volume_fader:
        plugin._volume_fader = VolumeFader(plugin)
    await plugin._volume_fader.set_duck_reason("overlay", is_active)
    return {"ok": True, "muted": is_active, "action": "fade_mute"}


def resolve_status_audio_flags(plugin) -> tuple[bool, int]:
    """Resolve (has_acp5x, effective_latency_offset_ms) safely for get_status()."""
    dock_switcher = getattr(plugin, "_dock_switcher", None)
    raw_sinks = getattr(dock_switcher, "_last_sinks", None) if dock_switcher is not None else None
    sinks = raw_sinks if isinstance(raw_sinks, (list, tuple)) else []
    if not sinks:
        has_acp5x = True
    else:
        has_acp5x = any(
            "acp5x" in str(s.get("name", "") if isinstance(s, dict) else s).lower()
            for s in sinks
        )

    settings = getattr(plugin, "_settings", None) or {}
    active_sink = getattr(plugin, "_active_audio_sink", None) or getattr(dock_switcher, "_active_sink", None)
    if not active_sink:
        eq_mgr = getattr(plugin, "_equalizer_manager", None)
        active_sink = getattr(eq_mgr, "_target_hardware_sink", None) if eq_mgr is not None else None

    bt_mgr = getattr(plugin, "_bt_profile_manager", None) or getattr(plugin, "_bluetooth_profiles", None)
    resolver = getattr(bt_mgr, "resolve_effective_latency_offset_ms", None) if bt_mgr is not None else None
    if callable(resolver):
        try:
            latency_ms = int(resolver(active_sink) or 0)
        except Exception:
            latency_ms = 0
    else:
        try:
            latency_ms = int(settings.get("audio_latency_offset_ms", 0) or 0)
        except Exception:
            latency_ms = 0

    return bool(has_acp5x), latency_ms

