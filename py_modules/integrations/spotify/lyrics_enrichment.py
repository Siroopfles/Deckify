"""Opt-in NetEase enrichment helper with ±5s duration sanity check (Phase 55, D-03)."""

from collections.abc import Callable
from typing import Any

NETEASE_DURATION_TOLERANCE_S = 5


def is_netease_duration_match(
    candidate_duration_ms: int | float | None,
    target_duration_sec: int,
) -> bool:
    """Return True when candidate duration (ms) is within ±5s of target_duration_sec.

    When target_duration_sec <= 0 (unknown target duration), any candidate matches
    for backwards compatibility.
    """
    if target_duration_sec <= 0:
        return True
    if candidate_duration_ms is None or isinstance(candidate_duration_ms, bool):
        return False
    try:
        cand_sec = float(candidate_duration_ms) / 1000.0
    except (TypeError, ValueError):
        return False
    if cand_sec <= 0:
        return False
    return abs(cand_sec - float(target_duration_sec)) <= NETEASE_DURATION_TOLERANCE_S


def select_netease_song_id(
    songs: list[dict[str, Any]],
    target_duration_sec: int = 0,
) -> Any | None:
    """Pick the first NetEase song ID passing the ±5s duration sanity check."""
    if not isinstance(songs, list):
        return None
    for song in songs:
        if not isinstance(song, dict):
            continue
        song_id = song.get("id")
        if not song_id:
            continue
        if is_netease_duration_match(song.get("duration"), target_duration_sec):
            return song_id
    return None


def enrich_lrclib_payload(
    payload: dict[str, Any],
    clean_title: str,
    artist_name: str,
    primary_artist: str,
    duration_sec: int,
    *,
    netease_enrichment_enabled: bool,
    travel_mode: bool,
    fetch_netease_fn: Callable[..., dict[str, Any] | None],
) -> dict[str, Any]:
    """Optionally enrich an LRCLIB synced payload with NetEase klyric/tlyric/romalrc.

    Per Phase 55 D-03:
    - Disabled by default (`netease_enrichment_enabled=False`).
    - Bypassed when `travel_mode=True`.
    - Only triggers when LRCLIB returned synced lyrics lacking both klyric and tlyric.
    - Caller's `fetch_netease_fn` enforces the `netease_api` CircuitBreaker and ±5s check.
    """
    if not netease_enrichment_enabled or travel_mode:
        return payload
    if not isinstance(payload, dict) or not payload.get("synced_lyrics"):
        return payload
    if payload.get("klyric") or payload.get("tlyric"):
        return payload

    ne_res = fetch_netease_fn(clean_title, artist_name, duration_sec)
    if not ne_res and primary_artist != artist_name:
        ne_res = fetch_netease_fn(clean_title, primary_artist, duration_sec)
    if not isinstance(ne_res, dict):
        return payload

    merged = dict(payload)
    for field in ("klyric", "tlyric", "romalrc"):
        val = ne_res.get(field)
        if isinstance(val, str) and val.strip() and not merged.get(field):
            merged[field] = val
    return merged
