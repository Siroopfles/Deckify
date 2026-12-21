"""Unit and privacy tests for VoiceRecorder and VoiceSearchService."""

from __future__ import annotations

import asyncio
import glob
import os
import stat
import struct
import tempfile
import time
import wave
import zipfile
from typing import Any
from unittest.mock import patch

import pytest

from py_modules.core import config as common
from py_modules.core.privacy import export_diagnostics_zip
from py_modules.features.cutscene import compute_pcm_dbfs
from py_modules.features.voice import recorder as voice_recorder_mod
from py_modules.features.voice.recorder import (
    CHANNELS,
    CHUNK_BYTES,
    SAMPLE_RATE,
    SAMPLE_WIDTH,
    VoiceRecorder,
    build_parec_cmd,
    safe_unlink,
    temp_voice_wav,
    write_temp_wav_0600,
)
from py_modules.features.voice.service import VoiceSearchService, score_match


def _make_pcm_chunk(amplitude: int, byte_len: int = CHUNK_BYTES) -> bytes:
    """Create mono s16le PCM bytes with constant sample amplitude."""
    sample_count = byte_len // 2
    return struct.pack(f"<{sample_count}h", *([amplitude] * sample_count))


class _FakeStdout:
    def __init__(self, chunks: list[bytes], delay_sec: float = 0.0) -> None:
        self._chunks = list(chunks)
        self._delay_sec = delay_sec

    async def read(self, n: int) -> bytes:
        if self._delay_sec > 0:
            await asyncio.sleep(0)
        if not self._chunks:
            return b""
        return self._chunks.pop(0)


class _HangingStdout:
    async def read(self, n: int) -> bytes:
        await asyncio.Event().wait()
        return b""


class _FakeProc:
    def __init__(
        self,
        stdout: Any,
        *,
        ignore_terminate: bool = False,
    ) -> None:
        self.stdout = stdout
        self.returncode: int | None = None
        self.terminated = False
        self.killed = False
        self._ignore_terminate = ignore_terminate
        self._exited = asyncio.Event()

    def terminate(self) -> None:
        self.terminated = True
        if not self._ignore_terminate:
            self.returncode = -15
            self._exited.set()

    def kill(self) -> None:
        self.killed = True
        self.returncode = -9
        self._exited.set()

    async def wait(self) -> int:
        await self._exited.wait()
        return int(self.returncode or 0)


class _FakeFader:
    def __init__(self) -> None:
        self.calls: list[tuple[str, bool]] = []

    async def set_duck_reason(self, reason: str, active: bool) -> None:
        self.calls.append((reason, active))


class _FakeStorage:
    def __init__(self, tracks: list[dict[str, Any]] | None = None) -> None:
        self.tracks = list(tracks or [])
        self.queries: list[str] = []

    def list_local_tracks(self, query: str = "") -> list[dict[str, Any]]:
        self.queries.append(query)
        return list(self.tracks)


class _FakeLogger:
    def __init__(self) -> None:
        self.records: list[tuple[str, str]] = []

    def _record(self, level: str, msg: str, *args: Any) -> None:
        rendered = msg % args if args else msg
        self.records.append((level, str(rendered)))

    def debug(self, msg: str, *args: Any) -> None:
        self._record("debug", msg, *args)

    def info(self, msg: str, *args: Any) -> None:
        self._record("info", msg, *args)

    def warning(self, msg: str, *args: Any) -> None:
        self._record("warning", msg, *args)

    def error(self, msg: str, *args: Any) -> None:
        self._record("error", msg, *args)


class _FakePlugin:
    def __init__(self, settings: dict[str, Any] | None = None) -> None:
        self._settings = dict(settings or {})
        self._volume_fader = _FakeFader()
        self._storage = _FakeStorage()
        self.actions: list[tuple[str, Any]] = []
        self.spotify_results: list[dict[str, Any]] = []
        self.spotify_error: Exception | None = None

    async def pause(self) -> None:
        self.actions.append(("pause", None))

    async def play(self) -> None:
        self.actions.append(("resume", None))

    async def next_track(self) -> None:
        self.actions.append(("next", None))

    async def previous_track(self) -> None:
        self.actions.append(("previous", None))

    async def toggle_like(self) -> None:
        self.actions.append(("like", None))

    async def search_tracks(self, query: str) -> dict[str, Any]:
        self.actions.append(("search_tracks", query))
        if self.spotify_error is not None:
            raise self.spotify_error
        return {"ok": True, "tracks": list(self.spotify_results)}

    async def play_uri(self, uri: str) -> dict[str, Any]:
        self.actions.append(("play_uri", uri))
        return {"ok": True}

    async def play_local_track(self, path: str) -> dict[str, Any]:
        self.actions.append(("play_local_track", path))
        return {"ok": True}


class _FakeRecorder:
    def __init__(self, result: dict[str, Any] | None = None, *, hang: bool = False) -> None:
        self.result = result or {
            "ok": True,
            "pcm": _make_pcm_chunk(6000),
            "speech_detected": True,
            "stop_reason": "silence",
            "duration_ms": 400,
            "error": None,
        }
        self.hang = hang
        self.stop_requested = False
        self.record_calls = 0
        self._stop_event: asyncio.Event | None = None
        self.error: Exception | None = None

    def request_stop(self) -> None:
        self.stop_requested = True
        if self._stop_event is not None:
            self._stop_event.set()

    async def record(self, mic_source: str = "", on_level: Any = None, **kwargs: Any) -> dict[str, Any]:
        self.record_calls += 1
        if on_level is not None:
            res = on_level(0.5)
            if asyncio.iscoroutine(res):
                await res
        if self.error is not None:
            raise self.error
        if self.hang:
            self._stop_event = asyncio.Event()
            await self._stop_event.wait()
            return {
                "ok": True,
                "pcm": b"",
                "speech_detected": False,
                "stop_reason": "manual",
                "duration_ms": 50,
                "error": None,
            }
        return dict(self.result)


def _make_model_file(tmp_path: Any, name: str = "ggml-base.bin") -> str:
    path = tmp_path / name
    path.write_bytes(b"fake-ggml-model")
    return str(path)


def _build_service(
    tmp_path: Any,
    *,
    settings: dict[str, Any] | None = None,
    recorder: Any = None,
    transcriber: Any = None,
    source_lister: Any = None,
    engine_resolver: Any = None,
    model_path: str | None = None,
) -> tuple[VoiceSearchService, _FakePlugin, list[tuple[str, dict[str, Any]]], _FakeLogger]:
    merged_settings = {
        "voice_search_enabled": True,
        "voice_search_model": "base",
        "voice_search_language": "auto",
        "voice_search_mic_source": "",
    }
    if settings:
        merged_settings.update(settings)
    plugin = _FakePlugin(merged_settings)
    events: list[tuple[str, dict[str, Any]]] = []
    logger = _FakeLogger()

    async def _emit(name: str, payload: dict[str, Any]) -> None:
        events.append((name, payload))

    resolved_model = model_path if model_path is not None else _make_model_file(tmp_path)

    async def _default_sources() -> list[dict[str, Any]]:
        return [{"index": "1", "name": "alsa_input.internal", "is_default": True}]

    async def _default_transcriber(binary: str, model: str, wav_path: str, language: str = "auto") -> dict[str, Any]:
        return {"ok": True, "text": "pause", "error": None}

    svc = VoiceSearchService(
        plugin=plugin,
        recorder=recorder if recorder is not None else _FakeRecorder(),
        transcriber=transcriber if transcriber is not None else _default_transcriber,
        source_lister=source_lister if source_lister is not None else _default_sources,
        engine_resolver=engine_resolver
        if engine_resolver is not None
        else (lambda _p: {"available": True, "engine": "whisper", "binary_path": "/usr/bin/whisper-cli"}),
        model_resolver=lambda _id: resolved_model,
        emit_fn=_emit,
        logger=logger,
    )
    return svc, plugin, events, logger


# ---------------------------------------------------------------------------
# Task 1: Recorder & temp WAV privacy tests
# ---------------------------------------------------------------------------


def test_recorder_reuses_cutscene_compute_pcm_dbfs() -> None:
    assert voice_recorder_mod.compute_pcm_dbfs is compute_pcm_dbfs


def test_recorder_privacy_temp_wav_mode_0600_and_header() -> None:
    pcm = _make_pcm_chunk(1000, byte_len=6400)
    wav_path = write_temp_wav_0600(pcm)
    try:
        if os.name != "nt":
            mode = stat.S_IMODE(os.stat(wav_path).st_mode)
            assert mode == 0o600
            # Private 0o700 parent dir (D-03), removed by safe_unlink.
            assert stat.S_IMODE(os.stat(os.path.dirname(wav_path)).st_mode) == 0o700
        with wave.open(wav_path, "rb") as wf:
            assert wf.getnchannels() == CHANNELS
            assert wf.getsampwidth() == SAMPLE_WIDTH
            assert wf.getframerate() == SAMPLE_RATE
            assert wf.readframes(wf.getnframes()) == pcm
    finally:
        safe_unlink(wav_path)
    assert not os.path.exists(wav_path)
    assert not os.path.exists(os.path.dirname(wav_path))


def test_recorder_privacy_temp_voice_wav_unlinks_on_exception() -> None:
    captured_path = ""
    with pytest.raises(RuntimeError, match="boom"), temp_voice_wav(_make_pcm_chunk(500)) as wav_path:
        captured_path = wav_path
        assert os.path.exists(wav_path)
        if os.name != "nt":
            assert stat.S_IMODE(os.stat(wav_path).st_mode) == 0o600
        raise RuntimeError("boom")
    assert captured_path
    assert not os.path.exists(captured_path)


def test_recorder_safe_unlink_ignores_missing() -> None:
    missing = "/tmp/definitely-does-not-exist-deckify-voice-12345.wav"
    assert safe_unlink(None) is None
    assert safe_unlink(missing) is None
    assert not os.path.exists(missing)


def test_recorder_build_parec_cmd_validation() -> None:
    cmd_default = build_parec_cmd("")
    assert cmd_default == [
        "/usr/bin/parec",
        "--format=s16le",
        "--rate=16000",
        "--channels=1",
        "--latency-msec=100",
    ]
    cmd_dev = build_parec_cmd("alsa_input.pci-0000_04_00.5.analog-stereo")
    assert cmd_dev[-2:] == ["--device", "alsa_input.pci-0000_04_00.5.analog-stereo"]

    with pytest.raises(ValueError):
        build_parec_cmd("-evil-flag")
    with pytest.raises(ValueError):
        build_parec_cmd("alsa_output.pci.monitor")


def test_recorder_strips_ld_library_path_and_stops_on_silence() -> None:
    captured_env: dict[str, str] = {}
    captured_cmd: list[str] = []
    levels: list[float] = []
    chunks = [
        _make_pcm_chunk(8000),  # speech
        _make_pcm_chunk(0),  # silence start
        _make_pcm_chunk(0),  # silence continues
        _make_pcm_chunk(0),  # silence triggers stop
        _make_pcm_chunk(0),
    ]
    fake_proc = _FakeProc(_FakeStdout(chunks, delay_sec=0.03))

    async def _factory(*cmd: str, **kwargs: Any) -> _FakeProc:
        captured_cmd.extend(cmd)
        captured_env.update(kwargs.get("env") or {})
        return fake_proc

    rec = VoiceRecorder(proc_factory=_factory)

    async def _run() -> dict[str, Any]:
        with patch.dict(os.environ, {"LD_LIBRARY_PATH": "/should/be/stripped"}):
            return await rec.record(
                on_level=lambda lvl: levels.append(lvl),
                silence_sec=0.05,
                max_sec=2.0,
            )

    res = asyncio.run(_run())
    assert res["ok"] is True
    assert res["speech_detected"] is True
    assert res["stop_reason"] == "silence"
    assert "LD_LIBRARY_PATH" not in captured_env
    assert "/usr/bin/parec" in captured_cmd  # via runuser deck-drop when root
    assert len(levels) >= 2
    assert all(0.0 <= lvl <= 1.0 for lvl in levels)
    assert fake_proc.terminated is True


def test_recorder_manual_stop() -> None:
    fake_proc = _FakeProc(_HangingStdout())

    async def _factory(*cmd: str, **kwargs: Any) -> _FakeProc:
        return fake_proc

    rec = VoiceRecorder(proc_factory=_factory)

    async def _run() -> dict[str, Any]:
        task = asyncio.create_task(rec.record(max_sec=5.0))
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        rec.request_stop()
        return await task

    res = asyncio.run(_run())
    assert res["ok"] is True
    assert res["stop_reason"] == "manual"
    assert fake_proc.terminated is True


def test_recorder_hard_timeout_and_sub_100ms_sigkill_termination() -> None:
    fake_proc = _FakeProc(_HangingStdout(), ignore_terminate=True)

    async def _factory(*cmd: str, **kwargs: Any) -> _FakeProc:
        return fake_proc

    rec = VoiceRecorder(proc_factory=_factory)

    async def _run() -> tuple[dict[str, Any], float]:
        res = await rec.record(max_sec=0.08)
        t0 = time.monotonic()
        # Verify _terminate_proc itself finishes in <100ms even if SIGTERM is ignored
        stubborn = _FakeProc(_HangingStdout(), ignore_terminate=True)
        await rec._terminate_proc(stubborn)
        elapsed_ms = (time.monotonic() - t0) * 1000.0
        assert stubborn.terminated is True
        assert stubborn.killed is True
        return res, elapsed_ms

    res, term_ms = asyncio.run(_run())
    assert res["ok"] is True
    assert res["stop_reason"] == "timeout"
    assert fake_proc.terminated is True
    assert fake_proc.killed is True
    assert term_ms < 100.0


# ---------------------------------------------------------------------------
# Task 2: VoiceSearchService orchestrator, ducking, routing & offline fallback
# ---------------------------------------------------------------------------


def test_service_score_match() -> None:
    assert score_match("Bohemian Rhapsody", "Bohemian Rhapsody", "Queen") == 1.0
    assert score_match("Queen Bohemian Rhapsody", "Bohemian Rhapsody", "Queen") == 1.0
    assert score_match("Bohemian", "Bohemian Rhapsody", "Queen") >= 0.85
    assert score_match("Rhapsody", "Bohemian Rhapsody", "Queen") >= 0.75
    assert score_match("Queen Rhapsody", "Bohemian Rhapsody", "Queen") >= 0.6
    assert score_match("Completely Unrelated", "Bohemian Rhapsody", "Queen") == 0.0
    assert score_match("", "Bohemian Rhapsody", "Queen") == 0.0


def test_service_get_status_snapshot(tmp_path: Any) -> None:
    svc, _, _, _ = _build_service(tmp_path)
    status = asyncio.run(svc.get_status())
    assert status["enabled"] is True
    assert status["state"] == "idle"
    assert status["engine"] == "whisper"
    assert status["available"] is True
    assert status["reason"] is None
    assert status["model"] == "base"
    assert status["model_installed"] is True
    assert status["language"] == "auto"
    assert status["mic_count"] == 1
    assert len(status["sources"]) == 1


def test_service_disabled_opt_in_gate(tmp_path: Any) -> None:
    rec = _FakeRecorder()
    svc, plugin, events, _ = _build_service(
        tmp_path,
        settings={"voice_search_enabled": False},
        recorder=rec,
    )
    res = asyncio.run(svc.start())
    assert res == {"ok": False, "error": "Voice search is disabled"}
    assert rec.record_calls == 0
    assert plugin._volume_fader.calls == []
    assert events == []


def test_service_unavailable_gates(tmp_path: Any) -> None:
    svc_no_engine, _, _, _ = _build_service(
        tmp_path,
        engine_resolver=lambda _p: {"available": False, "engine": None, "binary_path": None},
    )
    res = asyncio.run(svc_no_engine.start())
    assert res["ok"] is False
    assert res["reason"] == "unavailable"

    svc_no_model, _, _, _ = _build_service(tmp_path, model_path=str(tmp_path / "missing.bin"))
    res = asyncio.run(svc_no_model.start())
    assert res["ok"] is False
    assert res["reason"] == "unavailable"

    async def _no_mics() -> list[dict[str, Any]]:
        return []

    svc_no_mic, _, _, _ = _build_service(tmp_path, source_lister=_no_mics)
    res = asyncio.run(svc_no_mic.start())
    assert res["ok"] is False
    assert res["reason"] == "unavailable"


def test_service_ducking_restored_on_exception(tmp_path: Any) -> None:
    rec = _FakeRecorder()
    rec.error = RuntimeError("parec exploded")
    svc, plugin, _, _ = _build_service(tmp_path, recorder=rec)
    with pytest.raises(RuntimeError, match="parec exploded"):
        asyncio.run(svc.start())
    assert plugin._volume_fader.calls == [("voice", True), ("voice", False)]


def test_service_tap_to_toggle_and_chord_source(tmp_path: Any) -> None:
    rec = _FakeRecorder(hang=True)
    svc, plugin, events, _ = _build_service(tmp_path, recorder=rec)

    async def _run() -> tuple[dict[str, Any], dict[str, Any]]:
        t1 = asyncio.create_task(svc.start(source="chord"))
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        toggle_res = await svc.start(source="chord")
        first_res = await t1
        return toggle_res, first_res

    toggle_res, first_res = asyncio.run(_run())
    assert toggle_res["ok"] is True
    assert toggle_res["action"] == "stopping"
    assert first_res["ok"] is True
    assert rec.record_calls == 1
    assert plugin._volume_fader.calls == [("voice", True), ("voice", False)]
    state_events = [p for name, p in events if name == "voice_search_state"]
    assert state_events
    assert all(ev["source"] == "chord" for ev in state_events)


@pytest.mark.parametrize(
    "transcript,expected_action",
    [
        ("pause", "pause"),
        ("hervat", "resume"),
        ("volgende", "next"),
        ("previous track", "previous"),
        ("vind ik leuk", "like"),
    ],
)
def test_service_playback_intents(tmp_path: Any, transcript: str, expected_action: str) -> None:
    async def _tr(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"ok": True, "text": transcript, "error": None}

    svc, plugin, _, _ = _build_service(tmp_path, transcriber=_tr)
    res = asyncio.run(svc.start())
    assert res == {"ok": True, "action": expected_action, "source": "playback"}
    assert plugin.actions == [(expected_action, None)]


def test_service_play_confident_autoplay_and_ambiguous_search(tmp_path: Any) -> None:
    async def _tr_play(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"ok": True, "text": "speel Bohemian Rhapsody", "error": None}

    svc, plugin, _, _ = _build_service(tmp_path, transcriber=_tr_play)
    plugin.spotify_results = [
        {"name": "Bohemian Rhapsody", "artist": "Queen", "uri": "spotify:track:bohemian"},
        {"name": "Radio Ga Ga", "artist": "Queen", "uri": "spotify:track:gaga"},
    ]
    res = asyncio.run(svc.start())
    assert res["ok"] is True
    assert res["action"] == "played"
    assert res["source"] == "spotify"
    assert ("play_uri", "spotify:track:bohemian") in plugin.actions

    # Ambiguous / low-score result falls back to SearchTab results
    async def _tr_ambig(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"ok": True, "text": "play ambient rain sounds", "error": None}

    svc2, plugin2, _, _ = _build_service(tmp_path, transcriber=_tr_ambig)
    plugin2.spotify_results = [{"name": "Completely Different Song", "artist": "Nobody", "uri": "spotify:track:x"}]
    res2 = asyncio.run(svc2.start())
    assert res2["ok"] is True
    assert res2["action"] == "search"
    assert res2["source"] == "spotify"
    assert res2["query"] == "ambient rain sounds"
    assert not any(a == "play_uri" for a, _ in plugin2.actions)


def test_service_fallback_travel_mode_and_spotify_error_to_local_tracks(tmp_path: Any) -> None:
    async def _tr(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"ok": True, "text": "play Stardust", "error": None}

    # Travel Mode -> local_music autoplay
    svc, plugin, _, _ = _build_service(tmp_path, settings={"travel_mode": True}, transcriber=_tr)
    plugin._storage.tracks = [{"title": "Stardust", "artist": "Hoagy", "path": "/music/stardust.flac"}]
    res = asyncio.run(svc.start())
    assert res["ok"] is True
    assert res["action"] == "played"
    assert res["source"] == "local"
    assert res["fallback"] is True
    assert plugin._storage.queries == ["Stardust"]
    assert ("play_local_track", "/music/stardust.flac") in plugin.actions

    # Spotify error -> local_music search fallback when ambiguous
    async def _tr_search(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"ok": True, "text": "search synthwave", "error": None}

    svc2, plugin2, _, _ = _build_service(tmp_path, transcriber=_tr_search)
    plugin2.spotify_error = RuntimeError("network offline")
    plugin2._storage.tracks = [{"title": "Nightdrive", "artist": "Kavinsky", "path": "/music/night.flac"}]
    res2 = asyncio.run(svc2.start())
    assert res2["ok"] is True
    assert res2["action"] == "search"
    assert res2["source"] == "local"
    assert res2["fallback"] is True
    assert plugin2._storage.queries == ["synthwave"]


# ---------------------------------------------------------------------------
# Task 3: Privacy audit tests — zero transcript logging & Diagnostics Zip
# ---------------------------------------------------------------------------


def test_privacy_sentinel_transcript_never_logged_or_leaked_in_errors(tmp_path: Any) -> None:
    sentinel = "super secret sentinel song 999"

    async def _tr(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {"ok": True, "text": f"play {sentinel}", "error": None}

    svc, plugin, events, logger = _build_service(tmp_path, transcriber=_tr)
    plugin.spotify_results = [{"name": "Unrelated Track", "artist": "Other", "uri": "spotify:track:1"}]

    res = asyncio.run(svc.start())
    assert res["ok"] is True

    for _lvl, msg in logger.records:
        assert sentinel not in msg
        assert f"play {sentinel}" not in msg

    for _name, payload in events:
        if "error" in payload and payload["error"] is not None:
            assert sentinel not in str(payload["error"])


def test_privacy_temp_wav_cleaned_after_failed_transcription(tmp_path: Any) -> None:
    seen_wavs: list[str] = []

    async def _failing_tr(binary: str, model: str, wav_path: str, language: str = "auto") -> dict[str, Any]:
        seen_wavs.append(wav_path)
        assert os.path.exists(wav_path)
        raise RuntimeError("whisper crashed")

    svc, _, _, _ = _build_service(tmp_path, transcriber=_failing_tr)
    res = asyncio.run(svc.start())
    assert res["ok"] is False
    assert res["reason"] == "transcribe_error"
    assert len(seen_wavs) == 1
    assert not os.path.exists(seen_wavs[0])

    leftovers = glob.glob(os.path.join(tempfile.gettempdir(), "deckify-voice-*.wav"))
    assert not [p for p in leftovers if p in seen_wavs]


def test_privacy_diagnostics_zip_excludes_voice_models_and_temp_wavs(tmp_path: Any) -> None:
    cache_dir = tmp_path / "cache"
    models_dir = cache_dir / "voice_models"
    models_dir.mkdir(parents=True)
    (models_dir / "ggml-base.bin").write_bytes(b"binary-model-data")

    log_dir = tmp_path / "logs"
    log_dir.mkdir(parents=True)
    (log_dir / "deckify.log").write_text("INFO voice_search intent=play source=spotify ok=True\n", encoding="utf-8")
    (log_dir / "deckify-voice-leak.wav").write_bytes(b"RIFFfakewav")

    out_dir = tmp_path / "out"
    plugin = _FakePlugin({"voice_search_enabled": True, "voice_search_model": "base"})

    with patch.object(common, "CACHE_DIR", str(cache_dir)):
        result = asyncio.run(export_diagnostics_zip(plugin, output_dir=str(out_dir), log_dir=str(log_dir)))

    assert result["ok"] is True
    with zipfile.ZipFile(result["path"], "r") as zf:
        names = zf.namelist()

    assert names
    for name in names:
        assert "voice_models" not in name
        assert not name.endswith(".bin")
        assert "deckify-voice-" not in name
