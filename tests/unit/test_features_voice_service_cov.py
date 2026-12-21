"""Focused branch & line coverage tests for py_modules.features.voice.service."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.features.voice.service import (
    VoiceSearchService,
    _extract_track_fields,
    _rank_candidates,
    score_match,
)


def test_voice_service_scoring_and_extractors() -> None:
    assert score_match("", "Title") == 0.0
    assert score_match("daft punk around", "Around the World", "Daft Punk") > 0.0
    assert score_match("alpha beta", "gamma delta", "epsilon") == 0.0
    assert score_match("rock", "Rock Anthem", "Band") >= 0.85

    assert _extract_track_fields({"name": "Song", "artist": {"name": "DictArtist"}}) == ("Song", "DictArtist")
    assert _extract_track_fields({"title": "Song2", "artists": [{"name": "ListDict"}]}) == ("Song2", "ListDict")
    assert _extract_track_fields({"title": "Song3", "artists": ["StrArtist"]}) == ("Song3", "StrArtist")

    ranked = _rank_candidates("Song", ["not-a-dict", {"name": "Song"}, {"name": "Other"}])
    assert len(ranked) == 2
    assert ranked[0][1]["name"] == "Song"


@pytest.mark.asyncio
async def test_voice_service_status_helpers_and_fallbacks(tmp_path) -> None:
    model_file = tmp_path / "ggml-base.bin"
    model_file.write_bytes(b"model")

    svc_no_plugin = VoiceSearchService(plugin=None)
    assert svc_no_plugin._get_fader() is None
    assert svc_no_plugin._get_storage() is None
    await svc_no_plugin._set_voice_duck(True)
    assert await svc_no_plugin._search_local("hi") == []
    assert await svc_no_plugin._play_local_track({"path": "/a.mp3"}) is False
    assert await svc_no_plugin._search_spotify("hi") == (False, [])
    assert await svc_no_plugin._play_spotify_uri({"uri": "spotify:track:1"}) is False
    assert (await svc_no_plugin._dispatch_playback_intent("pause"))["ok"] is True

    # get_status: engine resolver raises -> missing_engine
    svc = VoiceSearchService(
        plugin=SimpleNamespace(_settings={"voice_search_enabled": True, "voice_search_model": "base"}),
        engine_resolver=lambda _bin: (_ for _ in ()).throw(RuntimeError("boom")),
        model_resolver=lambda _m: str(model_file),
        source_lister=AsyncMock(return_value=[{"name": "mic1"}]),
        logger=object(),
    )
    st = await svc.get_status()
    assert st["available"] is False and st["reason"] == "missing_engine"

    # get_status: non-dict engine_info & non-list sources
    svc._engine_resolver = lambda _bin: "bad"
    svc._source_lister = AsyncMock(side_effect=RuntimeError("no pactl"))
    st2 = await svc.get_status()
    assert st2["available"] is False and st2["mic_count"] == 0

    # get_status: missing_model
    svc._engine_resolver = lambda _bin: {"available": True, "engine": "whisper.cpp", "binary_path": "/bin/w"}
    svc._model_resolver = lambda _m: (_ for _ in ()).throw(RuntimeError("bad model"))
    st3 = await svc.get_status()
    assert st3["reason"] == "missing_model"

    # get_status: missing_mic
    svc._model_resolver = lambda _m: str(model_file)
    svc._source_lister = AsyncMock(return_value=[])
    st4 = await svc.get_status()
    assert st4["reason"] == "missing_mic"

    # stop when idle vs active
    assert svc.stop()["action"] == "idle"
    svc._recorder = MagicMock()
    svc._listening = True
    assert svc.stop()["action"] == "stopping"
    svc._recorder.request_stop.assert_called_once()
    svc._listening = False

    # _emit with no callable emitter does not raise
    svc._emit_fn = None
    with patch("py_modules.features.voice.service.decky", SimpleNamespace(emit=None, logger=object())):
        await svc._emit("voice_search_state", {"state": "idle"})


@pytest.mark.asyncio
async def test_voice_service_spotify_and_local_routing() -> None:
    plugin = SimpleNamespace(
        _settings={"voice_search_enabled": True},
        search_tracks=AsyncMock(side_effect=RuntimeError("offline")),
        play_uri=AsyncMock(return_value={"ok": False}),
        play_local_track=AsyncMock(return_value={"ok": False}),
        _storage=SimpleNamespace(list_local_tracks=AsyncMock(return_value=[{"name": "Local Song", "path": "/a.mp3"}])),
    )
    svc = VoiceSearchService(plugin=plugin)

    # Spotify exception -> falls back to local; local play returns ok=False -> search result
    res = await svc._route_query_intent("play", "Local Song")
    assert res["source"] == "local"
    assert res["fallback"] is True
    assert res["action"] == "search"

    # Spotify ok=False dict
    plugin.search_tracks = AsyncMock(return_value={"ok": False})
    assert await svc._search_spotify("x") == (False, [])

    # Spotify nested items dict
    plugin.search_tracks = AsyncMock(return_value={"tracks": {"items": [{"name": "Nested", "uri": "u1"}]}})
    ok, items = await svc._search_spotify("Nested")
    assert ok is True and items[0]["name"] == "Nested"

    # Spotify list result
    plugin.search_tracks = AsyncMock(return_value=[{"name": "ListItem", "uri": "u2"}])
    ok, items = await svc._search_spotify("ListItem")
    assert ok is True and items[0]["name"] == "ListItem"

    # play_spotify_uri with no uri -> False; with non-dict return -> True
    assert await svc._play_spotify_uri({}) is False
    plugin.play_uri = AsyncMock(return_value=True)
    assert await svc._play_spotify_uri({"uri": "spotify:track:1"}) is True


@pytest.mark.asyncio
async def test_voice_service_start_session_error_branches(tmp_path) -> None:
    model_file = tmp_path / "ggml-base.bin"
    model_file.write_bytes(b"model")
    events: list[dict] = []

    async def emit(_name: str, payload: dict) -> None:
        events.append(payload)

    plugin = SimpleNamespace(_settings={"voice_search_enabled": True, "voice_search_model": "base"})
    recorder = MagicMock()
    recorder.record = AsyncMock(return_value={"ok": False, "error": "mic_busy"})
    svc = VoiceSearchService(
        plugin=plugin,
        recorder=recorder,
        engine_resolver=lambda _b: {"available": True, "engine": "whisper", "binary_path": "/bin/w"},
        model_resolver=lambda _m: str(model_file),
        source_lister=AsyncMock(return_value=[{"name": "mic1"}]),
        transcriber=AsyncMock(return_value={"ok": True, "text": "zzzzqqqq"}),
        emit_fn=emit,
    )

    # Recorder failure
    res_rec = await svc.start("ui")
    assert res_rec["ok"] is False and res_rec["reason"] == "record_error"

    # Engine resolver exception
    svc._engine_resolver = lambda _b: (_ for _ in ()).throw(RuntimeError("boom"))
    res_eng = await svc.start("ui")
    assert res_eng["ok"] is False and res_eng["reason"] == "unavailable"

    # Source lister exception
    svc._engine_resolver = lambda _b: {"available": True, "engine": "whisper", "binary_path": "/bin/w"}
    svc._source_lister = AsyncMock(side_effect=RuntimeError("boom"))
    res_src = await svc.start("ui")
    assert res_src["ok"] is False and res_src["reason"] == "unavailable"

    # Transcriber raises
    svc._source_lister = AsyncMock(return_value=[{"name": "mic1"}])
    recorder.record = AsyncMock(return_value={"ok": True, "pcm": b"\x00\x01" * 100, "duration_ms": 500})
    svc._transcriber = AsyncMock(side_effect=RuntimeError("stt boom"))
    res_tr_exc = await svc.start("ui")
    assert res_tr_exc["ok"] is False and res_tr_exc["reason"] == "transcribe_error"

    # Transcriber returns ok=False
    svc._transcriber = AsyncMock(return_value={"ok": False, "error": "bad_wav"})
    res_tr_fail = await svc.start("ui")
    assert res_tr_fail["ok"] is False and res_tr_fail["error"] == "bad_wav"

    # Unknown intent
    svc._transcriber = AsyncMock(return_value={"ok": True, "text": "zzzzqqqq"})
    with patch("py_modules.features.voice.service.parse_voice_intent", return_value={"intent": "unknown", "query": ""}):
        res_unk = await svc.start("ui")
    assert res_unk["ok"] is True and res_unk["action"] == "unknown"
