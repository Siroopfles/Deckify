"""Active game cutscene audio-peak detector using pure-stdlib PCM math and parec.

Implements DSP-04:
- Strict exclusion of Steam UI / Deckify / Spotify / PipeWire EQ / parec sink inputs.
- RMS dBFS computation over 16-bit LE mono PCM chunks (stdlib struct + math only).
- Threshold + hold/resume hysteresis state machine to reject brief explosions or chimes.
"""

from __future__ import annotations

import asyncio
import math
import re
import shutil
import struct
import subprocess
import time
from typing import Any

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
        except ValueError:
            continue
        if sink_input_id <= 0:
            continue

        start = match.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(pactl_stdout)
        block = pactl_stdout[start:end]

        pid_match = _PID_PROP_RE.search(block)
        if pid_match:
            try:
                pid = int(pid_match.group(1))
            except ValueError:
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
