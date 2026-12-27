"""Pure DSP/PipeWire filter-chain configuration and parsing helpers for EqualizerManager."""

import json
import math
import os
import re
from typing import Any

from py_modules.core.decky_shim import decky

PACTL_BIN = "/usr/bin/pactl"
PW_DUMP_BIN = "/usr/bin/pw-dump"
PW_CLI_BIN = "/usr/bin/pw-cli"
PIPEWIRE_BIN = "/usr/bin/pipewire"
_SINK_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")

EQ_BAND_FREQS: tuple[float, ...] = (
    31.0,
    62.0,
    125.0,
    250.0,
    500.0,
    1000.0,
    2000.0,
    4000.0,
    8000.0,
    16000.0,
)

EQ_SINK_NAME = "deckify_eq_sink"
EQ_OUTPUT_NODE_NAME = "effect_output.deckify_eq"
EQ_OUTPUT_MEDIA_NAME = "deckify_eq_out"

_SETTINGS_DIR = getattr(decky, "DECKY_PLUGIN_SETTINGS_DIR", None) or os.path.expanduser("~/.config/deckify")
EQ_CONF_PATH = os.path.join(_SETTINGS_DIR, "eq-filter-chain.conf")

EQ_PRESETS: dict[str, list[float]] = {
    "flat": [0.0] * 10,
    "bass": [5.0, 6.0, 4.5, 2.0, 0.0, 0.0, 0.5, 1.0, 1.5, 1.0],
    "vocal": [-2.0, -1.5, -1.0, 0.0, 1.5, 3.5, 4.5, 3.5, 1.5, 0.0],
    "gaming": [2.5, 2.0, 0.5, -2.5, -3.5, -3.0, -1.5, 1.0, 2.5, 2.0],
    "deck_speakers": [0.0, 1.5, 4.0, 2.5, -2.0, 0.0, 1.5, 3.0, 3.5, 2.0],
    "tv_soundbar": [2.5, 3.0, 2.0, 0.5, 0.0, 1.5, 2.5, 2.0, 1.0, 0.5],
    "late_night": [4.0, 3.5, 2.0, 0.0, -0.5, -1.0, -1.5, -1.0, 2.0, 3.0],
    "custom": [0.0] * 10,
}

PREAMP_MIN_DB = -12.0
PREAMP_MAX_DB = 6.0

_PW_CLI_THROTTLE_S = 0.075
_SAVE_DEBOUNCE_S = 0.5


def clamp_eq_bands(bands: Any) -> list[float]:
    """Normalize input to exactly 10 floats clamped to [-12.0, 12.0]."""
    raw = list(bands) if isinstance(bands, (list, tuple)) else []
    result: list[float] = []
    for idx in range(10):
        if idx < len(raw):
            item = raw[idx]
            if isinstance(item, bool):
                val = 0.0
            else:
                try:
                    val = float(item)
                    if not math.isfinite(val):  # NaN / Inf guard
                        val = 0.0
                except (TypeError, ValueError):
                    val = 0.0
        else:
            val = 0.0
        result.append(round(max(-12.0, min(12.0, val)), 2))
    return result


def clamp_preamp_db(val: Any) -> float:
    """Normalize preamp dB to a finite float clamped to [PREAMP_MIN_DB, PREAMP_MAX_DB]."""
    if isinstance(val, bool):
        return 0.0
    try:
        parsed = float(val)
    except (TypeError, ValueError):
        return 0.0
    if not math.isfinite(parsed):
        return 0.0
    return round(max(PREAMP_MIN_DB, min(PREAMP_MAX_DB, parsed)), 1)


def compute_preamp_db(bands: list[float]) -> float:
    """Compute automatic negative preamp headroom: -max(0.0, max(bands))."""
    if not bands:
        return 0.0
    max_gain = max(float(b) for b in bands)
    if max_gain <= 0.0:
        return 0.0
    return -max_gain


def resolve_effective_preamp_db(
    bands: list[float],
    preamp_mode: str = "auto",
    preamp_db: float | None = None,
) -> float:
    """Resolve effective preamp gain in dB for auto headroom or manual override."""
    if preamp_mode == "manual" and preamp_db is not None:
        return clamp_preamp_db(preamp_db)
    return compute_preamp_db(bands)


def is_clipping_warning(
    bands: list[float],
    preamp_mode: str = "auto",
    preamp_db: float | None = None,
) -> bool:
    """Return True when effective preamp + max band gain exceeds 0.0 dB (soft warning only)."""
    effective = resolve_effective_preamp_db(bands, preamp_mode=preamp_mode, preamp_db=preamp_db)
    max_gain = max((float(b) for b in bands), default=0.0)
    return (effective + max_gain) > 1e-9


def _compute_preamp_mult(
    bands: list[float],
    preamp_mode: str = "auto",
    preamp_db: float | None = None,
) -> float:
    effective_db = resolve_effective_preamp_db(bands, preamp_mode=preamp_mode, preamp_db=preamp_db)
    return round(10.0 ** (effective_db / 20.0), 6)


def _is_valid_sink_name(sink_name: str | None) -> bool:
    """Strict sink-name allowlist: no config injection via quotes/braces/newlines."""
    if not isinstance(sink_name, str):
        return False
    stripped = sink_name.strip()
    if stripped == "@DEFAULT_SINK@":
        return True
    return bool(_SINK_NAME_RE.fullmatch(stripped))


def generate_filter_chain_conf(
    bands: list[float],
    target_sink: str | None = None,
    preamp_mode: str = "auto",
    preamp_db: float | None = None,
) -> str:
    """Generate PipeWire libpipewire-module-filter-chain config for 10-band ISO EQ."""
    clamped = clamp_eq_bands(bands)
    mult = _compute_preamp_mult(clamped, preamp_mode=preamp_mode, preamp_db=preamp_db)

    node_lines = [
        f'                    {{ type = builtin name = eq_preamp label = linear     control = {{ "Mult" = {mult} "Add" = 0.0 }} }}'  # noqa: E501
    ]
    for idx, (freq, gain) in enumerate(zip(EQ_BAND_FREQS, clamped, strict=False)):
        if idx == 0:
            label = "bq_lowshelf "
            q_val = 0.707
        elif idx == 9:
            label = "bq_highshelf"
            q_val = 0.707
        else:
            label = "bq_peaking  "
            q_val = 1.414
        node_lines.append(
            f"                    {{ type = builtin name = eq_band_{idx} label = {label} "
            f'control = {{ "Freq" = {freq:<7} "Q" = {q_val} "Gain" = {gain} }} }}'
        )

    link_lines = ['                    { output = "eq_preamp:Out" input = "eq_band_0:In" }']
    for idx in range(9):
        link_lines.append(f'                    {{ output = "eq_band_{idx}:Out" input = "eq_band_{idx + 1}:In" }}')

    target_line = ""
    if _is_valid_sink_name(target_sink):
        target_line = f'\n                target.object = "{target_sink.strip()}"'

    nodes_block = "\n".join(node_lines)
    links_block = "\n".join(link_lines)

    return (
        "context.properties = {\n"
        "    log.level = 0\n"
        "}\n\n"
        "context.spa-libs = {\n"
        "    audio.convert.* = audioconvert/libspa-audioconvert\n"
        "    support.*       = support/libspa-support\n"
        "}\n\n"
        "context.modules = [\n"
        "    { name = libpipewire-module-protocol-native }\n"
        "    { name = libpipewire-module-client-node }\n"
        "    { name = libpipewire-module-adapter }\n"
        "    {\n"
        "        name = libpipewire-module-filter-chain\n"
        "        args = {\n"
        '            node.description = "Deckify Equalizer"\n'
        '            media.name       = "Deckify Equalizer"\n'
        "            filter.graph = {\n"
        "                nodes = [\n"
        f"{nodes_block}\n"
        "                ]\n"
        "                links = [\n"
        f"{links_block}\n"
        "                ]\n"
        "            }\n"
        "            audio.channels = 2\n"
        "            audio.position = [ FL FR ]\n"
        "            capture.props = {\n"
        f'                node.name          = "{EQ_SINK_NAME}"\n'
        '                media.class        = "Audio/Sink"\n'
        "                priority.session   = 0\n"
        "                priority.driver    = 0\n"
        "                node.pause-on-idle = true\n"
        "            }\n"
        "            playback.props = {\n"
        f'                node.name    = "{EQ_OUTPUT_NODE_NAME}"\n'
        f'                media.name   = "{EQ_OUTPUT_MEDIA_NAME}"\n'
        f"                node.passive = true{target_line}\n"
        "            }\n"
        "        }\n"
        "    }\n"
        "]\n"
    )


def parse_eq_node_id(pw_dump_stdout: str, target_name: str = EQ_SINK_NAME) -> int | None:
    """Extract positive integer PipeWire node ID for target_name from pw-dump JSON."""
    if not pw_dump_stdout:
        return None
    try:
        objects = json.loads(pw_dump_stdout)
    except (ValueError, TypeError):
        return None
    if not isinstance(objects, list):
        return None
    for obj in objects:
        if not isinstance(obj, dict):
            continue
        if obj.get("type") != "PipeWire:Interface:Node":
            continue
        props = obj.get("info", {}).get("props", {})
        if isinstance(props, dict) and props.get("node.name") == target_name:
            node_id = obj.get("id")
            if isinstance(node_id, int) and not isinstance(node_id, bool) and node_id > 0:
                return node_id
    return None


def build_pw_cli_params(
    bands: list[float],
    preamp_mode: str = "auto",
    preamp_db: float | None = None,
) -> str:
    """Format pw-cli set-param Props payload with eq_preamp:Mult and eq_band_0..9:Gain."""
    clamped = clamp_eq_bands(bands)
    mult = _compute_preamp_mult(clamped, preamp_mode=preamp_mode, preamp_db=preamp_db)
    tokens = [f'"eq_preamp:Mult" {mult}']
    for idx, gain in enumerate(clamped):
        tokens.append(f'"eq_band_{idx}:Gain" {round(float(gain), 2)}')
    return "{ params = [ " + " ".join(tokens) + " ] }"
