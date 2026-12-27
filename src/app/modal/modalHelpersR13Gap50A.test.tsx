import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type {
  AlbumItem,
  ArtistItem,
  NavHistoryEntry,
  PinnedPlaylistItem,
  PlaylistItem,
  ShowItem,
  StatusResponse,
  TrackItem,
  TrackMeta,
  ViewMode,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockToast = vi.hoisted(() => vi.fn());
vi.mock("@decky/api", () => ({
  toaster: { toast: mockToast },
  callable: () => async () => ({}),
  addEventListener: () => ({}),
  removeEventListener: () => undefined,
}));

const mockRpc = vi.hoisted(() => ({
  getFeatureStatuses: vi.fn(),
  getJamStatus: vi.fn(),
  setNativeMix: vi.fn(),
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
  useModalEngineSwitchFocusEffect,
  useModalInitialModeEffect,
  useModalNavRuntime,
  useModalPushNavHistory,
  useModalTabLoadEffects,
  useModalToastAndPill,
  useModalToggleMix,
  type ModalCancelCtx,
  type TriggerSeekCtx,
} from "./modalChordHandlers";
import type { useModalCoreState } from "./modalTabRenderer";
import type { useModalActionsRuntime, useModalDataRuntime, useModalLyricsTvRuntime } from "./modalDrilldowns";
import type { useModalCoreRefs } from "./DeckifyExpandedModal";

const tIdentity = ((key: string) => key) as unknown as Parameters<typeof computeLegendItems>[2];

function makeCancelCtx(overrides?: Partial<ModalCancelCtx>): {
  ctx: ModalCancelCtx;
  setters: Record<string, ReturnType<typeof vi.fn>>;
} {
  const setters = {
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
  };
  const ctx: ModalCancelCtx = {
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
    ...setters,
    ...overrides,
  };
  return { ctx, setters };
}

function makeStoppableEvent() {
  return {
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    stopImmediatePropagation: vi.fn(),
  } as unknown as Event & { stopImmediatePropagation: ReturnType<typeof vi.fn> };
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of Object.values(mockRpc)) {
    fn.mockResolvedValue({ ok: true });
  }
  mockRpc.getFeatureStatuses.mockResolvedValue({ features: [] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("modalChordHandlers (R13A)", () => {
  it("handleTriggerSeek handles early returns, spoken step, accumulation, clamping, and debounce", () => {
    vi.useFakeTimers();
    const showPill = vi.fn();
    const handleSeekPlayback = vi.fn();
    const scrubTo = vi.fn();
    const ctx: TriggerSeekCtx = {
      status: { duration_ms: 0, settings: { trigger_seek_seconds: 100 } } as unknown as StatusResponse,
      track: null,
      isSpokenRef: { current: false },
      pendingSeekDeltaSecRef: { current: 0 },
      seekBaseMsRef: { current: 0 },
      currentPositionMsRef: { current: 10000 },
      seekDebounceTimerRef: { current: null },
      clock: { scrubTo },
      showPill,
      handleSeekPlayback,
    };

    handleTriggerSeek("R2", ctx);
    expect(scrubTo).not.toHaveBeenCalled();

    ctx.track = { name: "Track", duration_ms: 60000 } as TrackMeta;
    handleTriggerSeek("R2", ctx);
    expect(ctx.pendingSeekDeltaSecRef.current).toBe(30);
    expect(showPill).toHaveBeenLastCalledWith("+30s");
    expect(scrubTo).toHaveBeenLastCalledWith(40000);

    handleTriggerSeek("R2", ctx);
    expect(ctx.pendingSeekDeltaSecRef.current).toBe(60);
    expect(scrubTo).toHaveBeenLastCalledWith(59000);

    vi.advanceTimersByTime(650);
    expect(handleSeekPlayback).toHaveBeenCalledWith(59000);
    expect(ctx.pendingSeekDeltaSecRef.current).toBe(0);
    expect(ctx.seekDebounceTimerRef.current).toBeNull();

    ctx.isSpokenRef.current = true;
    ctx.currentPositionMsRef.current = 5000;
    handleTriggerSeek("L2", ctx);
    expect(showPill).toHaveBeenLastCalledWith("-15s");
    expect(scrubTo).toHaveBeenLastCalledWith(0);
    vi.advanceTimersByTime(650);
    expect(handleSeekPlayback).toHaveBeenLastCalledWith(0);
  });

  it("handleTriggerListJump covers mode guard, focus guards, loadMore, and scroll/focus", () => {
    const loadLikedTracks = vi.fn().mockResolvedValue(undefined);
    const showPill = vi.fn();
    const pane = document.createElement("div");
    const rows: HTMLElement[] = [];
    for (let i = 0; i < 20; i++) {
      const row = document.createElement("div");
      row.setAttribute("data-deckify-list-item", "true");
      row.setAttribute("data-deckify-label", `Item ${String(i).padStart(2, "0")}`);
      row.tabIndex = 0;
      row.scrollIntoView = vi.fn();
      row.focus = vi.fn();
      pane.appendChild(row);
      rows.push(row);
    }
    document.body.appendChild(pane);

    const modeRef = { current: "devices" as ViewMode };
    const ctx = {
      modeRef,
      contentPaneRef: { current: pane },
      status: { settings: { trigger_page_size: 10 } } as unknown as StatusResponse,
      likedTotal: 50,
      likedTracksLen: 20,
      loadLikedTracks,
      showPill,
    };

    handleTriggerListJump("R2", ctx);
    expect(showPill).not.toHaveBeenCalled();

    modeRef.current = "playlists";
    handleTriggerListJump("R2", { ...ctx, contentPaneRef: { current: null } });
    expect(showPill).not.toHaveBeenCalled();

    handleTriggerListJump("R2", ctx);
    expect(showPill).not.toHaveBeenCalled();

    rows[0].classList.add("gpfocus");
    handleTriggerListJump("R2", ctx);
    expect(rows[10].scrollIntoView).toHaveBeenCalled();
    expect(rows[10].focus).toHaveBeenCalled();
    expect(showPill).toHaveBeenCalled();
    rows[0].classList.remove("gpfocus");

    const emptyPane = document.createElement("div");
    const focusChild = document.createElement("div");
    focusChild.setAttribute("data-deckify-focused", "true");
    emptyPane.appendChild(focusChild);
    showPill.mockClear();
    handleTriggerListJump("R2", { ...ctx, contentPaneRef: { current: emptyPane } });
    expect(showPill).not.toHaveBeenCalled();

    modeRef.current = "liked";
    rows[19].focus();
    rows[19].setAttribute("data-deckify-focused", "true");
    const sortedMarker = document.createElement("div");
    sortedMarker.setAttribute("data-deckify-sorted", "az");
    pane.appendChild(sortedMarker);
    handleTriggerListJump("R2", ctx);
    expect(loadLikedTracks).toHaveBeenCalledWith(true);

    document.body.removeChild(pane);
  });

  it("handleGamepadAction handles L1, R1, lyrics, search history, track X/Y, collection Y, and ignored modes", () => {
    const setActionTrack = vi.fn(), setActionCollection = vi.fn(), handleToggleLike = vi.fn().mockResolvedValue(undefined);
    const cycleMode = vi.fn(), handleNudgeOffset = vi.fn(), handleRemoveHistoryQuery = vi.fn();
    const e = { preventDefault: vi.fn(), stopPropagation: vi.fn() };

    const base = {
      modeRef: { current: "playlists" as ViewMode },
      focusedHistoryQueryRef: { current: null as string | null },
      focusedTrackRef: { current: null as TrackItem | null },
      focusedCollectionRef: { current: null as PinnedPlaylistItem | null },
      track: { id: "np1", name: "NP" } as TrackMeta,
      cycleMode,
      handleNudgeOffset,
      handleRemoveHistoryQuery,
      setActionTrack,
      setActionCollection,
      handleToggleLike,
    };

    handleGamepadAction("L1", e, base);
    handleGamepadAction("R1", e, base);
    expect(cycleMode).toHaveBeenNthCalledWith(1, -1);
    expect(cycleMode).toHaveBeenNthCalledWith(2, 1);

    handleGamepadAction("X", e, { ...base, modeRef: { current: "lyrics" } });
    handleGamepadAction("Y", e, { ...base, modeRef: { current: "lyrics" } });
    expect(handleNudgeOffset).toHaveBeenNthCalledWith(1, -500);
    expect(handleNudgeOffset).toHaveBeenNthCalledWith(2, 500);

    handleGamepadAction("X", e, { ...base, modeRef: { current: "search" }, focusedHistoryQueryRef: { current: "jazz" } });
    expect(handleRemoveHistoryQuery).toHaveBeenCalledWith("jazz");

    const uriTrack = { name: "NoId", uri: "spotify:track:u1" } as TrackItem;
    handleGamepadAction("Y", e, { ...base, focusedTrackRef: { current: uriTrack } });
    expect(setActionTrack).toHaveBeenCalledWith(uriTrack);

    handleToggleLike.mockClear();
    handleGamepadAction("X", e, { ...base, focusedTrackRef: { current: uriTrack } });
    expect(handleToggleLike).not.toHaveBeenCalled();

    handleGamepadAction("X", e, { ...base, modeRef: { current: "now_playing" } });
    expect(handleToggleLike).toHaveBeenCalledWith("np1");

    const col: PinnedPlaylistItem = { type: "playlist", name: "PL", uri: "spotify:playlist:p1" };
    handleGamepadAction("Y", e, { ...base, focusedCollectionRef: { current: col } });
    expect(setActionCollection).toHaveBeenCalledWith(col);

    setActionCollection.mockClear();
    handleGamepadAction("Y", e, { ...base, modeRef: { current: "engine" }, focusedCollectionRef: { current: col } });
    expect(setActionCollection).not.toHaveBeenCalled();

    handleGamepadAction("A", e, base);
  });

  it("haltCancelEvent and handleModalCancelEvent cover every cancel precedence branch", () => {
    const e1 = makeStoppableEvent();
    haltCancelEvent(e1);
    expect(e1.preventDefault).toHaveBeenCalled();
    expect(e1.stopPropagation).toHaveBeenCalled();
    expect(e1.stopImmediatePropagation).toHaveBeenCalled();

    const grabCtx = makeCancelCtx({ grabCancelRef: { current: () => true } });
    const eg = makeStoppableEvent();
    handleModalCancelEvent(eg, grabCtx.ctx);
    expect(eg.preventDefault).toHaveBeenCalled();
    const jamCtx = makeCancelCtx({ jamModalOpenRef: { current: true } });
    handleModalCancelEvent(makeStoppableEvent(), jamCtx.ctx);
    expect(jamCtx.setters.setJamModalOpen).toHaveBeenCalledWith(false);
    const engCtx = makeCancelCtx({ pendingEngineSwitchDownloadRef: { current: { uri: "x" } } });
    handleModalCancelEvent(makeStoppableEvent(), engCtx.ctx);
    expect(engCtx.setters.setPendingEngineSwitchDownload).toHaveBeenCalledWith(null);
    const crudCtx = makeCancelCtx({ isCrudModalOpenRef: { current: true } });
    const ec = makeStoppableEvent();
    handleModalCancelEvent(ec, crudCtx.ctx);
    expect(ec.preventDefault).toHaveBeenCalled();
    const atCtx = makeCancelCtx({ actionTrackRef: { current: { id: "t1", name: "T" } as TrackItem } });
    handleModalCancelEvent(makeStoppableEvent(), atCtx.ctx);
    expect(atCtx.setters.setActionTrack).toHaveBeenCalledWith(null);
    const acCtx = makeCancelCtx({ actionCollectionRef: { current: { type: "playlist", name: "P", uri: "spotify:playlist:p1" } } });
    handleModalCancelEvent(makeStoppableEvent(), acCtx.ctx);
    expect(acCtx.setters.setActionCollection).toHaveBeenCalledWith(null);
    const tvCtx = makeCancelCtx({ tvModeActiveRef: { current: true } });
    handleModalCancelEvent(makeStoppableEvent(), tvCtx.ctx);
    expect(tvCtx.setters.setTvLayoutOverride).toHaveBeenCalledWith("handheld");
    expect(tvCtx.setters.setMode).toHaveBeenCalledWith("now_playing");

    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    const pane = document.createElement("div");
    const row = document.createElement("div");
    row.setAttribute("data-deckify-list-item", "true");
    row.setAttribute("data-deckify-label", "MyRow");
    row.focus = vi.fn();
    pane.appendChild(row);
    const histEntry: NavHistoryEntry = {
      mode: "albums",
      activeAlbum: null,
      activeArtist: null,
      activePlaylist: null,
      activeShow: null,
      scrollTop: 120,
      focusLabel: "MyRow",
    };
    const histCtx = makeCancelCtx({
      navigationHistoryRef: { current: [histEntry] },
      contentPaneRef: { current: pane },
    });
    handleModalCancelEvent(makeStoppableEvent(), histCtx.ctx);
    expect(histCtx.setters.setMode).toHaveBeenCalledWith("albums");
    expect(pane.scrollTop).toBe(120);
    expect(row.focus).toHaveBeenCalled();

    const histEntry2: NavHistoryEntry = { ...histEntry, focusLabel: "Missing" };
    row.focus = vi.fn();
    const histCtx2 = makeCancelCtx({
      navigationHistoryRef: { current: [histEntry2] },
      contentPaneRef: { current: pane },
    });
    handleModalCancelEvent(makeStoppableEvent(), histCtx2.ctx);
    expect(row.focus).toHaveBeenCalled();
    rafSpy.mockRestore();

    const albCtx = makeCancelCtx({ activeAlbumRef: { current: { id: "a1", name: "A" } as AlbumItem } });
    handleModalCancelEvent(makeStoppableEvent(), albCtx.ctx);
    expect(albCtx.setters.setActiveAlbum).toHaveBeenCalledWith(null);
    const artCtx = makeCancelCtx({ activeArtistRef: { current: { id: "ar1", name: "Ar" } as ArtistItem } });
    handleModalCancelEvent(makeStoppableEvent(), artCtx.ctx);
    expect(artCtx.setters.setActiveArtist).toHaveBeenCalledWith(null);
    const plCtx = makeCancelCtx({ activePlaylistRef: { current: { id: "pl1", name: "PL" } as PlaylistItem } });
    handleModalCancelEvent(makeStoppableEvent(), plCtx.ctx);
    expect(plCtx.setters.setActivePlaylist).toHaveBeenCalledWith(null);
    const showCtx = makeCancelCtx({ activeShowRef: { current: { id: "s1", name: "S" } as ShowItem } });
    handleModalCancelEvent(makeStoppableEvent(), showCtx.ctx);
    expect(showCtx.setters.setActiveShow).toHaveBeenCalledWith(null);
    const srchCtx = makeCancelCtx({ modeRef: { current: "search" }, searchQueryRef: { current: "rock" } });
    handleModalCancelEvent(makeStoppableEvent(), srchCtx.ctx);
    expect(srchCtx.setters.setSearchQuery).toHaveBeenCalledWith("");
    expect(srchCtx.setters.setSearchResults).toHaveBeenCalledWith({});
    expect(srchCtx.setters.setTileSearchMode).toHaveBeenCalledWith(false);
    const noopCtx = makeCancelCtx();
    const en = makeStoppableEvent();
    handleModalCancelEvent(en, noopCtx.ctx);
    expect(en.preventDefault).not.toHaveBeenCalled();
  });

  it("computeLegendItems, clearSteamDialogChrome, focusAfterTravelExit, and handleContentPaneFocusCapture", () => {
    expect(computeLegendItems(true, "playlists", tIdentity)).toHaveLength(2);
    expect(computeLegendItems(false, "now_playing", tIdentity)).toHaveLength(7);
    expect(computeLegendItems(false, "devices", tIdentity)).toHaveLength(4);
    expect(computeLegendItems(false, "engine", tIdentity)).toHaveLength(4);
    expect(computeLegendItems(false, "playlists", tIdentity)).toHaveLength(8);

    clearSteamDialogChrome(null);
    clearSteamDialogChrome(document.createElement("div"));

    const dialog = document.createElement("div");
    dialog.className = "DialogContent";
    const inner = document.createElement("div");
    inner.className = "DialogContent_InnerWidth";
    const child = document.createElement("div");
    inner.appendChild(child);
    dialog.appendChild(inner);
    clearSteamDialogChrome(child);
    expect(dialog.style.boxShadow).toBe("none");
    expect(dialog.style.maxWidth).toBe("none");
    expect(inner.style.maxWidth).toBe("none");
    expect(inner.style.width).toBe("100%");

    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    const pane = document.createElement("div");
    const listItem = document.createElement("div");
    listItem.setAttribute("data-deckify-list-item", "true");
    listItem.focus = vi.fn();
    pane.appendChild(listItem);
    focusAfterTravelExit({ current: pane });
    expect(listItem.focus).toHaveBeenCalled();

    const pill = document.createElement("button");
    pill.setAttribute("data-testid", "travel-mode-header-pill");
    pill.focus = vi.fn();
    document.body.appendChild(pill);
    focusAfterTravelExit({ current: null });
    expect(pill.focus).toHaveBeenCalled();
    document.body.removeChild(pill);

    const focusedBtn = document.createElement("button");
    document.body.appendChild(focusedBtn);
    focusedBtn.focus();
    listItem.focus = vi.fn();
    focusAfterTravelExit({ current: pane });
    expect(listItem.focus).not.toHaveBeenCalled();
    document.body.removeChild(focusedBtn);
    rafSpy.mockRestore();

    const idxRef = { current: -1 };
    const item0 = document.createElement("div");
    item0.setAttribute("data-deckify-list-item", "true");
    const item1 = document.createElement("div");
    item1.setAttribute("data-deckify-list-item", "true");
    pane.innerHTML = "";
    pane.appendChild(item0);
    pane.appendChild(item1);
    handleContentPaneFocusCapture(
      { target: item1 } as unknown as React.FocusEvent<HTMLDivElement>,
      { current: pane },
      idxRef,
    );
    expect(idxRef.current).toBe(1);
    handleContentPaneFocusCapture(
      { target: item1 } as unknown as React.FocusEvent<HTMLDivElement>,
      { current: null },
      idxRef,
    );
    expect(idxRef.current).toBe(1);
  });

  it("useModalEngineSwitchFocusEffect, useModalPushNavHistory, and useModalCleanupAndLineScroll", () => {
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    const prevBtn = document.createElement("button");
    document.body.appendChild(prevBtn);
    // Focus natively first so document.activeElement === prevBtn before spying
    prevBtn.focus();
    expect(document.activeElement).toBe(prevBtn);

    const modalEl = document.createElement("div");
    const stayBtn = document.createElement("button");
    stayBtn.setAttribute("data-testid", "engine-switch-stay-btn");
    stayBtn.focus = vi.fn();
    modalEl.appendChild(stayBtn);

    const modalRef = { current: modalEl as HTMLDivElement | null };
    const prevRef = { current: null as HTMLElement | null };
    const { rerender } = renderHook(
      ({ pending }: { pending: unknown }) => useModalEngineSwitchFocusEffect(pending, modalRef, prevRef),
      { initialProps: { pending: { uri: "x" } as unknown } },
    );
    expect(stayBtn.focus).toHaveBeenCalled();

    const prevFocusSpy = vi.spyOn(prevBtn, "focus");
    rerender({ pending: null });
    expect(prevFocusSpy).toHaveBeenCalled();
    document.body.removeChild(prevBtn);
    rafSpy.mockRestore();

    const pane = document.createElement("div");
    pane.scrollTop = 45;
    const refs = {
      activeAlbumRef: { current: null },
      activeArtistRef: { current: null },
      activePlaylistRef: { current: null },
      activeShowRef: { current: null },
      contentPaneRef: { current: pane },
      modeRef: { current: "playlists" as ViewMode },
      navigationHistoryRef: { current: [] as NavHistoryEntry[] },
    } as unknown as ReturnType<typeof useModalCoreRefs>;
    const { result: pushResult } = renderHook(() => useModalPushNavHistory(refs));
    act(() => {
      pushResult.current();
    });
    expect(refs.navigationHistoryRef.current).toHaveLength(1);
    expect(refs.navigationHistoryRef.current[0].scrollTop).toBe(45);

    const scrollIntoView = vi.fn();
    const lineEl = document.createElement("div");
    lineEl.scrollIntoView = scrollIntoView;
    const pillTimerRef = { current: setTimeout(() => undefined, 5000) as ReturnType<typeof setTimeout> | null };
    const seekTimerRef = { current: setTimeout(() => undefined, 5000) as ReturnType<typeof setTimeout> | null };
    const { unmount } = renderHook(() =>
      useModalCleanupAndLineScroll({
        pillTimerRef,
        seekDebounceTimerRef: seekTimerRef,
        activeLineRef: { current: lineEl },
        currentLineIndex: 2,
      }),
    );
    expect(scrollIntoView).toHaveBeenCalled();
    unmount();
    expect(pillTimerRef.current).toBeNull();
    expect(seekTimerRef.current).toBeNull();
  });

  it("useModalTabLoadEffects, useModalInitialModeEffect, useModalToggleMix, and useModalToastAndPill", async () => {
    vi.useFakeTimers();
    const loaders = {
      loadFolders: vi.fn().mockResolvedValue(undefined),
      loadLikedTracks: vi.fn().mockResolvedValue(undefined),
      loadAlbums: vi.fn().mockResolvedValue(undefined),
      loadArtists: vi.fn().mockResolvedValue(undefined),
      loadRecent: vi.fn().mockResolvedValue(undefined),
      loadEpisodes: vi.fn().mockResolvedValue(undefined),
      loadQueue: vi.fn().mockResolvedValue(undefined),
    };
    const { rerender, unmount: unmountTabs } = renderHook(
      (props: { mode: ViewMode; tvModeActive: boolean; isPlaying: boolean; activeTrackId: string }) =>
        useModalTabLoadEffects({ ...props, ...loaders }),
      { initialProps: { mode: "liked" as ViewMode, tvModeActive: false, isPlaying: true, activeTrackId: "t1" } },
    );
    expect(loaders.loadFolders).toHaveBeenCalledTimes(1);
    expect(loaders.loadLikedTracks).toHaveBeenCalledTimes(1);

    rerender({ mode: "queue", tvModeActive: false, isPlaying: true, activeTrackId: "t1" });
    expect(loaders.loadQueue).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(30000);
    });
    expect(loaders.loadQueue).toHaveBeenCalledTimes(2);

    rerender({ mode: "recent", tvModeActive: false, isPlaying: false, activeTrackId: "t1" });
    expect(loaders.loadRecent).toHaveBeenCalledTimes(1);
    rerender({ mode: "recent", tvModeActive: false, isPlaying: false, activeTrackId: "t2" });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(loaders.loadRecent).toHaveBeenCalledWith(true);
    unmountTabs();

    const setMode = vi.fn();
    const { rerender: rerenderInit } = renderHook(
      ({ st }: { st: StatusResponse | null }) => useModalInitialModeEffect(st, setMode),
      { initialProps: { st: null as StatusResponse | null } },
    );
    expect(setMode).not.toHaveBeenCalled();
    rerenderInit({ st: { track: null } as unknown as StatusResponse });
    expect(setMode).toHaveBeenCalledTimes(1);
    const updater = setMode.mock.calls[0][0] as (prev: ViewMode) => ViewMode;
    expect(updater("now_playing")).toBe("discovery");
    expect(updater("playlists")).toBe("playlists");

    const setMixingBusy = vi.fn();
    const setActivePlaylist = vi.fn();
    const showToast = vi.fn();
    const playlist = { id: "pl1", name: "PL1", uri: "spotify:playlist:pl1", is_mixed: false } as PlaylistItem;
    mockRpc.setNativeMix.mockResolvedValueOnce({ ok: true });
    const { result: mixRes } = renderHook(() =>
      useModalToggleMix({ activePlaylist: playlist, mixingBusy: false, setMixingBusy, setActivePlaylist, showToast }),
    );
    await act(async () => {
      await mixRes.current();
    });
    expect(showToast).toHaveBeenCalledWith("Native Mix activated!");
    const mixUpdater = setActivePlaylist.mock.calls[0][0] as (prev: PlaylistItem | null) => PlaylistItem | null;
    expect(mixUpdater(playlist)?.is_mixed).toBe(true);
    expect(mixUpdater(null)).toBeNull();

    mockRpc.setNativeMix.mockResolvedValueOnce({ ok: false, error: "Boom" });
    await act(async () => {
      await mixRes.current();
    });
    expect(showToast).toHaveBeenLastCalledWith("Mix error: Boom");

    mockRpc.setNativeMix.mockRejectedValueOnce(new Error("net"));
    await act(async () => {
      await mixRes.current();
    });
    expect(showToast).toHaveBeenLastCalledWith("Error applying mix.");

    const toastTimer = { current: null as ReturnType<typeof setTimeout> | null };
    const pillTimerRef = { current: null as ReturnType<typeof setTimeout> | null };
    const seekDebounceTimerRef = { current: null as ReturnType<typeof setTimeout> | null };
    const setToastMsg = vi.fn();
    const setPillMsg = vi.fn();
    const { result: tpRes, unmount: unmountTp } = renderHook(() =>
      useModalToastAndPill({ toastTimer, pillTimerRef, seekDebounceTimerRef, setToastMsg, setPillMsg }),
    );
    act(() => {
      tpRes.current.showToast("Hello");
      tpRes.current.showToast("World");
      tpRes.current.showPill("+10s");
      tpRes.current.showPill("+20s");
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(setPillMsg).toHaveBeenLastCalledWith(null);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(setToastMsg).toHaveBeenLastCalledWith(null);
    unmountTp();
  });

  it("useModalNavRuntime covers mode selection, cycleMode, handleFocusTrack, and jam polling", async () => {
    vi.useFakeTimers();
    const core = {
      mode: "now_playing" as ViewMode,
      setMode: vi.fn(),
      playback: { status: { settings: { trigger_nav_enabled: true } }, clock: { scrubTo: vi.fn() } },
      availableModesRef: { current: { list: ["now_playing", "playlists", "devices"] as ViewMode[] } },
      drill: {
        actionTrack: null,
        showAddToPlaylistModal: false,
        actionCollection: null,
        playlistPickerOpen: false,
        setActivePlaylist: vi.fn(),
        setActiveAlbum: vi.fn(),
        setActiveArtist: vi.fn(),
        setActiveShow: vi.fn(),
        setActionTrack: vi.fn(),
        setActionCollection: vi.fn(),
        setShowAddToPlaylistModal: vi.fn(),
        setPlaylistPickerOpen: vi.fn(),
      },
      lib: { likedTotal: 0, likedTracks: [] },
      ui: {
        isGrabbing: false,
        isCrudModalOpen: false,
        jamModalOpen: true,
        isGrabbingRef: { current: false },
        isCrudModalOpenRef: { current: false },
        jamModalOpenRef: { current: true },
        pendingEngineSwitchDownloadRef: { current: null },
        tvModeActiveRef: { current: false },
        grabCancelRef: { current: null },
        grabCommitRef: { current: null },
        setIsGrabbing: vi.fn(),
        setIsCrudModalOpen: vi.fn(),
        setPendingEditPlaylist: vi.fn(),
        setPendingDeletePlaylist: vi.fn(),
        setFocusedHistoryQuery: vi.fn(),
        setJamModalOpen: vi.fn(),
        setJamSession: vi.fn(),
        setPendingEngineSwitchDownload: vi.fn(),
        setTvLayoutOverride: vi.fn(),
        setSearchQuery: vi.fn(),
        setSearchResults: vi.fn(),
        setTileSearchMode: vi.fn(),
      },
      refs: {
        modeRef: { current: "now_playing" as ViewMode },
        contentPaneRef: { current: null },
        scrollOffsetByTab: { current: {} as Record<string, number> },
        lastFocusedIndexByTab: { current: {} as Record<string, number> },
        navigationHistoryRef: { current: [] as NavHistoryEntry[] },
        focusedHistoryQueryRef: { current: null },
        focusedTrackRef: { current: null },
        focusedCollectionRef: { current: null },
        actionTrackRef: { current: null },
        actionCollectionRef: { current: null },
        activeAlbumRef: { current: null },
        activeArtistRef: { current: null },
        activePlaylistRef: { current: null },
        activeShowRef: { current: null },
        searchQueryRef: { current: "" },
        isSpokenRef: { current: false },
        pendingSeekDeltaSecRef: { current: 0 },
        seekBaseMsRef: { current: 0 },
        currentPositionMsRef: { current: 0 },
        seekDebounceTimerRef: { current: null },
      },
    } as unknown as ReturnType<typeof useModalCoreState>;
    const data = {
      track: { name: "T", id: "t1" },
      audioBackend: "spotify_client",
      toast: { showPill: vi.fn() },
      loaders: { loadLikedTracks: vi.fn().mockResolvedValue(undefined) },
      search: { handleRemoveHistoryQuery: vi.fn() },
    } as unknown as ReturnType<typeof useModalDataRuntime>;
    const lyrTv = { lyrics: { handleNudgeOffset: vi.fn() } } as unknown as ReturnType<typeof useModalLyricsTvRuntime>;
    const actRt = {
      pb: { handleSeekPlayback: vi.fn() },
      pbModes: { handleToggleLike: vi.fn().mockResolvedValue(undefined) },
    } as unknown as ReturnType<typeof useModalActionsRuntime>;

    mockRpc.getJamStatus.mockResolvedValue({ ok: true, active: true, join_url: "https://sp.test/jam" });
    const { result, unmount } = renderHook(() => useModalNavRuntime(core, data, lyrTv, actRt));

    act(() => {
      result.current.nav.handleFocusTrack({ id: "t1", name: "T1" } as TrackItem, 3);
      result.current.nav.cycleMode(1);
      result.current.nav.handleSelectMode("playlists");
    });
    expect(core.setMode).toHaveBeenCalledWith("playlists");
    expect(core.refs.lastFocusedIndexByTab.current.now_playing).toBe(3);

    act(() => {
      result.current.nav.handleFocusTrack(null);
    });
    expect(core.refs.focusedTrackRef.current).toBeNull();
    expect(core.refs.lastFocusedIndexByTab.current.now_playing).toBe(3);

    await act(async () => {
      vi.advanceTimersByTime(4000);
      await Promise.resolve();
    });
    expect(mockRpc.getJamStatus).toHaveBeenCalled();
    expect(core.ui.setJamSession).toHaveBeenCalled();
    unmount();
  });
});
