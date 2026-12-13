"""Discovery feed, browse categories, mixes, recommendations, and search handlers."""

import html
import re
import time
import urllib.error
import urllib.parse

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.integrations.cdp import client as cdp_client
from py_modules.integrations.cdp.cache import (
    load_discovery_mixes_cache,
    save_discovery_mixes_cache,
)
from py_modules.integrations.cdp.client import is_spotify_client_running
from py_modules.integrations.cdp.discovery import (
    _classify_discovery_kind,
    cdp_fetch_browse_categories,
    cdp_fetch_category_playlists,
    cdp_fetch_discovery_mixes,
    cdp_search,
)
from py_modules.integrations.cdp.library import cdp_get_playlist_tracks
from py_modules.integrations.images.proxy import _image_url
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _spotify_api_request,
)


async def search_spotify(
    plugin,
    query: str,
    types: str = "track,artist,album,playlist",
    limit: int = 10,
    offset: int = 0,
) -> dict:
    """Multi-entity search across tracks, artists, albums, playlists, shows, and episodes."""
    if not query or not str(query).strip():
        return {
            "ok": True,
            "tracks": [],
            "artists": [],
            "albums": [],
            "playlists": [],
            "shows": [],
            "episodes": [],
        }
    final_limit = 10 if limit <= 0 else max(1, min(int(limit), 10))
    final_offset = max(0, int(offset))

    if cdp_client.is_spotify_client_running(plugin):
        try:
            cdp_res = await _exec(cdp_search, query, types, final_limit, final_offset)
            if (
                isinstance(cdp_res, dict)
                and cdp_res.get("ok")
                and any(cdp_res.get(k) for k in ("tracks", "artists", "albums", "playlists", "shows", "episodes"))
            ):
                liked_cache = getattr(plugin, "_liked_cache", None)
                for t in cdp_res.get("tracks") or []:
                    if isinstance(t, dict) and "is_liked" not in t:
                        tid = t.get("id")
                        if isinstance(liked_cache, dict) and tid in liked_cache:
                            t["is_liked"] = bool(liked_cache[tid])
                        elif isinstance(liked_cache, (set, frozenset)) and tid in liked_cache:
                            t["is_liked"] = True
                        else:
                            t["is_liked"] = False
                return cdp_res
        except Exception as cdp_err:
            decky.logger.debug("cdp_search failed, falling back to Web API: %s", cdp_err)

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    try:
        try:
            data = await _exec(
                _spotify_api_request,
                "search",
                token,
                "GET",
                {
                    "q": query,
                    "type": types,
                    "limit": final_limit,
                    "offset": final_offset,
                },
            )
        except Exception as e:
            if "Invalid limit" in str(e) or "400" in str(e) or "403" in str(e):
                data = await _exec(
                    _spotify_api_request,
                    "search",
                    token,
                    "GET",
                    {
                        "q": query,
                        "type": types,
                        "limit": min(final_limit, 10),
                        "offset": final_offset,
                    },
                )
            else:
                raise
        if not data:
            return {
                "ok": True,
                "tracks": [],
                "artists": [],
                "albums": [],
                "playlists": [],
                "shows": [],
                "episodes": [],
            }
        tracks = []
        for t in (data.get("tracks") or {}).get("items") or []:
            if not t or not isinstance(t, dict):
                continue
            artists = ", ".join(a["name"] for a in t.get("artists", []) if isinstance(a, dict) and a.get("name"))
            images = (t.get("album") or {}).get("images") or []
            artist_id = ((t.get("artists") or [{}])[0] or {}).get("id", "")
            album_id = (t.get("album") or {}).get("id", "")
            tracks.append(
                {
                    "id": t.get("id"),
                    "name": t.get("name", ""),
                    "artist": artists,
                    "album": (t.get("album") or {}).get("name", ""),
                    "artist_id": artist_id,
                    "album_id": album_id,
                    "uri": t.get("uri", ""),
                    "duration_ms": t.get("duration_ms", 0),
                    "image_url": _image_url(images),
                    "artwork_url": _image_url(images),
                }
            )
        await plugin._annotate_tracks_liked(token, tracks)
        artists_out = []
        for a in (data.get("artists") or {}).get("items") or []:
            if not a or not isinstance(a, dict):
                continue
            images = a.get("images") or []
            raw_img = (
                images[0].get("url") if images and isinstance(images, list) and isinstance(images[0], dict) else None
            )
            a_id = a.get("id", "")
            artists_out.append(
                {
                    "id": a_id,
                    "name": a.get("name", ""),
                    "uri": a.get("uri", f"spotify:artist:{a_id}"),
                    "image_url": _image_url(images) or raw_img,
                }
            )
        albums_out = []
        for a in (data.get("albums") or {}).get("items") or []:
            if not a or not isinstance(a, dict):
                continue
            images = a.get("images") or []
            ar = ", ".join(x["name"] for x in a.get("artists", []) if isinstance(x, dict) and x.get("name"))
            albums_out.append(
                {
                    "id": a.get("id"),
                    "name": a.get("name", ""),
                    "artist": ar,
                    "image_url": _image_url(images),
                    "artwork_url": _image_url(images),
                    "track_count": a.get("total_tracks", 0),
                    "uri": a.get("uri", ""),
                }
            )
        playlists_out = []
        for p in (data.get("playlists") or {}).get("items") or []:
            if not p or not isinstance(p, dict):
                continue
            images = p.get("images") or []
            p_id = p.get("id", "")
            playlists_out.append(
                {
                    "id": p_id,
                    "name": p.get("name", ""),
                    "uri": p.get("uri") or f"spotify:playlist:{p_id}",
                    "image_url": _image_url(images),
                    "artwork_url": _image_url(images),
                    "track_count": (p.get("items") or p.get("tracks") or {}).get("total", 0),
                    "owner_id": (p.get("owner") or {}).get("id", ""),
                }
            )
        shows_out = []
        for s in (data.get("shows") or {}).get("items") or []:
            if not s or not isinstance(s, dict):
                continue
            images = s.get("images") or []
            s_id = s.get("id", "")
            shows_out.append(
                {
                    "id": s_id,
                    "name": s.get("name", ""),
                    "publisher": s.get("publisher", ""),
                    "image_url": _image_url(images),
                    "total_episodes": int(s.get("total_episodes") or 0),
                    "uri": s.get("uri") or (f"spotify:show:{s_id}" if s_id else ""),
                }
            )
        episodes_out = []
        for ep in (data.get("episodes") or {}).get("items") or []:
            if not ep or not isinstance(ep, dict):
                continue
            resume_point = ep.get("resume_point") or {}
            if not isinstance(resume_point, dict):
                resume_point = {}
            show_obj = ep.get("show") or {}
            if not isinstance(show_obj, dict):
                show_obj = {}
            images = ep.get("images") or show_obj.get("images") or []
            img_url = _image_url(images)
            episodes_out.append(
                {
                    "id": ep.get("id"),
                    "name": ep.get("name", ""),
                    "show_name": show_obj.get("name", ""),
                    "uri": ep.get("uri", ""),
                    "duration_ms": int(ep.get("duration_ms") or 0),
                    "release_date": ep.get("release_date", ""),
                    "image_url": img_url,
                    "artwork_url": img_url,
                    "resume_position_ms": int(resume_point.get("resume_position_ms") or 0),
                    "fully_played": bool(resume_point.get("fully_played", False)),
                }
            )
        return {
            "ok": True,
            "tracks": tracks,
            "artists": artists_out,
            "albums": albums_out,
            "playlists": playlists_out,
            "shows": shows_out,
            "episodes": episodes_out,
        }
    except Exception as e:
        decky.logger.error("search_spotify failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_track_recommendations(plugin, seed_track_id: str, limit: int = 25) -> dict:
    """Fetch track recommendations based on a seed track."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}
    clean_seed = (seed_track_id or "").strip()
    if clean_seed.startswith("spotify:track:"):
        clean_seed = clean_seed.split(":")[-1]
    try:
        data = await _exec(
            _spotify_api_request,
            "recommendations",
            token,
            "GET",
            {"seed_tracks": clean_seed, "limit": min(100, max(1, limit))},
        )
        items = data.get("tracks", []) if data else []
        tracks = []
        for t in items:
            artists = ", ".join(a["name"] for a in t.get("artists", []))
            images = t.get("album", {}).get("images") or []
            img_url = _image_url(images)
            tracks.append(
                {
                    "id": t.get("id"),
                    "name": t.get("name", ""),
                    "artist": artists,
                    "album": t.get("album", {}).get("name", ""),
                    "uri": t.get("uri", ""),
                    "duration_ms": t.get("duration_ms", 0),
                    "image_url": img_url,
                    "artwork_url": img_url,
                }
            )
        await plugin._annotate_tracks_liked(token, tracks)
        return {"ok": True, "tracks": tracks}
    except Exception as e:
        decky.logger.error("get_track_recommendations failed: %s", e)
        return {"ok": False, "error": str(e)}


_VALID_DISCOVERY_RANGES = ("short_term", "medium_term", "long_term")
_TOP_TTL_SECONDS = 3600.0
_STATIC_TTL_SECONDS = 14400.0
_DISCOVERY_CACHE: dict[str, dict] = {}


def _clear_discovery_cache() -> None:
    """Clear the in-memory discovery feed TTL cache."""
    _DISCOVERY_CACHE.clear()


def _strip_html(text: str) -> str:
    """Remove HTML tags, unescape HTML entities, and collapse whitespace."""
    if not text:
        return ""
    cleaned = re.sub(r"<[^<>]+>", "", str(text))
    cleaned = html.unescape(cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _format_discovery_playlist(p: dict) -> dict:
    images = p.get("images") or []
    img_url = _image_url(images)
    pid = p.get("id", "")
    out = {
        "id": pid,
        "uri": p.get("uri") or (f"spotify:playlist:{pid}" if pid else ""),
        "name": p.get("name", ""),
        "image_url": img_url,
        "artwork_url": img_url,
        "track_count": (p.get("items") or p.get("tracks") or {}).get("total", 0),
        "owner_id": (p.get("owner") or {}).get("id", ""),
    }
    desc = _strip_html(p.get("description") or "")
    if desc:
        out["subtitle"] = desc
    return out


def _format_discovery_track(t: dict) -> dict:
    artists = ", ".join(a.get("name", "") for a in t.get("artists", []))
    album = t.get("album") or {}
    images = album.get("images") or []
    img_url = _image_url(images)
    artist_id = (t.get("artists") or [{}])[0].get("id", "")
    album_id = album.get("id", "")
    return {
        "id": t.get("id"),
        "name": t.get("name", ""),
        "artist": artists,
        "album": album.get("name", ""),
        "artist_id": artist_id,
        "album_id": album_id,
        "uri": t.get("uri", ""),
        "duration_ms": t.get("duration_ms", 0),
        "image_url": img_url,
        "artwork_url": img_url,
    }


def _format_discovery_artist(a: dict) -> dict:
    images = a.get("images") or []
    img_url = _image_url(images)
    aid = a.get("id", "")
    return {
        "id": aid,
        "uri": a.get("uri") or (f"spotify:artist:{aid}" if aid else ""),
        "name": a.get("name", ""),
        "genres": a.get("genres") or [],
        "image_url": img_url,
        "artwork_url": img_url,
    }


def _format_discovery_album(alb: dict) -> dict:
    images = alb.get("images") or []
    img_url = _image_url(images)
    aid = alb.get("id", "")
    artists = ", ".join(a.get("name", "") for a in alb.get("artists", []))
    return {
        "id": aid,
        "uri": alb.get("uri") or (f"spotify:album:{aid}" if aid else ""),
        "name": alb.get("name", ""),
        "artist": artists,
        "image_url": img_url,
        "artwork_url": img_url,
        "release_date": alb.get("release_date", ""),
        "total_tracks": alb.get("total_tracks", 0),
    }


def _mix_sort_key(mix: dict) -> tuple[int, int, str]:
    name = str(mix.get("name") or "").strip().lower()
    subtitle = str(mix.get("subtitle") or "").strip().lower()
    pid = str(mix.get("id") or "").strip()
    if "daylist" in name or "daylist" in subtitle or pid == "37i9dQZF1EP6YuccBxUcC1":
        return (0, 0, name)
    if "discover weekly" in name:
        return (1, 0, name)
    if "release radar" in name:
        return (2, 0, name)
    if "daily mix" in name:
        num = 99
        for part in name.split():
            if part.isdigit():
                num = int(part)
                break
        return (3, num, name)
    if "on repeat" in name:
        return (4, 0, name)
    return (5, 0, name)


def _sort_algorithmic_mixes(mixes: list[dict]) -> list[dict]:
    """Deduplicate algorithmic mixes by URI and sort core Spotify mixes to the front."""
    by_uri: dict[str, dict] = {}
    for raw in mixes:
        if not isinstance(raw, dict):
            continue
        uri = str(raw.get("uri") or "").strip()
        pid = str(raw.get("id") or (uri.split(":")[-1] if ":" in uri else "")).strip()
        if not uri and pid:
            uri = f"spotify:playlist:{pid}"
        if not uri:
            continue
        norm = dict(raw)
        norm["id"] = pid or uri.split(":")[-1]
        norm["uri"] = uri
        if not norm.get("artwork_url") and norm.get("image_url"):
            norm["artwork_url"] = norm["image_url"]
        if not norm.get("image_url") and norm.get("artwork_url"):
            norm["image_url"] = norm["artwork_url"]
        if not norm.get("subtitle"):
            norm["subtitle"] = "Made for you"
        if not norm.get("owner_id") and norm.get("owner"):
            norm["owner_id"] = str(norm["owner"])
        norm.setdefault("type", "playlist")

        existing = by_uri.get(uri)
        if existing is None:
            by_uri[uri] = norm
        else:
            for k in ("image_url", "artwork_url", "subtitle", "tracks", "uris", "track_count", "owner_id"):
                if not existing.get(k) and norm.get(k):
                    existing[k] = norm[k]
    return sorted(by_uri.values(), key=_mix_sort_key)


def _partition_discovery_mixes(mixes: list[dict]) -> tuple[list[dict], list[dict], dict | None]:
    """Classify mixes into (core_mixes, blends, dj) and drop editorial clutter."""
    core_raw: list[dict] = []
    blend_raw: list[dict] = []
    dj_item: dict | None = None

    for raw in mixes:
        if not isinstance(raw, dict):
            continue
        uri = str(raw.get("uri") or "").strip()
        pid = str(raw.get("id") or (uri.split(":")[-1] if ":" in uri else "")).strip()
        name = str(raw.get("name") or "").strip()
        owner = str(raw.get("owner_id") or raw.get("owner") or "").strip()
        subtitle = str(raw.get("subtitle") or raw.get("description") or "").strip()
        kind = str(raw.get("kind") or "").strip().lower()
        if kind not in ("core", "blend", "dj", "editorial"):
            kind = _classify_discovery_kind(pid, uri, name, owner, subtitle)
        if kind == "editorial":
            continue
        item = dict(raw)
        item["kind"] = kind
        if kind == "dj":
            if dj_item is None:
                dj_item = item
            else:
                for k in ("image_url", "artwork_url", "subtitle", "owner_id"):
                    if not dj_item.get(k) and item.get(k):
                        dj_item[k] = item[k]
        elif kind == "blend":
            blend_raw.append(item)
        else:
            core_raw.append(item)

    return _sort_algorithmic_mixes(core_raw)[:15], _sort_algorithmic_mixes(blend_raw)[:15], dj_item


async def _search_missing_core_mixes(
    token: str,
    existing_core: list[dict],
) -> list[dict]:
    """Fallback to Web API /v1/search for non-followed Discover Weekly / Release Radar / Daily Mix."""
    names_lower = [str(m.get("name") or "").lower() for m in existing_core]
    missing_queries = [
        q
        for q, needle in (
            ("Discover Weekly", "discover weekly"),
            ("Release Radar", "release radar"),
            ("Daily Mix", "daily mix"),
            ("Daylist", "daylist"),
            ("On Repeat", "on repeat"),
        )
        if not any(needle in n for n in names_lower)
    ]
    if not missing_queries or not token:
        return []

    found: list[dict] = []
    for query in missing_queries:
        try:
            search_res = await _exec(
                _spotify_api_request,
                "search",
                token,
                "GET",
                {"q": query, "type": "playlist", "limit": 10},
            )
        except SpotifyRateLimitError:
            break
        except Exception as e:
            decky.logger.debug("Web search fallback for %s failed: %s", query, e)
            continue
        pl_items = ((search_res or {}).get("playlists") or {}).get("items") or []
        for p in pl_items:
            if not isinstance(p, dict):
                continue
            owner_id = str((p.get("owner") or {}).get("id") or "").strip().lower()
            if owner_id != "spotify":
                continue
            pid = str(p.get("id") or "")
            uri = str(p.get("uri") or (f"spotify:playlist:{pid}" if pid else ""))
            name = str(p.get("name") or "")
            subtitle = str(p.get("description") or p.get("subtitle") or "")
            if _classify_discovery_kind(pid, uri, name, owner_id, subtitle) != "core":
                continue
            fmt = _format_discovery_playlist(p)
            fmt["kind"] = "core"
            found.append(fmt)
    return found


async def _fetch_made_for_you_section(token: str, plugin=None) -> dict:
    cdp_active = bool(plugin is not None and is_spotify_client_running(plugin))
    cdp_mixes: list[dict] = []
    if cdp_active:
        try:
            cdp_res = await _exec(cdp_fetch_discovery_mixes)
            if isinstance(cdp_res, dict) and cdp_res.get("ok"):
                cdp_mixes = list(cdp_res.get("items") or [])
        except Exception as e:
            decky.logger.debug("cdp_fetch_discovery_mixes failed: %s", e)

    web_mixes: list[dict] = []
    try:
        pl_data = await _exec(_spotify_api_request, "me/playlists", token, "GET", {"limit": 50, "offset": 0})
        all_items = list((pl_data or {}).get("items", []))
        total = (pl_data or {}).get("total", 0)
        if total > 50:
            page2 = await _exec(_spotify_api_request, "me/playlists", token, "GET", {"limit": 50, "offset": 50})
            all_items.extend((page2 or {}).get("items", []))
        web_mixes = [
            _format_discovery_playlist(p) for p in all_items if p and (p.get("owner") or {}).get("id") == "spotify"
        ]
    except SpotifyRateLimitError:
        if not cdp_mixes:
            raise
    except Exception as e:
        if not cdp_mixes:
            decky.logger.debug("me/playlists failed in _fetch_made_for_you_section: %s", e)

    disk_cache = load_discovery_mixes_cache()
    cached_mixes = disk_cache.get("mixes") if isinstance(disk_cache.get("mixes"), list) else []
    cached_blends = disk_cache.get("blends") if isinstance(disk_cache.get("blends"), list) else []
    cached_dj = disk_cache.get("dj") if isinstance(disk_cache.get("dj"), dict) else None
    cached_by_uri = {m.get("uri"): m for m in cached_mixes if isinstance(m, dict) and m.get("uri")}

    for m in cdp_mixes:
        if isinstance(m, dict):
            if m.get("subtitle"):
                m["subtitle"] = _strip_html(m["subtitle"])
            if m.get("description"):
                m["description"] = _strip_html(m["description"])

    combined = cdp_mixes + web_mixes
    core_pre, _, _ = _partition_discovery_mixes(combined)
    core_names_lower = [str(m.get("name") or "").lower() for m in core_pre]
    core_missing = any(
        not any(needle in n for n in core_names_lower)
        for needle in ("discover weekly", "release radar", "daily mix", "daylist", "on repeat")
    )
    if token and ((not cdp_active and not web_mixes and not cached_mixes) or (cdp_active and core_missing)):
        extra_core = await _search_missing_core_mixes(token, core_pre)
        if extra_core:
            combined = combined + extra_core

    core_mixes, blends, dj = _partition_discovery_mixes(combined)

    if cdp_active and (core_mixes or blends or dj):
        merged_by_uri: dict[str, dict] = {}
        for cm in cached_mixes:
            if not isinstance(cm, dict) or not cm.get("uri"):
                continue
            cm_uri = str(cm["uri"])
            cm_pid = str(cm.get("id") or (cm_uri.split(":")[-1] if ":" in cm_uri else ""))
            cm_name = str(cm.get("name") or "")
            cm_owner = str(cm.get("owner_id") or cm.get("owner") or "")
            cm_sub = str(cm.get("subtitle") or cm.get("description") or "")
            if _classify_discovery_kind(cm_pid, cm_uri, cm_name, cm_owner, cm_sub) == "core":
                merged_by_uri[cm_uri] = dict(cm)

        for mix in core_mixes:
            uri = mix.get("uri")
            if not uri:
                continue
            fresh = dict(mix)
            prev = cached_by_uri.get(uri)
            if prev and not fresh.get("tracks") and isinstance(prev.get("tracks"), list) and prev["tracks"]:
                fresh["tracks"] = list(prev["tracks"])[:100]
                fresh["uris"] = list(
                    prev.get("uris") or [t.get("uri") for t in fresh["tracks"] if isinstance(t, dict) and t.get("uri")]
                )
            merged_by_uri[uri] = fresh

        merged_core = _sort_algorithmic_mixes(list(merged_by_uri.values()))[:15]

        for mix in merged_core[:12]:
            if not mix.get("tracks"):
                pid = mix.get("id") or mix["uri"].split(":")[-1]
                if pid:
                    try:
                        cdp_tr = await _exec(cdp_get_playlist_tracks, pid, 0, True)
                        if isinstance(cdp_tr, dict) and cdp_tr.get("ok") and cdp_tr.get("tracks"):
                            capped = list(cdp_tr["tracks"])[:100]
                            mix["tracks"] = capped
                            mix["uris"] = [t["uri"] for t in capped if isinstance(t, dict) and t.get("uri")]
                            if not mix.get("track_count"):
                                mix["track_count"] = cdp_tr.get("total") or len(capped)
                    except Exception as e:
                        decky.logger.debug("Eager prefetch for mix %s failed: %s", pid, e)

        effective_blends = blends if blends else cached_blends
        effective_dj = dj if dj is not None else cached_dj
        try:
            cache_payload = {
                "version": 1,
                "updated_at": int(time.time()),
                "mixes": merged_core[:15],
            }
            if effective_blends:
                cache_payload["blends"] = effective_blends[:15]
            if effective_dj is not None:
                cache_payload["dj"] = effective_dj
            save_discovery_mixes_cache(cache_payload)
        except Exception as e:
            decky.logger.warning("Failed to save discovery_mixes.json: %s", e)
        return {
            "made_for_you": merged_core,
            "blends": effective_blends,
            "dj": effective_dj,
            "fallback": False,
        }

    def _with_cached_suffix(entry: dict) -> dict:
        copy_m = dict(entry)
        sub = str(copy_m.get("subtitle") or "Made for you")
        if not sub.endswith(" · Cached"):
            sub = f"{sub} · Cached"
        copy_m["subtitle"] = sub
        return copy_m

    if cached_mixes or cached_blends or cached_dj:
        cached_raw = [_with_cached_suffix(m) for m in cached_mixes if isinstance(m, dict)]
        cached_raw.extend(_with_cached_suffix(b) for b in cached_blends if isinstance(b, dict))
        if isinstance(cached_dj, dict):
            cached_raw.append(dict(cached_dj))
        merged_core, merged_blends, merged_dj = _partition_discovery_mixes(cached_raw + combined)
        cached_uris = {
            str(entry.get("uri"))
            for entry in (cached_mixes + cached_blends)
            if isinstance(entry, dict) and entry.get("uri")
        }
        merged_core = [_with_cached_suffix(m) if m.get("uri") in cached_uris else m for m in merged_core]
        merged_blends = [_with_cached_suffix(b) if b.get("uri") in cached_uris else b for b in merged_blends]
        if merged_core or merged_blends or merged_dj:
            return {
                "made_for_you": merged_core,
                "blends": merged_blends,
                "dj": merged_dj,
                "fallback": False,
            }

    if core_mixes or blends or dj:
        return {
            "made_for_you": core_mixes,
            "blends": blends,
            "dj": dj,
            "fallback": False,
        }

    recent_data = await _exec(_spotify_api_request, "me/player/recently-played", token, "GET", {"limit": 30})
    fallback_items: list[dict] = []
    seen_uris: set[str] = set()
    for item in (recent_data or {}).get("items", []):
        t = item.get("track") or {}
        if not t:
            continue
        album = t.get("album") or {}
        ctx = item.get("context") or {}
        ctx_uri = ctx.get("uri") or ""
        alb_id = album.get("id", "")
        alb_uri = album.get("uri") or (f"spotify:album:{alb_id}" if alb_id else "")
        if not ctx_uri:
            ctx_uri = alb_uri
        if not ctx_uri or ctx_uri in seen_uris:
            continue

        if ctx_uri.startswith("spotify:playlist:"):
            pl_id = ctx_uri.split(":")[-1]
            pl_name = ""
            pl_img = ""
            pl_total = 0
            pl_owner = ""
            try:
                pl_meta = await _exec(
                    _spotify_api_request,
                    f"playlists/{pl_id}",
                    token,
                    "GET",
                    {"fields": "id,name,images,owner(id),tracks(total)"},
                )
                if isinstance(pl_meta, dict) and pl_meta.get("name"):
                    pl_name = pl_meta["name"]
                    pl_img = _image_url(pl_meta.get("images") or [])
                    pl_total = (pl_meta.get("tracks") or {}).get("total", 0)
                    pl_owner = (pl_meta.get("owner") or {}).get("id", "")
            except Exception:
                pass
            if pl_name:
                seen_uris.add(ctx_uri)
                fallback_items.append(
                    {
                        "id": pl_id,
                        "uri": ctx_uri,
                        "name": pl_name,
                        "image_url": pl_img or _image_url(album.get("images") or []),
                        "artwork_url": pl_img or _image_url(album.get("images") or []),
                        "track_count": pl_total,
                        "owner_id": pl_owner,
                    }
                )
            elif alb_uri and alb_uri not in seen_uris:
                seen_uris.add(alb_uri)
                artists = ", ".join(
                    a.get("name", "") for a in (album.get("artists") or t.get("artists") or []) if a.get("name")
                )
                img_url = _image_url(album.get("images") or [])
                fallback_items.append(
                    {
                        "id": alb_uri.split(":")[-1],
                        "uri": alb_uri,
                        "name": album.get("name") or t.get("name", "Recently Played"),
                        "subtitle": artists,
                        "is_album": True,
                        "image_url": img_url,
                        "artwork_url": img_url,
                        "track_count": album.get("total_tracks", 0),
                        "owner_id": "",
                    }
                )
        elif ctx_uri.startswith("spotify:album:"):
            seen_uris.add(ctx_uri)
            artists = ", ".join(
                a.get("name", "") for a in (album.get("artists") or t.get("artists") or []) if a.get("name")
            )
            img_url = _image_url(album.get("images") or [])
            fallback_items.append(
                {
                    "id": ctx_uri.split(":")[-1],
                    "uri": ctx_uri,
                    "name": album.get("name") or t.get("name", "Recently Played"),
                    "subtitle": artists,
                    "is_album": True,
                    "image_url": img_url,
                    "artwork_url": img_url,
                    "track_count": album.get("total_tracks", 0),
                    "owner_id": "",
                }
            )
        elif alb_uri and alb_uri not in seen_uris:
            seen_uris.add(alb_uri)
            artists = ", ".join(
                a.get("name", "") for a in (album.get("artists") or t.get("artists") or []) if a.get("name")
            )
            img_url = _image_url(album.get("images") or [])
            fallback_items.append(
                {
                    "id": alb_uri.split(":")[-1],
                    "uri": alb_uri,
                    "name": album.get("name") or t.get("name", "Recently Played"),
                    "subtitle": artists,
                    "is_album": True,
                    "image_url": img_url,
                    "artwork_url": img_url,
                    "track_count": album.get("total_tracks", 0),
                    "owner_id": "",
                }
            )

        if len(fallback_items) >= 12:
            break
    return {
        "made_for_you": fallback_items,
        "blends": [],
        "dj": None,
        "fallback": True,
    }


async def _fetch_top_tracks_section(plugin, token: str, valid_range: str) -> tuple[list[dict], bool]:
    try:
        tt_data = await _exec(
            _spotify_api_request,
            "me/top/tracks",
            token,
            "GET",
            {"time_range": valid_range, "limit": 15},
        )
        tracks = [_format_discovery_track(t) for t in (tt_data or {}).get("items", []) if t]
        if tracks:
            await plugin._annotate_tracks_liked(token, tracks)
        return tracks, False
    except urllib.error.HTTPError as e:
        if e.code == 403:
            return [], True
        raise


async def _fetch_top_artists_section(token: str, valid_range: str) -> tuple[list[dict], bool]:
    try:
        ta_data = await _exec(
            _spotify_api_request,
            "me/top/artists",
            token,
            "GET",
            {"time_range": valid_range, "limit": 15},
        )
        artists = [_format_discovery_artist(a) for a in (ta_data or {}).get("items", []) if a]
        return artists, False
    except urllib.error.HTTPError as e:
        if e.code == 403:
            return [], True
        raise


async def _fetch_new_releases_section(token: str) -> list[dict]:
    personalized_albums: dict[str, dict] = {}
    artist_ids: list[str] = []
    try:
        fol_data = await _exec(_spotify_api_request, "me/following", token, "GET", {"type": "artist", "limit": 10})
        for a in ((fol_data or {}).get("artists") or {}).get("items") or []:
            if a and a.get("id") and a["id"] not in artist_ids:
                artist_ids.append(a["id"])
    except Exception:
        pass
    if len(artist_ids) < 6:
        try:
            top_a_data = await _exec(
                _spotify_api_request, "me/top/artists", token, "GET", {"time_range": "short_term", "limit": 8}
            )
            for a in (top_a_data or {}).get("items") or []:
                if a and a.get("id") and a["id"] not in artist_ids:
                    artist_ids.append(a["id"])
        except Exception:
            pass
    for aid in artist_ids[:6]:
        try:
            alb_data = await _exec(
                _spotify_api_request,
                f"artists/{aid}/albums",
                token,
                "GET",
                {"include_groups": "album,single", "limit": 4},
            )
            for alb in (alb_data or {}).get("items") or []:
                alb_id = alb.get("id") if isinstance(alb, dict) else None
                if alb_id and alb_id not in personalized_albums:
                    personalized_albums[alb_id] = alb
        except Exception:
            continue
    if personalized_albums:
        sorted_albums = sorted(
            personalized_albums.values(),
            key=lambda a: str(a.get("release_date") or ""),
            reverse=True,
        )[:15]
        return [_format_discovery_album(alb) for alb in sorted_albums]

    nr_items: list[dict] = []
    try:
        nr_data = await _exec(_spotify_api_request, "browse/new-releases", token, "GET", {"limit": 15})
        nr_items = ((nr_data or {}).get("albums") or {}).get("items", [])
    except urllib.error.HTTPError as e:
        if e.code not in (403, 404):
            raise
    if not nr_items:
        search_data = await _exec(
            _spotify_api_request,
            "search",
            token,
            "GET",
            {"q": "tag:new", "type": "album", "limit": 10},
        )
        nr_items = ((search_data or {}).get("albums") or {}).get("items", [])
    return [_format_discovery_album(alb) for alb in nr_items if alb]


async def get_discovery_feed(
    plugin,
    time_range: str = "medium_term",
    force_refresh: bool = False,
) -> dict:
    """Aggregate Made For You mixes, Top Tracks, Top Artists, and New Releases with TTL cache."""
    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    valid_range = time_range if time_range in _VALID_DISCOVERY_RANGES else "medium_term"
    bypass = bool(force_refresh)

    needs_reauth = False
    rate_limited = False
    stale = False
    retry_after = 0

    async def _get_section(cache_key: str, ttl: float, fetcher):
        nonlocal rate_limited, stale, retry_after
        now = time.monotonic()
        entry = _DISCOVERY_CACHE.get(cache_key)
        if not bypass and entry is not None and now < entry["expires_at"]:
            return entry["data"], entry.get("fallback", False)
        try:
            result = await fetcher()
            if isinstance(result, tuple):
                data, extra_flag = result
            else:
                data, extra_flag = result, False
            _DISCOVERY_CACHE[cache_key] = {
                "data": data,
                "fallback": extra_flag,
                "expires_at": time.monotonic() + ttl,
            }
            return data, extra_flag
        except SpotifyRateLimitError as rl_err:
            rate_limited = True
            retry_after = max(retry_after, int(round(rl_err.retry_after)))
            if entry is not None:
                stale = True
                return entry["data"], entry.get("fallback", False)
            return [], False

    try:
        active_backend = str((getattr(plugin, "_settings", {}) or {}).get("audio_backend", "librespot"))
        made_for_you_data, made_for_you_fallback = await _get_section(
            f"made_for_you:{active_backend}", _STATIC_TTL_SECONDS, lambda: _fetch_made_for_you_section(token, plugin)
        )
        if isinstance(made_for_you_data, dict):
            made_for_you = list(made_for_you_data.get("made_for_you") or [])
            blends = list(made_for_you_data.get("blends") or [])
            dj = made_for_you_data.get("dj")
            made_for_you_fallback = bool(made_for_you_data.get("fallback", made_for_you_fallback))
        else:
            made_for_you = list(made_for_you_data or [])
            blends = []
            dj = None
        top_tracks, reauth_tracks = await _get_section(
            f"top_tracks:{valid_range}",
            _TOP_TTL_SECONDS,
            lambda: _fetch_top_tracks_section(plugin, token, valid_range),
        )
        top_artists, reauth_artists = await _get_section(
            f"top_artists:{valid_range}",
            _TOP_TTL_SECONDS,
            lambda: _fetch_top_artists_section(token, valid_range),
        )
        new_releases, _ = await _get_section(
            "new_releases", _STATIC_TTL_SECONDS, lambda: _fetch_new_releases_section(token)
        )
        needs_reauth = bool(reauth_tracks or reauth_artists)

        return {
            "ok": True,
            "time_range": valid_range,
            "made_for_you": made_for_you,
            "made_for_you_fallback": bool(made_for_you_fallback),
            "blends": blends,
            "dj": dj,
            "cdp_active": bool(is_spotify_client_running(plugin)),
            "top_tracks": top_tracks,
            "top_artists": top_artists,
            "new_releases": new_releases,
            "needs_reauth": needs_reauth,
            "rate_limited": rate_limited,
            "stale": stale,
            "retry_after": retry_after,
        }
    except Exception as e:
        decky.logger.error("get_discovery_feed failed: %s", e)
        return {"ok": False, "error": str(e)}


async def get_search_browse_categories(plugin) -> dict:
    """Fetch live Spotify browse category tiles via CDP when spotify_client is running, with Web API fallback."""
    categories: list[dict] = []
    if is_spotify_client_running(plugin):
        try:
            cdp_cats = await _exec(cdp_fetch_browse_categories)
            if isinstance(cdp_cats, list):
                categories = cdp_cats
        except Exception as e:
            decky.logger.warning(
                "get_search_browse_categories CDP failed (%s): %s",
                type(e).__name__,
                e,
            )

    if not categories:
        try:
            token = await plugin._ensure_token()
            if token:
                data = await _exec(_spotify_api_request, "browse/categories", token, "GET", {"limit": 30})
                for item in (data or {}).get("categories", {}).get("items", []) or []:
                    if not isinstance(item, dict):
                        continue
                    cid = str(item.get("id") or "").strip()
                    name = _strip_html(item.get("name") or "").strip()
                    if not cid or not name:
                        continue
                    icons = item.get("icons") or []
                    img_url = (
                        icons[0].get("url")
                        if (isinstance(icons, list) and icons and isinstance(icons[0], dict))
                        else None
                    )
                    categories.append(
                        {
                            "id": cid,
                            "name": name,
                            "image_url": img_url,
                            "uri": f"spotify:genre:{cid}",
                        }
                    )
        except (SpotifyRateLimitError, Exception) as e:
            decky.logger.warning(
                "get_search_browse_categories Web API fallback failed (%s): %s",
                type(e).__name__,
                e,
            )

    if not categories:
        decky.logger.info("get_search_browse_categories returned empty categories (retryable=True)")

    return {"ok": True, "categories": categories, "retryable": not categories}


_BROWSE_CAT_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")
_BROWSE_JUNK_IDS = {"track_id", "here", "undefined", "null"}


async def get_browse_category_playlists(plugin, category_id: str, category_name: str = "") -> dict:
    """Fetch playlists for a Spotify browse category via CDP /genre/<id> with Web API fallback."""
    cid = str(category_id or "").strip()
    if not cid or not _BROWSE_CAT_ID_RE.match(cid) or cid.lower() in _BROWSE_JUNK_IDS:
        return {"ok": False, "error": "Invalid category_id", "playlists": []}

    playlists: list[dict] = []
    if is_spotify_client_running(plugin):
        try:
            cdp_pls = await _exec(cdp_fetch_category_playlists, cid)
            if isinstance(cdp_pls, list):
                playlists = cdp_pls
        except Exception as e:
            decky.logger.warning(
                "get_browse_category_playlists CDP failed for %s (%s): %s",
                cid,
                type(e).__name__,
                e,
            )

    if not playlists:
        try:
            token = await plugin._ensure_token()
            if token:
                data = await _exec(
                    _spotify_api_request,
                    f"browse/categories/{cid}/playlists",
                    token,
                    "GET",
                    {"limit": 30},
                )
                for item in (data or {}).get("playlists", {}).get("items", []) or []:
                    if not isinstance(item, dict):
                        continue
                    pid = str(item.get("id") or "").strip()
                    name = _strip_html(item.get("name") or "").strip()
                    if not pid or not name:
                        continue
                    images = item.get("images") or []
                    img_url = (
                        images[0].get("url")
                        if (isinstance(images, list) and images and isinstance(images[0], dict))
                        else ""
                    )
                    desc = _strip_html(item.get("description") or "").strip()
                    tracks_info = item.get("tracks") or {}
                    track_count = int(tracks_info.get("total") or 0) if isinstance(tracks_info, dict) else 0
                    playlists.append(
                        {
                            "id": pid,
                            "name": name,
                            "image_url": img_url or "",
                            "subtitle": desc if desc and desc != name else "",
                            "uri": str(item.get("uri") or f"spotify:playlist:{pid}"),
                            "track_count": track_count,
                        }
                    )
        except (SpotifyRateLimitError, Exception) as e:
            decky.logger.warning(
                "get_browse_category_playlists Web API fallback failed for %s (%s): %s",
                cid,
                type(e).__name__,
                e,
            )

    return {
        "ok": True,
        "category_id": cid,
        "category_name": _strip_html(category_name or "").strip(),
        "playlists": playlists,
    }
