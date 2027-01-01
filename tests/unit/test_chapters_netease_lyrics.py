"""Wave 0 unit tests for LIB-05 podcast description forwarding and NetEase klyric/tlyric."""

from __future__ import annotations

import asyncio
import json
from io import BytesIO
from unittest.mock import AsyncMock, patch

from py_modules.core.circuit_breaker import all_breaker_snapshots, get_breaker, get_netease_breaker
from py_modules.domains.playback import polling
from py_modules.integrations.spotify.client import (
    _fetch_netease_lyrics,
    _format_lrc_content,
    _parse_lrc_content,
)


class _FakeHttpResponse:
    def __init__(self, payload: dict) -> None:
        self._buf = BytesIO(json.dumps(payload).encode("utf-8"))

    def read(self, amt: int = -1) -> bytes:  # 47-02: bounded reads pass a size
        return self._buf.read(amt)

    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, *args) -> None:
        return None


def _run(coro):
    return asyncio.run(coro)


def test_netease_extracts_klyric_tlyric_romalrc_with_single_lyric_request() -> None:
    calls: list[str] = []

    def _fake_urlopen(req, timeout=0):
        calls.append(req.full_url)
        if "/api/search/get/web" in req.full_url:
            return _FakeHttpResponse({"result": {"songs": [{"id": 12345}]}})
        if "/api/song/lyric" in req.full_url:
            assert "lv=-1" in req.full_url
            assert "kv=-1" in req.full_url
            assert "tv=-1" in req.full_url
            assert "rv=-1" in req.full_url
            return _FakeHttpResponse(
                {
                    "lrc": {"lyric": "[00:01.00]こんにちは\n[00:03.00]世界"},
                    "romalrc": {"lyric": "[00:01.00]Konnichiwa\n[00:03.00]Sekai"},
                    "klyric": {"lyric": "[00:01.00](0,500)こん(500,500)にちは"},
                    "tlyric": {"lyric": "[00:01.00]Hello\n[00:03.00]World"},
                }
            )
        raise AssertionError(f"Unexpected URL: {req.full_url}")

    with patch("py_modules.integrations.spotify.client._urlopen_no_redirect", side_effect=_fake_urlopen):
        res = _fetch_netease_lyrics("Test", "Artist")

    assert res is not None
    # Exactly 1 search request + 1 lyric request (0 extra requests for klyric/tlyric)
    assert len(calls) == 2
    assert sum(1 for u in calls if "/api/song/lyric" in u) == 1
    assert res["syncedLyrics"] == "[00:01.00]こんにちは\n[00:03.00]世界"
    assert res["romalrc"] == "[00:01.00]Konnichiwa\n[00:03.00]Sekai"
    assert res["klyric"] == "[00:01.00](0,500)こん(500,500)にちは"
    assert res["tlyric"] == "[00:01.00]Hello\n[00:03.00]World"


def test_lrc_round_trip_preserves_klyric_and_tlyric_and_handles_legacy() -> None:
    formatted = _format_lrc_content(
        title="Song",
        artist="Artist",
        source="NetEase",
        synced_lyrics="[00:01.00]Line 1\n[00:02.00]Line 2",
        plain_lyrics=None,
        romalrc="[00:01.00]Roma 1",
        klyric="[00:01.00](0,300)Line (300,200)1",
        tlyric="[00:01.00]Translation 1",
    )
    parsed = _parse_lrc_content(formatted)
    assert parsed is not None
    assert parsed["source"] == "NetEase"
    assert parsed["romalrc"] == "[00:01.00]Roma 1"
    assert parsed["klyric"] == "[00:01.00](0,300)Line (300,200)1"
    assert parsed["tlyric"] == "[00:01.00]Translation 1"

    # Legacy .lrc file without klyric/tlyric tags
    legacy = "[ti:Old]\n[ar:Band]\n[deckify-source:LRCLIB]\n[deckify-synced:1]\n\n[00:01.00]Hello\n"
    parsed_legacy = _parse_lrc_content(legacy)
    assert parsed_legacy is not None
    assert parsed_legacy["klyric"] == ""
    assert parsed_legacy["tlyric"] == ""

    # Malformed / non-string tag values safely ignored
    tampered = (
        "[ti:Bad]\n[ar:Band]\n[deckify-source:NetEase]\n[deckify-synced:1]\n"
        "[deckify-klyric:[1,2,3]]\n"
        "[deckify-tlyric:{not-json}]\n\n"
        "[00:01.00]Hello\n"
    )
    parsed_tampered = _parse_lrc_content(tampered)
    assert parsed_tampered is not None
    assert parsed_tampered["klyric"] == ""
    assert parsed_tampered["tlyric"] == ""


class _PollHost:
    def __init__(self) -> None:
        self._storage = None
        self._poll_track_id = None
        self._poll_play_state = None
        self._poll_progress_ms = 0
        self._poll_duration_ms = 0
        self._poll_updated_at = 0.0
        self._poll_volume = None
        self._context_uri = ""
        self._shuffle_state = False
        self._repeat_state = "off"
        self._active_device = None
        self._settings = {"audio_backend": "librespot"}
        self._is_liked = False
        self._track_meta = None
        self._last_event = None
        self._last_media_is_spoken = False
        self._playback_speed = 1.0
        self._ai_dj_active = False
        self._ai_dj_speaking = False

    def _is_spotify_client_running(self) -> bool:
        return False

    async def _ensure_token(self) -> str:
        return "tok"

    async def _check_tracks_liked(self, token: str, ids: list[str]) -> dict[str, bool]:
        return {i: False for i in ids}

    async def _maybe_trigger_local_crossfade(self, *args, **kwargs) -> None:
        return None


def test_polling_forwards_description_for_episodes_only() -> None:
    def _poll_with_payload(payload: dict) -> dict:
        host = _PollHost()

        async def _fake_exec(fn, *args, **kwargs):
            return payload

        with (
            patch(
                "py_modules.domains.playback.polling._m",
                side_effect=lambda name, default: _fake_exec if name == "_exec" else default,
            ),
            patch("py_modules.domains.playback.polling.is_rate_limit_breaker_open", return_value=False),
            patch("py_modules.domains.playback.polling.decky.emit", new_callable=AsyncMock),
        ):
            _run(polling._poll_playback(host))
        assert host._track_meta is not None
        return host._track_meta

    ep_meta = _poll_with_payload(
        {
            "is_playing": True,
            "progress_ms": 5000,
            "currently_playing_type": "episode",
            "item": {
                "id": "ep123",
                "uri": "spotify:episode:ep123",
                "name": "Ep 1",
                "type": "episode",
                "duration_ms": 3600000,
                "description": "00:00 Intro\n12:34 Deep Dive",
                "show": {"name": "Cool Show", "images": []},
                "images": [],
            },
            "device": {"id": "dev1", "name": "Deckify", "type": "Speaker", "volume_percent": 50},
        }
    )
    assert ep_meta["description"] == "00:00 Intro\n12:34 Deep Dive"

    ep_html_meta = _poll_with_payload(
        {
            "is_playing": True,
            "progress_ms": 5000,
            "currently_playing_type": "episode",
            "item": {
                "id": "ep124",
                "uri": "spotify:episode:ep124",
                "name": "Ep 2",
                "type": "episode",
                "duration_ms": 3600000,
                "html_description": "<p>00:00 Start</p>",
                "show": {"name": "Cool Show", "images": []},
                "images": [],
            },
            "device": {"id": "dev1", "name": "Deckify", "type": "Speaker", "volume_percent": 50},
        }
    )
    assert ep_html_meta["description"] == "<p>00:00 Start</p>"

    track_meta = _poll_with_payload(
        {
            "is_playing": True,
            "progress_ms": 1000,
            "currently_playing_type": "track",
            "item": {
                "id": "tr123",
                "uri": "spotify:track:tr123",
                "name": "Music Track",
                "type": "track",
                "duration_ms": 200000,
                "description": "should not forward on music",
                "artists": [{"id": "art1", "name": "Artist"}],
                "album": {"id": "alb1", "name": "Album", "images": []},
            },
            "device": {"id": "dev1", "name": "Deckify", "type": "Speaker", "volume_percent": 50},
        }
    )
    assert "description" not in track_meta


def test_netease_breaker_isolates_failures_from_spotify_and_lrclib() -> None:
    ne = get_netease_breaker()
    sp = get_breaker("spotify_api")
    lrc = get_breaker("lrclib")
    ne.reset()
    sp.reset()
    lrc.reset()
    try:
        assert "netease_api" in all_breaker_snapshots()
        assert ne is get_breaker("netease_api")
        calls = 0

        def _fail_urlopen(req, timeout=0):
            nonlocal calls
            calls += 1
            raise OSError("netease down")

        with patch("py_modules.integrations.spotify.client._urlopen_no_redirect", side_effect=_fail_urlopen):  # -- seam
            for _ in range(ne.failure_threshold):
                assert _fetch_netease_lyrics("Song", "Artist") is None
            assert ne.state == "open"
            assert ne.is_open() is True
            assert sp.state == "closed"
            assert sp.failures == 0
            assert lrc.state == "closed"
            assert lrc.failures == 0
            # Open breaker short-circuits without hitting the network.
            calls_before = calls
            assert _fetch_netease_lyrics("Song", "Artist") is None
            assert calls == calls_before

        # Reset and verify empty search response counts as success (closes/resets failures).
        ne.reset()
        ne.record_failure()
        assert ne.failures == 1
        with patch(
            "py_modules.integrations.spotify.client._urlopen_no_redirect",
            return_value=_FakeHttpResponse({"result": {"songs": []}}),
        ):
            assert _fetch_netease_lyrics("Unknown", "Artist") is None
        assert ne.state == "closed"
        assert ne.failures == 0
    finally:
        ne.reset()
        sp.reset()
        lrc.reset()
