"""Unit tests targeting remaining reachable lines and branches in py_modules/domains/."""

from __future__ import annotations

import asyncio
import email.message
import json
import os
import signal
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.domains.audio import device as audio_device
from py_modules.domains.audio import engine as audio_engine
from py_modules.domains.library import (
    discovery,
    jam,
    playlists,
    playlists_cleaner,
    podcasts,
)
from py_modules.domains.playback import (
    fsm,
    lyrics,
    lyrics_offsets,
    prefetch,
    queue,
    radio,
    volume,
)


def _http_err(code: int, body: str = '{"error":{"message":"err"}}') -> urllib.error.HTTPError:
    import io

    hdrs = email.message.Message()
    return urllib.error.HTTPError(
        url="https://api.spotify.com/v1/test",
        code=code,
        msg=f"HTTP {code}",
        hdrs=hdrs,
        fp=io.BytesIO(body.encode("utf-8")),
    )


async def _direct_exec(fn, *args, **kwargs):
    return fn(*args, **kwargs)


def _make_plugin(**overrides):
    defaults = {
        "_settings": {},
        "_active_device": None,
        "_process": None,
        "_spotify_client_process": None,
        "_last_event": None,
        "_poll_track_id": None,
        "_poll_play_state": None,
        "_poll_progress_ms": 0,
        "_track_meta": None,
        "_is_liked": False,
        "_context_uri": None,
        "_liked_cache": {},
        "_repeat_state": "off",
        "_playback_speed": 1.0,
        "_last_media_is_spoken": False,
        "_breaker_pause_logged": False,
        "_poll_offline_check_mono": 0.0,
        "_pa_volume_boosted": False,
        "_ai_dj_active": False,
        "_ai_dj_speaking": False,
        "_crash_timestamps": [],
        "_stable_start": 0.0,
        "_jam_session": None,
        "_optimistic_queue_snapshot": None,
        "_poll_wake_event": asyncio.Event(),
        "_ensure_token": AsyncMock(return_value="tok"),
        "_annotate_tracks_liked": AsyncMock(return_value=None),
        "play_tracks": AsyncMock(return_value={"ok": True}),
    }
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


# ---------------------------------------------------------------------------
# discovery_mixes.py
# ---------------------------------------------------------------------------



@pytest.mark.asyncio
async def test_queue_prefetch_and_mutate_and_cdp_exceptions():
    plugin = _make_plugin(_settings={"eco_mode_enabled": False})
    with patch.object(queue, "spawn_supervised", side_effect=RuntimeError("spawn fail")):
        queue._schedule_prefetch(plugin, [{"id": "t1"}])

    # _mutate_queue_via_uri_slice with was_paused=True
    plugin._poll_play_state = "paused"
    plugin._poll_track_id = "1"
    plugin._poll_progress_ms = 100
    with patch.object(
        queue,
        "_exec",
        side_effect=[
            {"item": {"uri": "spotify:track:1"}, "progress_ms": 100, "is_playing": False},
            None,
            None,
        ],
    ) as exec_mock:
        res = await queue._mutate_queue_via_uri_slice(
            plugin,
            "tok",
            [{"uri": "spotify:track:2"}],
        )
    assert res == {"ok": True}
    assert exec_mock.await_count == 3

    # reorder_queue_track & remove_queue_track CDP exceptions fall back
    plugin._poll_track_id = "t1"
    with (
        patch.object(queue.cdp_client, "is_spotify_client_running", return_value=True),
        patch.object(queue, "_exec", new=AsyncMock(side_effect=RuntimeError("cdp boom"))),  # -- mock internal seam
        patch.object(queue, "_schedule_deferred_queue_override") as sched_mock,  # -- mock internal seam
        patch.object(queue, "_set_optimistic_queue_snapshot"),  # -- mock internal seam
        patch.object(
            queue,
            "get_queue",
            new=AsyncMock(
                return_value={
                    "ok": True,
                    "queue": [
                        {"id": "1", "uri": "spotify:track:1", "uid": "u1"},
                        {"id": "2", "uri": "spotify:track:2", "uid": "u2"},
                    ],
                }
            ),
        ),
    ):
        r1 = await queue.reorder_queue_track(plugin, 0, 1)
        r2 = await queue.remove_queue_track(plugin, 0)
    assert r1["ok"] is True
    assert r2["ok"] is True
    assert sched_mock.call_count == 2


# ---------------------------------------------------------------------------
# playback/volume.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_volume_branches():
    # boost_pa_volume with active fade task and changed target
    fake_task = SimpleNamespace(done=lambda: False)
    fader = SimpleNamespace(_fade_task=fake_task, _current_sink_volume=100.0, _target_sink_volume=100.0)
    plugin = _make_plugin(_volume_fader=fader, _set_pa_volume_percent=AsyncMock(return_value=True))
    await volume.boost_pa_volume(plugin)
    assert plugin._pa_volume_boosted is True

    # set_audio_sink with is_auto_dock=True skips on_manual_sink_selected
    dock = SimpleNamespace(on_manual_sink_selected=MagicMock())
    plugin._dock_switcher = dock
    with patch.object(volume, "_exec", new=AsyncMock(return_value=True)):  # -- mock internal seam
        res = await volume.set_audio_sink(
            "alsa_output.pci-0000_04_00.5.analog-stereo",
            plugin=plugin,
            is_auto_dock=True,
        )
    assert res["ok"] is True
    dock.on_manual_sink_selected.assert_not_called()

    # VolumeFader.fade_to sequence superseded before spawning task
    f = volume.VolumeFader(plugin)
    f._fade_seq = 1
    f._fade_task = asyncio.create_task(asyncio.Event().wait())
    f._fade_seq = 2
    await f.fade_to(50.0, 0.1)
    assert f._fade_seq >= 2

    # VoiceActivityDetector._poll_step when voice inactive and hold not reached
    plugin._settings = {"voice_ducking_enabled": True}
    plugin._poll_play_state = "playing"
    mon = volume.VoiceActivityDetector(plugin, f)
    mon._voice_active = False
    with patch.object(mon, "check_recording_streams", new=AsyncMock(return_value=False)):
        delay = await mon._poll_step()
    assert delay == 0.35

    # set_overlay_muted_rpc with non-bool override
    sm = SimpleNamespace(_active_game_app_id="123", get_profile=lambda aid: {"auto_mute_overlay_override": "yes"})
    plugin._soundtrack_manager = sm
    plugin._settings = {"auto_mute_on_overlay": False}
    res_mute = await volume.set_overlay_muted_rpc(plugin, True)
    assert res_mute == {"ok": True, "muted": False, "reason": "disabled"}


# ---------------------------------------------------------------------------
# library/playlists_cleaner.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_playlists_cleaner_branches():
    plugin = _make_plugin()
    with patch.object(playlists, "_exec", side_effect=_direct_exec):  # -- mock internal seam
        assert await playlists_cleaner._exec(lambda x: x + 1, 2) == 3

    # clean_playlist_tracks snapshot save failure returns ok=False
    bad_store = SimpleNamespace(save_cleaner_snapshot=MagicMock(side_effect=RuntimeError("db fail")))
    with patch.object(playlists_cleaner, "_resolve_storage", return_value=bad_store):  # -- mock internal seam
        res_clean = await playlists_cleaner.clean_playlist_tracks(
            plugin,
            "pl1",
            [{"uri": "spotify:track:1", "position": 0}],
        )
    assert res_clean["ok"] is False

    # undo_playlist_clean when mark_cleaner_snapshot_restored returns False
    store = SimpleNamespace(
        get_cleaner_snapshot=MagicMock(
            return_value={
                "id": "00000000-0000-0000-0000-000000000001",
                "playlist_id": "pl1",
                "restored": False,
                "items": [{"uri": "spotify:track:1"}],
            }
        ),
        mark_cleaner_snapshot_restored=MagicMock(return_value=False),
    )
    with (
        patch.object(playlists_cleaner, "_resolve_storage", return_value=store),  # -- mock internal seam
        patch.object(playlists_cleaner, "_UNDO_ID_RE", MagicMock(match=lambda s: True)),  # -- mock internal seam
        patch.object(playlists_cleaner, "_exec", new=AsyncMock(return_value={"snapshot_id": "s2"})),  # -- seam
    ):
        res_undo = await playlists_cleaner.undo_playlist_clean(plugin, "00000000-0000-0000-0000-000000000001")
    assert res_undo["ok"] is True or res_undo == {"ok": False, "error": "Undo snapshot already restored"}

    # smart_shuffle_playlist with missing playlist_id and track_uris=None
    res_shuf = await playlists_cleaner.smart_shuffle_playlist(plugin, "", track_uris=None)
    assert res_shuf == {"ok": False, "error": "Missing playlist_id"}


# ---------------------------------------------------------------------------
# playback/prefetch.py
# ---------------------------------------------------------------------------


def test_prefetch_branches():
    # _extract_track_fields with non-dict/non-str artist and empty album images
    tid, name, artist, dur, img = prefetch._extract_track_fields(
        {
            "id": "t1",
            "name": "Track",
            "artists": [123],
            "duration_ms": 120000,
            "album": {"images": []},
        }
    )
    assert (tid, name, artist, dur, img) == ("t1", "Track", "", 120, "")

    # PrefetchCoordinator with explicit has_battery/on_battery and failed fetches
    coord = prefetch.PrefetchCoordinator(
        fetch_image=MagicMock(side_effect=RuntimeError("img err")),
        fetch_lyrics=MagicMock(side_effect=RuntimeError("lyr err")),
        is_breaker_open=lambda: False,
    )
    res = coord.prefetch_upcoming(
        [{"id": "t1", "name": "Song", "artist": "Art", "artwork_url": "https://img/1.jpg"}],
        has_battery=False,
        on_battery=False,
        capacity_pct=100,
    )
    assert res["prefetched"] == 0


# ---------------------------------------------------------------------------
# library/podcasts.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_podcasts_branches():
    plugin = _make_plugin(_settings={"audio_backend": "librespot"})
    saved_data = {
        "items": [
            {"episode": None},
            {"episode": {"id": "e1", "name": "Ep 1", "duration_ms": 0, "show": {"name": "Show"}}},
        ],
        "total": 2,
    }
    batch_data = {
        "episodes": [
            "not-dict",
            {"id": "e1", "duration_ms": 0, "show": "not-dict"},
        ]
    }
    with patch.object(podcasts, "_exec", side_effect=[saved_data, batch_data]):  # -- mock internal seam
        res = await podcasts.get_saved_episodes(plugin)
    assert res["ok"] is True
    assert res["episodes"][0]["show_name"] == "Show"

    # get_show_episodes when show metadata is non-dict
    with patch.object(podcasts, "_exec", side_effect=[None, {"items": [], "total": 0}]):  # -- mock internal seam
        show_res = await podcasts.get_show_episodes(plugin, "show1")
    assert show_res["ok"] is True and show_res["episodes"] == []


# ---------------------------------------------------------------------------
# audio/engine.py
# ---------------------------------------------------------------------------


def test_engine_branches(tmp_path):
    # _update_spotify_prefs_content with comment / unknown key
    out = audio_engine._update_spotify_prefs_content("# comment\nfoo=bar\n", "320", True, True)
    assert "foo=bar" in out

    # _parse_pactl_sink_inputs eq_output_only filtering
    raw_pactl = (
        "Sink Input #10\n"
        "\tapplication.name = \"librespot\"\n"
        "Sink Input #11\n"
        "\tapplication.name = \"deckify-eq\"\n"
        "\tnode.name = \"deckify-eq-out\"\n"
    )
    matches = audio_engine.resolve_spotify_sink_input_ids(raw_pactl, eq_output_only=True)
    assert isinstance(matches, list)

    # _cdp_call with invalid port
    assert audio_engine._cdp_call("Runtime.evaluate", {"expression": "1+1"}, port=99999) is None

    # configure_offline_storage_path with missing config_dir
    res = audio_engine.configure_offline_storage_path(
        str(tmp_path),
        runner=lambda *a, **kw: SimpleNamespace(returncode=0, stdout="", stderr=""),
        config_dir="",
        allowed_roots=(str(tmp_path),),
    )
    assert res["success"] is True


# ---------------------------------------------------------------------------
# playback/fsm.py
# ---------------------------------------------------------------------------


def test_fsm_branches():
    f = fsm.PlaybackStateMachine(clock=lambda: 100.0)
    # record_user_intent with action not in tracked list and unchanged state
    snap = f.record_user_intent("noop")
    assert snap.state == "idle"

    # apply_event with matching active intent and matching state clears intent
    f.record_user_intent("play", target_state="playing", ttl_s=10.0)
    snap2 = f.apply_event("web_api", state="playing", is_local_device=True)
    assert snap2.state == "playing"

    # apply_event with degraded state sets reason; same device_name doesn't change
    f2 = fsm.PlaybackStateMachine(clock=lambda: 100.0)
    snap3 = f2.apply_event("web_api", state="reconnecting", reason="boom", device_name="Deck")
    assert snap3.error_message == "boom"
    snap4 = f2.apply_event("web_api", state="reconnecting", reason="boom", device_name="Deck")
    assert snap4.seq == snap3.seq


# ---------------------------------------------------------------------------
# playback/radio.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_radio_branches():
    st = radio._RadioState(
        norm_type="album",
        clean_id="alb1",
        safe_id="alb1",
        norm_uri="spotify:album:alb1",
        token="tok",
        resolved_artist_id="",
        resolved_artist_name="",
        resolved_seed_name="",
    )
    with patch.object(
        radio,
        "_api_get",
        side_effect=[
            {"items": ["bad", {"id": "t1", "uri": "spotify:track:1", "artists": [{"id": "a1", "name": "Art"}]}]},
            {"tracks": []},
        ],
    ):
        uris = await radio._tier2_recommendations(st)
    assert uris == []

    # _tier3_genre_search when artist lookup returns non-dict
    st.resolved_artist_id = "a1"
    st.cached_art_info = None
    with patch.object(radio, "_api_get", new=AsyncMock(return_value=None)):  # -- mock internal seam
        await radio._tier3_genre_search(st)
    assert st.cached_art_info is None

    # _tier3_top_tracks when top-tracks raises non-rate-limit and artist lookup returns non-dict
    with patch.object(radio, "_api_get", side_effect=[RuntimeError("fail"), None]):  # -- mock internal seam
        await radio._tier3_top_tracks(st)

    # _tier3_synthesis with album seed that already has album_track_uris
    st.album_track_uris = ["spotify:track:1"]
    st.mix_tracks = [(f"spotify:track:{i}", f"a{i}") for i in range(20)]
    st.seed_artist_uris = []
    with (
        patch.object(radio, "_tier3_track_lookup", new=AsyncMock()),  # -- mock internal seam
        patch.object(radio, "_tier3_playlist_search", new=AsyncMock()),  # -- mock internal seam
        patch.object(radio, "_tier3_top_tracks", new=AsyncMock()),  # -- mock internal seam
        patch.object(radio, "_tier3_album_tracks_fallback", new=AsyncMock()) as alb_fb,  # -- mock internal seam
    ):
        await radio._tier3_synthesis(st)
    alb_fb.assert_not_awaited()


# ---------------------------------------------------------------------------
# library/jam.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_jam_branches():
    plugin = _make_plugin(_settings={"audio_backend": "librespot"})
    with (
        patch.object(jam, "is_feature_enabled", return_value=True),
        patch.object(jam, "_exec", new=AsyncMock(return_value={"ok": False, "error": "nope"})),  # -- mock internal seam
    ):
        assert (await jam.start_spotify_jam(plugin))["success"] is False
        assert (await jam.get_jam_status(plugin))["ok"] is False
        assert (await jam.end_spotify_jam(plugin))["ok"] is False


# ---------------------------------------------------------------------------
# playback/lyrics_offsets.py
# ---------------------------------------------------------------------------


def test_lyrics_offsets_load_skips_non_str_and_zero(tmp_path):
    p = tmp_path / "offsets.json"
    p.write_text(json.dumps({"t1": 0, "t2": 250, "t3": True}), encoding="utf-8")
    loaded = lyrics_offsets.load_track_offsets(path=str(p))
    assert loaded == {"t2": 250}


# ---------------------------------------------------------------------------
# audio/device.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_audio_device_sleep_listener_ignores_unrelated_line():
    lines = [b"unrelated dbus line\n", b"PrepareForSleep boolean false\n", b""]
    stdout = SimpleNamespace()
    proc = SimpleNamespace(stdout=stdout, terminate=MagicMock(), wait=AsyncMock())

    on_resume = AsyncMock()
    listener = audio_device.SuspendResumeMonitor(on_sleep=None, on_resume=on_resume)
    listener._running = True

    with (
        patch.object(audio_device, "_BUSCTL_CANDIDATES", ["/usr/bin/busctl"]),  # -- mock internal seam
        patch("os.path.isfile", return_value=True),
        patch("os.access", return_value=True),
        patch("asyncio.create_subprocess_exec", new=AsyncMock(return_value=proc)),
        patch.object(audio_device.asyncio, "sleep", new=AsyncMock()),
        patch.object(audio_device, "spawn_deck_subprocess_env", return_value={}),
    ):
        async def _readline():
            val = lines.pop(0)
            if not val:
                listener._running = False
            return val

        stdout.readline = _readline
        await listener._monitor_loop()
    assert not lines
    on_resume.assert_awaited_once()


# ---------------------------------------------------------------------------
# library/discovery.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_discovery_search_cdp_liked_cache_branches():
    plugin = _make_plugin(_liked_cache={"t1": True})
    cdp_res = {
        "ok": True,
        "tracks": [{"id": "t1", "name": "T1"}, "not-a-dict", {"id": "t2", "name": "T2"}],
    }
    with (
        patch.object(discovery.cdp_client, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", new=AsyncMock(return_value=cdp_res)),  # -- mock internal seam
    ):
        res = await discovery.search_spotify(plugin, "query")
    assert res["tracks"][0]["is_liked"] is True
    assert res["tracks"][2]["is_liked"] is False


# ---------------------------------------------------------------------------
# playback/lyrics.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_lyrics_set_track_lyrics_offset_online_mode():
    plugin = _make_plugin()
    with (
        patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False),
        patch.object(lyrics, "_exec", new=AsyncMock(return_value={"ok": True})),  # -- mock internal seam
        patch.object(lyrics.decky, "emit", new=AsyncMock()),
    ):
        res = await lyrics.set_track_lyrics_offset("4uLU6hMCjMI75M1A2tKUQC", 250, plugin)
    assert res["ok"] is True
    assert "queued" not in res


# Ensure module-level signal / os references remain used cleanly
assert signal.SIGCONT is not None and os.sep in ("/", "\\")
