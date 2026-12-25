"""Round 6 unit coverage tests for local_music.metadata, soundtrack, stats, and voice.service."""

from __future__ import annotations

import asyncio
import io
import json
import struct
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.features import soundtrack, stats
from py_modules.features.local_music import metadata
from py_modules.features.voice import service as voice_service


# ── local_music/metadata.py ──────────────────────────────────────────────────


def test_metadata_id3v2_and_flac_edge_cases(tmp_path):
    # v2.2 frame exceeding total and unknown frame ID
    v22_unknown = b"XYZ" + (3).to_bytes(3, "big") + b"abc"
    v22_too_big = b"TT2" + (99).to_bytes(3, "big") + b"\x00hi"
    fields, cover = metadata._parse_id3v2_frames(v22_unknown + v22_too_big, 2, 0)
    assert fields == {}
    assert cover is None

    # v2.4 non-synchsafe size larger than remaining tag -> breaks cleanly
    v24_bad = b"TIT2" + b"\xff\xff\xff\xff" + b"\x00\x00" + b"data"
    fields2, _ = metadata._parse_id3v2_frames(v24_bad, 4, 0)
    assert fields2 == {}

    # v2.4 APIC frame with unsync flag set (0x02) and unknown text frame
    jpeg_bytes = b"\xff\xd8\xff\xe0" + b"\x00" * 16
    apic_payload = b"\x00image/jpeg\x00\x03desc\x00" + jpeg_bytes
    apic_frame = b"APIC" + bytes([0, 0, 0, len(apic_payload)]) + b"\x00\x02" + apic_payload
    unk_frame = b"XXXX" + b"\x00\x00\x00\x03" + b"\x00\x00" + b"abc"
    fields3, cover3 = metadata._parse_id3v2_frames(apic_frame + unk_frame, 4, 0)
    assert fields3 == {}
    assert cover3 is not None and cover3[1] == "image/jpeg"

    # _estimate_mp3_duration_ms handles OSError from read
    class _FailReader:
        def seek(self, _pos):
            pass

        def read(self, _n):
            raise OSError("read error")

    assert metadata._estimate_mp3_duration_ms(_FailReader(), 0, 1000, False) == 0

    # _parse_flac_vorbis_comment truncated and unknown key
    assert metadata._parse_flac_vorbis_comment(struct.pack("<I", 2) + b"ok") == {}
    vc = struct.pack("<I", 2) + b"ok" + struct.pack("<I", 1) + struct.pack("<I", 11) + b"UNKNOWN=val"
    assert metadata._parse_flac_vorbis_comment(vc) == {}

    # _read_flac_picture truncated variants
    assert metadata._read_flac_picture(io.BytesIO(b"\x00" * 4), 4) is None
    assert metadata._read_flac_picture(io.BytesIO(struct.pack(">II", 3, 100) + b"\x00" * 40), 50) is None
    short_desc = struct.pack(">II", 3, 0) + struct.pack(">I", 100) + b"\x00" * 40
    assert metadata._read_flac_picture(io.BytesIO(short_desc), len(short_desc)) is None
    assert metadata._read_flac_picture(io.BytesIO(b"\x00" * 8), 8) is None


def test_metadata_parse_flac_and_mp3_failures(tmp_path, monkeypatch):
    # FLAC with truncated block header and unknown block type
    flac_path = tmp_path / "weird.flac"
    unk_blk = bytes([0x01, 0x00, 0x00, 0x02]) + b"\x00\x00"
    flac_path.write_bytes(b"fLaC" + unk_blk + b"\x80\x00")
    meta = metadata._parse_flac(flac_path, str(tmp_path), flac_path.stat().st_size, 0.0)
    assert meta is not None and meta.format == "flac"

    # FLAC with PICTURE block returning None (too short)
    flac_pic = tmp_path / "badpic.flac"
    pic_blk = bytes([0x86, 0x00, 0x00, 0x04]) + b"\x00\x00\x00\x00"
    flac_pic.write_bytes(b"fLaC" + pic_blk)
    meta_pic = metadata._parse_flac(flac_pic, str(tmp_path), flac_pic.stat().st_size, 0.0)
    assert meta_pic is not None and meta_pic.cover_bytes is None

    # find_folder_cover with invalid image bytes
    audio = tmp_path / "song.mp3"
    audio.write_bytes(b"\x00" * 10)
    (tmp_path / "folder.jpg").write_bytes(b"not an image")
    assert metadata.find_folder_cover(audio, [tmp_path.resolve()]) is None

    # _parse_flac OSError on open
    monkeypatch.setattr(Path, "open", lambda *_a, **_kw: (_ for _ in ()).throw(OSError("denied")))
    assert metadata._parse_flac(flac_path, str(tmp_path), 100, 0.0) is None

    # parse_audio_metadata catches unexpected Exception
    monkeypatch.setattr(Path, "stat", lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("boom")))
    assert metadata.parse_audio_metadata(audio) is None


# ── soundtrack.py ────────────────────────────────────────────────────────────


def test_soundtrack_sanitize_and_profile_edges(monkeypatch):
    assert soundtrack._sanitize_cover_url("http://example.com/a.jpg") == ""
    assert soundtrack._sanitize_cover_url("javascript:alert(1)") == ""

    plugin = SimpleNamespace(_settings={"soundtrack_launch_debounce": "bad"}, _save_settings=lambda _s: None)
    mgr = soundtrack.SoundtrackManager(plugin)
    assert mgr._setting_float("soundtrack_launch_debounce", 3.5) == 3.5

    sanitized = mgr._sanitize_profile(
        100,
        {
            "playlists": ["not-a-dict", {"uri": "spotify:playlist:abc", "name": "Mix", "image": "https://i/a.jpg"}],
            "rotation_index": "bad",
            "resume_mode": "fresh_start",
            "volume_override": "bad",
            "auto_mute_overlay_override": True,
            "eq_preset": 123,
            "ducking_level_override": "bad",
            "last_position_ms": "bad",
        },
    )
    assert len(sanitized["playlists"]) == 1
    assert sanitized["resume_mode"] == "fresh_start"
    assert sanitized["volume_override"] is None
    assert sanitized["auto_mute_overlay_override"] is True
    assert sanitized["eq_preset"] is None
    assert sanitized["ducking_level_override"] is None
    assert sanitized["last_position_ms"] is None

    assert mgr._resolve_known_app_name(100, {"app_name": ""}) == ""
    assert mgr._match_vdf_game_name(100, "not-a-list") == ""
    assert mgr._match_vdf_game_name(100, [{"app_id": True, "name": "Bool"}]) == ""

    assert mgr.save_profile(100, "not-a-dict")["ok"] is False  # type: ignore[arg-type]
    assert mgr.delete_profile("bad")["ok"] is False  # type: ignore[arg-type]
    assert mgr.resolve_playlist({"playlists": []}) is None


@pytest.mark.asyncio
async def test_soundtrack_async_helpers_and_rpc_edges(monkeypatch):
    plugin = SimpleNamespace(
        _settings={},
        _save_settings=lambda _s: None,
        _ensure_token=AsyncMock(side_effect=RuntimeError("no token")),
        play_tracks=AsyncMock(return_value={"ok": False}),
        _auto_transfer_and_play=AsyncMock(side_effect=RuntimeError("wake fail")),
        control_playback=AsyncMock(side_effect=RuntimeError("pause fail")),
    )
    mgr = soundtrack.SoundtrackManager(plugin)

    monkeypatch.setattr(soundtrack.vdf_parser, "get_installed_games", lambda: (_ for _ in ()).throw(RuntimeError("x")))
    assert await mgr._resolve_app_name_async(999, {"app_name": ""}) == ""
    assert await mgr.get_player_state() is None
    assert (await mgr._play(context_uri="spotify:playlist:1"))["ok"] is False
    await mgr._pause()
    assert mgr._internal_action is False

    # _delayed_launch & _delayed_exit stale generation guards
    monkeypatch.setattr(asyncio, "sleep", AsyncMock())
    mgr._lifecycle_generation = 5
    await mgr._delayed_launch(100, generation=4)
    mgr._pending_launch_app_id = 999
    await mgr._delayed_launch(100, generation=5)
    await mgr._delayed_exit(100, generation=4)
    assert mgr._active_game_app_id is None

    # bind_current_music_to_game_rpc invalid id
    plugin._get_soundtrack_manager = lambda: mgr
    assert (await soundtrack.bind_current_music_to_game_rpc(plugin, "bad"))["ok"] is False  # type: ignore[arg-type]

    # _resolve_context_metadata error path
    name, image = await mgr._resolve_context_metadata("spotify:playlist:abc123")
    assert (name, image) == ("", "")


@pytest.mark.asyncio
async def test_soundtrack_launch_and_exit_branches(monkeypatch):
    plugin = SimpleNamespace(
        _settings={
            "soundtrack_unbound_policy": "pause",
            "active_game_override_snapshot": {"app_id": 100},
            "auto_ducking": False,
        },
        _save_settings=lambda _s: None,
        _equalizer_manager=SimpleNamespace(),
        _volume_fader=None,
        _cutscene_detector=SimpleNamespace(
            start=AsyncMock(side_effect=RuntimeError("cs start err")),
            stop=AsyncMock(side_effect=RuntimeError("cs stop err")),
        ),
        control_playback=AsyncMock(),
        play_tracks=AsyncMock(return_value={"ok": True}),
    )
    mgr = soundtrack.SoundtrackManager(plugin)
    monkeypatch.setattr(soundtrack.decky, "emit", AsyncMock())
    monkeypatch.setattr(soundtrack.resilience, "is_local_device_active", lambda _p: True)

    # Clear crash recovery snapshot when no ephemeral overrides
    await mgr.apply_active_audio_profile(100, None)
    assert plugin._settings["active_game_override_snapshot"] is None

    # Launch with no profile and unbound_policy == "pause"
    mgr._pre_game_snapshot = {"is_playing": True}
    await mgr._run_launch(100)
    assert mgr._playback_altered is True

    # Exit with sleep_locked fader
    fader = SimpleNamespace(_sleep_locked=True, _game_override={"x": 1}, _duck_reasons={"game", "overlay"})
    plugin._volume_fader = fader
    mgr._playback_altered = False
    await mgr._run_exit(100)
    assert fader._game_override is None
    assert fader._duck_reasons == set()

    # Exit with overlay duck discard & restore_snapshot track_uri only
    fader2 = SimpleNamespace(_sleep_locked=False, _duck_reasons={"overlay"}, _cached_sink_input_id=5)
    plugin._volume_fader = fader2
    mgr._playback_altered = True
    mgr._user_paused_in_game = False
    mgr._pre_game_snapshot = {"is_playing": True, "track_uri": "spotify:track:123", "position_ms": 5000}
    monkeypatch.setattr(mgr, "get_player_state", AsyncMock(return_value=None))
    await mgr._run_exit(100)
    assert "overlay" not in fader2._duck_reasons
    plugin.play_tracks.assert_awaited()


# ── stats.py ─────────────────────────────────────────────────────────────────


def test_stats_helpers_sanitize_and_merge(tmp_path):
    assert stats._safe_nonneg_int(True, 7) == 7
    assert stats._safe_nonneg_int("bad", 3) == 3

    target = {
        "t1": {"id": "t1", "name": "", "ms": 100, "play_count": 1, "last_played_at": "2026-01-01"},
    }
    stats._merge_entity_bucket(
        target,
        "t1",
        {"id": "t1", "name": "Song", "ms": 50, "play_count": 1, "last_played_at": "2026-01-02"},
        ("id", "name"),
    )
    assert target["t1"]["ms"] == 150
    assert target["t1"]["name"] == "Song"
    assert target["t1"]["last_played_at"] == "2026-01-02"

    assert stats._sanitize_entity_map("not-a-dict", ("id",)) == {}
    assert stats._sanitize_entity_map({"": {}, "ok": "not-a-dict"}, ("id",)) == {}
    assert stats._sanitize_day_bucket("bad")["music_ms"] == 0
    assert stats._sanitize_stats_payload("bad") == {"version": 1, "days": {}}
    assert stats._sanitize_stats_payload({"days": "bad"}) == {"version": 1, "days": {}}

    payload = {
        "days": {
            "not-a-date": {},
            "2026-01-01": {
                "music_ms": 100,
                "games": {
                    "0": {"app_id": 0, "total_ms": 50, "tracks": {"t1": {"id": "t1", "is_spoken": True}}},
                    "440": {"app_id": 440, "name": "TF2", "total_ms": 50, "tracks": {}},
                },
            },
        }
    }
    sanitized = stats._sanitize_stats_payload(payload)
    assert "not-a-date" not in sanitized["days"]
    assert sanitized["days"]["2026-01-01"]["games"]["0"]["name"] == "SteamOS / No Game"

    dest = {"music_ms": 0, "podcast_ms": 0, "games": {"440": {"app_id": 440, "name": "", "total_ms": 10, "tracks": {}}}}
    stats._merge_day_buckets(dest, sanitized["days"]["2026-01-01"])
    assert dest["games"]["440"]["name"] == "TF2"
    assert dest["games"]["0"]["tracks"]["t1"]["is_spoken"] is True


def test_stats_tracker_backup_load_save_import_export(tmp_path, monkeypatch):
    stats_file = tmp_path / "stats.json"
    stats_file.write_text("{corrupt", encoding="utf-8")
    (tmp_path / "stats.json.corrupt").write_text("old", encoding="utf-8")

    tracker = stats.StatsTracker(stats_file=str(stats_file))
    assert tracker._read_failed is True
    # _save_unlocked is a no-op when _read_failed is True
    tracker._save_unlocked()

    # Storage load error branch
    bad_storage = SimpleNamespace(get_stats_payload=MagicMock(side_effect=RuntimeError("db fail")))
    tracker_bad = stats.StatsTracker(stats_file=str(tmp_path / "s2.json"), storage=bad_storage)
    assert tracker_bad._read_failed is True

    # Normal tracker: tick, flush, export, import replace/merge/invalid
    ok_file = tmp_path / "ok.json"
    t = stats.StatsTracker(stats_file=str(ok_file))
    t.record_tick(is_playing=True, track_id="tr1", track_meta={"name": "Track"}, active_game_app_id=None, enabled=False)
    t.record_tick(is_playing=True, track_id="tr1", track_meta={"name": "Track"}, active_game_app_id=None)
    t._last_tick_mono = (t._last_tick_mono or 0.0) - 12.0
    t.record_tick(is_playing=True, track_id="tr1", track_meta={"name": "Track"}, active_game_app_id=None)
    t.on_playback_stopped()
    assert ok_file.exists()

    exported = t.export_data()
    assert "days" in exported

    with pytest.raises(ValueError, match="replace"):
        t.import_data(exported, mode="invalid")

    t.import_data(exported, mode="merge")
    res = t.get_stats("all_time")
    assert res["ok"] is True
    assert res["game_pairings"][0]["app_id"] == 0


# ── voice/service.py ─────────────────────────────────────────────────────────


def test_voice_service_scoring_and_extract_helpers():
    assert voice_service.score_match("!!!", "Track") == 0.0
    assert voice_service.score_match("zzz", "alpha beta") == 0.0
    assert voice_service._extract_track_fields({"name": "T", "artist": {"name": "DictArt"}}) == ("T", "DictArt")
    assert voice_service._extract_track_fields({"name": "T", "artists": [{"name": "ListArt"}]}) == ("T", "ListArt")
    assert voice_service._extract_track_fields({"name": "T", "artists": ["StrArt"]}) == ("T", "StrArt")
    assert voice_service._rank_candidates("q", ["not-a-dict", {"name": "q"}])[0][0] == 1.0


@pytest.mark.asyncio
async def test_voice_service_status_stop_and_edge_paths(monkeypatch):
    svc_bare = voice_service.VoiceSearchService(
        plugin=None,
        engine_resolver=lambda _b: (_ for _ in ()).throw(RuntimeError("no eng")),
        model_resolver=lambda _m: (_ for _ in ()).throw(RuntimeError("no model")),
        source_lister=AsyncMock(side_effect=RuntimeError("no mic")),
        logger=SimpleNamespace(),
    )
    assert svc_bare._get_fader() is None
    assert svc_bare._get_storage() is None
    svc_bare._log_meta("info", ok=True)
    await svc_bare._set_voice_duck(True)
    assert svc_bare.stop()["action"] == "idle"

    status = await svc_bare.get_status()
    assert status["available"] is False
    assert status["reason"] == "missing_engine"

    svc_model = voice_service.VoiceSearchService(
        plugin=SimpleNamespace(_settings={"voice_search_enabled": True}),
        engine_resolver=lambda _b: {"available": True, "engine": "whisper", "binary_path": "/bin/w"},
        model_resolver=lambda _m: "/nonexistent/model.bin",
        source_lister=AsyncMock(return_value=[]),
    )
    st_model = await svc_model.get_status()
    assert st_model["reason"] == "missing_model"

    svc_mic = voice_service.VoiceSearchService(
        plugin=SimpleNamespace(_settings={"voice_search_enabled": True}),
        engine_resolver=lambda _b: {"available": True, "engine": "whisper", "binary_path": "/bin/w"},
        model_resolver=lambda _m: __file__,
        source_lister=AsyncMock(return_value=[]),
    )
    st_mic = await svc_mic.get_status()
    assert st_mic["reason"] == "missing_mic"

    svc_active = voice_service.VoiceSearchService(
        plugin=SimpleNamespace(_settings={}),
        recorder=SimpleNamespace(request_stop=MagicMock()),
    )
    svc_active._session_active = True
    assert svc_active.stop()["action"] == "stopping"


@pytest.mark.asyncio
async def test_voice_service_routing_and_session_errors(monkeypatch, tmp_path):
    plugin = SimpleNamespace(
        _settings={"voice_search_enabled": True, "travel_mode": False},
        search_tracks=AsyncMock(side_effect=RuntimeError("offline")),
        play_local_track=AsyncMock(return_value={"ok": True}),
        play_uri=AsyncMock(return_value={"ok": True}),
        _storage=SimpleNamespace(list_local_tracks=AsyncMock(return_value=[{"title": "Hero", "path": "/m/hero.mp3"}])),
    )
    svc = voice_service.VoiceSearchService(
        plugin=plugin,
        recorder=SimpleNamespace(
            record=AsyncMock(return_value={"ok": False, "error": "mic_busy"}),
            request_stop=MagicMock(),
        ),
        engine_resolver=lambda _b: {"available": True, "engine": "whisper", "binary_path": "/bin/w"},
        model_resolver=lambda _m: __file__,
        source_lister=AsyncMock(return_value=["default"]),
        emit_fn=AsyncMock(),
    )

    assert (await svc._dispatch_playback_intent("pause"))["ok"] is True
    assert await svc._play_spotify_uri({"uri": "spotify:track:1"}) is True
    assert await svc._play_spotify_uri({}) is False

    routed = await svc._route_query_intent("play", "Hero")
    assert routed["action"] == "played"
    assert routed["source"] == "local"

    # Record error
    res_rec_err = await svc.start("ui")
    assert res_rec_err["reason"] == "record_error"

    # Transcribe exception
    svc._recorder = SimpleNamespace(
        record=AsyncMock(return_value={"ok": True, "pcm": b"\x00\x01" * 100, "duration_ms": 100}),
        request_stop=MagicMock(),
    )
    svc._transcriber = AsyncMock(side_effect=RuntimeError("stt crash"))
    res_tr_exc = await svc.start("ui")
    assert res_tr_exc["reason"] == "transcribe_error"

    # Transcribe ok=False
    svc._transcriber = AsyncMock(return_value={"ok": False, "error": "bad_wav"})
    res_tr_bad = await svc.start("ui")
    assert res_tr_bad["reason"] == "transcribe_error"

    # Unknown intent
    svc._transcriber = AsyncMock(return_value={"ok": True, "text": ""})
    res_unk = await svc.start("ui")
    assert res_unk["action"] == "unknown"
