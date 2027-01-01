"""Round 5 unit coverage tests for spectrum, dock, equalizer, cutscene, and ha_emitter."""

from __future__ import annotations

import asyncio
import json
import os
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.features import cutscene, dock, equalizer, ha_emitter, spectrum


def _make_coro_close_emit():
    """Return a fake decky.emit that returns a coroutine (to test async emit path)."""
    calls = []

    async def _coro(event, payload):
        calls.append((event, payload))

    def _emit(event, payload):
        return _coro(event, payload)

    return _emit, calls


# ── spectrum.py ──────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_spectrum_pactl_nonzero_and_empty_stdout(monkeypatch):
    proc = SimpleNamespace(returncode=1, communicate=AsyncMock(return_value=(b"", b"")))
    monkeypatch.setattr(spectrum, "_build_deck_command", lambda cmd: (cmd, {}))
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=proc))
    out = await spectrum._get_pactl_sink_inputs_stdout()
    assert out == ""


@pytest.mark.asyncio
async def test_spectrum_emit_spawn_none_and_done_exception(monkeypatch):
    plugin = SimpleNamespace(_settings={"tv_visualizer_enabled": True}, _poll_play_state="playing")
    analyzer = spectrum.SpectrumAnalyzer(plugin)

    fake_emit, _ = _make_coro_close_emit()
    created_coros = []

    def _capture_coro(event, payload):
        c = fake_emit(event, payload)
        created_coros.append(c)
        return c

    monkeypatch.setattr(spectrum.decky, "emit", _capture_coro)
    monkeypatch.setattr(spectrum, "spawn_supervised", lambda *a, **kw: None)
    analyzer._emit([0.1] * spectrum.NUM_BANDS, True, "playing")
    for c in created_coros:
        c.close()

    class _BadTask:
        def cancelled(self):
            return False

        def exception(self):
            raise RuntimeError("boom")

    analyzer._on_emit_done(_BadTask())
    assert analyzer._active is False


@pytest.mark.asyncio
async def test_spectrum_evaluate_state_already_running_and_stop_error(monkeypatch):
    plugin = SimpleNamespace(_settings={"tv_visualizer_enabled": True}, _poll_play_state="playing")
    analyzer = spectrum.SpectrumAnalyzer(plugin)
    emitted = []
    monkeypatch.setattr(spectrum.decky, "emit", lambda e, p: emitted.append((e, p)))

    blocker = asyncio.create_task(asyncio.Event().wait())
    analyzer._tv_open = True
    analyzer._task = blocker
    await analyzer._evaluate_state_locked()
    assert analyzer._task is blocker
    blocker.cancel()
    with pytest.raises(asyncio.CancelledError):
        await blocker

    class _BoomTask:
        def done(self):
            return False

        def cancel(self):
            pass

        def __await__(self):
            raise RuntimeError("unexpected")
            yield  # pragma: no cover -- generator marker

    analyzer._task = _BoomTask()
    await analyzer._stop_locked(reason="closed")
    assert analyzer._task is None
    assert emitted and emitted[-1][1]["reason"] == "closed"


@pytest.mark.asyncio
async def test_spectrum_capture_loop_eq_recheck_timeout_and_rate_limit(monkeypatch):
    plugin = SimpleNamespace(_settings={"tv_visualizer_enabled": True}, _poll_play_state="playing")
    analyzer = spectrum.SpectrumAnalyzer(plugin)
    analyzer._active = True
    emitted = []
    monkeypatch.setattr(spectrum.decky, "emit", lambda e, p: emitted.append((e, p)))
    monkeypatch.setattr(spectrum.shutil, "which", lambda _name: "/usr/bin/parec")
    monkeypatch.setattr(spectrum, "_build_deck_command", lambda cmd: (cmd, {}))

    pactl_calls = {"n": 0}

    async def _fake_pactl():
        pactl_calls["n"] += 1
        return "Sink Input #7\n"

    monkeypatch.setattr(spectrum, "_get_pactl_sink_inputs_stdout", _fake_pactl)

    def _fake_resolve(_stdout, pids=None, include_eq_output=False):
        if pactl_calls["n"] == 1:
            return ["7"] if include_eq_output else []
        if not include_eq_output:
            analyzer._active = False
            return ["8"]
        return []

    monkeypatch.setattr(spectrum, "resolve_spotify_sink_input_ids", _fake_resolve)
    monkeypatch.setattr(asyncio, "sleep", AsyncMock(return_value=None))

    mono = iter([0.0, 2.0, 2.0, 2.0])
    monkeypatch.setattr(spectrum.time, "monotonic", lambda: next(mono, 2.0))

    class _FakeStdout:
        def __init__(self):
            self.n = 0

        async def readexactly(self, _count):
            self.n += 1
            if self.n == 1:
                raise TimeoutError()
            analyzer._active = False
            raise asyncio.IncompleteReadError(b"", 1)

    fake_proc = SimpleNamespace(returncode=None, stdout=_FakeStdout(), terminate=lambda: None, kill=lambda: None)
    fake_proc.wait = AsyncMock(return_value=0)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))

    # Case 1: EQ fallback recheck sees direct ID and breaks cleanly.
    await analyzer._capture_loop()
    assert pactl_calls["n"] >= 2

    # Case 2: Outer exception when already inactive does not emit error payload.
    emitted.clear()
    analyzer._active = True

    async def _raise_and_deactivate():
        analyzer._active = False
        raise RuntimeError("loop crash")

    monkeypatch.setattr(spectrum, "_get_pactl_sink_inputs_stdout", _raise_and_deactivate)
    await analyzer._capture_loop()
    assert emitted == []

    # Case 3: Rate-limit skip & TimeoutError when inactive and when decayed == _last_bands.
    analyzer._active = True
    analyzer._last_bands = [0.0] * spectrum.NUM_BANDS
    analyzer._last_emit_ts = 100.0
    read_calls = {"n": 0}

    class _RateLimitStdout:
        async def readexactly(self, count):
            read_calls["n"] += 1
            if read_calls["n"] == 1:
                return b"\x00" * count
            if read_calls["n"] == 2:
                raise TimeoutError()
            analyzer._active = False
            raise TimeoutError()

    monkeypatch.setattr(spectrum.time, "monotonic", lambda: 100.0)
    monkeypatch.setattr(spectrum, "_get_pactl_sink_inputs_stdout", AsyncMock(return_value="s"))
    monkeypatch.setattr(spectrum, "resolve_spotify_sink_input_ids", lambda *a, **kw: ["5"])
    proc2 = SimpleNamespace(returncode=None, stdout=_RateLimitStdout(), terminate=lambda: None, kill=lambda: None)
    proc2.wait = AsyncMock(return_value=0)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=proc2))
    await analyzer._capture_loop()
    assert read_calls["n"] == 3


# ── dock.py ──────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_dock_debounced_error_and_monitor_loop_branches(monkeypatch):
    plugin = SimpleNamespace(_settings={"dock_auto_switch_enabled": True})
    sw = dock.DockAudioSwitcher(plugin)

    captured = {}

    def _capture_spawn(_self, _name, fn):
        captured["fn"] = fn
        return SimpleNamespace(done=lambda: False, cancel=lambda: None)

    monkeypatch.setattr(dock, "spawn_supervised", _capture_spawn)
    monkeypatch.setattr(asyncio, "sleep", AsyncMock(return_value=None))
    monkeypatch.setattr(sw, "evaluate_now", AsyncMock(side_effect=RuntimeError("eval boom")))
    sw._schedule_debounced_evaluate()
    await captured["fn"]()

    # Monitor loop: non-matching line ignored, self._proc already None on exit, CancelledError breaks.
    monkeypatch.setattr(dock.shutil, "which", lambda _n: "/usr/bin/pactl")
    monkeypatch.setattr(dock, "_build_deck_command", lambda cmd: (cmd, {}))
    lines = iter([b"Event 'change' on client #1\n", b""])

    class _FakeStdout:
        async def readline(self):
            val = next(lines)
            if val == b"":
                sw._running = False
                sw._proc = None
            return val

    fake_proc = SimpleNamespace(stdout=_FakeStdout(), returncode=0, terminate=lambda: None, kill=lambda: None)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))
    sw._running = True
    await sw._monitor_loop()
    assert sw._running is False

    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(side_effect=asyncio.CancelledError()))
    sw._running = True
    await sw._monitor_loop()
    assert sw._running is False


@pytest.mark.asyncio
async def test_dock_manual_override_settings_off_sink_labels_and_playing(monkeypatch):
    eq_mgr = SimpleNamespace(is_active=True, _target_hardware_sink=dock.EQ_SINK_NAME)
    plugin = SimpleNamespace(
        _settings={"dock_auto_switch_enabled": True, "dock_pause_on_undock": False},
        _equalizer_manager=eq_mgr,
        _is_playing=lambda: True,
    )
    sw = dock.DockAudioSwitcher(plugin)

    # on_manual_sink_selected no-op when not docked.
    sw.on_manual_sink_selected("alsa_output.pci-0000_00_1f.3.analog-stereo")
    assert sw._status == "idle"

    # on_settings_changed disables cleanly when not docked.
    sw._dock_session_sink = "usb-1"
    sw._pre_dock_sink = "internal-1"
    sw._manual_override = True
    await sw.on_settings_changed("dock_auto_switch_enabled", False)
    assert sw._status == "disabled"
    assert sw._dock_session_sink is None

    # _capture_pre_dock_sink ignores virtual EQ sinks.
    assert sw._capture_pre_dock_sink(dock.EQ_SINK_NAME) is None

    # _resolve_sink_label fallback returns sink_name.
    assert sw._resolve_sink_label("missing-sink", [{"name": "other", "description": "Other"}]) == "missing-sink"

    # _restore_pre_dock falls back to @DEFAULT_SINK@ when default_sink is virtual EQ.
    emitted = []
    monkeypatch.setattr(dock.volume, "set_audio_sink", AsyncMock(return_value={"ok": True}))
    monkeypatch.setattr(dock.volume, "configure_pipewire_clock", AsyncMock(return_value=True))
    monkeypatch.setattr(dock.decky, "emit", AsyncMock(side_effect=lambda e, p: emitted.append(p)))
    await sw._restore_pre_dock([], dock.EQ_SINK_NAME, skip_pause=True)
    assert emitted[-1]["sink"] == "@DEFAULT_SINK@"

    # _is_plugin_playing callable True and raising False.
    assert sw._is_plugin_playing() is True

    def _boom_playing():
        raise RuntimeError("broken")

    plugin._is_playing = _boom_playing
    assert sw._is_plugin_playing() is False

    # _resolve_current_active_sink returns None when eq_mgr hw is virtual EQ and default is virtual EQ.
    assert sw._resolve_current_active_sink(dock.EQ_SINK_NAME) is None


@pytest.mark.asyncio
async def test_dock_handle_sink_transitions_and_external_move(monkeypatch):
    eq_mgr = SimpleNamespace(is_active=True, _target_hardware_sink="alsa_output.pci-other")
    plugin = SimpleNamespace(
        _settings={"dock_auto_switch_enabled": True, "dock_target_sink": "auto"},
        _equalizer_manager=eq_mgr,
    )
    sw = dock.DockAudioSwitcher(plugin)
    sw._active_sink = "existing-sink"
    sinks = [{"name": "alsa_output.usb-dac", "description": "USB DAC", "kind": "usb"}]
    paused = await sw._handle_sink_transitions(sinks, "alsa_output.usb-dac", plugin._settings)
    assert paused is False
    assert sw._active_sink == "existing-sink"

    # Already known sink is skipped in added_names loop.
    paused2 = await sw._handle_sink_transitions(sinks, "alsa_output.usb-dac", plugin._settings)
    assert paused2 is False

    # evaluate_now detects external SteamOS move when EQ tracks different hardware sink.
    sw._docked_sink = "alsa_output.usb-dac"
    sw._pre_dock_sink = "alsa_output.internal"
    monkeypatch.setattr(dock, "_exec", AsyncMock(return_value=(sinks, "alsa_output.usb-dac")))
    await sw.evaluate_now()
    assert sw._status == "manual_override"
    assert sw._manual_override is True

    # evaluate_now stays docked when EQ hw matches docked sink.
    sw._manual_override = False
    sw._docked_sink = "alsa_output.usb-dac"
    eq_mgr._target_hardware_sink = "alsa_output.usb-dac"
    await sw.evaluate_now()
    assert sw._status == "docked"


# ── equalizer.py ─────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_equalizer_parse_pid_and_bt_override(monkeypatch, tmp_path):
    assert equalizer.parse_eq_node_id(json.dumps(["not-a-dict", {"type": "PipeWire:Interface:Node", "id": 7}])) is None

    plugin = SimpleNamespace(_settings={"eq_preset": "flat", "eq_custom_bands": [0.0] * 10})
    mgr = equalizer.EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"))
    monkeypatch.setattr(mgr, "apply_preset", AsyncMock(return_value={"ok": True}))
    ok = await mgr.set_bt_profile_override(None, None, preamp_mode="manual", preamp_db=-3.0)
    assert ok is True

    # _write_pid with bare filename (empty dirname) and _clear_pid / cleanup with empty pid_path.
    monkeypatch.chdir(tmp_path)
    mgr.pid_path = "eq.pid"
    mgr._write_pid(12345)
    assert (tmp_path / "eq.pid").read_text(encoding="utf-8") == "12345"

    mgr.pid_path = ""
    mgr._clear_pid()
    await mgr.cleanup_stale_process()
    assert mgr.pid_path == ""


@pytest.mark.asyncio
async def test_equalizer_wait_discover_params_preview_and_sink_changed(monkeypatch, tmp_path):
    plugin = SimpleNamespace(_settings={"eq_preset": "flat", "eq_custom_bands": [0.0] * 10})
    mgr = equalizer.EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"))
    mgr._process = SimpleNamespace(poll=lambda: None, pid=99999)

    monkeypatch.setattr(asyncio, "sleep", AsyncMock(return_value=None))
    monkeypatch.setattr(equalizer, "_exec", AsyncMock(side_effect=RuntimeError("pactl fail")))
    monkeypatch.setattr(mgr, "_deck_cmd", lambda args: (args, {}))
    assert await mgr._wait_for_eq_sink(timeout_s=0.05) is False

    monkeypatch.setattr(equalizer, "_exec", AsyncMock(return_value=SimpleNamespace(returncode=1, stdout="")))
    assert await mgr._discover_node_id() is None
    assert await mgr._apply_pw_cli_params([1.0] * 10) is False

    # Invalid preset returns error.
    bad = await mgr.apply_preset("nonexistent_preset")
    assert bad["ok"] is False

    # route_librespot_to_eq returns False on flat preset.
    assert await mgr.route_librespot_to_eq() is False

    # preview_bands cancelled when _eq_seq advances during _ensure_started_locked.
    async def _bump_seq(_bands):
        mgr._eq_seq += 1
        return None

    monkeypatch.setattr(mgr, "_ensure_started_locked", _bump_seq)
    res_prev = await mgr.preview_bands([2.0] * 10)
    assert res_prev.get("cancelled") is True

    # set_bands deferred by game override when override appears inside lock.
    monkeypatch.setattr(mgr, "_debounced_save_settings", AsyncMock(return_value=None))

    async def _set_override(_bands):
        mgr._ephemeral_preset = "bass"
        return None

    monkeypatch.setattr(mgr, "_ensure_started_locked", _set_override)
    res_set = await mgr.set_bands([1.0] * 10)
    assert res_set.get("deferred_by_game_override") is True

    # on_sink_changed restart failure routes librespot directly to target.
    mgr._ephemeral_preset = None
    mgr._config_target_sink = "old_sink"
    mgr._active_bands = [1.0] * 10
    monkeypatch.setattr(mgr, "stop", AsyncMock(return_value=None))
    monkeypatch.setattr(mgr, "_start_process", AsyncMock(return_value={"ok": False, "error": "boom"}))
    monkeypatch.setattr(mgr, "_route_librespot_to_sink", AsyncMock(return_value=True))
    res_sink = await mgr.on_sink_changed("new_sink")
    assert res_sink["ok"] is False and res_sink["isolated"] is False

    # _throttled_pw_cli_flush handles CancelledError cleanly.
    monkeypatch.setattr(asyncio, "sleep", AsyncMock(side_effect=asyncio.CancelledError()))
    await mgr._throttled_pw_cli_flush()

    # unload with no save task.
    mgr._save_task = None
    await mgr.unload()
    assert mgr._save_task is None


# ── cutscene.py ──────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_cutscene_detector_branches(monkeypatch):
    fader = SimpleNamespace(trigger_ducking=AsyncMock(return_value=None))
    plugin = SimpleNamespace(
        _settings={"cutscene_auto_pause_enabled": True, "cutscene_action": "duck"},
        _process=SimpleNamespace(pid=0),
        _volume_fader=fader,
        control_playback=AsyncMock(return_value=None),
    )
    det = cutscene.CutsceneDetector(plugin)

    # Duplicate sink-input id in stdout is deduplicated.
    stdout = (
        "Sink Input #42\n\tapplication.name = \"Game\"\n"
        "Sink Input #42\n\tapplication.name = \"Game\"\n"
    )
    assert cutscene.resolve_game_sink_input_ids(stdout) == [42]

    # _collect_excluded_pids skips non-positive pid.
    assert 0 not in det._collect_excluded_pids()

    # _set_duck uses trigger_ducking fallback; also test set_duck_reason fallback.
    await det._set_duck(True)
    fader.trigger_ducking.assert_awaited_once_with("cutscene", active=True)

    fader2 = SimpleNamespace(set_duck_reason=AsyncMock(return_value=None))
    plugin._volume_fader = fader2
    await det._set_duck(False)
    fader2.set_duck_reason.assert_awaited_once_with("cutscene", False)

    # _call_plugin_pause / _call_plugin_resume dispatch through control_playback.
    await det._call_plugin_pause()
    await det._call_plugin_resume()
    assert plugin.control_playback.await_args_list == [(("pause",),), (("play",),)]

    # start() returns False when parec missing, True when already running.
    monkeypatch.setattr(cutscene.os.path, "isfile", lambda _p: False)
    assert await det.start(game_running=True) is False

    monkeypatch.setattr(cutscene.os.path, "isfile", lambda _p: True)
    monkeypatch.setattr(cutscene.os, "access", lambda _p, _m: True)
    running_task = asyncio.create_task(asyncio.Event().wait())
    det._running = True
    det._task = running_task
    assert await det.start(game_running=True) is True
    running_task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await running_task

    # notify_manual_playback_change is a no-op when not paused by cutscene.
    det._paused_by_cutscene = False
    det.notify_manual_playback_change(True)
    assert det._paused_by_cutscene is False


@pytest.mark.asyncio
async def test_cutscene_stop_unexpected_error_and_monitor_cleanup(monkeypatch):
    fader = SimpleNamespace(set_ducking=AsyncMock(return_value=None))
    plugin = SimpleNamespace(
        _settings={"cutscene_auto_pause_enabled": True},
        _volume_fader=fader,
    )
    det = cutscene.CutsceneDetector(plugin)

    class _BoomTask:
        def done(self):
            return False

        def cancel(self):
            pass

        def __await__(self):
            raise RuntimeError("task boom")
            yield  # pragma: no cover -- generator marker

    det._task = _BoomTask()
    det._ducked_by_cutscene = False
    await det.stop()
    assert det._task is None

    # Monitor loop clears _ducked_by_cutscene in finally on exit.
    det._running = True
    det._ducked_by_cutscene = True
    monkeypatch.setattr(det, "_query_game_sink_input_ids", AsyncMock(return_value=[77]))
    monkeypatch.setattr(cutscene, "_build_deck_command", lambda cmd: (cmd, {}))
    async def _eof_and_stop(_n):
        det._running = False
        return b""

    fake_proc = SimpleNamespace(
        stdout=SimpleNamespace(read=_eof_and_stop),
        pid=555,
        returncode=0,
        poll=lambda: 0,
        terminate=lambda: None,
        kill=lambda: None,
        wait=AsyncMock(return_value=0),
    )
    monkeypatch.setattr(cutscene.asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))
    await det._monitor_loop()
    assert det._ducked_by_cutscene is False
    fader.set_ducking.assert_awaited_once_with(False, reason="cutscene")


# ── ha_emitter.py ────────────────────────────────────────────────────────────


def test_ha_emitter_validation_and_mqtt_helpers(monkeypatch, tmp_path):
    assert ha_emitter.is_local_or_lan_host(123) is False  # type: ignore[arg-type]
    assert ha_emitter.is_local_or_lan_host("homeassistant.local") is True
    assert ha_emitter.is_local_or_lan_host("127.0.0.1") is False

    # _check_resolved_host blocks invalid, loopback, and non-RFC1918 DNS results.
    monkeypatch.setattr(ha_emitter.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", ("not-an-ip", 80))])
    with pytest.raises(ValueError, match="invalid"):
        ha_emitter._check_resolved_host("example.test", 80, False)

    monkeypatch.setattr(ha_emitter.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", ("127.0.0.1", 80))])
    with pytest.raises(ValueError, match="loopback"):
        ha_emitter._check_resolved_host("example.test", 80, False)

    monkeypatch.setattr(ha_emitter.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", ("93.184.216.34", 80))])
    with pytest.raises(ValueError, match="outside RFC1918"):
        ha_emitter._check_resolved_host("example.test", 80, False)

    # validate_webhook_url edge cases.
    for bad_url in (
        123,
        "",
        "http://192.168.1.10/\nhook",
        "ftp://192.168.1.10/hook",
        "http://u:p@192.168.1.10/hook",
        "http:///hook",
        "http://192.168.1.10:99999/hook",
        "http://192.168.1.10/hook#frag",
    ):
        with pytest.raises(ValueError):
            ha_emitter.validate_webhook_url(bad_url)  # type: ignore[arg-type]

    for bad_host, bad_port in ((123, 1883), ("", 1883), ("192.168.1.10", 0)):
        with pytest.raises(ValueError):
            ha_emitter.validate_mqtt_target(bad_host, bad_port)  # type: ignore[arg-type]

    with pytest.raises(ValueError):
        ha_emitter.encode_remaining_length(True)
    with pytest.raises(ValueError):
        ha_emitter._encode_mqtt_utf8("a" * 65536)
    with pytest.raises(ValueError):
        ha_emitter.build_mqtt_connect_packet("cid", keepalive=-1)
    with pytest.raises(ValueError):
        ha_emitter.build_mqtt_publish_packet("deckify/#", b"x")
    with pytest.raises(ValueError):
        ha_emitter.build_mqtt_publish_packet("deckify/x", "not-bytes")  # type: ignore[arg-type]

    # _recv_exact EOF.
    with pytest.raises(ConnectionError):
        ha_emitter._recv_exact(SimpleNamespace(recv=lambda _n: b""), 4)

    # load_secrets non-dict JSON and save_secrets symlink guard.
    secrets_file = tmp_path / "ha_secrets.json"
    secrets_file.write_text("[]", encoding="utf-8")
    emitter = ha_emitter.HomeAssistantEmitter(secrets_path=str(secrets_file))
    assert emitter.load_secrets()["webhook_token"] == ""

    link_path = tmp_path / "ha_link.json"
    os.symlink(secrets_file, link_path)
    link_emitter = ha_emitter.HomeAssistantEmitter(secrets_path=str(link_path))
    with pytest.raises(ValueError, match="symlink"):
        link_emitter.save_secrets(webhook_token="secret")

    # build_event_payload invalid type.
    with pytest.raises(ValueError):
        emitter.build_event_payload("not_an_event")


@pytest.mark.asyncio
async def test_ha_emitter_send_errors_and_dispatch(monkeypatch, tmp_path):
    emitter = ha_emitter.HomeAssistantEmitter(secrets_path=str(tmp_path / "s.json"), debounce_sec=0.05)

    # Webhook validation failure, DNS failure, and HTTPError.
    res_bad = emitter._send_webhook_sync("ftp://192.168.1.2/x", {"event": "test"})
    assert res_bad["ok"] is False

    monkeypatch.setattr(ha_emitter.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", ("127.0.0.1", 80))])
    res_dns = emitter._send_webhook_sync("http://ha.local/hook", {"event": "test"})
    assert res_dns["ok"] is False

    err = urllib.error.HTTPError("http://192.168.1.2/hook", 500, "err", {}, None)
    opener = MagicMock()
    opener.open.side_effect = err
    monkeypatch.setattr(ha_emitter, "_ha_opener", lambda: opener)
    res_http = emitter._send_webhook_sync("http://192.168.1.2/hook", {"event": "test"})
    assert res_http["ok"] is False and res_http["status"] == 500

    # MQTT DNS error and invalid CONNACK.
    res_mqtt_dns = emitter._send_mqtt_sync("ha.local", 1883, "deckify/t", {"event": "test"})
    assert res_mqtt_dns["ok"] is False

    class _FakeSock:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def settimeout(self, _t):
            pass

        def sendall(self, _b):
            pass

        def recv(self, _n):
            return b"\x00\x00\x00\x00"

    monkeypatch.setattr(ha_emitter.socket, "create_connection", lambda *a, **kw: _FakeSock())
    res_mqtt = emitter._send_mqtt_sync("192.168.1.2", 1883, "deckify/t", {"event": "test"})
    assert res_mqtt["ok"] is False and "CONNACK" in res_mqtt["error"]

    # _dispatch_payload with no channels configured.
    res_none = await emitter._dispatch_payload({"event": "test"}, {})
    assert res_none["ok"] is False

    # emit_event disabled returns skipped.
    res_skip = await emitter.emit_event("play", settings={"ha_enabled": False})
    assert res_skip["skipped"] is True

    # emit_event volume_change debounces cleanly.
    monkeypatch.setattr(ha_emitter, "spawn_supervised", lambda _s, _n, _fn: SimpleNamespace(done=lambda: True))
    res_deb = await emitter.emit_event("volume_change", {"volume": 50}, settings={"ha_enabled": True})
    assert res_deb["debounced"] is True

    # Check Path import used cleanly.
    assert Path(emitter.secrets_path).name == "s.json"
