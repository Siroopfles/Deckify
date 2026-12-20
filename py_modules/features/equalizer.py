"""Real-time PipeWire filter-chain 10-band biquad equalizer for Deckify."""

import asyncio
import contextlib
import json
import math
import os
import re
import signal
import subprocess
from typing import Any

from py_modules.core.atomic_io import atomic_write_bytes
from py_modules.core.config import (
    EQ_PID_FILE,
    _build_deck_command,
    _exec,
    _save_settings,
)
from py_modules.core.decky_shim import decky
from py_modules.core.supervisor import spawn_supervised
from py_modules.domains.audio.engine import _set_pactl_sink_input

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


class EqualizerManager:
    """Manages an isolated pipewire -c filter-chain child process for Deckify EQ."""

    def __init__(self, plugin: Any, conf_path: str | None = None, pid_path: str | None = None):
        self.plugin = plugin
        self.conf_path = conf_path or EQ_CONF_PATH
        self.pid_path = pid_path or (os.path.join(os.path.dirname(conf_path), "eq.pid") if conf_path else EQ_PID_FILE)
        self._process: subprocess.Popen | None = None
        self._node_id: int | None = None
        self._target_hardware_sink: str | None = None
        self._config_target_sink: str | None = None
        self._active_bands: list[float] | None = None
        self._throttle_task: asyncio.Task | None = None
        self._save_task: asyncio.Task | None = None
        self._pending_bands: list[float] | None = None
        self._ephemeral_preset: str | None = None
        self._ephemeral_bands: list[float] | None = None
        self._ephemeral_app_id: int | None = None
        self._ephemeral_app_name: str = ""
        self._bt_profile_preset: str | None = None
        self._bt_profile_bands: list[float] | None = None
        self._bt_profile_preamp_mode: str | None = None
        self._bt_profile_preamp_db: float | None = None
        self._preview_active: bool = False
        self._eq_seq: int = 0
        self._lock = asyncio.Lock()

    @property
    def has_ephemeral_override(self) -> bool:
        return isinstance(self._ephemeral_preset, str) and self._ephemeral_preset in EQ_PRESETS

    def get_effective_preamp(self) -> tuple[str, float | None]:
        """Resolve active preamp mode and dB (BT profile overrides global setting)."""
        if self._bt_profile_preamp_mode is not None:
            mode = self._bt_profile_preamp_mode if self._bt_profile_preamp_mode in ("auto", "manual") else "auto"
            db = clamp_preamp_db(self._bt_profile_preamp_db) if self._bt_profile_preamp_db is not None else 0.0
            return mode, db
        settings = getattr(self.plugin, "_settings", None) or {}
        raw_mode = settings.get("eq_preamp_mode", "auto")
        mode = raw_mode if raw_mode in ("auto", "manual") else "auto"
        db = clamp_preamp_db(settings.get("eq_preamp_db", 0.0))
        return mode, db

    async def set_bt_profile_override(
        self,
        preset: str | None,
        bands: list[float] | None,
        preamp_mode: str | None = None,
        preamp_db: float | None = None,
    ) -> bool:
        """Store BT profile EQ/preamp baseline; apply immediately unless a game override is active."""
        norm_preset: str | None = preset if isinstance(preset, str) and preset in EQ_PRESETS else None
        norm_bands: list[float] | None = clamp_eq_bands(bands) if bands is not None else None
        if norm_preset is None and norm_bands is not None:
            norm_preset = "custom"
        norm_mode: str | None = preamp_mode if preamp_mode in ("auto", "manual") else None
        norm_db: float | None = clamp_preamp_db(preamp_db) if preamp_db is not None else None

        self._bt_profile_preset = norm_preset
        self._bt_profile_bands = norm_bands
        self._bt_profile_preamp_mode = norm_mode
        self._bt_profile_preamp_db = norm_db

        if self.has_ephemeral_override:
            return False

        if norm_preset is not None:
            res = await self.apply_preset(norm_preset, custom_bands=norm_bands)
            return bool(res.get("ok"))
        if norm_mode is not None:
            global_preset = self.plugin._settings.get("eq_preset", "flat")
            if not isinstance(global_preset, str) or global_preset not in EQ_PRESETS:
                global_preset = "flat"
            res = await self.apply_preset(global_preset)
            return bool(res.get("ok"))
        return True

    async def clear_bt_profile_override(self) -> bool:
        """Clear BT profile baseline and restore global EQ/preamp unless a game override is active."""
        self._bt_profile_preset = None
        self._bt_profile_bands = None
        self._bt_profile_preamp_mode = None
        self._bt_profile_preamp_db = None

        if self.has_ephemeral_override:
            return False

        global_preset = self.plugin._settings.get("eq_preset", "flat")
        if not isinstance(global_preset, str) or global_preset not in EQ_PRESETS:
            global_preset = "flat"
        res = await self.apply_preset(global_preset)
        return bool(res.get("ok"))

    def get_active_override_info(self) -> dict | None:
        if not self.has_ephemeral_override:
            return None
        return {
            "app_id": self._ephemeral_app_id,
            "app_name": self._ephemeral_app_name,
            "eq_preset": self._ephemeral_preset,
        }

    def _write_pid(self, pid: int) -> None:
        if not self.pid_path or not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
            return
        try:
            pid_dir = os.path.dirname(self.pid_path)
            if pid_dir:
                os.makedirs(pid_dir, exist_ok=True)
            if os.path.islink(self.pid_path):
                raise ValueError("eq.pid must not be a symlink")
            fd = os.open(
                self.pid_path,
                os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0),
                0o600,
            )
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(str(pid))
            os.chmod(self.pid_path, 0o600)
        except Exception as e:
            decky.logger.warning("Failed to write eq.pid: %s", e)

    def _clear_pid(self) -> None:
        if not self.pid_path:
            return
        try:
            if not os.path.islink(self.pid_path):
                os.remove(self.pid_path)
            else:
                os.unlink(self.pid_path)
        except FileNotFoundError:
            pass
        except Exception as e:
            decky.logger.warning("Failed to remove eq.pid: %s", e)

    async def cleanup_stale_process(self) -> None:
        """Clean up an orphan Deckify EQ pipewire left behind by a crash.

        Only a PID whose /proc cmdline is exactly Deckify's filter-chain
        invocation (pipewire -c <conf_path>, optionally via the runuser/env
        wrapper) is ever signalled. The system pipewire daemon, PID <= 1,
        unreadable cmdlines and PID reuse all fail closed (FEAT-05).
        """
        if not self.pid_path or os.path.islink(self.pid_path):
            return
        try:
            fd = os.open(self.pid_path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
            with os.fdopen(fd, encoding="utf-8") as f:
                old_pid = int(f.read().strip())
        except (FileNotFoundError, ValueError, OSError):
            return

        if old_pid <= 1:
            self._clear_pid()
            return

        try:
            with open(f"/proc/{old_pid}/cmdline", "rb") as cf:
                argv = [a.decode("utf-8", errors="ignore") for a in cf.read().split(b"\0") if a]
        except OSError:
            self._clear_pid()
            return

        conf = os.path.abspath(self.conf_path)
        is_deckify_eq = any(
            os.path.basename(argv[i]) == "pipewire" and argv[i + 1 : i + 3] == ["-c", conf]
            for i in range(max(0, len(argv) - 2))
        )
        if not is_deckify_eq:
            decky.logger.warning("Skipping stale eq.pid=%d (not Deckify EQ pipewire)", old_pid)
            self._clear_pid()
            return

        decky.logger.info("Killing stale EQ pipewire process pid=%d", old_pid)
        await self._fallback_to_hardware_sink()
        try:
            os.kill(old_pid, signal.SIGTERM)
        except (ProcessLookupError, OSError) as e:
            decky.logger.warning("Failed to terminate stale EQ pid=%d: %s", old_pid, e)
        self._clear_pid()

    @property
    def is_active(self) -> bool:
        return self._process is not None and self._process.poll() is None

    def _get_player_pids(self) -> set[str]:
        pids: set[str] = set()
        for attr in ("_process", "_spotify_client_process"):
            proc = getattr(self.plugin, attr, None)
            if proc is not None and getattr(proc, "pid", None):
                pids.add(str(proc.pid))
        return pids

    def _deck_cmd(self, args: list[str]) -> tuple[list[str], dict]:
        cmd, env = _build_deck_command(args)
        env.pop("LD_LIBRARY_PATH", None)
        return cmd, env

    async def _route_librespot_to_sink(self, target_sink: str) -> bool:
        pids = self._get_player_pids()
        try:
            return await _exec(
                _set_pactl_sink_input,
                target_sink,
                pids,
                False,
                False,
                timeout=4,
            )
        except TypeError:
            return await _exec(_set_pactl_sink_input, target_sink, pids, timeout=4)

    async def _route_eq_output_to_sink(self, target_sink: str) -> bool:
        try:
            return await _exec(
                _set_pactl_sink_input,
                target_sink,
                None,
                True,
                True,
                timeout=4,
            )
        except TypeError:
            return False

    async def _wait_for_eq_sink(self, timeout_s: float = 2.0) -> bool:
        deadline = asyncio.get_running_loop().time() + timeout_s
        while asyncio.get_running_loop().time() < deadline:
            if not self.is_active:
                return False
            cmd, env = self._deck_cmd([PACTL_BIN, "list", "short", "sinks"])
            try:
                res = await _exec(
                    lambda c=cmd, e=env: subprocess.run(c, env=e, capture_output=True, text=True, timeout=2),
                    timeout=3,
                )
                if res.returncode == 0 and EQ_SINK_NAME in (res.stdout or ""):
                    return True
            except Exception as _exc:
                decky.logger.debug(f"[equalizer:489] suppressed error: {_exc}")
            await asyncio.sleep(0.05)
        return False

    async def _discover_node_id(self) -> int | None:
        cmd, env = self._deck_cmd([PW_DUMP_BIN])
        try:
            res = await _exec(
                lambda: subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=3),
                timeout=4,
            )
            if res.returncode == 0:
                self._node_id = parse_eq_node_id(res.stdout, EQ_SINK_NAME)
                return self._node_id
        except Exception as e:
            decky.logger.warning("Failed to discover EQ PipeWire node ID: %s", e)
        return None

    async def _apply_pw_cli_params(self, bands: list[float]) -> bool:
        if not self.is_active:
            return False
        if not self._node_id:
            await self._discover_node_id()
        if not self._node_id:
            return False
        preamp_mode, preamp_db = self.get_effective_preamp()
        payload = build_pw_cli_params(bands, preamp_mode=preamp_mode, preamp_db=preamp_db)
        cmd, env = self._deck_cmd([PW_CLI_BIN, "set-param", str(self._node_id), "Props", payload])
        try:
            res = await _exec(
                lambda: subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=3),
                timeout=4,
            )
            return res.returncode == 0
        except Exception as e:
            decky.logger.warning("pw-cli set-param failed: %s", e)
            return False

    async def _start_process(self, bands: list[float]) -> dict:
        conf_dir = os.path.dirname(self.conf_path)
        if conf_dir:
            os.makedirs(conf_dir, exist_ok=True)
        preamp_mode, preamp_db = self.get_effective_preamp()
        conf_content = generate_filter_chain_conf(
            bands,
            target_sink=self._target_hardware_sink,
            preamp_mode=preamp_mode,
            preamp_db=preamp_db,
        )
        self._config_target_sink = self._target_hardware_sink
        self._active_bands = clamp_eq_bands(bands)
        if os.path.islink(self.conf_path):
            return {"ok": False, "error": "EQ config path must not be a symlink"}
        atomic_write_bytes(self.conf_path, conf_content.encode("utf-8"), mode=0o600)

        cmd, env = self._deck_cmd([PIPEWIRE_BIN, "-c", self.conf_path])
        try:
            # stderr=DEVNULL: an undrained PIPE deadlocks pipewire at 64KB.
            # start_new_session: runuser child group can be reaped whole.
            self._process = subprocess.Popen(
                cmd,
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                shell=False,
                start_new_session=True,
            )
        except Exception as e:
            self._process = None
            await self._fallback_to_hardware_sink()
            return {"ok": False, "error": f"Failed to spawn pipewire -c: {e}"}

        proc_pid = getattr(self._process, "pid", None)
        if isinstance(proc_pid, int) and not isinstance(proc_pid, bool) and proc_pid > 0:
            self._write_pid(proc_pid)

        ready = await self._wait_for_eq_sink(timeout_s=2.0)
        if not ready or not self.is_active:
            code = self._process.poll() if self._process else None
            await self.stop()
            await self._fallback_to_hardware_sink()
            return {"ok": False, "error": f"PipeWire filter-chain failed to register {EQ_SINK_NAME} (exit={code})"}

        await self._discover_node_id()
        return {"ok": True}

    async def _resolve_hardware_sink(self) -> str:
        if self._target_hardware_sink:
            return self._target_hardware_sink
        cmd, env = self._deck_cmd([PACTL_BIN, "get-default-sink"])
        try:
            res = await _exec(
                lambda: subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=2),
                timeout=3,
            )
            sink = (res.stdout or "").strip() if res.returncode == 0 else ""
            if sink and sink != EQ_SINK_NAME and _is_valid_sink_name(sink):
                return sink
        except Exception as _exc:
            decky.logger.debug(f"[equalizer:583] suppressed error: {_exc}")
        return "@DEFAULT_SINK@"

    async def _fallback_to_hardware_sink(self) -> None:
        fallback_sink = await self._resolve_hardware_sink()
        with contextlib.suppress(Exception):
            await self._route_librespot_to_sink(fallback_sink)

    def _resolve_preset_bands(self, preset: str, custom_bands: list[float] | None = None) -> list[float]:
        if preset == "custom":
            if custom_bands is not None:
                return clamp_eq_bands(custom_bands)
            if self.has_ephemeral_override and self._ephemeral_bands is not None:
                return clamp_eq_bands(self._ephemeral_bands)
            if self._bt_profile_bands is not None:
                return clamp_eq_bands(self._bt_profile_bands)
            return clamp_eq_bands(self.plugin._settings.get("eq_custom_bands"))
        return list(EQ_PRESETS[preset])

    def _cancel_throttle(self) -> None:
        if self._throttle_task is not None and not self._throttle_task.done():
            self._throttle_task.cancel()
        self._throttle_task = None
        self._pending_bands = None

    def _schedule_throttle_locked(self, bands: list[float]) -> None:
        self._pending_bands = bands
        if self._throttle_task is None or self._throttle_task.done():
            self._throttle_task = spawn_supervised(self, "eq_throttle_flush", self._throttled_pw_cli_flush)

    async def _ensure_started_locked(self, bands: list[float]) -> dict | None:
        if self.is_active:
            return None
        start_res = await self._start_process(bands)
        if not start_res.get("ok"):
            return start_res
        await self._route_librespot_to_sink(EQ_SINK_NAME)
        if self._target_hardware_sink:
            await self._route_eq_output_to_sink(self._target_hardware_sink)
        return None

    async def apply_preset(self, preset: str, custom_bands: list[float] | None = None) -> dict:
        """Apply an EQ preset (flat performs true bypass teardown)."""
        if preset not in EQ_PRESETS:
            return {"ok": False, "error": f"Invalid eq_preset: {preset}"}

        self._eq_seq += 1
        async with self._lock:
            self._cancel_throttle()
            if preset == "flat":
                # Move librespot back to hardware sink BEFORE destroying deckify_eq_sink
                # so PipeWire does not cork/stop active playback during teardown.
                was_active = self.is_active
                if was_active:
                    await self._fallback_to_hardware_sink()
                    await asyncio.sleep(0.05)
                await self.stop()
                if not was_active:
                    await self._fallback_to_hardware_sink()
                return {"ok": True, "preset": "flat", "bypassed": True}

            bands = self._resolve_preset_bands(preset, custom_bands=custom_bands)
            if not self.is_active:
                start_res = await self._start_process(bands)
                if not start_res.get("ok"):
                    return start_res

            await self._apply_pw_cli_params(bands)
            await self._route_librespot_to_sink(EQ_SINK_NAME)
            if self._target_hardware_sink:
                await self._route_eq_output_to_sink(self._target_hardware_sink)
            return {"ok": True, "preset": preset, "bypassed": False}

    async def apply_ephemeral_preset(
        self,
        preset: str | None,
        custom_bands: list[float] | None = None,
        app_id: int | None = None,
        app_name: str = "",
    ) -> dict:
        """Apply a per-game ephemeral EQ preset without mutating persistent global settings."""
        if preset is None or preset == "global":
            return await self.clear_ephemeral_override()
        if not isinstance(preset, str) or preset not in EQ_PRESETS:
            return {"ok": False, "error": f"Invalid eq_preset: {preset}"}

        clamped_bands = clamp_eq_bands(custom_bands) if preset == "custom" and custom_bands is not None else None
        if (
            self.has_ephemeral_override
            and self._ephemeral_preset == preset
            and self._ephemeral_bands == clamped_bands
            and self._ephemeral_app_id == app_id
            and not self._preview_active
        ):
            return {"ok": True, "preset": preset}

        self._eq_seq += 1
        self._cancel_throttle()
        self._preview_active = False

        self._ephemeral_preset = preset
        self._ephemeral_bands = clamped_bands
        self._ephemeral_app_id = app_id
        self._ephemeral_app_name = str(app_name or "")

        return await self.apply_preset(preset, custom_bands=self._ephemeral_bands)

    async def clear_ephemeral_override(self) -> dict:
        """Clear any ephemeral game EQ override and restore the global EQ preset."""
        if not self.has_ephemeral_override and not self._preview_active:
            return {"ok": True, "restored": False}

        self._eq_seq += 1
        self._cancel_throttle()
        self._ephemeral_preset = None
        self._ephemeral_bands = None
        self._ephemeral_app_id = None
        self._ephemeral_app_name = ""
        self._preview_active = False

        if self._bt_profile_bands is not None or self._bt_profile_preset is not None:
            bt_preset = self._bt_profile_preset if self._bt_profile_preset in EQ_PRESETS else "custom"
            return await self.apply_preset(bt_preset, custom_bands=self._bt_profile_bands)

        global_preset = self.plugin._settings.get("eq_preset", "flat")
        if not isinstance(global_preset, str) or global_preset not in EQ_PRESETS:
            global_preset = "flat"
        return await self.apply_preset(global_preset)

    async def preview_bands(self, bands: list[float]) -> dict:
        """Preview 10-band EQ changes live via pw-cli without touching global settings."""
        clamped = clamp_eq_bands(bands)
        self._eq_seq += 1
        my_seq = self._eq_seq
        self._preview_active = True

        async with self._lock:
            if not self._preview_active or my_seq != self._eq_seq:
                return {"ok": True, "preview": False, "cancelled": True}

            err_res = await self._ensure_started_locked(clamped)
            if err_res is not None:
                if my_seq == self._eq_seq:
                    self._preview_active = False
                return err_res

            if not self._preview_active or my_seq != self._eq_seq:
                return {"ok": True, "preview": False, "cancelled": True}

            self._schedule_throttle_locked(clamped)

        return {"ok": True, "preview": True, "bands": clamped}

    async def clear_preview(self) -> dict:
        """End modal live EQ preview and restore active ephemeral or global preset."""
        if not self._preview_active:
            return {"ok": True, "restored": False}

        self._eq_seq += 1
        self._cancel_throttle()
        self._preview_active = False

        if self.has_ephemeral_override:
            return await self.apply_preset(self._ephemeral_preset, custom_bands=self._ephemeral_bands)

        global_preset = self.plugin._settings.get("eq_preset", "flat")
        if not isinstance(global_preset, str) or global_preset not in EQ_PRESETS:
            global_preset = "flat"
        return await self.apply_preset(global_preset)

    async def _throttled_pw_cli_flush(self) -> None:
        try:
            await asyncio.sleep(_PW_CLI_THROTTLE_S)
            async with self._lock:
                bands = self._pending_bands
                self._pending_bands = None
                if bands is not None and self.is_active:
                    await self._apply_pw_cli_params(bands)
        except asyncio.CancelledError:
            pass

    async def _debounced_save_settings(self) -> None:
        try:
            await asyncio.sleep(_SAVE_DEBOUNCE_S)
            _save_settings(self.plugin._settings)
        except asyncio.CancelledError:
            pass

    async def set_bands(self, bands: list[float]) -> dict:
        """Update 10-band custom EQ gains with ~75ms pw-cli coalescing and 500ms save debounce."""
        clamped = clamp_eq_bands(bands)
        self.plugin._settings["eq_preset"] = "custom"
        self.plugin._settings["eq_custom_bands"] = clamped

        if self._save_task is not None and not self._save_task.done():
            self._save_task.cancel()
        self._save_task = spawn_supervised(self, "eq_debounced_save", self._debounced_save_settings)

        if self.has_ephemeral_override:
            return {
                "ok": True,
                "preset": "custom",
                "bands": clamped,
                "deferred_by_game_override": True,
            }

        self._eq_seq += 1
        my_seq = self._eq_seq
        async with self._lock:
            if self.has_ephemeral_override:
                return {
                    "ok": True,
                    "preset": "custom",
                    "bands": clamped,
                    "deferred_by_game_override": True,
                }
            if my_seq != self._eq_seq:
                return {"ok": True, "preset": "custom", "bands": clamped, "cancelled": True}

            err_res = await self._ensure_started_locked(clamped)
            if err_res is not None:
                return err_res

            if self.has_ephemeral_override:
                return {
                    "ok": True,
                    "preset": "custom",
                    "bands": clamped,
                    "deferred_by_game_override": True,
                }
            if my_seq != self._eq_seq:
                return {"ok": True, "preset": "custom", "bands": clamped, "cancelled": True}

            self._schedule_throttle_locked(clamped)

        return {"ok": True, "preset": "custom", "bands": clamped}

    async def on_sink_changed(self, sink_name: str) -> dict:
        """Handle hardware sink switch while preserving librespot -> deckify_eq_sink isolation."""
        if not _is_valid_sink_name(sink_name):
            return {"ok": False, "error": "Invalid sink_name"}
        target = sink_name.strip()
        self._target_hardware_sink = target
        if self.is_active:
            if self._config_target_sink is not None and self._config_target_sink != target:
                async with self._lock:
                    if self.is_active and self._config_target_sink is not None and self._config_target_sink != target:
                        bands = (
                            list(self._active_bands)
                            if self._active_bands is not None
                            else self._resolve_preset_bands(self.plugin._settings.get("eq_preset", "flat"))
                        )
                        await self.stop()
                        start_res = await self._start_process(bands)
                        if not start_res.get("ok"):
                            await self._route_librespot_to_sink(target)
                            return {"ok": False, "isolated": False, "error": start_res.get("error")}
                        await self._route_librespot_to_sink(EQ_SINK_NAME)
                        ok = await self._route_eq_output_to_sink(target)
                        return {"ok": ok, "isolated": True, "restarted": True}
            await self._route_librespot_to_sink(EQ_SINK_NAME)
            ok = await self._route_eq_output_to_sink(target)
            return {"ok": ok, "isolated": True}
        ok = await self._route_librespot_to_sink(target)
        return {"ok": ok, "isolated": False}

    async def route_librespot_to_eq(self) -> bool:
        """Ensure EQ is running for non-flat presets and route librespot into deckify_eq_sink."""
        if self.has_ephemeral_override:
            preset = self._ephemeral_preset
            custom_bands = self._ephemeral_bands
        else:
            preset = self.plugin._settings.get("eq_preset", "flat")
            custom_bands = None
        if preset == "flat":
            return False
        if not self.is_active:
            res = await self.apply_preset(preset, custom_bands=custom_bands)
            return bool(res.get("ok"))
        return await self._route_librespot_to_sink(EQ_SINK_NAME)

    async def on_librespot_started(self) -> bool:
        return await self.route_librespot_to_eq()

    async def stop(self) -> None:
        """Terminate the isolated pipewire -c filter-chain process."""
        self._cancel_throttle()

        proc = self._process
        self._process = None
        self._node_id = None
        self._config_target_sink = None
        if proc is not None and proc.poll() is None:
            pid = getattr(proc, "pid", None)
            try:
                if isinstance(pid, int) and pid > 1:
                    os.killpg(os.getpgid(pid), signal.SIGTERM)
                else:
                    proc.terminate()
                await _exec(proc.wait, timeout=1.0)
            except Exception:
                with contextlib.suppress(Exception):
                    if isinstance(pid, int) and pid > 1:
                        os.killpg(os.getpgid(pid), signal.SIGKILL)
                    else:
                        proc.kill()
                with contextlib.suppress(Exception):
                    await _exec(proc.wait, timeout=1.0)
        self._clear_pid()

    async def unload(self) -> None:
        """Cleanly cancel pending tasks and stop the filter-chain process on plugin unload."""
        if self._save_task is not None and not self._save_task.done():
            self._save_task.cancel()
            with contextlib.suppress(Exception):
                _save_settings(self.plugin._settings)
        self._save_task = None
        await self.stop()
