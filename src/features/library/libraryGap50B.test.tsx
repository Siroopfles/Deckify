import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockToast = vi.fn();
const eventListeners: Record<string, Array<(payload: unknown) => void>> = {};
vi.mock("@decky/api", () => ({
  toaster: { toast: (...args: unknown[]) => mockToast(...args) },
  callable: () => async () => ({}),
  addEventListener: (name: string, cb: (payload: unknown) => void) => {
    eventListeners[name] = eventListeners[name] || [];
    eventListeners[name].push(cb);
    return { name, cb };
  },
  removeEventListener: (name: string, token: { cb?: (payload: unknown) => void }) => {
    if (!eventListeners[name]) return;
    eventListeners[name] = eventListeners[name].filter((fn) => fn !== token.cb);
  },
}));

const mockRpc = {
  getPlaylists: vi.fn(),
  getSavedAlbums: vi.fn(),
  searchSpotify: vi.fn(),
  scanPlaylistIssues: vi.fn(),
  cleanPlaylistTracks: vi.fn(),
  undoPlaylistClean: vi.fn(),
  getDiscoveryFeed: vi.fn(),
  playAiDj: vi.fn(),
  getNewDrops: vi.fn(),
  refreshNewDrops: vi.fn(),
  getAudioFeatures: vi.fn(),
  getVoiceSearchStatus: vi.fn(),
  startVoiceSearch: vi.fn(),
  stopVoiceSearch: vi.fn(),
  getBrowseCategories: vi.fn(),
  getCategoryPlaylists: vi.fn(),
};
vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getPlaylists: (...args: unknown[]) => mockRpc.getPlaylists(...args),
    getSavedAlbums: (...args: unknown[]) => mockRpc.getSavedAlbums(...args),
    searchSpotify: (...args: unknown[]) => mockRpc.searchSpotify(...args),
    scanPlaylistIssues: (...args: unknown[]) => mockRpc.scanPlaylistIssues(...args),
    cleanPlaylistTracks: (...args: unknown[]) => mockRpc.cleanPlaylistTracks(...args),
    undoPlaylistClean: (...args: unknown[]) => mockRpc.undoPlaylistClean(...args),
    getDiscoveryFeed: (...args: unknown[]) => mockRpc.getDiscoveryFeed(...args),
    playAiDj: (...args: unknown[]) => mockRpc.playAiDj(...args),
    getNewDrops: (...args: unknown[]) => mockRpc.getNewDrops(...args),
    refreshNewDrops: (...args: unknown[]) => mockRpc.refreshNewDrops(...args),
    getAudioFeatures: (...args: unknown[]) => mockRpc.getAudioFeatures(...args),
    getVoiceSearchStatus: (...args: unknown[]) => mockRpc.getVoiceSearchStatus(...args),
    startVoiceSearch: (...args: unknown[]) => mockRpc.startVoiceSearch(...args),
    stopVoiceSearch: (...args: unknown[]) => mockRpc.stopVoiceSearch(...args),
    getBrowseCategories: (...args: unknown[]) => mockRpc.getBrowseCategories(...args),
    getCategoryPlaylists: (...args: unknown[]) => mockRpc.getCategoryPlaylists(...args),
  },
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

import { PlaylistPickerModal } from "./PlaylistPickerModal";
import {
  PlaylistCleanerModal,
  collectSelectedCleanerItems,
  normalizeDeadTracks,
  normalizeDuplicates,
  parseValidPosition,
} from "./PlaylistCleanerModal";
import { DiscoveryTab, getGreetingForHour, stripHtmlTags } from "./DiscoveryTab";
import { PlaylistsTab } from "./PlaylistsTab";
import {
  SearchTab,
  SearchResultsView,
  buildOfflineSearchResults,
  renderTileIcon,
  GAMING_MOOD_TILES,
} from "./SearchTab";
import { FolderItem, OfflineDownloadItem, PlaylistItem, TrackItem } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

function makePlaylist(id: string, overrides: Partial<PlaylistItem> = {}): PlaylistItem {
  return {
    id,
    name: `Playlist ${id}`,
    uri: `spotify:playlist:${id}`,
    track_count: 5,
    is_editable: true,
    ...overrides,
  };
}

function makeTrack(id: string, overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id,
    name: `Track ${id}`,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    uri: `spotify:track:${id}`,
    duration_ms: 180000,
    ...overrides,
  };
}

describe("PlaylistPickerModal gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getPlaylists.mockResolvedValue({ ok: true, playlists: [makePlaylist("p1")] });
    mockRpc.getSavedAlbums.mockResolvedValue({ ok: true, albums: [{ id: "a1", name: "Alb 1", artist: "Art", uri: "spotify:album:a1" }] });
    mockRpc.searchSpotify.mockResolvedValue({ ok: true, playlists: [makePlaylist("sp1")], albums: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("loads playlists, switches to albums and search tabs, picks an item, and handles closed state", async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(<PlaylistPickerModal isOpen={false} onSelect={onSelect} onClose={onClose} />);
    expect(screen.queryByText("Select Soundtrack Music")).toBeNull();

    rerender(<PlaylistPickerModal isOpen onSelect={onSelect} onClose={onClose} />);
    expect(await screen.findByText("Playlist p1")).toBeTruthy();

    fireEvent.click(screen.getByText("My Albums"));
    expect(await screen.findByText("Alb 1")).toBeTruthy();

    fireEvent.click(screen.getByText("Spotify Search"));
    expect(screen.getByText("Type to search Spotify.")).toBeTruthy();

    vi.useFakeTimers();
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "synth" } });
    await act(async () => {
      vi.advanceTimersByTime(350);
    });
    expect(mockRpc.searchSpotify).toHaveBeenCalledWith("synth", "playlist,album", 20);
    vi.useRealTimers();

    fireEvent.click(await screen.findByText("Playlist sp1"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("PlaylistCleanerModal gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
  });

  it("normalizes duplicates/dead tracks and collects selected items", () => {
    expect(parseValidPosition(0)).toBe(0);
    expect(parseValidPosition(-1)).toBeNull();
    expect(parseValidPosition("1")).toBeNull();
    expect(normalizeDuplicates("bad")).toEqual([]);
    expect(normalizeDeadTracks("bad")).toEqual([]);

    const dups = normalizeDuplicates([
      null,
      { position: -1, uri: "u" },
      { position: 1, uri: "spotify:track:1", name: "Dup 1", artist: "A", match_type: "fuzzy", keep_position: 0 },
    ]);
    expect(dups).toHaveLength(1);
    expect(dups[0].match_type).toBe("fuzzy");

    const dead = normalizeDeadTracks([
      { position: 2, uri: "spotify:track:2", name: "Dead 2", artist: "B", reason: "region_locked", is_local: false },
      { position: 3, uri: "spotify:local:3", name: "Local 3", artist: "C", reason: "missing", is_local: true },
    ]);
    expect(dead).toHaveLength(2);
    expect(dead[0].selected).toBe(false);

    const collected = collectSelectedCleanerItems(
      dups,
      dead,
      new Set(["1:spotify:track:1"]),
      new Set(["2:spotify:track:2", "3:spotify:local:3"]),
    );
    expect(collected).toEqual([
      { uri: "spotify:track:1", position: 1 },
      { uri: "spotify:track:2", position: 2 },
    ]);
  });

  it("scans, toggles fuzzy/keep/dead tab, shows errors, and cleans with undo callback", async () => {
    mockRpc.scanPlaylistIssues.mockResolvedValue({
      ok: true,
      snapshot_id: "snap1",
      duplicates: [{ position: 1, uri: "spotify:track:d1", name: "Dup", artist: "Art", duration_ms: 1000, match_type: "exact", selected: true }],
      dead_tracks: [{ position: 2, uri: "spotify:track:dead1", name: "Dead", artist: "Art2", duration_ms: 1000, reason: "region_locked", is_local: false }],
    });
    mockRpc.cleanPlaylistTracks.mockResolvedValue({ ok: true, removed_count: 1, undo_id: "undo1" });
    mockRpc.undoPlaylistClean.mockResolvedValue({ ok: true, restored_count: 1 });
    const onClose = vi.fn();
    const onCleaned = vi.fn();

    render(<PlaylistCleanerModal playlistId="p1" playlistName="My List" onClose={onClose} onCleaned={onCleaned} />);
    expect(await screen.findByText("Dup")).toBeTruthy();
    fireEvent.click(screen.getByTestId("cleaner-fuzzy-toggle"));
    fireEvent.click(screen.getByTestId("cleaner-keep-toggle"));
    fireEvent.click(screen.getByTestId("cleaner-tab-dead"));
    expect(await screen.findByTestId("cleaner-dead-warning")).toBeTruthy();
    fireEvent.click(await screen.findByText("Dead"));

    fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    await waitFor(() => expect(mockRpc.cleanPlaylistTracks).toHaveBeenCalled());
    expect(onCleaned).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    const toastArg = mockToast.mock.calls[0][0] as { onClick?: () => void };
    if (toastArg.onClick) {
      toastArg.onClick();
      await waitFor(() => expect(mockRpc.undoPlaylistClean).toHaveBeenCalledWith("undo1"));
    }
  });
});

describe("DiscoveryTab gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getNewDrops.mockResolvedValue({ ok: false, releases: [], status: { rate_limited: true } });
    mockRpc.refreshNewDrops.mockResolvedValue({ ok: true, releases: [], status: {} });
  });

  it("covers greeting and stripHtmlTags helpers", () => {
    expect(getGreetingForHour(8)).toBe("Good morning");
    expect(getGreetingForHour(14)).toBe("Good afternoon");
    expect(getGreetingForHour(22)).toBe("Good evening");
    expect(stripHtmlTags("")).toBe("");
    expect(stripHtmlTags("<b>Rock &amp; Roll</b> &#39;99")).toBe("Rock & Roll '99");
  });

  it("renders stale banner, AI DJ card, blends, reauth cards, and new drops", async () => {
    mockRpc.getDiscoveryFeed.mockResolvedValue({
      ok: true,
      rate_limited: true,
      stale: true,
      cdp_active: true,
      needs_reauth: true,
      made_for_you_fallback: true,
      dj: { id: "dj", name: "DJ X", uri: "spotify:playlist:dj", subtitle: "Vibe" },
      made_for_you: [{ id: "m1", name: "Mix 1", uri: "spotify:album:m1", is_album: true, subtitle: "<i>Sub</i>" }],
      blends: [{ id: "b1", name: "Blend 1", uri: "spotify:playlist:b1" }],
      top_tracks: [],
      top_artists: [],
      new_releases: [{ id: "nr1", name: "NR 1", artist: "Art", uri: "spotify:album:nr1" }],
    });
    mockRpc.playAiDj.mockResolvedValue({ ok: true });
    const onOpenAlbum = vi.fn();
    const onOpenPlaylist = vi.fn();
    const onReauthenticate = vi.fn();

    render(
      <DiscoveryTab
        travelModeEnabled
        onPlayTrack={vi.fn()}
        onOpenPlaylist={onOpenPlaylist}
        onOpenAlbum={onOpenAlbum}
        onOpenArtist={vi.fn()}
        onOpenActions={vi.fn()}
        onFocusTrack={vi.fn()}
        onFocusCollection={vi.fn()}
        onReauthenticate={onReauthenticate}
      />,
    );

    expect(await screen.findByTestId("discovery-stale-banner")).toBeTruthy();
    expect(screen.getByTestId("discovery-heading-made-for-you").textContent).toBe("Jump Back In");
    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    await waitFor(() => expect(mockRpc.playAiDj).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("discovery-card-mix-0"));
    expect(onOpenAlbum).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("discovery-card-blend-0"));
    expect(onOpenPlaylist).toHaveBeenCalled();
    fireEvent.click(screen.getAllByTestId("discovery-reauth-btn")[0]);
    expect(onReauthenticate).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("discovery-pill-short_term"));
    await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledWith("short_term", false));
  });

  it("renders rate limited empty state", async () => {
    mockRpc.getDiscoveryFeed.mockResolvedValue({ ok: true, rate_limited: true });
    render(
      <DiscoveryTab
        onPlayTrack={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenActions={vi.fn()}
        onFocusTrack={vi.fn()}
        onFocusCollection={vi.fn()}
      />,
    );
    expect(await screen.findByTestId("discovery-empty-state")).toBeTruthy();
    expect(screen.getByText("Rate limited")).toBeTruthy();
  });
});

describe("PlaylistsTab gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getAudioFeatures.mockResolvedValue({ ok: true, features: {}, cached_count: 0 });
  });

  it("expands folders, filters playlists, creates/renames/deletes folder, and creates playlist", async () => {
    const onCreateFolder = vi.fn().mockResolvedValue(undefined);
    const onRenameFolder = vi.fn().mockResolvedValue(undefined);
    const onDeleteFolder = vi.fn().mockResolvedValue(undefined);
    const onCreatePlaylist = vi.fn().mockResolvedValue(undefined);
    const folder: FolderItem = {
      id: "folder-1",
      name: "Gaming",
      playlist_ids: ["p1"],
      playlists: [makePlaylist("p1", { is_mixed: true, image_url: "https://img/p1.jpg" })],
      subfolders: [],
    };
    const uncat = makePlaylist("p2", { is_editable: false, collaborative: true });

    render(
      <PlaylistsTab
        folders={[folder]}
        allUserPlaylists={[folder.playlists[0], uncat]}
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
      />,
    );

    fireEvent.click(screen.getByText("Gaming"));
    expect(screen.getByText("MIX")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Delete folder"));
    expect(onDeleteFolder).toHaveBeenCalledWith("folder-1", "Gaming");

    fireEvent.click(screen.getByText("Collaborative"));
    expect(screen.getByText("Playlist p2")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));

    fireEvent.click(screen.getByText("New Folder"));
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[inputs.length - 1], { target: { value: "Chill" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(onCreateFolder).toHaveBeenCalledWith("Chill"));

    fireEvent.click(screen.getByText("New Playlist"));
    expect(screen.getByTestId("playlist-form-panel")).toBeTruthy();
  });

  it("renders travel mode empty state when no offline playlists exist", () => {
    render(
      <PlaylistsTab
        folders={[]}
        allUserPlaylists={[makePlaylist("p1")]}
        activePlaylist={null}
        playlistTracks={[]}
        loadingContent={false}
        audioBackend="librespot"
        mixingBusy={false}
        travelModeEnabled
        offlineDownloads={{}}
        onOpenPlaylist={vi.fn()}
        onClosePlaylist={vi.fn()}
        onPlayTrack={vi.fn()}
        onToggleMix={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onCreatePlaylist={vi.fn()}
        onCreateFolder={vi.fn()}
        onRenameFolder={vi.fn()}
        onDeleteFolder={vi.fn()}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();
  });
});

describe("SearchTab gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getVoiceSearchStatus.mockResolvedValue({ enabled: true, available: true, state: "idle" });
    mockRpc.getBrowseCategories.mockResolvedValue({ ok: true, categories: [] });
    mockRpc.getCategoryPlaylists.mockResolvedValue({ ok: true, playlists: [] });
    mockRpc.startVoiceSearch.mockResolvedValue({ ok: true });
    mockRpc.stopVoiceSearch.mockResolvedValue({ ok: true });
  });

  it("covers buildOfflineSearchResults and renderTileIcon for all mood tiles", () => {
    for (const tile of GAMING_MOOD_TILES) {
      expect(renderTileIcon(tile.id)).toBeTruthy();
    }
    const downloads: Record<string, OfflineDownloadItem> = {
      p: { id: "p1", uri: "spotify:playlist:p1", name: "Synth Mix", type: "playlist", offline_state: "downloaded" } as unknown as OfflineDownloadItem,
      a: { id: "a1", uri: "spotify:album:a1", name: "Synth Album", type: "album", offline_state: "downloaded" } as unknown as OfflineDownloadItem,
      s: { id: "s1", uri: "spotify:show:s1", name: "Synth Show", type: "show", offline_state: "downloaded" } as unknown as OfflineDownloadItem,
      e: { id: "e1", uri: "spotify:episode:e1", name: "Synth Ep", type: "episode", offline_state: "downloaded" } as unknown as OfflineDownloadItem,
      d: { id: "d1", uri: "spotify:playlist:d1", name: "Synth Pending", type: "playlist", offline_state: "downloading" } as unknown as OfflineDownloadItem,
    };
    const res = buildOfflineSearchResults("synth", downloads);
    expect(res.playlists).toHaveLength(1);
    expect(res.albums).toHaveLength(1);
    expect(res.shows).toHaveLength(1);
    expect(res.episodes).toHaveLength(1);
  });

  it("renders SearchResultsView podcasts, episodes, error, empty, and load more", () => {
    const onLoadMoreSection = vi.fn();
    const onOpenShow = vi.fn();
    const { rerender } = render(
      <SearchResultsView
        searchQuery="pod"
        searchTab="all"
        onSearchTabChange={vi.fn()}
        searchResults={{
          shows: [{ id: "sh1", name: "Pod 1", publisher: "Pub", uri: "spotify:show:sh1" }],
          episodes: [{ id: "ep1", name: "Ep 1", show_name: "Pod 1", uri: "spotify:episode:ep1", duration_ms: 60000 }],
          tracks: [makeTrack("t1")],
          playlists: [makePlaylist("p1")],
          artists: [{ id: "ar1", name: "Art 1" }],
          albums: [{ id: "al1", name: "Alb 1", artist: "Art 1", uri: "spotify:album:al1" }],
        }}
        tileSearchMode
        loadingSearch={false}
        sectionHasMore={{ podcasts: true }}
        loadingSection={null}
        onLoadMoreSection={onLoadMoreSection}
        handlers={{
          onPlayTrack: vi.fn(),
          onToggleLike: vi.fn(),
          onOpenActions: vi.fn(),
          onOpenPlaylist: vi.fn(),
          onOpenArtist: vi.fn(),
          onOpenAlbum: vi.fn(),
          onOpenShow,
        }}
      />,
    );
    fireEvent.click(screen.getByText("Pod 1"));
    expect(onOpenShow).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("search-load-more-podcasts"));
    expect(onLoadMoreSection).toHaveBeenCalledWith("podcasts");

    rerender(
      <SearchResultsView
        searchQuery="err"
        searchTab="all"
        onSearchTabChange={vi.fn()}
        searchResults={{}}
        tileSearchMode={false}
        loadingSearch={false}
        searchError="Network down"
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
    expect(screen.getByText("Network down")).toBeTruthy();
  });

  it("handles SearchTab voice search button and voice_search_state events", async () => {
    const showToast = vi.fn();
    render(
      <SearchTab
        showToast={showToast}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenPlaylist={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
      />,
    );
    const mic = await screen.findByTestId("voice-search-mic-btn");
    await waitFor(() => expect(mockRpc.getVoiceSearchStatus).toHaveBeenCalled());
    await waitFor(() => expect(mic.getAttribute("aria-label")?.toLowerCase()).not.toContain("unavailable"));
    fireEvent.click(mic);
    await waitFor(() => expect(mockRpc.startVoiceSearch).toHaveBeenCalledWith("ui"));

    act(() => {
      for (const cb of eventListeners["voice_search_state"] || []) {
        cb({ state: "listening" });
      }
    });
    expect(screen.getByTestId("voice-search-status-bar")).toBeTruthy();
    fireEvent.click(screen.getByTestId("voice-search-status-bar"));
    await waitFor(() => expect(mockRpc.stopVoiceSearch).toHaveBeenCalled());
  });
});
