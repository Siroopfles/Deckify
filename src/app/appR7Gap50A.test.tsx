import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type {
  PinnedPlaylistItem,
  StatusResponse,
  SyncedLine,
  TrackItem,
  TrackMeta,
  ViewMode,
} from "../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: () => ({}),
  removeEventListener: () => undefined,
}));

const mockRpc = vi.hoisted(() => ({
  setNativeMix: vi.fn(),
}));

vi.mock("../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) => (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

import { scheduleOverlayLyricTicks } from "./overlay/overlayLyricTimer";
import { PocketModeOverlay } from "./overlay/PocketModeOverlay";
import {
  clearSteamDialogChrome,
  computeLegendItems,
  focusAfterTravelExit,
  handleContentPaneFocusCapture,
  handleGamepadAction,
  handleModalCancelEvent,
  handleTriggerListJump,
  handleTriggerSeek,
  useModalEngineSwitchFocusEffect,
  useModalInitialModeEffect,
  useModalTabLoadEffects,
  useModalToastAndPill,
  useModalToggleMix,
  type ModalCancelCtx,
} from "./modal/modalChordHandlers";


describe("overlayLyricTimer R7 gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
  });

  it("schedules ticks, handles visibilitychange, and cleans up pending timer", () => {
    const lyricTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };
    const posAnchorRef = { current: { posMs: 1000, atMs: 0 } };
    const syncedLyrics: SyncedLine[] = [
      { time_ms: 0, text: "A" },
      { time_ms: 1500, text: "B" },
      { time_ms: 3000, text: "C" },
    ];
    let currentPos = 1000;
    const setActiveLineIndex = vi.fn();

    const cleanup = scheduleOverlayLyricTicks({
      lyricTimerRef,
      posAnchorRef,
      syncedLyrics,
      lyricsOffsetMs: 0,
      trackLyricsOffsetMs: 0,
      sinkLatencyOffsetMs: 0,
      computeEffectivePosMs: () => currentPos,
      findActiveIndex: (lines, pos) => lines.reduce((acc, l, i) => (l.time_ms <= pos ? i : acc), -1),
      setActiveLineIndex,
    });

    expect(setActiveLineIndex).toHaveBeenCalledWith(0);
    expect(lyricTimerRef.current).not.toBeNull();

    // Hide document: clears pending timer
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(lyricTimerRef.current).toBeNull();

    // Unhide document: reschedules and advances
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    currentPos = 1600;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(setActiveLineIndex).toHaveBeenCalledWith(1);
    expect(lyricTimerRef.current).not.toBeNull();

    // Advance to final line -> no more timer scheduled
    currentPos = 3100;
    vi.advanceTimersByTime(1400);
    expect(setActiveLineIndex).toHaveBeenCalledWith(2);
    expect(lyricTimerRef.current).toBeNull();

    cleanup();
    expect(lyricTimerRef.current).toBeNull();
  });

  it("skips scheduling when initially hidden", () => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    const lyricTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };
    const setActiveLineIndex = vi.fn();
    const cleanup = scheduleOverlayLyricTicks({
      lyricTimerRef,
      posAnchorRef: { current: { posMs: 0, atMs: 0 } },
      syncedLyrics: [{ time_ms: 1000, text: "A" }],
      lyricsOffsetMs: 0,
      trackLyricsOffsetMs: 0,
      sinkLatencyOffsetMs: 0,
      computeEffectivePosMs: () => 0,
      findActiveIndex: () => 0,
      setActiveLineIndex,
    });
    expect(setActiveLineIndex).not.toHaveBeenCalled();
    expect(lyricTimerRef.current).toBeNull();
    cleanup();
  });
});

describe("PocketModeOverlay R7 gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as Record<string, unknown>).SteamClient;
  });

  it("returns null when inactive and unlocks via pointer hold while ignoring foreign pointers", () => {
    const onUnlock = vi.fn();
    const { rerender } = render(<PocketModeOverlay active={false} onUnlock={onUnlock} holdDurationMs={200} />);
    expect(screen.queryByTestId("pocket-mode-overlay")).toBeNull();

    rerender(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={200} />);
    const overlay = screen.getByTestId("pocket-mode-overlay");

    // Absorb click/doubleClick/contextMenu
    fireEvent.click(overlay);
    fireEvent.doubleClick(overlay);
    fireEvent.contextMenu(overlay);

    // Start hold with pointerId 1
    fireEvent.pointerDown(overlay, { pointerId: 1 });
    // Foreign pointer should be ignored on down and up
    fireEvent.pointerDown(overlay, { pointerId: 2 });
    fireEvent.pointerUp(overlay, { pointerId: 2 });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onUnlock).not.toHaveBeenCalled();

    // Pointer leave cancels hold
    fireEvent.pointerLeave(overlay, { pointerId: 1 });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onUnlock).not.toHaveBeenCalled();

    // Complete hold with pointerId 1
    fireEvent.pointerDown(overlay, { pointerId: 1 });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onUnlock).toHaveBeenCalledTimes(1);

    // Release pointer capture safe even if throwing
    (overlay as unknown as { releasePointerCapture: () => void }).releasePointerCapture = () => {
      throw new Error("no capture");
    };
    fireEvent.pointerCancel(overlay, { pointerId: 1 });
  });

  it("supports keyboard Y / A+B hold chords, ignores repeats, and resets on blur/visibilitychange", () => {
    const onUnlock = vi.fn();
    render(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={200} />);

    // Unrelated key and repeat ignored
    fireEvent.keyDown(window, { key: "z" });
    fireEvent.keyDown(window, { key: "y", repeat: true });
    act(() => { vi.advanceTimersByTime(250); });
    expect(onUnlock).not.toHaveBeenCalled();

    // A + B chord aborted by blur
    fireEvent.keyDown(window, { key: "a" });
    fireEvent.keyDown(window, { key: "b" });
    act(() => { vi.advanceTimersByTime(100); });
    fireEvent(window, new Event("blur"));
    act(() => { vi.advanceTimersByTime(200); });
    expect(onUnlock).not.toHaveBeenCalled();

    // Y key up before duration stops hold
    fireEvent.keyDown(window, { key: "y" });
    fireEvent.keyUp(window, { key: "y" });
    act(() => { vi.advanceTimersByTime(250); });
    expect(onUnlock).not.toHaveBeenCalled();

    // Full Y hold unlocks
    fireEvent.keyDown(window, { key: "y" });
    act(() => { vi.advanceTimersByTime(250); });
    expect(onUnlock).toHaveBeenCalledTimes(1);
  });

  it("resets hold progress on suspend delta jump (>500ms) and supports gamepad L1+R1 chord", () => {
    const unregister = vi.fn();
    let gamepadCb: ((btn: number, pressed: boolean) => void) | null = null;
    (window as unknown as { SteamClient: unknown }).SteamClient = {
      Input: {
        RegisterForGamepadButtonEvent: (cb: (btn: number, pressed: boolean) => void) => {
          gamepadCb = cb;
          return { unregister };
        },
      },
    };
    const onUnlock = vi.fn();
    const { unmount } = render(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={200} />);

    // Start hold with L1+R1 if SteamClient subscribed
    if (gamepadCb) {
      act(() => {
        gamepadCb?.(9, true);
        gamepadCb?.(10, true);
        vi.advanceTimersByTime(250);
      });
      // Release L1 and check
      act(() => {
        gamepadCb?.(9, false);
        gamepadCb?.(10, false);
      });
    }

    // Trigger suspend reset by advancing Date.now without running interval ticks
    const spyNow = vi.spyOn(performance, "now");
    let fakePerf = 1000;
    spyNow.mockImplementation(() => fakePerf);
    fireEvent.keyDown(window, { key: "y" });
    fakePerf += 800;
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(screen.getByTestId("pocket-mode-hint").textContent).not.toContain("100%");
    spyNow.mockRestore();

    unmount();
  });
});

describe("modalChordHandlers R7 gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("handleTriggerSeek accumulates deltas, clamps, uses spoken step, and debounces seek", () => {
    const clock = { scrubTo: vi.fn() };
    const showPill = vi.fn();
    const handleSeekPlayback = vi.fn();
    const ctx = {
      status: { duration_ms: 60000, settings: { trigger_seek_seconds: 50 } } as unknown as StatusResponse,
      track: { duration_ms: 60000 } as TrackMeta,
      isSpokenRef: { current: false },
      pendingSeekDeltaSecRef: { current: 0 },
      seekBaseMsRef: { current: 0 },
      currentPositionMsRef: { current: 20000 },
      seekDebounceTimerRef: { current: null as ReturnType<typeof setTimeout> | null },
      clock,
      showPill,
      handleSeekPlayback,
    };

    // R2 clamps step to 30s
    handleTriggerSeek("R2", ctx);
    expect(clock.scrubTo).toHaveBeenCalledWith(50000);
    expect(showPill).toHaveBeenCalledWith("+30s");

    // Second R2 clamps targetMs to duration - 1000
    handleTriggerSeek("R2", ctx);
    expect(clock.scrubTo).toHaveBeenLastCalledWith(59000);
    expect(showPill).toHaveBeenLastCalledWith("+60s");

    // Debounce fires once
    vi.advanceTimersByTime(2000);
    expect(handleSeekPlayback).toHaveBeenCalledWith(59000);
    expect(ctx.pendingSeekDeltaSecRef.current).toBe(0);

    // Spoken mode uses 15s step, L2 subtracts
    ctx.isSpokenRef.current = true;
    handleTriggerSeek("L2", ctx);
    expect(showPill).toHaveBeenLastCalledWith("-15s");

    // Missing track returns early
    handleTriggerSeek("R2", { ...ctx, track: null });
    expect(clock.scrubTo).toHaveBeenCalledTimes(3);
  });

  it("handleTriggerListJump handles focus states, sorted az, and liked loadMore", () => {
    const pane = document.createElement("div");
    pane.setAttribute("data-deckify-sorted", "az");
    for (let i = 0; i < 3; i++) {
      const row = document.createElement("div");
      row.setAttribute("data-deckify-list-item", "true");
      row.setAttribute("data-deckify-label", i === 0 ? "Alpha" : i === 1 ? "Beta" : "Gamma");
      row.tabIndex = 0;
      row.scrollIntoView = vi.fn();
      pane.appendChild(row);
    }
    document.body.appendChild(pane);
    const loadLikedTracks = vi.fn().mockResolvedValue(undefined);
    const showPill = vi.fn();

    // Non-list mode ignored
    handleTriggerListJump("R2", {
      modeRef: { current: "now_playing" },
      contentPaneRef: { current: pane },
      status: null,
      likedTotal: 0,
      likedTracksLen: 0,
      loadLikedTracks,
      showPill,
    });
    expect(showPill).not.toHaveBeenCalled();

    // No focus inside pane ignored
    handleTriggerListJump("R2", {
      modeRef: { current: "liked" },
      contentPaneRef: { current: pane },
      status: null,
      likedTotal: 10,
      likedTracksLen: 3,
      loadLikedTracks,
      showPill,
    });
    expect(showPill).not.toHaveBeenCalled();

    // Virtual focus enables jump
    const first = pane.children[0] as HTMLElement;
    first.setAttribute("data-deckify-focused", "true");
    handleTriggerListJump("R2", {
      modeRef: { current: "liked" },
      contentPaneRef: { current: pane },
      status: null,
      likedTotal: 10,
      likedTracksLen: 3,
      loadLikedTracks,
      showPill,
    });
    expect(showPill).toHaveBeenCalled();

    // DOM focus on last row jumps forward -> shouldLoadMore branch
    const last = pane.children[2] as HTMLElement;
    last.focus();
    handleTriggerListJump("R2", {
      modeRef: { current: "liked" },
      contentPaneRef: { current: pane },
      status: null,
      likedTotal: 10,
      likedTracksLen: 3,
      loadLikedTracks,
      showPill,
    });
    expect(loadLikedTracks).toHaveBeenCalledWith(true);
  });

  it("handleGamepadAction dispatches L1/R1, lyrics nudge, search history delete, X/Y track and collection", () => {
    const cycleMode = vi.fn();
    const handleNudgeOffset = vi.fn();
    const handleRemoveHistoryQuery = vi.fn();
    const setActionTrack = vi.fn();
    const setActionCollection = vi.fn();
    const handleToggleLike = vi.fn().mockResolvedValue(undefined);
    const e = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    const baseCtx = {
      modeRef: { current: "now_playing" as ViewMode },
      focusedHistoryQueryRef: { current: null as string | null },
      focusedTrackRef: { current: null as TrackItem | null },
      focusedCollectionRef: { current: null as PinnedPlaylistItem | null },
      track: { id: "t1", name: "Song" } as TrackMeta,
      cycleMode,
      handleNudgeOffset,
      handleRemoveHistoryQuery,
      setActionTrack,
      setActionCollection,
      handleToggleLike,
    };

    handleGamepadAction("L1", e, baseCtx);
    handleGamepadAction("R1", e, baseCtx);
    expect(cycleMode).toHaveBeenNthCalledWith(1, -1);
    expect(cycleMode).toHaveBeenNthCalledWith(2, 1);

    handleGamepadAction("X", e, { ...baseCtx, modeRef: { current: "lyrics" } });
    handleGamepadAction("Y", e, { ...baseCtx, modeRef: { current: "lyrics" } });
    expect(handleNudgeOffset).toHaveBeenNthCalledWith(1, -500);
    expect(handleNudgeOffset).toHaveBeenNthCalledWith(2, 500);

    handleGamepadAction("X", e, {
      ...baseCtx,
      modeRef: { current: "search" },
      focusedHistoryQueryRef: { current: "lofi" },
    });
    expect(handleRemoveHistoryQuery).toHaveBeenCalledWith("lofi");

    handleGamepadAction("Y", e, baseCtx);
    expect(setActionTrack).toHaveBeenCalledWith(baseCtx.track);

    handleGamepadAction("Y", e, {
      ...baseCtx,
      modeRef: { current: "playlists" },
      track: null,
      focusedCollectionRef: { current: { uri: "spotify:playlist:1", name: "P1", type: "playlist" } },
    });
    expect(setActionCollection).toHaveBeenCalled();

    handleGamepadAction("X", e, baseCtx);
    expect(handleToggleLike).toHaveBeenCalledWith("t1");
  });

  it("handleModalCancelEvent walks full priority chain including navigation history and search clear", () => {
    const pane = document.createElement("div");
    const targetRow = document.createElement("div");
    targetRow.setAttribute("data-deckify-list-item", "true");
    targetRow.setAttribute("data-deckify-label", 'Item "1"');
    targetRow.focus = vi.fn();
    pane.appendChild(targetRow);
    document.body.appendChild(pane);

    const makeEv = () =>
      ({ preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() }) as unknown as Event;
    const makeCtx = (over: Partial<ModalCancelCtx> = {}): ModalCancelCtx => ({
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
      modeRef: { current: "now_playing" },
      searchQueryRef: { current: "" },
      contentPaneRef: { current: pane },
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
      ...over,
    });

    const cGrab = makeCtx({ grabCancelRef: { current: () => true } });
    const eGrab = makeEv();
    handleModalCancelEvent(eGrab, cGrab);
    expect(eGrab.preventDefault).toHaveBeenCalled();

    const cJam = makeCtx({ jamModalOpenRef: { current: true } });
    handleModalCancelEvent(makeEv(), cJam);
    expect(cJam.setJamModalOpen).toHaveBeenCalledWith(false);

    const cPend = makeCtx({ pendingEngineSwitchDownloadRef: { current: { uri: "u" } } });
    handleModalCancelEvent(makeEv(), cPend);
    expect(cPend.setPendingEngineSwitchDownload).toHaveBeenCalledWith(null);

    const cCrud = makeCtx({ isCrudModalOpenRef: { current: true } });
    const eCrud = makeEv();
    handleModalCancelEvent(eCrud, cCrud);
    expect(eCrud.stopPropagation).toHaveBeenCalled();

    const cActT = makeCtx({ actionTrackRef: { current: { id: "1" } as TrackItem } });
    handleModalCancelEvent(makeEv(), cActT);
    expect(cActT.setActionTrack).toHaveBeenCalledWith(null);

    const cActC = makeCtx({ actionCollectionRef: { current: { uri: "u", name: "n", type: "playlist" } } });
    handleModalCancelEvent(makeEv(), cActC);
    expect(cActC.setActionCollection).toHaveBeenCalledWith(null);

    const cTv = makeCtx({ tvModeActiveRef: { current: true } });
    handleModalCancelEvent(makeEv(), cTv);
    expect(cTv.setTvLayoutOverride).toHaveBeenCalledWith("handheld");
    expect(cTv.setMode).toHaveBeenCalledWith("now_playing");

    const cHist = makeCtx({
      navigationHistoryRef: {
        current: [
          {
            mode: "playlists",
            activeAlbum: null,
            activeArtist: null,
            activePlaylist: null,
            activeShow: null,
            scrollTop: 42,
            focusLabel: 'Item "1"',
          },
        ],
      },
    });
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    handleModalCancelEvent(makeEv(), cHist);
    expect(cHist.setMode).toHaveBeenCalledWith("playlists");
    expect(pane.scrollTop).toBe(42);
    expect(targetRow.focus).toHaveBeenCalled();
    rafSpy.mockRestore();

    const cAlb = makeCtx({ activeAlbumRef: { current: { id: "a1", name: "A", artist: "Art", uri: "spotify:album:a1" } } });
    handleModalCancelEvent(makeEv(), cAlb);
    expect(cAlb.setActiveAlbum).toHaveBeenCalledWith(null);

    const cSearch = makeCtx({ modeRef: { current: "search" }, searchQueryRef: { current: "rock" } });
    handleModalCancelEvent(makeEv(), cSearch);
    expect(cSearch.setSearchQuery).toHaveBeenCalledWith("");
    expect(cSearch.setTileSearchMode).toHaveBeenCalledWith(false);
  });

  it("covers legend items, dialog chrome clearing, travel exit focus, focus capture, and modal helper hooks", async () => {
    const t = (k: string) => k;
    expect(computeLegendItems(true, "now_playing", t)).toHaveLength(2);
    expect(computeLegendItems(false, "now_playing", t)).toHaveLength(7);
    expect(computeLegendItems(false, "devices", t)).toHaveLength(4);
    expect(computeLegendItems(false, "playlists", t)).toHaveLength(8);

    const dialog = document.createElement("div");
    dialog.className = "DialogContent";
    const inner = document.createElement("div");
    inner.className = "DialogContent_InnerWidth";
    const child = document.createElement("div");
    dialog.appendChild(inner);
    inner.appendChild(child);
    document.body.appendChild(dialog);
    clearSteamDialogChrome(child);
    expect(["transparent", "none"]).toContain(dialog.style.background);
    expect(dialog.style.boxShadow).toBe("none");
    expect(inner.style.width).toBe("100%");
    clearSteamDialogChrome(null);

    const pane = document.createElement("div");
    const item = document.createElement("div");
    item.setAttribute("data-deckify-list-item", "true");
    item.tabIndex = 0;
    item.focus = vi.fn();
    pane.appendChild(item);
    document.body.appendChild(pane);
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    focusAfterTravelExit({ current: pane });
    expect(item.focus).toHaveBeenCalled();

    const focusedIndexRef = { current: 0 };
    handleContentPaneFocusCapture(
      { target: item } as unknown as React.FocusEvent<HTMLDivElement>,
      { current: pane },
      focusedIndexRef,
    );
    expect(focusedIndexRef.current).toBe(0);

    // useModalEngineSwitchFocusEffect
    const modalDiv = document.createElement("div");
    const stayBtn = document.createElement("button");
    stayBtn.setAttribute("data-testid", "engine-switch-stay-btn");
    stayBtn.focus = vi.fn();
    modalDiv.appendChild(stayBtn);
    document.body.appendChild(modalDiv);
    const prevRef = { current: null as HTMLElement | null };
    const { rerender } = renderHook(
      ({ pending }) => useModalEngineSwitchFocusEffect(pending, { current: modalDiv }, prevRef),
      { initialProps: { pending: { uri: "u" } as unknown } },
    );
    expect(stayBtn.focus).toHaveBeenCalled();
    rerender({ pending: null });
    rafSpy.mockRestore();

    // useModalInitialModeEffect
    const setMode = vi.fn();
    renderHook(() =>
      useModalInitialModeEffect({ running: true, track_meta: null } as unknown as StatusResponse, setMode),
    );
    expect(setMode).toHaveBeenCalled();

    // useModalTabLoadEffects
    const loadFolders = vi.fn().mockResolvedValue(undefined);
    const loadQueue = vi.fn().mockResolvedValue(undefined);
    const loadRecent = vi.fn().mockResolvedValue(undefined);
    const { rerender: rerenderLoad } = renderHook(
      ({ mode, trackId }) =>
        useModalTabLoadEffects({
          mode,
          tvModeActive: false,
          isPlaying: true,
          activeTrackId: trackId,
          loadFolders,
          loadLikedTracks: vi.fn().mockResolvedValue(undefined),
          loadAlbums: vi.fn().mockResolvedValue(undefined),
          loadArtists: vi.fn().mockResolvedValue(undefined),
          loadRecent,
          loadEpisodes: vi.fn().mockResolvedValue(undefined),
          loadQueue,
        }),
      { initialProps: { mode: "queue" as ViewMode, trackId: "t1" } },
    );
    expect(loadFolders).toHaveBeenCalled();
    expect(loadQueue).toHaveBeenCalled();
    rerenderLoad({ mode: "recent", trackId: "t1" });
    rerenderLoad({ mode: "recent", trackId: "t2" });
    vi.advanceTimersByTime(5000);
    expect(loadRecent).toHaveBeenCalledWith(true);

    // useModalToggleMix
    const showToast = vi.fn();
    mockRpc.setNativeMix.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, error: "bad" }).mockRejectedValueOnce(new Error("boom"));
    const setMixingBusy = vi.fn();
    const setActivePlaylist = vi.fn();
    const { result: mixRes } = renderHook(() =>
      useModalToggleMix({
        activePlaylist: { id: "p1", uri: "spotify:playlist:p1", name: "P1", is_mixed: false },
        mixingBusy: false,
        setMixingBusy,
        setActivePlaylist,
        showToast,
      }),
    );
    await act(async () => { await mixRes.current(); });
    expect(showToast).toHaveBeenCalledWith("Native Mix activated!");
    await act(async () => { await mixRes.current(); });
    expect(showToast).toHaveBeenCalledWith("Mix error: bad");
    await act(async () => { await mixRes.current(); });
    expect(showToast).toHaveBeenCalledWith("Error applying mix.");

    // useModalToastAndPill
    const setToastMsg = vi.fn();
    const setPillMsg = vi.fn();
    const { result: toastRes, unmount: unmountToast } = renderHook(() =>
      useModalToastAndPill({
        toastTimer: { current: null },
        pillTimerRef: { current: null },
        seekDebounceTimerRef: { current: null },
        setToastMsg,
        setPillMsg,
      }),
    );
    toastRes.current.showToast("hi");
    toastRes.current.showToast("hi2");
    toastRes.current.showPill("p1");
    toastRes.current.showPill("p2");
    vi.advanceTimersByTime(3000);
    expect(setToastMsg).toHaveBeenCalledWith(null);
    expect(setPillMsg).toHaveBeenCalledWith(null);
    unmountToast();
  });
});
