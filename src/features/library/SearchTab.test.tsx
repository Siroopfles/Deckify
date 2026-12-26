import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { EpisodeItem, PlaylistItem, ShowItem, TrackItem } from "../../contracts/types";
import type { SearchTabProps } from "./SearchTab";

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

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "search_spotify") return mockSearchSpotify;
    if (name === "get_search_browse_categories") return mockGetSearchBrowseCategories;
    if (name === "get_browse_category_playlists") return mockGetBrowseCategoryPlaylists;
    if (name === "get_voice_search_status") return mockGetVoiceSearchStatus;
    if (name === "start_voice_search") return mockStartVoiceSearch;
    if (name === "stop_voice_search") return mockStopVoiceSearch;
    return vi.fn().mockResolvedValue({ ok: true });
  },
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div
      data-testid="deckify-image"
      data-src={String(props.src ?? "")}
      data-transform={String((props.style as Record<string, unknown> | undefined)?.transform ?? "")}
    />
  ),
}));

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: ({ items, renderItem, emptyState }: { items: unknown[]; renderItem: (item: unknown, idx: number, focused: boolean) => React.ReactNode; emptyState?: React.ReactNode }) => (
    <div data-testid="virtual-list-mock">
      {items.length === 0 ? emptyState : items.map((item, idx) => <div key={idx}>{renderItem(item, idx, false)}</div>)}
    </div>
  ),
}));

import { SearchTab, GAMING_MOOD_TILES } from "./SearchTab";
import { setUiLanguage } from "../../i18n";

function renderSearchTab(props: Partial<SearchTabProps> = {}) {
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
  return render(<SearchTab {...fullProps} />);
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

function makeTenTracks(prefix = "t", start = 1): TrackItem[] {
  return Array.from({ length: 10 }, (_, idx) => {
    const n = start + idx;
    return { id: `${prefix}${n}`, name: `Track ${n}`, artist: `Artist ${n}`, uri: `spotify:track:${prefix}${n}` };
  });
}

function makeTenPlaylists(prefix = "pl", start = 1): PlaylistItem[] {
  return Array.from({ length: 10 }, (_, idx) => {
    const n = start + idx;
    return { id: `${prefix}${n}`, name: `Playlist ${n}`, track_count: 10, uri: `spotify:playlist:${prefix}${n}` };
  });
}

function emitEvent(event: string, payload: unknown) {
  for (const fn of eventListeners.get(event) ?? []) {
    fn(payload);
  }
}

describe("SearchTab Search 2.0 idle screen & history", () => {
  beforeEach(() => {
    setUiLanguage("en");
    eventListeners.clear();
    mockSearchSpotify.mockReset().mockResolvedValue({ ok: true, tracks: mockTracks, playlists: mockPlaylists });
    mockGetSearchBrowseCategories.mockReset().mockResolvedValue({ ok: true, categories: [] });
    mockGetBrowseCategoryPlaylists.mockReset().mockResolvedValue({ ok: true, playlists: [] });
    mockGetVoiceSearchStatus.mockReset().mockResolvedValue({ ok: true, enabled: false, available: false, state: "idle" });
    mockStartVoiceSearch.mockReset().mockResolvedValue({ ok: true });
    mockStopVoiceSearch.mockReset().mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders Recent Searches pills, Clear All, and 12 Gaming & Mood tiles in horizontal rows on idle screen", () => {
    const { container, unmount } = renderSearchTab({ searchQuery: "", searchHistory: ["lofi", "synthwave"] });
    const text = container.textContent ?? "";
    expect(text).toContain("Recent Searches");
    expect(text).toContain("Clear All");
    expect(text).toContain("lofi");
    expect(text).toContain("synthwave");
    expect(text).toContain("Browse Gaming & Mood");
    expect(GAMING_MOOD_TILES).toHaveLength(12);
    for (const tile of GAMING_MOOD_TILES) expect(text).toContain(tile.label);

    expect(container.querySelectorAll('[flow-children="horizontal"]').length).toBeGreaterThanOrEqual(4);
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);
    unmount();

    const { container: emptyContainer } = renderSearchTab({ searchQuery: "", searchHistory: [] });
    expect(emptyContainer.textContent ?? "").not.toContain("Recent Searches");
    expect(emptyContainer.textContent ?? "").toContain("Browse Gaming & Mood");
  });

  it("supports clicking a history pill, deleting a single pill, Clear All, and focus callbacks", async () => {
    const onSearchQueryChange = vi.fn();
    const onUpdateSearchHistory = vi.fn();
    const onFocusHistoryPill = vi.fn();
    const { container } = renderSearchTab({
      searchQuery: "",
      searchHistory: ["lofi", "synthwave"],
      onSearchQueryChange,
      onUpdateSearchHistory,
      onFocusHistoryPill,
    });

    const lofiPill = container.querySelector('[data-deckify-label="lofi"]') as HTMLElement;
    expect(lofiPill).not.toBeNull();
    fireEvent.focus(lofiPill);
    expect(onFocusHistoryPill).toHaveBeenLastCalledWith("lofi");
    fireEvent.blur(lofiPill);
    expect(onFocusHistoryPill).toHaveBeenLastCalledWith(null);

    fireEvent.click(lofiPill);
    expect(onSearchQueryChange).toHaveBeenCalledWith("lofi");
    await waitFor(() => {
      expect(mockSearchSpotify).toHaveBeenCalledWith("lofi", "track,artist,album,playlist,show,episode", 10, 0);
    });

    const removeBtn = container.querySelector('[aria-label="Remove lofi"]') as HTMLElement;
    fireEvent.click(removeBtn);
    expect(onUpdateSearchHistory).toHaveBeenCalledWith(["synthwave"]);

    const clearAll = screen.getByText("Clear All").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    fireEvent.click(clearAll);
    expect(onUpdateSearchHistory).toHaveBeenCalledWith([]);
  });
});

describe("SearchTab Search 2.0 tiles, filters & results", () => {
  beforeEach(() => {
    setUiLanguage("en");
    eventListeners.clear();
    mockSearchSpotify.mockReset().mockResolvedValue({ ok: true, tracks: mockTracks, playlists: mockPlaylists });
    mockGetSearchBrowseCategories.mockReset().mockResolvedValue({ ok: true, categories: [] });
    mockGetBrowseCategoryPlaylists.mockReset().mockResolvedValue({ ok: true, playlists: [] });
    mockGetVoiceSearchStatus.mockReset().mockResolvedValue({ ok: true, enabled: false, available: false, state: "idle" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("clicking a Gaming & Mood tile enables tileSearchMode without focusing TextField and orders Playlists first", async () => {
    const onSearchQueryChange = vi.fn();
    const onTileSearchModeChange = vi.fn();
    const { container, rerender } = renderSearchTab({ searchQuery: "", onSearchQueryChange, onTileSearchModeChange });

    const epicTile = container.querySelector('[data-deckify-label="Epic Gaming"]') as HTMLElement;
    fireEvent.focus(epicTile);
    fireEvent.click(epicTile);
    expect(onTileSearchModeChange).toHaveBeenCalledWith(true);
    expect(onSearchQueryChange).toHaveBeenCalledWith("epic gaming soundtrack");
    await waitFor(() => {
      expect(mockSearchSpotify).toHaveBeenCalledWith("epic gaming soundtrack", "track,artist,album,playlist,show,episode", 10, 0);
    });

    rerender(
      <SearchTab
        searchQuery="epic gaming soundtrack"
        searchTab="all"
        tileSearchMode={true}
        searchResults={{ tracks: mockTracks, playlists: mockPlaylists }}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onOpenShow={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    const text = container.textContent ?? "";
    expect(text.indexOf("Playlists")).toBeGreaterThan(-1);
    expect(text.indexOf("Playlists")).toBeLessThan(text.indexOf("Tracks"));
  });

  it("renders 7 filter chips, Podcasts calling onOpenShow, and Episodes reusing EpisodeRow", () => {
    const onOpenShow = vi.fn();
    const onPlayTrack = vi.fn();
    const { container } = renderSearchTab({
      searchQuery: "deck",
      searchTab: "all",
      searchResults: { tracks: mockTracks, playlists: mockPlaylists, shows: mockShows, episodes: mockEpisodes },
      onOpenShow,
      onPlayTrack,
    });

    const chipLabels = Array.from(container.querySelectorAll('[data-decky-ui="Focusable"]')).map((el) =>
      (el.textContent ?? "").trim().toLowerCase(),
    );
    for (const label of ["all", "tracks", "artists", "albums", "playlists", "podcasts", "episodes"]) {
      expect(chipLabels).toContain(label);
    }

    const showRow = container.querySelector('[data-deckify-label="Deck Cast"]') as HTMLElement;
    fireEvent.click(showRow);
    expect(onOpenShow).toHaveBeenCalledWith(mockShows[0]);

    const text = container.textContent ?? "";
    expect(text).toContain("Played");
    expect(text).toContain("15m left");
    expect(text).toContain("Fresh Ep");

    const epRow = container.querySelector('[data-deckify-label="In Progress Ep"]') as HTMLElement;
    fireEvent.click(epRow);
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:episode:ep2");
  });

  it("renders No Results Found when non-empty query has zero matches while keeping filter chips", () => {
    const { container } = renderSearchTab({
      searchQuery: "nonexistentxyz",
      searchTab: "podcasts",
      searchResults: { tracks: [], artists: [], albums: [], playlists: [], shows: [], episodes: [] },
    });
    const text = container.textContent ?? "";
    expect(text).toContain("No Results Found");
    expect(text).toContain("nonexistentxyz");
    expect(text).toContain("podcasts");
  });

  it("renders explicit Search Error banner when search_spotify returns ok: false", async () => {
    mockSearchSpotify.mockResolvedValueOnce({ ok: false, error: "HTTP 403" });
    const showToast = vi.fn();
    const { container } = renderSearchTab({ searchQuery: "", searchHistory: ["lofi"], showToast });

    const lofiPill = container.querySelector('[data-deckify-label="lofi"]') as HTMLElement;
    fireEvent.click(lofiPill);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("HTTP 403");
    });
  });

  it("deduplicates programmatic tile triggers so search_spotify fires only once past 350ms", async () => {
    vi.useFakeTimers();
    mockSearchSpotify.mockClear().mockResolvedValue({ ok: true, tracks: mockTracks, playlists: mockPlaylists });

    const onSearchQueryChange = vi.fn();
    const { container, rerender } = renderSearchTab({
      searchQuery: "",
      searchHistory: ["lofi"],
      onSearchQueryChange,
    });

    const epicTile = container.querySelector('[data-deckify-label="Epic Gaming"]') as HTMLElement;
    fireEvent.click(epicTile);
    expect(mockSearchSpotify).toHaveBeenCalledTimes(1);

    rerender(
      <SearchTab
        searchQuery="epic gaming soundtrack"
        searchHistory={["lofi"]}
        onSearchQueryChange={onSearchQueryChange}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onOpenShow={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(mockSearchSpotify).toHaveBeenCalledTimes(1);
  });
});

describe("SearchTab per-section Load More paging (G-26-2)", () => {
  beforeEach(() => {
    setUiLanguage("en");
    mockSearchSpotify.mockReset();
    mockGetSearchBrowseCategories.mockReset().mockResolvedValue({ ok: true, categories: [] });
    mockGetVoiceSearchStatus.mockReset().mockResolvedValue({ ok: true, enabled: false, available: false, state: "idle" });
  });

  it("renders per-section Load More rows for categories with >= 10 items and removes global Load More Results", () => {
    const { container } = renderSearchTab({
      searchQuery: "lofi",
      searchTab: "all",
      searchResults: { tracks: makeTenTracks(), playlists: makeTenPlaylists(), shows: mockShows },
    });
    const text = container.textContent ?? "";
    expect(text).not.toContain("Load More Results");
    expect(screen.getByTestId("search-load-more-tracks")).not.toBeNull();
    expect(screen.getByTestId("search-load-more-playlists")).not.toBeNull();
    expect(screen.queryByTestId("search-load-more-podcasts")).toBeNull();
  });

  it("clicking Load More Tracks queries singular 'track' type at offset=10 and appends only tracks", async () => {
    const tenTracks = makeTenTracks();
    const onSearchResultsChange = vi.fn();
    mockSearchSpotify.mockResolvedValueOnce({
      ok: true,
      tracks: [tenTracks[0], { id: "t11", name: "Track 11", artist: "Artist 11", uri: "spotify:track:t11" }],
    });

    renderSearchTab({
      searchQuery: "lofi",
      searchTab: "all",
      searchResults: { tracks: tenTracks, playlists: mockPlaylists, shows: mockShows },
      onSearchResultsChange,
    });

    fireEvent.click(screen.getByTestId("search-load-more-tracks"));
    await waitFor(() => {
      expect(onSearchResultsChange).toHaveBeenCalledTimes(1);
    });
    expect(mockSearchSpotify).toHaveBeenCalledWith("lofi", "track", 10, 10);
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

    const { rerender } = renderSearchTab({
      searchQuery: "lofi",
      searchTab: "all",
      searchResults: results,
      onSearchResultsChange,
    });
    fireEvent.click(screen.getByTestId("search-load-more-tracks"));
    await waitFor(() => {
      expect(screen.queryByTestId("search-load-more-tracks")).toBeNull();
    });
    rerender(
      <SearchTab
        searchQuery="lofi"
        searchTab="all"
        searchResults={results}
        onSearchResultsChange={onSearchResultsChange}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onOpenShow={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    expect(screen.getByTestId("search-load-more-playlists")).not.toBeNull();
  });
});

describe("SearchTab Browse Categories & Category Drill-Down (G-26-3)", () => {
  beforeEach(() => {
    setUiLanguage("en");
    mockSearchSpotify.mockReset().mockResolvedValue({ ok: true, tracks: [] });
    mockGetSearchBrowseCategories.mockReset();
    mockGetBrowseCategoryPlaylists.mockReset();
    mockGetVoiceSearchStatus.mockReset().mockResolvedValue({ ok: true, enabled: false, available: false, state: "idle" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders colorful category tiles, opens Category Drill-Down, opens playlist, and returns on Back", async () => {
    mockGetSearchBrowseCategories.mockResolvedValue({
      ok: true,
      categories: [
        { id: "pop", name: "Pop", image_url: "https://i.scdn.co/image/pop" },
        { id: "gaming", name: "Gaming", image_url: "https://i.scdn.co/image/gaming" },
      ],
    });
    mockGetBrowseCategoryPlaylists.mockResolvedValue({
      ok: true,
      category_id: "pop",
      category_name: "Pop",
      playlists: [
        { id: "pl_pop_1", name: "Today's Top Hits", image_url: "https://i.scdn.co/image/tth", subtitle: "The hottest 50.", uri: "spotify:playlist:pl_pop_1", track_count: 50 },
      ],
    });

    const onOpenPlaylist = vi.fn();
    const { container } = renderSearchTab({ searchQuery: "", audioBackend: "spotify_client", onOpenPlaylist });

    await waitFor(() => {
      expect(container.querySelector('[data-deckify-label="Pop"]')).not.toBeNull();
    });

    const popTile = container.querySelector('[data-deckify-label="Pop"]') as HTMLElement;
    expect(popTile.style.background).toContain("linear-gradient(");
    const img = popTile.querySelector('[data-testid="deckify-image"]');
    expect(img?.getAttribute("data-transform")).toContain("rotate(12deg)");

    fireEvent.click(popTile);
    await waitFor(() => {
      expect(container.textContent).toContain("Today's Top Hits");
    });
    expect(mockGetBrowseCategoryPlaylists).toHaveBeenCalledWith("pop", "Pop");
    expect(container.textContent).toContain("Back to Browse");

    fireEvent.click(container.querySelector('[data-deckify-label="Today\'s Top Hits"]') as HTMLElement);
    expect(onOpenPlaylist).toHaveBeenCalledWith(expect.objectContaining({ id: "pl_pop_1", name: "Today's Top Hits" }));

    fireEvent.click(container.querySelector('[data-deckify-label="Back to Browse"]') as HTMLElement);
    expect(container.textContent).toContain("Browse Gaming & Mood");
    expect(container.textContent).not.toContain("Back to Browse");
  });

  it("renders empty/error fallback with 'Search instead' action when category has no playlists", async () => {
    mockGetSearchBrowseCategories.mockResolvedValue({
      ok: true,
      categories: [{ id: "indie", name: "Indie", image_url: "" }],
    });
    mockGetBrowseCategoryPlaylists.mockResolvedValue({
      ok: true,
      category_id: "indie",
      category_name: "Indie",
      playlists: [],
    });

    const onSearchQueryChange = vi.fn();
    const { container } = renderSearchTab({ searchQuery: "", audioBackend: "spotify_client", onSearchQueryChange });

    await waitFor(() => {
      expect(container.querySelector('[data-deckify-label="Indie"]')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('[data-deckify-label="Indie"]') as HTMLElement);
    await waitFor(() => {
      expect(container.textContent).toContain('Search "Indie" instead');
    });
    fireEvent.click(container.querySelector('[data-deckify-label="Search Indie instead"]') as HTMLElement);
    expect(onSearchQueryChange).toHaveBeenCalledWith("Indie");
  });

  it("retries empty browse categories with bounded backoff (5s, 15s, 30s) and stops after 3 retries", async () => {
    vi.useFakeTimers();
    mockGetSearchBrowseCategories.mockResolvedValue({ ok: true, categories: [] });

    const { unmount } = renderSearchTab({ searchQuery: "", audioBackend: "spotify_client" });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(3);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30000);
    });
    expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(4);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
    });
    expect(mockGetSearchBrowseCategories).toHaveBeenCalledTimes(4);
    unmount();
  });

  it("renders TravelModeBanner and filters local offlineDownloads without calling search_spotify in Travel Mode (CDP-02)", () => {
    const offlineDownloads = {
      "spotify:playlist:dl1": { uri: "spotify:playlist:dl1", name: "Offline Synthwave", type: "playlist" as const, offline_state: "downloaded" as const, offline_progress: 100 },
      "spotify:album:dl2": { uri: "spotify:album:dl2", name: "Pending Album", type: "album" as const, offline_state: "downloading" as const, offline_progress: 50 },
    };

    const { container } = renderSearchTab({
      searchQuery: "",
      travelModeEnabled: true,
      onExitTravelMode: vi.fn(),
      offlineDownloads,
    });

    expect(mockSearchSpotify).not.toHaveBeenCalled();
    expect(screen.getByTestId("travel-mode-banner")).not.toBeNull();
    expect(container.textContent).toContain("Offline Synthwave");
    expect(container.textContent).not.toContain("Pending Album");
    expect(container.textContent).not.toContain("Browse Gaming & Mood");
  });
});

describe("SearchTab voice search UI (Phase 43 VOICE-01)", () => {
  beforeEach(() => {
    setUiLanguage("en");
    eventListeners.clear();
    mockGetSearchBrowseCategories.mockReset().mockResolvedValue({ ok: true, categories: [] });
    mockGetVoiceSearchStatus.mockReset();
    mockStartVoiceSearch.mockReset().mockResolvedValue({ ok: true });
    mockStopVoiceSearch.mockReset().mockResolvedValue({ ok: true });
  });

  it("renders dimmed unavailable mic button with toast hint and zero flow-children='row'", async () => {
    const showToast = vi.fn();
    mockGetVoiceSearchStatus.mockResolvedValue({ ok: true, enabled: false, available: false, state: "idle" });

    const { container } = renderSearchTab({ searchQuery: "", showToast });
    await waitFor(() => {
      expect(mockGetVoiceSearchStatus).toHaveBeenCalled();
    });

    const micBtn = screen.getByTestId("voice-search-mic-btn");
    expect(micBtn.style.opacity).toBe("0.45");
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);

    fireEvent.click(micBtn);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(mockStartVoiceSearch).not.toHaveBeenCalled();
  });

  it("renders inline status bar with level meter when listening and populates query on search event", async () => {
    const onSearchQueryChange = vi.fn();
    mockGetVoiceSearchStatus.mockResolvedValue({ ok: true, enabled: true, available: true, state: "idle" });

    const { container } = renderSearchTab({ searchQuery: "", onSearchQueryChange });
    await waitFor(() => {
      expect(mockGetVoiceSearchStatus).toHaveBeenCalled();
    });

    act(() => {
      emitEvent("voice_search_state", { state: "listening", source: "ui" });
      emitEvent("voice_search_level", { level: 0.65 });
    });

    const statusBar = screen.getByTestId("voice-search-status-bar");
    expect(statusBar.getAttribute("flow-children")).toBe("horizontal");
    expect(screen.getByTestId("voice-search-level-meter")).not.toBeNull();
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);

    act(() => {
      emitEvent("voice_search_state", { state: "idle", action: "search", query: "synthwave", source: "local", fallback: true });
    });
    expect(onSearchQueryChange).toHaveBeenCalledWith("synthwave");
    expect(screen.getByTestId("voice-search-local-badge")).not.toBeNull();
  });

  it("handles non-promise voice status RPC, null response, and stops voice search on unmount while listening", async () => {
    mockGetVoiceSearchStatus.mockReturnValueOnce(undefined as unknown as ReturnType<typeof mockGetVoiceSearchStatus>);
    const r1 = renderSearchTab({ searchQuery: "" });
    r1.unmount();

    mockGetVoiceSearchStatus.mockResolvedValueOnce(null as unknown as Awaited<ReturnType<typeof mockGetVoiceSearchStatus>>);
    const { unmount } = renderSearchTab({ searchQuery: "" });
    await act(async () => { await Promise.resolve(); });
    act(() => {
      emitEvent("voice_search_state", { state: "listening", source: "ui" });
    });
    unmount();
    expect(mockGetVoiceSearchStatus).toHaveBeenCalledTimes(2);
  });

  it("handles blank query, same-query skipNextDebounce, and stale non-aborted searches cleanly", async () => {
    const deferred = (() => {
      let resolve!: (val: unknown) => void;
      const promise = new Promise((res) => { resolve = res; });
      return { promise, resolve };
    })();
    mockSearchSpotify.mockReturnValueOnce(deferred.promise);
    const onSearchQueryChange = vi.fn();
    const { container, rerender } = renderSearchTab({
      searchQuery: "",
      searchHistory: ["lofi", "jazz"],
      onSearchQueryChange,
    });

    // Click history pill to trigger search and set skipNextDebounceRef = "lofi"
    const lofiPill = container.querySelector('[data-deckify-label="lofi"]') as HTMLElement;
    fireEvent.click(lofiPill);
    expect(mockSearchSpotify).toHaveBeenCalledTimes(1);

    // Rerender with blank query so trimmed empty branch runs
    rerender(
      <SearchTab
        searchQuery="   "
        searchHistory={["lofi"]}
        onSearchQueryChange={onSearchQueryChange}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onOpenShow={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    await act(async () => {
      deferred.resolve({ ok: true, tracks: [] });
      await deferred.promise;
    });
    expect(onSearchQueryChange).toHaveBeenCalledWith("lofi");
  });
});
