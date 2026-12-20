"""Real-time 16-band PipeWire audio spectrum analyzer using pure-Python radix-2 FFT."""

from __future__ import annotations

import asyncio
import math
import shutil
import struct
import time

from py_modules.core.config import _build_deck_command
from py_modules.core.decky_shim import decky
from py_modules.core.supervisor import spawn_supervised
from py_modules.domains.audio.engine import resolve_spotify_sink_input_ids

FFT_SIZE = 1024
SAMPLE_RATE = 24000
NUM_BANDS = 16
FRAME_INTERVAL_S = 1.0 / 15.0

# Precompute Hann window and bit-reversal table once at module import
_HANN_WINDOW: list[float] = [
    0.5 * (1.0 - math.cos(2.0 * math.pi * i / (FFT_SIZE - 1)))
    for i in range(FFT_SIZE)
]

_BIT_REV: list[int] = [0] * FFT_SIZE
for _i in range(FFT_SIZE):
    _r, _x = 0, _i
    for _ in range(10):  # log2(1024) == 10
        _r = (_r << 1) | (_x & 1)
        _x >>= 1
    _BIT_REV[_i] = _r

# Precompute 16 logarithmic band bin ranges from 40 Hz to 11000 Hz
_MIN_HZ, _MAX_HZ = 40.0, 11000.0
_HZ_PER_BIN = SAMPLE_RATE / FFT_SIZE
BAND_BIN_RANGES: list[tuple[int, int]] = []
for _b in range(NUM_BANDS):
    _f0 = _MIN_HZ * ((_MAX_HZ / _MIN_HZ) ** (_b / NUM_BANDS))
    _f1 = _MIN_HZ * ((_MAX_HZ / _MIN_HZ) ** ((_b + 1) / NUM_BANDS))
    _b0 = max(1, int(_f0 / _HZ_PER_BIN))
    _b1 = min(FFT_SIZE // 2 - 1, max(_b0 + 1, int(math.ceil(_f1 / _HZ_PER_BIN))))
    BAND_BIN_RANGES.append((_b0, _b1))


def compute_16_bands(pcm_bytes: bytes) -> list[float]:
    """Convert 1024 s16le mono samples (2048 bytes) into 16 normalized [0.0, 1.0] spectrum bands."""
    if not pcm_bytes or len(pcm_bytes) < FFT_SIZE * 2:
        return [0.0] * NUM_BANDS

    samples = struct.unpack_from(f"<{FFT_SIZE}h", pcm_bytes)
    re = [0.0] * FFT_SIZE
    im = [0.0] * FFT_SIZE
    inv_scale = 1.0 / 32768.0
    for i in range(FFT_SIZE):
        j = _BIT_REV[i]
        re[i] = samples[j] * inv_scale * _HANN_WINDOW[j]

    size = 2
    while size <= FFT_SIZE:
        half = size >> 1
        step = -2.0 * math.pi / size
        w_re_step = math.cos(step)
        w_im_step = math.sin(step)
        for start in range(0, FFT_SIZE, size):
            w_re, w_im = 1.0, 0.0
            for k in range(half):
                idx1 = start + k
                idx2 = idx1 + half
                t_re = w_re * re[idx2] - w_im * im[idx2]
                t_im = w_re * im[idx2] + w_im * re[idx2]
                re[idx2] = re[idx1] - t_re
                im[idx2] = im[idx1] - t_im
                re[idx1] += t_re
                im[idx1] += t_im
                w_re, w_im = (
                    w_re * w_re_step - w_im * w_im_step,
                    w_re * w_im_step + w_im * w_re_step,
                )
        size <<= 1

    bands: list[float] = []
    for b0, b1 in BAND_BIN_RANGES:
        peak = 0.0
        for k in range(b0, b1):
            mag = math.hypot(re[k], im[k]) / (FFT_SIZE * 0.5)
            if mag > peak:
                peak = mag
        db = 20.0 * math.log10(max(peak, 1e-4))
        norm = max(0.0, min(1.0, (db + 54.0) / 48.0))
        bands.append(round(norm, 3))
    return bands


async def _get_pactl_sink_inputs_stdout() -> str:
    """Run `pactl list sink-inputs` with LD_LIBRARY_PATH stripped."""
    try:
        cmd, env = _build_deck_command(["pactl", "list", "sink-inputs"])
        env.pop("LD_LIBRARY_PATH", None)
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            env=env,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        stdout_bytes, _ = await asyncio.wait_for(proc.communicate(), timeout=3.0)
        if proc.returncode != 0 or not stdout_bytes:
            return ""
        return stdout_bytes.decode("utf-8", errors="replace")
    except Exception:
        return ""


class SpectrumAnalyzer:
    """Lifecycle-gated PipeWire 16-band spectrum analyzer for TvSplitView."""

    def __init__(self, plugin) -> None:
        self._plugin = plugin
        self._tv_open: bool = False
        self._proc: asyncio.subprocess.Process | None = None
        self._task: asyncio.Task | None = None
        self._last_bands: list[float] = [0.0] * NUM_BANDS
        self._active: bool = False
        self._last_emit_ts: float = 0.0
        self._state_lock = asyncio.Lock()

    def _emit(self, bands: list[float], active: bool, reason: str) -> None:
        payload = {
            "bands": list(bands),
            "active": bool(active),
            "reason": reason,
        }
        res = None
        try:
            res = decky.emit("spectrum_bands", payload)
            if asyncio.iscoroutine(res):
                task = spawn_supervised(self, "spectrum_emit", lambda _c=res: _c)
                if task is not None:
                    task.add_done_callback(self._on_emit_done)
        except Exception:
            if asyncio.iscoroutine(res):
                res.close()

    @staticmethod
    def _on_emit_done(task: asyncio.Task) -> None:
        if task.cancelled():
            return
        try:
            exc = task.exception()
            if exc is not None:
                decky.logger.debug(f"spectrum_bands emit failed: {exc}")
        except Exception as _exc:
            decky.logger.debug(f'[spectrum:152] suppressed error: {_exc}')

    def _collect_spotify_pids(self) -> set[str]:
        pids: set[str] = set()
        for attr in ("_process", "_spotify_client_process"):
            proc = getattr(self._plugin, attr, None)
            if proc is not None and hasattr(proc, "pid") and proc.pid:
                pids.add(str(proc.pid))
        return pids

    async def set_tv_open(self, open_flag: bool) -> None:
        async with self._state_lock:
            self._tv_open = bool(open_flag)
            await self._evaluate_state_locked()

    async def evaluate_state(self) -> None:
        """Start or stop capture strictly based on TV open, visualizer setting, Eco-Mode, and play state."""
        async with self._state_lock:
            await self._evaluate_state_locked()

    async def _evaluate_state_locked(self) -> None:
        if not self._tv_open:
            await self._stop_locked(reason="closed")
            return

        settings = getattr(self._plugin, "_settings", {}) or {}
        if not bool(settings.get("tv_visualizer_enabled", True)):
            await self._stop_locked(reason="closed")
            return

        gov = getattr(self._plugin, "_power_governor", None)
        if bool(getattr(gov, "_animations_suspended", False)):
            await self._stop_locked(reason="eco_mode")
            return

        if getattr(self._plugin, "_poll_play_state", "stopped") != "playing":
            await self._stop_locked(reason="paused")
            return

        if self._task is None or self._task.done():
            self._active = True
            self._task = spawn_supervised(self, "spectrum_capture", self._capture_loop)

    async def _terminate_proc(self) -> None:
        """Terminate parec deterministically within <100ms (SIGTERM 50ms + SIGKILL 40ms)."""
        proc = self._proc
        self._proc = None
        if proc is None or proc.returncode is not None:
            return
        try:
            proc.terminate()
            await asyncio.wait_for(proc.wait(), timeout=0.05)
        except (TimeoutError, ProcessLookupError):
            try:
                proc.kill()
                await asyncio.wait_for(proc.wait(), timeout=0.04)
            except Exception as _exc:
                decky.logger.debug(f'[spectrum:209] suppressed error: {_exc}')
        except Exception as _exc:
            decky.logger.debug(f'[spectrum:211] suppressed error: {_exc}')

    async def stop(self, reason: str = "closed") -> None:
        """Cancel capture loop, terminate parec in <100ms, and emit idle baseline."""
        async with self._state_lock:
            await self._stop_locked(reason=reason)

    async def _stop_locked(self, reason: str = "closed") -> None:
        self._active = False
        task = self._task
        self._task = None
        if task is not None and not task.done():
            task.cancel()
            try:
                await asyncio.wait_for(task, timeout=1.0)
            except (asyncio.CancelledError, TimeoutError):
                pass
            except Exception as _exc:
                decky.logger.debug(f'[spectrum:229] suppressed error: {_exc}')

        await self._terminate_proc()
        self._last_bands = [0.0] * NUM_BANDS
        self._emit([0.0] * NUM_BANDS, False, reason)

    async def _capture_loop(self) -> None:
        if shutil.which("parec") is None:
            self._active = False
            self._last_bands = [0.0] * NUM_BANDS
            self._emit([0.0] * NUM_BANDS, False, "parec_unavailable")
            return

        frame_bytes = FFT_SIZE * 2
        try:
            while self._active:
                stdout = await _get_pactl_sink_inputs_stdout()
                pids = self._collect_spotify_pids()
                using_eq_fallback = False
                ids = resolve_spotify_sink_input_ids(stdout, pids=pids, include_eq_output=False)
                if not ids:
                    using_eq_fallback = True
                    ids = resolve_spotify_sink_input_ids(stdout, pids=pids, include_eq_output=True)
                numeric_ids = [sid for sid in ids if isinstance(sid, str) and sid.isdigit()]

                if not numeric_ids:
                    self._last_bands = [0.0] * NUM_BANDS
                    self._emit([0.0] * NUM_BANDS, False, "remote_device")
                    await asyncio.sleep(1.0)
                    continue

                sink_input_id = numeric_ids[0]

                cmd, env = _build_deck_command([
                    "parec",
                    f"--monitor-stream={sink_input_id}",
                    f"--rate={SAMPLE_RATE}",
                    "--channels=1",
                    "--format=s16le",
                    "--latency-msec=40",
                ])
                env.pop("LD_LIBRARY_PATH", None)

                self._proc = await asyncio.create_subprocess_exec(
                    *cmd,
                    env=env,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )

                last_recheck_ts = time.monotonic()
                while self._active and self._proc is not None and self._proc.stdout is not None:
                    if using_eq_fallback and (time.monotonic() - last_recheck_ts) >= 1.5:
                        last_recheck_ts = time.monotonic()
                        recheck_stdout = await _get_pactl_sink_inputs_stdout()
                        direct_ids = resolve_spotify_sink_input_ids(
                            recheck_stdout, pids=self._collect_spotify_pids(), include_eq_output=False
                        )
                        if any(isinstance(sid, str) and sid.isdigit() for sid in direct_ids):
                            break
                    try:
                        pcm_bytes = await asyncio.wait_for(
                            self._proc.stdout.readexactly(frame_bytes),
                            timeout=0.15,
                        )
                    except TimeoutError:
                        if not self._active:
                            break
                        decayed = [round(b * 0.55, 3) for b in self._last_bands]
                        if decayed != self._last_bands:
                            self._last_bands = decayed
                            self._emit(decayed, True, "playing")
                        continue
                    except (asyncio.IncompleteReadError, EOFError):
                        break

                    now = time.monotonic()
                    if now - self._last_emit_ts < FRAME_INTERVAL_S * 0.85:
                        continue

                    raw_bands = await asyncio.to_thread(compute_16_bands, pcm_bytes)
                    smoothed = [
                        round(
                            (0.65 * r + 0.35 * prev) if r >= prev else (0.45 * r + 0.55 * prev),
                            3,
                        )
                        for r, prev in zip(raw_bands, self._last_bands, strict=False)
                    ]
                    self._last_bands = smoothed
                    self._last_emit_ts = now
                    self._emit(smoothed, True, "playing")

                await self._terminate_proc()
                if self._active:
                    await asyncio.sleep(0.25)
        except asyncio.CancelledError:
            await self._terminate_proc()
            raise
        except Exception as err:
            decky.logger.debug("SpectrumAnalyzer capture loop error: %s", err)
            await self._terminate_proc()
            if self._active:
                self._active = False
                self._last_bands = [0.0] * NUM_BANDS
                self._emit([0.0] * NUM_BANDS, False, "remote_device")
