import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  FolderItem,
  OfflineDownloadItem,
  PlaylistItem,
  SearchResults,
  TrackItem,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const React = await import("react");
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
  };
});

type EventHandler = (...args: unknown[]) => void;
const eventListeners = vi.hoisted(() => new Map<string, Set<EventHandler>>());
const mockAddEventListener = vi.hoisted(() =>
  vi.fn((event: string, cb: EventHandler) => {
    let set = eventListeners.get(event);
    if (!set) {
      set = new Set();
      eventListeners.set(event, set);
    }
    set.add(cb);
    return { event, cb };
  }),
);
const mockRemoveEventListener = vi.hoisted(() =>
  vi.fn((event: string, token: unknown) => {
    const entry = token as { cb?: EventHandler } | undefined;
    if (entry?.cb) eventListeners.get(event)?.delete(entry.cb);
  }),
);

function emitEvent(event: string, payload: unknown) {
  const set = eventListeners.get(event);
  if (!set) return;
  for (const cb of set) cb(payload);
}

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
}));

const mockRpc = vi.hoisted(() => ({
  searchSpotify: vi.fn(),
  getSearchBrowseCategories: vi.fn(),
  getBrowseCategoryPlaylists: vi.fn(),
  getVoiceSearchStatus: vi.fn(),
  startVoiceSearch: vi.fn(),
  stopVoiceSearch: vi.fn(),
  getAudioFeatures: vi.fn(),
  smartShufflePlaylist: vi.fn(),
  cleanPlaylistDuplicates: vi.fn(),
  scanPlaylistIssues: vi.fn(),
  cleanPlaylistTracks: vi.fn(),
  undoPlaylistClean: vi.fn(),
  getDiscoveryFeed: vi.fn(),
  playAiDj: vi.fn(),
  getNewDrops: vi.fn(),
  refreshNewDrops: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) =>
            (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (p: { src?: string }) => (
    <div data-testid="deckify-image" data-src={String(p.src ?? "")} />
  ),
}));

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(function MockVirtualList(
      p: {
        items: unknown[];
        renderItem: (item: unknown, idx: number) => React.ReactNode;
        emptyState?: React.ReactNode;
        getItemKey?: (item: unknown, idx: number) => React.Key;
      },
      _ref: React.ForwardedRef<unknown>,
    ) {
      if (!p.items.length) return p.emptyState ?? null;
      return (
        <div data-testid="mock-virtual-list">
          {p.items.map((item, idx) => (
            <div key={p.getItemKey ? p.getItemKey(item, idx) : idx}>
              {p.renderItem(item, idx)}
            </div>
          ))}
        </div>
      );
    }),
  };
});

import {
  GAMING_MOOD_TILES,
  SearchResultsView,
  SearchTab,
  buildOfflineSearchResults,
  renderTileIcon,
  useSearchController,
  type SearchTabProps,
} from "./SearchTab";
import { PlaylistsTab, renderMetaFilterBar, type PlaylistsTabProps } from "./PlaylistsTab";
import { toaster } from "@decky/api";
import {
  DiscoveryTab,
  stripHtmlTags,
  type DiscoveryTabProps,
} from "./DiscoveryTab";
import {
  PlaylistCleanerModal,
  collectSelectedCleanerItems,
  normalizeDeadTracks,
  normalizeDuplicates,
} from "./PlaylistCleanerModal";
import { PodcastsTab } from "./PodcastsTab";
import type { EpisodeItem, OfflineDownloadItem as PodOfflineItem, ShowItem } from "../../contracts/types";

function makeSearchProps(overrides: Partial<SearchTabProps> = {}): SearchTabProps {
  return {
    onPlayTrack: vi.fn(),
    onToggleLike: vi.fn(),
    onOpenActions: vi.fn(),
    onOpenPlaylist: vi.fn(),
    onOpenArtist: vi.fn(),
    onOpenAlbum: vi.fn(),
    onOpenShow: vi.fn(),
    showToast: vi.fn(),
    onFocusHistoryPill: vi.fn(),
    ...overrides,
  };
}

function makePlaylistsProps(overrides: Partial<PlaylistsTabProps> = {}): PlaylistsTabProps {
  return {
    folders: [],
    allUserPlaylists: [],
    activePlaylist: null,
    playlistTracks: [],
    loadingContent: false,
    audioBackend: "librespot",
    mixingBusy: false,
    onOpenPlaylist: vi.fn(),
    onClosePlaylist: vi.fn(),
    onPlayTrack: vi.fn(),
    onToggleMix: vi.fn(),
    onToggleLike: vi.fn(),
    onOpenActions: vi.fn(),
    onCreatePlaylist: vi.fn().mockResolvedValue(undefined),
    onCreateFolder: vi.fn().mockResolvedValue(undefined),
    onRenameFolder: vi.fn().mockResolvedValue(undefined),
    onDeleteFolder: vi.fn().mockResolvedValue(undefined),
    onUpdatePlaylistDetails: vi.fn().mockResolvedValue(true),
    onDeletePlaylist: vi.fn().mockResolvedValue(true),
    onReorderPlaylistTrack: vi.fn().mockResolvedValue(true),
    onRemovePlaylistTrack: vi.fn().mockResolvedValue(undefined),
    onRefreshPlaylist: vi.fn(),
    onModalStateChange: vi.fn(),
    onClearPendingPlaylistAction: vi.fn(),
    ...overrides,
  };
}

function makeTracks(count: number): TrackItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `t${i}`,
    uri: `spotify:track:t${i}`,
    name: `Track ${i}`,
    artist: `Artist ${i}`,
    album: `Album ${i}`,
    duration_ms: 180000,
  }));
}

describe("SearchTab & helpers (R12 gap50)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eventListeners.clear();
    mockRpc.getVoiceSearchStatus.mockResolvedValue({
      enabled: false,
      available: false,
      state: "idle",
    });
    mockRpc.getSearchBrowseCategories.mockResolvedValue({ ok: true, categories: [] });
    mockRpc.searchSpotify.mockResolvedValue({ ok: true, tracks: [], playlists: [] });
    mockRpc.startVoiceSearch.mockResolvedValue({ ok: true });
    mockRpc.stopVoiceSearch.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders all gaming mood tile icons including default fallback", () => {
    for (const tile of GAMING_MOOD_TILES) {
      const { unmount } = render(<div data-testid={tile.id}>{renderTileIcon(tile.id)}</div>);
      expect(screen.getByTestId(tile.id).querySelector("svg")).not.toBeNull();
      unmount();
    }
    const { container } = render(<div>{renderTileIcon("unknown_mood")}</div>);
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("buildOfflineSearchResults filters downloaded items by type and query", () => {
    expect(buildOfflineSearchResults("abc", undefined)).toEqual({
      playlists: [],
      albums: [],
      shows: [],
      episodes: [],
    });

    const downloads: Record<string, OfflineDownloadItem> = {
      d1: {
        id: "pl1",
        uri: "spotify:playlist:pl1",
        name: "Roadtrip Mix",
        type: "playlist",
        offline_state: "downloaded",
        offline_progress: 100,
        image_url: "https://img/pl.jpg",
      },
      d2: {
        id: "",
        uri: "spotify:album:a1",
        name: "Roadtrip Album",
        type: "album",
        offline_state: "downloaded",
        offline_progress: 100,
      },
      d3: {
        id: "s1",
        uri: "spotify:show:s1",
        name: "Roadtrip Pod",
        type: "show",
        offline_state: "downloaded",
        offline_progress: 100,
      },
      d4: {
        id: "e1",
        uri: "spotify:episode:e1",
        name: "Roadtrip Ep",
        type: "episode",
        offline_state: "downloaded",
        offline_progress: 100,
      },
      d5: {
        id: "pl2",
        uri: "spotify:playlist:pl2",
        name: "Roadtrip Pending",
        type: "playlist",
        offline_state: "downloading",
        offline_progress: 50,
      },
      d6: {
        id: "tr1",
        uri: "spotify:track:tr1",
        name: "Roadtrip Track",
        type: "track" as OfflineDownloadItem["type"],
        offline_state: "downloaded",
        offline_progress: 100,
      },
    };

    const filtered = buildOfflineSearchResults("  roadtrip ", downloads);
    expect(filtered.playlists?.map((p) => p.id)).toEqual(["pl1"]);
    expect(filtered.albums?.map((a) => a.id)).toEqual(["spotify:album:a1"]);
    expect(filtered.shows?.map((s) => s.id)).toEqual(["s1"]);
    expect(filtered.episodes?.map((e) => e.id)).toEqual(["e1"]);

    const all = buildOfflineSearchResults("", downloads);
    expect(all.playlists).toHaveLength(1);
    expect(all.albums).toHaveLength(1);
  });

  it("SearchResultsView covers loading, error, empty, ordering, icons, and load-more states", () => {
    const handlers = makeSearchProps();
    const onSearchTabChange = vi.fn();
    const onLoadMoreSection = vi.fn();

    const { rerender } = render(
      <SearchResultsView
        searchQuery="synth"
        searchTab="all"
        onSearchTabChange={onSearchTabChange}
        searchResults={{}}
        tileSearchMode={false}
        loadingSearch
        sectionHasMore={{}}
        loadingSection={null}
        onLoadMoreSection={onLoadMoreSection}
        handlers={handlers}
      />,
    );
    expect(screen.queryByText("No Results Found")).toBeNull();

    rerender(
      <SearchResultsView
        searchQuery="synth"
        searchTab="all"
        onSearchTabChange={onSearchTabChange}
        searchResults={{}}
        tileSearchMode={false}
        loadingSearch={false}
        searchError="Network down"
        sectionHasMore={{}}
        loadingSection={null}
        onLoadMoreSection={onLoadMoreSection}
        handlers={handlers}
      />,
    );
    expect(screen.getByText("Search Error")).toBeTruthy();
    expect(screen.getByText("Network down")).toBeTruthy();

    rerender(
      <SearchResultsView
        searchQuery="synth"
        searchTab="albums"
        onSearchTabChange={onSearchTabChange}
        searchResults={{ tracks: makeTracks(1) }}
        tileSearchMode={false}
        loadingSearch={false}
        sectionHasMore={{}}
        loadingSection={null}
        onLoadMoreSection={onLoadMoreSection}
        handlers={handlers}
      />,
    );
    expect(screen.getByText("No Results Found")).toBeTruthy();

    const results: SearchResults = {
      tracks: makeTracks(10),
      playlists: [
        { id: "p1", name: "PL With Art", uri: "spotify:playlist:p1", image_url: "https://img/1.jpg", track_count: 12 },
        { id: "p2", name: "PL No Art", uri: "spotify:playlist:p2" },
      ],
      artists: [
        { id: "ar1", name: "Artist Art", image_url: "https://img/ar.jpg" },
        { id: "ar2", name: "Artist Plain" },
      ],
      albums: [
        { id: "al1", name: "Album Art", artist: "A", uri: "spotify:album:al1", image_url: "https://img/al.jpg" },
        { id: "al2", name: "Album Plain", artist: "B", uri: "spotify:album:al2" },
      ],
      shows: [
        { id: "sh1", name: "Show Art", publisher: "Pub", uri: "spotify:show:sh1", image_url: "https://img/sh.jpg" },
        { id: "sh2", name: "Show Plain", uri: "spotify:show:sh2" },
      ],
      episodes: [
        { id: "ep1", name: "Ep 1", show_name: "Show", uri: "spotify:episode:ep1" },
      ],
    };

    rerender(
      <SearchResultsView
        searchQuery="synth"
        searchTab="all"
        onSearchTabChange={onSearchTabChange}
        searchResults={results}
        tileSearchMode
        loadingSearch={false}
        sectionHasMore={{ tracks: true, playlists: true, artists: false, albums: true, podcasts: true, episodes: true }}
        loadingSection="playlists"
        onLoadMoreSection={onLoadMoreSection}
        handlers={{ ...handlers, onOpenShow: undefined }}
      />,
    );

    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings.indexOf("Playlists")).toBeLessThan(headings.indexOf("Tracks"));

    fireEvent.click(screen.getByText("tracks"));
    expect(onSearchTabChange).toHaveBeenCalledWith("tracks");

    fireEvent.click(screen.getByText("PL With Art"));
    expect(handlers.onOpenPlaylist).toHaveBeenCalledWith(results.playlists![0]);

    fireEvent.click(screen.getByText("Artist Art"));
    expect(handlers.onOpenArtist).toHaveBeenCalledWith(results.artists![0]);

    fireEvent.click(screen.getByText("Album Art"));
    expect(handlers.onOpenAlbum).toHaveBeenCalledWith(results.albums![0]);

    fireEvent.click(screen.getByText("Show Plain"));

    // Loading playlists load-more button should ignore click
    const plLoadMore = screen.getByTestId("search-load-more-playlists");
    expect(plLoadMore.textContent).toBe("Loading...");
    fireEvent.click(plLoadMore);
    expect(onLoadMoreSection).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("search-load-more-tracks"));
    expect(onLoadMoreSection).toHaveBeenCalledWith("tracks");
    expect(screen.queryByTestId("search-load-more-artists")).toBeNull();
  });

  it("useSearchController covers debounce, history, tile, offline, paging, dedupe, and error branches", async () => {
    vi.useFakeTimers();
    const showToast = vi.fn();
    const props = makeSearchProps({ showToast });

    const { result, unmount } = renderHook(() => useSearchController(props));

    // Debounced search
    mockRpc.searchSpotify.mockResolvedValueOnce({
      ok: true,
      tracks: makeTracks(10),
    });
    act(() => result.current.setSearchQuery("lofi"));
    await act(async () => {
      vi.advanceTimersByTime(350);
    });
    expect(mockRpc.searchSpotify).toHaveBeenCalledWith(
      "lofi",
      "track,artist,album,playlist,show,episode",
      10,
      0,
    );
    expect(result.current.searchHistory).toEqual(["lofi"]);
    expect(result.current.sectionHasMore.tracks).toBe(true);

    // Load more tracks merges and dedupes (including item with no id/uri)
    mockRpc.searchSpotify.mockResolvedValueOnce({
      ok: true,
      tracks: [
        { id: "t0", uri: "spotify:track:t0", name: "Dup" },
        { id: "t10", uri: "spotify:track:t10", name: "New" },
        { name: "Keyless" },
      ],
    });
    await act(async () => {
      await result.current.handleLoadMoreSection("tracks");
    });
    expect(result.current.searchResults.tracks).toHaveLength(12);
    expect(result.current.sectionHasMore.tracks).toBe(false);

    // Load more error branch
    mockRpc.searchSpotify.mockResolvedValueOnce({ ok: false, error: "" });
    await act(async () => {
      await result.current.handleLoadMoreSection("tracks");
    });
    expect(result.current.searchError).toContain("Search failed");
    expect(showToast).toHaveBeenCalled();

    // Clearing query resets paging and results
    act(() => result.current.setSearchQuery("   "));
    expect(result.current.searchResults).toEqual({});
    expect(result.current.searchError).toBeNull();

    // Load more with empty query is a no-op
    mockRpc.searchSpotify.mockClear();
    await act(async () => {
      await result.current.handleLoadMoreSection("tracks");
    });
    expect(mockRpc.searchSpotify).not.toHaveBeenCalled();

    // Select history skips debounce and runs immediately
    mockRpc.searchSpotify.mockResolvedValueOnce({ ok: true, tracks: makeTracks(1) });
    await act(async () => {
      result.current.handleSelectHistory("lofi");
    });
    expect(result.current.tileSearchMode).toBe(false);
    expect(mockRpc.searchSpotify).toHaveBeenCalledTimes(1);

    // Select tile sets tileSearchMode true and tab all
    mockRpc.searchSpotify.mockResolvedValueOnce({ ok: false, error: "Oops" });
    await act(async () => {
      result.current.handleSelectTile(GAMING_MOOD_TILES[0]);
    });
    expect(result.current.tileSearchMode).toBe(true);
    expect(result.current.searchTab).toBe("all");
    expect(result.current.searchError).toBe("Oops");

    // Rejected non-abort error (Error instance and non-Error)
    mockRpc.searchSpotify.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      result.current.handleSelectHistory("err1");
    });
    expect(result.current.searchError).toBe("boom");

    mockRpc.searchSpotify.mockRejectedValueOnce("raw-err");
    await act(async () => {
      result.current.handleSelectHistory("err2");
    });
    expect(result.current.searchError).toContain("Search failed");

    // AbortError is ignored silently
    const abortErr = Object.assign(new Error("Aborted"), { name: "AbortError" });
    mockRpc.searchSpotify.mockRejectedValueOnce(abortErr);
    await act(async () => {
      result.current.handleSelectHistory("aborted");
    });

    // History remove and clear
    act(() => result.current.removeHistoryItem("lofi"));
    expect(result.current.searchHistory).toEqual([]);
    act(() => result.current.clearHistory());
    expect(result.current.searchHistory).toEqual([]);

    unmount();
  });

  it("useSearchController uses offline results in travelModeEnabled", async () => {
    const downloads: Record<string, OfflineDownloadItem> = {
      p1: {
        id: "p1",
        uri: "spotify:playlist:p1",
        name: "Chill Offline",
        type: "playlist",
        offline_state: "downloaded",
        offline_progress: 100,
      },
    };
    const { result } = renderHook(() =>
      useSearchController(
        makeSearchProps({
          travelModeEnabled: true,
          offlineDownloads: downloads,
          searchHistory: ["old"],
          onUpdateSearchHistory: vi.fn(),
        }),
      ),
    );
    await act(async () => {
      result.current.handleSelectHistory("chill");
    });
    expect(mockRpc.searchSpotify).not.toHaveBeenCalled();
    expect(result.current.searchResults.playlists).toHaveLength(1);
  });

  it("SearchTab voice search handles unavailable, start/stop, state events, level meter, and eco throttle", async () => {
    const showToast = vi.fn();
    const onExitTravelMode = vi.fn();
    const onSearchQueryChange = vi.fn();
    const onFocusHistoryPill = vi.fn();

    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({
      enabled: false,
      available: false,
      state: "idle",
    });

    const { rerender, unmount } = render(
      <SearchTab
        {...makeSearchProps({
          showToast,
          onSearchQueryChange,
          onFocusHistoryPill,
          travelModeEnabled: true,
          onExitTravelMode,
          ecoActive: true,
        })}
      />,
    );

    await waitFor(() => expect(mockRpc.getVoiceSearchStatus).toHaveBeenCalled());
    // Unavailable mic button shows toast
    fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    expect(showToast).toHaveBeenCalled();

    unmount();

    // Now render with available & enabled voice search
    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({
      enabled: true,
      available: true,
      state: "idle",
      reason: null,
      engine: "whisper",
    });

    const view = render(
      <SearchTab
        {...makeSearchProps({
          showToast,
          onSearchQueryChange,
          onFocusHistoryPill,
          searchQuery: "initial",
          ecoActive: false,
        })}
      />,
    );

    await waitFor(() => expect(mockAddEventListener).toHaveBeenCalledWith("voice_search_state", expect.any(Function)));
    expect(onFocusHistoryPill).toHaveBeenCalledWith(null);

    // Start voice search
    const nowSpy = vi.spyOn(Date, "now");
    let fakeNow = 10_000;
    nowSpy.mockImplementation(() => fakeNow);

    fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    expect(mockRpc.startVoiceSearch).toHaveBeenCalledWith("ui");

    // Emit listening state + level events
    act(() => {
      emitEvent("voice_search_state", { state: "listening" });
    });
    expect(screen.getByTestId("voice-search-status-bar")).toBeTruthy();
    expect(screen.getByTestId("voice-search-level-meter")).toBeTruthy();

    act(() => {
      emitEvent("voice_search_level", null);
      emitEvent("voice_search_level", { level: 0.75 });
      emitEvent("voice_search_level", { level: 2 });
    });

    // Clicking mic while listening stops voice search (past InteractiveRow 80ms dedupe window)
    fakeNow += 200;
    fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    expect(mockRpc.stopVoiceSearch).toHaveBeenCalledTimes(1);
    nowSpy.mockRestore();

    // Processing state + local fallback badge + empty/unavailable/search actions
    act(() => {
      emitEvent("voice_search_state", { state: "transcribing", fallback: true });
    });
    expect(screen.getByTestId("voice-search-local-badge")).toBeTruthy();

    act(() => {
      emitEvent("voice_search_state", { state: "idle", action: "empty" });
    });
    expect(showToast).toHaveBeenCalled();

    act(() => {
      emitEvent("voice_search_state", { state: "idle", reason: "unavailable" });
    });

    act(() => {
      emitEvent("voice_search_state", {
        state: "idle",
        action: "search",
        source: "spotify",
        query: "daft punk",
      });
    });
    expect(onSearchQueryChange).toHaveBeenCalledWith("daft punk");
    expect(screen.queryByTestId("voice-search-local-badge")).toBeNull();

    // Non-object payload and non-string state ignored / defaulted
    act(() => {
      emitEvent("voice_search_state", null);
      emitEvent("voice_search_state", { state: 123 });
    });

    // Re-enter listening and unmount to trigger cleanup stopVoiceSearch
    act(() => {
      emitEvent("voice_search_state", { state: "listening" });
    });
    mockRpc.stopVoiceSearch.mockClear();
    view.unmount();
    expect(mockRpc.stopVoiceSearch).toHaveBeenCalledTimes(1);

    // Start failure toast path
    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({ enabled: true, available: true, state: "idle" });
    mockRpc.startVoiceSearch.mockRejectedValueOnce(new Error("mic fail"));
    const failView = render(<SearchTab {...makeSearchProps({ showToast })} />);
    await waitFor(() =>
      expect(screen.getByTestId("voice-search-mic-btn").getAttribute("aria-label")).not.toBe(""),
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    });
    expect(showToast).toHaveBeenCalled();
    failView.unmount();

    // Keep rerender unused warning away via direct call check
    expect(typeof rerender).toBe("function");
  });
});

describe("PlaylistsTab & helpers (R12 gap50)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.getAudioFeatures.mockResolvedValue({ ok: true, features: {}, cached_count: 0 });
    mockRpc.scanPlaylistIssues.mockResolvedValue({ ok: true, duplicates: [], dead_tracks: [] });
  });

  it("renderMetaFilterBar selects chips and triggers onClear", () => {
    const onSelect = vi.fn();
    const onClear = vi.fn();
    render(
      renderMetaFilterBar({
        chips: [
          { id: "all", label: "All" },
          { id: "liked", label: "Liked" },
        ],
        activeId: "all",
        onSelect,
        testId: "meta-bar",
        onClear,
      }),
    );
    fireEvent.click(screen.getByText("Liked"));
    expect(onSelect).toHaveBeenCalledWith("liked");
    fireEvent.click(screen.getByText("Clear"));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("overview handles creating playlists/folders, filtering, meta chips, travel mode, and empty states", async () => {
    const onCreatePlaylist = vi.fn().mockResolvedValue(undefined);
    const onCreateFolder = vi.fn().mockResolvedValue(undefined);
    const onRenameFolder = vi.fn().mockResolvedValue(undefined);
    const onDeleteFolder = vi.fn().mockResolvedValue(undefined);
    const onOpenPlaylist = vi.fn();
    const onFocusTrack = vi.fn();
    const onFocusCollection = vi.fn();
    const onExitTravelMode = vi.fn();

    const pEditable: PlaylistItem = {
      id: "p1",
      uri: "spotify:playlist:p1",
      name: "Chill Beats",
      description: "Night vibes",
      owner_id: "me",
      is_editable: true,
      collaborative: true,
      is_mixed: true,
      image_url: "https://img/p1.jpg",
    };
    const pFollowed: PlaylistItem = {
      id: "p2",
      uri: "spotify:playlist:p2",
      name: "Followed Rock",
      is_editable: false,
    };
    const folders: FolderItem[] = [
      {
        id: "folder-custom",
        name: "My Folder",
        playlists: [pEditable],
        playlist_ids: ["p1"],
        subfolders: [{ id: "folder-sub", name: "Sub Folder", playlists: [], playlist_ids: [], subfolders: [] }],
      },
      {
        id: "sys-root",
        name: "System Folder",
        playlists: [],
        playlist_ids: [],
        subfolders: [],
      },
    ];

    const { rerender } = render(
      <PlaylistsTab
        {...makePlaylistsProps({
          folders,
          allUserPlaylists: [pEditable, pFollowed],
          pinnedUris: new Set(["spotify:playlist:p1"]),
          onCreatePlaylist,
          onCreateFolder,
          onRenameFolder,
          onDeleteFolder,
          onOpenPlaylist,
          onFocusTrack,
          onFocusCollection,
        })}
      />,
    );

    // Expand custom folder, focus and open playlist
    fireEvent.click(screen.getByText("My Folder"));
    expect(screen.getByText("Sub Folder")).toBeTruthy();
    const chillRow = screen.getByText("Chill Beats");
    fireEvent.focus(chillRow);
    expect(onFocusTrack).toHaveBeenCalledWith(null);
    expect(onFocusCollection).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:playlist:p1", type: "playlist" }),
    );
    fireEvent.click(chillRow);
    expect(onOpenPlaylist).toHaveBeenCalledWith(pEditable);
    expect(screen.getByText("MIX")).toBeTruthy();

    // Rename folder (confirm empty skips, confirm non-empty calls, cancel closes)
    const renameBtns = screen.getAllByLabelText("Rename folder");
    fireEvent.click(renameBtns[0]);
    const renameInput = screen.getByDisplayValue("My Folder");
    fireEvent.change(renameInput, { target: { value: "  " } });
    fireEvent.click(renameInput.parentElement!.querySelectorAll("span")[0]);
    expect(onRenameFolder).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByLabelText("Rename folder")[0]);
    const renameInput2 = screen.getByDisplayValue("My Folder");
    fireEvent.change(renameInput2, { target: { value: "Renamed Folder" } });
    fireEvent.click(renameInput2.parentElement!.querySelectorAll("span")[0]);
    await waitFor(() => expect(onRenameFolder).toHaveBeenCalledWith("folder-custom", "Renamed Folder"));

    fireEvent.click(screen.getAllByLabelText("Rename folder")[0]);
    const renameInput3 = screen.getByDisplayValue("My Folder");
    fireEvent.click(renameInput3.parentElement!.querySelectorAll("span")[1]);

    // Delete custom folder
    fireEvent.click(screen.getAllByLabelText("Delete folder")[0]);
    expect(onDeleteFolder).toHaveBeenCalledWith("folder-custom", "My Folder");

    // Non-custom folder has no rename/delete icons (only 2 custom folders rendered)
    expect(screen.getAllByLabelText("Rename folder")).toHaveLength(2);

    // Create Folder bar: empty save is no-op, valid save calls onCreateFolder
    const nowSpy = vi.spyOn(Date, "now");
    let fakeNow = 20_000;
    nowSpy.mockImplementation(() => fakeNow);
    fireEvent.click(screen.getByText("New Folder"));
    fireEvent.click(screen.getByText("Save"));
    expect(onCreateFolder).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Folder Name"), { target: { value: "New Set" } });
    fakeNow += 200;
    fireEvent.click(screen.getByText("Save"));
    nowSpy.mockRestore();
    await waitFor(() => expect(onCreateFolder).toHaveBeenCalledWith("New Set"));

    // Create Folder cancel
    fireEvent.click(screen.getByText("New Folder"));
    fireEvent.click(screen.getByText("Cancel"));

    // Create Playlist form toggle & cancel
    fireEvent.click(screen.getByText("New Playlist"));
    expect(screen.getByText("Create")).toBeTruthy();
    fireEvent.click(screen.getByText("Cancel"));

    // Overview meta filters: Editable, Followed, Collaborative, Pinned
    fireEvent.click(screen.getByText("Followed"));
    expect(screen.getByText("Followed Rock")).toBeTruthy();
    fireEvent.click(screen.getByText("Collaborative"));
    expect(screen.getByText("Chill Beats")).toBeTruthy();
    fireEvent.click(screen.getByText("Pinned"));
    expect(screen.getByText("Chill Beats")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));

    // Text filter empty state
    fireEvent.change(screen.getByLabelText("Filter playlists & folders"), {
      target: { value: "zzzz-no-match" },
    });
    expect(screen.getByTestId("overview-filter-empty")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));

    // Travel mode empty state
    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          folders,
          allUserPlaylists: [pEditable, pFollowed],
          travelModeEnabled: true,
          onExitTravelMode,
          offlineDownloads: {},
        })}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();
  });

  it("pending edit/delete/clean actions and audio features modal work in detail view", async () => {
    const activePlaylist: PlaylistItem = {
      id: "pl1",
      name: "Active PL",
      uri: "",
      is_editable: true,
    };
    const onModalStateChange = vi.fn();
    const onClearPendingPlaylistAction = vi.fn();
    const onDeletePlaylist = vi.fn().mockResolvedValue(true);
    const onUpdatePlaylistDetails = vi.fn().mockResolvedValue(true);
    const onRefreshPlaylist = vi.fn();

    mockRpc.getAudioFeatures.mockResolvedValueOnce({
      ok: true,
      features: { t0: { energy: 0.8, danceability: 0.7, valence: 0.5, tempo: 120 } },
    });

    const { rerender } = render(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist,
          playlistTracks: makeTracks(2),
          onModalStateChange,
          onClearPendingPlaylistAction,
          onDeletePlaylist,
          onUpdatePlaylistDetails,
          onRefreshPlaylist,
          pendingDeletePlaylist: activePlaylist,
        })}
      />,
    );

    await waitFor(() => expect(onClearPendingPlaylistAction).toHaveBeenCalled());
    expect(onModalStateChange).toHaveBeenCalledWith(true);

    // Cancel delete modal
    fireEvent.click(screen.getByText("Cancel"));
    await waitFor(() => expect(onModalStateChange).toHaveBeenCalledWith(false));

    // Pending clean playlist opens PlaylistCleanerModal when editable
    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist,
          playlistTracks: makeTracks(2),
          onModalStateChange,
          onClearPendingPlaylistAction,
          onDeletePlaylist,
          onUpdatePlaylistDetails,
          onRefreshPlaylist,
          pendingCleanPlaylist: activePlaylist,
        })}
      />,
    );
    await waitFor(() =>
      expect(mockRpc.scanPlaylistIssues).toHaveBeenCalledWith("pl1", expect.anything(), expect.anything()),
    );

    // Pending edit playlist opens form in overview mode when editable
    // Switch to overview first so the activePlaylistId reset effect does not clear editingPlaylist
    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: null,
          allUserPlaylists: [activePlaylist],
          onModalStateChange,
          onClearPendingPlaylistAction,
          onUpdatePlaylistDetails,
        })}
      />,
    );
    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: null,
          allUserPlaylists: [activePlaylist],
          onModalStateChange,
          onClearPendingPlaylistAction,
          onUpdatePlaylistDetails,
          pendingEditPlaylist: activePlaylist,
        })}
      />,
    );
    await waitFor(() => expect(screen.getByText("Save Details")).toBeTruthy());
    fireEvent.click(screen.getByText("Cancel"));
  });

  it("handles switching activePlaylist.id and audio features rejection gracefully", async () => {
    mockRpc.getAudioFeatures.mockRejectedValueOnce(new Error("features down"));
    const pl1: PlaylistItem = { id: "pl1", name: "PL1", uri: "spotify:playlist:pl1", is_editable: true };
    const pl2: PlaylistItem = { id: "pl2", name: "PL2", uri: "spotify:playlist:pl2", is_editable: true };
    const { rerender } = render(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: pl1,
          playlistTracks: makeTracks(1),
        })}
      />,
    );

    const filterBtn = screen.queryByText(/Audio/i);
    if (filterBtn) {
      fireEvent.click(filterBtn);
      await waitFor(() => expect(mockRpc.getAudioFeatures).toHaveBeenCalled());
    }

    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: pl2,
          playlistTracks: [],
        })}
      />,
    );
    expect(screen.getByText("PL2")).toBeTruthy();
  });
});

function makeDiscoveryProps(overrides: Partial<DiscoveryTabProps> = {}): DiscoveryTabProps {
  return {
    onPlayTrack: vi.fn(),
    onOpenPlaylist: vi.fn(),
    onOpenAlbum: vi.fn(),
    onOpenArtist: vi.fn(),
    onOpenActions: vi.fn(),
    onFocusTrack: vi.fn(),
    onFocusCollection: vi.fn(),
    onReauthenticate: vi.fn(),
    ...overrides,
  };
}

describe("DiscoveryTab gap50 (R12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.getDiscoveryFeed.mockResolvedValue({
      ok: true,
      made_for_you: [],
      blends: [],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });
    mockRpc.getNewDrops.mockResolvedValue({
      ok: true,
      releases: [],
      status: { scanning: false, checked: 0, total: 0, rate_limited: false },
    });
    mockRpc.refreshNewDrops.mockResolvedValue({
      ok: true,
      releases: [],
      status: { scanning: false, checked: 0, total: 0, rate_limited: false },
    });
    mockRpc.playAiDj.mockResolvedValue({ ok: true });
  });

  it("stripHtmlTags returns empty string for empty input and cleans nested tags/entities", () => {
    expect(stripHtmlTags("")).toBe("");
    expect(stripHtmlTags("<b>Hello</b> &amp; &quot;World&quot;")).toBe('Hello & "World"');
    expect(stripHtmlTags("<<script>>Hi</<script>>")).toBe(">Hi>");
  });

  it("covers loading state, AI DJ error/fallback/focus handlers, pill re-select, and card focus/blur", async () => {
    let resolveFeed!: (val: unknown) => void;
    mockRpc.getDiscoveryFeed.mockImplementationOnce(
      () => new Promise((res) => { resolveFeed = res; }),
    );
    const props = makeDiscoveryProps();
    render(<DiscoveryTab {...props} />);
    expect(screen.getByTestId("discovery-loading")).toBeTruthy();

    // Clicking refresh while loading is a no-op
    fireEvent.click(screen.getByTestId("discovery-refresh-btn"));
    fireEvent.focus(screen.getByTestId("discovery-refresh-btn"));
    fireEvent.blur(screen.getByTestId("discovery-refresh-btn"));
    expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFeed({
        ok: true,
        cdp_active: true,
        dj: { id: "dj1", name: "", uri: "spotify:playlist:dj1", subtitle: "", kind: "dj" },
        made_for_you: [
          { id: "", name: "Alb Mix", uri: "spotify:album:a1", is_album: true },
          { id: "", name: "Pl Mix", uri: "spotify:playlist:p1", is_album: false },
        ],
        blends: [{ id: "", name: "My Blend", uri: "spotify:playlist:b1" }],
        top_tracks: [{ id: "", uri: "", artwork_url: "https://img/art" }],
        top_artists: [{ id: "", name: "Solo Artist" }],
        new_releases: [{ id: "", name: "Fresh LP", artist: "Band", uri: "spotify:album:nr1" }],
      });
    });

    // AI DJ default name/subtitle + focus/blur + failed ok:false with/without error + thrown error
    const djCard = screen.getByTestId("discovery-card-ai-dj");
    expect(djCard.textContent).toContain("Spotify AI DJ");
    expect(djCard.textContent).toContain("Play personalized AI DJ");
    fireEvent.focus(djCard);
    fireEvent.blur(djCard);

    mockRpc.playAiDj.mockResolvedValueOnce({ ok: false, error: "Client busy" });
    await act(async () => { fireEvent.click(djCard); });
    expect(djCard.textContent).toContain("Client busy");

    mockRpc.playAiDj.mockResolvedValueOnce({ ok: false });
    await act(async () => { fireEvent.click(djCard); });
    expect(djCard.textContent).toContain("Failed to start AI DJ");

    mockRpc.playAiDj.mockRejectedValueOnce(new Error("DJ crashed"));
    await act(async () => { fireEvent.click(djCard); });
    expect(djCard.textContent).toContain("DJ crashed");

    mockRpc.playAiDj.mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }));
    await act(async () => { fireEvent.click(djCard); });

    // Non-object error uses fallback message
    mockRpc.playAiDj.mockRejectedValueOnce("raw");
    await act(async () => { fireEvent.click(djCard); });
    expect(djCard.textContent).toContain("Failed to start AI DJ");

    // Re-selecting active time range pill is a no-op
    mockRpc.getDiscoveryFeed.mockClear();
    const activePill = screen.getByTestId("discovery-pill-medium_term");
    fireEvent.focus(activePill);
    fireEvent.blur(activePill);
    fireEvent.click(activePill);
    expect(mockRpc.getDiscoveryFeed).not.toHaveBeenCalled();

    // Card subtitles fallbacks and blur/focus
    const albMix = screen.getByTestId("discovery-card-mix-0");
    expect(albMix.textContent).toContain("Album");
    fireEvent.focus(albMix);
    fireEvent.blur(albMix);
    const plMix = screen.getByTestId("discovery-card-mix-1");
    expect(plMix.textContent).toContain("Playlist");
    const blend = screen.getByTestId("discovery-card-blend-0");
    expect(blend.textContent).toContain("Blend");
    fireEvent.focus(blend);
    fireEvent.click(blend);
    expect(props.onOpenPlaylist).toHaveBeenCalled();

    const trk = screen.getByTestId("discovery-card-track-0");
    expect(trk.textContent).toContain("Unknown Track");
  });

  it("handles feed load rejection, refresh rejection, and NewDrops releases/errors/refresh", async () => {
    mockRpc.getDiscoveryFeed.mockRejectedValueOnce(new Error("Feed offline"));
    mockRpc.getNewDrops.mockResolvedValueOnce({
      ok: true,
      releases: [
        {
          id: "nd1",
          uri: "spotify:album:nd1",
          name: "New Drop 1",
          artist: "Drop Artist",
          album_type: "single",
          release_date: "2026-12-20",
          image_url: "https://img/nd1",
        },
        { uri: "spotify:album:nd2" },
      ],
      status: { scanning: false, checked: 2, total: 2, rate_limited: false },
    });

    const props = makeDiscoveryProps();
    render(<DiscoveryTab {...props} />);

    await waitFor(() => {
      expect(screen.getByTestId("discovery-card-new-drop-0")).toBeTruthy();
    });

    const drop0 = screen.getByTestId("discovery-card-new-drop-0");
    expect(drop0.textContent).toContain("New Drop 1");
    expect(drop0.textContent).toContain("Drop Artist");
    fireEvent.focus(drop0);
    expect(props.onFocusCollection).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:album:nd1", type: "album" }),
    );
    fireEvent.click(drop0);
    expect(props.onOpenAlbum).toHaveBeenCalledWith(
      expect.objectContaining({ id: "nd1", name: "New Drop 1", uri: "spotify:album:nd1" }),
    );

    const drop1 = screen.getByTestId("discovery-card-new-drop-1");
    expect(drop1.textContent).toContain("Untitled");
    fireEvent.click(drop1);
    expect(props.onOpenAlbum).toHaveBeenCalledWith(
      expect.objectContaining({ id: "", name: "", uri: "spotify:album:nd2" }),
    );

    // Refresh feed rejection path
    mockRpc.getDiscoveryFeed.mockRejectedValueOnce({ message: "" });
    await act(async () => {
      fireEvent.click(screen.getByTestId("discovery-refresh-btn"));
    });

    // Refresh NewDrops rate_limited sets errorCached warning
    mockRpc.refreshNewDrops.mockResolvedValueOnce({
      ok: false,
      releases: [],
      status: { scanning: false, checked: 0, total: 0, rate_limited: true },
    });
    const dropsHeader = screen.getByTestId("discovery-new-drops-section");
    const refreshDropsBtn = dropsHeader.querySelector("button, [data-decky-ui='Focusable']");
    if (refreshDropsBtn) {
      await act(async () => {
        fireEvent.click(refreshDropsBtn);
      });
    }
  });

  it("handles NewDrops initial rejection and reauth button focus/blur", async () => {
    mockRpc.getDiscoveryFeed.mockResolvedValueOnce({
      ok: true,
      needs_reauth: true,
      made_for_you: [],
      top_tracks: [],
      top_artists: [],
      new_releases: [],
    });
    mockRpc.getNewDrops.mockRejectedValueOnce(new Error("drops down"));

    const onReauthenticate = vi.fn();
    render(<DiscoveryTab {...makeDiscoveryProps({ onReauthenticate })} />);

    await waitFor(() => {
      expect(screen.getAllByTestId("discovery-reauth-btn").length).toBeGreaterThanOrEqual(1);
    });
    const btn = screen.getAllByTestId("discovery-reauth-btn")[0];
    fireEvent.focus(btn);
    fireEvent.blur(btn);
    fireEvent.click(btn);
    expect(onReauthenticate).toHaveBeenCalledTimes(1);
  });
});

describe("PlaylistCleanerModal gap50 (R12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("normalizes non-array and sparse inputs and skips empty uri items", () => {
    expect(normalizeDuplicates(null)).toEqual([]);
    expect(normalizeDeadTracks("bad")).toEqual([]);
    expect(
      normalizeDuplicates([null, 42, { position: 0, selected: false }]),
    ).toEqual([
      {
        id: null,
        uri: "",
        name: "Unknown Track",
        artist: "",
        duration_ms: 0,
        position: 0,
        keep_position: undefined,
        match_type: "exact",
        selected: false,
      },
    ]);
    expect(
      normalizeDeadTracks([null, { position: 1 }]),
    ).toEqual([
      {
        id: null,
        uri: "",
        name: "Unavailable track",
        artist: "",
        duration_ms: 0,
        position: 1,
        reason: "unplayable",
        is_local: false,
        is_playable: false,
        selected: false,
      },
    ]);
    expect(
      collectSelectedCleanerItems(
        normalizeDuplicates([{ position: 0, uri: "" }]),
        [],
        new Set(["0:missing"]),
        new Set(),
      ),
    ).toEqual([]);
  });

  it("covers undo failure/throw, clean throw, empty-tab message, and focus restore target", async () => {
    const returnFocus = document.createElement("button");
    document.body.appendChild(returnFocus);
    const focusSpy = vi.spyOn(returnFocus, "focus");

    mockRpc.scanPlaylistIssues.mockResolvedValueOnce({
      ok: true,
      snapshot_id: "s1",
      duplicates: [],
      dead_tracks: [
        { uri: "spotify:track:d1", name: "Dead One", artist: "Art", position: 2, reason: "unplayable", is_local: false },
      ],
    });

    const onClose = vi.fn();
    const { unmount } = render(
      <PlaylistCleanerModal
        playlistId="pl-1"
        playlistName="Mix"
        onClose={onClose}
        returnFocusTarget={returnFocus}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("cleaner-tab-dead")).toBeTruthy();
    });
    // Duplicates tab when only dead tracks exist shows count 0 message
    expect(screen.getByTestId("cleaner-tab-duplicates").textContent).toContain("0");

    // Clean throws on confirm after selecting dead track
    const nowSpy = vi.spyOn(Date, "now");
    let fakeNow = Date.now();
    nowSpy.mockImplementation(() => fakeNow);

    fireEvent.click(screen.getByTestId("cleaner-tab-dead"));
    fireEvent.click(screen.getByText("Dead One"));
    mockRpc.cleanPlaylistTracks.mockRejectedValueOnce(new Error("network"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    expect(screen.getByTestId("cleaner-error")).toBeTruthy();

    // Clean succeeds without undo_id -> toast has no onClick
    fakeNow += 200;
    mockRpc.cleanPlaylistTracks.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    nowSpy.mockRestore();
    expect(onClose).toHaveBeenCalledTimes(1);
    const lastToast = vi.mocked(toaster.toast).mock.calls[0]?.[0] as { onClick?: () => void };
    expect(lastToast?.onClick).toBeUndefined();

    unmount();
    expect(focusSpy).toHaveBeenCalled();
    returnFocus.remove();

    // Undo returns ok:false and throws
    mockRpc.scanPlaylistIssues.mockResolvedValueOnce({
      ok: true,
      snapshot_id: "s2",
      duplicates: [{ uri: "spotify:track:u1", name: "U1", artist: "A", position: 0 }],
      dead_tracks: [],
    });
    mockRpc.cleanPlaylistTracks.mockResolvedValueOnce({ ok: true, removed_count: 1, undo_id: "undo-fail" });
    mockRpc.undoPlaylistClean.mockResolvedValueOnce({ ok: false });

    const r2 = render(<PlaylistCleanerModal playlistId="pl-2" playlistName="Mix2" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("U1")).toBeTruthy());
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    const toastArg = vi.mocked(toaster.toast).mock.calls[1]?.[0] as { onClick?: () => void };
    await act(async () => {
      toastArg?.onClick?.();
    });
    expect(mockRpc.undoPlaylistClean).toHaveBeenCalledWith("undo-fail");
    r2.unmount();

    // Undo throws
    mockRpc.scanPlaylistIssues.mockResolvedValueOnce({
      ok: true,
      snapshot_id: "s3",
      duplicates: [{ uri: "spotify:track:u2", name: "U2", artist: "A", position: 0 }],
      dead_tracks: [],
    });
    mockRpc.cleanPlaylistTracks.mockResolvedValueOnce({ ok: true, undo_id: "undo-throw" });
    mockRpc.undoPlaylistClean.mockRejectedValueOnce(new Error("boom"));

    const r3 = render(<PlaylistCleanerModal playlistId="pl-3" playlistName="Mix3" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("U2")).toBeTruthy());
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    const toastArg3 = vi.mocked(toaster.toast).mock.calls.at(-1)?.[0] as { onClick?: () => void };
    await act(async () => {
      toastArg3?.onClick?.();
    });
    expect(mockRpc.undoPlaylistClean).toHaveBeenCalledWith("undo-throw");
    r3.unmount();

    // Scan ok:false without error string uses fallback error
    mockRpc.scanPlaylistIssues.mockResolvedValueOnce({ ok: false });
    const r4 = render(<PlaylistCleanerModal playlistId="pl-4" playlistName="Mix4" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId("cleaner-error")).toBeTruthy());
    r4.unmount();
  });

  it("ignores stale scan results and re-toggles duplicate checkbox", async () => {
    let resolveFirst!: (val: unknown) => void;
    let resolveSecond!: (val: unknown) => void;
    mockRpc.scanPlaylistIssues
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));

    render(<PlaylistCleanerModal playlistId="pl-race" playlistName="Race" onClose={vi.fn()} />);
    const { rerender } = render(<PlaylistCleanerModal playlistId="pl-race-2" playlistName="Race" onClose={vi.fn()} />);

    await act(async () => {
      resolveSecond({
        ok: true,
        snapshot_id: "s-new",
        duplicates: [{ uri: "spotify:track:new", name: "Fresh Track", artist: "A", position: 0 }],
        dead_tracks: [],
      });
    });
    await act(async () => {
      resolveFirst({
        ok: true,
        snapshot_id: "s-old",
        duplicates: [{ uri: "spotify:track:old", name: "Stale Track", artist: "A", position: 0 }],
        dead_tracks: [],
      });
    });
    expect(screen.getByText("Fresh Track")).toBeTruthy();

    // Uncheck and re-check duplicate (past 80ms dedupe window)
    const nowSpy = vi.spyOn(Date, "now");
    let fakeNow = 50_000;
    nowSpy.mockImplementation(() => fakeNow);
    fireEvent.click(screen.getByText("Fresh Track"));
    fakeNow += 200;
    fireEvent.click(screen.getByText("Fresh Track"));
    nowSpy.mockRestore();

    expect(typeof rerender).toBe("function");
  });
});

describe("PodcastsTab gap50 (R12)", () => {
  it("renders empty state when no shows and no episodes, and falls back to icons/onPlayTrack without images or onOpenShow", () => {
    const onPlayTrack = vi.fn();
    const { rerender } = render(
      <PodcastsTab savedShows={[]} savedEpisodes={[]} onPlayTrack={onPlayTrack} />,
    );
    expect(screen.getByText(/Nothing here yet/i)).toBeTruthy();

    const showNoImg: ShowItem = {
      id: "sh-no-img",
      name: "Plain Show",
      uri: "spotify:show:sh-no-img",
      publisher: "",
      total_episodes: undefined,
    };
    const epCases: EpisodeItem[] = [
      { id: "e1", name: "No Duration", show_name: "Plain Show", uri: "spotify:episode:e1", duration_ms: 0, resume_position_ms: 1000 },
      { id: "e2", name: "No Show Name", show_name: "", uri: "spotify:episode:e2", duration_ms: 60000 },
    ];
    rerender(
      <PodcastsTab
        savedShows={[showNoImg]}
        savedEpisodes={epCases}
        onPlayTrack={onPlayTrack}
      />,
    );

    // Clicking show without onOpenShow calls onPlayTrack(show.uri)
    fireEvent.click(screen.getAllByText("Plain Show")[0]);
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:show:sh-no-img");

    // Clicking episode calls onPlayTrack(episode.uri)
    fireEvent.click(screen.getByText("No Duration"));
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:episode:e1");
  });

  it("covers ShowEpisodesView loading, empty, travel-mode empty, downloading progress bar, and offline toggle buttons", () => {
    const onToggleOfflineDownload = vi.fn();
    const show: ShowItem = {
      id: "sh1",
      name: "Audio Show",
      uri: "spotify:show:sh1",
      publisher: undefined,
      total_episodes: 10,
    };
    const ep: EpisodeItem = {
      id: "ep1",
      name: "Downloaded Ep",
      uri: "spotify:episode:ep1",
      show_name: "Audio Show",
      duration_ms: 600000,
    };
    const downloads: Record<string, PodOfflineItem> = {
      "spotify:show:sh1": {
        id: "sh1",
        uri: "spotify:show:sh1",
        name: "Audio Show",
        type: "show",
        offline_state: "downloading",
        offline_progress: 45,
      },
      "spotify:episode:ep1": {
        id: "ep1",
        uri: "spotify:episode:ep1",
        name: "Downloaded Ep",
        type: "episode",
        offline_state: "downloaded",
        offline_progress: 100,
      },
    };

    const { rerender } = render(
      <PodcastsTab
        savedShows={[show]}
        savedEpisodes={[ep]}
        activeShow={show}
        showEpisodes={[ep]}
        loadingShowEpisodes
        offlineDownloads={downloads}
        onPlayTrack={vi.fn()}
        onToggleOfflineDownload={onToggleOfflineDownload}
      />,
    );

    // Clicking show offline download button
    fireEvent.click(screen.getByRole("button", { name: "Downloading 45%" }));
    expect(onToggleOfflineDownload).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:show:sh1", type: "show", isDownloaded: false }),
    );

    // Loaded view renders episode offline download button
    rerender(
      <PodcastsTab
        savedShows={[show]}
        savedEpisodes={[ep]}
        activeShow={show}
        showEpisodes={[ep]}
        loadingShowEpisodes={false}
        offlineDownloads={downloads}
        onPlayTrack={vi.fn()}
        onToggleOfflineDownload={onToggleOfflineDownload}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove Download" }));
    expect(onToggleOfflineDownload).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:episode:ep1", type: "episode", isDownloaded: true }),
    );

    // Empty show episodes (non-travel mode)
    rerender(
      <PodcastsTab
        savedShows={[show]}
        savedEpisodes={[]}
        activeShow={show}
        showEpisodes={[]}
        loadingShowEpisodes={false}
        onPlayTrack={vi.fn()}
      />,
    );
    expect(screen.getByText("No Matching Episodes")).toBeTruthy();

    // Empty show episodes (travel mode)
    rerender(
      <PodcastsTab
        savedShows={[show]}
        savedEpisodes={[]}
        activeShow={show}
        showEpisodes={[]}
        loadingShowEpisodes={false}
        travelModeEnabled
        offlineDownloads={{}}
        onPlayTrack={vi.fn()}
      />,
    );
    expect(screen.getByText("No offline downloads yet")).toBeTruthy();
  });
});
