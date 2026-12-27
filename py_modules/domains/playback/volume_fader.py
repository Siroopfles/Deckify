"""Asynchronous PipeWire volume fader and voice activity detector."""

from __future__ import annotations

import asyncio
import contextlib
import math
import subprocess
import sys
import time
from typing import Any

from py_modules.core.decky_shim import decky
from py_modules.core.process import _build_deck_command
from py_modules.core.process import _exec as _default_exec
from py_modules.core.supervisor import spawn_supervised
from py_modules.domains.audio.engine import resolve_spotify_sink_input_ids


def _resolve_exec() -> Any:
    """Resolve _exec through parent volume module when patched by tests."""
    mod = sys.modules.get("py_modules.domains.playback.volume")
    fn = getattr(mod, "_exec", None) if mod is not None else None
    return fn if callable(fn) else _default_exec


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
            res = await _resolve_exec()(
                lambda: subprocess.run(cmd, capture_output=True, text=True, env=env, shell=False),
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
            res = await _resolve_exec()(
                lambda: subprocess.run(cmd, capture_output=True, text=True, env=env, shell=False),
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

    def __init__(self, plugin: Any, fader: VolumeFader) -> None:
        self.plugin = plugin
        self.fader = fader
        self._worker_task: asyncio.Task | None = None
        self._last_speech_time: float = 0.0
        self._voice_active: bool = False

    @property
    def is_voice_active(self) -> bool:
        return self._voice_active

    def start(self) -> None:
        if self._worker_task is None or self._worker_task.done():
            self._worker_task = spawn_supervised(self.fader, "voice_duck_poll", self._poll_loop)

    async def stop(self) -> None:
        if self._worker_task and not self._worker_task.done():
            self._worker_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._worker_task
            self._worker_task = None

    async def check_recording_streams(self) -> bool:
        """Check if any uncorked/unmuted recording stream is active."""
        try:
            cmd, env = _build_deck_command(["pactl", "list", "source-outputs"])
            res = await _resolve_exec()(
                lambda: subprocess.run(cmd, capture_output=True, text=True, env=env, shell=False),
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

    async def _poll_loop(self) -> None:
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
