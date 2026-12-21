"""Targeted behavioral coverage tests for playback controls, radio, and volume."""

import asyncio
import email.message
import io
import math
import urllib.error
from collections import OrderedDict
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.domains.playback import controls, radio, volume
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_err(code: int, body: str = '{"error":{"message":"err"}}') -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        url="https://api.spotify.com/v1/test",
        code=code,
        msg=f"HTTP {code}",
        hdrs=email.message.Message(),
        fp=io.BytesIO(body.encode("utf-8")),
    )


def _make_plugin(**overrides) -> SimpleNamespace:
    base = {
        "_settings": {"audio_backend": "librespot", "device_name": "Deckify"},
        "_poll_play_state": "paused",
        "_poll_track_id": "t1",
        "_poll_volume": 80,
        "_is_liked": False,
        "_liked_cache": OrderedDict(),
        "_track_meta": {"id": "t1", "name": "Track 1", "is_liked": False},
        "_last_event": {"position_ms": 0},
        "_shuffle_state": False,
        "_repeat_state": "off",
        "_context_uri": None,
        "_process": None,
        "_spotify_client_process": None,
        "_pa_volume_boosted": False,
        "_power_governor": None,
        "_mpris_bridge": None,
        "_storage": None,
        "_stats_tracker": None,
        "_equalizer_manager": None,
        "_dock_switcher": None,
        "_soundtrack_manager": None,
        "_paused_by_overlay": False,
        "_ensure_token": AsyncMock(return_value="tok"),
        "_auto_transfer_and_play": AsyncMock(return_value={"ok": False, "error": "no dev"}),
        "_check_tracks_liked": AsyncMock(return_value={}),
        "_is_engine_running": MagicMock(return_value=True),
        "start_librespot": AsyncMock(return_value={"ok": True}),
    }
    base.update(overrides)
    return SimpleNamespace(**base)


async def _inline_exec(fn, *args, **kwargs):
    return fn(*args, **kwargs)


# ---------------------------------------------------------------------------
# controls.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_auto_transfer_uses_get_device_name_and_empty_fallback():
    plugin = _make_plugin(get_device_name=MagicMock(return_value="MyDeck"))
    calls = []

    def _api(path, token, method="GET", params=None, body=None):
        calls.append((path, method, body))
        if path == "me/player/devices":
            return {"devices": [{"id": "d1", "name": "MyDeck", "is_active": False}]}
        return {}

    with (
        patch.object(controls, "_exec", side_effect=_inline_exec),  # -- run sync api stub inline
        patch.object(controls, "_spotify_api_request", side_effect=_api),  # -- stub Spotify Web API
    ):
        res = await controls.auto_transfer_and_play(plugin, "tok", play=True)

    assert res == {"ok": True, "device_id": "d1"}
    assert plugin._poll_play_state == "playing"


@pytest.mark.asyncio
async def test_maybe_wake_for_playback_check_running_false():
    gov = SimpleNamespace(engine_sleeping=False, wake_for_playback=AsyncMock())
    plugin = _make_plugin(_power_governor=gov)
    assert await controls._maybe_wake_for_playback(plugin, check_running=False) is False
    gov.wake_for_playback.assert_not_awaited()

    gov.engine_sleeping = True
    assert await controls._maybe_wake_for_playback(plugin, check_running=False) is True
    gov.wake_for_playback.assert_awaited_once()


@pytest.mark.asyncio
async def test_control_playback_local_player_mpris_and_error_branches():
    local_player = SimpleNamespace(pause_if_active=AsyncMock(), is_active=False)
    mpris = SimpleNamespace(sync_from_plugin=AsyncMock())
    fsm = SimpleNamespace(record_user_intent=MagicMock(), clear_user_intent=MagicMock())
    plugin = _make_plugin(_mpris_bridge=mpris)

    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=local_player),
        patch.object(controls, "get_playback_fsm", return_value=fsm),
        patch.object(controls, "_exec", side_effect=_inline_exec),  # -- run sync api stub inline
        patch.object(controls, "_spotify_api_request", return_value={}),  # -- stub Spotify Web API
    ):
        res_play = await controls.control_playback(plugin, "play")
        assert res_play == {"ok": True}
        local_player.pause_if_active.assert_awaited_once()
        mpris.sync_from_plugin.assert_awaited_once()

    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=None),
        patch.object(controls, "get_playback_fsm", return_value=fsm),
        patch.object(controls, "_exec", side_effect=_http_err(404)),  # -- simulate missing active device
    ):
        res_404 = await controls.control_playback(plugin, "pause")
        assert res_404["ok"] is False
        assert "No active device" in res_404["error"]

    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=None),
        patch.object(controls, "get_playback_fsm", return_value=fsm),
        patch.object(controls, "_exec", side_effect=_http_err(500)),  # -- simulate Spotify 500 error
    ):
        res_500 = await controls.control_playback(plugin, "pause")
        assert res_500["ok"] is False

    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=None),
        patch.object(controls, "get_playback_fsm", return_value=fsm),
        patch.object(controls, "_exec", side_effect=RuntimeError("boom")),  # -- simulate transport failure
    ):
        res_err = await controls.control_playback(plugin, "pause")
        assert res_err == {"ok": False, "error": "boom"}

    assert fsm.clear_user_intent.call_count == 3


@pytest.mark.asyncio
async def test_seek_shuffle_repeat_mpris_and_errors():
    mpris = SimpleNamespace(notify_seeked=AsyncMock(), sync_from_plugin=AsyncMock())
    fsm = SimpleNamespace(record_user_intent=MagicMock(), clear_user_intent=MagicMock())
    plugin = _make_plugin(_mpris_bridge=mpris)

    with (
        patch.object(controls, "get_playback_fsm", return_value=fsm),
        patch.object(controls, "_exec", side_effect=_inline_exec),  # -- run sync api stub inline
        patch.object(controls, "_spotify_api_request", return_value={}),  # -- stub Spotify Web API
        patch.object(controls.decky, "emit", new_callable=AsyncMock),
    ):
        assert (await controls.seek_playback(plugin, 5000))["ok"] is True
        mpris.notify_seeked.assert_awaited_once_with(5000)

        assert (await controls.set_shuffle(plugin, True))["ok"] is True
        assert (await controls.set_repeat(plugin, "track"))["ok"] is True
        assert mpris.sync_from_plugin.await_count == 2

    with (
        patch.object(controls, "get_playback_fsm", return_value=fsm),
        patch.object(controls, "_exec", side_effect=_http_err(404)),  # -- simulate seek 404
    ):
        res = await controls.seek_playback(plugin, 1000)
        assert res == {"ok": False, "error": "No active device found"}

    with (
        patch.object(controls, "get_playback_fsm", return_value=fsm),
        patch.object(controls, "_exec", side_effect=RuntimeError("seek fail")),  # -- simulate seek exception
    ):
        res = await controls.seek_playback(plugin, 1000)
        assert res == {"ok": False, "error": "seek fail"}

    with patch.object(controls, "_exec", side_effect=SpotifyRateLimitError(10)):  # -- simulate 429 on shuffle
        res = await controls.set_shuffle(plugin, False)
        assert res["ok"] is False


def test_set_liked_cache_entry_evicts_expired():
    plugin = _make_plugin(_liked_cache=OrderedDict({"old": (10.0, True), "fresh": (990.0, False)}))
    controls._set_liked_cache_entry(plugin, "new", True, now=1000.0)
    assert "old" not in plugin._liked_cache
    assert "fresh" in plugin._liked_cache
    assert plugin._liked_cache["new"] == (1000.0, True)


@pytest.mark.asyncio
async def test_toggle_like_track_branches_without_track_meta():
    plugin = _make_plugin(_track_meta=None, _poll_track_id="t1")
    mock_storage = SimpleNamespace()
    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=None),
        patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=True),
        patch("py_modules.domains.library.offline.enqueue_offline_mutation"),
        patch.object(controls, "get_active_storage", return_value=mock_storage),
    ):
        res = await controls.toggle_like_track(plugin, "t1", liked=True)
        assert res == {"ok": True, "queued": True, "track_id": "t1", "is_liked": True}

    sp_proc = SimpleNamespace(poll=MagicMock(return_value=None))
    plugin2 = _make_plugin(
        _settings={"audio_backend": "spotify_client"},
        _spotify_client_process=sp_proc,
        _track_meta=None,
        _poll_track_id="t1",
    )

    def _exec_403(fn, *args, **kwargs):
        if fn is controls._spotify_api_request:
            raise _http_err(403)
        return {"ok": True}

    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=None),
        patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False),
        patch.object(controls, "_exec", side_effect=_exec_403),  # -- 403 then CDP ok
    ):
        res = await controls.toggle_like_track(plugin2, "t2", liked=True)
        assert res == {"ok": True, "track_id": "t2", "is_liked": True}


def test_resolve_cached_mix_uris_skips_invalid_and_empty_mixes():
    cache = {
        "mixes": [
            "not-a-dict",
            {"id": "mix1", "uri": "spotify:playlist:mix1", "uris": []},
            {"id": "mix2", "uri": "spotify:playlist:mix2", "tracks": [{"uri": "spotify:track:a"}]},
        ]
    }
    with patch.object(controls, "load_discovery_mixes_cache", return_value=cache):
        assert controls._resolve_cached_mix_uris("spotify:playlist:mix1") == []
        assert controls._resolve_cached_mix_uris("spotify:playlist:mix2") == ["spotify:track:a"]
        assert controls._resolve_cached_mix_uris("spotify:playlist:missing") == []


@pytest.mark.asyncio
async def test_try_cdp_play_fallback_negative_outcomes():
    plugin = _make_plugin()
    with (
        patch.object(controls, "is_spotify_client_running", return_value=True),
        patch.object(controls, "_exec", new_callable=AsyncMock, return_value={"ok": False}),  # -- CDP reports failure
    ):
        assert await controls._try_cdp_play_fallback(plugin, {"context_uri": "spotify:playlist:p1"}) is None
        assert await controls._try_cdp_play_fallback(plugin, {"context_uri": "spotify:album:a1"}) is None
        assert await controls._try_cdp_play_fallback(plugin, {"uris": ["spotify:track:t1"]}) is None


@pytest.mark.asyncio
async def test_play_tracks_local_player_playlist_fallback_and_transfer_retries():
    local_player = SimpleNamespace(pause_if_active=AsyncMock())
    plugin = _make_plugin(_is_engine_running=MagicMock(return_value=False))
    attempts = {"count": 0}

    async def _fake_exec(fn, *args, **kwargs):
        if fn is controls._spotify_api_request:
            attempts["count"] += 1
            if attempts["count"] == 1:
                raise _http_err(404)
            return {}
        return {"ok": True}

    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=local_player),
        patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),  # -- force live fallback
        patch("py_modules.domains.library.playlists.get_playlist_tracks", new_callable=AsyncMock) as mock_pl,
        patch.object(controls, "_exec", side_effect=_fake_exec),  # -- 404 then success on fallback uris
    ):
        mock_pl.return_value = {"tracks": [{"uri": "spotify:track:fb1"}]}
        res = await controls.play_tracks(plugin, context_uri="spotify:playlist:abc")
        assert res == {"ok": True}
        local_player.pause_if_active.assert_awaited_once()

    async def _exec_raise_generic_on_second(fn, *args, **kwargs):
        if args and args[0] == "me/player/play":
            if not kwargs and len(args) > 4 and isinstance(args[4], dict) and "uris" in args[4]:
                raise RuntimeError("retry boom")
            raise _http_err(403)
        return {}

    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=None),
        patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),  # -- force live fallback
        patch("py_modules.domains.library.playlists.get_playlist_tracks", new_callable=AsyncMock) as mock_pl,
        patch.object(controls, "_exec", side_effect=_exec_raise_generic_on_second),  # -- 403 then generic error
    ):
        mock_pl.return_value = {"tracks": [{"uri": "spotify:track:fb1"}]}
        res = await controls.play_tracks(plugin, context_uri="spotify:playlist:abc")
        assert res == {"ok": False, "error": "retry boom"}


@pytest.mark.asyncio
async def test_play_tracks_404_starts_librespot_and_retries_cdp():
    plugin = _make_plugin(
        _is_engine_running=MagicMock(return_value=False),
        _auto_transfer_and_play=AsyncMock(side_effect=[{"ok": False}, {"ok": True, "device_id": "d1"}]),
        start_librespot=AsyncMock(return_value={"ok": True}),
    )
    play_calls = {"n": 0}

    async def _exec_404_then_404_then_ok(fn, *args, **kwargs):
        if fn is controls._spotify_api_request and args[0] == "me/player/play":
            play_calls["n"] += 1
            if play_calls["n"] == 1:
                raise _http_err(404)
            if play_calls["n"] == 2:
                raise _http_err(403)
            return {}
        return {"devices": [{"id": "d1"}]}

    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=None),
        patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),  # -- skip initial mix lookup
        patch(
            "py_modules.domains.library.playlists.get_playlist_tracks",
            new_callable=AsyncMock,
            side_effect=RuntimeError("pl err"),
        ),
        patch.object(controls, "get_devices", new_callable=AsyncMock, return_value={"devices": [{"id": "d1"}]}),
        patch.object(controls, "_try_cdp_play_fallback", new_callable=AsyncMock, return_value={"ok": True}),  # -- ok
        patch.object(controls.asyncio, "sleep", new_callable=AsyncMock),
        patch.object(controls, "_exec", side_effect=_exec_404_then_404_then_ok),  # -- simulate 404 then 403
    ):
        res = await controls.play_tracks(plugin, context_uri="spotify:playlist:xyz")
        assert res == {"ok": True}
        plugin.start_librespot.assert_awaited_once()


@pytest.mark.asyncio
async def test_play_tracks_404_transfer_retry_cached_mix_and_errors():
    plugin = _make_plugin(
        _auto_transfer_and_play=AsyncMock(return_value={"ok": True, "device_id": "d1"}),
    )

    async def _exec_retry_mix_ok(fn, *args, **kwargs):
        if args and args[0] == "me/player/play":
            body = args[4] if len(args) > 4 else {}
            if isinstance(body, dict) and "context_uri" in body:
                raise _http_err(404)
            return {}
        return {}

    with patch.object(controls, "_exec", side_effect=_exec_retry_mix_ok), patch.object(  # -- 404 then retry fails
        controls, "_try_cdp_play_fallback", new_callable=AsyncMock, return_value={"ok": True}  # -- CDP rescues
    ), patch("py_modules.domains.playback.local_player.get_local_player", return_value=None), patch.object(
        controls, "_resolve_cached_mix_uris", return_value=[]  # -- force live fallback
    ), patch(
        "py_modules.domains.library.playlists.get_playlist_tracks",
        new_callable=AsyncMock,
        return_value="not-a-dict",
    ), patch.object(controls.asyncio, "sleep", new_callable=AsyncMock):
        res = await controls.play_tracks(plugin, context_uri="spotify:playlist:mix")
        assert res == {"ok": True}

    async def _exec_retry_mix_http_err(fn, *args, **kwargs):
        if args and args[0] == "me/player/play":
            raise _http_err(403)
        return {}

    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=None),
        patch.object(controls, "_resolve_cached_mix_uris", return_value=["spotify:track:m1"]),  # -- hit cached mix
        patch.object(controls, "_try_cdp_play_fallback", new_callable=AsyncMock, return_value={"ok": True}),  # -- ok
        patch.object(controls, "_exec", side_effect=_exec_retry_mix_http_err),  # -- 403 triggers CDP
    ):
        res = await controls.play_tracks(plugin, uris=["spotify:track:t1"])
        assert res == {"ok": True}

    plugin_no_xfer = _make_plugin(_auto_transfer_and_play=AsyncMock(return_value={"ok": False}))
    with (
        patch("py_modules.domains.playback.local_player.get_local_player", return_value=None),
        patch.object(controls, "_try_cdp_play_fallback", new_callable=AsyncMock, return_value={"ok": True}),  # -- ok
        patch.object(controls, "_exec", side_effect=_http_err(404)),  # -- 404 triggers transfer fail + CDP
    ):
        res_err = await controls.play_tracks(plugin_no_xfer, uris=["spotify:track:t1"])
        assert res_err == {"ok": True}


@pytest.mark.asyncio
async def test_get_devices_rate_limit_and_quick_play_pinned_wake():
    plugin = _make_plugin(_is_engine_running=MagicMock(return_value=False))
    with patch.object(controls, "_exec", side_effect=SpotifyRateLimitError(5)):  # -- simulate 429
        res = await controls.get_devices(plugin)
        assert res["ok"] is False

    with (
        patch.object(controls, "get_devices", new_callable=AsyncMock, return_value={"devices": [{"id": "d1"}]}),
        patch.object(controls.asyncio, "sleep", new_callable=AsyncMock),
        patch.object(controls, "play_tracks", new_callable=AsyncMock, return_value={"ok": False, "error": "nope"}),
    ):
        res = await controls.quick_play_pinned(plugin, "spotify:playlist:p1")
        assert res == {"ok": False, "error": "nope"}
        plugin.start_librespot.assert_awaited_once()


# ---------------------------------------------------------------------------
# radio.py
# ---------------------------------------------------------------------------


def test_radio_helpers_artist_key_pairs_and_interleave():
    t_name_only = {"artists": [{"name": "  Radiohead "}]}
    assert radio._track_artist_key(t_name_only) == "radiohead"
    assert radio._track_artist_key({"artists": [{"id": "", "name": "  "}]}) == ""

    pairs = radio._extract_track_pairs([{"uri": ""}, {"uri": "spotify:track:1", "artists": []}])
    assert pairs == [("spotify:track:1", "")]

    mixed = radio._interleave_radio_mix(
        mix_tracks=[
            ("spotify:track:seed_in_mix", "art1"),
            ("spotify:track:no_artist", ""),
            ("spotify:track:other1", "art2"),
        ],
        seed_artist_uris=[],
        seed_artist_keys={"art1"},
        album_track_uris=[],
        norm_type="track",
    )
    assert "spotify:track:seed_in_mix" in mixed
    assert "spotify:track:no_artist" in mixed
    assert "spotify:track:other1" in mixed


@pytest.mark.asyncio
async def test_radio_tier1_and_tier2_edge_branches():
    plugin = _make_plugin()
    st = radio._RadioState(
        "album", "alb1", "alb1", "spotify:album:alb1", "tok", "", "", "",
    )
    err = RuntimeError("cdp err")
    with patch.object(radio, "_try_cdp_station_radio", new_callable=AsyncMock, side_effect=err):  # -- CDP error
        assert await radio._tier1_cdp(plugin, st) == []

    with patch.object(radio, "_try_cdp_station_radio", new_callable=AsyncMock, return_value="bad"):  # -- non-list
        assert await radio._tier1_cdp(plugin, st) == []

    alb_resp = {
        "items": [
            "not-a-dict",
            {"id": "", "uri": ""},
            {"id": "tr1", "uri": "spotify:track:tr1", "artists": []},
        ]
    }
    with patch.object(radio, "_api_get", new_callable=AsyncMock, side_effect=[alb_resp, {"tracks": []}]):  # -- stub api
        assert await radio._tier2_recommendations(st) == []
    assert st.album_track_ids == ["tr1"]

    st_empty = radio._RadioState(
        "album", "alb2", "alb2", "spotify:album:alb2", "tok", "", "", "",
    )
    with patch.object(radio, "_api_get", new_callable=AsyncMock, return_value={"items": []}):  # -- empty album
        assert await radio._tier2_recommendations(st_empty) == []


@pytest.mark.asyncio
async def test_radio_tier3_rate_limits_and_fallbacks():
    st = radio._RadioState(
        "track", "t1", "t1", "spotify:track:t1", "tok", "a1", "Artist", "Seed",
        cached_art_info={"genres": ["rock"]},
    )

    with patch.object(radio, "_api_get", new_callable=AsyncMock, side_effect=SpotifyRateLimitError(5)):  # -- 429
        with pytest.raises(SpotifyRateLimitError):
            await radio._tier3_playlist_search(st)
        with pytest.raises(SpotifyRateLimitError):
            await radio._tier3_broad_search(st)
        with pytest.raises(SpotifyRateLimitError):
            await radio._tier3_genre_search(st)
        with pytest.raises(SpotifyRateLimitError):
            await radio._tier3_top_tracks(st)
        with pytest.raises(SpotifyRateLimitError):
            await radio._tier3_name_search(st)
        with pytest.raises(SpotifyRateLimitError):
            await radio._tier3_artist_albums_fallback(st)
        with pytest.raises(SpotifyRateLimitError):
            await radio._tier3_album_tracks_fallback(st)

    st_lookup = radio._RadioState("track", "t2", "t2", "spotify:track:t2", "tok", "", "", "")
    with patch.object(radio, "_api_get", new_callable=AsyncMock, return_value="not-a-dict"):  # -- non-dict response
        await radio._tier3_track_lookup(st_lookup)
    with patch.object(radio, "_api_get", new_callable=AsyncMock, return_value={"name": "S", "artists": []}):  # -- empty
        await radio._tier3_track_lookup(st_lookup)

    # _tier3_top_tracks fallback artist lookup: success, 429, generic error
    st_top = radio._RadioState("artist", "a1", "a1", "spotify:artist:a1", "tok", "a1", "", "")
    with patch.object(
        radio,
        "_api_get",  # -- fail top-tracks then return artist info
        new_callable=AsyncMock,
        side_effect=[RuntimeError("fail"), {"name": "Resolved"}],
    ):
        await radio._tier3_top_tracks(st_top)
        assert st_top.resolved_artist_name == "Resolved"

    st_top2 = radio._RadioState("artist", "a1", "a1", "spotify:artist:a1", "tok", "a1", "", "")
    with (
        patch.object(
            radio,
            "_api_get",  # -- fail top-tracks then raise 429 on artist lookup
            new_callable=AsyncMock,
            side_effect=[RuntimeError("fail"), SpotifyRateLimitError(3)],
        ),
        pytest.raises(SpotifyRateLimitError),
    ):
        await radio._tier3_top_tracks(st_top2)

    with patch.object(
        radio,
        "_api_get",  # -- fail top-tracks then generic error on artist lookup
        new_callable=AsyncMock,
        side_effect=[RuntimeError("fail"), RuntimeError("art fail")],
    ):
        await radio._tier3_top_tracks(st_top2)

    # _tier3_artist_albums_fallback skips invalid album entries
    with patch.object(
        radio,
        "_api_get",  # -- non-dict then empty id
        new_callable=AsyncMock,
        return_value={"items": ["bad", {"id": ""}]},
    ):
        await radio._tier3_artist_albums_fallback(st)

    # _tier3_album_tracks_fallback success and error
    st_alb = radio._RadioState("album", "alb1", "alb1", "spotify:album:alb1", "tok", "", "", "")
    with patch.object(
        radio,
        "_api_get",  # -- album tracks response
        new_callable=AsyncMock,
        return_value={"items": [{"uri": "spotify:track:al1"}]},
    ):
        await radio._tier3_album_tracks_fallback(st_alb)
        assert st_alb.album_track_uris == ["spotify:track:al1"]

    with patch.object(radio, "_api_get", new_callable=AsyncMock, side_effect=RuntimeError("alb err")):  # -- error
        await radio._tier3_album_tracks_fallback(st_alb)


@pytest.mark.asyncio
async def test_radio_tier3_synthesis_skips_when_mix_full():
    st = radio._RadioState(
        norm_type="album",
        clean_id="alb1",
        safe_id="alb1",
        norm_uri="spotify:album:alb1",
        token="tok",
        resolved_artist_id="",
        resolved_artist_name="",
        resolved_seed_name="",
        mix_tracks=[(f"spotify:track:{i}", f"a{i}") for i in range(16)],
    )
    with (
        patch.object(radio, "_tier3_track_lookup", new_callable=AsyncMock),  # -- stub tier3 step
        patch.object(radio, "_tier3_playlist_search", new_callable=AsyncMock),  # -- stub tier3 step
        patch.object(radio, "_tier3_broad_search", new_callable=AsyncMock) as mock_broad,  # -- must be skipped
        patch.object(radio, "_tier3_genre_search", new_callable=AsyncMock) as mock_genre,  # -- must be skipped
        patch.object(radio, "_tier3_name_search", new_callable=AsyncMock),  # -- stub tier3 step
        patch.object(radio, "_tier3_album_tracks_fallback", new_callable=AsyncMock) as mock_alb,  # -- must run
    ):
        uris = await radio._tier3_synthesis(st)
        assert len(uris) == 16
        mock_broad.assert_not_awaited()
        mock_genre.assert_not_awaited()
        mock_alb.assert_awaited_once()


# ---------------------------------------------------------------------------
# volume.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_set_device_volume_and_pa_volume_validation():
    plugin = _make_plugin()
    res = await volume.set_device_volume(plugin, "  ", float("nan"))
    assert res == {"ok": False, "error": "Invalid volume_percent"}

    with patch.object(volume, "_exec", side_effect=_inline_exec), patch.object(  # -- inline exec
        volume, "_spotify_api_request", return_value={}  # -- stub API
    ):
        res_ok = await volume.set_device_volume(plugin, "", 55)
        assert res_ok == {"ok": True, "volume_percent": 55}

    plugin_proc = _make_plugin(_process=SimpleNamespace(pid=4242))
    assert await volume.set_pa_volume_percent(plugin_proc, True) is False
    assert await volume.set_pa_volume_percent(plugin_proc, math.inf) is False

    pactl_out = (
        "Sink Input #12\n"
        '  application.name = "librespot"\n'
        '  application.process.id = "4242"\n'
        "Sink Input #13\n"
        '  application.name = "other"\n'
    )
    fake_proc = SimpleNamespace(stdout=pactl_out, returncode=0)
    with (
        patch.object(volume, "_exec", side_effect=_inline_exec),  # -- inline exec
        patch.object(volume.subprocess, "run", return_value=fake_proc) as mock_run,
    ):
        assert await volume.set_pa_volume_percent(plugin_proc, 80) is True
        assert mock_run.call_count == 2

    pactl_miss = 'Sink Input #13\n  application.name = "other"\n'
    with (
        patch.object(volume, "_exec", side_effect=_inline_exec),  # -- inline exec
        patch.object(volume.subprocess, "run", return_value=SimpleNamespace(stdout=pactl_miss, returncode=0)),
    ):
        assert await volume.set_pa_volume_percent(plugin_proc, 80) is False


@pytest.mark.asyncio
async def test_boost_pa_volume_fader_updates_and_eq_deferred():
    fake_fade = SimpleNamespace(done=MagicMock(return_value=True))
    fader = SimpleNamespace(
        _sleep_locked=False,
        _fade_task=fake_fade,
        _current_sink_volume=0.0,
        _target_sink_volume=0.0,
        _compute_target_sink_volume=MagicMock(side_effect=[50.0, 80.0]),
    )
    plugin = _make_plugin(
        _volume_fader=fader,
        _set_pa_volume_percent=AsyncMock(return_value=True),
    )
    await volume.boost_pa_volume(plugin)
    assert fader._current_sink_volume == 80.0
    assert plugin._set_pa_volume_percent.await_count == 2

    eq_mgr = SimpleNamespace(has_ephemeral_override=True, apply_preset=AsyncMock())
    plugin_eq = _make_plugin(_equalizer_manager=eq_mgr)
    with (
        patch.object(volume, "_save_settings"),  # -- skip disk write
        patch.object(volume.decky, "emit", new_callable=AsyncMock),
    ):
        res = await volume.apply_equalizer_preset(plugin_eq, "bass")
        assert res["deferred_by_game_override"] is True
        eq_mgr.apply_preset.assert_not_awaited()


@pytest.mark.asyncio
async def test_audio_sinks_and_volume_fader_branches():
    with (
        patch.object(volume, "_exec", side_effect=_inline_exec),  # -- inline exec
        patch("py_modules.features.dock.get_detailed_sinks", return_value="not-a-list"),
    ):
        res = await volume.get_audio_sinks(_make_plugin())
        assert res == {"ok": True, "has_acp5x": False, "sinks": []}

    dock_switcher = SimpleNamespace(on_manual_sink_selected=MagicMock())
    plugin = _make_plugin(_dock_switcher=dock_switcher)
    with (
        patch.object(volume, "_exec", side_effect=_inline_exec),  # -- inline exec
        patch.object(volume, "_set_pactl_sink_input", return_value=True),  # -- stub sink switch
    ):
        res = await volume.set_audio_sink("sink0", plugin=plugin, is_auto_dock=True)
        assert res == {"ok": True}
        dock_switcher.on_manual_sink_selected.assert_not_called()

    fader = volume.VolumeFader(plugin)
    assert await fader._apply_sink_volume("1", "bad") is False
    assert await fader._apply_sink_volume("1", float("nan")) is False
    with patch.object(volume, "_exec", side_effect=RuntimeError("pactl boom")):  # -- simulate pactl failure
        assert await fader._apply_sink_volume("1", 50.0) is False

    # apply_game_override clears override when both values None
    fader._game_override = {"volume_override": 50, "ducking_override": None, "ducking_level_override": None}
    with patch.object(fader, "fade_to", new_callable=AsyncMock):
        await fader.apply_game_override(active_duck=False, volume_override=None, ducking_level_override=None)
    assert fader._game_override is None

    # set_ducking no-op when not ducked and no game override
    with patch.object(fader, "fade_to", new_callable=AsyncMock) as mock_fade:
        await fader.set_ducking(False, reason="game")
        mock_fade.assert_not_awaited()

    # _execute_fade when resolve_sink_input_id returns None
    with (
        patch.object(fader, "resolve_sink_input_id", new_callable=AsyncMock, return_value=None),
        patch.object(fader, "_emit_state", new_callable=AsyncMock) as mock_emit,  # -- capture emit
    ):
        await fader._execute_fade(40.0, 0.2)
        assert fader._current_sink_volume == 40.0
        mock_emit.assert_awaited_once()


@pytest.mark.asyncio
async def test_voice_activity_detector_and_rpc_branches():
    plugin = _make_plugin()
    fader = volume.VolumeFader(plugin)
    vad = volume.VoiceActivityDetector(plugin, fader)
    with (
        patch.object(volume, "_exec", side_effect=_inline_exec),  # -- inline exec
        patch.object(
            volume.subprocess,
            "run",
            return_value=SimpleNamespace(stdout="   \nSource Output #1\n  application.name = 'music'\n", returncode=0),
        ),
    ):
        assert await vad.check_recording_streams() is False

    # _poll_loop handles exception and then cancellation
    step_errs = [RuntimeError("oops"), asyncio.CancelledError()]
    with (
        patch.object(vad, "_poll_step", new_callable=AsyncMock, side_effect=step_errs),  # -- error then stop
        patch.object(volume.asyncio, "sleep", new_callable=AsyncMock),
    ):
        await vad._poll_loop()

    # eq RPC validation & uninitialized manager
    assert (await volume.set_eq_bands_rpc(plugin, [0.0] * 9))["ok"] is False
    assert (await volume.set_eq_bands_rpc(plugin, [0.0] * 10))["ok"] is False
    assert (await volume.preview_eq_bands_rpc(plugin, [0.0] * 9))["ok"] is False
    assert (await volume.preview_eq_bands_rpc(plugin, [0.0] * 10))["ok"] is False

    # get_ducking_state_rpc creates VolumeFader if missing
    p_no_fader = _make_plugin()
    state = await volume.get_ducking_state_rpc(p_no_fader)
    assert state["is_ducked"] is False

    # set_overlay_muted_rpc with game override and pause action
    prof = {"auto_mute_overlay_override": True}
    mgr = SimpleNamespace(_active_game_app_id=123, get_profile=MagicMock(return_value=prof))
    p_ov = _make_plugin(
        _settings={"auto_mute_on_overlay": False, "auto_mute_action": "pause"},
        _soundtrack_manager=mgr,
        control_playback=AsyncMock(),
    )
    res_on = await volume.set_overlay_muted_rpc(p_ov, True)
    assert res_on == {"ok": True, "muted": True, "action": "pause"}
    p_ov.control_playback.assert_awaited_once_with("pause")

    res_off = await volume.set_overlay_muted_rpc(p_ov, False)
    assert res_off == {"ok": True, "muted": False, "action": "pause", "resumed": True}
    p_ov.control_playback.assert_awaited_with("play")

    res_off2 = await volume.set_overlay_muted_rpc(p_ov, False)
    assert res_off2 == {"ok": True, "muted": False, "action": "pause", "resumed": False}

    p_fade = _make_plugin(_settings={"auto_mute_on_overlay": True, "auto_mute_action": "invalid"})
    res_fade = await volume.set_overlay_muted_rpc(p_fade, True)
    assert res_fade == {"ok": True, "muted": True, "action": "fade_mute"}
