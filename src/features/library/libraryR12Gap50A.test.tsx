import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { OfflineDownloadItem, SearchResults, TrackItem } from "../../contracts/types";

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

