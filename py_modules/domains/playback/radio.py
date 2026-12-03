"""Radio waterfall synthesis and LRU radio cache."""

import asyncio
from collections import OrderedDict
import threading
import time
import urllib.parse

from py_modules.core.app_context import is_feature_enabled, resolve_plugin_ctx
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

    norm_uri = (seed_uri or "").strip() or f"spotify:{norm_type}:{clean_id}"
    safe_id = urllib.parse.quote(clean_id, safe="")

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    candidate_uris: list[str] = []
    tier_used = ""
    album_track_uris: list[str] = []
    album_track_ids: list[str] = []
    resolved_artist_id = clean_id if norm_type == "artist" else ""
    resolved_artist_name = (artist_name or "").strip()
    resolved_seed_name = (seed_name or "").strip()

    radio_cache_key = (norm_type, safe_id)
    with _RADIO_CACHE_LOCK:
        cached_radio = _RADIO_CACHE.get(radio_cache_key)
        if cached_radio is not None:
            expires_at, cached_uris, cached_tier = cached_radio
            if time.monotonic() < expires_at and cached_uris:
                _RADIO_CACHE.move_to_end(radio_cache_key)
                candidate_uris = list(cached_uris)
                tier_used = cached_tier or "cache"
            else:
                del _RADIO_CACHE[radio_cache_key]

    # Tier 1: CDP station radio hook (stubbed until Phase 26)
    if not candidate_uris:
        try:
            tier1 = await _try_cdp_station_radio(plugin, norm_type, clean_id, norm_uri)
            if isinstance(tier1, list):
                candidate_uris = _dedupe_uris(tier1)
                if candidate_uris:
                    tier_used = "cdp"
        except Exception as e:
            decky.logger.warning("start_radio Tier 1 CDP failed: %s", e)
            candidate_uris = []

    # Tier 2: Web API /v1/recommendations (fallthrough on 403/404/empty)
    if not candidate_uris:
        try:
            rec_params: dict | None = None
            if norm_type == "track":
                rec_params = {"seed_tracks": clean_id, "limit": 25}
            elif norm_type == "artist":
                rec_params = {"seed_artists": clean_id, "limit": 25}
            elif norm_type == "album":
                alb_data = await _exec(
                    _spotify_api_request,
                    f"albums/{safe_id}/tracks",
                    token,
                    "GET",
                    {"limit": 10},
                )
                for item in (alb_data or {}).get("items", []) or []:
                    if not isinstance(item, dict):
                        continue
                    tid = item.get("id")
                    turi = item.get("uri")
                    if isinstance(tid, str) and tid:
                        album_track_ids.append(tid)
                    if isinstance(turi, str) and turi:
                        album_track_uris.append(turi)
                    if not resolved_artist_id and item.get("artists"):
                        first_art = item["artists"][0] if isinstance(item["artists"][0], dict) else {}
                        resolved_artist_id = first_art.get("id", "") or resolved_artist_id
                        resolved_artist_name = resolved_artist_name or first_art.get("name", "")
                if album_track_ids:
                    rec_params = {"seed_tracks": ",".join(album_track_ids[:5]), "limit": 25}

            if rec_params:
                rec_data = await _exec(
                    _spotify_api_request,
                    "recommendations",
                    token,
                    "GET",
                    rec_params,
                )
                rec_uris = [
                    t["uri"]
                    for t in ((rec_data or {}).get("tracks") or [])
                    if isinstance(t, dict) and isinstance(t.get("uri"), str) and t.get("uri")
                ]
                candidate_uris = _dedupe_uris(rec_uris)
                if candidate_uris:
                    tier_used = "recommendations"
        except SpotifyRateLimitError:
            raise
        except Exception as e:
            decky.logger.warning("start_radio Tier 2 recommendations failed: %s", e)
            candidate_uris = []

    # Tier 3: Multi-artist Radio Playlist + Broad/Genre Search + Seed-Artist synthesis fallback
    if not candidate_uris:
        mix_tracks: list[tuple[str, str]] = []
        seed_artist_uris: list[str] = []
        cached_art_info: dict | None = None

        if norm_type == "track" and (not resolved_artist_id or not resolved_artist_name):
            try:
                t_info = await _exec(_spotify_api_request, f"tracks/{safe_id}", token, "GET")
                if isinstance(t_info, dict):
                    resolved_seed_name = resolved_seed_name or (t_info.get("name") or "")
                    artists = t_info.get("artists") or []
                    if artists and isinstance(artists[0], dict):
                        resolved_artist_id = resolved_artist_id or (artists[0].get("id") or "")
                        resolved_artist_name = resolved_artist_name or (artists[0].get("name") or "")
            except SpotifyRateLimitError:
                raise
            except Exception as e:
                decky.logger.warning("start_radio Tier 3 track lookup failed: %s", e)

        # Step A: Radio/Mix Playlist Search
        if norm_type == "artist" or not resolved_seed_name:
            pl_query = f"{resolved_artist_name} radio".strip() if resolved_artist_name else ""
        else:
            pl_query = f"{resolved_seed_name} {resolved_artist_name} radio".strip()

        if pl_query:
            try:
                pl_data = await _exec(
                    _spotify_api_request,
                    "search",
                    token,
                    "GET",
                    {"q": pl_query, "type": "playlist", "limit": 5},
                )
                pl_items = [
                    p
                    for p in ((pl_data or {}).get("playlists", {}).get("items", []) or [])
                    if isinstance(p, dict) and isinstance(p.get("id"), str) and p.get("id", "").strip()
                ]
                chosen_pl = next(
                    (
                        p
                        for p in pl_items
                        if any(kw in (p.get("name") or "").lower() for kw in ("radio", "mix"))
                    ),
                    pl_items[0] if pl_items else None,
                )
                if chosen_pl:
                    safe_pl_id = urllib.parse.quote(chosen_pl["id"].strip(), safe="")
                    pl_tracks_data = await _exec(
                        _spotify_api_request,
                        f"playlists/{safe_pl_id}/tracks",
                        token,
                        "GET",
                        {"limit": 10},
                    )
                    mix_tracks.extend(_extract_track_pairs((pl_tracks_data or {}).get("items", [])))
                    pl_total = (pl_tracks_data or {}).get("total")
                    if len(mix_tracks) < 15 and isinstance(pl_total, int) and pl_total > 10:
                        pl_page2 = await _exec(
                            _spotify_api_request,
                            f"playlists/{safe_pl_id}/tracks",
                            token,
                            "GET",
                            {"limit": 10, "offset": 10},
                        )
                        mix_tracks.extend(_extract_track_pairs((pl_page2 or {}).get("items", [])))
            except SpotifyRateLimitError:
                raise
            except Exception as e:
                decky.logger.warning("start_radio Tier 3 playlist radio failed: %s", e)

        # Step B: Broad + Genre Multi-Artist Track Search
        if len(mix_tracks) < 15:
            if resolved_seed_name and resolved_artist_name and resolved_seed_name.lower() != resolved_artist_name.lower():
                broad_q = f"{resolved_seed_name} {resolved_artist_name}".strip()
            else:
                broad_q = (resolved_seed_name or resolved_artist_name).strip()
            if broad_q:
                try:
                    broad_data = await _exec(
                        _spotify_api_request,
                        "search",
                        token,
                        "GET",
                        {"q": broad_q, "type": "track", "limit": 10},
                    )
                    mix_tracks.extend(
                        _extract_track_pairs(((broad_data or {}).get("tracks") or {}).get("items", []))
                    )
                except SpotifyRateLimitError:
                    raise
                except Exception as e:
                    decky.logger.warning("start_radio Tier 3 broad search failed: %s", e)

        if resolved_artist_id and len(mix_tracks) < 15:
            safe_art_id = urllib.parse.quote(resolved_artist_id.strip(), safe="")
            try:
                if cached_art_info is None:
                    art_info = await _exec(
                        _spotify_api_request,
                        f"artists/{safe_art_id}",
                        token,
                        "GET",
                    )
                    if isinstance(art_info, dict):
                        cached_art_info = art_info
                        if not resolved_artist_name:
                            resolved_artist_name = art_info.get("name", "") or ""
                genres = (cached_art_info or {}).get("genres") or []
                first_genre = next(
                    (g.strip() for g in genres if isinstance(g, str) and g.strip()),
                    "",
                )
                if first_genre:
                    genre_data = await _exec(
                        _spotify_api_request,
                        "search",
                        token,
                        "GET",
                        {"q": f"genre:{first_genre}", "type": "track", "limit": 10},
                    )
                    mix_tracks.extend(
                        _extract_track_pairs(((genre_data or {}).get("tracks") or {}).get("items", []))
                    )
            except SpotifyRateLimitError:
                raise
            except Exception as e:
                decky.logger.warning("start_radio Tier 3 genre search failed: %s", e)

        # Step C: Seed-Artist Pool Fallback
        if resolved_artist_id:
            safe_art_id = urllib.parse.quote(resolved_artist_id.strip(), safe="")
            try:
                top_data = await _exec(
                    _spotify_api_request,
                    f"artists/{safe_art_id}/top-tracks",
                    token,
                    "GET",
                )
                for t in ((top_data or {}).get("tracks") or []):
                    if isinstance(t, dict) and isinstance(t.get("uri"), str) and t.get("uri"):
                        seed_artist_uris.append(t["uri"])
            except SpotifyRateLimitError:
                raise
            except Exception as e:
                decky.logger.warning("start_radio Tier 3 top-tracks failed: %s", e)
                if not resolved_artist_name and cached_art_info is None:
                    try:
                        art_info = await _exec(
                            _spotify_api_request,
                            f"artists/{safe_art_id}",
                            token,
                            "GET",
                        )
                        if isinstance(art_info, dict):
                            cached_art_info = art_info
                            resolved_artist_name = art_info.get("name", "") or ""
                    except SpotifyRateLimitError:
                        raise
                    except Exception as art_err:
                        decky.logger.warning("start_radio Tier 3 artist lookup failed: %s", art_err)

        seed_artist_uris = _dedupe_uris(seed_artist_uris)

        if len(mix_tracks) + len(seed_artist_uris) < 20:
            search_query = f"artist:{resolved_artist_name}" if resolved_artist_name else resolved_seed_name
            if search_query:
                try:
                    search_data = await _exec(
                        _spotify_api_request,
                        "search",
                        token,
                        "GET",
                        {"q": search_query, "type": "track", "limit": 10},
                    )
                    for t in ((search_data or {}).get("tracks") or {}).get("items", []) or []:
                        if isinstance(t, dict) and isinstance(t.get("uri"), str) and t.get("uri"):
                            seed_artist_uris.append(t["uri"])
                    seed_artist_uris = _dedupe_uris(seed_artist_uris)
                except SpotifyRateLimitError:
                    raise
                except Exception as e:
                    decky.logger.warning("start_radio Tier 3 search failed: %s", e)

        if len(mix_tracks) + len(seed_artist_uris) < 20 and resolved_artist_id:
            safe_art_id = urllib.parse.quote(resolved_artist_id.strip(), safe="")
            try:
                albums_data = await _exec(
                    _spotify_api_request,
                    f"artists/{safe_art_id}/albums",
                    token,
                    "GET",
                    {"limit": 1, "include_groups": "album,single"},
                )
                for alb in (albums_data or {}).get("items", []) or []:
                    if not isinstance(alb, dict):
                        continue
                    alb_id = alb.get("id")
                    if not isinstance(alb_id, str) or not alb_id.strip():
                        continue
                    safe_alb_id = urllib.parse.quote(alb_id.strip(), safe="")
                    alb_tracks_data = await _exec(
                        _spotify_api_request,
                        f"albums/{safe_alb_id}/tracks",
                        token,
                        "GET",
                        {"limit": 10},
                    )
                    for t in (alb_tracks_data or {}).get("items", []) or []:
                        if isinstance(t, dict) and isinstance(t.get("uri"), str) and t.get("uri"):
                            seed_artist_uris.append(t["uri"])
                    seed_artist_uris = _dedupe_uris(seed_artist_uris)
                    break
            except SpotifyRateLimitError:
                raise
            except Exception as e:
                decky.logger.warning("start_radio Tier 3 artist albums fallback failed: %s", e)

        if norm_type == "album" and not album_track_uris:
            try:
                alb_data = await _exec(
                    _spotify_api_request,
                    f"albums/{safe_id}/tracks",
                    token,
                    "GET",
                    {"limit": 10},
                )
                for item in (alb_data or {}).get("items", []) or []:
                    if isinstance(item, dict) and isinstance(item.get("uri"), str) and item.get("uri"):
                        album_track_uris.append(item["uri"])
            except SpotifyRateLimitError:
                raise
            except Exception as e:
                decky.logger.warning("start_radio Tier 3 album tracks fallback failed: %s", e)

        # Step D: Interleaved Multi-Artist Assembly
        seed_artist_keys = {
            k.strip().lower()
            for k in (resolved_artist_id, resolved_artist_name)
            if isinstance(k, str) and k.strip()
        }
        candidate_uris = _interleave_radio_mix(
            mix_tracks,
            seed_artist_uris,
            seed_artist_keys,
            album_track_uris,
            norm_type,
        )
        if candidate_uris:
            tier_used = "synthesis"

    if not candidate_uris:
        return {"ok": False, "error": "Could not start radio — please try again."}

    with _RADIO_CACHE_LOCK:
        _RADIO_CACHE[radio_cache_key] = (
            time.monotonic() + _RADIO_CACHE_TTL_S,
            list(candidate_uris),
            tier_used or "synthesis",
        )
        _RADIO_CACHE.move_to_end(radio_cache_key)
        while len(_RADIO_CACHE) > _RADIO_CACHE_MAX_SIZE:
            _RADIO_CACHE.popitem(last=False)

    if norm_type == "track" and norm_uri:
        final_uris = [norm_uri] + [u for u in candidate_uris if u != norm_uri]
        final_uris = final_uris[:30]
    else:
        final_uris = candidate_uris[:30]

    play_res = await play_tracks(plugin, uris=final_uris)
    if not isinstance(play_res, dict) or not play_res.get("ok"):
        return play_res if isinstance(play_res, dict) else {"ok": False, "error": "Playback failed"}

    return {
        "ok": True,
        "count": len(final_uris),
        "tier": tier_used,
        "uris": final_uris,
    }
