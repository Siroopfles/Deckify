import React, { useRef } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { AlbumItem, OfflineDownloadItem, PlaylistItem, SearchBrowseCategory, TrackItem } from "../../contracts/types";
import type { SearchHandlers, SearchTabProps } from "./SearchTab";

const { mockRpc, mockToasterToast, mockAddEventListener, mockRemoveEventListener } = vi.hoisted(() => ({
  mockRpc: {
    getBrowseCategoryPlaylists: vi.fn(),
    getSearchBrowseCategories: vi.fn(),
    smartShufflePlaylist: vi.fn(),
    getAudioFeatures: vi.fn(),
    searchSpotify: vi.fn(),
  },
  mockToasterToast: vi.fn(),
  mockAddEventListener: vi.fn(() => vi.fn()),
  mockRemoveEventListener: vi.fn(),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (p: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, p as Parameters<typeof base.DropdownItem>[0]),
  };
});

vi.mock("@decky/api", () => ({
  toaster: { toast: mockToasterToast },
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy({}, {
    get: (_t, prop: string | symbol) => {
      if (typeof prop === "symbol" || prop === "then") return undefined;
      if (prop in mockRpc) return (...a: unknown[]) => (mockRpc as Record<string, (...x: unknown[]) => unknown>)[prop](...a);
      return vi.fn().mockResolvedValue({ ok: true });
    },
  }),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (p: { src?: string }) => <div data-testid="deckify-image" data-src={String(p.src ?? "")} />,
}));

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: React.forwardRef(function MockVL(
    p: {
      items: unknown[];
      renderItem: (item: unknown, idx: number, focused: boolean) => React.ReactNode;
      emptyState?: React.ReactNode;
      getItemKey?: (item: unknown, idx: number) => React.Key;
    },
    _ref: React.ForwardedRef<unknown>,
  ) {
    if (!p.items.length) return <>{p.emptyState ?? null}</>;
    return (
      <div data-testid="mock-virtual-list">
        {p.items.map((item, idx) => (
          <div key={p.getItemKey ? p.getItemKey(item, idx) : idx}>{p.renderItem(item, idx, false)}</div>
        ))}
      </div>
    );
  }),
}));

import { renderIdleSearchView, useBrowseCategories, useCategoryDrillDown } from "./VoiceSearchLeaf";
import {
  PlaylistDeleteConfirmModal,
  PlaylistFormPanel,
  renderPlaylistDetailView,
  useGrabWiring,
} from "./PlaylistDetailView";
import { LikedSongsTab } from "./LikedSongsTab";
import { AlbumsTab } from "./AlbumsTab";
import { setUiLanguage } from "../../i18n";
import { DEFAULT_AUDIO_FILTER, resetSessionTrackSort } from "../../shared/components/TrackFilterSortBar";

const abortErr = () => Object.assign(new Error("aborted"), { name: "AbortError" });
const baseCat: SearchBrowseCategory = { id: "cat-1", name: "Gaming", image_url: "https://i.scdn.co/cat" };
const basePlaylist: PlaylistItem = {
  id: "pl-1",
  name: "Boss Themes",
  uri: "spotify:playlist:pl-1",
  track_count: 12,
  description: "<b>Epic</b> battles",
  image_url: "https://i.scdn.co/pl1",
  is_editable: true,
  is_mixed: false,
};
const baseAlbum: AlbumItem = {
  id: "alb-1",
  name: "Discovery",
  artist: "Daft Punk",
  uri: "spotify:album:alb-1",
  track_count: 14,
  image_url: "https://i.scdn.co/alb1",
};
const tRow: TrackItem = { id: "t1", name: "Track One", artist: "Art", uri: "spotify:track:t1", _rowKey: "rk-1" };

const makeSearchCtrl = (overrides: Record<string, unknown> = {}) => ({
  searchTab: "all", setSearchTab: vi.fn(), handleLoadMoreSection: vi.fn(),
  searchHistory: ["lofi", "synthwave"], handleSelectHistory: vi.fn(),
  removeHistoryItem: vi.fn(), clearHistory: vi.fn(), handleSelectTile: vi.fn(),
  ...overrides,
}) as unknown as Parameters<typeof renderIdleSearchView>[0]["ctrl"];

const makeSearchProps = (overrides: Partial<SearchTabProps> = {}): SearchTabProps => ({
  onOpenPlaylist: vi.fn(), onFocusHistoryPill: vi.fn(),
  travelModeEnabled: false, offlineDownloads: {},
  ...overrides,
}) as unknown as SearchTabProps;

const makeSearchHandlers = (): SearchHandlers => ({
  onPlayTrack: vi.fn(), onToggleLike: vi.fn(), onOpenActions: vi.fn(),
  onOpenPlaylist: vi.fn(), onOpenAlbum: vi.fn(), onOpenArtist: vi.fn(), onOpenShow: vi.fn(),
}) as unknown as SearchHandlers;

const makeDetailProps = (overrides: Record<string, unknown> = {}) => ({
  activePlaylist: basePlaylist, playlistUri: basePlaylist.uri,
  playlistTracks: [tRow], stableTracks: [tRow], loadingContent: false,
  audioBackend: "spotify_client", mixingBusy: false,
  trackFilter: "", trackMetaFilter: "all", trackSortBy: "custom", trackSortDir: "asc",
  audioFilter: DEFAULT_AUDIO_FILTER, featuresById: {},
  smartShuffleActive: false, smartShuffling: false, smartShuffleLabel: "Smart Shuffle",
  emptyFilteredLabel: "No matching tracks", resetFiltersLabel: "Reset filters",
  editingPlaylist: null, grabbedKey: null,
  onTrackFilterChange: vi.fn(), onTrackMetaFilterChange: vi.fn(),
  onTrackSortChange: vi.fn(), onTrackSortDirToggle: vi.fn(),
  onOpenAudioFilter: vi.fn(), onResetAllFilters: vi.fn(), onSmartShuffle: vi.fn(),
  onClosePlaylist: vi.fn(), onPlayTrack: vi.fn(), onTogglePin: vi.fn(),
  onToggleMix: vi.fn(), onToggleLike: vi.fn(), onOpenActions: vi.fn(),
  onStartEdit: vi.fn(), onCancelEdit: vi.fn(),
  onUpdatePlaylistDetails: vi.fn().mockResolvedValue(true),
  onRequestDelete: vi.fn(), onGamepadDirection: vi.fn(() => false),
  onGrabTrack: vi.fn(), onCommitGrab: vi.fn(),
  onRemovePlaylistTrack: vi.fn().mockResolvedValue(undefined),
  emptyHeading: "Nothing here yet", emptyBody: "Add tracks to get started.",
  ...overrides,
}) as unknown as Parameters<typeof renderPlaylistDetailView>[0];

function mockNowStepper(start: number) {
  let now = start;
  return vi.spyOn(Date, "now").mockImplementation(() => (now += 200));
}

describe("VoiceSearchLeaf gap50 (R15)", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useRealTimers(); setUiLanguage("en"); });
  afterEach(() => { vi.useRealTimers(); });

  it("useCategoryDrillDown handles success, hasQuery reset, invalid responses, errors, and abort", async () => {
    mockRpc.getBrowseCategoryPlaylists.mockResolvedValueOnce({ ok: true, playlists: [basePlaylist] });
    const { result, rerender } = renderHook(({ hasQuery }) => useCategoryDrillDown(hasQuery), {
      initialProps: { hasQuery: false },
    });

    await act(async () => { await result.current.handleOpenCategory(baseCat); });
    expect(result.current.categoryPlaylists).toHaveLength(1);

    rerender({ hasQuery: true });
    expect(result.current.selectedCategory).toBeNull();

    rerender({ hasQuery: false });
    mockRpc.getBrowseCategoryPlaylists.mockResolvedValueOnce({ ok: false, error: "Custom fail" });
    await act(async () => { await result.current.handleOpenCategory(baseCat); });
    expect(result.current.categoryError).toBe("Custom fail");

    mockRpc.getBrowseCategoryPlaylists.mockResolvedValueOnce({ ok: false });
    await act(async () => { await result.current.handleOpenCategory(baseCat); });
    expect(result.current.categoryError).toBe("No playlists found for this category.");

    mockRpc.getBrowseCategoryPlaylists.mockRejectedValueOnce(new Error("Network down"));
    await act(async () => { await result.current.handleOpenCategory(baseCat); });
    expect(result.current.categoryError).toBe("Network down");

    mockRpc.getBrowseCategoryPlaylists.mockRejectedValueOnce("non-error");
    await act(async () => { await result.current.handleOpenCategory(baseCat); });
    expect(result.current.categoryError).toBe("Failed to load category playlists.");

    mockRpc.getBrowseCategoryPlaylists.mockRejectedValueOnce(abortErr());
    await act(async () => { await result.current.handleOpenCategory(baseCat); });

    let resolveFirst!: (v: unknown) => void;
    mockRpc.getBrowseCategoryPlaylists.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }));
    mockRpc.getBrowseCategoryPlaylists.mockResolvedValueOnce({ ok: true, playlists: [basePlaylist] });
    await act(async () => {
      const p1 = result.current.handleOpenCategory({ id: "old", name: "Old" });
      const p2 = result.current.handleOpenCategory(baseCat);
      resolveFirst({ ok: true, playlists: [] });
      await Promise.all([p1, p2]);
    });
    expect(result.current.selectedCategory?.id).toBe("cat-1");
    act(() => result.current.handleCloseCategory());
    expect(result.current.selectedCategory).toBeNull();
  });

  it("useBrowseCategories handles ok, undefined promise, retryable, errors, backend switch, and guards", async () => {
    vi.useFakeTimers();
    mockRpc.getSearchBrowseCategories.mockReturnValueOnce(undefined);
    const { result, rerender, unmount } = renderHook(
      ({ hasQuery, travel, backend }) => useBrowseCategories(hasQuery, travel, backend),
      { initialProps: { hasQuery: false, travel: false, backend: "spotify_client" as string | undefined } },
    );
    await act(async () => { await Promise.resolve(); });
    expect(result.current).toEqual([]);

    mockRpc.getSearchBrowseCategories
      .mockResolvedValueOnce({ ok: true, retryable: true, categories: [baseCat] })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce(abortErr())
      .mockResolvedValueOnce({ ok: true, categories: [baseCat] });
    rerender({ hasQuery: false, travel: false, backend: "web_api" });
    await act(async () => { await Promise.resolve(); });
    rerender({ hasQuery: false, travel: false, backend: "spotify_client" });
    await act(async () => { await Promise.resolve(); });
    for (const ms of [5000, 15000, 30000]) {
      await act(async () => { vi.advanceTimersByTime(ms); await Promise.resolve(); });
    }

    rerender({ hasQuery: true, travel: false, backend: "spotify_client" });
    rerender({ hasQuery: false, travel: true, backend: "spotify_client" });
    unmount();
  });

  it("renderIdleSearchView covers travel mode, drill-down, history pills, mood tiles, and browse categories", () => {
    const handlers = makeSearchHandlers();
    const ctrl = makeSearchCtrl({ searchHistory: Array.from({ length: 12 }, (_, i) => `q${i}`) });
    const props = makeSearchProps();
    const drillNone = {
      selectedCategory: null, categoryPlaylists: [], loadingCategory: false,
      categoryError: null, handleOpenCategory: vi.fn(), handleCloseCategory: vi.fn(),
    };

    const { rerender } = render(
      <>{renderIdleSearchView({
        ctrl, props,
        browseCategories: [baseCat, { id: "", name: "NoIdCat" }, { id: "", name: "" }],
        categoryDrillDown: drillNone, handlers,
      })}</>,
    );

    const pill = screen.getByText("q0").closest('[data-deckify-list-item="true"]') as HTMLElement;
    fireEvent.focus(pill); fireEvent.blur(pill); fireEvent.click(pill);
    expect(ctrl.handleSelectHistory).toHaveBeenCalledWith("q0");
    for (const key of ["Delete", "Backspace", "y", "Y", "x", "X", "Enter"]) fireEvent.keyDown(pill, { key });
    expect(ctrl.removeHistoryItem).toHaveBeenCalledTimes(6);

    fireEvent.click(screen.getByLabelText("Remove q0"));
    expect(ctrl.removeHistoryItem).toHaveBeenCalledTimes(7);
    fireEvent.click(screen.getByText("Clear All").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    expect(ctrl.clearHistory).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("NoIdCat").closest('[data-deckify-list-item="true"]') as HTMLElement);
    expect(drillNone.handleOpenCategory).toHaveBeenCalledWith({ id: "", name: "NoIdCat" });

    rerender(<>{renderIdleSearchView({
      ctrl: makeSearchCtrl({ searchHistory: [] }), props, browseCategories: [], categoryDrillDown: drillNone, handlers,
    })}</>);
    expect(screen.queryByText("Recent Searches")).toBeNull();
    expect(screen.queryByText("Browse Categories")).toBeNull();

    rerender(<>{renderIdleSearchView({
      ctrl, props: makeSearchProps({ travelModeEnabled: true }), browseCategories: [], categoryDrillDown: drillNone, handlers,
    })}</>);

    const handleClose = vi.fn();
    rerender(<>{renderIdleSearchView({
      ctrl, props, browseCategories: [], handlers,
      categoryDrillDown: {
        selectedCategory: baseCat, categoryPlaylists: [], loadingCategory: true,
        categoryError: null, handleOpenCategory: vi.fn(), handleCloseCategory: handleClose,
      },
    })}</>);
    expect(screen.getByText("Gaming")).not.toBeNull();

    rerender(<>{renderIdleSearchView({
      ctrl, props, browseCategories: [], handlers,
      categoryDrillDown: {
        selectedCategory: { id: "c2", name: "Indie" },
        categoryPlaylists: [
          { ...basePlaylist, subtitle: "Curated" },
          { id: "p2", name: "NoImg", uri: "spotify:playlist:p2", track_count: 5 },
          { id: "p3", name: "", uri: "", track_count: 0 },
        ],
        loadingCategory: false, categoryError: null, handleOpenCategory: vi.fn(), handleCloseCategory: handleClose,
      },
    })}</>);
    expect(screen.getByText("Curated")).not.toBeNull();
    expect(screen.getByText("5 tracks")).not.toBeNull();
    expect(screen.getByText("0 tracks")).not.toBeNull();
    fireEvent.click(screen.getByText("Boss Themes").closest('[data-deckify-list-item="true"]') as HTMLElement);
    expect(props.onOpenPlaylist).toHaveBeenCalled();

    rerender(<>{renderIdleSearchView({
      ctrl, props, browseCategories: [], handlers,
      categoryDrillDown: {
        selectedCategory: baseCat, categoryPlaylists: [], loadingCategory: false,
        categoryError: null, handleOpenCategory: vi.fn(), handleCloseCategory: handleClose,
      },
    })}</>);
    fireEvent.click(screen.getByText('Search "Gaming" instead').closest('[data-decky-ui="Focusable"]') as HTMLElement);
    expect(handleClose).toHaveBeenCalled();
    expect(ctrl.handleSelectTile).toHaveBeenCalledWith(expect.objectContaining({ id: "cat-1", query: "Gaming" }));
  });
});

describe("PlaylistDetailView gap50 (R15)", () => {
  beforeEach(() => { vi.clearAllMocks(); setUiLanguage("en"); });

  it("PlaylistFormPanel validates, clears error, trims values, and handles errors & abort", async () => {
    const onSubmit = vi.fn()
      .mockRejectedValueOnce(new Error("Save failed"))
      .mockRejectedValueOnce(new Error(""))
      .mockRejectedValueOnce("raw")
      .mockRejectedValueOnce(abortErr())
      .mockResolvedValueOnce(undefined);
    const onCancel = vi.fn();
    const nowSpy = mockNowStepper(10000);

    render(<PlaylistFormPanel title="New" submitLabel="Create" onSubmit={onSubmit} onCancel={onCancel} />);
    const saveBtn = () => screen.getByText("Create").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    const [nameInput, descInput] = Array.from(document.querySelectorAll("input"));

    fireEvent.click(saveBtn());
    expect(screen.getByTestId("playlist-form-error").textContent).toContain("cannot be empty");

    fireEvent.change(nameInput, { target: { value: "  My Mix  " } });
    expect(screen.queryByTestId("playlist-form-error")).toBeNull();
    fireEvent.change(descInput, { target: { value: "  Chill  " } });

    fireEvent.click(saveBtn());
    await waitFor(() => expect(screen.getByTestId("playlist-form-error").textContent).toBe("Save failed"));

    fireEvent.click(saveBtn());
    await waitFor(() =>
      expect(screen.getByTestId("playlist-form-error").textContent).toBe("Failed to save playlist. Please try again."),
    );

    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(3));

    fireEvent.change(nameInput, { target: { value: "Other" } });
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(4));
    expect(screen.queryByTestId("playlist-form-error")).toBeNull();

    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSubmit).toHaveBeenLastCalledWith("Other", "Chill"));

    fireEvent.click(screen.getByText("Cancel").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    expect(onCancel).toHaveBeenCalledTimes(1);
    nowSpy.mockRestore();
  });

  it("PlaylistDeleteConfirmModal covers editable/non-editable labels, vgp_oncancel, and focus restore", () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();
    const { rerender, unmount } = render(
      <PlaylistDeleteConfirmModal playlist={basePlaylist} onConfirm={onConfirm} onCancel={onCancel} />,
    );
    expect(screen.getByText("Delete Playlist")).not.toBeNull();

    const ev = new Event("vgp_oncancel", { cancelable: true });
    Object.assign(ev, { stopImmediatePropagation: vi.fn() });
    screen.getByTestId("playlist-delete-modal").dispatchEvent(ev);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(ev.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByTestId("playlist-delete-confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(<PlaylistDeleteConfirmModal playlist={{ ...basePlaylist, is_editable: false }} onConfirm={onConfirm} onCancel={onCancel} />);
    expect(screen.getByText("Unfollow Playlist")).not.toBeNull();
    unmount();
  });

  it("useGrabWiring respects guards, matches by ref/_rowKey/uri/id, and reports grab state", () => {
    const t1: TrackItem = { id: "1", uri: "spotify:track:1", name: "A", artist: "X", _rowKey: "k1" };
    const t2: TrackItem = { id: "2", uri: "spotify:track:2", name: "B", artist: "X", _rowKey: "k2" };
    const tNoKey: TrackItem = { id: "3", uri: "spotify:track:3", name: "C", artist: "X" };
    const enterGrabMode = vi.fn();
    const cancelGrab = vi.fn(() => true);
    const commitGrab = vi.fn().mockResolvedValue(undefined);
    const onGrabStateChange = vi.fn();

    const { rerender } = renderHook(
      ({ editable, grabbed }) => {
        const grabTriggerRef = useRef<((t: TrackItem) => void) | null>(null);
        const grabCancelRef = useRef<(() => boolean) | null>(null);
        const grabCommitRef = useRef<(() => Promise<void> | void) | null>(null);
        useGrabWiring({
          activePlaylist: { ...basePlaylist, is_editable: editable },
          isTrackFilterActive: false, trackSortBy: "custom", stableTracks: [t1, t2, tNoKey],
          grabTriggerRef, grabCancelRef, grabCommitRef,
          enterGrabMode, cancelGrab, commitGrab, grabbedKey: grabbed, onGrabStateChange,
        });
        return grabTriggerRef;
      },
      { initialProps: { editable: true, grabbed: "k1" as string | null } },
    );

    expect(onGrabStateChange).toHaveBeenCalledWith(true);
    const { result } = renderHook(() => {
      const grabTriggerRef = useRef<((t: TrackItem) => void) | null>(null);
      useGrabWiring({
        activePlaylist: basePlaylist, isTrackFilterActive: false, trackSortBy: "custom",
        stableTracks: [t1, t2, tNoKey], grabTriggerRef, enterGrabMode, cancelGrab, commitGrab,
        grabbedKey: null, onGrabStateChange,
      });
      return grabTriggerRef;
    });

    result.current.current?.(t1);
    result.current.current?.({ _rowKey: "k2" } as TrackItem);
    result.current.current?.({ uri: "spotify:track:1" } as TrackItem);
    result.current.current?.({ id: "2" } as TrackItem);
    result.current.current?.({ id: "3" } as TrackItem);
    expect(enterGrabMode).toHaveBeenCalledTimes(4);

    rerender({ editable: false, grabbed: null });
    expect(onGrabStateChange).toHaveBeenCalledWith(false);
  });

  it("renderPlaylistDetailView covers header actions, edit panel, loading, empty, and track list", async () => {
    const props = makeDetailProps({
      pinnedUris: new Set([basePlaylist.uri]),
      smartShuffling: true, smartShuffleActive: true,
      activePlaylist: { ...basePlaylist, is_mixed: true },
      offlineDownloads: {
        [basePlaylist.uri]: {
          uri: basePlaylist.uri, name: basePlaylist.name, type: "playlist",
          offline_state: "downloading", offline_progress: 30,
        },
      },
      onToggleOfflineDownload: vi.fn(),
      editingPlaylist: basePlaylist,
    });

    const { rerender } = render(<>{renderPlaylistDetailView(props)}</>);
    expect(screen.getByTestId("offline-progress-bar")).not.toBeNull();
    expect(screen.getByTestId("playlist-form-panel")).not.toBeNull();
    expect(screen.getByText("Mix Active")).not.toBeNull();

    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    expect(props.onSmartShuffle).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Play").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    expect(props.onPlayTrack).toHaveBeenCalledWith("", basePlaylist.uri);

    fireEvent.click(screen.getByLabelText("Unpin from QAM"));
    expect(props.onTogglePin).toHaveBeenCalled();

    fireEvent.click(screen.getByText("Save Details").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    await waitFor(() =>
      expect(props.onUpdatePlaylistDetails).toHaveBeenCalledWith("pl-1", "Boss Themes", "<b>Epic</b> battles"),
    );
    expect(props.onCancelEdit).toHaveBeenCalled();

    rerender(<>{renderPlaylistDetailView(makeDetailProps({
      activePlaylist: { ...basePlaylist, is_editable: false, description: "" },
      audioBackend: "web_api", editingPlaylist: basePlaylist, loadingContent: true,
    }))}</>);
    expect(screen.queryByTestId("playlist-form-panel")).toBeNull();
    expect(screen.queryByTestId("edit-playlist-details-btn")).toBeNull();

    rerender(<>{renderPlaylistDetailView(makeDetailProps({ stableTracks: [], trackFilter: "zzz" }))}</>);
    expect(screen.getByTestId("track-filter-empty")).not.toBeNull();

    rerender(<>{renderPlaylistDetailView(makeDetailProps({ stableTracks: [] }))}</>);
    expect(screen.getByText("Nothing here yet")).not.toBeNull();
  });
});

describe("LikedSongsTab gap50 (R15)", () => {
  const sample: TrackItem[] = [
    { id: "l1", name: "Alpha", artist: "A", uri: "spotify:track:l1", is_liked: true },
    { id: "l2", name: "Beta", artist: "B", is_liked: true },
    { name: "NoId" } as TrackItem,
  ];

  beforeEach(() => { vi.clearAllMocks(); setUiLanguage("en"); resetSessionTrackSort(); });

  it("handles travel mode collection download and per-track id fallback", () => {
    const { container, rerender } = render(
      <LikedSongsTab
        likedTracks={sample} likedTotal={0} loadingContent={false} travelModeEnabled={true}
        offlineDownloads={{
          "spotify:collection:tracks": {
            uri: "spotify:collection:tracks", name: "Liked Songs", type: "liked_songs",
            offline_state: "downloaded", offline_progress: 100,
          },
        } as unknown as Record<string, OfflineDownloadItem>}
        onPlayTrack={vi.fn()} onLoadMore={vi.fn()} onToggleLike={vi.fn()} onOpenActions={vi.fn()}
      />,
    );
    expect(container.querySelectorAll('[data-deckify-list-item="true"]')).toHaveLength(3);

    rerender(
      <LikedSongsTab
        likedTracks={sample} likedTotal={0} loadingContent={false} travelModeEnabled={true}
        offlineDownloads={{
          "spotify:track:l2": {
            uri: "spotify:track:l2", name: "Beta", type: "track",
            offline_state: "downloaded", offline_progress: 100,
          },
        } as unknown as Record<string, OfflineDownloadItem>}
        onPlayTrack={vi.fn()} onLoadMore={vi.fn()} onToggleLike={vi.fn()} onOpenActions={vi.fn()}
      />,
    );
    expect(container.querySelectorAll('[data-deckify-list-item="true"]')).toHaveLength(1);
    expect(screen.getByText("Beta")).not.toBeNull();
  });

  it("covers Play All, Pin/Unpin, Smart Shuffle fallback/error, audio filter modal, and loadMore errors", async () => {
    const onPlayTrack = vi.fn();
    const onTogglePin = vi.fn();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const dbgSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const onLoadMore = vi.fn().mockRejectedValueOnce(new Error("page fail")).mockRejectedValueOnce(abortErr());

    mockRpc.smartShufflePlaylist
      .mockResolvedValueOnce({ ok: true, used_fallback: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("shuffle fail"));
    mockRpc.getAudioFeatures
      .mockResolvedValueOnce({ ok: true, features: { l1: { bpm: 120, energy: 0.7 } } });

    const nowSpy = mockNowStepper(20000);
    const { rerender, unmount } = render(
      <LikedSongsTab
        likedTracks={[sample[0]]} likedTotal={5} loadingContent={false} isPinned={true}
        onPlayTrack={onPlayTrack} onLoadMore={onLoadMore}
        onToggleLike={vi.fn()} onOpenActions={vi.fn()} onTogglePin={onTogglePin}
      />,
    );

    fireEvent.click(screen.getByText("Play All").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    expect(onPlayTrack).toHaveBeenCalledWith("", undefined, ["spotify:track:l1"], 0);
    fireEvent.click(screen.getByLabelText("Unpin from QAM"));
    expect(onTogglePin).toHaveBeenCalled();

    const shuffleBtn = screen.getByTestId("smart-shuffle-btn");
    fireEvent.click(shuffleBtn);
    await waitFor(() => expect(mockToasterToast).toHaveBeenCalled());
    fireEvent.click(shuffleBtn);
    await waitFor(() => expect(mockRpc.smartShufflePlaylist).toHaveBeenCalledTimes(2));
    fireEvent.click(shuffleBtn);
    await waitFor(() => expect(dbgSpy).toHaveBeenCalled());

    const loadMoreBtn = screen.getByText(/Load More Songs/i).closest('[data-decky-ui="Focusable"]') as HTMLElement;
    fireEvent.click(loadMoreBtn);
    await waitFor(() => expect(errSpy).toHaveBeenCalled());
    fireEvent.click(loadMoreBtn);
    await waitFor(() => expect(onLoadMore).toHaveBeenCalledTimes(2));

    const sortDirBtn = screen.getByTestId("playlist-sort-dir-btn");
    fireEvent.click(sortDirBtn);
    fireEvent.click(sortDirBtn);

    fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
    await waitFor(() => expect(mockRpc.getAudioFeatures).toHaveBeenCalledWith(["l1"]));
    fireEvent.click(screen.getByTestId("audio-filter-cancel-btn"));

    rerender(
      <LikedSongsTab
        likedTracks={[]} likedTotal={0} loadingContent={false}
        onPlayTrack={onPlayTrack} onLoadMore={onLoadMore} onToggleLike={vi.fn()} onOpenActions={vi.fn()}
      />,
    );
    expect(screen.getByText("Nothing here yet")).not.toBeNull();
    fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
    expect(mockRpc.getAudioFeatures).toHaveBeenCalledTimes(1);

    unmount(); nowSpy.mockRestore(); errSpy.mockRestore(); dbgSpy.mockRestore();
  });
});

describe("AlbumsTab gap50 (R15)", () => {
  beforeEach(() => { vi.clearAllMocks(); setUiLanguage("en"); });

  it("covers list loading, empty, focus, pinned indicator, and no-image fallback", () => {
    const onOpenAlbum = vi.fn();
    const onFocusCollection = vi.fn();
    const baseAlbumProps = {
      activeAlbum: null, albumTracks: [], onOpenAlbum,
      onCloseAlbum: vi.fn(), onPlayTrack: vi.fn(), onToggleLike: vi.fn(), onOpenActions: vi.fn(),
    };
    const { rerender } = render(<AlbumsTab {...baseAlbumProps} savedAlbums={[]} loadingContent={true} />);
    expect(screen.queryByTestId("mock-virtual-list")).toBeNull();

    rerender(<AlbumsTab {...baseAlbumProps} savedAlbums={[]} loadingContent={false} />);
    expect(screen.getByText("Nothing here yet")).not.toBeNull();

    rerender(
      <AlbumsTab
        {...baseAlbumProps}
        savedAlbums={[baseAlbum, { id: "a2", name: "NoImg", artist: "X", uri: "spotify:album:a2" }]}
        loadingContent={false}
        pinnedUris={new Set([baseAlbum.uri])}
        onFocusCollection={onFocusCollection}
      />,
    );
    const row = screen.getByText("NoImg").closest('[data-deckify-list-item="true"]') as HTMLElement;
    fireEvent.focus(row);
    fireEvent.click(row);
    expect(onFocusCollection).toHaveBeenCalled();
    expect(onOpenAlbum).toHaveBeenCalled();
    expect(screen.getByText("X · 0 tracks")).not.toBeNull();
  });

  it("covers detail back, pin, downloaded toggle, album radio errors/abort, and empty/loading states", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onCloseAlbum = vi.fn();
    const onTogglePin = vi.fn();
    const onToggleOfflineDownload = vi.fn();
    const onStartAlbumRadio = vi.fn().mockRejectedValueOnce(new Error("radio failed")).mockRejectedValueOnce(abortErr());
    const nowSpy = mockNowStepper(30000);

    const { rerender } = render(
      <AlbumsTab
        savedAlbums={[baseAlbum]} activeAlbum={baseAlbum} albumTracks={[]} loadingContent={false}
        pinnedUris={new Set([baseAlbum.uri])}
        offlineDownloads={{
          [baseAlbum.uri]: {
            uri: baseAlbum.uri, name: baseAlbum.name, type: "album",
            offline_state: "downloaded", offline_progress: 100,
          },
        }}
        onOpenAlbum={vi.fn()} onCloseAlbum={onCloseAlbum} onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()} onOpenActions={vi.fn()}
        onTogglePin={onTogglePin} onToggleOfflineDownload={onToggleOfflineDownload}
        onStartAlbumRadio={onStartAlbumRadio}
      />,
    );

    expect(screen.getByText("Nothing here yet")).not.toBeNull();
    fireEvent.click(screen.getByText("← Back (B)").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    expect(onCloseAlbum).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Unpin from QAM"));
    expect(onTogglePin).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Remove Download/i }));
    expect(onToggleOfflineDownload).toHaveBeenCalledWith(expect.objectContaining({ isDownloaded: true }));

    const radioBtn = screen.getByText("Album Radio").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    fireEvent.click(radioBtn);
    await waitFor(() => expect(errSpy).toHaveBeenCalled());
    fireEvent.click(radioBtn);
    await waitFor(() => expect(onStartAlbumRadio).toHaveBeenCalledTimes(2));

    rerender(
      <AlbumsTab
        savedAlbums={[baseAlbum]} activeAlbum={baseAlbum} albumTracks={[]} loadingContent={true}
        onOpenAlbum={vi.fn()} onCloseAlbum={onCloseAlbum} onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()} onOpenActions={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("mock-virtual-list")).toBeNull();

    nowSpy.mockRestore(); errSpy.mockRestore();
  });
});
