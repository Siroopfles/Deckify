import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.dirname(__file__))
from test_token_refresh import main  # noqa: F401
from py_modules import cdp_bridge, rpc_library
from py_modules.spotify import SpotifyRateLimitError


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
            with patch.object(cdp_bridge.decky.logger, "warning") as mock_warn:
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
        self.assertEqual(res, [
            {"id": "pop", "name": "Pop", "image_url": "https://i.scdn.co/image/abc", "uri": "spotify:genre:pop"},
            {"id": "jazz_01-a", "name": "Jazz", "image_url": "https://i.scdn.co/image/abc", "uri": "spotify:genre:jazz_01-a"},
        ])

    def test_4b_connection_failure_skips_dom_fallback(self):
        fn, calls = _make_eval({"ok": False, "error": "CDP connection refused"}, {"ok": True, "categories": [_cat("pop", "Pop")]})
        res = cdp_bridge.cdp_fetch_browse_categories(eval_fn=fn)
        self.assertEqual(res, [])
        self.assertEqual(calls["api"], 1)
        self.assertEqual(calls["dom"], 0)


class TestGetSearchBrowseCategoriesRpc(unittest.IsolatedAsyncioTestCase):
    async def test_5_empty_cdp_and_rate_limited_web_api_returns_retryable_and_logs_warning(self):
        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))

        async def fake_exec(fn, *args, **kwargs):
            if fn is rpc_library.cdp_fetch_browse_categories:
                return []
            raise SpotifyRateLimitError(retry_after=30)

        with (
            patch.object(rpc_library, "is_spotify_client_running", return_value=True),
            patch.object(rpc_library, "_exec", side_effect=fake_exec),
            patch.object(rpc_library.decky.logger, "warning") as mock_warn,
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
            if fn is rpc_library.cdp_fetch_browse_categories:
                return cats
            return {}

        with (
            patch.object(rpc_library, "is_spotify_client_running", return_value=True),
            patch.object(rpc_library, "_exec", side_effect=fake_exec),
        ):
            res = await rpc_library.get_search_browse_categories(plugin)

        self.assertTrue(res["ok"])
        self.assertEqual(res["categories"], cats)
        self.assertFalse(res.get("retryable", False))


if __name__ == "__main__":
    unittest.main()
