"""Playlist cleaner analysis, batch deletes, P46-FU-01 undo snapshot trim, and smart shuffle."""

import asyncio
import random
import re
import sys
import urllib.error

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec as _default_exec
from py_modules.core.storage import get_active_storage as _default_get_active_storage
from py_modules.domains.library.playlists_crud import _normalize_playlist_id
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _parse_spotify_error,
)
from py_modules.integrations.spotify.client import _spotify_api_request as _default_spotify_api_request


def _parent_attr(name: str, default):
    mod = sys.modules.get("py_modules.domains.library.playlists")
    return getattr(mod, name, default) if mod is not None else default


def _exec(fn, *args, **kwargs):
    if fn is _spotify_api_request:
        fn = _parent_attr("_spotify_api_request", _default_spotify_api_request)
    return _parent_attr("_exec", _default_exec)(fn, *args, **kwargs)


def _spotify_api_request(*args, **kwargs):
    return _parent_attr("_spotify_api_request", _default_spotify_api_request)(*args, **kwargs)


def get_active_storage(*args, **kwargs):
    return _parent_attr("get_active_storage", _default_get_active_storage)(*args, **kwargs)


async def get_playlist_tracks(*args, **kwargs):
    from py_modules.domains.library.playlists import get_playlist_tracks as _fn
    return await _fn(*args, **kwargs)


_PLAYLIST_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_UNDO_ID_RE = re.compile(r"^[A-Fa-f0-9]{8,32}$")
_CLEANER_BATCH_LIMIT = 100
_FUZZY_DURATION_TOLERANCE_MS = 2000


def _normalize_fuzzy_text(value: str) -> str:
    """Lowercase and strip punctuation/extra whitespace for fuzzy duplicate matching."""
    return re.sub(r"[^a-z0-9]+", " ", str(value or "").lower()).strip()


def _resolve_storage(plugin):
    return get_active_storage() or getattr(plugin, "_storage", None)


async def scan_playlist_issues(
    plugin,
    playlist_id: str,
    fuzzy: bool = False,
    keep_policy: str = "oldest",
) -> dict:
    """Scan a playlist for exact/fuzzy duplicates and dead/unplayable/local tracks."""
    pid = _normalize_playlist_id(playlist_id)
    if not _PLAYLIST_ID_RE.match(pid):
        return {"ok": False, "error": "Invalid playlist_id"}
    policy = str(keep_policy or "oldest").strip().lower()
    if policy not in ("oldest", "newest"):
        policy = "oldest"

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    try:
        cur_offset = 0
        req_limit = _CLEANER_BATCH_LIMIT
        snapshot_id = ""
        try:
            meta = await _exec(
                _spotify_api_request,
                f"playlists/{pid}",
                token,
                "GET",
                {"fields": "snapshot_id"},
            )
            if isinstance(meta, dict) and meta.get("snapshot_id"):
                snapshot_id = str(meta["snapshot_id"])
        except Exception as meta_exc:
            decky.logger.warning("scan_playlist_issues(%s): snapshot_id fetch failed: %s", pid, meta_exc)
        total_scanned = 0
        dead_tracks: list[dict] = []
        playable_entries: list[dict] = []
        use_legacy_tracks = False

        while True:
            endpoint = f"playlists/{pid}/tracks" if use_legacy_tracks else f"playlists/{pid}/items"
            try:
                data = await _exec(
                    _spotify_api_request,
                    endpoint,
                    token,
                    "GET",
                    {"limit": req_limit, "offset": cur_offset, "market": "from_token"},
                )
            except urllib.error.HTTPError as e:
                if not use_legacy_tracks and e.code in (400, 403, 404):
                    use_legacy_tracks = True
                    data = await _exec(
                        _spotify_api_request,
                        f"playlists/{pid}/tracks",
                        token,
                        "GET",
                        {"limit": req_limit, "offset": cur_offset, "market": "from_token"},
                    )
                else:
                    raise

            if not isinstance(data, dict):
                break
            if not snapshot_id and data.get("snapshot_id"):
                snapshot_id = str(data.get("snapshot_id") or "")

            items_obj = data.get("items") if "items" in data else data.get("tracks")
            if isinstance(items_obj, dict):
                raw_items = items_obj.get("items") or []
                total = int(items_obj.get("total", len(raw_items)) or 0)
            elif isinstance(items_obj, list):
                raw_items = items_obj
                total = int(data.get("total", len(raw_items)) or 0)
            else:
                raw_items = []
                total = 0

            for idx, item in enumerate(raw_items):
                position = cur_offset + idx
                total_scanned += 1
                if not isinstance(item, dict):
                    dead_tracks.append(
                        {
                            "id": None,
                            "uri": "",
                            "name": "Unavailable track",
                            "artist": "",
                            "duration_ms": 0,
                            "position": position,
                            "reason": "missing",
                            "is_local": False,
                            "is_playable": False,
                            "selected": False,
                        }
                    )
                    continue

                t = item.get("item") if item.get("item") is not None else item.get("track")
                item_is_local = bool(item.get("is_local", False))
                if not isinstance(t, dict):
                    dead_tracks.append(
                        {
                            "id": None,
                            "uri": "",
                            "name": "Unavailable track",
                            "artist": "",
                            "duration_ms": 0,
                            "position": position,
                            "reason": "missing",
                            "is_local": item_is_local,
                            "is_playable": False,
                            "selected": False,
                        }
                    )
                    continue

                uri = str(t.get("uri") or "")
                tid = t.get("id")
                name = str(t.get("name") or "")
                artists = ", ".join(a.get("name", "") for a in (t.get("artists") or []) if isinstance(a, dict))
                duration_ms = int(t.get("duration_ms") or 0)
                is_local = item_is_local or bool(t.get("is_local", False)) or uri.startswith("spotify:local:")
                is_playable = t.get("is_playable")
                restrictions = t.get("restrictions") if isinstance(t.get("restrictions"), dict) else {}
                restriction_reason = str(restrictions.get("reason") or "").lower()

                entry = {
                    "id": tid,
                    "uri": uri,
                    "name": name,
                    "artist": artists,
                    "duration_ms": duration_ms,
                    "position": position,
                    "is_local": is_local,
                    "is_playable": is_playable,
                }

                if is_local:
                    dead_tracks.append({**entry, "reason": "local", "selected": False})
                elif restriction_reason == "market" or (is_playable is False and restriction_reason == "region"):
                    dead_tracks.append({**entry, "reason": "region_locked", "selected": False})
                elif is_playable is False:
                    dead_tracks.append({**entry, "reason": "unplayable", "selected": False})
                else:
                    playable_entries.append(entry)

            cur_offset += len(raw_items)
            if not raw_items or cur_offset >= total:
                break

        # Detect exact URI/ID duplicates
        flagged_positions: dict[int, dict] = {}
        exact_groups: dict[str, list[dict]] = {}
        for entry in playable_entries:
            exact_key = entry["uri"] or (f"id:{entry['id']}" if entry["id"] else "")
            if not exact_key:
                continue
            exact_groups.setdefault(exact_key, []).append(entry)

        kept_entries: list[dict] = []
        for group in exact_groups.values():
            ordered = sorted(group, key=lambda e: e["position"])
            keeper = ordered[-1] if policy == "newest" else ordered[0]
            kept_entries.append(keeper)
            for item in ordered:
                if item["position"] != keeper["position"]:
                    flagged_positions[item["position"]] = {
                        **item,
                        "keep_position": keeper["position"],
                        "match_type": "exact",
                        "selected": True,
                    }

        # Optional fuzzy duplicate matching (same normalized title + artist + duration ±2s)
        if fuzzy:
            fuzzy_buckets: dict[tuple[str, str], list[dict]] = {}
            for entry in kept_entries:
                n_title = _normalize_fuzzy_text(entry["name"])
                n_artist = _normalize_fuzzy_text(entry["artist"])
                if not n_title or not n_artist:
                    continue
                fuzzy_buckets.setdefault((n_title, n_artist), []).append(entry)

            for bucket in fuzzy_buckets.values():
                if len(bucket) < 2:
                    continue
                ordered = sorted(bucket, key=lambda e: e["position"])
                if policy == "newest":
                    ordered = list(reversed(ordered))
                clusters: list[list[dict]] = []
                for entry in ordered:
                    placed = False
                    for cluster in clusters:
                        rep = cluster[0]
                        if abs(entry["duration_ms"] - rep["duration_ms"]) <= _FUZZY_DURATION_TOLERANCE_MS:
                            cluster.append(entry)
                            placed = True
                            break
                    if not placed:
                        clusters.append([entry])
                for cluster in clusters:
                    if len(cluster) < 2:
                        continue
                    keeper = cluster[0]
                    for dup in cluster[1:]:
                        flagged_positions[dup["position"]] = {
                            **dup,
                            "keep_position": keeper["position"],
                            "match_type": "fuzzy",
                            "selected": True,
                        }

        duplicates = sorted(flagged_positions.values(), key=lambda e: e["position"])
        return {
            "ok": True,
            "playlist_id": pid,
            "snapshot_id": snapshot_id,
            "duplicates": duplicates,
            "dead_tracks": dead_tracks,
            "total_scanned": total_scanned,
        }
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except SpotifyRateLimitError as e:
        decky.logger.debug("scan_playlist_issues(%s) rate limited: %s", pid, e)
        return {"ok": False, "error": str(e), "rate_limited": True}
    except Exception as e:
        decky.logger.error("scan_playlist_issues(%s) failed: %s", pid, e)
        return {"ok": False, "error": str(e)}


async def clean_playlist_tracks(
    plugin,
    playlist_id: str,
    items_to_remove: list[dict],
    snapshot_id: str = "",
) -> dict:
    """Batch-remove selected duplicate/dead items from a playlist (<=100/req) with SQLite undo snapshot."""
    pid = _normalize_playlist_id(playlist_id)
    if not _PLAYLIST_ID_RE.match(pid):
        return {"ok": False, "error": "Invalid playlist_id"}

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    removable: list[dict] = []
    seen_keys: set[tuple[str, int]] = set()
    for raw in items_to_remove or []:
        if not isinstance(raw, dict):
            continue
        uri = str(raw.get("uri") or "").strip()
        if not uri or raw.get("is_local") or uri.startswith("spotify:local:"):
            continue
        pos_val = raw.get("position")
        # Spotify deletes every occurrence of a URI when positions is omitted: require a valid position.
        if isinstance(pos_val, bool) or not isinstance(pos_val, int) or pos_val < 0:
            continue
        key = (uri, pos_val)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        removable.append({"uri": uri, "position": pos_val})

    current_snapshot_id = str(snapshot_id or "")
    if not removable:
        return {
            "ok": True,
            "undo_id": "",
            "removed_count": 0,
            "snapshot_id": current_snapshot_id,
        }

    # Sort descending by position so earlier deletions do not shift later indices.
    removable.sort(key=lambda item: item["position"], reverse=True)

    # Persist the undo snapshot BEFORE any destructive DELETE so it survives mid-batch failures.
    undo_id = ""
    storage = _resolve_storage(plugin)
    if storage is not None and hasattr(storage, "save_cleaner_snapshot"):
        try:
            undo_id = await asyncio.to_thread(
                storage.save_cleaner_snapshot,
                pid,
                removable,
                snapshot_id=current_snapshot_id,
            )
        except Exception as snap_exc:
            decky.logger.error("clean_playlist_tracks(%s): snapshot save failed: %s", pid, snap_exc)
            return {"ok": False, "error": "Could not save undo snapshot; nothing was removed"}

    async def _trim_snapshot() -> None:
        if (
            undo_id
            and removed_so_far > 0
            and storage is not None
            and hasattr(storage, "update_cleaner_snapshot_items")
        ):
            try:
                await asyncio.to_thread(
                    storage.update_cleaner_snapshot_items,
                    undo_id,
                    removable[:removed_so_far],
                    snapshot_id=current_snapshot_id,
                )
            except Exception as trim_exc:
                decky.logger.warning(
                    "clean_playlist_tracks(%s): failed to trim undo snapshot %s: %s",
                    pid,
                    undo_id,
                    trim_exc,
                )

    removed_so_far = 0
    try:
        use_legacy_tracks = False
        for idx in range(0, len(removable), _CLEANER_BATCH_LIMIT):
            batch = removable[idx : idx + _CLEANER_BATCH_LIMIT]
            payload_items = []
            for entry in batch:
                item_obj: dict = {"uri": entry["uri"]}
                if "position" in entry:  # pragma: no branch -- position written at line 322
                    item_obj["positions"] = [entry["position"]]
                payload_items.append(item_obj)

            body: dict = {"tracks" if use_legacy_tracks else "items": payload_items}
            if current_snapshot_id:
                body["snapshot_id"] = current_snapshot_id

            try:
                res = await _exec(
                    _spotify_api_request,
                    f"playlists/{pid}/{'tracks' if use_legacy_tracks else 'items'}",
                    token,
                    "DELETE",
                    None,
                    body,
                )
            except urllib.error.HTTPError as e:
                if not use_legacy_tracks and e.code in (400, 403, 404):
                    use_legacy_tracks = True
                    fallback_body: dict = {"tracks": payload_items}
                    if current_snapshot_id:
                        fallback_body["snapshot_id"] = current_snapshot_id
                    res = await _exec(
                        _spotify_api_request,
                        f"playlists/{pid}/tracks",
                        token,
                        "DELETE",
                        None,
                        fallback_body,
                    )
                else:
                    raise

            if isinstance(res, dict) and res.get("snapshot_id"):
                current_snapshot_id = str(res["snapshot_id"])
            removed_so_far += len(batch)

        return {
            "ok": True,
            "undo_id": undo_id,
            "removed_count": len(removable),
            "snapshot_id": current_snapshot_id,
        }
    except urllib.error.HTTPError as e:
        await _trim_snapshot()
        return {
            "ok": False,
            "error": _parse_spotify_error(e),
            "undo_id": undo_id,
            "partial": removed_so_far > 0,
            "removed_count": removed_so_far,
        }
    except SpotifyRateLimitError as e:
        await _trim_snapshot()
        decky.logger.debug("clean_playlist_tracks(%s) rate limited: %s", pid, e)
        return {
            "ok": False,
            "error": str(e),
            "rate_limited": True,
            "undo_id": undo_id,
            "partial": removed_so_far > 0,
            "removed_count": removed_so_far,
        }
    except Exception as e:
        await _trim_snapshot()
        decky.logger.error("clean_playlist_tracks(%s) failed: %s", pid, e)
        return {
            "ok": False,
            "error": str(e),
            "undo_id": undo_id,
            "partial": removed_so_far > 0,
            "removed_count": removed_so_far,
        }


async def undo_playlist_clean(plugin, undo_id: str) -> dict:
    """Restore items removed by clean_playlist_tracks exactly once using its SQLite snapshot."""
    clean_undo_id = str(undo_id or "").strip()
    if not _UNDO_ID_RE.match(clean_undo_id):
        return {"ok": False, "error": "Invalid undo_id"}

    storage = _resolve_storage(plugin)
    if storage is None:
        return {"ok": False, "error": "Storage unavailable"}

    snapshot = await asyncio.to_thread(storage.get_cleaner_snapshot, clean_undo_id)
    if not snapshot:
        return {"ok": False, "error": "Undo snapshot not found"}
    if snapshot.get("restored"):
        return {"ok": False, "error": "Undo snapshot already restored"}

    token = await plugin._ensure_token()
    if not token:
        return {"ok": False, "error": "Not authenticated"}

    pid = _normalize_playlist_id(snapshot.get("playlist_id", ""))
    # Snapshot was saved in descending position order; restore in ascending order.
    restorable = [
        item
        for item in (snapshot.get("removed_items") or [])
        if isinstance(item, dict) and str(item.get("uri") or "").strip()
    ]
    restorable.sort(
        key=lambda item: item.get("position")
        if isinstance(item.get("position"), int) and not isinstance(item.get("position"), bool)
        else 1 << 60
    )
    uris = [str(item.get("uri") or "").strip() for item in restorable]
    if not pid or not uris:
        await asyncio.to_thread(storage.mark_cleaner_snapshot_restored, clean_undo_id)
        return {"ok": True, "restored_count": 0, "playlist_id": pid, "snapshot_id": ""}

    restored_so_far = 0
    current_snapshot_id = ""

    async def _trim_undo_snapshot() -> None:
        if (
            restored_so_far > 0
            and hasattr(storage, "update_cleaner_snapshot_items")
        ):
            try:
                await asyncio.to_thread(
                    storage.update_cleaner_snapshot_items,
                    clean_undo_id,
                    restorable[restored_so_far:],
                    snapshot_id=current_snapshot_id,
                )
            except Exception as trim_exc:
                decky.logger.warning(
                    "undo_playlist_clean(%s): failed to trim snapshot after partial restore: %s",
                    clean_undo_id,
                    trim_exc,
                )

    try:
        use_legacy_tracks = False
        for idx in range(0, len(uris), _CLEANER_BATCH_LIMIT):
            chunk = uris[idx : idx + _CLEANER_BATCH_LIMIT]
            endpoint = f"playlists/{pid}/{'tracks' if use_legacy_tracks else 'items'}"
            try:
                res = await _exec(
                    _spotify_api_request,
                    endpoint,
                    token,
                    "POST",
                    None,
                    {"uris": chunk},
                )
            except urllib.error.HTTPError as e:
                if not use_legacy_tracks and e.code in (400, 403, 404):
                    use_legacy_tracks = True
                    res = await _exec(
                        _spotify_api_request,
                        f"playlists/{pid}/tracks",
                        token,
                        "POST",
                        None,
                        {"uris": chunk},
                    )
                else:
                    raise
            if isinstance(res, dict) and res.get("snapshot_id"):
                current_snapshot_id = str(res["snapshot_id"])
            restored_so_far += len(chunk)

        # Only mark restored after every POST succeeded so failures stay retryable.
        if not await asyncio.to_thread(storage.mark_cleaner_snapshot_restored, clean_undo_id):
            return {"ok": False, "error": "Undo snapshot already restored"}

        return {
            "ok": True,
            "restored_count": len(uris),
            "playlist_id": pid,
            "snapshot_id": current_snapshot_id,
        }
    except urllib.error.HTTPError as e:
        await _trim_undo_snapshot()
        return {"ok": False, "error": _parse_spotify_error(e), "restored_count": restored_so_far}
    except SpotifyRateLimitError as e:
        await _trim_undo_snapshot()
        decky.logger.debug("undo_playlist_clean(%s) rate limited: %s", clean_undo_id, e)
        return {
            "ok": False,
            "error": str(e),
            "rate_limited": True,
            "restored_count": restored_so_far,
        }
    except Exception as e:
        await _trim_undo_snapshot()
        decky.logger.error("undo_playlist_clean(%s) failed: %s", clean_undo_id, e)
        return {"ok": False, "error": str(e), "restored_count": restored_so_far}


async def smart_shuffle_playlist(
    plugin,
    playlist_id: str,
    track_uris: list[str] | None = None,
    window_s: int = 86400,
    play: bool = False,
) -> dict:
    """Shuffle playlist tracks excluding tracks played by the active profile within window_s."""
    pid = _normalize_playlist_id(playlist_id)
    if track_uris is None:
        if not pid:
            return {"ok": False, "error": "Missing playlist_id"}
        res = await get_playlist_tracks(plugin, pid, offset=0, fetch_all=True)
        if not res.get("ok"):
            return {"ok": False, "error": res.get("error") or "Failed to load playlist tracks"}
        uris = [
            str(t.get("uri") or "").strip()
            for t in (res.get("tracks") or [])
            if isinstance(t, dict) and str(t.get("uri") or "").strip()
        ]
    else:
        uris = [str(u).strip() for u in track_uris if str(u or "").strip()]

    # Skip local URIs that Spotify Connect cannot queue via Web API
    uris = [u for u in uris if not u.startswith("spotify:local:")]
    if not uris:
        return {
            "ok": True,
            "uris": [],
            "total_count": 0,
            "fresh_count": 0,
            "replayed_count": 0,
            "used_fallback": False,
        }

    recent_map: dict[str, float] = {}
    storage = _resolve_storage(plugin)
    if storage is not None and hasattr(storage, "get_recent_play_history"):
        recent_map = await asyncio.to_thread(storage.get_recent_play_history, uris, window_s=window_s)

    fresh: list[str] = []
    recent: list[tuple[float, str]] = []
    for uri in uris:
        if uri in recent_map:
            recent.append((float(recent_map[uri]), uri))
        else:
            fresh.append(uri)

    random.shuffle(fresh)  # nosec B311 - non-cryptographic playlist shuffle
    recent.sort(key=lambda pair: pair[0])
    recent_uris = [uri for _, uri in recent]
    ordered = fresh + recent_uris

    if play and ordered:
        token = await plugin._ensure_token()
        if not token:
            return {"ok": False, "error": "Not authenticated"}
        try:
            await _exec(
                _spotify_api_request,
                "me/player/play",
                token,
                "PUT",
                None,
                {"uris": ordered[:100]},
            )
        except urllib.error.HTTPError as e:
            return {"ok": False, "error": _parse_spotify_error(e)}
        except SpotifyRateLimitError as e:
            decky.logger.debug("smart_shuffle_playlist(%s) rate limited: %s", pid, e)
            return {"ok": False, "error": str(e), "rate_limited": True}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    return {
        "ok": True,
        "uris": ordered[:100],
        "total_count": len(ordered),
        "fresh_count": len(fresh),
        "replayed_count": len(recent_uris),
        "used_fallback": len(fresh) == 0,
    }
