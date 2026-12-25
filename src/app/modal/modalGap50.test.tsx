import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUiLanguage } from "../../i18n";
import type { StatusResponse, TrackItem, ViewMode } from "../../contracts/types";

const apiListeners = new Map<string, Array<(...args: unknown[]) => void>>();
const mockToasterToast = vi.fn();

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    const list = apiListeners.get(event) ?? [];
    list.push(cb);
    apiListeners.set(event, list);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    const list = apiListeners.get(event) ?? [];
    apiListeners.set(event, list.filter((x) => x !== cb));
  }),
  toaster: { toast: (...args: unknown[]) => mockToasterToast(...args) },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    controlPlayback: vi.fn().mockResolvedValue({ ok: true }),
    setVolume: vi.fn().mockResolvedValue({ ok: true }),
    getDevices: vi.fn().mockResolvedValue({ ok: true, devices: [], local_device_name: "Deckify" }),
    transferPlayback: vi.fn().mockResolvedValue({ ok: true }),
    playTracks: vi.fn().mockResolvedValue({ ok: true }),
    getPlaylistTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
    getAlbumTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
    setPlaybackSpeed: vi.fn().mockResolvedValue({ ok: true }),
    playAiDj: vi.fn().mockResolvedValue({ ok: true }),
    getArtistTopTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
    getArtistAlbums: vi.fn().mockResolvedValue({ ok: true, albums: [] }),
    getArtistAllTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [], has_more: false, next_album_offset: 3 }),
    getArtistInfo: vi.fn().mockResolvedValue({ ok: true, artist: { id: "ar1", image_url: "img" } }),
    getShowEpisodes: vi.fn().mockResolvedValue({ ok: true, episodes: [] }),
    getTrackLyricsOffset: vi.fn().mockResolvedValue({ ok: true, offset_ms: 0 }),
    setTrackLyricsOffset: vi.fn().mockResolvedValue({ ok: true }),
    getLyrics: vi.fn().mockResolvedValue({ ok: true, synced_lyrics: "[00:01.00]Hi" }),
    setSetting: vi.fn().mockResolvedValue({ ok: true }),
    setTvModeActive: vi.fn().mockResolvedValue({ ok: true }),
    startSpotifyJam: vi.fn().mockResolvedValue({ ok: true, active: true }),
    endSpotifyJam: vi.fn().mockResolvedValue({ ok: true }),
    switchAudioBackend: vi.fn().mockResolvedValue({ ok: true }),
    getOfflineDownloadsList: vi.fn().mockResolvedValue({ ok: true, items: [] }),
    setTravelMode: vi.fn().mockResolvedValue({ ok: true, travel_mode_enabled: false, travel_mode_auto_enabled: true }),
    toggleOfflineDownload: vi.fn().mockResolvedValue({ ok: true }),
    toggleLike: vi.fn().mockResolvedValue({ ok: true, is_liked: true }),
    getJamStatus: vi.fn().mockResolvedValue({ ok: true, active: true }),
  },
}));

vi.mock("../../core/themeBus", () => ({
  useAccentTheme: () => ({ accent: "#1DB954", animationsSuspended: false }),
  getThemeCssVars: () => ({}),
  registerThemeDocument: () => vi.fn(),
}));

import { rpcClient } from "../../core/rpcClient";
import {
  clearSteamDialogChrome,
  computeLegendItems,
  focusAfterTravelExit,
  handleContentPaneFocusCapture,
  handleGamepadAction,
  handleModalCancelEvent,
  handleTriggerListJump,
  handleTriggerSeek,
  useModalCleanupAndLineScroll,
  useModalEngineSwitchFocusEffect,
  useModalInitialModeEffect,
  useModalPushNavHistory,
  useModalToastAndPill,
  useModalToggleMix,
  type ModalCancelCtx,
} from "./modalChordHandlers";
import {
  renderModalActionLegend,
  renderModalEngineSwitchDialog,
  renderModalPillsOverlay,
  resolveLyricsAndTvMeta,
  resolveModalBackend,
  shouldShowTravelPill,
  useModalJamHandlers,
  useModalSearchHistory,
  useModalTvEnvironmentSync,
  useModalTvHandlers,
} from "./modalOverlays";
import {
  executeToggleLikeRequest,
  resolveTvModeActive,
  shouldAutoShowOnboarding,
  useModalCoreRefs,
  useModalLyricsHandlers,
  useModalOfflineAndTravelHandlers,
  useModalOfflineSync,
  useModalOpenArtistAndShowHandlers,
  useModalOpenCollectionHandlers,
  useModalPlaybackCore,
} from "./DeckifyExpandedModal";
import { useModalDrilldownState, useModalFeatureModes, useModalUiState } from "./modalTabRenderer";

const mockedRpc = vi.mocked(rpcClient);

function emitEvent(name: string, payload: unknown) {
  for (const cb of apiListeners.get(name) ?? []) {
    cb(payload);
  }
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("modalGap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    apiListeners.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("DeckifyExpandedModal pure helpers: resolveTvModeActive, shouldAutoShowOnboarding, executeToggleLikeRequest", async () => {
    expect(resolveTvModeActive("tv", false, false, 1280)).toBe(true);
    expect(resolveTvModeActive("handheld", true, true, 1920)).toBe(false);
    expect(resolveTvModeActive("auto", false, false, 1920)).toBe(true);
    expect(resolveTvModeActive("auto", false, true, 1280)).toBe(true);
    expect(resolveTvModeActive("auto", false, false, Number.NaN)).toBe(false);

    expect(shouldAutoShowOnboarding(null)).toBe(false);
    expect(shouldAutoShowOnboarding({ authenticated: false, settings: { onboarding_completed: false } } as StatusResponse)).toBe(true);
    expect(shouldAutoShowOnboarding({ authenticated: true, settings: { onboarding_completed: false } } as StatusResponse)).toBe(false);
    expect(shouldAutoShowOnboarding({ authenticated: false, settings: { onboarding_completed: true } } as StatusResponse)).toBe(false);

    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const rollback = vi.fn();
    const likeSeqRef = { current: 1 };

    mockedRpc.toggleLike.mockResolvedValueOnce({ ok: true, is_liked: true });
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(showToast).toHaveBeenCalledWith("Added to Liked Songs");

    mockedRpc.toggleLike.mockResolvedValueOnce({ ok: false, error: "bad" });
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(rollback).toHaveBeenCalledWith("bad");

    mockedRpc.toggleLike.mockRejectedValueOnce(new Error("net"));
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(rollback).toHaveBeenCalledWith("Failed to update Liked Songs");
  });

  it("useModalPlaybackCore covers play/pause, next/prev, switchToDeck, playTrack, seek, and volume", async () => {
    vi.useFakeTimers();
    const setStatus = vi.fn();
    const refreshStatus = vi.fn();
    const showToast = vi.fn();
    const clock = { scrubTo: vi.fn(), scrubDelta: vi.fn() };
    const status = {
      is_playing: true,
      volume: 40,
      settings: { device_name: "Deckify" },
    } as unknown as StatusResponse;

    const { result } = renderHook(() =>
      useModalPlaybackCore({ status, setStatus, refreshStatus, showToast, clock: clock as never }),
    );

    mockedRpc.controlPlayback.mockResolvedValueOnce({ ok: false, error: "cp" });
    await act(async () => {
      await result.current.handlePlayPause();
    });
    expect(mockToasterToast).toHaveBeenCalled();

    act(() => {
      result.current.handleTvControl("next");
      result.current.handleTvControl("previous");
      vi.advanceTimersByTime(200);
    });
    expect(mockedRpc.controlPlayback).toHaveBeenCalled();

    mockedRpc.getDevices.mockResolvedValueOnce({ ok: true, devices: [{ id: "dev1", name: "Deckify", is_active: false, type: "Computer", volume_percent: 40 }] });
    mockedRpc.transferPlayback.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await result.current.handleSwitchToDeck();
    });
    expect(mockedRpc.transferPlayback).toHaveBeenCalledWith("dev1");

    mockedRpc.playTracks.mockResolvedValueOnce({ ok: false, error: "pb" });
    await act(async () => {
      await result.current.handlePlayTrack("spotify:track:1");
    });
    expect(showToast).toHaveBeenCalledWith("pb");

    act(() => {
      result.current.handleSeekDelta(10);
      result.current.handleSeekPlayback(5000);
      result.current.handleVolumeDelta(15);
      vi.advanceTimersByTime(250);
    });
    expect(clock.scrubDelta).toHaveBeenCalledWith(10000);
    expect(clock.scrubTo).toHaveBeenCalledWith(5000);
    expect(mockedRpc.setVolume).toHaveBeenCalledWith(55);
  });

  it("useModalOpenCollectionHandlers & useModalOpenArtistAndShowHandlers cover success and error branches", async () => {
    const pushNavHistory = vi.fn();
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const focusedCollectionRef = { current: null };
    const setMode = vi.fn();
    const setLoadingContent = vi.fn();

    const col = renderHook(() =>
      useModalOpenCollectionHandlers({
        pushNavHistory,
        showToast,
        refreshStatus,
        statusAudioBackend: "spotify_client",
        focusedCollectionRef,
        setActivePlaylist: vi.fn(),
        setPlaylistTracks: vi.fn(),
        setActiveAlbum: vi.fn(),
        setAlbumTracks: vi.fn(),
        setMode,
        setLoadingContent,
      }),
    );

    mockedRpc.getPlaylistTracks.mockResolvedValueOnce({ ok: true, tracks: [{ id: "t1", uri: "spotify:track:1", name: "T" }] });
    mockedRpc.getAlbumTracks.mockResolvedValueOnce({ ok: true, tracks: [{ id: "t2", uri: "spotify:track:2", name: "T2" }] });
    mockedRpc.setPlaybackSpeed.mockResolvedValueOnce({ ok: false, unsupported_backend: true });
    mockedRpc.playAiDj.mockResolvedValueOnce({ ok: false, requires_spotify_client: true });
    await act(async () => {
      await col.result.current.handleOpenPlaylist({ id: "pl1", name: "PL", uri: "spotify:playlist:pl1" });
      await col.result.current.handleOpenAlbum({ id: "al1", name: "AL", uri: "spotify:album:al1" } as never);
      await col.result.current.handleSetPlaybackSpeed(1.5);
      await col.result.current.handlePlayAiDj();
    });
    expect(showToast).toHaveBeenCalledWith("Playback speed requires the Official Spotify Client engine.");
    expect(showToast).toHaveBeenCalledWith("Requires Official Spotify Client");

    const activeArtistRef = { current: { id: "ar1", name: "Artist" } };
    const art = renderHook(() =>
      useModalOpenArtistAndShowHandlers({
        pushNavHistory,
        showToast,
        activeArtistRef,
        focusedCollectionRef,
        artistAllTracksOffset: 0,
        loadingAllTracks: false,
        setActiveArtist: vi.fn(),
        setArtistTopTracks: vi.fn(),
        setArtistAlbums: vi.fn(),
        setArtistAllTracks: vi.fn(),
        setArtistAllTracksOffset: vi.fn(),
        setArtistAllTracksHasMore: vi.fn(),
        setLoadingAllTracks: vi.fn(),
        setActiveShow: vi.fn(),
        setShowEpisodes: vi.fn(),
        setLoadingShowEpisodes: vi.fn(),
        setMode,
        setLoadingContent,
      }),
    );

    await act(async () => {
      await art.result.current.handleOpenArtist({ id: "ar1", name: "Artist" });
      await art.result.current.handleLoadMoreArtistTracks();
      await art.result.current.handleOpenShow({ id: "sh1", name: "Show" } as never);
    });
    expect(mockedRpc.getArtistInfo).toHaveBeenCalledWith("ar1");
    expect(mockedRpc.getShowEpisodes).toHaveBeenCalledWith("sh1", 0);
  });

  it("useModalLyricsHandlers, useModalOfflineSync, and useModalOfflineAndTravelHandlers", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const lyr = renderHook(() =>
      useModalLyricsHandlers({
        mode: "lyrics",
        tvModeActive: false,
        trackName: "Song",
        artistName: "Artist",
        durationSec: 180,
        activeTrackId: "t1",
        romanizeEnabled: false,
        lyricsOffset: 0,
        hasLyricsRef: { current: false },
        trackOffsetMsRef: { current: 100 },
        setLoadingLyrics: vi.fn(),
        setLyricsSource: vi.fn(),
        setLyricsCached: vi.fn(),
        setSyncedLyrics: vi.fn(),
        setPlainLyrics: vi.fn(),
        setPlainRomanizedLines: vi.fn(),
        setLyricsOffset: vi.fn(),
        setTrackOffsetMs: vi.fn(),
        showToast,
        refreshStatus,
      }),
    );
    await act(async () => {
      await flushPromises();
      emitEvent("lyrics_offset_changed", { track_id: "t1", offset_ms: 500 });
      lyr.result.current.handleNudgeOffset(250);
      lyr.result.current.handleResetOffset();
      await lyr.result.current.handleToggleRomanize();
      lyr.result.current.handleNextLyricsSource();
      lyr.result.current.handleSelectLyricsSource(2, "LRCLib");
    });
    expect(mockedRpc.setTrackLyricsOffset).toHaveBeenCalled();

    const sync = renderHook(() =>
      useModalOfflineSync({
        status: { travel_mode_enabled: true, travel_mode_auto_enabled: false, jam_session: null } as unknown as StatusResponse,
        setOfflineDownloads: vi.fn(),
        setTravelModeEnabled: vi.fn(),
        setTravelModeAutoEnabled: vi.fn(),
        setJamSession: vi.fn(),
        showToast,
      }),
    );
    await act(async () => {
      await flushPromises();
      emitEvent("travel_mode_changed", { travel_mode_enabled: false, travel_mode_auto_enabled: true });
      emitEvent("low_disk_space", { min_free_gb: 4 });
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("4 GB"));
    sync.unmount();

    const pendingRef = { current: { uri: "spotify:album:a1", name: "Alb", type: "album" as const } };
    const off = renderHook(() =>
      useModalOfflineAndTravelHandlers({
        audioBackend: "librespot",
        contentPaneRef: { current: null },
        pendingEngineSwitchDownloadRef: pendingRef,
        setTravelModeEnabled: vi.fn(),
        setTravelModeAutoEnabled: vi.fn(),
        setPendingEngineSwitchDownload: vi.fn(),
        loadOfflineDownloads: vi.fn().mockResolvedValue(undefined),
        refreshStatus,
        showToast,
      }),
    );
    await act(async () => {
      await off.result.current.handleToggleTravelMode(false, true);
      await off.result.current.handleToggleOfflineDownload({ uri: "spotify:album:a1", name: "Alb", type: "album", isDownloaded: false });
      await off.result.current.handleToggleOfflineDownload({ uri: "spotify:album:a1", name: "Alb", type: "album", isDownloaded: true });
      await off.result.current.handleConfirmEngineSwitchDownload();
    });
    expect(mockedRpc.switchAudioBackend).toHaveBeenCalledWith("spotify_client");
  });

  it("modalChordHandlers helpers cover trigger seek, list jump, gamepad actions, cancel, legend, and dialog chrome", () => {
    vi.useFakeTimers();
    const showPill = vi.fn();
    const handleSeekPlayback = vi.fn();
    const seekDebounceTimerRef = { current: null };
    handleTriggerSeek("R2", {
      status: { duration_ms: 180000, settings: { trigger_seek_seconds: 10 } } as unknown as StatusResponse,
      track: { name: "T", artist: "A", album: "Al", duration_ms: 180000 },
      isSpokenRef: { current: false },
      pendingSeekDeltaSecRef: { current: 0 },
      seekBaseMsRef: { current: 0 },
      currentPositionMsRef: { current: 5000 },
      seekDebounceTimerRef,
      clock: { scrubTo: vi.fn() },
      showPill,
      handleSeekPlayback,
    });
    vi.advanceTimersByTime(650);
    expect(handleSeekPlayback).toHaveBeenCalledWith(15000);

    const pane = document.createElement("div");
    const row1 = document.createElement("div");
    row1.setAttribute("data-deckify-list-item", "true");
    row1.setAttribute("data-deckify-label", "Alpha");
    row1.setAttribute("data-deckify-focused", "true");
    row1.focus = vi.fn();
    const row2 = document.createElement("div");
    row2.setAttribute("data-deckify-list-item", "true");
    row2.setAttribute("data-deckify-label", "Beta");
    row2.focus = vi.fn();
    pane.append(row1, row2);
    handleTriggerListJump("R2", {
      modeRef: { current: "playlists" },
      contentPaneRef: { current: pane },
      status: null,
      likedTotal: 0,
      likedTracksLen: 0,
      loadLikedTracks: vi.fn(),
      showPill,
    });
    expect(showPill).toHaveBeenCalled();

    const setActionTrack = vi.fn();
    const handleToggleLike = vi.fn().mockResolvedValue(undefined);
    handleGamepadAction("Y", { preventDefault: vi.fn(), stopPropagation: vi.fn() }, {
      modeRef: { current: "playlists" },
      focusedHistoryQueryRef: { current: null },
      focusedTrackRef: { current: { id: "t1", uri: "spotify:track:1", name: "T" } as TrackItem },
      focusedCollectionRef: { current: null },
      track: null,
      cycleMode: vi.fn(),
      handleNudgeOffset: vi.fn(),
      handleRemoveHistoryQuery: vi.fn(),
      setActionTrack,
      setActionCollection: vi.fn(),
      handleToggleLike,
    });
    expect(setActionTrack).toHaveBeenCalled();

    const cancelCtx: ModalCancelCtx = {
      grabCancelRef: { current: null },
      jamModalOpenRef: { current: false },
      pendingEngineSwitchDownloadRef: { current: null },
      isCrudModalOpenRef: { current: false },
      actionTrackRef: { current: null },
      actionCollectionRef: { current: null },
      tvModeActiveRef: { current: true },
      navigationHistoryRef: { current: [] },
      activeAlbumRef: { current: null },
      activeArtistRef: { current: null },
      activePlaylistRef: { current: null },
      activeShowRef: { current: null },
      modeRef: { current: "playlists" },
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
    };
    handleModalCancelEvent({ preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as Event, cancelCtx);
    expect(cancelCtx.setTvLayoutOverride).toHaveBeenCalledWith("handheld");

    expect(computeLegendItems(true, "playlists", (k) => k)).toHaveLength(2);
    expect(computeLegendItems(false, "now_playing", (k) => k)).toHaveLength(7);
    expect(computeLegendItems(false, "devices", (k) => k)).toHaveLength(4);

    const dialog = document.createElement("div");
    dialog.className = "DialogContent";
    const child = document.createElement("div");
    dialog.appendChild(child);
    clearSteamDialogChrome(child);
    expect(dialog.style.width).toBe("100%");
    expect(dialog.style.padding).toBe("0px");

    const focusRef = { current: 0 };
    handleContentPaneFocusCapture({ target: row2 } as unknown as React.FocusEvent<HTMLDivElement>, { current: pane }, focusRef);
    expect(focusRef.current).toBe(1);
    focusAfterTravelExit({ current: pane });
  });

  it("modalChordHandlers hooks & modalOverlays helpers/hooks cover remaining branches", async () => {
    const refsHook = renderHook(() =>
      useModalCoreRefs({
        currentPositionMs: 0,
        mode: "now_playing",
        searchQuery: "",
        searchHistory: [],
        focusedHistoryQuery: null,
      }),
    );
    const pushHook = renderHook(() => useModalPushNavHistory(refsHook.result.current));
    act(() => pushHook.result.current());
    expect(refsHook.result.current.navigationHistoryRef.current).toHaveLength(1);

    const setMode = vi.fn();
    renderHook(() => useModalInitialModeEffect({ track_meta: null } as unknown as StatusResponse, setMode));
    expect(setMode).toHaveBeenCalled();

    const engineRef = { current: document.createElement("div") };
    const prevRef = { current: null };
    renderHook(() => useModalEngineSwitchFocusEffect(true, engineRef, prevRef));
    renderHook(() =>
      useModalCleanupAndLineScroll({
        pillTimerRef: { current: null },
        seekDebounceTimerRef: { current: null },
        activeLineRef: { current: null },
        currentLineIndex: 0,
      }),
    );
    const toastHook = renderHook(() =>
      useModalToastAndPill({
        toastTimer: { current: null },
        pillTimerRef: { current: null },
        seekDebounceTimerRef: { current: null },
        setToastMsg: vi.fn(),
        setPillMsg: vi.fn(),
      }),
    );
    act(() => {
      toastHook.result.current.showToast("hi");
      toastHook.result.current.showPill("p");
    });
    const mixHook = renderHook(() =>
      useModalToggleMix({
        activePlaylist: { id: "pl1", name: "PL", uri: "spotify:playlist:pl1", is_mixed: false },
        mixingBusy: false,
        setMixingBusy: vi.fn(),
        setActivePlaylist: vi.fn(),
        showToast: vi.fn(),
      }),
    );
    await act(async () => {
      await mixHook.result.current();
    });

    // modalOverlays helpers
    expect(shouldShowTravelPill(true, null)).toBe(true);
    expect(shouldShowTravelPill(false, { settings: { travel_mode_show_when_online: true } } as StatusResponse)).toBe(true);
    expect(resolveModalBackend(null)).toBe("librespot");
    expect(resolveLyricsAndTvMeta({ name: "S", artist: "A", album: "Al", duration_ms: 10000 }, null).durationSec).toBe(10);

    const { container } = render(
      <div>
        {renderModalPillsOverlay({ pillMsg: "+10s", toastMsg: "Saved", showHints: true })}
        {renderModalEngineSwitchDialog({
          modalRef: { current: null },
          focusedModalBtn: "stay",
          setFocusedModalBtn: vi.fn(),
          onStay: vi.fn(),
          onConfirm: vi.fn(),
        })}
        {renderModalActionLegend({
          showHints: true,
          legendItems: [{ button: "A", label: "OK" }],
          tvModeActive: false,
          focusedModalBtn: "tv",
          setFocusedModalBtn: vi.fn(),
          onToggleTvMode: vi.fn(),
          t: (k) => k,
        })}
      </div>,
    );
    expect(container.textContent).toContain("+10s");
    expect(screen.getByTestId("engine-switch-download-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("modal-tv-toggle-btn"));

    const tvHook = renderHook(() =>
      useModalTvHandlers({
        tvModeActive: false,
        tvModeActiveRef: { current: false },
        tvVisualizerEnabled: true,
        tvVisualizerStyle: "left_bars",
        contentPaneRef: { current: null },
        focusedIndexRef: { current: 0 },
        setTvLayoutOverride: vi.fn(),
        refreshStatus: vi.fn(),
        showToast: vi.fn(),
      }),
    );
    await act(async () => {
      tvHook.result.current.handleToggleTvMode();
      await tvHook.result.current.handleToggleTvVisualizer();
      await tvHook.result.current.handleCycleTvVisualizerStyle();
    });

    renderHook(() =>
      useModalTvEnvironmentSync({
        tvLayoutOverrideSetting: "tv",
        setTvLayoutOverride: vi.fn(),
        setViewportWidth: vi.fn(),
        setDockAudioSwitched: vi.fn(),
      }),
    );
    act(() => {
      emitEvent("settings_changed", { tv_layout_override: "handheld" });
      emitEvent("dock_audio_switched", { action: "docked" });
      emitEvent("dock_audio_switched", { action: "undocked" });
    });

    const histHook = renderHook(() =>
      useModalSearchHistory({
        persistedHistory: ["q1"],
        searchHistoryRef: { current: ["q1", "q2"] },
        focusedHistoryQueryRef: { current: null },
        setSearchHistory: vi.fn(),
        setFocusedHistoryQuery: vi.fn(),
      }),
    );
    act(() => {
      histHook.result.current.handleFocusHistoryPill("q1");
      histHook.result.current.handleRemoveHistoryQuery("q1");
    });

    const jamHook = renderHook(() =>
      useModalJamHandlers({
        audioBackend: "spotify_client",
        setJamSession: vi.fn(),
        setJamModalOpen: vi.fn(),
        setJamLoading: vi.fn(),
        refreshStatus: vi.fn(),
        showToast: vi.fn(),
      }),
    );
    await act(async () => {
      await jamHook.result.current.handleOpenJamModal();
      await jamHook.result.current.handleEndJam();
      await jamHook.result.current.handleSwitchToSpotifyClientAndStartJam();
    });

    // modalTabRenderer state hooks
    const modeRef = { current: { list: [] as ViewMode[] } };
    const setModeTab = vi.fn();
    renderHook(() => useModalUiState(null));
    renderHook(() => useModalDrilldownState());
    renderHook(() => useModalFeatureModes("stats", setModeTab, modeRef));
    expect(modeRef.current.list.length).toBeGreaterThan(0);
  });
});
