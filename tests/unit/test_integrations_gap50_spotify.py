"""Targeted Phase 50-19 coverage tests for py_modules/integrations/spotify/*."""

from __future__ import annotations

import asyncio
import io
import json
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.integrations.spotify import client, lyrics_client, oauth_server


# ---------------------------------------------------------------------------
# spotify/client.py
# ---------------------------------------------------------------------------


def test_clone_inflight_error_all_types():
    http_err = urllib.error.HTTPError("https://api.spotify.com", 500, "err", {}, io.BytesIO(b""))
    cloned_http = client._clone_inflight_error(http_err)
    assert isinstance(cloned_http, urllib.error.HTTPError)
    assert cloned_http.code == 500

    assert isinstance(client._clone_inflight_error(TimeoutError("t")), TimeoutError)
    assert isinstance(client._clone_inflight_error(ValueError("v")), ValueError)
    cloned_other = client._clone_inflight_error(KeyError("k"))
    assert isinstance(cloned_other, RuntimeError)


def test_rate_limiter_edge_cases():
    limiter = client.TokenBucketScheduler(capacity=2.0, refill_rate=100.0, reserved_user_tokens=0.0)
    assert limiter._has_higher_priority_waiter_locked(client.PRIORITY_USER, 1) is False

    # Drain tokens then test timeout <= 0 with no waiters
    limiter._tokens = 1.0
    assert limiter.acquire(priority=client.PRIORITY_USER, timeout=0.0) is True
    assert limiter._tokens < 1.0

    # Wait timeout returns False and prunes waiter
    limiter.refill_rate = 0.001
    limiter._tokens = 0.0
    assert limiter.acquire(priority=client.PRIORITY_USER, timeout=0.01) is False

    # Reset clears pending waiters
    limiter._waiters.append([10, 1, False])
    limiter.reset()
    assert limiter._waiters == []


def test_infer_request_priority_put_me_player():
    assert client._infer_request_priority("me/player", "PUT") == client.PRIORITY_USER


def test_api_request_rate_limit_timeout_and_inflight(monkeypatch):
    monkeypatch.setattr(client, "_pace_outgoing_request", lambda priority=0: False)
    with pytest.raises(client.SpotifyRateLimitError, match="timed out waiting for rate-limit slot"):
        client._spotify_api_request("me/playlists", "tok123", method="GET")


def test_parse_rootlist_folders_nested_and_empty_end():
    raw = (
        "spotify:start-group:1:My+Folder\n"
        "spotify:playlist:0123456789abcdefghij12\n"
        "spotify:playlist:0123456789abcdefghij12\n"
        "spotify:end-group:1\n"
        "spotify:end-group:99\n"
    ).encode("utf-8")
    folders = client._parse_spotify_rootlist_folders(raw)
    assert len(folders) == 1
    assert folders[0]["playlist_ids"] == ["0123456789abcdefghij12"]


# ---------------------------------------------------------------------------
# spotify/lyrics_client.py
# ---------------------------------------------------------------------------


def test_lyrics_helpers_edge_cases(tmp_path, monkeypatch):
    assert lyrics_client._sanitize_track_title("") == ""

    # _find_lrc_by_track_id handles scandir error
    monkeypatch.setattr(lyrics_client, "_lyrics_cache_dir", lambda: str(tmp_path))
    monkeypatch.setattr(lyrics_client.os, "scandir", MagicMock(side_effect=OSError("no dir")))
    assert lyrics_client._find_lrc_by_track_id("abc") is None

    # _clear_lyrics_cache handles scandir error
    (tmp_path / "a.lrc").write_text("hi", encoding="utf-8")
    lyrics_client._clear_lyrics_cache()
    assert len(lyrics_client._LYRICS_CACHE) == 0


def test_lyrics_fetch_spotify_cdp_and_netease_empty(monkeypatch):
    import py_modules.domains.audio.engine as audio_engine

    monkeypatch.setattr(
        audio_engine,
        "_cdp_evaluate",
        lambda *_a, **_kw: {"syncedLyrics": "[00:01.00]Hello", "plainLyrics": None},
    )
    res = lyrics_client._impl__fetch_spotify_cdp_lyrics()
    assert res is not None and "Hello" in res["syncedLyrics"]

    monkeypatch.setattr(audio_engine, "_cdp_evaluate", MagicMock(side_effect=RuntimeError("cdp err")))
    assert lyrics_client._impl__fetch_spotify_cdp_lyrics() is None

    # NetEase search returns song without id
    resp = MagicMock()
    resp.read = MagicMock(return_value=json.dumps({"result": {"songs": [{"name": "x"}]}}).encode())
    resp.__enter__ = lambda self: self
    resp.__exit__ = lambda *_a: False
    monkeypatch.setattr(
        lyrics_client,
        "_call_client",
        lambda _name, _default: lambda *_a, **_kw: resp,
    )
    assert lyrics_client._impl__fetch_netease_lyrics("Song", "Artist") is None


def test_lyrics_parse_romalrc_and_tlyric_non_string():
    raw = "[romalrc:123]\n[tlyric:456]\n[00:01.00]Line"
    parsed = lyrics_client._parse_lrc_content(raw)
    assert parsed is not None
    assert parsed.get("romalrc") in (None, "")


# ---------------------------------------------------------------------------
# spotify/oauth_server.py
# ---------------------------------------------------------------------------


def _make_oauth_plugin():
    plugin = SimpleNamespace()
    plugin._settings = {}
    plugin._oauth_server = None
    plugin._oauth_timeout_task = None
    plugin._oauth_stop_task = None
    plugin._oauth_state = None
    plugin._oauth_nonce = None
    plugin._oauth_verifier = None
    plugin._oauth_mode = "manual"
    plugin._oauth_purpose = "login"
    plugin._oauth_target_profile_id = None
    plugin._pending_client_id = None
    plugin._stop_oauth_server = AsyncMock()
    plugin._send_http_response = AsyncMock()
    plugin._send_landing_page = AsyncMock()
    plugin._public_settings_payload = lambda: {"ok": True}
    plugin._save_settings = lambda: None
    plugin._profiles_manager = None
    return plugin


def test_oauth_start_invalid_purpose():
    async def run():
        plugin = _make_oauth_plugin()
        res = await oauth_server.start_oauth(plugin, mode="local", purpose="bogus")
        assert res["ok"] is False
        assert "Invalid OAuth purpose" in res["error"]

    asyncio.run(run())


def test_oauth_confirm_pending_client_id_invalid():
    async def run():
        plugin = _make_oauth_plugin()
        plugin._pending_client_id = "not-hex!"
        res = await oauth_server.confirm_pending_client_id(plugin)
        assert res["ok"] is False
        assert res["error"] in ("invalid_pending_client_id", "no_pending_client_id")

    asyncio.run(run())


def test_oauth_read_body_and_pending_client_id_errors():
    async def run():
        plugin = _make_oauth_plugin()
        writer = MagicMock()

        # Invalid content-length -> 411
        reader = MagicMock()
        reader.read = AsyncMock(return_value=b"")
        res = await oauth_server._read_request_body(
            plugin, reader, {"content-length": "abc"}, b"", 1e12, writer
        )
        assert res is None
        plugin._send_http_response.assert_called_with(writer, 411, "Length required")

        # Incomplete body -> 400
        plugin._send_http_response.reset_mock()
        reader.read = AsyncMock(return_value=b"")
        res2 = await oauth_server._read_request_body(
            plugin, reader, {"content-length": "10"}, b"", 1e12, writer
        )
        assert res2 is None
        plugin._send_http_response.assert_called_with(writer, 400, "Incomplete request body")

        # Wrong content-type -> 415
        plugin._send_http_response.reset_mock()
        await oauth_server._handle_pending_client_id(
            plugin, b"{}", {"content-type": "application/json"}, writer
        )
        plugin._send_http_response.assert_called_with(writer, 415, "Unsupported content type")

    asyncio.run(run())


def test_oauth_schedule_stop_no_loop():
    plugin = _make_oauth_plugin()
    plugin._stop_oauth_server = lambda: None
    oauth_server._schedule_oauth_stop(plugin)
    assert plugin._oauth_stop_task is None


def test_oauth_handle_active_steam_user_unlinked():
    async def run():
        plugin = _make_oauth_plugin()
        res = await oauth_server.handle_active_steam_user(plugin, "")
        assert res == {"ok": True, "switched": False, "reason": "unlinked"}

    asyncio.run(run())


def test_oauth_switch_active_profile_missing_pm():
    async def run():
        plugin = _make_oauth_plugin()
        res = await oauth_server.switch_active_profile(plugin, "p1")
        assert res["ok"] is False
        assert res["error"] == "Profile manager unavailable"

    asyncio.run(run())
