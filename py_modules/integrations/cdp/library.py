"""CDP library, playlist, folder tree, liked tracks, and podcast episode helpers."""

import json

from py_modules.core.config import SPOTIFY_CDP_PORT
from py_modules.integrations.cdp.client import (
    _REGISTRY_PREAMBLE_JS,
    DEFAULT_CDP_TIMEOUT,
    _strip_html,
    evaluate_with_registry,
)


def cdp_fetch_folder_tree(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 6.0,
    eval_fn=None,
) -> list[dict] | None:
    """Extract the user's recursive folder & playlist tree from RootlistAPI via CDP."""
    body_js = """
    const rootlistAPI = getService('RootlistAPI');
    if (!rootlistAPI || typeof rootlistAPI.getContents !== 'function') {
      return { ok: false, error: 'RootlistAPI unavailable' };
    }
    const root = await rootlistAPI.getContents({ limit: 5000, flatten: false });
    const mapFolder = (node) => {
      const uri = node.uri || '';
      const fid = uri.includes(':folder:') ? ('sp-' + uri.split(':folder:')[1]) : ('sp-' + (node.name || 'folder'));
      const subfolders = [];
      const playlists = [];
      const playlist_ids = [];
      for (const child of (node.items || [])) {
        if (child.type === 'folder') {
          const sf = mapFolder(child);
          if (sf.playlists.length > 0 || sf.subfolders.length > 0) {
            subfolders.push(sf);
          }
        } else if (child.type === 'playlist' && child.uri && child.name && child.name.trim() !== '') {
          const pid = child.uri.split(':').pop();
          playlist_ids.push(pid);
          playlists.push({
            id: pid,
            name: child.name,
            uri: child.uri,
            image_url: parseImg(child.images),
            track_count: child.totalLength || 0,
            owner_id: child.owner?.username || child.owner?.id || '',
            can_mix: Boolean(child.canMixPlaylist),
            is_mixed: Array.isArray(child.appliedLenses) && child.appliedLenses.includes('mix')
          });
        }
      }
      return {
        id: fid,
        uri: uri,
        name: node.name || 'Folder',
        source: 'spotify_client',
        playlist_ids,
        playlists,
        subfolders
      };
    };
    const tree = (root.items || [])
      .filter(i => i.type === 'folder')
      .map(mapFolder)
      .filter(f => f.playlists.length > 0 || f.subfolders.length > 0);
    return { ok: true, tree };
    """
    if eval_fn is None:
        from py_modules.domains.audio.engine import _cdp_evaluate

        eval_fn = _cdp_evaluate

    # Support legacy mocks that return a list directly from _cdp_evaluate
    expr = f"""
    (async () => {{
      try {{
        {_REGISTRY_PREAMBLE_JS}
        {body_js}
      }} catch (e) {{
        return {{ ok: false, error: String(e?.message || e) }};
      }}
    }})()
    """
    try:
        res = eval_fn(expr, port=port, timeout=timeout)
        if isinstance(res, list):
            return res
        if isinstance(res, dict) and res.get("ok") and isinstance(res.get("tree"), list):
            return res["tree"]
    except Exception:
        pass
    return None


def cdp_toggle_like_track(
    uri: str,
    liked: bool = True,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 5.0,
    eval_fn=None,
) -> dict:
    """Add or remove a track in Liked Songs via Official Spotify Client CDP LibraryAPI."""
    target_uri_js = json.dumps(str(uri))
    is_liked_js = "true" if liked else "false"
    body_js = f"""
    const targetUri = {target_uri_js};
    const libApi = getService('LibraryAPI');
    if (!libApi) return {{ ok: false, error: 'LibraryAPI not found' }};
    const fn = {is_liked_js} ? libApi.add : libApi.remove;
    if (typeof fn !== 'function') return {{ ok: false, error: 'LibraryAPI method missing' }};
    try {{
      await fn.call(libApi, {{ uris: [targetUri] }});
    }} catch (e1) {{
      await fn.call(libApi, [targetUri]);
    }}
    return {{ ok: true }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return {"ok": True}
    return {"ok": False, "error": res.get("error") or "CDP LibraryAPI failed"}


def cdp_get_liked_tracks(
    offset: int = 0,
    fetch_all: bool = True,
    limit: int = 100,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 8.0,
    eval_fn=None,
) -> dict:
    """Fetch Liked Songs via Official Spotify Client CDP LibraryAPI."""
    safe_offset = max(0, int(offset))
    safe_limit = max(1, min(100, int(limit)))
    fetch_all_js = "true" if fetch_all else "false"
    body_js = f"""
    const libApi = getService('LibraryAPI');
    if (!libApi || typeof libApi.getTracks !== 'function') {{
      return {{ ok: false, error: 'LibraryAPI.getTracks not found' }};
    }}
    const startOffset = {safe_offset};
    const fetchAll = {fetch_all_js};
    const limit = {safe_limit};
    let curOffset = startOffset;
    let total = 0;
    const tracks = [];
    while (true) {{
      const page = await libApi.getTracks({{ offset: curOffset, limit }});
      const items = Array.isArray(page?.items) ? page.items : [];
      total = typeof page?.totalLength === 'number'
        ? page.totalLength
        : (typeof page?.total === 'number' ? page.total : items.length);
      for (const t of items) {{
        if (!t) continue;
        const uri = t.uri || '';
        const tid = t.id || (uri.includes(':') ? uri.split(':').pop() : '');
        const artists = Array.isArray(t.artists) ? t.artists.map(a => a?.name || '').filter(Boolean).join(', ') : '';
        const artistUri = t.artists?.[0]?.uri || '';
        const artistId = t.artists?.[0]?.id || (artistUri.includes(':') ? artistUri.split(':').pop() : '');
        const albumUri = t.album?.uri || '';
        const albumId = t.album?.id || (albumUri.includes(':') ? albumUri.split(':').pop() : '');
        const imgUrl = parseImg(t.album?.images || t.images);
        tracks.push({{
          id: tid,
          name: t.name || '',
          artist: artists,
          album: t.album?.name || '',
          artist_id: artistId,
          album_id: albumId,
          uri: uri,
          duration_ms: t.duration?.milliseconds ?? t.duration_ms ?? 0,
          image_url: imgUrl,
          artwork_url: imgUrl,
          is_liked: true
        }});
      }}
      curOffset += items.length;
      if (!fetchAll || items.length === 0 || tracks.length >= total || tracks.length >= 1000) break;
    }}
    return {{ ok: true, tracks, total, offset: startOffset }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return res
    return {"ok": False, "error": res.get("error") or "CDP LibraryAPI failed"}


def cdp_get_playlist_tracks(
    playlist_id: str,
    offset: int = 0,
    fetch_all: bool = True,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 8.0,
    eval_fn=None,
) -> dict:
    """Fetch playlist tracks via Official Spotify Client CDP PlaylistAPI."""
    pid = str(playlist_id or "").strip()
    if pid.startswith("spotify:playlist:"):
        pid = pid.split(":")[-1]
    uri_js = json.dumps(f"spotify:playlist:{pid}")
    safe_offset = max(0, int(offset))
    fetch_all_js = "true" if fetch_all else "false"
    body_js = f"""
    const playlistApi = getService('PlaylistAPI');
    if (!playlistApi) return {{ ok: false, error: 'PlaylistAPI not found' }};
    const uri = {uri_js};
    const startOffset = {safe_offset};
    const fetchAll = {fetch_all_js};
    const limit = 100;
    let curOffset = startOffset;
    let total = 0;
    let meta = null;
    let lastPage = null;
    if (typeof playlistApi.getMetadata === 'function') {{
      try {{
        meta = await playlistApi.getMetadata(uri);
      }} catch (e) {{}}
    }}
    const tracks = [];
    while (true) {{
      let page = null;
      if (typeof playlistApi.getContents === 'function') {{
        page = await playlistApi.getContents(uri, {{ offset: curOffset, limit }});
      }} else if (typeof playlistApi.getPlaylist === 'function') {{
        const pl = await playlistApi.getPlaylist(uri, {{}}, {{ offset: curOffset, limit }});
        if (!meta && pl) meta = pl?.metadata || pl;
        page = pl?.contents || pl;
      }} else {{
        return {{ ok: false, error: 'PlaylistAPI.getContents/getPlaylist not found' }};
      }}
      if (page) lastPage = page;
      const items = Array.isArray(page?.items) ? page.items : [];
      total = typeof page?.totalLength === 'number'
        ? page.totalLength
        : (typeof page?.total === 'number' ? page.total : items.length);
      for (const entry of items) {{
        const t = entry?.item || entry?.track || entry;
        if (!t || (!t.uri && !t.name)) continue;
        const turi = t.uri || '';
        const tid = t.id || (turi.includes(':') ? turi.split(':').pop() : '');
        const artists = Array.isArray(t.artists) ? t.artists.map(a => a?.name || '').filter(Boolean).join(', ') : '';
        const artistUri = t.artists?.[0]?.uri || '';
        const artistId = t.artists?.[0]?.id || (artistUri.includes(':') ? artistUri.split(':').pop() : '');
        const albumUri = t.album?.uri || '';
        const albumId = t.album?.id || (albumUri.includes(':') ? albumUri.split(':').pop() : '');
        const imgUrl = parseImg(t.album?.images || t.images);
        tracks.push({{
          id: tid,
          name: t.name || '',
          artist: artists,
          album: t.album?.name || '',
          artist_id: artistId,
          album_id: albumId,
          uri: turi,
          duration_ms: t.duration?.milliseconds ?? t.duration_ms ?? 0,
          image_url: imgUrl,
          artwork_url: imgUrl,
          added_at: String(entry?.addedAt || entry?.added_at || t?.addedAt || t?.added_at || '')
        }});
      }}
      curOffset += items.length;
      if (!fetchAll || items.length === 0 || tracks.length >= total || tracks.length >= 1000) break;
    }}
    if (!meta && typeof playlistApi.getPlaylist === 'function') {{
      try {{
        const pl = await playlistApi.getPlaylist(uri, {{}}, {{ offset: startOffset, limit: 1 }});
        meta = pl?.metadata || pl;
      }} catch (e) {{}}
    }}
    const playlistName = String(meta?.name || meta?.title || lastPage?.name || '').trim();
    const playlistDescription = String(meta?.description || lastPage?.description || '').trim();
    return {{
      ok: true, tracks, total: total || tracks.length, offset: startOffset,
      playlist_name: playlistName, playlist_description: playlistDescription
    }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        res["playlist_description"] = _strip_html(res.get("playlist_description"))
        return res
    return {"ok": False, "error": res.get("error") or "CDP PlaylistAPI failed"}


def cdp_get_saved_episodes(
    offset: int = 0,
    limit: int = 50,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 8.0,
    eval_fn=None,
) -> dict:
    """Fetch Your Episodes (saved podcast episodes) via Official Spotify Client CDP."""
    safe_offset = max(0, int(offset))
    safe_limit = max(1, min(100, int(limit)))
    body_js = f"""
    const libApi = getService('LibraryAPI');
    const playlistApi = getService('PlaylistAPI');
    if (!libApi || !playlistApi || typeof playlistApi.getContents !== 'function') {{
      return {{ ok: false, error: 'LibraryAPI/PlaylistAPI unavailable' }};
    }}
    let yeUri = 'spotify:collection:podcasts:episodes';
    try {{
      const lib = await libApi.getContents({{ limit: 50 }});
      const ye = (lib?.items || []).find(i => i && i.type === 'your-episodes');
      if (ye?.uri) yeUri = ye.uri;
    }} catch (e) {{}}
    const page = await playlistApi.getContents(yeUri, {{ offset: {safe_offset}, limit: {safe_limit} }});
    const items = Array.isArray(page?.items) ? page.items : [];
    const total = typeof page?.totalLength === 'number' ? page.totalLength : items.length;
    const episodes = [];
    for (const ep of items) {{
      if (!ep || (!ep.uri && !ep.name)) continue;
      const uri = ep.uri || '';
      const eid = ep.id || (uri.includes(':') ? uri.split(':').pop() : '');
      const durMs = ep.duration?.milliseconds ?? ep.duration_ms ?? 0;
      const timeLeftMs = ep.playedState?.timeLeft?.milliseconds ?? 0;
      const fullyPlayed = ep.playedState?.state === 'COMPLETED';
      const resumeMs = (!fullyPlayed && durMs > 0 && timeLeftMs > 0 && timeLeftMs < durMs) ? (durMs - timeLeftMs) : 0;
      const imgUrl = parseImg(ep.images || ep.show?.images);
      episodes.push({{
        id: eid,
        name: ep.name || '',
        show_name: ep.show?.name || '',
        uri,
        duration_ms: durMs,
        image_url: imgUrl,
        artwork_url: imgUrl,
        resume_position_ms: resumeMs,
        fully_played: fullyPlayed
      }});
    }}
    return {{ ok: true, episodes, total, offset: {safe_offset} }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return res
    return {"ok": False, "error": res.get("error") or "CDP Your Episodes failed"}


def _normalize_playlist_uri(playlist_uri: str) -> str:
    val = str(playlist_uri or "").strip()
    if val and not val.startswith("spotify:"):
        return f"spotify:playlist:{val}"
    return val


def cdp_create_playlist(
    name: str,
    description: str = "",
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Create a playlist via Official Spotify Client CDP RootlistAPI/PlaylistAPI."""
    clean_name = str(name or "").strip()
    if not clean_name:
        return {"ok": False, "error": "Playlist name cannot be empty"}
    clean_desc = str(description or "").strip()
    name_js = json.dumps(clean_name)
    desc_js = json.dumps(clean_desc)
    body_js = f"""
    const playlistName = {name_js};
    const playlistDesc = {desc_js};
    const rootlistApi = getService('RootlistAPI');
    if (!rootlistApi || typeof rootlistApi.createPlaylist !== 'function') {{
      return {{ ok: false, error: 'RootlistAPI.createPlaylist not found' }};
    }}
    const created = await rootlistApi.createPlaylist(playlistName, {{ after: 'end' }});
    const uri = typeof created === 'string' ? created : (created?.uri || '');
    const id = uri.includes(':') ? uri.split(':').pop() : '';
    if (!uri) {{
      return {{ ok: false, error: 'RootlistAPI.createPlaylist returned empty URI' }};
    }}
    if (playlistDesc) {{
      const playlistApi = getService('PlaylistAPI');
      if (playlistApi && typeof playlistApi.updateDetails === 'function') {{
        try {{
          await playlistApi.updateDetails(uri, {{ name: playlistName, description: playlistDesc }});
        }} catch (_e) {{}}
      }}
    }}
    return {{ ok: true, uri, id, name: playlistName, description: playlistDesc }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return res
    return {"ok": False, "error": res.get("error") or "CDP RootlistAPI createPlaylist failed"}


def cdp_update_playlist_details(
    playlist_uri: str,
    name: str,
    description: str = "",
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Update playlist name/description via CDP PlaylistAPI.updateDetails or RootlistAPI.renamePlaylist."""
    uri = _normalize_playlist_uri(playlist_uri)
    clean_name = str(name or "").strip()
    if not uri:
        return {"ok": False, "error": "Playlist URI cannot be empty"}
    if not clean_name:
        return {"ok": False, "error": "Playlist name cannot be empty"}
    clean_desc = str(description or "").strip()
    uri_js = json.dumps(uri)
    name_js = json.dumps(clean_name)
    desc_js = json.dumps(clean_desc)
    body_js = f"""
    const uri = {uri_js};
    const playlistName = {name_js};
    const playlistDesc = {desc_js};
    const playlistApi = getService('PlaylistAPI');
    if (playlistApi && typeof playlistApi.updateDetails === 'function') {{
      await playlistApi.updateDetails(uri, {{ name: playlistName, description: playlistDesc }});
      return {{ ok: true, uri, name: playlistName, description: playlistDesc }};
    }}
    const rootlistApi = getService('RootlistAPI');
    if (rootlistApi && typeof rootlistApi.renamePlaylist === 'function') {{
      await rootlistApi.renamePlaylist(uri, playlistName);
      return {{ ok: true, uri, name: playlistName, description: playlistDesc }};
    }}
    return {{ ok: false, error: 'PlaylistAPI.updateDetails and RootlistAPI.renamePlaylist not found' }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return res
    return {"ok": False, "error": res.get("error") or "CDP PlaylistAPI updateDetails failed"}


def cdp_delete_playlist(
    playlist_uri: str,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Delete or unfollow a playlist via Official Spotify Client CDP RootlistAPI.remove."""
    uri = _normalize_playlist_uri(playlist_uri)
    if not uri:
        return {"ok": False, "error": "Playlist URI cannot be empty"}
    uri_js = json.dumps(uri)
    body_js = f"""
    const uri = {uri_js};
    const rootlistApi = getService('RootlistAPI');
    if (!rootlistApi || typeof rootlistApi.remove !== 'function') {{
      return {{ ok: false, error: 'RootlistAPI.remove not found' }};
    }}
    await rootlistApi.remove([{{ uri }}]);
    return {{ ok: true }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return {"ok": True}
    return {"ok": False, "error": res.get("error") or "CDP RootlistAPI remove failed"}


def cdp_reorder_playlist_track(
    playlist_uri: str,
    uid: str,
    target_uid: str,
    move_after: bool = False,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Reorder a track inside a playlist via Official Spotify Client CDP PlaylistAPI.move."""
    uri = _normalize_playlist_uri(playlist_uri)
    item_uid = str(uid or "").strip()
    dest_uid = str(target_uid or "").strip()
    if not uri or not item_uid or not dest_uid:
        return {"ok": False, "error": "Playlist URI, uid, and target_uid are required"}
    uri_js = json.dumps(uri)
    uid_js = json.dumps(item_uid)
    target_uid_js = json.dumps(dest_uid)
    move_after_js = "true" if move_after else "false"
    body_js = f"""
    const playlistUri = {uri_js};
    const uid = {uid_js};
    const targetUid = {target_uid_js};
    const moveAfter = {move_after_js};
    const playlistApi = getService('PlaylistAPI');
    if (!playlistApi || typeof playlistApi.move !== 'function') {{
      return {{ ok: false, error: 'PlaylistAPI.move not found' }};
    }}
    const anchor = moveAfter ? {{ after: targetUid }} : {{ before: targetUid }};
    await playlistApi.move(playlistUri, [{{ uid }}], anchor);
    return {{ ok: true }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return {"ok": True}
    return {"ok": False, "error": res.get("error") or "CDP PlaylistAPI move failed"}


def cdp_remove_from_playlist(
    playlist_uri: str,
    track_uri: str,
    uid: str = "",
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Remove a track (or specific instance by uid) from a playlist via CDP PlaylistAPI.remove."""
    uri = _normalize_playlist_uri(playlist_uri)
    t_uri = str(track_uri or "").strip()
    item_uid = str(uid or "").strip()
    if not uri or not t_uri:
        return {"ok": False, "error": "Playlist URI and track URI are required"}
    uri_js = json.dumps(uri)
    track_uri_js = json.dumps(t_uri)
    uid_js = json.dumps(item_uid)
    body_js = f"""
    const playlistUri = {uri_js};
    const trackUri = {track_uri_js};
    const uid = {uid_js};
    const playlistApi = getService('PlaylistAPI');
    if (!playlistApi || typeof playlistApi.remove !== 'function') {{
      return {{ ok: false, error: 'PlaylistAPI.remove not found' }};
    }}
    const entry = uid ? {{ uri: trackUri, uid }} : {{ uri: trackUri }};
    await playlistApi.remove(playlistUri, [entry]);
    return {{ ok: true }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return {"ok": True}
    return {"ok": False, "error": res.get("error") or "CDP PlaylistAPI remove failed"}


def cdp_add_to_playlist(
    playlist_uri: str,
    track_uris: list[str],
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Add tracks to a playlist via Official Spotify Client CDP PlaylistAPI.add."""
    uri = _normalize_playlist_uri(playlist_uri)
    clean_uris = [str(u).strip() for u in (track_uris or []) if str(u).strip()]
    if not uri or not clean_uris:
        return {"ok": False, "error": "Playlist URI and track URIs are required"}
    uri_js = json.dumps(uri)
    uris_js = json.dumps(clean_uris)
    body_js = f"""
    const playlistUri = {uri_js};
    const uris = {uris_js};
    const playlistApi = getService('PlaylistAPI');
    if (!playlistApi || typeof playlistApi.add !== 'function') {{
      return {{ ok: false, error: 'PlaylistAPI.add not found' }};
    }}
    await playlistApi.add(playlistUri, uris, {{ after: 'end' }});
    return {{ ok: true }};
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if res.get("ok"):
        return {"ok": True}
    return {"ok": False, "error": res.get("error") or "CDP PlaylistAPI add failed"}
