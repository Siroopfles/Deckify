"""Round 8 targeted coverage tests for py_modules/domains and py_modules/features."""

from __future__ import annotations

import asyncio
import io
import json
import os
import socket
import struct
import threading
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.domains.audio import engine as audio_engine
from py_modules.domains.audio import lifecycle as audio_lifecycle
from py_modules.domains.library import discovery_mixes, discovery_releases, playlists, playlists_crud
from py_modules.domains.playback import controls, local_player, lyrics_offsets, prefetch, queue, volume
from py_modules.features import backup as backup_mod
from py_modules.features import eco, ha_emitter, romanize, soundtrack, stats
from py_modules.features.local_music import metadata as lm_meta
from py_modules.features.local_music import scanner as lm_scanner
from py_modules.features.voice import service as voice_service


def _http_err(code: int) -> urllib.error.HTTPError:
    return urllib.error.HTTPError("https://api.spotify.com/v1/x", code, "err", {}, io.BytesIO(b"{}"))  # type: ignore[arg-type]


def _make_plugin(**extra):
    base = dict(
        _ensure_token=AsyncMock(return_value="tok"),
        _settings={},
        _last_event=None,
        _poll_track_id="t1",
        _track_meta=None,
        _is_liked=False,
        _auto_transfer_and_play=AsyncMock(return_value={"ok": False, "error": "no dev"}),
        _annotate_tracks_liked=AsyncMock(return_value=None),
        _pa_volume_boosted=False,
        _set_pa_volume_percent=AsyncMock(return_value=True),
        _active_audio_sink="",
        _is_engine_running=MagicMock(return_value=True),
        _spotify_client_process=None,
        _process=None,
        _crash_timestamps=[],
        _stable_start=0.0,
        _supervised_tasks=set(),
        _background_tasks=set(),
    )
    base.update(extra)
    return SimpleNamespace(**base)


@pytest.mark.asyncio
async def test_controls_pause_seek_like_and_fallbacks():
    p = _make_plugin(_last_event=None, _track_meta=None, _poll_track_id="t1")
    with patch.object(controls, "_exec", new=AsyncMock(return_value={})), patch.object(  # -- seam
        controls, "decky"
    ) as mock_decky:
        mock_decky.emit = AsyncMock()
        assert (await controls.control_playback(p, "pause"))["ok"] is True
        assert await controls.seek_playback(p, 5000) == {"ok": True, "position_ms": 5000}
        assert (await controls.toggle_like_track(p, "t1", True))["ok"] is True
        mock_decky.emit.assert_not_awaited()

    for code, ctx in ((404, "spotify:playlist:"), (403, "spotify:album:abc")):
        with (
            patch.object(controls, "_exec", new=AsyncMock(side_effect=_http_err(code))),  # -- seam
            patch.object(controls, "_try_cdp_play_fallback", new=AsyncMock(return_value={"ok": False})),  # -- seam
            patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),  # -- seam
        ):
            assert (await controls.play_tracks(p, context_uri=ctx))["ok"] is False


def test_playlists_cache_helpers():
    p = _make_plugin()
    disk = {"version": 2, "profiles": {"default": {"mixes": [{"id": "other", "uri": "u", "tracks": []}]}}}
    with (
        patch.object(playlists, "_resolve_discovery_profile_key", return_value="default"),  # -- seam
        patch.object(playlists, "load_discovery_mixes_cache", return_value=disk),
        patch.object(playlists, "save_discovery_mixes_cache") as mock_save,
    ):
        playlists._refresh_cached_mix_tracks("abc", [{"uri": "t"}], 1, playlist_owner="user1", plugin=p)
        mock_save.assert_not_called()

    disk_empty = {"version": 2, "profiles": {"default": {"mixes": [{"id": "abc", "uri": "u", "tracks": []}]}}}
    with (
        patch.object(playlists, "_resolve_discovery_profile_key", return_value="default"),  # -- seam
        patch.object(playlists, "load_discovery_mixes_cache", return_value=disk_empty),
    ):
        assert playlists._get_cached_mix_tracks("abc", plugin=p) == []


@pytest.mark.asyncio
async def test_playlists_get_tracks_edge_branches():
    p = _make_plugin()
    with (
        patch.object(playlists, "_exec", new=AsyncMock(return_value=["not-a-dict"])),  # -- seam
        patch.object(playlists, "is_spotify_client_running", return_value=False),
        patch.object(playlists, "_get_cached_mix_tracks", return_value=[]),  # -- seam
    ):
        res = await playlists.get_playlist_tracks(p, "pl1", offset=0, fetch_all=False)
        assert res["ok"] is False or res["tracks"] == []

    async def _empty_then_cdp(fn, *args, **kwargs):
        if fn is playlists._cdp_get_playlist_tracks:
            return {"ok": True, "tracks": [{"id": "1", "uri": "spotify:track:1", "added_at": "x"}], "total": 1}
        return {"items": [], "total": 0}

    with (
        patch.object(playlists, "_exec", side_effect=_empty_then_cdp),  # -- seam
        patch.object(playlists, "is_spotify_client_running", return_value=True),
        patch.object(playlists, "_refresh_cached_mix_tracks"),  # -- seam
    ):
        res = await playlists.get_playlist_tracks(p, "pl1", offset=0, fetch_all=False)
        assert res["ok"] is True and len(res["tracks"]) == 1

    with (
        patch.object(playlists, "_exec", new=AsyncMock(return_value={"items": [], "total": 0})),  # -- seam
        patch.object(playlists, "is_spotify_client_running", return_value=False),
        patch.object(playlists, "_get_cached_mix_tracks", return_value=[{"id": "1", "uri": "u"}]),  # -- seam
        patch.object(playlists, "_get_cached_mix_meta", return_value=("", "")),  # -- seam
    ):
        res = await playlists.get_playlist_tracks(p, "pl1", offset=0, fetch_all=False)
        assert res["ok"] is True and res.get("cached") is True

    async def _err_then_cdp_fail(fn, *args, **kwargs):
        if fn is playlists._cdp_get_playlist_tracks:
            return {"ok": False}
        raise _http_err(404)

    with (
        patch.object(playlists, "_exec", side_effect=_err_then_cdp_fail),  # -- seam
        patch.object(playlists, "is_spotify_client_running", return_value=True),
        patch.object(playlists, "_get_cached_mix_tracks", return_value=[]),  # -- seam
    ):
        assert (await playlists.get_playlist_tracks(p, "pl1", offset=0, fetch_all=False))["ok"] is False

    async def _err_then_cdp_empty(fn, *args, **kwargs):
        if fn is playlists._cdp_get_playlist_tracks:
            return {"ok": True, "tracks": [], "total": 0}
        raise _http_err(403)

    with (
        patch.object(playlists, "_exec", side_effect=_err_then_cdp_empty),  # -- seam
        patch.object(playlists, "is_spotify_client_running", return_value=True),
    ):
        res = await playlists.get_playlist_tracks(p, "pl1", offset=0, fetch_all=False)
        assert res["ok"] is True and res["tracks"] == []

    calls = {"n": 0}

    async def _page2_err(fn, path, *_a, **_kw):
        calls["n"] += 1
        if calls["n"] == 1:
            return {"items": [{"track": {"id": "1", "name": "A", "artists": [], "album": {}}}], "total": 200}
        raise _http_err(403)

    with (
        patch.object(playlists, "_exec", side_effect=_page2_err),  # -- seam
        patch.object(playlists, "is_spotify_client_running", return_value=False),
    ):
        assert (await playlists.get_playlist_tracks(p, "pl1", offset=0, fetch_all=True))["ok"] is True


@pytest.mark.asyncio
async def test_discovery_mixes_branches():
    p = _make_plugin()
    cdp_mix = [{"id": "m1", "uri": "", "name": "Daily Mix 1", "owner_id": "spotify"}]
    cached = {
        "mixes": [{"id": "c1", "uri": "spotify:playlist:c1", "name": "User", "owner_id": "bob"}],
        "blends": [],
        "dj": None,
    }

    async def _exec_cdp_then_rl(fn, *args, **kwargs):
        if fn is discovery_mixes.cdp_fetch_discovery_mixes:
            return {"ok": True, "mixes": cdp_mix}
        raise discovery_mixes.SpotifyRateLimitError("rl")

    with (
        patch.object(discovery_mixes, "is_spotify_client_running", return_value=True),
        patch.object(discovery_mixes, "_exec", side_effect=_exec_cdp_then_rl),  # -- seam
        patch.object(
            discovery_mixes, "_load_profile_discovery_mixes_cache", new=AsyncMock(return_value=cached)  # -- seam
        ),
        patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- seam
        patch.object(discovery_mixes, "_classify_discovery_kind", return_value="other"),  # -- seam
        patch.object(discovery_mixes, "_partition_discovery_mixes", return_value=(cdp_mix, [], None)),  # -- seam
        pytest.raises(discovery_mixes.SpotifyRateLimitError),
    ):
        await discovery_mixes._fetch_made_for_you_section("tok", p)

    for breaker, recent_album in ((True, {"id": "a1", "uri": "spotify:album:a1"}), (False, {})):
        recent = {
            "items": [
                {
                    "context": {"uri": "spotify:playlist:p1"},
                    "track": {"id": "t1", "name": "T", "artists": [], "album": recent_album},
                }
            ]
        }
        side = [{"items": [], "total": 0}, recent] if breaker else [{"items": [], "total": 0}, recent, {}]
        with (
            patch.object(discovery_mixes, "is_spotify_client_running", return_value=False),
            patch.object(
                discovery_mixes, "_load_profile_discovery_mixes_cache", new=AsyncMock(return_value={})  # -- seam
            ),
            patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- seam
            patch.object(discovery_mixes, "is_rate_limit_breaker_open", return_value=breaker),
            patch.object(discovery_mixes, "_exec", new=AsyncMock(side_effect=side)),  # -- seam
        ):
            res = await discovery_mixes._fetch_made_for_you_section("tok", p)
            assert res["fallback"] is True and res["made_for_you"] == []


@pytest.mark.asyncio
async def test_local_player_branches(tmp_path: Path):
    p = SimpleNamespace(get_service=lambda _n: "not-a-manager", _settings={"local_music_dirs": "bad"})
    assert local_player.get_local_player(p) is None

    mgr = local_player.LocalPlayerManager(plugin=p, runtime_dir=str(tmp_path))
    with patch("py_modules.domains.playback.local_player.default_music_roots", return_value=[str(tmp_path)]):
        assert mgr._allowed_roots() == [str(tmp_path)]

    with patch("os.geteuid", return_value=1000):
        assert os.path.isdir(mgr._make_ipc_dir())

    sock_path = os.path.join(str(tmp_path), "t.sock")
    srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    srv.bind(sock_path)
    srv.listen(1)

    def _serve():
        conn, _ = srv.accept()
        with conn:
            conn.recv(1024)
            conn.sendall(b'{"event":"tick","request_id":999}\nnot-json\n')

    t = threading.Thread(target=_serve, daemon=True)
    t.start()
    try:
        mgr._ipc_socket_path = sock_path
        assert mgr._send_mpv_ipc(["get_property", "time-pos"], timeout=0.5) is None
    finally:
        srv.close()
        t.join(timeout=1.0)

    mgr.decoder = "mpv"
    mgr.is_active = True
    mgr.current_track = None
    with patch.object(mgr, "_send_mpv_ipc", side_effect=[{"data": 1.5}, {"data": 12.0}]):  # -- seam
        assert mgr.get_position_ms() == 1500 and mgr.duration_ms == 12000

    mgr.decoder = "mpg123"
    mgr._proc = SimpleNamespace(poll=lambda: None, pid=12345)
    mgr.is_playing = False
    mgr.can_seek = True
    mgr.duration_ms = 0
    mgr.current_track = {"path": "/tmp/a.mp3", "title": "A"}
    with patch.object(mgr, "_sync_plugin_and_fsm", new=AsyncMock()):  # -- seam
        assert (await mgr.resume())["ok"] is True
        mgr.is_playing = False
        assert await mgr.pause_if_active() is False
        assert (await mgr.stop(clear_active=False))["ok"] is True
        assert mgr.is_active is True
        assert (await mgr.seek(2000))["ok"] is True


@pytest.mark.asyncio
async def test_playlists_crud_branches():
    p = _make_plugin(
        _settings={
            "pinned_playlists": [123, "pl1"],
            "spotify_folder_tree": [{"playlists": [{"id": "other", "is_mixed": False}]}],
        }
    )

    with (
        patch.object(playlists_crud, "_exec", new=AsyncMock(side_effect=_http_err(500))),  # -- seam
        patch.object(playlists_crud.cdp_client, "is_spotify_client_running", return_value=False),
    ):
        assert (await playlists_crud.add_track_to_playlist(p, "pl1", "spotify:track:1"))["ok"] is False
        assert (await playlists_crud.reorder_playlist_tracks(p, "pl1", 0, 1))["ok"] is False
        assert (await playlists_crud.remove_track_from_playlist(p, "pl1", "spotify:track:1"))["ok"] is False

    with (
        patch.object(playlists_crud, "_exec", new=AsyncMock(return_value={"ok": True})),  # -- seam
        patch.object(playlists_crud, "is_spotify_client_running", return_value=True),
        patch.object(playlists_crud, "_save_settings"),  # -- seam
    ):
        assert isinstance(await playlists_crud.set_native_playlist_mix(p, "pl1", True), dict)

    pinned, _ = playlists_crud._cleanup_deleted_playlist_refs(p, "pl1")
    assert 123 in pinned


@pytest.mark.asyncio
async def test_volume_branches():
    fader = MagicMock()
    fader._fade_task = None
    fader._compute_target_sink_volume = MagicMock(return_value=100.0)
    p = _make_plugin(_volume_fader=fader, _set_pa_volume_percent=AsyncMock(return_value=True))
    await volume.boost_pa_volume(p)
    assert fader._target_sink_volume == 100.0

    with patch.object(volume, "_exec", new=AsyncMock(return_value=True)):  # -- seam
        assert isinstance(await volume.set_audio_sink(p, "sink1", is_auto_dock=True), dict)

    vf = volume.VolumeFader(p)
    gate = asyncio.Event()

    async def _cancellable_fade():
        try:
            await gate.wait()
        except asyncio.CancelledError:
            vf._fade_seq += 1
            raise

    vf._fade_task = asyncio.create_task(_cancellable_fade())
    vf._fade_seq = 0
    await vf.fade_to(50.0, 0.1)

    vad = volume.VoiceActivityDetector(p, vf)
    vad._worker_task = SimpleNamespace(done=lambda: False)  # type: ignore[assignment]
    vad.start()
    p._settings = {"voice_ducking": True, "voice_ducking_enabled": True, "voice_ducking_hold_delay": 1.0}
    vad._voice_active = True
    with patch.object(vad, "check_recording_streams", new=AsyncMock(return_value=True)):
        assert await vad._poll_step() in (0.35, 1.0)

    p._soundtrack_manager = SimpleNamespace(
        _active_game_app_id=42, get_profile=lambda _id: {"auto_mute_overlay_override": "yes"}
    )
    p._settings = {"auto_mute_on_overlay": False}
    assert await volume.set_overlay_muted_rpc(p, True) == {"ok": True, "muted": False, "reason": "disabled"}


@pytest.mark.asyncio
async def test_discovery_releases_branches():
    p = _make_plugin(_ensure_token=AsyncMock(return_value=""))
    with (
        patch.object(discovery_releases, "is_spotify_client_running", return_value=False),
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
    ):
        r_cat = await discovery_releases.get_search_browse_categories(p)
        assert r_cat["ok"] is True and r_cat["categories"] == []

    six_artists = {"artists": {"items": [{"id": f"a{i}", "name": f"A{i}"} for i in range(6)]}}
    calls: list[str] = []

    async def _fake_exec(_fn, path, *_a, **_kw):
        calls.append(path)
        return six_artists if path == "me/following" else {"items": []}

    with (
        patch.object(discovery_releases, "_exec", side_effect=_fake_exec),  # -- seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
    ):
        await discovery_releases._impl__fetch_new_releases_section("tok")
    assert "me/top/artists" not in calls

    p._ensure_token = AsyncMock(return_value="tok")
    with patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=True):
        res = await discovery_releases.get_new_drops(p)
        assert isinstance(res, dict)


@pytest.mark.asyncio
async def test_lifecycle_branches(tmp_path: Path):
    fake_bin = tmp_path / "librespot"
    fake_bin.write_text("#!/bin/sh\n", encoding="utf-8")
    proc_mock = MagicMock()
    proc_mock.poll.return_value = None
    p = _make_plugin(
        _settings={"normalisation": False, "gapless": False, "autoplay": False, "audio_backend": "librespot"},
        _kill_spotify_client=AsyncMock(),
        _configure_pipewire_clock=AsyncMock(),
        _kill_stale_librespot=MagicMock(),
        _write_pid=MagicMock(),
        _start_monitor=MagicMock(),
        _emit_status=AsyncMock(),
    )
    with (
        patch.object(audio_lifecycle, "LIBRESPOT_BIN", str(fake_bin)),
        patch.object(
            audio_lifecycle,
            "_m",  # -- seam
            side_effect=lambda name, default: str(fake_bin) if name == "LIBRESPOT_BIN" else default,
        ),
        patch.object(audio_lifecycle, "_prepare_librespot_cache_dir"),  # -- seam
        patch.object(audio_lifecycle, "_prepare_onevent_socket_dir"),  # -- seam
        patch.object(audio_lifecycle.resilience, "write_onevent_emitter", return_value=str(tmp_path / "e.sh")),
        patch("subprocess.Popen", return_value=proc_mock),
        patch.object(audio_lifecycle, "decky") as mock_decky,
    ):
        mock_decky.emit = AsyncMock()
        mock_decky.logger = MagicMock()
        res = await audio_lifecycle.start_librespot(p)
        assert isinstance(res, dict)

    p2 = _make_plugin(
        _settings={"audio_backend": "spotify_client", "spotify_folder_tree": [{"id": "f"}]},
        _crash_timestamps=[1.0],
        _stable_start=0.0,
        _spotify_client_process=SimpleNamespace(poll=lambda: 1, returncode=1),
        start_spotify_client=AsyncMock(return_value={"ok": False, "error": "boom"}),
        _refresh_audio_stream_info=AsyncMock(),
    )
    with (
        patch.object(audio_lifecycle, "decky") as mock_decky,
        patch("py_modules.domains.audio.lifecycle.time.monotonic", return_value=99999.0),
        patch("py_modules.domains.audio.lifecycle.asyncio.sleep", new=AsyncMock()),
    ):
        mock_decky.emit = AsyncMock()
        mock_decky.logger = MagicMock()
        await audio_lifecycle._monitor_process(p2)
    assert p2._crash_timestamps == [99999.0]


def test_prefetch_branches():
    tracks = [{"id": "1", "name": "S", "artist": "A", "image_url": "http://x/i.png"}]
    coord = prefetch.PrefetchCoordinator(
        fetch_image=MagicMock(),
        fetch_lyrics=MagicMock(),
        scheduler=SimpleNamespace(acquire=lambda **_kw: False),
        is_breaker_open=MagicMock(side_effect=[False, True]),
    )
    with patch.object(prefetch, "read_power_supply_state", return_value=(False, False)):
        assert coord.prefetch_upcoming(tracks, has_battery=False, on_battery=None)["prefetched"] == 0

    coord2 = prefetch.PrefetchCoordinator(
        fetch_image=MagicMock(),
        fetch_lyrics=MagicMock(),
        scheduler=SimpleNamespace(acquire=lambda **_kw: False),
        is_breaker_open=lambda: False,
    )
    with patch.object(prefetch, "read_power_supply_state", return_value=(False, False)):
        assert coord2.prefetch_upcoming(tracks, has_battery=None, on_battery=False)["prefetched"] == 0


def test_audio_engine_branches():
    assert audio_engine.resolve_spotify_sink_input_ids("") == []
    with patch.object(audio_engine, "_is_valid_cdp_port", return_value=False):  # -- seam
        assert audio_engine._cdp_call("ws://127.0.0.1:80/devtools", "Runtime.evaluate", port=9222) is None

    class _FakeSock:
        def __init__(self):
            self._chunks = [b"HTTP/1.1 101 Switching Protocols\r\n\r\n\x88\x00", b""]

        def sendall(self, _data):
            pass

        def recv(self, _n):
            return self._chunks.pop(0) if self._chunks else b""

        def close(self):
            pass

    with patch("socket.create_connection", return_value=_FakeSock()):
        assert audio_engine._cdp_call("ws://127.0.0.1:9222/devtools/page/1", "Runtime.evaluate") is None


@pytest.mark.asyncio
async def test_queue_and_lyrics_offsets_branches():
    p = _make_plugin(_prefetch_coordinator=SimpleNamespace(prefetch_upcoming=MagicMock()))
    with patch.object(queue, "_exec", new=AsyncMock(side_effect=TimeoutError())):  # -- seam
        queue._schedule_prefetch(p, [{"id": "1"}])
        await asyncio.sleep(0)

    with patch.object(queue, "_exec", new=AsyncMock(return_value={})):  # -- seam
        p._poll_track_uri = "spotify:track:cur"
        p._poll_play_state = "paused"
        res = await queue._mutate_queue_via_uri_slice(p, "tok", [{"uri": "spotify:track:nxt"}])
        assert res["ok"] is True

    with (
        patch("os.path.isfile", return_value=True),
        patch("builtins.open", MagicMock(return_value=io.StringIO("{}"))),
        patch("json.load", return_value={1: 100, "t1": 200}),
    ):
        assert lyrics_offsets._load_unlocked("/tmp/fake.json") == {"t1": 200}


def test_local_music_metadata_branches(tmp_path: Path):
    jpeg = b"\xff\xd8\xff\xe0" + b"\x00" * 16
    apic_body = b"\x00\x00\x00\x20\x00image/jpeg\x00\x03desc\x00" + jpeg
    frame = b"APIC" + bytes([0, 0, 0, len(apic_body)]) + b"\x00\x01" + apic_body
    apic2 = b"\x00image/jpeg\x00\x04other\x00" + jpeg
    frame2 = b"APIC" + bytes([0, 0, 0, len(apic2)]) + b"\x00\x00" + apic2
    assert lm_meta._parse_id3v2_frames(frame2 + frame2, 4, 0)[1] is not None
    lm_meta._parse_id3v2_frames(frame, 4, 0)

    assert lm_meta._read_flac_picture(io.BytesIO(b"\x00" * 4), 40) is None
    buf_desc = struct.pack(">II", 3, 2) + b"ab" + b"\x00"
    assert lm_meta._read_flac_picture(io.BytesIO(buf_desc), 100) is None
    buf_dlen = struct.pack(">II", 3, 2) + b"ab" + struct.pack(">I", 0) + b"\x00" * 16 + b"\x00"
    assert lm_meta._read_flac_picture(io.BytesIO(buf_dlen), 100) is None
    buf_trunc = struct.pack(">II", 3, 2) + b"ab" + struct.pack(">I", 0) + b"\x00" * 16 + struct.pack(">I", 10) + b"12"
    assert lm_meta._read_flac_picture(io.BytesIO(buf_trunc), 100) is None

    mp3 = tmp_path / "song.mp3"
    tit2 = b"\x03V2Title"
    id3v2 = b"ID3\x04\x00\x00\x00\x00\x00\x12" + b"TIT2" + bytes([0, 0, 0, len(tit2)]) + b"\x00\x00" + tit2
    id3v1 = b"TAG" + b"V1Title".ljust(30, b"\x00") + b"".ljust(95, b"\x00")
    mp3.write_bytes(id3v2 + b"\x00" * 64 + id3v1)
    meta = lm_meta._parse_mp3(mp3, str(tmp_path), mp3.stat().st_size, mp3.stat().st_mtime)
    assert meta is not None and meta.title == "V2Title"


def test_romanize_branches():
    assert romanize.romanize_korean("한글")
    assert romanize.romanize_japanese("んー") == "n"
    assert romanize.romanize_japanese("っきゃ")
    assert romanize.romanize_japanese("っあ")
    with patch.dict(romanize.KANJI_READINGS, {"世界": "sekai"}):
        assert "sekai" in romanize.romanize_japanese("っ世界")
    assert romanize.romanize_line("你好世界", song_script="zh") is not None
    with patch.object(romanize, "detect_song_script", return_value="en"):
        assert romanize.romanize_line("世界", song_script="invalid") is None
    enriched = romanize.align_romalrc_to_lines(
        [{"time_ms": 1000, "text": "hello"}],
        "[00:01.05]first\n[00:01.02]\n",
    )
    assert isinstance(enriched, list) and len(enriched) == 1


@pytest.mark.asyncio
async def test_soundtrack_branches():
    p = _make_plugin(
        play_tracks=AsyncMock(return_value={"ok": True}),
        control_playback=AsyncMock(return_value={"ok": True}),
    )
    mgr = soundtrack.SoundtrackManager(p)
    with patch.object(mgr, "resolve_playlist", return_value=""), patch.object(mgr, "_persist"):  # -- seam
        await mgr._run_launch(1)

    mgr._playback_altered = True
    mgr._pre_game_snapshot = {"is_playing": True}
    await mgr._run_exit(1)
    mgr._playback_altered = True
    mgr._pre_game_snapshot = {"is_playing": True, "track_uri": "spotify:track:1", "position_ms": 0}
    await mgr._run_exit(1)
    assert p.play_tracks.await_count >= 1


@pytest.mark.asyncio
async def test_eco_branches():
    analyzer = SimpleNamespace(evaluate_state=AsyncMock())
    p = SimpleNamespace(
        _settings={"eco_mode_enabled": True, "eco_idle_timeout_minutes": 5},
        _spectrum_analyzer=analyzer,
        _is_engine_running=lambda: True,
    )
    gov = eco.PowerGovernor(p)
    await gov.stop()
    with patch.object(eco, "decky") as mock_decky:
        mock_decky.emit = MagicMock(return_value=None)
        gov._emit_if_changed({"status": "x"}, force=True)

    gov._paused_since = 0.0
    gov._animations_suspended = True
    with (
        patch.object(eco, "read_power_supply_state", return_value=(True, True)),
        patch("py_modules.features.eco.time.monotonic", return_value=9999.0),
    ):
        await gov.evaluate_now()
    assert isinstance(await gov.wake_for_playback(), dict)

    p._is_engine_running = lambda: False
    p.start_librespot = AsyncMock(return_value={"ok": False})
    assert isinstance(await gov.wake_for_playback(), dict)

    p.start_librespot = AsyncMock(return_value={"ok": True})
    with (
        patch("py_modules.features.eco.asyncio.sleep", new=AsyncMock()),
        patch("py_modules.domains.playback.controls.get_devices", new=AsyncMock(return_value={"devices": []})),
    ):
        assert isinstance(await gov.wake_for_playback(), dict)


def test_stats_branches(tmp_path: Path):
    target = stats._empty_day_bucket()
    incoming = {"music_ms": 10, "music_tracks": {"t1": "bad"}, "games": {"1": {"total_ms": 5, "tracks": {"t1": "bad"}}}}
    stats._merge_day_buckets(target, incoming)
    stats._merge_day_buckets(target, {"games": {"1": {"total_ms": 5, "tracks": {"t1": "bad"}}}})

    tr = stats.StatsTracker(stats_file=str(tmp_path / "stats.json"))
    tr._dirty = False
    tr.on_playback_stopped()
    tr.record_tick(is_playing=False, track_id="t1", track_meta={}, active_game_app_id=0, game_name="", enabled=True)
    with patch("py_modules.features.stats.time.monotonic", return_value=100.0):
        tr.record_tick(is_playing=True, track_id="t1", track_meta={}, active_game_app_id=0, game_name="", enabled=True)
        tr.record_tick(is_playing=True, track_id="t1", track_meta={}, active_game_app_id=0, game_name="", enabled=True)

    tr._data = {"days": {"2026-01-01": "bad", "2026-01-02": {"games": {"1": "bad"}}}}
    assert tr.get_stats("all_time")["ok"] is True


def test_backup_branches(tmp_path: Path):
    mgr = backup_mod.ProfileBackupManager(backups_dir=str(tmp_path))
    corrupt = tmp_path / "deckify_backup_20260101_000000_full.json"
    corrupt.write_text("{bad json", encoding="utf-8")
    assert mgr.list_backups() == []

    layout_path = tmp_path / "layout.json"
    layout_path.write_text(
        json.dumps(
            {"scope": "layout", "schema_version": backup_mod.BACKUP_SCHEMA_VERSION, "settings": {"theme": "dark"}}
        ),
        encoding="utf-8",
    )
    with (
        patch.object(mgr, "_verify_envelope", return_value=(True, False, backup_mod.BACKUP_SCHEMA_VERSION)),  # -- seam
        patch.object(mgr, "_sanitize_imported_settings", return_value={}),  # -- seam
    ):
        res = mgr.restore_backup(layout_path.name, current_settings={"theme": "light"}, current_offsets={})
        assert isinstance(res, dict)

    merge_path = tmp_path / "merge.json"
    merge_path.write_text(
        json.dumps(
            {
                "scope": "full",
                "schema_version": backup_mod.BACKUP_SCHEMA_VERSION,
                "settings": {"gamepad_chord_bindings": {"toggle_play": ["R1", "A"]}},
            }
        ),
        encoding="utf-8",
    )
    with patch.object(mgr, "_verify_envelope", return_value=(True, False, backup_mod.BACKUP_SCHEMA_VERSION)):  # -- seam
        res2 = mgr.restore_backup(
            merge_path.name,
            mode="merge",
            current_settings={"gamepad_chord_bindings": {"toggle_play": ["R1", "B"]}},
            current_offsets={},
        )
        assert isinstance(res2, dict)


@pytest.mark.asyncio
async def test_voice_service_branches():
    p = SimpleNamespace(_volume_fader=SimpleNamespace(), _storage=SimpleNamespace())
    svc = voice_service.VoiceSearchService(plugin=p)
    await svc._set_voice_duck(True)
    assert await svc._search_local("hello") == []

    with (
        patch.object(svc, "_search_spotify", new=AsyncMock(return_value=(True, [{"name": "Zzz"}]))),  # -- seam
        patch.object(voice_service, "_rank_candidates", return_value=[(0.1, {"name": "Zzz"})]),  # -- seam
    ):
        r1 = await svc._route_query_intent("play", "hello")
        assert r1["action"] == "search" and r1["source"] == "spotify"

    with (
        patch.object(svc, "_search_spotify", new=AsyncMock(return_value=(True, [{"name": "Hello"}]))),  # -- seam
        patch.object(voice_service, "_rank_candidates", return_value=[(0.99, {"name": "Hello"})]),  # -- seam
        patch.object(svc, "_play_spotify_uri", new=AsyncMock(return_value=False)),  # -- seam
    ):
        r2 = await svc._route_query_intent("play", "hello")
        assert r2["action"] == "search" and r2["source"] == "spotify"

    with (
        patch.object(svc, "_search_spotify", new=AsyncMock(return_value=(False, []))),  # -- seam
        patch.object(svc, "_search_local", new=AsyncMock(return_value=[{"name": "Hello"}])),  # -- seam
        patch.object(voice_service, "_rank_candidates", return_value=[(0.99, {"name": "Hello"})]),  # -- seam
        patch.object(svc, "_play_local_track", new=AsyncMock(return_value=False)),  # -- seam
    ):
        r3 = await svc._route_query_intent("play", "hello")
        assert r3["action"] == "search" and r3["source"] == "local"


def test_local_music_scanner_branches(tmp_path: Path):
    assert lm_scanner._normalize_cached_index([{"size_bytes": 1, "mtime": 1.0}]) == {}

    root = tmp_path / "music"
    root.mkdir()
    outside = tmp_path / "outside"
    outside.mkdir()
    (root / "linkdir").symlink_to(outside)
    (root / "fake.mp3").mkdir()

    sc = lm_scanner.LocalMusicScanner(storage=None)
    with patch.object(sc, "get_configured_roots", return_value=[{"path": str(root), "exists": True}]):
        assert isinstance(sc.scan(), dict)


def test_ha_emitter_branches(tmp_path: Path):
    secrets_path = tmp_path / "ha_secrets.json"
    emitter = ha_emitter.HomeAssistantEmitter(secrets_path=str(secrets_path))
    assert isinstance(emitter.save_secrets(webhook_token=None, mqtt_username=None, mqtt_password=None), dict)

    opener = MagicMock()
    opener.open.side_effect = urllib.error.URLError("down")
    with (
        patch.object(ha_emitter, "_ha_opener", return_value=opener),  # -- seam
        patch.object(ha_emitter, "validate_webhook_url", return_value="http://127.0.0.1:8123/api/webhook/t"),
    ):
        res = ha_emitter.HomeAssistantEmitter._send_webhook_sync("http://127.0.0.1:8123/api/webhook/t", {"a": 1})
        assert res["ok"] is False
