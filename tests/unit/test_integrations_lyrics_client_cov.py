"""Focused unit tests closing line and branch coverage gaps in lyrics_client.py."""

from __future__ import annotations

import io
import json
import urllib.error
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from py_modules.integrations.spotify import lyrics_client as lc


class _FakeResp:
    def __init__(self, payload: bytes) -> None:
        self._buf = io.BytesIO(payload)

    def read(self, n: int = -1) -> bytes:
        return self._buf.read(n)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class TestLyricsHelpersAndCache:
    def test_read_bounded_raises_on_oversized_response(self):
        with pytest.raises(ValueError, match="exceeded"):
            lc._read_bounded(_FakeResp(b"123456"), 5)

    def test_sanitize_helpers(self):
        assert lc._sanitize_lrc_segment("") == "Unknown"
        assert lc._sanitize_lrc_segment("A/B:C*D?") == "A B C D"
        assert len(lc._sanitize_lrc_segment("x" * 100, max_len=20)) == 20
        assert lc._sanitize_lrc_segment(":::") == "Unknown"
        assert len(lc._sanitize_track_id("", "Artist", "Title")) == 16
        assert lc._sanitize_track_id("id_123!", "A", "T") == "id_123"

    def test_is_safe_lrc_path_and_find_by_track_id(self, tmp_path: Path):
        with patch.object(lc, "_lyrics_cache_dir", return_value=str(tmp_path)):  # -- redirect cache dir to tmp_path
            inside = tmp_path / "Artist - Song [abc].lrc"
            inside.write_text("x", encoding="utf-8")
            assert lc._is_safe_lrc_path(str(inside)) is True
            assert lc._is_safe_lrc_path(str(tmp_path.parent / "evil.lrc")) is False
            assert lc._find_lrc_by_track_id("") is None
            assert lc._find_lrc_by_track_id("abc") == str(inside)

    def test_parse_lrc_content_edge_cases(self):
        assert lc._parse_lrc_content("") is None
        assert lc._parse_lrc_content("[deckify-source:LRCLIB]\n") is None
        raw = (
            "[ti:Song]\n"
            "[deckify-source:NetEase]\n"
            "[deckify-synced:0]\n"
            "[deckify-romalrc:not-json]\n"
            "[deckify-klyric:not-json]\n"
            "[deckify-tlyric:not-json]\n"
            "\n"
            "Plain line one\n"
            "Plain line two\n"
        )
        parsed = lc._parse_lrc_content(raw)
        assert parsed is not None
        assert parsed["synced_lyrics"] is None
        assert "Plain line one" in parsed["plain_lyrics"]
        assert parsed["source"] == "NetEase"

    def test_cache_put_get_ttl_eviction_and_clear(self, tmp_path: Path):
        lc._clear_lyrics_cache()
        with patch.object(lc, "_lyrics_cache_dir", return_value=str(tmp_path)):  # -- isolate cache dir
            # Ignored invalid payloads
            lc._put_cached_lyrics("bad1", {"ok": False})
            lc._put_cached_lyrics("bad2", {"ok": True, "synced_lyrics": None, "plain_lyrics": None})
            assert lc._get_cached_lyrics("bad1") is None

            # Store valid entry, overwrite with new artist/title to remove old filename
            data = {"ok": True, "synced_lyrics": "[00:01.00]Hi", "plain_lyrics": "Hi", "source": "LRCLIB"}
            lc._put_cached_lyrics("t1", data, artist="OldArtist", title="OldTitle")
            lc._put_cached_lyrics("t1", data, artist="NewArtist", title="NewTitle")
            assert len(list(tmp_path.glob("*.lrc"))) == 1

            # Cache hit
            hit = lc._get_cached_lyrics("t1")
            assert hit is not None and hit["cached"] is True

            # Expire in-memory entry -> reloads from disk
            lc._LYRICS_CACHE["t1"]["_cached_at"] = 0.0
            disk_hit = lc._get_cached_lyrics("t1")
            assert disk_hit is not None and disk_hit["cached"] is True

            # Clear removes .lrc and .json
            (tmp_path / "legacy.json").write_text("{}", encoding="utf-8")
            lc._clear_lyrics_cache()
            assert list(tmp_path.glob("*")) == []

    def test_rank_candidate_scoring_branches(self):
        assert lc._rank_candidate({}, "Title", "Artist", 180) == -1
        plain_score = lc._rank_candidate(
            {"plainLyrics": "text", "trackName": "My Title Remix", "artistName": "The Artist", "duration": 185},
            "My Title",
            "Artist",
            180,
        )
        inst_score = lc._rank_candidate(
            {"instrumental": True, "name": "Other", "artistName": "Other", "duration": 200},
            "My Title",
            "Artist",
            180,
        )
        assert plain_score > inst_score > 0


class TestLyricsProvidersAndWaterfall:
    def test_http_lrclib_request_status_branches(self):
        breaker = MagicMock()
        breaker.allow_request.return_value = False
        with patch.object(lc, "get_breaker", return_value=breaker):
            assert lc._http_lrclib_request("/api/get", {"track_name": "a"}) is None

        def _mock_client(opener):
            return lambda name, default: opener if name == "_urlopen_no_redirect" else default

        breaker.allow_request.return_value = True
        with (
            patch.object(lc, "get_breaker", return_value=breaker),
            patch.object(
                lc, "_call_client", side_effect=_mock_client(lambda req, timeout: _FakeResp(b'{"syncedLyrics":"x"}'))
            ),  # -- mock HTTP opener
        ):
            assert lc._http_lrclib_request("/api/get", {"track_name": "a"}) == {"syncedLyrics": "x"}
            breaker.record_success.assert_called()

        # 429 with invalid Retry-After
        err_429 = urllib.error.HTTPError("https://lrclib.net", 429, "Too Many", {"Retry-After": "bad"}, None)
        with (
            patch.object(lc, "get_breaker", return_value=breaker),
            patch.object(
                lc, "_call_client", side_effect=_mock_client(MagicMock(side_effect=err_429))
            ),  # -- mock HTTP 429
        ):
            assert lc._http_lrclib_request("/api/get", {"track_name": "a"}) is None
            breaker.record_failure.assert_called_with(retry_after_s=5.0)

        # 500 failure
        err_500 = urllib.error.HTTPError("https://lrclib.net", 500, "Server", {}, None)
        with (
            patch.object(lc, "get_breaker", return_value=breaker),
            patch.object(
                lc, "_call_client", side_effect=_mock_client(MagicMock(side_effect=err_500))
            ),  # -- mock HTTP 500
        ):
            assert lc._http_lrclib_request("/api/get", {"track_name": "a"}) is None

        # 404 still records success
        breaker.record_success.reset_mock()
        err_404 = urllib.error.HTTPError("https://lrclib.net", 404, "Not Found", {}, None)
        with (
            patch.object(lc, "get_breaker", return_value=breaker),
            patch.object(
                lc, "_call_client", side_effect=_mock_client(MagicMock(side_effect=err_404))
            ),  # -- mock HTTP 404
        ):
            assert lc._http_lrclib_request("/api/get", {"track_name": "a"}) is None
            breaker.record_success.assert_called_once()

    def test_provider_implementations(self):
        # Musixmatch synced array
        mm_payload = json.dumps([{"time": 65.5, "text": "Hello"}]).encode()
        with patch.object(lc, "_call_client", return_value=lambda req, timeout: _FakeResp(mm_payload)):  # -- mock HTTP
            res = lc._impl__fetch_musixmatch_lyrics("Song", "Artist")
        assert res == {"syncedLyrics": "[01:05.50]Hello", "plainLyrics": None}

        # lyrics.ovh plain fallback
        ovh_payload = json.dumps({"lyrics": "Line one\n"}).encode()
        with patch.object(lc, "_call_client", return_value=lambda req, timeout: _FakeResp(ovh_payload)):  # -- mock HTTP
            res = lc._impl__fetch_plain_lyrics_fallback("Song", "Artist")
        assert res == {"syncedLyrics": None, "plainLyrics": "Line one"}

        # NetEase plain text (non-synced)
        search_payload = json.dumps({"result": {"songs": [{"id": 7}]}}).encode()
        lyric_payload = json.dumps({"lrc": {"lyric": "Plain verse"}}).encode()
        responses = iter([_FakeResp(search_payload), _FakeResp(lyric_payload)])
        with patch.object(lc, "_call_client", return_value=lambda req, timeout: next(responses)):  # -- mock HTTP
            res = lc._impl__fetch_netease_lyrics("Song", "Artist")
        assert res is not None and res["plainLyrics"] == "Plain verse"

        # NetEase empty songs
        with patch.object(
            lc, "_call_client", return_value=lambda req, timeout: _FakeResp(b'{"result":{"songs":[]}}')
        ):  # -- mock HTTP
            assert lc._impl__fetch_netease_lyrics("Song", "Artist") is None

    def test_fetch_lyrics_sync_waterfall_and_fallbacks(self, tmp_path: Path):
        assert lc._fetch_lyrics_sync("", "Artist") == {"ok": False, "error": "Missing query"}

        with patch.object(lc, "_lyrics_cache_dir", return_value=str(tmp_path)):  # -- isolate cache dir
            # Provider offset 0 with CDP hit
            with patch.object(
                lc,
                "_call_client",  # -- inject fake CDP provider
                side_effect=lambda name, default: (
                    (lambda: {"plainLyrics": "CDP line"}) if name == "_fetch_spotify_cdp_lyrics" else default
                ),
            ):
                res = lc._fetch_lyrics_sync("Song", "Artist", duration_sec="bad", track_id="cdp1", force_refresh=True)
            assert res["ok"] is True and res["source"] == "Spotify"

            # LRCLIB instrumental fallback via search
            with (
                patch.object(
                    lc,
                    "_http_lrclib_request",  # -- mock LRCLIB responses
                    side_effect=[
                        None,
                        None,
                        None,
                        None,
                        [{"instrumental": True, "trackName": "Song", "artistName": "A", "duration": 100}],
                    ],
                ),
                patch.object(
                    lc,
                    "_call_client",  # -- inject None CDP provider
                    side_effect=lambda name, default: (
                        (lambda: None) if name == "_fetch_spotify_cdp_lyrics" else default
                    ),
                ),
            ):
                res = lc._fetch_lyrics_sync("Song", "A, B", duration_sec=100, track_id="inst1", force_refresh=True)
            assert res["ok"] is True and res["plain_lyrics"] == "♪ Instrumental ♪"

            # All providers miss -> Lyrics not found
            with (
                patch.object(lc, "_http_lrclib_request", return_value=None),  # -- mock LRCLIB miss
                patch.object(
                    lc,
                    "_call_client",  # -- inject miss for all fallback providers
                    side_effect=lambda name, default: (lambda *a, **k: None) if name.startswith("_fetch_") else default,
                ),
            ):
                assert lc._fetch_lyrics_sync("Missing", "Artist", force_refresh=True) == {
                    "ok": False,
                    "error": "Lyrics not found",
                }
