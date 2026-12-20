import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import main  # noqa: E402,F401  (decky stub: tests/conftest.py)
from py_modules.integrations import cdp as cdp_bridge


def _link(pid, name):
    return {"id": pid, "name": name, "image_url": "data:x", "owner": "Spotify"}


def _make_eval(api_items, dom_result=None, dom_raises=False):
    calls = {"api": 0, "dom": 0}

    def eval_fn(expr, port=None, timeout=None):
        if "__DOM_HOME_MIXES__" in expr:
            calls["dom"] += 1
            if dom_raises:
                raise RuntimeError("boom")
            return dom_result
        calls["api"] += 1
        return {"ok": True, "items": api_items, "warnings": []}

    return eval_fn, calls


class TestDiscoveryDomFallback(unittest.TestCase):
    def test_dom_adds_daily_mixes_as_core(self):
        api = [{"id": "37i9dQZEVXcAAA", "uri": "spotify:playlist:37i9dQZEVXcAAA", "name": "Discover Weekly"}]
        dom = {"ok": True, "items": [_link(f"mix{i}", f"Daily Mix {i}") for i in (1, 2, 3)]}
        fn, calls = _make_eval(api, dom)
        res = cdp_bridge.cdp_fetch_discovery_mixes(eval_fn=fn)
        self.assertTrue(res["ok"])
        mixes = [i for i in res["items"] if "Daily Mix" in i["name"]]
        self.assertEqual(len(mixes), 3)
        for m in mixes:
            self.assertEqual(m["kind"], "core")
            self.assertEqual(m["uri"], "spotify:playlist:" + m["id"])
        self.assertEqual(calls["dom"], 1)

    def test_dom_skipped_when_api_has_daily_mix(self):
        api = [{"id": "abc123", "uri": "spotify:playlist:abc123", "name": "Daily Mix 1"}]
        fn, calls = _make_eval(api, {"ok": True, "items": []})
        res = cdp_bridge.cdp_fetch_discovery_mixes(eval_fn=fn)
        self.assertTrue(res["ok"])
        self.assertEqual(calls["dom"], 0)
        self.assertEqual(len(res["items"]), 1)

    def test_dom_failure_never_raises(self):
        api = [{"id": "37i9dQZEVXcAAA", "uri": "spotify:playlist:37i9dQZEVXcAAA", "name": "Discover Weekly"}]
        for kwargs in ({"dom_result": {"ok": False, "error": "x"}}, {"dom_raises": True}):
            fn, calls = _make_eval(api, **kwargs)
            res = cdp_bridge.cdp_fetch_discovery_mixes(eval_fn=fn)
            self.assertTrue(res["ok"])
            self.assertEqual(len(res["items"]), 1)
            self.assertEqual(calls["dom"], 1)

    def test_dedupe_strip_html_and_on_repeat(self):
        dom = {
            "ok": True,
            "items": [
                _link("m1", "<b>Daily Mix 1</b>"),
                _link("m1", "Daily Mix 1"),
                _link("r1", "On Repeat"),
                _link("r2", "Repeat Rewind"),
                _link("bad id!", "Daily Mix 9"),
                _link("x1", "Random Playlist"),
            ],
        }
        fn, _ = _make_eval([], dom)
        res = cdp_bridge.cdp_fetch_discovery_mixes(eval_fn=fn)
        names = sorted(i["name"] for i in res["items"])
        self.assertEqual(names, ["Daily Mix 1", "On Repeat", "Repeat Rewind"])
        self.assertTrue(all(i["kind"] == "core" for i in res["items"]))

    def test_home_mixes_dom_js_has_card_walk_and_metadata_enrichment(self):
        js = cdp_bridge._HOME_MIXES_DOM_JS
        self.assertIn("closest(", js)
        self.assertIn("parentElement", js)
        self.assertIn("getService('PlaylistAPI')", js)
        self.assertIn("playlistApi.getMetadata", js)

    def test_scrape_home_mixes_dom_preserves_and_normalizes_image_url(self):
        dom = {
            "ok": True,
            "items": [
                {"id": "mix1", "name": "Daily Mix 1", "image_url": "https://i.scdn.co/image/mix1"},
                {"id": "mix2", "name": "Daily Mix 2", "image_url": ""},
                {"id": "mix3", "name": "Daily Mix 3", "image_url": "javascript:alert(1)"},
                {"id": "mix4", "name": "Daily Mix 4", "image_url": None},
            ],
        }
        fn, _ = _make_eval([], dom)
        items = cdp_bridge._cdp_scrape_home_mixes_dom(eval_fn=fn)
        by_id = {i["id"]: i for i in items}
        self.assertEqual(by_id["mix1"]["image_url"], "https://i.scdn.co/image/mix1")
        self.assertIsNone(by_id["mix2"]["image_url"])
        self.assertIsNone(by_id["mix3"]["image_url"])
        self.assertIsNone(by_id["mix4"]["image_url"])


if __name__ == "__main__":
    unittest.main()
