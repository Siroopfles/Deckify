"""Targeted Phase 50-19 coverage tests for py_modules/integrations/cdp/*."""

from __future__ import annotations

import os
from unittest.mock import MagicMock

import pytest

from py_modules.integrations.cdp import cache as cdp_cache
from py_modules.integrations.cdp import canvas as cdp_canvas
from py_modules.integrations.cdp import client as cdp_client
from py_modules.integrations.cdp import discovery as cdp_discovery
from py_modules.integrations.cdp import library as cdp_library
from py_modules.integrations.cdp import offline as cdp_offline
from py_modules.integrations.cdp import player as cdp_player

# ---------------------------------------------------------------------------
# cdp/cache.py
# ---------------------------------------------------------------------------


def test_save_discovery_mixes_cache_relative_filename_and_cleanup_error(
    tmp_path, monkeypatch
):
    monkeypatch.chdir(tmp_path)
    # No parent dirname -> exercises [36, 38] branch
    cdp_cache.save_discovery_mixes_cache({"a": 1}, cache_file="mixes.json")
    assert (tmp_path / "mixes.json").exists()

    # Force os.replace failure when tmp file exists -> exercises [45, 48]
    real_replace = os.replace

    def fail_replace(src, dst):
        raise OSError("disk full")

    monkeypatch.setattr(cdp_cache.os, "replace", fail_replace)
    with pytest.raises(OSError, match="disk full"):
        cdp_cache.save_discovery_mixes_cache({"a": 2}, cache_file="mixes.json")
    monkeypatch.setattr(cdp_cache.os, "replace", real_replace)


def test_save_offline_downloads_cache_relative_and_failure_cleanup(
    tmp_path, monkeypatch
):
    monkeypatch.chdir(tmp_path)
    assert cdp_cache.save_offline_downloads_cache({"u": {}}, cache_file="off.json") is True
    assert (tmp_path / "off.json").exists()

    def fail_replace(src, dst):
        raise OSError("boom")

    monkeypatch.setattr(cdp_cache.os, "replace", fail_replace)
    assert cdp_cache.save_offline_downloads_cache({"u": {}}, cache_file="off.json") is False


# ---------------------------------------------------------------------------
# cdp/canvas.py
# ---------------------------------------------------------------------------


def test_validate_canvas_url_value_errors(monkeypatch):
    def bad_urlparse(_raw):
        raise ValueError("invalid url")

    monkeypatch.setattr(cdp_canvas, "urlparse", bad_urlparse)
    assert cdp_canvas.validate_canvas_url("https://canvaz.scdn.co/a.mp4") == ""

    # Invalid port value triggers second except ValueError block (lines 57-58)
    monkeypatch.undo()
    assert cdp_canvas.validate_canvas_url("https://canvaz.scdn.co:notaport/a.mp4") == ""


# ---------------------------------------------------------------------------
# cdp/client.py
# ---------------------------------------------------------------------------


def test_strip_html_linear_fallback_when_html_parser_missing(monkeypatch):
    monkeypatch.setattr(cdp_client, "HTMLParser", None)
    assert cdp_client._strip_html_linear("<b>Hello</b> &amp; A < B") == "Hello &amp; A < B"
    assert cdp_client._strip_html("<b>Hello</b> &amp; A < B") == "Hello & A < B"


def test_evaluate_with_registry_no_result_and_breaker_failure(monkeypatch):
    breaker = MagicMock()
    monkeypatch.setattr(cdp_client, "get_breaker", lambda _name: breaker)
    res = cdp_client.evaluate_with_registry(
        "return {ok: true};",
        eval_fn=lambda *_a, **_kw: None,
        use_breaker=True,
    )
    assert res == {"ok": False, "error": "CDP returned no result"}
    breaker.record_failure.assert_called_once()


def test_wait_for_cdp_ready_polls_with_zero_interval():
    calls = {"n": 0}

    def fake_eval(*_a, **_kw):
        calls["n"] += 1
        return {"ok": True, "ready": calls["n"] >= 2}

    res = cdp_client.wait_for_cdp_ready(
        timeout=1.0,
        poll_interval=0.0,
        eval_fn=fake_eval,
    )
    assert res["ok"] is True
    assert res["ready"] is True
    assert calls["n"] == 2


# ---------------------------------------------------------------------------
# cdp/discovery.py
# ---------------------------------------------------------------------------


def test_scrape_home_mixes_dom_skips_non_dict_and_caps():
    items = ["not-a-dict"] + [
        {"id": f"37i9dQZF1DX00000000{i:02d}", "name": f"Daily Mix {i}"}
        for i in range(cdp_discovery._HOME_MIX_CAP + 5)
    ]
    res = cdp_discovery._cdp_scrape_home_mixes_dom(
        eval_fn=lambda *_a, **_kw: {"ok": True, "items": items}
    )
    assert len(res) == cdp_discovery._HOME_MIX_CAP


def test_fetch_discovery_mixes_error_and_normalization_and_warnings(monkeypatch):
    err = cdp_discovery.cdp_fetch_discovery_mixes(
        eval_fn=lambda *_a, **_kw: {"ok": False, "error": "no cdp"}
    )
    assert err["ok"] is False
    assert err["error"] == "no cdp"

    # Normal response with non-dict, empty id/uri, existing item, DOM fallback with dup + editorial
    base_items = [
        "skip-me",
        {"id": "", "uri": ""},
        {"id": "mix1", "uri": "spotify:playlist:mix1", "name": "Daily Mix 1", "owner": "Spotify"},
        {"id": "mix2", "uri": "spotify:playlist:mix2", "name": "Daily Mix 2", "owner": "Spotify"},
    ]
    scraped = [
        {"id": "mix1", "uri": "spotify:playlist:mix1", "name": "Dup", "owner": "Spotify", "subtitle": ""},
        {"id": "ed1", "uri": "spotify:playlist:ed1", "name": "Editorial Pick", "owner": "Spotify", "subtitle": ""},
    ]
    monkeypatch.setattr(cdp_discovery, "_cdp_scrape_home_mixes_dom", lambda **_kw: scraped)
    monkeypatch.setattr(cdp_discovery, "_classify_discovery_kind", lambda *_a: "editorial")
    ok = cdp_discovery.cdp_fetch_discovery_mixes(
        eval_fn=lambda *_a, **_kw: {"ok": True, "items": base_items, "warnings": ["w1"]}
    )
    assert ok["ok"] is True
    assert any(it["id"] == "ed1" and it["kind"] == "core" for it in ok["items"])

    # DOM fallback raising exception is swallowed cleanly
    def boom(**_kw):
        raise RuntimeError("scrape failed")

    monkeypatch.setattr(cdp_discovery, "_cdp_scrape_home_mixes_dom", boom)
    ok2 = cdp_discovery.cdp_fetch_discovery_mixes(
        eval_fn=lambda *_a, **_kw: {"ok": True, "items": [], "warnings": ["w2"]}
    )
    assert ok2["ok"] is True
    assert ok2["items"] == []


def test_scrape_browse_categories_dom_skips_non_dict():
    out = cdp_discovery._cdp_scrape_browse_categories_dom(
        eval_fn=lambda *_a, **_kw: {
            "ok": True,
            "categories": ["bad", {"id": "pop", "name": "Pop"}],
        }
    )
    assert len(out) == 1
    assert out[0]["id"] == "pop"


def test_fetch_category_playlists_failures_skips_and_cap():
    fail = cdp_discovery.cdp_fetch_category_playlists(
        "pop", eval_fn=lambda *_a, **_kw: {"ok": False, "error": "down"}
    )
    assert fail == []

    playlists = [
        "not-a-dict",
        {"id": "p_empty", "name": "   "},
        *[{"id": f"p{i}", "name": f"Playlist {i}"} for i in range(45)],
    ]
    out = cdp_discovery.cdp_fetch_category_playlists(
        "pop", eval_fn=lambda *_a, **_kw: {"ok": True, "playlists": playlists}
    )
    assert len(out) == 40


def test_fetch_browse_categories_skips_invalid_and_handles_fallback_error(monkeypatch):
    def boom(**_kw):
        raise RuntimeError("dom error")

    monkeypatch.setattr(cdp_discovery, "_cdp_scrape_browse_categories_dom", boom)
    out = cdp_discovery.cdp_fetch_browse_categories(
        eval_fn=lambda *_a, **_kw: {
            "ok": True,
            "categories": ["bad", {"id": "", "name": "Missing ID"}],
        }
    )
    assert out == []


def test_cdp_search_failure():
    res = cdp_discovery.cdp_search(
        "beatles", eval_fn=lambda *_a, **_kw: {"ok": False, "error": "search down"}
    )
    assert res == {"ok": False, "error": "search down"}


# ---------------------------------------------------------------------------
# cdp/library.py
# ---------------------------------------------------------------------------


def test_fetch_folder_tree_uses_default_eval_fn_import(monkeypatch):
    import py_modules.domains.audio.engine as audio_engine

    monkeypatch.setattr(audio_engine, "_cdp_evaluate", lambda *_a, **_kw: {"ok": True, "tree": []})
    res = cdp_library.cdp_fetch_folder_tree(eval_fn=None)
    assert res == []


# ---------------------------------------------------------------------------
# cdp/offline.py
# ---------------------------------------------------------------------------


def test_set_offline_download_failure_and_state_normalization(tmp_path):
    cache_file = str(tmp_path / "offline.json")
    fail = cdp_offline.cdp_set_offline_download(
        "spotify:playlist:abc",
        True,
        eval_fn=lambda *_a, **_kw: {"ok": False, "error": "nope"},
        cache_file=cache_file,
    )
    assert fail["ok"] is False
    assert fail["error"] == "nope"

    ok = cdp_offline.cdp_set_offline_download(
        "spotify:playlist:abc",
        True,
        eval_fn=lambda *_a, **_kw: {"ok": True, "progress": 0, "offline_state": "not_downloaded"},
        cache_file=cache_file,
    )
    assert ok["ok"] is True
    assert ok["offline_state"] == "downloading"


def test_get_offline_status_branches_and_list(tmp_path, monkeypatch):
    cache_file = str(tmp_path / "offline.json")
    cdp_cache.save_offline_downloads_cache(
        {
            "bad": "not-a-dict",
            "spotify:playlist:keep_not_dl": {
                "uri": "spotify:playlist:keep_not_dl",
                "offline_state": "not_downloaded",
                "progress": 0,
            },
        },
        cache_file=cache_file,
    )

    items = [
        "not-a-dict",
        {"uri": ""},
        {"uri": "spotify:playlist:keep_not_dl", "availability": "syncing"},
    ]
    res = cdp_offline.cdp_get_offline_status(
        ["spotify:playlist:keep_not_dl"],
        eval_fn=lambda *_a, **_kw: {"ok": True, "items": items},
        cache_file=cache_file,
    )
    assert res["ok"] is True
    assert res["source"] == "cdp"
    assert "spotify:playlist:keep_not_dl" in res["items"]

    # Non-ok CDP response falls back to cache
    fallback = cdp_offline.cdp_get_offline_status(
        None,
        eval_fn=lambda *_a, **_kw: {"ok": False},
        cache_file=cache_file,
    )
    assert fallback["source"] == "cache"

    # Non-dict items handled by cdp_get_offline_downloads_list
    monkeypatch.setattr(
        cdp_offline, "cdp_get_offline_status", lambda *_a, **_kw: {"ok": True, "items": []}
    )
    assert cdp_offline.cdp_get_offline_downloads_list(cache_file=cache_file) == []


# ---------------------------------------------------------------------------
# cdp/player.py
# ---------------------------------------------------------------------------


def test_player_error_and_edge_branches():
    assert cdp_player.cdp_set_playback_speed(True)["ok"] is False
    assert cdp_player.cdp_set_playback_speed("bad")["ok"] is False
    assert cdp_player.cdp_set_playback_speed(
        1.0, eval_fn=lambda *_a, **_kw: {"ok": False, "error": "fail"}
    )["ok"] is False

    assert cdp_player.cdp_set_playlist_mix("", True)["ok"] is False
    assert cdp_player.cdp_play_context(
        "spotify:playlist:abc",
        eval_fn=lambda *_a, **_kw: {"ok": False, "error": "play fail"},
    )["ok"] is False

    assert cdp_player.cdp_fetch_station_radio_uris("track", seed_id="", seed_uri="") == []
    assert cdp_player.cdp_fetch_station_radio_uris(
        "track",
        seed_id="t1",
        eval_fn=lambda *_a, **_kw: {"ok": True, "uris": ["spotify:album:bad", 123]},
    ) == []

    assert cdp_player.cdp_clear_queue(
        eval_fn=lambda *_a, **_kw: {"ok": False, "error": "clear fail"}
    )["ok"] is False


def test_jam_validation_normalization_and_end_failure():
    guests = cdp_player._normalize_jam_guests(
        ["not-a-dict", {"id": "g1", "is_host": True}],
        session_owner_id="owner",
    )
    assert len(guests) == 1
    assert guests[0]["is_host"] is True

    assert cdp_player._validate_jam_join_url("   ") is None
    assert cdp_player._validate_jam_join_url("https://open.spotify.com/a b") is None
    assert cdp_player._validate_jam_join_url("https://evil.example.com/jam") is None

    ended: list[str] = []

    def fake_eval(expr, **_kw):
        if "start" in expr.lower() or "social" in expr.lower():
            if len(ended) == 0:
                ended.append("start")
                return {"ok": False, "error": "Request timeout"}
            ended.append("end")
            return {"ok": True}
        return {"ok": False}

    res = cdp_player.cdp_start_spotify_jam(eval_fn=fake_eval)
    assert res["ok"] is False
    assert "timeout" in res["error"].lower()
    assert len(ended) == 2

    res_no_timeout = cdp_player.cdp_start_spotify_jam(
        eval_fn=lambda *_a, **_kw: {"ok": False, "error": "other error"}
    )
    assert res_no_timeout["ok"] is False

    end_fail = cdp_player.cdp_end_spotify_jam(
        eval_fn=lambda *_a, **_kw: {"ok": False, "error": "end boom"}
    )
    assert end_fail == {"ok": False, "active": False, "error": "end boom"}
