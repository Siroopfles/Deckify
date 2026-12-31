"""One-way leaf helpers for liked-track caching/toggling, mix URIs, CDP fallback, and device matching."""

from __future__ import annotations

import json
import os
import socket
import time
import urllib.error
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

from py_modules.core.decky_shim import decky

_LIKED_CACHE_MAX_ENTRIES = 500
_LIKED_CACHE_TTL_S = 300


def _set_liked_cache_entry(plugin: Any, track_id: str, liked: bool, now: float | None = None) -> None:
    """Write liked status via plugin._set_cached_liked or a bounded OrderedDict LRU fallback."""
    current = time.time() if now is None else now
    set_liked = getattr(plugin, "_set_cached_liked", None)
    if callable(set_liked):
        set_liked(track_id, liked, current)
        return
    cache = getattr(plugin, "_liked_cache", None)
    if not isinstance(cache, OrderedDict):
        cache = OrderedDict(cache.items()) if isinstance(cache, dict) else OrderedDict()
        plugin._liked_cache = cache
    expired = [k for k, (ts, _) in list(cache.items()) if (current - ts) >= _LIKED_CACHE_TTL_S]
    for k in expired:
        cache.pop(k, None)
    cache[track_id] = (current, bool(liked))
    cache.move_to_end(track_id)
    while len(cache) > _LIKED_CACHE_MAX_ENTRIES:
        cache.popitem(last=False)


async def check_tracks_liked(
    plugin: Any,
    token: str,
    track_ids: list[str],
    *,
    exec_fn: Callable[..., Any],
    api_request_fn: Callable[..., Any],
) -> dict[str, bool]:
    """Batch-check saved status via Spotify's /me/library/contains endpoint with cache."""
    raw_ids = [str(tid).strip().split(":")[-1] for tid in track_ids if tid and str(tid).strip()]
    clean_ids = [tid for tid in dict.fromkeys(raw_ids) if tid]
    if not clean_ids:
        return {}
    result: dict[str, bool] = {}
    missing_ids: list[str] = []
    now = time.time()
    get_liked = getattr(plugin, "_get_cached_liked", None)
    for tid in clean_ids:
        if callable(get_liked):
            cached_flag = get_liked(tid, now)
            if cached_flag is not None:
                result[tid] = cached_flag
                continue
        elif tid in plugin._liked_cache and (now - plugin._liked_cache[tid][0]) < 300:
            result[tid] = plugin._liked_cache[tid][1]
            continue
        missing_ids.append(tid)

    if not missing_ids:
        return result

    for i in range(0, len(missing_ids), 40):
        chunk = missing_ids[i : i + 40]
        uris_str = ",".join(f"spotify:track:{tid}" for tid in chunk)
        try:
            res = await exec_fn(
                api_request_fn,
                "me/library/contains",
                token,
                "GET",
                {"uris": uris_str},
            )
            if isinstance(res, list):
                for tid, flag in zip(chunk, res, strict=False):
                    b_flag = bool(flag)
                    result[tid] = b_flag
                    _set_liked_cache_entry(plugin, tid, b_flag, now)
        except Exception as e:
            decky.logger.warning("me/library/contains check failed: %s", e)
    return result


async def annotate_tracks_liked(plugin: Any, token: str, tracks: list[dict]) -> None:
    """Enrich a track collection with is_liked flags."""
    ids = [t.get("id") for t in tracks if t.get("id")]
    liked_map = await plugin._check_tracks_liked(token, ids)
    for t in tracks:
        tid = t.get("id")
        t["is_liked"] = bool(liked_map.get(tid, False)) if tid else False


async def toggle_like_track(
    plugin: Any,
    track_id: str = "",
    liked: bool | None = None,
    *,
    exec_fn: Callable[..., Any],
    api_request_fn: Callable[..., Any],
    get_active_storage_fn: Callable[[], Any],
    get_local_player_fn: Callable[[Any], Any],
    cdp_toggle_like_fn: Callable[..., Any],
    parse_error_fn: Callable[[Any], str],
    is_offline_fn: Callable[[Any], bool],
    enqueue_offline_fn: Callable[..., Any],
) -> dict:
    """Save or remove track from user's Liked Songs library."""
    target_id = (track_id or plugin._poll_track_id or "").strip()
    track_meta = getattr(plugin, "_track_meta", None) or {}
    local_player = get_local_player_fn(plugin)
    if target_id.startswith("local:") or (
        not track_id and (track_meta.get("is_local") or (local_player is not None and local_player.is_active))
    ):
        return {"ok": False, "error": "Not available for local files", "local": True}
    if target_id.startswith("spotify:track:"):
        target_id = target_id.split(":")[-1]
    if not target_id:
        return {"ok": False, "error": "No active track"}

    offline = is_offline_fn(plugin)
    token = None if offline else await plugin._ensure_token()
    if not offline and not token:
        return {"ok": False, "error": "Not authenticated"}

    if liked is None:
        if target_id == plugin._poll_track_id:
            target_liked = not plugin._is_liked
        elif offline:
            get_cached = getattr(plugin, "_get_cached_liked", None)
            cached_val = get_cached(target_id) if callable(get_cached) else None
            target_liked = not bool(cached_val)
        else:
            checked = await plugin._check_tracks_liked(token, [target_id])
            target_liked = not checked.get(target_id, False)
    else:
        target_liked = bool(liked)

    if offline and get_active_storage_fn() is not None:
        mutation_type = "like_track" if target_liked else "unlike_track"
        enqueue_offline_fn(
            mutation_type,
            f"track:{target_id}",
            {"track_id": target_id, "liked": target_liked},
        )
        now = time.time()
        _set_liked_cache_entry(plugin, target_id, target_liked, now)
        if target_id == plugin._poll_track_id:
            plugin._is_liked = target_liked
            if plugin._track_meta:
                plugin._track_meta["is_liked"] = target_liked
                await decky.emit("track_metadata", plugin._track_meta)
        return {"ok": True, "queued": True, "track_id": target_id, "is_liked": target_liked}

    if not token:
        return {
            "ok": False,
            "error": "Offline mode: local storage unavailable" if offline else "Not authenticated",
            "offline": bool(offline),
        }

    method = "PUT" if target_liked else "DELETE"
    try:
        await exec_fn(
            api_request_fn,
            "me/library",
            token,
            method,
            {"uris": f"spotify:track:{target_id}"},
        )
        now = time.time()
        _set_liked_cache_entry(plugin, target_id, target_liked, now)
        if target_id == plugin._poll_track_id:
            plugin._is_liked = target_liked
            if plugin._track_meta:
                plugin._track_meta["is_liked"] = target_liked
                await decky.emit("track_metadata", plugin._track_meta)
        return {"ok": True, "track_id": target_id, "is_liked": target_liked}
    except urllib.error.HTTPError as e:
        if getattr(e, "code", None) == 403:
            is_spotify_client = plugin._settings.get("audio_backend") == "spotify_client" and bool(
                getattr(plugin, "_spotify_client_process", None) and plugin._spotify_client_process.poll() is None
            )
            if is_spotify_client:
                try:
                    cdp_res = await exec_fn(
                        cdp_toggle_like_fn,
                        f"spotify:track:{target_id}",
                        target_liked,
                    )
                    if isinstance(cdp_res, dict) and cdp_res.get("ok"):
                        _set_liked_cache_entry(plugin, target_id, target_liked)
                        if target_id == plugin._poll_track_id:
                            plugin._is_liked = target_liked
                            if plugin._track_meta:
                                plugin._track_meta["is_liked"] = target_liked
                                await decky.emit("track_metadata", plugin._track_meta)
                        return {"ok": True, "track_id": target_id, "is_liked": target_liked}
                except Exception as cdp_err:
                    decky.logger.warning(
                        "toggle_like_track(%s) CDP fallback failed: %s",
                        target_id,
                        cdp_err,
                    )
            decky.logger.warning("toggle_like_track(%s) 403 Forbidden: %s", target_id, e)
            return {
                "ok": False,
                "error": "Spotify rejected library access (403 Forbidden). Re-authenticate in Settings or check Spotify Developer Mode allowlist.",  # noqa: E501
            }
        return {"ok": False, "error": parse_error_fn(e)}
    except Exception as e:
        decky.logger.error("toggle_like_track(%s) failed: %s", target_id, e)
        return {"ok": False, "error": str(e)}


def _resolve_cached_mix_uris(context_uri: str, *, load_cache_fn: Callable[[], Any]) -> list[str]:
    """Return cached track URIs for an algorithmic mix from discovery_mixes.json, or []."""
    if not context_uri or not isinstance(context_uri, str):
        return []
    target = context_uri.strip()
    if not target:
        return []
    pid = target.split(":")[-1] if ":" in target else target
    disk_cache = load_cache_fn()
    mixes = disk_cache.get("mixes") if isinstance(disk_cache, dict) else None
    if not isinstance(mixes, list):
        return []
    for m in mixes:
        if not isinstance(m, dict):
            continue
        m_uri = str(m.get("uri") or "").strip()
        m_id = str(m.get("id") or "").strip()
        if (
            (m_uri and m_uri == target)
            or (m_id and pid and m_id == pid)
            or (m_uri and pid and m_uri.endswith(f":{pid}"))
        ):
            raw_uris = m.get("uris")
            if not (isinstance(raw_uris, list) and raw_uris) and isinstance(m.get("tracks"), list):
                raw_uris = [t.get("uri") for t in m["tracks"] if isinstance(t, dict) and t.get("uri")]
            clean = [u for u in (raw_uris or []) if isinstance(u, str) and u.strip()]
            if clean:
                return clean
    return []


def _build_uris_body(
    uris: list[str],
    offset_uri: str | None = None,
    position: int = 0,
    position_ms: int | None = None,
) -> dict:
    """Build a PUT /v1/me/player/play body using uris[] without context_uri."""
    body: dict = {}
    if offset_uri and offset_uri in uris:
        idx = uris.index(offset_uri)
        body["uris"] = uris[idx:]
        body["offset"] = {"position": 0}
    else:
        body["uris"] = list(uris)
        if position > 0:
            body["offset"] = {"position": position}
    if position_ms is not None and int(position_ms) > 0:
        body["position_ms"] = int(position_ms)
    return body


async def _try_cdp_play_fallback(
    plugin: Any,
    body: dict,
    *,
    is_spotify_running_fn: Callable[[Any], bool],
    exec_fn: Callable[..., Any],
    cdp_play_context_fn: Callable[..., Any],
    cdp_eval_fn: Callable[..., Any],
) -> dict | None:
    """Attempt local CDP PlayerAPI.play fallback when spotify_client is running."""
    if not body or not is_spotify_running_fn(plugin):
        return None
    ctx_uri = str(body.get("context_uri") or "").strip()
    uris = [str(u).strip() for u in (body.get("uris") or []) if str(u).strip()]
    try:
        if ctx_uri.startswith("spotify:playlist:"):
            res = await exec_fn(cdp_play_context_fn, ctx_uri)
            if isinstance(res, dict) and res.get("ok"):
                return {"ok": True}
        elif ctx_uri:
            body_js = f"""
            const uri = {json.dumps(ctx_uri)};
            const playerApi = getService('PlayerAPI');
            if (!playerApi || typeof playerApi.play !== 'function') {{
              return {{ ok: false, error: 'PlayerAPI.play unavailable' }};
            }}
            try {{
              await playerApi.play({{ uri }}, {{}}, {{}});
              return {{ ok: true, uri }};
            }} catch (e) {{
              return {{ ok: false, error: e?.message || String(e) }};
            }}
            """
            res = await exec_fn(cdp_eval_fn, body_js)
            if isinstance(res, dict) and res.get("ok"):
                return {"ok": True}
        elif uris:
            body_js = f"""
            const uris = {json.dumps(uris)};
            const playerApi = getService('PlayerAPI');
            if (!playerApi || typeof playerApi.play !== 'function') {{
              return {{ ok: false, error: 'PlayerAPI.play unavailable' }};
            }}
            try {{
              await playerApi.play({{ uri: uris[0] }}, {{}}, {{}});
              if (uris.length > 1 && typeof playerApi.addToQueue === 'function') {{
                await playerApi.addToQueue(uris.slice(1).map((u) => ({{ uri: u }})));
              }}
              return {{ ok: true, count: uris.length }};
            }} catch (e) {{
              return {{ ok: false, error: e?.message || String(e) }};
            }}
            """
            res = await exec_fn(cdp_eval_fn, body_js)
            if isinstance(res, dict) and res.get("ok"):
                return {"ok": True}
    except Exception as e:
        decky.logger.warning("CDP playback fallback failed: %s", e)
    return None


def _read_dmi_attr(dmi_root: str, attr: str) -> str:
    """Safely read a DMI sysfs attribute, returning empty string on OSError."""
    try:
        with open(os.path.join(dmi_root, attr), encoding="utf-8") as f:
            return f.read().strip().lower()
    except OSError:
        return ""


_DEFAULT_DMI_ROOT = "/sys/devices/virtual/dmi/id"
_DEFAULT_SYSFS_ROOT = "/sys/class/power_supply"
_cached_host_hardware_label: str | None = None


def detect_host_hardware_label(
    dmi_root: str = _DEFAULT_DMI_ROOT,
    sysfs_root: str = _DEFAULT_SYSFS_ROOT,
    *,
    read_power_supply_fn: Callable[[str], tuple[bool, Any]],
) -> str:
    """Detect user-facing hardware label ('Steam Deck', 'Steam Machine', or 'Local Device')."""
    global _cached_host_hardware_label
    use_cache = dmi_root == _DEFAULT_DMI_ROOT and sysfs_root == _DEFAULT_SYSFS_ROOT
    if use_cache and _cached_host_hardware_label is not None:
        return _cached_host_hardware_label

    product_name = _read_dmi_attr(dmi_root, "product_name")
    board_name = _read_dmi_attr(dmi_root, "board_name")
    dmi_values = (product_name, board_name)

    if any(token in val for val in dmi_values for token in ("jupiter", "galileo", "steam deck")):
        label = "Steam Deck"
    elif any(token in val for val in dmi_values for token in ("steam machine", "fremont")):
        label = "Steam Machine"
    else:
        try:
            has_battery, _ = read_power_supply_fn(sysfs_root)
        except OSError:
            return "Local Device"
        label = "Steam Machine" if not has_battery else "Local Device"

    if use_cache:
        _cached_host_hardware_label = label
    return label


def _match_local_device(devices: list, local_device_name: str) -> dict | None:
    """Find the local Steam Deck device in a Spotify Connect device list."""
    candidates = {
        c.strip().lower()
        for c in (local_device_name, "deckify", socket.gethostname())
        if isinstance(c, str) and c.strip()
    }
    for dev in devices:
        if not isinstance(dev, dict):
            continue
        name = (dev.get("name") or "").strip().lower()
        if name and name in candidates and dev.get("id"):
            return dev
    return None
