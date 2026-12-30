"""CDP browse categories, discovery mixes (Daylist/Mixes/Blends/AI DJ), and search helpers."""

import json
import threading

from py_modules.core.config import SPOTIFY_CDP_PORT, decky
from py_modules.integrations.cdp.client import (
    DEFAULT_CDP_TIMEOUT,
    _safe_image_url,
    _strip_html,
    evaluate_with_registry,
)
from py_modules.integrations.cdp.discovery_dom import _AI_DJ_NAME_RE as _AI_DJ_NAME_RE
from py_modules.integrations.cdp.discovery_dom import _AI_DJ_PLAYLIST_ID as _AI_DJ_PLAYLIST_ID
from py_modules.integrations.cdp.discovery_dom import _BLEND_NAME_RE as _BLEND_NAME_RE
from py_modules.integrations.cdp.discovery_dom import _BROWSE_CAT_ID_RE as _BROWSE_CAT_ID_RE
from py_modules.integrations.cdp.discovery_dom import _BROWSE_CATEGORIES_BODY_JS as _BROWSE_CATEGORIES_BODY_JS
from py_modules.integrations.cdp.discovery_dom import _BROWSE_CATEGORIES_DOM_JS as _BROWSE_CATEGORIES_DOM_JS
from py_modules.integrations.cdp.discovery_dom import _BROWSE_JUNK_IDS as _BROWSE_JUNK_IDS
from py_modules.integrations.cdp.discovery_dom import _CATEGORY_PLAYLISTS_DOM_JS as _CATEGORY_PLAYLISTS_DOM_JS
from py_modules.integrations.cdp.discovery_dom import _CDP_SEARCH_BODY_JS as _CDP_SEARCH_BODY_JS
from py_modules.integrations.cdp.discovery_dom import _CORE_MIX_NAME_RE as _CORE_MIX_NAME_RE
from py_modules.integrations.cdp.discovery_dom import _DAYLIST_PLAYLIST_ID as _DAYLIST_PLAYLIST_ID
from py_modules.integrations.cdp.discovery_dom import _DAYLIST_SUBTITLE_RE as _DAYLIST_SUBTITLE_RE
from py_modules.integrations.cdp.discovery_dom import _GENERIC_MIX_NAME_RE as _GENERIC_MIX_NAME_RE
from py_modules.integrations.cdp.discovery_dom import _HOME_MIX_CAP as _HOME_MIX_CAP
from py_modules.integrations.cdp.discovery_dom import _HOME_MIX_ID_RE as _HOME_MIX_ID_RE
from py_modules.integrations.cdp.discovery_dom import _HOME_MIX_NAME_RE as _HOME_MIX_NAME_RE
from py_modules.integrations.cdp.discovery_dom import _HOME_MIXES_DOM_JS as _HOME_MIXES_DOM_JS
from py_modules.integrations.cdp.discovery_dom import _classify_discovery_kind as _classify_discovery_kind

# Serialize DOM navigation scripts that mutate window History (INT-27).
_DOM_NAV_LOCK = threading.Lock()


def _cdp_scrape_home_mixes_dom(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 8.0,
    eval_fn=None,
) -> list[dict]:
    """Scrape Daily Mix / On Repeat / Repeat Rewind playlist links from the Spotify home DOM (G-26-1)."""
    with _DOM_NAV_LOCK:
        res = evaluate_with_registry(_HOME_MIXES_DOM_JS, port=port, timeout=timeout, eval_fn=eval_fn)
    if not isinstance(res, dict) or not res.get("ok"):
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for item in res.get("items") or []:
        if not isinstance(item, dict):
            continue
        pid = str(item.get("id") or "").strip()
        if not _HOME_MIX_ID_RE.match(pid) or pid in seen:
            continue
        name = _strip_html(item.get("name") or "").strip()
        if not name or not _HOME_MIX_NAME_RE.search(name):
            continue
        seen.add(pid)
        img_url = _safe_image_url(item.get("image_url")) or None
        out.append(
            {
                "id": pid,
                "name": name,
                "uri": f"spotify:playlist:{pid}",
                "image_url": img_url,
                "subtitle": "Made for you",
                "type": "playlist",
                "owner": "Spotify",
            }
        )
        if len(out) >= _HOME_MIX_CAP:
            break
    return out


def cdp_fetch_discovery_mixes(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 8.0,
    eval_fn=None,
) -> dict:
    """Probe RecentlyPlayedAPI / RootlistAPI / TokenProvider Pathfinder (with legacy fallbacks) for personalized discovery mixes."""  # noqa: E501
    body_js = """
    const seen = new Set();
    const items = [];
    const warnings = [];
    const djRe = /^(?:spotify\\s+)?(?:ai\\s+)?dj$/i;
    const blendRe = /\\bblend\\b/i;
    const coreRe = /\\b(daylist|discover weekly|release radar|daily mix(?:\\s*\\d+)?|on repeat|repeat rewind)\\b/i;
    const genericMixRe = /\\bmix\\b/i;
    const stripTags = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\\s+/g, ' ').trim();
    const classifyKind = (id, uri, name, owner, subtitle) => {
      if (id === '37i9dQZF1EYkqdzj48dyYq' || uri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq' || djRe.test(name)) {
        return 'dj';
      }
      if (id.startsWith('37i9dQZF1EJ') || blendRe.test(name)) {
        return 'blend';
      }
      if (
        id === '37i9dQZF1EP6YuccBxUcC1' ||
        uri === 'spotify:playlist:37i9dQZF1EP6YuccBxUcC1' ||
        coreRe.test(name) ||
        /\\bdaylist\\b/i.test(subtitle || '') ||
        /updated throughout the day/i.test(subtitle || '')
      ) {
        return 'core';
      }
      if (String(owner).toLowerCase() === 'spotify' && genericMixRe.test(name)) {
        return 'core';
      }
      return 'editorial';
    };
    const pushItem = (raw) => {
      if (!raw || typeof raw !== 'object') return;
      const item = raw?.data && typeof raw.data === 'object' ? raw.data : raw;
      const uri = item.uri || raw.uri || '';
      const id = item.id || (uri.includes(':') ? uri.split(':').pop() : '');
      const name = (item.name || item.title || '').trim();
      if (!uri && !id) return;
      const normUri = uri || (id ? 'spotify:playlist:' + id : '');
      if (!normUri.includes(':playlist:')) return;
      const owner = item.owner?.username || item.owner?.id || item.owner?.name
        || item.ownerV2?.data?.name || item.ownerV2?.data?.username
        || item.owner?.data?.name || item.owner_id
        || (typeof item.owner === 'string' ? item.owner : '') || '';
      if (!name || seen.has(normUri)) return;
      const pid = id || normUri.split(':').pop();
      const rawSubtitle = stripTags(item.description || item.subtitle || '');
      const kind = classifyKind(pid, normUri, name, owner, rawSubtitle);
      if (kind === 'editorial') return;
      seen.add(normUri);
      items.push({
        id: pid,
        name,
        uri: normUri,
        image_url: parseImg(item.images?.items?.[0]?.sources || item.images || item.coverArt?.sources || item.image),
        subtitle: rawSubtitle || (owner ? 'Made by ' + owner : 'Made for you'),
        type: 'playlist',
        owner: owner || 'Spotify',
        kind
      });
    };
    const extractHomeSections = (home) => {
      const sections = home?.sections || home?.items
        || home?.home?.sectionContainer?.sections?.items
        || home?.data?.home?.sectionContainer?.sections?.items || [];
      for (const sec of (Array.isArray(sections) ? sections : [])) {
        const secItems = sec?.items || sec?.sectionItems?.items || sec?.content?.items || [];
        for (const entry of (Array.isArray(secItems) ? secItems : [])) {
          const node = entry?.content?.data?.data || entry?.content?.data
            || entry?.data?.data || entry?.data || entry?.item?.data || entry?.item || entry;
          pushItem(node);
        }
      }
    };

    const playlistApi = getService('PlaylistAPI');
    const recentlyPlayedApi = getService('RecentlyPlayedAPI');
    if (recentlyPlayedApi) {
      try {
        let rp = null;
        if (typeof recentlyPlayedApi.getContexts === 'function') {
          rp = await recentlyPlayedApi.getContexts({ limit: 50 });
        } else if (typeof recentlyPlayedApi.getRecentlyPlayed === 'function') {
          rp = await recentlyPlayedApi.getRecentlyPlayed({ limit: 50 });
        }
        const ctxList = rp?.items || rp?.contexts || (Array.isArray(rp) ? rp : []);
        for (const ctx of ctxList) {
          const cUri = ctx?.uri || ctx?.context?.uri || '';
          if (!cUri.includes(':playlist:') || seen.has(cUri)) continue;
          let node = ctx?.metadata || ctx?.playlist || ctx;
          if ((!node?.name || !node?.images) && playlistApi && typeof playlistApi.getMetadata === 'function') {
            try {
              const meta = await playlistApi.getMetadata(cUri);
              if (meta) node = meta;
            } catch (e) {}
          }
          if (node && !node.uri) node = Object.assign({}, node, { uri: cUri });
          pushItem(node);
        }
      } catch (e) {
        warnings.push('RecentlyPlayedAPI: ' + (e?.message || String(e)));
      }
    }

    const rootlistApi = getService('RootlistAPI');
    if (rootlistApi && typeof rootlistApi.getContents === 'function') {
      try {
        const root = await rootlistApi.getContents({ limit: 5000, flatten: true });
        for (const child of (root?.items || [])) {
          if (child?.type === 'playlist') pushItem(child);
        }
      } catch (e) {
        warnings.push('RootlistAPI: ' + (e?.message || String(e)));
      }
    }

    const hasCoreMix = (needle) => items.some((it) => {
      if (it.kind !== 'core') return false;
      if (it.name.toLowerCase().includes(needle)) return true;
      if (needle === 'daylist') {
        return it.id === '37i9dQZF1EP6YuccBxUcC1' || (it.subtitle || '').toLowerCase().includes('daylist');
      }
      return false;
    });
    const missingCore = () => [
      'discover weekly', 'release radar', 'daily mix', 'daylist', 'on repeat'
    ].filter((n) => !hasCoreMix(n));

    const unwrapJson = (raw) => {
      let val = raw;
      if (val && typeof val === 'object' && 'body' in val && val.body !== undefined) {
        val = val.body;
      }
      if (typeof val === 'string') {
        try { val = JSON.parse(val); } catch (e) { return null; }
      }
      return val && typeof val === 'object' ? val : null;
    };
    const hasHomeSections = (d) => {
      const s = d?.sections || d?.items
        || d?.home?.sectionContainer?.sections?.items
        || d?.data?.home?.sectionContainer?.sections?.items || [];
      return Array.isArray(s) && s.length > 0;
    };

    if (missingCore().length > 0) {
      const gql = getService('GraphQL');
      const defs = gql?.Definitions || gql?.definitions || window.Spicetify?.GraphQL?.Definitions || {};
      const homeDef = defs.home || defs.Home || null;
      const madeForYouDef = defs.madeForYou || defs.MadeForYou || defs.browsePage || defs.BrowsePage || null;
      const tz = (() => {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return 'UTC'; }
      })();

      if (gql && typeof gql.query === 'function') {
        for (const def of [homeDef, madeForYouDef]) {
          if (!def || missingCore().length === 0) continue;
          try {
            const res = await gql.query(def, { timeZone: tz, sectionItemsLimit: 20 });
            if (res) extractHomeSections(res);
          } catch (e) {
            warnings.push('GraphQL: ' + (e?.message || String(e)));
          }
        }
      }

      if (missingCore().length > 0) {
        const tokenProvider = getService('TokenProvider');
        const clientTokenApi = getService('ClientTokenAPI');
        const cosmos = getService('Cosmos');
        const reqBuilder = getService('RequestBuilder');
        let accessToken = '';
        let clientToken = '';
        if (tokenProvider && typeof tokenProvider.loadToken === 'function') {
          try {
            const tok = await tokenProvider.loadToken();
            accessToken = tok?.accessToken || tok?.token || (typeof tok === 'string' ? tok : '');
          } catch (e) {
            warnings.push('TokenProvider: ' + (e?.message || String(e)));
          }
        }
        if (clientTokenApi && typeof clientTokenApi.getClientToken === 'function') {
          try {
            const ct = await clientTokenApi.getClientToken();
            clientToken = ct?.clientToken || ct?.token || (typeof ct === 'string' ? ct : '');
          } catch (e) {}
        }
        if (accessToken || cosmos || reqBuilder) {
          const homeHash = homeDef?.sha256Hash || '3782a4e26466d66eb035e67d0b0245e3d199b885e6a408446c496215a0214536';
          const homePayload = {
            operationName: 'home',
            variables: { timeZone: tz, sp_t: '', facet: '', sectionItemsLimit: 20 },
            extensions: {
              persistedQuery: {
                version: 1,
                sha256Hash: homeHash
              }
            }
          };
          let pfData = null;
          if (cosmos && typeof cosmos.post === 'function') {
            try {
              const raw = await cosmos.post('https://api-partner.spotify.com/pathfinder/v1/query', homePayload);
              const parsed = unwrapJson(raw);
              if (parsed && hasHomeSections(parsed)) pfData = parsed;
            } catch (e) {
              warnings.push('Pathfinder(home/cosmos): ' + (e?.message || String(e)));
            }
          }
          if (!pfData && reqBuilder && typeof reqBuilder.build === 'function') {
            try {
              const resp = await reqBuilder.build()
                .withHost('https://api-partner.spotify.com')
                .withPath('/pathfinder/v1/query')
                .withMethod('POST')
                .withBody(homePayload)
                .send();
              const parsed = unwrapJson(resp);
              if (parsed && hasHomeSections(parsed)) pfData = parsed;
            } catch (e) {
              warnings.push('Pathfinder(home/reqBuilder): ' + (e?.message || String(e)));
            }
          }
          if (!pfData && accessToken) {
            try {
              const headers = {
                'Authorization': 'Bearer ' + accessToken,
                'Content-Type': 'application/json'
              };
              if (clientToken) headers['client-token'] = clientToken;
              const resp = await fetch('https://api-partner.spotify.com/pathfinder/v1/query', {
                method: 'POST',
                headers,
                body: JSON.stringify(homePayload)
              });
              if (resp && resp.ok) {
                const parsed = unwrapJson(await resp.json());
                if (parsed) pfData = parsed;
              }
            } catch (e) {
              warnings.push('Pathfinder(home/fetch): ' + (e?.message || String(e)));
            }
          }
          if (pfData) extractHomeSections(pfData);
        }
      }
    }

    if (missingCore().length > 0) {
      const browseApi = getService('BrowseAPI');
      if (browseApi) {
        const browseAttempts = [
          () => typeof browseApi.getPage === 'function' ? browseApi.getPage('made-for-you') : null,
          () => typeof browseApi.getCategory === 'function' ? browseApi.getCategory('0JQ5DAqbMKFHOzuVTgTizF') : null,
          () => typeof browseApi.getSection === 'function' ? browseApi.getSection('0JQ5DAnM3wGh0gz1MXnu3C') : null,
        ];
        for (const fn of browseAttempts) {
          if (missingCore().length === 0) break;
          try {
            const bRes = await fn();
            if (bRes) {
              extractHomeSections(bRes);
              for (const it of (Array.isArray(bRes?.items) ? bRes.items : (Array.isArray(bRes) ? bRes : []))) {
                pushItem(it?.data || it?.item?.data || it?.item || it);
              }
            }
          } catch (e) {
            warnings.push('BrowseAPI: ' + (e?.message || String(e)));
          }
        }
      }
    }

    if (missingCore().length > 0) {
      const homeApi = getService('HomeAPI');
      if (homeApi) {
        const tz = (() => {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return 'UTC'; }
      })();
        const attempts = [
          () => typeof homeApi.getHome === 'function' ? homeApi.getHome({ timeZone: tz }) : null,
          () => typeof homeApi.getHome === 'function' ? homeApi.getHome({}) : null,
          () => typeof homeApi.getSections === 'function' ? homeApi.getSections({ timeZone: tz }) : null,
          () => typeof homeApi.getSections === 'function' ? homeApi.getSections({}) : null,
          () => typeof homeApi.getHomeSections === 'function' ? homeApi.getHomeSections({ timeZone: tz }) : null,
        ];
        for (const fn of attempts) {
          try {
            const home = await fn();
            if (home) extractHomeSections(home);
          } catch (e) {
            warnings.push('HomeAPI: ' + (e?.message || String(e)));
          }
        }
      }
    }

    const stillMissing = missingCore();
    if (stillMissing.length > 0) {
      const searchApi = getService('SearchAPI');
      if (searchApi) {
        const queryMap = {
          'discover weekly': ['Discover Weekly'],
          'release radar': ['Release Radar'],
          'daily mix': ['Daily Mix 1', 'Daily Mix 2'],
          'daylist': ['Daylist'],
          'on repeat': ['On Repeat']
        };
        const queries = [];
        for (const key of stillMissing) {
          for (const q of (queryMap[key] || [])) {
            if (!queries.includes(q)) queries.push(q);
          }
        }
        await Promise.allSettled(queries.map(async (q) => {
          try {
            let res = null;
            if (typeof searchApi.search === 'function') {
              res = await searchApi.search({ query: q, searchTerm: q, limit: 10, offset: 0, types: ['PLAYLIST'] });
            } else if (typeof searchApi.getSearchResults === 'function') {
              res = await searchApi.getSearchResults({ query: q, limit: 10 });
            } else if (typeof searchApi.searchPlaylists === 'function') {
              res = await searchApi.searchPlaylists(q, { limit: 10 });
            }
            const root = res?.searchV2 || res?.data?.searchV2 || res || {};
            const plList = root?.playlists?.items || res?.playlists?.items
              || res?.playlists || res?.results?.playlists?.items || res?.items || [];
            const topList = root?.topResultsV2?.itemsV2 || root?.topResults?.items || [];
            const combinedList = [
              ...(Array.isArray(plList) ? plList : []),
              ...(Array.isArray(topList) ? topList : [])
            ];
            for (const entry of combinedList) {
              const pObj = entry?.item?.data || entry?.data || entry?.item || entry;
              if (!pObj || typeof pObj !== 'object') continue;
              const pUri = String(pObj.uri || entry?.uri || '');
              const pName = String(pObj.name || pObj.title || '').trim();
              if (!pUri && !pName) continue;
              const ownerId = pObj?.ownerV2?.data?.username || pObj?.owner?.id || pObj?.owner_id || '';
              pushItem(Object.assign({}, pObj, {
                uri: pUri,
                name: pName,
                owner_id: ownerId,
                images: pObj?.images?.items?.[0]?.sources || pObj?.images
              }));
            }
          } catch (e) {
            warnings.push('SearchAPI(' + q + '): ' + (e?.message || String(e)));
          }
        }));
      }
    }

    return { ok: true, items, warnings };
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if not res.get("ok"):
        return {"ok": False, "items": [], "error": res.get("error") or "CDP discovery mixes unavailable"}

    warnings = res.get("warnings") or []
    raw_items = res.get("items") or []
    normalized = []
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        uri = str(item.get("uri") or "")
        pid = str(item.get("id") or (uri.split(":")[-1] if ":" in uri else ""))
        if not pid and not uri:
            continue
        norm_uri = uri or f"spotify:playlist:{pid}"
        name = str(item.get("name") or "")
        owner = str(item.get("owner") or "Spotify")
        subtitle = _strip_html(item.get("subtitle") or "")
        kind = _classify_discovery_kind(pid, norm_uri, name, owner, subtitle)
        if kind == "editorial":
            continue
        normalized.append(
            {
                "id": pid,
                "name": name,
                "uri": norm_uri,
                "image_url": item.get("image_url"),
                "subtitle": subtitle or "Made for you",
                "type": "playlist",
                "owner": owner,
                "kind": kind,
            }
        )
    if not any(_HOME_MIX_NAME_RE.search(str(n.get("name") or "")) for n in normalized):
        try:
            have = {n["id"] for n in normalized}
            for scraped in _cdp_scrape_home_mixes_dom(port=port, timeout=timeout, eval_fn=eval_fn):
                if scraped["id"] in have:
                    continue
                have.add(scraped["id"])
                scraped["kind"] = _classify_discovery_kind(
                    scraped["id"], scraped["uri"], scraped["name"], scraped["owner"], scraped["subtitle"]
                )
                if scraped["kind"] == "editorial":
                    scraped["kind"] = "core"
                normalized.append(scraped)
        except Exception as e:
            decky.logger.warning("cdp_fetch_discovery_mixes DOM fallback failed: %s", e)
    if warnings:
        if len(normalized) <= 2:
            decky.logger.warning("cdp_fetch_discovery_mixes warnings (items=%d): %s", len(normalized), warnings)
        else:
            decky.logger.debug("cdp_fetch_discovery_mixes warnings: %s", warnings)
    return {"ok": True, "items": normalized, "warnings": warnings}


def _cdp_scrape_browse_categories_dom(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 8.0,
    eval_fn=None,
) -> list[dict]:
    """Scrape /genre/ category cards from the Spotify /search DOM when API sources are empty (G-26-2)."""
    res = evaluate_with_registry(_BROWSE_CATEGORIES_DOM_JS, port=port, timeout=timeout, eval_fn=eval_fn)
    if not isinstance(res, dict) or not res.get("ok"):
        err = res.get("error") if isinstance(res, dict) else res
        decky.logger.warning("cdp_fetch_browse_categories DOM fallback failed: %s", err)
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for c in res.get("categories") or []:
        if not isinstance(c, dict):
            continue
        cid = str(c.get("id") or "").strip()
        if not _BROWSE_CAT_ID_RE.match(cid) or cid.lower() in _BROWSE_JUNK_IDS or cid in seen:
            continue
        name = _strip_html(c.get("name") or "").strip()
        if not name:
            continue
        seen.add(cid)
        out.append(
            {
                "id": cid,
                "name": name,
                "image_url": _safe_image_url(c.get("image_url")),
                "uri": f"spotify:genre:{cid}",
            }
        )
    return out


def cdp_fetch_category_playlists(
    category_id: str,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 8.0,
    eval_fn=None,
) -> list[dict]:
    """Navigate Spotify client to /genre/<category_id> and scrape playlist cards (G-26-3)."""
    cid = str(category_id or "").strip()
    if not _BROWSE_CAT_ID_RE.match(cid) or cid.lower() in _BROWSE_JUNK_IDS:
        return []
    body_js = f"const categoryId = {json.dumps(cid)};\n" + _CATEGORY_PLAYLISTS_DOM_JS
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if not isinstance(res, dict) or not res.get("ok"):
        err = res.get("error") if isinstance(res, dict) else res
        decky.logger.warning("cdp_fetch_category_playlists failed for %s: %s", cid, err)
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for p in res.get("playlists") or []:
        if not isinstance(p, dict):
            continue
        pid = str(p.get("id") or "").strip()
        if not pid or pid in seen:
            continue
        name = _strip_html(p.get("name") or "").strip()
        if not name:
            continue
        seen.add(pid)
        out.append(
            {
                "id": pid,
                "name": name,
                "image_url": _safe_image_url(p.get("image_url")),
                "subtitle": _strip_html(p.get("subtitle") or "").strip(),
                "uri": f"spotify:playlist:{pid}",
                "track_count": 0,
            }
        )
        if len(out) >= 40:
            break
    return out


def cdp_fetch_browse_categories(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 6.0,
    eval_fn=None,
) -> list[dict]:
    """Probe TokenProvider Pathfinder / Cosmos (with legacy fallbacks) for live Spotify browse category tiles."""
    res = evaluate_with_registry(_BROWSE_CATEGORIES_BODY_JS, port=port, timeout=timeout, eval_fn=eval_fn)
    if not res.get("ok"):
        return []
    raw_cats = res.get("categories") or []
    out: list[dict] = []
    for c in raw_cats:
        if not isinstance(c, dict):
            continue
        name = _strip_html(c.get("name") or "").strip()
        cid = str(c.get("id") or "").strip()
        if not name or not cid:
            continue
        out.append(
            {
                "id": cid,
                "name": name,
                "image_url": c.get("image_url"),
                "uri": str(c.get("uri") or f"spotify:genre:{cid}"),
            }
        )
    if not out:
        try:
            out = _cdp_scrape_browse_categories_dom(
                port=port,
                timeout=max(timeout, 8.0),
                eval_fn=eval_fn,
            )
        except Exception as e:
            decky.logger.warning("cdp_fetch_browse_categories DOM fallback error: %s", e)
            return []
    return out


def cdp_search(
    query: str,
    types: str = "track,artist,album,playlist",
    limit: int = 10,
    offset: int = 0,
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = DEFAULT_CDP_TIMEOUT,
    eval_fn=None,
) -> dict:
    """Query Spotify desktop SearchAPI over CDP and normalize into rpc_library.search_spotify shape."""
    q_json = json.dumps(str(query or ""))
    types_json = json.dumps(str(types or "track,artist,album,playlist"))
    limit_json = json.dumps(max(1, min(int(limit or 10), 20)))
    offset_json = json.dumps(max(0, int(offset or 0)))
    body_js = (
        f"const q = {q_json};\n"
        f"const typesStr = {types_json};\n"
        f"const limit = {limit_json};\n"
        f"const offset = {offset_json};\n"
        + _CDP_SEARCH_BODY_JS
    )
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
    if isinstance(res, dict) and res.get("ok"):
        return {
            "ok": True,
            "tracks": res.get("tracks") or [],
            "artists": res.get("artists") or [],
            "albums": res.get("albums") or [],
            "playlists": res.get("playlists") or [],
            "shows": res.get("shows") or [],
            "episodes": res.get("episodes") or [],
        }
    return {
        "ok": False,
        "error": (res.get("error") if isinstance(res, dict) else None) or "CDP SearchAPI failed",
    }
