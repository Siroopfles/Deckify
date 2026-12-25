"""Round 9 branch coverage tests for core, integrations, and domains."""

from __future__ import annotations

import asyncio
import json
import urllib.error
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.core import privacy, resilience, supervisor
from py_modules.domains.audio import device, engine, lifecycle
from py_modules.domains.library import (
    catalog,
    discovery,
    discovery_mixes,
    discovery_releases,
    offline,
    playlists,
    playlists_cleaner,
    playlists_crud,
    podcasts,
)
from py_modules.domains.playback import controls, fsm, local_player, polling, queue, radio, volume
from py_modules.integrations.mpris import worker_manager
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_err(code: int, msg: str = "err") -> urllib.error.HTTPError:
    return urllib.error.HTTPError("https://api.spotify.com/test", code, msg, {}, None)  # type: ignore[arg-type]


def _plugin(**kw) -> SimpleNamespace:
    defaults = dict(
        _settings={},
        _ensure_token=AsyncMock(return_value="tok"),
        _annotate_tracks_liked=AsyncMock(),
        _spotify_client_process=None,
        _storage=None,
        _ctx=None,
    )
    defaults.update(kw)
    return SimpleNamespace(**defaults)


# --- core + integrations ---


def test_resilience_is_pid_alive_lookup_error():
    with patch("os.kill", side_effect=ProcessLookupError):
        assert resilience.is_pid_alive(99999999) is False


def test_privacy_factory_reset_non_dict_services(tmp_path: Path):
    storage_inst = MagicMock()
    plugin = _plugin(_storage=MagicMock(), _ctx=SimpleNamespace(services="not-a-dict"))
    resolved = {
        "config_dir": str(tmp_path / "cfg"),
        "cache_dir": str(tmp_path / "cache"),
        "db_path": str(tmp_path / "db.sqlite"),
        "backups_dir": str(tmp_path / "bak"),
        "tokens_path": str(tmp_path / "tokens.json"),
        "settings_path": str(tmp_path / "settings.json"),
    }
    with (
        patch.object(privacy, "_resolve_paths", return_value=resolved),  # -- seam
        patch.object(privacy, "StorageService", return_value=storage_inst),
        patch.object(privacy, "get_active_storage", return_value=None),
        patch.object(privacy, "set_active_storage"),
    ):
        res = asyncio.run(privacy.factory_reset(plugin=plugin, paths=None))
    assert res["ok"] is True
    assert plugin._ctx.services == "not-a-dict"


def test_supervisor_terminate_non_callable_kill():
    proc = SimpleNamespace(terminate=MagicMock(), kill="not-callable")
    wait = AsyncMock(side_effect=[TimeoutError(), None])
    with (
        patch.object(supervisor, "_send_group_signal", return_value=False),  # -- seam
        patch.object(supervisor, "_wait_process", wait),  # -- seam
    ):
        asyncio.run(supervisor.terminate_process_tree(proc, timeout=0.01))
    proc.terminate.assert_called_once()


def test_mpris_on_settings_changed_unknown_key():
    mgr = worker_manager.MprisBridge(_plugin())
    mgr._emit_status = AsyncMock()  # -- seam
    asyncio.run(mgr.on_settings_changed("unknown_key", True))
    mgr._emit_status.assert_not_awaited()


# --- domains/library/catalog.py ---


def test_catalog_branches():
    pages = [
        {
            "items": [{"track": {"id": f"t{i}", "name": "n", "artists": [{"name": "A"}]}} for i in range(50)],
            "total": 51,
        },
        {"items": [{"track": {"id": "t50", "name": "n", "artists": [{"name": "A"}]}}], "total": 51},
    ]
    with patch.object(catalog, "_exec", AsyncMock(side_effect=pages)):  # -- seam
        res = asyncio.run(catalog.get_liked_tracks(_plugin(), fetch_all=True))
    assert res["ok"] is True and len(res["tracks"]) == 51

    with patch.object(catalog, "_exec", AsyncMock(side_effect=_http_err(403))):  # -- seam
        assert asyncio.run(catalog.get_liked_tracks(_plugin()))["ok"] is False

    proc = SimpleNamespace(poll=lambda: None)
    p_sc = _plugin(_settings={"audio_backend": "spotify_client"}, _spotify_client_process=proc)
    with patch.object(catalog, "_exec", AsyncMock(side_effect=[_http_err(403), {"ok": False}])):  # -- seam
        assert asyncio.run(catalog.get_liked_tracks(p_sc))["ok"] is False

    with patch.object(catalog, "_exec", AsyncMock(side_effect=[{"items": [], "total": 0}, None])):  # -- seam
        assert asyncio.run(catalog.get_album_tracks(_plugin(), "alb1"))["ok"] is True

    followed_pages = [
        {"artists": {"items": [{"id": f"p{p}_{i}"} for i in range(50)], "cursors": {"after": f"c{p}"}}}
        for p in range(20)
    ]
    with patch.object(catalog, "_exec", AsyncMock(side_effect=followed_pages)):  # -- seam
        res_f = asyncio.run(catalog.get_followed_artists(_plugin()))
    assert res_f["ok"] is True and len(res_f["artists"]) == 1000


def test_catalog_artist_all_tracks_branches():
    albums_resp = {"items": [{"id": "a1", "name": "Alb", "images": []}], "total": 1}
    big_page = {"items": [{"id": "t1", "name": "T", "artists": [{"id": "ar1", "name": "A"}]}] * 50, "total": 999}
    side = [albums_resp] + [big_page] * 10
    with patch.object(catalog, "_exec", AsyncMock(side_effect=side)):  # -- seam
        res = asyncio.run(catalog.get_artist_all_tracks(_plugin(), "ar1"))
    assert res["ok"] is True and len(res["tracks"]) == 500

    albums2 = {"items": [{"id": "a1", "name": "Alb"}, {"id": "a2", "name": "Alb2"}], "total": 2}
    with (
        patch.object(catalog, "_exec", AsyncMock(return_value=albums2)),  # -- seam
        patch.object(catalog.asyncio, "gather", AsyncMock(return_value=[None, SpotifyRateLimitError("rl")])),
    ):
        res2 = asyncio.run(catalog.get_artist_all_tracks(_plugin(), "ar1"))
    assert res2["ok"] is True and res2["rate_limited"] is True


# --- domains/library/discovery_mixes.py ---


def test_discovery_mixes_branches():
    dm = discovery_mixes
    cdp_mix = {"uri": "spotify:playlist:dw1", "id": "dw1", "name": "Discover Weekly", "owner_id": "spotify"}
    cached_blend = {"uri": "spotify:playlist:bl1", "id": "bl1", "name": "Blend", "owner_id": "u1", "subtitle": "blend"}
    cached_core_no_uri = {"id": "x1", "name": "Daily Mix 1", "owner_id": "spotify"}
    cdp_mix_tr = {**cdp_mix, "tracks": [{"uri": "spotify:track:1"}]}
    cache_data = {"mixes": [cached_blend, cached_core_no_uri], "blends": [], "dj": None}
    se1 = [{"ok": True, "items": [cdp_mix]}, SpotifyRateLimitError("rl")]
    with (
        patch.object(dm, "is_spotify_client_running", return_value=True),
        patch.object(dm, "_exec", AsyncMock(side_effect=se1)),  # -- seam
        patch.object(dm, "_load_profile_discovery_mixes_cache", AsyncMock(return_value=cache_data)),  # -- seam
        patch.object(dm, "_search_missing_core_mixes", AsyncMock(return_value=[])),  # -- seam
        patch.object(dm, "_save_profile_discovery_mixes_cache", AsyncMock()),  # -- seam
    ):
        res = asyncio.run(dm._fetch_made_for_you_section("tok", _plugin()))
    assert len(res["made_for_you"]) >= 1
    se2 = [{"ok": True, "items": [cdp_mix_tr]}, {"items": [], "total": 0}]
    with (
        patch.object(dm, "is_spotify_client_running", return_value=True),
        patch.object(dm, "_exec", AsyncMock(side_effect=se2)),  # -- seam
        patch.object(dm, "_load_profile_discovery_mixes_cache", AsyncMock(return_value={"mixes": []})),  # -- seam
        patch.object(dm, "_search_missing_core_mixes", AsyncMock(return_value=[])),  # -- seam
        patch.object(dm, "_save_profile_discovery_mixes_cache", AsyncMock()),  # -- seam
    ):
        res2 = asyncio.run(dm._fetch_made_for_you_section("tok", _plugin()))
    assert res2["fallback"] is False
    recent = {
        "items": [
            {"track": {"uri": "spotify:track:1", "name": "T1", "album": {"uri": "spotify:album:A", "name": "A"}}},
            {"track": {"uri": "spotify:track:2", "name": "T2", "album": {"uri": "spotify:album:A", "name": "A"}}},
        ]
    }
    with (
        patch.object(dm, "is_spotify_client_running", return_value=False),
        patch.object(dm, "_exec", AsyncMock(side_effect=[{"items": [], "total": 0}, recent])),  # -- seam
        patch.object(dm, "_load_profile_discovery_mixes_cache", AsyncMock(return_value={"mixes": [{}]})),  # -- seam
        patch.object(dm, "_partition_discovery_mixes", return_value=([], [], None)),  # -- seam
    ):
        res3 = asyncio.run(dm._fetch_made_for_you_section("tok", _plugin()))
    assert res3["fallback"] is True and len(res3["made_for_you"]) == 1


# --- domains/library/playlists_cleaner.py ---


def test_playlists_cleaner_branches():
    scan_pages = [
        {"snapshot_id": "s1", "items": [{"track": {"uri": "spotify:track:1", "id": "1", "name": "A"}}], "total": 2},
        {"items": [], "total": 2},
    ]
    with patch.object(playlists_cleaner, "_exec", AsyncMock(side_effect=scan_pages)):  # -- seam
        assert asyncio.run(playlists_cleaner.scan_playlist_issues(_plugin(), "pl1"))["ok"] is True

    items = [{"uri": "spotify:track:1", "position": 0}]
    with (
        patch.object(playlists_cleaner, "_resolve_storage", return_value=SimpleNamespace()),  # -- seam
        patch.object(playlists_cleaner, "_exec", AsyncMock(return_value={})),  # -- seam
    ):
        res = asyncio.run(playlists_cleaner.clean_playlist_tracks(_plugin(), "pl1", items, snapshot_id=""))
    assert res["ok"] is True and res["undo_id"] == ""

    snap = {
        "playlist_id": "pl1",
        "snapshot_id": "s1",
        "removed_items": [{"uri": "spotify:track:1", "position": 0}],
        "restored": False,
    }
    st = MagicMock()
    st.get_cleaner_snapshot.return_value = snap
    st.mark_cleaner_snapshot_restored.return_value = True
    with (
        patch.object(playlists_cleaner, "_resolve_storage", return_value=st),  # -- seam
        patch.object(playlists_cleaner, "_exec", AsyncMock(side_effect=[_http_err(404), {}])),  # -- seam
    ):
        assert asyncio.run(playlists_cleaner.undo_playlist_clean(_plugin(), "0000000000000001"))["ok"] is True

    res_sh = asyncio.run(playlists_cleaner.smart_shuffle_playlist(_plugin(), "", track_uris=None))
    assert res_sh["ok"] is False and "Missing" in res_sh["error"]


# --- domains/library/playlists_crud.py ---


def test_playlists_crud_branches():
    with (
        patch.object(playlists_crud, "_exec", AsyncMock(side_effect=[_http_err(403), _http_err(403)])),  # -- seam
        patch.object(playlists_crud.cdp_client, "is_spotify_client_running", return_value=False),
    ):
        assert asyncio.run(playlists_crud.add_track_to_playlist(_plugin(), "pl1", "spotify:track:1"))["ok"] is False

    with (
        patch.object(playlists_crud, "_exec", AsyncMock(side_effect=[_http_err(403), _http_err(403)])),  # -- seam
        patch.object(playlists_crud.cdp_client, "is_spotify_client_running", return_value=False),
    ):
        assert asyncio.run(playlists_crud.reorder_playlist_tracks(_plugin(), "pl1", 0, 1))["ok"] is False

    with (
        patch.object(playlists_crud, "_exec", AsyncMock(side_effect=[_http_err(403), _http_err(403)])),  # -- seam
        patch.object(playlists_crud.cdp_client, "is_spotify_client_running", return_value=False),
    ):
        assert (
            asyncio.run(playlists_crud.remove_track_from_playlist(_plugin(), "pl1", "spotify:track:1"))["ok"] is False
        )

    p_mix = _plugin(
        _process=None,
        _settings={"audio_backend": "spotify_client", "spotify_folder_tree": [{"playlists": [{"id": "other"}]}]},
    )
    with (
        patch.object(playlists_crud, "_exec", AsyncMock(return_value={"ok": True})),  # -- seam
        patch.object(playlists_crud, "_save_settings"),  # -- seam
    ):
        assert asyncio.run(playlists_crud.set_native_playlist_mix(p_mix, "pl1", True))["ok"] is True


# --- domains/playback/volume.py ---


def test_volume_branches():
    p_no_fader = _plugin(_volume_fader=None, _set_pa_volume_percent=AsyncMock(return_value=True))
    asyncio.run(volume.boost_pa_volume(p_no_fader))
    assert p_no_fader._pa_volume_boosted is True

    with patch.object(volume, "_exec", AsyncMock(return_value=False)):  # -- seam
        res = asyncio.run(volume.set_audio_sink("sink0", plugin=_plugin()))
    assert res["ok"] is False

    async def _run_fade():
        fader = volume.VolumeFader(_plugin())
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

    asyncio.run(_run_fade())

    fader_mock = SimpleNamespace(set_ducking=AsyncMock())
    p_vad = _plugin(_settings={"voice_ducking_enabled": True}, _is_playing=True)
    watcher = volume.VoiceActivityDetector(p_vad, fader_mock)  # type: ignore[arg-type]
    watcher._voice_active = True
    watcher.check_recording_streams = AsyncMock(return_value=True)
    assert asyncio.run(watcher._poll_step()) == 0.35
    fader_mock.set_ducking.assert_not_awaited()

    p_ov = _plugin(
        _settings={"auto_mute_on_overlay": False},
        _soundtrack_manager=SimpleNamespace(_active_game_app_id=None),
    )
    assert asyncio.run(volume.set_overlay_muted_rpc(p_ov, True))["reason"] == "disabled"


# --- domains/audio/engine.py ---


def test_engine_branches():
    txt = 'Sink Input #abc\n\tapplication.name = foo\nSink Input #42\n\tapplication.name = "spotify"\n'
    assert engine.resolve_spotify_sink_input_ids(txt) == ["42"]

    bad_target = {"webSocketDebuggerUrl": "ws://127.0.0.1:0/devtools/page/1"}
    with (
        patch.object(engine, "_cdp_get_page_target", return_value=bad_target),  # -- seam
        patch.object(engine, "_is_valid_cdp_port", return_value=False),  # -- seam
    ):
        assert engine._cdp_call("Runtime.evaluate", {"expression": "1+1"}) is None

    pong_frame = bytes([0x8A, 0x00])
    body = json.dumps({"id": 1, "result": {"ok": True}}).encode("utf-8")
    text_frame = bytes([0x81, len(body)]) + body
    fake_sock = MagicMock()
    fake_sock.recv.side_effect = [b"HTTP/1.1 101 Switching Protocols\r\n\r\n" + pong_frame + text_frame]
    ok_target = {"webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/page/1"}
    with (
        patch.object(engine, "_cdp_get_page_target", return_value=ok_target),  # -- seam
        patch.object(engine.socket, "create_connection", return_value=fake_sock),
    ):
        assert engine._cdp_call("Runtime.evaluate", {"expression": "1+1"}) == {"ok": True}


# --- domains/library/discovery_releases.py ---


def test_discovery_releases_branches():
    p = _plugin(_profiles_manager=SimpleNamespace(active_profile_id="prof1"))
    with (
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=True),
        patch.object(discovery_releases, "get_active_storage", return_value=None),
    ):
        res = asyncio.run(discovery_releases.get_new_drops(p))
    assert res["ok"] is True and res["status"]["rate_limited"] is True

    today_str = date.today().isoformat()
    old_rel = {"id": "old1", "release_date": "2020-01-01", "release_date_precision": "day"}
    new_rel = {"id": "new1", "release_date": today_str, "release_date_precision": "day"}
    page = {"artists": {"items": [{"id": "ar1", "name": "A1"}], "cursors": {}}}
    st = MagicMock()
    st.get_cached_artist_releases.return_value = {"ar1": {"releases": ["bad", old_rel, new_rel], "fetched_at": 1e12}}
    with (
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
        patch.object(discovery_releases, "get_active_storage", return_value=st),
        patch.object(discovery_releases, "_exec", AsyncMock(return_value=page)),  # -- seam
    ):
        res2 = asyncio.run(discovery_releases.get_new_drops(p))
    assert len(res2["releases"]) == 1 and res2["releases"][0]["id"] == "new1"


# --- domains/playback/polling.py ---


def test_polling_branches():
    p_dj = _plugin(_settings={"audio_backend": "spotify_client"}, _is_spotify_client_running=lambda: True)
    with patch.object(polling, "_exec", AsyncMock(return_value={"ok": True, "is_playing": None})):  # -- seam
        _, is_pl = asyncio.run(polling._read_cdp_interlude(p_dj, {"is_playing": None}, True, ("", "", "", False, "")))
    assert is_pl is True

    p = _plugin(
        _settings={"audio_backend": "librespot"},
        _poll_play_state="paused",
        _poll_track_id="t1",
        _poll_duration_ms=1000,
        _poll_position_ms=0,
        _playback_fsm=SimpleNamespace(apply_event=lambda **kw: SimpleNamespace(state="stopped")),
        _track_meta={},
        _storage=None,
        _get_poll_device_info=lambda d: (d.get("name"), True),
    )
    api_data = {
        "is_playing": False,
        "progress_ms": 0,
        "item": {"id": "t1", "name": "Song", "duration_ms": 1000, "artists": [{"name": "A"}], "album": {}},
        "device": {"name": "Deck", "id": "d1"},
    }
    with (
        patch.object(polling, "_apply_fsm_event", return_value=SimpleNamespace(state="stopped")),  # -- seam
        patch.object(polling, "get_active_storage", return_value=None),
        patch.object(polling.decky, "emit", AsyncMock()),
    ):
        asyncio.run(polling._apply_playback_state(p, api_data, "t1", 0, 1000, False, None))
    assert p._poll_play_state == "paused"

    p_loop = _plugin(
        _poll_wake_event=asyncio.Event(),
        _event_server=SimpleNamespace(get_poll_interval=lambda self: 0.01),
    )
    calls = {"n": 0}

    async def _poll_once():
        calls["n"] += 1
        if calls["n"] >= 2:
            raise asyncio.CancelledError

    p_loop._poll_playback = _poll_once
    fake_breaker = SimpleNamespace(remaining_cooldown_s=lambda: 0.0)
    with (
        patch.object(polling, "is_rate_limit_breaker_open", return_value=True),
        patch.object(polling, "get_breaker", return_value=fake_breaker),
    ):
        asyncio.run(polling._poll_api_loop(p_loop))
    assert calls["n"] == 2


# --- domains/audio/lifecycle.py ---


def test_lifecycle_branches():
    p = _plugin(
        _settings={"audio_backend": "spotify_client", "spotify_folder_tree": [{"id": "f1"}]},
        _spotify_client_process=SimpleNamespace(poll=lambda: 1, returncode=1),
        _process=None,
        _stable_start=0.0,
        _crash_timestamps=[1.0, 2.0, 3.0],
        _pa_volume_boosted=True,
        _refresh_audio_stream_info=AsyncMock(),
        _start_process=AsyncMock(side_effect=asyncio.CancelledError),
    )
    with (
        patch.object(lifecycle.decky, "emit", AsyncMock()),
        patch.object(lifecycle.time, "monotonic", return_value=99999.0),
        patch.object(lifecycle.asyncio, "sleep", AsyncMock(side_effect=asyncio.CancelledError)),
    ):
        asyncio.run(lifecycle._monitor_process(p))
    assert len(p._crash_timestamps) == 1

    p2 = _plugin(
        _settings={"audio_backend": "spotify_client", "spotify_folder_tree": [{"id": "f1"}]},
        _spotify_client_process=SimpleNamespace(poll=lambda: None, returncode=None),
        _process=None,
        _pa_volume_boosted=True,
        _refresh_audio_stream_info=AsyncMock(),
        _sync_native_spotify_folders=AsyncMock(),
    )
    with patch.object(lifecycle.asyncio, "sleep", AsyncMock(side_effect=asyncio.CancelledError)):
        asyncio.run(lifecycle._monitor_process(p2))
    p2._sync_native_spotify_folders.assert_not_awaited()


# --- domains/playback/controls.py ---


def test_controls_branches():
    p = _plugin(
        _mpris_bridge=None,
        _playback_fsm=None,
        _auto_transfer_and_play=AsyncMock(return_value={"ok": False}),
    )
    with patch.object(controls, "_exec", AsyncMock(return_value={})):  # -- seam
        res = asyncio.run(controls.control_playback(p, "next"))
    assert res["ok"] is True

    with (
        patch.object(controls, "_exec", AsyncMock(side_effect=_http_err(404))),  # -- seam
        patch.object(controls, "transfer_playback", AsyncMock(return_value={"ok": False})),
        patch.object(controls, "_try_cdp_play_fallback", AsyncMock(return_value={"ok": False})),  # -- seam
    ):
        assert asyncio.run(controls.play_tracks(p, uris=["spotify:track:1"]))["ok"] is False

    with (
        patch.object(controls, "_exec", AsyncMock(side_effect=_http_err(403))),  # -- seam
        patch.object(controls, "_try_cdp_play_fallback", AsyncMock(return_value={"ok": False})),  # -- seam
    ):
        assert asyncio.run(controls.play_tracks(p, uris=["spotify:track:1"]))["ok"] is False


# --- domains/playback/local_player.py ---


def test_local_player_branches():
    lp = local_player.LocalPlayerManager(_plugin())
    lp._ipc_socket_path = "/tmp/fake.sock"  # -- seam
    sock_a = MagicMock()
    sock_a.recv.side_effect = [b'{"hello": 1}\n', b"x" * (local_player._IPC_READ_LIMIT + 10)]
    with patch.object(local_player.socket, "socket", return_value=sock_a):
        res = lp._send_mpv_ipc(["get_property", "pause"], timeout=1.0)
    assert res is None

    lp.is_active = True
    lp.is_playing = False
    assert asyncio.run(lp.pause_if_active()) is False
    assert lp.active_source == "spotify"


# --- domains/library/offline.py ---


def test_offline_branches():
    bm = SimpleNamespace(
        travel_mode_enabled=False,
        travel_mode_manual=False,
        get_travel_mode_state=lambda: {
            "travel_mode_enabled": False,
            "travel_mode_manual": False,
            "travel_mode_auto_enabled": True,
        },
        set_travel_mode=None,
        set_manual_travel_mode=lambda _v: None,
    )
    p = _plugin(_bookmark_manager=bm)
    with (
        patch.object(offline, "_save_settings"),  # -- seam
        patch.object(offline.decky, "emit", AsyncMock()) as mock_emit,
    ):
        res = asyncio.run(offline.set_travel_mode(p, False))
    assert res["ok"] is True
    mock_emit.assert_not_awaited()

    st = MagicMock()
    st.list_outbox_mutations.return_value = [{"id": 1, "mutation_type": "unknown", "payload": "{}"}]
    st.get_outbox_summary.return_value = {"failed_count": 0, "failed_items": [], "pending_count": 0}
    with patch.object(offline, "get_active_storage", return_value=st):
        res2 = asyncio.run(offline.replay_offline_mutations(p))
    assert res2["ok"] is True


# --- domains/library/podcasts.py ---


def test_podcasts_branches():
    proc = SimpleNamespace(poll=lambda: None)
    p = _plugin(_settings={"audio_backend": "spotify_client"}, _spotify_client_process=proc)
    ep_data = {
        "items": [
            {"episode": None},
            {"episode": {"id": "e1", "name": "Ep1", "duration_ms": 0, "show": {"name": ""}}},
            {"episode": {"id": "e2", "name": "Ep2", "duration_ms": 5000, "show": {"name": "S"}}},
        ],
        "total": 3,
    }
    backfill = {"episodes": [{"id": "e1", "duration_ms": 999, "show": {"name": "Show1"}}]}
    with patch.object(podcasts, "_exec", AsyncMock(side_effect=[ep_data, {"ok": False}, backfill])):  # -- seam
        res = asyncio.run(podcasts.get_saved_episodes(p))
    assert res["ok"] is True and res["episodes"][0]["duration_ms"] == 999


# --- domains/playback/fsm.py ---


def test_fsm_branches():
    f = fsm.PlaybackStateMachine()
    f._active_intent = {"action": "play", "target_state": "playing", "expires_at": 1e12}
    f._authoritative_source = lambda: "librespot_event"  # type: ignore[method-assign]
    f.apply_event(source="librespot_event", state="paused")
    assert f._active_intent is not None

    f._active_intent = None
    f._state = "error"
    f._device_scope = "local"
    f._last_source = "librespot_event"
    f._last_source_at = 1e12
    snap = f.apply_event(source="poll", state="playing")
    assert snap.state == "playing"


# --- domains/playback/radio.py ---


def test_radio_branches():
    st = SimpleNamespace(
        norm_type="playlist",
        clean_id="pl1",
        safe_id="pl1",
        album_track_ids=[],
        album_track_uris=[],
        resolved_artist_id="ar1",
        resolved_artist_name="",
        cached_art_info=None,
        seed_artist_uris=[],
    )
    assert asyncio.run(radio._tier2_recommendations(st)) == []

    with patch.object(radio, "_api_get", AsyncMock(side_effect=[RuntimeError("boom"), None])):  # -- seam
        asyncio.run(radio._tier3_top_tracks(st))
    assert st.cached_art_info is None


# --- domains/audio/device.py ---


def test_device_branches():
    watcher = device.SuspendResumeMonitor()
    watcher._running = True
    def _rl():
        if not calls:
            watcher._running = False
            return b""
        val = calls.pop(0)
        if not val:
            watcher._running = False
        return val

    calls = [b"PrepareForSleep\n", b""]
    fake_proc = SimpleNamespace(
        stdout=SimpleNamespace(readline=AsyncMock(side_effect=_rl)),
        returncode=None,
        terminate=MagicMock(),
        wait=AsyncMock(return_value=0),
    )

    async def _run():
        with (
            patch.object(device.os.path, "isfile", return_value=True),
            patch.object(device.os, "access", return_value=True),
            patch.object(device.asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc)),
            patch.object(device.asyncio, "sleep", AsyncMock(side_effect=asyncio.CancelledError)),
        ):
            await watcher._monitor_loop()

    asyncio.run(_run())
    assert fake_proc.stdout.readline.await_count == 2


def test_discovery_branches():
    with (
        patch.object(discovery.cdp_client, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", AsyncMock(side_effect=[{"ok": False}, {"tracks": {"items": []}}])),  # -- seam
    ):
        assert asyncio.run(discovery.search_spotify(_plugin(), "hello"))["ok"] is True

def test_playlists_branches():
    with (
        patch.object(playlists, "is_spotify_client_running", return_value=True),
        patch.object(playlists, "_exec", AsyncMock(side_effect=[{"items": [], "total": 0}, {"ok": False}])),  # -- seam
        patch.object(playlists, "_get_cached_mix_tracks", return_value=[]),  # -- seam
    ):
        assert asyncio.run(playlists.get_playlist_tracks(_plugin(), "pl1"))["ok"] is True

def test_queue_branches():
    p = _plugin(_poll_position_ms=0, _poll_play_state="playing", _track_meta={"uri": "spotify:track:1"})
    player_data = {"item": {"uri": "spotify:track:1"}, "is_playing": True, "progress_ms": 0}
    with patch.object(queue, "_exec", AsyncMock(side_effect=[player_data, {}])):  # -- seam
        assert asyncio.run(queue._mutate_queue_via_uri_slice(p, "tok", []))["ok"] is True
