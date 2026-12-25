"""Unit tests closing Phase 50 coverage gaps in soundtrack, metadata, and stats."""

from __future__ import annotations

import asyncio
import json
import struct
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from py_modules.features import soundtrack as st_mod
from py_modules.features import stats as stats_mod
from py_modules.features.local_music import metadata as md_mod

# ── Helpers ──────────────────────────────────────────────────────────────────


class _FakePlugin:
    def __init__(self, settings: dict | None = None):
        self._settings = settings if settings is not None else {}
        self.saved = []
        self.play_calls = []
        self.control_calls = []
        self.shuffle_calls = []
        self._equalizer_manager = None
        self._volume_fader = None
        self._cutscene_detector = None
        self._ensure_token = AsyncMock(return_value="tok")
        self._auto_transfer_and_play = AsyncMock(return_value={"ok": False})
        self._clear_active_eq_preview = AsyncMock()
        self._manager = None

    def _save_settings(self, s):
        self.saved.append(dict(s))

    async def play_tracks(self, **kwargs):
        self.play_calls.append(kwargs)
        return {"ok": True}

    async def control_playback(self, action):
        self.control_calls.append(action)
        return {"ok": True}

    async def set_shuffle(self, state):
        self.shuffle_calls.append(state)
        return {"ok": True}

    def _get_soundtrack_manager(self):
        return self._manager


def _make_id3v2_frame(frame_id: bytes, payload: bytes, major: int = 3, flags: int = 0) -> bytes:
    if major == 2:
        return frame_id + len(payload).to_bytes(3, "big") + payload
    if major == 4:
        sz = len(payload)
        sync = bytes([(sz >> 21) & 0x7F, (sz >> 14) & 0x7F, (sz >> 7) & 0x7F, sz & 0x7F])
        return frame_id + sync + bytes([0, flags]) + payload
    return frame_id + struct.pack(">I", len(payload)) + bytes([0, flags]) + payload


# ── soundtrack.py ────────────────────────────────────────────────────────────


class TestSoundtrackGaps:
    def test_persist_fallback_and_setting_float_invalid(self, monkeypatch):
        saved = []
        monkeypatch.setattr(st_mod, "_save_settings", lambda s: saved.append(s))
        plugin = SimpleNamespace(_settings={"soundtrack_launch_debounce": "not-a-float"})
        mgr = st_mod.SoundtrackManager(plugin)
        mgr._persist()
        assert saved == [plugin._settings]
        assert mgr._setting_float("soundtrack_launch_debounce", 3.5) == 3.5

    def test_get_profiles_non_dict_and_sanitize_branches(self):
        plugin = _FakePlugin({"game_audio_profiles": "bad"})
        mgr = st_mod.SoundtrackManager(plugin)
        profiles = mgr.get_profiles()
        assert profiles == {}
        assert plugin._settings["game_audio_profiles"] == {}

        sanitized = mgr._sanitize_profile(
            123,
            {
                "app_name": "  Game  ",
                "playlists": ["skip-me", {"uri": "https://bad"}, {"uri": "spotify:playlist:1", "name": "P"}],
                "mode": "rotation",
                "rotation_index": "bad",
                "resume_mode": "fresh_start",
                "always_auto_start": 1,
                "exit_policy": "pause",
                "volume_override": "not-int",
                "ducking_override": None,
                "auto_mute_overlay_override": "not-bool",
                "eq_preset": 999,
                "eq_custom_bands": "not-list",
                "ducking_level_override": "not-int",
                "last_track_uri": "spotify:track:abc",
                "last_context_uri": "bad",
                "last_position_ms": "not-int",
            },
        )
        assert sanitized["app_name"] == "Game"
        assert sanitized["playlists"] == [{"uri": "spotify:playlist:1", "name": "P", "image": ""}]
        assert sanitized["mode"] == "rotation"
        assert "rotation_index" not in sanitized
        assert sanitized["resume_mode"] == "fresh_start"
        assert sanitized["always_auto_start"] is True
        assert sanitized["exit_policy"] == "pause"
        assert sanitized["volume_override"] is None
        assert sanitized["ducking_override"] is None
        assert sanitized["auto_mute_overlay_override"] is None
        assert sanitized["eq_preset"] is None
        assert sanitized["eq_custom_bands"] is None
        assert sanitized["ducking_level_override"] is None
        assert sanitized["last_track_uri"] == "spotify:track:abc"
        assert sanitized["last_context_uri"] is None
        assert sanitized["last_position_ms"] is None

        s2 = mgr._sanitize_profile(
            123, {"eq_preset": "global", "volume_override": True, "ducking_level_override": True}
        )
        assert s2["eq_preset"] is None
        assert s2["volume_override"] is None
        assert s2["ducking_level_override"] is None

    def test_resolve_app_name_and_vdf_matching(self, monkeypatch):
        plugin = _FakePlugin()
        mgr = st_mod.SoundtrackManager(plugin)
        assert mgr._match_vdf_game_name(1, "not-a-list") == ""
        assert mgr._match_vdf_game_name(1, [{"app_id": True, "name": "Bool"}]) == ""
        assert mgr._match_vdf_game_name(1, [{"app_id": 1, "name": "  "}]) == ""
        assert mgr._match_vdf_game_name(1, [{"app_id": 1, "name": "Hades"}]) == "Hades"

        plugin._settings["game_audio_profiles"] = {"42": {"app_name": "Stored"}}
        assert mgr._resolve_known_app_name(42) == "Stored"

        monkeypatch.setattr(st_mod.vdf_parser, "get_installed_games", lambda: [{"app_id": 99, "name": "Celeste"}])
        assert mgr._resolve_app_name(99) == "Celeste"

        def _boom():
            raise RuntimeError("vdf fail")

        monkeypatch.setattr(st_mod.vdf_parser, "get_installed_games", _boom)
        assert mgr._resolve_app_name(99) == ""

    def test_save_and_delete_profile_validation(self, monkeypatch):
        plugin = _FakePlugin()
        mgr = st_mod.SoundtrackManager(plugin)
        assert mgr.save_profile(True, {})["ok"] is False
        assert mgr.save_profile(10, "not-dict")["ok"] is False
        assert mgr.delete_profile(True)["ok"] is False
        assert mgr.delete_profile(10) == {"ok": True, "removed": False}

        monkeypatch.setattr(st_mod.vdf_parser, "get_installed_games", lambda: [{"app_id": 10, "name": "Ten"}])
        res = mgr.save_profile(10, {"mode": "shuffle"})
        assert res["ok"] is True
        assert res["profile"]["app_name"] == "Ten"

    def test_save_profile_async_and_resolve_async(self, monkeypatch):
        plugin = _FakePlugin()
        mgr = st_mod.SoundtrackManager(plugin)
        monkeypatch.setattr(st_mod.vdf_parser, "get_installed_games", lambda: [{"app_id": 7, "name": "Seven"}])
        res_bad = asyncio.run(mgr.save_profile_async(0, {}))
        assert res_bad["ok"] is False
        res_bad2 = asyncio.run(mgr.save_profile_async(7, "nope"))
        assert res_bad2["ok"] is False
        res_ok = asyncio.run(mgr.save_profile_async(7, {"mode": "shuffle"}))
        assert res_ok["ok"] is True
        assert res_ok["profile"]["app_name"] == "Seven"

        def _boom():
            raise OSError("fail")

        monkeypatch.setattr(st_mod.vdf_parser, "get_installed_games", _boom)
        assert asyncio.run(mgr._resolve_app_name_async(8)) == ""

    def test_get_player_state_and_play_pause_errors(self, monkeypatch):
        plugin = _FakePlugin()
        mgr = st_mod.SoundtrackManager(plugin)
        plugin._ensure_token = AsyncMock(return_value=None)
        assert asyncio.run(mgr.get_player_state()) is None

        plugin._ensure_token = AsyncMock(side_effect=RuntimeError("boom"))
        assert asyncio.run(mgr.get_player_state()) is None

        plugin._ensure_token = AsyncMock(return_value="tok")
        monkeypatch.setattr(st_mod, "_exec", AsyncMock(return_value=None))
        assert asyncio.run(mgr.get_player_state()) is None

        plugin.play_tracks = AsyncMock(side_effect=[{"ok": False}, {"ok": True}])
        plugin._auto_transfer_and_play = AsyncMock(return_value={"ok": True})
        assert asyncio.run(mgr._play(context_uri="spotify:playlist:1"))["ok"] is True

        plugin.play_tracks = AsyncMock(return_value={"ok": False})
        plugin._auto_transfer_and_play = AsyncMock(side_effect=RuntimeError("wake err"))
        assert asyncio.run(mgr._play(context_uri="spotify:playlist:1"))["ok"] is False

        plugin.control_playback = AsyncMock(side_effect=RuntimeError("pause err"))
        asyncio.run(mgr._pause())
        assert mgr._internal_action is False

    def test_lifecycle_cancel_launch_exit_branches(self, monkeypatch):
        plugin = _FakePlugin(
            {
                "soundtrack_launch_debounce": 0.0,
                "soundtrack_exit_debounce": 0.0,
                "soundtrack_unbound_policy": "pause",
                "auto_ducking": False,
                "active_game_override_snapshot": {"app_id": 1},
            }
        )
        mgr = st_mod.SoundtrackManager(plugin)
        emitted = []
        monkeypatch.setattr(st_mod.decky, "emit", AsyncMock(side_effect=lambda e, p: emitted.append((e, p))))
        monkeypatch.setattr(st_mod.resilience, "is_local_device_active", lambda p: True)

        async def _run():
            # running same active app clears pending
            mgr._active_game_app_id = 5
            mgr._pending_launch_app_id = 5
            await mgr.handle_app_lifecycle(5, True)
            assert mgr._pending_launch_app_id is None

            # pending launch cancelled by exit when no active game
            mgr._active_game_app_id = None
            mgr._pending_launch_app_id = 6
            mgr._pre_game_snapshot = {"is_playing": True}
            await mgr.handle_app_lifecycle(6, False)
            assert mgr._pre_game_snapshot is None

            # delayed_launch stale generation returns early
            mgr._lifecycle_generation = 10
            mgr._pending_launch_app_id = 7
            await mgr._delayed_launch(7, generation=9)
            assert mgr._active_game_app_id is None

            # delayed_launch wrong pending app returns early
            mgr._pending_launch_app_id = 8
            await mgr._delayed_launch(7, generation=10)
            assert mgr._active_game_app_id is None

            # delayed_exit stale generation returns early
            await mgr._delayed_exit(7, generation=9)

            # _run_launch with cutscene error and no profile / unbound pause
            plugin._cutscene_detector = SimpleNamespace(start=AsyncMock(side_effect=RuntimeError("cs")))
            mgr._pre_game_snapshot = {"is_playing": True}
            await mgr._run_launch(7)
            assert mgr._playback_altered is True

            # _run_launch with persisted profile but no playlists keeps playing
            plugin._settings["game_audio_profiles"] = {"7": {"app_id": 7, "playlists": []}}
            mgr._playback_altered = False
            await mgr._run_launch(7)
            assert mgr._playback_altered is False

            # _run_exit with cutscene stop error, sleep_locked=True
            plugin._cutscene_detector = SimpleNamespace(stop=AsyncMock(side_effect=RuntimeError("cs")))
            plugin._volume_fader = SimpleNamespace(
                _cached_sink_input_id=5,
                _sleep_locked=True,
                _game_override={"vol": 50},
                _duck_reasons={"game", "overlay"},
            )
            await mgr._run_exit(7)
            assert plugin._volume_fader._game_override is None
            assert plugin._volume_fader._duck_reasons == set()

        asyncio.run(_run())
        assert any(e == "game_audio_override_changed" for e, _ in emitted)

    def test_run_exit_overlay_duck_discard_and_restore_branches(self, monkeypatch):
        plugin = _FakePlugin({"game_audio_profiles": {"9": {"app_id": 9, "exit_policy": "restore_snapshot"}}})
        mgr = st_mod.SoundtrackManager(plugin)
        monkeypatch.setattr(st_mod.decky, "emit", AsyncMock())
        fader = SimpleNamespace(
            _cached_sink_input_id=1,
            _sleep_locked=False,
            _duck_reasons={"overlay"},
            clear_game_override=AsyncMock(),
        )
        plugin._volume_fader = fader

        async def _run():
            mgr._playback_altered = True
            mgr._user_paused_in_game = False
            mgr._pre_game_snapshot = {"is_playing": True, "track_uri": "spotify:track:t1", "position_ms": 5000}
            mgr.get_player_state = AsyncMock(
                return_value={"track_uri": "spotify:track:t2", "position_ms": 1000, "context_uri": "spotify:album:a1"}
            )
            await mgr._run_exit(9)

            # restore_snapshot with not playing pauses
            mgr._playback_altered = True
            mgr._pre_game_snapshot = {"is_playing": False}
            mgr.get_player_state = AsyncMock(return_value=None)
            await mgr._run_exit(9)

        asyncio.run(_run())
        assert plugin.play_calls[0] == {"uris": ["spotify:track:t1"], "position_ms": 5000}
        assert "pause" in plugin.control_calls

    def test_misc_api_and_rpcs(self, monkeypatch):
        plugin = _FakePlugin({"auto_mute_on_overlay": True})
        mgr = st_mod.SoundtrackManager(plugin)
        plugin._manager = mgr
        assert mgr.get_effective_overlay_automute(999) is True
        plugin._settings["game_audio_profiles"] = {"5": {"auto_mute_overlay_override": False}}
        assert mgr.get_effective_overlay_automute(5) is False

        monkeypatch.setattr(st_mod, "_exec", AsyncMock(return_value={"name": "Album", "images": [{"url": "https://img"}]}))
        name, img = asyncio.run(mgr._resolve_context_metadata("spotify:album:xyz"))
        assert (name, img) == ("Album", "https://img")

        monkeypatch.setattr(st_mod, "_exec", AsyncMock(side_effect=RuntimeError("err")))
        assert asyncio.run(mgr._resolve_context_metadata("spotify:playlist:xyz")) == ("", "")

        assert asyncio.run(mgr.bind_current_music_to_game(0))["ok"] is False

        # RPCs
        plugin._equalizer_manager = SimpleNamespace(
            _preview_active=True, clear_preview=AsyncMock(side_effect=RuntimeError("x"))
        )
        asyncio.run(st_mod.clear_active_eq_preview_rpc(plugin))
        assert asyncio.run(st_mod.save_game_soundtrack_profile_rpc(plugin, 0, {}))["ok"] is False
        assert asyncio.run(st_mod.delete_game_soundtrack_profile_rpc(plugin, 0))["ok"] is False
        assert asyncio.run(st_mod.bind_current_music_to_game_rpc(plugin, 0))["ok"] is False
        assert asyncio.run(st_mod.handle_app_lifetime_event_rpc(plugin, 0, True))["ok"] is False

        mgr.handle_app_lifecycle = AsyncMock(side_effect=RuntimeError("lc fail"))
        res = asyncio.run(st_mod.handle_app_lifetime_event_rpc(plugin, 123, True))
        assert res["ok"] is False


# ── local_music/metadata.py ──────────────────────────────────────────────────


class TestMetadataGaps:
    def test_decode_id3_text_and_parsers(self):
        assert md_mod._decode_id3_text(b"\x03hello\x00world") == "hello, world"
        assert md_mod._decode_id3_text(b"\x09bad-enc") == ""
        assert md_mod._parse_track_number("0") is None
        assert md_mod._parse_track_number("abc") is None
        assert md_mod._parse_year("12") is None
        assert md_mod._parse_year("released 2024") == 2024
        assert md_mod._read_null_terminated(b"a\x00b\x00", 0, wide=True)[1] == 4
        assert md_mod._read_null_terminated(b"abc", 0, wide=False) == (b"abc", 3)

    def test_extract_pic_and_apic_edge_cases(self):
        assert md_mod._extract_apic_cover(b"\x00a") is None
        assert md_mod._extract_apic_cover(b"\x00image/jpeg") is None
        assert md_mod._extract_apic_cover(b"\x00image/jpeg\x00\x03desc\x00not-img") is None
        assert md_mod._extract_pic_cover(b"\x00JPG") is None
        assert md_mod._extract_pic_cover(b"\x00JPG\x03desc\x00not-img") is None

    def test_parse_id3v2_frames_v22_v23_v24(self):
        # v2.2 with all frame types + zero terminator
        v22_frames = (
            _make_id3v2_frame(b"TT2", b"\x03Title", major=2)
            + _make_id3v2_frame(b"TP1", b"\x03Artist", major=2)
            + _make_id3v2_frame(b"TAL", b"\x03Album", major=2)
            + _make_id3v2_frame(b"TRK", b"\x032/10", major=2)
            + _make_id3v2_frame(b"TYE", b"\x031999", major=2)
            + _make_id3v2_frame(b"PIC", b"\x00JPG\x03desc\x00\xff\xd8\xff\xe0", major=2)
            + b"\x00\x00\x00"
        )
        fields, cover = md_mod._parse_id3v2_frames(v22_frames, 2, 0)
        assert fields["title"] == "Title"
        assert fields["artist"] == "Artist"
        assert fields["album"] == "Album"
        assert fields["track"] == "2/10"
        assert fields["year"] == "1999"
        assert cover is not None and cover[1] == "image/jpeg"

        # v2.3 with extended header and TPE2/TRCK/TYER
        ext = struct.pack(">I", 4) + b"\x00\x00\x00\x00"
        v23 = ext + _make_id3v2_frame(b"TPE2", b"\x03AlbArt", major=3) + _make_id3v2_frame(b"TRCK", b"\x033", major=3)
        fields23, _ = md_mod._parse_id3v2_frames(v23, 3, 0x40)
        assert fields23["album_artist"] == "AlbArt"
        assert fields23["track"] == "3"

        # v2.4 with extended header (synchsafe), data-length indicator, unsync flag, APIC
        ext24 = bytes([0, 0, 0, 6, 0, 0])
        apic_payload = b"\x00\x00\x00\x04\x00image/png\x00\x03\x00\x89PNG\r\n\x1a\n"
        txt_payload = b"\x00\x00\x00\x04\x03V4Title"
        v24 = (
            ext24
            + _make_id3v2_frame(b"APIC", apic_payload, major=4, flags=0x03)
            + _make_id3v2_frame(b"TIT2", txt_payload, major=4, flags=0x03)
        )
        fields24, cover24 = md_mod._parse_id3v2_frames(v24, 4, 0x40)
        assert fields24["title"] == "V4Title"
        assert cover24 is not None and cover24[1] == "image/png"

        # v2.4 non-synchsafe size fallback that fits and one that exceeds remaining tag
        bad_size_ok = b"TIT2" + b"\x80\x00\x00\x01" + b"\x00\x00"
        fields_fb, _ = md_mod._parse_id3v2_frames(bad_size_ok, 4, 0)
        assert fields_fb == {}

    def test_parse_id3v1_and_mp3_duration_edges(self, tmp_path):
        import io

        assert md_mod._parse_id3v1(io.BytesIO(b"short"), 5) == (False, {})
        assert md_mod._estimate_mp3_duration_ms(io.BytesIO(b"\x00\x00"), 0, 2, False) == 0

        # Invalid MPEG frame bytes followed by valid MPEG1 Layer1 frame
        # 0xFF 0xFE => version=3 (MPEG1), layer=3 (Layer1), b2=0x90 => bitrate idx 9 (288), sr=44100
        buf = b"\xff\xe0\x00\x00" + b"\xff\xfe\x90\x00" + b"\x00" * 100
        dur = md_mod._estimate_mp3_duration_ms(io.BytesIO(buf), 0, len(buf), False)
        assert dur > 0

        # MPEG1 Layer2 frame: b1=0xFC (layer_bits=2 => layer=2), b2=0x90 (160 kbps, 44100)
        buf2 = b"\xff\xfc\x90\x00" + b"\x00" * 100
        dur2 = md_mod._estimate_mp3_duration_ms(io.BytesIO(buf2), 0, len(buf2), False)
        assert dur2 > 0

        # Empty MP3 file
        empty = tmp_path / "empty.mp3"
        empty.write_bytes(b"")
        assert md_mod._parse_mp3(empty, str(tmp_path), 0, 0.0) is None

    def test_flac_metadata_edges_and_folder_cover(self, tmp_path):
        import io

        assert md_mod._parse_flac_streaminfo(b"short") == 0
        assert md_mod._parse_flac_vorbis_comment(b"short") == {}
        # vendor_len past end
        assert md_mod._parse_flac_vorbis_comment(struct.pack("<I", 99) + b"abcd") == {}
        # field_len too large
        vc = struct.pack("<I", 0) + struct.pack("<I", 1) + struct.pack("<I", 999) + b"a=b"
        assert md_mod._parse_flac_vorbis_comment(vc) == {}
        # missing '=' and empty value
        vc2 = (
            struct.pack("<I", 0)
            + struct.pack("<I", 2)
            + struct.pack("<I", 4)
            + b"noeq"
            + struct.pack("<I", 6)
            + b"TITLE="
        )
        assert md_mod._parse_flac_vorbis_comment(vc2) == {}

        # _read_flac_picture short and invalid mime
        assert md_mod._read_flac_picture(io.BytesIO(b"x" * 10), 10) is None
        bad_pic = struct.pack(">II", 3, 999999) + b"\x00" * 40
        assert md_mod._read_flac_picture(io.BytesIO(bad_pic), len(bad_pic)) is None
        # oversized data_len skipped cleanly
        big_pic = (
            struct.pack(">II", 3, 9)
            + b"image/png"
            + struct.pack(">I", 0)
            + struct.pack(">IIII", 1, 1, 24, 0)
            + struct.pack(">I", md_mod.MAX_LOCAL_COVER_BYTES + 10)
        )
        assert md_mod._read_flac_picture(io.BytesIO(big_pic), len(big_pic)) is None

        # _parse_flac bad magic & short size
        bad_flac = tmp_path / "bad.flac"
        bad_flac.write_bytes(b"NOPE1234")
        assert md_mod._parse_flac(bad_flac, str(tmp_path), 8, 0.0) is None
        assert md_mod._parse_flac(bad_flac, str(tmp_path), 2, 0.0) is None

        # _has_oversized_flac_block non-flac
        assert md_mod._has_oversized_flac_block(bad_flac) is False

        # find_folder_cover missing dir and invalid image
        assert md_mod.find_folder_cover(tmp_path / "nope" / "a.mp3", [tmp_path]) is None
        cover_file = tmp_path / "cover.jpg"
        cover_file.write_bytes(b"not-an-image")
        assert md_mod.find_folder_cover(tmp_path / "a.mp3", [tmp_path]) is None
        # outside resolved root
        cover_file.write_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 10)
        assert md_mod.find_folder_cover(tmp_path / "a.mp3", [tmp_path / "other"]) is None

        # parse_audio_metadata unsupported extension & empty file
        txt = tmp_path / "a.txt"
        txt.write_bytes(b"hi")
        assert md_mod.parse_audio_metadata(txt) is None
        assert md_mod.parse_audio_metadata(tmp_path / "missing.mp3") is None


# ── stats.py ─────────────────────────────────────────────────────────────────


class TestStatsGaps:
    def test_helpers_and_sanitization(self):
        assert stats_mod._safe_nonneg_int(True, 7) == 7
        assert stats_mod._safe_nonneg_int("bad", 5) == 5

        target = {"k1": {"name": "", "ms": 100, "play_count": 1, "last_played_at": "2026-01-01"}}
        stats_mod._merge_entity_bucket(
            target,
            "k1",
            {"name": "Song", "ms": 50, "play_count": 2, "last_played_at": "2026-01-02"},
            ("name",),
        )
        assert target["k1"]["ms"] == 150
        assert target["k1"]["play_count"] == 3
        assert target["k1"]["name"] == "Song"
        assert target["k1"]["last_played_at"] == "2026-01-02"

        assert stats_mod._sanitize_entity_map("not-dict", ("name",)) == {}
        assert stats_mod._sanitize_entity_map({"": {"name": "x"}, "ok": "bad"}, ("name",)) == {}
        assert stats_mod._sanitize_day_bucket("bad")["music_ms"] == 0

        day = stats_mod._sanitize_day_bucket(
            {
                "games": {
                    "": {"app_id": 1},
                    "0": {"app_id": 99, "name": "Ignored", "total_ms": 5, "tracks": {}},
                    "42": {
                        "app_id": 42,
                        "name": "",
                        "total_ms": 10,
                        "tracks": {"t1": {"name": "T", "is_spoken": True}},
                    },
                }
            }
        )
        assert day["games"]["0"]["app_id"] == 0
        assert day["games"]["0"]["name"] == "SteamOS / No Game"
        assert day["games"]["42"]["name"] == "App 42"
        assert day["games"]["42"]["tracks"]["t1"]["is_spoken"] is True

        assert stats_mod._sanitize_stats_payload("bad") == {"version": 1, "days": {}}
        assert stats_mod._sanitize_stats_payload({"days": "bad"}) == {"version": 1, "days": {}}

    def test_merge_day_buckets_and_corrupt_backup(self, tmp_path):
        target = stats_mod._empty_day_bucket()
        target["games"]["42"] = {"app_id": 42, "name": "", "total_ms": 10, "tracks": {}}
        incoming = {
            "music_ms": 5,
            "podcast_ms": 2,
            "games": {
                "skip": "bad",
                "42": {
                    "app_id": 42,
                    "name": "Hades",
                    "total_ms": 20,
                    "tracks": {"t1": {"id": "t1", "name": "T1", "ms": 20, "is_spoken": True}},
                },
            },
        }
        stats_mod._merge_day_buckets(target, incoming)
        assert target["games"]["42"]["name"] == "Hades"
        assert target["games"]["42"]["total_ms"] == 30
        assert target["games"]["42"]["tracks"]["t1"]["is_spoken"] is True

        # Corrupt JSON backup (both initial .corrupt and timestamped backup when .corrupt exists)
        stats_file = tmp_path / "stats.json"
        stats_file.write_text("{corrupt", encoding="utf-8")
        tracker = stats_mod.StatsTracker(str(stats_file))
        assert tracker._read_failed is True
        assert Path(f"{stats_file}.corrupt").exists()
        # Write again and trigger timestamped backup
        stats_file.write_text("{corrupt2", encoding="utf-8")
        tracker._backup_corrupt_file()
        backups = list(tmp_path.glob("stats.json.corrupt.*"))
        assert len(backups) == 1

        # Saving while _read_failed is True is skipped
        tracker._save_unlocked()
        assert not stats_file.exists()

    def test_storage_backed_tracker_and_flush(self):
        saved = []
        flushed = []

        class _FakeStorage:
            def get_stats_payload(self):
                return {"version": 1, "days": {}}

            def save_stats_payload(self, data):
                saved.append(json.loads(json.dumps(data)))

            def flush_all_coalesced(self, reason="manual"):
                flushed.append(reason)

        tracker = stats_mod.StatsTracker(storage=_FakeStorage())
        tracker._dirty = True
        tracker.flush(reason="pause")
        assert len(saved) == 1
        assert flushed == ["pause"]

        class _BrokenStorage:
            def get_stats_payload(self):
                raise RuntimeError("db down")

        broken = stats_mod.StatsTracker(storage=_BrokenStorage())
        assert broken._read_failed is True

    def test_record_tick_stop_and_get_stats_branches(self, tmp_path, monkeypatch):
        stats_file = tmp_path / "stats.json"
        tracker = stats_mod.StatsTracker(str(stats_file))

        now = [100.0]
        monkeypatch.setattr(stats_mod.time, "monotonic", lambda: now[0])

        tracker.record_tick(
            is_playing=True,
            track_id="t1",
            track_meta={"name": "Song", "artist": "Art"},
            active_game_app_id=42,
            game_name="Hades",
        )
        now[0] = 112.0
        tracker.record_tick(
            is_playing=True,
            track_id="t1",
            track_meta={"name": "Song", "artist": "Art"},
            active_game_app_id=42,
            game_name="Hades",
        )
        # Stopping while dirty flushes
        tracker.on_playback_stopped()
        assert stats_file.exists()

        # Unknown time_range falls back to all_time
        res = tracker.get_stats("bogus")
        assert res["time_range"] == "all_time"
        assert res["music_ms"] == 12_000
        assert res["game_pairings"][0]["app_id"] == 42

        # Import merge with invalid mode raises
        with pytest.raises(ValueError, match="mode"):
            tracker.import_data({}, mode="invalid")
