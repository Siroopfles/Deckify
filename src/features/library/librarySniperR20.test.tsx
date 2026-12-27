import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  DiscoveryFeedResponse,
  FolderItem,
  OfflineDownloadItem,
  PlaylistItem,
  TrackItem,
} from "../../contracts/types";

type EventCb = (...args: unknown[]) => void;

const { mockRpc, listeners, mockAddEventListener, mockRemoveEventListener, mockToasterToast } = vi.hoisted(() => {
  const listeners = new Map<string, Set<EventCb>>();
  return {
    listeners,
    mockRpc: {
      searchSpotify: vi.fn(),
      getVoiceSearchStatus: vi.fn(),
      startVoiceSearch: vi.fn(),
      stopVoiceSearch: vi.fn(),
      getSearchBrowseCategories: vi.fn(),
      getBrowseCategoryPlaylists: vi.fn(),
      getAudioFeatures: vi.fn(),
      smartShufflePlaylist: vi.fn(),
      getDiscoveryFeed: vi.fn(),
      playAiDj: vi.fn(),
      getNewDrops: vi.fn(),
      refreshNewDrops: vi.fn(),
    } as Record<string, ((...args: unknown[]) => unknown) | undefined>,
    mockAddEventListener: vi.fn((event: string, cb: EventCb) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
      return cb;
    }),
    mockRemoveEventListener: vi.fn((event: string, cb: EventCb) => {
      listeners.get(event)?.delete(cb);
    }),
    mockToasterToast: vi.fn(),
  };
});

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  const FocusableWithActivate = React.forwardRef<
    HTMLDivElement,
    React.ComponentProps<typeof base.Focusable> & { onActivate?: () => void }
  >(({ onActivate, onKeyDown, ...rest }, ref) =>
    React.createElement(base.Focusable, {
      ref,
      ...rest,
      onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(e);
        if (e.key === "Enter" && onActivate) onActivate();
      },
    }),
  );
  FocusableWithActivate.displayName = "FocusableWithActivate";
  return {
    ...base,
    Focusable: FocusableWithActivate,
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
  rpcClient: new Proxy(
    {},
    {
      get: (_t, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          const fn = mockRpc[prop];
          if (fn === undefined) return undefined;
          return (...a: unknown[]) => fn(...a);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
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

vi.mock("./PlaylistCleanerModal", () => ({
  PlaylistCleanerModal: (p: { onClose: () => void; onCleaned: () => void }) => (
    <div data-testid="mock-cleaner-modal">
      <button onClick={p.onCleaned}>CleanNow</button>
      <button onClick={p.onClose}>CloseCleaner</button>
    </div>
  ),
}));

import { SearchTab, buildOfflineSearchResults, useSearchController } from "./SearchTab";
import { PlaylistsTab, type PlaylistsTabProps } from "./PlaylistsTab";
import { DiscoveryTab, type DiscoveryTabProps } from "./DiscoveryTab";
import { LikedSongsTab, type LikedSongsTabProps } from "./LikedSongsTab";
import { resetSessionTrackSort } from "../../shared/components/TrackFilterSortBar";

const emit = (event: string, payload: unknown) => {
  for (const cb of [...(listeners.get(event) ?? [])]) cb(payload);
};

let fakeNow = 2_000_000;
const bumpNow = (ms = 200) => {
  fakeNow += ms;
  return fakeNow;
};

const baseSearchHandlers = () => ({
  onPlayTrack: vi.fn(),
  onToggleLike: vi.fn(),
  onOpenActions: vi.fn(),
  onOpenPlaylist: vi.fn(),
  onOpenArtist: vi.fn(),
  onOpenAlbum: vi.fn(),
  onOpenShow: vi.fn(),
});

const makePlaylistsProps = (overrides: Partial<PlaylistsTabProps> = {}): PlaylistsTabProps => ({
  folders: [],
  allUserPlaylists: [],
  activePlaylist: null,
  playlistTracks: [],
  loadingContent: false,
  audioBackend: "spotify_client",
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
  ...overrides,
});

const makeDiscoveryProps = (overrides: Partial<DiscoveryTabProps> = {}): DiscoveryTabProps => ({
  onPlayTrack: vi.fn(),
  onOpenPlaylist: vi.fn(),
  onOpenAlbum: vi.fn(),
  onOpenArtist: vi.fn(),
  onOpenActions: vi.fn(),
  onFocusTrack: vi.fn(),
  onFocusCollection: vi.fn(),
  onReauthenticate: vi.fn(),
  ...overrides,
});

const makeLikedProps = (overrides: Partial<LikedSongsTabProps> = {}): LikedSongsTabProps => ({
  likedTracks: [],
  likedTotal: 0,
  loadingContent: false,
  onPlayTrack: vi.fn(),
  onLoadMore: vi.fn(),
  onToggleLike: vi.fn(),
  onOpenActions: vi.fn(),
  ...overrides,
});

function createDeferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  resetSessionTrackSort();
  fakeNow = 2_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => fakeNow);

  mockRpc.searchSpotify = vi.fn().mockResolvedValue({ ok: true, tracks: [] });
  mockRpc.getVoiceSearchStatus = vi.fn().mockResolvedValue({ enabled: true, available: true, state: "idle" });
  mockRpc.startVoiceSearch = vi.fn().mockResolvedValue({ ok: true });
  mockRpc.stopVoiceSearch = vi.fn().mockResolvedValue({ ok: true });
  mockRpc.getSearchBrowseCategories = vi.fn().mockResolvedValue({ ok: true, categories: [] });
  mockRpc.getBrowseCategoryPlaylists = vi.fn().mockResolvedValue({ ok: true, playlists: [] });
  mockRpc.getAudioFeatures = vi.fn().mockResolvedValue({ ok: true, features: {} });
  mockRpc.smartShufflePlaylist = vi.fn().mockResolvedValue({ ok: true, used_fallback: false });
  mockRpc.getDiscoveryFeed = vi.fn().mockResolvedValue({ ok: true, made_for_you: [] });
  mockRpc.playAiDj = vi.fn().mockResolvedValue({ ok: true });
  mockRpc.getNewDrops = vi.fn().mockResolvedValue({ ok: true, releases: [], status: {} });
  mockRpc.refreshNewDrops = vi.fn().mockResolvedValue({ ok: true, releases: [], status: {} });
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(document, "hidden", { value: false, configurable: true });
});

describe("librarySniperR20 - SearchTab", () => {
  it("buildOfflineSearchResults skips non-matching needle", () => {
    const offline: Record<string, OfflineDownloadItem> = {
      p1: { id: "p1", uri: "spotify:playlist:p1", name: "Alpha", type: "playlist", offline_state: "downloaded", offline_progress: 100 },
    };
    const res = buildOfflineSearchResults("zzz", offline);
    expect(res.playlists).toEqual([]);
  });

  it("useSearchController clears skipNextDebounceRef on unchanged and blank history selection", async () => {
    const handlers = baseSearchHandlers();
    const { result } = renderHook(() => useSearchController({ ...handlers, searchHistory: ["rock"] }));

    await act(async () => {
      result.current.handleSelectHistory("rock");
    });
    // Selecting the exact same query again hits !queryChanged && skipNextDebounceRef === searchQuery
    await act(async () => {
      result.current.handleSelectHistory("rock");
    });
    // Selecting blank query while non-empty hits !searchQuery.trim() && skipNextDebounceRef === searchQuery
    await act(async () => {
      result.current.handleSelectHistory("   ");
    });
    expect(result.current.searchQuery).toBe("   ");
  });

  it("useSearchController ignores aborted searchSpotify response that resolves late", async () => {
    const first = createDeferred<{ ok: boolean; tracks: TrackItem[] }>();
    const second = createDeferred<{ ok: boolean; tracks: TrackItem[] }>();
    mockRpc.searchSpotify = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderHook(() => useSearchController(baseSearchHandlers()));

    act(() => {
      result.current.handleSelectHistory("first");
    });
    act(() => {
      result.current.handleSelectHistory("second");
    });

    await act(async () => {
      first.resolve({ ok: true, tracks: [{ id: "stale", uri: "spotify:track:stale", name: "Stale" }] });
      await first.promise;
    });
    await act(async () => {
      second.resolve({ ok: true, tracks: [{ id: "fresh", uri: "spotify:track:fresh", name: "Fresh" }] });
      await second.promise;
    });
    expect(result.current.searchResults.tracks?.[0]?.id).toBe("fresh");
  });

  it("handles voice_search_level while document.hidden, double-click startVoiceSearch, status fallbacks, and stopVoiceSearch rejections", async () => {
    const startDeferred = createDeferred<{ ok: boolean }>();
    mockRpc.startVoiceSearch = vi.fn().mockReturnValue(startDeferred.promise);
    mockRpc.stopVoiceSearch = vi.fn().mockRejectedValue(new Error("stop failed"));
    mockRpc.getVoiceSearchStatus = vi.fn().mockResolvedValue({
      enabled: true,
      available: true,
      state: 123,
      reason: "mic_note",
    });

    const { unmount } = render(
      <SearchTab
        {...baseSearchHandlers()}
        searchQuery="a"
        searchResults={{ tracks: [{ id: "t1", uri: "spotify:track:t1", name: "" }] }}
      />,
    );

    await waitFor(() => expect(mockRpc.getVoiceSearchStatus).toHaveBeenCalled());
    const micBtn = screen.getByTestId("voice-search-mic-btn");
    await waitFor(() => {
      expect(micBtn.hasAttribute("disabled")).toBe(false);
    });
    // Flush status promise state update before clicking so startVoiceSearch is enabled deterministically.
    await act(async () => {
      await Promise.resolve();
    });

    // Double click while startVoiceSearch is in flight hits inFlightRef guard
    bumpNow();
    fireEvent.click(micBtn);
    bumpNow();
    fireEvent.click(micBtn);
    expect(mockRpc.startVoiceSearch).toHaveBeenCalledTimes(1);

    await act(async () => {
      startDeferred.resolve({ ok: true });
      await startDeferred.promise;
    });

    // Switch to listening, emit voice_search_level while document.hidden is true
    act(() => emit("voice_search_state", { state: "listening" }));
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    act(() => emit("voice_search_level", { level: 0.9 }));

    // Clicking mic while listening catches stopVoiceSearch rejection
    bumpNow();
    fireEvent.click(micBtn);
    await waitFor(() => expect(mockRpc.stopVoiceSearch).toHaveBeenCalledTimes(1));

    // Unmounting while listening catches stopVoiceSearch rejection
    unmount();
    await waitFor(() => expect(mockRpc.stopVoiceSearch).toHaveBeenCalledTimes(2));
  });

  it("handles rejected getVoiceSearchStatus cleanly", async () => {
    mockRpc.getVoiceSearchStatus = vi.fn().mockRejectedValue(new Error("boom"));
    render(<SearchTab {...baseSearchHandlers()} />);
    await waitFor(() => expect(mockRpc.getVoiceSearchStatus).toHaveBeenCalled());
  });
});

describe("librarySniperR20 - PlaylistsTab", () => {
  it("covers pinned metaFilter without uri/id and uncategorized blank name", async () => {
    render(
      <PlaylistsTab
        {...makePlaylistsProps({
          folders: [],
          allUserPlaylists: [{ id: "", uri: "", name: "", is_editable: true }],
          pinnedUris: new Set(["spotify:playlist:other"]),
        })}
      />,
    );
    expect(screen.getByText(/Uncategorized Playlists/)).toBeTruthy();
    const metaBar = screen.getByTestId("overview-meta-filter-bar");
    const chips = metaBar.querySelectorAll("div");
    bumpNow();
    fireEvent.click(chips[chips.length - 1]);
    await waitFor(() => expect(screen.getByTestId("overview-filter-empty")).toBeTruthy());
  });

  it("covers folders with undefined playlists in filterFolderTree and collectCategorizedIds", () => {
    const folders: FolderItem[] = [
      { id: "f1", name: "Folder A", playlist_ids: [], playlists: undefined as unknown as PlaylistItem[], subfolders: [] },
    ];
    render(
      <PlaylistsTab
        {...makePlaylistsProps({
          folders,
          travelModeEnabled: true,
        })}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();
  });

  it("submits pendingEditPlaylist form on overview", async () => {
    const onUpdatePlaylistDetails = vi.fn().mockResolvedValue(true);
    const onClearPendingPlaylistAction = vi.fn();
    const pl: PlaylistItem = { id: "p-edit", uri: "spotify:playlist:p-edit", name: "Old Name", description: "Desc", is_editable: true };

    const { rerender } = render(
      <PlaylistsTab
        {...makePlaylistsProps({
          allUserPlaylists: [pl],
          pinnedUris: new Set(["spotify:playlist:other"]),
          onUpdatePlaylistDetails,
          onClearPendingPlaylistAction,
        })}
      />,
    );

    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          allUserPlaylists: [pl],
          pendingEditPlaylist: pl,
          onUpdatePlaylistDetails,
          onClearPendingPlaylistAction,
        })}
      />,
    );

    const panel = await screen.findByTestId("playlist-form-panel");
    const saveBtn = Array.from(panel.querySelectorAll("*")).find((el) => el.textContent === "Save Details");
    expect(saveBtn).toBeTruthy();
    bumpNow();
    fireEvent.click(saveBtn!);
    await waitFor(() => expect(onUpdatePlaylistDetails).toHaveBeenCalledWith("p-edit", "Old Name", "Desc"));
  });

  it("toggles track sort dir, fetches audio features without cached_count, and grabs/commits track without onReorderPlaylistTrack", async () => {
    mockRpc.getAudioFeatures = vi.fn().mockResolvedValue({
      ok: true,
      features: { t1: { tempo: 120 } },
    });

    const pl: PlaylistItem = { id: "p1", uri: "spotify:playlist:p1", name: "Mix", is_editable: true };
    const tracks: TrackItem[] = [
      { id: "t1", uri: "spotify:track:t1", name: "", artist: "A", duration_ms: 1000 },
      { id: "t2", uri: "spotify:track:t2", name: "Second", artist: "B", duration_ms: 2000 },
    ];

    render(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: pl,
          playlistTracks: tracks,
          onReorderPlaylistTrack: undefined,
        })}
      />,
    );

    // Toggle sort direction twice (asc -> desc -> asc)
    const dirBtn = screen.getByTestId("playlist-sort-dir-btn");
    bumpNow();
    fireEvent.click(dirBtn);
    bumpNow();
    fireEvent.click(dirBtn);

    // Open audio filter modal to hit cached_count nullish fallback
    const afBtn = screen.getByTestId("playlist-audio-filter-btn");
    bumpNow();
    fireEvent.click(afBtn);
    await waitFor(() => expect(mockRpc.getAudioFeatures).toHaveBeenCalled());

    // Enter grab mode via reorder button and commit via clicking track row (with onReorderPlaylistTrack undefined)
    const reorderBtns = screen.getAllByLabelText(/reorder/i);
    bumpNow();
    fireEvent.click(reorderBtns[0]);

    const rows = document.querySelectorAll('[data-deckify-list-item="true"]');
    expect(rows.length).toBeGreaterThan(0);
    bumpNow();
    fireEvent.click(rows[0]);

    // Enter grab mode again and click reorder button again while grabbedKey === track._rowKey
    const reorderBtns2 = screen.getAllByLabelText(/reorder/i);
    bumpNow();
    fireEvent.click(reorderBtns2[0]);
    bumpNow();
    fireEvent.click(reorderBtns2[0]);
  });
});

describe("librarySniperR20 - DiscoveryTab", () => {
  it("covers onActivate handlers, missing ids/uris, stale AI DJ resolve, and NewDrops refresh fallbacks", async () => {
    const djDeferred = createDeferred<{ ok: boolean }>();
    mockRpc.playAiDj = vi.fn().mockReturnValue(djDeferred.promise);
    mockRpc.refreshNewDrops = vi.fn().mockResolvedValue({ ok: true, releases: null, status: {} });
    mockRpc.getNewDrops = vi.fn().mockResolvedValue({
      ok: true,
      releases: [{ id: "", uri: "", name: "", artist: "" }],
      status: {},
    });

    const feed: DiscoveryFeedResponse = {
      ok: true,
      cdp_active: true,
      needs_reauth: true,
      dj: { id: "dj", uri: "spotify:playlist:dj", name: "DJ" },
      made_for_you: [{ id: "", uri: "", name: "Mix No ID" }],
      blends: [{ id: "", uri: "", name: "Blend No ID" }],
      new_releases: [{ id: "", uri: "", name: "Album No ID", artist: "Art" }],
    };
    mockRpc.getDiscoveryFeed = vi.fn().mockResolvedValue(feed);

    const onPlayTrack = vi.fn();
    const onOpenAlbum = vi.fn();
    const onFocusCollection = vi.fn();
    const onReauthenticate = vi.fn();

    const { unmount } = render(
      <DiscoveryTab
        {...makeDiscoveryProps({ onPlayTrack, onOpenAlbum, onFocusCollection, onReauthenticate })}
      />,
    );

    await screen.findByTestId("discovery-card-ai-dj");

    // Reauth card onActivate
    fireEvent.keyDown(screen.getAllByTestId("discovery-reauth-btn")[0], { key: "Enter" });
    expect(onReauthenticate).toHaveBeenCalled();

    // Refresh btn onActivate
    fireEvent.keyDown(screen.getByTestId("discovery-refresh-btn"), { key: "Enter" });
    await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledWith("medium_term", true));

    // Time range pill onActivate
    fireEvent.keyDown(screen.getByTestId("discovery-pill-short_term"), { key: "Enter" });
    await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledWith("short_term", false));

    // NewDrop card with empty uri/name
    const dropCard = await screen.findByTestId("discovery-card-new-drop-0");
    fireEvent.focus(dropCard);
    fireEvent.click(dropCard);
    expect(onOpenAlbum).toHaveBeenCalled();
    expect(onFocusCollection).toHaveBeenCalled();

    // Trigger NewDrops refresh returning non-array releases
    const refreshDropsBtn = screen.getByTestId("new-drops-refresh-btn");
    bumpNow();
    fireEvent.click(refreshDropsBtn);
    await waitFor(() => expect(mockRpc.refreshNewDrops).toHaveBeenCalled());

    // Start AI DJ request, unmount before it resolves, then resolve
    const djCard = screen.getByTestId("discovery-card-ai-dj");
    fireEvent.click(djCard);
    unmount();
    await act(async () => {
      djDeferred.resolve({ ok: true });
      await djDeferred.promise;
    });
  });

  it("covers top_tracks card activation with empty track uri", async () => {
    const onPlayTrack = vi.fn();
    mockRpc.getDiscoveryFeed = vi.fn().mockResolvedValue({
      ok: true,
      top_tracks: [{ id: "t1", uri: "", name: "NoUriTrack", artist: "Art" }],
    });

    render(<DiscoveryTab {...makeDiscoveryProps({ onPlayTrack })} />);
    const card = await screen.findByTestId("discovery-card-track-0");
    fireEvent.click(card);
    expect(onPlayTrack).toHaveBeenCalledWith("", undefined, [], 0);
  });
});

describe("librarySniperR20 - LikedSongsTab", () => {
  it("covers setSortBy, toggleSortDir both directions, smart shuffle in-flight guard, and blank track name", async () => {
    const shuffleDeferred = createDeferred<{ ok: boolean; used_fallback: boolean }>();
    mockRpc.smartShufflePlaylist = vi.fn().mockReturnValue(shuffleDeferred.promise);

    const tracks: TrackItem[] = [
      { id: "t1", uri: "spotify:track:t1", name: "", artist: "A", duration_ms: 1000 },
      { id: "t2", uri: "spotify:track:t2", name: "Beta", artist: "B", duration_ms: 2000 },
    ];
    render(<LikedSongsTab {...makeLikedProps({ likedTracks: tracks, likedTotal: 2 })} />);

    // Sort by dropdown change
    const select = screen.getByTestId("playlist-sort-select").querySelector("select");
    expect(select).toBeTruthy();
    fireEvent.change(select!, { target: { value: "title" } });

    // Sort direction toggle twice (asc -> desc -> asc)
    const dirBtn = screen.getByTestId("playlist-sort-dir-btn");
    bumpNow();
    fireEvent.click(dirBtn);
    bumpNow();
    fireEvent.click(dirBtn);

    // Smart shuffle double-click while in flight
    const shuffleBtn = screen.getByTestId("smart-shuffle-btn");
    bumpNow();
    fireEvent.click(shuffleBtn);
    bumpNow();
    fireEvent.click(shuffleBtn);
    expect(mockRpc.smartShufflePlaylist).toHaveBeenCalledTimes(1);

    await act(async () => {
      shuffleDeferred.resolve({ ok: true, used_fallback: false });
      await shuffleDeferred.promise;
    });
  });
});

describe("librarySniperR20 - SearchTab without @decky/api event listeners", () => {
  it("handles non-function addEventListener/removeEventListener cleanly and catches stopVoiceSearch on unmount", async () => {
    vi.resetModules();
    const stopSpy = vi.fn().mockRejectedValue(new Error("stop err"));
    vi.doMock("@decky/api", () => ({
      toaster: { toast: vi.fn() },
      callable: () => vi.fn().mockResolvedValue({ ok: true }),
      addEventListener: undefined,
      removeEventListener: undefined,
    }));
    vi.doMock("../../core/rpcClient", () => ({
      rpcClient: {
        searchSpotify: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
        getVoiceSearchStatus: vi.fn().mockResolvedValue({ enabled: true, available: true, state: "listening" }),
        stopVoiceSearch: stopSpy,
        getSearchBrowseCategories: vi.fn().mockResolvedValue({ ok: true, categories: [] }),
        getBrowseCategoryPlaylists: vi.fn().mockResolvedValue({ ok: true, playlists: [] }),
      },
    }));

    const { SearchTab: IsolatedSearchTab } = await import("./SearchTab");
    const { unmount } = render(<IsolatedSearchTab {...baseSearchHandlers()} />);
    await waitFor(() => expect(screen.getByTestId("voice-search-level-meter")).toBeTruthy());
    unmount();
    await waitFor(() => expect(stopSpy).toHaveBeenCalled());
  });

  it("handles non-thenable getVoiceSearchStatus and idle unmount without event listeners", async () => {
    vi.resetModules();
    const stopSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.doMock("@decky/api", () => ({
      toaster: { toast: vi.fn() },
      callable: () => vi.fn().mockResolvedValue({ ok: true }),
      addEventListener: undefined,
      removeEventListener: undefined,
    }));
    vi.doMock("../../core/rpcClient", () => ({
      rpcClient: {
        searchSpotify: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
        getVoiceSearchStatus: vi.fn().mockReturnValue(undefined),
        stopVoiceSearch: stopSpy,
        getSearchBrowseCategories: vi.fn().mockResolvedValue({ ok: true, categories: [] }),
        getBrowseCategoryPlaylists: vi.fn().mockResolvedValue({ ok: true, playlists: [] }),
      },
    }));

    const { SearchTab: IsolatedSearchTab } = await import("./SearchTab");
    const { unmount } = render(<IsolatedSearchTab {...baseSearchHandlers()} />);
    unmount();
    expect(stopSpy).not.toHaveBeenCalled();
  });
});
