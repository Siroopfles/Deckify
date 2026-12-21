"""Focused branch & line coverage tests for py_modules.domains.library.playlists_cleaner."""

from __future__ import annotations

import urllib.error
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.domains.library import playlists_cleaner as pc
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_err(code: int, msg: str = "err") -> urllib.error.HTTPError:
    return urllib.error.HTTPError("https://api.spotify.com", code, msg, {}, None)


class _FakePlugin:
    def __init__(self, token: str | None = "tok", storage=None) -> None:
        self._token = token
        self._storage = storage

    async def _ensure_token(self) -> str | None:
        return self._token


@pytest.mark.asyncio
async def test_scan_playlist_issues_validation_and_fallbacks(monkeypatch) -> None:
    plugin = _FakePlugin()
    assert (await pc.scan_playlist_issues(plugin, "bad id!"))["ok"] is False
    assert (await pc.scan_playlist_issues(_FakePlugin(token=None), "pl123"))["ok"] is False

    calls: list[str] = []

    async def fake_exec(fn, endpoint, *_args, **_kwargs):
        calls.append(endpoint)
        if endpoint == "playlists/pl123":
            raise RuntimeError("meta fail")
        if endpoint == "playlists/pl123/items":
            raise _http_err(404, "Not Found")
        if endpoint == "playlists/pl123/tracks":
            return {
                "snapshot_id": "snap-1",
                "items": {
                    "total": 4,
                    "items": [
                        "not-a-dict",
                        {"is_local": True, "track": None},
                        {
                            "track": {
                                "id": None,
                                "uri": "",
                                "name": "No Key",
                                "artists": [{"name": "A"}],
                                "duration_ms": 1000,
                                "is_playable": True,
                            }
                        },
                        {
                            "track": {
                                "id": "t1",
                                "uri": "spotify:track:t1",
                                "name": "Song!",
                                "artists": [{"name": "Artist"}],
                                "duration_ms": 180000,
                                "is_playable": True,
                            }
                        },
                    ],
                },
            }
        return {}

    monkeypatch.setattr(pc, "_exec", fake_exec)
    res = await pc.scan_playlist_issues(plugin, "pl123", fuzzy=True, keep_policy="invalid")
    assert res["ok"] is True
    assert res["snapshot_id"] == "snap-1"
    assert len(res["dead_tracks"]) == 2
    assert "playlists/pl123/tracks" in calls


@pytest.mark.asyncio
async def test_scan_playlist_issues_non_dict_and_error_paths(monkeypatch) -> None:
    plugin = _FakePlugin()

    async def non_dict_exec(_fn, endpoint, *_a, **_kw):
        if endpoint == "playlists/pl1":
            return {"snapshot_id": "s0"}
        return "not-a-dict"

    monkeypatch.setattr(pc, "_exec", non_dict_exec)
    res = await pc.scan_playlist_issues(plugin, "pl1")
    assert res["ok"] is True
    assert res["total_scanned"] == 0

    async def bad_items_exec(_fn, endpoint, *_a, **_kw):
        if endpoint == "playlists/pl1":
            return {}
        return {"items": "weird"}

    monkeypatch.setattr(pc, "_exec", bad_items_exec)
    assert (await pc.scan_playlist_issues(plugin, "pl1"))["total_scanned"] == 0

    # HTTP 500 error
    async def err_500(_fn, endpoint, *_a, **_kw):
        if endpoint == "playlists/pl1":
            return {}
        raise _http_err(500, "Server error")

    monkeypatch.setattr(pc, "_exec", err_500)
    assert (await pc.scan_playlist_issues(plugin, "pl1"))["ok"] is False

    # Rate limit
    async def err_rl(_fn, endpoint, *_a, **_kw):
        if endpoint == "playlists/pl1":
            return {}
        raise SpotifyRateLimitError("slow down", retry_after=3.0)

    monkeypatch.setattr(pc, "_exec", err_rl)
    res_rl = await pc.scan_playlist_issues(plugin, "pl1")
    assert res_rl["ok"] is False
    assert res_rl["rate_limited"] is True

    # Generic exception
    async def err_gen(_fn, endpoint, *_a, **_kw):
        if endpoint == "playlists/pl1":
            return {}
        raise RuntimeError("boom")

    monkeypatch.setattr(pc, "_exec", err_gen)
    assert (await pc.scan_playlist_issues(plugin, "pl1"))["error"] == "boom"


@pytest.mark.asyncio
async def test_scan_playlist_issues_fuzzy_newest_and_empty_names(monkeypatch) -> None:
    plugin = _FakePlugin()

    async def fake_exec(_fn, endpoint, *_a, **_kw):
        if endpoint == "playlists/pl2":
            return {"snapshot_id": "s2"}
        return {
            "total": 4,
            "items": [
                {
                    "item": {
                        "id": "a",
                        "uri": "spotify:track:a",
                        "name": "!!!",
                        "artists": [{"name": "Band"}],
                        "duration_ms": 100000,
                    }
                },
                {
                    "item": {
                        "id": "b",
                        "uri": "spotify:track:b",
                        "name": "Hello World",
                        "artists": [{"name": "Band"}],
                        "duration_ms": 120000,
                    }
                },
                {
                    "item": {
                        "id": "c",
                        "uri": "spotify:track:c",
                        "name": "hello-world",
                        "artists": [{"name": "Band"}],
                        "duration_ms": 121000,
                    }
                },
                {
                    "item": {
                        "id": "d",
                        "uri": "spotify:track:d",
                        "name": "Unique",
                        "artists": [{"name": "Solo"}],
                        "duration_ms": 90000,
                    }
                },
            ],
        }

    monkeypatch.setattr(pc, "_exec", fake_exec)
    res = await pc.scan_playlist_issues(plugin, "pl2", fuzzy=True, keep_policy="newest")
    assert res["ok"] is True
    assert len(res["duplicates"]) == 1
    assert res["duplicates"][0]["match_type"] == "fuzzy"
    assert res["duplicates"][0]["keep_position"] == 2
    assert res["duplicates"][0]["position"] == 1


@pytest.mark.asyncio
async def test_clean_playlist_tracks_edge_cases_and_partial_trim(monkeypatch) -> None:
    assert (await pc.clean_playlist_tracks(_FakePlugin(), "bad id!", []))["ok"] is False
    assert (await pc.clean_playlist_tracks(_FakePlugin(token=None), "pl1", []))["ok"] is False

    # Non-dict item ignored -> removed_count 0
    res_empty = await pc.clean_playlist_tracks(_FakePlugin(), "pl1", ["not-a-dict"])  # type: ignore[list-item]
    assert res_empty["ok"] is True
    assert res_empty["removed_count"] == 0

    # Snapshot save failure aborts before DELETE
    bad_store = MagicMock()
    bad_store.save_cleaner_snapshot.side_effect = RuntimeError("disk full")
    monkeypatch.setattr(pc, "get_active_storage", lambda: bad_store)
    res_snap = await pc.clean_playlist_tracks(
        _FakePlugin(storage=bad_store),
        "pl1",
        [{"uri": "spotify:track:1", "position": 0}],
    )
    assert res_snap["ok"] is False
    assert "snapshot" in res_snap["error"].lower()

    # Partial failure across 2 batches trims snapshot; also cover legacy fallback & errors
    store = MagicMock()
    store.save_cleaner_snapshot.return_value = "abcdef12"
    store.update_cleaner_snapshot_items.side_effect = RuntimeError("trim err")
    monkeypatch.setattr(pc, "get_active_storage", lambda: store)

    items = [{"uri": f"spotify:track:{i}", "position": i} for i in range(105)]
    batch_calls = [0]

    async def partial_exec(_fn, endpoint, *_a, **_kw):
        batch_calls[0] += 1
        if batch_calls[0] == 1:
            raise _http_err(404, "legacy")
        if batch_calls[0] == 2:
            return {"snapshot_id": "snap-mid"}
        raise SpotifyRateLimitError("429", retry_after=2.0)

    monkeypatch.setattr(pc, "_exec", partial_exec)
    res_rl = await pc.clean_playlist_tracks(
        _FakePlugin(storage=store), "pl1", items, snapshot_id="snap-init"
    )
    assert res_rl["ok"] is False
    assert res_rl["rate_limited"] is True
    assert res_rl["partial"] is True
    assert res_rl["removed_count"] == 100
    store.update_cleaner_snapshot_items.assert_called_once()

    # HTTP 500 error path
    async def http500_exec(*_a, **_kw):
        raise _http_err(500, "boom")

    monkeypatch.setattr(pc, "_exec", http500_exec)
    res_http = await pc.clean_playlist_tracks(_FakePlugin(storage=store), "pl1", items[:1])
    assert res_http["ok"] is False

    # Generic exception path
    async def gen_exec(*_a, **_kw):
        raise RuntimeError("unexpected")

    monkeypatch.setattr(pc, "_exec", gen_exec)
    res_gen = await pc.clean_playlist_tracks(_FakePlugin(storage=store), "pl1", items[:1])
    assert res_gen["ok"] is False
    assert res_gen["error"] == "unexpected"


@pytest.mark.asyncio
async def test_undo_playlist_clean_edge_cases(monkeypatch) -> None:
    monkeypatch.setattr(pc, "get_active_storage", lambda: None)
    assert (await pc.undo_playlist_clean(_FakePlugin(), "bad"))["ok"] is False
    assert (await pc.undo_playlist_clean(_FakePlugin(), "abcdef12"))["error"] == "Storage unavailable"

    store = MagicMock()
    monkeypatch.setattr(pc, "get_active_storage", lambda: store)

    store.get_cleaner_snapshot.return_value = None
    assert (await pc.undo_playlist_clean(_FakePlugin(), "abcdef12"))["error"] == "Undo snapshot not found"

    store.get_cleaner_snapshot.return_value = {"restored": True}
    assert (await pc.undo_playlist_clean(_FakePlugin(), "abcdef12"))["error"] == "Undo snapshot already restored"

    store.get_cleaner_snapshot.return_value = {"restored": False, "playlist_id": "pl1", "removed_items": []}
    assert (await pc.undo_playlist_clean(_FakePlugin(token=None), "abcdef12"))["error"] == "Not authenticated"
    res_empty = await pc.undo_playlist_clean(_FakePlugin(), "abcdef12")
    assert res_empty["ok"] is True
    assert res_empty["restored_count"] == 0

    # Partial restore trims snapshot (with trim error ignored) + legacy fallback + mark_restored False
    many_items = [{"uri": f"spotify:track:{i}", "position": i} for i in range(105)]
    store.get_cleaner_snapshot.return_value = {
        "restored": False,
        "playlist_id": "pl1",
        "removed_items": many_items,
    }
    store.update_cleaner_snapshot_items.side_effect = RuntimeError("trim fail")
    calls = [0]

    async def partial_post(_fn, _ep, *_a, **_kw):
        calls[0] += 1
        if calls[0] == 1:
            raise _http_err(403, "legacy")
        if calls[0] == 2:
            return {"snapshot_id": "s-after-1"}
        raise _http_err(500, "fail-2")

    monkeypatch.setattr(pc, "_exec", partial_post)
    res_p = await pc.undo_playlist_clean(_FakePlugin(), "abcdef12")
    assert res_p["ok"] is False
    assert res_p["restored_count"] == 100

    # Success POSTs but mark_cleaner_snapshot_restored returns False
    async def ok_post(*_a, **_kw):
        return {"snapshot_id": "s-final"}

    monkeypatch.setattr(pc, "_exec", ok_post)
    store.mark_cleaner_snapshot_restored.return_value = False
    res_race = await pc.undo_playlist_clean(_FakePlugin(), "abcdef12")
    assert res_race["ok"] is False
    assert "already restored" in res_race["error"].lower()

    # Rate limit and generic exception
    async def rl_post(*_a, **_kw):
        raise SpotifyRateLimitError("rl", retry_after=1.0)

    monkeypatch.setattr(pc, "_exec", rl_post)
    assert (await pc.undo_playlist_clean(_FakePlugin(), "abcdef12"))["rate_limited"] is True

    async def gen_post(*_a, **_kw):
        raise RuntimeError("boom")

    monkeypatch.setattr(pc, "_exec", gen_post)
    assert (await pc.undo_playlist_clean(_FakePlugin(), "abcdef12"))["error"] == "boom"


@pytest.mark.asyncio
async def test_smart_shuffle_playlist_edge_cases(monkeypatch) -> None:
    plugin = _FakePlugin()
    assert (await pc.smart_shuffle_playlist(plugin, ""))["ok"] is False

    monkeypatch.setattr(
        pc,
        "get_playlist_tracks",
        AsyncMock(return_value={"ok": False, "error": "load fail"}),
    )
    assert (await pc.smart_shuffle_playlist(plugin, "pl1"))["error"] == "load fail"

    res_empty = await pc.smart_shuffle_playlist(plugin, "pl1", track_uris=["spotify:local:::x.mp3"])
    assert res_empty["ok"] is True
    assert res_empty["total_count"] == 0

    monkeypatch.setattr(pc, "get_active_storage", lambda: None)
    assert (
        await pc.smart_shuffle_playlist(
            _FakePlugin(token=None), "pl1", track_uris=["spotify:track:1"], play=True
        )
    )["error"] == "Not authenticated"

    async def ok_play(*_a, **_kw):
        return {}

    monkeypatch.setattr(pc, "_exec", ok_play)
    res_play = await pc.smart_shuffle_playlist(plugin, "pl1", track_uris=["spotify:track:1"], play=True)
    assert res_play["ok"] is True

    async def http_play(*_a, **_kw):
        raise _http_err(404, "no device")

    monkeypatch.setattr(pc, "_exec", http_play)
    assert (
        await pc.smart_shuffle_playlist(plugin, "pl1", track_uris=["spotify:track:1"], play=True)
    )["ok"] is False

    async def rl_play(*_a, **_kw):
        raise SpotifyRateLimitError("429", retry_after=1.0)

    monkeypatch.setattr(pc, "_exec", rl_play)
    assert (
        await pc.smart_shuffle_playlist(plugin, "pl1", track_uris=["spotify:track:1"], play=True)
    )["rate_limited"] is True

    async def gen_play(*_a, **_kw):
        raise RuntimeError("play err")

    monkeypatch.setattr(pc, "_exec", gen_play)
    assert (
        await pc.smart_shuffle_playlist(plugin, "pl1", track_uris=["spotify:track:1"], play=True)
    )["error"] == "play err"
