"""Focused branch & line coverage tests for py_modules.domains.library.discovery_releases."""

from __future__ import annotations

import urllib.error
from datetime import date, timedelta
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.domains.library import discovery_releases as dr
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_err(code: int, msg: str = "err") -> urllib.error.HTTPError:
    return urllib.error.HTTPError("https://api.spotify.com", code, msg, {}, None)


class _FakePlugin:
    def __init__(self, token: str | None = "tok", storage=None, settings=None) -> None:
        self._token = token
        self._storage = storage
        self._settings = settings or {"audio_backend": "librespot"}

    async def _ensure_token(self) -> str | None:
        return self._token

    async def _annotate_tracks_liked(self, _token: str, _tracks: list[dict]) -> None:
        return None


@pytest.mark.asyncio
async def test_fetch_new_releases_section_rate_limit_and_fallbacks(monkeypatch) -> None:
    monkeypatch.setattr(dr, "is_rate_limit_breaker_open", lambda: False)

    # me/following raises SpotifyRateLimitError -> propagated
    async def rl_following(_fn, ep, *_a, **_kw):
        if ep == "me/following":
            raise SpotifyRateLimitError("429", retry_after=1.0)
        return {}

    monkeypatch.setattr(dr, "_exec", rl_following)
    with pytest.raises(SpotifyRateLimitError):
        await dr._impl__fetch_new_releases_section("tok")

    # me/following fails generically, me/top/artists raises SpotifyRateLimitError -> propagated
    async def rl_top(_fn, ep, *_a, **_kw):
        if ep == "me/following":
            raise RuntimeError("fol fail")
        if ep == "me/top/artists":
            raise SpotifyRateLimitError("429", retry_after=2.0)
        return {}

    monkeypatch.setattr(dr, "_exec", rl_top)
    with pytest.raises(SpotifyRateLimitError):
        await dr._impl__fetch_new_releases_section("tok")

    # artist albums hits rate limit on first artist -> breaks and falls back to browse/new-releases 403 -> search
    async def fallback_chain(_fn, ep, *_a, **_kw):
        if ep == "me/following":
            return {"artists": {"items": [{"id": "a1"}, {"id": "a2"}]}}
        if ep == "me/top/artists":
            return {"items": [{"id": "a3"}]}
        if ep == "artists/a1/albums":
            raise RuntimeError("alb err")
        if ep == "artists/a2/albums":
            raise SpotifyRateLimitError("429", retry_after=1.0)
        if ep == "browse/new-releases":
            raise _http_err(403, "forbidden")
        if ep == "search":
            return {"albums": {"items": [{"id": "alb1", "name": "New", "release_date": "2026-12-01"}]}}
        return {}

    monkeypatch.setattr(dr, "_exec", fallback_chain)
    res = await dr._impl__fetch_new_releases_section("tok")
    assert len(res) == 1
    assert res[0]["id"] == "alb1"

    # browse/new-releases HTTP 500 re-raised
    async def nr_500(_fn, ep, *_a, **_kw):
        if ep in ("me/following", "me/top/artists"):
            return {}
        if ep == "browse/new-releases":
            raise _http_err(500, "boom")
        return {}

    monkeypatch.setattr(dr, "_exec", nr_500)
    with pytest.raises(urllib.error.HTTPError):
        await dr._impl__fetch_new_releases_section("tok")

    # Breaker open before search fallback
    async def nr_empty(_fn, ep, *_a, **_kw):
        if ep == "browse/new-releases":
            return {"albums": {"items": []}}
        return {}

    monkeypatch.setattr(dr, "_exec", nr_empty)
    monkeypatch.setattr(dr, "is_rate_limit_breaker_open", lambda: True)
    with pytest.raises(SpotifyRateLimitError):
        await dr._impl__fetch_new_releases_section("tok")


@pytest.mark.asyncio
async def test_get_search_browse_categories_edge_cases(monkeypatch) -> None:
    plugin = _FakePlugin()
    monkeypatch.setattr(dr, "is_spotify_client_running", lambda _p: True)

    async def cdp_fail(_fn, *_a, **_kw):
        raise RuntimeError("cdp down")

    monkeypatch.setattr(dr, "_exec", cdp_fail)
    monkeypatch.setattr(dr, "is_rate_limit_breaker_open", lambda: True)
    res_rl = await dr.get_search_browse_categories(plugin)
    assert res_rl["ok"] is True
    assert res_rl["rate_limited"] is True
    assert res_rl["retryable"] is False

    # Web API fallback: non-dict item, missing id, valid item
    monkeypatch.setattr(dr, "is_rate_limit_breaker_open", lambda: False)
    monkeypatch.setattr(dr, "is_spotify_client_running", lambda _p: False)

    async def api_cats(_fn, _ep, *_a, **_kw):
        return {
            "categories": {
                "items": [
                    "bad",
                    {"id": "", "name": "Empty"},
                    {"id": "pop", "name": "<b>Pop</b>", "icons": [{"url": "https://img"}]},
                ]
            }
        }

    monkeypatch.setattr(dr, "_exec", api_cats)
    res = await dr.get_search_browse_categories(plugin)
    assert res["ok"] is True
    assert len(res["categories"]) == 1
    assert res["categories"][0]["name"] == "Pop"

    # Web API HTTP 403 -> retryable False
    async def api_403(*_a, **_kw):
        raise _http_err(403, "denied")

    monkeypatch.setattr(dr, "_exec", api_403)
    res_403 = await dr.get_search_browse_categories(plugin)
    assert res_403["retryable"] is False

    # Web API HTTP 500 -> empty retryable True
    async def api_500(*_a, **_kw):
        raise _http_err(500, "err")

    monkeypatch.setattr(dr, "_exec", api_500)
    res_500 = await dr.get_search_browse_categories(plugin)
    assert res_500["retryable"] is True

    # Web API generic error -> empty retryable True
    async def api_gen(*_a, **_kw):
        raise RuntimeError("boom")

    monkeypatch.setattr(dr, "_exec", api_gen)
    res_gen = await dr.get_search_browse_categories(plugin)
    assert res_gen["retryable"] is True


@pytest.mark.asyncio
async def test_get_browse_category_playlists_edge_cases(monkeypatch) -> None:
    plugin = _FakePlugin()
    assert (await dr.get_browse_category_playlists(plugin, "null"))["ok"] is False

    # CDP fails, breaker open
    monkeypatch.setattr(dr, "is_spotify_client_running", lambda _p: True)

    async def cdp_fail(*_a, **_kw):
        raise RuntimeError("cdp fail")

    monkeypatch.setattr(dr, "_exec", cdp_fail)
    monkeypatch.setattr(dr, "is_rate_limit_breaker_open", lambda: True)
    res_brk = await dr.get_browse_category_playlists(plugin, "rock", "Rock")
    assert res_brk["ok"] is True
    assert res_brk["rate_limited"] is True

    # Web API fallback populates playlists
    monkeypatch.setattr(dr, "is_spotify_client_running", lambda _p: False)
    monkeypatch.setattr(dr, "is_rate_limit_breaker_open", lambda: False)

    async def api_ok(*_a, **_kw):
        return {
            "playlists": {
                "items": [
                    "bad",
                    {"id": "", "name": "Missing"},
                    {
                        "id": "p1",
                        "name": "Rock Classics",
                        "description": "Best rock",
                        "images": [],
                        "tracks": {"total": 42},
                    },
                ]
            }
        }

    monkeypatch.setattr(dr, "_exec", api_ok)
    res_ok = await dr.get_browse_category_playlists(plugin, "rock", "<b>Rock</b>")
    assert res_ok["ok"] is True
    assert res_ok["category_name"] == "Rock"
    assert res_ok["playlists"][0]["track_count"] == 42

    # SpotifyRateLimitError
    async def api_rl(*_a, **_kw):
        raise SpotifyRateLimitError("429", retry_after=5.0)

    monkeypatch.setattr(dr, "_exec", api_rl)
    res_rl = await dr.get_browse_category_playlists(plugin, "rock", "Rock")
    assert res_rl["ok"] is False
    assert res_rl["rate_limited"] is True

    # HTTP 429
    async def api_429(*_a, **_kw):
        raise _http_err(429, "limit")

    monkeypatch.setattr(dr, "_exec", api_429)
    assert (await dr.get_browse_category_playlists(plugin, "rock"))["rate_limited"] is True

    # HTTP 403
    async def api_403(*_a, **_kw):
        raise _http_err(403, "denied")

    monkeypatch.setattr(dr, "_exec", api_403)
    assert (await dr.get_browse_category_playlists(plugin, "rock"))["retryable"] is False

    # HTTP 500 and generic error return ok=True with empty list
    async def api_500(*_a, **_kw):
        raise _http_err(500, "err")

    monkeypatch.setattr(dr, "_exec", api_500)
    assert (await dr.get_browse_category_playlists(plugin, "rock"))["playlists"] == []

    async def api_gen(*_a, **_kw):
        raise RuntimeError("boom")

    monkeypatch.setattr(dr, "_exec", api_gen)
    assert (await dr.get_browse_category_playlists(plugin, "rock"))["playlists"] == []


@pytest.mark.asyncio
async def test_get_new_drops_edge_cases_and_helpers(monkeypatch) -> None:
    assert dr._is_within_last_n_days("") is False
    assert dr._is_within_last_n_days("not-a-date", "day") is False
    assert dr._is_within_last_n_days("2026-12-01", "decade") is False

    monkeypatch.setattr(dr, "get_active_storage", lambda: None)
    unauth = await dr.get_new_drops(_FakePlugin(token=None))
    assert unauth["ok"] is False
    assert unauth["error"] == "Not authenticated"

    # Rate limit while fetching following page
    store = MagicMock()
    store.get_active_profile_id.return_value = "p1"
    store.get_cached_artist_releases.side_effect = RuntimeError("cache read err")
    store.upsert_artist_releases.side_effect = RuntimeError("cache write err")

    monkeypatch.setattr(dr, "is_rate_limit_breaker_open", lambda: True)
    res_brk = await dr.get_new_drops(_FakePlugin(storage=store))
    assert res_brk["ok"] is True
    assert res_brk["status"]["rate_limited"] is True

    # Following succeeds, albums mix errors and valid items
    monkeypatch.setattr(dr, "is_rate_limit_breaker_open", lambda: False)
    recent = (date.today() - timedelta(days=1)).isoformat()

    async def drops_exec(_fn, ep, *_a, **_kw):
        if ep == "me/following":
            return {
                "artists": {
                    "items": [
                        "bad",
                        {"id": "a1", "name": "One"},
                        {"id": "a2", "name": "Two"},
                        {"id": "a3", "name": "Three"},
                    ],
                    "cursors": {},
                }
            }
        if ep == "artists/a1/albums":
            raise _http_err(500, "err")
        if ep == "artists/a2/albums":
            raise RuntimeError("boom")
        if ep == "artists/a3/albums":
            return {
                "items": [
                    "bad",
                    {"id": "", "name": "No ID"},
                    {
                        "id": "alb99",
                        "name": "Fresh",
                        "release_date": recent,
                        "release_date_precision": "day",
                    },
                ]
            }
        return {}

    monkeypatch.setattr(dr, "_exec", drops_exec)
    res = await dr.refresh_new_drops(_FakePlugin(storage=store))
    assert res["ok"] is True
    assert len(res["releases"]) == 1
    assert res["releases"][0]["id"] == "alb99"

    # Following HTTP 500 error stops gracefully
    async def fol_500(_fn, ep, *_a, **_kw):
        if ep == "me/following":
            raise _http_err(500, "err")
        return {}

    monkeypatch.setattr(dr, "_exec", fol_500)
    res_f500 = await dr.get_new_drops(_FakePlugin(storage=store))
    assert res_f500["ok"] is True
    assert res_f500["releases"] == []

    # Following HTTP 429 marks rate_limited
    async def fol_429(_fn, ep, *_a, **_kw):
        if ep == "me/following":
            raise _http_err(429, "limit")
        return {}

    monkeypatch.setattr(dr, "_exec", fol_429)
    res_f429 = await dr.get_new_drops(_FakePlugin(storage=store))
    assert res_f429["status"]["rate_limited"] is True

    # Following generic exception stops gracefully
    async def fol_gen(_fn, ep, *_a, **_kw):
        if ep == "me/following":
            raise RuntimeError("net err")
        return {}

    monkeypatch.setattr(dr, "_exec", fol_gen)
    res_fgen = await dr.get_new_drops(_FakePlugin(storage=store))
    assert res_fgen["ok"] is True

    # Status lookup returns copy
    status = dr.get_new_drops_status("p1")
    assert status["scanning"] is False

    # Wrapper forwarding sanity
    monkeypatch.setattr(dr, "get_search_browse_categories", AsyncMock(return_value={"ok": True}))
    assert dr.is_spotify_client_running(_FakePlugin()) is False
