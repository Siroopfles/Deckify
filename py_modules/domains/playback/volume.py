import asyncio
import contextlib
import math
import os
import shutil
import subprocess
import time
import urllib.error
from typing import Any

from py_modules.core.config import _save_settings
from py_modules.core.decky_shim import PULSE_SERVER, decky
from py_modules.core.process import _build_deck_command, _exec
from py_modules.core.supervisor import spawn_supervised
from py_modules.domains.audio.engine import (
    _parse_pactl_sink_inputs,
    _set_pactl_sink_input,
    resolve_spotify_sink_input_ids,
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


def cosine_ease(progress: float) -> float:
    """Exact cosine easing curve (S-curve): 0.5 * (1 - cos(pi * progress))."""
    p = max(0.0, min(1.0, float(progress)))
    return 0.5 * (1.0 - math.cos(math.pi * p))


class VolumeFader:
    """Asynchronous non-blocking volume fader using cosine easing over PipeWire sink inputs."""

    def __init__(self, plugin: Any) -> None:
        self.plugin = plugin
        self._fade_task: asyncio.Task | None = None
        self._fade_seq: int = 0
        self._current_sink_volume: float = 150.0 if getattr(plugin, "_pa_volume_boosted", False) else 100.0
        self._target_sink_volume: float = self._current_sink_volume
        self._cached_sink_input_id: str | None = None
        self._duck_reasons: set[str] = set()
        self._sleep_locked: bool = False
        self._crossfade_active: bool = False
        self._game_override: dict | None = None

    @property
    def is_ducked(self) -> bool:
        return len(self._duck_reasons) > 0

    @property
    def has_game_override(self) -> bool:
        return isinstance(self._game_override, dict) and (
            self._game_override.get("volume_override") is not None
            or ("game" in self._duck_reasons and self._game_override.get("ducking_level_override") is not None)
        )

    @property
    def effective_volume(self) -> int:
        baseline = 150.0 if getattr(self.plugin, "_pa_volume_boosted", False) else 100.0
        ratio = (self._current_sink_volume / baseline) if baseline > 0 else 1.0
        base_vol = getattr(self.plugin, "_poll_volume", 80) or 80
        return max(0, min(100, int(round(base_vol * ratio))))

    async def resolve_sink_input_id(self) -> str | None:
        """Find the active Spotify/librespot PipeWire sink input ID."""
        try:
            cmd, env = _build_deck_command(["pactl", "list", "sink-inputs"])
            res = await _exec(
                lambda: subprocess.run(cmd, capture_output=True, text=True, env=env),
                timeout=3,
            )
            if not res or res.returncode != 0 or not res.stdout:
                return None

            pids = set()
            if getattr(self.plugin, "_process", None) and hasattr(self.plugin._process, "pid"):
                pids.add(str(self.plugin._process.pid))
            if getattr(self.plugin, "_spotify_client_process", None) and hasattr(
                self.plugin._spotify_client_process, "pid"
            ):
                pids.add(str(self.plugin._spotify_client_process.pid))

            ids = resolve_spotify_sink_input_ids(res.stdout, pids)
            return ids[0] if ids else None
        except Exception as e:
            decky.logger.warning("Failed to resolve sink input ID: %s", e)
        return None

    async def _apply_sink_volume(self, sink_input_id: str, percent: float) -> bool:
        """Apply volume percentage directly to the cached sink input (hard 0-100% cap per D-11)."""
        if not sink_input_id or not str(sink_input_id).isdigit():
            return False
        if isinstance(percent, bool) or not isinstance(percent, (int, float)):
            return False
        raw_pct = float(percent)
        if not math.isfinite(raw_pct):
            return False
        clamped_pct = max(0.0, min(100.0, raw_pct))
        try:
            cmd, env = _build_deck_command(
                ["pactl", "set-sink-input-volume", str(sink_input_id), f"{int(round(clamped_pct))}%"]
            )
            res = await _exec(
                lambda: subprocess.run(cmd, capture_output=True, text=True, env=env),
                timeout=2,
            )
            return res is not None and res.returncode == 0
        except Exception:
            return False

    @staticmethod
    def _sanitize_opt_int(value: int | None, low: int, high: int) -> int | None:
        if value is None or isinstance(value, bool):
            return None
        try:
            return max(low, min(high, int(value)))
        except (TypeError, ValueError, OverflowError):
            return None

    def _compute_target_sink_volume(self) -> float:
        """Compute target sink-input percentage from game override, active ducking reasons, and settings."""
        settings = getattr(self.plugin, "_settings", {})
        baseline_sink_vol = 100.0

        override = self._game_override if isinstance(self._game_override, dict) else None
        vol_override = override.get("volume_override") if override is not None else None
        ceiling_factor = (max(0, min(100, int(vol_override))) / 100.0) if vol_override is not None else 1.0

        in_game_factor = ceiling_factor
        if "game" in self._duck_reasons:
            custom_atten = override.get("ducking_level_override") if override is not None else None
            if custom_atten is not None:
                game_duck_factor = max(0.05, 1.0 - (max(0, min(95, int(custom_atten))) / 100.0))
            elif settings.get("ducking_mode", "proportional") == "proportional":
                attenuation_pct = float(settings.get("ducking_proportional_pct", 50))
                game_duck_factor = max(0.05, 1.0 - (attenuation_pct / 100.0))
            else:
                fixed_vol = float(settings.get("auto_ducking_volume", 25))
                base_spotify_vol = float(getattr(self.plugin, "_poll_volume", 80) or 80)
                game_duck_factor = min(1.0, fixed_vol / max(1.0, base_spotify_vol))
            in_game_factor = ceiling_factor * game_duck_factor

        if "overlay" in self._duck_reasons:
            return 0.0

        final_factor = in_game_factor
        if "voice" in self._duck_reasons:
            if settings.get("ducking_mode", "proportional") == "proportional":
                atten_pct = float(settings.get("ducking_proportional_pct", 50))
                voice_factor = ceiling_factor * max(0.05, 1.0 - (atten_pct / 100.0))
            else:
                voice_vol = float(settings.get("voice_ducking_volume", 25))
                base_spotify_vol = float(getattr(self.plugin, "_poll_volume", 80) or 80)
                voice_factor = min(1.0, voice_vol / max(1.0, base_spotify_vol))
            final_factor = min(in_game_factor, voice_factor)

        if "cutscene" in self._duck_reasons:
            raw_pct = settings.get("cutscene_duck_pct", 85)
            try:
                cutscene_pct = max(50, min(95, int(raw_pct)))
            except (TypeError, ValueError, OverflowError):
                cutscene_pct = 85
            cutscene_factor = ceiling_factor * max(0.05, 1.0 - cutscene_pct / 100.0)
            final_factor = min(final_factor, cutscene_factor)

        return baseline_sink_vol * final_factor

    async def apply_game_override(
        self,
        active_duck: bool,
        volume_override: int | None = None,
        ducking_override: bool | None = None,
        ducking_level_override: int | None = None,
    ) -> None:
        """Apply local PipeWire game volume ceiling and ducking attenuation overrides."""
        vol_val = self._sanitize_opt_int(volume_override, 0, 100)
        duck_val = self._sanitize_opt_int(ducking_level_override, 0, 95)
        prev_target = self._compute_target_sink_volume()

        if vol_val is not None or duck_val is not None:
            self._game_override = {
                "volume_override": vol_val,
                "ducking_override": ducking_override,
                "ducking_level_override": duck_val,
            }
        else:
            self._game_override = None

        if active_duck:
            self._duck_reasons.add("game")
        else:
            self._duck_reasons.discard("game")

        if self._sleep_locked:
            return

        new_target = self._compute_target_sink_volume()
        settings = getattr(self.plugin, "_settings", {})
        if new_target < prev_target:
            duration = float(settings.get("duck_fade_down_duration", 1.0))
        elif new_target > prev_target:
            duration = float(settings.get("duck_fade_up_duration", 1.5))
        else:
            duration = 0.0
        await self.fade_to(new_target, duration)

    async def clear_game_override(self) -> None:
        """Clear active game volume/ducking overrides and restore baseline/voice target."""
        if self._game_override is None and "game" not in self._duck_reasons:
            return
        self._game_override = None
        self._duck_reasons.discard("game")
        if self._sleep_locked:
            return
        settings = getattr(self.plugin, "_settings", {})
        duration = float(settings.get("duck_fade_up_duration", 1.5))
        target_sink_vol = self._compute_target_sink_volume()
        await self.fade_to(target_sink_vol, duration)

    async def set_ducking(self, active: bool, reason: str = "game") -> None:
        """Coordinate ducking state changes from game lifecycle or voice chat."""
        if not active and reason == "game" and "game" not in self._duck_reasons and self._game_override is None:
            return
        if active:
            self._duck_reasons.add(reason)
        else:
            self._duck_reasons.discard(reason)

        if self._sleep_locked:
            return

        settings = getattr(self.plugin, "_settings", {})
        if len(self._duck_reasons) > 0:
            duration = float(settings.get("duck_fade_down_duration", 1.0))
        else:
            duration = float(settings.get("duck_fade_up_duration", 1.5))

        target_sink_vol = self._compute_target_sink_volume()
        await self.fade_to(target_sink_vol, duration)

    async def set_duck_reason(self, reason: str, active: bool) -> None:
        """Toggle a named duck reason (e.g. 'overlay', 'cutscene') while respecting sleep lock."""
        await self.set_ducking(bool(active), reason=str(reason))

    async def start_sleep_fade(self, duration_sec: float) -> None:
        """Acquire sleep priority lock and fade sink volume to 0%, awaiting completion."""
        self._sleep_locked = True
        await self.fade_to(0.0, duration_sec)
        if self._fade_task and not self._fade_task.done():
            await self._fade_task

    async def release_sleep_lock(self, restore_duration: float = 0.0, wait: bool = False) -> None:
        """Release sleep priority lock and restore to active ducked or baseline target."""
        self._sleep_locked = False
        target_vol = self._compute_target_sink_volume()
        await self.fade_to(target_vol, restore_duration)
        if wait and self._fade_task and not self._fade_task.done():
            await self._fade_task

    async def trigger_crossfade_out(self, duration_sec: float) -> None:
        """Fade local sink volume to 0% for librespot track boundary crossfade (no-op if sleep locked)."""
        if self._sleep_locked:
            return
        self._crossfade_active = True
        await self.fade_to(0.0, max(0.1, float(duration_sec)))

    async def trigger_crossfade_in(self, duration_sec: float) -> None:
        """Fade local sink volume back to computed target ceiling after track change."""
        self._crossfade_active = False
        if self._sleep_locked:
            return
        target_vol = self._compute_target_sink_volume()
        await self.fade_to(target_vol, max(0.1, float(duration_sec)))

    async def fade_to(self, target_sink_volume: float, duration_sec: float) -> None:
        """Fade volume smoothly using cosine easing curve."""
        self._fade_seq += 1
        my_seq = self._fade_seq
        while self._fade_task and not self._fade_task.done():
            task = self._fade_task
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
            if my_seq != self._fade_seq:
                return
        if my_seq != self._fade_seq:  # pragma: no cover -- dead duplicate after while loop
            return

        self._fade_task = spawn_supervised(
            self,
            "volume_fade",
            lambda: self._execute_fade(target_sink_volume, duration_sec),
        )

    async def _execute_fade(self, target_vol: float, duration_sec: float) -> None:
        start_vol = self._current_sink_volume
        self._target_sink_volume = target_vol

        if not self._cached_sink_input_id:
            self._cached_sink_input_id = await self.resolve_sink_input_id()

        if not self._cached_sink_input_id or duration_sec <= 0:
            self._current_sink_volume = target_vol
            if self._cached_sink_input_id:
                await self._apply_sink_volume(self._cached_sink_input_id, target_vol)
            await self._emit_state()
            return

        start_time = time.monotonic()
        step_interval = 0.05  # 50ms time slices (D-01)

        try:
            while True:
                now = time.monotonic()
                elapsed = now - start_time
                progress = min(1.0, elapsed / duration_sec) if duration_sec > 0 else 1.0

                eased = cosine_ease(progress)
                self._current_sink_volume = start_vol + (target_vol - start_vol) * eased

                if self._cached_sink_input_id:
                    ok = await self._apply_sink_volume(self._cached_sink_input_id, self._current_sink_volume)
                    if not ok:
                        # Invalidate cached ID on error and attempt re-discovery
                        self._cached_sink_input_id = None
                        self._cached_sink_input_id = await self.resolve_sink_input_id()

                await self._emit_state()

                if progress >= 1.0:
                    break
                await asyncio.sleep(step_interval)
            # Invalidate cached ID upon normal completion
            self._cached_sink_input_id = None
        except asyncio.CancelledError:
            # Leave self._current_sink_volume at the last reached level to prevent clicks/jumps
            raise

    async def _emit_state(self) -> None:
        baseline = 150.0 if getattr(self.plugin, "_pa_volume_boosted", False) else 100.0
        ratio = (self._current_sink_volume / baseline) if baseline > 0 else 1.0
        base_vol = getattr(self.plugin, "_poll_volume", 80) or 80
        effective_vol = max(0, min(100, int(round(base_vol * ratio))))

        await decky.emit(
            "ducking_state_changed",
            {
                "is_ducked": self.is_ducked,
                "effective_volume": effective_vol,
                "base_volume": base_vol,
                "duck_reasons": list(self._duck_reasons),
                "has_game_override": self.has_game_override,
            },
        )


class VoiceActivityDetector:
    """Monitors pactl list source-outputs for Discord, Steamcord, or Steam Voice microphone streams."""

    def __init__(self, plugin, fader: VolumeFader):
        self.plugin = plugin
        self.fader = fader
        self._worker_task: asyncio.Task | None = None
        self._last_speech_time: float = 0.0
        self._voice_active: bool = False

    @property
    def is_voice_active(self) -> bool:
        return self._voice_active

    def start(self):
        if self._worker_task is None or self._worker_task.done():
            self._worker_task = spawn_supervised(self.fader, "voice_duck_poll", self._poll_loop)

    async def stop(self):
        if self._worker_task and not self._worker_task.done():
            self._worker_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._worker_task
            self._worker_task = None

    async def check_recording_streams(self) -> bool:
        """Check if any uncorked/unmuted recording stream is active."""
        try:
            cmd, env = _build_deck_command(["pactl", "list", "source-outputs"])
            res = await _exec(
                lambda: subprocess.run(cmd, capture_output=True, text=True, env=env),
                timeout=2,
            )
            if not res or res.returncode != 0 or not res.stdout:
                return False

            blocks = res.stdout.split("Source Output #")
            for block in blocks:
                if not block.strip():
                    continue
                low = block.lower()
                corked = "corked: yes" in low
                muted = "mute: yes" in low
                if corked or muted:
                    continue

                # Check for voice communication applications (D-03)
                is_voice = any(v in low for v in ("discord", "steamcord", "steam", "steamwebhelper", "webrtc"))
                if is_voice:
                    return True
        except Exception as e:
            decky.logger.warning("VoiceActivityDetector check_recording_streams failed: %s", e)
        return False

    async def _poll_step(self) -> float:
        """Execute one polling iteration. Returns sleep interval in seconds."""
        settings = getattr(self.plugin, "_settings", {})
        if not settings.get("voice_ducking_enabled", True):
            if self._voice_active:
                self._voice_active = False
                await self.fader.set_ducking(False, reason="voice")
            return 2.0

        is_playing = getattr(self.plugin, "_is_playing", False) or (
            getattr(self.plugin, "_poll_play_state", None) == "playing"
        )
        if not is_playing:
            if self._voice_active:
                self._voice_active = False
                await self.fader.set_ducking(False, reason="voice")
            return 1.0

        has_voice = await self.check_recording_streams()
        now = time.monotonic()
        hold_delay = float(settings.get("voice_ducking_hold_delay", 1.2))

        if has_voice:
            self._last_speech_time = now
            if not self._voice_active:
                self._voice_active = True
                await self.fader.set_ducking(True, reason="voice")
        else:
            if self._voice_active and now - self._last_speech_time >= hold_delay:
                self._voice_active = False
                await self.fader.set_ducking(False, reason="voice")

        return 0.35

    async def _poll_loop(self):
        """Poll source-outputs every 350ms with silence hold hysteresis."""
        while True:
            try:
                delay = await self._poll_step()
                await asyncio.sleep(delay)
            except asyncio.CancelledError:
                break
            except Exception as e:
                decky.logger.warning("VoiceActivityDetector error: %s", e)
                await asyncio.sleep(1.0)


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
