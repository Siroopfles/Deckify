"""Active game cutscene audio-peak detector using pure-stdlib PCM math and parec.

Implements DSP-04:
- Strict exclusion of Steam UI / Deckify / Spotify / PipeWire EQ / parec sink inputs.
- RMS dBFS computation over 16-bit LE mono PCM chunks (stdlib struct + math only).
- Threshold + hold/resume hysteresis state machine to reject brief explosions or chimes.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import math
import os
import re
import struct
import subprocess
import time
from typing import Any

from py_modules.core.decky_shim import decky
from py_modules.core.process import _build_deck_command
from py_modules.core.supervisor import (
    _send_group_signal,
    register_supervised_process,
    spawn_supervised,
    terminate_process_tree,
    unregister_supervised_process,
)

PACTL_BIN = "/usr/bin/pactl"
PAREC_BIN = "/usr/bin/parec"

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16000
CHANNELS = 1
WINDOW_SAMPLES = 1600  # 100 ms at 16 kHz mono (3200 bytes of s16le)
WINDOW_BYTES = WINDOW_SAMPLES * 2

DEFAULT_THRESHOLD_DB = -26.0
DEFAULT_HOLD_MS = 1800
DEFAULT_RESUME_MS = 2500
DEFAULT_DUCK_PCT = 85

_EXCLUDED_TOKENS: tuple[str, ...] = (
    "steamwebhelper",
    "chromium",
    "librespot",
    "spotify",
    "deckify_eq_out",
    "effect_output.deckify_eq",
    "deckify_eq_sink",
    "parec",
    "speech-dispatcher-dummy",
    "sd_dummy",
)

_SINK_INPUT_HEADER_RE = re.compile(r"^Sink Input #(\d+)\s*$", re.MULTILINE)
_PROP_RE_TEMPLATE = r'^\s*{key}\s*=\s*"([^"]*)"'
_INSPECTED_PROPS: tuple[str, ...] = (
    "application.name",
    "application.process.binary",
    "media.name",
    "node.name",
)
_PID_PROP_RE = re.compile(r'^\s*application\.process\.id\s*=\s*"?(\d+)"?', re.MULTILINE)
_CORKED_YES_RE = re.compile(r"^\s*Corked:\s*yes\b", re.MULTILINE | re.IGNORECASE)
_PROP_REGEXES: tuple[re.Pattern[str], ...] = tuple(
    re.compile(_PROP_RE_TEMPLATE.format(key=re.escape(prop)), re.MULTILINE)
    for prop in _INSPECTED_PROPS
)


def resolve_game_sink_input_ids(
    pactl_stdout: str,
    exclude_pids: set[int] | None = None,
) -> list[int]:
    """Parse ``pactl list sink-inputs`` stdout and return valid game sink-input IDs.

    Strictly excludes Steam UI, browser, Spotify/librespot, Deckify virtual EQ,
    and parec monitor streams to prevent feedback loops or UI interference.
    """
    if not pactl_stdout:
        return []

    matches = list(_SINK_INPUT_HEADER_RE.finditer(pactl_stdout))
    if not matches:
        return []

    blocked_pids = exclude_pids or set()
    game_ids: list[int] = []

    for idx, match in enumerate(matches):
        raw_id = match.group(1)
        try:
            sink_input_id = int(raw_id)
        except ValueError:  # pragma: no cover -- regex \d+ always parses as int
            continue
        if sink_input_id <= 0:
            continue

        start = match.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(pactl_stdout)
        block = pactl_stdout[start:end]

        if _CORKED_YES_RE.search(block):
            continue

        pid_match = _PID_PROP_RE.search(block)
        if pid_match:
            try:
                pid = int(pid_match.group(1))
            except ValueError:  # pragma: no cover -- regex \d+ always parses as int
                pid = None
            if pid is not None and pid in blocked_pids:
                continue

        lower_fields: list[str] = []
        for prop_re in _PROP_REGEXES:
            prop_match = prop_re.search(block)
            if prop_match:
                lower_fields.append(prop_match.group(1).lower())

        combined = " ".join(lower_fields)
        if any(token in combined for token in _EXCLUDED_TOKENS):
            continue

        if sink_input_id not in game_ids:
            game_ids.append(sink_input_id)

    return game_ids


def compute_pcm_dbfs(pcm_bytes: bytes) -> float:
    """Compute RMS level in dBFS from 16-bit signed little-endian mono PCM bytes."""
    if not pcm_bytes or len(pcm_bytes) < 2:
        return -120.0

    sample_count = len(pcm_bytes) // 2
    usable_len = sample_count * 2
    samples = struct.unpack(f"<{sample_count}h", pcm_bytes[:usable_len])
    mean_square = sum(s * s for s in samples) / sample_count
    rms = math.sqrt(mean_square) / 32768.0
    return 20.0 * math.log10(max(rms, 1e-6))


class CutsceneHysteresis:
    """Debounce game audio threshold crossings into trigger/release transitions."""

    def __init__(self) -> None:
        self.active: bool = False
        self._above_since_ms: float | None = None
        self._below_since_ms: float | None = None

    def update(
        self,
        dbfs: float,
        now_ms: float,
        threshold_db: float,
        hold_ms: int,
        resume_ms: int,
    ) -> str | None:
        """Feed one dBFS sample and return ``"trigger"``, ``"release"``, or ``None``."""
        if not self.active:
            self._below_since_ms = None
            if dbfs >= threshold_db:
                if self._above_since_ms is None:
                    self._above_since_ms = now_ms
                if (now_ms - self._above_since_ms) >= max(0, hold_ms):
                    self.active = True
                    self._above_since_ms = None
                    return "trigger"
            else:
                self._above_since_ms = None
            return None

        # Currently active: wait for sustained quiet window before releasing.
        self._above_since_ms = None
        if dbfs < threshold_db:
            if self._below_since_ms is None:
                self._below_since_ms = now_ms
            if (now_ms - self._below_since_ms) >= max(0, resume_ms):
                self.active = False
                self._below_since_ms = None
                return "release"
        else:
            self._below_since_ms = None
        return None

    def reset(self) -> None:
        """Clear active state and both crossing timers."""
        self.active = False
        self._above_since_ms = None
        self._below_since_ms = None


def _build_sanitized_env(base_env: dict[str, str] | None = None) -> dict[str, str]:
    """Return a subprocess environment with loader vars stripped, PATH pinned."""
    env = dict(os.environ if base_env is None else base_env)
    for var in ("LD_LIBRARY_PATH", "LD_PRELOAD", "LD_AUDIT", "GCONV_PATH", "LOCPATH"):
        env.pop(var, None)
    env["PATH"] = "/usr/bin:/bin:/usr/local/bin"
    return env


class CutsceneDetector:
    """Lifecycle-gated ``parec`` audio-peak detector for active game cutscenes."""

    def __init__(self, plugin: Any) -> None:
        self.plugin = plugin
        self._process: asyncio.subprocess.Process | subprocess.Popen[bytes] | None = None
        self._task: asyncio.Task[None] | None = None
        self._running: bool = False
        self._hysteresis = CutsceneHysteresis()
        self._paused_by_cutscene: bool = False
        self._ducked_by_cutscene: bool = False
        self._in_cutscene_action: bool = False

    def _get_settings(self) -> dict[str, Any]:
        settings = getattr(self.plugin, "_settings", None)
        return settings if isinstance(settings, dict) else {}

    def _build_env(self) -> dict[str, str]:
        return _build_sanitized_env()

    def _build_parec_cmd(self, sink_input_id: int) -> list[str]:
        if isinstance(sink_input_id, bool) or not isinstance(sink_input_id, int) or sink_input_id <= 0:
            raise ValueError(f"Invalid sink_input_id: {sink_input_id!r}")
        return [
            PAREC_BIN,
            f"--monitor-stream={sink_input_id}",
            f"--rate={SAMPLE_RATE}",
            f"--channels={CHANNELS}",
            "--format=s16le",
            "--latency-msec=60",
        ]

    def _terminate_proc(self, proc: Any) -> None:
        """Terminate ``parec`` process group deterministically within <100ms (SIGTERM 50ms -> SIGKILL 40ms)."""
        if proc is None:
            return
        if getattr(proc, "returncode", None) is not None:
            return
        if getattr(proc, "poll", None) is not None:
            try:
                if proc.poll() is not None:
                    return
            except Exception as _exc:
                decky.logger.debug(f'[cutscene:231] suppressed error: {_exc}')
        try:
            if not _send_group_signal(proc, 15):
                proc.terminate()
            proc.wait(timeout=0.05)
        except (subprocess.TimeoutExpired, TimeoutError):
            try:
                if not _send_group_signal(proc, 9):
                    proc.kill()
                proc.wait(timeout=0.04)
            except Exception as _exc:
                decky.logger.debug(f'[cutscene:240] suppressed error: {_exc}')
        except ProcessLookupError:
            pass
        except Exception as _exc:
            decky.logger.debug(f'[cutscene:244] suppressed error: {_exc}')

    def _collect_excluded_pids(self) -> set[int]:
        pids: set[int] = {os.getpid()}
        for attr in ("_process", "_librespot_proc", "_spotify_client_process"):
            proc = getattr(self.plugin, attr, None)
            if proc is not None:
                pid = getattr(proc, "pid", None)
                if isinstance(pid, int) and pid > 0:
                    pids.add(pid)
        return pids

    def _is_playing(self) -> bool:
        state = getattr(self.plugin, "_poll_play_state", None)
        if isinstance(state, str):
            return state == "playing"
        return bool(getattr(self.plugin, "_is_playing", False))

    async def _query_game_sink_input_ids(self) -> list[int]:
        try:
            cmd, env = _build_deck_command([PACTL_BIN, "list", "sink-inputs"])
        except (RuntimeError, ValueError):
            return []
        try:
            result = await asyncio.to_thread(
                subprocess.run,
                cmd,
                capture_output=True,
                text=True,
                env=env,
                timeout=3.0,
                shell=False,
            )
        except Exception as exc:
            logger.debug("cutscene: pactl list sink-inputs failed: %s", exc)
            return []
        if result.returncode != 0:
            return []
        return resolve_game_sink_input_ids(result.stdout, exclude_pids=self._collect_excluded_pids())

    async def start(self, *, game_running: bool) -> bool:
        """Start monitoring only while a game is running and DSP-04 is enabled."""
        settings = self._get_settings()
        if not game_running or not bool(settings.get("cutscene_auto_pause_enabled", False)):
            return False

        if not (os.path.isfile(PAREC_BIN) and os.access(PAREC_BIN, os.X_OK)):
            logger.debug("cutscene: parec not available; skipping cutscene detector start")
            return False

        if self._running and self._task is not None and not self._task.done():
            return True

        self._running = True
        self._task = spawn_supervised(self, "cutscene_monitor", self._monitor_loop)
        return True

    async def _monitor_loop(self) -> None:
        try:
            while self._running:
                ids = await self._query_game_sink_input_ids()
                if not ids:
                    await asyncio.sleep(1.0)
                    continue

                active_id = ids[0]
                try:
                    cmd, env = _build_deck_command(self._build_parec_cmd(active_id))
                except (RuntimeError, ValueError):
                    logger.debug("cutscene: privilege drop unavailable; not spawning as root")
                    await asyncio.sleep(1.0)
                    continue
                try:
                    proc = await asyncio.create_subprocess_exec(
                        *cmd,
                        env=env,
                        stdout=asyncio.subprocess.PIPE,
                        stderr=asyncio.subprocess.DEVNULL,
                        start_new_session=True,
                    )
                except Exception as exc:
                    logger.debug("cutscene: failed to spawn parec: %s", exc)
                    await asyncio.sleep(1.0)
                    continue

                self._process = proc
                register_supervised_process(self, proc)
                chunks_since_check = 0
                try:
                    while self._running and proc.stdout is not None:
                        chunk = await proc.stdout.read(WINDOW_BYTES)
                        if not chunk:
                            break
                        if not self._running:
                            break
                        settings = self._get_settings()
                        if not bool(settings.get("cutscene_auto_pause_enabled", False)):
                            self._running = False
                            break
                        dbfs = compute_pcm_dbfs(chunk)
                        now_ms = time.monotonic() * 1000.0
                        threshold_db = float(settings.get("cutscene_threshold_db", DEFAULT_THRESHOLD_DB))
                        hold_ms = int(settings.get("cutscene_hold_ms", DEFAULT_HOLD_MS))
                        resume_ms = int(settings.get("cutscene_resume_ms", DEFAULT_RESUME_MS))
                        event = self._hysteresis.update(
                            dbfs=dbfs,
                            now_ms=now_ms,
                            threshold_db=threshold_db,
                            hold_ms=hold_ms,
                            resume_ms=resume_ms,
                        )
                        if event == "trigger":
                            await self._on_trigger()
                        elif event == "release":
                            await self._on_release()
                        chunks_since_check += 1
                        if chunks_since_check >= 10:
                            chunks_since_check = 0
                            current_ids = await self._query_game_sink_input_ids()
                            if not current_ids or active_id not in current_ids:
                                break
                finally:
                    unregister_supervised_process(self, proc)
                    if self._process is proc:
                        self._process = None
                    await terminate_process_tree(proc, timeout=0.05)
                    if getattr(self, "_ducked_by_cutscene", False):
                        self._ducked_by_cutscene = False
                        with contextlib.suppress(Exception):
                            await self._set_duck(False)
        except asyncio.CancelledError:
            raise
        finally:
            self._running = False

    async def _set_duck(self, active: bool) -> None:
        fader = getattr(self.plugin, "_volume_fader", None)
        if fader is None:
            return
        if hasattr(fader, "set_ducking"):
            await fader.set_ducking(active, reason="cutscene")
        elif hasattr(fader, "trigger_ducking"):
            await fader.trigger_ducking("cutscene", active=active)
        elif hasattr(fader, "set_duck_reason"):
            await fader.set_duck_reason("cutscene", active)

    async def _call_plugin_pause(self) -> None:
        fn = getattr(self.plugin, "control_playback", None)
        if callable(fn):
            self._in_cutscene_action = True
            try:
                res = fn("pause")
                if asyncio.iscoroutine(res):
                    await res
            finally:
                self._in_cutscene_action = False
            return

    async def _call_plugin_resume(self) -> None:
        fn = getattr(self.plugin, "control_playback", None)
        if callable(fn):
            self._in_cutscene_action = True
            try:
                res = fn("play")
                if asyncio.iscoroutine(res):
                    await res
            finally:
                self._in_cutscene_action = False
            return

    async def _on_trigger(self) -> None:
        settings = self._get_settings()
        action = str(settings.get("cutscene_action", "pause") or "pause").lower()
        if action == "duck":
            self._ducked_by_cutscene = True
            await self._set_duck(True)
            return

        if self._is_playing():
            self._paused_by_cutscene = True
            await self._call_plugin_pause()

    async def _on_release(self) -> None:
        if self._paused_by_cutscene:
            self._paused_by_cutscene = False
            await self._call_plugin_resume()

        if self._ducked_by_cutscene:
            self._ducked_by_cutscene = False
            await self._set_duck(False)

    async def stop(self) -> None:
        """Stop monitoring, terminate ``parec`` in <100ms, and clear cutscene duck state.

        Intentionally does NOT force-resume playback on game exit or suspend.
        """
        self._running = False
        task = self._task
        self._task = None
        if task is not None and not task.done():
            task.cancel()
            try:
                await asyncio.wait_for(task, timeout=1.0)
            except (asyncio.CancelledError, TimeoutError):
                pass
            except Exception as _exc:
                decky.logger.debug(f'[cutscene:423] suppressed error: {_exc}')

        proc = self._process
        self._process = None
        if proc is not None:
            unregister_supervised_process(self, proc)
            await terminate_process_tree(proc, timeout=0.05)

        if self._ducked_by_cutscene:
            self._ducked_by_cutscene = False
            await self._set_duck(False)

        self._hysteresis.reset()
        self._paused_by_cutscene = False

    def notify_manual_playback_change(self, is_playing: bool) -> None:
        """Clear auto-resume ownership when the user manually pauses or resumes."""
        if self._in_cutscene_action:
            return
        if self._paused_by_cutscene:
            self._paused_by_cutscene = False
