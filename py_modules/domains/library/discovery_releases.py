"""Discovery feed assembly, browse categories, and new releases/drops handlers."""

import calendar
import re
import sys
import time
import urllib.error
import urllib.parse
from datetime import date, timedelta

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec as _default_exec
from py_modules.core.storage import get_active_storage
from py_modules.domains.library.discovery_mixes import (
    _DISCOVERY_CACHE,
    _STATIC_TTL_SECONDS,
    _TOP_TTL_SECONDS,
    _VALID_DISCOVERY_RANGES,
    _format_discovery_album,
    _format_discovery_artist,
    _format_discovery_track,
    _strip_html,
)
from py_modules.domains.library.discovery_mixes import (
    _fetch_made_for_you_section as _default_fetch_made_for_you_section,
)
from py_modules.integrations.cdp.client import is_spotify_client_running as _default_is_spotify_client_running
from py_modules.integrations.cdp.discovery import cdp_fetch_browse_categories as _default_cdp_fetch_browse_categories
from py_modules.integrations.cdp.discovery import cdp_fetch_category_playlists as _default_cdp_fetch_category_playlists
from py_modules.integrations.images.proxy import _image_url
from py_modules.integrations.spotify.client import (
    PRIORITY_BACKGROUND,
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
        cdp_fetch_browse_categories: ("cdp_fetch_browse_categories", _default_cdp_fetch_browse_categories),
        cdp_fetch_category_playlists: ("cdp_fetch_category_playlists", _default_cdp_fetch_category_playlists),
    }
    if fn in fn_map:
        attr_name, default_fn = fn_map[fn]
        fn = _parent_attr(attr_name, default_fn)
    return _parent_attr("_exec", _default_exec)(fn, *args, **kwargs)


def is_spotify_client_running(*args, **kwargs):
    return _parent_attr("is_spotify_client_running", _default_is_spotify_client_running)(*args, **kwargs)


def cdp_fetch_browse_categories(*args, **kwargs):
    return _parent_attr("cdp_fetch_browse_categories", _default_cdp_fetch_browse_categories)(*args, **kwargs)


def cdp_fetch_category_playlists(*args, **kwargs):
    return _parent_attr("cdp_fetch_category_playlists", _default_cdp_fetch_category_playlists)(*args, **kwargs)


async def _fetch_made_for_you_section(*args, **kwargs):
    return await _parent_attr("_fetch_made_for_you_section", _default_fetch_made_for_you_section)(*args, **kwargs)


async def _fetch_top_tracks_section(*args, **kwargs):
    fn = _parent_attr("_fetch_top_tracks_section", _impl__fetch_top_tracks_section)
    if fn is _fetch_top_tracks_section:
        fn = _impl__fetch_top_tracks_section
    return await fn(*args, **kwargs)


async def _fetch_top_artists_section(*args, **kwargs):
    fn = _parent_attr("_fetch_top_artists_section", _impl__fetch_top_artists_section)
    if fn is _fetch_top_artists_section:
        fn = _impl__fetch_top_artists_section
    return await fn(*args, **kwargs)


async def _fetch_new_releases_section(*args, **kwargs):
    fn = _parent_attr("_fetch_new_releases_section", _impl__fetch_new_releases_section)
    if fn is _fetch_new_releases_section:
        fn = _impl__fetch_new_releases_section
    return await fn(*args, **kwargs)


def _spotify_api_request(*args, **kwargs):
    return _parent_attr("_spotify_api_request", _default_spotify_api_request)(*args, **kwargs)


def is_rate_limit_breaker_open(*args, **kwargs):
    return _parent_attr("is_rate_limit_breaker_open", _default_is_rate_limit_breaker_open)(*args, **kwargs)


def _get_discovery_profile_key(plugin) -> str:
    from py_modules.domains.library.discovery import _get_discovery_profile_key as _fn
    return _fn(plugin)


async def _impl__fetch_top_tracks_section(plugin, token: str, valid_range: str) -> tuple[list[dict], bool]:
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


async def _impl__fetch_top_artists_section(token: str, valid_range: str) -> tuple[list[dict], bool]:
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


async def _impl__fetch_new_releases_section(token: str) -> list[dict]:
    personalized_albums: dict[str, dict] = {}
    artist_ids: list[str] = []
    try:
        fol_data = await _exec(_spotify_api_request, "me/following", token, "GET", {"type": "artist", "limit": 10})
        for a in ((fol_data or {}).get("artists") or {}).get("items") or []:
            if a and a.get("id") and a["id"] not in artist_ids:
                artist_ids.append(a["id"])
    except SpotifyRateLimitError:
        raise
    except Exception as _exc:
        decky.logger.debug(f'[discovery:853] suppressed error: {_exc}')
    if len(artist_ids) < 6:
        try:
            top_a_data = await _exec(
                _spotify_api_request, "me/top/artists", token, "GET", {"time_range": "short_term", "limit": 8}
            )
            for a in (top_a_data or {}).get("items") or []:
                if a and a.get("id") and a["id"] not in artist_ids:
                    artist_ids.append(a["id"])
        except SpotifyRateLimitError:
            raise
        except Exception as _exc:
            decky.logger.debug(f'[discovery:863] suppressed error: {_exc}')
    for aid in artist_ids[:6]:
        if is_rate_limit_breaker_open():
            break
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
        except SpotifyRateLimitError:
            break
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
        if is_rate_limit_breaker_open():
            raise SpotifyRateLimitError("Rate limit circuit breaker open", retry_after=0.0)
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
        from py_modules.domains.library.discovery import _get_discovery_profile_key

        profile_key = _get_discovery_profile_key(plugin)
        active_backend = str((getattr(plugin, "_settings", {}) or {}).get("audio_backend", "librespot"))
        made_for_you_data, made_for_you_fallback = await _get_section(
            f"made_for_you:{profile_key}:{active_backend}",
            _STATIC_TTL_SECONDS,
            lambda: _fetch_made_for_you_section(token, plugin),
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
            f"top_tracks:{profile_key}:{valid_range}",
            _TOP_TTL_SECONDS,
            lambda: _fetch_top_tracks_section(plugin, token, valid_range),
        )
        top_artists, reauth_artists = await _get_section(
            f"top_artists:{profile_key}:{valid_range}",
            _TOP_TTL_SECONDS,
            lambda: _fetch_top_artists_section(token, valid_range),
        )
        new_releases, _ = await _get_section(
            f"new_releases:{profile_key}",
            _STATIC_TTL_SECONDS,
            lambda: _fetch_new_releases_section(token),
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
        if is_rate_limit_breaker_open():
            decky.logger.debug("get_search_browse_categories skipped Web API fallback: rate limit circuit breaker open")
            return {"ok": True, "categories": [], "retryable": False, "rate_limited": True}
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
                    img_url = _image_url(icons) if isinstance(icons, list) else None
                    categories.append(
                        {
                            "id": cid,
                            "name": name,
                            "image_url": img_url,
                            "uri": f"spotify:genre:{cid}",
                        }
                    )
        except SpotifyRateLimitError as e:
            decky.logger.debug(
                "get_search_browse_categories Web API fallback skipped due to rate limit: %s",
                e,
            )
            return {"ok": True, "categories": [], "retryable": False, "rate_limited": True}
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                decky.logger.warning(
                    "get_search_browse_categories Web API fallback denied (HTTP %s): %s — not retrying",
                    e.code,
                    e,
                )
                return {"ok": True, "categories": [], "retryable": False}
            decky.logger.warning(
                "get_search_browse_categories Web API fallback failed (%s): %s",
                type(e).__name__,
                e,
            )
        except Exception as e:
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
        if is_rate_limit_breaker_open():
            decky.logger.debug(
                "get_browse_category_playlists skipped Web API fallback for %s: rate limit circuit breaker open",
                cid,
            )
            return {
                "ok": True,
                "category_id": cid,
                "category_name": _strip_html(category_name or "").strip(),
                "playlists": [],
                "rate_limited": True,
            }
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
                    img_url = _image_url(images)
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
        except SpotifyRateLimitError as e:
            decky.logger.debug(
                "get_browse_category_playlists Web API fallback skipped for %s due to rate limit: %s",
                cid,
                e,
            )
            return {
                "ok": False,
                "category_id": cid,
                "category_name": _strip_html(category_name or "").strip(),
                "playlists": playlists,
                "rate_limited": True,
                "error": str(e),
            }
        except urllib.error.HTTPError as e:
            if e.code == 429:
                return {
                    "ok": False,
                    "category_id": cid,
                    "category_name": _strip_html(category_name or "").strip(),
                    "playlists": playlists,
                    "rate_limited": True,
                    "error": str(e),
                }
            if e.code in (401, 403):
                return {
                    "ok": False,
                    "category_id": cid,
                    "category_name": _strip_html(category_name or "").strip(),
                    "playlists": playlists,
                    "retryable": False,
                    "error": str(e),
                }
            decky.logger.warning(
                "get_browse_category_playlists Web API fallback HTTP %s for %s: %s",
                e.code,
                cid,
                e,
            )
        except Exception as e:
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


_NEW_DROPS_DEFAULT_TTL_S = 86400  # 24 hours (protect Spotify 24h Development Mode quota)
_NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN = 8
_NEW_DROPS_MAX_FOLLOWING_PAGES = 20
_NEW_DROPS_STATUS: dict[str, dict] = {}


def _is_within_last_n_days(
    release_date: str,
    precision: str = "day",
    days: int = 30,
    today: date | None = None,
) -> bool:
    """Return True if a Spotify release_date falls within the last `days` days."""
    raw = str(release_date or "").strip()
    if not raw:
        return False
    ref_today = today if today is not None else date.today()
    cutoff = ref_today - timedelta(days=max(0, int(days)))
    prec = str(precision or "day").strip().lower()
    parts = raw.split("-")
    try:
        if prec == "day" and len(parts) >= 3:
            parsed = date(int(parts[0]), int(parts[1]), int(parts[2]))
            return cutoff <= parsed <= (ref_today + timedelta(days=1))
        if prec == "month" and len(parts) >= 2:
            year = int(parts[0])
            month = int(parts[1])
            start = date(year, month, 1)
            last_day = calendar.monthrange(year, month)[1]
            end = date(year, month, last_day)
            return end >= cutoff and start <= (ref_today + timedelta(days=1))
        if prec == "year" and len(parts) >= 1:
            year = int(parts[0])
            # Year-precision dates are ambiguous; only match if Jan 1 falls inside the window.
            return cutoff <= date(year, 1, 1) <= (ref_today + timedelta(days=1))
    except (TypeError, ValueError):
        return False
    return False


def get_new_drops_status(profile_id: str | None = None) -> dict:
    """Return the latest New Drops scan status for the given or active profile."""
    store = get_active_storage()
    pid = profile_id or (store.get_active_profile_id() if store is not None else "default")
    status = _NEW_DROPS_STATUS.get(pid)
    if not isinstance(status, dict):
        return {
            "scanning": False,
            "checked": 0,
            "total": 0,
            "rate_limited": False,
            "updated_at": 0.0,
        }
    return dict(status)


async def get_new_drops(
    plugin,
    force_refresh: bool = False,
    max_age_s: int = _NEW_DROPS_DEFAULT_TTL_S,
    window_days: int = 30,
) -> dict:
    """Scan all followed artists incrementally (no hard cap) and return releases from the last window_days."""
    token = await plugin._ensure_token()
    if not token:
        return {
            "ok": False,
            "error": "Not authenticated",
            "releases": [],
            "status": get_new_drops_status(),
        }

    store = getattr(plugin, "_storage", None) or get_active_storage()
    profile_id = store.get_active_profile_id() if store is not None else "default"
    status = {
        "scanning": True,
        "checked": 0,
        "total": 0,
        "rate_limited": False,
        "updated_at": time.time(),
    }
    _NEW_DROPS_STATUS[profile_id] = status

    artists: list[dict] = []
    seen_artist_ids: set[str] = set()
    after_cursor: str | None = None
    rate_limited = False
    following_pages = 0

    while following_pages < _NEW_DROPS_MAX_FOLLOWING_PAGES:
        if is_rate_limit_breaker_open():
            rate_limited = True
            break
        following_pages += 1
        params: dict[str, str | int] = {"type": "artist", "limit": 50}
        if after_cursor:
            params["after"] = after_cursor
        try:
            page = await _exec(
                _spotify_api_request,
                "me/following",
                token,
                "GET",
                params,
                None,
                PRIORITY_BACKGROUND,
            )
        except SpotifyRateLimitError:
            rate_limited = True
            break
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                rate_limited = True
                break
            decky.logger.debug("New Drops followed artists HTTP %s", exc.code)
            break
        except Exception as exc:
            decky.logger.debug("New Drops followed artists fetch failed: %s", exc)
            break

        artists_block = (page or {}).get("artists") or {}
        items = artists_block.get("items") or []
        for item in items:
            if not isinstance(item, dict):
                continue
            aid = str(item.get("id") or "").strip()
            if aid and aid not in seen_artist_ids:
                seen_artist_ids.add(aid)
                artists.append({"id": aid, "name": str(item.get("name") or "")})

        cursors = artists_block.get("cursors") or {}
        next_after = str(cursors.get("after") or "").strip()
        if not next_after or next_after == after_cursor or not items:
            break
        after_cursor = next_after

    artist_ids = [a["id"] for a in artists]
    status["total"] = len(artist_ids)
    status["rate_limited"] = rate_limited
    _NEW_DROPS_STATUS[profile_id] = dict(status)

    cached_map: dict[str, dict] = {}
    if store is not None and artist_ids and hasattr(store, "get_cached_artist_releases"):
        try:
            # Always load cached entries so force_refresh preserves artists #9..N past the live fetch cap.
            cached_map = store.get_cached_artist_releases(artist_ids, max_age_s=max_age_s) or {}
        except Exception as exc:
            decky.logger.debug("New Drops cache read failed: %s", exc)
            cached_map = {}

    releases_by_artist: dict[str, list[dict]] = {}
    for aid, entry in cached_map.items():
        if isinstance(entry, dict) and isinstance(entry.get("releases"), list):
            releases_by_artist[aid] = list(entry["releases"])

    checked = len(releases_by_artist)
    status["checked"] = checked
    _NEW_DROPS_STATUS[profile_id] = dict(status)

    if not rate_limited:
        live_fetches = 0
        for artist in artists:
            aid = artist["id"]
            if not force_refresh and aid in releases_by_artist:
                continue
            if live_fetches >= _NEW_DROPS_MAX_LIVE_FETCHES_PER_RUN:
                break
            if is_rate_limit_breaker_open():
                rate_limited = True
                break
            live_fetches += 1
            try:
                alb_data = await _exec(
                    _spotify_api_request,
                    f"artists/{aid}/albums",
                    token,
                    "GET",
                    {"include_groups": "album,single", "limit": 50},
                    None,
                    PRIORITY_BACKGROUND,
                )
            except SpotifyRateLimitError:
                rate_limited = True
                break
            except urllib.error.HTTPError as exc:
                if exc.code == 429:
                    rate_limited = True
                    break
                decky.logger.debug("New Drops albums HTTP %s for %s", exc.code, aid)
                continue
            except Exception as exc:
                decky.logger.debug("New Drops albums fetch failed for %s: %s", aid, exc)
                continue

            formatted_releases: list[dict] = []
            for alb in (alb_data or {}).get("items") or []:
                if not isinstance(alb, dict):
                    continue
                alb_id = str(alb.get("id") or "").strip()
                if not alb_id:
                    continue
                entry = _format_discovery_album(alb)
                entry["release_date_precision"] = str(alb.get("release_date_precision") or "day")
                entry["album_type"] = str(alb.get("album_type") or alb.get("album_group") or "album")
                formatted_releases.append(entry)

            releases_by_artist[aid] = formatted_releases
            checked += 1
            status["checked"] = checked
            _NEW_DROPS_STATUS[profile_id] = dict(status)

            if store is not None and hasattr(store, "upsert_artist_releases"):
                try:
                    store.upsert_artist_releases(aid, artist["name"], formatted_releases)
                except Exception as exc:
                    decky.logger.debug("New Drops cache write failed for %s: %s", aid, exc)

    # Deduplicate releases by album_id and filter to last window_days
    deduped: dict[str, dict] = {}
    today = date.today()
    for rel_list in releases_by_artist.values():
        for rel in rel_list:
            if not isinstance(rel, dict):
                continue
            alb_id = str(rel.get("id") or "").strip()
            if not alb_id or alb_id in deduped:
                continue
            r_date = str(rel.get("release_date") or "")
            r_prec = str(rel.get("release_date_precision") or "day")
            if _is_within_last_n_days(r_date, r_prec, days=window_days, today=today):
                deduped[alb_id] = rel

    sorted_releases = sorted(
        deduped.values(),
        key=lambda r: str(r.get("release_date") or ""),
        reverse=True,
    )

    final_status = {
        "scanning": False,
        "checked": checked,
        "total": len(artist_ids),
        "rate_limited": rate_limited,
        "updated_at": time.time(),
    }
    _NEW_DROPS_STATUS[profile_id] = dict(final_status)

    return {
        "ok": True,
        "releases": sorted_releases,
        "status": final_status,
    }


async def refresh_new_drops(plugin, window_days: int = 30) -> dict:
    """Force a fresh New Drops scan across all followed artists."""
    return await get_new_drops(
        plugin,
        force_refresh=True,
        max_age_s=_NEW_DROPS_DEFAULT_TTL_S,
        window_days=window_days,
    )
