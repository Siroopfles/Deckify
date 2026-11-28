import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
from test_token_refresh import main  # noqa: F401
from py_modules import cdp_bridge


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


if __name__ == "__main__":
    unittest.main()
