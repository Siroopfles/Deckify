import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.dirname(__file__))
import main  # noqa: E402,F401  (decky stub: tests/conftest.py)
from py_modules.domains import library as rpc_library
from py_modules.domains.library import discovery as lib_discovery
from py_modules.integrations import cdp as cdp_bridge
from py_modules.integrations.cdp import discovery as cdp_discovery
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _cat(cid, name, image_url="https://i.scdn.co/image/abc"):
    return {"id": cid, "name": name, "image_url": image_url, "uri": f"spotify:genre:{cid}"}


def _make_eval(api_result, dom_result=None, dom_raises=False):
    calls = {"api": 0, "dom": 0}

    def eval_fn(expr, port=None, timeout=None):
        if "__DOM_BROWSE_CATEGORIES__" in expr:
            calls["dom"] += 1
            if dom_raises:
                raise RuntimeError("dom boom")
            return dom_result
        calls["api"] += 1
        return api_result

    return eval_fn, calls


class TestBrowseCategoriesDomFallback(unittest.TestCase):
    def test_1_dom_fallback_returns_normalized_cards_when_api_empty(self):
        dom = {
            "ok": True,
            "categories": [
                _cat("pop", "Pop"),
                _cat("rock", "Rock"),
                _cat("gaming", "Gaming"),
            ],
        }
        fn, calls = _make_eval({"ok": True, "categories": []}, dom)
        res = cdp_bridge.cdp_fetch_browse_categories(eval_fn=fn)
        self.assertEqual(len(res), 3)
        self.assertEqual([c["id"] for c in res], ["pop", "rock", "gaming"])
        for c in res:
            self.assertEqual(c["uri"], f"spotify:genre:{c['id']}")
        self.assertEqual(calls["api"], 1)
        self.assertEqual(calls["dom"], 1)

    def test_2_dom_not_invoked_when_api_returns_categories(self):
        fn, calls = _make_eval({"ok": True, "categories": [_cat("hiphop", "Hip-Hop")]}, {"ok": True, "categories": []})
        res = cdp_bridge.cdp_fetch_browse_categories(eval_fn=fn)
        self.assertEqual(len(res), 1)
        self.assertEqual(res[0]["id"], "hiphop")
        self.assertEqual(calls["api"], 1)
        self.assertEqual(calls["dom"], 0)

    def test_3_dom_failure_returns_empty_and_logs_warning(self):
        for kwargs in ({"dom_result": {"ok": False, "error": "timeout"}}, {"dom_raises": True}):
            fn, calls = _make_eval({"ok": True, "categories": []}, **kwargs)
            with patch.object(cdp_discovery.decky.logger, "warning") as mock_warn:
                res = cdp_bridge.cdp_fetch_browse_categories(eval_fn=fn)
            self.assertEqual(res, [])
            self.assertEqual(calls["dom"], 1)
            self.assertTrue(mock_warn.called)

    def test_4_strips_html_dedupes_and_drops_invalid_entries(self):
        dom = {
            "ok": True,
            "categories": [
                _cat("pop", "<b>Pop</b>"),
                _cat("pop", "Pop Duplicate"),
                _cat("bad id!", "Invalid ID"),
                _cat("", "Missing ID"),
                _cat("emptyname", "   "),
                _cat("jazz_01-a", "<span>Jazz</span>"),
            ],
        }
        fn, _ = _make_eval({"ok": True, "categories": []}, dom)
        res = cdp_bridge.cdp_fetch_browse_categories(eval_fn=fn)
        self.assertEqual(
            res,
            [
                {"id": "pop", "name": "Pop", "image_url": "https://i.scdn.co/image/abc", "uri": "spotify:genre:pop"},
                {
                    "id": "jazz_01-a",
                    "name": "Jazz",
                    "image_url": "https://i.scdn.co/image/abc",
                    "uri": "spotify:genre:jazz_01-a",
                },
            ],
        )

    def test_4b_connection_failure_skips_dom_fallback(self):
        fn, calls = _make_eval(
            {"ok": False, "error": "CDP connection refused"}, {"ok": True, "categories": [_cat("pop", "Pop")]}
        )
        res = cdp_bridge.cdp_fetch_browse_categories(eval_fn=fn)
        self.assertEqual(res, [])
        self.assertEqual(calls["api"], 1)
        self.assertEqual(calls["dom"], 0)

    def test_4c_browse_dom_js_waits_for_search_and_filters_junk_ids(self):
        js = cdp_bridge._BROWSE_CATEGORIES_DOM_JS
        self.assertIn("hist.location.pathname === '/search'", js)
        self.assertIn("categories.length >= 6", js)
        self.assertIn("id === 'track_id'", js)

        dom = {
            "ok": True,
            "categories": [
                _cat("track_id", "here"),
                _cat("here", "here"),
                _cat("pop", "Pop"),
                _cat("rock", "Rock"),
            ],
        }
        fn, _ = _make_eval({"ok": True, "categories": []}, dom)
        res = cdp_bridge.cdp_fetch_browse_categories(eval_fn=fn)
        self.assertEqual([c["id"] for c in res], ["pop", "rock"])

    def test_4d_cdp_fetch_category_playlists_scrapes_and_normalizes(self):
        seen_exprs = []

        def eval_fn(expr, port=None, timeout=None):
            seen_exprs.append(expr)
            return {
                "ok": True,
                "playlists": [
                    {
                        "id": "37i9dQZF1DXcBWIGoYBM5M",
                        "name": "<b>Today's Top Hits</b>",
                        "image_url": "https://i.scdn.co/image/tth",
                        "subtitle": "<i>The hottest 50.</i>",
                    },
                    {
                        "id": "37i9dQZF1DXcBWIGoYBM5M",
                        "name": "Duplicate",
                        "image_url": "",
                        "subtitle": "",
                    },
                ],
            }

        res = cdp_bridge.cdp_fetch_category_playlists("pop", eval_fn=eval_fn)
        self.assertEqual(len(seen_exprs), 1)
        self.assertIn("__DOM_CATEGORY_PLAYLISTS__", seen_exprs[0])
        self.assertIn('const categoryId = "pop";', seen_exprs[0])
        self.assertIn("hist.push(origPath)", seen_exprs[0])
        self.assertEqual(
            res,
            [
                {
                    "id": "37i9dQZF1DXcBWIGoYBM5M",
                    "name": "Today's Top Hits",
                    "image_url": "https://i.scdn.co/image/tth",
                    "subtitle": "The hottest 50.",
                    "uri": "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M",
                    "track_count": 0,
                }
            ],
        )

    def test_4e_cdp_fetch_category_playlists_rejects_invalid_or_junk_id(self):
        called = {"n": 0}

        def eval_fn(expr, port=None, timeout=None):
            called["n"] += 1
            return {"ok": True, "playlists": []}

        for bad in ("", "track_id", "../etc", "a b"):
            self.assertEqual(cdp_bridge.cdp_fetch_category_playlists(bad, eval_fn=eval_fn), [])
        self.assertEqual(called["n"], 0)


class TestGetSearchBrowseCategoriesRpc(unittest.IsolatedAsyncioTestCase):
    async def test_5_empty_cdp_and_rate_limited_web_api_returns_retryable_and_logs_warning(self):
        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))

        async def fake_exec(fn, *args, **kwargs):
            if fn is lib_discovery.cdp_fetch_browse_categories:
                return []
            raise SpotifyRateLimitError(retry_after=30)

        with (
            patch.object(lib_discovery, "is_spotify_client_running", return_value=True),
            patch.object(lib_discovery, "_exec", side_effect=fake_exec),
            patch.object(lib_discovery.decky.logger, "warning") as mock_warn,
        ):
            res = await rpc_library.get_search_browse_categories(plugin)

        self.assertTrue(res["ok"])
        self.assertEqual(res["categories"], [])
        self.assertTrue(res.get("retryable"))
        self.assertTrue(mock_warn.called)

    async def test_6_cdp_returns_categories_not_retryable(self):
        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
        cats = [_cat("pop", "Pop")]

        async def fake_exec(fn, *args, **kwargs):
            if fn is lib_discovery.cdp_fetch_browse_categories:
                return cats
            return {}

        with (
            patch.object(lib_discovery, "is_spotify_client_running", return_value=True),
            patch.object(lib_discovery, "_exec", side_effect=fake_exec),
        ):
            res = await rpc_library.get_search_browse_categories(plugin)

        self.assertTrue(res["ok"])
        self.assertEqual(res["categories"], cats)
        self.assertFalse(res.get("retryable", False))

    async def test_7_get_browse_category_playlists_cdp_primary(self):
        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
        pls = [
            {
                "id": "pl1",
                "name": "Pop Hits",
                "image_url": "https://i.scdn.co/image/pl1",
                "subtitle": "Best pop",
                "uri": "spotify:playlist:pl1",
                "track_count": 0,
            }
        ]

        async def fake_exec(fn, *args, **kwargs):
            if fn is lib_discovery.cdp_fetch_category_playlists:
                return pls
            raise AssertionError("Web API should not be called when CDP succeeds")

        with (
            patch.object(lib_discovery, "is_spotify_client_running", return_value=True),
            patch.object(lib_discovery, "_exec", side_effect=fake_exec),
        ):
            res = await rpc_library.get_browse_category_playlists(plugin, "pop", "Pop")

        self.assertTrue(res["ok"])
        self.assertEqual(res["category_id"], "pop")
        self.assertEqual(res["category_name"], "Pop")
        self.assertEqual(res["playlists"], pls)

    async def test_8_get_browse_category_playlists_web_api_fallback(self):
        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))

        async def fake_exec(fn, *args, **kwargs):
            if fn is lib_discovery.cdp_fetch_category_playlists:
                return []
            if fn is lib_discovery._spotify_api_request:
                return {
                    "playlists": {
                        "items": [
                            {
                                "id": "pl2",
                                "name": "Gaming Vibes",
                                "images": [{"url": "https://i.scdn.co/image/gv"}],
                                "description": "<b>Chill</b> beats",
                                "uri": "spotify:playlist:pl2",
                                "tracks": {"total": 42},
                            }
                        ]
                    }
                }
            return {}

        with (
            patch.object(lib_discovery, "is_spotify_client_running", return_value=True),
            patch.object(lib_discovery, "_exec", side_effect=fake_exec),
        ):
            res = await rpc_library.get_browse_category_playlists(plugin, "gaming", "Gaming")

        self.assertTrue(res["ok"])
        self.assertEqual(len(res["playlists"]), 1)
        self.assertEqual(res["playlists"][0]["id"], "pl2")
        self.assertEqual(res["playlists"][0]["subtitle"], "Chill beats")
        self.assertEqual(res["playlists"][0]["track_count"], 42)

    async def test_9_get_browse_category_playlists_rejects_invalid_id(self):
        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
        res = await rpc_library.get_browse_category_playlists(plugin, "track_id", "Bad")
        self.assertFalse(res["ok"])
        self.assertEqual(res["playlists"], [])


if __name__ == "__main__":
    unittest.main()
