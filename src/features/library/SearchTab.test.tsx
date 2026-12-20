import { describe, it, expect, vi, beforeEach } from "vitest";
import type { EpisodeItem, PlaylistItem, ShowItem, TrackItem } from "../../contracts/types";
import type { SearchTabProps } from "./SearchTab";

interface VNode {
  type: unknown;
  props?: Record<string, unknown>;
}

const stateSlots: unknown[] = [];
let stateIdx = 0;
const {
  mockSearchSpotify,
  mockGetSearchBrowseCategories,
  mockGetBrowseCategoryPlaylists,
  mockGetVoiceSearchStatus,
  mockStartVoiceSearch,
  mockStopVoiceSearch,
  eventListeners,
  mockAddEventListener,
  mockRemoveEventListener,
} = vi.hoisted(() => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  return {
    mockSearchSpotify: vi.fn(),
    mockGetSearchBrowseCategories: vi.fn(),
    mockGetBrowseCategoryPlaylists: vi.fn(),
    mockGetVoiceSearchStatus: vi.fn(),
    mockStartVoiceSearch: vi.fn(),
    mockStopVoiceSearch: vi.fn(),
    eventListeners: listeners,
    mockAddEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
      return fn;
    }),
    mockRemoveEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      const list = listeners.get(event) ?? [];
      listeners.set(
        event,
        list.filter((item) => item !== fn),
      );
    }),
  };
});

function makeNode(type: unknown, props: Record<string, unknown>, key?: unknown): VNode {
  return {
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  };
}

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: makeNode,
  Fragment: "Fragment",
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: makeNode,
  jsxs: makeNode,
  Fragment: "Fragment",
}));

vi.mock("react", () => ({
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  useState: (init: unknown) => {
    const idx = stateIdx++;
    if (!(idx in stateSlots)) {
      stateSlots[idx] = typeof init === "function" ? (init as () => unknown)() : init;
    }
    const setState = (val: unknown) => {
      stateSlots[idx] =
        typeof val === "function" ? (val as (prev: unknown) => unknown)(stateSlots[idx]) : val;
    };
    return [stateSlots[idx], setState];
  },
  useEffect: (fn: () => void) => {
    fn();
  },
  useCallback: <T,>(fn: T) => fn,
  useRef: <T,>(init: T) => ({ current: init }),
  useMemo: <T,>(fn: () => T) => fn(),
  forwardRef: (fn: unknown) => fn,
  useImperativeHandle: vi.fn(),
}));

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: ({ items, renderItem, emptyState, ...props }: any) => ({
    type: "VirtualList",
    props: {
      ...props,
      items,
      children: items.length === 0 ? emptyState : items.map((item: any, idx: number) => renderItem(item, idx, false)),
    },
  }),
}));

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "search_spotify") return mockSearchSpotify;
    if (name === "get_search_browse_categories") return mockGetSearchBrowseCategories;
    if (name === "get_browse_category_playlists") return mockGetBrowseCategoryPlaylists;
    if (name === "get_voice_search_status") return mockGetVoiceSearchStatus;
    if (name === "start_voice_search") return mockStartVoiceSearch;
    if (name === "stop_voice_search") return mockStopVoiceSearch;
    return vi.fn();
  },
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
}));

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: Record<string, unknown>) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
  TextField: ({ children, ...props }: Record<string, unknown>) => ({
    type: "TextField",
    props: { children, ...props },
  }),
  DialogButton: ({ children, ...props }: Record<string, unknown>) => ({
    type: "DialogButton",
    props: { children, ...props },
  }),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => ({
    type: "DeckifyImage",
    props,
  }),
}));

import { SearchTab, GAMING_MOOD_TILES } from "./SearchTab";

function expandTree(node: unknown): unknown {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(expandTree);
  const vnode = node as VNode;
  if (typeof vnode.type === "function") {
    const fn = vnode.type as (p: Record<string, unknown>) => unknown;
    return expandTree(fn(vnode.props || {}));
  }
  if (vnode.props && vnode.props.children !== undefined) {
    return {
      ...vnode,
      props: {
        ...vnode.props,
        children: expandTree(vnode.props.children),
      },
    };
  }
  return vnode;
}

function renderSearchTab(props: Partial<SearchTabProps> = {}): VNode {
  stateIdx = 0;
  const fullProps: SearchTabProps = {
    onPlayTrack: vi.fn(),
    onToggleLike: vi.fn(),
    onOpenActions: vi.fn(),
    onOpenPlaylist: vi.fn(),
    onOpenArtist: vi.fn(),
    onOpenAlbum: vi.fn(),
    onOpenShow: vi.fn(),
    showToast: vi.fn(),
    ...props,
  };
  return expandTree(SearchTab(fullProps)) as VNode;
}

function findNodes(
  tree: unknown,
  predicate: (node: VNode) => boolean,
  results: VNode[] = [],
): VNode[] {
  if (!tree || typeof tree !== "object") return results;
  if (Array.isArray(tree)) {
    for (const item of tree) findNodes(item, predicate, results);
    return results;
  }
  const vnode = tree as VNode;
  if (predicate(vnode)) results.push(vnode);
  if (vnode.props && vnode.props.children !== undefined) {
    findNodes(vnode.props.children, predicate, results);
  }
  return results;
}

function findText(tree: unknown): string {
  if (tree == null || typeof tree === "boolean") return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) {
    return tree.every((c) => typeof c === "string" || typeof c === "number")
      ? tree.map(String).join("")
      : tree.map(findText).join(" ");
  }
  const vnode = tree as VNode;
  if (vnode.props && vnode.props.children !== undefined) {
    return findText(vnode.props.children);
  }
  return "";
}

function cleanText(tree: unknown): string {
  return findText(tree).replace(/\s+/g, " ").trim();
}

const mockTracks: TrackItem[] = [
  { id: "t1", name: "Track One", artist: "Artist A", uri: "spotify:track:t1" },
];

const mockPlaylists: PlaylistItem[] = [
  { id: "pl1", name: "Epic Gaming Mix", track_count: 40, uri: "spotify:playlist:pl1" },
];

const mockShows: ShowItem[] = [
  {
    id: "show1",
    name: "Deck Cast",
    publisher: "Valve Fans",
    image_url: "https://i.scdn.co/image/show1",
    uri: "spotify:show:show1",
  },
];

const mockEpisodes: EpisodeItem[] = [
  {
    id: "ep1",
    name: "Finished Ep",
    show_name: "Deck Cast",
    image_url: "https://i.scdn.co/image/ep1",
    duration_ms: 1800000,
    uri: "spotify:episode:ep1",
    resume_position_ms: 1800000,
    fully_played: true,
  },
  {
    id: "ep2",
    name: "In Progress Ep",
    show_name: "Deck Cast",
    image_url: "https://i.scdn.co/image/ep2",
    duration_ms: 1200000,
    uri: "spotify:episode:ep2",
    resume_position_ms: 300000,
    fully_played: false,
  },
  {
    id: "ep3",
    name: "Fresh Ep",
    show_name: "Deck Cast",
    duration_ms: 600000,
    uri: "spotify:episode:ep3",
    resume_position_ms: 0,
    fully_played: false,
  },
];

describe("SearchTab Search 2.0 idle screen & history", () => {
  beforeEach(() => {
    stateSlots.length = 0;
    stateIdx = 0;
    mockSearchSpotify.mockReset();
    mockSearchSpotify.mockResolvedValue({ ok: true, tracks: mockTracks, playlists: mockPlaylists });
  });

  it("renders Recent Searches pills, Clear All, and 12 Gaming & Mood tiles in horizontal rows on idle screen", () => {
    const tree = renderSearchTab({ searchQuery: "", searchHistory: ["lofi", "synthwave"] });
    const text = cleanText(tree);
    expect(text).toContain("Recent Searches");
    expect(text).toContain("Clear All");
    expect(text).toContain("lofi");
    expect(text).toContain("synthwave");
    expect(text).toContain("Browse Gaming & Mood");
    expect(GAMING_MOOD_TILES).toHaveLength(12);
    for (const tile of GAMING_MOOD_TILES) expect(text).toContain(tile.label);

    const focusables = findNodes(tree, (n) => n.type === "Focusable");
    expect(focusables.filter((f) => f.props?.["flow-children"] === "horizontal").length).toBeGreaterThanOrEqual(4);
    expect(focusables.some((f) => f.props?.["flow-children"] === "row")).toBe(false);

    const emptyTree = renderSearchTab({ searchQuery: "", searchHistory: [] });
    expect(cleanText(emptyTree)).not.toContain("Recent Searches");
    expect(cleanText(emptyTree)).toContain("Browse Gaming & Mood");
  });

  it("supports clicking a history pill, deleting a single pill, and Clear All", () => {
    const onSearchQueryChange = vi.fn();
    const onUpdateSearchHistory = vi.fn();
    const tree = renderSearchTab({
      searchQuery: "",
      searchHistory: ["lofi", "synthwave"],
      onSearchQueryChange,
      onUpdateSearchHistory,
    });

    const lofiPill = findNodes(tree, (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "lofi")[0];
    (lofiPill.props?.onClick as () => void)();
    expect(onSearchQueryChange).toHaveBeenCalledWith("lofi");
    expect(mockSearchSpotify).toHaveBeenCalledWith("lofi", "track,artist,album,playlist,show,episode", 10, 0);

    const removeBtn = findNodes(lofiPill, (n) => n.type === "span" && n.props?.["aria-label"] === "Remove lofi")[0];
    (removeBtn.props?.onClick as (e: { stopPropagation: () => void }) => void)({ stopPropagation: vi.fn() });
    expect(onUpdateSearchHistory).toHaveBeenCalledWith(["synthwave"]);

    const clearAll = findNodes(tree, (n) => n.type === "Focusable" && cleanText(n) === "Clear All")[0];
    (clearAll.props?.onClick as () => void)();
    expect(onUpdateSearchHistory).toHaveBeenCalledWith([]);
  });
});

describe("SearchTab Search 2.0 tiles, filters & results", () => {
  beforeEach(() => {
    stateSlots.length = 0;
    stateIdx = 0;
    mockSearchSpotify.mockReset();
    mockSearchSpotify.mockResolvedValue({ ok: true, tracks: mockTracks, playlists: mockPlaylists });
  });

  it("clicking a Gaming & Mood tile enables tileSearchMode without focusing TextField and orders Playlists first", () => {
    const onSearchQueryChange = vi.fn();
    const onTileSearchModeChange = vi.fn();
    const idleTree = renderSearchTab({ searchQuery: "", onSearchQueryChange, onTileSearchModeChange });

    const epicTile = findNodes(idleTree, (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Epic Gaming")[0];
    (epicTile.props?.onClick as () => void)();
    expect(onTileSearchModeChange).toHaveBeenCalledWith(true);
    expect(onSearchQueryChange).toHaveBeenCalledWith("epic gaming soundtrack");
    expect(mockSearchSpotify).toHaveBeenCalledWith("epic gaming soundtrack", "track,artist,album,playlist,show,episode", 10, 0);

    const tileResultsTree = renderSearchTab({
      searchQuery: "epic gaming soundtrack",
      searchTab: "all",
      tileSearchMode: true,
      searchResults: { tracks: mockTracks, playlists: mockPlaylists },
    });
    const text = cleanText(tileResultsTree);
    expect(text.indexOf("Playlists")).toBeGreaterThan(-1);
    expect(text.indexOf("Playlists")).toBeLessThan(text.indexOf("Tracks"));
  });

  it("renders 7 filter chips, Podcasts calling onOpenShow, and Episodes reusing EpisodeRow", () => {
    const onOpenShow = vi.fn();
    const onPlayTrack = vi.fn();
    const tree = renderSearchTab({
      searchQuery: "deck",
      searchTab: "all",
      searchResults: { tracks: mockTracks, playlists: mockPlaylists, shows: mockShows, episodes: mockEpisodes },
      onOpenShow,
      onPlayTrack,
    });

    for (const label of ["all", "tracks", "artists", "albums", "playlists", "podcasts", "episodes"]) {
      expect(findNodes(tree, (n) => n.type === "Focusable" && cleanText(n).toLowerCase() === label).length).toBeGreaterThanOrEqual(1);
    }

    const showRow = findNodes(tree, (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Deck Cast")[0];
    (showRow.props?.onClick as () => void)();
    expect(onOpenShow).toHaveBeenCalledWith(mockShows[0]);

    const text = cleanText(tree);
    expect(text).toContain("Played");
    expect(text).toContain("15m left");
    expect(text).toContain("Fresh Ep");

    const epRow = findNodes(tree, (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "In Progress Ep")[0];
    (epRow.props?.onClick as () => void)();
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:episode:ep2");
  });

  it("renders No Results Found when non-empty query has zero matches while keeping filter chips", () => {
    const tree = renderSearchTab({
      searchQuery: "nonexistentxyz",
      searchTab: "podcasts",
      searchResults: { tracks: [], artists: [], albums: [], playlists: [], shows: [], episodes: [] },
    });
    const text = cleanText(tree);
    expect(text).toContain("No Results Found");
    expect(text).toContain("nonexistentxyz");
    expect(text).toContain("podcasts");
  });

function makeTenTracks(prefix = "t", start = 1): TrackItem[] {
  return Array.from({ length: 10 }, (_, idx) => {
    const n = start + idx;
    return {
      id: `${prefix}${n}`,
      name: `Track ${n}`,
      artist: `Artist ${n}`,
      uri: `spotify:track:${prefix}${n}`,
    };
  });
}

function makeTenPlaylists(prefix = "pl", start = 1): PlaylistItem[] {
  return Array.from({ length: 10 }, (_, idx) => {
    const n = start + idx;
    return {
      id: `${prefix}${n}`,
      name: `Playlist ${n}`,
      track_count: 10,
      uri: `spotify:playlist:${prefix}${n}`,
    };
  });
}

describe("SearchTab per-section Load More paging (G-26-2)", () => {
  beforeEach(() => {
    stateSlots.length = 0;
    stateIdx = 0;
    mockSearchSpotify.mockReset();
  });

  it("renders per-section Load More rows for categories with >= 10 items and removes global Load More Results", () => {
    const tenTracks = makeTenTracks();
    const tenPlaylists = makeTenPlaylists();
    const tree = renderSearchTab({
      searchQuery: "lofi",
      searchTab: "all",
      searchResults: {
        tracks: tenTracks,
        playlists: tenPlaylists,
        shows: mockShows,
      },
    });

    const text = cleanText(tree);
    expect(text).not.toContain("Load More Results");
    expect(findNodes(tree, (n) => n.type === "Focusable" && n.props?.["data-testid"] === "search-load-more-tracks")).toHaveLength(1);
    expect(findNodes(tree, (n) => n.type === "Focusable" && n.props?.["data-testid"] === "search-load-more-playlists")).toHaveLength(1);
    expect(findNodes(tree, (n) => n.type === "Focusable" && n.props?.["data-testid"] === "search-load-more-podcasts")).toHaveLength(0);
    expect(text).toContain("Load More Tracks");
    expect(text).toContain("Load More Playlists");
    expect(text).not.toContain("Load More Podcasts");
  });

  it("clicking Load More Tracks queries singular 'track' type at offset=10 and appends only tracks", async () => {
    const tenTracks = makeTenTracks();
    const onSearchResultsChange = vi.fn();
    mockSearchSpotify.mockResolvedValueOnce({
      ok: true,
      tracks: [
        tenTracks[0],
        {
          id: "t11",
          name: "Track 11",
          artist: "Artist 11",
          uri: "spotify:track:t11",
        },
      ],
    });

    const tree = renderSearchTab({
      searchQuery: "lofi",
      searchTab: "all",
      searchResults: { tracks: tenTracks, playlists: mockPlaylists, shows: mockShows },
      onSearchResultsChange,
    });

    const loadMoreTracks = findNodes(
      tree,
      (n) => n.type === "Focusable" && n.props?.["data-testid"] === "search-load-more-tracks",
    )[0];
    expect(loadMoreTracks).toBeDefined();
    (loadMoreTracks.props?.onClick as () => void)();
    await new Promise((r) => setTimeout(r, 0));

    expect(mockSearchSpotify).toHaveBeenCalledWith("lofi", "track", 10, 10);
    expect(onSearchResultsChange).toHaveBeenCalledTimes(1);
    const merged = onSearchResultsChange.mock.calls[0][0];
    expect(merged.tracks).toHaveLength(11);
    expect(merged.tracks[10].id).toBe("t11");
    expect(merged.playlists).toEqual(mockPlaylists);
    expect(merged.shows).toEqual(mockShows);
  });

  it("hides only the exhausted section's Load More row when fewer than 10 items return", async () => {
    const tenTracks = makeTenTracks();
    const tenPlaylists = makeTenPlaylists();
    let results = { tracks: tenTracks, playlists: tenPlaylists };
    const onSearchResultsChange = vi.fn((next) => {
      results = next;
    });
    mockSearchSpotify.mockResolvedValueOnce({
      ok: true,
      tracks: [{ id: "t11", name: "Track 11", artist: "Artist 11", uri: "spotify:track:t11" }],
    });

    const tree1 = renderSearchTab({
      searchQuery: "lofi",
      searchTab: "all",
      searchResults: results,
      onSearchResultsChange,
    });
    const loadMoreTracks = findNodes(
      tree1,
      (n) => n.type === "Focusable" && n.props?.["data-testid"] === "search-load-more-tracks",
    )[0];
    (loadMoreTracks.props?.onClick as () => void)();
    await new Promise((r) => setTimeout(r, 0));

    const tree2 = renderSearchTab({
      searchQuery: "lofi",
      searchTab: "all",
      searchResults: results,
      onSearchResultsChange,
    });
    expect(findNodes(tree2, (n) => n.type === "Focusable" && n.props?.["data-testid"] === "search-load-more-tracks")).toHaveLength(0);
    expect(findNodes(tree2, (n) => n.type === "Focusable" && n.props?.["data-testid"] === "search-load-more-playlists")).toHaveLength(1);
  });

  it("resets per-section offsets and hasMore flags when starting a new search", async () => {
    const tenTracks = makeTenTracks();
    let results = { tracks: tenTracks };
    const onSearchResultsChange = vi.fn((next) => {
      results = next;
    });
    mockSearchSpotify
      .mockResolvedValueOnce({
        ok: true,
        tracks: [{ id: "t11", name: "Track 11", artist: "Artist 11", uri: "spotify:track:t11" }],
      })
      .mockResolvedValueOnce({
        ok: true,
        tracks: makeTenTracks("newt", 1),
      });

    // 1. Exhaust tracks on initial query
    const tree1 = renderSearchTab({
      searchQuery: "lofi",
      searchTab: "all",
      searchResults: results,
      onSearchResultsChange,
    });
    const loadMore1 = findNodes(
      tree1,
      (n) => n.type === "Focusable" && n.props?.["data-testid"] === "search-load-more-tracks",
    )[0];
    (loadMore1.props?.onClick as () => void)();
    await new Promise((r) => setTimeout(r, 0));

    // 2. Trigger a new search via Gaming & Mood tile
    const idleTree = renderSearchTab({
      searchQuery: "",
      searchResults: results,
      onSearchResultsChange,
    });
    const epicTile = findNodes(
      idleTree,
      (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Epic Gaming",
    )[0];
    (epicTile.props?.onClick as () => void)();
    await new Promise((r) => setTimeout(r, 0));

    expect(mockSearchSpotify).toHaveBeenLastCalledWith(
      "epic gaming soundtrack",
      "track,artist,album,playlist,show,episode",
      10,
      0,
    );
    const tree3 = renderSearchTab({
      searchQuery: "epic gaming soundtrack",
      searchTab: "all",
      searchResults: results,
      onSearchResultsChange,
    });
    expect(findNodes(tree3, (n) => n.type === "Focusable" && n.props?.["data-testid"] === "search-load-more-tracks")).toHaveLength(1);
  });
});

  it("renders explicit Search Error banner instead of No Results Found when search_spotify returns ok: false", async () => {
    mockSearchSpotify.mockResolvedValueOnce({ ok: false, error: "HTTP 403" });
    const showToast = vi.fn();
    const idleTree = renderSearchTab({ searchQuery: "", searchHistory: ["lofi"], showToast });

    const lofiPill = findNodes(idleTree, (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "lofi")[0];
    (lofiPill.props?.onClick as () => void)();
    await new Promise((r) => setTimeout(r, 0));

    expect(showToast).toHaveBeenCalledWith("HTTP 403");
    const errTree = renderSearchTab({
      searchQuery: "lofi",
      searchTab: "all",
      searchResults: {},
    });
    const text = cleanText(errTree);
    expect(text).toContain("Search Error");
    expect(text).toContain("HTTP 403");
    expect(text).not.toContain("No Results Found");
  });

  it("invokes onFocusHistoryPill(q) on pill focus and onFocusHistoryPill(null) on blur", () => {
    const onFocusHistoryPill = vi.fn();
    const tree = renderSearchTab({
      searchQuery: "",
      searchHistory: ["Daft Punk", "Synthwave"],
      onFocusHistoryPill,
    });

    const pill = findNodes(
      tree,
      (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Daft Punk",
    )[0];
    expect(pill).toBeDefined();

    (pill.props?.onFocus as () => void)();
    expect(onFocusHistoryPill).toHaveBeenLastCalledWith("Daft Punk");

    (pill.props?.onBlur as () => void)();
    expect(onFocusHistoryPill).toHaveBeenLastCalledWith(null);
  });

  it("renders optional CDP Browse Categories below the 12 Gaming & Mood tiles and omits silently on empty or error", async () => {
    // 1. Populated CDP Browse Categories
    mockGetSearchBrowseCategories.mockResolvedValue({
      ok: true,
      categories: [
        { id: "cat-1", name: "Gaming", image_url: "https://i.scdn.co/cat1" },
        { id: "cat-2", name: "Electronic", image_url: "https://i.scdn.co/cat2" },
      ],
    });
    const onSearchQueryChange = vi.fn();
    renderSearchTab({ searchQuery: "", onSearchQueryChange });
    await new Promise((r) => setTimeout(r, 0));
    const populatedTree = renderSearchTab({ searchQuery: "", onSearchQueryChange });

    const text = cleanText(populatedTree);
    expect(text).toContain("Browse Gaming & Mood");
    expect(text).toContain("Browse Categories");
    expect(text.indexOf("Browse Gaming & Mood")).toBeLessThan(text.indexOf("Browse Categories"));
    expect(text).toContain("Gaming");
    expect(text).toContain("Electronic");

    const rowFocusables = findNodes(populatedTree, (n) => n.props?.["flow-children"] === "row");
    expect(rowFocusables).toHaveLength(0);
    const images = findNodes(populatedTree, (n) => n.type === "DeckifyImage");
    expect(images.length).toBeGreaterThanOrEqual(2);

    mockGetBrowseCategoryPlaylists.mockResolvedValue({ ok: true, playlists: [] });
    const catTile = findNodes(populatedTree, (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Electronic")[0];
    (catTile.props?.onClick as () => void)();
    expect(mockGetBrowseCategoryPlaylists).toHaveBeenCalledWith("cat-2", "Electronic");

    // 2. Empty categories -> silently omitted, 12 Gaming & Mood tiles still rendered
    stateSlots.length = 0;
    stateIdx = 0;
    mockGetSearchBrowseCategories.mockResolvedValue({ ok: true, categories: [] });
    renderSearchTab({ searchQuery: "" });
    await new Promise((r) => setTimeout(r, 0));
    const emptyTree = renderSearchTab({ searchQuery: "" });
    expect(cleanText(emptyTree)).toContain("Browse Gaming & Mood");
    expect(cleanText(emptyTree)).not.toContain("Browse Categories");

    // 3. Rejection -> silently omitted, no error banner
    stateSlots.length = 0;
    stateIdx = 0;
    mockGetSearchBrowseCategories.mockRejectedValue(new Error("CDP offline"));
    renderSearchTab({ searchQuery: "" });
    await new Promise((r) => setTimeout(r, 0));
    const errTree = renderSearchTab({ searchQuery: "" });
    expect(cleanText(errTree)).toContain("Browse Gaming & Mood");
    expect(cleanText(errTree)).not.toContain("Browse Categories");
  });

  it("deduplicates programmatic tile and history triggers so search_spotify fires only once past 350ms", async () => {
    vi.useFakeTimers();
    try {
      stateSlots.length = 0;
      stateIdx = 0;
      mockSearchSpotify.mockReset();
      mockSearchSpotify.mockResolvedValue({ ok: true, tracks: mockTracks, playlists: mockPlaylists });

      const refs: Array<{ current: unknown }> = [];
      const refAwareUseRef = <T,>(init: T) => {
        const idx = stateIdx++;
        if (!refs[idx]) refs[idx] = { current: init };
        return refs[idx];
      };
      const reactMod = await import("react");
      const origUseRef = reactMod.useRef;
      (reactMod as unknown as { useRef: typeof refAwareUseRef }).useRef = refAwareUseRef;

      try {
        let currentQuery = "";
        const onSearchQueryChange = vi.fn((q: string) => {
          currentQuery = q;
        });
        const tree = renderSearchTab({
          searchQuery: currentQuery,
          searchHistory: ["lofi"],
          onSearchQueryChange,
        });

        const epicTile = findNodes(
          tree,
          (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Epic Gaming"
        )[0];
        (epicTile.props?.onClick as () => void)();
        expect(mockSearchSpotify).toHaveBeenCalledTimes(1);

        // Re-render with updated query (simulating React state commit) and advance timers past 350ms
        renderSearchTab({
          searchQuery: currentQuery,
          searchHistory: ["lofi"],
          onSearchQueryChange,
        });
        vi.advanceTimersByTime(500);
        expect(mockSearchSpotify).toHaveBeenCalledTimes(1);

        // History pill also triggers exactly once
        const lofiPill = findNodes(
          tree,
          (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "lofi"
        )[0];
        (lofiPill.props?.onClick as () => void)();
        expect(mockSearchSpotify).toHaveBeenCalledTimes(2);
        renderSearchTab({
          searchQuery: currentQuery,
          searchHistory: ["lofi"],
          onSearchQueryChange,
        });
        vi.advanceTimersByTime(500);
        expect(mockSearchSpotify).toHaveBeenCalledTimes(2);
      } finally {
        (reactMod as unknown as { useRef: typeof origUseRef }).useRef = origUseRef;
      }
    } finally {
      vi.useRealTimers();
    }
  });

async function withPersistentRefs(fn: () => Promise<void>) {
  const refs: Array<{ current: unknown }> = [];
  const refAwareUseRef = <T,>(init: T) => {
    const idx = stateIdx++;
    if (!refs[idx]) refs[idx] = { current: init };
    return refs[idx];
  };
  const reactMod = await import("react");
  const origUseRef = reactMod.useRef;
  (reactMod as unknown as { useRef: typeof refAwareUseRef }).useRef = refAwareUseRef;
  try {
    await fn();
  } finally {
    (reactMod as unknown as { useRef: typeof origUseRef }).useRef = origUseRef;
  }
}

  it("preserves searchEpochRef across re-render on tile selection with deferred search_spotify (G-26-13)", async () => {
    stateSlots.length = 0;
    stateIdx = 0;
    mockSearchSpotify.mockReset();

    await withPersistentRefs(async () => {
      let currentQuery = "";
      const onSearchQueryChange = vi.fn((q: string) => {
        currentQuery = q;
      });
      const onSearchResultsChange = vi.fn();

      let resolveTile!: (val: unknown) => void;
      const tilePromise = new Promise((r) => {
        resolveTile = r;
      });
      mockSearchSpotify.mockReturnValueOnce(tilePromise);

      const idleTree = renderSearchTab({
        searchQuery: currentQuery,
        searchHistory: ["lofi"],
        onSearchQueryChange,
        onSearchResultsChange,
      });

      const epicTile = findNodes(
        idleTree,
        (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Epic Gaming",
      )[0];
      (epicTile.props?.onClick as () => void)();
      expect(currentQuery).toBe("epic gaming soundtrack");

      renderSearchTab({
        searchQuery: currentQuery,
        searchHistory: ["lofi"],
        onSearchQueryChange,
        onSearchResultsChange,
      });

      resolveTile({ ok: true, tracks: mockTracks, playlists: mockPlaylists });
      await new Promise((r) => setTimeout(r, 0));

      expect(onSearchResultsChange).toHaveBeenCalledWith(
        expect.objectContaining({ tracks: mockTracks, playlists: mockPlaylists }),
      );
    });
  });

  it("preserves searchEpochRef across re-render on history pill selection with deferred search_spotify (G-26-13)", async () => {
    stateSlots.length = 0;
    stateIdx = 0;
    mockSearchSpotify.mockReset();

    await withPersistentRefs(async () => {
      let currentQuery = "";
      const onSearchQueryChange = vi.fn((q: string) => {
        currentQuery = q;
      });
      const onSearchResultsChange = vi.fn();

      let resolveHistory!: (val: unknown) => void;
      const historyPromise = new Promise((r) => {
        resolveHistory = r;
      });
      mockSearchSpotify.mockReturnValueOnce(historyPromise);

      const idleTree = renderSearchTab({
        searchQuery: currentQuery,
        searchHistory: ["lofi"],
        onSearchQueryChange,
        onSearchResultsChange,
      });
      const lofiPill = findNodes(
        idleTree,
        (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "lofi",
      )[0];
      (lofiPill.props?.onClick as () => void)();
      expect(currentQuery).toBe("lofi");

      renderSearchTab({
        searchQuery: currentQuery,
        searchHistory: ["lofi"],
        onSearchQueryChange,
        onSearchResultsChange,
      });

      resolveHistory({ ok: true, tracks: mockTracks, playlists: [] });
      await new Promise((r) => setTimeout(r, 0));

      expect(onSearchResultsChange).toHaveBeenCalledWith(
        expect.objectContaining({ tracks: mockTracks, playlists: [] }),
      );
    });
  });

  it("retries get_search_browse_categories on return to idle after an empty response (G-26-14)", async () => {
    stateSlots.length = 0;
    stateIdx = 0;
    mockGetSearchBrowseCategories.mockReset();

    await withPersistentRefs(async () => {
      mockGetSearchBrowseCategories.mockResolvedValueOnce({ ok: true, categories: [] });
      renderSearchTab({ searchQuery: "" });
      await new Promise((r) => setTimeout(r, 0));
      expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);

      renderSearchTab({ searchQuery: "lofi" });
      expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);

      mockGetSearchBrowseCategories.mockResolvedValueOnce({
        ok: true,
        categories: [{ id: "cat-1", name: "Gaming", image_url: "https://i.scdn.co/cat1" }],
      });
      renderSearchTab({ searchQuery: "" });
      await new Promise((r) => setTimeout(r, 0));
      expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(2);

      const populatedTree = renderSearchTab({ searchQuery: "" });
      expect(cleanText(populatedTree)).toContain("Browse Categories");
      expect(cleanText(populatedTree)).toContain("Gaming");
      expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(2);
    });
  });

  it("re-invokes get_search_browse_categories when audioBackend switches to spotify_client and renders categories below Gaming & Mood tiles (G-26-17)", async () => {
    stateSlots.length = 0;
    stateIdx = 0;
    mockGetSearchBrowseCategories.mockReset();

    await withPersistentRefs(async () => {
      mockGetSearchBrowseCategories.mockResolvedValueOnce({ ok: true, categories: [] });
      renderSearchTab({ searchQuery: "", audioBackend: "librespot" });
      await new Promise((r) => setTimeout(r, 0));
      expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);

      mockGetSearchBrowseCategories.mockResolvedValueOnce({
        ok: true,
        categories: [
          { id: "cat-1", name: "Gaming", image_url: "https://i.scdn.co/cat1" },
          { id: "cat-2", name: "Chill", image_url: "https://i.scdn.co/cat2" },
        ],
      });
      renderSearchTab({ searchQuery: "", audioBackend: "spotify_client" });
      await new Promise((r) => setTimeout(r, 0));
      expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(2);

      const populatedTree = renderSearchTab({ searchQuery: "", audioBackend: "spotify_client" });
      const text = cleanText(populatedTree);
      expect(text).toContain("Browse Gaming & Mood");
      expect(text).toContain("Browse Categories");
      expect(text.indexOf("Browse Gaming & Mood")).toBeLessThan(text.indexOf("Browse Categories"));
      expect(text).toContain("Chill");
      expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(2);
    });
  });
});

describe("SearchTab useBrowseCategories bounded retry (G-26-2)", () => {
  async function withHookRuntime(
    fn: (ctl: {
      render: (props: Partial<SearchTabProps>) => VNode;
      unmount: () => void;
    }) => Promise<void>,
  ) {
    const refs: Array<{ current: unknown }> = [];
    const states: unknown[] = [];
    const effects: Array<{ deps?: unknown[]; cleanup?: (() => void) | void }> = [];
    let mounted = true;
    let lastProps: Partial<SearchTabProps> = {};
    let renderScheduled = false;

    const reactMod = await import("react");
    const origUseRef = reactMod.useRef;
    const origUseState = reactMod.useState;
    const origUseEffect = reactMod.useEffect;

    const doRender = (): VNode => {
      stateIdx = 0;
      let refIdx = 0;
      let effIdx = 0;
      (reactMod as unknown as { useRef: unknown }).useRef = <T,>(init: T) => {
        const i = refIdx++;
        if (!refs[i]) refs[i] = { current: init };
        return refs[i];
      };
      (reactMod as unknown as { useState: unknown }).useState = (init: unknown) => {
        const i = stateIdx++;
        if (!(i in states)) {
          states[i] = typeof init === "function" ? (init as () => unknown)() : init;
        }
        const setState = (val: unknown) => {
          states[i] =
            typeof val === "function" ? (val as (prev: unknown) => unknown)(states[i]) : val;
          if (mounted && !renderScheduled) {
            renderScheduled = true;
            queueMicrotask(() => {
              renderScheduled = false;
              if (mounted) doRender();
            });
          }
        };
        return [states[i], setState];
      };
      const pendingEffects: Array<() => void> = [];
      (reactMod as unknown as { useEffect: unknown }).useEffect = (
        effectFn: () => (() => void) | void,
        deps?: unknown[],
      ) => {
        const i = effIdx++;
        const prev = effects[i];
        const changed =
          !prev ||
          !deps ||
          !prev.deps ||
          deps.length !== prev.deps.length ||
          deps.some((d, idx) => !Object.is(d, prev.deps![idx]));
        if (changed) {
          pendingEffects.push(() => {
            if (prev?.cleanup) prev.cleanup();
            effects[i] = { deps, cleanup: effectFn() };
          });
        }
      };

      const tree = renderSearchTab(lastProps);
      for (const run of pendingEffects) run();
      return tree;
    };

    try {
      await fn({
        render: (props: Partial<SearchTabProps>) => {
          lastProps = props;
          return doRender();
        },
        unmount: () => {
          mounted = false;
          for (const eff of effects) {
            if (eff?.cleanup) eff.cleanup();
          }
        },
      });
    } finally {
      mounted = false;
      (reactMod as unknown as { useRef: typeof origUseRef }).useRef = origUseRef;
      (reactMod as unknown as { useState: typeof origUseState }).useState = origUseState;
      (reactMod as unknown as { useEffect: typeof origUseEffect }).useEffect = origUseEffect;
    }
  }

  it("Test A: empty response retries at 5s, 15s, 30s and stops after 3 retries", async () => {
    vi.useFakeTimers();
    mockGetSearchBrowseCategories.mockReset();
    mockGetSearchBrowseCategories.mockResolvedValue({ ok: true, categories: [] });

    try {
      await withHookRuntime(async ({ render, unmount }) => {
        render({ searchQuery: "", audioBackend: "spotify_client" });
        await Promise.resolve();
        await Promise.resolve();
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(4999);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(14999);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(3);

        await vi.advanceTimersByTimeAsync(29999);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(1);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(4);

        await vi.advanceTimersByTimeAsync(60000);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(4);
        unmount();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("Test B: retryable true triggers bounded retry; non-empty response without retryable triggers none", async () => {
    vi.useFakeTimers();
    mockGetSearchBrowseCategories.mockReset();

    try {
      await withHookRuntime(async ({ render, unmount }) => {
        mockGetSearchBrowseCategories
          .mockResolvedValueOnce({ ok: true, categories: [], retryable: true })
          .mockResolvedValueOnce({
            ok: true,
            categories: [{ id: "pop", name: "Pop", image_url: "data:x" }],
            retryable: false,
          });

        render({ searchQuery: "", audioBackend: "spotify_client" });
        await Promise.resolve();
        await Promise.resolve();
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(5000);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(60000);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(2);
        unmount();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("Test C: unmount or hasQuery becoming true clears the pending retry timer", async () => {
    vi.useFakeTimers();
    mockGetSearchBrowseCategories.mockReset();
    mockGetSearchBrowseCategories.mockResolvedValue({ ok: true, categories: [], retryable: true });

    try {
      await withHookRuntime(async ({ render }) => {
        render({ searchQuery: "", audioBackend: "spotify_client" });
        await Promise.resolve();
        await Promise.resolve();
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);

        // hasQuery becomes true before 5s timer fires
        render({ searchQuery: "lofi", audioBackend: "spotify_client" });
        await vi.advanceTimersByTimeAsync(60000);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);
      });

      mockGetSearchBrowseCategories.mockClear();
      await withHookRuntime(async ({ render, unmount }) => {
        render({ searchQuery: "", audioBackend: "spotify_client" });
        await Promise.resolve();
        await Promise.resolve();
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);

        // unmount before 5s timer fires
        unmount();
        await vi.advanceTimersByTimeAsync(60000);
        expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("SearchTab Browse Categories & Category Drill-Down (G-26-3)", () => {
  async function withInteractiveHookRuntime(
    fn: (ctx: {
      render: (props?: Partial<SearchTabProps>) => VNode;
      flush: () => Promise<void>;
    }) => Promise<void>,
  ) {
    const reactMod = await import("react");
    const origUseRef = reactMod.useRef;
    const origUseState = reactMod.useState;
    const origUseEffect = reactMod.useEffect;

    const refs: Array<{ current: unknown }> = [];
    const states: unknown[] = [];
    const effects: Array<{ deps?: unknown[]; cleanup?: (() => void) | void }> = [];
    let refCursor = 0;
    let stateCursor = 0;
    let effectCursor = 0;
    let lastProps: Partial<SearchTabProps> = {};
    let lastTree: VNode | null = null;
    const pendingEffects: Array<() => void> = [];

    (reactMod as unknown as { useRef: (v: unknown) => { current: unknown } }).useRef = (init: unknown) => {
      const idx = refCursor++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    };
    (reactMod as unknown as { useState: (v: unknown) => [unknown, (n: unknown) => void] }).useState = (
      init: unknown,
    ) => {
      const idx = stateCursor++;
      if (!(idx in states)) {
        states[idx] = typeof init === "function" ? (init as () => unknown)() : init;
      }
      const setter = (val: unknown) => {
        states[idx] = typeof val === "function" ? (val as (p: unknown) => unknown)(states[idx]) : val;
      };
      return [states[idx], setter];
    };
    (reactMod as unknown as { useEffect: (cb: () => void | (() => void), deps?: unknown[]) => void }).useEffect = (
      cb: () => void | (() => void),
      deps?: unknown[],
    ) => {
      const idx = effectCursor++;
      const prev = effects[idx];
      const changed =
        !prev || !deps || !prev.deps || deps.some((d, i) => !Object.is(d, prev.deps![i]));
      if (changed) {
        pendingEffects.push(() => {
          if (prev?.cleanup) prev.cleanup();
          const cleanup = cb();
          effects[idx] = { deps, cleanup };
        });
      }
    };

    const render = (props: Partial<SearchTabProps> = {}) => {
      lastProps = { ...lastProps, ...props };
      refCursor = 0;
      stateCursor = 0;
      effectCursor = 0;
      lastTree = expandTree(
        SearchTab({
          onPlayTrack: vi.fn(),
          onToggleLike: vi.fn(),
          onOpenActions: vi.fn(),
          onOpenPlaylist: vi.fn(),
          onOpenArtist: vi.fn(),
          onOpenAlbum: vi.fn(),
          onOpenShow: vi.fn(),
          showToast: vi.fn(),
          ...lastProps,
        }),
      ) as VNode;
      while (pendingEffects.length > 0) {
        pendingEffects.shift()!();
      }
      return lastTree;
    };

    const flush = async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      render();
    };

    try {
      await fn({ render, flush });
    } finally {
      (reactMod as unknown as { useRef: typeof origUseRef }).useRef = origUseRef;
      (reactMod as unknown as { useState: typeof origUseState }).useState = origUseState;
      (reactMod as unknown as { useEffect: typeof origUseEffect }).useEffect = origUseEffect;
    }
  }

  it("renders sleek colorful category tiles with gradient and tilted cover artwork", async () => {
    mockGetSearchBrowseCategories.mockReset();
    mockGetSearchBrowseCategories.mockResolvedValue({
      ok: true,
      categories: [
        { id: "pop", name: "Pop", image_url: "https://i.scdn.co/image/pop" },
        { id: "gaming", name: "Gaming", image_url: "https://i.scdn.co/image/gaming" },
      ],
    });

    await withInteractiveHookRuntime(async ({ render, flush }) => {
      render({ searchQuery: "", audioBackend: "spotify_client" });
      await flush();
      const tree = render({ searchQuery: "", audioBackend: "spotify_client" });
      const text = cleanText(tree);
      expect(text).toContain("Browse Categories");
      expect(text).toContain("Pop");
      expect(text).toContain("Gaming");

      const popTile = findNodes(
        tree,
        (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Pop",
      )[0];
      expect(String((popTile.props?.style as Record<string, unknown>)?.background || "")).toContain(
        "linear-gradient(",
      );
      const imgs = findNodes(popTile, (n) => n.type === "DeckifyImage");
      expect(imgs).toHaveLength(1);
      expect(String((imgs[0].props?.style as Record<string, unknown>)?.transform || "")).toContain(
        "rotate(12deg)",
      );
    });
  });

  it("opens Category Drill-Down on tile click, opens playlist, and returns on Back", async () => {
    mockGetSearchBrowseCategories.mockReset();
    mockGetSearchBrowseCategories.mockResolvedValue({
      ok: true,
      categories: [{ id: "pop", name: "Pop", image_url: "https://i.scdn.co/image/pop" }],
    });
    mockGetBrowseCategoryPlaylists.mockReset();
    mockGetBrowseCategoryPlaylists.mockResolvedValue({
      ok: true,
      category_id: "pop",
      category_name: "Pop",
      playlists: [
        {
          id: "pl_pop_1",
          name: "Today's Top Hits",
          image_url: "https://i.scdn.co/image/tth",
          subtitle: "The hottest 50.",
          uri: "spotify:playlist:pl_pop_1",
          track_count: 50,
        },
      ],
    });

    const onOpenPlaylist = vi.fn();
    await withInteractiveHookRuntime(async ({ render, flush }) => {
      render({ searchQuery: "", audioBackend: "spotify_client", onOpenPlaylist });
      await flush();
      let tree = render({ searchQuery: "", audioBackend: "spotify_client", onOpenPlaylist });

      const popTile = findNodes(
        tree,
        (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Pop",
      )[0];
      (popTile.props?.onClick as () => void)();
      await flush();
      tree = render();

      expect(mockGetBrowseCategoryPlaylists).toHaveBeenCalledWith("pop", "Pop");
      const drillText = cleanText(tree);
      expect(drillText).toContain("Back to Browse");
      expect(drillText).toContain("Today's Top Hits");
      expect(drillText).toContain("The hottest 50.");

      const plRow = findNodes(
        tree,
        (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Today's Top Hits",
      )[0];
      (plRow.props?.onClick as () => void)();
      expect(onOpenPlaylist).toHaveBeenCalledWith(
        expect.objectContaining({ id: "pl_pop_1", name: "Today's Top Hits" }),
      );

      const backBtn = findNodes(
        tree,
        (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Back to Browse",
      )[0];
      (backBtn.props?.onClick as () => void)();
      tree = render();
      expect(cleanText(tree)).toContain("Browse Gaming & Mood");
      expect(cleanText(tree)).not.toContain("Back to Browse");
    });
  });

  it("renders empty/error fallback with 'Search instead' action when category has no playlists", async () => {
    mockGetSearchBrowseCategories.mockReset();
    mockGetSearchBrowseCategories.mockResolvedValue({
      ok: true,
      categories: [{ id: "indie", name: "Indie", image_url: "" }],
    });
    mockGetBrowseCategoryPlaylists.mockReset();
    mockGetBrowseCategoryPlaylists.mockResolvedValue({
      ok: true,
      category_id: "indie",
      category_name: "Indie",
      playlists: [],
    });

    const onSearchQueryChange = vi.fn();
    await withInteractiveHookRuntime(async ({ render, flush }) => {
      render({ searchQuery: "", audioBackend: "spotify_client", onSearchQueryChange });
      await flush();
      let tree = render();

      const indieTile = findNodes(
        tree,
        (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Indie",
      )[0];
      (indieTile.props?.onClick as () => void)();
      await flush();
      tree = render();

      const text = cleanText(tree);
      expect(text).toContain('Search "Indie" instead');

      const fallbackBtn = findNodes(
        tree,
        (n) => n.type === "Focusable" && n.props?.["data-deckify-label"] === "Search Indie instead",
      )[0];
      (fallbackBtn.props?.onClick as () => void)();
      expect(onSearchQueryChange).toHaveBeenCalledWith("Indie");
    });
  });

  it("renders TravelModeBanner and filters local offlineDownloads without calling search_spotify in Travel Mode (CDP-02)", () => {
    const onExitTravelMode = vi.fn();
    const offlineDownloads = {
      "spotify:playlist:dl1": {
        uri: "spotify:playlist:dl1",
        name: "Offline Synthwave",
        type: "playlist" as const,
        offline_state: "downloaded" as const,
        offline_progress: 100,
      },
      "spotify:album:dl2": {
        uri: "spotify:album:dl2",
        name: "Pending Album",
        type: "album" as const,
        offline_state: "downloading" as const,
        offline_progress: 50,
      },
    };

    stateSlots.length = 0;
    stateIdx = 0;
    const tree = renderSearchTab({
      searchQuery: "",
      travelModeEnabled: true,
      onExitTravelMode,
      offlineDownloads,
    });

    expect(mockSearchSpotify).not.toHaveBeenCalled();
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "travel-mode-banner")).toHaveLength(1);
    const searchField = findNodes(tree, (n) => n.type === "TextField")[0];
    expect(searchField.props?.label).toBe("Filter downloaded items...");

    const text = cleanText(tree);
    expect(text).toContain("Offline Synthwave");
    expect(text).not.toContain("Pending Album");
    expect(text).not.toContain("Browse Gaming & Mood");
  });

  describe("voice search UI (Phase 43 VOICE-01)", () => {
    const flush = async () => {
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    };
    const emit = (event: string, payload: unknown) => {
      for (const fn of eventListeners.get(event) ?? []) {
        fn(payload);
      }
    };

    beforeEach(() => {
      stateSlots.length = 0;
      stateIdx = 0;
      eventListeners.clear();
      mockGetVoiceSearchStatus.mockReset();
      mockStartVoiceSearch.mockReset();
      mockStopVoiceSearch.mockReset();
    });

    it("renders dimmed unavailable mic button with toast hint and zero flow-children='row'", async () => {
      const showToast = vi.fn();
      mockGetVoiceSearchStatus.mockResolvedValue({ ok: true, enabled: false, available: false, state: "idle" });

      const tree = renderSearchTab({ searchQuery: "", showToast });
      await flush();

      const micBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "voice-search-mic-btn")[0];
      expect(micBtn).toBeDefined();
      expect((micBtn.props?.style as Record<string, unknown>)?.opacity).toBe(0.45);
      expect(findNodes(tree, (n) => n.props?.["flow-children"] === "row")).toHaveLength(0);

      (micBtn.props?.onClick as () => void)();
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(mockStartVoiceSearch).not.toHaveBeenCalled();
    });

    it("renders inline status bar with level meter when listening and populates query on search event", async () => {
      const onSearchQueryChange = vi.fn();
      const showToast = vi.fn();
      mockGetVoiceSearchStatus.mockResolvedValue({ ok: true, enabled: true, available: true, state: "idle" });
      mockStartVoiceSearch.mockResolvedValue({ ok: true });

      const render = () => {
        stateIdx = 0;
        return expandTree(
          SearchTab({
            onPlayTrack: vi.fn(),
            onToggleLike: vi.fn(),
            onOpenActions: vi.fn(),
            onOpenPlaylist: vi.fn(),
            onOpenArtist: vi.fn(),
            onOpenAlbum: vi.fn(),
            searchQuery: "",
            onSearchQueryChange,
            showToast,
          }),
        );
      };

      stateSlots.length = 0;
      render();
      await flush();

      emit("voice_search_state", { state: "listening", source: "ui" });
      emit("voice_search_level", { level: 0.65 });
      let tree = render();

      const statusBar = findNodes(tree, (n) => n.props?.["data-testid"] === "voice-search-status-bar")[0];
      expect(statusBar).toBeDefined();
      expect(statusBar.props?.["flow-children"]).toBe("horizontal");
      expect(findNodes(tree, (n) => n.props?.["data-testid"] === "voice-search-level-meter")).toHaveLength(1);
      expect(findNodes(tree, (n) => n.props?.["flow-children"] === "row")).toHaveLength(0);

      emit("voice_search_state", { state: "idle", action: "search", query: "synthwave", source: "local", fallback: true });
      tree = render();
      expect(onSearchQueryChange).toHaveBeenCalledWith("synthwave");
      expect(findNodes(tree, (n) => n.props?.["data-testid"] === "voice-search-local-badge")).toHaveLength(1);
    });
  });
});
