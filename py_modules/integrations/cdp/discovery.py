"""CDP browse categories, discovery mixes (Daylist/Mixes/Blends/AI DJ), and search helpers."""

import json
import re

from py_modules.core.config import SPOTIFY_CDP_PORT, decky
from py_modules.integrations.cdp.client import (
    DEFAULT_CDP_TIMEOUT,
    _safe_image_url,
    _strip_html,
    evaluate_with_registry,
)

_AI_DJ_PLAYLIST_ID = "37i9dQZF1EYkqdzj48dyYq"
_AI_DJ_NAME_RE = re.compile(r"^(?:spotify\s+)?(?:ai\s+)?dj$", re.IGNORECASE)
_BLEND_NAME_RE = re.compile(r"\bblend\b", re.IGNORECASE)
_CORE_MIX_NAME_RE = re.compile(
    r"\b(daylist|discover weekly|release radar|daily mix(?:\s*\d+)?|on repeat|repeat rewind)\b",
    re.IGNORECASE,
)
_GENERIC_MIX_NAME_RE = re.compile(r"\bmix\b", re.IGNORECASE)


_DAYLIST_PLAYLIST_ID = "37i9dQZF1EP6YuccBxUcC1"
_DAYLIST_SUBTITLE_RE = re.compile(r"\bdaylist\b|updated throughout the day", re.IGNORECASE)


def _classify_discovery_kind(pid: str, uri: str, name: str, owner: str = "", subtitle: str = "") -> str:
    """Classify a discovery playlist as 'dj', 'blend', 'core', or 'editorial'."""
    clean_uri = str(uri or "").strip()
    clean_pid = str(pid or (clean_uri.split(":")[-1] if ":" in clean_uri else "")).strip()
    clean_name = str(name or "").strip()
    clean_owner = str(owner or "").strip().lower()
    clean_subtitle = str(subtitle or "").strip()

    if (
        clean_pid == _AI_DJ_PLAYLIST_ID
        or clean_uri == f"spotify:playlist:{_AI_DJ_PLAYLIST_ID}"
        or _AI_DJ_NAME_RE.match(clean_name)
    ):
        return "dj"
    if clean_pid.startswith("37i9dQZF1EJ") or _BLEND_NAME_RE.search(clean_name):
        return "blend"
    if (
        clean_pid == _DAYLIST_PLAYLIST_ID
        or clean_uri == f"spotify:playlist:{_DAYLIST_PLAYLIST_ID}"
        or _CORE_MIX_NAME_RE.search(clean_name)
        or _DAYLIST_SUBTITLE_RE.search(clean_subtitle)
    ):
        return "core"
    if clean_owner == "spotify" and _GENERIC_MIX_NAME_RE.search(clean_name):
        return "core"
    return "editorial"


_HOME_MIX_NAME_RE = re.compile(r"daily mix\s*\d+|on repeat|repeat rewind", re.IGNORECASE)
_HOME_MIX_ID_RE = re.compile(r"^[A-Za-z0-9]+$")
_HOME_MIX_CAP = 12

_HOME_MIXES_DOM_JS = """
    /* __DOM_HOME_MIXES__ */
    const mixRe = /daily mix [0-9]+|on repeat|repeat rewind/i;
    const hist = (window.Spicetify && window.Spicetify.Platform && window.Spicetify.Platform.History)
      || getService('History');
    const origPath = (hist && hist.location && hist.location.pathname) || null;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const findCardImg = (el) => {
      const pickImg = (root) => {
        if (!root || !root.querySelectorAll) return null;
        for (const img of root.querySelectorAll('img[src]')) {
          const src = String(img.getAttribute('src') || img.src || '').trim();
          if (src.startsWith('http') || src.startsWith('data:')) return src;
        }
        return null;
      };
      let foundSrc = pickImg(el);
      if (foundSrc) return foundSrc;
      const card = el && el.closest ? el.closest('[data-testid*="card"], [role="group"], article, li') : null;
      if (card) {
        foundSrc = pickImg(card);
        if (foundSrc) return foundSrc;
      }
      let cur = el ? el.parentElement : null;
      for (let depth = 0; depth < 4 && cur; depth++) {
        foundSrc = pickImg(cur);
        if (foundSrc) return foundSrc;
        cur = cur.parentElement;
      }
      return null;
    };
    const collect = () => {
      const found = [];
      const seenIds = new Set();
      for (const a of document.querySelectorAll('a[href*="/playlist/"]')) {
        const href = a.getAttribute('href') || '';
        const m = href.match(/[/]playlist[/]([A-Za-z0-9]+)/);
        if (!m) continue;
        const text = String(a.getAttribute('aria-label') || a.textContent || '')
          .replace(/<[^>]+>/g, '').replace(/[ ]+/g, ' ').trim();
        if (!mixRe.test(text)) continue;
        if (seenIds.has(m[1])) continue;
        seenIds.add(m[1]);
        found.push({
          id: m[1],
          uri: 'spotify:playlist:' + m[1],
          name: text,
          image_url: findCardImg(a),
          owner: 'Spotify',
          subtitle: 'Made for you'
        });
      }
      return found;
    };
    const waitFor = async () => {
      for (let i = 0; i < 10; i++) {
        const f = collect();
        if (f.length) return f;
        await sleep(250);
      }
      return collect();
    };
    let items = [];
    try {
      if (hist && typeof hist.push === 'function' && origPath !== '/') hist.push('/');
      items = await waitFor();
      const hasRepeat = items.some((i) => /on repeat/i.test(i.name));
      if (!hasRepeat && hist && typeof hist.push === 'function') {
        hist.push('/genre/made-for-you');
        const more = await waitFor();
        const ids = new Set(items.map((i) => i.id));
        for (const i of more) if (!ids.has(i.id)) items.push(i);
      }
      const playlistApi = getService('PlaylistAPI');
      if (playlistApi && typeof playlistApi.getMetadata === 'function') {
        for (const item of items) {
          if (item.image_url) continue;
          try {
            const meta = await playlistApi.getMetadata(item.uri);
            const url = meta?.images?.[0]?.url
              || meta?.albumOfTrack?.coverArt?.sources?.[0]?.url
              || meta?.image_url || '';
            if (url) item.image_url = url;
          } catch (e) {}
        }
      }
    } finally {
      try {
        if (hist && origPath && hist.location && hist.location.pathname !== origPath) hist.push(origPath);
      } catch (e) {}
    }
    return { ok: true, items };
"""


def _cdp_scrape_home_mixes_dom(
    port: int = SPOTIFY_CDP_PORT,
    timeout: float = 8.0,
    eval_fn=None,
) -> list[dict]:
    """Scrape Daily Mix / On Repeat / Repeat Rewind playlist links from the Spotify home DOM (G-26-1)."""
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


_BROWSE_CAT_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")
_BROWSE_JUNK_IDS = {"track_id", "here", "undefined", "null"}

_BROWSE_CATEGORIES_DOM_JS = """
    /* __DOM_BROWSE_CATEGORIES__ */
    const hist = (window.Spicetify && window.Spicetify.Platform && window.Spicetify.Platform.History)
      || getService('History');
    const origPath = (hist && hist.location && hist.location.pathname) || null;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const findCardImg = (el) => {
      const pickImg = (root) => {
        if (!root || !root.querySelectorAll) return '';
        for (const img of root.querySelectorAll('img[src]')) {
          const src = String(img.getAttribute('src') || img.src || '').trim();
          if (src.startsWith('http') || src.startsWith('data:')) return src;
        }
        return '';
      };
      let foundSrc = pickImg(el);
      if (foundSrc) return foundSrc;
      const card = el && el.closest ? el.closest('[data-testid*="card"], [role="group"], article, li') : null;
      if (card) {
        foundSrc = pickImg(card);
        if (foundSrc) return foundSrc;
      }
      let cur = el ? el.parentElement : null;
      for (let depth = 0; depth < 3 && cur; depth++) {
        foundSrc = pickImg(cur);
        if (foundSrc) return foundSrc;
        cur = cur.parentElement;
      }
      return '';
    };
    const collect = () => {
      const categories = [];
      const seen = new Set();
      for (const a of document.querySelectorAll('a[href*="/genre/"]')) {
        const href = a.getAttribute('href') || '';
        const m = href.match(/[/]genre[/]([^/?#]+)/);
        if (!m) continue;
        let id = '';
        try { id = decodeURIComponent(m[1]); } catch (e) { id = m[1]; }
        if (!/^[A-Za-z0-9_-]+$/.test(id) || id === 'track_id' || id === 'here'
            || id === 'undefined' || id === 'null' || seen.has(id)) continue;
        seen.add(id);
        const name = String(a.textContent || a.getAttribute('aria-label') || '')
          .replace(/<[^>]+>/g, '').replace(/[ ]+/g, ' ').trim();
        if (!name) continue;
        categories.push({
          id,
          name,
          image_url: findCardImg(a),
          uri: 'spotify:genre:' + id
        });
      }
      return categories;
    };
    let categories = [];
    try {
      if (hist && typeof hist.push === 'function' && origPath !== '/search') hist.push('/search');
      let prevCount = -1;
      let stableTicks = 0;
      for (let i = 0; i < 16; i++) {
        const onSearch = !hist?.location?.pathname || hist.location.pathname === '/search';
        categories = collect();
        if (onSearch && categories.length >= 6) break;
        if (onSearch && categories.length > 0 && i >= 4 && categories.length === prevCount) {
          stableTicks++;
          if (stableTicks >= 2) break;
        } else {
          stableTicks = 0;
        }
        prevCount = categories.length;
        await sleep(250);
      }
    } finally {
      try {
        if (hist && origPath && hist.location && hist.location.pathname !== origPath) hist.push(origPath);
      } catch (e) {}
    }
    return { ok: true, categories };
"""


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


_CATEGORY_PLAYLISTS_DOM_JS = """
    /* __DOM_CATEGORY_PLAYLISTS__ */
    const hist = (window.Spicetify && window.Spicetify.Platform && window.Spicetify.Platform.History)
      || getService('History');
    const origPath = (hist && hist.location && hist.location.pathname) || null;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const findCardImg = (el) => {
      const pickImg = (root) => {
        if (!root || !root.querySelectorAll) return '';
        for (const img of root.querySelectorAll('img[src]')) {
          const src = String(img.getAttribute('src') || img.src || '').trim();
          if (src.startsWith('http') || src.startsWith('data:')) return src;
        }
        return '';
      };
      let foundSrc = pickImg(el);
      if (foundSrc) return foundSrc;
      const card = el && el.closest ? el.closest('[data-testid*="card"], [role="group"], article, li') : null;
      if (card) {
        foundSrc = pickImg(card);
        if (foundSrc) return foundSrc;
      }
      let cur = el ? el.parentElement : null;
      for (let depth = 0; depth < 4 && cur; depth++) {
        foundSrc = pickImg(cur);
        if (foundSrc) return foundSrc;
        cur = cur.parentElement;
      }
      return '';
    };
    const collect = () => {
      const root = document.querySelector('main') || document;
      const playlists = [];
      const seen = new Set();
      for (const a of root.querySelectorAll('a[href*="/playlist/"]')) {
        const href = a.getAttribute('href') || '';
        const m = href.match(/[/]playlist[/]([A-Za-z0-9]+)/);
        if (!m) continue;
        const pid = m[1];
        if (seen.has(pid)) continue;
        seen.add(pid);
        const card = a.closest ? a.closest('[data-testid*="card"], [role="group"], article, li') : null;
        const titleEl = (card && card.querySelector('[data-testid*="title"], [class*="Title"], h2, h3')) || null;
        const rawName = (titleEl && titleEl.textContent) || a.getAttribute('aria-label') || a.textContent || '';
        const name = String(rawName).replace(/<[^>]+>/g, '').replace(/[ ]+/g, ' ').trim();
        if (!name) continue;
        const descEl = (card && card.querySelector(
          '[data-testid*="subtitle"], [data-testid*="description"], p'
        )) || null;
        const rawSub = (descEl && descEl.textContent) || '';
        const sub = String(rawSub).replace(/<[^>]+>/g, '').replace(/[ ]+/g, ' ').trim();
        playlists.push({
          id: pid,
          name,
          image_url: findCardImg(a),
          subtitle: (sub && sub !== name) ? sub : '',
          uri: 'spotify:playlist:' + pid
        });
        if (playlists.length >= 40) break;
      }
      return playlists;
    };
    let playlists = [];
    const targetPath = '/genre/' + categoryId;
    const prevFirstHref = (document.querySelector('main a[href*="/playlist/"]')?.getAttribute('href')) || '';
    const prevFirstMatch = prevFirstHref.match(/[/]playlist[/]([A-Za-z0-9]+)/);
    const prevFirstId = prevFirstMatch ? prevFirstMatch[1] : '';
    try {
      if (hist && typeof hist.push === 'function' && (!hist.location || hist.location.pathname !== targetPath)) {
        hist.push(targetPath);
      }
      for (let i = 0; i < 16; i++) {
        const curPath = hist && hist.location ? hist.location.pathname : targetPath;
        if (curPath === targetPath || curPath.includes('/genre/')) {
          const cur = collect();
          if (cur.length > 0 && ((prevFirstId && cur[0].id !== prevFirstId) || i >= 4)) {
            await sleep(300);
            playlists = collect();
            break;
          }
        }
        await sleep(250);
      }
    } finally {
      try {
        if (hist && origPath && hist.location && hist.location.pathname !== origPath) hist.push(origPath);
      } catch (e) {}
    }
    return { ok: true, playlists };
"""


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
    body_js = """
    const categories = [];
    const seen = new Set();
    const pushCat = (c) => {
      if (!c || typeof c !== 'object') return;
      const node = c?.data && typeof c.data === 'object' ? c.data : c;
      const uri = node.uri || c.uri || '';
      const id = node.id || (uri.includes(':') ? uri.split(':').pop() : '');
      const name = String(node.name || node.title?.transformedLabel || node.title || '').trim();
      if (!name || (!id && !uri)) return;
      const key = id || uri;
      if (seen.has(key)) return;
      seen.add(key);
      categories.push({
        id: id || key,
        name,
        image_url: parseImg(node.icons || node.images || node.artwork?.sources || node.image?.sources || node.image),
        uri: uri || ('spotify:genre:' + id)
      });
    };

    const gql = getService('GraphQL');
    const gqlDefs = gql?.Definitions || gql?.definitions || window.Spicetify?.GraphQL?.Definitions || {};
    const browseDef = gqlDefs.browseAll || gqlDefs.browseStart || gqlDefs.browse || null;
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
      } catch (e) {}
    }
    if (clientTokenApi && typeof clientTokenApi.getClientToken === 'function') {
      try {
        const ct = await clientTokenApi.getClientToken();
        clientToken = ct?.clientToken || ct?.token || (typeof ct === 'string' ? ct : '');
      } catch (e) {}
    }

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

    const extractBrowseNodes = (pfData) => {
      const browseSections = pfData?.data?.browseStart?.sections?.items
        || pfData?.browseStart?.sections?.items
        || pfData?.data?.browse?.sections?.items
        || pfData?.browse?.sections?.items || pfData?.sections || [];
      for (const sec of (Array.isArray(browseSections) ? browseSections : [])) {
        const secItems = sec?.sectionItems?.items || sec?.items || [];
        for (const entry of (Array.isArray(secItems) ? secItems : [])) {
          const rawCard = entry?.content?.data?.data || entry?.content?.data
            || entry?.data?.data || entry?.data || entry;
          const card = rawCard?.cardRepresentation
            || entry?.content?.data?.data?.cardRepresentation
            || entry?.content?.data?.cardRepresentation
            || rawCard?.data?.cardRepresentation || rawCard;
          if (!card || typeof card !== 'object') continue;
          const merged = Object.assign(
            {
              uri: rawCard?.uri || entry?.uri || entry?.content?.uri || '',
              id: rawCard?.id || entry?.id || ''
            },
            card
          );
          if (merged?.uri?.includes(':genre:') || merged?.uri?.includes(':page:')
              || entry?.content?.__typename === 'BrowseSectionContainerWrapper'
              || merged?.__typename === 'BrowseCategory'
              || merged?.artwork || merged?.title || rawCard?.cardRepresentation) {
            pushCat(merged);
          }
        }
      }
    };

    if (gql && typeof gql.query === 'function' && browseDef) {
      try {
        const gRes = await gql.query(
          browseDef,
          { pagePagination: { offset: 0, limit: 30 }, sectionPagination: { offset: 0, limit: 30 } }
        );
        if (gRes) extractBrowseNodes(gRes);
      } catch (e) {}
    }

    if (categories.length === 0 && (accessToken || cosmos || reqBuilder)) {
      const browseHash = browseDef?.sha256Hash || '3644f08c4f1d2e838e3d93f933104c51a995736e61a998448025d36d1d05b9df';
      const browsePayload = {
        operationName: browseDef?.name || 'browseAll',
        variables: { pagePagination: { offset: 0, limit: 30 }, sectionPagination: { offset: 0, limit: 30 } },
        extensions: {
          persistedQuery: {
            version: 1,
            sha256Hash: browseHash
          }
        }
      };
      if (cosmos && typeof cosmos.post === 'function') {
        try {
          const raw = await cosmos.post('https://api-partner.spotify.com/pathfinder/v1/query', browsePayload);
          const parsed = unwrapJson(raw);
          if (parsed) extractBrowseNodes(parsed);
        } catch (e) {}
      }
      if (categories.length === 0 && reqBuilder && typeof reqBuilder.build === 'function') {
        try {
          const resp = await reqBuilder.build()
            .withHost('https://api-partner.spotify.com')
            .withPath('/pathfinder/v1/query')
            .withMethod('POST')
            .withBody(browsePayload)
            .send();
          const parsed = unwrapJson(resp);
          if (parsed) extractBrowseNodes(parsed);
        } catch (e) {}
      }
      if (categories.length === 0 && accessToken) {
        try {
          const headers = {
            'Authorization': 'Bearer ' + accessToken,
            'Content-Type': 'application/json'
          };
          if (clientToken) headers['client-token'] = clientToken;
          const resp = await fetch('https://api-partner.spotify.com/pathfinder/v1/query', {
            method: 'POST',
            headers,
            body: JSON.stringify(browsePayload)
          });
          if (resp && resp.ok) {
            const parsed = unwrapJson(await resp.json());
            if (parsed) extractBrowseNodes(parsed);
          }
        } catch (e) {}
      }
    }

    if (categories.length === 0) {
      const browseApi = getService('BrowseAPI');
      if (browseApi) {
        try {
          let res = null;
          if (typeof browseApi.getCategories === 'function') res = await browseApi.getCategories({ limit: 30 });
          else if (typeof browseApi.getBrowseCategories === 'function') {
            res = await browseApi.getBrowseCategories({ limit: 30 });
          }
          const list = res?.items || res?.categories?.items || (Array.isArray(res) ? res : []);
          for (const c of list) pushCat(c);
        } catch (e) {}
      }
    }

    if (categories.length === 0) {
      const homeApi = getService('HomeAPI');
      if (homeApi && typeof homeApi.getSections === 'function') {
        try {
          const home = await homeApi.getSections({});
          for (const sec of (home?.sections || [])) {
            for (const entry of (sec?.items || [])) {
              if (entry?.type === 'browse-card' || String(entry?.uri || '').includes(':genre:')) {
                pushCat(entry);
              }
            }
          }
        } catch (e) {}
      }
    }

    if (categories.length === 0 && accessToken) {
      try {
        const resp = await fetch('https://api.spotify.com/v1/browse/categories?limit=30', {
          headers: { 'Authorization': 'Bearer ' + accessToken }
        });
        if (resp && resp.ok) {
          const data = unwrapJson(await resp.json());
          for (const c of (data?.categories?.items || [])) {
            pushCat(c);
          }
        }
      } catch (e) {}
    }

    return { ok: true, categories };
    """
    res = evaluate_with_registry(body_js, port=port, timeout=timeout, eval_fn=eval_fn)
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
        """
    const searchApi = getService('SearchAPI');
    if (!searchApi) return { ok: false, error: 'SearchAPI unavailable' };
    let res = null;
    if (typeof searchApi.search === 'function') {
      res = await searchApi.search({ query: q, searchTerm: q, limit, offset, types: typesStr.split(',') });
    } else if (typeof searchApi.getSearchResults === 'function') {
      res = await searchApi.getSearchResults(q, { limit, offset });
    } else {
      return { ok: false, error: 'SearchAPI.search method not found' };
    }
    const root = res?.searchV2 || res?.data?.searchV2 || res || {};
    const unwrap = (node) => {
      if (!node) return null;
      if (node.item?.data) return node.item.data;
      if (node.data) return node.data;
      return node;
    };
    const uriToId = (u) => (typeof u === 'string' && u.includes(':') ? u.split(':').pop() : '');

    const rawTracks = root?.tracksV2?.items || root?.tracks?.items || [];
    const tracks = [];
    for (const raw of rawTracks) {
      const t = unwrap(raw);
      if (!t || (!t.uri && !t.id)) continue;
      const uri = t.uri || (t.id ? 'spotify:track:' + t.id : '');
      const id = t.id || uriToId(uri);
      const artistsList = t.artists?.items || t.artists || [];
      const firstArtist = artistsList[0]?.profile?.name
        ? { name: artistsList[0].profile.name, id: uriToId(artistsList[0].uri) }
        : (artistsList[0] || {});
      const artistStr = artistsList.map((a) => a?.profile?.name || a?.name || '').filter(Boolean).join(', ');
      const albumObj = t.albumOfTrack || t.album || {};
      const img = parseImg(albumObj?.coverArt?.sources || albumObj?.images || t.images);
      tracks.push({
        id,
        name: t.name || '',
        artist: artistStr,
        album: albumObj?.name || '',
        artist_id: firstArtist?.id || uriToId(firstArtist?.uri) || '',
        album_id: albumObj?.id || uriToId(albumObj?.uri) || '',
        uri,
        duration_ms: Number(t.duration?.totalMilliseconds ?? t.duration_ms ?? 0),
        image_url: img,
        artwork_url: img,
      });
    }

    const rawArtists = root?.artists?.items || [];
    const artists = [];
    for (const raw of rawArtists) {
      const a = unwrap(raw);
      if (!a) continue;
      const uri = a.uri || (a.id ? 'spotify:artist:' + a.id : '');
      const id = a.id || uriToId(uri);
      const img = parseImg(a.visuals?.avatarImage?.sources || a.images);
      artists.push({
        id,
        name: a.profile?.name || a.name || '',
        uri,
        image_url: img,
      });
    }

    const rawAlbums = root?.albumsV2?.items || root?.albums?.items || [];
    const albums = [];
    for (const raw of rawAlbums) {
      const a = unwrap(raw);
      if (!a) continue;
      const uri = a.uri || (a.id ? 'spotify:album:' + a.id : '');
      const id = a.id || uriToId(uri);
      const artistsList = a.artists?.items || a.artists || [];
      const artistStr = artistsList.map((x) => x?.profile?.name || x?.name || '').filter(Boolean).join(', ');
      const img = parseImg(a.coverArt?.sources || a.images);
      albums.push({
        id,
        name: a.name || '',
        artist: artistStr,
        image_url: img,
        artwork_url: img,
        track_count: Number(a.total_tracks ?? a.tracks?.totalCount ?? 0),
        uri,
      });
    }

    const rawPlaylists = root?.playlists?.items || [];
    const playlists = [];
    for (const raw of rawPlaylists) {
      const p = unwrap(raw);
      if (!p) continue;
      const uri = p.uri || (p.id ? 'spotify:playlist:' + p.id : '');
      const id = p.id || uriToId(uri);
      const img = parseImg(p.images?.items?.[0]?.sources || p.images);
      playlists.push({
        id,
        name: p.name || '',
        uri,
        image_url: img,
        artwork_url: img,
        track_count: Number(p.items?.total ?? p.tracks?.total ?? p.content?.totalCount ?? 0),
        owner_id: p.ownerV2?.data?.username || p.owner?.id || '',
      });
    }

    const rawShows = root?.shows?.items || root?.podcasts?.items || [];
    const shows = [];
    for (const raw of rawShows) {
      const s = unwrap(raw);
      if (!s) continue;
      const uri = s.uri || (s.id ? 'spotify:show:' + s.id : '');
      const id = s.id || uriToId(uri);
      const img = parseImg(s.coverArt?.sources || s.images);
      shows.push({
        id,
        name: s.name || '',
        publisher: s.publisher?.name || s.publisher || '',
        image_url: img,
        total_episodes: Number(s.total_episodes ?? 0),
        uri,
      });
    }

    const rawEpisodes = root?.episodes?.items || [];
    const episodes = [];
    for (const raw of rawEpisodes) {
      const ep = unwrap(raw);
      if (!ep) continue;
      const uri = ep.uri || (ep.id ? 'spotify:episode:' + ep.id : '');
      const id = ep.id || uriToId(uri);
      const img = parseImg(ep.coverArt?.sources || ep.images);
      episodes.push({
        id,
        name: ep.name || '',
        show_name: ep.podcastV2?.data?.name || ep.show?.name || '',
        uri,
        duration_ms: Number(ep.duration?.totalMilliseconds ?? ep.duration_ms ?? 0),
        release_date: ep.releaseDate?.isoString || ep.release_date || '',
        image_url: img,
        artwork_url: img,
        resume_position_ms: Number(
          ep.playedState?.playPositionMilliseconds ?? ep.resume_point?.resume_position_ms ?? 0
        ),
        fully_played: Boolean(ep.playedState?.state === 'PLAYED' || ep.resume_point?.fully_played),
      });
    }

    return { ok: true, tracks, artists, albums, playlists, shows, episodes };
    """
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
