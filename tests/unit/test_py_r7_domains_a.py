"""Unit tests targeting remaining reachable lines and branches in py_modules/domains/."""

from __future__ import annotations

import asyncio
import email.message
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.domains.library import (
    discovery,
    discovery_mixes,
    discovery_releases,
    playlists,
)
from py_modules.domains.playback import controls
from py_modules.integrations.spotify.client import SpotifyRateLimitError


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
async def test_discovery_mixes_exec_non_mapped_fn_and_sort_key():
    sentinel = lambda x: x + 1  # noqa: E731
    assert discovery_mixes._parent_attr("_nonexistent_attr", 42) == 42
    with patch.object(discovery, "_exec", side_effect=_direct_exec):  # -- mock internal seam
        assert await discovery_mixes._exec(sentinel, 5) == 6

    # Daily mix without numeric digit -> rank (3, 99, name)
    key = discovery_mixes._mix_sort_key({"name": "Daily Mix Special"})
    assert key == (3, 99, "daily mix special")


@pytest.mark.asyncio
async def test_discovery_mixes_search_missing_core_skips_non_core():
    res = {
        "playlists": {
            "items": [
                {
                    "id": "abc",
                    "uri": "spotify:playlist:abc",
                    "name": "Regular User Playlist",
                    "owner": {"id": "spotify"},
                    "description": "not a core mix",
                }
            ]
        }
    }
    with (
        patch.object(discovery_mixes, "_exec", new=AsyncMock(return_value=res)),  # -- mock internal seam
        patch.object(discovery_mixes, "_classify_discovery_kind", return_value="other"),  # -- mock internal seam
    ):
        found = await discovery_mixes._search_missing_core_mixes("tok", [])
    assert found == []


@pytest.mark.asyncio
async def test_discovery_mixes_fetch_made_for_you_cdp_paths_and_fallback():
    plugin = _make_plugin()
    cdp_items = [
        {
            "id": "37i9dQZF1DWYmmr74INQlb",
            "uri": "spotify:playlist:37i9dQZF1DWYmmr74INQlb",
            "name": "Discover Weekly",
            "owner": {"id": "spotify"},
            "subtitle": "<b>Made for you</b>",
            "description": "<i>Desc</i>",
        },
        "not-a-dict",
    ]
    cached_mix = {
        "id": "37i9dQZF1DWYmmr74INQlb",
        "uri": "spotify:playlist:37i9dQZF1DWYmmr74INQlb",
        "name": "Discover Weekly",
        "owner_id": "spotify",
        "tracks": [{"uri": "spotify:track:1", "name": "T1"}],
        "uris": ["spotify:track:1"],
    }
    cached_non_core = {
        "id": "noncore",
        "uri": "spotify:playlist:noncore",
        "name": "Random",
        "owner_id": "user1",
    }

    async def fake_exec(fn, *args, **kwargs):
        if fn is discovery_mixes.cdp_fetch_discovery_mixes:
            return {"ok": True, "items": cdp_items}
        if fn is discovery_mixes._spotify_api_request:
            raise SpotifyRateLimitError("429")
        if fn is discovery_mixes.cdp_get_playlist_tracks:
            return {"ok": True, "tracks": [{"uri": "spotify:track:2"}], "total": 1}
        return None

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(
            discovery_mixes,
            "_load_profile_discovery_mixes_cache",
            new=AsyncMock(return_value={"mixes": ["bad", cached_non_core, cached_mix], "blends": [], "dj": None}),
        ),
        patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- seam
        patch.object(discovery_mixes, "_save_profile_discovery_mixes_cache", new=AsyncMock()),  # -- mock internal seam
    ):
        out = await discovery_mixes._fetch_made_for_you_section("tok", plugin)
    assert out["fallback"] is False
    assert out["made_for_you"][0]["uris"] == ["spotify:track:1"]


@pytest.mark.asyncio
async def test_discovery_mixes_fetch_made_for_you_fallback_playlist_meta_and_album_branches():
    plugin = _make_plugin()
    recent = {
        "items": [
            {"track": None},
            {
                "track": {
                    "id": "t1",
                    "name": "Track 1",
                    "album": {"id": "alb1", "uri": "spotify:album:alb1", "name": "Alb 1", "images": []},
                    "artists": [{"name": "Art 1"}],
                },
                "context": {"uri": "spotify:playlist:pl1"},
            },
            {
                "track": {
                    "id": "t2",
                    "name": "Track 2",
                    "album": {"id": "alb2", "uri": "spotify:album:alb2", "name": "Alb 2", "images": []},
                    "artists": [{"name": "Art 2"}],
                },
                "context": {"uri": "spotify:artist:art2"},
            },
        ]
    }

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/playlists":
            return {"items": [], "total": 0}
        if path == "me/player/recently-played":
            return recent
        if path == "playlists/pl1":
            return {"id": "pl1", "name": "My Playlist", "images": [], "owner": {"id": "u1"}, "tracks": {"total": 5}}
        return None

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=False),
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(
            discovery_mixes,
            "_load_profile_discovery_mixes_cache",
            new=AsyncMock(return_value={"mixes": [], "blends": [], "dj": None}),
        ),
        patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- seam
        patch.object(discovery_mixes, "is_rate_limit_breaker_open", return_value=False),
    ):
        out = await discovery_mixes._fetch_made_for_you_section("tok", plugin)
    assert out["fallback"] is True
    assert len(out["made_for_you"]) == 2
    assert out["made_for_you"][0]["name"] == "My Playlist"
    assert out["made_for_you"][1]["uri"] == "spotify:album:alb2"


@pytest.mark.asyncio
async def test_discovery_mixes_fetch_made_for_you_fallback_playlist_meta_failure_uses_album():
    plugin = _make_plugin()
    recent = {
        "items": [
            {
                "track": {
                    "id": "t1",
                    "name": "Track 1",
                    "album": {"id": "alb1", "uri": "spotify:album:alb1", "name": "Fallback Alb", "images": []},
                    "artists": [{"name": "Art 1"}],
                },
                "context": {"uri": "spotify:playlist:pl_fail"},
            }
        ]
    }

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/playlists":
            return {"items": [], "total": 0}
        if path == "me/player/recently-played":
            return recent
        if path == "playlists/pl_fail":
            raise RuntimeError("boom")
        return None

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=False),
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(
            discovery_mixes,
            "_load_profile_discovery_mixes_cache",
            new=AsyncMock(return_value={"mixes": [], "blends": [], "dj": None}),
        ),
        patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- seam
        patch.object(discovery_mixes, "is_rate_limit_breaker_open", return_value=False),
    ):
        out = await discovery_mixes._fetch_made_for_you_section("tok", plugin)
    assert out["fallback"] is True
    assert out["made_for_you"][0]["uri"] == "spotify:album:alb1"


@pytest.mark.asyncio
async def test_discovery_mixes_fetch_made_for_you_rate_limit_on_me_playlists_and_empty_cached_mix():
    plugin = _make_plugin()
    cdp_items = [
        {
            "id": "37i9dQZF1DWYmmr74INQlb",
            "uri": "spotify:playlist:37i9dQZF1DWYmmr74INQlb",
            "name": "Discover Weekly",
            "owner": {"id": "spotify"},
            "tracks": [{"uri": "spotify:track:9"}],
        }
    ]

    async def fake_exec(fn, *args, **kwargs):
        if getattr(fn, "__name__", "") == "cdp_fetch_discovery_mixes":
            return {"ok": True, "items": cdp_items}
        if getattr(fn, "__name__", "") == "_spotify_api_request":
            raise RuntimeError("network")
        return None

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(
            discovery_mixes,
            "_load_profile_discovery_mixes_cache",
            new=AsyncMock(return_value={"mixes": [{"uri": ""}], "blends": [], "dj": None}),
        ),
        patch.object(discovery_mixes, "_search_missing_core_mixes", new=AsyncMock(return_value=[])),  # -- seam
        patch.object(discovery_mixes, "_save_profile_discovery_mixes_cache", new=AsyncMock()),  # -- mock internal seam
    ):
        out = await discovery_mixes._fetch_made_for_you_section("tok", plugin)
    assert out["fallback"] is False
    assert len(out["made_for_you"]) == 1


# ---------------------------------------------------------------------------
# playback/controls.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_controls_pause_stats_flush_error_and_seek_mpris():
    stats = SimpleNamespace(flush=MagicMock(side_effect=RuntimeError("flush err")))
    mpris = SimpleNamespace(notify_seeked=AsyncMock(), sync_from_plugin=AsyncMock())
    plugin = _make_plugin(_stats_tracker=stats, _mpris_bridge=mpris, _last_event={"position_ms": 0})
    with (
        patch.object(controls, "_exec", new=AsyncMock(return_value=None)),  # -- mock internal seam
        patch.object(controls, "get_playback_fsm", return_value=None),
    ):
        res_pause = await controls.control_playback(plugin, "pause")
        res_seek = await controls.seek_playback(plugin, 5000)
    assert res_pause == {"ok": True}
    assert res_seek == {"ok": True, "position_ms": 5000}
    mpris.notify_seeked.assert_awaited_once_with(5000)


@pytest.mark.asyncio
async def test_controls_toggle_like_updates_track_meta_and_cdp_fallback():
    plugin = _make_plugin(
        _poll_track_id="tid1",
        _track_meta={"id": "tid1", "is_liked": False},
        _settings={"audio_backend": "spotify_client"},
        _spotify_client_process=SimpleNamespace(poll=lambda: None),
    )
    with (
        patch.object(controls, "_exec", new=AsyncMock(return_value=None)),  # -- mock internal seam
        patch.object(controls.decky, "emit", new=AsyncMock()) as emit_mock,
    ):
        res = await controls.toggle_like_track(plugin, "tid1", True)
    assert res == {"ok": True, "track_id": "tid1", "is_liked": True}
    emit_mock.assert_awaited_once()

    async def cdp_exec(fn, *args, **kwargs):
        if fn is controls._spotify_api_request:
            raise _http_err(403)
        return {"ok": True}

    plugin._track_meta = None
    with (
        patch.object(controls, "_exec", side_effect=cdp_exec),  # -- mock internal seam
        patch.object(controls.decky, "emit", new=AsyncMock()),
    ):
        res_cdp = await controls.toggle_like_track(plugin, "tid1", False)
    assert res_cdp == {"ok": True, "track_id": "tid1", "is_liked": False}


@pytest.mark.asyncio
async def test_controls_play_tracks_fallback_and_transfer_branches():
    plugin = _make_plugin(_auto_transfer_and_play=AsyncMock(return_value={"ok": False, "error": "no device"}))
    with (
        patch.object(controls, "_exec", side_effect=_http_err(404)),  # -- mock internal seam
        patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),  # -- mock internal seam
        patch("py_modules.domains.library.playlists.get_playlist_tracks", new=AsyncMock(return_value={"tracks": []})),
        patch.object(controls, "get_devices", new=AsyncMock(return_value={"devices": []})),
        patch.object(controls, "_try_cdp_play_fallback", new=AsyncMock(return_value={"ok": False})),  # -- seam
    ):
        res = await controls.play_tracks(plugin, context_uri="spotify:playlist:abc123")
    assert res["ok"] is False

    # 403 with CDP fallback returning ok=False
    with (
        patch.object(controls, "_exec", side_effect=_http_err(403)),  # -- mock internal seam
        patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),  # -- mock internal seam
        patch("py_modules.domains.library.playlists.get_playlist_tracks", new=AsyncMock(return_value={"tracks": []})),
        patch.object(controls, "_try_cdp_play_fallback", new=AsyncMock(return_value={"ok": False})),  # -- seam
    ):
        res403 = await controls.play_tracks(plugin, context_uri="spotify:album:xyz")
    assert res403["ok"] is False


# ---------------------------------------------------------------------------
# discovery_releases.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_discovery_releases_exec_non_mapped_and_new_releases():
    with patch.object(discovery, "_exec", side_effect=_direct_exec):  # -- mock internal seam
        assert await discovery_releases._exec(lambda x: x * 2, 3) == 6

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/following":
            return {"artists": {"items": [{"id": "a1"}, {"id": "a1"}, {"id": None}]}}
        if path == "me/top/artists":
            return {"items": [{"id": "a1"}, {"id": "a2"}]}
        if path == "artists/a1/albums":
            return {"items": [{"id": "alb1"}, {"id": "alb1", "name": "dup"}, {"id": None}]}
        if path == "artists/a2/albums":
            return {"items": []}
        return None

    with (
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
    ):
        res = await discovery_releases._impl__fetch_new_releases_section("tok")
    assert isinstance(res, list)


@pytest.mark.asyncio
async def test_discovery_releases_browse_categories_and_playlists_branches():
    plugin = _make_plugin()
    with (
        patch.object(discovery, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", new=AsyncMock(return_value={"not": "a list"})),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=True),
    ):
        cats = await discovery_releases.get_search_browse_categories(plugin)
    assert cats["rate_limited"] is True

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=False),
        patch.object(discovery, "_exec", new=AsyncMock(return_value={"categories": {"items": ["bad"]}})),  # -- seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
    ):
        cats2 = await discovery_releases.get_search_browse_categories(plugin)
    assert cats2["categories"] == []
    assert cats2["retryable"] is True

    with (
        patch.object(discovery, "is_spotify_client_running", return_value=True),
        patch.object(discovery, "_exec", new=AsyncMock(return_value={"not": "a list"})),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=True),
    ):
        pls = await discovery_releases.get_browse_category_playlists(plugin, "pop", "Pop")
    assert pls["rate_limited"] is True

    # Empty token branch
    plugin_no_tok = _make_plugin(_ensure_token=AsyncMock(return_value=""))
    with (
        patch.object(discovery, "is_spotify_client_running", return_value=False),
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
    ):
        pls_no_tok = await discovery_releases.get_browse_category_playlists(plugin_no_tok, "pop", "Pop")
    assert pls_no_tok == {"ok": True, "category_id": "pop", "category_name": "Pop", "playlists": []}


@pytest.mark.asyncio
async def test_discovery_releases_new_drops_following_and_dedupe_branches(monkeypatch):
    monkeypatch.setattr(discovery_releases, "_NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN", 2)
    plugin = _make_plugin(get_active_profile_id=lambda: "default")
    store = SimpleNamespace(
        get_active_profile_id=lambda: "default",
        get_cached_artist_releases=MagicMock(return_value={"a1": {"releases": "bad-not-list"}}),
        save_artist_releases=MagicMock(),
    )
    pages = [
        {"artists": {"items": ["not-dict", {"id": "a1", "name": "A1"}], "cursors": {"after": ""}}},
    ]

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/following":
            return pages[0]
        if path == "artists/a1/albums":
            return {
                "items": [
                    "not-dict",
                    {"id": "rel1", "name": "R1", "release_date": "2026-12-20", "release_date_precision": "day"},
                    {"id": "rel1", "name": "Dup", "release_date": "2026-12-20", "release_date_precision": "day"},
                ]
            }
        return {}

    with (
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
        patch.object(discovery_releases, "get_active_storage", return_value=store),
        patch.object(discovery_releases, "_NEW_DROPS_STATUS", {}),  # -- mock internal seam
    ):
        res = await discovery_releases.get_new_drops(plugin, window_days=30)
    assert res["ok"] is True


@pytest.mark.asyncio
async def test_discovery_releases_new_drops_breaker_mid_fetch(monkeypatch):
    monkeypatch.setattr(discovery_releases, "_NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN", 5)
    plugin = _make_plugin(get_active_profile_id=lambda: "default")
    # Keep local plugin stub minimal for breaker-open mid-fetch test.
    calls = {"n": 0}

    def breaker_open():
        calls["n"] += 1
        return calls["n"] >= 2

    async def fake_exec(fn, path=None, *args, **kwargs):
        if path == "me/following":
            return {"artists": {"items": [{"id": "a1", "name": "A1"}], "cursors": {}}}
        return {"items": []}

    with (
        patch.object(discovery, "_exec", side_effect=fake_exec),  # -- mock internal seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", side_effect=breaker_open),
        patch.object(discovery_releases, "get_active_storage", return_value=None),
        patch.object(discovery_releases, "_NEW_DROPS_STATUS", {}),  # -- mock internal seam
    ):
        res = await discovery_releases.get_new_drops(plugin)
    assert res["status"]["rate_limited"] is True


# ---------------------------------------------------------------------------
# library/playlists.py
# ---------------------------------------------------------------------------


def test_playlists_refresh_cached_mix_tracks_and_get_non_dict():
    cache_data = {
        "version": 2,
        "profiles": {
            "default": {
                "mixes": [
                    {
                        "id": "mix1",
                        "uri": "spotify:playlist:mix1",
                        "name": "Old Name",
                        "subtitle": "Old Sub",
                    }
                ]
            }
        },
    }
    saved: list[dict] = []
    with (
        patch.object(playlists, "load_discovery_mixes_cache", return_value=cache_data),
        patch.object(playlists, "save_discovery_mixes_cache", side_effect=saved.append),
        patch.object(playlists, "_resolve_discovery_profile_key", return_value="default"),  # -- mock internal seam
    ):
        playlists._refresh_cached_mix_tracks(
            "mix1",
            [{"uri": "spotify:track:1", "name": "T1"}],
            total=0,
            playlist_name="",
            playlist_description="",
        )
    assert len(saved) == 1

    with (
        patch.object(playlists, "load_discovery_mixes_cache", return_value={"version": 2, "profiles": {}}),
        patch.object(playlists, "_read_profile_mixes", return_value=["not-a-dict"]),  # -- mock internal seam
        patch.object(playlists, "_resolve_discovery_profile_key", return_value="default"),  # -- mock internal seam
    ):
        assert playlists._get_cached_mix_tracks("mix1") == []
