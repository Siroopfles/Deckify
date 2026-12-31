"""LRCLIB and fallback lyrics fetching, caching, parsing, and sanitization."""

import contextlib
import hashlib
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import OrderedDict
from pathlib import Path

from py_modules.core.circuit_breaker import get_breaker
from py_modules.core.config import _API_SSL_CTX, DECK_HOME, SPOTIFY_CDP_PORT
from py_modules.core.decky_shim import decky
from py_modules.core.paths import resolve_safe_cache_path
from py_modules.features.romanize import enrich_lyrics_lines
from py_modules.integrations.spotify.lyrics_enrichment import (
    enrich_lrclib_payload,
    select_netease_song_id,
)

LYRICS_CACHE_DIR = os.path.join(DECK_HOME, ".cache", "deckify", "lyrics")
MAX_LYRICS_BYTES = 2 * 1024 * 1024
MAX_ERROR_BYTES = 64 * 1024


def _read_bounded(resp, max_bytes: int) -> bytes:
    data = resp.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError(f"Response exceeded {max_bytes} byte limit")
    return data


def _call_client(name: str, default):
    mod = sys.modules.get("py_modules.integrations.spotify.client")
    return getattr(mod, name, default) if mod is not None else default


def _lyrics_cache_dir() -> str:
    return _call_client("LYRICS_CACHE_DIR", LYRICS_CACHE_DIR)


def _resolve_safe_cache_path(*args, **kwargs):
    return _call_client("resolve_safe_cache_path", resolve_safe_cache_path)(*args, **kwargs)


def _default__urlopen_no_redirect(req, timeout: float):
    from py_modules.integrations.spotify.client import _NoRedirectHandler

    ssl_ctx = _call_client("_API_SSL_CTX", _API_SSL_CTX)
    opener = urllib.request.build_opener(
        urllib.request.HTTPSHandler(context=ssl_ctx),
        _NoRedirectHandler(),
    )
    return opener.open(req, timeout=timeout)


_LYRICS_CACHE: OrderedDict[str, dict] = OrderedDict()
_LYRICS_CACHE_LOCK = threading.Lock()
_CACHE_LOCK = _LYRICS_CACHE_LOCK  # Backwards-compatible alias for legacy callers/tests
_CACHE_MAX_ENTRIES = 100
_LYRICS_CACHE_TTL_S = 3600.0
_LRCLIB_USER_AGENT = "Deckify/0.3.0 (https://github.com/Siroopfles/Deckify)"
_LRC_TIMESTAMP_LINE_RE = re.compile(r"^\s*(?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+")
_LRC_META_TAG_RE = re.compile(r"^\[([a-zA-Z0-9_-]+):(.*)\]$")


def _sanitize_lrc_segment(value: str, max_len: int = 60) -> str:
    """Sanitize artist/title segment for safe cross-platform .lrc filenames."""
    if not value or not isinstance(value, str):
        return "Unknown"
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', " ", value)
    cleaned = re.sub(r"\s+", " ", cleaned).strip().strip(".")
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].strip().strip(".")
    return cleaned or "Unknown"


def _sanitize_track_id(track_id: str, artist: str, clean_title: str) -> str:
    """Restrict track_id to [A-Za-z0-9_-] or fall back to deterministic sha256 prefix."""
    raw = str(track_id or "").strip()
    safe = re.sub(r"[^A-Za-z0-9_-]", "", raw)
    if safe:
        return safe[:64]
    digest_input = f"{(artist or '').strip().lower()}::{(clean_title or '').strip().lower()}"
    return hashlib.sha256(digest_input.encode("utf-8")).hexdigest()[:16]


def _is_safe_lrc_path(target: str) -> bool:
    """Ensure target path resolves strictly inside LYRICS_CACHE_DIR."""
    try:
        target_path = Path(target)
        if target_path.parent.resolve() != Path(_lyrics_cache_dir()).resolve():
            return False
        _resolve_safe_cache_path(_lyrics_cache_dir(), target_path.name)
        return True
    except (OSError, ValueError):
        return False


def _find_lrc_by_track_id(safe_id: str) -> str | None:
    """Locate an existing [{safe_id}].lrc file inside LYRICS_CACHE_DIR."""
    if not safe_id or not os.path.isdir(_lyrics_cache_dir()):
        return None
    suffix = f"[{safe_id}].lrc"
    try:
        with os.scandir(_lyrics_cache_dir()) as entries:
            for entry in entries:
                if entry.is_file(follow_symlinks=False) and entry.name.endswith(suffix):
                    try:
                        return str(_resolve_safe_cache_path(_lyrics_cache_dir(), entry.name))
                    except ValueError:
                        continue
    except Exception:
        return None
    return None


def _format_lrc_content(
    title: str,
    artist: str,
    source: str,
    synced_lyrics: str | None,
    plain_lyrics: str | None,
    romalrc: str = "",
    klyric: str = "",
    tlyric: str = "",
) -> str:
    """Serialize lyrics payload into human-readable .lrc format with metadata tags."""
    safe_ti = re.sub(r"[\r\n\[\]]", " ", title or "").strip()
    safe_ar = re.sub(r"[\r\n\[\]]", " ", artist or "").strip()
    safe_src = re.sub(r"[\r\n\[\]]", " ", source or "Unknown").strip()
    is_synced = bool(synced_lyrics and synced_lyrics.strip())
    body = (synced_lyrics if is_synced else plain_lyrics) or ""
    lines = [
        f"[ti:{safe_ti}]",
        f"[ar:{safe_ar}]",
        f"[deckify-source:{safe_src}]",
        f"[deckify-synced:{1 if is_synced else 0}]",
    ]
    if romalrc and isinstance(romalrc, str) and romalrc.strip():
        lines.append(f"[deckify-romalrc:{json.dumps(romalrc)}]")
    if klyric and isinstance(klyric, str) and klyric.strip():
        lines.append(f"[deckify-klyric:{json.dumps(klyric)}]")
    if tlyric and isinstance(tlyric, str) and tlyric.strip():
        lines.append(f"[deckify-tlyric:{json.dumps(tlyric)}]")
    lines.extend(
        [
            "",
            body.rstrip("\r\n"),
            "",
        ]
    )
    return "\n".join(lines)


def _parse_lrc_content(raw_text: str) -> dict | None:
    """Parse an .lrc file back into a Deckify lyrics response dictionary."""
    if not raw_text or not isinstance(raw_text, str):
        return None
    source = "Cached"
    synced_flag: bool | None = None
    romalrc = ""
    klyric = ""
    tlyric = ""
    body_lines: list[str] = []

    for line in raw_text.splitlines():
        stripped = line.strip()
        if not body_lines and not stripped:
            continue
        meta_match = _LRC_META_TAG_RE.match(stripped)
        if meta_match and not _LRC_TIMESTAMP_LINE_RE.match(stripped):
            tag_key = meta_match.group(1).lower()
            tag_val = meta_match.group(2).strip()
            if tag_key == "deckify-source" and tag_val:
                source = tag_val
            elif tag_key == "deckify-synced":
                synced_flag = tag_val == "1"
            elif tag_key == "deckify-romalrc" and tag_val:
                try:
                    decoded = json.loads(tag_val)
                    if isinstance(decoded, str):
                        romalrc = decoded
                except Exception as _exc:
                    decky.logger.debug(f"[client:503] suppressed error: {_exc}")
            elif tag_key == "deckify-klyric" and tag_val:
                try:
                    decoded = json.loads(tag_val)
                    if isinstance(decoded, str):
                        klyric = decoded
                except Exception as _exc:
                    decky.logger.debug(f"[client:510] suppressed error: {_exc}")
            elif tag_key == "deckify-tlyric" and tag_val:
                try:
                    decoded = json.loads(tag_val)
                    if isinstance(decoded, str):
                        tlyric = decoded
                except Exception as _exc:
                    decky.logger.debug(f"[client:517] suppressed error: {_exc}")
            continue
        body_lines.append(line)

    body = "\n".join(body_lines).strip()
    if not body:
        return None

    has_timestamps = any(_LRC_TIMESTAMP_LINE_RE.match(ln) for ln in body_lines)
    is_synced = synced_flag if synced_flag is not None else has_timestamps

    if is_synced:
        plain_lines = [_LRC_TIMESTAMP_LINE_RE.sub("", ln).strip() for ln in body_lines]
        plain_text = "\n".join(ln for ln in plain_lines if ln) or None
        return {
            "ok": True,
            "synced_lyrics": body,
            "plain_lyrics": plain_text,
            "source": source,
            "romalrc": romalrc,
            "klyric": klyric,
            "tlyric": tlyric,
            "cached": True,
        }
    return {
        "ok": True,
        "synced_lyrics": None,
        "plain_lyrics": body,
        "source": source,
        "romalrc": romalrc,
        "klyric": klyric,
        "tlyric": tlyric,
        "cached": True,
    }


def _clear_lyrics_cache() -> None:
    """Clear in-memory and on-disk (.lrc and legacy .json) lyrics cache."""
    with _LYRICS_CACHE_LOCK:
        _LYRICS_CACHE.clear()
        if os.path.isdir(_lyrics_cache_dir()):
            try:
                with os.scandir(_lyrics_cache_dir()) as entries:
                    for f in entries:
                        if f.is_file() and (f.name.endswith(".lrc") or f.name.endswith(".json")):
                            with contextlib.suppress(OSError):
                                os.remove(f.path)
            except Exception as _exc:
                decky.logger.debug(f"[client:565] suppressed error: {_exc}")


def _get_cached_lyrics(key: str) -> dict | None:
    now = time.time()
    with _LYRICS_CACHE_LOCK:
        if key in _LYRICS_CACHE:
            entry = _LYRICS_CACHE[key]
            cached_at = entry.get("_cached_at", now)
            if (now - cached_at) >= _LYRICS_CACHE_TTL_S:
                del _LYRICS_CACHE[key]
            else:
                _LYRICS_CACHE.move_to_end(key)
                hit = {k: v for k, v in entry.items() if k != "_cached_at"}
                hit["cached"] = True
                return hit

        disk_file = _find_lrc_by_track_id(key)
        if disk_file:
            try:
                with open(disk_file, encoding="utf-8") as f:
                    parsed = _parse_lrc_content(f.read())
                if parsed:
                    stored = dict(parsed)
                    stored["_cached_at"] = now
                    _LYRICS_CACHE[key] = stored
                    _LYRICS_CACHE.move_to_end(key)
                    while len(_LYRICS_CACHE) > _CACHE_MAX_ENTRIES:
                        _LYRICS_CACHE.popitem(last=False)
                    return dict(parsed)
            except Exception as _exc:
                decky.logger.debug(f"[client:596] suppressed error: {_exc}")
    return None


def _put_cached_lyrics(
    key: str,
    data: dict,
    artist: str = "",
    title: str = "",
) -> None:
    if not isinstance(data, dict) or not data.get("ok"):
        return
    if not data.get("synced_lyrics") and not data.get("plain_lyrics"):
        return

    with _LYRICS_CACHE_LOCK:
        stored = dict(data)
        stored["cached"] = False
        stored["_cached_at"] = time.time()
        _LYRICS_CACHE[key] = stored
        _LYRICS_CACHE.move_to_end(key)
        while len(_LYRICS_CACHE) > _CACHE_MAX_ENTRIES:
            _LYRICS_CACHE.popitem(last=False)

        try:
            os.makedirs(_lyrics_cache_dir(), exist_ok=True)
            safe_artist = _sanitize_lrc_segment(artist)
            safe_title = _sanitize_lrc_segment(title)
            filename = f"{safe_artist} - {safe_title} [{key}].lrc"
            try:
                target = str(_resolve_safe_cache_path(_lyrics_cache_dir(), filename))
            except ValueError:
                return

            suffix = f"[{key}].lrc"
            with os.scandir(_lyrics_cache_dir()) as entries:
                for entry in entries:
                    if entry.is_file(follow_symlinks=False) and entry.name.endswith(suffix):
                        try:
                            entry_target = str(_resolve_safe_cache_path(_lyrics_cache_dir(), entry.name))
                        except ValueError:
                            continue
                        if entry_target != target:
                            with contextlib.suppress(OSError):
                                os.remove(entry_target)

            lrc_text = _format_lrc_content(
                title=title,
                artist=artist,
                source=str(data.get("source") or "Unknown"),
                synced_lyrics=data.get("synced_lyrics"),
                plain_lyrics=data.get("plain_lyrics"),
                romalrc=str(data.get("romalrc") or ""),
                klyric=str(data.get("klyric") or ""),
                tlyric=str(data.get("tlyric") or ""),
            )
            tmp_path = f"{target}.{os.getpid()}.tmp"
            with open(tmp_path, "w", encoding="utf-8") as f:
                f.write(lrc_text)
            os.replace(tmp_path, target)
        except Exception as _exc:
            decky.logger.debug(f"[client:657] suppressed error: {_exc}")


def _sanitize_track_title(title: str) -> str:
    """Sanitize track title by stripping remaster, feat, edition, live, and version descriptors."""
    if not title:
        return ""
    cleaned = title
    # 1. Strip parenthesized or bracketed feat/ft/featuring/with
    cleaned = re.sub(
        r"\s*[\(\[](?:feat\.?|ft\.?|featuring|with)\b[^\)\]]*[\)\]]",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    # 2. Strip parenthesized or bracketed descriptors
    cleaned = re.sub(
        r"\s*[\(\[](?:(?:(?:\d{4}(?:\s*-\s*\d{4})?\s+)?remaster(?:ed)?(?:\s+version)?|remastered(?:\s+\d{4})?)|deluxe(?: edition)?|anniversary(?: edition)?|\d+(?:th|st|nd|rd)\s+anniversary(?: edition)?|bonus(?: track)?|live\b[^\)\]]*|radio edit|edit|single|version|mix|original mix|mono|stereo|re-recorded|expanded|acoustic|instrumental|explicit|clean|\d{4}\s+mix)[^\)\]]*[\)\]]",  # noqa: E501
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    # 3. Strip trailing ' - feat / ft / featuring / with ...' or inline ' feat. / ft. ...'
    cleaned = re.sub(
        r"\s*-\s*(?:feat\.?|ft\.?|featuring|with)\b.*$",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r"\s+(?:feat\.?|ft\.?)\s+.+$",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    # 4. Strip trailing hyphen descriptors
    cleaned = re.sub(
        r"\s*-\s*(?:(?:\d{4}(?:\s*-\s*\d{4})?\s+)?remaster(?:ed)?(?:\s+version)?|remastered(?:\s+\d{4})?|deluxe(?: edition)?|anniversary(?: edition)?|\d+(?:th|st|nd|rd)\s+anniversary(?: edition)?|bonus(?: track)?|live\b.*|radio edit|single(?: version)?|album version|original mix|\d{4}\s+mix|mono\b.*|stereo\b.*|re-recorded|acoustic|instrumental).*$",  # noqa: E501
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned if cleaned else title


def _rank_candidate(item: dict, clean_title: str, artist: str, target_duration: int) -> int:
    """Score search candidate based on lyrics presence, title/artist match, and duration proximity."""
    synced = item.get("syncedLyrics")
    plain = item.get("plainLyrics")
    inst = item.get("instrumental", False)
    if not synced and not plain and not inst:
        return -1
    score = 0
    if synced:
        score += 1000
    elif plain:
        score += 500
    elif inst:  # pragma: no branch -- inst guaranteed truthy after line 392
        score += 200

    c_title = (item.get("trackName") or item.get("name") or "").lower().strip()
    c_artist = (item.get("artistName") or "").lower().strip()
    t_clean = clean_title.lower().strip()
    a_clean = artist.lower().strip()

    if c_title == t_clean:
        score += 300
    elif t_clean in c_title or c_title in t_clean:
        score += 100

    if a_clean in c_artist or c_artist in a_clean:
        score += 200

    dur = item.get("duration") or 0
    if target_duration > 0 and dur > 0:
        diff = abs(dur - target_duration)
        score -= min(int(diff), 200)

    return score


def _http_lrclib_request(endpoint: str, params: dict, timeout: float = 3.5):
    """Execute HTTP GET to LRCLIB API with CircuitBreaker and error handling."""
    breaker = get_breaker("lrclib")
    if not breaker.allow_request():
        return None
    qs = urllib.parse.urlencode(params)
    url = f"https://lrclib.net{endpoint}?{qs}"
    req = urllib.request.Request(url, headers={"User-Agent": _LRCLIB_USER_AGENT})
    probe_settled = False
    try:
        with _call_client("_urlopen_no_redirect", _default__urlopen_no_redirect)(req, timeout=timeout) as resp:  # nosec B310 - constant https://lrclib.net URL
            raw = _read_bounded(resp, _call_client("MAX_LYRICS_BYTES", MAX_LYRICS_BYTES)).decode("utf-8")
            data = json.loads(raw)
            breaker.record_success()
            probe_settled = True
            return data
    except urllib.error.HTTPError as e:
        if e.code == 429:
            raw_retry = e.headers.get("Retry-After", 5) if e.headers else 5
            try:
                retry_after = max(1.0, float(raw_retry))
            except (TypeError, ValueError):
                retry_after = 5.0
            breaker.record_failure(retry_after_s=min(60.0, retry_after))
            probe_settled = True
            decky.logger.warning("LRCLIB rate limit exceeded (429); backing off %.1fs", min(60.0, retry_after))
            return None
        if e.code >= 500:
            breaker.record_failure()
            probe_settled = True
            return None
        # Non-429, non-5xx HTTP errors (including 404) confirm LRCLIB is reachable.
        breaker.record_success()
        probe_settled = True
        return None
    except Exception:
        breaker.record_failure()
        probe_settled = True
        return None
    finally:
        if not probe_settled:
            breaker.release_probe()


# 1. Spotify CDP Native Lyrics
def _impl__fetch_spotify_cdp_lyrics() -> dict | None:
    try:
        from py_modules.domains.audio.engine import _cdp_evaluate

        expr = """
        (async () => {
          try {
            const lines = Array.from(
              document.querySelectorAll('[data-testid="lyrics-line"], .lyrics-lyricsContent-lyric')
            );
            if (!lines || lines.length === 0) return null;
            const text = lines.map(el => el.textContent.trim()).filter(Boolean).join('\\n');
            if (text) {
              return { plainLyrics: text, syncedLyrics: null };
            }
          } catch {}
          return null;
        })()
        """
        val = _cdp_evaluate(expr, port=SPOTIFY_CDP_PORT, timeout=2.5)
        if isinstance(val, dict) and (val.get("syncedLyrics") or val.get("plainLyrics")):
            return val
    except Exception as _exc:
        decky.logger.debug(f"[client:797] suppressed error: {_exc}")
    return None


# 3. NetEase Cloud Music API
def _impl__fetch_netease_lyrics(clean_title: str, artist: str, target_duration_sec: int = 0) -> dict | None:
    breaker = get_breaker("netease_api")
    if not breaker.allow_request():
        return None
    try:
        query = urllib.parse.quote(f"{clean_title} {artist}".strip(), safe="")
        search_url = f"https://music.163.com/api/search/get/web?s={query}&type=1&offset=0&total=true&limit=5"
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",  # noqa: E501
            "Referer": "https://music.163.com",
        }
        req = urllib.request.Request(search_url, headers=headers)
        with _call_client("_urlopen_no_redirect", _default__urlopen_no_redirect)(req, timeout=3.5) as resp:  # nosec B310 - constant https://music.163.com URL, context=_API_SSL_CTX
            data = json.loads(_read_bounded(resp, MAX_LYRICS_BYTES).decode("utf-8", errors="ignore"))

        songs = data.get("result", {}).get("songs", [])
        song_id = select_netease_song_id(songs, target_duration_sec)
        if not song_id:
            breaker.record_success()
            return None

        lyric_url = f"https://music.163.com/api/song/lyric?os=pc&id={song_id}&lv=-1&kv=-1&tv=-1&rv=-1"
        l_req = urllib.request.Request(lyric_url, headers=headers)
        with _call_client("_urlopen_no_redirect", _default__urlopen_no_redirect)(l_req, timeout=3.5) as l_resp:  # nosec B310 - constant https://music.163.com URL, context=_API_SSL_CTX
            l_data = json.loads(_read_bounded(l_resp, MAX_LYRICS_BYTES).decode("utf-8", errors="ignore"))

        breaker.record_success()
        lrc_text = (l_data.get("lrc") or {}).get("lyric", "")
        if not lrc_text:
            return None
        romalrc = (l_data.get("romalrc") or {}).get("lyric", "")
        klyric = (l_data.get("klyric") or {}).get("lyric", "")
        tlyric = (l_data.get("tlyric") or {}).get("lyric", "")
        is_synced = bool(re.search(r"\[\d{2}:\d{2}\.\d{2,3}\]", lrc_text))
        return {
            "syncedLyrics": lrc_text if is_synced else None,
            "plainLyrics": None if is_synced else lrc_text,
            "romalrc": romalrc,
            "klyric": klyric,
            "tlyric": tlyric,
        }
    except Exception:
        breaker.record_failure()
        return None


# 4. Musixmatch LRC fallback
def _impl__fetch_musixmatch_lyrics(clean_title: str, artist: str) -> dict | None:
    try:
        # Query public lyrics proxy
        q = urllib.parse.urlencode({"track_name": clean_title, "artist_name": artist})
        url = f"https://api.textyl.co/api/lyrics?{q}"
        req = urllib.request.Request(url, headers={"User-Agent": _LRCLIB_USER_AGENT})
        with _call_client("_urlopen_no_redirect", _default__urlopen_no_redirect)(req, timeout=3.5) as resp:  # nosec B310 - constant https://api.textyl.co URL
            data = json.loads(_read_bounded(resp, MAX_LYRICS_BYTES).decode("utf-8", errors="ignore"))
        if isinstance(data, list) and data:
            # Array of {time: seconds, text: string}
            lines = []
            for item in data:
                t = float(item.get("time", 0))
                m = int(t // 60)
                s = int(t % 60)
                ms = int((t - int(t)) * 100)
                lines.append(f"[{m:02d}:{s:02d}.{ms:02d}]{item.get('text', '')}")
            if lines:  # pragma: no branch -- lines non-empty when data non-empty
                return {"syncedLyrics": "\n".join(lines), "plainLyrics": None}
    except Exception as _exc:
        decky.logger.debug(f"[client:874] suppressed error: {_exc}")
    return None


# 5. Plain-text fallback (lyrics.ovh)
def _impl__fetch_plain_lyrics_fallback(clean_title: str, artist: str) -> dict | None:
    try:
        a_enc = urllib.parse.quote(artist, safe="")
        t_enc = urllib.parse.quote(clean_title, safe="")
        url = f"https://api.lyrics.ovh/v1/{a_enc}/{t_enc}"
        req = urllib.request.Request(url, headers={"User-Agent": _LRCLIB_USER_AGENT})
        with _call_client("_urlopen_no_redirect", _default__urlopen_no_redirect)(req, timeout=3.5) as resp:  # nosec B310 - constant https://api.lyrics.ovh URL
            data = json.loads(_read_bounded(resp, MAX_LYRICS_BYTES).decode("utf-8", errors="ignore"))
        lyrics = data.get("lyrics")
        if lyrics and lyrics.strip():
            return {"syncedLyrics": None, "plainLyrics": lyrics.strip()}
    except Exception as _exc:
        decky.logger.debug(f"[client:891] suppressed error: {_exc}")
    return None


def _fetch_lyrics_sync(
    track_name: str,
    artist_name: str,
    duration_sec: int = 0,
    provider_offset: int = 0,
    track_id: str = "",
    force_refresh: bool = False,
    *args,
    netease_enrichment_enabled: bool = False,
    travel_mode: bool = False,
    **kwargs,
) -> dict:
    """Multi-source lyrics waterfall with 5 tiers, provider offset, and .lrc disk caching."""
    t_name = (track_name or "").strip()
    a_name = (artist_name or "").strip()
    if not t_name or not a_name:
        return {"ok": False, "error": "Missing query"}

    try:
        dur_sec = int(float(duration_sec or 0))
    except (ValueError, TypeError):
        dur_sec = 0

    clean_title = _sanitize_track_title(t_name)
    primary_artist = a_name.split(",")[0].strip() if "," in a_name else a_name
    safe_id = _sanitize_track_id(track_id, a_name, clean_title)

    def _attach_romanization(payload: dict) -> dict:
        enriched = enrich_lyrics_lines(
            payload.get("synced_lyrics"),
            payload.get("plain_lyrics"),
            str(payload.get("romalrc") or ""),
        )
        payload["romanized_lines"] = enriched["romanized_lines"]
        payload["romanized_plain"] = enriched["romanized_plain"]
        return payload

    if provider_offset == 0 and not force_refresh:
        cached = _get_cached_lyrics(safe_id)
        if cached is not None:
            return _attach_romanization(cached)

    def _cache_and_return(payload: dict) -> dict:
        payload["cached"] = False
        _put_cached_lyrics(safe_id, payload, artist=a_name, title=clean_title)
        return _attach_romanization(payload)

    # Waterfall Providers
    # 0: Spotify CDP
    # 1: LRCLIB
    # 2: NetEase
    # 3: Musixmatch
    # 4: Lyrics.ovh

    # Step 1: Spotify Native CDP
    if provider_offset <= 0:
        cdp_res = _call_client("_fetch_spotify_cdp_lyrics", _default__fetch_spotify_cdp_lyrics)()
        if cdp_res and (cdp_res.get("syncedLyrics") or cdp_res.get("plainLyrics")):
            return _cache_and_return(
                {
                    "ok": True,
                    "synced_lyrics": cdp_res.get("syncedLyrics"),
                    "plain_lyrics": cdp_res.get("plainLyrics"),
                    "source": "Spotify",
                }
            )

    # Step 2: LRCLIB
    if provider_offset <= 1:

        def _try_get_lrclib(title: str, artist: str, dur: int) -> dict | None:
            p = {"track_name": title, "artist_name": artist}
            if dur > 0:
                p["duration"] = dur
            data = _http_lrclib_request("/api/get", p)
            if isinstance(data, dict) and (
                data.get("syncedLyrics") or data.get("plainLyrics") or data.get("instrumental")
            ):
                return data
            return None

        def _try_search_lrclib(query_params: dict) -> dict | None:
            data = _http_lrclib_request("/api/search", query_params)
            if isinstance(data, list) and data:
                best = None
                best_score = -1
                for item in data:
                    score = _rank_candidate(item, clean_title, a_name, dur_sec)
                    if score > best_score:
                        best_score = score
                        best = item
                if best and best_score >= 0:
                    return best
            return None

        lrclib_item = None
        if dur_sec > 0:
            lrclib_item = _try_get_lrclib(clean_title, a_name, dur_sec)
            if not lrclib_item and primary_artist != a_name:
                lrclib_item = _try_get_lrclib(clean_title, primary_artist, dur_sec)

        if not lrclib_item:
            lrclib_item = _try_get_lrclib(clean_title, a_name, 0)
            if not lrclib_item and primary_artist != a_name:
                lrclib_item = _try_get_lrclib(clean_title, primary_artist, 0)

        if not lrclib_item:
            lrclib_item = _try_search_lrclib({"q": f"{clean_title} {a_name}".strip()})

        if not lrclib_item and clean_title != t_name:
            lrclib_item = _try_get_lrclib(t_name, a_name, 0) or _try_search_lrclib({"q": f"{t_name} {a_name}".strip()})

        if lrclib_item and (
            lrclib_item.get("syncedLyrics") or lrclib_item.get("plainLyrics") or lrclib_item.get("instrumental")
        ):
            synced = lrclib_item.get("syncedLyrics")
            plain = lrclib_item.get("plainLyrics")
            if not synced and not plain and lrclib_item.get("instrumental"):
                plain = "♪ Instrumental ♪"
            payload = {
                "ok": True,
                "synced_lyrics": synced,
                "plain_lyrics": plain,
                "source": "LRCLIB",
            }
            payload = enrich_lrclib_payload(
                payload,
                clean_title,
                a_name,
                primary_artist,
                dur_sec,
                netease_enrichment_enabled=bool(netease_enrichment_enabled),
                travel_mode=bool(travel_mode),
                fetch_netease_fn=_call_client("_fetch_netease_lyrics", _default__fetch_netease_lyrics),
            )
            return _cache_and_return(payload)

    # Step 3: NetEase Cloud Music
    if provider_offset <= 2:
        ne_res = _call_client("_fetch_netease_lyrics", _default__fetch_netease_lyrics)(clean_title, a_name)
        if not ne_res and primary_artist != a_name:
            ne_res = _call_client("_fetch_netease_lyrics", _default__fetch_netease_lyrics)(clean_title, primary_artist)
        if ne_res and (ne_res.get("syncedLyrics") or ne_res.get("plainLyrics")):
            return _cache_and_return(
                {
                    "ok": True,
                    "synced_lyrics": ne_res.get("syncedLyrics"),
                    "plain_lyrics": ne_res.get("plainLyrics"),
                    "source": "NetEase",
                    "romalrc": ne_res.get("romalrc", ""),
                    "klyric": ne_res.get("klyric", ""),
                    "tlyric": ne_res.get("tlyric", ""),
                }
            )

    # Step 4: Musixmatch fallback
    if provider_offset <= 3:
        mm_res = _call_client("_fetch_musixmatch_lyrics", _default__fetch_musixmatch_lyrics)(clean_title, a_name)
        if not mm_res and primary_artist != a_name:
            mm_res = _call_client("_fetch_musixmatch_lyrics", _default__fetch_musixmatch_lyrics)(
                clean_title, primary_artist
            )
        if mm_res and (mm_res.get("syncedLyrics") or mm_res.get("plainLyrics")):
            return _cache_and_return(
                {
                    "ok": True,
                    "synced_lyrics": mm_res.get("syncedLyrics"),
                    "plain_lyrics": mm_res.get("plainLyrics"),
                    "source": "Musixmatch",
                }
            )

    # Step 5: Plain-text fallback (Lyrics.ovh)
    ovh_res = _call_client("_fetch_plain_lyrics_fallback", _default__fetch_plain_lyrics_fallback)(
        clean_title, primary_artist
    )
    if ovh_res and ovh_res.get("plainLyrics"):
        return _cache_and_return(
            {
                "ok": True,
                "synced_lyrics": None,
                "plain_lyrics": ovh_res.get("plainLyrics"),
                "source": "Lyrics.ovh",
            }
        )

    return {"ok": False, "error": "Lyrics not found"}


_fetch_spotify_cdp_lyrics = _impl__fetch_spotify_cdp_lyrics
_fetch_netease_lyrics = _impl__fetch_netease_lyrics
_fetch_musixmatch_lyrics = _impl__fetch_musixmatch_lyrics
_fetch_plain_lyrics_fallback = _impl__fetch_plain_lyrics_fallback
_default__fetch_spotify_cdp_lyrics = _impl__fetch_spotify_cdp_lyrics
_default__fetch_netease_lyrics = _impl__fetch_netease_lyrics
_default__fetch_musixmatch_lyrics = _impl__fetch_musixmatch_lyrics
_default__fetch_plain_lyrics_fallback = _impl__fetch_plain_lyrics_fallback
