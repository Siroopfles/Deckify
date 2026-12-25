"""Radio waterfall synthesis and LRU radio cache."""

import threading
import time
import urllib.parse
from collections import OrderedDict
from dataclasses import dataclass, field

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.domains.playback.controls import play_tracks
from py_modules.integrations.cdp import cdp_fetch_station_radio_uris, is_spotify_client_running
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _spotify_api_request,
)

_RADIO_CACHE_LOCK = threading.Lock()
_RADIO_CACHE_TTL_S: float = 300.0
_RADIO_CACHE_MAX_SIZE: int = 32
_RADIO_CACHE: OrderedDict[tuple[str, str], tuple[float, list[str], str]] = OrderedDict()


def _reset_radio_cache() -> None:
    """Clear the in-memory start_radio URI cache (for tests)."""
    with _RADIO_CACHE_LOCK:
        _RADIO_CACHE.clear()


async def _try_cdp_station_radio(
    plugin,
    seed_type: str,
    seed_id: str,
    seed_uri: str = "",
) -> list[str]:
    """Tier 1 CDP station radio via cdp_bridge (0ms fast-fail when spotify_client is inactive)."""
    if (seed_type or "").strip().lower() not in ("track", "artist", "album"):
        return []
    if not is_spotify_client_running(plugin):
        return []
    try:
        uris = await _exec(cdp_fetch_station_radio_uris, seed_type, seed_id, seed_uri)
    except Exception as e:
        decky.logger.warning("_try_cdp_station_radio failed: %s", e)
        return []
    if not isinstance(uris, list):
        return []
    valid = [u for u in uris if isinstance(u, str) and u.startswith("spotify:track:")]
    return _dedupe_uris(valid)[:30]


def _dedupe_uris(uris: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for uri in uris:
        if isinstance(uri, str) and uri.strip() and uri not in seen:
            seen.add(uri)
            out.append(uri)
    return out


def _extract_seed_id(seed_id: str, seed_uri: str) -> str:
    raw = (seed_id or "").strip()
    if not raw and seed_uri:
        raw = seed_uri.strip()
    if raw.startswith("spotify:") and ":" in raw:
        raw = raw.split(":")[-1].strip()
    return raw


def _track_artist_key(track_dict: dict) -> str:
    """Return lowercased primary artist ID or name from a track dict."""
    if not isinstance(track_dict, dict):
        return ""
    artists = track_dict.get("artists")
    if isinstance(artists, list) and artists and isinstance(artists[0], dict):
        aid = artists[0].get("id")
        if isinstance(aid, str) and aid.strip():
            return aid.strip().lower()
        aname = artists[0].get("name")
        if isinstance(aname, str) and aname.strip():
            return aname.strip().lower()
    return ""


def _extract_track_pairs(items: list) -> list[tuple[str, str]]:
    """Extract (uri, artist_key) pairs from track or playlist-track wrapper items."""
    pairs: list[tuple[str, str]] = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        t = item.get("track") if isinstance(item.get("track"), dict) else item
        uri = t.get("uri")
        if isinstance(uri, str) and uri:
            pairs.append((uri, _track_artist_key(t)))
    return pairs


def _interleave_radio_mix(
    mix_tracks: list[tuple[str, str]],
    seed_artist_uris: list[str],
    seed_artist_keys: set[str],
    album_track_uris: list[str],
    norm_type: str,
) -> list[str]:
    """Interleave multi-artist mix tracks (2:1) with seed-artist tracks and cap single-artist dominance."""
    other_pool: list[tuple[str, str]] = []
    mix_seed_uris: list[str] = []
    for uri, art_key in mix_tracks:
        if art_key and art_key in seed_artist_keys:
            mix_seed_uris.append(uri)
        else:
            other_pool.append((uri, art_key))

    capped_other: list[str] = []
    overflow_other: list[str] = []
    artist_counts: dict[str, int] = {}
    for uri, art_key in other_pool:
        if art_key:
            count = artist_counts.get(art_key, 0)
            if count >= 4:
                overflow_other.append(uri)
                continue
            artist_counts[art_key] = count + 1
        capped_other.append(uri)

    seed_extras = album_track_uris if norm_type == "album" else []
    seed_pool = _dedupe_uris(seed_artist_uris + mix_seed_uris + seed_extras)

    synth_uris: list[str] = []
    o_idx = 0
    s_idx = 0
    while o_idx < len(capped_other) or s_idx < len(seed_pool):
        for _ in range(2):
            if o_idx < len(capped_other):
                synth_uris.append(capped_other[o_idx])
                o_idx += 1
        if s_idx < len(seed_pool):
            synth_uris.append(seed_pool[s_idx])
            s_idx += 1

    if len(_dedupe_uris(synth_uris)) < 15 and overflow_other:
        synth_uris.extend(overflow_other)

    return _dedupe_uris(synth_uris)


@dataclass
class _RadioState:
    """Mutable working state shared by the start_radio tier helpers."""

    norm_type: str
    clean_id: str
    safe_id: str
    norm_uri: str
    token: str
    resolved_artist_id: str
    resolved_artist_name: str
    resolved_seed_name: str
    album_track_uris: list[str] = field(default_factory=list)
    album_track_ids: list[str] = field(default_factory=list)
    mix_tracks: list[tuple[str, str]] = field(default_factory=list)
    seed_artist_uris: list[str] = field(default_factory=list)
    cached_art_info: dict | None = None


async def _api_get(st: _RadioState, path: str, params: dict | None = None):
    if params is None:
        return await _exec(_spotify_api_request, path, st.token, "GET")
    return await _exec(_spotify_api_request, path, st.token, "GET", params)


def _quote(value: str) -> str:
    return urllib.parse.quote(value.strip(), safe="")


def _valid_uris(tracks) -> list[str]:
    return [t["uri"] for t in tracks if isinstance(t, dict) and isinstance(t.get("uri"), str) and t.get("uri")]


def _lookup_radio_cache(radio_cache_key: tuple[str, str]) -> tuple[list[str], str]:
    """Return ``(candidate_uris, tier_used)`` from the LRU cache (empty when missing/expired)."""
    with _RADIO_CACHE_LOCK:
        cached_radio = _RADIO_CACHE.get(radio_cache_key)
        if cached_radio is not None:
            expires_at, cached_uris, cached_tier = cached_radio
            if time.monotonic() < expires_at and cached_uris:
                _RADIO_CACHE.move_to_end(radio_cache_key)
                return list(cached_uris), cached_tier or "cache"
            del _RADIO_CACHE[radio_cache_key]
    return [], ""


def _store_radio_cache(radio_cache_key: tuple[str, str], candidate_uris: list[str], tier_used: str) -> None:
    with _RADIO_CACHE_LOCK:
        _RADIO_CACHE[radio_cache_key] = (
            time.monotonic() + _RADIO_CACHE_TTL_S,
            list(candidate_uris),
            tier_used or "synthesis",
        )
        _RADIO_CACHE.move_to_end(radio_cache_key)
        while len(_RADIO_CACHE) > _RADIO_CACHE_MAX_SIZE:
            _RADIO_CACHE.popitem(last=False)


async def _tier1_cdp(plugin, st: _RadioState) -> list[str]:
    """Tier 1: CDP station radio hook."""
    try:
        tier1 = await _try_cdp_station_radio(plugin, st.norm_type, st.clean_id, st.norm_uri)
        if isinstance(tier1, list):
            return _dedupe_uris(tier1)
    except Exception as e:
        decky.logger.warning("start_radio Tier 1 CDP failed: %s", e)
    return []


async def _tier2_recommendations(st: _RadioState) -> list[str]:
    """Tier 2: Web API /v1/recommendations (fallthrough on 403/404/empty)."""
    try:
        rec_params: dict | None = None
        if st.norm_type == "track":
            rec_params = {"seed_tracks": st.clean_id, "limit": 25}
        elif st.norm_type == "artist":
            rec_params = {"seed_artists": st.clean_id, "limit": 25}
        elif st.norm_type == "album":
            alb_data = await _api_get(st, f"albums/{st.safe_id}/tracks", {"limit": 10})
            for item in (alb_data or {}).get("items", []) or []:
                if not isinstance(item, dict):
                    continue
                tid = item.get("id")
                turi = item.get("uri")
                if isinstance(tid, str) and tid:
                    st.album_track_ids.append(tid)
                if isinstance(turi, str) and turi:
                    st.album_track_uris.append(turi)
                if not st.resolved_artist_id and item.get("artists"):
                    first_art = item["artists"][0] if isinstance(item["artists"][0], dict) else {}
                    st.resolved_artist_id = first_art.get("id", "") or st.resolved_artist_id
                    st.resolved_artist_name = st.resolved_artist_name or first_art.get("name", "")
            if st.album_track_ids:
                rec_params = {"seed_tracks": ",".join(st.album_track_ids[:5]), "limit": 25}

        if rec_params:
            rec_data = await _api_get(st, "recommendations", rec_params)
            return _dedupe_uris(_valid_uris((rec_data or {}).get("tracks") or []))
    except SpotifyRateLimitError:
        raise
    except Exception as e:
        decky.logger.warning("start_radio Tier 2 recommendations failed: %s", e)
    return []


async def _tier3_track_lookup(st: _RadioState) -> None:
    """Resolve missing artist/seed names for a track seed."""
    if st.norm_type != "track" or (st.resolved_artist_id and st.resolved_artist_name):
        return
    try:
        t_info = await _api_get(st, f"tracks/{st.safe_id}")
        if isinstance(t_info, dict):
            st.resolved_seed_name = st.resolved_seed_name or (t_info.get("name") or "")
            artists = t_info.get("artists") or []
            if artists and isinstance(artists[0], dict):
                st.resolved_artist_id = st.resolved_artist_id or (artists[0].get("id") or "")
                st.resolved_artist_name = st.resolved_artist_name or (artists[0].get("name") or "")
    except SpotifyRateLimitError:
        raise
    except Exception as e:
        decky.logger.warning("start_radio Tier 3 track lookup failed: %s", e)


async def _tier3_playlist_search(st: _RadioState) -> None:
    """Step A: Radio/Mix playlist search."""
    if st.norm_type == "artist" or not st.resolved_seed_name:
        pl_query = f"{st.resolved_artist_name} radio".strip() if st.resolved_artist_name else ""
    else:
        pl_query = f"{st.resolved_seed_name} {st.resolved_artist_name} radio".strip()
    if not pl_query:
        return
    try:
        pl_data = await _api_get(st, "search", {"q": pl_query, "type": "playlist", "limit": 5})
        pl_items = [
            p
            for p in ((pl_data or {}).get("playlists", {}).get("items", []) or [])
            if isinstance(p, dict) and isinstance(p.get("id"), str) and p.get("id", "").strip()
        ]
        chosen_pl = next(
            (p for p in pl_items if any(kw in (p.get("name") or "").lower() for kw in ("radio", "mix"))),
            pl_items[0] if pl_items else None,
        )
        if chosen_pl:
            safe_pl_id = _quote(chosen_pl["id"])
            pl_tracks_data = await _api_get(st, f"playlists/{safe_pl_id}/tracks", {"limit": 10})
            st.mix_tracks.extend(_extract_track_pairs((pl_tracks_data or {}).get("items", [])))
            pl_total = (pl_tracks_data or {}).get("total")
            if len(st.mix_tracks) < 15 and isinstance(pl_total, int) and pl_total > 10:
                pl_page2 = await _api_get(st, f"playlists/{safe_pl_id}/tracks", {"limit": 10, "offset": 10})
                st.mix_tracks.extend(_extract_track_pairs((pl_page2 or {}).get("items", [])))
    except SpotifyRateLimitError:
        raise
    except Exception as e:
        decky.logger.warning("start_radio Tier 3 playlist radio failed: %s", e)


async def _tier3_broad_search(st: _RadioState) -> None:
    """Step B (part 1): broad multi-artist track search."""
    if (
        st.resolved_seed_name
        and st.resolved_artist_name
        and st.resolved_seed_name.lower() != st.resolved_artist_name.lower()
    ):
        broad_q = f"{st.resolved_seed_name} {st.resolved_artist_name}".strip()
    else:
        broad_q = (st.resolved_seed_name or st.resolved_artist_name).strip()
    if not broad_q:
        return
    try:
        broad_data = await _api_get(st, "search", {"q": broad_q, "type": "track", "limit": 10})
        st.mix_tracks.extend(_extract_track_pairs(((broad_data or {}).get("tracks") or {}).get("items", [])))
    except SpotifyRateLimitError:
        raise
    except Exception as e:
        decky.logger.warning("start_radio Tier 3 broad search failed: %s", e)


async def _tier3_genre_search(st: _RadioState) -> None:
    """Step B (part 2): genre-based multi-artist track search via the seed artist."""
    safe_art_id = _quote(st.resolved_artist_id)
    try:
        if st.cached_art_info is None:
            art_info = await _api_get(st, f"artists/{safe_art_id}")
            if isinstance(art_info, dict):
                st.cached_art_info = art_info
                if not st.resolved_artist_name:
                    st.resolved_artist_name = art_info.get("name", "") or ""
        genres = (st.cached_art_info or {}).get("genres") or []
        first_genre = next((g.strip() for g in genres if isinstance(g, str) and g.strip()), "")
        if first_genre:
            genre_data = await _api_get(st, "search", {"q": f"genre:{first_genre}", "type": "track", "limit": 10})
            st.mix_tracks.extend(_extract_track_pairs(((genre_data or {}).get("tracks") or {}).get("items", [])))
    except SpotifyRateLimitError:
        raise
    except Exception as e:
        decky.logger.warning("start_radio Tier 3 genre search failed: %s", e)


async def _tier3_top_tracks(st: _RadioState) -> None:
    """Step C (part 1): seed-artist top tracks, with artist-name lookup if that fails."""
    safe_art_id = _quote(st.resolved_artist_id)
    try:
        top_data = await _api_get(st, f"artists/{safe_art_id}/top-tracks")
        st.seed_artist_uris.extend(_valid_uris((top_data or {}).get("tracks") or []))
    except SpotifyRateLimitError:
        raise
    except Exception as e:
        decky.logger.warning("start_radio Tier 3 top-tracks failed: %s", e)
        if not st.resolved_artist_name and st.cached_art_info is None:
            try:
                art_info = await _api_get(st, f"artists/{safe_art_id}")
                if isinstance(art_info, dict):  # pragma: no branch -- CPython 3.11 arc quirk; false tested in test_py_r12_100.py
                    st.cached_art_info = art_info
                    st.resolved_artist_name = art_info.get("name", "") or ""
            except SpotifyRateLimitError:
                raise
            except Exception as art_err:
                decky.logger.warning("start_radio Tier 3 artist lookup failed: %s", art_err)


async def _tier3_name_search(st: _RadioState) -> None:
    """Step C (part 2): artist/seed name track search when the pool is thin."""
    clean_artist = str(st.resolved_artist_name or "").replace('"', "").strip()
    search_query = f'artist:"{clean_artist}"' if clean_artist else st.resolved_seed_name
    if not search_query:
        return
    try:
        search_data = await _api_get(st, "search", {"q": search_query, "type": "track", "limit": 10})
        st.seed_artist_uris.extend(_valid_uris(((search_data or {}).get("tracks") or {}).get("items", []) or []))
        st.seed_artist_uris = _dedupe_uris(st.seed_artist_uris)
    except SpotifyRateLimitError:
        raise
    except Exception as e:
        decky.logger.warning("start_radio Tier 3 search failed: %s", e)


async def _tier3_artist_albums_fallback(st: _RadioState) -> None:
    """Step C (part 3): tracks from the seed artist's latest album/single."""
    safe_art_id = _quote(st.resolved_artist_id)
    try:
        albums_data = await _api_get(
            st, f"artists/{safe_art_id}/albums", {"limit": 1, "include_groups": "album,single"}
        )
        for alb in (albums_data or {}).get("items", []) or []:
            if not isinstance(alb, dict):
                continue
            alb_id = alb.get("id")
            if not isinstance(alb_id, str) or not alb_id.strip():
                continue
            alb_tracks_data = await _api_get(st, f"albums/{_quote(alb_id)}/tracks", {"limit": 10})
            st.seed_artist_uris.extend(_valid_uris((alb_tracks_data or {}).get("items", []) or []))
            st.seed_artist_uris = _dedupe_uris(st.seed_artist_uris)
            break
    except SpotifyRateLimitError:
        raise
    except Exception as e:
        decky.logger.warning("start_radio Tier 3 artist albums fallback failed: %s", e)


async def _tier3_album_tracks_fallback(st: _RadioState) -> None:
    """Fetch album track URIs for album seeds when Tier 2 did not supply them."""
    try:
        alb_data = await _api_get(st, f"albums/{st.safe_id}/tracks", {"limit": 10})
        st.album_track_uris.extend(_valid_uris((alb_data or {}).get("items", []) or []))
    except SpotifyRateLimitError:
        raise
    except Exception as e:
        decky.logger.warning("start_radio Tier 3 album tracks fallback failed: %s", e)


async def _tier3_synthesis(st: _RadioState) -> list[str]:
    """Tier 3: multi-artist playlist + broad/genre search + seed-artist fallback, then interleave."""
    await _tier3_track_lookup(st)
    await _tier3_playlist_search(st)
    if len(st.mix_tracks) < 15:
        await _tier3_broad_search(st)
    if st.resolved_artist_id and len(st.mix_tracks) < 15:
        await _tier3_genre_search(st)
    if st.resolved_artist_id:
        await _tier3_top_tracks(st)
    st.seed_artist_uris = _dedupe_uris(st.seed_artist_uris)
    if len(st.mix_tracks) + len(st.seed_artist_uris) < 20:
        await _tier3_name_search(st)
    if len(st.mix_tracks) + len(st.seed_artist_uris) < 20 and st.resolved_artist_id:
        await _tier3_artist_albums_fallback(st)
    if st.norm_type == "album" and not st.album_track_uris:
        await _tier3_album_tracks_fallback(st)

    # Step D: interleaved multi-artist assembly
    seed_artist_keys = {
        k.strip().lower() for k in (st.resolved_artist_id, st.resolved_artist_name) if isinstance(k, str) and k.strip()
    }
    return _interleave_radio_mix(
        st.mix_tracks, st.seed_artist_uris, seed_artist_keys, st.album_track_uris, st.norm_type
    )


async def start_radio(
    plugin,
    seed_type: str,
    seed_id: str,
    seed_uri: str = "",
    seed_name: str = "",
    artist_name: str = "",
) -> dict:
    """Start Song, Artist, or Album Radio via a silent 3-tier waterfall and replace the queue."""
    norm_type = (seed_type or "").strip().lower()
    if norm_type not in ("track", "artist", "album"):
        return {"ok": False, "error": "Invalid radio seed type"}

    clean_id = _extract_seed_id(seed_id, seed_uri)
    if not clean_id:
        return {"ok": False, "error": "Invalid radio seed ID"}

    raw_seed_uri = (seed_uri or "").strip()
    if raw_seed_uri:
        parts = raw_seed_uri.split(":")
        if len(parts) != 3 or parts[0] != "spotify" or parts[1] not in ("track", "artist", "album") or not parts[2]:
            return {"ok": False, "error": "Invalid radio seed URI"}
    norm_uri = raw_seed_uri or f"spotify:{norm_type}:{clean_id}"
    safe_id = urllib.parse.quote(clean_id, safe="")

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    st = _RadioState(
        norm_type=norm_type,
        clean_id=clean_id,
        safe_id=safe_id,
        norm_uri=norm_uri,
        token=token,
        resolved_artist_id=clean_id if norm_type == "artist" else "",
        resolved_artist_name=(artist_name or "").strip(),
        resolved_seed_name=(seed_name or "").strip(),
    )
    radio_cache_key = (norm_type, safe_id)
    candidate_uris, tier_used = _lookup_radio_cache(radio_cache_key)

    try:
        if not candidate_uris:
            candidate_uris = await _tier1_cdp(plugin, st)
            tier_used = "cdp" if candidate_uris else tier_used
        if not candidate_uris:
            candidate_uris = await _tier2_recommendations(st)
            tier_used = "recommendations" if candidate_uris else tier_used
        if not candidate_uris:
            candidate_uris = await _tier3_synthesis(st)
            tier_used = "synthesis" if candidate_uris else tier_used
    except SpotifyRateLimitError as e:
        return {"ok": False, "error": str(e), "rate_limited": True}

    if not candidate_uris:
        return {"ok": False, "error": "Could not start radio — please try again."}

    _store_radio_cache(radio_cache_key, candidate_uris, tier_used)

    if norm_type == "track" and norm_uri:
        final_uris = ([norm_uri] + [u for u in candidate_uris if u != norm_uri])[:30]
    else:
        final_uris = candidate_uris[:30]

    play_res = await play_tracks(plugin, uris=final_uris)
    if not isinstance(play_res, dict) or not play_res.get("ok"):
        return play_res if isinstance(play_res, dict) else {"ok": False, "error": "Playback failed"}

    return {"ok": True, "count": len(final_uris), "tier": tier_used, "uris": final_uris}
