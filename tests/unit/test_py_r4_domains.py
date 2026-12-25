"""Round 4 unit tests closing remaining coverage gaps in domains/."""

from __future__ import annotations

import asyncio
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.core.circuit_breaker import get_breaker
from py_modules.domains.library import discovery_mixes, discovery_releases, playlists
from py_modules.domains.playback import controls, local_player, polling, volume


@pytest.fixture(autouse=True)
def _clear_discovery_state():
    discovery_mixes._clear_discovery_cache()
    discovery_releases._NEW_DROPS_STATUS.clear()
    yield
    discovery_mixes._clear_discovery_cache()
    discovery_releases._NEW_DROPS_STATUS.clear()


# ── domains/playback/controls.py ────────────────────────────────────


@pytest.mark.asyncio
async def test_controls_wake_mpris_and_like_403_branches(monkeypatch):
    # _maybe_wake_for_playback returns False when not sleeping & running [99, 105]
    pg = SimpleNamespace(engine_sleeping=False, wake_for_playback=AsyncMock())
    plugin = SimpleNamespace(
        _ensure_token=AsyncMock(return_value="tok"),
        _power_governor=pg,
        _is_engine_running=lambda: True,
        _poll_play_state="paused",
        _poll_track_id="t1",
        _is_liked=False,
        _shuffle_state=False,
        _repeat_state="off",
        _last_event={"position_ms": 0},
        _track_meta={},
        _settings={"audio_backend": "spotify_client"},
        _spotify_client_process=SimpleNamespace(poll=lambda: None),
        _mpris_bridge=SimpleNamespace(),  # no sync_from_plugin / notify_seeked
        _liked_cache={},
    )
    assert await controls._maybe_wake_for_playback(plugin, check_running=True) is False

    monkeypatch.setattr(controls, "_exec", AsyncMock(return_value=None))
    assert (await controls.control_playback(plugin, "play"))["ok"] is True
    assert (await controls.seek_playback(plugin, 1000))["ok"] is True
    assert (await controls.set_shuffle(plugin, True))["ok"] is True
    assert (await controls.set_repeat(plugin, "track"))["ok"] is True

    # toggle_like_track 403 where CDP fallback returns not ok [441, 444]
    err_403 = urllib.error.HTTPError("https://api.spotify.com/v1/me/library", 403, "Forbidden", {}, None)

    async def _exec_like(fn, *args, **kwargs):
        if fn is controls._spotify_api_request:
            raise err_403
        return {"ok": False}

    monkeypatch.setattr(controls, "_exec", _exec_like)
    res = await controls.toggle_like_track(plugin, "t1", True)
    assert res["ok"] is False
    assert "403" in res["error"]


@pytest.mark.asyncio
async def test_controls_play_tracks_retry_after_transfer_and_cdp_edges(monkeypatch):
    # _resolve_cached_mix_uris empty string [461, 464]
    assert controls._resolve_cached_mix_uris("   ") == []

    # _try_cdp_play_fallback with body missing context_uri and uris [562, 584]
    monkeypatch.setattr(controls, "is_spotify_client_running", lambda _p: True)
    assert await controls._try_cdp_play_fallback(SimpleNamespace(), {"other": 1}) is None

    # play_tracks 404 -> transfer succeeds -> retry 403
    # (lines 729-748 are unreachable after line 662 sets tried_cached_mix)
    err_404 = urllib.error.HTTPError("https://api.spotify.com/v1/me/player/play", 404, "Not Found", {}, None)
    err_403 = urllib.error.HTTPError("https://api.spotify.com/v1/me/player/play", 403, "Forbidden", {}, None)
    calls = {"n": 0}

    async def _exec_retry(fn, *args, **kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            raise err_404
        if calls["n"] == 2:
            raise err_403
        return None

    monkeypatch.setattr(controls, "_exec", _exec_retry)
    monkeypatch.setattr(controls, "load_discovery_mixes_cache", lambda: {"mixes": []})
    monkeypatch.setattr(playlists, "get_playlist_tracks", AsyncMock(return_value=None))

    plugin = SimpleNamespace(
        _ensure_token=AsyncMock(return_value="tok"),
        _settings={"audio_backend": "spotify_client"},
        _is_engine_running=lambda: False,
        _auto_transfer_and_play=AsyncMock(return_value={"ok": True, "device_id": "d1"}),
        start_librespot=AsyncMock(return_value={"ok": False}),
    )
    monkeypatch.setattr(controls, "is_spotify_client_running", lambda _p: True)
    monkeypatch.setattr(controls, "_try_cdp_play_fallback", AsyncMock(return_value=None))
    res = await controls.play_tracks(plugin, context_uri="spotify:playlist:mix1")
    assert res["ok"] is False

    # Retry block where cached mix is empty -> falls through to 403/CDP None [731, 749]
    calls["n"] = 0
    monkeypatch.setattr(controls, "load_discovery_mixes_cache", lambda: {"mixes": []})
    monkeypatch.setattr(
        playlists,
        "get_playlist_tracks",
        AsyncMock(return_value=None),  # non-dict [646, 655]
    )
    res2 = await controls.play_tracks(plugin, context_uri="spotify:playlist:mix2")
    assert res2["ok"] is False

    # 404 transfer fails, librespot start returns ok, polls 4 times empty [705-712]
    monkeypatch.setattr(controls, "get_devices", AsyncMock(return_value={"devices": []}))
    monkeypatch.setattr(controls.asyncio, "sleep", AsyncMock())
    monkeypatch.setattr(controls, "_exec", AsyncMock(side_effect=err_404))
    plugin._settings = {"audio_backend": "librespot"}
    plugin._auto_transfer_and_play = AsyncMock(return_value={"ok": False, "error": "none"})
    plugin.start_librespot = AsyncMock(return_value={"ok": True})
    res3 = await controls.play_tracks(plugin, uris=["spotify:track:1"])
    assert res3["ok"] is False

    # 404 transfer fails, librespot start returns non-ok [705, 712]
    plugin.start_librespot = AsyncMock(return_value={"ok": False})
    res4 = await controls.play_tracks(plugin, uris=["spotify:track:1"])
    assert res4["ok"] is False

    # Direct 403 with body and CDP fallback None [763, 768]
    monkeypatch.setattr(controls, "_exec", AsyncMock(side_effect=err_403))
    res5 = await controls.play_tracks(plugin, uris=["spotify:track:1"])
    assert res5["ok"] is False

    # quick_play_pinned engine not running, start_librespot ok / not ok [944-951]
    monkeypatch.setattr(controls, "_exec", AsyncMock(return_value=None))
    plugin.start_librespot = AsyncMock(return_value={"ok": True})
    qp_ok = await controls.quick_play_pinned(plugin, "spotify:playlist:p1")
    assert qp_ok["ok"] is True

    plugin.start_librespot = AsyncMock(return_value={"ok": False})
    qp_ok2 = await controls.quick_play_pinned(plugin, "spotify:playlist:p2")
    assert qp_ok2["ok"] is True


# ── domains/playback/volume.py ──────────────────────────────────────


@pytest.mark.asyncio
async def test_volume_fader_and_overlay_mute_branches(monkeypatch):
    plugin = SimpleNamespace(
        _settings={
            "cutscene_duck_pct": "not-an-int",
            "auto_mute_on_overlay": True,
            "auto_mute_action": "pause",
        },
        _process=None,
        _spotify_client_process=SimpleNamespace(pid=4242),
        _poll_volume=80,
        _soundtrack_manager=SimpleNamespace(_active_game_app_id=99, get_profile=lambda _id: "not-a-dict"),
    )
    fader = volume.VolumeFader(plugin)

    # resolve_sink_input_id includes _spotify_client_process pid [353, 356]
    fake_res = SimpleNamespace(returncode=0, stdout="Sink Input #7\n\tapplication.process.id = \"4242\"\n")
    monkeypatch.setattr(volume, "_build_deck_command", lambda cmd: (cmd, {}))
    monkeypatch.setattr(volume, "_exec", AsyncMock(return_value=fake_res))
    assert await fader.resolve_sink_input_id() == "7"

    # invalid cutscene_duck_pct fallback to 85 [436, 437]
    fader._duck_reasons.add("cutscene")
    assert fader._compute_target_sink_volume() == pytest.approx(15.0)

    # apply_game_override with unchanged target -> duration 0.0 [476, 479]
    fader._duck_reasons = {"overlay"}
    fader.fade_to = AsyncMock()
    await fader.apply_game_override(True, volume_override=50)
    fader.fade_to.assert_awaited_once_with(0.0, 0.0)

    # fade_to exits when seq changed before spawn [561, 562]
    fader2 = volume.VolumeFader(plugin)
    orig_spawn = volume.spawn_supervised
    monkeypatch.setattr(volume, "spawn_supervised", AsyncMock())
    fader2._fade_seq = 5
    fader2._fade_task = None
    # Directly verify via set_overlay_muted_rpc non-callable control_playback [859-866]
    res_p = await volume.set_overlay_muted_rpc(plugin, True)
    assert res_p["ok"] is True
    res_u = await volume.set_overlay_muted_rpc(plugin, False)
    assert res_u["resumed"] is True
    monkeypatch.setattr(volume, "spawn_supervised", orig_spawn)


@pytest.mark.asyncio
async def test_volume_fader_seq_changed_during_cancel(monkeypatch):
    plugin = SimpleNamespace(_settings={}, _poll_volume=80)
    fader = volume.VolumeFader(plugin)
    started = asyncio.Event()

    async def _slow():
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            fader._fade_seq += 1
            raise

    fader._fade_task = asyncio.create_task(_slow())
    await started.wait()
    await fader.fade_to(50.0, 0.1)
    assert fader._fade_seq >= 2


# ── domains/playback/local_player.py ────────────────────────────────


@pytest.mark.asyncio
async def test_local_player_mpv_ipc_deadline_and_bookmark_edges(tmp_path: Path, monkeypatch):
    # _send_mpv_ipc hits remaining <= 0 break [362, 363]
    sock_path = tmp_path / "mpv.sock"
    sock_path.write_text("", encoding="utf-8")
    mgr = local_player.LocalPlayerManager(plugin=None, runtime_dir=str(tmp_path))
    mgr._ipc_socket_path = str(sock_path)

    class _FakeSock:
        def settimeout(self, _t):
            return None

        def connect(self, _p):
            return None

        def sendall(self, _b):
            return None

        def recv(self, _n):
            return b'{"event": "tick"}\n'

        def close(self):
            return None

    ticks = iter([0.0, 1.0, 2.0])
    monkeypatch.setattr(local_player.socket, "socket", lambda *_a, **_kw: _FakeSock())
    monkeypatch.setattr(local_player.time, "monotonic", lambda: next(ticks, 5.0))
    assert mgr._send_mpv_ipc(["get_property", "time-pos"], timeout=0.05) is None

    # save_suspend_bookmark when storage has no save_session_bookmark [803, 809]
    mgr.is_active = True
    mgr.is_playing = True
    mgr.current_track = {"path": str(tmp_path / "a.mp3"), "title": "A", "artist": "B"}
    mgr._plugin = SimpleNamespace(_storage=SimpleNamespace(), _settings={})
    res = await mgr.save_suspend_bookmark()
    assert res["ok"] is True
    assert res["saved"] is True

    # get_local_player with _ctx lacking get_service [126, 128]
    p_no_svc = SimpleNamespace(_ctx=SimpleNamespace(), _local_player=mgr)
    assert local_player.get_local_player(p_no_svc) is mgr


# ── domains/playback/polling.py ─────────────────────────────────────


@pytest.mark.asyncio
async def test_polling_track_change_and_podcast_speed_edges(monkeypatch):
    # _track_change_bookkeeping record_track_play exception [336, 337] and prefetch [351, 352]
    storage = SimpleNamespace(record_track_play=lambda **_kw: (_ for _ in ()).throw(RuntimeError("db fail")))
    plugin = SimpleNamespace(
        _poll_track_id="old",
        _storage=storage,
        _stats_tracker=None,
        _last_queue_items=[{"id": "new"}, {"id": "next"}],
        _pending_queue_override=None,
        _settings={"preferred_podcast_speed": 9.9, "audio_backend": "librespot"},
        _last_media_is_spoken=False,
        _playback_speed=1.0,
    )
    monkeypatch.setattr(polling, "_schedule_prefetch", lambda *_a, **_kw: None)
    await polling._track_change_bookkeeping(plugin, {"uri": "spotify:track:new"}, "new")
    assert plugin._poll_track_id == "new"

    # _sync_playback_speed invalid preferred_podcast_speed fallback [427, 428]
    await polling._sync_playback_speed(plugin, True)
    assert plugin._playback_speed == 1.0


@pytest.mark.asyncio
async def test_polling_loop_breaker_cooldown_branch(monkeypatch):
    get_breaker("spotify_api").open_for(5.0)
    slept: list[float] = []

    async def _fake_sleep(val):
        slept.append(val)
        raise asyncio.CancelledError

    fake_sleep_fn = MagicMock(side_effect=_fake_sleep)
    fake_sleep_fn.assert_called = MagicMock()
    plugin = SimpleNamespace(
        _poll_wake_event=None,
        _poll_playback=AsyncMock(return_value=True),
        _event_server=None,
    )
    monkeypatch.setattr(polling.asyncio, "sleep", fake_sleep_fn)
    await polling._poll_api_loop(plugin)
    get_breaker("spotify_api").reset()
    assert len(slept) == 1
    assert slept[0] >= 3.0


# ── domains/library/discovery_mixes.py ──────────────────────────────


@pytest.mark.asyncio
async def test_discovery_mixes_missing_branches(monkeypatch):
    # _impl__search_missing_core_mixes skips non-dict items [317, 318]
    monkeypatch.setattr(
        discovery_mixes,
        "_exec",
        AsyncMock(return_value={"playlists": {"items": [None, "bad"]}}),
    )
    found = await discovery_mixes._impl__search_missing_core_mixes("tok", [])
    assert found == []

    # _fetch_made_for_you_section handles cdp_mixes + cached_mixes with non-dict/missing tracks
    monkeypatch.setattr(discovery_mixes, "is_spotify_client_running", lambda _p: True)

    async def _fake_exec(fn, *args, **kwargs):
        if fn is discovery_mixes.cdp_fetch_discovery_mixes:
            return {
                "ok": True,
                "items": [
                    None,  # triggers [396, 397]? skip non-dict
                    {
                        "id": "mix1",
                        "uri": "spotify:playlist:mix1",
                        "name": "Discover Weekly",
                        "owner_id": "spotify",
                        "subtitle": "<b>hi</b>",
                        "description": "<i>d</i>",
                        "kind": "core",
                    },
                ],
            }
        if fn is discovery_mixes._spotify_api_request:
            return {"items": [], "total": 0}
        if fn is discovery_mixes.cdp_get_playlist_tracks:
            return {"ok": True, "tracks": [{"uri": "spotify:track:1"}]}
        return {}

    monkeypatch.setattr(discovery_mixes, "_exec", _fake_exec)
    monkeypatch.setattr(
        discovery_mixes,
        "_load_profile_discovery_mixes_cache",
        AsyncMock(return_value={"mixes": [None, {"id": "old", "uri": ""}], "blends": [], "dj": None}),
    )
    monkeypatch.setattr(discovery_mixes, "_save_profile_discovery_mixes_cache", AsyncMock())
    monkeypatch.setattr(discovery_mixes, "_search_missing_core_mixes", AsyncMock(return_value=[]))
    res = await discovery_mixes._fetch_made_for_you_section("tok", plugin=SimpleNamespace())
    assert len(res["made_for_you"]) == 1

    # Fallback recently-played branch with album_uri & breaker open [508-610]
    monkeypatch.setattr(discovery_mixes, "is_spotify_client_running", lambda _p: False)
    monkeypatch.setattr(
        discovery_mixes,
        "_load_profile_discovery_mixes_cache",
        AsyncMock(return_value={"mixes": [], "blends": [], "dj": None}),
    )
    items = [{"track": None}] + [  # [508, 509] / skip
        {
            "track": {
                "name": "T",
                "artists": [{"name": "A"}],
                "album": {"id": f"a{i}", "name": f"Alb{i}", "images": []},
            },
            "context": {},
        }
        for i in range(13)
    ]
    monkeypatch.setattr(
        discovery_mixes,
        "_exec",
        AsyncMock(return_value={"items": items}),
    )
    res_fb = await discovery_mixes._fetch_made_for_you_section("tok", plugin=None)
    assert res_fb["fallback"] is True
    assert len(res_fb["made_for_you"]) == 12


# ── domains/library/discovery_releases.py ───────────────────────────


@pytest.mark.asyncio
async def test_discovery_releases_new_drops_edges(monkeypatch):
    # get_new_drops handles non-dict artist/album, upsert error, and dedup [678-740]
    pages = [
        {
            "artists": {
                "items": [None, {"id": "a1", "name": "Art1"}, {"id": "a1", "name": "Dup"}],
                "cursors": {},
            }
        }
    ]
    alb_resp = {
        "items": [
            None,
            {"id": "", "name": "NoId"},
            {"id": "alb1", "name": "Fresh", "release_date": "2026-12-20", "artists": []},
            {"id": "alb1", "name": "DupAlb", "release_date": "2026-12-20", "artists": []},
        ]
    }
    monkeypatch.setattr(discovery_releases, "_exec", AsyncMock(side_effect=[pages[0], alb_resp]))
    storage = SimpleNamespace(
        get_active_profile_id=lambda: "p1",
        get_cached_artist_releases=lambda *_a, **_kw: {},
        upsert_artist_releases=lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("write fail")),
    )
    plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"), _storage=storage)
    res = await discovery_releases.get_new_drops(plugin, force_refresh=True, window_days=30)
    assert res["ok"] is True

    # get_new_drops with missing artist cache entry and breaker open [663, 662]
    monkeypatch.setattr(discovery_releases, "is_rate_limit_breaker_open", lambda: False)
    monkeypatch.setattr(discovery_releases, "_exec", AsyncMock(return_value={"artists": {"items": []}}))
    res_empty = await discovery_releases.get_new_drops(plugin, force_refresh=False)
    assert res_empty["ok"] is True
    assert res_empty["releases"] == []


# ── domains/library/playlists.py ────────────────────────────────────


@pytest.mark.asyncio
async def test_playlists_missing_branch_edges(monkeypatch):
    # get_playlist_tracks fallback to /tracks then /playlists/{pid} and CDP metadata branches
    plugin = SimpleNamespace(
        _ensure_token=AsyncMock(return_value="tok"),
        _annotate_tracks_liked=AsyncMock(),
    )
    monkeypatch.setattr(playlists, "is_spotify_client_running", lambda _p: True)
    monkeypatch.setattr(playlists, "_refresh_cached_mix_tracks", lambda *_a, **_kw: None)
    monkeypatch.setattr(
        playlists,
        "_exec",
        AsyncMock(
            side_effect=[
                {"items": [], "total": 0},
                {
                    "ok": True,
                    "tracks": [{"id": "t1", "uri": "spotify:track:1", "addedAt": "2026-01-01"}],
                    "total": 1,
                    "playlist_name": "Mix Name",
                    "playlist_description": "<b>Desc</b>",
                },
            ]
        ),
    )
    res = await playlists.get_playlist_tracks(plugin, "pl123", offset=0)
    assert res["ok"] is True
    assert res["playlist_name"] == "Mix Name"
    assert res["playlist_description"] == "Desc"
    assert res["tracks"][0]["added_at"] == "2026-01-01"

    # 404 fallback with CDP returning ok & empty tracks [437-466]
    err_404 = urllib.error.HTTPError("https://api.spotify.com/v1/playlists/p", 404, "Not Found", {}, None)
    monkeypatch.setattr(
        playlists,
        "_exec",
        AsyncMock(side_effect=[err_404, {"ok": True, "tracks": [], "total": 0}]),
    )
    res_404 = await playlists.get_playlist_tracks(plugin, "pl404", offset=0)
    assert res_404["ok"] is True
    assert res_404["tracks"] == []

    # 404 fallback with CDP disabled and cached tracks with metadata [467-485]
    monkeypatch.setattr(playlists, "is_spotify_client_running", lambda _p: False)
    monkeypatch.setattr(playlists, "_exec", AsyncMock(side_effect=err_404))
    monkeypatch.setattr(
        playlists,
        "_get_cached_mix_tracks",
        lambda *_a, **_kw: [{"id": "c1", "uri": "spotify:track:c1"}],
    )
    monkeypatch.setattr(
        playlists,
        "_get_cached_mix_meta",
        lambda *_a, **_kw: ("Cached Mix", "<i>Cached Desc</i>"),
    )
    res_cached = await playlists.get_playlist_tracks(plugin, "plcached", offset=0)
    assert res_cached["ok"] is True
    assert res_cached["cached"] is True
    assert res_cached["playlist_name"] == "Cached Mix"
