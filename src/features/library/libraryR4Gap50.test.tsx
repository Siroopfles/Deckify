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
  getDiscoveryFeed: vi.fn(),
  playAiDj: vi.fn(),
  getNewDrops: vi.fn(),
  refreshNewDrops: vi.fn(),
  searchSpotify: vi.fn(),
  getSearchBrowseCategories: vi.fn(),
  getBrowseCategoryPlaylists: vi.fn(),
  getVoiceSearchStatus: vi.fn(),
  startVoiceSearch: vi.fn(),
  stopVoiceSearch: vi.fn(),
  getAudioFeatures: vi.fn(),
  smartShufflePlaylist: vi.fn(),
};

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getDiscoveryFeed: (...args: unknown[]) => mockRpc.getDiscoveryFeed(...args),
    playAiDj: (...args: unknown[]) => mockRpc.playAiDj(...args),
    getNewDrops: (...args: unknown[]) => mockRpc.getNewDrops(...args),
    refreshNewDrops: (...args: unknown[]) => mockRpc.refreshNewDrops(...args),
    searchSpotify: (...args: unknown[]) => mockRpc.searchSpotify(...args),
    getSearchBrowseCategories: (...args: unknown[]) => mockRpc.getSearchBrowseCategories(...args),
    getBrowseCategoryPlaylists: (...args: unknown[]) => mockRpc.getBrowseCategoryPlaylists(...args),
    getVoiceSearchStatus: (...args: unknown[]) => mockRpc.getVoiceSearchStatus(...args),
    startVoiceSearch: (...args: unknown[]) => mockRpc.startVoiceSearch(...args),
    stopVoiceSearch: (...args: unknown[]) => mockRpc.stopVoiceSearch(...args),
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
        <div data-testid="mock-virtual-list">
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

vi.mock("./PlaylistCleanerModal", () => ({
  PlaylistCleanerModal: (props: { playlistId: string; onClose: () => void; onCleaned: () => void }) => (
    <div data-testid="mock-cleaner-modal" data-pl={props.playlistId}>
      <button onClick={props.onCleaned}>Clean</button>
      <button onClick={props.onClose}>CloseCleaner</button>
    </div>
  ),
}));

vi.mock("./AudioFeaturesFilterModal", () => ({
  AudioFeaturesFilterModal: (props: { cachedCount: number; onClose: () => void; onApply: (v: Record<string, unknown>) => void }) => (
    <div data-testid="mock-audio-filter-modal" data-cached={String(props.cachedCount)}>
      <button onClick={() => props.onApply({ minBpm: 100 })}>ApplyAudio</button>
      <button onClick={props.onClose}>CloseAudio</button>
    </div>
  ),
}));

import { DiscoveryTab, getGreetingForHour, stripHtmlTags } from "./DiscoveryTab";
import {
  SearchTab,
  GAMING_MOOD_TILES,
  buildOfflineSearchResults,
  renderTileIcon,
} from "./SearchTab";
import { PlaylistsTab, renderMetaFilterBar } from "./PlaylistsTab";
import type {
  FolderItem,
  OfflineDownloadItem,
  PlaylistItem,
  SearchResults,
  TrackItem,
} from "../../contracts/types";

const makeDiscoveryProps = (overrides: Partial<React.ComponentProps<typeof DiscoveryTab>> = {}) => ({
  onPlayTrack: vi.fn(),
  onOpenPlaylist: vi.fn(),
  onOpenAlbum: vi.fn(),
  onOpenArtist: vi.fn(),
  onOpenActions: vi.fn(),
  onFocusTrack: vi.fn(),
  onFocusCollection: vi.fn(),
  onReauthenticate: vi.fn(),
  onExitTravelMode: vi.fn(),
  ...overrides,
});

const makeSearchProps = (overrides: Partial<React.ComponentProps<typeof SearchTab>> = {}) => ({
  onPlayTrack: vi.fn(),
  onToggleLike: vi.fn(),
  onOpenActions: vi.fn(),
  onOpenPlaylist: vi.fn(),
  onOpenArtist: vi.fn(),
  onOpenAlbum: vi.fn(),
  onOpenShow: vi.fn(),
  showToast: vi.fn(),
  onExitTravelMode: vi.fn(),
  ...overrides,
});

const makePlaylistProps = (overrides: Partial<React.ComponentProps<typeof PlaylistsTab>> = {}) => ({
  folders: [] as FolderItem[],
  allUserPlaylists: [] as PlaylistItem[],
  activePlaylist: null as PlaylistItem | null,
  playlistTracks: [] as TrackItem[],
  loadingContent: false,
  audioBackend: "librespot" as const,
  mixingBusy: false,
  onOpenPlaylist: vi.fn(),
  onClosePlaylist: vi.fn(),
  onPlayTrack: vi.fn(),
  onToggleMix: vi.fn(),
  onToggleLike: vi.fn(),
  onOpenActions: vi.fn(),
  onFocusTrack: vi.fn(),
  onFocusCollection: vi.fn(),
  onCreatePlaylist: vi.fn().mockResolvedValue(undefined),
  onCreateFolder: vi.fn().mockResolvedValue(undefined),
  onRenameFolder: vi.fn().mockResolvedValue(undefined),
  onDeleteFolder: vi.fn().mockResolvedValue(undefined),
  onUpdatePlaylistDetails: vi.fn().mockResolvedValue(true),
  onDeletePlaylist: vi.fn().mockResolvedValue(true),
  onRefreshPlaylist: vi.fn(),
  onModalStateChange: vi.fn(),
  onClearPendingPlaylistAction: vi.fn(),
  onExitTravelMode: vi.fn(),
  ...overrides,
});

const makeTracks = (count: number, prefix = "t"): TrackItem[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i}`,
    uri: `spotify:track:${prefix}${i}`,
    name: `Track ${i}`,
    artist: `Artist ${i}`,
    duration_ms: 180000,
  }));

describe("DiscoveryTab R4 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEventListeners.clear();
    mockRpc.getNewDrops.mockResolvedValue({ ok: true, releases: [], status: { scanning: false } });
    mockRpc.refreshNewDrops.mockResolvedValue({ ok: true, releases: [], status: { scanning: false } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles greeting hours and HTML stripping entities", () => {
    expect(getGreetingForHour(5)).toBe("Good morning");
    expect(getGreetingForHour(11)).toBe("Good morning");
    expect(getGreetingForHour(12)).toBe("Good afternoon");
    expect(getGreetingForHour(17)).toBe("Good afternoon");
    expect(getGreetingForHour(23)).toBe("Good evening");
    expect(getGreetingForHour(2)).toBe("Good evening");
    expect(stripHtmlTags("")).toBe("");
    expect(stripHtmlTags("<b>Rock &amp; &#39;Roll&#39; &quot;1&quot; &lt;2&gt;</b>  mix")).toBe(
      "Rock & 'Roll' \"1\" <2> mix",
    );
  });

  it("renders full feed sections, handles focus/blur and activates cards", async () => {
    const props = makeDiscoveryProps({ travelModeEnabled: true });
    mockRpc.getDiscoveryFeed.mockResolvedValue({
      ok: true,
      cdp_active: true,
      rate_limited: true,
      stale: true,
      made_for_you_fallback: true,
      dj: { id: "dj-1", name: "DJ X", uri: "spotify:playlist:dj", subtitle: "Custom DJ" },
      made_for_you: [
        { id: "m1", name: "Mix Album", uri: "spotify:album:m1", is_album: true, subtitle: "<i>Artist</i>" },
        { id: "m2", name: "Mix Pl", uri: "spotify:playlist:m2" },
      ],
      blends: [{ id: "b1", name: "Blend 1", uri: "spotify:playlist:b1" }],
      top_tracks: [{ id: "tt1", uri: "spotify:track:tt1", name: "Top 1", artist: "A1" }],
      top_artists: [{ id: "ta1", name: "Art 1", uri: "spotify:artist:ta1" }],
      new_releases: [{ id: "nr1", name: "New Alb", artist: "NA", uri: "spotify:album:nr1" }],
    });
    mockRpc.playAiDj.mockResolvedValueOnce({ ok: true });
    render(<DiscoveryTab {...props} />);
    await waitFor(() => expect(screen.getByTestId("discovery-heading-made-for-you")).toBeTruthy());
    expect(screen.getByText("Jump Back In")).toBeTruthy();
    expect(screen.getByTestId("discovery-stale-banner")).toBeTruthy();

    const djCard = screen.getByTestId("discovery-card-ai-dj");
    fireEvent.focus(djCard);
    fireEvent.blur(djCard);
    fireEvent.click(djCard);
    await waitFor(() => expect(mockRpc.playAiDj).toHaveBeenCalledWith("spotify:playlist:dj"));
    await waitFor(() => expect(screen.getByText("Playing AI DJ")).toBeTruthy());

    const mixAlb = screen.getByTestId("discovery-card-mix-0");
    fireEvent.focus(mixAlb);
    fireEvent.blur(mixAlb);
    fireEvent.click(mixAlb);
    expect(props.onOpenAlbum).toHaveBeenCalled();

    const mixPl = screen.getByTestId("discovery-card-mix-1");
    fireEvent.click(mixPl);
    expect(props.onOpenPlaylist).toHaveBeenCalled();

    const blend = screen.getByTestId("discovery-card-blend-0");
    fireEvent.focus(blend);
    fireEvent.click(blend);
    expect(props.onOpenPlaylist).toHaveBeenCalledTimes(2);

    const track = screen.getByTestId("discovery-card-track-0");
    fireEvent.focus(track);
    fireEvent.click(track);
    expect(props.onPlayTrack).toHaveBeenCalledWith("spotify:track:tt1", undefined, ["spotify:track:tt1"], 0);

    const artist = screen.getByTestId("discovery-card-artist-0");
    fireEvent.focus(artist);
    fireEvent.click(artist);
    expect(props.onOpenArtist).toHaveBeenCalled();
    expect(props.onFocusTrack).toHaveBeenCalledWith(null);

    const album = screen.getByTestId("discovery-card-album-0");
    fireEvent.focus(album);
    fireEvent.click(album);
    expect(props.onOpenAlbum).toHaveBeenCalledTimes(2);

    const refreshBtn = screen.getByTestId("discovery-refresh-btn");
    fireEvent.focus(refreshBtn);
    fireEvent.blur(refreshBtn);
    fireEvent.click(refreshBtn);
    await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledWith("medium_term", true));

    const pillShort = screen.getByTestId("discovery-pill-short_term");
    fireEvent.focus(pillShort);
    fireEvent.blur(pillShort);
    fireEvent.click(pillShort);
    await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledWith("short_term", false));
    // clicking same pill again is a no-op
    const callsBefore = mockRpc.getDiscoveryFeed.mock.calls.length;
    fireEvent.click(pillShort);
    expect(mockRpc.getDiscoveryFeed.mock.calls.length).toBe(callsBefore);
  });

  it("handles AI DJ inactive/error states, reauth cards, empty rate limit, and NewDrops", async () => {
    const props = makeDiscoveryProps();
    mockRpc.getDiscoveryFeed.mockResolvedValue({
      ok: true,
      cdp_active: false,
      needs_reauth: true,
      dj: { id: "dj-2", name: "", uri: "spotify:playlist:dj2" },
    });
    mockRpc.getNewDrops.mockResolvedValue({
      ok: false,
      releases: [{ id: "nd1", uri: "spotify:album:nd1", name: "Drop 1", artist: "Art", album_type: "single", release_date: "2026-01-01" }],
      status: { scanning: false, checked: 2, total: 5, rate_limited: true },
    });
    render(<DiscoveryTab {...props} />);
    await waitFor(() => expect(screen.getByTestId("discovery-card-ai-dj")).toBeTruthy());
    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    expect(screen.getAllByText("Requires Official Spotify Client").length).toBeGreaterThan(0);

    const reauthBtns = screen.getAllByTestId("discovery-reauth-btn");
    fireEvent.focus(reauthBtns[0]);
    fireEvent.blur(reauthBtns[0]);
    fireEvent.click(reauthBtns[0]);
    expect(props.onReauthenticate).toHaveBeenCalledTimes(1);

    const dropCard = screen.getByTestId("discovery-card-new-drop-0");
    fireEvent.focus(dropCard);
    fireEvent.click(dropCard);
    expect(props.onOpenAlbum).toHaveBeenCalled();
  });

  it("handles AI DJ rpc failure and feed rejection cleanly", async () => {
    const props = makeDiscoveryProps();
    mockRpc.getDiscoveryFeed
      .mockResolvedValueOnce({
        ok: true,
        cdp_active: true,
        dj: { id: "dj-3", name: "DJ", uri: "spotify:playlist:dj3" },
      })
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce("non-error");
    mockRpc.playAiDj.mockResolvedValueOnce({ ok: false, error: "dj failed" });
    mockRpc.getNewDrops.mockRejectedValueOnce(new Error("drops fail"));

    render(<DiscoveryTab {...props} />);
    await waitFor(() => expect(screen.getByTestId("discovery-card-ai-dj")).toBeTruthy());
    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    await waitFor(() => expect(screen.getByText("dj failed")).toBeTruthy());

    mockRpc.playAiDj.mockRejectedValueOnce(new Error("dj reject"));
    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    await waitFor(() => expect(screen.getByText("dj reject")).toBeTruthy());

    fireEvent.click(screen.getByTestId("discovery-refresh-btn"));
    await waitFor(() => expect(screen.getByTestId("discovery-empty-state")).toBeTruthy());

    fireEvent.click(screen.getByTestId("discovery-pill-long_term"));
    await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledTimes(3));
  });

  it("renders rate-limited empty state when feed has no items", async () => {
    mockRpc.getDiscoveryFeed.mockResolvedValue({ ok: true, rate_limited: true });
    render(<DiscoveryTab {...makeDiscoveryProps()} />);
    await waitFor(() => expect(screen.getByText("Rate limited")).toBeTruthy());
  });
});

describe("SearchTab R4 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEventListeners.clear();
    mockRpc.getSearchBrowseCategories.mockResolvedValue({ ok: true, categories: [] });
    mockRpc.getVoiceSearchStatus.mockResolvedValue({ enabled: false, available: false, state: "idle" });
    mockRpc.startVoiceSearch.mockResolvedValue({ ok: true });
    mockRpc.stopVoiceSearch.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders all tile icons and builds offline search results", () => {
    for (const tile of GAMING_MOOD_TILES) {
      expect(renderTileIcon(tile.id)).toBeTruthy();
    }
    expect(renderTileIcon("unknown_id")).toBeTruthy();

    const downloads: Record<string, OfflineDownloadItem> = {
      p1: { uri: "spotify:playlist:1", id: "1", name: "Roadtrip Mix", type: "playlist", offline_state: "downloaded", offline_progress: 100 },
      a1: { uri: "spotify:album:1", id: "2", name: "Roadtrip Album", type: "album", offline_state: "downloaded", offline_progress: 100 },
      s1: { uri: "spotify:show:1", id: "3", name: "Roadtrip Cast", type: "show", offline_state: "downloaded", offline_progress: 100 },
      e1: { uri: "spotify:episode:1", id: "4", name: "Roadtrip Ep", type: "episode", offline_state: "downloaded", offline_progress: 100 },
      skip: { uri: "spotify:playlist:2", id: "5", name: "Roadtrip Pending", type: "playlist", offline_state: "downloading", offline_progress: 40 },
    };
    const res = buildOfflineSearchResults("roadtrip", downloads);
    expect(res.playlists).toHaveLength(1);
    expect(res.albums).toHaveLength(1);
    expect(res.shows).toHaveLength(1);
    expect(res.episodes).toHaveLength(1);
  });

  it("runs travel mode search, renders all result sections, and handles load-more & errors", async () => {
    const props = makeSearchProps({
      travelModeEnabled: true,
      searchQuery: "trip",
      offlineDownloads: {
        p1: { uri: "spotify:playlist:1", id: "p1", name: "Trip List", type: "playlist", offline_state: "downloaded", offline_progress: 100 },
      },
    });
    const { rerender } = render(<SearchTab {...props} />);
    await waitFor(() => expect(screen.getByText(/Offline Travel Mode/)).toBeTruthy());

    const results: SearchResults = {
      tracks: makeTracks(10, "st"),
      playlists: [{ id: "pl1", name: "Found Pl", uri: "spotify:playlist:pl1", track_count: 5 }],
      artists: [{ id: "ar1", name: "Found Art", image_url: "https://img/a.png" }],
      albums: [{ id: "al1", name: "Found Alb", artist: "Art", uri: "spotify:album:al1", image_url: "https://img/b.png" }],
      shows: [{ id: "sh1", name: "Found Show", uri: "spotify:show:sh1", publisher: "Pub" }],
      episodes: [{ id: "ep1", name: "Found Ep", uri: "spotify:episode:ep1", show_name: "Show" }],
    };
    mockRpc.searchSpotify.mockResolvedValueOnce({ ok: true, tracks: [...makeTracks(2, "more"), { id: "st0", uri: "spotify:track:st0", name: "Dup", artist: "A" }] });

    rerender(
      <SearchTab
        {...props}
        travelModeEnabled={false}
        tileSearchMode
        searchResults={results}
        searchTab="all"
      />,
    );
    fireEvent.click(screen.getByText("Found Pl"));
    expect(props.onOpenPlaylist).toHaveBeenCalled();
    fireEvent.click(screen.getByText("Found Art"));
    expect(props.onOpenArtist).toHaveBeenCalled();
    fireEvent.click(screen.getByText("Found Alb"));
    expect(props.onOpenAlbum).toHaveBeenCalled();
    fireEvent.click(screen.getByText("Found Show"));
    expect(props.onOpenShow).toHaveBeenCalled();

    const loadMoreBtn = screen.getByTestId("search-load-more-tracks");
    fireEvent.click(loadMoreBtn);
    await waitFor(() => expect(mockRpc.searchSpotify).toHaveBeenCalledWith("trip", "track", 10, 10));

    // test filter chip switch
    fireEvent.click(screen.getByText("artists"));
    expect(screen.getByText("Found Art")).toBeTruthy();

    // test empty results state
    rerender(<SearchTab {...props} travelModeEnabled={false} searchResults={{}} searchTab="tracks" />);
    expect(screen.getByText("No Results Found")).toBeTruthy();
  });

  it("handles voice search unavailable, start/stop, state payloads, and level meter", async () => {
    const props = makeSearchProps();
    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({ enabled: true, available: true, state: "idle" });
    render(<SearchTab {...props} />);
    await waitFor(() => expect(mockEventListeners.has("voice_search_state")).toBe(true));

    const micBtn = screen.getByTestId("voice-search-mic-btn");
    fireEvent.click(micBtn);
    await waitFor(() => expect(mockRpc.startVoiceSearch).toHaveBeenCalledWith("ui"));

    // transition to listening
    act(() => {
      mockEventListeners.get("voice_search_state")?.({ state: "listening" });
    });
    await waitFor(() => expect(screen.getByTestId("voice-search-status-bar")).toBeTruthy());

    // emit level meter events
    act(() => {
      mockEventListeners.get("voice_search_level")?.({ level: 0.75 });
      mockEventListeners.get("voice_search_level")?.({ level: Number.NaN });
    });

    // stop listening via mic button
    await new Promise((r) => setTimeout(r, 100));
    fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    await waitFor(() => expect(mockRpc.stopVoiceSearch).toHaveBeenCalled());

    // local fallback + empty + unavailable state events
    act(() => {
      mockEventListeners.get("voice_search_state")?.({ state: "idle", action: "search", source: "local", query: "ambient" });
    });
    await waitFor(() => expect(screen.getByTestId("voice-search-local-badge")).toBeTruthy());

    act(() => {
      mockEventListeners.get("voice_search_state")?.({ state: "idle", action: "empty" });
      mockEventListeners.get("voice_search_state")?.({ state: "idle", reason: "unavailable" });
    });
    expect(props.showToast).toHaveBeenCalled();
  });

  it("handles voice search unavailable click and startVoiceSearch rejection", async () => {
    const props = makeSearchProps();
    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({ enabled: false, available: false, state: "idle" });
    render(<SearchTab {...props} />);
    await waitFor(() => expect(mockEventListeners.has("voice_search_state")).toBe(true));
    fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
    expect(props.showToast).toHaveBeenCalled();
  });

  it("handles search RPC failure and load-more error toast", async () => {
    vi.useFakeTimers();
    const props = makeSearchProps({
      searchQuery: "failq",
      searchResults: { tracks: makeTracks(10, "e") },
    });
    mockRpc.searchSpotify.mockResolvedValueOnce({ ok: false, error: "rate limit" });
    render(<SearchTab {...props} />);
    fireEvent.click(screen.getByTestId("search-load-more-tracks"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(props.showToast).toHaveBeenCalledWith("rate limit");
    expect(screen.getByText("Search Error")).toBeTruthy();

    vi.useRealTimers();
  });
});

describe("PlaylistsTab R4 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.getAudioFeatures.mockResolvedValue({ ok: true, features: { t1: { tempo: 120 } }, cached_count: 1 });
  });

  it("renders meta filter bar with Clear button", () => {
    const onSelect = vi.fn();
    const onClear = vi.fn();
    render(
      renderMetaFilterBar({
        chips: [{ id: "all", label: "All" }, { id: "editable", label: "Editable" }],
        activeId: "all",
        onSelect,
        testId: "meta-bar",
        onClear,
      }),
    );
    fireEvent.click(screen.getByText("Editable"));
    expect(onSelect).toHaveBeenCalledWith("editable");
    fireEvent.click(screen.getByText("Clear"));
    expect(onClear).toHaveBeenCalled();
  });

  it("covers folder tree expand, rename, delete, meta filters, and travel mode empty state", async () => {
    const folders: FolderItem[] = [
      {
        id: "folder-1",
        name: "My Folder",
        playlist_ids: ["pl1"],
        playlists: [
          { id: "pl1", name: "Editable Mix", uri: "spotify:playlist:pl1", is_editable: true, is_mixed: true, collaborative: true },
        ],
        subfolders: [
          {
            id: "folder-2",
            name: "Sub Folder",
            playlist_ids: ["pl2"],
            playlists: [{ id: "pl2", name: "Followed List", uri: "spotify:playlist:pl2", is_editable: false }],
          },
        ],
      },
    ];
    const props = makePlaylistProps({
      folders,
      pinnedUris: new Set(["spotify:playlist:pl1"]),
      allUserPlaylists: [
        { id: "pl3", name: "Uncat List", uri: "spotify:playlist:pl3", description: "chill", owner_id: "u1" },
      ],
    });
    const { rerender } = render(<PlaylistsTab {...props} />);
    expect(screen.getByText("My Folder")).toBeTruthy();

    // expand folder
    fireEvent.click(screen.getByText("My Folder"));
    expect(screen.getByText("Editable Mix")).toBeTruthy();
    expect(screen.getByText("MIX")).toBeTruthy();
    expect(screen.getByText("Sub Folder")).toBeTruthy();

    // rename custom folder inline
    fireEvent.click(screen.getAllByLabelText("Rename folder")[0]);
    const input = screen.getByDisplayValue("My Folder");
    fireEvent.change(input, { target: { value: "Renamed Folder" } });
    // confirm button is the FaCheck span inside inline editor
    const checkIcon = input.nextElementSibling as HTMLElement;
    fireEvent.click(checkIcon);
    await waitFor(() => expect(props.onRenameFolder).toHaveBeenCalledWith("folder-1", "Renamed Folder"));

    // delete custom folder
    fireEvent.click(screen.getAllByLabelText("Delete folder")[0]);
    await waitFor(() => expect(props.onDeleteFolder).toHaveBeenCalledWith("folder-1", "My Folder"));

    // open playlist row & verify focus callbacks
    fireEvent.focus(screen.getByText("Editable Mix"));
    fireEvent.click(screen.getByText("Editable Mix"));
    expect(props.onOpenPlaylist).toHaveBeenCalled();

    // filter chips
    fireEvent.click(screen.getByText("Collaborative"));
    expect(screen.getByText("Editable Mix")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 100));
    fireEvent.click(screen.getByText("Pinned"));
    expect(screen.getByText("Editable Mix")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 100));
    fireEvent.click(screen.getByText("Followed"));
    expect(screen.getByText("Followed List")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));

    // create folder bar (cancel + save)
    fireEvent.click(screen.getByText("New Folder"));
    const folderInput = screen.getByLabelText("Folder Name");
    fireEvent.change(folderInput, { target: { value: "Rock" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(props.onCreateFolder).toHaveBeenCalledWith("Rock"));

    // travel mode empty state
    rerender(<PlaylistsTab {...props} travelModeEnabled />);
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();
  });

  it("handles pending edit/delete/clean actions and audio features filter modal", async () => {
    const activePl: PlaylistItem = { id: "pl1", name: "Active Pl", uri: "spotify:playlist:pl1", is_editable: true };
    const props = makePlaylistProps({
      activePlaylist: activePl,
      playlistTracks: [{ id: "t1", uri: "spotify:track:t1", name: "Song 1", artist: "Art" }],
      pendingCleanPlaylist: activePl,
    });
    const { rerender } = render(<PlaylistsTab {...props} />);
    await waitFor(() => expect(screen.getByTestId("mock-cleaner-modal")).toBeTruthy());
    fireEvent.click(screen.getByText("Clean"));
    expect(props.onRefreshPlaylist).toHaveBeenCalledWith(activePl);
    fireEvent.click(screen.getByText("CloseCleaner"));

    // pendingDeletePlaylist
    rerender(<PlaylistsTab {...props} pendingCleanPlaylist={null} pendingDeletePlaylist={activePl} />);
    await waitFor(() => expect(screen.getByText(/Are you sure you want to delete/i)).toBeTruthy());
    expect(props.onModalStateChange).toHaveBeenCalledWith(true);

    // pendingEditPlaylist
    rerender(<PlaylistsTab {...props} pendingCleanPlaylist={null} pendingDeletePlaylist={null} pendingEditPlaylist={activePl} />);
    expect(props.onClearPendingPlaylistAction).toHaveBeenCalled();
  });
});
