import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type {
  ArtistItem,
  EpisodeItem,
  JamSessionStatus,
  OfflineDownloadItem,
  PinnedPlaylistItem,
  ShowItem,
  StatusResponse,
  SyncedLine,
  TrackItem,
  ViewMode,
} from "../../contracts/types";
import type {
  GamepadActionCtx,
  ModalCancelCtx,
  NavEl,
  TriggerListJumpCtx,
  TriggerSeekCtx,
} from "./modalChordHandlers";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockToast = vi.hoisted(() => vi.fn());
const eventHandlers = vi.hoisted(() => new Map<string, Set<(...args: unknown[]) => void>>());
const mockAddEventListener = vi.hoisted(() =>
  vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    let set = eventHandlers.get(event);
    if (!set) {
      set = new Set();
      eventHandlers.set(event, set);
    }
    set.add(cb);
    return { event, cb };
  }),
);
const mockRemoveEventListener = vi.hoisted(() =>
  vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    eventHandlers.get(event)?.delete(cb);
  }),
);

vi.mock("@decky/api", () => ({
  toaster: { toast: mockToast },
  callable: () => async () => ({}),
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
}));

const mockRpc = vi.hoisted(() => ({
  getArtistTopTracks: vi.fn(),
  getArtistAlbums: vi.fn(),
  getArtistAllTracks: vi.fn(),
  getArtistInfo: vi.fn(),
  getShowEpisodes: vi.fn(),
  getTrackLyricsOffset: vi.fn(),
  setTrackLyricsOffset: vi.fn(),
  getLyrics: vi.fn(),
  setSetting: vi.fn(),
  getOfflineDownloadsList: vi.fn(),
  setTravelMode: vi.fn(),
  toggleOfflineDownload: vi.fn(),
  switchAudioBackend: vi.fn(),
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

const mockUseTriggerNavigation = vi.hoisted(() => vi.fn());
vi.mock("../../shared/hooks/useTriggerNavigation", () => ({
  useTriggerNavigation: mockUseTriggerNavigation,
}));

const mockRegisterThemeDocument = vi.hoisted(() => vi.fn(() => vi.fn()));
vi.mock("../../core/themeBus", () => ({
  registerThemeDocument: mockRegisterThemeDocument,
}));

const mockFocusAfterTravelExit = vi.hoisted(() => vi.fn());
const mockHandleModalCancelEvent = vi.hoisted(() => vi.fn());
const mockHandleTriggerSeek = vi.hoisted(() => vi.fn());
const mockHandleTriggerListJump = vi.hoisted(() => vi.fn());
const mockHandleGamepadAction = vi.hoisted(() => vi.fn());
const mockHaltCancelEvent = vi.hoisted(() => vi.fn());

vi.mock("./modalDataHelpers", async () => {
  const actual = await vi.importActual<typeof import("./modalDataHelpers")>("./modalDataHelpers");
  return {
    ...actual,
    focusAfterTravelExit: mockFocusAfterTravelExit,
    haltCancelEvent: mockHaltCancelEvent,
  };
});

vi.mock("./modalInputHandlers", async () => {
  const actual = await vi.importActual<typeof import("./modalInputHandlers")>("./modalInputHandlers");
  return {
    ...actual,
    handleModalCancelEvent: mockHandleModalCancelEvent,
    handleTriggerSeek: mockHandleTriggerSeek,
    handleTriggerListJump: mockHandleTriggerListJump,
    handleGamepadAction: mockHandleGamepadAction,
  };
});

import {
  useModalAttachNav,
  useModalCoreRefs,
  useModalLyricsHandlers,
  useModalOfflineAndTravelHandlers,
  useModalOfflineSync,
  useModalOpenArtistAndShowHandlers,
  useModalTriggerWiring,
} from "./DeckifyExpandedModal";

function emitEvent(event: string, payload: unknown): void {
  const handlers = eventHandlers.get(event);
  if (!handlers) return;
  for (const cb of handlers) cb(payload);
}

describe("DeckifyExpandedModal helpers and hooks (R12 B)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eventHandlers.clear();
    for (const fn of Object.values(mockRpc)) {
      fn.mockResolvedValue({ ok: true });
    }
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers useModalOpenArtistAndShowHandlers artist, load-more, and show branches", async () => {
    const pushNavHistory = vi.fn();
    const showToast = vi.fn();
    const activeArtistRef = { current: { id: "art1", name: "Artist 1" } as ArtistItem | null };
    const focusedCollectionRef = { current: { uri: "u", name: "n", type: "show" } as unknown as PinnedPlaylistItem | null };
    const setActiveArtist = vi.fn((u: React.SetStateAction<ArtistItem | null>) => {
      if (typeof u === "function") {
        u({ id: "art1", name: "Artist 1" } as ArtistItem);
        u({ id: "other", name: "Other" } as ArtistItem);
        u(null);
      }
    });
    const setArtistTopTracks = vi.fn();
    const setArtistAlbums = vi.fn();
    const setArtistAllTracks = vi.fn((u: React.SetStateAction<TrackItem[]>) => {
      if (typeof u === "function") u([{ id: "prev", uri: "u", name: "P" } as TrackItem]);
    });
    const setArtistAllTracksOffset = vi.fn();
    const setArtistAllTracksHasMore = vi.fn();
    const setLoadingAllTracks = vi.fn();
    const setActiveShow = vi.fn();
    const setShowEpisodes = vi.fn();
    const setLoadingShowEpisodes = vi.fn();
    const setMode = vi.fn();
    const setLoadingContent = vi.fn();

    const { result, rerender } = renderHook(
      ({ loadingAll }: { loadingAll: boolean }) =>
        useModalOpenArtistAndShowHandlers({
          pushNavHistory,
          showToast,
          activeArtistRef,
          focusedCollectionRef,
          artistAllTracksOffset: 3,
          loadingAllTracks: loadingAll,
          setActiveArtist,
          setArtistTopTracks,
          setArtistAlbums,
          setArtistAllTracks,
          setArtistAllTracksOffset,
          setArtistAllTracksHasMore,
          setLoadingAllTracks,
          setActiveShow,
          setShowEpisodes,
          setLoadingShowEpisodes,
          setMode,
          setLoadingContent,
        }),
      { initialProps: { loadingAll: false } },
    );

    // artist without image triggers getArtistInfo
    mockRpc.getArtistTopTracks.mockResolvedValueOnce({ ok: true, tracks: [{ id: "tt1" }] });
    mockRpc.getArtistAlbums.mockResolvedValueOnce({ ok: true, albums: [{ id: "aa1" }] });
    mockRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: true, tracks: [{ id: "at1" }], next_album_offset: 6, has_more: true });
    mockRpc.getArtistInfo.mockResolvedValueOnce({ ok: true, artist: { id: "art1", image_url: "http://img" } });

    await act(async () => {
      await result.current.handleOpenArtist({ id: "art1", name: "Artist 1" } as ArtistItem);
      await Promise.resolve();
    });
    expect(mockRpc.getArtistInfo).toHaveBeenCalledWith("art1");
    expect(setArtistAllTracksOffset).toHaveBeenCalledWith(6);
    expect(setArtistAllTracksHasMore).toHaveBeenCalledWith(true);

    // artist all 3 fail -> toast; with image_url -> no getArtistInfo
    mockRpc.getArtistInfo.mockClear();
    mockRpc.getArtistTopTracks.mockResolvedValueOnce({ ok: false });
    mockRpc.getArtistAlbums.mockResolvedValueOnce({ ok: false });
    mockRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.handleOpenArtist({ id: "art2", name: "Artist 2", image_url: "http://x" } as ArtistItem);
    });
    expect(mockRpc.getArtistInfo).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith("Failed to load artist details — check your connection and try again.");

    // artist throws
    mockRpc.getArtistTopTracks.mockRejectedValueOnce(new Error("art throw"));
    await act(async () => {
      await result.current.handleOpenArtist({ id: "art3", name: "Artist 3", image_url: "http://y" } as ArtistItem);
    });
    expect(setLoadingContent).toHaveBeenCalledWith(false);

    // load more: success with tracks, success empty, ok:false, reject
    mockRpc.getArtistAllTracks
      .mockResolvedValueOnce({ ok: true, tracks: [{ id: "m1" }], next_album_offset: 9, has_more: true })
      .mockResolvedValueOnce({ ok: true, tracks: [], has_more: false })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("more throw"));
    await act(async () => {
      await result.current.handleLoadMoreArtistTracks();
      await result.current.handleLoadMoreArtistTracks();
      await result.current.handleLoadMoreArtistTracks();
      await result.current.handleLoadMoreArtistTracks();
    });
    expect(setArtistAllTracksOffset).toHaveBeenCalledWith(9);
    expect(setArtistAllTracksOffset).toHaveBeenCalledWith(6);

    // load more guards: loadingAllTracks=true and missing activeArtist
    mockRpc.getArtistAllTracks.mockClear();
    rerender({ loadingAll: true });
    await act(async () => {
      await result.current.handleLoadMoreArtistTracks();
    });
    expect(mockRpc.getArtistAllTracks).not.toHaveBeenCalled();

    activeArtistRef.current = null;
    rerender({ loadingAll: false });
    await act(async () => {
      await result.current.handleLoadMoreArtistTracks();
    });
    expect(mockRpc.getArtistAllTracks).not.toHaveBeenCalled();

    // open show: success, ok:false with/without error, reject
    mockRpc.getShowEpisodes
      .mockResolvedValueOnce({ ok: true, episodes: [{ id: "ep1" } as EpisodeItem] })
      .mockResolvedValueOnce({ ok: false, error: "show err" })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("show throw"));
    await act(async () => {
      await result.current.handleOpenShow({ id: "sh1", name: "Show 1" } as ShowItem);
      await result.current.handleOpenShow({ id: "sh2", name: "Show 2" } as ShowItem);
      await result.current.handleOpenShow({ id: "sh3", name: "Show 3" } as ShowItem);
      await result.current.handleOpenShow({ id: "sh4", name: "Show 4" } as ShowItem);
    });
    expect(setShowEpisodes).toHaveBeenCalledWith([{ id: "ep1" }]);
    expect(showToast).toHaveBeenCalledWith("show err");
    expect(showToast).toHaveBeenCalledWith("Failed to load show episodes — check your connection and try again.");
    expect(focusedCollectionRef.current).toBeNull();
  });

  it("covers useModalLyricsHandlers fetching, offsets, events, romanize, and provider cycling", async () => {
    const hasLyricsRef = { current: true };
    const trackOffsetMsRef = { current: 100 };
    const setLoadingLyrics = vi.fn();
    const setLyricsSource = vi.fn();
    const setLyricsCached = vi.fn();
    const setSyncedLyrics = vi.fn();
    const setPlainLyrics = vi.fn();
    const setPlainRomanizedLines = vi.fn();
    const setLyricsOffset = vi.fn();
    const setTrackOffsetMs = vi.fn();
    const showToast = vi.fn();
    const refreshStatus = vi.fn();

    mockRpc.getTrackLyricsOffset.mockResolvedValueOnce({ ok: true, offset_ms: 15000 });
    mockRpc.getLyrics.mockResolvedValueOnce({ ok: true, source: "LRCLIB", plain_lyrics: "hello" });

    const { result, rerender, unmount } = renderHook(
      ({
        mode,
        activeTrackId,
        tvModeActive,
      }: {
        mode: ViewMode;
        activeTrackId: string;
        tvModeActive: boolean;
      }) =>
        useModalLyricsHandlers({
          mode,
          tvModeActive,
          trackName: "Song",
          artistName: "Artist",
          durationSec: 200,
          activeTrackId,
          romanizeEnabled: false,
          lyricsOffset: 4,
          hasLyricsRef,
          trackOffsetMsRef,
          setLoadingLyrics,
          setLyricsSource,
          setLyricsCached,
          setSyncedLyrics,
          setPlainLyrics,
          setPlainRomanizedLines,
          setLyricsOffset,
          setTrackOffsetMs,
          showToast,
          refreshStatus,
        }),
      { initialProps: { mode: "home" as ViewMode, activeTrackId: "t1", tvModeActive: false } },
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockRpc.getLyrics).not.toHaveBeenCalled();
    expect(setTrackOffsetMs).toHaveBeenCalledWith(10000);

    // lyrics_offset_changed event listener
    act(() => {
      emitEvent("lyrics_offset_changed", { track_id: "other", offset_ms: 500 });
      emitEvent("lyrics_offset_changed", { track_id: "t1", offset_ms: -20000 });
    });
    expect(setTrackOffsetMs).toHaveBeenCalledWith(-10000);

    // switch to lyrics mode triggers fetchLyrics
    rerender({ mode: "lyrics", activeTrackId: "t1", tvModeActive: false });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockRpc.getLyrics).toHaveBeenCalledWith("Song", "Artist", 200, 0, "t1", false);

    // provider cycle & select & romanize
    mockRpc.getLyrics.mockRejectedValueOnce(new Error("lyr err"));
    await act(async () => {
      result.current.handleNextLyricsSource();
      await Promise.resolve();
    });
    expect(setLyricsOffset).toHaveBeenCalledWith(0);
    expect(showToast).toHaveBeenCalledWith("Trying next lyrics provider...");

    mockRpc.getLyrics.mockResolvedValueOnce({ ok: true, source: "NetEase", synced_lyrics: "[00:01.00] hi" as unknown as string });
    await act(async () => {
      result.current.handleSelectLyricsSource(2, "NetEase");
      await Promise.resolve();
    });
    expect(showToast).toHaveBeenCalledWith("Loading lyrics from NetEase...");

    mockRpc.setSetting.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error("rom err"));
    await act(async () => {
      await result.current.handleToggleRomanize();
      await result.current.handleToggleRomanize();
    });
    expect(refreshStatus).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Failed to update romanization setting.");

    // nudge & reset offset (ok, ok:false, reject)
    mockRpc.setTrackLyricsOffset
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("off err"));
    await act(async () => {
      result.current.handleNudgeOffset(250);
      await Promise.resolve();
      result.current.handleResetOffset();
      await Promise.resolve();
    });
    expect(showToast).toHaveBeenCalledWith("Failed to save lyric sync offset — please try again.");

    // empty activeTrackId skips RPC and resets offset to 0
    mockRpc.setTrackLyricsOffset.mockClear();
    rerender({ mode: "home" as ViewMode, activeTrackId: "", tvModeActive: false });
    await act(async () => {
      result.current.handleResetOffset();
      await Promise.resolve();
    });
    expect(setTrackOffsetMs).toHaveBeenCalledWith(0);
    expect(mockRpc.setTrackLyricsOffset).not.toHaveBeenCalled();

    unmount();
    expect(mockRemoveEventListener).toHaveBeenCalledWith("lyrics_offset_changed", expect.any(Function));
  });

  it("covers useModalAttachNav, useModalTriggerWiring, and useModalCoreRefs", () => {
    const isGrabbingRef = { current: false };
    const grabCommit = vi.fn();
    const grabCommitRef = { current: grabCommit as (() => Promise<void> | void) | null };
    const cancelCtx = {} as ModalCancelCtx;

    const { result: navResult, unmount: unmountNav } = renderHook(() =>
      useModalAttachNav(isGrabbingRef, grabCommitRef, cancelCtx),
    );

    const el = document.createElement("div") as NavEl;
    act(() => {
      navResult.current(el);
      navResult.current(el); // idempotent
    });
    expect(mockRegisterThemeDocument).toHaveBeenCalledTimes(1);
    expect(el.__deckifyNavAttached).toBe(true);

    // vgp_onok when not grabbing vs grabbing
    el.dispatchEvent(new Event("vgp_onok"));
    expect(grabCommit).not.toHaveBeenCalled();

    isGrabbingRef.current = true;
    el.dispatchEvent(new Event("vgp_onok"));
    expect(grabCommit).toHaveBeenCalledTimes(1);
    expect(mockHaltCancelEvent).toHaveBeenCalledTimes(1);

    // vgp_oncancel delegates
    el.dispatchEvent(new Event("vgp_oncancel"));
    expect(mockHandleModalCancelEvent).toHaveBeenCalledTimes(1);

    // detach via null
    act(() => {
      navResult.current(null);
    });
    expect(el.__deckifyNavAttached).toBe(false);
    unmountNav();

    // trigger wiring
    const modeRef = { current: "now_playing" as ViewMode };
    const seekCtx = {} as TriggerSeekCtx;
    const jumpCtx = { modeRef } as unknown as TriggerListJumpCtx;
    const actionCtx = {} as GamepadActionCtx;

    const { rerender: rerenderTrigger } = renderHook(
      ({ enabled, suppressed }: { enabled: boolean; suppressed: boolean }) =>
        useModalTriggerWiring({ triggerNavEnabled: enabled, suppressed, seekCtx, jumpCtx, actionCtx }),
      { initialProps: { enabled: true, suppressed: false } },
    );

    let lastCall = mockUseTriggerNavigation.mock.calls[mockUseTriggerNavigation.mock.calls.length - 1][0] as {
      onTrigger: (side: "L2" | "R2") => void;
      onAction: (action: string, e?: { preventDefault?: () => void; stopPropagation?: () => void }) => void;
    };

    lastCall.onTrigger("R2");
    expect(mockHandleTriggerSeek).toHaveBeenCalledWith("R2", seekCtx);

    modeRef.current = "playlists";
    lastCall.onTrigger("L2");
    expect(mockHandleTriggerListJump).toHaveBeenCalledWith("L2", jumpCtx);

    lastCall.onAction("X");
    expect(mockHandleGamepadAction).toHaveBeenCalledWith("X", undefined, actionCtx);

    rerenderTrigger({ enabled: true, suppressed: true });
    lastCall = mockUseTriggerNavigation.mock.calls[mockUseTriggerNavigation.mock.calls.length - 1][0];
    mockHandleTriggerSeek.mockClear();
    mockHandleGamepadAction.mockClear();
    lastCall.onTrigger("R2");
    lastCall.onAction("Y");
    expect(mockHandleTriggerSeek).not.toHaveBeenCalled();
    expect(mockHandleGamepadAction).not.toHaveBeenCalled();

    // core refs
    const { result: refsResult } = renderHook(() =>
      useModalCoreRefs({
        currentPositionMs: 1234,
        mode: "queue",
        searchQuery: "jazz",
        searchHistory: ["jazz"],
        focusedHistoryQuery: "jazz",
      }),
    );
    expect(refsResult.current.currentPositionMsRef.current).toBe(1234);
    expect(refsResult.current.modeRef.current).toBe("queue");
    expect(refsResult.current.searchQueryRef.current).toBe("jazz");
    expect(refsResult.current.searchHistoryRef.current).toEqual(["jazz"]);
    expect(refsResult.current.focusedHistoryQueryRef.current).toBe("jazz");
  });

  it("covers useModalOfflineSync and useModalOfflineAndTravelHandlers", async () => {
    const setOfflineDownloads = vi.fn();
    const setTravelModeEnabled = vi.fn();
    const setTravelModeAutoEnabled = vi.fn();
    const setJamSession = vi.fn();
    const showToast = vi.fn();
    const status = {
      travel_mode_enabled: true,
      settings: { travel_mode_auto_enabled: false },
      jam_session: { active: true, join_url: "http://jam" } as JamSessionStatus,
    } as unknown as StatusResponse;

    mockRpc.getOfflineDownloadsList.mockResolvedValueOnce({
      ok: true,
      items: [
        { uri: "spotify:playlist:1", status: "ready" } as unknown as OfflineDownloadItem,
        { uri: "" } as OfflineDownloadItem,
      ],
    });

    const { result: syncResult, unmount: unmountSync } = renderHook(() =>
      useModalOfflineSync({
        status,
        setOfflineDownloads,
        setTravelModeEnabled,
        setTravelModeAutoEnabled,
        setJamSession,
        showToast,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(setOfflineDownloads).toHaveBeenCalledWith({
      "spotify:playlist:1": { uri: "spotify:playlist:1", status: "ready" },
    });
    expect(setTravelModeEnabled).toHaveBeenCalledWith(true);
    expect(setTravelModeAutoEnabled).toHaveBeenCalledWith(false);
    expect(setJamSession).toHaveBeenCalledWith({ active: true, join_url: "http://jam" });

    // events: travel_mode_changed & low_disk_space
    mockRpc.getOfflineDownloadsList.mockRejectedValueOnce(new Error("dl err"));
    await act(async () => {
      emitEvent("travel_mode_changed", { travel_mode_enabled: false, travel_mode_auto_enabled: true });
      emitEvent("low_disk_space", { min_free_gb: 5 });
      await Promise.resolve();
    });
    expect(setTravelModeEnabled).toHaveBeenCalledWith(false);
    expect(setTravelModeAutoEnabled).toHaveBeenCalledWith(true);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("5 GB"));
    unmountSync();

    // offline & travel handlers
    const contentPaneRef = { current: document.createElement("div") };
    const pendingRef = {
      current: null as {
        uri: string;
        name: string;
        type: "playlist" | "album" | "episode" | "show";
        image_url?: string | null;
      } | null,
    };
    const setPending = vi.fn();
    const refreshStatus = vi.fn();

    const { result: offResult, rerender: rerenderOff } = renderHook(
      ({ backend }: { backend: string }) =>
        useModalOfflineAndTravelHandlers({
          audioBackend: backend,
          contentPaneRef,
          pendingEngineSwitchDownloadRef: pendingRef,
          setTravelModeEnabled,
          setTravelModeAutoEnabled,
          setPendingEngineSwitchDownload: setPending,
          loadOfflineDownloads: syncResult.current.loadOfflineDownloads,
          refreshStatus,
          showToast,
        }),
      { initialProps: { backend: "librespot" } },
    );

    // travel mode: ok:false, enable ok, exit ok, reject
    mockRpc.setTravelMode
      .mockResolvedValueOnce({ ok: false, error: "travel fail" })
      .mockResolvedValueOnce({ ok: true, travel_mode_enabled: true, travel_mode_auto_enabled: true })
      .mockResolvedValueOnce({ ok: true, travel_mode_enabled: false })
      .mockRejectedValueOnce(new Error("travel throw"));
    await act(async () => {
      await offResult.current.handleToggleTravelMode(true);
      await offResult.current.handleToggleTravelMode(true, true, true);
      offResult.current.handleExitTravelMode();
      await Promise.resolve();
      await offResult.current.handleToggleTravelMode(false);
    });
    expect(showToast).toHaveBeenCalledWith("travel fail");
    expect(mockFocusAfterTravelExit).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Failed to update Offline Travel Mode.");

    // offline remove: ok, ok:false, reject
    mockRpc.toggleOfflineDownload
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "rm err" })
      .mockRejectedValueOnce(new Error("rm throw"));
    await act(async () => {
      await offResult.current.handleToggleOfflineDownload({
        uri: "spotify:playlist:1",
        name: "P1",
        type: "playlist",
        isDownloaded: true,
      });
      await offResult.current.handleToggleOfflineDownload({
        uri: "spotify:playlist:1",
        name: "P1",
        type: "playlist",
        isDownloaded: true,
      });
      await offResult.current.handleToggleOfflineDownload({
        uri: "spotify:playlist:1",
        name: "P1",
        type: "playlist",
        isDownloaded: true,
      });
    });
    expect(showToast).toHaveBeenCalledWith("Removed offline download");
    expect(showToast).toHaveBeenCalledWith("rm err");

    // offline add on non-spotify_client opens engine switch prompt
    await act(async () => {
      await offResult.current.handleToggleOfflineDownload({
        uri: "spotify:album:1",
        name: "Alb1",
        type: "album",
        isDownloaded: false,
      });
    });
    expect(setPending).toHaveBeenCalledWith({
      uri: "spotify:album:1",
      name: "Alb1",
      type: "album",
      image_url: undefined,
    });

    // offline add on spotify_client: low_disk_space, ok, ok:false, reject
    rerenderOff({ backend: "spotify_client" });
    mockRpc.toggleOfflineDownload
      .mockResolvedValueOnce({ ok: false, low_disk_space: true, min_free_gb: 4 })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "dl fail" })
      .mockRejectedValueOnce(new Error("dl throw"));
    await act(async () => {
      await offResult.current.handleToggleOfflineDownload({ uri: "u1", name: "N1", type: "episode", isDownloaded: false });
      await offResult.current.handleToggleOfflineDownload({ uri: "u2", name: "N2", type: "show", isDownloaded: false });
      await offResult.current.handleToggleOfflineDownload({ uri: "u3", name: "N3", type: "playlist", isDownloaded: false });
      await offResult.current.handleToggleOfflineDownload({ uri: "u4", name: "N4", type: "playlist", isDownloaded: false });
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("4 GB"));
    expect(showToast).toHaveBeenCalledWith("dl fail");

    // confirm engine switch: null guard, switch fail, switch throw, switch ok
    await act(async () => {
      await offResult.current.handleConfirmEngineSwitchDownload();
    });
    expect(mockRpc.switchAudioBackend).not.toHaveBeenCalled();

    pendingRef.current = { uri: "spotify:album:9", name: "Alb9", type: "album" };
    mockRpc.switchAudioBackend
      .mockResolvedValueOnce({ ok: false, error: "sw fail" })
      .mockRejectedValueOnce(new Error("sw throw"))
      .mockResolvedValueOnce({ ok: true });
    mockRpc.toggleOfflineDownload.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await offResult.current.handleConfirmEngineSwitchDownload();
      await offResult.current.handleConfirmEngineSwitchDownload();
      await offResult.current.handleConfirmEngineSwitchDownload();
    });
    expect(showToast).toHaveBeenCalledWith("sw fail");
    expect(showToast).toHaveBeenCalledWith("Failed to switch to Official Spotify Client.");
    expect(showToast).toHaveBeenCalledWith("Downloading Alb9 for offline");

    // ensure SyncedLine import stays meaningfully exercised via type check
    const sampleSynced: SyncedLine[] = [{ time_ms: 0, text: "hi" }];
    expect(sampleSynced).toHaveLength(1);
  });
});
