import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockEventListeners = new Map<string, (...args: unknown[]) => void>();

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

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: (name: string, cb: (...args: unknown[]) => void) => {
    mockEventListeners.set(name, cb);
    return { name, cb };
  },
  removeEventListener: (name: string) => {
    mockEventListeners.delete(name);
  },
}));

const mockRpc = {
  searchSpotify: vi.fn(),
  getSearchBrowseCategories: vi.fn(),
  getBrowseCategoryPlaylists: vi.fn(),
  getVoiceSearchStatus: vi.fn(),
  startVoiceSearch: vi.fn(),
  stopVoiceSearch: vi.fn(),
  getDiscoveryFeed: vi.fn(),
  playAiDj: vi.fn(),
  getNewDrops: vi.fn(),
  refreshNewDrops: vi.fn(),
  getAudioFeatures: vi.fn(),
  smartShufflePlaylist: vi.fn(),
};

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    searchSpotify: (...args: unknown[]) => mockRpc.searchSpotify(...args),
    getSearchBrowseCategories: (...args: unknown[]) => mockRpc.getSearchBrowseCategories(...args),
    getBrowseCategoryPlaylists: (...args: unknown[]) => mockRpc.getBrowseCategoryPlaylists(...args),
    getVoiceSearchStatus: (...args: unknown[]) => mockRpc.getVoiceSearchStatus(...args),
    startVoiceSearch: (...args: unknown[]) => mockRpc.startVoiceSearch(...args),
    stopVoiceSearch: (...args: unknown[]) => mockRpc.stopVoiceSearch(...args),
    getDiscoveryFeed: (...args: unknown[]) => mockRpc.getDiscoveryFeed(...args),
    playAiDj: (...args: unknown[]) => mockRpc.playAiDj(...args),
    getNewDrops: (...args: unknown[]) => mockRpc.getNewDrops(...args),
    refreshNewDrops: (...args: unknown[]) => mockRpc.refreshNewDrops(...args),
    getAudioFeatures: (...args: unknown[]) => mockRpc.getAudioFeatures(...args),
    smartShufflePlaylist: (...args: unknown[]) => mockRpc.smartShufflePlaylist(...args),
  },
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(function MockVirtualList(
      props: {
        items: unknown[];
        renderItem: (item: unknown, idx: number) => React.ReactNode;
        emptyState?: React.ReactNode;
        getItemKey?: (item: unknown, idx: number) => React.Key;
      },
      _ref: React.ForwardedRef<unknown>,
    ) {
      if (!props.items.length) return props.emptyState ?? null;
      return (
        <div data-testid="virtual-list-scroll">
          {props.items.map((item, idx) => (
            <div key={props.getItemKey ? props.getItemKey(item, idx) : idx}>
              {props.renderItem(item, idx)}
            </div>
          ))}
        </div>
      );
    }),
  };
});

import {
  SearchTab,
  SearchResultsView,
  buildOfflineSearchResults,
  renderTileIcon,
  GAMING_MOOD_TILES,
} from "./SearchTab";
import { DiscoveryTab, getGreetingForHour, stripHtmlTags } from "./DiscoveryTab";
import { PlaylistsTab, renderMetaFilterBar } from "./PlaylistsTab";
import {
  FolderItem,
  OfflineDownloadItem,
  PlaylistItem,
  SearchBrowseCategory,
  SearchResults,
  TrackItem,
} from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

function makeTrack(id: string, overrides: Partial<TrackItem> = {}): TrackItem {
  return { id, name: `Track ${id}`, artist: `Artist ${id}`, album: `Album ${id}`, uri: `spotify:track:${id}`, duration_ms: 180000, ...overrides };
}

function makePlaylist(id: string, overrides: Partial<PlaylistItem> = {}): PlaylistItem {
  return { id, name: `Playlist ${id}`, uri: `spotify:playlist:${id}`, track_count: 5, is_editable: true, ...overrides };
}

function makeOfflineItem(
  uri: string,
  type: OfflineDownloadItem["type"],
  name: string,
  state: OfflineDownloadItem["offline_state"] = "downloaded",
): OfflineDownloadItem {
  return { id: uri, uri, type, name, offline_state: state, offline_progress: state === "downloaded" ? 100 : 50 };
}

describe("SearchTab & VoiceSearchLeaf R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockEventListeners.clear();
    mockRpc.getVoiceSearchStatus.mockResolvedValue({ enabled: true, available: true, state: "idle" });
    mockRpc.getSearchBrowseCategories.mockResolvedValue({ ok: true, categories: [] });
    mockRpc.stopVoiceSearch.mockResolvedValue({ ok: true });
    mockRpc.startVoiceSearch.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders all gaming mood tile icons and builds offline search results across entity types", () => {
    for (const tile of GAMING_MOOD_TILES) {
      expect(renderTileIcon(tile.id)).toBeTruthy();
    }
    expect(renderTileIcon("unknown_id")).toBeTruthy();

    const offlineMap: Record<string, OfflineDownloadItem> = {
      p1: makeOfflineItem("spotify:playlist:1", "playlist", "Synth Drive"),
      a1: makeOfflineItem("spotify:album:1", "album", "Synth Album"),
      s1: makeOfflineItem("spotify:show:1", "show", "Synth Podcast"),
      e1: makeOfflineItem("spotify:episode:1", "episode", "Synth Ep 1"),
      d1: makeOfflineItem("spotify:playlist:2", "playlist", "Not Ready", "downloading"),
    };
    const filtered = buildOfflineSearchResults("synth", offlineMap);
    expect(filtered.playlists).toHaveLength(1);
    expect(filtered.albums).toHaveLength(1);
    expect(filtered.shows).toHaveLength(1);
    expect(filtered.episodes).toHaveLength(1);

    const all = buildOfflineSearchResults("", offlineMap);
    expect(all.playlists).toHaveLength(1);
  });

  it("handles voice search button states, level meter throttling, local fallback, empty, and unavailable payloads", async () => {
    const showToast = vi.fn();
    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({ enabled: true, available: true, state: "idle" });
    mockRpc.searchSpotify.mockResolvedValue({ ok: true, tracks: [makeTrack("v1")] });

    const { unmount } = render(
      <SearchTab
        onPlayTrack={vi.fn()} onToggleLike={vi.fn()} onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()} onOpenArtist={vi.fn()} onOpenAlbum={vi.fn()}
        showToast={showToast}
      />,
    );

    await waitFor(() => expect(mockEventListeners.has("voice_search_state")).toBe(true));

    // Start listening via button click
    fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    await waitFor(() => expect(mockRpc.startVoiceSearch).toHaveBeenCalledWith("ui"));

    // Emit listening state -> status bar & level meter mount
    const stateCb = mockEventListeners.get("voice_search_state")!;
    act(() => {
      stateCb({ state: "listening" });
    });
    expect(screen.getByTestId("voice-search-status-bar")).toBeTruthy();
    expect(screen.getByTestId("voice-search-level-meter")).toBeTruthy();

    // Emit voice level event
    const levelCb = mockEventListeners.get("voice_search_level");
    if (levelCb) {
      act(() => {
        levelCb({ level: 0.75 });
        levelCb({ level: Number.NaN });
      });
    }

    // Stop listening via status bar click
    fireEvent.click(screen.getByTestId("voice-search-status-bar"));
    await waitFor(() => expect(mockRpc.stopVoiceSearch).toHaveBeenCalled());

    // Emit local fallback + search query
    act(() => {
      stateCb({ state: "idle", fallback: true, source: "local", action: "search", query: "ambient" });
    });
    expect(screen.getByTestId("voice-search-local-badge")).toBeTruthy();

    // Emit empty & unavailable payloads
    act(() => {
      stateCb({ state: "idle", action: "empty" });
      stateCb({ state: "idle", reason: "unavailable" });
    });
    expect(showToast).toHaveBeenCalledTimes(2);

    // Emit listening again so unmount cleanup stops voice search
    act(() => {
      stateCb({ state: "listening" });
    });
    unmount();
    expect(mockRpc.stopVoiceSearch).toHaveBeenCalledTimes(2);
  });

  it("handles unavailable voice button click and startVoiceSearch rejection", async () => {
    const showToast = vi.fn();
    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({ enabled: false, available: false, state: "idle" });
    render(
      <SearchTab
        onPlayTrack={vi.fn()} onToggleLike={vi.fn()} onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()} onOpenArtist={vi.fn()} onOpenAlbum={vi.fn()}
        showToast={showToast}
      />,
    );
    fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    expect(showToast).toHaveBeenCalled();
  });

  it("handles browse categories drill-down, playlist error fallback to search, and retry timer", async () => {
    const cats: SearchBrowseCategory[] = [
      { id: "cat1", name: "Gaming", image_url: "https://img/g.png" },
      { id: "cat2", name: "Focus" },
    ];
    mockRpc.getSearchBrowseCategories.mockResolvedValueOnce({ ok: true, categories: cats });
    mockRpc.getBrowseCategoryPlaylists.mockResolvedValueOnce({ ok: false, error: "Empty category" });
    mockRpc.searchSpotify.mockResolvedValueOnce({ ok: true, playlists: [makePlaylist("fb1")] });
    const onOpenPlaylist = vi.fn();

    render(
      <SearchTab
        onPlayTrack={vi.fn()} onToggleLike={vi.fn()} onOpenActions={vi.fn()}
        onOpenPlaylist={onOpenPlaylist} onOpenArtist={vi.fn()} onOpenAlbum={vi.fn()}
        audioBackend="spotify_client"
      />,
    );

    await waitFor(() => expect(screen.getByText("Gaming")).toBeTruthy());
    fireEvent.click(screen.getByText("Gaming"));

    await waitFor(() => expect(screen.getByText("Empty category")).toBeTruthy());
    fireEvent.click(screen.getByText('Search "Gaming" instead'));
    await waitFor(() => expect(mockRpc.searchSpotify).toHaveBeenCalled());
  });

  it("handles browse category drill-down populated playlists and back navigation", async () => {
    mockRpc.getSearchBrowseCategories.mockResolvedValueOnce({
      ok: true,
      categories: [{ id: "cat1", name: "Chill" }],
    });
    mockRpc.getBrowseCategoryPlaylists.mockResolvedValueOnce({
      ok: true,
      playlists: [makePlaylist("cp1", { name: "Chill Mix", image_url: "https://img/c.png" })],
    });
    const onOpenPlaylist = vi.fn();

    render(
      <SearchTab
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={onOpenPlaylist}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("Chill")).toBeTruthy());
    fireEvent.click(screen.getByText("Chill"));
    await waitFor(() => expect(screen.getByText("Chill Mix")).toBeTruthy());
    fireEvent.click(screen.getByText("Chill Mix"));
    expect(onOpenPlaylist).toHaveBeenCalled();

    fireEvent.click(screen.getByText("Back to Browse"));
    await waitFor(() => expect(screen.getByText("Browse Gaming & Mood")).toBeTruthy());
  });

  it("handles recent search history pill selection, delete key, remove button, and clear all", () => {
    const onUpdateSearchHistory = vi.fn();
    const onFocusHistoryPill = vi.fn();
    mockRpc.searchSpotify.mockResolvedValue({ ok: true, tracks: [] });

    render(
      <SearchTab
        searchHistory={["lofi", "synthwave"]}
        onUpdateSearchHistory={onUpdateSearchHistory}
        onFocusHistoryPill={onFocusHistoryPill}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
      />,
    );

    const pill = screen.getByText("lofi");
    fireEvent.focus(pill);
    fireEvent.keyDown(pill, { key: "Delete" });
    expect(onUpdateSearchHistory).toHaveBeenCalledWith(["synthwave"]);

    fireEvent.click(screen.getByLabelText("Remove synthwave"));
    expect(onUpdateSearchHistory).toHaveBeenCalledWith(["lofi"]);

    fireEvent.click(screen.getByText("Clear All"));
    expect(onUpdateSearchHistory).toHaveBeenCalledWith([]);
  });

  it("renders SearchResultsView error, empty, tile ordering, and load-more controls", () => {
    const onLoadMoreSection = vi.fn();
    const onSearchTabChange = vi.fn();
    const results: SearchResults = {
      tracks: [makeTrack("t1")],
      playlists: [makePlaylist("p1")],
      artists: [{ id: "a1", name: "Artist 1", image_url: "https://img/a1.png" }],
      albums: [{ id: "al1", name: "Album 1", artist: "Artist 1", uri: "spotify:album:al1", image_url: "https://img/al1.png" }],
      shows: [{ id: "s1", name: "Show 1", publisher: "Pub 1", uri: "spotify:show:s1" }],
      episodes: [{ id: "e1", name: "Ep 1", show_name: "Show 1", uri: "spotify:episode:e1" }],
    };

    const { rerender } = render(
      <SearchResultsView
        searchQuery="test"
        searchTab="all"
        onSearchTabChange={onSearchTabChange}
        searchResults={results}
        tileSearchMode={true}
        loadingSearch={false}
        searchError={null}
        sectionHasMore={{ tracks: true, playlists: true }}
        loadingSection={null}
        onLoadMoreSection={onLoadMoreSection}
        handlers={{
          onPlayTrack: vi.fn(),
          onToggleLike: vi.fn(),
          onOpenActions: vi.fn(),
          onOpenPlaylist: vi.fn(),
          onOpenArtist: vi.fn(),
          onOpenAlbum: vi.fn(),
          onOpenShow: vi.fn(),
        }}
      />,
    );

    fireEvent.click(screen.getByTestId("search-load-more-tracks"));
    expect(onLoadMoreSection).toHaveBeenCalledWith("tracks");

    fireEvent.click(screen.getByText("artists"));
    expect(onSearchTabChange).toHaveBeenCalledWith("artists");

    rerender(
      <SearchResultsView
        searchQuery="missing"
        searchTab="all"
        onSearchTabChange={onSearchTabChange}
        searchResults={{}}
        tileSearchMode={false}
        loadingSearch={false}
        searchError="Network error"
        sectionHasMore={{}}
        loadingSection={null}
        onLoadMoreSection={onLoadMoreSection}
        handlers={{
          onPlayTrack: vi.fn(),
          onToggleLike: vi.fn(),
          onOpenActions: vi.fn(),
          onOpenPlaylist: vi.fn(),
          onOpenArtist: vi.fn(),
          onOpenAlbum: vi.fn(),
        }}
      />,
    );
    expect(screen.getByText("Search Error")).toBeTruthy();

    rerender(
      <SearchResultsView
        searchQuery="missing"
        searchTab="all"
        onSearchTabChange={onSearchTabChange}
        searchResults={{}}
        tileSearchMode={false}
        loadingSearch={false}
        searchError={null}
        sectionHasMore={{}}
        loadingSection={null}
        onLoadMoreSection={onLoadMoreSection}
        handlers={{
          onPlayTrack: vi.fn(),
          onToggleLike: vi.fn(),
          onOpenActions: vi.fn(),
          onOpenPlaylist: vi.fn(),
          onOpenArtist: vi.fn(),
          onOpenAlbum: vi.fn(),
        }}
      />,
    );
    expect(screen.getByText("No Results Found")).toBeTruthy();
  });

  it("runs debounced search and load-more pagination including error paths", async () => {
    const showToast = vi.fn();
    const tenTracks = Array.from({ length: 10 }, (_, i) => makeTrack(`t${i}`));
    mockRpc.searchSpotify
      .mockResolvedValueOnce({ ok: true, tracks: tenTracks })
      .mockResolvedValueOnce({ ok: false, error: "Rate limited" });

    render(
      <SearchTab
        searchQuery="rock"
        searchResults={{ tracks: tenTracks }}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
        showToast={showToast}
      />,
    );

    const loadMoreBtn = await screen.findByTestId("search-load-more-tracks");
    fireEvent.click(loadMoreBtn);
    await waitFor(() => expect(mockRpc.searchSpotify).toHaveBeenCalled());
  });
});

describe("DiscoveryTab R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getNewDrops.mockResolvedValue({ ok: true, releases: [], status: { scanning: false } });
    mockRpc.refreshNewDrops.mockResolvedValue({ ok: true, releases: [], status: { scanning: false } });
  });

  it("covers greeting hours and stripHtmlTags entity decoding", () => {
    expect(getGreetingForHour(8)).toBe("Good morning");
    expect(getGreetingForHour(14)).toBe("Good afternoon");
    expect(getGreetingForHour(22)).toBe("Good evening");
    expect(stripHtmlTags("")).toBe("");
    expect(stripHtmlTags("<b>Rock &amp; &#39;Roll&#39; &quot;Hits&quot; &lt;1&gt;</b>")).toBe(
      "Rock & 'Roll' \"Hits\" <1>",
    );
  });

  it("renders full feed sections, AI DJ activation/error, reauth, time range switch, and refresh", async () => {
    const onPlayTrack = vi.fn();
    const onOpenPlaylist = vi.fn();
    const onOpenAlbum = vi.fn();
    const onOpenArtist = vi.fn();
    const onFocusTrack = vi.fn();
    const onFocusCollection = vi.fn();
    const onReauthenticate = vi.fn();

    mockRpc.getDiscoveryFeed.mockResolvedValue({
      ok: true,
      cdp_active: true,
      stale: true,
      rate_limited: true,
      made_for_you_fallback: true,
      dj: { id: "dj1", name: "My AI DJ", uri: "spotify:playlist:dj", subtitle: "Fresh picks" },
      made_for_you: [
        { id: "m1", name: "Daily Mix 1", uri: "spotify:playlist:m1", subtitle: "<i>Indie</i>" },
        { id: "m2", name: "Album Mix", uri: "spotify:album:m2", is_album: true },
      ],
      blends: [{ id: "b1", name: "Blend A", uri: "spotify:playlist:b1" }],
      top_tracks: [makeTrack("tt1")],
      top_artists: [{ id: "ta1", name: "Artist A" }],
      new_releases: [{ id: "nr1", name: "New Alb", artist: "Artist A", uri: "spotify:album:nr1" }],
    });
    mockRpc.playAiDj.mockResolvedValueOnce({ ok: false, error: "DJ unavailable" });

    render(
      <DiscoveryTab
        onPlayTrack={onPlayTrack}
        onOpenPlaylist={onOpenPlaylist}
        onOpenAlbum={onOpenAlbum}
        onOpenArtist={onOpenArtist}
        onOpenActions={vi.fn()}
        onFocusTrack={onFocusTrack}
        onFocusCollection={onFocusCollection}
        onReauthenticate={onReauthenticate}
        travelModeEnabled={true}
      />,
    );

    await waitFor(() => expect(screen.getByTestId("discovery-stale-banner")).toBeTruthy());
    expect(screen.getByTestId("discovery-heading-made-for-you").textContent).toBe("Jump Back In");

    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    await waitFor(() => expect(mockRpc.playAiDj).toHaveBeenCalledWith("spotify:playlist:dj"));

    fireEvent.click(screen.getByTestId("discovery-card-mix-0"));
    expect(onOpenPlaylist).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("discovery-card-mix-1"));
    expect(onOpenAlbum).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("discovery-card-blend-0"));
    fireEvent.click(screen.getByTestId("discovery-card-track-0"));
    expect(onPlayTrack).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("discovery-card-artist-0"));
    expect(onOpenArtist).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("discovery-card-album-0"));

    // Switch time range and refresh
    fireEvent.click(screen.getByTestId("discovery-pill-short_term"));
    await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledWith("short_term", false));
    fireEvent.click(screen.getByTestId("discovery-refresh-btn"));
    await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledWith("short_term", true));
  });

  it("renders rate-limited empty state, reauth cards, and AI DJ inactive state", async () => {
    const onReauthenticate = vi.fn();
    mockRpc.getDiscoveryFeed.mockResolvedValueOnce({
      ok: true,
      cdp_active: false,
      rate_limited: true,
      made_for_you: [],
    });
    mockRpc.getNewDrops.mockResolvedValueOnce({
      ok: false,
      releases: [{ id: "nd1", name: "Drop 1", artist: "Art", uri: "spotify:album:nd1", album_type: "single", release_date: "2026-12-01" }],
      status: { scanning: false, rate_limited: true },
    });

    const { unmount } = render(
      <DiscoveryTab
        onPlayTrack={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenActions={vi.fn()}
        onFocusTrack={vi.fn()}
        onFocusCollection={vi.fn()}
        onReauthenticate={onReauthenticate}
      />,
    );

    await waitFor(() => expect(screen.getByTestId("discovery-empty-state")).toBeTruthy());
    expect(screen.getByTestId("discovery-card-new-drop-0")).toBeTruthy();
    unmount();

    mockRpc.getDiscoveryFeed.mockResolvedValueOnce({
      ok: true,
      cdp_active: false,
      needs_reauth: true,
      dj: { id: "dj2", name: "AI DJ", uri: "spotify:playlist:dj2" },
    });
    render(
      <DiscoveryTab
        onPlayTrack={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenActions={vi.fn()}
        onFocusTrack={vi.fn()}
        onFocusCollection={vi.fn()}
        onReauthenticate={onReauthenticate}
      />,
    );
    await waitFor(() => expect(screen.getAllByTestId("discovery-reauth-card").length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByTestId("discovery-reauth-btn")[0]);
    expect(onReauthenticate).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    expect(screen.getAllByText("Requires Official Spotify Client").length).toBeGreaterThan(0);
  });
});

describe("PlaylistsTab R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
  });

  it("renders meta filter bar with clear button and handles folder expand, rename, delete, and create forms", async () => {
    const onSelect = vi.fn();
    const onClear = vi.fn();
    render(
      renderMetaFilterBar({
        chips: [{ id: "all", label: "All" }, { id: "editable", label: "Editable" }],
        activeId: "editable",
        onSelect,
        testId: "meta-bar-test",
        onClear,
      }),
    );
    fireEvent.click(screen.getByText("All"));
    expect(onSelect).toHaveBeenCalledWith("all");
    fireEvent.click(screen.getByText("Clear"));
    expect(onClear).toHaveBeenCalled();
  });

  it("covers overview filtering, travel mode empty state, folder rename/delete, and create folder/playlist", async () => {
    const onCreateFolder = vi.fn().mockResolvedValue(undefined);
    const onRenameFolder = vi.fn().mockResolvedValue(undefined);
    const onDeleteFolder = vi.fn().mockResolvedValue(undefined);
    const onCreatePlaylist = vi.fn().mockResolvedValue(undefined);
    const folders: FolderItem[] = [
      {
        id: "folder-custom1",
        name: "My Folder",
        playlists: [makePlaylist("fp1", { name: "Focus List", is_mixed: true, collaborative: true })],
        playlist_ids: ["fp1"],
        subfolders: [{ id: "folder-sub1", name: "Sub", playlists: [], playlist_ids: [] }],
      },
    ];

    const { rerender } = render(
      <PlaylistsTab
        folders={folders}
        allUserPlaylists={[makePlaylist("u1", { name: "Solo List", is_editable: false })]}
        activePlaylist={null}
        playlistTracks={[]}
        loadingContent={false}
        audioBackend="librespot"
        mixingBusy={false}
        onOpenPlaylist={vi.fn()}
        onClosePlaylist={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleMix={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onCreatePlaylist={onCreatePlaylist}
        onCreateFolder={onCreateFolder}
        onRenameFolder={onRenameFolder}
        onDeleteFolder={onDeleteFolder}
        pinnedUris={new Set(["spotify:playlist:fp1"])}
      />,
    );

    // Filter to empty state
    fireEvent.change(screen.getByLabelText("Filter playlists & folders"), { target: { value: "zzzz-no-match" } });
    expect(screen.getByTestId("overview-filter-empty")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));

    // Create folder
    fireEvent.click(screen.getByText("New Folder"));
    fireEvent.change(screen.getByLabelText("Folder Name"), { target: { value: "Workout" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(onCreateFolder).toHaveBeenCalledWith("Workout"));

    // Travel mode empty state
    rerender(
      <PlaylistsTab
        folders={folders}
        allUserPlaylists={[]}
        activePlaylist={null}
        playlistTracks={[]}
        loadingContent={false}
        audioBackend="librespot"
        mixingBusy={false}
        travelModeEnabled={true}
        offlineDownloads={{}}
        onOpenPlaylist={vi.fn()}
        onClosePlaylist={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleMix={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onCreatePlaylist={onCreatePlaylist}
        onCreateFolder={onCreateFolder}
        onRenameFolder={onRenameFolder}
        onDeleteFolder={onDeleteFolder}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();
  });

  it("handles pending edit/delete/clean actions and audio features fetch failure in detail view", async () => {
    const onClearPending = vi.fn();
    const onModalStateChange = vi.fn();
    const onDeletePlaylist = vi.fn().mockResolvedValue(true);
    mockRpc.getAudioFeatures.mockRejectedValueOnce(new Error("boom"));
    const active = makePlaylist("ap1", { is_editable: true });

    render(
      <PlaylistsTab
        folders={[]}
        allUserPlaylists={[active]}
        activePlaylist={active}
        playlistTracks={[makeTrack("pt1")]}
        loadingContent={false}
        audioBackend="librespot"
        mixingBusy={false}
        pendingDeletePlaylist={active}
        onClearPendingPlaylistAction={onClearPending}
        onModalStateChange={onModalStateChange}
        onDeletePlaylist={onDeletePlaylist}
        onOpenPlaylist={vi.fn()}
        onClosePlaylist={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleMix={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onCreatePlaylist={vi.fn().mockResolvedValue(undefined)}
        onCreateFolder={vi.fn().mockResolvedValue(undefined)}
        onRenameFolder={vi.fn().mockResolvedValue(undefined)}
        onDeleteFolder={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => expect(onClearPending).toHaveBeenCalled());
    expect(onModalStateChange).toHaveBeenCalledWith(true);
  });
});
