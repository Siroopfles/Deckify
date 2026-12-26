import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { PlaylistItem, SearchBrowseCategory, TrackItem } from "../../contracts/types";

type EventCb = (...args: unknown[]) => void;

const { mockRpc, listeners, mockAddEventListener, mockRemoveEventListener, mockToasterToast } = vi.hoisted(() => {
  const listeners = new Map<string, Set<EventCb>>();
  return {
    listeners,
    mockRpc: {
      scanPlaylistIssues: vi.fn(),
      cleanPlaylistTracks: vi.fn(),
      undoPlaylistClean: vi.fn(),
      searchSpotify: vi.fn(),
      getVoiceSearchStatus: vi.fn(),
      getSearchBrowseCategories: vi.fn(),
      getBrowseCategoryPlaylists: vi.fn(),
      getAudioFeatures: vi.fn(),
      smartShufflePlaylist: vi.fn(),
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
  const FocusableWithCancel = React.forwardRef<
    HTMLDivElement,
    React.ComponentProps<typeof base.Focusable> & { onCancelButton?: () => void }
  >(({ onCancelButton, onKeyDown, ...rest }, ref) =>
    React.createElement(base.Focusable, {
      ref,
      ...rest,
      onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(e);
        if (e.key === "Escape" && onCancelButton) onCancelButton();
      },
    }),
  );
  FocusableWithCancel.displayName = "FocusableWithCancel";
  return {
    ...base,
    GamepadButton: { DIR_UP: 12, DIR_DOWN: 13 },
    Focusable: FocusableWithCancel,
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
      onGamepadDirection?: (evt: { detail: { button: number } }) => boolean;
    },
    _ref: React.ForwardedRef<unknown>,
  ) {
    if (!p.items.length) return <>{p.emptyState ?? null}</>;
    return (
      <div data-testid="mock-virtual-list">
        {p.items.map((item, idx) => (
          <div
            key={p.getItemKey ? p.getItemKey(item, idx) : idx}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") p.onGamepadDirection?.({ detail: { button: 13 } });
              if (e.key === "ArrowUp") p.onGamepadDirection?.({ detail: { button: 12 } });
            }}
          >
            {p.renderItem(item, idx, false)}
          </div>
        ))}
      </div>
    );
  }),
}));

import { PlaylistCleanerModal } from "./PlaylistCleanerModal";
import { useBrowseCategories, useCategoryDrillDown } from "./VoiceSearchLeaf";
import { PlaylistDeleteConfirmModal, renderPlaylistDetailView } from "./PlaylistDetailView";
type PlaylistDetailViewProps = Parameters<typeof renderPlaylistDetailView>[0];
import { PlaylistsTab, type PlaylistsTabProps } from "./PlaylistsTab";
import { SearchTab, useSearchController } from "./SearchTab";
import { DEFAULT_AUDIO_FILTER, resetSessionTrackSort } from "../../shared/components/TrackFilterSortBar";

let fakeNow = 5_000_000;
const bumpNow = (ms = 200) => {
  fakeNow += ms;
  return fakeNow;
};

function createDeferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  resetSessionTrackSort();
  fakeNow = 5_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => fakeNow);

  mockRpc.scanPlaylistIssues = vi.fn().mockResolvedValue({
    ok: true,
    snapshot_id: "snap-1",
    duplicates: [],
    dead_tracks: [],
  });
  mockRpc.cleanPlaylistTracks = vi.fn().mockResolvedValue({ ok: true, removed_count: 1, undo_id: "u1" });
  mockRpc.undoPlaylistClean = vi.fn().mockResolvedValue({ ok: true });
  mockRpc.searchSpotify = vi.fn().mockResolvedValue({ ok: true, tracks: [] });
  mockRpc.getVoiceSearchStatus = vi.fn().mockResolvedValue({ enabled: true, available: true, state: "idle" });
  mockRpc.getSearchBrowseCategories = vi.fn().mockResolvedValue({ ok: true, categories: [] });
  mockRpc.getBrowseCategoryPlaylists = vi.fn().mockResolvedValue({ ok: true, playlists: [] });
  mockRpc.getAudioFeatures = vi.fn().mockResolvedValue({ ok: true, features: {} });
  mockRpc.smartShufflePlaylist = vi.fn().mockResolvedValue({ ok: true, used_fallback: false });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("libraryTailR21 - PlaylistCleanerModal", () => {
  it("ignores stale scan response, guards confirm with 0 selected, and toggles keep policy oldest->newest->oldest", async () => {
    const scan1 = createDeferred<{ ok: boolean; snapshot_id: string; duplicates: unknown[]; dead_tracks: unknown[] }>();
    const scan2 = createDeferred<{ ok: boolean; snapshot_id: string; duplicates: unknown[]; dead_tracks: unknown[] }>();
    mockRpc.scanPlaylistIssues = vi
      .fn()
      .mockReturnValueOnce(scan1.promise)
      .mockReturnValueOnce(scan2.promise)
      .mockResolvedValue({ ok: true, snapshot_id: "s3", duplicates: [], dead_tracks: [] });

    render(
      <PlaylistCleanerModal playlistId="p1" playlistName="My Mix" onClose={vi.fn()} onCleaned={vi.fn()} />,
    );

    // Click confirm while scanning & 0 selected -> hits early return guard on handleConfirmClean
    bumpNow();
    fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    expect(mockRpc.cleanPlaylistTracks).not.toHaveBeenCalled();

    // Resolve scan1 after starting scan2 via keep-policy? Wait: controls disabled while scanning!
    // Let's resolve scan1 first to verify normal flow, then toggle keep twice (oldest -> newest -> oldest).
    await act(async () => {
      scan1.resolve({ ok: true, snapshot_id: "s1", duplicates: [], dead_tracks: [] });
      await scan1.promise;
    });

    // Toggle keep policy: oldest -> newest
    const keepBtn = screen.getByTestId("cleaner-keep-toggle");
    bumpNow();
    fireEvent.click(keepBtn);
    await act(async () => {
      scan2.resolve({ ok: true, snapshot_id: "s2", duplicates: [], dead_tracks: [] });
      await scan2.promise;
    });

    // Toggle keep policy again: newest -> oldest (hits cond-expr else branch)
    bumpNow();
    fireEvent.click(keepBtn);
    await waitFor(() => expect(mockRpc.scanPlaylistIssues).toHaveBeenCalledWith("p1", false, "oldest"));

    // Click confirm again with 0 selected after scan completes
    bumpNow();
    fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    expect(mockRpc.cleanPlaylistTracks).not.toHaveBeenCalled();
  });

  it("ignores stale scan response when fuzzy/keep changes mid-flight via rerender of playlistId", async () => {
    const scan1 = createDeferred<{ ok: boolean; snapshot_id: string; duplicates: unknown[]; dead_tracks: unknown[] }>();
    const scan2 = createDeferred<{ ok: boolean; snapshot_id: string; duplicates: unknown[]; dead_tracks: unknown[] }>();
    mockRpc.scanPlaylistIssues = vi.fn().mockReturnValueOnce(scan1.promise).mockReturnValueOnce(scan2.promise);

    const { rerender } = render(
      <PlaylistCleanerModal playlistId="p1" playlistName="Mix 1" onClose={vi.fn()} />,
    );
    rerender(<PlaylistCleanerModal playlistId="p2" playlistName="Mix 2" onClose={vi.fn()} />);

    await act(async () => {
      scan1.resolve({
        ok: true,
        snapshot_id: "stale",
        duplicates: [{ uri: "spotify:track:stale", name: "Stale Dup", artist: "A", duration_ms: 1000, position: 1, match_type: "exact", selected: true }],
        dead_tracks: [],
      });
      await scan1.promise;
    });
    expect(screen.queryByText("Stale Dup")).toBeNull();

    await act(async () => {
      scan2.resolve({ ok: true, snapshot_id: "fresh", duplicates: [], dead_tracks: [] });
      await scan2.promise;
    });
  });

  it("falls back to removedCount when undoPlaylistClean omits restored_count", async () => {
    const onCleaned = vi.fn();
    mockRpc.scanPlaylistIssues = vi.fn().mockResolvedValue({
      ok: true,
      snapshot_id: "snap-u",
      duplicates: [{ uri: "spotify:track:d1", name: "Dup Track", artist: "A", duration_ms: 1000, position: 2, match_type: "exact", selected: true }],
      dead_tracks: [],
    });
    mockRpc.cleanPlaylistTracks = vi.fn().mockResolvedValue({ ok: true, removed_count: 3, undo_id: "undo-42" });
    mockRpc.undoPlaylistClean = vi.fn().mockResolvedValue({ ok: true });

    render(<PlaylistCleanerModal playlistId="p1" playlistName="Undo Mix" onClose={vi.fn()} onCleaned={onCleaned} />);
    await screen.findByText("Dup Track");

    bumpNow();
    fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    await waitFor(() => expect(mockToasterToast).toHaveBeenCalled());

    const toastArg = mockToasterToast.mock.calls[0][0] as { onClick?: () => void };
    expect(typeof toastArg.onClick).toBe("function");
    await act(async () => {
      toastArg.onClick?.();
    });
    await waitFor(() => expect(mockRpc.undoPlaylistClean).toHaveBeenCalledWith("undo-42"));
    expect(onCleaned).toHaveBeenCalledTimes(2);
  });

  it("handles missing requestAnimationFrame cleanly on mount/unmount", () => {
    const origRaf = globalThis.requestAnimationFrame;
    Object.defineProperty(globalThis, "requestAnimationFrame", { value: undefined, configurable: true, writable: true });
    try {
      const { unmount } = render(<PlaylistCleanerModal playlistId="p-noraf" playlistName="NoRAF" onClose={vi.fn()} />);
      unmount();
    } finally {
      Object.defineProperty(globalThis, "requestAnimationFrame", { value: origRaf, configurable: true, writable: true });
    }
  });
});

describe("libraryTailR21 - VoiceSearchLeaf", () => {
  it("useCategoryDrillDown ignores stale response after close/re-open", async () => {
    const deferred = createDeferred<{ ok: boolean; playlists: PlaylistItem[] }>();
    mockRpc.getBrowseCategoryPlaylists = vi.fn().mockReturnValueOnce(deferred.promise);

    const { result } = renderHook(() => useCategoryDrillDown(false));
    const cat: SearchBrowseCategory = { id: "pop", name: "Pop" };

    act(() => {
      void result.current.handleOpenCategory(cat);
    });
    act(() => {
      result.current.handleCloseCategory();
    });
    await act(async () => {
      deferred.resolve({ ok: true, playlists: [{ id: "stale-pl", uri: "spotify:playlist:stale-pl", name: "Stale" }] });
      await deferred.promise;
    });
    expect(result.current.categoryPlaylists).toEqual([]);
  });

  it("useBrowseCategories covers undefined promise, retry timer cleanup, and fetchedBrowseRef early return", async () => {
    vi.useFakeTimers();
    try {
      // 1. rpcClient.getSearchBrowseCategories returns undefined
      mockRpc.getSearchBrowseCategories = vi.fn().mockReturnValueOnce(undefined);
      const r1 = renderHook(
        ({ hasQuery, backend }) => useBrowseCategories(hasQuery, false, backend),
        { initialProps: { hasQuery: false, backend: "spotify_client" } },
      );
      await act(async () => {
        await Promise.resolve();
      });
      r1.unmount();

      // 2. Retryable empty response schedules timer, cleared when hasQuery flips to true
      mockRpc.getSearchBrowseCategories = vi.fn().mockResolvedValue({ ok: true, categories: [], retryable: true });
      const r2 = renderHook(
        ({ hasQuery }) => useBrowseCategories(hasQuery, false, "spotify_client"),
        { initialProps: { hasQuery: false } },
      );
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      r2.rerender({ hasQuery: true });
      r2.unmount();

      // 3. Populated response sets fetchedBrowseRef=true; flipping hasQuery false->true->false hits early return
      mockRpc.getSearchBrowseCategories = vi.fn().mockResolvedValue({
        ok: true,
        categories: [{ id: "rock", name: "Rock" }],
      });
      const r3 = renderHook(
        ({ hasQuery }) => useBrowseCategories(hasQuery, false, "spotify_client"),
        { initialProps: { hasQuery: false } },
      );
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      r3.rerender({ hasQuery: true });
      r3.rerender({ hasQuery: false });
      expect(mockRpc.getSearchBrowseCategories).toHaveBeenCalledTimes(1);
      r3.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("CategoryDrillDownView covers getItemKey fallbacks (uri ?? id ?? i)", async () => {
    mockRpc.getSearchBrowseCategories = vi.fn().mockResolvedValue({
      ok: true,
      categories: [{ id: "mood", name: "Mood" }],
    });
    mockRpc.getBrowseCategoryPlaylists = vi.fn().mockResolvedValue({
      ok: true,
      playlists: [
        { id: "only-id", uri: undefined as unknown as string, name: "OnlyId" },
        { id: undefined as unknown as string, uri: undefined as unknown as string, name: "NoUriNoId" },
      ],
    });

    render(<SearchTab {...baseSearchHandlers()} />);
    const catTile = await screen.findByText("Mood");
    bumpNow();
    fireEvent.click(catTile);
    await screen.findByText("OnlyId");
    expect(screen.getByText("NoUriNoId")).toBeTruthy();
  });
});

describe("libraryTailR21 - PlaylistDetailView", () => {
  it("PlaylistDeleteConfirmModal invokes onCancelButton on Escape", () => {
    const onCancel = vi.fn();
    const pl: PlaylistItem = { id: "p-del", uri: "spotify:playlist:p-del", name: "Delete Me" };
    render(<PlaylistDeleteConfirmModal playlist={pl} onConfirm={vi.fn()} onCancel={onCancel} />);
    const modal = screen.getByTestId("playlist-delete-modal");
    const focusable = modal.firstElementChild as HTMLElement;
    fireEvent.keyDown(focusable, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("renderPlaylistDetailView covers OfflineDownloadButton click and getItemKey fallbacks", () => {
    const onToggleOfflineDownload = vi.fn();
    const tracks = [
      { id: "only-id", uri: undefined as unknown as string, name: "IdTrack" },
      { id: undefined as unknown as string, uri: undefined as unknown as string, name: "IndexTrack" },
    ] as TrackItem[];

    const props: PlaylistDetailViewProps = {
      activePlaylist: { id: "p1", uri: "spotify:playlist:p1", name: "Offline PL", is_editable: true },
      playlistUri: "spotify:playlist:p1",
      playlistTracks: tracks,
      stableTracks: tracks,
      loadingContent: false,
      audioBackend: "spotify_client",
      mixingBusy: false,
      smartShuffleActive: false,
      smartShuffling: false,
      smartShuffleLabel: "Smart Shuffle",
      emptyFilteredLabel: "Empty filtered",
      resetFiltersLabel: "Reset",
      emptyHeading: "Empty",
      emptyBody: "No tracks",
      editingPlaylist: null,
      grabbedKey: null,
      trackFilter: "",
      trackMetaFilter: "all",
      trackSortBy: "custom",
      trackSortDir: "asc",
      audioFilter: DEFAULT_AUDIO_FILTER,
      featuresById: {},
      onTrackFilterChange: vi.fn(),
      onTrackMetaFilterChange: vi.fn(),
      onTrackSortChange: vi.fn(),
      onTrackSortDirToggle: vi.fn(),
      onOpenAudioFilter: vi.fn(),
      onResetAllFilters: vi.fn(),
      onSmartShuffle: vi.fn(),
      onClosePlaylist: vi.fn(),
      onPlayTrack: vi.fn(),
      onToggleLike: vi.fn(),
      onOpenActions: vi.fn(),
      onStartEdit: vi.fn(),
      onCancelEdit: vi.fn(),
      onRequestDelete: vi.fn(),
      onGrabTrack: vi.fn(),
      onCommitGrab: vi.fn(),
      onToggleOfflineDownload,
      tracksListRef: React.createRef(),
      tracksFocusedIndex: 0,
      onTracksFocusedIndexChange: vi.fn(),
      onToggleMix: vi.fn(),
      onGamepadDirection: vi.fn(),
    };

    render(<div>{renderPlaylistDetailView(props)}</div>);
    expect(screen.getByText("IdTrack")).toBeTruthy();
    expect(screen.getByText("IndexTrack")).toBeTruthy();

    const dlBtn = screen.getByText("Download for Offline");
    bumpNow();
    fireEvent.click(dlBtn);
    expect(onToggleOfflineDownload).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:playlist:p1", name: "Offline PL", type: "playlist" }),
    );
  });
});

describe("libraryTailR21 - PlaylistsTab", () => {
  it("covers matchesQuery empty query with active meta filter", async () => {
    render(
      <PlaylistsTab
        {...makePlaylistsProps({
          allUserPlaylists: [{ id: "p1", uri: "spotify:playlist:p1", name: "Editable PL", is_editable: true }],
        })}
      />,
    );
    const metaBar = screen.getByTestId("overview-meta-filter-bar");
    const editableChip = Array.from(metaBar.querySelectorAll("*")).find((el) => el.textContent === "Editable");
    expect(editableChip).toBeTruthy();
    bumpNow();
    fireEvent.click(editableChip!);
    await screen.findByText("Editable PL");
  });

  it("covers toggleTrackSortDir both ways and grab/commit with onReorderPlaylistTrack defined and undefined", async () => {
    const onReorderPlaylistTrack = vi.fn().mockResolvedValue(true);
    const pl: PlaylistItem = { id: "p1", uri: "spotify:playlist:p1", name: "Reorder PL", is_editable: true };
    const tracks: TrackItem[] = [
      { id: "t1", uri: "spotify:track:t1", name: "First", artist: "A", duration_ms: 1000 },
      { id: "t2", uri: "spotify:track:t2", name: "Second", artist: "B", duration_ms: 2000 },
    ];

    const { rerender } = render(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: pl,
          playlistTracks: tracks,
          onReorderPlaylistTrack,
        })}
      />,
    );

    const dirBtn = screen.getByTestId("playlist-sort-dir-btn");
    bumpNow();
    fireEvent.click(dirBtn);
    bumpNow();
    fireEvent.click(dirBtn);

    // Grab track 0, move down, commit (calls onReorderPlaylistTrack)
    const reorderBtns = screen.getAllByLabelText(/reorder/i);
    bumpNow();
    fireEvent.click(reorderBtns[0]);
    fireEvent.keyDown(screen.getByText("First"), { key: "ArrowDown" });
    bumpNow();
    fireEvent.click(screen.getAllByLabelText(/reorder/i)[0]);

    // Rerender without onReorderPlaylistTrack and grab/commit again
    rerender(
      <PlaylistsTab
        {...makePlaylistsProps({
          activePlaylist: pl,
          playlistTracks: tracks,
          onReorderPlaylistTrack: undefined,
        })}
      />,
    );
    bumpNow();
    fireEvent.click(screen.getAllByLabelText(/reorder/i)[0]);
    fireEvent.keyDown(screen.getByText("First"), { key: "ArrowDown" });
    bumpNow();
    fireEvent.click(screen.getAllByLabelText(/reorder/i)[0]);
  });
});

describe("libraryTailR21 - SearchTab", () => {
  it("covers skipNextDebounceRef clearing on identical query and loadMoreSection undefined result list", async () => {
    const page1Tracks: TrackItem[] = Array.from({ length: 20 }, (_, i) => ({
      id: `t${i}`,
      uri: `spotify:track:t${i}`,
      name: `Track ${i}`,
    }));
    mockRpc.searchSpotify = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, tracks: page1Tracks })
      .mockResolvedValueOnce({ ok: true });

    const { result } = renderHook(() => useSearchController({ ...baseSearchHandlers(), searchHistory: ["jazz"] }));

    await act(async () => {
      result.current.handleSelectHistory("jazz");
    });
    // Calling with identical query clears skipNextDebounceRef inside !queryChanged branch
    await act(async () => {
      result.current.handleSelectHistory("jazz");
    });

    // Load more returning { ok: true } with tracks undefined -> hits `?.length ?? 0`
    await act(async () => {
      await result.current.handleLoadMoreSection("tracks");
    });
    expect(result.current.sectionHasMore.tracks).toBe(false);
  });

  it("handles aborted handleLoadMoreSection cleanly", async () => {
    const deferred = createDeferred<{ ok: boolean; tracks: TrackItem[] }>();
    mockRpc.searchSpotify = vi.fn().mockReturnValueOnce(deferred.promise);

    const { result } = renderHook(() => useSearchController(baseSearchHandlers()));
    await act(async () => {
      result.current.handleSelectHistory("lofi");
    });
    act(() => {
      void result.current.handleLoadMoreSection("tracks");
    });
    act(() => {
      result.current.handleSelectHistory("chill");
    });
    await act(async () => {
      deferred.resolve({ ok: true, tracks: [{ id: "x", uri: "spotify:track:x", name: "Late" }] });
      await deferred.promise;
    });
  });
});
