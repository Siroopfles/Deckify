"""Audio features waterfall service (SQLite -> Spotify -> optional ReccoBeats) and Key/Camelot mapping."""

from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from py_modules.core.config import _API_SSL_CTX
from py_modules.core.decky_shim import decky
from py_modules.core.storage import get_active_storage
from py_modules.integrations.spotify.client import (
    PRIORITY_BACKGROUND,
    SpotifyRateLimitError,
    _spotify_api_request,
)

TRACK_ID_RE = re.compile(r"^[A-Za-z0-9]{15,30}$")
SPOTIFY_CHUNK_SIZE = 100
RECCOBEATS_CHUNK_SIZE = 40
RECCOBEATS_API_URL = "https://api.reccobeats.com/v1/audio-features"
RECCOBEATS_TIMEOUT_S = 5.0
NEGATIVE_CACHE_TTL_S = 86400.0  # 24 hours
TOTAL_TIMEOUT_S = 10.0  # DOM-13: single monotonic deadline for the waterfall
_MAX_RESPONSE_BYTES = 1_000_000


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """DOM-13: refuse every redirect -- ReccoBeats must answer directly.

    Following a 3xx could aim the request (and its track IDs) at an
    arbitrary internal/external host (SSRF) or downgrade https to http.
    """

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001
        raise urllib.error.HTTPError(
            req.full_url, code, f"Redirect to {newurl!r} blocked", headers, fp
        )


def _open_reccobeats(req, timeout: float):
    """Open the constant ReccoBeats HTTPS URL with redirects blocked."""
    opener = urllib.request.build_opener(
        _NoRedirectHandler(),
        urllib.request.HTTPSHandler(context=_API_SSL_CTX),
    )
    return opener.open(req, timeout=timeout)

_STANDARD_PITCH_NAMES = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")

_CAMELOT_MAJOR = {
    0: "8B",
    1: "3B",
    2: "10B",
    3: "5B",
    4: "12B",
    5: "7B",
    6: "2B",
    7: "9B",
    8: "4B",
    9: "11B",
    10: "6B",
    11: "1B",
}

_CAMELOT_MINOR = {
    0: "5A",
    1: "12A",
    2: "7A",
    3: "2A",
    4: "9A",
    5: "4A",
    6: "11A",
    7: "6A",
    8: "1A",
    9: "8A",
    10: "3A",
    11: "10A",
}


def format_musical_key(
    pitch_class: int | None,
    mode: int | None,
    notation: str = "standard",
) -> str | None:
    """Format Spotify pitch_class (0-11) and mode (1=major, 0=minor) as standard or Camelot key."""
    if pitch_class is None or mode is None:
        return None
    try:
        pc = int(pitch_class)
        md = int(mode)
    except (TypeError, ValueError):
        return None
    if pc < 0 or pc > 11 or md not in (0, 1):
        return None

    norm_notation = str(notation or "standard").strip().lower()
    if norm_notation == "camelot":
        return _CAMELOT_MAJOR[pc] if md == 1 else _CAMELOT_MINOR[pc]

    quality = "maj" if md == 1 else "min"
    return f"{_STANDARD_PITCH_NAMES[pc]} {quality}"


def _format_feature_entry(
    bpm: float | None,
    energy: float | None,
    pitch_class: int | None,
    mode: int | None,
    source: str,
) -> dict[str, Any]:
    return {
        "bpm": round(float(bpm), 1) if bpm is not None else None,
        "energy": round(float(energy), 3) if energy is not None else None,
        "pitch_class": int(pitch_class) if pitch_class is not None else None,
        "mode": int(mode) if mode is not None else None,
        "key_standard": format_musical_key(pitch_class, mode, "standard"),
        "key_camelot": format_musical_key(pitch_class, mode, "camelot"),
        "source": str(source or ""),
    }


def _safe_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _safe_int(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _normalize_track_ids(track_ids: list[str] | tuple[str, ...] | set[str]) -> list[str]:
    seen: set[str] = set()
    valid: list[str] = []
    for raw in track_ids or []:
        if not raw or not isinstance(raw, str):
            continue
        cleaned = raw.strip()
        if cleaned.startswith("spotify:track:"):
            cleaned = cleaned.split(":")[-1].strip()
        if cleaned not in seen and TRACK_ID_RE.match(cleaned):
            seen.add(cleaned)
            valid.append(cleaned)
    return valid


def _extract_spotify_id_from_href(href: Any) -> str | None:
    if not href or not isinstance(href, str):
        return None
    candidate = href.rstrip("/").split("/")[-1].strip()
    if "?" in candidate:
        candidate = candidate.split("?", 1)[0].strip()
    if TRACK_ID_RE.match(candidate):
        return candidate
    return None


def _fetch_reccobeats_chunk(
    chunk: list[str], timeout: float = RECCOBEATS_TIMEOUT_S
) -> tuple[dict[str, dict[str, Any]], bool]:
    """Fetch audio features for <=40 Spotify track IDs from ReccoBeats.

    Returns (found, completed): completed is False on transient failure
    (5xx/429/timeout/network/redirect/blocked or oversized body) so the
    caller must not write 24h negative-cache entries (DOM-13).
    """
    found: dict[str, dict[str, Any]] = {}
    if not chunk:
        return found, True
    if timeout <= 0:
        return found, False
    params = urllib.parse.urlencode({"ids": ",".join(chunk)})
    url = f"{RECCOBEATS_API_URL}?{params}"
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "User-Agent": "Deckify/1.0",
        },
        method="GET",
    )
    try:
        with _open_reccobeats(req, timeout=min(RECCOBEATS_TIMEOUT_S, timeout)) as resp:
            raw_bytes = resp.read(_MAX_RESPONSE_BYTES + 1)
            if len(raw_bytes) > _MAX_RESPONSE_BYTES:
                decky.logger.debug("ReccoBeats response too large; skipped")
                return found, False
            raw = raw_bytes.decode("utf-8", errors="ignore")
            payload = json.loads(raw) if raw else {}
    except Exception as exc:
        decky.logger.debug("ReccoBeats audio-features lookup skipped: %s", exc)
        return found, False

    items = payload.get("content") if isinstance(payload, dict) else None
    if not isinstance(items, list):
        return found, False

    allowed = set(chunk)
    for item in items:
        if not isinstance(item, dict):
            continue
        spotify_id = _extract_spotify_id_from_href(item.get("href"))
        if not spotify_id or spotify_id not in allowed:
            continue
        bpm = _safe_float(item.get("tempo"))
        energy = _safe_float(item.get("energy"))
        pitch_class = _safe_int(item.get("key"))
        mode = _safe_int(item.get("mode"))
        if bpm is None and energy is None and pitch_class is None:
            continue
        found[spotify_id] = {
            "track_id": spotify_id,
            "bpm": bpm,
            "energy": energy,
            "pitch_class": pitch_class,
            "mode": mode,
            "source": "reccobeats",
            "found": True,
        }
    return found, True


def get_audio_features(
    track_ids: list[str],
    allow_external_fallback: bool | None = None,
    *,
    token: str | None = None,
    plugin: Any = None,
    storage: Any = None,
) -> dict[str, Any]:
    """Resolve audio features via SQLite -> Spotify (<=100) -> optional ReccoBeats (<=40)."""
    valid_ids = _normalize_track_ids(track_ids)
    if not valid_ids:
        return {
            "ok": True,
            "features": {},
            "cached_count": 0,
            "total_count": 0,
        }

    store = storage if storage is not None else get_active_storage()
    now = time.time()
    features: dict[str, dict[str, Any]] = {}
    cached_count = 0
    missing_ids: list[str] = []

    cached_rows: dict[str, dict[str, Any]] = {}
    if store is not None and hasattr(store, "get_cached_audio_features"):
        try:
            cached_rows = store.get_cached_audio_features(valid_ids) or {}
        except Exception as exc:
            decky.logger.debug("audio_features cache read failed: %s", exc)
            cached_rows = {}

    for tid in valid_ids:
        row = cached_rows.get(tid)
        if row is not None:
            if row.get("found"):
                features[tid] = _format_feature_entry(
                    bpm=row.get("bpm"),
                    energy=row.get("energy"),
                    pitch_class=row.get("pitch_class"),
                    mode=row.get("mode"),
                    source=str(row.get("source") or "cache"),
                )
                cached_count += 1
                continue
            updated_at = _safe_float(row.get("updated_at")) or 0.0
            if (now - updated_at) < NEGATIVE_CACHE_TTL_S:
                continue
        missing_ids.append(tid)

    effective_token = token
    if effective_token is None and plugin is not None:
        effective_token = getattr(plugin, "_access_token", None)

    if allow_external_fallback is None:
        settings = getattr(plugin, "_settings", None) or {}
        external_enabled = bool(settings.get("audio_features_external_fallback", False))
    else:
        external_enabled = bool(allow_external_fallback)

    to_upsert: list[dict[str, Any]] = []
    attempted_remote = False
    # DOM-13: one monotonic deadline bounds the whole waterfall; a
    # transient failure anywhere suppresses 24h negative caching.
    deadline = time.monotonic() + TOTAL_TIMEOUT_S
    transient_failure = False

    # Tier 2: Spotify Web API (<=100 IDs per request, 403 handled silently)
    spotify_remaining: list[str] = list(missing_ids)
    if missing_ids and effective_token:
        attempted_remote = True
        spotify_hits: dict[str, dict[str, Any]] = {}
        spotify_forbidden = False
        for idx in range(0, len(missing_ids), SPOTIFY_CHUNK_SIZE):
            if time.monotonic() >= deadline:
                transient_failure = True
                break
            chunk = missing_ids[idx : idx + SPOTIFY_CHUNK_SIZE]
            try:
                data = _spotify_api_request(
                    "audio-features",
                    effective_token,
                    "GET",
                    {"ids": ",".join(chunk)},
                    priority=PRIORITY_BACKGROUND,
                )
            except urllib.error.HTTPError as exc:
                if exc.code == 403:
                    spotify_forbidden = True
                    break
                if exc.code not in (404, 410):
                    # 429/5xx/auth/etc. are transient: never poison the
                    # 24h negative cache because Spotify hiccuped.
                    transient_failure = True
                decky.logger.debug("Spotify audio-features HTTP %s", exc.code)
                break
            except SpotifyRateLimitError:
                transient_failure = True
                break
            except Exception as exc:
                transient_failure = True
                decky.logger.debug("Spotify audio-features request failed: %s", exc)
                break

            items = data.get("audio_features") if isinstance(data, dict) else None
            if not isinstance(items, list):
                continue
            for item in items:
                if not isinstance(item, dict):
                    continue
                tid = str(item.get("id") or "").strip()
                if not tid or not TRACK_ID_RE.match(tid):
                    continue
                bpm = _safe_float(item.get("tempo"))
                energy = _safe_float(item.get("energy"))
                pitch_class = _safe_int(item.get("key"))
                mode = _safe_int(item.get("mode"))
                if bpm is None and energy is None and pitch_class is None:
                    continue
                spotify_hits[tid] = {
                    "track_id": tid,
                    "bpm": bpm,
                    "energy": energy,
                    "pitch_class": pitch_class,
                    "mode": mode,
                    "source": "spotify",
                    "found": True,
                }

        for tid, row in spotify_hits.items():
            features[tid] = _format_feature_entry(
                bpm=row["bpm"],
                energy=row["energy"],
                pitch_class=row["pitch_class"],
                mode=row["mode"],
                source="spotify",
            )
            to_upsert.append(row)

        spotify_remaining = [tid for tid in missing_ids if tid not in spotify_hits]
        if spotify_forbidden and not external_enabled:
            # Skip caching negative entries when Spotify returned 403 and fallback is disabled,
            # so enabling external fallback later can immediately populate them.
            attempted_remote = False

    # Tier 3: Optional ReccoBeats external fallback (<=40 IDs per request, default OFF)
    reccobeats_hits: dict[str, dict[str, Any]] = {}
    if spotify_remaining and external_enabled:
        attempted_remote = True
        for idx in range(0, len(spotify_remaining), RECCOBEATS_CHUNK_SIZE):
            remaining_s = deadline - time.monotonic()
            if remaining_s <= 0:
                transient_failure = True
                break
            chunk = spotify_remaining[idx : idx + RECCOBEATS_CHUNK_SIZE]
            chunk_hits, completed = _fetch_reccobeats_chunk(chunk, timeout=remaining_s)
            if not completed:
                transient_failure = True
            reccobeats_hits.update(chunk_hits)

        for tid, row in reccobeats_hits.items():
            features[tid] = _format_feature_entry(
                bpm=row["bpm"],
                energy=row["energy"],
                pitch_class=row["pitch_class"],
                mode=row["mode"],
                source="reccobeats",
            )
            to_upsert.append(row)

    # Record negative-cache entries only for misses we actually attempted
    # remotely AND that completed without a transient failure (DOM-13):
    # a 503/timeout/redirect must not hide a track for 24 hours.
    if attempted_remote and not transient_failure:
        found_now = {row["track_id"] for row in to_upsert}
        for tid in missing_ids:
            if tid not in found_now:
                to_upsert.append(
                    {
                        "track_id": tid,
                        "source": "",
                        "bpm": None,
                        "energy": None,
                        "pitch_class": None,
                        "mode": None,
                        "found": False,
                    }
                )

    if to_upsert and store is not None and hasattr(store, "upsert_audio_features"):
        try:
            store.upsert_audio_features(to_upsert)
        except Exception as exc:
            decky.logger.debug("audio_features cache write failed: %s", exc)

    return {
        "ok": True,
        "features": features,
        "cached_count": cached_count,
        "total_count": len(valid_ids),
    }
