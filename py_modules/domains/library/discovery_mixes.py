"""Discovery mixes formatting, sorting, partitioning, and Made For You fetching."""

import html
import re
import sys
import time

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec as _default_exec
from py_modules.integrations.cdp.client import is_spotify_client_running as _default_is_spotify_client_running
from py_modules.integrations.cdp.discovery import _classify_discovery_kind
from py_modules.integrations.cdp.discovery import cdp_fetch_discovery_mixes as _default_cdp_fetch_discovery_mixes
from py_modules.integrations.cdp.discovery import cdp_search as _default_cdp_search
from py_modules.integrations.cdp.library import cdp_get_playlist_tracks as _default_cdp_get_playlist_tracks
from py_modules.integrations.images.proxy import _image_url
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
)
from py_modules.integrations.spotify.client import _spotify_api_request as _default_spotify_api_request
from py_modules.integrations.spotify.client import is_rate_limit_breaker_open as _default_is_rate_limit_breaker_open


def _parent_attr(name: str, default):
    mod = sys.modules.get("py_modules.domains.library.discovery")
    return getattr(mod, name, default) if mod is not None else default


def _exec(fn, *args, **kwargs):
    fn_map = {
        _spotify_api_request: ("_spotify_api_request", _default_spotify_api_request),
        cdp_fetch_discovery_mixes: ("cdp_fetch_discovery_mixes", _default_cdp_fetch_discovery_mixes),
        cdp_search: ("cdp_search", _default_cdp_search),
        cdp_get_playlist_tracks: ("cdp_get_playlist_tracks", _default_cdp_get_playlist_tracks),
    }
    if fn in fn_map:
        attr_name, default_fn = fn_map[fn]
        fn = _parent_attr(attr_name, default_fn)
    return _parent_attr("_exec", _default_exec)(fn, *args, **kwargs)


def is_spotify_client_running(*args, **kwargs):
    return _parent_attr("is_spotify_client_running", _default_is_spotify_client_running)(*args, **kwargs)


def cdp_fetch_discovery_mixes(*args, **kwargs):
    return _parent_attr("cdp_fetch_discovery_mixes", _default_cdp_fetch_discovery_mixes)(*args, **kwargs)


def cdp_search(*args, **kwargs):
    return _parent_attr("cdp_search", _default_cdp_search)(*args, **kwargs)


def cdp_get_playlist_tracks(*args, **kwargs):
    return _parent_attr("cdp_get_playlist_tracks", _default_cdp_get_playlist_tracks)(*args, **kwargs)


def _spotify_api_request(*args, **kwargs):
    return _parent_attr("_spotify_api_request", _default_spotify_api_request)(*args, **kwargs)


def is_rate_limit_breaker_open(*args, **kwargs):
    return _parent_attr("is_rate_limit_breaker_open", _default_is_rate_limit_breaker_open)(*args, **kwargs)


def _get_discovery_profile_key(plugin) -> str:
    from py_modules.domains.library.discovery import _get_discovery_profile_key as _fn
    return _fn(plugin)


def _load_profile_discovery_mixes_cache(plugin):
    from py_modules.domains.library.discovery import _load_profile_discovery_mixes_cache as _fn
    return _fn(plugin)


def _save_profile_discovery_mixes_cache(plugin, mixes):
    from py_modules.domains.library.discovery import _save_profile_discovery_mixes_cache as _fn
    return _fn(plugin, mixes)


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


def _search_missing_core_mixes(*args, **kwargs):
    fn = _parent_attr("_search_missing_core_mixes", _impl__search_missing_core_mixes)
    if fn is _search_missing_core_mixes:
        fn = _impl__search_missing_core_mixes
    return fn(*args, **kwargs)


async def _impl__search_missing_core_mixes(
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

    disk_cache = await _load_profile_discovery_mixes_cache(plugin)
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
            await _save_profile_discovery_mixes_cache(plugin, cache_payload)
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
        live_uris = {
            str(entry.get("uri"))
            for entry in combined
            if isinstance(entry, dict) and entry.get("uri")
        }
        cached_raw = [
            _with_cached_suffix(m)
            for m in cached_mixes
            if isinstance(m, dict) and str(m.get("uri") or "") not in live_uris
        ]
        cached_raw.extend(
            _with_cached_suffix(b)
            for b in cached_blends
            if isinstance(b, dict) and str(b.get("uri") or "") not in live_uris
        )
        if isinstance(cached_dj, dict):
            cached_raw.append(dict(cached_dj))
        merged_core, merged_blends, merged_dj = _partition_discovery_mixes(combined + cached_raw)
        cached_only_uris = {
            str(entry.get("uri"))
            for entry in (cached_mixes + cached_blends)
            if isinstance(entry, dict) and entry.get("uri") and str(entry.get("uri")) not in live_uris
        }
        merged_core = [_with_cached_suffix(m) if m.get("uri") in cached_only_uris else m for m in merged_core]
        merged_blends = [_with_cached_suffix(b) if b.get("uri") in cached_only_uris else b for b in merged_blends]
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
            if is_rate_limit_breaker_open():
                break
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
            except SpotifyRateLimitError:
                break
            except Exception as _exc:
                decky.logger.debug(f'[discovery:726] suppressed error: {_exc}')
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
