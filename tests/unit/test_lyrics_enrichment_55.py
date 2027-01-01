"""Unit tests for Phase 55 NetEase enrichment, ±5s duration check, and .lrc round-trip (D-02, D-03)."""

from __future__ import annotations

import json
import os
import tempfile
from unittest.mock import MagicMock, patch

from py_modules.core.circuit_breaker import get_breaker
from py_modules.integrations.spotify import lyrics_client
from py_modules.integrations.spotify.lyrics_enrichment import (
    enrich_lrclib_payload,
    is_netease_duration_match,
    select_netease_song_id,
)


class _FakeResp:
    def __init__(self, payload: dict):
        self._body = json.dumps(payload).encode("utf-8")

    def read(self, _n: int = -1) -> bytes:
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


def test_is_netease_duration_match_tolerance():
    assert is_netease_duration_match(180_000, 180) is True
    assert is_netease_duration_match(185_000, 180) is True
    assert is_netease_duration_match(175_000, 180) is True
    assert is_netease_duration_match(185_100, 180) is False
    assert is_netease_duration_match(174_900, 180) is False
    assert is_netease_duration_match(None, 180) is False
    assert is_netease_duration_match(0, 180) is False
    assert is_netease_duration_match(-1000, 180) is False
    assert is_netease_duration_match(True, 180) is False
    # Unknown target duration remains permissive
    assert is_netease_duration_match(None, 0) is True


def test_select_netease_song_id_skips_mismatched_duration():
    songs = [
        {"id": 111, "duration": 240_000},  # +60s mismatch
        {"id": 222, "duration": 183_000},  # +3s match
        {"id": 333, "duration": 180_000},
    ]
    assert select_netease_song_id(songs, 180) == 222
    assert select_netease_song_id([{"id": 111, "duration": 240_000}], 180) is None
    assert select_netease_song_id(songs, 0) == 111


def test_enrich_lrclib_payload_default_off_and_travel_mode_bypass():
    fetch_fn = MagicMock(return_value={"klyric": "[0,1]word", "tlyric": "[00:00.00]trans"})
    base = {"ok": True, "synced_lyrics": "[00:00.00]line", "plain_lyrics": None, "source": "LRCLIB"}

    # Default OFF
    out = enrich_lrclib_payload(
        base, "Song", "Artist", "Artist", 180,
        netease_enrichment_enabled=False,
        travel_mode=False,
        fetch_netease_fn=fetch_fn,
    )
    assert out is base
    fetch_fn.assert_not_called()

    # Travel Mode bypass
    out = enrich_lrclib_payload(
        base, "Song", "Artist", "Artist", 180,
        netease_enrichment_enabled=True,
        travel_mode=True,
        fetch_netease_fn=fetch_fn,
    )
    assert out is base
    fetch_fn.assert_not_called()


def test_enrich_lrclib_payload_skips_plain_or_already_enriched():
    fetch_fn = MagicMock(return_value={"klyric": "k", "tlyric": "t"})

    plain_only = {"ok": True, "synced_lyrics": None, "plain_lyrics": "hello", "source": "LRCLIB"}
    assert (
        enrich_lrclib_payload(
            plain_only, "Song", "Artist", "Artist", 180,
            netease_enrichment_enabled=True,
            travel_mode=False,
            fetch_netease_fn=fetch_fn,
        )
        is plain_only
    )

    already_has_k = {"ok": True, "synced_lyrics": "[00:00.00]hi", "klyric": "[0,1]hi", "source": "LRCLIB"}
    assert (
        enrich_lrclib_payload(
            already_has_k, "Song", "Artist", "Artist", 180,
            netease_enrichment_enabled=True,
            travel_mode=False,
            fetch_netease_fn=fetch_fn,
        )
        is already_has_k
    )
    fetch_fn.assert_not_called()


def test_enrich_lrclib_payload_merges_klyric_tlyric_romalrc():
    fetch_fn = MagicMock(return_value={
        "klyric": "[0,500]hi",
        "tlyric": "[00:00.00]translated",
        "romalrc": "[00:00.00]romanized",
    })
    base = {"ok": True, "synced_lyrics": "[00:00.00]original", "plain_lyrics": None, "source": "LRCLIB"}

    out = enrich_lrclib_payload(
        base, "Song", "Artist", "Artist", 180,
        netease_enrichment_enabled=True,
        travel_mode=False,
        fetch_netease_fn=fetch_fn,
    )
    fetch_fn.assert_called_once_with("Song", "Artist", 180)
    assert out["klyric"] == "[0,500]hi"
    assert out["tlyric"] == "[00:00.00]translated"
    assert out["romalrc"] == "[00:00.00]romanized"
    assert out["synced_lyrics"] == "[00:00.00]original"
    assert out["source"] == "LRCLIB"


def test_fetch_netease_lyrics_respects_circuit_breaker_and_duration():
    breaker = get_breaker("netease_api")
    breaker.reset()
    with (
        patch.object(breaker, "allow_request", return_value=False),
        patch.object(lyrics_client, "_default__urlopen_no_redirect") as mock_open,  # -- mock internal seam
    ):
        assert lyrics_client._impl__fetch_netease_lyrics("Song", "Artist", 180) is None
        mock_open.assert_not_called()

    # Rejects duration mismatch
    search_mismatch = {"result": {"songs": [{"id": 99, "duration": 220_000}]}}
    with patch.object(
        lyrics_client, "_call_client", return_value=lambda _req, timeout=3.5: _FakeResp(search_mismatch)
    ):
        assert lyrics_client._impl__fetch_netease_lyrics("Song", "Artist", 180) is None

    # Accepts song within ±5s
    search_ok = {"result": {"songs": [{"id": 100, "duration": 220_000}, {"id": 101, "duration": 182_000}]}}
    lyric_ok = {
        "lrc": {"lyric": "[00:00.00]hi"},
        "klyric": {"lyric": "[0,200]hi"},
        "tlyric": {"lyric": "[00:00.00]hallo"},
        "romalrc": {"lyric": "[00:00.00]hi"},
    }
    responses = iter([_FakeResp(search_ok), _FakeResp(lyric_ok)])
    with patch.object(lyrics_client, "_call_client", return_value=lambda _req, timeout=3.5: next(responses)):  # -- seam
        res = lyrics_client._impl__fetch_netease_lyrics("Song", "Artist", 180)
    assert res is not None
    assert res["klyric"] == "[0,200]hi"
    assert res["tlyric"] == "[00:00.00]hallo"


def test_lrc_disk_cache_roundtrip_preserves_klyric_tlyric_romalrc():
    with tempfile.TemporaryDirectory() as tmp:
        payload = {
            "ok": True,
            "synced_lyrics": "[00:00.00]original",
            "plain_lyrics": None,
            "source": "LRCLIB",
            "klyric": "[0,500]orig",
            "tlyric": "[00:00.00]trans",
            "romalrc": "[00:00.00]roma",
        }
        with (
            patch.object(lyrics_client, "_lyrics_cache_dir", return_value=tmp),  # -- mock internal seam
            patch.dict(lyrics_client._LYRICS_CACHE, {}, clear=True),
        ):
            lyrics_client._put_cached_lyrics("track55test", payload, artist="Artist", title="Song")
            files = os.listdir(tmp)
            assert any(f.endswith("[track55test].lrc") for f in files)
            lyrics_client._LYRICS_CACHE.clear()
            loaded = lyrics_client._get_cached_lyrics("track55test")
        assert loaded is not None
        assert loaded["klyric"] == "[0,500]orig"
        assert loaded["tlyric"] == "[00:00.00]trans"
        assert loaded["romalrc"] == "[00:00.00]roma"
        assert loaded["source"] == "LRCLIB"
