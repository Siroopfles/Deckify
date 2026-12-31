import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

const mockEvents = new Map<string, (...args: unknown[]) => void>();
const mockToast = vi.fn();

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  toaster: { toast: (...args: unknown[]) => mockToast(...args) },
  callable: () => async () => ({}),
  addEventListener: (name: string, cb: (...args: unknown[]) => void) => {
    mockEvents.set(name, cb);
    return { name, cb };
  },
  removeEventListener: (name: string) => {
    mockEvents.delete(name);
  },
}));

const mockRpc = vi.hoisted(() => ({
  getProfiles: vi.fn(), switchProfile: vi.fn(), notifyActiveSteamUser: vi.fn(), startOAuth: vi.fn(),
  toggleLike: vi.fn(), controlPlayback: vi.fn(), getDevices: vi.fn(), transferPlayback: vi.fn(),
  setVolume: vi.fn(), playTrack: vi.fn(), getPlaylistTracks: vi.fn(), getAlbumTracks: vi.fn(),
  setPlaybackSpeed: vi.fn(), playAiDj: vi.fn(), getArtistTopTracks: vi.fn(), getArtistAlbums: vi.fn(),
  getArtistAllTracks: vi.fn(), getArtistInfo: vi.fn(), getShowEpisodes: vi.fn(),
  getOfflineDownloadsList: vi.fn(), setTravelMode: vi.fn(), toggleOfflineDownload: vi.fn(),
  switchAudioBackend: vi.fn(), setNativeMix: vi.fn(), setSetting: vi.fn(), setTvModeActive: vi.fn(),
  startSpotifyJam: vi.fn(), endSpotifyJam: vi.fn(), getJamStatus: vi.fn(), getFeatureStatuses: vi.fn(),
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

const mockRuntime = vi.hoisted(() => ({
  backendGetStatus: vi.fn(),
  backendGetDevices: vi.fn(),
  backendGetOfflineOutboxState: vi.fn(),
  backendGetAuthStatus: vi.fn(),
  backendGetPendingClientId: vi.fn(),
  backendSeekPlayback: vi.fn(),
  openExpandedView: vi.fn(),
  runtimeState: { currentRunningAppId: null as number | null, qamOpen: false },
}));

vi.mock("../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    backendGetStatus: (...args: unknown[]) => mockRuntime.backendGetStatus(...args),
    backendGetDevices: (...args: unknown[]) => mockRuntime.backendGetDevices(...args),
    backendGetOfflineOutboxState: (...args: unknown[]) => mockRuntime.backendGetOfflineOutboxState(...args),
    backendGetAuthStatus: (...args: unknown[]) => mockRuntime.backendGetAuthStatus(...args),
    backendGetPendingClientId: (...args: unknown[]) => mockRuntime.backendGetPendingClientId(...args),
    backendSeekPlayback: (...args: unknown[]) => mockRuntime.backendSeekPlayback(...args),
    openExpandedView: (...args: unknown[]) => mockRuntime.openExpandedView(...args),
    runtimeState: mockRuntime.runtimeState,
  };
});

vi.mock("../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({
    featureStatuses: [
      { feature_id: "soundtrack", label: "Soundtracks", enabled: true, running: true, quarantined: true },
      { feature_id: "stats", label: "Stats", enabled: false, running: false, quarantined: false },
    ],
    setFeatureStatuses: vi.fn(),
  }),
}));

vi.mock("../shared/components/DeckifyImage", () => ({
  DeckifyImage: () => <div data-testid="deckify-image" />,
}));

vi.mock("./tv/TvSplitView", () => ({
  TvSplitView: () => <div data-testid="mock-tv-split" />,
}));

vi.mock("../shared/components/JamQrModal", () => ({
  JamQrModal: (props: { open?: boolean; onClose?: () => void }) => (
    <div data-testid="mock-jam-qr">
      <button onClick={props.onClose}>CloseJam</button>
    </div>
  ),
}));

vi.mock("../shared/components/CollectionActionModal", () => ({
  CollectionActionModal: (props: {
    onPlay: (c: unknown) => void;
    onTogglePin: (c: unknown) => void;
    onToggleOfflineDownload: (c: unknown) => void;
    onMoveToFolder: (c: unknown) => void;
    onEditPlaylist: (c: unknown) => void;
    onDeletePlaylist: (c: unknown) => void;
    onClose: () => void;
    collection: unknown;
  }) => (
    <div data-testid="mock-col-modal">
      <button onClick={() => props.onPlay(props.collection)}>PlayCol</button>
      <button onClick={() => props.onTogglePin(props.collection)}>PinCol</button>
      <button onClick={() => props.onToggleOfflineDownload(props.collection)}>DlCol</button>
      <button onClick={() => props.onMoveToFolder(props.collection)}>MoveCol</button>
      <button onClick={() => props.onEditPlaylist(props.collection)}>EditCol</button>
      <button onClick={() => props.onDeletePlaylist(props.collection)}>DelCol</button>
      <button onClick={props.onClose}>CloseCol</button>
    </div>
  ),
}));

import { QuickAccessMenu, QamProgressLeaf } from "./qam/QuickAccessMenu";
import {
  resolveTvModeActive,
  executeToggleLikeRequest,
  shouldAutoShowOnboarding,
  useModalPlaybackCore,
  useModalOpenCollectionHandlers,
  useModalOpenArtistAndShowHandlers,
  useModalOfflineSync,
  useModalOfflineAndTravelHandlers,
} from "./modal/DeckifyExpandedModal";
import {
  handleTriggerSeek,
  handleTriggerListJump,
  handleGamepadAction,
  handleModalCancelEvent,
  computeLegendItems,
  clearSteamDialogChrome,
  handleContentPaneFocusCapture,
  useModalToggleMix,
  useModalToastAndPill,
} from "./modal/modalChordHandlers";
import {
  shouldShowTravelPill,
  renderTvSplitSection,
  renderJamQrOverlay,
  renderCollectionActionOverlay,
  renderModalPillsOverlay,
  renderModalEngineSwitchDialog,
  renderModalActionLegend,
  resolveModalBackend,
  resolveLyricsAndTvMeta,
  useModalJamHandlers,
  useModalSearchHistory,
  useModalTvHandlers,
} from "./modal/modalOverlays";
import { useModalFeatureModes } from "./modal/modalTabRenderer";
import type { PlaylistItem, StatusResponse, ViewMode } from "../contracts/types";
import React from "react";

const tStub = (k: string) => k;

describe("QuickAccessMenu R4 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.clear();
    mockRuntime.backendGetStatus.mockResolvedValue({
      ok: true, seq: 1, boot_id: "b1", running: true, authenticated: true, needs_reauth: false,
      settings: { audio_backend: "librespot" },
    });
    mockRuntime.backendGetDevices.mockResolvedValue({
      ok: true, local_device_name: "Deckify",
      devices: [{ id: "d1", name: "Deck", is_active: true, type: "Computer", volume_percent: 50 }],
    });
    mockRuntime.backendGetOfflineOutboxState.mockResolvedValue({ pending_count: 0, failed_count: 0 });
    mockRuntime.backendGetAuthStatus.mockResolvedValue({ authenticated: true, needs_reauth: false });
    mockRuntime.backendGetPendingClientId.mockResolvedValue({ pending: false });
    mockRpc.getProfiles.mockResolvedValue({
      ok: true, active_profile_id: "p1",
      profiles: [{ profile_id: "p1", display_name: "Alice" }, { profile_id: "p2", nickname: "Bob" }],
    });
    mockRpc.switchProfile.mockResolvedValue({ ok: true });
    mockRpc.startOAuth.mockResolvedValue({ ok: true });
    mockRpc.notifyActiveSteamUser.mockResolvedValue({ switched: false });
  });

  it("renders QamProgressLeaf for dj_interlude, zero duration, and podcast track", () => {
    const onSeekCommit = vi.fn().mockResolvedValue(undefined);
    const onCycleSpeed = vi.fn();
    const { rerender, container } = render(
      <QamProgressLeaf
        serverPositionMs={5000}
        isPlaying
        durationMs={0}
        trackId="dj1"
        mediaType="dj_interlude"
        isPodcast={false}
        playbackSpeed={1}
        onSeekCommit={onSeekCommit}
        onCycleSpeed={onCycleSpeed}
      />,
    );
    expect(screen.getByText("DJ X")).toBeTruthy();

    rerender(
      <QamProgressLeaf
        serverPositionMs={0}
        isPlaying={false}
        durationMs={0}
        trackId="t0"
        isPodcast={false}
        playbackSpeed={1}
        onSeekCommit={onSeekCommit}
        onCycleSpeed={onCycleSpeed}
      />,
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <QamProgressLeaf
        serverPositionMs={10000}
        isPlaying
        durationMs={120000}
        trackId="ep1"
        isPodcast
        playbackSpeed={1.5}
        onSeekCommit={onSeekCommit}
        onCycleSpeed={onCycleSpeed}
      />,
    );
    const slider = container.querySelector("input[type='range']") as HTMLInputElement | null;
    if (slider) fireEvent.change(slider, { target: { value: "20" } });
    expect(screen.getByText(/1\.5/)).toBeTruthy();
  });

  it("renders QuickAccessMenu with quarantine banner, profile dropdown, idle card, and eco actions", async () => {
    render(<QuickAccessMenu />);
    await waitFor(() => expect(screen.getByTestId("qam-quarantine-banner")).toBeTruthy());
    fireEvent.click(screen.getByTestId("qam-quarantine-action-btn"));
    expect(mockRuntime.openExpandedView).toHaveBeenCalled();

    expect(screen.getByText("Playback Idle")).toBeTruthy();
    expect(screen.getByTestId("qam-eco44-quick-actions")).toBeTruthy();

    await waitFor(() => expect(screen.getByTestId("qam-profile-dropdown")).toBeTruthy());
    const sel = screen.getByTestId("qam-profile-dropdown").querySelector("select");
    if (sel) {
      fireEvent.change(sel, { target: { value: "p2" } });
      await waitFor(() => expect(mockRpc.switchProfile).toHaveBeenCalledWith("p2"));
      fireEvent.change(sel, { target: { value: "__add_account__" } });
      await waitFor(() => expect(mockRpc.startOAuth).toHaveBeenCalledWith("qr", "add_account"));
      fireEvent.click(screen.getByTestId("oauth-qr-close-btn"));
    }

    // profiles_changed event
    act(() => {
      mockEvents.get("profiles_changed")?.({
        profiles: [{ profile_id: "p1", display_name: "Only One" }],
        active_profile_id: "p1",
      });
    });
    await waitFor(() => expect(screen.getByTestId("qam-add-account-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("qam-add-account-btn"));
    await waitFor(() => expect(mockRpc.startOAuth).toHaveBeenCalledTimes(2));
  });
});

describe("DeckifyExpandedModal helpers and hooks R4 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.clear();
    mockRpc.setTvModeActive.mockResolvedValue({ ok: true });
    mockRpc.setSetting.mockResolvedValue({ ok: true });
  });

  it("covers resolveTvModeActive, shouldAutoShowOnboarding, and executeToggleLikeRequest", async () => {
    expect(resolveTvModeActive("tv", false, false, 800)).toBe(true);
    expect(resolveTvModeActive("handheld", true, true, 2560)).toBe(false);
    expect(resolveTvModeActive("auto", false, false, 1920)).toBe(true);
    expect(resolveTvModeActive("auto", false, true, Number.NaN)).toBe(true);
    expect(resolveTvModeActive("auto", false, false, 1280)).toBe(false);

    expect(shouldAutoShowOnboarding(null)).toBe(false);
    expect(shouldAutoShowOnboarding({ ok: true, authenticated: true } as unknown as StatusResponse)).toBe(false);
    expect(shouldAutoShowOnboarding({ ok: true, authenticated: false, settings: { onboarding_completed: false } } as unknown as StatusResponse)).toBe(true);

    const likeSeqRef = { current: 1 };
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const rollback = vi.fn();
    mockRpc.toggleLike.mockResolvedValueOnce({ ok: true, is_liked: true });
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(showToast).toHaveBeenCalledWith("Added to Liked Songs");

    mockRpc.toggleLike.mockResolvedValueOnce({ ok: false, error: "bad" });
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(rollback).toHaveBeenCalledWith("bad");

    mockRpc.toggleLike.mockRejectedValueOnce(new Error("net"));
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(rollback).toHaveBeenCalledTimes(2);
  });

  it("covers useModalPlaybackCore actions", async () => {
    const setStatus = vi.fn();
    const refreshStatus = vi.fn();
    const showToast = vi.fn();
    const clock = { scrubDelta: vi.fn(), scrubTo: vi.fn() };
    const { result } = renderHook(() =>
      useModalPlaybackCore({
        status: { ok: true, is_playing: false, volume: 50, settings: { device_name: "Deckify" } } as unknown as StatusResponse,
        setStatus,
        refreshStatus,
        showToast,
        clock: clock as unknown as Parameters<typeof useModalPlaybackCore>[0]["clock"],
      }),
    );

    mockRpc.controlPlayback.mockResolvedValueOnce({ ok: true });
    await act(async () => { await result.current.handlePlayPause(); });
    expect(mockRpc.controlPlayback).toHaveBeenCalledWith("play", "");

    mockRpc.getDevices.mockResolvedValueOnce({ ok: true, devices: [{ id: "deck-1", name: "Deckify", type: "Computer" }] });
    mockRpc.transferPlayback.mockResolvedValueOnce({ ok: true });
    await act(async () => { await result.current.handleSwitchToDeck(); });
    expect(mockRpc.transferPlayback).toHaveBeenCalledWith("deck-1");

    act(() => {
      result.current.handleTvControl("play_pause");
      result.current.handleTvControl("next");
      result.current.handleTvControl("previous");
      result.current.handleSeekDelta(10);
      result.current.handleSeekDelta(Number.NaN);
      result.current.handleSeekPlayback(5000);
      result.current.handleSeekPlayback(-100);
      result.current.handleVolumeDelta(15);
      result.current.handleVolumeDelta(Number.NaN);
    });
    expect(clock.scrubDelta).toHaveBeenCalledWith(10000);
    expect(clock.scrubTo).toHaveBeenCalledWith(5000);
    expect(showToast).toHaveBeenCalledWith("Volume: 65%");
  });

  it("covers useModalOpenCollectionHandlers and useModalOpenArtistAndShowHandlers", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const { result: col } = renderHook(() =>
      useModalOpenCollectionHandlers({
        pushNavHistory: vi.fn(),
        showToast,
        refreshStatus,
        statusAudioBackend: "spotify_client",
        focusedCollectionRef: { current: null },
        setActivePlaylist: vi.fn(),
        setPlaylistTracks: vi.fn(),
        setActiveAlbum: vi.fn(),
        setAlbumTracks: vi.fn(),
        setMode: vi.fn(),
        setLoadingContent: vi.fn(),
      }),
    );

    mockRpc.getPlaylistTracks.mockResolvedValueOnce({ ok: true, tracks: [{ id: "t1", uri: "spotify:track:t1", name: "T1" }] });
    await act(async () => { await col.current.handleOpenPlaylist({ id: "pl1", name: "PL1", uri: "spotify:playlist:pl1" }); });
    mockRpc.getAlbumTracks.mockResolvedValueOnce({ ok: true, tracks: [] });
    await act(async () => { await col.current.handleOpenAlbum({ id: "al1", name: "AL1", artist: "A", uri: "spotify:album:al1" }); });
    mockRpc.setPlaybackSpeed.mockResolvedValueOnce({ ok: false, unsupported_backend: true });
    await act(async () => { await col.current.handleSetPlaybackSpeed(1.5); });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Official Spotify Client"));
    mockRpc.playAiDj.mockResolvedValueOnce({ ok: true });
    await act(async () => { await col.current.handlePlayAiDj(); });
    expect(showToast).toHaveBeenCalledWith("Starting AI DJ");

    const { result: art } = renderHook(() =>
      useModalOpenArtistAndShowHandlers({
        pushNavHistory: vi.fn(),
        showToast,
        activeArtistRef: { current: { id: "ar1", name: "Artist 1" } },
        focusedCollectionRef: { current: null },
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
        setMode: vi.fn(),
        setLoadingContent: vi.fn(),
      }),
    );
    mockRpc.getArtistTopTracks.mockResolvedValueOnce({ ok: false });
    mockRpc.getArtistAlbums.mockResolvedValueOnce({ ok: false });
    mockRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: false });
    mockRpc.getArtistInfo.mockResolvedValueOnce({ ok: true, artist: { image_url: "https://img/x.png" } });
    await act(async () => { await art.current.handleOpenArtist({ id: "ar1", name: "Artist 1" }); });
    mockRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: true, tracks: [], next_album_offset: 3, has_more: false });
    await act(async () => { await art.current.handleLoadMoreArtistTracks(); });
    mockRpc.getShowEpisodes.mockResolvedValueOnce({ ok: false, error: "no eps" });
    await act(async () => { await art.current.handleOpenShow({ id: "sh1", name: "Show", uri: "spotify:show:sh1" }); });
    expect(showToast).toHaveBeenCalledWith("no eps");
  });

  it("covers offline sync and travel/download handlers", async () => {
    const showToast = vi.fn();
    mockRpc.getOfflineDownloadsList.mockResolvedValueOnce({
      ok: true,
      items: [{ uri: "spotify:playlist:1", id: "1", name: "DL", type: "playlist", offline_state: "downloaded", offline_progress: 100 }],
    });
    renderHook(() =>
      useModalOfflineSync({
        status: { ok: true, travel_mode_enabled: false, jam_session: { active: false } } as unknown as StatusResponse,
        setOfflineDownloads: vi.fn(),
        setTravelModeEnabled: vi.fn(),
        setTravelModeAutoEnabled: vi.fn(),
        setJamSession: vi.fn(),
        showToast,
      }),
    );
    act(() => {
      mockEvents.get("travel_mode_changed")?.({ travel_mode_enabled: true, travel_mode_auto_enabled: false });
      mockEvents.get("low_disk_space")?.({ min_free_gb: 2 });
    });
    expect(showToast).toHaveBeenCalled();

    const pendingRef = { current: { uri: "spotify:playlist:2", name: "P2", type: "playlist" as const } };
    const setPending = vi.fn();
    const { result } = renderHook(() =>
      useModalOfflineAndTravelHandlers({
        audioBackend: "librespot",
        contentPaneRef: { current: null },
        pendingEngineSwitchDownloadRef: pendingRef,
        setTravelModeEnabled: vi.fn(),
        setTravelModeAutoEnabled: vi.fn(),
        setPendingEngineSwitchDownload: setPending,
        loadOfflineDownloads: vi.fn().mockResolvedValue(undefined),
        refreshStatus: vi.fn(),
        showToast,
      }),
    );
    await act(async () => {
      await result.current.handleToggleOfflineDownload({ uri: "spotify:playlist:2", name: "P2", type: "playlist", isDownloaded: false });
    });
    expect(setPending).toHaveBeenCalled();

    mockRpc.switchAudioBackend.mockResolvedValueOnce({ ok: true });
    mockRpc.toggleOfflineDownload.mockResolvedValueOnce({ ok: true });
    await act(async () => { await result.current.handleConfirmEngineSwitchDownload(); });
    expect(mockRpc.switchAudioBackend).toHaveBeenCalledWith("spotify_client");
    expect(showToast).toHaveBeenCalledWith("Downloading P2 for offline");
  });
});

describe("modalChordHandlers & modalOverlays & modalTabRenderer R4 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.clear();
    mockRpc.setTvModeActive.mockResolvedValue({ ok: true });
    mockRpc.setSetting.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles trigger seek, trigger list jump, gamepad actions, cancel events, and legends", () => {
    vi.useFakeTimers();
    const showPill = vi.fn();
    const handleSeekPlayback = vi.fn();
    handleTriggerSeek("R2", {
      status: { ok: true, duration_ms: 100000, settings: { trigger_seek_seconds: 10 } } as unknown as StatusResponse,
      track: { name: "T", artist: "A", album: "Al", duration_ms: 100000 },
      isSpokenRef: { current: false },
      pendingSeekDeltaSecRef: { current: 0 },
      seekBaseMsRef: { current: 0 },
      currentPositionMsRef: { current: 20000 },
      seekDebounceTimerRef: { current: null },
      clock: { scrubTo: vi.fn() },
      showPill,
      handleSeekPlayback,
    });
    expect(showPill).toHaveBeenCalledWith("+10s");
    vi.advanceTimersByTime(650);
    expect(handleSeekPlayback).toHaveBeenCalledWith(30000);

    const pane = document.createElement("div");
    const row = document.createElement("div");
    row.setAttribute("data-deckify-list-item", "true");
    row.setAttribute("data-deckify-label", "Alpha");
    row.tabIndex = 0;
    pane.appendChild(row);
    document.body.appendChild(pane);
    row.focus();
    handleTriggerListJump("R2", {
      modeRef: { current: "playlists" },
      contentPaneRef: { current: pane },
      status: null,
      likedTotal: 0,
      likedTracksLen: 0,
      loadLikedTracks: vi.fn().mockResolvedValue(undefined),
      showPill,
    });
    handleContentPaneFocusCapture(
      { target: row } as unknown as React.FocusEvent<HTMLDivElement>,
      { current: pane },
      { current: 0 },
    );
    clearSteamDialogChrome(pane);
    pane.remove();

    const cycleMode = vi.fn();
    const handleNudgeOffset = vi.fn();
    const handleRemoveHistoryQuery = vi.fn();
    const setActionTrack = vi.fn();
    const setActionCollection = vi.fn();
    const handleToggleLike = vi.fn().mockResolvedValue(undefined);
    const baseAction = {
      modeRef: { current: "lyrics" as ViewMode },
      focusedHistoryQueryRef: { current: null as string | null },
      focusedTrackRef: { current: null },
      focusedCollectionRef: { current: { uri: "spotify:playlist:1", name: "P", type: "playlist" as const } },
      track: { id: "t1", name: "T1", artist: "A", album: "Al", duration_ms: 1000 },
      cycleMode,
      handleNudgeOffset,
      handleRemoveHistoryQuery,
      setActionTrack,
      setActionCollection,
      handleToggleLike,
    };
    handleGamepadAction("L1", undefined, baseAction);
    handleGamepadAction("R1", undefined, baseAction);
    handleGamepadAction("X", { preventDefault: vi.fn(), stopPropagation: vi.fn() }, baseAction);
    expect(handleNudgeOffset).toHaveBeenCalledWith(-500);

    handleGamepadAction("X", { preventDefault: vi.fn(), stopPropagation: vi.fn() }, {
      ...baseAction,
      modeRef: { current: "search" },
      focusedHistoryQueryRef: { current: "lofi" },
    });
    expect(handleRemoveHistoryQuery).toHaveBeenCalledWith("lofi");

    handleGamepadAction("Y", undefined, { ...baseAction, modeRef: { current: "playlists" } });
    expect(setActionCollection).toHaveBeenCalled();

    const ev = { preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as unknown as Event;
    handleModalCancelEvent(ev, {
      grabCancelRef: { current: () => false },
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
      modeRef: { current: "now_playing" },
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
    });
    expect(ev.preventDefault).toHaveBeenCalled();

    expect(computeLegendItems(true, "now_playing", tStub)).toHaveLength(2);
    expect(computeLegendItems(false, "now_playing", tStub).length).toBeGreaterThan(2);
    expect(computeLegendItems(false, "devices", tStub)).toHaveLength(4);
    expect(computeLegendItems(false, "playlists", tStub)).toHaveLength(8);
  });

  it("renders modalOverlays helpers and exercises jam/history/tv/mix/toast hooks", async () => {
    expect(shouldShowTravelPill(true, null)).toBe(true);
    expect(shouldShowTravelPill(false, { ok: true, travel_mode_show_when_online: true } as unknown as StatusResponse)).toBe(true);
    expect(resolveModalBackend({ ok: true, audio_backend: "spotify_client" } as unknown as StatusResponse)).toBe("spotify_client");
    expect(resolveLyricsAndTvMeta({ name: "S", artist: "A", album: "Al", duration_ms: 60000 }, null).durationSec).toBe(60);

    const onStay = vi.fn();
    const onConfirm = vi.fn();
    const onToggleTv = vi.fn();
    const setFocused = vi.fn();
    render(
      <div>
        {renderTvSplitSection({
          blocked: false,
          t: tStub,
          status: null,
          currentPositionMs: 0,
          trackOffsetMs: 0,
          queueTracks: [],
          syncedLyrics: [],
          plainLyrics: null,
          loadingLyrics: false,
          currentLineIndex: -1,
          romanizeEnabled: false,
          romanizeDisplayStyle: "dual",
          visualizerEnabled: true,
          visualizerStyle: "left_bars",
          burnInGuardEnabled: false,
          onControl: vi.fn(),
          onToggleLike: vi.fn(),
          onSeek: vi.fn(),
          onSeekDelta: vi.fn(),
          onPlayQueueItem: vi.fn(),
          onToggleRomanize: vi.fn(),
          onToggleVisualizer: vi.fn(),
          onCycleVisualizerStyle: vi.fn(),
          onOpenJamModal: vi.fn(),
          onExitTvMode: vi.fn(),
        })}
        {renderJamQrOverlay({ open: true, audioBackend: "librespot", loading: false, jamSession: null, onClose: vi.fn(), onEndJam: vi.fn(), onLeaveJam: vi.fn(), onSwitchAndStartJam: vi.fn(), onRetryJam: vi.fn() })}
        {renderCollectionActionOverlay({
          actionCollection: { uri: "spotify:playlist:p1", name: "P1", type: "playlist" },
          pinnedUris: new Set(),
          pinnedCount: 0,
          offlineDownloads: {},
          allUserPlaylists: [{ id: "p1", name: "P1", uri: "spotify:playlist:p1" }],
          setActionCollection: vi.fn(),
          setFolderPickerCollection: vi.fn(),
          setMode: vi.fn(),
          setPendingEditPlaylist: vi.fn(),
          setPendingDeletePlaylist: vi.fn(),
          onPlayTrack: vi.fn(),
          onTogglePin: vi.fn(),
          onToggleOfflineDownload: vi.fn(),
        })}
        {renderModalPillsOverlay({ pillMsg: "+10s", toastMsg: "Saved", showHints: true })}
        {renderModalEngineSwitchDialog({ modalRef: { current: null }, focusedModalBtn: "stay", setFocusedModalBtn: setFocused, onStay, onConfirm })}
        {renderModalActionLegend({ showHints: true, legendItems: [], tvModeActive: false, focusedModalBtn: null, setFocusedModalBtn: setFocused, onToggleTvMode: onToggleTv, t: tStub })}
      </div>,
    );
    fireEvent.click(screen.getByTestId("engine-switch-stay-btn"));
    fireEvent.click(screen.getByTestId("engine-switch-download-btn"));
    fireEvent.click(screen.getByTestId("modal-tv-toggle-btn"));
    expect(onStay).toHaveBeenCalled();
    expect(onConfirm).toHaveBeenCalled();
    expect(onToggleTv).toHaveBeenCalled();
    fireEvent.click(screen.getByText("PlayCol"));
    fireEvent.click(screen.getByText("MoveCol"));
    fireEvent.click(screen.getByText("EditCol"));
    fireEvent.click(screen.getByText("DelCol"));

    const showToast = vi.fn();
    mockRpc.startSpotifyJam.mockResolvedValueOnce({ ok: true, active: true });
    mockRpc.endSpotifyJam.mockResolvedValueOnce({ ok: true });
    const { result: jam } = renderHook(() =>
      useModalJamHandlers({
        audioBackend: "spotify_client",
        setJamSession: vi.fn(),
        setJamModalOpen: vi.fn(),
        setJamLoading: vi.fn(),
        refreshStatus: vi.fn(),
        showToast,
      }),
    );
    await act(async () => { await jam.current.handleOpenJamModal(); });
    await act(async () => { await jam.current.handleEndJam(); });
    expect(showToast).toHaveBeenCalledWith("Ended Spotify Jam");

    const { result: hist } = renderHook(() =>
      useModalSearchHistory({
        persistedHistory: ["rock"],
        searchHistoryRef: { current: ["rock", "jazz"] },
        focusedHistoryQueryRef: { current: "rock" },
        setSearchHistory: vi.fn(),
        setFocusedHistoryQuery: vi.fn(),
      }),
    );
    act(() => {
      hist.current.handleFocusHistoryPill("rock");
      hist.current.handleRemoveHistoryQuery("rock");
    });

    const { result: tv } = renderHook(() =>
      useModalTvHandlers({
        tvModeActive: false,
        tvModeActiveRef: { current: false },
        tvVisualizerEnabled: true,
        tvVisualizerStyle: "left_bars",
        contentPaneRef: { current: null },
        focusedIndexRef: { current: 0 },
        setTvLayoutOverride: vi.fn(),
        refreshStatus: vi.fn(),
        showToast,
      }),
    );
    await act(async () => {
      tv.current.handleToggleTvMode();
      await tv.current.handleToggleTvVisualizer();
      await tv.current.handleCycleTvVisualizerStyle();
    });

    const setActivePlaylist = vi.fn();
    mockRpc.setNativeMix.mockResolvedValueOnce({ ok: true });
    const { result: mix } = renderHook(() =>
      useModalToggleMix({
        activePlaylist: { id: "pl1", name: "Mix", uri: "spotify:playlist:pl1", is_mixed: false } as PlaylistItem,
        mixingBusy: false,
        setMixingBusy: vi.fn(),
        setActivePlaylist,
        showToast,
      }),
    );
    await act(async () => { await mix.current(); });
    expect(showToast).toHaveBeenCalledWith("Native Mix activated!");

    const { result: tp } = renderHook(() =>
      useModalToastAndPill({
        toastTimer: { current: null },
        pillTimerRef: { current: null },
        seekDebounceTimerRef: { current: null },
        setToastMsg: vi.fn(),
        setPillMsg: vi.fn(),
      }),
    );
    act(() => { tp.current.showToast("Hi"); tp.current.showPill("+5s"); });

    const setMode = vi.fn();
    renderHook(() => useModalFeatureModes("stats", setMode, { current: { list: [] } }));
    expect(setMode).toHaveBeenCalledWith("now_playing");
  });
});
