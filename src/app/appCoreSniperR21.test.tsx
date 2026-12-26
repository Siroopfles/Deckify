import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { isValidElement, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  AlbumItem, ArtistItem, EngineSettings, FolderItem, NavHistoryEntry,
  PinnedPlaylistItem, PlaylistItem, ShowItem, StatusResponse, SyncedLine,
  TrackItem, TrackMeta, ViewMode,
} from "../contracts/types";
import type { CollectionActionItem } from "../shared/components/CollectionActionModal";
import { setUiLanguage } from "../i18n";

const mockState = vi.hoisted(() => ({
  toast: vi.fn(),
  listeners: new Map<string, Set<(...args: unknown[]) => void>>(),
  router: { MainRunningApp: null as { appid?: number | string } | null, Navigate: vi.fn() },
  routerHook: { addRoute: vi.fn(), removeRoute: vi.fn(), addGlobalComponent: vi.fn(), removeGlobalComponent: vi.fn() },
  navigation: { Navigate: vi.fn(), NavigateBack: vi.fn(), CloseSideMenus: vi.fn() },
  showModal: vi.fn(),
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: mockState.toast },
  callable: () => async () => ({}),
  definePlugin: (fn: unknown) => fn,
  routerHook: mockState.routerHook,
  addEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    const set = mockState.listeners.get(event) ?? new Set();
    set.add(fn);
    mockState.listeners.set(event, set);
    return fn;
  }),
  removeEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    mockState.listeners.get(event)?.delete(fn);
  }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  return { ...createDeckyUiMock(), Navigation: mockState.navigation, Router: mockState.router, showModal: mockState.showModal };
});

const mockRpc = vi.hoisted(() => ({
  addTrackToPlaylist: vi.fn(), getQueue: vi.fn(), playTracks: vi.fn(), setSetting: vi.fn(),
  setRepeat: vi.fn(), setShuffle: vi.fn(), setNativeMix: vi.fn(), managePlaylistFolder: vi.fn(),
  setOverlayMuted: vi.fn(), enterPocketMode: vi.fn(), exitPocketMode: vi.fn(),
  getFeatureStatuses: vi.fn(), getTrackCanvasUrl: vi.fn(),
}));

vi.mock("../core/rpcClient", () => ({
  rpcClient: new Proxy({}, {
    get: (_t, prop: string | symbol) => {
      if (typeof prop === "symbol" || prop === "then") return undefined;
      if (prop in mockRpc) return (...args: unknown[]) => (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
      return vi.fn().mockResolvedValue({ ok: true });
    },
  }),
}));

const mockRuntime = vi.hoisted(() => ({
  runtimeState: {
    cachedContextUri: null as string | null, qamOpen: false, bigOpen: false,
    cachedAnimationsSuspended: false, cachedArtworkUrl: null as string | null,
  },
  modalOpenListeners: new Set<(open: boolean) => void>(),
  backendGetStatus: vi.fn(), backendGetLyrics: vi.fn(), backendGetTrackLyricsOffset: vi.fn(),
  backendHandleAppLifetimeEvent: vi.fn(), backendTriggerDucking: vi.fn(),
  applyThemeBusSync: vi.fn(), notifyMessage: vi.fn(), openExpandedView: vi.fn(),
  resetModuleRuntimeState: vi.fn(), setActiveGameState: vi.fn(), setupChordListener: vi.fn(() => vi.fn()),
  syncLibrespotEvent: vi.fn(), syncNotificationSettings: vi.fn(), syncRuntimeStatus: vi.fn(),
  handleAudioSinkEvent: vi.fn(), handleOfflineOutboxReady: vi.fn(), handleSteamosModeChanged: vi.fn(),
  handleTrackMetadataNotification: vi.fn(), unregisterHandle: vi.fn(),
}));

vi.mock("../core/pluginRuntime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/pluginRuntime")>()),
  ...mockRuntime,
}));

vi.mock("../core/steamMenu", () => ({
  getMenuPosition: vi.fn(() => 1), registerSteamMenu: vi.fn(() => vi.fn()), setMenuPosition: vi.fn((pos: number) => pos),
}));

import pluginInit from "../index";
import { renderDeckifyModalBundle } from "./modal/modalTabRenderer";
import { useModalActionsRuntime, useModalDataRuntime } from "./modal/modalDrilldowns";
import {
  handleGamepadAction, handleTriggerListJump, handleTriggerSeek,
  useModalPushNavHistory, useModalToggleMix,
} from "./modal/modalChordHandlers";
import { DeckifyOverlay } from "./overlay/DeckifyOverlay";
import { DeckifyOverlayWrapper } from "./overlay/DeckifyOverlayWrapper";

function deferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  return { promise: new Promise<T>((res, rej) => { resolve = res; reject = rej; }), resolve, reject };
}

function emitEvent(name: string, payload: unknown) {
  for (const fn of mockState.listeners.get(name) ?? []) fn(payload);
}

function findElement(
  node: ReactNode,
  predicate: (props: Record<string, unknown>) => boolean,
): React.ReactElement<Record<string, unknown>> | null {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  const props = (node.props ?? {}) as Record<string, unknown>;
  if (predicate(props)) return node as React.ReactElement<Record<string, unknown>>;
  return "children" in props ? findElement(props.children as ReactNode, predicate) : null;
}

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    seq: 1, boot_id: "boot-1", authenticated: true, needs_reauth: false, running: true,
    is_playing: false, position_ms: 0, duration_ms: 180000, volume: 50,
    settings: { audio_backend: "librespot", tv_layout_override: "auto" },
    ...overrides,
  } as StatusResponse;
}

function resetAllMocks() {
  vi.clearAllMocks();
  mockState.listeners.clear();
  mockState.router.MainRunningApp = null;
  mockRuntime.runtimeState.cachedContextUri = null;
  mockRuntime.runtimeState.qamOpen = false;
  mockRuntime.runtimeState.bigOpen = false;
  mockRuntime.modalOpenListeners.clear();
  for (const fn of Object.values(mockRpc)) fn.mockResolvedValue({ ok: true });
  mockRpc.getFeatureStatuses.mockResolvedValue({ ok: true, features: [] });
  mockRpc.getQueue.mockResolvedValue({ ok: true, queue: [] });
  mockRpc.managePlaylistFolder.mockResolvedValue({ ok: false });
  mockRuntime.backendGetStatus.mockResolvedValue(makeStatus());
  mockRuntime.backendGetLyrics.mockResolvedValue({ ok: true, synced_lyrics: "" });
  mockRuntime.backendGetTrackLyricsOffset.mockResolvedValue({ ok: true, offset_ms: 0 });
  mockRuntime.backendHandleAppLifetimeEvent.mockResolvedValue({ ok: true });
  mockRuntime.backendTriggerDucking.mockResolvedValue({ ok: true });
}

describe("appCoreSniperR21 - src/index.tsx", () => {
  beforeEach(() => { setUiLanguage("en"); resetAllMocks(); });
  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as Record<string, unknown>).SteamClient;
  });

  it("covers backendGetStatus catch and app lifetime start/stop/ducking catches", async () => {
    vi.useFakeTimers();
    mockRuntime.backendGetStatus.mockRejectedValueOnce(new Error("status boom"));
    mockRuntime.backendHandleAppLifetimeEvent.mockRejectedValue(new Error("lifetime boom"));
    mockRuntime.backendTriggerDucking.mockRejectedValue(new Error("duck boom"));
    mockState.router.MainRunningApp = { appid: 42 };

    let lifetimeCb: ((ev: { unAppID?: number; bRunning?: boolean } | null) => Promise<void>) | null = null;
    (window as unknown as { SteamClient?: unknown }).SteamClient = {
      GameSessions: {
        RegisterForAppLifetimeNotifications: (cb: typeof lifetimeCb) => {
          lifetimeCb = cb;
          return { unregister: vi.fn() };
        },
      },
    };

    const plugin = (pluginInit as unknown as () => { onDismount: () => void })();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(lifetimeCb).not.toBeNull();
    await act(async () => {
      await lifetimeCb?.({ unAppID: 99, bRunning: true });
      await lifetimeCb?.({ unAppID: 99, bRunning: false });
      await vi.advanceTimersByTimeAsync(3100);
    });
    plugin.onDismount();
    expect(mockRuntime.backendGetStatus).toHaveBeenCalled();
    expect(mockRuntime.backendHandleAppLifetimeEvent).toHaveBeenCalledWith(42, true);
    expect(mockRuntime.backendHandleAppLifetimeEvent).toHaveBeenCalledWith(99, true);
    expect(mockRuntime.backendHandleAppLifetimeEvent).toHaveBeenCalledWith(99, false);
    expect(mockRuntime.backendTriggerDucking).toHaveBeenCalledWith(false, "game");
  });

  it("covers setupAppLifetimeListener outer catch when GameSessions throws", () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    (window as unknown as { SteamClient?: unknown }).SteamClient = {
      GameSessions: { RegisterForAppLifetimeNotifications: () => { throw new Error("steam api unavailable"); } },
    };
    const plugin = (pluginInit as unknown as () => { onDismount: () => void })();
    plugin.onDismount();
    expect(debugSpy).toHaveBeenCalledWith("Deckify: AppLifetimeNotifications not available", expect.any(Error));
    debugSpy.mockRestore();
  });
});

describe("appCoreSniperR21 - modalTabRenderer.tsx", () => {
  beforeEach(() => resetAllMocks());

  it("covers folder picker fallbacks, onboarding volume, queue remove fallback, jam shareUri/shareLabel, and onToggleTravel", async () => {
    const handleToggleTravelMode = vi.fn();
    const handleRemoveQueueTrack = vi.fn();
    const showToast = vi.fn();
    const bundle = {
      closeModal: vi.fn(),
      core: {
        mode: "now_playing" as ViewMode, setMode: vi.fn(),
        playback: {
          status: makeStatus({ volume: undefined as unknown as number, settings: { audio_backend: "librespot" } as EngineSettings }),
          currentPositionMs: 0, clock: {}, fsmState: "ready", reason: null, refreshStatus: vi.fn(),
        },
        drill: {
          actionTrack: { id: "t1", uri: "spotify:track:t1", name: "Track 1" } as TrackItem,
          actionCollection: null, showAddToPlaylistModal: false,
          folderPickerCollection: { id: "", uri: "", name: "Root PL", type: "playlist" } as CollectionActionItem,
          activePlaylist: null, activeAlbum: null, activeArtist: null,
          playlistTracks: [], albumTracks: [], artistTopTracks: [], artistAlbums: [],
          setActionTrack: vi.fn(), setActionCollection: vi.fn(), setFolderPickerCollection: vi.fn(),
          setShowAddToPlaylistModal: vi.fn(), setActivePlaylist: vi.fn(), setActiveAlbum: vi.fn(),
          setActiveArtist: vi.fn(), setPlaylistTracks: vi.fn(), setPlaylistPickerOpen: vi.fn(),
        },
        lib: {
          folders: [{ id: "f1", name: "Folder 1" } as FolderItem], allUserPlaylists: [] as PlaylistItem[],
          queueTracks: [{ uri: "spotify:track:other", _rowKey: "rk-other" } as TrackItem],
          likedTracks: [], likedTotal: 0, savedAlbums: [], followedArtists: [], recentlyPlayed: [],
          savedShows: [], savedEpisodes: [], loadingContent: false, mixingBusy: false, setQueueTracks: vi.fn(),
        },
        lyr: {
          syncedLyrics: [], plainLyrics: null, plainRomanizedLines: null, lyricsSource: null,
          lyricsCached: false, loadingLyrics: false, currentLineIndex: -1, activeLineRef: { current: null }, trackOffsetMs: 0,
        },
        ui: {
          tvModeActive: false, travelModeEnabled: false, travelModeAutoEnabled: true,
          travelPillFocused: false, setTravelPillFocused: vi.fn(),
          showOnboarding: true, setShowOnboarding: vi.fn(),
          jamModalOpen: true, setJamModalOpen: vi.fn(), jamSession: null, jamLoading: false,
          pendingEngineSwitchDownload: null, setPendingEngineSwitchDownload: vi.fn(),
          engineSwitchModalRef: { current: null }, isGrabbing: false, setIsGrabbing: vi.fn(),
          isCrudModalOpen: false, setIsCrudModalOpen: vi.fn(), pendingEditPlaylist: null, setPendingEditPlaylist: vi.fn(),
          pendingDeletePlaylist: null, setPendingDeletePlaylist: vi.fn(), offlineDownloads: {},
          pillMsg: null, toastMsg: null, focusedIndexRef: { current: 0 },
          queueGrabTriggerRef: { current: null }, playlistGrabTriggerRef: { current: null },
          grabCancelRef: { current: null }, grabCommitRef: { current: null },
          searchQuery: "", setSearchQuery: vi.fn(), searchFilter: "all", setSearchFilter: vi.fn(),
          searchResults: {}, setSearchResults: vi.fn(), tileSearchMode: false, setTileSearchMode: vi.fn(),
          searchHistory: [], artistAllTracks: [], artistAllTracksHasMore: false, loadingAllTracks: false,
          activeShow: null, setActiveShow: vi.fn(), showEpisodes: [], loadingShowEpisodes: false,
        },
        refs: { contentPaneRef: { current: null }, focusedTrackRef: { current: null }, focusedCollectionRef: { current: null } },
      },
      data: {
        audioBackend: "librespot", track: { name: "Solo", id: "id-only" } as TrackMeta,
        toast: { showToast }, loaders: { loadFolders: vi.fn().mockResolvedValue(undefined), loadLikedTracks: vi.fn() },
        offline: { handleToggleTravelMode, handleExitTravelMode: vi.fn(), handleToggleOfflineDownload: vi.fn(), handleConfirmEngineSwitchDownload: vi.fn() },
        offlineSync: { loadOfflineDownloads: vi.fn() },
        jam: { handleOpenJamModal: vi.fn(), handleEndJam: vi.fn(), handleSwitchToSpotifyClientAndStartJam: vi.fn() },
        colOpen: { handleOpenPlaylist: vi.fn(), handleOpenAlbum: vi.fn(), handleSetPlaybackSpeed: vi.fn(), handlePlayAiDj: vi.fn() },
        artOpen: { handleOpenArtist: vi.fn(), handleLoadMoreArtistTracks: vi.fn(), handleOpenShow: vi.fn() },
        search: { handleUpdateSearchHistory: vi.fn(), handleFocusHistoryPill: vi.fn() },
      },
      lyrTv: {
        trackName: "Solo", artistName: "", romanizeEnabled: false, romanizeDisplayStyle: "dual",
        tvVisualizerEnabled: false, tvVisualizerStyle: "left_bars", tvBurnInGuardEnabled: false,
        lyrics: { handleNextLyricsSource: vi.fn(), handleSelectLyricsSource: vi.fn(), handleNudgeOffset: vi.fn(), handleResetOffset: vi.fn(), handleToggleRomanize: vi.fn() },
        tv: { handleEnterTvMode: vi.fn(), handleExitTvMode: vi.fn(), handleToggleTvMode: vi.fn(), handleToggleTvVisualizer: vi.fn(), handleCycleTvVisualizerStyle: vi.fn() },
      },
      act: {
        pinnedUris: new Set<string>(), pinnedPlaylists: [] as PinnedPlaylistItem[], handleToggleMix: vi.fn(),
        pb: {
          handlePlayPause: vi.fn(), handleNext: vi.fn(), handlePrev: vi.fn(), handleSeekDelta: vi.fn(),
          handleVolumeDelta: vi.fn(), handleSeekPlayback: vi.fn(), handlePlayTrack: vi.fn(),
          handleTvControl: vi.fn(), handleSwitchToDeck: vi.fn(), switchingToDeck: false,
        },
        pbModes: { handleToggleRepeat: vi.fn(), handleToggleLike: vi.fn(), handleSetShuffle: vi.fn() },
        queue: { handlePlayQueueTrack: vi.fn(), handleReorderQueueTrack: vi.fn(), handleRemoveQueueTrack, handleClearQueue: vi.fn() },
        trackActions: {
          handleAddToQueue: vi.fn(), handleAddTrackToPlaylist: vi.fn(), handleStartRadio: vi.fn(),
          handleStartArtistRadio: vi.fn(), handleStartAlbumRadio: vi.fn(), handleRemovePlaylistTrack: vi.fn(), handleRemoveTrackFromActivePlaylist: vi.fn(),
        },
        playlist: { handleCreatePlaylist: vi.fn(), handleCreatePlaylistWithTrack: vi.fn(), handleUpdatePlaylistDetails: vi.fn(), handleDeletePlaylist: vi.fn(), handleReorderPlaylistTrack: vi.fn() },
        folderPin: { handleCreateFolder: vi.fn(), handleRenameFolder: vi.fn(), handleDeleteFolder: vi.fn(), handleTogglePin: vi.fn() },
      },
      navRt: {
        t: (k: string) => k, attachNav: vi.fn(),
        accent: { name: "spotify", rgb: "29, 185, 84", hex: "#1DB954" }, animationsSuspended: false,
        featureStatuses: [], setFeatureStatuses: vi.fn(), focusedModalBtn: null, setFocusedModalBtn: vi.fn(),
        nav: { handleSelectMode: vi.fn(), handleFocusTrack: vi.fn(), cycleMode: vi.fn() },
      },
    } as unknown as Parameters<typeof renderDeckifyModalBundle>[0];

    const tree = renderDeckifyModalBundle(bundle);
    const folderPicker = findElement(tree, (p) => typeof p.onSelectMove === "function");
    expect(folderPicker?.props.currentFolderId).toBeNull();
    await (folderPicker!.props.onSelectMove as (id: string | null) => Promise<void>)("f1");
    expect(showToast).toHaveBeenCalledWith("Missing playlistId");

    bundle.core.drill.folderPickerCollection = { id: "pl-1", uri: "spotify:playlist:pl-1", name: "PL 1", type: "playlist" } as CollectionActionItem;
    const tree2 = renderDeckifyModalBundle(bundle);
    const folderPicker2 = findElement(tree2, (p) => typeof p.onSelectMove === "function");
    await (folderPicker2!.props.onSelectMove as (id: string | null) => Promise<void>)("f1");
    expect(showToast).toHaveBeenCalledWith("folderPicker.moveFailedToast");

    expect(findElement(tree, (p) => "initialVolume" in p)?.props.initialVolume).toBe(70);

    const trackOverlay = findElement(tree, (p) => typeof p.onRemoveFromQueue === "function");
    (trackOverlay!.props.onRemoveFromQueue as (t: TrackItem) => void)({ uri: "spotify:track:missing" });
    expect(handleRemoveQueueTrack).not.toHaveBeenCalled();

    const jamOverlay = findElement(tree, (p) => "shareUri" in p && "shareLabel" in p);
    expect(jamOverlay?.props.shareUri).toBe("spotify:track:id-only");
    expect(jamOverlay?.props.shareLabel).toBe("Solo");

    const travelEl = findElement(tree, (p) => typeof p.onToggleTravel === "function");
    if (travelEl) {
      (travelEl.props.onToggleTravel as () => void)();
      expect(handleToggleTravelMode).toHaveBeenCalledWith(true, true);
    }
  });
});

describe("appCoreSniperR21 - modalDrilldowns.ts", () => {
  beforeEach(() => resetAllMocks());

  it("covers mergeQueueRowKeys empty uri/id, missing track name, empty settings pin, addTrack fallback, repeat/shuffle rollbacks", async () => {
    let statusState: StatusResponse | null = makeStatus({ repeat_state: "context", shuffle_state: true, settings: undefined });
    const setStatus = vi.fn((updater: unknown) => {
      if (typeof updater === "function") {
        (updater as (p: StatusResponse | null) => StatusResponse | null)(null);
        statusState = (updater as (p: StatusResponse | null) => StatusResponse | null)(statusState);
      } else {
        statusState = updater as StatusResponse | null;
      }
    });
    const showToast = vi.fn();
    const { result } = renderHook(() => {
      const [queueTracks, setQueueTracks] = useState<TrackItem[]>([{ _rowKey: "rk-empty" } as TrackItem]);
      const [, setActionTrack] = useState<TrackItem | null>({ id: "t1", uri: "spotify:track:t1", name: "T1" });
      const core = {
        playback: { status: statusState, setStatus, refreshStatus: vi.fn(), clock: {} },
        drill: {
          activePlaylist: null, playlistTracks: [] as TrackItem[],
          actionTrack: { id: "t1", uri: "spotify:track:t1", name: "T1" },
          setActionTrack, setShowAddToPlaylistModal: vi.fn(), setActivePlaylist: vi.fn(), setPlaylistTracks: vi.fn(),
        },
        lib: { queueTracks, setQueueTracks, mixingBusy: false, setMixingBusy: vi.fn(), setAllUserPlaylists: vi.fn(), setFolders: vi.fn() },
        refs: { likeSeqRef: useRef(0), repeatSeqRef: useRef(0), shuffleSeqRef: useRef(0), queueSeqRef: useRef(0) },
      } as unknown as Parameters<typeof useModalActionsRuntime>[0];
      const data = { toast: { showToast }, loaders: { loadFolders: vi.fn(), loadQueue: vi.fn() } } as unknown as Parameters<typeof useModalActionsRuntime>[1];
      return { actions: useModalActionsRuntime(core, data) };
    });

    mockRpc.addTrackToPlaylist.mockResolvedValueOnce({ ok: false });
    await act(async () => { await result.current.actions.trackActions.handleAddTrackToPlaylist("pl1", "My PL"); });
    expect(showToast).toHaveBeenCalledWith("Error adding: Failed");

    mockRpc.setSetting.mockResolvedValueOnce({ ok: true });
    await act(async () => { await result.current.actions.folderPin.handleTogglePin({ uri: "spotify:playlist:p1", name: "P1", type: "playlist" }); });

    mockRpc.playTracks.mockResolvedValueOnce({ ok: true });
    await act(async () => { await result.current.actions.queue.handlePlayQueueTrack({ uri: "spotify:track:unnamed" }, 0); });

    mockRpc.setRepeat.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, error: "nope" });
    await act(async () => {
      await result.current.actions.pbModes.handleToggleRepeat();
      await result.current.actions.pbModes.handleToggleRepeat();
    });
    expect(showToast).toHaveBeenCalledWith("Repeat: Track");

    mockRpc.setShuffle.mockResolvedValueOnce({ ok: false, error: "nope" });
    await act(async () => { await result.current.actions.pbModes.handleSetShuffle(false); });

    mockRpc.getQueue.mockResolvedValueOnce({ ok: true, queue: [{ uri: "spotify:track:new", name: "New" }] });
    const { result: dataRes } = renderHook(() => {
      const [likedTracks] = useState<TrackItem[]>([]);
      const [queueTracks, setQueueTracks] = useState<TrackItem[]>([{ _rowKey: "rk-no-id" } as TrackItem]);
      const core = {
        mode: "now_playing" as ViewMode, setMode: vi.fn(),
        playback: { status: makeStatus(), refreshStatus: vi.fn() },
        drill: { setActivePlaylist: vi.fn(), setPlaylistTracks: vi.fn(), setActiveAlbum: vi.fn(), setAlbumTracks: vi.fn(), setActiveArtist: vi.fn(), setArtistTopTracks: vi.fn(), setArtistAlbums: vi.fn() },
        lib: { likedTracks, setFolders: vi.fn(), setAllUserPlaylists: vi.fn(), setLikedTracks: vi.fn(), setLikedTotal: vi.fn(), setSavedAlbums: vi.fn(), setFollowedArtists: vi.fn(), setRecentlyPlayed: vi.fn(), setSavedEpisodes: vi.fn(), setSavedShows: vi.fn(), setQueueTracks, setLoadingContent: vi.fn() },
        ui: {
          isGrabbingRef: { current: false }, setSearchHistory: vi.fn(), setFocusedHistoryQuery: vi.fn(),
          toastTimer: { current: null }, setToastMsg: vi.fn(), setPillMsg: vi.fn(),
          artistAllTracksOffset: 0, loadingAllTracks: false, setArtistAllTracks: vi.fn(), setArtistAllTracksOffset: vi.fn(),
          setArtistAllTracksHasMore: vi.fn(), setLoadingAllTracks: vi.fn(), setActiveShow: vi.fn(), setShowEpisodes: vi.fn(),
          setLoadingShowEpisodes: vi.fn(), setOfflineDownloads: vi.fn(), setTravelModeEnabled: vi.fn(), setTravelModeAutoEnabled: vi.fn(),
          setJamSession: vi.fn(), pendingEngineSwitchDownloadRef: { current: null }, setPendingEngineSwitchDownload: vi.fn(),
          setJamModalOpen: vi.fn(), setJamLoading: vi.fn(), tvModeActive: false,
        },
        refs: { searchHistoryRef: { current: [] }, focusedHistoryQueryRef: { current: null }, pillTimerRef: { current: null }, seekDebounceTimerRef: { current: null }, focusedCollectionRef: { current: null }, activeArtistRef: { current: null }, contentPaneRef: { current: null }, isSpokenRef: { current: false } },
      } as unknown as Parameters<typeof useModalDataRuntime>[0];
      return { data: useModalDataRuntime(core), queueTracks };
    });
    await act(async () => { await dataRes.current.data.loaders.loadQueue(); });
    expect(dataRes.current.queueTracks[0].uri).toBe("spotify:track:new");
  });
});

describe("appCoreSniperR21 - modalChordHandlers.ts", () => {
  beforeEach(() => resetAllMocks());
  afterEach(() => vi.useRealTimers());

  it("covers trigger seek default, list jump L2/missing label/foundIdx -1, gamepad track_id, non-array nav history, empty mix pid", async () => {
    vi.useFakeTimers();
    const handleSeekPlayback = vi.fn();
    handleTriggerSeek("R2", {
      status: { duration_ms: 60000 } as StatusResponse, track: { name: "T", artist: "", album: "", duration_ms: 60000 },
      isSpokenRef: { current: false }, pendingSeekDeltaSecRef: { current: 0 }, seekBaseMsRef: { current: 0 },
      currentPositionMsRef: { current: 10000 }, seekDebounceTimerRef: { current: null },
      clock: { scrubTo: vi.fn() }, showPill: vi.fn(), handleSeekPlayback,
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(handleSeekPlayback).toHaveBeenCalledWith(20000);

    const pane = document.createElement("div");
    const virtual = document.createElement("div");
    virtual.setAttribute("data-deckify-focused", "true");
    pane.appendChild(virtual);
    const row1 = document.createElement("div");
    row1.setAttribute("data-deckify-list-item", "true");
    const row2 = document.createElement("div");
    row2.setAttribute("data-deckify-list-item", "true");
    row2.setAttribute("data-deckify-label", "Bravo");
    pane.append(row1, row2);

    handleTriggerListJump("L2", {
      modeRef: { current: "playlists" }, contentPaneRef: { current: pane }, status: makeStatus(),
      likedTotal: 0, likedTracksLen: 0, loadLikedTracks: vi.fn(), showPill: vi.fn(),
    });

    const handleToggleLike = vi.fn().mockResolvedValue(undefined);
    handleGamepadAction("X", { preventDefault: vi.fn(), stopPropagation: vi.fn() }, {
      modeRef: { current: "playlists" }, focusedHistoryQueryRef: { current: null },
      focusedTrackRef: { current: { track_id: "tid-only" } as TrackItem },
      focusedCollectionRef: { current: null }, track: null,
      cycleMode: vi.fn(), handleNudgeOffset: vi.fn(), handleRemoveHistoryQuery: vi.fn(),
      setActionTrack: vi.fn(), setActionCollection: vi.fn(), handleToggleLike,
    });
    expect(handleToggleLike).toHaveBeenCalledWith("tid-only");

    const navRef = { current: null as unknown as NavHistoryEntry[] };
    const { result: pushRes } = renderHook(() => useModalPushNavHistory({
      activeAlbumRef: { current: null as AlbumItem | null }, activeArtistRef: { current: null as ArtistItem | null },
      activePlaylistRef: { current: null as PlaylistItem | null }, activeShowRef: { current: null as ShowItem | null },
      contentPaneRef: { current: null }, modeRef: { current: "playlists" as ViewMode }, navigationHistoryRef: navRef,
    } as unknown as Parameters<typeof useModalPushNavHistory>[0]));
    act(() => pushRes.current());
    expect(navRef.current).toHaveLength(1);

    const { result: mixRes } = renderHook(() => useModalToggleMix({
      activePlaylist: { id: "", uri: "", name: "Empty" } as PlaylistItem,
      mixingBusy: false, setMixingBusy: vi.fn(), setActivePlaylist: vi.fn(), showToast: vi.fn(),
    }));
    await act(async () => { await mixRes.current(); });
    expect(mockRpc.setNativeMix).toHaveBeenCalledWith("", true, true);
  });
});

describe("appCoreSniperR21 - DeckifyOverlay.tsx", () => {
  it("covers autoHideDurationMs undefined fallback and tv-corner romanized_only lyric metrics", () => {
    const syncedLyrics: SyncedLine[] = [{ time_ms: 0, text: "こんにちは", romanized: "Konnichiwa" }];
    const { container } = render(
      <DeckifyOverlay
        track={{ name: "Song", artist: "Artist" }} isPlaying={true} autoHide={true} autoHideDurationMs={undefined}
        displayMode="tv-corner" lyricsEnabled={true} lyricsLoaded={true} positionMs={500} syncedLyrics={syncedLyrics}
        romanizeOverlayEnabled={true} romanizeDisplayStyle="romanized_only"
        featureStatuses={[{ id: "romanize", name: "Romanize", state: "active", active: true } as never]}
      />,
    );
    const lyricRow = container.querySelector('[data-testid="overlay-lyric-row"]') as HTMLElement | null;
    expect(lyricRow?.style.height).toBe("24px");
  });
});

describe("appCoreSniperR21 - DeckifyOverlayWrapper.tsx", () => {
  beforeEach(() => resetAllMocks());

  it("covers duration_ms 0 fallback, duplicate trackKey skip, and stale lyrics fetch guard", async () => {
    const firstLyrics = deferred<{ ok: boolean; synced_lyrics: string }>();
    mockRuntime.backendGetStatus.mockResolvedValueOnce(makeStatus({
      is_playing: true, duration_ms: 0,
      track: { name: "Song A", artist: "Artist A", album: "", id: "a", duration_ms: 0 },
      settings: { audio_backend: "librespot", overlay_enabled: true, overlay_lyrics_enabled: true } as EngineSettings,
    }));
    mockRuntime.backendGetLyrics.mockReturnValueOnce(firstLyrics.promise);

    render(<DeckifyOverlayWrapper />);
    await waitFor(() => expect(mockRuntime.backendGetLyrics).toHaveBeenCalledTimes(1));

    await act(async () => { emitEvent("librespot_event", { event: "playing", duration_ms: 120000 }); await Promise.resolve(); });
    expect(mockRuntime.backendGetLyrics).toHaveBeenCalledTimes(1);

    mockRuntime.backendGetLyrics.mockResolvedValueOnce({ ok: true, synced_lyrics: "[00:00.00] Track B" });
    await act(async () => {
      emitEvent("track_metadata", { name: "Song B", artist: "Artist B", id: "b", duration_ms: 180000 });
      await Promise.resolve();
    });
    await act(async () => { firstLyrics.resolve({ ok: true, synced_lyrics: "[00:00.00] Track A" }); await Promise.resolve(); });
    expect(mockRuntime.backendGetLyrics).toHaveBeenCalledTimes(2);
  });
});
