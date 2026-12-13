"""Wave 0 unit tests for LIB-03 audio features waterfall and Key/Camelot notation."""

from __future__ import annotations

import json
import time
import urllib.error
from io import BytesIO
from unittest.mock import MagicMock, patch

from py_modules.core.storage import StorageService
from py_modules.domains.library.audio_features import (
    format_musical_key,
    get_audio_features,
)

EXPECTED_KEYS = [
    (0, 1, "C maj", "8B"),
    (1, 1, "C# maj", "3B"),
    (2, 1, "D maj", "10B"),
    (3, 1, "Eb maj", "5B"),
    (4, 1, "E maj", "12B"),
    (5, 1, "F maj", "7B"),
    (6, 1, "F# maj", "2B"),
    (7, 1, "G maj", "9B"),
    (8, 1, "Ab maj", "4B"),
    (9, 1, "A maj", "11B"),
    (10, 1, "Bb maj", "6B"),
    (11, 1, "B maj", "1B"),
    (0, 0, "C min", "5A"),
    (1, 0, "C# min", "12A"),
    (2, 0, "D min", "7A"),
    (3, 0, "Eb min", "2A"),
    (4, 0, "E min", "9A"),
    (5, 0, "F min", "4A"),
    (6, 0, "F# min", "11A"),
    (7, 0, "G min", "6A"),
    (8, 0, "Ab min", "1A"),
    (9, 0, "A min", "8A"),
    (10, 0, "Bb min", "3A"),
    (11, 0, "B min", "10A"),
]


def _make_track_id(n: int) -> str:
    return f"track{n:017d}"


class _FakeHttpResponse:
    def __init__(self, payload: dict) -> None:
        self._buf = BytesIO(json.dumps(payload).encode("utf-8"))

    def read(self) -> bytes:
        return self._buf.read()

    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, *args) -> None:
        return None


def test_format_musical_key_all_24_keys() -> None:
    for pitch_class, mode, expected_std, expected_camelot in EXPECTED_KEYS:
        assert format_musical_key(pitch_class, mode, "standard") == expected_std
        assert format_musical_key(pitch_class, mode, "camelot") == expected_camelot

    assert format_musical_key(None, 1, "standard") is None
    assert format_musical_key(4, None, "camelot") is None
    assert format_musical_key(-1, 1, "standard") is None
    assert format_musical_key(12, 0, "camelot") is None
    assert format_musical_key(4, 2, "standard") is None


def test_sqlite_cache_hit_short_circuits_network(tmp_path) -> None:
    store = StorageService(str(tmp_path / "cache.db"))
    tid = _make_track_id(1)
    store.upsert_audio_features(
        [
            {
                "track_id": tid,
                "source": "spotify",
                "bpm": 128.0,
                "energy": 0.85,
                "pitch_class": 4,
                "mode": 1,
                "found": True,
            }
        ]
    )
    with (
        patch("py_modules.domains.library.audio_features._spotify_api_request") as mock_sp,
        patch("py_modules.domains.library.audio_features.urllib.request.urlopen") as mock_rb,
    ):
        res = get_audio_features([tid, "bad-id"], allow_external_fallback=True, token="tok", storage=store)

    assert res["ok"] is True
    assert res["cached_count"] == 1
    assert res["total_count"] == 1
    assert res["features"][tid]["bpm"] == 128.0
    assert res["features"][tid]["key_standard"] == "E maj"
    assert res["features"][tid]["key_camelot"] == "12B"
    mock_sp.assert_not_called()
    mock_rb.assert_not_called()


def test_spotify_403_with_external_fallback_disabled_by_default(tmp_path) -> None:
    store = StorageService(str(tmp_path / "cache.db"))
    tid = _make_track_id(2)
    err_403 = urllib.error.HTTPError("https://api.spotify.com/v1/audio-features", 403, "Forbidden", {}, None)

    with (
        patch("py_modules.domains.library.audio_features._spotify_api_request", side_effect=err_403) as mock_sp,
        patch("py_modules.domains.library.audio_features.urllib.request.urlopen") as mock_rb,
    ):
        res = get_audio_features([tid], token="tok", storage=store)

    assert res["ok"] is True
    assert res["features"] == {}
    assert res["cached_count"] == 0
    assert res["total_count"] == 1
    mock_sp.assert_called_once()
    mock_rb.assert_not_called()


def test_reccobeats_40_id_chunking_and_href_extraction(tmp_path) -> None:
    store = StorageService(str(tmp_path / "cache.db"))
    ids = [_make_track_id(i) for i in range(45)]
    requested_chunks: list[list[str]] = []

    def _fake_urlopen(req, timeout=0, context=None):
        assert timeout == 5.0
        assert req.full_url.startswith("https://api.reccobeats.com/v1/audio-features?")
        query = req.full_url.split("ids=", 1)[1]
        chunk_ids = query.replace("%2C", ",").split(",")
        requested_chunks.append(chunk_ids)
        content = [
            {
                "id": f"00000000-0000-0000-0000-{i:012d}",
                "href": f"https://open.spotify.com/track/{cid}",
                "tempo": 120.0 + i,
                "energy": 0.5,
                "key": 4,
                "mode": 1,
            }
            for i, cid in enumerate(chunk_ids)
        ]
        return _FakeHttpResponse({"content": content})

    err_403 = urllib.error.HTTPError("https://api.spotify.com/v1/audio-features", 403, "Forbidden", {}, None)
    with (
        patch("py_modules.domains.library.audio_features._spotify_api_request", side_effect=err_403),
        patch("py_modules.domains.library.audio_features.urllib.request.urlopen", side_effect=_fake_urlopen),
    ):
        res = get_audio_features(ids, allow_external_fallback=True, token="tok", storage=store)

    assert len(requested_chunks) == 2
    assert len(requested_chunks[0]) == 40
    assert len(requested_chunks[1]) == 5
    assert res["ok"] is True
    assert len(res["features"]) == 45
    assert res["features"][ids[0]]["source"] == "reccobeats"
    assert res["features"][ids[0]]["key_camelot"] == "12B"
    # Verify ReccoBeats UUID was NOT used as the key
    assert not any("-" in k for k in res["features"])

    # Subsequent call should be served from SQLite cache
    with patch("py_modules.domains.library.audio_features.urllib.request.urlopen") as mock_rb2:
        res2 = get_audio_features(ids[:5], allow_external_fallback=True, token="tok", storage=store)
    assert res2["cached_count"] == 5
    mock_rb2.assert_not_called()


def test_negative_cache_ttl_and_all_fail_graceful_empty(tmp_path) -> None:
    store = StorageService(str(tmp_path / "cache.db"))
    tid_fresh_miss = _make_track_id(10)
    tid_stale_miss = _make_track_id(11)
    now = time.time()
    store.upsert_audio_features(
        [
            {"track_id": tid_fresh_miss, "source": "", "found": False, "updated_at": now - 60},
            {"track_id": tid_stale_miss, "source": "", "found": False, "updated_at": now - 90000},
        ]
    )

    mock_sp = MagicMock(side_effect=RuntimeError("network down"))
    mock_rb = MagicMock(side_effect=OSError("timeout"))
    with (
        patch("py_modules.domains.library.audio_features._spotify_api_request", mock_sp),
        patch("py_modules.domains.library.audio_features.urllib.request.urlopen", mock_rb),
    ):
        res = get_audio_features(
            [tid_fresh_miss, tid_stale_miss],
            allow_external_fallback=True,
            token="tok",
            storage=store,
        )

    assert res == {"ok": True, "features": {}, "cached_count": 0, "total_count": 2}
    # Only the expired miss should have been queried
    mock_sp.assert_called_once()
    assert mock_sp.call_args[0][3] == {"ids": tid_stale_miss}
