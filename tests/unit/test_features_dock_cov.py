"""Focused branch & line coverage tests for py_modules.features.dock."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.features import dock
from py_modules.features.dock import (
    DockAudioSwitcher,
    build_tv_hardware_context,
    classify_sink,
    get_detailed_sinks,
    get_tv_hardware_context,
    parse_pactl_sinks_detailed,
    select_dock_target,
)
from py_modules.features.equalizer import EQ_SINK_NAME


def test_dock_pure_helpers() -> None:
    assert classify_sink("") == "internal"
    assert classify_sink(None) == "internal"  # type: ignore[arg-type]
    assert classify_sink(EQ_SINK_NAME) == "eq_virtual"
    assert classify_sink("bluez_output.AA_BB") == "bluetooth"
    assert classify_sink("alsa_output.usb-DAC-00") == "usb"
    assert classify_sink("alsa_output.pci-0000_04_00.1.hdmi-stereo") == "hdmi"
    assert classify_sink("alsa_output.pci-0000_04_00.5.analog-stereo") == "internal"

    assert parse_pactl_sinks_detailed("") == []
    parsed = parse_pactl_sinks_detailed(
        "Sink #1\n\tName: deckify_eq_sink\n\tDescription: EQ\n"
        "Sink #2\n\tName: alsa_output.usb-DAC\n\tDescription: USB DAC\n",
        default_sink="alsa_output.usb-DAC",
    )
    assert len(parsed) == 1
    assert parsed[0]["is_default"] is True
    assert parsed[0]["kind"] == "usb"

    internal_only = [{"name": "alsa_output.pci-acp5x", "kind": "internal"}]
    assert select_dock_target(internal_only, "auto") is None
    assert select_dock_target([{"name": EQ_SINK_NAME, "kind": "eq_virtual"}], EQ_SINK_NAME) is None
    assert select_dock_target([], "auto") is None

    ctx_tuple = build_tv_hardware_context(
        [{"name": "alsa_output.pci-hdmi", "kind": "hdmi"}],
        dock_status="idle",
        power_state=(False, False),
        hardware_label="Local Device",
    )
    assert ctx_tuple["is_steam_machine"] is True
    assert ctx_tuple["is_tv_connected"] is True

    ctx_none = build_tv_hardware_context(
        [{"name": "alsa_output.pci-acp5x", "kind": "internal"}],
        power_state=None,
    )
    assert ctx_none["is_steam_machine"] is False
    assert ctx_none["has_acp5x"] is True


def test_get_detailed_sinks_paths() -> None:
    def_proc = SimpleNamespace(returncode=0, stdout="alsa_output.usb-DAC\n")
    list_proc = SimpleNamespace(
        returncode=0,
        stdout="Sink #1\n\tName: alsa_output.usb-DAC\n\tDescription: My DAC\n",
    )
    with (
        patch(
            "py_modules.features.dock._build_deck_command", return_value=(["pactl"], {"PATH": ""})
        ),  # -- stub host pactl env
        patch("subprocess.run", side_effect=[def_proc, list_proc]),
    ):
        sinks, default_sink = get_detailed_sinks()
    assert default_sink == "alsa_output.usb-DAC"
    assert len(sinks) == 1

    # Fallback to _get_pactl_sinks when subprocess fails
    fallback = [
        {"name": EQ_SINK_NAME, "description": "EQ"},
        {"name": "alsa_output.usb-Fallback", "description": "Fallback DAC"},
    ]
    with (
        patch(
            "py_modules.features.dock._build_deck_command", side_effect=RuntimeError("no pactl")
        ),  # -- force fallback path
        patch("py_modules.features.dock._get_pactl_sinks", return_value=fallback),  # -- stub fallback sink query
    ):
        sinks, default_sink = get_detailed_sinks()
    assert default_sink == ""
    assert [s["name"] for s in sinks] == ["alsa_output.usb-Fallback"]


@pytest.mark.asyncio
async def test_dock_switcher_lifecycle_and_terminate_paths() -> None:
    plugin = SimpleNamespace(_settings={}, _poll_play_state="paused")
    switcher = DockAudioSwitcher(plugin)

    # _terminate_proc handles None, already exited, timeout->kill, and generic exception
    await switcher._terminate_proc(None)
    done_proc = MagicMock(returncode=0)
    await switcher._terminate_proc(done_proc)
    done_proc.terminate.assert_not_called()

    hang_proc = MagicMock(returncode=None)
    hang_proc.wait = AsyncMock(side_effect=[TimeoutError(), 0])
    await switcher._terminate_proc(hang_proc)
    hang_proc.kill.assert_called_once()

    err_proc = MagicMock(returncode=None)
    err_proc.terminate.side_effect = OSError("boom")
    await switcher._terminate_proc(err_proc)

    # start idempotency and stop cleanup
    async def fake_loop() -> None:
        return None

    with patch.object(switcher, "_monitor_loop", side_effect=fake_loop):  # -- avoid spawning pactl subscribe
        switcher.start()
        first_task = switcher._monitor_task
        switcher.start()
        assert switcher._monitor_task is first_task
        await switcher.stop()
    assert switcher._monitor_task is None

    # _monitor_loop returns immediately if pactl missing
    switcher._running = True
    with patch("shutil.which", return_value=None):
        await switcher._monitor_loop()
    assert switcher._running is False

    # _monitor_loop processes a sink event then exits on EOF
    fake_stdout = AsyncMock()
    fake_stdout.readline = AsyncMock(side_effect=[b"Event 'change' on sink #1\n", b""])
    fake_proc = MagicMock(stdout=fake_stdout, returncode=None)
    fake_proc.wait = AsyncMock(return_value=0)
    switcher._running = True
    with (
        patch("shutil.which", return_value="/usr/bin/pactl"),
        patch(
            "py_modules.features.dock._build_deck_command", return_value=(["pactl", "subscribe"], {})
        ),  # -- stub host env
        patch("asyncio.create_subprocess_exec", AsyncMock(return_value=fake_proc)),
        patch.object(switcher, "_schedule_debounced_evaluate") as mock_sched,  # -- assert event dispatch without sleep
    ):
        # Stop after first EOF so the loop terminates deterministically
        async def _stop_on_terminate(_p):
            switcher._running = False

        with patch.object(
            switcher, "_terminate_proc", side_effect=_stop_on_terminate
        ):  # -- stop monitor loop after EOF
            await switcher._monitor_loop()
    mock_sched.assert_called_once()


@pytest.mark.asyncio
async def test_dock_switcher_tv_mode_settings_and_evaluate_branches() -> None:
    eq_mgr = SimpleNamespace(is_active=True, _target_hardware_sink="bluez_output.HEADSET")
    bt_mgr = SimpleNamespace(on_sink_state_changed=AsyncMock(side_effect=RuntimeError("bt fail")))
    plugin = SimpleNamespace(
        _settings={
            "dock_auto_switch_enabled": True,
            "dock_target_sink": "auto",
            "dock_respect_bluetooth": True,
            "dock_pause_on_undock": True,
            "auto_pause_on_sink_loss": True,
        },
        _equalizer_manager=eq_mgr,
        _bt_profile_manager=bt_mgr,
        _poll_play_state="playing",
        control_playback=AsyncMock(side_effect=RuntimeError("pause fail")),
    )
    switcher = DockAudioSwitcher(plugin)

    # TV mode when not running just records flag
    await switcher.on_tv_mode_changed(True)
    assert switcher._tv_mode_active is True

    # TV mode when running calls evaluate_now and swallows exceptions
    switcher._running = True
    with patch.object(switcher, "evaluate_now", AsyncMock(side_effect=RuntimeError("eval fail"))):
        await switcher.on_tv_mode_changed(False)
    assert switcher._tv_mode_active is False

    # Pre-dock capture and BT detection with active EQ
    assert switcher._capture_pre_dock_sink(EQ_SINK_NAME) == "bluez_output.HEADSET"
    assert switcher._is_bluetooth_active(EQ_SINK_NAME) is True
    assert switcher._resolve_sink_label("unknown", []) == "unknown"
    assert switcher._resolve_current_active_sink(EQ_SINK_NAME) == "bluez_output.HEADSET"
    assert switcher.get_status_dict()["status"] == "idle"

    # Settings disabled while not docked
    await switcher.on_settings_changed("dock_auto_switch_enabled", False)
    assert switcher._status == "disabled"

    # evaluate_now with bad return from _exec(get_detailed_sinks)
    plugin._settings["dock_auto_switch_enabled"] = True
    with patch(
        "py_modules.features.dock._exec", AsyncMock(return_value="not-a-tuple")
    ):  # -- simulate malformed executor result
        await switcher.evaluate_now()
    assert switcher._status == "idle"

    # evaluate_now with bluetooth held
    usb_sinks = [{"name": "alsa_output.usb-DAC", "description": "USB DAC", "kind": "usb"}]
    with patch(
        "py_modules.features.dock._exec", AsyncMock(return_value=(usb_sinks, "bluez_output.HEADSET"))
    ):  # -- simulate BT active
        await switcher.evaluate_now()
    assert switcher._status == "bluetooth_held"

    # evaluate_now detects external move while docked
    plugin._settings["dock_respect_bluetooth"] = False
    switcher._docked_sink = "alsa_output.usb-DAC"
    eq_mgr._target_hardware_sink = "alsa_output.pci-internal"
    with patch(
        "py_modules.features.dock._exec", AsyncMock(return_value=(usb_sinks, "alsa_output.usb-DAC"))
    ):  # -- simulate docked sinks
        await switcher.evaluate_now()
    assert switcher._status == "manual_override"

    # evaluate_now emits error when set_audio_sink fails
    switcher._manual_override = False
    switcher._docked_sink = None
    with (
        patch(
            "py_modules.features.dock._exec", AsyncMock(return_value=(usb_sinks, "alsa_output.pci-internal"))
        ),  # -- simulate dock attach
        patch.object(dock.volume, "set_audio_sink", AsyncMock(return_value={"ok": False})),
        patch.object(dock.decky, "emit", AsyncMock()) as mock_emit,
    ):
        await switcher.evaluate_now()
    assert any(c.args[1].get("action") == "error" for c in mock_emit.await_args_list)

    # _restore_pre_dock swallows pause failure and falls back to @DEFAULT_SINK@
    switcher._pre_dock_sink = EQ_SINK_NAME
    with (
        patch.object(dock.volume, "set_audio_sink", AsyncMock(return_value={"ok": True})),
        patch.object(dock.volume, "configure_pipewire_clock", AsyncMock()),
        patch.object(dock.decky, "emit", AsyncMock()),
    ):
        await switcher._restore_pre_dock([], EQ_SINK_NAME, skip_pause=False)
    assert switcher._status == "idle"

    # _handle_sink_transitions handles active sink loss + pause failure + bt_mgr error
    switcher._known_sink_names = {"alsa_output.usb-DAC"}
    switcher._active_sink = "alsa_output.usb-DAC"
    with patch.object(dock.decky, "emit", AsyncMock()):
        paused = await switcher._handle_sink_transitions([], "", plugin._settings)
    assert paused is False


@pytest.mark.asyncio
async def test_is_plugin_playing_and_get_tv_hardware_context() -> None:
    plugin = SimpleNamespace(_poll_play_state="paused", _is_playing=lambda: True)
    switcher = DockAudioSwitcher(plugin)
    with patch("py_modules.domains.playback.fsm.get_playback_fsm", return_value=None):
        assert switcher._is_plugin_playing() is True

    def _boom():
        raise RuntimeError("nope")

    plugin._is_playing = _boom
    with patch("py_modules.domains.playback.fsm.get_playback_fsm", return_value=None):
        assert switcher._is_plugin_playing() is False

    plugin._dock_switcher = switcher
    with (
        patch(
            "py_modules.features.dock._exec",
            AsyncMock(return_value=([{"name": "alsa_output.pci-hdmi", "kind": "hdmi"}], "alsa_output.pci-hdmi")),
        ),
        patch("py_modules.domains.playback.controls.detect_host_hardware_label", return_value="Steam Machine"),
        patch("py_modules.features.eco.read_power_supply_state", side_effect=OSError("no sysfs")),
    ):
        ctx = await get_tv_hardware_context(plugin)
    assert ctx["is_steam_machine"] is True
    assert ctx["hardware_label"] == "Steam Machine"
    assert ctx["has_external_tv_sink"] is True
