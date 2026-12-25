"""Round 2 coverage gap closure for spectrum, ha_emitter, stats, voice, and backup."""

from __future__ import annotations

import asyncio
import socket
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.features import ha_emitter as ha_mod
from py_modules.features import spectrum as spec_mod
from py_modules.features.backup import ProfileBackupManager as BackupManager
from py_modules.features.ha_emitter import HomeAssistantEmitter
from py_modules.features.spectrum import SpectrumAnalyzer
from py_modules.features.stats import StatsTracker as ListeningStatsTracker
from py_modules.features.voice.recorder import VoiceRecorder
from py_modules.features.voice.service import VoiceSearchService

# ---------------------------------------------------------------------------
# spectrum.py
# ---------------------------------------------------------------------------


def test_spectrum_get_pactl_sink_inputs_stdout_nonzero(monkeypatch):
    fake_proc = SimpleNamespace(returncode=1, communicate=AsyncMock(return_value=(b"", b"")))
    monkeypatch.setattr(spec_mod, "_build_deck_command", lambda args: (args, {}))
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))
    out = asyncio.run(spec_mod._get_pactl_sink_inputs_stdout())
    assert out == ""


def test_spectrum_emit_exception_closes_coro_and_on_emit_done(monkeypatch):
    plugin = SimpleNamespace(_settings={"tv_visualizer_enabled": True}, _poll_play_state="stopped")
    analyzer = SpectrumAnalyzer(plugin)

    async def _never_awaited():
        return None

    coro = _never_awaited()
    monkeypatch.setattr(spec_mod.decky, "emit", lambda *_a, **_k: coro)
    monkeypatch.setattr(spec_mod, "spawn_supervised", lambda *_a, **_k: (_ for _ in ()).throw(RuntimeError("boom")))
    analyzer._emit([0.0] * spec_mod.NUM_BANDS, False, "closed")
    assert coro.cr_frame is None  # closed cleanly

    # _on_emit_done with failed task
    async def run_done():
        task = asyncio.create_task(asyncio.sleep(0))
        await task
        SpectrumAnalyzer._on_emit_done(task)

        async def _boom():
            raise RuntimeError("emit fail")

        bad = asyncio.create_task(_boom())
        with pytest.raises(RuntimeError):
            await bad
        SpectrumAnalyzer._on_emit_done(bad)
        return True

    assert asyncio.run(run_done()) is True


def test_spectrum_terminate_proc_and_stop_locked_errors():
    plugin = SimpleNamespace(_settings={})
    analyzer = SpectrumAnalyzer(plugin)

    proc = MagicMock()
    proc.returncode = None
    proc.terminate.side_effect = RuntimeError("term boom")
    analyzer._proc = proc
    asyncio.run(analyzer._terminate_proc())
    assert analyzer._proc is None

    # _stop_locked handles task raising unexpected exception
    async def run_stop():
        async def _boom():
            raise RuntimeError("task boom")

        analyzer._task = asyncio.create_task(_boom())
        await analyzer._stop_locked(reason="closed")

    asyncio.run(run_stop())
    assert analyzer._active is False


def test_spectrum_capture_loop_recheck_and_timeout_decay(monkeypatch):
    plugin = SimpleNamespace(_settings={"tv_visualizer_enabled": True}, _poll_play_state="playing")
    analyzer = SpectrumAnalyzer(plugin)
    analyzer._active = True
    analyzer._last_bands = [0.5] * spec_mod.NUM_BANDS
    emitted: list[dict] = []

    monkeypatch.setattr(spec_mod.shutil, "which", lambda _n: "/usr/bin/parec")
    monkeypatch.setattr(spec_mod, "_build_deck_command", lambda args: (args, {}))
    monkeypatch.setattr(
        analyzer,
        "_emit",
        lambda bands, active, reason: emitted.append({"bands": bands, "active": active, "reason": reason}),
    )

    stdout_calls = {"n": 0}

    async def fake_pactl():
        stdout_calls["n"] += 1
        if stdout_calls["n"] == 1:
            return "Sink Input #9\n    application.name = \"deckify_eq_output\"\n"
        analyzer._active = False
        return ""

    class _FakeStdout:
        def __init__(self):
            self._n = 0

        async def readexactly(self, _n):
            self._n += 1
            if self._n == 1:
                raise TimeoutError()
            raise asyncio.IncompleteReadError(b"", _n)

    fake_proc = SimpleNamespace(
        stdout=_FakeStdout(),
        returncode=None,
        terminate=lambda: None,
        kill=lambda: None,
        wait=AsyncMock(return_value=0),
    )

    monkeypatch.setattr(spec_mod, "_get_pactl_sink_inputs_stdout", fake_pactl)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))
    monkeypatch.setattr(
        spec_mod,
        "resolve_spotify_sink_input_ids",
        lambda _out, pids=None, include_eq_output=False: ["9"] if include_eq_output else [],
    )

    async def fast_sleep(_s):
        analyzer._active = False

    monkeypatch.setattr(asyncio, "sleep", fast_sleep)
    asyncio.run(analyzer._capture_loop())
    assert any(e["active"] is True for e in emitted)


# ---------------------------------------------------------------------------
# ha_emitter.py
# ---------------------------------------------------------------------------


def test_ha_emitter_host_scope_and_secrets_errors(tmp_path: Path, monkeypatch):
    with pytest.raises(ValueError, match="RFC1918"):
        ha_mod._validate_host_scope("8.8.8.8", allow_non_local=False)

    # _check_resolved_host with blocked IP and non-local IP
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *_a, **_k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 80))],
    )
    with pytest.raises(ValueError, match="blocked"):
        ha_mod._check_resolved_host("example.local", 80, allow_non_local=False)

    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *_a, **_k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 80))],
    )
    with pytest.raises(ValueError, match="RFC1918"):
        ha_mod._check_resolved_host("example.local", 80, allow_non_local=False)

    # load_secrets when file contains non-dict JSON
    secrets_file = tmp_path / "ha_secrets.json"
    secrets_file.write_text('["not", "a", "dict"]')
    emitter = HomeAssistantEmitter(secrets_path=str(secrets_file))
    assert emitter.load_secrets()["webhook_token"] == ""

    # save_secrets rejects symlink
    link_path = tmp_path / "ha_link.json"
    link_path.symlink_to(secrets_file)
    emitter_link = HomeAssistantEmitter(secrets_path=str(link_path))
    with pytest.raises(ValueError, match="symlink"):
        emitter_link.save_secrets(webhook_token="abc")


def test_ha_emitter_send_webhook_and_mqtt_errors(tmp_path: Path, monkeypatch):
    emitter = HomeAssistantEmitter(secrets_path=str(tmp_path / "s.json"))

    class _BadOpener:
        def open(self, *_a, **_k):
            raise urllib.error.HTTPError("http://192.168.1.10/hook", 500, "err", None, None)

    monkeypatch.setattr(ha_mod, "_ha_opener", lambda: _BadOpener())
    res = emitter._send_webhook_sync("http://192.168.1.10/hook", {"event": "test"})
    assert res["ok"] is False and res["status"] == 500

    # _send_mqtt_sync with invalid topic wildcard
    res_mqtt = emitter._send_mqtt_sync("192.168.1.10", 1883, "bad/+/topic", {"event": "test"})
    assert res_mqtt["ok"] is False

    # _send_mqtt_sync when resolved host is blocked
    monkeypatch.setattr(ha_mod, "_check_resolved_host", lambda *_a, **_k: (_ for _ in ()).throw(ValueError("blocked")))
    res_mqtt2 = emitter._send_mqtt_sync("192.168.1.10", 1883, "deckify/events", {"event": "test"})
    assert res_mqtt2["ok"] is False

    # emit_event disabled
    res_dis = asyncio.run(emitter.emit_event("test", {}, settings={"ha_enabled": False}))
    assert res_dis["skipped"] is True

    # emit_test with no channels configured
    res_test = asyncio.run(emitter.emit_test(settings={}))
    assert res_test["ok"] is False


# ---------------------------------------------------------------------------
# stats.py
# ---------------------------------------------------------------------------


def test_stats_backup_corrupt_file_and_second_corrupt(tmp_path: Path):
    stats_file = tmp_path / "stats.json"
    corrupt_first = tmp_path / "stats.json.corrupt"
    corrupt_first.write_text("old corrupt")
    stats_file.write_text("{not valid json")

    tracker = ListeningStatsTracker(stats_file=str(stats_file))
    assert tracker._read_failed is True
    assert not stats_file.exists()
    # Backup created with timestamp suffix because .corrupt already existed
    assert any(p.name.startswith("stats.json.corrupt.") for p in tmp_path.iterdir())


def test_stats_storage_error_and_bump_entity(tmp_path: Path):
    bad_storage = SimpleNamespace(get_stats_payload=lambda: (_ for _ in ()).throw(RuntimeError("db down")))
    tracker = ListeningStatsTracker(stats_file=str(tmp_path / "s.json"), storage=bad_storage)
    assert tracker._read_failed is True
    # _save_unlocked skips when _read_failed is True
    tracker._save_unlocked()

    # _bump_entity fills missing default fields
    bucket = {"k": {"ms": 10, "play_count": 1, "name": "", "last_played_at": ""}}
    tracker._bump_entity(bucket, "k", {"name": "Filled"}, 5, 1, "2026-01-01T00:00:00Z")
    assert bucket["k"]["name"] == "Filled"
    assert bucket["k"]["ms"] == 15
    assert bucket["k"]["play_count"] == 2


def test_stats_get_stats_invalid_range_and_import_invalid_mode(tmp_path: Path):
    tracker = ListeningStatsTracker(stats_file=str(tmp_path / "s.json"))
    res = tracker.get_stats(time_range="invalid")
    assert res["ok"] is True and res["time_range"] == "all_time"

    with pytest.raises(ValueError, match="mode"):
        tracker.import_data({}, mode="append")


# ---------------------------------------------------------------------------
# voice/service.py
# ---------------------------------------------------------------------------


def test_voice_service_status_and_search_edge_cases():
    svc = VoiceSearchService(
        plugin=SimpleNamespace(
            _settings={"voice_search_enabled": True},
            search_tracks=AsyncMock(
                return_value={"ok": True, "tracks": {"items": [{"name": "A", "uri": "spotify:track:1"}]}}
            ),
            play_uri=AsyncMock(return_value={"ok": True}),
            play_local_track=AsyncMock(return_value={"ok": True}),
        ),
        engine_resolver=lambda _bin: (_ for _ in ()).throw(RuntimeError("no engine")),
        source_lister=AsyncMock(return_value="not-a-list"),
    )
    status = asyncio.run(svc.get_status())
    assert status["available"] is False
    assert status["reason"] == "missing_engine"
    assert status["sources"] == []

    # _search_local without storage returns []
    assert asyncio.run(svc._search_local("hello")) == []

    # _play_local_track works
    assert asyncio.run(svc._play_local_track({"path": "/music/a.mp3"})) is True

    # _search_spotify with nested items dict
    ok, items = asyncio.run(svc._search_spotify("A"))
    assert ok is True and len(items) == 1

    # _play_spotify_uri with no uri returns False
    assert asyncio.run(svc._play_spotify_uri({})) is False


def test_voice_service_route_query_intent_local_fallback():
    storage = SimpleNamespace(list_local_tracks=AsyncMock(return_value=[{"title": "MySong", "path": "/m.mp3"}]))
    plugin = SimpleNamespace(
        _settings={"travel_mode": True},
        _storage=storage,
        play_local_track=AsyncMock(return_value={"ok": True}),
    )
    svc = VoiceSearchService(plugin=plugin)
    res = asyncio.run(svc._route_query_intent("play", "MySong"))
    assert res["source"] == "local"
    assert res["fallback"] is True


# ---------------------------------------------------------------------------
# voice/recorder.py
# ---------------------------------------------------------------------------


def test_voice_recorder_terminate_proc_errors():
    recorder = VoiceRecorder()
    proc = MagicMock()
    proc.returncode = None
    proc.wait = AsyncMock(side_effect=ProcessLookupError("gone"))
    asyncio.run(recorder._terminate_proc(proc))
    assert proc.terminate.called


def test_voice_recorder_record_no_stdout_and_max_duration(monkeypatch):
    async def no_stdout_factory(*_a, **_k):
        return SimpleNamespace(stdout=None, returncode=0)

    from py_modules.features.voice import recorder as rec_mod

    monkeypatch.setattr(rec_mod, "_build_deck_command", lambda cmd: (cmd, {}))
    recorder = VoiceRecorder(proc_factory=no_stdout_factory)
    res = asyncio.run(recorder.record())
    assert res["ok"] is False
    assert res["error"] == "parec_no_stdout"


def test_voice_recorder_record_silence_and_max_bytes(monkeypatch):
    from py_modules.features.voice import recorder as rec_mod

    class _FakeStdout:
        def __init__(self, chunks):
            self._chunks = list(chunks)

        async def read(self, _n):
            return self._chunks.pop(0) if self._chunks else b""

    loud = b"\x00\x30" * 512
    quiet = b"\x00\x00" * 512

    async def fake_factory(*_a, **_k):
        return SimpleNamespace(
            stdout=_FakeStdout([loud, quiet, b""]),
            returncode=None,
            terminate=lambda: None,
            kill=lambda: None,
            wait=AsyncMock(return_value=0),
        )

    monkeypatch.setattr(rec_mod, "_build_deck_command", lambda cmd: (cmd, {}))
    recorder = VoiceRecorder(proc_factory=fake_factory)
    res = asyncio.run(recorder.record(silence_sec=0.0, max_sec=2.0))
    assert res["ok"] is True
    assert res["speech_detected"] is True


# ---------------------------------------------------------------------------
# backup.py
# ---------------------------------------------------------------------------


def test_backup_list_backups_missing_dir_and_cache(tmp_path: Path):
    mgr = BackupManager(backups_dir=str(tmp_path / "missing"))
    assert mgr.list_backups() == []

    bdir = tmp_path / "backups"
    bdir.mkdir()
    mgr2 = BackupManager(backups_dir=str(bdir))
    res = mgr2.create_backup({"eq_preset": "flat"}, source="backups")
    assert res["ok"] is True
    # First call populates cache; second call hits cache
    first = mgr2.list_backups()
    second = mgr2.list_backups()
    assert len(first) == 1 and len(second) == 1
    assert first[0]["filename"] == second[0]["filename"]


def test_backup_is_existing_safe_offline_dir():
    assert BackupManager._is_existing_safe_offline_dir("relative/path") is False
    assert BackupManager._is_existing_safe_offline_dir("/tmp/evil\x00dir") is False
    assert BackupManager._is_existing_safe_offline_dir("/tmp/not-allowed") is False
    assert BackupManager._is_existing_safe_offline_dir("/home/deck/definitely-does-not-exist-xyz") is False
