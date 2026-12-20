"""Automatic docked USB-DAC / HDMI audio switching and PipeWire sink classification."""

import asyncio
import contextlib
import shutil
import subprocess

from py_modules.core.config import _build_deck_command, _exec
from py_modules.core.decky_shim import decky
from py_modules.core.supervisor import spawn_supervised
from py_modules.domains.audio.engine import _get_pactl_sinks
from py_modules.domains.playback import volume
from py_modules.features.equalizer import EQ_SINK_NAME

DOCK_HOTPLUG_DEBOUNCE_S = 1.8
DOCK_MONITOR_BACKOFF_BASE_S = 1.0
DOCK_MONITOR_BACKOFF_MAX_S = 30.0

_EQ_VIRTUAL_SINKS = (EQ_SINK_NAME, "effect_input.deckify_eq")
_EXTERNAL_SINK_KINDS = ("bluetooth", "usb", "hdmi")


def classify_sink(name: str) -> str:
    """Classify a PipeWire/PulseAudio sink name into a hardware or virtual category."""
    if not name or not isinstance(name, str):
        return "internal"
    if name in _EQ_VIRTUAL_SINKS:
        return "eq_virtual"
    if name.startswith("bluez_output."):
        return "bluetooth"
    low = name.lower()
    if name.startswith("alsa_output.usb-") or ".usb-" in low:
        return "usb"
    if name.startswith("alsa_output.pci-") and ("hdmi" in low or "displayport" in low or "dp-" in low):
        return "hdmi"
    return "internal"


def parse_pactl_sinks_detailed(stdout: str, default_sink: str = "") -> list[dict]:
    """Parse `pactl list sinks` output into enriched sink dictionaries, excluding virtual EQ sinks."""
    if not stdout:
        return []

    sinks: list[dict] = []
    current_name: str | None = None
    current_desc: str | None = None

    def _flush() -> None:
        if not current_name:
            return
        kind = classify_sink(current_name)
        if kind == "eq_virtual":
            return
        sinks.append(
            {
                "name": current_name,
                "description": current_desc or current_name,
                "is_default": current_name == default_sink,
                "kind": kind,
            }
        )

    for raw_line in stdout.splitlines():
        line = raw_line.strip()
        if line.startswith("Sink #"):
            _flush()
            current_name = None
            current_desc = None
            continue
        if line.startswith("Name:"):
            current_name = line.split(":", 1)[1].strip()
        elif line.startswith("Description:") and current_desc is None:
            current_desc = line.split(":", 1)[1].strip()

    _flush()
    return sinks


def get_detailed_sinks() -> tuple[list[dict], str]:
    """Query PipeWire/PulseAudio for detailed sinks and the current default sink."""
    default_sink = ""
    try:
        def_cmd, def_env = _build_deck_command(["pactl", "get-default-sink"])
        def_env.pop("LD_LIBRARY_PATH", None)
        def_proc = subprocess.run(def_cmd, env=def_env, capture_output=True, text=True, timeout=3)
        if def_proc.returncode == 0:
            default_sink = (def_proc.stdout or "").strip()
    except Exception:
        default_sink = ""

    sinks: list[dict] = []
    try:
        list_cmd, list_env = _build_deck_command(["pactl", "list", "sinks"])
        list_env.pop("LD_LIBRARY_PATH", None)
        list_proc = subprocess.run(list_cmd, env=list_env, capture_output=True, text=True, timeout=4)
        if list_proc.returncode == 0 and list_proc.stdout:
            sinks = parse_pactl_sinks_detailed(list_proc.stdout, default_sink=default_sink)
    except Exception:
        sinks = []

    if not sinks:
        for item in _get_pactl_sinks():
            name = item.get("name", "")
            if not name or classify_sink(name) == "eq_virtual":
                continue
            sinks.append(
                {
                    "name": name,
                    "description": item.get("description") or name,
                    "is_default": name == default_sink,
                    "kind": classify_sink(name),
                }
            )

    return sinks, default_sink


def select_dock_target(sinks: list[dict], target_setting: str) -> dict | None:
    """Select the target dock sink based on `dock_target_sink` setting ('auto' prefers USB over HDMI)."""
    if not sinks:
        return None

    target = (target_setting or "auto").strip() or "auto"
    if target == "auto":
        usb_sinks = [s for s in sinks if s.get("kind") == "usb"]
        if usb_sinks:
            return usb_sinks[0]
        hdmi_sinks = [s for s in sinks if s.get("kind") == "hdmi"]
        if hdmi_sinks:
            return hdmi_sinks[0]
        return None

    for s in sinks:
        name = s.get("name", "")
        if name == target and classify_sink(name) != "eq_virtual":
            return s
    return None


class DockAudioSwitcher:
    """Supervises docked USB-DAC/HDMI audio hotplugs and routes Deckify's stream cleanly."""

    def __init__(self, plugin):
        self._plugin = plugin
        self._status: str = "idle"
        self._docked_sink: str | None = None
        self._docked_sink_label: str = ""
        self._dock_session_sink: str | None = None
        self._pre_dock_sink: str | None = None
        self._manual_override: bool = False
        self._last_sinks: list[dict] = []
        self._known_sink_names: set[str] | None = None
        self._active_sink: str | None = None
        self._eval_lock = asyncio.Lock()
        self._running: bool = False
        self._tv_mode_active: bool = False
        self._monitor_task: asyncio.Task | None = None
        self._debounce_task: asyncio.Task | None = None
        self._proc: asyncio.subprocess.Process | None = None

    def start(self) -> None:
        """Start the background `pactl subscribe` hotplug monitor."""
        if self._running and self._monitor_task is not None and not self._monitor_task.done():
            return
        self._running = True
        self._monitor_task = spawn_supervised(self, "dock_monitor", self._monitor_loop)

    async def _terminate_proc(self, proc: asyncio.subprocess.Process | None) -> None:
        """Terminate `pactl subscribe` with bounded SIGTERM -> SIGKILL fallback."""
        if proc is None:
            return
        if getattr(proc, "returncode", None) is not None:
            return
        try:
            proc.terminate()
            await asyncio.wait_for(proc.wait(), timeout=0.5)
        except (TimeoutError, ProcessLookupError):
            try:
                proc.kill()
                await asyncio.wait_for(proc.wait(), timeout=0.5)
            except Exception as _exc:
                decky.logger.debug(f'[dock:kill] suppressed error: {_exc}')
        except Exception as _exc:
            decky.logger.debug(f'[dock:179] suppressed error: {_exc}')

    async def stop(self) -> None:
        """Stop the hotplug monitor and cancel any pending debounce timer."""
        self._running = False
        if self._debounce_task:
            self._debounce_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, TimeoutError):
                await asyncio.wait_for(self._debounce_task, timeout=1.0)
            self._debounce_task = None
        proc = self._proc
        self._proc = None
        if proc is not None:
            await self._terminate_proc(proc)
        if self._monitor_task:
            self._monitor_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, TimeoutError):
                await asyncio.wait_for(self._monitor_task, timeout=1.0)
            self._monitor_task = None

    def _schedule_debounced_evaluate(self) -> None:
        """Coalesce rapid PipeWire hotplug events before evaluating sinks."""
        if self._debounce_task and not self._debounce_task.done():
            self._debounce_task.cancel()

        async def _debounced():
            try:
                await asyncio.sleep(DOCK_HOTPLUG_DEBOUNCE_S)
                await self.evaluate_now()
            except asyncio.CancelledError:
                pass
            except Exception as err:
                decky.logger.warning("Dock debounced evaluation error: %s", err)

        self._debounce_task = spawn_supervised(self, "dock_debounce_eval", _debounced)

    async def _monitor_loop(self) -> None:
        """Supervise `pactl subscribe` for sink/server hotplug events with bounded backoff."""
        try:
            if not shutil.which("pactl"):
                decky.logger.debug("pactl not found on host; dock audio monitor inactive")
                return

            backoff = DOCK_MONITOR_BACKOFF_BASE_S
            while self._running:
                try:
                    cmd, env = _build_deck_command(["pactl", "subscribe"])
                    env.pop("LD_LIBRARY_PATH", None)
                    self._proc = await asyncio.create_subprocess_exec(
                        *cmd,
                        env=env,
                        stdout=asyncio.subprocess.PIPE,
                        stderr=asyncio.subprocess.DEVNULL,
                    )
                    if not self._proc.stdout:
                        break

                    while self._running:
                        line = await self._proc.stdout.readline()
                        if not line:
                            break
                        backoff = DOCK_MONITOR_BACKOFF_BASE_S
                        text = line.decode("utf-8", errors="ignore").lower()
                        if " on sink " in text or " on server " in text:
                            self._schedule_debounced_evaluate()

                    if self._proc:
                        proc = self._proc
                        self._proc = None
                        await self._terminate_proc(proc)
                except asyncio.CancelledError:
                    break
                except Exception as err:
                    decky.logger.debug("Dock monitor error: %s, retrying in %.1fs", err, backoff)

                if self._running:
                    await asyncio.sleep(backoff)
                    backoff = min(backoff * 2.0, DOCK_MONITOR_BACKOFF_MAX_S)
        finally:
            self._running = False

    def on_manual_sink_selected(self, sink_name: str) -> None:
        """Mark a per-dock-session manual override when the user selects another sink while docked."""
        if (
            self._docked_sink is not None or self._dock_session_sink is not None
        ) and sink_name != self._dock_session_sink:
            self._manual_override = True
            self._docked_sink = None
            self._docked_sink_label = ""
            self._status = "manual_override"

    async def on_tv_mode_changed(self, active: bool) -> None:
        """Record TV split-view state and re-evaluate dock audio if the monitor is running."""
        self._tv_mode_active = bool(active)
        if not self._running:
            return
        try:
            await self.evaluate_now()
        except Exception as err:
            decky.logger.warning("Dock TV mode evaluation failed: %s", err)

    async def on_settings_changed(self, key: str, value) -> None:
        """React to dock_* or bit_perfect_clock setting changes."""
        if key == "dock_auto_switch_enabled" and not value:
            async with self._eval_lock:
                if self._docked_sink is not None:
                    sinks, default_sink = await _exec(get_detailed_sinks, timeout=4)
                    self._last_sinks = list(sinks or [])
                    await self._restore_pre_dock(sinks, default_sink, skip_pause=True)
                else:
                    self._dock_session_sink = None
                    self._pre_dock_sink = None
                    self._manual_override = False
                self._status = "disabled"
            return

        if key in ("dock_auto_switch_enabled", "dock_target_sink", "dock_respect_bluetooth", "bit_perfect_clock"):
            if key in ("dock_auto_switch_enabled", "dock_target_sink"):
                self._manual_override = False
            await self.evaluate_now()

    def get_status_dict(self) -> dict:
        """Return current dock audio switcher status for frontend display."""
        return {
            "status": self._status,
            "active_sink": self._docked_sink,
            "active_sink_label": self._docked_sink_label,
            "pre_dock_sink": self._pre_dock_sink,
            "manual_override": self._manual_override,
        }

    def _capture_pre_dock_sink(self, default_sink: str) -> str | None:
        """Capture the current hardware sink before docking, never capturing the virtual EQ sink."""
        eq_mgr = getattr(self._plugin, "_equalizer_manager", None)
        if eq_mgr is not None and getattr(eq_mgr, "is_active", False):
            hw = getattr(eq_mgr, "_target_hardware_sink", None)
            if hw and classify_sink(hw) != "eq_virtual":
                return hw
        if default_sink and classify_sink(default_sink) != "eq_virtual":
            return default_sink
        return None

    def _resolve_sink_label(self, sink_name: str, sinks: list[dict]) -> str:
        for s in sinks:
            if s.get("name") == sink_name:
                return s.get("description") or sink_name
        return sink_name

    def _is_bluetooth_active(self, default_sink: str) -> bool:
        """Return True if Bluetooth audio is currently the active output."""
        if default_sink and default_sink.startswith("bluez_output."):
            return True
        eq_mgr = getattr(self._plugin, "_equalizer_manager", None)
        if eq_mgr is not None and getattr(eq_mgr, "is_active", False):
            hw = str(getattr(eq_mgr, "_target_hardware_sink", "") or "")
            if hw.startswith("bluez_output."):
                return True
        return False

    async def _restore_pre_dock(self, sinks: list[dict], default_sink: str, skip_pause: bool = False) -> None:
        """Restore pre-dock hardware sink, reset PipeWire clock, optionally pause, and emit undocked event."""
        sink_names = {s.get("name") for s in sinks}
        if (
            self._pre_dock_sink
            and self._pre_dock_sink in sink_names
            and classify_sink(self._pre_dock_sink) != "eq_virtual"
        ):
            restored_sink = self._pre_dock_sink
        elif default_sink and classify_sink(default_sink) != "eq_virtual":
            restored_sink = default_sink
        else:
            restored_sink = "@DEFAULT_SINK@"

        restored_label = self._resolve_sink_label(restored_sink, sinks)
        await volume.set_audio_sink(restored_sink, plugin=self._plugin, is_auto_dock=True)
        settings = getattr(self._plugin, "_settings", {}) or {}
        preserve_lossless_clock = settings.get("audio_quality") == "lossless" and bool(
            settings.get("bit_perfect_clock", False)
        )
        if not preserve_lossless_clock:
            await volume.configure_pipewire_clock(False)

        if (
            not skip_pause
            and bool(settings.get("dock_pause_on_undock", False))
            and getattr(self._plugin, "_poll_play_state", None) == "playing"
            and hasattr(self._plugin, "control_playback")
        ):
            try:
                await self._plugin.control_playback("pause")
            except Exception as err:
                decky.logger.warning("Failed to pause playback on undock: %s", err)

        toast_enabled = bool(settings.get("dock_toast_enabled", True))
        await decky.emit(
            "dock_audio_switched",
            {
                "action": "undocked",
                "sink": restored_sink,
                "sink_label": restored_label,
                "toast_enabled": toast_enabled,
            },
        )

        self._docked_sink = None
        self._docked_sink_label = ""
        self._dock_session_sink = None
        self._pre_dock_sink = None
        self._manual_override = False
        self._status = "idle"

    def _is_plugin_playing(self) -> bool:
        """Check whether playback is currently active via PlaybackStateMachine or legacy state."""
        from py_modules.domains.playback.fsm import get_playback_fsm

        fsm = get_playback_fsm(self._plugin)
        if fsm is not None:
            state = getattr(fsm, "state", None)
            if state == "playing":
                return True
            if state in ("paused", "idle", "stopped") and getattr(fsm, "seq", 0) > 0:
                return False
        if getattr(self._plugin, "_poll_play_state", None) == "playing":
            return True
        is_playing_attr = getattr(self._plugin, "_is_playing", None)
        if callable(is_playing_attr):
            try:
                return bool(is_playing_attr())
            except Exception:
                return False
        return bool(is_playing_attr)

    def _resolve_current_active_sink(self, default_sink: str) -> str | None:
        """Resolve the current active hardware sink name."""
        if self._docked_sink:
            return self._docked_sink
        eq_mgr = getattr(self._plugin, "_equalizer_manager", None)
        if eq_mgr is not None and getattr(eq_mgr, "is_active", False):
            hw = getattr(eq_mgr, "_target_hardware_sink", None)
            if hw and classify_sink(hw) != "eq_virtual":
                return hw
        if default_sink and classify_sink(default_sink) != "eq_virtual":
            return default_sink
        return None

    async def _handle_sink_transitions(
        self,
        sinks: list[dict],
        default_sink: str,
        settings: dict,
    ) -> bool:
        """Handle sink-loss auto-pause (D-07) and paused reconnect binding (D-08)."""
        current_names = {s.get("name") for s in sinks if s.get("name")}
        non_null_sinks = [s for s in sinks if s.get("name") and "auto_null" not in str(s.get("name")).lower()]

        if self._known_sink_names is None:
            self._known_sink_names = set(current_names)
            if self._active_sink is None:
                self._active_sink = self._resolve_current_active_sink(default_sink)
            return False

        paused_on_sink_loss = False
        prev_active = self._active_sink
        active_lost = bool(
            prev_active and prev_active not in current_names and classify_sink(prev_active) in _EXTERNAL_SINK_KINDS
        )
        all_sinks_lost = len(non_null_sinks) == 0 and bool(self._known_sink_names)

        if (
            (active_lost or all_sinks_lost)
            and self._is_plugin_playing()
            and bool(settings.get("auto_pause_on_sink_loss", True))
            and hasattr(self._plugin, "control_playback")
        ):
            try:
                await self._plugin.control_playback("pause")
                paused_on_sink_loss = True
            except Exception as err:
                decky.logger.warning("Failed to auto-pause on sink loss: %s", err)
            await decky.emit(
                "audio_sink_event",
                {
                    "type": "disconnected",
                    "sink": prev_active or "",
                    "message": "Audio output disconnected — paused",
                },
            )

        added_names = current_names - self._known_sink_names
        dock_auto_enabled = bool(settings.get("dock_auto_switch_enabled", False))
        dock_target = (
            select_dock_target(sinks, str(settings.get("dock_target_sink", "auto") or "auto"))
            if dock_auto_enabled
            else None
        )
        new_active: str | None = None
        for sink in sinks:
            sname = sink.get("name")
            if not sname or sname not in added_names:
                continue
            if classify_sink(sname) not in _EXTERNAL_SINK_KINDS:
                continue
            if not self._is_plugin_playing() or paused_on_sink_loss:
                if not (dock_target and dock_target.get("name") == sname):
                    await volume.set_audio_sink(sname, plugin=self._plugin, is_auto_dock=True)
                friendly = sink.get("description") or sname
                await decky.emit(
                    "audio_sink_event",
                    {
                        "type": "connected",
                        "sink": sname,
                        "sink_name": friendly,
                        "message": f"Audio output connected ({friendly}) — press Play to resume",
                    },
                )
                new_active = sname

        self._known_sink_names = set(current_names)
        if new_active is not None:
            self._active_sink = new_active
        else:
            self._active_sink = self._resolve_current_active_sink(default_sink)
        bt_mgr = getattr(self._plugin, "_bt_profile_manager", None)
        if bt_mgr is not None and hasattr(bt_mgr, "on_sink_state_changed"):
            try:
                await bt_mgr.on_sink_state_changed(sinks, default_sink)
            except Exception as err:
                decky.logger.warning("BT profile switch failed during sink transition: %s", err)
        return paused_on_sink_loss

    async def evaluate_now(self) -> None:
        """Evaluate connected sinks and dock/undock Deckify's audio stream as needed."""
        async with self._eval_lock:
            try:
                raw_sinks = await _exec(get_detailed_sinks, timeout=4)
                if isinstance(raw_sinks, (tuple, list)) and len(raw_sinks) == 2:
                    sinks, default_sink = raw_sinks
                else:
                    sinks, default_sink = [], ""
            except Exception:
                sinks, default_sink = [], ""
            self._last_sinks = list(sinks or [])
            settings = getattr(self._plugin, "_settings", {}) or {}
            paused_on_sink_loss = await self._handle_sink_transitions(sinks, default_sink, settings)
            if not bool(settings.get("dock_auto_switch_enabled", False)):
                self._status = "disabled"
                return
            target_setting = str(settings.get("dock_target_sink", "auto") or "auto")
            target = select_dock_target(sinks, target_setting)
            toast_enabled = bool(settings.get("dock_toast_enabled", True))

            if target is not None:
                target_name = target["name"]
                target_label = target.get("description") or target_name

                # Respect per-dock-session manual override until the dock sink disappears
                if self._manual_override and self._dock_session_sink == target_name:
                    self._status = "manual_override"
                    return
                if self._manual_override and self._dock_session_sink != target_name:
                    self._manual_override = False

                # Respect active Bluetooth headset when configured
                if bool(settings.get("dock_respect_bluetooth", True)) and self._is_bluetooth_active(default_sink):
                    self._dock_session_sink = target_name
                    self._status = "bluetooth_held"
                    return

                if self._docked_sink == target_name:
                    # Detect external SteamOS move when EQ manager tracks hardware sink
                    eq_mgr = getattr(self._plugin, "_equalizer_manager", None)
                    if eq_mgr is not None and getattr(eq_mgr, "is_active", False):
                        hw = getattr(eq_mgr, "_target_hardware_sink", None)
                        if hw and hw != self._docked_sink:
                            self._manual_override = True
                            self._docked_sink = None
                            self._docked_sink_label = ""
                            self._status = "manual_override"
                            return
                    self._status = "docked"
                    return

                if self._pre_dock_sink is None:
                    self._pre_dock_sink = self._capture_pre_dock_sink(default_sink)

                res = await volume.set_audio_sink(target_name, plugin=self._plugin, is_auto_dock=True)
                if isinstance(res, dict) and res.get("ok"):
                    self._docked_sink = target_name
                    self._docked_sink_label = target_label
                    self._dock_session_sink = target_name
                    self._status = "docked"
                    if bool(settings.get("bit_perfect_clock", True)):
                        await volume.configure_pipewire_clock(True)
                    await decky.emit(
                        "dock_audio_switched",
                        {
                            "action": "docked",
                            "sink": target_name,
                            "sink_label": target_label,
                            "toast_enabled": toast_enabled,
                        },
                    )
                else:
                    await decky.emit(
                        "dock_audio_switched",
                        {
                            "action": "error",
                            "sink": target_name,
                            "sink_label": target_label,
                            "toast_enabled": toast_enabled,
                        },
                    )
                return

            # No dock target present
            if self._docked_sink is not None:
                await self._restore_pre_dock(sinks, default_sink, skip_pause=paused_on_sink_loss)
            else:
                self._dock_session_sink = None
                self._manual_override = False
                self._pre_dock_sink = None
                self._status = "idle"


def build_tv_hardware_context(
    sinks: list[dict],
    dock_status: str = "idle",
    power_state: dict | tuple | None = None,
    hardware_label: str = "Local Device",
) -> dict:
    """Compute unified TV/Dock hardware context for both docked Steam Decks and Steam Machines."""
    if isinstance(power_state, dict):
        has_battery = bool(power_state.get("has_battery", True))
    elif isinstance(power_state, (tuple, list)) and len(power_state) >= 1:
        has_battery = bool(power_state[0])
    else:
        has_battery = True

    sink_list = sinks if isinstance(sinks, list) else []
    has_internal_acp5x = any("acp5x" in str(s.get("name", "")).lower() for s in sink_list)
    is_steam_machine = (hardware_label == "Steam Machine") or (not has_battery and not has_internal_acp5x)
    has_external_tv_sink = any(s.get("kind") in ("hdmi", "usb") for s in sink_list) or (
        dock_status in ("docked", "bluetooth_held", "manual_override")
    )
    is_tv_connected = bool(has_external_tv_sink or (is_steam_machine and len(sink_list) > 0))
    return {
        "is_steam_machine": is_steam_machine,
        "is_tv_connected": is_tv_connected,
        "has_external_tv_sink": has_external_tv_sink,
        "has_acp5x": has_internal_acp5x,
        "hardware_label": hardware_label,
    }


async def get_tv_hardware_context(plugin) -> dict:
    """Query live sinks, hardware label, and power supply state to build TV context."""
    from py_modules.domains.playback.controls import detect_host_hardware_label
    from py_modules.features.eco import read_power_supply_state

    sinks, _ = await _exec(get_detailed_sinks, timeout=4)
    sink_list = list(sinks or [])
    dock_switcher = getattr(plugin, "_dock_switcher", None)
    if dock_switcher is not None:
        dock_switcher._last_sinks = sink_list
    dock_status = getattr(dock_switcher, "_status", "idle") if dock_switcher is not None else "idle"

    hardware_label = await asyncio.to_thread(detect_host_hardware_label)
    try:
        has_battery, on_battery = await asyncio.to_thread(read_power_supply_state)
    except OSError:
        has_battery, on_battery = True, False

    return build_tv_hardware_context(
        sink_list,
        dock_status=dock_status,
        power_state={"has_battery": has_battery, "on_battery": on_battery},
        hardware_label=hardware_label,
    )
