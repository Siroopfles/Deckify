"""Round 3 coverage gap tests for py_modules/domains/*."""

from __future__ import annotations

import asyncio
import io
import tempfile
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from py_modules.domains.library import discovery_mixes as dmix
from py_modules.domains.library import discovery_releases as drel
from py_modules.domains.library import playlists as pls
from py_modules.domains.library import playlists_crud as plsc
from py_modules.domains.playback import controls as ctrl
from py_modules.domains.playback import local_player as lp
from py_modules.domains.playback import queue as pq
from py_modules.domains.playback import volume as vol
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_err(code: int) -> urllib.error.HTTPError:
    return urllib.error.HTTPError("https://api.spotify.com/v1/x", code, "err", {}, io.BytesIO(b"{}"))


# ---------------------------------------------------------------------------
# py_modules/domains/playback/local_player.py
# ---------------------------------------------------------------------------


def test_find_decoder_binary_returns_executable(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    exe = tmp_path / "mpv"
    exe.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
    exe.chmod(0o755)
    monkeypatch.setattr(lp, "_DECODER_BIN_DIRS", (str(tmp_path),))
    assert lp._decoder_binary("mpv") == str(exe)


def test_resolve_allowed_audio_file_symlink_non_audio_rejected(tmp_path: Path) -> None:
    target = tmp_path / "secret.txt"
    target.write_text("hi", encoding="utf-8")
    link = tmp_path / "song.mp3"
    link.symlink_to(target)
    assert lp.validate_local_audio_path(str(link), [str(tmp_path)]) is None


def test_local_player_ipc_dir_escape_and_terminate_error(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    mgr = lp.LocalPlayerManager(plugin=SimpleNamespace(_settings={}), runtime_dir=str(tmp_path))
    monkeypatch.setattr(tempfile, "mkdtemp", lambda **_kw: "/outside/dir")
    with pytest.raises(ValueError, match="outside runtime_dir"):
        mgr._make_ipc_dir()

    class _BadProc:
        pid = 99999

        def poll(self):
            return None

        def terminate(self):
            raise RuntimeError("cannot term")

    mgr._proc = _BadProc()
    mgr._terminate_proc()
    assert mgr.get_active_pid() is None


def test_local_player_metadata_prefix_and_get_active_pid_exited(tmp_path: Path) -> None:
    mgr = lp.LocalPlayerManager(plugin=SimpleNamespace(_settings={}), runtime_dir=str(tmp_path))
    f = tmp_path / "track.mp3"
    f.write_bytes(b"mp3")
    mgr._metadata_lookup[str(f)] = {"track_id": "raw-1", "title": "Song"}
    meta = mgr._build_track_meta(str(f))
    assert meta["track_id"] == "local:raw-1"

    class _DoneProc:
        pid = 123

        def poll(self):
            return 0

    mgr._proc = _DoneProc()
    assert mgr.get_active_pid() is None


@pytest.mark.asyncio
async def test_local_player_play_queue_branches_and_pause_other_decoder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    mgr = lp.LocalPlayerManager(plugin=SimpleNamespace(_settings={}), runtime_dir=str(tmp_path))
    mgr._max_metadata_lookup = 1
    f1 = tmp_path / "a.mp3"
    f2 = tmp_path / "b.mp3"
    f1.write_bytes(b"1")
    f2.write_bytes(b"2")
    mgr._metadata_lookup[str(f1)] = {"title": "A"}
    mgr._allowed_roots = lambda: [str(tmp_path)]
    monkeypatch.setattr(lp, "_decoder_binary", lambda _d, _w=None: "/bin/true")
    monkeypatch.setattr(mgr, "_pause_spotify_if_playing", AsyncMock())
    monkeypatch.setattr(mgr, "_sync_plugin_and_fsm", AsyncMock())
    monkeypatch.setattr(lp.subprocess, "Popen", lambda *_a, **_kw: SimpleNamespace(pid=1, poll=lambda: None))

    # file in queue_paths at non-matching queue_index
    await mgr.play_file(str(f2), queue_paths=[str(f1), str(f2)], track_meta={"title": "B"})
    assert mgr.queue_index == 1
    assert len(mgr._metadata_lookup) == 1

    # file not in queue_paths inserts at front
    f3 = tmp_path / "c.mp3"
    f3.write_bytes(b"3")
    await mgr.play_file(str(f3), queue_paths=[str(f1)])
    assert mgr.queue_paths[0] == str(f3)
    assert mgr.queue_index == 0

    # queue_paths=None matching current queue_index
    await mgr.play_file(str(f3))
    assert mgr.queue_index == 0

    # queue_paths=None found elsewhere in queue_paths
    mgr.queue_paths = [str(f1), str(f2)]
    mgr.queue_index = 0
    await mgr.play_file(str(f2))
    assert mgr.queue_index == 1

    # pause with unknown decoder falls back to _terminate_proc
    terminated = {"n": 0}
    mgr.decoder = "other"
    mgr.is_playing = True
    monkeypatch.setattr(mgr, "_terminate_proc", lambda: terminated.__setitem__("n", terminated["n"] + 1))
    await mgr.pause()
    assert terminated["n"] == 1
    assert mgr.is_playing is False


# ---------------------------------------------------------------------------
# py_modules/domains/library/discovery_mixes.py
# ---------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def _reset_discovery_cache():
    dmix._clear_discovery_cache()
    yield
    dmix._clear_discovery_cache()


@pytest.mark.asyncio
async def test_fetch_made_for_you_cdp_merge_and_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(_settings={})
    monkeypatch.setattr(dmix, "is_spotify_client_running", lambda _p: True)

    async def _exec_fail(fn, *args, **_kw):
        if fn is dmix.cdp_fetch_discovery_mixes:
            raise RuntimeError("cdp down")
        if fn is dmix._spotify_api_request:
            return {"items": [{"id": "non_core", "name": "Random", "owner": {"id": "spotify"}}]}
        return None

    monkeypatch.setattr(dmix, "_exec", _exec_fail)
    monkeypatch.setattr(dmix, "_load_profile_discovery_mixes_cache", AsyncMock(return_value={}))
    monkeypatch.setattr(dmix, "_classify_discovery_kind", lambda *_a: "other")
    res = await dmix._fetch_made_for_you_section(plugin, "tok")
    assert isinstance(res, dict)

    # Merge cached tracks into fresh mix + eager prefetch error
    cached = {
        "mixes": [
            {"id": "bad"},  # missing uri -> skipped
            {
                "id": "m1",
                "uri": "spotify:playlist:m1",
                "name": "Daily Mix 1",
                "owner_id": "spotify",
                "tracks": [{"uri": "spotify:track:1"}],
            },
        ],
        "blends": [],
        "dj": None,
    }
    monkeypatch.setattr(dmix, "_load_profile_discovery_mixes_cache", AsyncMock(return_value=cached))
    monkeypatch.setattr(dmix, "_classify_discovery_kind", lambda *_a: "core")

    async def _exec_merge(fn, *args, **_kw):
        if fn is dmix.cdp_fetch_discovery_mixes:
            return {
                "ok": True,
                "items": [
                    {"id": "m1", "uri": "spotify:playlist:m1", "name": "Daily Mix 1", "owner_id": "spotify"},
                    {"id": "m2", "name": "No URI", "owner_id": "spotify"},
                ],
            }
        if fn is dmix.cdp_get_playlist_tracks:
            raise RuntimeError("prefetch fail")
        return {"items": []}

    monkeypatch.setattr(dmix, "_exec", _exec_merge)
    res2 = await dmix._fetch_made_for_you_section(plugin, "tok")
    assert isinstance(res2, dict)
    assert any(m.get("id") == "m1" for m in (res2.get("made_for_you") or []))


@pytest.mark.asyncio
async def test_fetch_made_for_you_fallback_album_and_breaker(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(_settings={})
    monkeypatch.setattr(dmix, "is_spotify_client_running", lambda _p: False)
    monkeypatch.setattr(dmix, "_load_profile_discovery_mixes_cache", AsyncMock(return_value={}))
    monkeypatch.setattr(dmix, "is_rate_limit_breaker_open", lambda: False)

    async def _exec_fb(fn, endpoint, *_a, **_kw):
        if endpoint == "me/playlists":
            return {"items": []}
        if endpoint == "me/player/recently-played":
            return {
                "items": [
                    {
                        "context": {"uri": "spotify:playlist:p1"},
                        "track": {"album": {"uri": "spotify:album:a1", "artists": [{"name": "A"}], "images": []}},
                    },
                    {
                        "context": None,
                        "track": {
                            "album": {
                                "uri": "spotify:album:a2",
                                "name": "Alb2",
                                "artists": [{"name": "B"}],
                                "images": [],
                            }
                        },
                    },
                ]
            }
        if str(endpoint).startswith("playlists/"):
            raise SpotifyRateLimitError("rl", retry_after=1.0)
        return {}

    monkeypatch.setattr(dmix, "_exec", _exec_fb)
    res = await dmix._fetch_made_for_you_section(plugin, "tok")
    assert res["fallback"] is True
    assert isinstance(res["made_for_you"], list)


# ---------------------------------------------------------------------------
# py_modules/domains/playback/controls.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_play_tracks_retry_after_transfer_cached_mix(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(
        _settings={},
        _ensure_token=AsyncMock(return_value="tok"),
        _auto_transfer_and_play=AsyncMock(return_value={"ok": True, "device_id": "d1"}),
    )
    monkeypatch.setattr(ctrl, "transfer_playback", AsyncMock(return_value={"ok": True, "device_id": "d1"}))
    monkeypatch.setattr(ctrl, "_try_cdp_play_fallback", AsyncMock(return_value=None))
    monkeypatch.setattr(ctrl, "_invalidate_optimistic_queue", lambda _p: None)
    # Trigger cached-mix fallback ONLY on the retry-after-transfer branch (lines 728-748)
    resolve_calls = {"n": 0}

    def _resolve_on_second(*_a):
        resolve_calls["n"] += 1
        return [] if resolve_calls["n"] == 1 else ["spotify:track:1"]

    monkeypatch.setattr(ctrl, "_resolve_cached_mix_uris", _resolve_on_second)
    monkeypatch.setattr(asyncio, "sleep", AsyncMock())

    # 1. Cached mix retry succeeds
    calls = {"n": 0}

    async def _exec_ok(*_a, **_kw):
        calls["n"] += 1
        if calls["n"] in (1, 2):
            raise _http_err(404)
        return None

    monkeypatch.setattr(ctrl, "_exec", _exec_ok)
    res = await ctrl.play_tracks(plugin, context_uri="spotify:playlist:mix1")
    assert res == {"ok": True}

    # 2. Cached mix retry raises generic Exception
    resolve_calls["n"] = 0
    calls["n"] = 0

    async def _exec_boom(*_a, **_kw):
        calls["n"] += 1
        if calls["n"] in (1, 2):
            raise _http_err(404)
        raise RuntimeError("retry boom")

    monkeypatch.setattr(ctrl, "_exec", _exec_boom)
    res2 = await ctrl.play_tracks(plugin, context_uri="spotify:playlist:mix1")
    assert res2 == {"ok": False, "error": "retry boom"}


# ---------------------------------------------------------------------------
# py_modules/domains/library/playlists_crud.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_playlists_crud_delegates_and_error_paths(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(plsc, "_parent_attr", lambda _name, _default: (lambda *a, **_kw: "ok"))
    assert plsc.cdp_set_playlist_mix("p", True) == "ok"
    assert plsc._fetch_spotify_cdp_folder_tree(9222) == "ok"
    assert plsc.is_spotify_client_running(None) == "ok"

    # remove_playlist_track offline dedupe key includes pos/uid
    monkeypatch.setattr(plsc, "is_offline_or_travel_mode", lambda _p: True)
    monkeypatch.setattr(plsc, "get_active_storage", lambda: object())
    enqueued: list[tuple] = []
    monkeypatch.setattr(plsc, "enqueue_offline_mutation", lambda *a, **kw: enqueued.append((a, kw)))
    res = await plsc.remove_track_from_playlist(
        SimpleNamespace(), "p1", "spotify:track:1", position=3, uid="u1"
    )
    assert res["ok"] is True
    assert "pos:3:uid:u1" in enqueued[0][0][1]

    # _cleanup_deleted_playlist_refs cleans both playlists and spotify_folder_tree
    settings = {
        "pinned_playlists": [],
        "playlist_folders": [{"id": "f1", "playlist_ids": ["p1"], "playlists": [{"id": "p1"}]}],
        "spotify_folder_tree": [{"id": "t1", "playlist_ids": ["p1"], "playlists": [{"id": "p1"}]}],
    }
    monkeypatch.setattr(plsc, "_save_settings", lambda _s: None)
    plsc._cleanup_deleted_playlist_refs(SimpleNamespace(_settings=settings), "p1")
    assert settings["playlist_folders"][0]["playlists"] == []
    assert settings["spotify_folder_tree"][0]["playlists"] == []


@pytest.mark.asyncio
async def test_create_playlist_cdp_fallback_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"), _settings={})
    monkeypatch.setattr(plsc, "_get_current_user_id", AsyncMock(return_value="u1"))
    monkeypatch.setattr(plsc.cdp_client, "is_spotify_client_running", lambda _p: True)

    async def _exec_fail(fn, *args, **_kw):
        if fn is plsc.cdp_library.cdp_create_playlist:
            return {"ok": False, "error": "cdp failed"}
        raise _http_err(403)

    monkeypatch.setattr(plsc, "_exec", _exec_fail)
    res = await plsc.create_playlist(plugin, "My List")
    assert res == {"ok": False, "error": "cdp failed"}


# ---------------------------------------------------------------------------
# py_modules/domains/library/discovery_releases.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_discovery_releases_breaker_and_malformed_cached_entries(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(drel, "is_rate_limit_breaker_open", lambda: True)
    monkeypatch.setattr(
        drel,
        "_exec",
        AsyncMock(return_value={"artists": {"items": [{"id": "a1"}]}}),
    )
    with pytest.raises(SpotifyRateLimitError):
        await drel._impl__fetch_new_releases_section("tok")

    calls = {"n": 0}

    def _breaker_toggle() -> bool:
        calls["n"] += 1
        return calls["n"] >= 3

    monkeypatch.setattr(drel, "is_rate_limit_breaker_open", _breaker_toggle)
    plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"), _settings={})

    async def _exec_artists(_fn, endpoint, *_a, **_kw):
        if endpoint == "me/following":
            return {"artists": {"items": [{"id": "a1", "name": "Artist 1"}]}}
        return {"items": []}

    monkeypatch.setattr(drel, "_exec", _exec_artists)
    monkeypatch.setattr(
        drel,
        "get_active_storage",
        lambda: SimpleNamespace(
            get_active_profile_id=lambda: "default",
            load_artist_releases=lambda: {
                "a2": {
                    "releases": [
                        "not-a-dict",
                        {"id": ""},
                        {"id": "dup", "release_date": "2026-12-20"},
                        {"id": "dup"},
                    ]
                }
            },
        ),
    )
    out = await drel.get_new_drops(plugin, window_days=30, force_refresh=True)
    assert out["ok"] is True


# ---------------------------------------------------------------------------
# py_modules/domains/playback/queue.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_queue_error_paths(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"), _settings={})

    # _mutate_queue_via_uri_slice rate limit on me/player and me/player/play
    monkeypatch.setattr(pq, "_exec", AsyncMock(side_effect=SpotifyRateLimitError("rl", retry_after=1.0)))
    r1 = await pq._mutate_queue_via_uri_slice(plugin, "tok", ["spotify:track:1"])
    assert r1["rate_limited"] is True

    calls = {"n": 0}

    async def _exec_play_rl(*_a, **_kw):
        calls["n"] += 1
        if calls["n"] == 1:
            return {"is_playing": True, "progress_ms": 0, "item": {"uri": "spotify:track:0"}}
        raise SpotifyRateLimitError("rl2", retry_after=1.0)

    monkeypatch.setattr(pq, "_exec", _exec_play_rl)
    r2 = await pq._mutate_queue_via_uri_slice(plugin, "tok", ["spotify:track:1"])
    assert r2["rate_limited"] is True

    # flush_pending_queue_override with no token
    plugin._pending_queue_override = {"uris": [], "cleared": True, "for_track_id": "t0"}
    plugin._ensure_token = AsyncMock(return_value=None)
    assert await pq.flush_pending_queue_override(plugin, "t0") == {"ok": False, "error": "Not authenticated"}

    # reorder/remove propagate failed get_queue
    plugin._ensure_token = AsyncMock(return_value="tok")
    monkeypatch.setattr(pq, "get_queue", AsyncMock(return_value={"ok": False, "error": "q fail"}))
    assert await pq.reorder_queue_track(plugin, 0, 1) == {"ok": False, "error": "q fail"}
    assert await pq.remove_queue_track(plugin, 0) == {"ok": False, "error": "q fail"}

    # clear_queue CDP exception falls back cleanly
    monkeypatch.setattr(pq.cdp_client, "is_spotify_client_running", lambda _p: True)
    monkeypatch.setattr(pq, "_exec", AsyncMock(side_effect=RuntimeError("cdp err")))
    monkeypatch.setattr(pq, "_mutate_queue_via_uri_slice", AsyncMock(return_value={"ok": True}))
    plugin._ensure_token = AsyncMock(return_value="tok")
    assert (await pq.clear_queue(plugin))["ok"] is True


# ---------------------------------------------------------------------------
# py_modules/domains/library/playlists.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_get_playlist_tracks_unknown_items_shape(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(
        _ensure_token=AsyncMock(return_value="tok"),
        _annotate_tracks_liked=AsyncMock(),
        _settings={},
    )
    monkeypatch.setattr(
        pls,
        "_exec",
        AsyncMock(return_value={"name": "Weird", "items": "not-list-or-dict"}),
    )
    res = await pls.get_playlist_tracks(plugin, "p1")
    assert res["ok"] is True
    assert res["tracks"] == []


# ---------------------------------------------------------------------------
# py_modules/domains/playback/volume.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_volume_fader_edges_and_spotify_client_pid(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(
        _settings={"cutscene_duck_pct": "invalid", "duck_fade_down_duration": 0.0, "duck_fade_up_duration": 0.0},
        _spotify_client_process=SimpleNamespace(pid=4321),
    )
    fader = vol.VolumeFader(plugin=plugin)
    monkeypatch.setattr(vol, "_exec", AsyncMock(return_value=SimpleNamespace(returncode=0, stdout="")))
    assert await fader.resolve_sink_input_id() is None

    fader._active_duck_reasons = {"cutscene"}
    assert 0.0 < fader._compute_target_sink_volume() <= 150.0

    # Equal target duration branch (479)
    fade_mock = AsyncMock()
    monkeypatch.setattr(fader, "fade_to", fade_mock)
    fader._current_vol = fader._compute_target_sink_volume()
    await fader.set_ducking(False, reason="cutscene")
    assert fade_mock.await_count >= 1
