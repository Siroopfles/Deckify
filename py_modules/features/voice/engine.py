"""Offline STT engine detection, PipeWire mic enumeration, and whisper-cli adapter."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import re
import shutil
from collections.abc import Awaitable, Callable
from typing import Any

from py_modules.core.decky_shim import decky

logger = logging.getLogger(__name__)

ALLOWED_LANGUAGES: tuple[str, ...] = (
    "auto",
    "en",
    "nl",
    "de",
    "fr",
    "es",
    "pt",
    "ja",
    "ko",
    "zh",
)

FALLBACK_BINARIES: tuple[tuple[str, str], ...] = (
    ("vosk", "vosk-transcriber"),
    ("sherpa_onnx", "sherpa-onnx-offline"),
)

_ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
_TIMESTAMP_RE = re.compile(
    r"\[\s*\d{2}:\d{2}:\d{2}(?:[.,]\d{1,3})?\s*-->\s*\d{2}:\d{2}:\d{2}(?:[.,]\d{1,3})?\s*\]"
)
_BRACKET_ANNOTATION_RE = re.compile(r"\[[^\]]*\]|\([^)]*\)")
_WHITESPACE_RE = re.compile(r"\s+")
_CONTROL_OR_WS_RE = re.compile(r"[\s\x00-\x1f\x7f]")

_TERM_TIMEOUT_SEC = 0.05
_KILL_TIMEOUT_SEC = 0.04
_PACTL_TIMEOUT_SEC = 3.0

SubprocessRunner = Callable[..., Awaitable[tuple[int, bytes, bytes]]]


def build_sanitized_env(base_env: dict[str, str] | None = None) -> dict[str, str]:
    """Return a subprocess environment copy with ``LD_LIBRARY_PATH`` removed."""
    env = dict(os.environ if base_env is None else base_env)
    env.pop("LD_LIBRARY_PATH", None)
    return env


def validate_binary_path(path: str) -> str | None:
    """Validate a custom STT binary path and return its resolved absolute path or ``None``."""
    if not isinstance(path, str):
        return None
    cleaned = path.strip()
    if not cleaned or "\x00" in cleaned or cleaned.startswith("-"):
        return None
    if any(ch in cleaned for ch in (";", "|", "&", "\n", "\r")):
        return None
    expanded = os.path.expanduser(cleaned)
    if not os.path.isfile(expanded):
        return None
    if not os.access(expanded, os.X_OK):
        return None
    return os.path.realpath(expanded)


def validate_mic_source(source: str) -> str:
    """Validate a PipeWire/PulseAudio source name.

    Returns ``""`` when empty (meaning PipeWire default source).
    Raises ``ValueError`` for leading ``-``, null bytes, whitespace/control chars,
    or ``.monitor`` sink monitors.
    """
    if not isinstance(source, str):
        raise ValueError("Invalid microphone source type")
    cleaned = source.strip()
    if not cleaned:
        return ""
    if cleaned.startswith("-"):
        raise ValueError("Microphone source must not start with '-'")
    if _CONTROL_OR_WS_RE.search(cleaned):
        raise ValueError("Microphone source contains invalid whitespace or control characters")
    if cleaned.endswith(".monitor"):
        raise ValueError("Monitor sources are not valid microphone inputs")
    return cleaned


def resolve_stt_engine(custom_binary_path: str = "") -> dict[str, Any]:
    """Resolve the offline STT engine binary in D-01/D-03 priority order.

    Order:
    1. ``whisper-cli`` on ``PATH``
    2. Validated ``custom_binary_path``
    3. Optional fallback binaries on ``PATH`` (``vosk-transcriber``, ``sherpa-onnx-offline``)
    """
    whisper_path = shutil.which("whisper-cli")
    if whisper_path:
        return {
            "available": True,
            "engine": "whisper",
            "binary_path": whisper_path,
            "source": "path",
        }

    validated_custom = validate_binary_path(custom_binary_path)
    if validated_custom:
        return {
            "available": True,
            "engine": "whisper",
            "binary_path": validated_custom,
            "source": "custom",
        }

    for engine_name, binary_name in FALLBACK_BINARIES:
        fallback_path = shutil.which(binary_name)
        if fallback_path:
            return {
                "available": True,
                "engine": engine_name,
                "binary_path": fallback_path,
                "source": "fallback",
            }

    return {
        "available": False,
        "engine": None,
        "binary_path": None,
        "source": None,
    }


def parse_pactl_sources_short(output: str, default_source: str = "") -> list[dict[str, Any]]:
    """Parse ``pactl list sources short`` output, excluding ``.monitor`` sources."""
    default_clean = (default_source or "").strip()
    sources: list[dict[str, Any]] = []
    for raw_line in (output or "").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        parts = line.split("\t")
        if len(parts) < 2:
            parts = line.split()
        if len(parts) < 2:
            continue
        index_str = parts[0].strip()
        name = parts[1].strip()
        if not name or name.endswith(".monitor"):
            continue
        driver = parts[2].strip() if len(parts) > 2 else ""
        sample_spec = parts[3].strip() if len(parts) > 3 else ""
        state = parts[4].strip() if len(parts) > 4 else ""
        sources.append(
            {
                "index": index_str,
                "name": name,
                "driver": driver,
                "sample_spec": sample_spec,
                "state": state,
                "is_default": bool(default_clean and name == default_clean),
            }
        )
    return sources


async def _terminate_async_proc(proc: Any) -> None:
    """Terminate an asyncio subprocess deterministically within <100ms (SIGTERM 50ms -> SIGKILL 40ms)."""
    if proc is None or getattr(proc, "returncode", None) is not None:
        return
    with contextlib.suppress(ProcessLookupError, OSError):
        proc.terminate()
    try:
        await asyncio.wait_for(proc.wait(), timeout=_TERM_TIMEOUT_SEC)
        return
    except (TimeoutError, asyncio.TimeoutError):
        pass
    except (ProcessLookupError, OSError):
        return
    with contextlib.suppress(ProcessLookupError, OSError):
        proc.kill()
    with contextlib.suppress(TimeoutError, asyncio.TimeoutError, ProcessLookupError, OSError):
        await asyncio.wait_for(proc.wait(), timeout=_KILL_TIMEOUT_SEC)


async def _default_exec_capture(cmd: list[str], timeout_sec: float) -> tuple[int, bytes, bytes]:
    """Run ``cmd`` via ``create_subprocess_exec`` with ``LD_LIBRARY_PATH`` stripped."""
    env = build_sanitized_env()
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=env,
    )
    try:
        stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout_sec)
        return int(proc.returncode or 0), stdout or b"", stderr or b""
    except (TimeoutError, asyncio.TimeoutError, asyncio.CancelledError):
        await _terminate_async_proc(proc)
        raise


async def list_mic_sources(runner: SubprocessRunner | None = None) -> list[dict[str, Any]]:
    """Enumerate available PipeWire microphone sources (excluding ``.monitor`` sinks)."""
    exec_fn = runner or _default_exec_capture
    try:
        rc, stdout, _ = await exec_fn(["pactl", "list", "sources", "short"], _PACTL_TIMEOUT_SEC)
    except (FileNotFoundError, OSError, TimeoutError, asyncio.TimeoutError):
        return []
    except Exception:
        return []
    if rc != 0:
        return []

    default_source = ""
    try:
        def_rc, def_stdout, _ = await exec_fn(["pactl", "get-default-source"], _PACTL_TIMEOUT_SEC)
        if def_rc == 0 and def_stdout:
            default_source = def_stdout.decode("utf-8", errors="replace").strip()
    except Exception:
        default_source = ""

    return parse_pactl_sources_short(
        (stdout or b"").decode("utf-8", errors="replace"),
        default_source=default_source,
    )


def _validate_cmd_arg_path(value: str, label: str) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{label} must be a string")
    cleaned = value.strip()
    if not cleaned or "\x00" in cleaned:
        raise ValueError(f"{label} must be non-empty and free of null bytes")
    if cleaned.startswith("-"):
        raise ValueError(f"{label} must not start with '-'")
    return cleaned


def build_whisper_cmd(
    binary_path: str,
    model_path: str,
    wav_path: str,
    language: str = "auto",
    threads: int = 4,
) -> list[str]:
    """Build a safe ``whisper-cli`` exec argument list."""
    bin_arg = _validate_cmd_arg_path(binary_path, "binary_path")
    model_arg = _validate_cmd_arg_path(model_path, "model_path")
    wav_arg = _validate_cmd_arg_path(wav_path, "wav_path")

    lang_norm = (language or "auto").strip().lower()
    if lang_norm not in ALLOWED_LANGUAGES:
        lang_norm = "auto"

    try:
        thread_count = int(threads)
    except (TypeError, ValueError):
        thread_count = 4
    thread_count = max(1, min(8, thread_count))

    return [
        bin_arg,
        "-m",
        model_arg,
        "-f",
        wav_arg,
        "-l",
        lang_norm,
        "-nt",
        "-np",
        "-t",
        str(thread_count),
    ]


def sanitize_transcript(raw_output: str) -> str:
    """Strip ANSI escapes, timestamps, and bracketed/parenthesized hallucinations."""
    if not raw_output:
        return ""
    cleaned = _ANSI_RE.sub("", raw_output)
    cleaned = _TIMESTAMP_RE.sub(" ", cleaned)
    cleaned = _BRACKET_ANNOTATION_RE.sub(" ", cleaned)
    cleaned = _WHITESPACE_RE.sub(" ", cleaned).strip()
    return cleaned


async def transcribe_wav(
    binary_path: str,
    model_path: str,
    wav_path: str,
    language: str = "auto",
    timeout_sec: float = 20.0,
    threads: int = 4,
) -> dict[str, Any]:
    """Run ``whisper-cli`` on a WAV file and return sanitized transcript text.

    Never logs raw stdout or transcript content for privacy (D-13).
    """
    try:
        cmd = build_whisper_cmd(
            binary_path=binary_path,
            model_path=model_path,
            wav_path=wav_path,
            language=language,
            threads=threads,
        )
    except ValueError as exc:
        return {"ok": False, "text": "", "error": str(exc)}

    env = build_sanitized_env()
    proc: Any = None
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=env,
        )
        stdout, _stderr = await asyncio.wait_for(proc.communicate(), timeout=timeout_sec)
    except (TimeoutError, asyncio.TimeoutError):
        await _terminate_async_proc(proc)
        decky.logger.warning("voice_search transcribe_wav timed out after %.1fs", timeout_sec)
        return {"ok": False, "text": "", "error": "transcription_timeout"}
    except asyncio.CancelledError:
        await _terminate_async_proc(proc)
        raise
    except FileNotFoundError:
        return {"ok": False, "text": "", "error": "binary_not_found"}
    except OSError as exc:
        decky.logger.warning("voice_search transcribe_wav os_error: %s", type(exc).__name__)
        return {"ok": False, "text": "", "error": "subprocess_error"}

    if int(proc.returncode or 0) != 0:
        decky.logger.warning("voice_search transcribe_wav failed with exit=%s", proc.returncode)
        return {"ok": False, "text": "", "error": f"exit_{proc.returncode}"}

    text = sanitize_transcript((stdout or b"").decode("utf-8", errors="replace"))
    return {"ok": True, "text": text, "error": None}
