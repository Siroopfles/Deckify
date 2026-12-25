"""Round 4 unit coverage tests for cutscene, flatpak_installer, safe_mode, ha_emitter, stats, spectrum, and voice."""

from __future__ import annotations

import asyncio
import os
import signal
import socket
import struct
import subprocess
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.features import cutscene, flatpak_installer, ha_emitter, safe_mode, spectrum, stats
from py_modules.features.voice import recorder, service

# ── cutscene.py ──────────────────────────────────────────────────────────────


def test_cutscene_resolve_game_sink_input_ids_edge_cases():
    # Invalid non-numeric ID and invalid pid string
    stdout = (
        "Sink Input #10\n"
        '\tapplication.process.id = "notanint"\n'
        '\tapplication.name = "MyGame"\n'
        "Sink Input #20\n"
        '\tapplication.process.id = "999"\n'
        '\tapplication.name = "MyGame"\n'
        "Sink Input #0\n"
        '\tapplication.name = "ZeroGame"\n'
    )
    assert cutscene.resolve_game_sink_input_ids(stdout, exclude_pids={999}) == [10]


def test_cutscene_monitor_loop_and_ducking_paths(monkeypatch):
    fader = SimpleNamespace(set_duck_reason=AsyncMock())
    plugin = SimpleNamespace(
        _settings={"cutscene_auto_pause_enabled": True, "cutscene_action": "pause"},
        _volume_fader=fader,
    )
    det = cutscene.CutsceneDetector(plugin)

    # _set_duck via set_duck_reason fallback
    asyncio.run(det._set_duck(True))
    fader.set_duck_reason.assert_awaited_once_with("cutscene", True)

    # _monitor_loop: no ids -> sleep -> stop
    async def _run_no_ids():
        det._running = True
        orig_sleep = asyncio.sleep

        async def _stop_sleep(_s):
            det._running = False
            await orig_sleep(0)

        monkeypatch.setattr(det, "_query_game_sink_input_ids", AsyncMock(return_value=[]))
        monkeypatch.setattr(asyncio, "sleep", _stop_sleep)
        await det._monitor_loop()

    asyncio.run(_run_no_ids())
    assert det._running is False

    # _monitor_loop: _build_deck_command raises RuntimeError
    async def _run_priv_err():
        det._running = True
        orig_sleep = asyncio.sleep

        async def _stop_sleep(_s):
            det._running = False
            await orig_sleep(0)

        monkeypatch.setattr(det, "_query_game_sink_input_ids", AsyncMock(return_value=[42]))
        monkeypatch.setattr(cutscene, "_build_deck_command", lambda _c: (_ for _ in ()).throw(RuntimeError("no drop")))
        monkeypatch.setattr(asyncio, "sleep", _stop_sleep)
        await det._monitor_loop()

    asyncio.run(_run_priv_err())
    assert det._running is False

    # _monitor_loop: Popen raises Exception
    async def _run_popen_err():
        det._running = True
        orig_sleep = asyncio.sleep

        async def _stop_sleep(_s):
            det._running = False
            await orig_sleep(0)

        monkeypatch.setattr(det, "_query_game_sink_input_ids", AsyncMock(return_value=[42]))
        monkeypatch.setattr(cutscene, "_build_deck_command", lambda c: (c, {}))
        monkeypatch.setattr(subprocess, "Popen", lambda *a, **kw: (_ for _ in ()).throw(OSError("spawn fail")))
        monkeypatch.setattr(asyncio, "sleep", _stop_sleep)
        await det._monitor_loop()

    asyncio.run(_run_popen_err())
    assert det._running is False

    # _monitor_loop: setting disabled mid-stream -> stops cleanly
    class _FakeStdout:
        def __init__(self):
            self._chunks = [b"\x00" * 16]

        def read(self, _n):
            return self._chunks.pop(0) if self._chunks else b""

    class _FakeProc:
        stdout = _FakeStdout()

        def poll(self):
            return 0

    async def _run_disabled_mid():
        det._running = True
        plugin._settings["cutscene_auto_pause_enabled"] = False
        monkeypatch.setattr(det, "_query_game_sink_input_ids", AsyncMock(return_value=[42]))
        monkeypatch.setattr(cutscene, "_build_deck_command", lambda c: (c, {}))
        monkeypatch.setattr(subprocess, "Popen", lambda *a, **kw: _FakeProc())
        await det._monitor_loop()

    asyncio.run(_run_disabled_mid())
    assert det._running is False

    # stop() suppresses unexpected task exception
    async def _run_stop_exc():
        async def _bad_task():
            raise RuntimeError("task boom")

        task = asyncio.create_task(_bad_task())
        det._task = task
        det._process = None
        await det.stop()

    asyncio.run(_run_stop_exc())
    assert det._task is None


def test_cutscene_terminate_proc_poll_and_kill():
    plugin = SimpleNamespace(_settings={})
    det = cutscene.CutsceneDetector(plugin)

    class _AlreadyDead:
        def poll(self):
            return 0

    det._terminate_proc(_AlreadyDead())

    class _TimeoutProc:
        def poll(self):
            return None

        def terminate(self):
            pass

        def kill(self):
            raise RuntimeError("kill fail")

        def wait(self, timeout=None):
            raise subprocess.TimeoutExpired("parec", timeout or 0.05)

    det._terminate_proc(_TimeoutProc())
    assert det._process is None


# ── flatpak_installer.py ─────────────────────────────────────────────────────


def test_flatpak_installer_spawn_and_terminate_paths(monkeypatch):
    inst = flatpak_installer.FlatpakInstallerService(run_cmd=lambda *a, **kw: None)

    # _spawn_and_drain handles trailing buffer without newline & empty lines
    class _FakeStdout:
        def __init__(self):
            self._chunks = [b"\n  \nline one\n", b"trailing line", b""]

        async def read(self, _n):
            return self._chunks.pop(0) if self._chunks else b""

    class _FakeProc:
        pid = 1
        stdout = _FakeStdout()
        returncode = 0

        async def wait(self):
            return 0

    inst._subprocess_exec = AsyncMock(return_value=_FakeProc())
    progress_lines = []
    monkeypatch.setattr(inst, "_handle_progress_line", AsyncMock(side_effect=lambda line: progress_lines.append(line)))
    rc, last_line = asyncio.run(inst._spawn_and_drain(["echo"], {}, parse_progress=True))
    assert rc == 0
    assert last_line == "trailing line"
    assert progress_lines == ["line one", "trailing line"]

    # _spawn_and_drain CancelledError terminates proc group
    class _HangingStdout:
        async def read(self, _n):
            raise asyncio.CancelledError()

    class _HangingProc:
        pid = 1
        stdout = _HangingStdout()
        returncode = None

        def terminate(self):
            self.returncode = -15

        def kill(self):
            self.returncode = -9

        async def wait(self):
            return -15

    inst._subprocess_exec = AsyncMock(return_value=_HangingProc())
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(inst._spawn_and_drain(["echo"], {}, parse_progress=False))

    # _terminate_proc_group with pid > 1 and SIGTERM timeout -> SIGKILL
    killpg_calls = []
    monkeypatch.setattr(os, "getpgid", lambda p: p)
    monkeypatch.setattr(os, "killpg", lambda pg, sig: killpg_calls.append(sig))

    class _SlowProc:
        pid = 4242
        returncode = None
        waits = 0

        async def wait(self):
            self.waits += 1
            if self.waits == 1:
                raise TimeoutError()
            return 0

    asyncio.run(inst._terminate_proc_group(_SlowProc()))
    assert killpg_calls == [signal.SIGTERM, signal.SIGKILL]

    # _terminate_proc_group with unexpected wait exception
    class _WeirdProc:
        pid = 1
        returncode = None

        def terminate(self):
            pass

        async def wait(self):
            raise RuntimeError("weird")

    asyncio.run(inst._terminate_proc_group(_WeirdProc()))

    # _run_install: cancel requested after check_flathub_remote
    inst._cancel_requested = True
    monkeypatch.setattr(flatpak_installer, "check_flathub_remote", lambda run_cmd=None: True)
    emit_mock = AsyncMock()
    monkeypatch.setattr(inst, "_emit", AsyncMock())
    monkeypatch.setattr(inst, "_emit_terminal", emit_mock)
    asyncio.run(inst._run_install())
    emit_mock.assert_awaited_with("cancelled")

    # _run_install: FileNotFoundError sets _flatpak_available = False
    inst._cancel_requested = False
    monkeypatch.setattr(
        flatpak_installer,
        "check_flathub_remote",
        lambda run_cmd=None: (_ for _ in ()).throw(FileNotFoundError("no flatpak")),
    )
    asyncio.run(inst._run_install())
    assert inst._flatpak_available is False

    # _run_install: generic Exception
    monkeypatch.setattr(
        flatpak_installer,
        "check_flathub_remote",
        lambda run_cmd=None: (_ for _ in ()).throw(RuntimeError("unexpected")),
    )
    asyncio.run(inst._run_install())
    emit_mock.assert_awaited_with("error", error="unexpected")


# ── safe_mode.py ─────────────────────────────────────────────────────────────


def test_safe_mode_resolvers_and_probe(tmp_path, monkeypatch):
    # _resolve_settings_path with explicit path and plugin._settings_path
    assert safe_mode._resolve_settings_path(None, "/x/settings.json") == "/x/settings.json"
    plugin = SimpleNamespace(_settings_path="/p/settings.json")
    assert safe_mode._resolve_settings_path(plugin, None) == "/p/settings.json"

    # _resolve_log_path with explicit log_path and log_dir
    assert safe_mode._resolve_log_path("/x/deckify.log", None) == "/x/deckify.log"
    assert safe_mode._resolve_log_path(None, "/x/logs") == "/x/logs/deckify.log"

    # _default_probe_cdp success & failure
    class _FakeSock:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

    monkeypatch.setattr(socket, "create_connection", lambda *a, **kw: _FakeSock())
    assert safe_mode._default_probe_cdp(8080) is True
    monkeypatch.setattr(socket, "create_connection", lambda *a, **kw: (_ for _ in ()).throw(OSError("refused")))
    assert safe_mode._default_probe_cdp(8080) is False

    # _read_log_tail with max_lines <= 0 and with readable file
    log_file = tmp_path / "deckify.log"
    log_file.write_text("line1\nline2\n")
    assert safe_mode._read_log_tail(str(log_file), 0) == []
    assert safe_mode._read_log_tail(str(log_file), 1) == ["line2"]

    # _check_feature_registry with non-dict entry and non-optional feature_id
    bad_reg = SimpleNamespace(
        get_statuses=lambda: [
            "not-a-dict",
            {"feature_id": "core_non_optional", "quarantined": True},
        ]
    )
    check, failing = safe_mode._check_feature_registry(bad_reg)
    assert check["ok"] is True and failing == []


# ── ha_emitter.py ────────────────────────────────────────────────────────────


def test_ha_emitter_redirect_and_errors(tmp_path, monkeypatch):
    # _NoRedirectHandler raises HTTPError
    handler = ha_emitter._NoRedirectHandler()
    with pytest.raises(urllib.error.HTTPError):
        handler.redirect_request(None, None, 302, "Found", {}, "http://example.com")

    # _send_webhook_sync when _check_resolved_host fails
    monkeypatch.setattr(
        ha_emitter,
        "_check_resolved_host",
        lambda *a, **kw: (_ for _ in ()).throw(ValueError("blocked")),
    )
    res = ha_emitter.HomeAssistantEmitter._send_webhook_sync("http://homeassistant.local/api", {"event": "test"})
    assert res["ok"] is False and "blocked" in res["error"]

    # _send_mqtt_sync when _check_resolved_host fails
    res_mqtt = ha_emitter.HomeAssistantEmitter._send_mqtt_sync("homeassistant.local", 1883, "deckify/test", {})
    assert res_mqtt["ok"] is False and "blocked" in res_mqtt["error"]

    # load_secrets with non-dict JSON
    secrets = tmp_path / "ha_secrets.json"
    secrets.write_text('["not", "a", "dict"]')
    emitter = ha_emitter.HomeAssistantEmitter(secrets_path=str(secrets))
    assert emitter.load_secrets() == {"webhook_token": "", "mqtt_username": "", "mqtt_password": ""}

    # _dispatch_payload with neither webhook nor mqtt configured
    res_none = asyncio.run(emitter._dispatch_payload({"event": "test"}, {}))
    assert res_none["ok"] is False

    # _send_webhook_sync with token header & HTTPError
    monkeypatch.setattr(ha_emitter, "_check_resolved_host", lambda *a, **kw: None)

    class _FakeOpener:
        def open(self, req, timeout=3.0):
            raise urllib.error.HTTPError(req.full_url, 401, "Unauthorized", {}, None)

    monkeypatch.setattr(ha_emitter, "_ha_opener", lambda: _FakeOpener())
    res_401 = ha_emitter.HomeAssistantEmitter._send_webhook_sync(
        "http://192.168.1.10/api", {"event": "test"}, token="secret"
    )
    assert res_401["ok"] is False and res_401["status"] == 401

    # _send_mqtt_sync with invalid CONNACK header
    class _FakeMqttSock:
        def __init__(self, reply: bytes):
            self._reply = reply

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def settimeout(self, _t):
            pass

        def sendall(self, _data):
            pass

        def recv(self, _n):
            return self._reply

    monkeypatch.setattr(socket, "create_connection", lambda *a, **kw: _FakeMqttSock(b"\x99\x00\x00\x00"))
    res_bad = ha_emitter.HomeAssistantEmitter._send_mqtt_sync("192.168.1.10", 1883, "deckify/test", {})
    assert res_bad["ok"] is False and "CONNACK" in res_bad["error"]

    # emit_event volume_change debounce cancellation branch
    async def _run_debounce():
        em = ha_emitter.HomeAssistantEmitter(secrets_path=str(secrets), debounce_sec=0.0)
        em._debounce_sec = 10.0
        em._volume_debounce_sleeping = True
        fake_task = MagicMock()
        fake_task.done.return_value = False
        em._volume_debounce_task = fake_task
        monkeypatch.setattr(ha_emitter, "spawn_supervised", lambda *a, **kw: MagicMock())
        out = await em.emit_event("volume_change", {"volume": 50}, {"ha_enabled": True})
        assert out["debounced"] is True
        fake_task.cancel.assert_called_once()

    asyncio.run(_run_debounce())


# ── stats.py ─────────────────────────────────────────────────────────────────


def test_stats_edge_cases(tmp_path, monkeypatch):
    # _backup_corrupt_file when .corrupt already exists and when replace raises OSError
    stats_file = tmp_path / "stats.json"
    corrupt_file = tmp_path / "stats.json.corrupt"
    stats_file.write_text("{bad json")
    corrupt_file.write_text("old")
    tracker = stats.StatsTracker(stats_file=str(stats_file))
    assert tracker._read_failed is True
    assert list(tmp_path.glob("stats.json.corrupt.*"))

    # _backup_corrupt_file OSError suppressed
    stats_file.write_text("{bad")
    monkeypatch.setattr(os, "replace", lambda *a: (_ for _ in ()).throw(OSError("ro fs")))
    tracker._backup_corrupt_file()

    # _save_unlocked returns early when _read_failed is True
    tracker._save_unlocked()

    # _merge_day_buckets ignores non-dict game entry
    target = {"music_ms": 0, "podcast_ms": 0, "games": {}}
    stats._merge_day_buckets(target, {"games": {"1": "not-a-dict"}})
    assert target["games"] == {}

    # get_stats ignores non-dict game entry & unknown time_range
    t2 = stats.StatsTracker(stats_file=str(tmp_path / "s2.json"))
    t2._data = {
        "version": 1,
        "days": {
            "2026-01-01": {
                "music_ms": 100,
                "podcast_ms": 0,
                "games": {"1": "not-a-dict"},
            }
        },
    }
    res = t2.get_stats(time_range="invalid")
    assert res["time_range"] == "all_time" and res["game_pairings"] == []

    # flush triggers flush_all_coalesced on storage for valid reasons
    fake_storage = SimpleNamespace(
        get_stats_payload=lambda: {"version": 1, "days": {}},
        save_stats_payload=lambda _d: None,
        flush_all_coalesced=MagicMock(),
    )
    t3 = stats.StatsTracker(storage=fake_storage)
    t3.flush(reason="pause")
    fake_storage.flush_all_coalesced.assert_called_once_with(reason="pause")

    # import_data with invalid mode raises ValueError
    with pytest.raises(ValueError):
        t3.import_data({}, mode="bogus")


# ── spectrum.py ──────────────────────────────────────────────────────────────


def test_spectrum_edge_cases(monkeypatch):
    plugin = SimpleNamespace(_settings={})
    an = spectrum.SpectrumAnalyzer(plugin)

    # _get_pactl_sink_inputs_stdout returns "" on non-zero returncode
    class _FailProc:
        returncode = 1

        async def communicate(self):
            return b"", b""

    monkeypatch.setattr(spectrum, "_build_deck_command", lambda c: (c, {}))
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=_FailProc()))
    assert asyncio.run(spectrum._get_pactl_sink_inputs_stdout()) == ""

    # _on_emit_done handles task exception and cancelled task
    async def _raise_task():
        raise RuntimeError("emit err")

    async def _run_done_cb():
        t = asyncio.create_task(_raise_task())
        import contextlib

        with contextlib.suppress(RuntimeError):
            await t
        an._on_emit_done(t)

    asyncio.run(_run_done_cb())

    # _stop_locked suppresses unexpected task exception
    async def _run_stop_err():
        t = asyncio.create_task(_raise_task())
        an._task = t
        await an._stop_locked(reason="closed")

    asyncio.run(_run_stop_err())
    assert an._active is False

    # _capture_loop handles parec unavailable
    monkeypatch.setattr(spectrum.shutil, "which", lambda _n: None)
    an._active = True
    asyncio.run(an._capture_loop())
    assert an._active is False


# ── voice/recorder.py ────────────────────────────────────────────────────────


def test_voice_recorder_paths(monkeypatch):
    rec = recorder.VoiceRecorder()

    # _terminate_proc handles already finished proc (returncode != None)
    class _Finished:
        returncode = 0

    asyncio.run(rec._terminate_proc(_Finished()))

    # record handles immediate timeout via max_duration=0 and speech silence / manual stop
    class _FakeStdout:
        def __init__(self, chunks):
            self._chunks = list(chunks)

        async def read(self, _n):
            return self._chunks.pop(0) if self._chunks else b""

    loud = struct.pack("<200h", *([20000] * 200))
    quiet = struct.pack("<200h", *([0] * 200))

    class _FakeProc:
        def __init__(self, chunks):
            self.stdout = _FakeStdout(chunks)
            self.returncode = 0

        def terminate(self):
            pass

        async def wait(self):
            return 0

    # Immediate timeout (elapsed >= max_duration)
    monkeypatch.setattr(recorder, "_build_deck_command", lambda c: (c, {}))
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=_FakeProc([loud])))
    res_to = asyncio.run(rec.record(max_sec=0.0, silence_sec=0.1))
    assert res_to["ok"] is True

    # Speech detected then EOF -> silence
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=_FakeProc([loud, quiet, b""])))
    res_sil = asyncio.run(rec.record(max_sec=2.0, silence_sec=0.0))
    assert res_sil["ok"] is True and res_sil["speech_detected"] is True

    # Max bytes limit reached
    monkeypatch.setattr(
        asyncio,
        "create_subprocess_exec",
        AsyncMock(return_value=_FakeProc([loud] * 50)),
    )
    res_max = asyncio.run(rec.record(max_sec=5.0, silence_sec=5.0))
    assert res_max["ok"] is True


# ── voice/service.py ─────────────────────────────────────────────────────────


def test_voice_service_helpers(monkeypatch):
    # No plugin
    svc_none = service.VoiceSearchService(plugin=None)
    assert asyncio.run(svc_none._play_local_track({"path": "/a.mp3"})) is False
    assert asyncio.run(svc_none._search_spotify("test")) == (False, [])
    assert asyncio.run(svc_none._play_spotify_uri({"uri": "spotify:track:1"})) is False

    # Plugin with missing methods or error responses
    plugin = SimpleNamespace(
        _settings={},
        _storage=SimpleNamespace(list_local_tracks=lambda _q: "not-a-list"),
        search_tracks=AsyncMock(side_effect=RuntimeError("api err")),
        play_uri=AsyncMock(return_value={"ok": True}),
    )
    svc = service.VoiceSearchService(plugin=plugin)
    assert asyncio.run(svc._search_local("hi")) == []
    assert asyncio.run(svc._play_local_track({"path": "/a.mp3"})) is False
    assert asyncio.run(svc._search_spotify("hi")) == (False, [])

    # _search_spotify returns ok=False dict
    plugin.search_tracks = AsyncMock(return_value={"ok": False})
    assert asyncio.run(svc._search_spotify("hi")) == (False, [])

    # _search_spotify returns list directly
    plugin.search_tracks = AsyncMock(return_value=[{"name": "Song"}])
    assert asyncio.run(svc._search_spotify("hi")) == (True, [{"name": "Song"}])

    # _play_spotify_uri missing uri and success
    assert asyncio.run(svc._play_spotify_uri({})) is False
    assert asyncio.run(svc._play_spotify_uri({"uri": "spotify:track:1"})) is True

    # _route_query_intent offline search fallback (no confident match)
    plugin._settings = {"travel_mode": True}
    plugin._storage = SimpleNamespace(list_local_tracks=lambda _q: [])
    res = asyncio.run(svc._route_query_intent("play", "nonexistent song"))
    assert res["source"] == "local" and res["fallback"] is True
