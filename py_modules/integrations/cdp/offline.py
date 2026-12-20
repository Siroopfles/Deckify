"""CDP OfflineAPI download and sync helpers."""

import json

from py_modules.core.config import (
    SPOTIFY_CDP_PORT,
    SPOTIFY_CLIENT_CACHE_DIR,
    check_disk_guardrail,
)
from py_modules.integrations.cdp.cache import (
    _OFFLINE_CACHE_LOCK,
    _normalize_offline_progress,
    _normalize_offline_state,
    _update_offline_cache_entry,
    _write_offline_cache_unlocked,
    load_offline_downloads_cache,
    save_offline_downloads_cache,
    OFFLINE_DOWNLOADS_CACHE_FILE,
)
from py_modules.integrations.cdp.client import (
    DEFAULT_CDP_TIMEOUT,
    evaluate_with_registry,
)


def cdp_set_offline_download(
    uri: str,
    download: bool,
    item_meta: dict | None = None,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
    cache_file: str | None = None,
    storage_path: str | None = None,
    min_free_gb: float = 3.0,
) -> dict:
    """Toggle offline download for a playlist, album, or episode via Official Spotify Client CDP OfflineAPI."""
    norm_uri = str(uri or "").strip()
    if not norm_uri:
        return {"ok": False, "error": "URI is required"}

    if download:
        guardrail = check_disk_guardrail(storage_path or SPOTIFY_CLIENT_CACHE_DIR, min_free_gb)
        if not guardrail.get("allowed", False):
            return {
                "ok": False,
                "uri": norm_uri,
                "offline_state": "paused_low_space",
                "guardrail": guardrail,
                "error": (
                    f"Insufficient disk space: {guardrail.get('free_gb')} GB free "
                    f"(minimum {guardrail.get('min_free_gb')} GB required)"
                ),
            }

    uri_js = json.dumps(norm_uri)
    want_js = "true" if download else "false"
    body_js = f"""
    const uri = {uri_js};
    const want = {want_js};
    const offlineApi = getService('OfflineAPI');
    const playlistApi = getService('PlaylistAPI');
    const albumApi = getService('AlbumAPI');
    const showApi = getService('ShowAPI');

    if (want) {{
      if (offlineApi && typeof offlineApi.addDownload === 'function') {{
        await offlineApi.addDownload(uri);
        return {{ ok: true, offline_state: 'downloading', progress: 0 }};
      }}
      if (offlineApi && typeof offlineApi.sync === 'function') {{
        await offlineApi.sync(uri);
        return {{ ok: true, offline_state: 'downloading', progress: 0 }};
      }}
      if (offlineApi && typeof offlineApi.setOffline === 'function') {{
        await offlineApi.setOffline(uri, true);
        return {{ ok: true, offline_state: 'downloading', progress: 0 }};
      }}
      if (offlineApi && typeof offlineApi.download === 'function') {{
        await offlineApi.download(uri);
        return {{ ok: true, offline_state: 'downloading', progress: 0 }};
      }}
      if (uri.includes(':playlist:') && playlistApi) {{
        if (typeof playlistApi.setOffline === 'function') {{
          await playlistApi.setOffline(uri, true);
          return {{ ok: true, offline_state: 'downloading', progress: 0 }};
        }}
        if (typeof playlistApi.makeAvailableOffline === 'function') {{
          await playlistApi.makeAvailableOffline(uri);
          return {{ ok: true, offline_state: 'downloading', progress: 0 }};
        }}
      }}
      if (uri.includes(':album:') && albumApi) {{
        if (typeof albumApi.setOffline === 'function') {{
          await albumApi.setOffline(uri, true);
          return {{ ok: true, offline_state: 'downloading', progress: 0 }};
        }}
        if (typeof albumApi.makeAvailableOffline === 'function') {{
          await albumApi.makeAvailableOffline(uri);
          return {{ ok: true, offline_state: 'downloading', progress: 0 }};
        }}
      }}
      if ((uri.includes(':episode:') || uri.includes(':show:')) && showApi) {{
        if (typeof showApi.setOffline === 'function') {{
          await showApi.setOffline(uri, true);
          return {{ ok: true, offline_state: 'downloading', progress: 0 }};
        }}
        if (typeof showApi.makeAvailableOffline === 'function') {{
          await showApi.makeAvailableOffline(uri);
          return {{ ok: true, offline_state: 'downloading', progress: 0 }};
        }}
      }}
      return {{ ok: false, error: 'OfflineAPI.addDownload not found' }};
    }} else {{
      if (offlineApi && typeof offlineApi.removeDownload === 'function') {{
        await offlineApi.removeDownload(uri);
        return {{ ok: true, offline_state: 'not_downloaded', progress: 0 }};
      }}
      if (offlineApi && typeof offlineApi.unsync === 'function') {{
        await offlineApi.unsync(uri);
        return {{ ok: true, offline_state: 'not_downloaded', progress: 0 }};
      }}
      if (offlineApi && typeof offlineApi.setOffline === 'function') {{
        await offlineApi.setOffline(uri, false);
        return {{ ok: true, offline_state: 'not_downloaded', progress: 0 }};
      }}
      if (offlineApi && typeof offlineApi.remove === 'function') {{
        await offlineApi.remove(uri);
        return {{ ok: true, offline_state: 'not_downloaded', progress: 0 }};
      }}
      if (uri.includes(':playlist:') && playlistApi && typeof playlistApi.setOffline === 'function') {{
        await playlistApi.setOffline(uri, false);
        return {{ ok: true, offline_state: 'not_downloaded', progress: 0 }};
      }}
      if (uri.includes(':album:') && albumApi && typeof albumApi.setOffline === 'function') {{
        await albumApi.setOffline(uri, false);
        return {{ ok: true, offline_state: 'not_downloaded', progress: 0 }};
      }}
      if ((uri.includes(':episode:') || uri.includes(':show:'))
          && showApi && typeof showApi.setOffline === 'function') {{
        await showApi.setOffline(uri, false);
        return {{ ok: true, offline_state: 'not_downloaded', progress: 0 }};
      }}
      return {{ ok: false, error: 'OfflineAPI.removeDownload not found' }};
    }}
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if not res.get("ok"):
        return {
            "ok": False,
            "uri": norm_uri,
            "error": res.get("error") or "CDP OfflineAPI request failed",
        }

    if download:
        progress = _normalize_offline_progress(res.get("progress", 0))
        state = _normalize_offline_state(res.get("offline_state") or "downloading", progress)
        if state == "not_downloaded":
            state = "downloading"
        meta = dict(item_meta) if isinstance(item_meta, dict) else {}
        entry = {
            **meta,
            "uri": norm_uri,
            "offline_state": state,
            "progress": progress,
        }
        _update_offline_cache_entry(norm_uri, entry, cache_file=cache_file)
        return {"ok": True, "uri": norm_uri, "offline_state": state, "progress": progress}

    _update_offline_cache_entry(norm_uri, None, cache_file=cache_file)
    return {"ok": True, "uri": norm_uri, "offline_state": "not_downloaded", "progress": 0}


def cdp_get_offline_status(
    uris: list[str] | None = None,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
    cache_file: str | None = None,
) -> dict:
    """Query offline download status from CDP OfflineAPI and merge with offline_downloads.json cache."""
    filter_uris = [str(u).strip() for u in (uris or []) if str(u).strip()]
    uris_js = json.dumps(filter_uris)
    body_js = f"""
    const uris = {uris_js};
    const offlineApi = getService('OfflineAPI');
    if (!offlineApi) {{
      return {{ ok: false, error: 'OfflineAPI not found' }};
    }}
    let raw = null;
    if (typeof offlineApi.getDownloadStatus === 'function') {{
      raw = await offlineApi.getDownloadStatus(uris.length ? uris : undefined);
    }} else if (typeof offlineApi.getOfflineStatus === 'function') {{
      raw = await offlineApi.getOfflineStatus(uris.length ? uris : undefined);
    }} else if (typeof offlineApi.getDownloads === 'function') {{
      raw = await offlineApi.getDownloads();
    }} else if (typeof offlineApi.getStatus === 'function') {{
      raw = await offlineApi.getStatus();
    }} else {{
      return {{ ok: false, error: 'OfflineAPI status method not found' }};
    }}
    const list = Array.isArray(raw) ? raw : (raw?.items || raw?.downloads || []);
    const rawItems = Array.isArray(list) ? list : [];
    const enriched = await Promise.all(rawItems.map(async (entry) => {{
      if (!entry || typeof entry !== 'object') return null;
      const copy = {{ ...entry }};
      const hasState = copy.offline_state != null || copy.status != null || copy.state != null;
      const hasProg = copy.progress != null || copy.percent != null;
      if (!hasState && !hasProg && copy.uri) {{
        try {{
          let avail = null;
          if (typeof offlineApi.getAvailabilitySync === 'function') {{
            avail = offlineApi.getAvailabilitySync(copy.uri);
          }} else if (typeof offlineApi.getAvailability === 'function') {{
            avail = await offlineApi.getAvailability(copy.uri);
          }}
          if (avail && typeof avail === 'object') {{
            const availState = avail.offline_state ?? avail.status ?? avail.state;
            if (availState != null) copy.offline_state = availState;
            const availProg = avail.progress ?? avail.percent;
            if (availProg != null) copy.progress = availProg;
            const availFlag = avail.availability ?? avail.available ?? avail.isOffline;
            if (availFlag != null) copy.availability = availFlag;
          }} else if (avail != null) {{
            copy.availability = avail;
          }}
        }} catch (_e) {{}}
      }}
      return copy;
    }}));
    return {{ ok: true, items: enriched.filter(Boolean) }};
    """
    cached = load_offline_downloads_cache(cache_file=cache_file)
    merged: dict[str, dict] = {}
    for k, v in cached.items():
        if isinstance(v, dict):
            prog = _normalize_offline_progress(v.get("progress", 0))
            st = _normalize_offline_state(v.get("offline_state"), prog)
            merged[k] = {**v, "uri": k, "progress": prog, "offline_state": st}

    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    source = "cache"
    if res.get("ok") and isinstance(res.get("items"), list):
        source = "cdp"
        for item in res["items"]:
            if not isinstance(item, dict):
                continue
            item_uri = str(item.get("uri") or "").strip()
            if not item_uri:
                continue
            prev = merged.get(item_uri, {})
            raw_state = item.get("offline_state") or item.get("status") or item.get("state")
            has_explicit_state = raw_state is not None and str(raw_state).strip() != ""
            has_explicit_prog = item.get("progress") is not None or item.get("percent") is not None
            if has_explicit_state or has_explicit_prog:
                prog = _normalize_offline_progress(item.get("progress", item.get("percent", 0)))
                st = _normalize_offline_state(raw_state, prog)
            else:
                avail = item.get("availability")
                if avail is None:
                    avail = item.get("available")
                if avail is None:
                    avail = item.get("isOffline")
                avail_str = str(avail or "").strip().lower()
                if avail is True or avail_str in (
                    "available",
                    "offline",
                    "downloaded",
                    "complete",
                    "completed",
                    "synced",
                    "yes",
                    "true",
                ):
                    st = "downloaded"
                    prog = 100
                elif avail_str in ("downloading", "syncing", "pending", "in_progress", "queued", "waiting"):
                    st = "downloading"
                    prog = _normalize_offline_progress(prev.get("progress", 0)) if prev else 0
                elif prev and prev.get("offline_state") and prev.get("offline_state") != "not_downloaded":
                    prog = _normalize_offline_progress(prev.get("progress", 0))
                    st = _normalize_offline_state(prev.get("offline_state"), prog)
                else:
                    # Unknown availability without prior downloaded state must not report downloaded (INT-26)
                    st = "not_downloaded"
                    prog = 0
            merged[item_uri] = {
                **prev,
                **item,
                "uri": item_uri,
                "progress": prog,
                "offline_state": st,
            }
        target_cache = cache_file or OFFLINE_DOWNLOADS_CACHE_FILE
        with _OFFLINE_CACHE_LOCK:
            latest = load_offline_downloads_cache(cache_file=target_cache)
            for k, v in merged.items():
                if (
                    k in latest
                    and isinstance(latest[k], dict)
                    and latest[k].get("offline_state") == "not_downloaded"
                    and v.get("offline_state") == "downloading"
                ):
                    continue
                latest[k] = v
            _write_offline_cache_unlocked(latest, target_cache)

    if filter_uris:
        merged = {u: merged[u] for u in filter_uris if u in merged}

    return {"ok": True, "items": merged, "source": source}


def cdp_get_offline_downloads_list(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
    cache_file: str | None = None,
) -> list[dict]:
    """Return a deterministic list of offline download entries sorted by URI."""
    res = cdp_get_offline_status(None, port=port, timeout=timeout, eval_fn=eval_fn, cache_file=cache_file)
    items = res.get("items") if isinstance(res, dict) else {}
    if not isinstance(items, dict):
        return []
    return [items[k] for k in sorted(items.keys()) if isinstance(items[k], dict)]


def cdp_remove_all_offline_downloads(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
    cache_file: str | None = None,
) -> dict:
    """Remove all offline downloads via CDP OfflineAPI and clear offline_downloads.json."""
    cached = load_offline_downloads_cache(cache_file=cache_file)
    cached_uris = sorted(cached.keys())
    uris_js = json.dumps(cached_uris)
    body_js = f"""
    const uris = {uris_js};
    const offlineApi = getService('OfflineAPI');
    const playlistApi = getService('PlaylistAPI');
    if (offlineApi && typeof offlineApi.removeAllDownloads === 'function') {{
      await offlineApi.removeAllDownloads();
      return {{ ok: true, removed_count: uris.length }};
    }}
    let removed = 0;
    for (const u of uris) {{
      try {{
        if (offlineApi && typeof offlineApi.removeDownload === 'function') {{
          await offlineApi.removeDownload(u);
          removed++;
        }} else if (offlineApi && typeof offlineApi.unsync === 'function') {{
          await offlineApi.unsync(u);
          removed++;
        }} else if (u.includes(':playlist:') && playlistApi && typeof playlistApi.setOffline === 'function') {{
          await playlistApi.setOffline(u, false);
          removed++;
        }}
      }} catch (_e) {{}}
    }}
    return {{ ok: true, removed_count: removed }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        save_offline_downloads_cache({}, cache_file=cache_file)
        return {"ok": True, "removed_count": int(res.get("removed_count", len(cached_uris)))}
    return {
        "ok": False,
        "removed_count": len(cached_uris),
        "error": res.get("error") or "CDP OfflineAPI removeAllDownloads failed",
    }
