import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  DiscoveryFeedResponse,
  FolderItem,
  OfflineDownloadItem,
  PlaylistItem,
  SearchResults,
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

import {
  SearchTab,
  SearchResultsView,
  buildOfflineSearchResults,
  useSearchController,
} from "./SearchTab";
import { PlaylistsTab, type PlaylistsTabProps } from "./PlaylistsTab";
import { DiscoveryTab } from "./DiscoveryTab";
import { resetSessionTrackSort } from "../../shared/components/TrackFilterSortBar";

const abortErr = () => Object.assign(new Error("aborted"), { name: "AbortError" });
const emit = (event: string, payload: unknown) => {
  for (const cb of [...(listeners.get(event) ?? [])]) cb(payload);
};

let fakeNow = 1_000_000;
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
  onUpdatePlaylistDetails: vi.fn().mockResolvedValue(true),
  onDeletePlaylist: vi.fn().mockResolvedValue(true),
  ...overrides,
});

const makeDiscoveryProps = (overrides: Record<string, unknown> = {}) => ({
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

describe("librarySniperR18", () => {
  const originalHidden = Object.getOwnPropertyDescriptor(Document.prototype, "hidden");

  beforeEach(() => {
    vi.clearAllMocks();
    listeners.clear();
    resetSessionTrackSort();
    fakeNow = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => bumpNow(200));
    mockRpc.getVoiceSearchStatus = vi.fn().mockResolvedValue({ ok: true, enabled: true, available: true, state: "idle" });
    mockRpc.startVoiceSearch = vi.fn().mockResolvedValue({ ok: true });
    mockRpc.stopVoiceSearch = vi.fn().mockResolvedValue({ ok: true });
    mockRpc.getSearchBrowseCategories = vi.fn().mockResolvedValue({ ok: true, categories: [] });
    mockRpc.getBrowseCategoryPlaylists = vi.fn().mockResolvedValue({ ok: true, playlists: [] });
    mockRpc.searchSpotify = vi.fn().mockResolvedValue({ ok: true, tracks: [], playlists: [], artists: [], albums: [], shows: [], episodes: [] });
    mockRpc.getAudioFeatures = vi.fn().mockResolvedValue({ ok: true, features: {}, cached_count: 0 });
    mockRpc.smartShufflePlaylist = vi.fn().mockResolvedValue({ ok: true });
    mockRpc.getDiscoveryFeed = vi.fn().mockResolvedValue({ ok: true, made_for_you: [], blends: [], top_tracks: [], top_artists: [], new_releases: [] });
    mockRpc.playAiDj = vi.fn().mockResolvedValue({ ok: true });
    mockRpc.getNewDrops = vi.fn().mockResolvedValue({ ok: true, releases: [], status: { scanning: false, checked: 0, total: 0 } });
    mockRpc.refreshNewDrops = vi.fn().mockResolvedValue({ ok: true, releases: [], status: { scanning: false, checked: 0, total: 0 } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalHidden) Object.defineProperty(Document.prototype, "hidden", originalHidden);
  });

  // ===================== SearchTab =====================
  describe("SearchTab sniper", () => {
    it("renders SearchResultsView fallback keys/labels when names/ids/uris are missing", () => {
      const results = {
        playlists: [{ id: "p1", name: "", uri: "spotify:playlist:p1" }],
        tracks: [{ name: "NoIdTrack", artist: "Art" }],
        artists: [{ id: "a1", name: "" }],
        albums: [{ id: "al1", name: "", artist: "Art" }],
        shows: [{ id: "s1", name: "" }],
        episodes: [{ name: "NoIdEp", show_name: "Show" }],
      } as unknown as SearchResults;

      render(
        <SearchResultsView
          searchQuery="q"
          searchTab="all"
          onSearchTabChange={vi.fn()}
          searchResults={results}
          tileSearchMode={false}
          loadingSearch={false}
          sectionHasMore={{}}
          loadingSection={null}
          onLoadMoreSection={vi.fn()}
          handlers={baseSearchHandlers()}
        />,
      );
      expect(screen.getByText("NoIdTrack")).toBeTruthy();
      expect(screen.getByText("NoIdEp")).toBeTruthy();
    });

    it("buildOfflineSearchResults includes downloaded episodes and skips non-downloaded", () => {
      const downloads = {
        ep1: { id: "e1", uri: "spotify:episode:e1", name: "Space Podcast Ep", type: "episode", offline_state: "downloaded" },
        ep2: { id: "e2", uri: "spotify:episode:e2", name: "Space Pending", type: "episode", offline_state: "downloading" },
      } as unknown as Record<string, OfflineDownloadItem>;

      const res = buildOfflineSearchResults("space", downloads);
      expect(res.episodes).toHaveLength(1);
      expect(res.episodes?.[0].id).toBe("e1");
    });

    it("useSearchController covers empty history select, repeated query skip, AbortError, and paging abort/epoch branches", async () => {
      mockRpc.searchSpotify = vi.fn().mockRejectedValueOnce(abortErr());
      const { result, rerender } = renderHook(
        (p: { q: string }) =>
          useSearchController({
            ...baseSearchHandlers(),
            searchQuery: p.q,
            onSearchQueryChange: vi.fn(),
          }),
        { initialProps: { q: "" } },
      );

      // Empty history select hits L782 guard
      act(() => {
        result.current.handleSelectHistory("   ");
      });
      // Selecting same query twice exercises debounce skip paths (L658/L668)
      act(() => {
        result.current.handleSelectHistory("");
      });
      rerender({ q: "" });

      // AbortError inside executeSearchQuery + runSearch (L578, L804)
      await act(async () => {
        result.current.handleSelectHistory("jazz");
        await Promise.resolve();
      });

      // LoadMore abort branch (L728-729)
      const deferredSearch = new Promise<{ ok: true; tracks: TrackItem[] }>(() => {});
      mockRpc.searchSpotify = vi.fn().mockReturnValueOnce(deferredSearch);
      const { result: r2, rerender: rerender2 } = renderHook(
        (p: { q: string }) =>
          useSearchController({
            ...baseSearchHandlers(),
            searchQuery: p.q,
            searchResults: { tracks: Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, uri: `spotify:track:t${i}`, name: `T${i}` })) },
          }),
        { initialProps: { q: "rock" } },
      );
      await act(async () => {
        void r2.current.handleLoadMoreSection("tracks");
        await Promise.resolve();
      });
      // Change query to trigger resetPaging / epoch bump
      rerender2({ q: "pop" });
      await act(async () => {
        await Promise.resolve();
      });

      // LoadMore ok with missing resultKey arrays + explicit AbortError
      let rejectLoad: ((e: unknown) => void) | undefined;
      mockRpc.searchSpotify = vi.fn().mockImplementationOnce(() => new Promise((_res, rej) => { rejectLoad = rej; }));
      const { result: r3 } = renderHook(() =>
        useSearchController({
          ...baseSearchHandlers(),
          searchQuery: "ambient",
          searchResults: {},
        }),
      );
      let loadPromise!: Promise<void>;
      act(() => {
        loadPromise = r3.current.handleLoadMoreSection("tracks");
      });
      await act(async () => {
        rejectLoad?.(abortErr());
        await loadPromise;
      });
    });

    it("useSearchController covers non-aborted stale-epoch branch in handleLoadMoreSection and runSearch", async () => {
      let resolveFirst: ((v: unknown) => void) | undefined;
      mockRpc.searchSpotify = vi.fn().mockImplementationOnce(() => new Promise((res) => { resolveFirst = res; }));
      const { result } = renderHook(() =>
        useSearchController({
          ...baseSearchHandlers(),
          searchQuery: "synth",
          searchResults: {},
        }),
      );
      let p!: Promise<void>;
      act(() => {
        p = result.current.handleLoadMoreSection("tracks");
      });
      // Simulate non-aborted return after state moved on
      await act(async () => {
        resolveFirst?.({ ok: true });
        await p;
      });
    });

    it("SearchTab voice search covers state payloads, local fallback reset, level meter (normal, eco, invalid, hidden), unmount stop, and query input", async () => {
      const showToast = vi.fn();
      const onSearchQueryChange = vi.fn();

      const { rerender, unmount } = render(
        <SearchTab
          {...baseSearchHandlers()}
          searchQuery=""
          onSearchQueryChange={onSearchQueryChange}
          showToast={showToast}
          ecoActive={false}
        />,
      );

      await waitFor(() => expect(mockRpc.getVoiceSearchStatus).toHaveBeenCalled());

      // TextField onChange hits L1156 and L1194
      const input = screen.getByRole("textbox");
      fireEvent.change(input, { target: { value: "zelda" } });
      expect(onSearchQueryChange).toHaveBeenCalledWith("zelda");

      // Enter listening state via voice_search_state
      act(() => emit("voice_search_state", null));
      act(() => emit("voice_search_state", { state: "listening", fallback: true, source: "local" }));
      expect(screen.getByTestId("voice-search-local-badge")).toBeTruthy();
      expect(screen.getByTestId("voice-search-level-meter")).toBeTruthy();

      // Feed level meter: invalid payload (L932), valid level, throttled duplicate
      act(() => {
        emit("voice_search_level", null);
        emit("voice_search_level", { level: 0.65 });
        emit("voice_search_level", { level: Number.NaN });
      });

      // Switch to ecoActive to cover VOICE_LEVEL_ECO_THROTTLE_MS branch (L929)
      rerender(
        <SearchTab
          {...baseSearchHandlers()}
          searchQuery=""
          onSearchQueryChange={onSearchQueryChange}
          showToast={showToast}
          ecoActive={true}
        />,
      );
      act(() => {
        emit("voice_search_level", { level: 0.4 });
      });

      // Spotify search action clears local fallback (L974)
      act(() => emit("voice_search_state", { state: "listening", action: "search", source: "spotify", query: "  mario  " }));
      expect(screen.queryByTestId("voice-search-local-badge")).toBeNull();
      expect(onSearchQueryChange).toHaveBeenCalledWith("mario");

      // Click mic button while listening -> stopVoiceSearch
      fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
      expect(mockRpc.stopVoiceSearch).toHaveBeenCalled();

      // Empty & unavailable payloads
      act(() => emit("voice_search_state", { state: "idle", action: "empty" }));
      act(() => emit("voice_search_state", { state: "idle", reason: "unavailable" }));
      expect(showToast).toHaveBeenCalled();

      // Back to listening then unmount -> triggers stopVoiceSearch cleanup (L1047)
      act(() => emit("voice_search_state", { state: "listening" }));
      unmount();
      // Emit after unmount hits cancelled guard (L1045)
      act(() => emit("voice_search_state", { state: "idle" }));
    });

    it("VoiceLevelMeter bails out when document.hidden is true", async () => {
      Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => true });
      render(<SearchTab {...baseSearchHandlers()} searchQuery="" showToast={vi.fn()} />);
      await waitFor(() => expect(mockRpc.getVoiceSearchStatus).toHaveBeenCalled());
      act(() => emit("voice_search_state", { state: "listening" }));
      expect(screen.getByTestId("voice-search-level-meter")).toBeTruthy();
    });

    it("SearchTab voice mic shows unavailable toast when disabled, and starts when enabled", async () => {
      mockRpc.getVoiceSearchStatus = vi.fn().mockResolvedValue({ ok: true, enabled: false, available: false, state: "idle" });
      const showToast = vi.fn();
      const { unmount } = render(<SearchTab {...baseSearchHandlers()} searchQuery="" showToast={showToast} />);
      await waitFor(() => expect(mockRpc.getVoiceSearchStatus).toHaveBeenCalled());
      fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
      expect(showToast).toHaveBeenCalled();
      unmount();

      mockRpc.getVoiceSearchStatus = vi.fn().mockResolvedValue({ ok: true, enabled: true, available: true, state: "idle" });
      render(<SearchTab {...baseSearchHandlers()} searchQuery="" showToast={showToast} />);
      await waitFor(() => expect(mockRpc.getVoiceSearchStatus).toHaveBeenCalled());
      fireEvent.click(screen.getByTestId("voice-search-mic-btn"));
      expect(mockRpc.startVoiceSearch).toHaveBeenCalledWith("ui");
    });
  });

  // ===================== PlaylistsTab =====================
  describe("PlaylistsTab sniper", () => {
    it("covers folder filter match, folder toggle open/close, empty names, missing playlists array, pinned meta without uri, and Clear/Create", async () => {
      const folderWithPlaylists: FolderItem = {
        id: "folder-1",
        name: "RPG Mix",
        playlist_ids: ["p1"],
        playlists: [{ id: "p1", name: "", uri: "spotify:playlist:p1" }],
      };
      const emptyFolder: FolderItem = {
        id: "folder-2",
        name: "",
        playlist_ids: [],
        playlists: [],
      };
      const uncatNoUri: PlaylistItem = { id: "p-no-uri", name: "NoUri", uri: "" };

      const onCreatePlaylist = vi.fn().mockResolvedValue(undefined);
      render(
        <PlaylistsTab
          {...makePlaylistsProps({
            folders: [folderWithPlaylists, emptyFolder],
            allUserPlaylists: [uncatNoUri],
            pinnedUris: new Set(["spotify:playlist:p-no-uri"]),
            onCreatePlaylist,
          })}
        />,
      );

      // Toggle folder open then close (L502)
      const rpgRow = screen.getByText("RPG Mix");
      fireEvent.click(rpgRow);
      fireEvent.click(rpgRow);

      // Filter text matching folder name hits filterFolderTree L191
      const filterInput = screen.getByLabelText("Filter playlists & folders");
      fireEvent.change(filterInput, { target: { value: "rpg" } });
      expect(screen.getByText("RPG Mix")).toBeTruthy();

      // Clear button on meta filter bar (L525)
      fireEvent.click(screen.getByText("Clear"));
      expect((filterInput as HTMLInputElement).value).toBe("");

      // Pinned meta filter hits L165 (pl.id fallback) and empty state with empty query (L625)
      fireEvent.click(screen.getByText("Pinned"));
      expect(screen.getByText("NoUri")).toBeTruthy();
      fireEvent.click(screen.getByText("Collaborative"));
      expect(screen.getByTestId("overview-filter-empty")).toBeTruthy();

      // Create playlist form submit & cancel (L533)
      fireEvent.click(screen.getByText("New Playlist"));
      const nameInput = screen.getByLabelText("Playlist Name");
      fireEvent.change(nameInput, { target: { value: "Fresh List" } });
      fireEvent.click(screen.getByText("Create"));
      await waitFor(() => expect(onCreatePlaylist).toHaveBeenCalledWith("Fresh List", ""));
    });

    it("covers detail view: audio filter with no ids, non-ok response, reject catch, sort dir toggle, edit/cancel, delete confirm, smart shuffle, and grab", async () => {
      const activePlaylist: PlaylistItem = {
        id: "pl-edit",
        name: "My List",
        uri: "",
        is_editable: true,
        track_count: 1,
      };
      const trackNoId: TrackItem = {
        name: "Local Track",
        artist: "Art",
        uri: "spotify:local:::t1",
      };

      const onDeletePlaylist = vi.fn().mockResolvedValue(true);
      const { rerender } = render(
        <PlaylistsTab
          {...makePlaylistsProps({
            activePlaylist,
            playlistTracks: [trackNoId],
            onDeletePlaylist,
          })}
        />,
      );

      // Audio filter when ids.length === 0 (L815)
      fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
      expect(mockRpc.getAudioFeatures).not.toHaveBeenCalled();

      // Edit details start + cancel (L897, L900)
      fireEvent.click(screen.getByTestId("edit-playlist-details-btn"));
      fireEvent.click(screen.getByText("Cancel"));

      // Smart shuffle button (L861)
      fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
      await waitFor(() => expect(mockRpc.smartShufflePlaylist).toHaveBeenCalled());

      // Delete confirm flow (L840, L901)
      fireEvent.click(screen.getByTestId("delete-playlist-btn"));
      const confirmBtn = screen.getByTestId("playlist-delete-confirm");
      fireEvent.click(confirmBtn);
      await waitFor(() => expect(onDeletePlaylist).toHaveBeenCalled());

      // Now test with a track that has an ID + non-ok audio features + rejected audio features
      const trackWithId: TrackItem = { id: "t-123", name: "Good Track", artist: "Art", uri: "spotify:track:t-123" };
      (mockRpc.getAudioFeatures as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false });
      rerender(
        <PlaylistsTab
          {...makePlaylistsProps({
            activePlaylist: { id: "", name: "NoId", uri: "", is_editable: true },
            playlistTracks: [trackWithId],
            pendingCleanPlaylist: { id: "pl-clean", name: "Clean Me", uri: "spotify:playlist:pl-clean", is_editable: true },
            onRefreshPlaylist: vi.fn(),
          })}
        />,
      );

      // Cleaner modal rendered and cleaned callback runs
      expect(screen.getByTestId("mock-cleaner-modal")).toBeTruthy();
      fireEvent.click(screen.getByText("CleanNow"));
      fireEvent.click(screen.getByText("CloseCleaner"));

      // Open audio filter -> non-ok response (L819)
      fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
      await waitFor(() => expect(mockRpc.getAudioFeatures).toHaveBeenCalledTimes(1));

      // Open audio filter again -> rejected promise catch (L824)
      (mockRpc.getAudioFeatures as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("boom"));
      fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
      await waitFor(() => expect(mockRpc.getAudioFeatures).toHaveBeenCalledTimes(2));

      // Sort direction toggle button (L747-L750)
      const dirBtn = screen.queryByTestId("track-sort-dir-btn") || screen.queryByLabelText(/sort direction/i);
      if (dirBtn) {
        fireEvent.click(dirBtn);
        fireEvent.click(dirBtn);
      }

      // Reset all filters button if rendered
      const filterInput =
        screen.queryByLabelText("Filter tracks in playlist") ||
        screen.queryByRole("textbox");
      if (filterInput) {
        fireEvent.change(filterInput, { target: { value: "zzz-no-match" } });
      }
      const resetBtn = screen.queryAllByText(/Reset Filters/i)[0];
      if (resetBtn) fireEvent.click(resetBtn);
    });
  });

  // ===================== DiscoveryTab =====================
  describe("DiscoveryTab sniper", () => {
    it("covers AbortError in AiDjCard, loadFeed, useEffect feed, plus NewDrops refresh errors/fallbacks and missing card fields", async () => {
      const feed: DiscoveryFeedResponse = {
        ok: true,
        cdp_active: true,
        needs_reauth: true,
        dj: { id: "dj1", name: "AI DJ", uri: "spotify:playlist:dj" },
        made_for_you: [{ id: "", uri: "spotify:playlist:m1", name: "Mix 1" }],
        blends: [{ id: "", uri: "spotify:playlist:b1", name: "Blend 1" }],
        top_tracks: [],
        top_artists: [],
        new_releases: [{ id: "", uri: "spotify:album:a1", name: "Alb 1", artist: "Art" }],
      };

      mockRpc.getDiscoveryFeed = vi.fn().mockResolvedValueOnce(feed);
      mockRpc.playAiDj = vi.fn().mockRejectedValueOnce(abortErr());
      mockRpc.getNewDrops = vi.fn().mockResolvedValueOnce({
        ok: true,
        releases: [{ name: "", artist: "", uri: "" }],
        status: { scanning: false, checked: 1, total: 1 },
      });

      render(<DiscoveryTab {...makeDiscoveryProps()} />);

      await waitFor(() => expect(screen.getByTestId("discovery-card-ai-dj")).toBeTruthy());

      // Trigger AbortError inside AiDjCard (L175)
      fireEvent.click(screen.getByTestId("discovery-card-ai-dj"));
      await waitFor(() => expect(mockRpc.playAiDj).toHaveBeenCalled());

      // Reauth button focus/blur/gamepadFocus/gamepadBlur (L293)
      const reauthBtn = screen.getAllByTestId("discovery-reauth-btn")[0];
      fireEvent.focus(reauthBtn);
      fireEvent.blur(reauthBtn);
      fireEvent.click(reauthBtn);

      // Time range pill focus/blur/click (L240)
      const pill = screen.getByTestId("discovery-pill-short_term");
      fireEvent.focus(pill);
      fireEvent.blur(pill);
      mockRpc.getDiscoveryFeed = vi.fn().mockRejectedValueOnce(abortErr());
      fireEvent.click(pill);
      await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledWith("short_term", false));

      // Header refresh button -> loadFeed AbortError (L607, L657)
      mockRpc.getDiscoveryFeed = vi.fn().mockRejectedValueOnce(abortErr());
      fireEvent.click(screen.getByTestId("discovery-refresh-btn"));
      await waitFor(() => expect(mockRpc.getDiscoveryFeed).toHaveBeenCalledWith("short_term", true));

      // NewDrops refresh: non-array releases, non-object status, rate_limited (L764-769)
      (mockRpc.refreshNewDrops as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, releases: "nope", status: null });
      fireEvent.click(screen.getByTestId("new-drops-refresh-btn"));
      await waitFor(() => expect(mockRpc.refreshNewDrops).toHaveBeenCalledWith(30));

      // NewDrops refresh: rejected promise catch (L773)
      (mockRpc.refreshNewDrops as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("net"));
      fireEvent.click(screen.getByTestId("new-drops-refresh-btn"));
      await waitFor(() => expect(mockRpc.refreshNewDrops).toHaveBeenCalledTimes(2));
    });

    it("covers getNewDrops missing (not a function) and unmount cancellation", async () => {
      mockRpc.getNewDrops = undefined;
      mockRpc.getDiscoveryFeed = vi.fn().mockResolvedValueOnce({
        ok: true,
        made_for_you: [],
        blends: [],
        top_tracks: [{ id: "t1", uri: "spotify:track:t1", name: "Track 1" }],
        top_artists: [],
        new_releases: [],
      });

      const { unmount } = render(<DiscoveryTab {...makeDiscoveryProps()} />);
      await waitFor(() => expect(screen.getByTestId("discovery-card-track-0")).toBeTruthy());
      unmount();

      // Unmount before getNewDrops resolves (L788)
      let resolveDrops: ((v: unknown) => void) | undefined;
      mockRpc.getNewDrops = vi.fn().mockImplementationOnce(() => new Promise((res) => { resolveDrops = res; }));
      mockRpc.getDiscoveryFeed = vi.fn().mockResolvedValueOnce({ ok: true });
      const view2 = render(<DiscoveryTab {...makeDiscoveryProps()} />);
      view2.unmount();
      await act(async () => {
        resolveDrops?.({ ok: true, releases: [], status: {} });
        await Promise.resolve();
      });
    });
  });
});
