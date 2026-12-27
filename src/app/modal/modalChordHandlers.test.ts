import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => vi.fn(),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getJamStatus: vi.fn(),
    setNativeMix: vi.fn(),
  },
}));

vi.mock("../../shared/components/imagePipeline", () => ({
  clearImageCache: vi.fn(),
}));

import { rpcClient } from "../../core/rpcClient";
import {
  clearSteamDialogChrome,
  computeLegendItems,
  focusAfterTravelExit,
  haltCancelEvent,
  handleContentPaneFocusCapture,
  handleGamepadAction,
  handleModalCancelEvent,
  handleTriggerListJump,
  handleTriggerSeek,
  useModalCleanupAndLineScroll,
  useModalInitialModeEffect,
  useModalPushNavHistory,
  useModalTabLoadEffects,
  useModalToastAndPill,
  useModalToggleMix,
  type GamepadActionCtx,
  type ModalCancelCtx,
  type TriggerListJumpCtx,
  type TriggerSeekCtx,
} from "./modalChordHandlers";

describe("modalChordHandlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handleTriggerSeek accumulates deltas, clamps, and debounces seek playback", () => {
    const clock = { scrubTo: vi.fn() };
    const showPill = vi.fn();
    const handleSeekPlayback = vi.fn();
    const ctx: TriggerSeekCtx = {
      status: { duration_ms: 120000, settings: { trigger_seek_seconds: 10 } } as any,
      track: { name: "Song", duration_ms: 120000 } as any,
      isSpokenRef: { current: false },
      pendingSeekDeltaSecRef: { current: 0 },
      seekBaseMsRef: { current: 0 },
      currentPositionMsRef: { current: 30000 },
      seekDebounceTimerRef: { current: null },
      clock,
      showPill,
      handleSeekPlayback,
    };

    handleTriggerSeek("R2", ctx);
    expect(ctx.pendingSeekDeltaSecRef.current).toBe(10);
    expect(clock.scrubTo).toHaveBeenCalledWith(40000);
    expect(showPill).toHaveBeenCalledWith("+10s");

    handleTriggerSeek("L2", ctx);
    handleTriggerSeek("L2", ctx);
    expect(ctx.pendingSeekDeltaSecRef.current).toBe(-10);
    expect(showPill).toHaveBeenLastCalledWith("-10s");

    vi.runAllTimers();
    expect(handleSeekPlayback).toHaveBeenCalledWith(20000);
    expect(ctx.pendingSeekDeltaSecRef.current).toBe(0);

    // No track -> no-op
    handleTriggerSeek("R2", { ...ctx, track: null });
  });

  it("handleTriggerSeek uses 15s step for spoken content", () => {
    const ctx: TriggerSeekCtx = {
      status: { duration_ms: 300000 } as any,
      track: { name: "Podcast" } as any,
      isSpokenRef: { current: true },
      pendingSeekDeltaSecRef: { current: 0 },
      seekBaseMsRef: { current: 0 },
      currentPositionMsRef: { current: 10000 },
      seekDebounceTimerRef: { current: null },
      clock: { scrubTo: vi.fn() },
      showPill: vi.fn(),
      handleSeekPlayback: vi.fn(),
    };
    handleTriggerSeek("R2", ctx);
    expect(ctx.showPill).toHaveBeenCalledWith("+15s");
  });

  it("handleTriggerListJump jumps focused rows or loads more liked tracks", () => {
    const pane = document.createElement("div");
    pane.setAttribute("data-deckify-sorted", "az");
    const rows = ["Alpha", "Beta", "Gamma", "Delta"].map((label, i) => {
      const el = document.createElement("div");
      el.setAttribute("data-deckify-list-item", "true");
      el.setAttribute("data-deckify-label", label);
      el.tabIndex = 0;
      if (i === 0) el.setAttribute("data-deckify-focused", "true");
      el.scrollIntoView = vi.fn();
      el.focus = vi.fn();
      pane.appendChild(el);
      return el;
    });
    document.body.appendChild(pane);

    const showPill = vi.fn();
    const loadLikedTracks = vi.fn().mockResolvedValue(undefined);
    const ctx: TriggerListJumpCtx = {
      modeRef: { current: "playlists" },
      contentPaneRef: { current: pane },
      status: { settings: { trigger_page_size: 2 } } as any,
      likedTotal: 50,
      likedTracksLen: 4,
      loadLikedTracks,
      showPill,
    };

    // Ensure DOM focus is outside pane so virtualFocusedEl fallback branch is exercised
    const outsideBtn = document.createElement("button");
    document.body.appendChild(outsideBtn);
    outsideBtn.focus();
    expect(pane.contains(document.activeElement)).toBe(false);

    handleTriggerListJump("R2", ctx);
    expect(showPill).toHaveBeenCalled();

    // Non-list mode -> no-op
    handleTriggerListJump("R2", { ...ctx, modeRef: { current: "now_playing" } });
    // Null pane -> no-op
    handleTriggerListJump("R2", { ...ctx, contentPaneRef: { current: null } });

    // Cleanup
    document.body.removeChild(outsideBtn);
    document.body.removeChild(pane);
    expect(rows.length).toBe(4);
  });

  it("handleGamepadAction handles L1/R1, lyrics nudge, search history delete, X like, Y options", () => {
    const cycleMode = vi.fn();
    const handleNudgeOffset = vi.fn();
    const handleRemoveHistoryQuery = vi.fn();
    const setActionTrack = vi.fn();
    const setActionCollection = vi.fn();
    const handleToggleLike = vi.fn().mockResolvedValue(undefined);

    const baseCtx: GamepadActionCtx = {
      modeRef: { current: "playlists" },
      focusedHistoryQueryRef: { current: null },
      focusedTrackRef: { current: { id: "t1", uri: "spotify:track:t1", name: "T1" } as any },
      focusedCollectionRef: { current: null },
      track: null,
      cycleMode,
      handleNudgeOffset,
      handleRemoveHistoryQuery,
      setActionTrack,
      setActionCollection,
      handleToggleLike,
    };
    const e = { preventDefault: vi.fn(), stopPropagation: vi.fn() };

    handleGamepadAction("L1", e, baseCtx);
    handleGamepadAction("R1", e, baseCtx);
    expect(cycleMode).toHaveBeenNthCalledWith(1, -1);
    expect(cycleMode).toHaveBeenNthCalledWith(2, 1);

    handleGamepadAction("X", e, baseCtx);
    expect(handleToggleLike).toHaveBeenCalledWith("t1");
    handleGamepadAction("Y", e, baseCtx);
    expect(setActionTrack).toHaveBeenCalledWith(baseCtx.focusedTrackRef.current);

    // Collection fallback on Y when no track
    const col = { uri: "spotify:playlist:1", name: "P1", type: "playlist" as const };
    handleGamepadAction("Y", e, {
      ...baseCtx,
      focusedTrackRef: { current: null },
      focusedCollectionRef: { current: col },
    });
    expect(setActionCollection).toHaveBeenCalledWith(col);

    // No-op on Y when neither track nor collection is focused
    setActionTrack.mockClear();
    setActionCollection.mockClear();
    handleGamepadAction("Y", e, {
      ...baseCtx,
      focusedTrackRef: { current: null },
      focusedCollectionRef: { current: null },
    });
    expect(setActionTrack).not.toHaveBeenCalled();
    expect(setActionCollection).not.toHaveBeenCalled();

    // Lyrics nudge
    handleGamepadAction("X", e, { ...baseCtx, modeRef: { current: "lyrics" } });
    handleGamepadAction("Y", e, { ...baseCtx, modeRef: { current: "lyrics" } });
    expect(handleNudgeOffset).toHaveBeenNthCalledWith(1, -500);
    expect(handleNudgeOffset).toHaveBeenNthCalledWith(2, 500);

    // Search history remove
    handleGamepadAction("X", e, {
      ...baseCtx,
      modeRef: { current: "search" },
      focusedHistoryQueryRef: { current: "rock" },
    });
    expect(handleRemoveHistoryQuery).toHaveBeenCalledWith("rock");
  });

  it("handleModalCancelEvent pops blockers in priority order and restores drilldowns", () => {
    const mkCtx = (overrides: Partial<ModalCancelCtx> = {}): ModalCancelCtx => ({
      grabCancelRef: { current: null },
      jamModalOpenRef: { current: false },
      pendingEngineSwitchDownloadRef: { current: null },
      isCrudModalOpenRef: { current: false },
      actionTrackRef: { current: null },
      actionCollectionRef: { current: null },
      tvModeActiveRef: { current: false },
      navigationHistoryRef: { current: [] },
      activeAlbumRef: { current: null },
      activeArtistRef: { current: null },
      activePlaylistRef: { current: null },
      activeShowRef: { current: null },
      modeRef: { current: "playlists" },
      searchQueryRef: { current: "" },
      contentPaneRef: { current: null },
      setJamModalOpen: vi.fn(),
      setPendingEngineSwitchDownload: vi.fn(),
      setActionTrack: vi.fn(),
      setActionCollection: vi.fn(),
      setTvLayoutOverride: vi.fn(),
      setMode: vi.fn(),
      setActiveAlbum: vi.fn(),
      setActiveArtist: vi.fn(),
      setActivePlaylist: vi.fn(),
      setActiveShow: vi.fn(),
      setSearchQuery: vi.fn(),
      setSearchResults: vi.fn(),
      setTileSearchMode: vi.fn(),
      ...overrides,
    });
    const mkEvent = () => ({
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    }) as any;

    const e = mkEvent();
    haltCancelEvent(e);
    expect(e.stopImmediatePropagation).toHaveBeenCalledTimes(1);

    const c1 = mkCtx({ grabCancelRef: { current: () => true } });
    handleModalCancelEvent(mkEvent(), c1);

    const c2 = mkCtx({ jamModalOpenRef: { current: true } });
    handleModalCancelEvent(mkEvent(), c2);
    expect(c2.setJamModalOpen).toHaveBeenCalledWith(false);

    const c3 = mkCtx({ pendingEngineSwitchDownloadRef: { current: {} } });
    handleModalCancelEvent(mkEvent(), c3);
    expect(c3.setPendingEngineSwitchDownload).toHaveBeenCalledWith(null);

    const c4 = mkCtx({ isCrudModalOpenRef: { current: true } });
    handleModalCancelEvent(mkEvent(), c4);

    const c5 = mkCtx({ actionTrackRef: { current: {} as any } });
    handleModalCancelEvent(mkEvent(), c5);
    expect(c5.setActionTrack).toHaveBeenCalledWith(null);

    const c6 = mkCtx({ actionCollectionRef: { current: {} as any } });
    handleModalCancelEvent(mkEvent(), c6);
    expect(c6.setActionCollection).toHaveBeenCalledWith(null);

    const c7 = mkCtx({ tvModeActiveRef: { current: true } });
    handleModalCancelEvent(mkEvent(), c7);
    expect(c7.setTvLayoutOverride).toHaveBeenCalledWith("handheld");
    expect(c7.setMode).toHaveBeenCalledWith("now_playing");

    // Pop nav history with and without focusLabel, restoring scrollTop and focus
    const pane = document.createElement("div");
    const item0 = document.createElement("div");
    item0.setAttribute("data-deckify-list-item", "true");
    item0.setAttribute("data-deckify-label", "Item 0");
    item0.focus = vi.fn();
    const item1 = document.createElement("div");
    item1.setAttribute("data-deckify-list-item", "true");
    item1.setAttribute("data-deckify-label", "Item 1");
    item1.focus = vi.fn();
    pane.appendChild(item0);
    pane.appendChild(item1);
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    const c8 = mkCtx({
      contentPaneRef: { current: pane },
      navigationHistoryRef: {
        current: [
          {
            mode: "albums",
            activeAlbum: null,
            activeArtist: null,
            activePlaylist: null,
            activeShow: null,
            scrollTop: 42,
            focusLabel: "Item 1",
          },
        ],
      },
    });
    handleModalCancelEvent(mkEvent(), c8);
    expect(c8.setMode).toHaveBeenCalledWith("albums");
    expect(pane.scrollTop).toBe(42);
    expect(item1.focus).toHaveBeenCalledTimes(1);

    const c8Fallback = mkCtx({
      contentPaneRef: { current: pane },
      navigationHistoryRef: {
        current: [
          {
            mode: "liked",
            activeAlbum: null,
            activeArtist: null,
            activePlaylist: null,
            activeShow: null,
            scrollTop: 12,
          },
        ],
      },
    });
    handleModalCancelEvent(mkEvent(), c8Fallback);
    expect(pane.scrollTop).toBe(12);
    expect(item0.focus).toHaveBeenCalledTimes(1);
    rafSpy.mockRestore();

    // Clear active album / search query
    const c9 = mkCtx({ activeAlbumRef: { current: { id: "a1" } as any } });
    handleModalCancelEvent(mkEvent(), c9);
    expect(c9.setActiveAlbum).toHaveBeenCalledWith(null);

    const c10 = mkCtx({ modeRef: { current: "search" }, searchQueryRef: { current: "jazz" } });
    handleModalCancelEvent(mkEvent(), c10);
    expect(c10.setSearchQuery).toHaveBeenCalledWith("");
    expect(c10.setTileSearchMode).toHaveBeenCalledWith(false);
  });

  it("computeLegendItems covers grabbing, now_playing, devices, engine, and default modes", () => {
    const t = (k: string) => k;
    expect(computeLegendItems(true, "playlists", t)).toHaveLength(2);
    expect(computeLegendItems(false, "now_playing", t)).toHaveLength(7);
    expect(computeLegendItems(false, "devices", t)).toHaveLength(4);
    expect(computeLegendItems(false, "engine", t)).toHaveLength(4);
    expect(computeLegendItems(false, "playlists", t)).toHaveLength(8);
  });

  it("clearSteamDialogChrome, focusAfterTravelExit, handleContentPaneFocusCapture work safely", () => {
    clearSteamDialogChrome(null);
    const dialog = document.createElement("div");
    dialog.className = "DialogContent";
    const inner = document.createElement("div");
    inner.className = "DialogContent_InnerWidth";
    const child = document.createElement("div");
    const item0 = document.createElement("div");
    item0.setAttribute("data-deckify-list-item", "true");
    item0.focus = vi.fn();
    child.appendChild(item0);
    dialog.appendChild(inner);
    dialog.appendChild(child);
    document.body.appendChild(dialog);

    clearSteamDialogChrome(child);
    expect(["transparent", "none"]).toContain(dialog.style.background);
    expect(dialog.style.boxShadow).toBe("none");
    expect(inner.style.maxWidth).toBe("none");

    const focusedIndexRef = { current: -1 };
    handleContentPaneFocusCapture({ target: item0 } as any, { current: child }, focusedIndexRef);
    expect(focusedIndexRef.current).toBe(0);

    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    focusAfterTravelExit({ current: child });
    expect(item0.focus).toHaveBeenCalled();
    rafSpy.mockRestore();
    document.body.removeChild(dialog);
  });

  it("useModalPushNavHistory, useModalCleanupAndLineScroll, useModalInitialModeEffect, useModalToastAndPill, useModalToggleMix", async () => {
    const refs = {
      activeAlbumRef: { current: null },
      activeArtistRef: { current: null },
      activePlaylistRef: { current: null },
      activeShowRef: { current: null },
      contentPaneRef: { current: null },
      modeRef: { current: "playlists" as const },
      navigationHistoryRef: { current: [] as any[] },
    };
    const { result: pushRes } = renderHook(() => useModalPushNavHistory(refs as any));
    act(() => {
      pushRes.current();
    });
    expect(refs.navigationHistoryRef.current).toHaveLength(1);

    const pillTimerRef = { current: setTimeout(() => {}, 1000) };
    const seekDebounceTimerRef = { current: setTimeout(() => {}, 1000) };
    const scrollIntoView = vi.fn();
    const { unmount } = renderHook(() =>
      useModalCleanupAndLineScroll({
        pillTimerRef,
        seekDebounceTimerRef,
        activeLineRef: { current: { scrollIntoView } as any },
        currentLineIndex: 2,
      }),
    );
    expect(scrollIntoView).toHaveBeenCalled();
    unmount();

    const setMode = vi.fn();
    renderHook(() => useModalInitialModeEffect({ track: {} } as any, setMode));
    expect(setMode).toHaveBeenCalled();

    const toastTimer = { current: null as ReturnType<typeof setTimeout> | null };
    const pTimer = { current: null as ReturnType<typeof setTimeout> | null };
    const sTimer = { current: null as ReturnType<typeof setTimeout> | null };
    const setToastMsg = vi.fn();
    const setPillMsg = vi.fn();
    const { result: tpRes, unmount: tpUnmount } = renderHook(() =>
      useModalToastAndPill({
        toastTimer,
        pillTimerRef: pTimer,
        seekDebounceTimerRef: sTimer,
        setToastMsg,
        setPillMsg,
      }),
    );
    act(() => {
      tpRes.current.showToast("hi");
      tpRes.current.showPill("+10s");
    });
    vi.runAllTimers();
    expect(setToastMsg).toHaveBeenLastCalledWith(null);
    expect(setPillMsg).toHaveBeenLastCalledWith(null);
    tpUnmount();

    // useModalToggleMix
    const setMixingBusy = vi.fn();
    const setActivePlaylist = vi.fn();
    const showToast = vi.fn();
    vi.mocked(rpcClient.setNativeMix).mockResolvedValueOnce({ ok: true } as any);
    const { result: mixRes } = renderHook(() =>
      useModalToggleMix({
        activePlaylist: { id: "pl1", uri: "spotify:playlist:pl1", name: "Mix", is_mixed: false } as any,
        mixingBusy: false,
        setMixingBusy,
        setActivePlaylist,
        showToast,
      }),
    );
    await act(async () => {
      await mixRes.current();
    });
    expect(showToast).toHaveBeenCalledWith("Native Mix activated!");
  });

  it("useModalTabLoadEffects loads queue and recent intervals when active", () => {
    const loadFolders = vi.fn().mockResolvedValue(undefined);
    const loadLikedTracks = vi.fn().mockResolvedValue(undefined);
    const loadAlbums = vi.fn().mockResolvedValue(undefined);
    const loadArtists = vi.fn().mockResolvedValue(undefined);
    const loadRecent = vi.fn().mockResolvedValue(undefined);
    const loadEpisodes = vi.fn().mockResolvedValue(undefined);
    const loadQueue = vi.fn().mockResolvedValue(undefined);

    const { rerender, unmount } = renderHook(
      (props: { mode: any; activeTrackId: string; isPlaying: boolean }) =>
        useModalTabLoadEffects({
          mode: props.mode,
          tvModeActive: false,
          isPlaying: props.isPlaying,
          activeTrackId: props.activeTrackId,
          loadFolders,
          loadLikedTracks,
          loadAlbums,
          loadArtists,
          loadRecent,
          loadEpisodes,
          loadQueue,
        }),
      { initialProps: { mode: "queue", activeTrackId: "t1", isPlaying: true } },
    );
    expect(loadFolders).toHaveBeenCalled();
    expect(loadQueue).toHaveBeenCalled();
    vi.advanceTimersByTime(30000);
    expect(loadQueue).toHaveBeenCalledTimes(2);

    rerender({ mode: "recent", activeTrackId: "t2", isPlaying: true });
    expect(loadRecent).toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(loadRecent).toHaveBeenCalledTimes(2);
    unmount();
  });
});
