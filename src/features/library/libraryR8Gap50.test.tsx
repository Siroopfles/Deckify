import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { MutableRefObject } from "react";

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
  addEventListener: () => ({}),
  removeEventListener: () => {},
}));

const mockRpc = {
  getBrowseCategoryPlaylists: vi.fn(),
  getSearchBrowseCategories: vi.fn(),
  getDiscoveryFeed: vi.fn(),
  playAiDj: vi.fn(),
  getNewDrops: vi.fn(),
  refreshNewDrops: vi.fn(),
};

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getBrowseCategoryPlaylists: (...a: unknown[]) => mockRpc.getBrowseCategoryPlaylists(...a),
    getSearchBrowseCategories: (...a: unknown[]) => mockRpc.getSearchBrowseCategories(...a),
    getDiscoveryFeed: (...a: unknown[]) => mockRpc.getDiscoveryFeed(...a),
    playAiDj: (...a: unknown[]) => mockRpc.playAiDj(...a),
    getNewDrops: (...a: unknown[]) => mockRpc.getNewDrops(...a),
    refreshNewDrops: (...a: unknown[]) => mockRpc.refreshNewDrops(...a),
  },
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (p: Record<string, unknown>) => <div data-testid="deckify-image" data-src={String(p.src ?? "")} />,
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
            <div key={p.getItemKey ? p.getItemKey(item, idx) : idx}>{p.renderItem(item, idx)}</div>
          ))}
        </div>
      );
    }),
  };
});

import { renderIdleSearchView, useBrowseCategories, useCategoryDrillDown } from "./VoiceSearchLeaf";
import {
  PlaylistDeleteConfirmModal,
  PlaylistFormPanel,
  renderPlaylistDetailView,
  useGrabWiring,
} from "./PlaylistDetailView";
import { DiscoveryTab } from "./DiscoveryTab";
import { ArtistsTab } from "./ArtistsTab";
import { PodcastsTab } from "./PodcastsTab";
import type { SearchHandlers, SearchTabProps, useSearchController } from "./SearchTab";
import type {
  AlbumItem,
  ArtistItem,
  AudioBackend,
  EpisodeItem,
  OfflineDownloadItem,
  PlaylistItem,
  SearchBrowseCategory,
  ShowItem,
  TrackItem,
} from "../../contracts/types";

const sleep = (ms = 110) => new Promise((r) => setTimeout(r, ms));
const makeTrack = (id: string, extra: Partial<TrackItem> = {}): TrackItem => ({
  id, uri: `spotify:track:${id}`, name: `Track ${id}`, artist: `Artist ${id}`, duration_ms: 180000, ...extra,
});
const makeSearchCtrl = (o: Partial<ReturnType<typeof useSearchController>> = {}) =>
  ({
    searchQuery: "", searchTab: "all", setSearchTab: vi.fn(), searchResults: {},
    tileSearchMode: false, loadingSearch: false, searchError: null, sectionHasMore: {},
    loadingSection: null, searchHistory: [], handleSelectHistory: vi.fn(),
    removeHistoryItem: vi.fn(), clearHistory: vi.fn(), handleSelectTile: vi.fn(),
    handleLoadMoreSection: vi.fn(), ...o,
  }) as ReturnType<typeof useSearchController>;
const makeSearchProps = (o: Partial<SearchTabProps> = {}): SearchTabProps => ({
  onPlayTrack: vi.fn(), onToggleLike: vi.fn(), onOpenActions: vi.fn(),
  onOpenPlaylist: vi.fn(), onOpenArtist: vi.fn(), onOpenAlbum: vi.fn(),
  onOpenShow: vi.fn(), showToast: vi.fn(), onFocusHistoryPill: vi.fn(), onExitTravelMode: vi.fn(), ...o,
});
const makeHandlers = (): SearchHandlers => ({
  onPlayTrack: vi.fn(), onToggleLike: vi.fn(), onOpenActions: vi.fn(),
  onOpenPlaylist: vi.fn(), onOpenArtist: vi.fn(), onOpenAlbum: vi.fn(), onOpenShow: vi.fn(),
});

describe("VoiceSearchLeaf R8 gap closure", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.useRealTimers());

  it("covers useCategoryDrillDown open, query reset, error, reject, and close", async () => {
    const cat: SearchBrowseCategory = { id: "gaming", name: "Gaming", image_url: "https://img/g.png" };
    mockRpc.getBrowseCategoryPlaylists
      .mockResolvedValueOnce({ ok: true, playlists: [{ id: "p1", name: "Gaming Mix", uri: "spotify:playlist:p1" }] })
      .mockResolvedValueOnce({ ok: false, error: "denied" })
      .mockRejectedValueOnce(new Error("network fail"))
      .mockRejectedValueOnce("non-error");

    const { result, rerender } = renderHook(({ hasQuery }) => useCategoryDrillDown(hasQuery), {
      initialProps: { hasQuery: false },
    });

    await act(async () => { await result.current.handleOpenCategory(cat); });
    expect(result.current.selectedCategory?.id).toBe("gaming");
    expect(result.current.categoryPlaylists).toHaveLength(1);

    rerender({ hasQuery: true });
    await waitFor(() => expect(result.current.selectedCategory).toBeNull());
    rerender({ hasQuery: false });

    await act(async () => { await result.current.handleOpenCategory(cat); });
    expect(result.current.categoryError).toBe("denied");

    await act(async () => { await result.current.handleOpenCategory(cat); });
    expect(result.current.categoryError).toBe("network fail");

    await act(async () => { await result.current.handleOpenCategory(cat); });
    expect(result.current.categoryError).toBe("Failed to load category playlists.");

    act(() => { result.current.handleCloseCategory(); });
    expect(result.current.selectedCategory).toBeNull();
  });

  it("covers useBrowseCategories retries, travel mode, backend switch, and undefined/rejection", async () => {
    vi.useFakeTimers();
    mockRpc.getSearchBrowseCategories
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ ok: true, categories: [{ id: "c1", name: "Pop" }], retryable: true })
      .mockResolvedValueOnce({ ok: true, categories: [{ id: "c2", name: "Rock" }], retryable: false });

    const { result, rerender } = renderHook(
      ({ hasQuery, travelMode, backend }) => useBrowseCategories(hasQuery, travelMode, backend),
      { initialProps: { hasQuery: false, travelMode: true, backend: "librespot" } },
    );
    expect(result.current).toEqual([]);
    expect(mockRpc.getSearchBrowseCategories).not.toHaveBeenCalled();

    rerender({ hasQuery: false, travelMode: false, backend: "librespot" });
    await act(async () => { await Promise.resolve(); });

    rerender({ hasQuery: false, travelMode: false, backend: "spotify_client" });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current).toEqual([{ id: "c1", name: "Pop" }]);

    await act(async () => { vi.advanceTimersByTime(5000); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current).toEqual([{ id: "c2", name: "Rock" }]);
  });

  it("covers useBrowseCategories rejection path", async () => {
    mockRpc.getSearchBrowseCategories.mockRejectedValueOnce(new Error("boom"));
    const { result } = renderHook(() => useBrowseCategories(false, false, "librespot"));
    await waitFor(() => expect(mockRpc.getSearchBrowseCategories).toHaveBeenCalledTimes(1));
    expect(result.current).toEqual([]);
  });

  it("renders idle search view with history pills, mood grid, categories, and travel mode", () => {
    const ctrl = makeSearchCtrl({ searchHistory: ["ambient", "jazz"] });
    const props = makeSearchProps();
    const categories: SearchBrowseCategory[] = [
      { id: "c1", name: "Focus", image_url: "https://img/1.png" },
      { id: "c2", name: "Chill" }, { id: "", name: "Indie" }, { id: "c4", name: "Metal" },
    ];
    const openCategory = vi.fn();
    const drillDown = {
      selectedCategory: null, categoryPlaylists: [], loadingCategory: false,
      categoryError: null, handleOpenCategory: openCategory, handleCloseCategory: vi.fn(),
    };
    const { rerender } = render(
      renderIdleSearchView({ ctrl, props, browseCategories: categories, categoryDrillDown: drillDown, handlers: makeHandlers() }),
    );
    const ambient = screen.getByText("ambient");
    fireEvent.focus(ambient);
    fireEvent.blur(ambient);
    fireEvent.click(ambient);
    expect(ctrl.handleSelectHistory).toHaveBeenCalledWith("ambient");
    fireEvent.keyDown(ambient, { key: "Delete" });
    fireEvent.keyDown(ambient, { key: "x" });
    fireEvent.click(screen.getByLabelText("Remove jazz"));
    expect(ctrl.removeHistoryItem).toHaveBeenCalledWith("jazz");
    fireEvent.click(screen.getByText("Clear All"));
    expect(ctrl.clearHistory).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Focus"));
    expect(openCategory).toHaveBeenCalledWith(categories[0]);

    const downloads: Record<string, OfflineDownloadItem> = {
      p1: { uri: "spotify:playlist:p1", id: "p1", name: "Offline Mix", type: "playlist", offline_state: "downloaded", offline_progress: 100 },
    };
    rerender(renderIdleSearchView({
      ctrl, props: makeSearchProps({ travelModeEnabled: true, offlineDownloads: downloads }),
      browseCategories: [], categoryDrillDown: drillDown, handlers: makeHandlers(),
    }));
    expect(screen.getByText("Offline Mix")).toBeTruthy();
  });

  it("renders category drill-down loading, playlist rows, and empty search fallback", () => {
    const ctrl = makeSearchCtrl();
    const props = makeSearchProps();
    const cat: SearchBrowseCategory = { id: "gaming", name: "Gaming", image_url: "https://img/g.png" };
    const closeCategory = vi.fn();
    const dd = (o: Record<string, unknown>) => ({
      selectedCategory: cat, categoryPlaylists: [] as PlaylistItem[], loadingCategory: false,
      categoryError: null as string | null, handleOpenCategory: vi.fn(), handleCloseCategory: closeCategory, ...o,
    });
    const { rerender } = render(renderIdleSearchView({
      ctrl, props, browseCategories: [], categoryDrillDown: dd({ loadingCategory: true }), handlers: makeHandlers(),
    }));
    expect(screen.getByText("Gaming")).toBeTruthy();

    const pl1: PlaylistItem = { id: "pl1", name: "Boss Themes", uri: "spotify:playlist:pl1", image_url: "https://img/p.png", subtitle: "OST" };
    const pl2: PlaylistItem = { id: "pl2", name: "Indie Vibes", uri: "spotify:playlist:pl2", track_count: 12 };
    rerender(renderIdleSearchView({
      ctrl, props, browseCategories: [], categoryDrillDown: dd({ categoryPlaylists: [pl1, pl2] }), handlers: makeHandlers(),
    }));
    fireEvent.click(screen.getByText("Boss Themes"));
    expect(props.onOpenPlaylist).toHaveBeenCalledWith(pl1);
    expect(screen.getByText("12 tracks")).toBeTruthy();
    fireEvent.click(screen.getByText("Back to Browse"));
    expect(closeCategory).toHaveBeenCalledTimes(1);

    rerender(renderIdleSearchView({
      ctrl, props, browseCategories: [],
      categoryDrillDown: dd({ selectedCategory: { id: "rare", name: "Rare" }, categoryError: "Empty cat" }),
      handlers: makeHandlers(),
    }));
    expect(screen.getByText("Empty cat")).toBeTruthy();
    fireEvent.click(screen.getByText('Search "Rare" instead'));
    expect(ctrl.handleSelectTile).toHaveBeenCalledWith(expect.objectContaining({ id: "rare", query: "Rare" }));
  });
});

describe("PlaylistDetailView R8 gap closure", () => {
  beforeEach(() => vi.clearAllMocks());

  it("covers PlaylistFormPanel validation, error clearing, rejection, and cancel", async () => {
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error("save failed")).mockRejectedValueOnce("non-error");
    const onCancel = vi.fn();
    render(<PlaylistFormPanel title="Edit" submitLabel="Save" onSubmit={onSubmit} onCancel={onCancel} />);

    fireEvent.click(screen.getByText("Save"));
    expect(screen.getByTestId("playlist-form-error").textContent).toContain("cannot be empty");

    fireEvent.change(screen.getByLabelText("Playlist Name"), { target: { value: "My Mix" } });
    fireEvent.change(screen.getByLabelText("Description (Optional)"), { target: { value: "Desc" } });
    expect(screen.queryByTestId("playlist-form-error")).toBeNull();

    await sleep();
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(screen.getByTestId("playlist-form-error").textContent).toBe("save failed"));

    await sleep();
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() =>
      expect(screen.getByTestId("playlist-form-error").textContent).toBe("Failed to save playlist. Please try again."),
    );
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("covers PlaylistDeleteConfirmModal editable/unfollow, vgp_oncancel, and confirm", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();
    const { rerender } = render(
      <PlaylistDeleteConfirmModal
        playlist={{ id: "p1", name: "Owned", uri: "spotify:playlist:p1", is_editable: true }}
        onConfirm={onConfirm} onCancel={onCancel}
      />,
    );
    expect(screen.getByText("Delete Playlist")).toBeTruthy();
    act(() => {
      screen.getByTestId("playlist-delete-modal").dispatchEvent(new Event("vgp_oncancel", { bubbles: true, cancelable: true }));
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("playlist-delete-confirm"));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));

    rerender(
      <PlaylistDeleteConfirmModal
        playlist={{ id: "p2", name: "Followed", uri: "spotify:playlist:p2", is_editable: false }}
        onConfirm={onConfirm} onCancel={onCancel}
      />,
    );
    expect(screen.getByText("Unfollow Playlist")).toBeTruthy();
    fireEvent.click(screen.getByTestId("playlist-delete-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("covers useGrabWiring matching, guards, and grab state notifications", () => {
    const tracks = [makeTrack("t1", { _rowKey: "rk-1" }), makeTrack("t2", { _rowKey: "rk-2" })];
    const grabTriggerRef: MutableRefObject<((track: TrackItem) => void) | null> = { current: null };
    const grabCancelRef: MutableRefObject<(() => boolean) | null> = { current: null };
    const grabCommitRef: MutableRefObject<(() => Promise<void> | void) | null> = { current: null };
    const enterGrabMode = vi.fn();
    const onGrabStateChange = vi.fn();

    const { rerender } = renderHook(
      ({ editable, grabbedKey }: { editable: boolean; grabbedKey: string | null }) =>
        useGrabWiring({
          activePlaylist: { id: "p1", name: "Mix", uri: "spotify:playlist:p1", is_editable: editable },
          isTrackFilterActive: false, trackSortBy: "custom", stableTracks: tracks,
          grabTriggerRef, grabCancelRef, grabCommitRef,
          enterGrabMode, cancelGrab: vi.fn(() => true), commitGrab: vi.fn().mockResolvedValue(undefined),
          grabbedKey, onGrabStateChange,
        }),
      { initialProps: { editable: true, grabbedKey: "rk-1" as string | null } },
    );

    expect(onGrabStateChange).toHaveBeenCalledWith(true);
    grabTriggerRef.current?.(makeTrack("t2", { _rowKey: "rk-2" }));
    expect(enterGrabMode).toHaveBeenCalledWith("rk-2");
    grabTriggerRef.current?.(makeTrack("t1"));
    expect(enterGrabMode).toHaveBeenCalledWith("rk-1");
    rerender({ editable: false, grabbedKey: null as string | null });
    expect(onGrabStateChange).toHaveBeenCalledWith(false);
    grabTriggerRef.current?.(tracks[0]);
    expect(enterGrabMode).toHaveBeenCalledTimes(2);
  });

  it("renders PlaylistDetailView header controls, edit form, loading, and empty/filtered states", async () => {
    const activePlaylist: PlaylistItem = {
      id: "p1", name: "Chill Mix", uri: "spotify:playlist:p1",
      description: "<b>Lo-fi</b> beats", is_editable: true, is_mixed: true,
    };
    const onSmartShuffle = vi.fn();
    const onTogglePin = vi.fn();
    const onUpdatePlaylistDetails = vi.fn().mockResolvedValue(true);
    const onCancelEdit = vi.fn();
    const onResetAllFilters = vi.fn();
    const track = makeTrack("t1", { _rowKey: "rk1" });
    const baseArgs = {
      activePlaylist, playlistUri: "spotify:playlist:p1", playlistTracks: [track], stableTracks: [track],
      loadingContent: false, audioBackend: "spotify_client" as AudioBackend, mixingBusy: true,
      pinnedUris: new Set(["spotify:playlist:p1"]), trackFilter: "", trackMetaFilter: "all" as const,
      trackSortBy: "custom" as const, trackSortDir: "asc" as const,
      audioFilter: { bpmMin: 40, bpmMax: 220, energyMin: 0, energyMax: 100 },
      featuresById: {}, smartShuffleActive: true, smartShuffling: true, smartShuffleLabel: "Shuffling...",
      emptyFilteredLabel: "No matching tracks", resetFiltersLabel: "Reset filters",
      editingPlaylist: activePlaylist, grabbedKey: null,
      onTrackFilterChange: vi.fn(), onTrackMetaFilterChange: vi.fn(), onTrackSortChange: vi.fn(),
      onTrackSortDirToggle: vi.fn(), onOpenAudioFilter: vi.fn(), onResetAllFilters, onSmartShuffle,
      onClosePlaylist: vi.fn(), onPlayTrack: vi.fn(), onTogglePin, onToggleMix: vi.fn(),
      onToggleLike: vi.fn(), onOpenActions: vi.fn(), onStartEdit: vi.fn(), onCancelEdit,
      onUpdatePlaylistDetails, onRequestDelete: vi.fn(), onGamepadDirection: vi.fn(() => false),
      onGrabTrack: vi.fn(), onCommitGrab: vi.fn(), onRemovePlaylistTrack: vi.fn().mockResolvedValue(undefined),
      offlineDownloads: { p1: { uri: "spotify:playlist:p1", name: "Chill Mix", type: "playlist" as const, offline_state: "downloading" as const, offline_progress: 50 } },
      onToggleOfflineDownload: vi.fn(), emptyHeading: "Empty", emptyBody: "Add tracks",
    };

    const { rerender } = render(renderPlaylistDetailView(baseArgs));
    expect(screen.getByText("Lo-fi beats")).toBeTruthy();
    expect(screen.getByText("Processing...")).toBeTruthy();
    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    expect(onSmartShuffle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Unpin from QAM"));
    expect(onTogglePin).toHaveBeenCalled();
    fireEvent.click(screen.getByText("Save Details"));
    await waitFor(() => expect(onUpdatePlaylistDetails).toHaveBeenCalledWith("p1", "Chill Mix", "<b>Lo-fi</b> beats"));
    expect(onCancelEdit).toHaveBeenCalled();

    rerender(renderPlaylistDetailView({ ...baseArgs, editingPlaylist: null, trackFilter: "zzz" }));
    fireEvent.click(screen.getByTestId("playlist-filter-empty-reset"));
    expect(onResetAllFilters).toHaveBeenCalled();
    rerender(renderPlaylistDetailView({ ...baseArgs, loadingContent: true }));
    rerender(renderPlaylistDetailView({ ...baseArgs, stableTracks: [], playlistTracks: [], loadingContent: false, trackFilter: "" }));
    expect(screen.getByText("Empty")).toBeTruthy();
  });
});

describe("DiscoveryTab R8 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.getNewDrops.mockResolvedValue({ ok: true, releases: [], status: { scanning: false } });
    mockRpc.refreshNewDrops.mockResolvedValue({ ok: true, releases: [], status: { scanning: false } });
  });

  it("handles empty NewDrops, refresh button, empty Error messages, and fallback labels", async () => {
    const onOpenAlbum = vi.fn();
    mockRpc.getDiscoveryFeed.mockResolvedValue({
      ok: true, cdp_active: true, dj: { id: "dj1", name: "DJ", uri: "spotify:playlist:dj1" },
      made_for_you: [{ id: "m1", name: "Alb", uri: "spotify:album:m1", is_album: true }],
      blends: [{ id: "b1", name: "Bl", uri: "spotify:playlist:b1" }],
      top_tracks: [{ id: "t1", uri: "spotify:track:t1", name: "" }],
    });
    mockRpc.playAiDj.mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error(""));

    render(
      <DiscoveryTab
        onPlayTrack={vi.fn()} onOpenPlaylist={vi.fn()} onOpenAlbum={onOpenAlbum}
        onOpenArtist={vi.fn()} onOpenActions={vi.fn()} onFocusTrack={vi.fn()} onFocusCollection={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByTestId("discovery-card-ai-dj")).toBeTruthy());
    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    await waitFor(() => expect(screen.getByText("Failed to start AI DJ")).toBeTruthy());
    fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
    await waitFor(() => expect(screen.getByText("Failed to start AI DJ")).toBeTruthy());
    expect(screen.getByText("Unknown Track")).toBeTruthy();
    expect(screen.getByText("Album")).toBeTruthy();
    expect(screen.getByText("Blend")).toBeTruthy();

    mockRpc.refreshNewDrops.mockResolvedValueOnce({ ok: true, releases: [{ id: "", uri: "spotify:album:r1" }], status: { scanning: false } });
    fireEvent.click(screen.getByTestId("new-drops-refresh-btn"));
    await waitFor(() => expect(mockRpc.refreshNewDrops).toHaveBeenCalledWith(30));
    await waitFor(() => expect(screen.getByTestId("discovery-card-new-drop-0")).toBeTruthy());
    fireEvent.click(screen.getByTestId("discovery-card-new-drop-0"));
    expect(onOpenAlbum).toHaveBeenCalled();
  });
});

describe("ArtistsTab R8 gap closure", () => {
  it("covers list empty/fallback icon, detail view, load more, and artist radio", () => {
    const artistNoImg: ArtistItem = { id: "a1", name: "Synthwave" };
    const artistWithImg: ArtistItem = { id: "a2", name: "Retrowave", image_url: "https://img/a.png" };
    const album: AlbumItem = { id: "alb1", name: "Neon", artist: "Synthwave", uri: "spotify:album:alb1", image_url: "https://img/alb.png" };
    const onOpenArtist = vi.fn();
    const onCloseArtist = vi.fn();
    const onOpenAlbum = vi.fn();
    const onLoadMoreArtistTracks = vi.fn();
    const onStartArtistRadio = vi.fn();
    const base = {
      onOpenArtist, onCloseArtist, onOpenAlbum, onPlayTrack: vi.fn(),
      onToggleLike: vi.fn(), onOpenActions: vi.fn(), loadingContent: false,
    };

    const { rerender } = render(<ArtistsTab {...base} followedArtists={[]} activeArtist={null} artistTopTracks={[]} artistAlbums={[]} />);
    expect(screen.getByText("Followed Artists")).toBeTruthy();

    rerender(<ArtistsTab {...base} followedArtists={[artistNoImg, artistWithImg]} activeArtist={null} artistTopTracks={[]} artistAlbums={[]} />);
    fireEvent.click(screen.getByText("Synthwave"));
    expect(onOpenArtist).toHaveBeenCalledWith(artistNoImg);

    rerender(
      <ArtistsTab
        {...base} followedArtists={[artistNoImg]} activeArtist={artistWithImg}
        artistTopTracks={[makeTrack("top1")]} artistAlbums={[album]} artistAllTracks={[makeTrack("all1")]}
        hasMoreAllTracks loadingAllTracks={false}
        onLoadMoreArtistTracks={onLoadMoreArtistTracks} onStartArtistRadio={onStartArtistRadio}
      />,
    );
    fireEvent.click(screen.getByText("Start Artist Radio"));
    expect(onStartArtistRadio).toHaveBeenCalledWith(artistWithImg);
    fireEvent.click(screen.getByText("Neon"));
    expect(onOpenAlbum).toHaveBeenCalledWith(album);
    fireEvent.click(screen.getByText("Load More Tracks"));
    expect(onLoadMoreArtistTracks).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("← Back (B)"));
    expect(onCloseArtist).toHaveBeenCalledTimes(1);

    rerender(
      <ArtistsTab
        {...base} followedArtists={[]} activeArtist={artistNoImg}
        artistTopTracks={[]} artistAlbums={[]} artistAllTracks={[]}
        hasMoreAllTracks loadingAllTracks onLoadMoreArtistTracks={onLoadMoreArtistTracks}
      />,
    );
    expect(screen.getByText("Loading more tracks...")).toBeTruthy();
  });
});

describe("PodcastsTab R8 gap closure", () => {
  it("covers episode progress states, offline download toggle, filters, show detail, and travel mode empty", () => {
    const showNoImg: ShowItem = { id: "s1", name: "Tech Cast", uri: "spotify:show:s1", publisher: "Pub", total_episodes: 5 };
    const showWithImg: ShowItem = { id: "s2", name: "News Cast", uri: "spotify:show:s2", image_url: "https://img/s.png" };
    const epPlayed: EpisodeItem = { id: "e1", name: "Done Ep", uri: "spotify:episode:e1", show_name: "Tech Cast", fully_played: true, duration_ms: 60000 };
    const epResume: EpisodeItem = { id: "e2", name: "Half Ep", uri: "spotify:episode:e2", show_name: "Tech Cast", resume_position_ms: 30000, duration_ms: 60000 };
    const epZeroDur: EpisodeItem = { id: "e3", name: "Zero Ep", uri: "spotify:episode:e3", show_name: "Tech Cast", resume_position_ms: 1000, duration_ms: 0 };
    const onPlayTrack = vi.fn();
    const onCloseShow = vi.fn();
    const offlineDownloads: Record<string, OfflineDownloadItem> = {
      s1: { uri: "spotify:show:s1", name: "Tech Cast", type: "show", offline_state: "downloading", offline_progress: 60 },
    };

    const { rerender } = render(
      <PodcastsTab
        savedShows={[showNoImg, showWithImg]} savedEpisodes={[epPlayed, epResume, epZeroDur]}
        onPlayTrack={onPlayTrack} offlineDownloads={offlineDownloads} onToggleOfflineDownload={vi.fn()}
      />,
    );
    expect(screen.getByText("Played")).toBeTruthy();
    fireEvent.click(screen.getAllByText("Tech Cast")[0]);
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:show:s1");

    fireEvent.click(screen.getByText("In Progress"));
    expect(screen.queryByText("Done Ep")).toBeNull();
    expect(screen.getByText("Half Ep")).toBeTruthy();

    rerender(
      <PodcastsTab savedShows={[showNoImg]} savedEpisodes={[epPlayed]} onPlayTrack={onPlayTrack} travelModeEnabled offlineDownloads={offlineDownloads} />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();

    rerender(
      <PodcastsTab
        savedShows={[showNoImg]} savedEpisodes={[]} activeShow={showNoImg} showEpisodes={[]}
        loadingShowEpisodes={false} onPlayTrack={onPlayTrack} onCloseShow={onCloseShow}
        offlineDownloads={offlineDownloads} onToggleOfflineDownload={vi.fn()}
      />,
    );
    expect(screen.getByText("Tech Cast")).toBeTruthy();
    fireEvent.click(screen.getByText("Back to Podcasts"));
    expect(onCloseShow).toHaveBeenCalledTimes(1);
  });
});
