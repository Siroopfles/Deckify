"""Pure DOM scrape JS constants, discovery classifier, and browse/search JS bodies.

Strictly one-way leaf module: zero imports from py_modules.integrations.cdp.*
so the legacy cdp SCC is never expanded.
"""

import re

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

_BROWSE_CATEGORIES_BODY_JS = """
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

_CDP_SEARCH_BODY_JS = """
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
        fully_played: Boolean(
          ep.playedState?.state === 'PLAYED' ||
          ep.playedState?.state === 'COMPLETED' ||
          ep.resume_point?.fully_played
        ),
      });
    }

    return { ok: true, tracks, artists, albums, playlists, shows, episodes };
    """
