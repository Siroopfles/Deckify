"""Focused branch & line coverage tests for py_modules.domains.library.audio_features."""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from types import SimpleNamespace
from unittest.mock import MagicMock

from py_modules.domains.library import audio_features as af
from py_modules.integrations.spotify.client import SpotifyRateLimitError


class _FakeResp:
    def __init__(self, payload: bytes) -> None:
        self._payload = payload

    def read(self, n: int = -1) -> bytes:
        return self._payload if n < 0 else self._payload[:n]

    def __enter__(self) -> _FakeResp:
        return self

    def __exit__(self, *_args) -> bool:
        return False


def test_format_musical_key_and_safe_converters_edge_cases() -> None:
    assert af.format_musical_key(None, 1) is None
    assert af.format_musical_key(0, None) is None
    assert af.format_musical_key("bad", 1) is None  # type: ignore[arg-type]
    assert af.format_musical_key(12, 1) is None
    assert af.format_musical_key(0, 2) is None
    assert af.format_musical_key(0, 1, "standard") == "C maj"
    assert af.format_musical_key(9, 0, "camelot") == "8A"

    assert af._safe_float(True) is None
    assert af._safe_float("not-a-float") is None
    assert af._safe_float("123.5") == 123.5
    assert af._safe_int(False) is None
    assert af._safe_int("not-an-int") is None
    assert af._safe_int("7") == 7


def test_normalize_track_ids_and_extract_href() -> None:
    t1 = "1234567890abcdefghij"
    t2 = "spotify:track:abcdefghij1234567890"
    raw = ["", None, "too-short", t1, t1, t2]  # type: ignore[list-item]
    assert af._normalize_track_ids(raw) == [t1, "abcdefghij1234567890"]

    assert af._extract_spotify_id_from_href(None) is None
    assert af._extract_spotify_id_from_href("https://open.spotify.com/track/short") is None
    assert (
        af._extract_spotify_id_from_href(f"https://open.spotify.com/track/{t1}?si=abc")
        == t1
    )


def test_no_redirect_handler_blocks_3xx_and_open_reccobeats_uses_opener(monkeypatch) -> None:
    handler = af._NoRedirectHandler()
    req = urllib.request.Request("https://api.reccobeats.com/v1/audio-features?ids=abc")
    try:
        handler.redirect_request(req, None, 302, "Found", {}, "https://evil.example/")
        raise AssertionError("Expected HTTPError")
    except urllib.error.HTTPError as exc:
        assert exc.code == 302
        assert "blocked" in exc.msg.lower()

    fake_opener = MagicMock()
    fake_opener.open.return_value = _FakeResp(b"{}")
    monkeypatch.setattr(urllib.request, "build_opener", lambda *_args: fake_opener)
    resp = af._open_reccobeats(req, timeout=2.5)
    assert resp.read() == b"{}"
    fake_opener.open.assert_called_once()


def test_fetch_reccobeats_chunk_edge_cases(monkeypatch) -> None:
    assert af._fetch_reccobeats_chunk([]) == ({}, True)
    assert af._fetch_reccobeats_chunk(["1234567890abcdefghij"], timeout=0) == ({}, False)

    tid = "1234567890abcdefghij"
    # Oversized body
    monkeypatch.setattr(
        af,
        "_open_reccobeats",
        lambda _req, timeout=5.0: _FakeResp(b"x" * (af._MAX_RESPONSE_BYTES + 10)),
    )
    assert af._fetch_reccobeats_chunk([tid]) == ({}, False)

    # Non-list content
    monkeypatch.setattr(
        af,
        "_open_reccobeats",
        lambda _req, timeout=5.0: _FakeResp(json.dumps({"content": "bad"}).encode("utf-8")),
    )
    assert af._fetch_reccobeats_chunk([tid]) == ({}, False)

    # Mixed invalid items and one valid item
    payload = {
        "content": [
            "not-a-dict",
            {"href": "https://open.spotify.com/track/otherid1234567890123", "tempo": 120},
            {"href": f"https://open.spotify.com/track/{tid}", "tempo": None, "energy": None, "key": None},
            {
                "href": f"https://open.spotify.com/track/{tid}",
                "tempo": 128.4,
                "energy": 0.81,
                "key": 5,
                "mode": 1,
            },
        ]
    }
    monkeypatch.setattr(
        af,
        "_open_reccobeats",
        lambda _req, timeout=5.0: _FakeResp(json.dumps(payload).encode("utf-8")),
    )
    hits, ok = af._fetch_reccobeats_chunk([tid])
    assert ok is True
    assert hits[tid]["bpm"] == 128.4
    assert hits[tid]["source"] == "reccobeats"


def test_get_audio_features_empty_and_cache_errors(monkeypatch) -> None:
    empty = af.get_audio_features(["bad-id"])
    assert empty == {"ok": True, "features": {}, "cached_count": 0, "total_count": 0}

    tid = "1234567890abcdefghij"
    store = MagicMock()
    store.get_cached_audio_features.side_effect = RuntimeError("db read fail")
    store.upsert_audio_features.side_effect = RuntimeError("db write fail")

    monkeypatch.setattr(
        af,
        "_spotify_api_request",
        lambda *_a, **_kw: {
            "audio_features": [
                "not-a-dict",
                {"id": "short", "tempo": 100},
                {"id": tid, "tempo": None, "energy": None, "key": None},
                {"id": tid, "tempo": 110.2, "energy": 0.65, "key": 2, "mode": 1},
            ]
        },
    )
    plugin = SimpleNamespace(_access_token="tok-123", _settings={})
    res = af.get_audio_features([tid], plugin=plugin, storage=store)
    assert res["ok"] is True
    assert res["features"][tid]["source"] == "spotify"
    assert res["features"][tid]["key_standard"] == "D maj"
    store.upsert_audio_features.assert_called_once()


def test_get_audio_features_spotify_non_list_and_errors(monkeypatch) -> None:
    tid = "1234567890abcdefghij"
    store = MagicMock()
    store.get_cached_audio_features.return_value = {}

    # Non-list audio_features field -> negative cached
    monkeypatch.setattr(af, "_spotify_api_request", lambda *_a, **_kw: {"audio_features": "invalid"})
    res = af.get_audio_features([tid], allow_external_fallback=False, token="tok", storage=store)
    assert res["features"] == {}
    saved = store.upsert_audio_features.call_args[0][0]
    assert saved[0]["found"] is False

    # Spotify generic exception -> transient_failure suppresses negative cache
    store.reset_mock()
    monkeypatch.setattr(
        af,
        "_spotify_api_request",
        lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("network down")),
    )
    res_err = af.get_audio_features([tid], allow_external_fallback=False, token="tok", storage=store)
    assert res_err["features"] == {}
    store.upsert_audio_features.assert_not_called()

    # SpotifyRateLimitError -> transient_failure suppresses negative cache
    monkeypatch.setattr(
        af,
        "_spotify_api_request",
        lambda *_a, **_kw: (_ for _ in ()).throw(SpotifyRateLimitError("429", retry_after=5.0)),
    )
    res_rl = af.get_audio_features([tid], allow_external_fallback=False, token="tok", storage=store)
    assert res_rl["features"] == {}
    store.upsert_audio_features.assert_not_called()

    # Deadline already expired before Spotify chunk loop
    monkeypatch.setattr(af, "TOTAL_TIMEOUT_S", -1.0)
    res_dl = af.get_audio_features([tid], allow_external_fallback=True, token="tok", storage=store)
    assert res_dl["features"] == {}
    store.upsert_audio_features.assert_not_called()


def test_get_audio_features_spotify_403_no_negative_cache_when_external_disabled(monkeypatch) -> None:
    tid = "1234567890abcdefghij"
    store = MagicMock()
    store.get_cached_audio_features.return_value = {}
    monkeypatch.setattr(
        af,
        "_spotify_api_request",
        lambda *_a, **_kw: (_ for _ in ()).throw(
            urllib.error.HTTPError("https://api.spotify.com", 403, "Forbidden", {}, None)
        ),
    )
    res = af.get_audio_features([tid], allow_external_fallback=False, token="tok", storage=store)
    assert res["ok"] is True
    assert res["features"] == {}
    store.upsert_audio_features.assert_not_called()
