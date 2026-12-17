"""PipeWire ``parec`` microphone recorder with silence auto-stop and 0o600 temp WAV cleanup."""

from __future__ import annotations

import asyncio
import contextlib
import inspect
import os
import tempfile
import wave
from collections.abc import Iterator
from typing import Any

from py_modules.core.process import _build_deck_command
from py_modules.features.cutscene import compute_pcm_dbfs
from py_modules.features.voice.engine import validate_mic_source

PAREC_BIN = "/usr/bin/parec"
_DECK_UID = 1000

SAMPLE_RATE = 16000
CHANNELS = 1
SAMPLE_WIDTH = 2
CHUNK_BYTES = 3200  # 100ms of 16 kHz mono s16le PCM
SILENCE_THRESHOLD_DBFS = -45.0
SILENCE_STOP_SEC = 1.5
HARD_TIMEOUT_SEC = 8.0

_TERM_TIMEOUT_SEC = 0.05
_KILL_TIMEOUT_SEC = 0.04


def _chown_to_deck(path: str) -> None:
    """Hand ``path`` to deck (UID 1000) when root so UID-1000 tools can use it."""
    if hasattr(os, "geteuid") and os.geteuid() == 0 and hasattr(os, "chown"):
        with contextlib.suppress(OSError):
            os.chown(path, _DECK_UID, _DECK_UID)


def write_temp_wav_0600(pcm_bytes: bytes) -> str:
    """Write PCM to a ``0o600`` WAV inside a private ``0o700`` dir (D-03).

    The directory is deck-owned when root so the UID-1000 whisper-cli can
    read the recording; ``safe_unlink`` removes file and directory.
    """
    wav_dir = tempfile.mkdtemp(prefix="deckify-voice-")
    try:
        os.chmod(wav_dir, 0o700)
        _chown_to_deck(wav_dir)
        wav_path = os.path.join(wav_dir, "recording.wav")
        fd = os.open(wav_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "wb") as raw_fh:
                fd = -1  # ownership transferred to raw_fh
                with wave.open(raw_fh, "wb") as wf:
                    wf.setnchannels(CHANNELS)
                    wf.setsampwidth(SAMPLE_WIDTH)
                    wf.setframerate(SAMPLE_RATE)
                    wf.writeframes(pcm_bytes or b"")
        except Exception:
            if fd >= 0:
                with contextlib.suppress(OSError):
                    os.close(fd)
            raise
        _chown_to_deck(wav_path)
        return wav_path
    except Exception:
        with contextlib.suppress(OSError):
            os.rmdir(wav_dir)
        raise


def safe_unlink(path: str | None) -> None:
    """Unlink ``path`` and its private voice temp dir, suppressing misses."""
    if not path:
        return
    with contextlib.suppress(FileNotFoundError, OSError):
        os.unlink(path)
    parent = os.path.dirname(os.path.abspath(path))
    if os.path.basename(parent).startswith("deckify-voice-"):
        with contextlib.suppress(OSError):
            os.rmdir(parent)


@contextlib.contextmanager
def temp_voice_wav(pcm_bytes: bytes) -> Iterator[str]:
    """Yield a private temp WAV path and delete it (and its dir) on exit."""
    wav_path = write_temp_wav_0600(pcm_bytes)
    try:
        yield wav_path
    finally:
        safe_unlink(wav_path)


def build_parec_cmd(mic_source: str = "") -> list[str]:
    """Build a safe ``parec`` exec argument list, validating ``mic_source``."""
    validated = validate_mic_source(mic_source)
    cmd = [
        PAREC_BIN,
        "--format=s16le",
        f"--rate={SAMPLE_RATE}",
        f"--channels={CHANNELS}",
        "--latency-msec=100",
    ]
    if validated:
        cmd.extend(["--device", validated])
    return cmd


class VoiceRecorder:
    """Captures 16 kHz mono s16le PCM from PipeWire via ``parec`` with deterministic teardown."""

    def __init__(self, proc_factory: Any = None) -> None:
        self._proc_factory = proc_factory
        self._stop_requested: bool = False
        self._stop_event: asyncio.Event | None = None

    def request_stop(self) -> None:
        """Signal an in-progress capture to stop cleanly (tap-to-toggle)."""
        self._stop_requested = True
        if self._stop_event is not None:
            self._stop_event.set()

    async def _terminate_proc(self, proc: Any) -> None:
        """Terminate ``parec`` deterministically within <100ms (SIGTERM 50ms -> SIGKILL 40ms)."""
        if proc is None or getattr(proc, "returncode", None) is not None:
            return
        with contextlib.suppress(ProcessLookupError, OSError):
            proc.terminate()
        try:
            await asyncio.wait_for(proc.wait(), timeout=_TERM_TIMEOUT_SEC)
            return
        except TimeoutError:
            pass
        except (ProcessLookupError, OSError):
            return
        with contextlib.suppress(ProcessLookupError, OSError):
            proc.kill()
        with contextlib.suppress(TimeoutError, asyncio.TimeoutError, ProcessLookupError, OSError):
            await asyncio.wait_for(proc.wait(), timeout=_KILL_TIMEOUT_SEC)

    async def _emit_level(self, on_level: Any, dbfs: float) -> None:
        if not callable(on_level):
            return
        level = max(0.0, min(1.0, (dbfs + 60.0) / 60.0))
        with contextlib.suppress(Exception):
            result = on_level(level)
            if inspect.isawaitable(result):
                await result

    async def record(
        self,
        mic_source: str = "",
        on_level: Any = None,
        silence_sec: float = SILENCE_STOP_SEC,
        max_sec: float = HARD_TIMEOUT_SEC,
    ) -> dict[str, Any]:
        """Record microphone audio until manual stop, trailing silence, or hard timeout."""
        try:
            cmd = build_parec_cmd(mic_source)
        except ValueError as exc:
            return {
                "ok": False,
                "pcm": b"",
                "speech_detected": False,
                "stop_reason": "error",
                "duration_ms": 0,
                "error": str(exc),
            }

        self._stop_requested = False
        stop_event = asyncio.Event()
        self._stop_event = stop_event

        try:
            deck_cmd, env = _build_deck_command(cmd)
        except (RuntimeError, ValueError):
            return {
                "ok": False,
                "pcm": b"",
                "speech_detected": False,
                "stop_reason": "error",
                "duration_ms": 0,
                "error": "privilege_drop_unavailable",
            }
        cmd = deck_cmd
        factory = self._proc_factory or asyncio.create_subprocess_exec
        proc: Any = None
        loop = asyncio.get_running_loop()
        start_mono = loop.time()
        pcm_buf = bytearray()
        speech_detected = False
        silence_since: float | None = None
        stop_reason = "timeout"
        max_duration = max(0.05, float(max_sec))
        max_bytes = int(max_duration * SAMPLE_RATE * CHANNELS * SAMPLE_WIDTH)

        try:
            proc = await factory(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
                env=env,
            )
        except FileNotFoundError:
            self._stop_event = None
            return {
                "ok": False,
                "pcm": b"",
                "speech_detected": False,
                "stop_reason": "error",
                "duration_ms": 0,
                "error": "parec_not_found",
            }
        except OSError as exc:
            self._stop_event = None
            return {
                "ok": False,
                "pcm": b"",
                "speech_detected": False,
                "stop_reason": "error",
                "duration_ms": 0,
                "error": f"parec_spawn_error:{type(exc).__name__}",
            }

        try:
            stdout = getattr(proc, "stdout", None)
            if stdout is None:
                return {
                    "ok": False,
                    "pcm": b"",
                    "speech_detected": False,
                    "stop_reason": "error",
                    "duration_ms": 0,
                    "error": "parec_no_stdout",
                }

            while True:
                if self._stop_requested:
                    stop_reason = "manual"
                    break

                now = loop.time()
                elapsed = now - start_mono
                if elapsed >= max_duration:
                    stop_reason = "timeout"
                    break

                remaining = max(0.005, max_duration - elapsed)
                # Short-lived local race tasks awaited and cancelled within this function scope.
                read_task = asyncio.create_task(stdout.read(CHUNK_BYTES))
                stop_task = asyncio.create_task(stop_event.wait())
                try:
                    done, pending = await asyncio.wait(
                        {read_task, stop_task},
                        timeout=remaining,
                        return_when=asyncio.FIRST_COMPLETED,
                    )
                    for task in pending:
                        task.cancel()
                    if pending:
                        await asyncio.gather(*pending, return_exceptions=True)

                    if stop_task in done or self._stop_requested:
                        stop_reason = "manual"
                        break
                    if not done:
                        stop_reason = "timeout"
                        break
                    chunk = read_task.result()
                except asyncio.CancelledError:
                    read_task.cancel()
                    stop_task.cancel()
                    await asyncio.gather(read_task, stop_task, return_exceptions=True)
                    raise

                if not chunk:
                    stop_reason = "manual" if self._stop_requested else "silence" if speech_detected else "error"
                    break

                remaining_bytes = max_bytes - len(pcm_buf)
                if remaining_bytes <= 0:
                    stop_reason = "timeout"
                    break
                if len(chunk) > remaining_bytes:
                    chunk = chunk[:remaining_bytes]
                pcm_buf.extend(chunk)

                dbfs = compute_pcm_dbfs(chunk)
                await self._emit_level(on_level, dbfs)

                now = loop.time()
                if dbfs > SILENCE_THRESHOLD_DBFS:
                    speech_detected = True
                    silence_since = None
                elif speech_detected:
                    if silence_since is None:
                        silence_since = now
                    elif (now - silence_since) >= silence_sec:
                        stop_reason = "silence"
                        break

                if len(pcm_buf) >= max_bytes:
                    stop_reason = "timeout"
                    break
        finally:
            self._stop_event = None
            await self._terminate_proc(proc)

        duration_ms = int(max(0.0, (loop.time() - start_mono) * 1000.0))
        return {
            "ok": True,
            "pcm": bytes(pcm_buf),
            "speech_detected": speech_detected,
            "stop_reason": stop_reason,
            "duration_ms": duration_ms,
            "error": None,
        }
