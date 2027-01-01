"""Round 6 unit coverage tests for equalizer, dock, cutscene, and ha_emitter."""

from __future__ import annotations

import asyncio
import contextlib
import os
import socket
import subprocess
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.features import cutscene, dock, equalizer, ha_emitter


def _make_eq_manager(tmp_path: Path, settings: dict | None = None) -> equalizer.EqualizerManager:
    plugin = SimpleNamespace(_settings=settings if settings is not None else {}, _process=None)
    return equalizer.EqualizerManager(
        plugin,
        conf_path=str(tmp_path / "eq.conf"),
        pid_path=str(tmp_path / "eq.pid"),
    )


# ── equalizer.py ─────────────────────────────────────────────────────────────


def test_equalizer_helpers_edge_cases():
    assert equalizer.compute_preamp_db([]) == 0.0
    assert equalizer._is_valid_sink_name("@DEFAULT_SINK@") is True
    assert equalizer.parse_eq_node_id("") is None


@pytest.mark.asyncio
async def test_equalizer_bt_profile_override_paths(tmp_path, monkeypatch):
    mgr = _make_eq_manager(tmp_path, {"eq_preset": "invalid_preset"})
    applied = []

    async def _fake_apply(preset, custom_bands=None):
        applied.append((preset, custom_bands))
        return {"ok": True}

    monkeypatch.setattr(mgr, "apply_preset", _fake_apply)

    assert await mgr.set_bt_profile_override(None, [1.0] * 10) is True
    assert applied[-1][0] == "custom"

    assert await mgr.set_bt_profile_override(None, None, preamp_mode="manual", preamp_db=-3.0) is True
    assert applied[-1][0] == "flat"

    assert await mgr.set_bt_profile_override(None, None, preamp_mode=None) is True

    assert await mgr.clear_bt_profile_override() is True
    assert applied[-1][0] == "flat"

    mgr._ephemeral_preset = "bass"
    assert await mgr.clear_bt_profile_override() is False


def test_equalizer_write_pid_edges(tmp_path, monkeypatch):
    mgr = _make_eq_manager(tmp_path)
    mgr._write_pid(0)
    mgr._write_pid(True)
    assert not (tmp_path / "eq.pid").exists()

    target = tmp_path / "real.pid"
    target.write_text("1", encoding="utf-8")
    link_path = tmp_path / "link.pid"
    link_path.symlink_to(target)
    mgr.pid_path = str(link_path)
    mgr._write_pid(12345)
    assert target.read_text(encoding="utf-8") == "1"

    mgr.pid_path = str(tmp_path / "perm.pid")

    def _fail_open(*_a, **_kw):
        raise OSError("denied")

    monkeypatch.setattr(os, "open", _fail_open)
    mgr._write_pid(12345)
    assert not (tmp_path / "perm.pid").exists()


@pytest.mark.asyncio
async def test_equalizer_cleanup_stale_process_edges(tmp_path, monkeypatch):
    mgr = _make_eq_manager(tmp_path)
    target = tmp_path / "target"
    target.write_text("999999", encoding="utf-8")
    link = tmp_path / "eq.pid"
    link.symlink_to(target)
    await mgr.cleanup_stale_process()
    assert link.is_symlink()

    link.unlink()
    link.write_text("999999", encoding="utf-8")
    monkeypatch.setattr(mgr, "_fallback_to_hardware_sink", AsyncMock())
    monkeypatch.setattr(os, "kill", lambda *_a: (_ for _ in ()).throw(ProcessLookupError()))

    real_open = open

    def _fake_open(path, mode="r", *a, **kw):
        if str(path) == "/proc/999999/cmdline":
            import io

            conf = os.path.abspath(mgr.conf_path).encode("utf-8")
            return io.BytesIO(b"pipewire\x00-c\x00" + conf + b"\x00")
        return real_open(path, mode, *a, **kw)

    monkeypatch.setattr("builtins.open", _fake_open)
    await mgr.cleanup_stale_process()
    assert not link.exists()


@pytest.mark.asyncio
async def test_equalizer_wait_discover_apply_and_start_errors(tmp_path, monkeypatch):
    mgr = _make_eq_manager(tmp_path)
    proc = SimpleNamespace(poll=lambda: None, pid=1234, wait=lambda: 0, terminate=lambda: None, kill=lambda: None)
    mgr._process = proc

    monkeypatch.setattr(
        equalizer,
        "_exec",
        AsyncMock(return_value=SimpleNamespace(returncode=0, stdout="other_sink\n")),
    )
    assert await mgr._wait_for_eq_sink(timeout_s=0.01) is False

    monkeypatch.setattr(equalizer, "_exec", AsyncMock(side_effect=RuntimeError("boom")))
    assert await mgr._discover_node_id() is None

    mgr._node_id = 42
    assert await mgr._apply_pw_cli_params([0.0] * 10) is False

    mgr._process = None
    assert await mgr._apply_pw_cli_params([0.0] * 10) is False

    mgr_rel = equalizer.EqualizerManager(
        SimpleNamespace(_settings={}, _process=None),
        conf_path="rel_eq.conf",
        pid_path=str(tmp_path / "rel.pid"),
    )
    monkeypatch.setattr(equalizer, "atomic_write_bytes", lambda *_a, **_kw: None)
    monkeypatch.setattr(mgr_rel, "_fallback_to_hardware_sink", AsyncMock())
    monkeypatch.setattr(subprocess, "Popen", lambda *_a, **_kw: (_ for _ in ()).throw(OSError("no pipewire")))
    res = await mgr_rel._start_process([1.0] * 10)
    assert res["ok"] is False
    assert "Failed to spawn" in res["error"]

    mgr._target_hardware_sink = "hw_sink"
    assert await mgr._resolve_hardware_sink() == "hw_sink"

    mgr._target_hardware_sink = None
    monkeypatch.setattr(equalizer, "_exec", AsyncMock(side_effect=RuntimeError("fail")))
    assert await mgr._resolve_hardware_sink() == "@DEFAULT_SINK@"


@pytest.mark.asyncio
async def test_equalizer_preset_bands_and_apply_paths(tmp_path, monkeypatch):
    mgr = _make_eq_manager(tmp_path, {"eq_preset": "bogus", "eq_custom_bands": [2.0] * 10})
    assert mgr._resolve_preset_bands("custom") == [2.0] * 10
    mgr._bt_profile_bands = [3.0] * 10
    assert mgr._resolve_preset_bands("custom") == [3.0] * 10
    mgr._ephemeral_preset = "custom"
    mgr._ephemeral_bands = [4.0] * 10
    assert mgr._resolve_preset_bands("custom") == [4.0] * 10

    monkeypatch.setattr(mgr, "_fallback_to_hardware_sink", AsyncMock())
    monkeypatch.setattr(mgr, "stop", AsyncMock())
    monkeypatch.setattr(mgr, "_apply_pw_cli_params", AsyncMock(return_value=True))
    monkeypatch.setattr(mgr, "_route_librespot_to_sink", AsyncMock(return_value=True))
    monkeypatch.setattr(mgr, "_route_eq_output_to_sink", AsyncMock(return_value=True))

    mgr._process = SimpleNamespace(poll=lambda: None)
    assert await mgr._ensure_started_locked([0.0] * 10) is None
    mgr._target_hardware_sink = "hw_sink"
    res = await mgr.apply_preset("bass")
    assert res["ok"] is True

    res_flat_active = await mgr.apply_preset("flat")
    assert res_flat_active == {"ok": True, "preset": "flat", "bypassed": True}

    mgr._process = None
    res_flat_inactive = await mgr.apply_preset("flat")
    assert res_flat_inactive == {"ok": True, "preset": "flat", "bypassed": True}

    monkeypatch.setattr(mgr, "_start_process", AsyncMock(return_value={"ok": False, "error": "nope"}))
    assert (await mgr._ensure_started_locked([1.0] * 10))["ok"] is False

    monkeypatch.setattr(mgr, "_start_process", AsyncMock(return_value={"ok": True}))
    assert (await mgr.apply_ephemeral_preset("global"))["ok"] is True
    assert (await mgr.apply_ephemeral_preset("nope"))["ok"] is False

    mgr._ephemeral_preset = "bass"
    mgr._bt_profile_preset = None
    mgr._bt_profile_bands = None
    res_clear = await mgr.clear_ephemeral_override()
    assert res_clear["preset"] == "flat"

    mgr._preview_active = True
    res_cp = await mgr.clear_preview()
    assert res_cp["preset"] == "flat"


@pytest.mark.asyncio
async def test_equalizer_preview_set_bands_sink_change_and_stop(tmp_path, monkeypatch):
    mgr = _make_eq_manager(tmp_path, {"eq_preset": "flat"})

    async def _slow_start(_bands):
        mgr._eq_seq += 1
        return {"ok": False, "error": "boom"}

    monkeypatch.setattr(mgr, "_ensure_started_locked", _slow_start)
    res_prev = await mgr.preview_bands([1.0] * 10)
    assert res_prev["ok"] is False

    mgr._preview_active = True

    async def _cancel_start(_bands):
        mgr._preview_active = False
        return None

    monkeypatch.setattr(mgr, "_ensure_started_locked", _cancel_start)
    res_prev_cancel = await mgr.preview_bands([1.0] * 10)
    assert res_prev_cancel["cancelled"] is True

    mgr._pending_bands = None
    monkeypatch.setattr(asyncio, "sleep", AsyncMock())
    await mgr._throttled_pw_cli_flush()
    assert mgr._pending_bands is None

    async def _set_override_during_start(_bands):
        mgr._ephemeral_preset = "bass"
        return None

    mgr._ephemeral_preset = None
    monkeypatch.setattr(equalizer, "spawn_supervised", lambda *_a, **_kw: None)
    monkeypatch.setattr(mgr, "_ensure_started_locked", _set_override_during_start)
    res_sb = await mgr.set_bands([1.0] * 10)
    assert res_sb["deferred_by_game_override"] is True

    mgr._ephemeral_preset = None
    async with mgr._lock:
        pass

    orig_lock = mgr._lock

    class _FlipLock:
        async def __aenter__(self):
            mgr._ephemeral_preset = "bass"
            return await orig_lock.__aenter__()

        async def __aexit__(self, *args):
            return await orig_lock.__aexit__(*args)

    mgr._lock = _FlipLock()
    res_sb2 = await mgr.set_bands([2.0] * 10)
    assert res_sb2["deferred_by_game_override"] is True
    mgr._lock = orig_lock
    mgr._ephemeral_preset = None

    assert (await mgr.on_sink_changed("bad sink;"))["ok"] is False

    monkeypatch.setattr(mgr, "_route_librespot_to_sink", AsyncMock(return_value=True))
    monkeypatch.setattr(mgr, "_route_eq_output_to_sink", AsyncMock(return_value=True))
    res_sc_off = await mgr.on_sink_changed("sink_a")
    assert res_sc_off == {"ok": True, "isolated": False}

    mgr._process = SimpleNamespace(poll=lambda: None)
    mgr._config_target_sink = "sink_a"
    monkeypatch.setattr(mgr, "stop", AsyncMock())
    monkeypatch.setattr(mgr, "_start_process", AsyncMock(return_value={"ok": False, "error": "fail"}))
    res_sc_fail = await mgr.on_sink_changed("sink_b")
    assert res_sc_fail["ok"] is False

    mgr._process = SimpleNamespace(poll=lambda: None)
    mgr._config_target_sink = "sink_a"
    monkeypatch.setattr(mgr, "_start_process", AsyncMock(return_value={"ok": True}))
    res_sc_ok = await mgr.on_sink_changed("sink_b")
    assert res_sc_ok == {"ok": True, "isolated": True, "restarted": True}

    mgr.plugin._settings["eq_preset"] = "flat"
    assert await mgr.route_librespot_to_eq() is False
    mgr.plugin._settings["eq_preset"] = "bass"
    mgr._process = SimpleNamespace(poll=lambda: None)
    assert await mgr.route_librespot_to_eq() is True


@pytest.mark.asyncio
async def test_equalizer_stop_kill_fallback_pid_one(tmp_path, monkeypatch):
    mgr = _make_eq_manager(tmp_path)
    killed = []
    fake_proc = SimpleNamespace(
        pid=1,
        poll=lambda: None,
        terminate=lambda: None,
        kill=lambda: killed.append("kill"),
        wait=lambda: 0,
    )
    mgr._process = fake_proc
    monkeypatch.setattr(equalizer, "_exec", AsyncMock(side_effect=RuntimeError("timeout")))
    await mgr.stop()
    assert killed == ["kill"]


# ── dock.py ──────────────────────────────────────────────────────────────────


def test_dock_helpers_and_detailed_sinks_errors(monkeypatch):
    assert dock.classify_sink("") == "internal"
    assert dock.parse_pactl_sinks_detailed("") == []

    monkeypatch.setattr(dock, "_build_deck_command", lambda cmd: (cmd, {}))
    monkeypatch.setattr(subprocess, "run", lambda *_a, **_kw: (_ for _ in ()).throw(OSError("no pactl")))
    monkeypatch.setattr(
        dock,
        "_get_pactl_sinks",
        lambda: [{"name": "", "description": "empty"}, {"name": dock.EQ_SINK_NAME, "description": "eq"}],
    )
    sinks, default_sink = dock.get_detailed_sinks()
    assert sinks == []
    assert default_sink == ""

    assert dock.select_dock_target([{"name": "alsa_output.pci-hdmi", "kind": "hdmi"}], "missing") is None


@pytest.mark.asyncio
async def test_dock_terminate_stop_debounce_and_settings(monkeypatch):
    plugin = SimpleNamespace(_settings={})
    sw = dock.DockAudioSwitcher(plugin)

    await sw._terminate_proc(None)

    done_proc = SimpleNamespace(returncode=0, terminate=MagicMock(), kill=MagicMock(), wait=AsyncMock())
    await sw._terminate_proc(done_proc)
    done_proc.terminate.assert_not_called()

    stuck_proc = SimpleNamespace(
        returncode=None,
        terminate=MagicMock(),
        kill=MagicMock(side_effect=OSError("cant kill")),
        wait=AsyncMock(side_effect=TimeoutError()),
    )
    await sw._terminate_proc(stuck_proc)
    stuck_proc.kill.assert_called_once()

    err_proc = SimpleNamespace(
        returncode=None,
        terminate=MagicMock(side_effect=RuntimeError("unexpected")),
        kill=MagicMock(),
        wait=AsyncMock(),
    )
    await sw._terminate_proc(err_proc)
    err_proc.terminate.assert_called_once()

    sw._proc = done_proc
    sw._debounce_task = asyncio.create_task(asyncio.Event().wait())
    sw._monitor_task = asyncio.create_task(asyncio.Event().wait())
    await sw.stop()
    assert sw._debounce_task is None
    assert sw._monitor_task is None

    captured_coros = []

    def _capture_spawn(_owner, _name, fn):
        task = asyncio.create_task(fn())
        captured_coros.append(task)
        return task

    monkeypatch.setattr(dock, "spawn_supervised", _capture_spawn)
    monkeypatch.setattr(asyncio, "sleep", AsyncMock())
    monkeypatch.setattr(sw, "evaluate_now", AsyncMock(side_effect=RuntimeError("eval boom")))
    sw._schedule_debounced_evaluate()
    await asyncio.gather(*captured_coros)
    assert sw._status == "idle"

    await sw.on_settings_changed("dock_auto_switch_enabled", False)
    assert sw._status == "disabled"


@pytest.mark.asyncio
async def test_dock_restore_playing_transitions_and_evaluate(monkeypatch):
    plugin = SimpleNamespace(
        _settings={
            "dock_auto_switch_enabled": True,
            "dock_target_sink": "auto",
            "dock_respect_bluetooth": False,
            "bit_perfect_clock": False,
            "auto_pause_on_sink_loss": True,
        },
        _poll_play_state=None,
        _is_playing=lambda: (_ for _ in ()).throw(RuntimeError("bad")),
        control_playback=AsyncMock(side_effect=RuntimeError("pause fail")),
        _bt_profile_manager=SimpleNamespace(on_sink_state_changed=AsyncMock(side_effect=RuntimeError("bt fail"))),
    )
    sw = dock.DockAudioSwitcher(plugin)
    monkeypatch.setattr(dock.volume, "set_audio_sink", AsyncMock(return_value={"ok": True}))
    monkeypatch.setattr(dock.volume, "configure_pipewire_clock", AsyncMock())
    monkeypatch.setattr(dock.decky, "emit", AsyncMock())

    await sw._restore_pre_dock([], dock.EQ_SINK_NAME, skip_pause=True)
    assert sw._status == "idle"

    assert sw._is_plugin_playing() is False
    plugin._is_playing = True
    assert sw._is_plugin_playing() is True

    sw._known_sink_names = {"alsa_output.usb-old"}
    sw._active_sink = "alsa_output.usb-old"
    sinks_now = [{"name": "", "kind": "usb"}, {"name": "alsa_output.pci-internal", "kind": "internal"}]
    paused = await sw._handle_sink_transitions(sinks_now, "", plugin._settings)
    assert paused is False

    monkeypatch.setattr(dock, "_exec", AsyncMock(side_effect=RuntimeError("exec fail")))
    await sw.evaluate_now()

    usb_sink = {"name": "alsa_output.usb-dac", "description": "USB DAC", "kind": "usb"}
    monkeypatch.setattr(dock, "_exec", AsyncMock(return_value=([usb_sink], "")))
    sw._docked_sink = "alsa_output.usb-dac"
    plugin._equalizer_manager = SimpleNamespace(is_active=True, _target_hardware_sink="alsa_output.usb-dac")
    await sw.evaluate_now()
    assert sw._status == "docked"

    sw._docked_sink = None
    plugin._equalizer_manager = None
    await sw.evaluate_now()
    assert sw._status == "docked"
    dock.volume.configure_pipewire_clock.assert_awaited()


@pytest.mark.asyncio
async def test_dock_tv_hardware_context_edges(monkeypatch):
    ctx_tuple = dock.build_tv_hardware_context([], power_state=(False, False), hardware_label="Local Device")
    assert ctx_tuple["is_steam_machine"] is True
    ctx_none = dock.build_tv_hardware_context([], power_state=None, hardware_label="Steam Deck")
    assert ctx_none["is_steam_machine"] is False

    from py_modules.domains.playback import controls
    from py_modules.features import eco

    monkeypatch.setattr(dock, "_exec", AsyncMock(return_value=([], "")))
    monkeypatch.setattr(controls, "detect_host_hardware_label", lambda: "Steam Deck")
    monkeypatch.setattr(eco, "read_power_supply_state", lambda: (_ for _ in ()).throw(OSError("no sysfs")))
    res = await dock.get_tv_hardware_context(SimpleNamespace())
    assert res["hardware_label"] == "Steam Deck"


# ── cutscene.py ──────────────────────────────────────────────────────────────


def test_cutscene_terminate_and_is_playing_edges():
    det = cutscene.CutsceneDetector(SimpleNamespace(_settings={}, _is_playing=True))
    assert det._is_playing() is True

    poll_err_proc = SimpleNamespace(
        poll=MagicMock(side_effect=RuntimeError("poll err")),
        terminate=MagicMock(),
        wait=MagicMock(),
    )
    det._terminate_proc(poll_err_proc)
    poll_err_proc.terminate.assert_called_once()

    term_err_proc = SimpleNamespace(
        poll=lambda: None,
        terminate=MagicMock(side_effect=RuntimeError("term err")),
        wait=MagicMock(),
    )
    det._terminate_proc(term_err_proc)
    term_err_proc.terminate.assert_called_once()


@pytest.mark.asyncio
async def test_cutscene_monitor_loop_and_fader_helpers(monkeypatch):
    pause_calls = []
    resume_calls = []
    duck_calls = []
    plugin = SimpleNamespace(
        _settings={
            "cutscene_auto_pause_enabled": True,
            "cutscene_threshold_db": -60.0,
            "cutscene_hold_ms": 0,
            "cutscene_resume_ms": 0,
            "cutscene_action": "duck",
        },
        _volume_fader=SimpleNamespace(set_duck_reason=lambda r, a: duck_calls.append((r, a))),
        control_playback=lambda action: pause_calls.append(1) if action == "pause" else resume_calls.append(1),
    )
    det = cutscene.CutsceneDetector(plugin)

    monkeypatch.setattr(cutscene, "_build_deck_command", lambda cmd: (cmd, {}))
    monkeypatch.setattr(cutscene.asyncio, "sleep", AsyncMock())
    monkeypatch.setattr(det, "_terminate_proc", lambda _p: None)

    id_seq = iter([[], [7]])

    async def _fake_ids():
        return next(id_seq, [7])

    monkeypatch.setattr(det, "_query_game_sink_input_ids", _fake_ids)

    loud_chunk = b"\x00\x40" * cutscene.WINDOW_SAMPLES
    chunks = iter([loud_chunk, b""])

    class _FakeStdout:
        async def read(self, _n):
            chunk = next(chunks, b"")
            if not chunk:
                det._running = False
            return chunk

    class _FakePopen:
        stdout = _FakeStdout()
        pid = 555
        returncode = 0

        def poll(self):
            return None

        async def wait(self):
            return 0

    monkeypatch.setattr(cutscene.asyncio, "create_subprocess_exec", AsyncMock(return_value=_FakePopen()))

    # Wrap _set_duck so sync set_duck_reason works and test cleanup path
    async def _sync_safe_duck(active: bool) -> None:
        duck_calls.append(("duck", active))

    monkeypatch.setattr(det, "_set_duck", _sync_safe_duck)
    det._running = True
    await det._monitor_loop()
    assert ("duck", True) in duck_calls
    assert ("duck", False) in duck_calls

    # Disable mid-loop branch
    chunks2 = iter([loud_chunk])
    id_seq2 = iter([[7]])

    async def _next_ids():
        return next(id_seq2, [7])

    monkeypatch.setattr(det, "_query_game_sink_input_ids", _next_ids)

    class _FakeStdout2:
        async def read(self, _n):
            plugin._settings["cutscene_auto_pause_enabled"] = False
            return next(chunks2, b"")

    class _FakePopen2:
        stdout = _FakeStdout2()
        pid = 556
        returncode = 0

        async def wait(self):
            return 0

    monkeypatch.setattr(cutscene.asyncio, "create_subprocess_exec", AsyncMock(return_value=_FakePopen2()))
    det._running = True
    await det._monitor_loop()
    assert det._running is False

    # _set_duck with fader lacking all duck methods
    det2 = cutscene.CutsceneDetector(SimpleNamespace(_settings={}, _volume_fader=SimpleNamespace()))
    await det2._set_duck(True)
    await det2._call_plugin_pause()
    await det2._call_plugin_resume()

    # _set_duck with set_duck_reason
    seen = []
    det3 = cutscene.CutsceneDetector(
        SimpleNamespace(
            _settings={},
            _volume_fader=SimpleNamespace(set_duck_reason=AsyncMock(side_effect=lambda r, a: seen.append((r, a)))),
        )
    )
    await det3._set_duck(True)
    assert seen == [("cutscene", True)]

    # Sync pause / resume
    det4 = cutscene.CutsceneDetector(plugin)
    await det4._call_plugin_pause()
    await det4._call_plugin_resume()
    assert pause_calls == [1]
    assert resume_calls == [1]


# ── ha_emitter.py ────────────────────────────────────────────────────────────


def test_ha_emitter_validation_and_packet_edges(tmp_path, monkeypatch):
    with pytest.raises(ValueError, match="not RFC1918"):
        ha_emitter._validate_host_scope("8.8.8.8", allow_non_local=False)

    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *_a, **_kw: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("not-an-ip", 80))],
    )
    with pytest.raises(ValueError, match="invalid"):
        ha_emitter._check_resolved_host("example.local", 80, allow_non_local=False)

    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *_a, **_kw: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.168.1.10", 80))],
    )
    ha_emitter._check_resolved_host("ha.local", 80, allow_non_local=False)

    pkt = ha_emitter.build_mqtt_connect_packet("cid", username="user", password="")
    assert pkt[0] == 0x10

    with pytest.raises(ValueError, match="bytes"):
        ha_emitter.build_mqtt_publish_packet("deckify/events", "not-bytes")  # type: ignore[arg-type]

    secrets_file = tmp_path / "ha_secrets.json"
    secrets_file.write_text("[1, 2, 3]", encoding="utf-8")
    em = ha_emitter.HomeAssistantEmitter(secrets_path=str(secrets_file))
    assert em.load_secrets()["webhook_token"] == ""

    secrets_file.write_text("{bad json", encoding="utf-8")
    assert em.load_secrets()["webhook_token"] == ""

    saved = em.save_secrets(webhook_token="tok", mqtt_username="u")
    assert saved["mqtt_username"] == "u"


def test_ha_emitter_sync_send_errors(monkeypatch):
    monkeypatch.setattr(
        ha_emitter,
        "_check_resolved_host",
        lambda *_a, **_kw: (_ for _ in ()).throw(ValueError("blocked")),
    )
    wh_res = ha_emitter.HomeAssistantEmitter._send_webhook_sync("http://ha.local/hook", {"event": "test"})
    assert wh_res["ok"] is False
    assert "blocked" in wh_res["error"]

    mqtt_res = ha_emitter.HomeAssistantEmitter._send_mqtt_sync("ha.local", 1883, "t", {"event": "test"})
    assert mqtt_res["ok"] is False
    assert "blocked" in mqtt_res["error"]

    monkeypatch.setattr(ha_emitter, "_check_resolved_host", lambda *_a, **_kw: None)

    class _RefusedSock:
        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return False

        def settimeout(self, _t):
            pass

        def sendall(self, _b):
            pass

        def recv(self, _n):
            return b"\x20\x02\x00\x05"

    monkeypatch.setattr(socket, "create_connection", lambda *_a, **_kw: _RefusedSock())
    refused = ha_emitter.HomeAssistantEmitter._send_mqtt_sync("192.168.1.5", 1883, "t", {"event": "test"})
    assert refused["ok"] is False
    assert "refused" in refused["error"]

    monkeypatch.setattr(socket, "create_connection", lambda *_a, **_kw: (_ for _ in ()).throw(OSError("down")))
    os_err = ha_emitter.HomeAssistantEmitter._send_mqtt_sync("192.168.1.5", 1883, "t", {"event": "test"})
    assert os_err["ok"] is False
    assert "down" in os_err["error"]


@pytest.mark.asyncio
async def test_ha_emitter_dispatch_debounce_and_test(tmp_path, monkeypatch):
    em = ha_emitter.HomeAssistantEmitter(secrets_path=str(tmp_path / "ha.json"), debounce_sec=0.1)
    assert (await em._dispatch_payload({"event": "test"}, {}))["ok"] is False

    test_res = await em.emit_test(settings=None)
    assert test_res["ok"] is False

    captured = []

    def _capture(_owner, _name, fn):
        t = asyncio.create_task(fn())
        captured.append(t)
        return t

    monkeypatch.setattr(ha_emitter, "spawn_supervised", _capture)
    monkeypatch.setattr(asyncio, "sleep", AsyncMock())
    monkeypatch.setattr(em, "_dispatch_payload", AsyncMock(return_value={"ok": True}))

    await em.emit_event("volume_change", {"volume": 50}, settings={"ha_enabled": True})
    em._pending_volume_payload = None
    await asyncio.gather(*captured)
    with contextlib.suppress(urllib.error.URLError):
        pass
    assert em._pending_volume_payload is None
