"""Unit tests targeting remaining reachable lines and branches in py_modules/domains/."""

from __future__ import annotations

import asyncio
import email.message
import json
import socket
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.domains.audio import lifecycle as audio_lifecycle
from py_modules.domains.library import (
    catalog,
    offline,
    playlists,
    playlists_crud,
)
from py_modules.domains.playback import (
    local_player,
    polling,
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
async def test_playlists_get_playlist_tracks_cdp_and_cached_meta_branches():
    plugin = _make_plugin()
    cdp_resp = {
        "ok": True,
        "tracks": [{"id": "t1", "uri": "spotify:track:1", "name": "T1"}],
        "total": 1,
        "playlist_name": "CDP Name",
        "playlist_description": "<b>CDP Desc</b>",
    }

    async def fake_exec_empty(fn, path=None, *args, **kwargs):
        if fn is playlists._cdp_get_playlist_tracks:
            return cdp_resp
        return {"name": "API Name", "description": "API Desc", "owner": {"id": "u1"}, "items": [], "total": 0}

    with (
        patch.object(playlists, "_exec", side_effect=fake_exec_empty),  # -- mock internal seam
        patch.object(playlists, "is_spotify_client_running", return_value=True),
        patch.object(playlists, "_refresh_cached_mix_tracks"),  # -- mock internal seam
    ):
        res = await playlists.get_playlist_tracks(plugin, "pl1", offset=0)
    assert res["ok"] is True
    assert res["playlist_name"] == "API Name"

    # Cached fallback with empty tracks from API
    with (
        patch.object(playlists, "_exec", new=AsyncMock(return_value={"items": "not-list-or-dict"})),  # -- seam
        patch.object(playlists, "is_spotify_client_running", return_value=False),
        # -- mock internal seam
        patch.object(
            playlists, "_get_cached_mix_tracks", return_value=[{"id": "c1", "uri": "spotify:track:c1"}]  # -- seam
        ),
        patch.object(playlists, "_get_cached_mix_meta", return_value=("Cached Name", "<i>Cached Desc</i>")),  # -- seam
    ):
        res_cached = await playlists.get_playlist_tracks(plugin, "pl2", offset=0)
    assert res_cached["cached"] is True
    assert res_cached["playlist_name"] == "Cached Name"
    assert res_cached["playlist_description"] == "Cached Desc"

    # HTTP 404 -> CDP fallback with playlist_name and playlist_description
    async def fake_exec_404(fn, path=None, *args, **kwargs):
        if fn is playlists._cdp_get_playlist_tracks:
            return cdp_resp
        raise _http_err(404)

    with (
        patch.object(playlists, "_exec", side_effect=fake_exec_404),  # -- mock internal seam
        patch.object(playlists, "is_spotify_client_running", return_value=True),
        patch.object(playlists, "_refresh_cached_mix_tracks"),  # -- mock internal seam
    ):
        res_404_cdp = await playlists.get_playlist_tracks(plugin, "pl3", offset=0)
    assert res_404_cdp["playlist_name"] == "CDP Name"
    assert res_404_cdp["playlist_description"] == "CDP Desc"

    # HTTP 404 -> no CDP -> cached fallback with empty metadata
    with (
        patch.object(playlists, "_exec", side_effect=_http_err(404)),  # -- mock internal seam
        patch.object(playlists, "is_spotify_client_running", return_value=False),
        # -- mock internal seam
        patch.object(
            playlists, "_get_cached_mix_tracks", return_value=[{"id": "c2", "uri": "spotify:track:c2"}]  # -- seam
        ),
        patch.object(playlists, "_get_cached_mix_meta", return_value=("", "")),  # -- mock internal seam
    ):
        res_404_cached = await playlists.get_playlist_tracks(plugin, "pl4", offset=0)
    assert res_404_cached["cached"] is True
    assert "playlist_name" not in res_404_cached


# ---------------------------------------------------------------------------
# playback/local_player.py
# ---------------------------------------------------------------------------


def test_local_player_get_helper_and_allowed_roots_and_ipc(tmp_path):
    ctx = SimpleNamespace(get_service=lambda name: None)
    plugin_with_ctx = SimpleNamespace(_ctx=ctx)
    assert local_player.get_local_player(plugin_with_ctx) is None

    plugin_with_dirs = SimpleNamespace(_settings={"local_music_dirs": [123, "/invalid/outside/root"]})
    mgr = local_player.LocalPlayerManager(plugin_with_dirs, runtime_dir=str(tmp_path))
    roots = mgr._allowed_roots()
    assert isinstance(roots, list)

    # _remove_ipc_socket when path is outside runtime_dir
    mgr._ipc_socket_path = "/etc/passwd"
    mgr._ipc_dir = "/etc"
    mgr._remove_ipc_socket()
    assert mgr._ipc_socket_path is None
    assert mgr._ipc_dir is None

    # _send_mpv_ipc ignores non-dict JSON and unrelated request_id
    sock_path = str(tmp_path / "mpv_test.sock")
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(sock_path)
    server.listen(1)

    def _serve():
        conn, _ = server.accept()
        raw = conn.recv(4096)
        req = json.loads(raw.decode("utf-8").strip())
        rid = req["request_id"]
        conn.sendall(b'["not-dict"]\n{"event":"idle","request_id":999}\n')
        conn.sendall((json.dumps({"data": 12.5, "error": "success", "request_id": rid}) + "\n").encode("utf-8"))
        conn.close()
        server.close()

    import threading

    t = threading.Thread(target=_serve, daemon=True)
    t.start()
    mgr._ipc_socket_path = sock_path
    resp = mgr._send_mpv_ipc(["get_property", "time-pos"], timeout=1.0)
    t.join(timeout=1.0)
    assert resp is not None and resp["data"] == 12.5


@pytest.mark.asyncio
async def test_local_player_resume_pause_seek_and_previous(tmp_path):
    mgr = local_player.LocalPlayerManager(
        _make_plugin(_repeat_state="off", _mpris_bridge=SimpleNamespace(notify_seeked=AsyncMock())),
        runtime_dir=str(tmp_path),
    )
    mgr.is_active = True
    mgr.is_playing = True
    mgr.can_seek = True
    mgr.duration_ms = 60000
    mgr.current_track = {"name": "Song", "duration_ms": 60000}
    mgr._proc = SimpleNamespace(pid=99999, poll=lambda: None)
    mgr.decoder = "ffplay"

    with patch("os.kill"):
        res_resume = await mgr.resume()
    assert res_resume["ok"] is True

    mgr.is_playing = False
    assert await mgr.pause_if_active() is False
    assert mgr.active_source == "spotify"

    mgr.is_active = True
    mgr.is_playing = False
    with patch.object(mgr, "_send_mpv_ipc", return_value=None):  # -- mock internal seam
        seek_res = await mgr.seek(10000)
    assert seek_res == {"ok": True, "position_ms": 10000, "can_seek": True}

    mgr.queue_paths = [str(tmp_path / "a.mp3"), str(tmp_path / "b.mp3")]
    mgr.queue_index = 0
    with (
        patch.object(mgr, "get_position_ms", return_value=0),
        patch.object(mgr, "play_file", new=AsyncMock(return_value={"ok": True})),
    ):
        prev_res = await mgr.previous_track()
    assert prev_res == {"ok": True}


# ---------------------------------------------------------------------------
# library/playlists_crud.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_playlists_crud_helpers_and_branches():
    assert playlists_crud._validate_playlist_id("spotify:playlist:abc123") == "abc123"
    plugin = _make_plugin()
    with patch.object(playlists, "_get_current_user_id", new=AsyncMock(return_value="user123")):  # -- seam
        assert await playlists_crud._get_current_user_id(plugin, "tok") == "user123"

    # add_track_to_playlist fallback to CDP on 404 after /tracks fails
    async def fake_add_exec(fn, path=None, *args, **kwargs):
        if fn is playlists_crud.cdp_library.cdp_add_to_playlist:
            return {"ok": True}
        raise _http_err(404)

    with (
        patch.object(playlists_crud, "_exec", side_effect=fake_add_exec),  # -- mock internal seam
        patch.object(playlists_crud.cdp_client, "is_spotify_client_running", return_value=True),
    ):
        res_add = await playlists_crud.add_track_to_playlist(plugin, "pl1", "spotify:track:t1")
    assert res_add["source"] == "cdp"

    # sync_native_spotify_folders when cached equals proxied
    plugin._settings = {"spotify_folder_tree": [{"id": "f1", "name": "F", "playlists": []}]}
    with (
        patch.object(
            playlists_crud,
            "_exec",
            new=AsyncMock(return_value=[{"id": "f1", "name": "F", "playlists": []}]),
        ),
        patch.object(playlists_crud, "_save_settings") as save_mock,  # -- mock internal seam
    ):
        await playlists_crud.sync_native_spotify_folders(plugin)
    save_mock.assert_not_called()

    # manage_playlist_folder remove_playlist with non-matching folder
    plugin._settings = {"playlist_folders": [{"id": "f1", "name": "F1", "playlist_ids": ["p1"]}]}
    with patch.object(playlists_crud, "_save_settings"):  # -- mock internal seam
        res_rm = await playlists_crud.manage_playlist_folder(
            plugin,
            "remove_playlist",
            folder_id="f2",
            playlist_id="p1",
        )
    assert res_rm["ok"] is True

    # set_native_playlist_mix play_now=False on librespot backend
    plugin._settings = {"audio_backend": "librespot"}
    res_mix = await playlists_crud.set_native_playlist_mix(plugin, "pl1", enabled=True, play_now=False)
    assert res_mix["ok"] is False

    # reorder_track_in_playlist & remove_track_from_playlist CDP error paths
    async def fake_cdp_fail(fn, *args, **kwargs):
        if fn in (
            playlists_crud.cdp_library.cdp_reorder_playlist_track,
            playlists_crud.cdp_library.cdp_remove_from_playlist,
        ):
            return {"ok": False, "error": "cdp-err"}
        raise _http_err(404)

    with (
        patch.object(playlists_crud, "_exec", side_effect=fake_cdp_fail),  # -- mock internal seam
        patch.object(playlists_crud.cdp_client, "is_spotify_client_running", return_value=True),
    ):
        res_reord = await playlists_crud.reorder_playlist_tracks(plugin, "pl1", 0, 1, uid="u1", target_uid="u2")
        res_rem = await playlists_crud.remove_track_from_playlist(plugin, "pl1", "spotify:track:1", uid="u1")
    assert res_reord == {"ok": False, "error": "cdp-err"}
    assert res_rem == {"ok": False, "error": "cdp-err"}


# ---------------------------------------------------------------------------
# audio/lifecycle.py
# ---------------------------------------------------------------------------


def test_lifecycle_private_dir_and_librespot_cmd(tmp_path):
    target_dir = tmp_path / "private_dir"
    sock = str(target_dir / "onevent.sock")
    with (
        patch("os.geteuid", return_value=1000),
        patch.object(audio_lifecycle, "ONEVENT_SOCK_FILE", sock),
    ):
        audio_lifecycle._prepare_onevent_socket_dir(sock)
    assert target_dir.is_dir()

    # Existing socket file branch
    sock_path = Path(sock)
    sock_path.write_text("", encoding="utf-8")
    with patch("os.geteuid", return_value=1000):
        audio_lifecycle._prepare_onevent_socket_dir(sock)

    cache_dir = tmp_path / "cache"
    with patch("os.geteuid", return_value=1000):
        audio_lifecycle._prepare_librespot_cache_dir(str(cache_dir))
    assert cache_dir.is_dir()

    # _write_spotify_client_prefs with existing non-dir Users entry
    cfg_dir = tmp_path / "cfg"
    users_dir = cfg_dir / "Users"
    users_dir.mkdir(parents=True)
    (users_dir / "not_a_dir.txt").write_text("x", encoding="utf-8")
    plugin = _make_plugin(_settings={"audio_quality": "320"})
    with (
        patch.object(audio_lifecycle, "SPOTIFY_CLIENT_CONFIG_DIR", str(cfg_dir)),
        patch("os.geteuid", return_value=1000),
    ):
        audio_lifecycle._write_spotify_client_prefs(plugin)
    assert (cfg_dir / "prefs").is_file()


@pytest.mark.asyncio
async def test_lifecycle_watchdog_spotify_client_crash_and_sync():
    proc = SimpleNamespace(returncode=1, poll=lambda: 1)
    plugin = _make_plugin(
        _settings={"audio_backend": "spotify_client", "spotify_folder_tree": [{"id": "f1"}]},
        _spotify_client_process=proc,
        _running=True,
        _crash_timestamps=[1e12, 1e12, 1e12, 1e12, 1e12],
        _stable_start=0.0,
        _refresh_audio_stream_info=AsyncMock(),
    )
    plugin._restart_attempts = 0
    with (
        patch.object(audio_lifecycle.decky, "emit", new=AsyncMock()),
        patch.object(audio_lifecycle.asyncio, "sleep", new=AsyncMock(side_effect=asyncio.CancelledError)),
    ):
        await audio_lifecycle._monitor_process(plugin)
    assert plugin._spotify_client_process is None


# ---------------------------------------------------------------------------
# playback/polling.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_polling_branches():
    plugin = _make_plugin(_breaker_pause_logged=True)
    with patch.object(polling, "is_rate_limit_breaker_open", return_value=True):
        assert await polling._pause_for_rate_limit(plugin) is True

    # _fetch_me_player exception with no _bookmark_manager
    with patch.object(polling, "_exec", new=AsyncMock(side_effect=RuntimeError("net"))):  # -- mock internal seam
        ok, data = await polling._fetch_me_player(plugin, "tok")
    assert ok is False and data is None

    # _handle_no_active_playback with _poll_play_state set and no _stats_tracker / _mpris_bridge
    plugin._poll_play_state = "playing"
    with patch.object(polling.decky, "emit", new=AsyncMock()):
        await polling._handle_no_active_playback(plugin)
    assert plugin._poll_play_state is None

    # _sync_playback_speed: spoken -> preferred invalid -> 1.0, and spotify_client reset
    plugin._last_media_is_spoken = True
    plugin._playback_speed = 1.5
    plugin._settings = {"audio_backend": "librespot"}
    with patch.object(polling.decky, "emit", new=AsyncMock()):
        await polling._sync_playback_speed(plugin, is_spoken=False)
    assert plugin._playback_speed == 1.0

    plugin._last_media_is_spoken = False
    plugin._playback_speed = 1.0
    plugin._settings = {"audio_backend": "librespot", "preferred_podcast_speed": 1.25}
    with patch.object(polling.decky, "emit", new=AsyncMock()):
        await polling._sync_playback_speed(plugin, is_spoken=True)
    assert plugin._playback_speed == 1.25

    # _apply_playback_state paused with no storage and no stats_tracker
    plugin._poll_play_state = "playing"
    with (
        patch.object(polling, "get_playback_fsm", return_value=None),
        patch.object(polling, "get_active_storage", return_value=None),
        patch.object(polling.decky, "emit", new=AsyncMock()),
    ):
        await polling._apply_playback_state(plugin, {}, "t1", 0, 1000, False, None)
    assert plugin._poll_play_state == "paused"

    # _record_stats_tick with no _soundtrack_manager
    stats = SimpleNamespace(record_tick=MagicMock())
    plugin._stats_tracker = stats
    with patch.object(polling, "_exec", side_effect=_direct_exec):  # -- mock internal seam
        await polling._record_stats_tick(plugin, True, "t1")
    stats.record_tick.assert_called_once()

    # _sync_device_bookmark_volume with same device id
    plugin._active_device = {"id": "d1", "name": "Deck", "type": "Computer", "is_active": True}
    with patch.object(polling.decky, "emit", new=AsyncMock()) as emit_mock:
        await polling._sync_device_bookmark_volume(
            plugin,
            {"device": {"id": "d1", "name": "Deck", "type": "Computer"}},
            {"uri": "spotify:track:1"},
            "t1",
            True,
        )
    emit_mock.assert_not_awaited()


# ---------------------------------------------------------------------------
# library/catalog.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_catalog_branches():
    plugin = _make_plugin()
    # get_liked_tracks with 403 and not spotify_client
    with patch.object(catalog, "_exec", side_effect=_http_err(403)):  # -- mock internal seam
        res_403 = await catalog.get_liked_tracks(plugin)
    assert res_403["ok"] is False

    # get_album_tracks where album metadata fetch raises BaseException
    async def fake_album_exec(fn, path=None, *args, **kwargs):
        if path == "albums/alb1":
            raise RuntimeError("no meta")
        return {"items": [{"id": "t1", "name": "T1", "artists": [{"name": "A1"}]}], "total": 1}

    with patch.object(catalog, "_exec", side_effect=fake_album_exec):  # -- mock internal seam
        alb_res = await catalog.get_album_tracks(plugin, "alb1")
    assert alb_res["ok"] is True

    # get_followed_artists with non-dict item skipped
    with patch.object(
        catalog,
        "_exec",
        new=AsyncMock(return_value={"artists": {"items": ["bad", {"id": "a1", "name": "A1"}], "cursors": {}}}),
    ):
        fol_res = await catalog.get_followed_artists(plugin)
    assert len(fol_res["artists"]) == 1

    # get_artist_top_tracks 403 where artist_info has empty name
    async def fake_top_exec(fn, path=None, *args, **kwargs):
        if path.endswith("/top-tracks"):
            raise _http_err(403)
        return {"name": ""}

    with patch.object(catalog, "_exec", side_effect=fake_top_exec):  # -- mock internal seam
        top_res = await catalog.get_artist_top_tracks(plugin, "art1")
    assert top_res["ok"] is True and top_res["tracks"] == []

    # get_artist_all_tracks with non-dict track item and valid album
    async def fake_all_exec(fn, path=None, *args, **kwargs):
        if path.endswith("/albums"):
            return {"items": [{"id": "alb1", "name": "Alb", "images": []}], "total": 1}
        return {"items": ["not-dict", {"id": "t1", "name": "T1", "artists": [{"name": "A"}]}], "total": 2}

    with patch.object(catalog, "_exec", side_effect=fake_all_exec):  # -- mock internal seam
        all_res = await catalog.get_artist_all_tracks(plugin, "art1")
    assert all_res["ok"] is True and len(all_res["tracks"]) == 1


# ---------------------------------------------------------------------------
# library/offline.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_offline_branches():
    plugin = _make_plugin(
        _settings={"travel_mode_enabled": False, "travel_mode_auto_enabled": True},
        _create_bookmark_manager=MagicMock(),
    )
    with (
        patch.object(offline, "is_feature_enabled", return_value=True),
        patch.object(offline, "_exec", new=AsyncMock(return_value={"ok": True})),  # -- mock internal seam
    ):
        res = await offline.toggle_offline_download(plugin, "spotify:playlist:1", download=False)
    assert res["ok"] is True

    # get_offline_status with low disk space and no downloading entries
    with (
        patch.object(offline, "is_feature_enabled", return_value=True),
        patch.object(
            offline,
            "_exec",
            side_effect=[
                {"ok": True, "items": {"k1": {"offline_state": "downloaded"}}},
                {"allowed": False, "free_gb": 0.5, "min_free_gb": 2.0},
            ],
        ),
    ):
        st = await offline.get_offline_status(plugin)
    assert st["low_disk_space"] is True

    # set_travel_mode where prev_state == new_state (no emit)
    with (
        patch.object(offline, "_save_settings"),  # -- mock internal seam
        patch.object(offline.decky, "emit", new=AsyncMock()) as emit_mock,
    ):
        tm = await offline.set_travel_mode(plugin, enabled=False, auto_enabled=True)
    assert tm["ok"] is True
    emit_mock.assert_not_awaited()

    # notify_outbox_ready_if_pending with pending_count == 0
    store = SimpleNamespace(
        compact_outbox_mutations=MagicMock(),
        get_outbox_summary=MagicMock(return_value={"pending_count": 0, "failed_count": 0}),
    )
    assert await offline.notify_outbox_ready_if_pending(store) == 0


# ---------------------------------------------------------------------------
# playback/queue.py
# ---------------------------------------------------------------------------
