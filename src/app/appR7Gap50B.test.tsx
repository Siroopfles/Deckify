import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  EngineSettings,
  PinnedPlaylistItem,
  ResilienceStatusInfo,
  TrackMeta,
} from "../contracts/types";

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
  getProfiles: vi.fn(),
  notifyActiveSteamUser: vi.fn(),
  getVoiceSearchStatus: vi.fn(),
  startVoiceSearch: vi.fn(),
  stopVoiceSearch: vi.fn(),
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
  backendGetDuckingState: vi.fn(),
  backendSetSetting: vi.fn(),
  backendStart: vi.fn(),
  backendStop: vi.fn(),
  backendTransferPlayback: vi.fn(),
  backendControlPlayback: vi.fn(),
  backendSetShuffle: vi.fn(),
  backendSetRepeat: vi.fn(),
  backendSetVolume: vi.fn(),
  backendToggleLike: vi.fn(),
  backendReplayOfflineMutations: vi.fn(),
  backendClearOfflineOutbox: vi.fn(),
  backendStartOAuth: vi.fn(),
  backendConfirmPendingClientId: vi.fn(),
  backendRejectPendingClientId: vi.fn(),
  backendQuickPlayPinned: vi.fn(),
  backendRestoreBookmark: vi.fn(),
  backendBindCurrentMusicToGame: vi.fn(),
  backendSetPlaybackSpeed: vi.fn(),
  backendSetTravelMode: vi.fn(),
  openExpandedView: vi.fn(),
  applyThemeBusSync: vi.fn(),
  activeGameListeners: new Set<(id: number | null) => void>(),
  runtimeState: {
    currentRunningAppId: null as number | null,
    qamOpen: false,
    cachedContextUri: null as string | null,
    cachedIsLiked: false,
    cachedVolume: 50,
    cachedOverlayLyricsEnabled: false,
    cachedAnimationsSuspended: false,
  },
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
    backendGetDuckingState: (...args: unknown[]) => mockRuntime.backendGetDuckingState(...args),
    backendSetSetting: (...args: unknown[]) => mockRuntime.backendSetSetting(...args),
    backendStart: (...args: unknown[]) => mockRuntime.backendStart(...args),
    backendStop: (...args: unknown[]) => mockRuntime.backendStop(...args),
    backendTransferPlayback: (...args: unknown[]) => mockRuntime.backendTransferPlayback(...args),
    backendControlPlayback: (...args: unknown[]) => mockRuntime.backendControlPlayback(...args),
    backendSetShuffle: (...args: unknown[]) => mockRuntime.backendSetShuffle(...args),
    backendSetRepeat: (...args: unknown[]) => mockRuntime.backendSetRepeat(...args),
    backendSetVolume: (...args: unknown[]) => mockRuntime.backendSetVolume(...args),
    backendToggleLike: (...args: unknown[]) => mockRuntime.backendToggleLike(...args),
    backendReplayOfflineMutations: (...args: unknown[]) => mockRuntime.backendReplayOfflineMutations(...args),
    backendClearOfflineOutbox: (...args: unknown[]) => mockRuntime.backendClearOfflineOutbox(...args),
    backendStartOAuth: (...args: unknown[]) => mockRuntime.backendStartOAuth(...args),
    backendConfirmPendingClientId: (...args: unknown[]) => mockRuntime.backendConfirmPendingClientId(...args),
    backendRejectPendingClientId: (...args: unknown[]) => mockRuntime.backendRejectPendingClientId(...args),
    backendQuickPlayPinned: (...args: unknown[]) => mockRuntime.backendQuickPlayPinned(...args),
    backendRestoreBookmark: (...args: unknown[]) => mockRuntime.backendRestoreBookmark(...args),
    backendBindCurrentMusicToGame: (...args: unknown[]) => mockRuntime.backendBindCurrentMusicToGame(...args),
    backendSetPlaybackSpeed: (...args: unknown[]) => mockRuntime.backendSetPlaybackSpeed(...args),
    backendSetTravelMode: (...args: unknown[]) => mockRuntime.backendSetTravelMode(...args),
    openExpandedView: (...args: unknown[]) => mockRuntime.openExpandedView(...args),
    applyThemeBusSync: (...args: unknown[]) => mockRuntime.applyThemeBusSync(...args),
    activeGameListeners: mockRuntime.activeGameListeners,
    runtimeState: mockRuntime.runtimeState,
  };
});

vi.mock("../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({
    featureStatuses: [{ feature_id: "eco", label: "Eco", enabled: true, running: true, quarantined: false }],
    setFeatureStatuses: vi.fn(),
  }),
}));

vi.mock("../shared/components/DeckifyImage", () => ({
  DeckifyImage: (p: { src?: string | null; fallback?: React.ReactNode }) => (
    <div data-testid="deckify-image" data-src={p.src ?? ""}>{p.fallback}</div>
  ),
}));

import {
  isSafeQrLandingUrl,
  QamAuthAndAlerts,
  QamOverlayControls,
  QamStatusBanner,
  QamTvLayoutOverride,
  useQamEventSubscriptions,
} from "./qam/QamQrLoginPanel";
import {
  QamOfflineOutboxCard,
  QamPinnedStrip,
  useQamEngineActions,
  useQamOutboxAndSettingsActions,
} from "./qam/QamPinnedQueueSection";
import {
  QamMiniPlayer,
  QamSecondaryControls,
  useQamTransportActions,
} from "./qam/QamControlsLeaf";
import { QamProgressLeaf, QuickAccessMenu, type QamState } from "./qam/QuickAccessMenu";

function makeQamStateStub(overrides: Partial<Record<string, unknown>> = {}): QamState {
  const base: Record<string, unknown> = {
    running: true,
    setRunning: vi.fn(),
    toggling: false,
    setToggling: vi.fn(),
    error: null,
    setError: vi.fn(),
    audioStreamInfo: null,
    setAudioStreamInfo: vi.fn(),
    trackMeta: { id: "t1", track_id: "t1", name: "Song", artist: "Art" } as TrackMeta,
    setTrackMeta: vi.fn(),
    isPlaying: true,
    setIsPlaying: vi.fn(),
    serverPositionMs: 0,
    setServerPositionMs: vi.fn(),
    durationMs: 180000,
    setDurationMs: vi.fn(),
    volume: 50,
    setVolume: vi.fn(),
    devices: [],
    setDevices: vi.fn(),
    activeDeviceId: null,
    setActiveDeviceId: vi.fn(),
    shuffleState: false,
    setShuffleState: vi.fn(),
    repeatState: "off",
    setRepeatState: vi.fn(),
    isLiked: false,
    setIsLiked: vi.fn(),
    authenticated: true,
    setAuthenticated: vi.fn(),
    needsReauth: false,
    setNeedsReauth: vi.fn(),
    qrUrl: null,
    setQrUrl: vi.fn(),
    pendingClientId: null,
    setPendingClientId: vi.fn(),
    pendingClientIdConfirmedRef: { current: false },
    isDucked: false,
    setIsDucked: vi.fn(),
    effectiveVolume: null,
    setEffectiveVolume: vi.fn(),
    hasGameOverride: false,
    setHasGameOverride: vi.fn(),
    activeGameAppId: null,
    setActiveGameAppId: vi.fn(),
    contextUri: null,
    setContextUri: vi.fn(),
    optimisticContextUri: null,
    setOptimisticContextUri: vi.fn(),
    controlsExpanded: false,
    setControlsExpanded: vi.fn(),
    settings: { audio_backend: "librespot", tv_mini_hud_mode: "auto" } as EngineSettings,
    setSettings: vi.fn(),
    resilienceStatus: null,
    setResilienceStatus: vi.fn(),
    ecoStatus: null,
    setEcoStatus: vi.fn(),
    playbackSpeed: 1.0,
    setPlaybackSpeed: vi.fn(),
    travelModeEnabled: false,
    setTravelModeEnabled: vi.fn(),
    outboxPendingCount: 0,
    setOutboxPendingCount: vi.fn(),
    outboxFailedCount: 0,
    setOutboxFailedCount: vi.fn(),
    outboxBusy: false,
    setOutboxBusy: vi.fn(),
    fsmState: "idle",
    setFsmState: vi.fn(),
    fsmReason: null,
    setFsmReason: vi.fn(),
    deviceScope: "local",
    setDeviceScope: vi.fn(),
    remoteDeviceName: null,
    setRemoteDeviceName: vi.fn(),
    localDeviceName: "Deckify",
    setLocalDeviceName: vi.fn(),
    switchingToDeck: false,
    setSwitchingToDeck: vi.fn(),
  };
  return Object.assign(base, overrides) as unknown as QamState;
}

describe("QamQrLoginPanel R7 gap coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.clear();
    mockRuntime.backendGetDuckingState.mockResolvedValue({ is_ducked: true, has_game_override: true, effective_volume: 25 });
    mockRuntime.backendSetSetting.mockResolvedValue({ ok: true });
  });

  it("isSafeQrLandingUrl validates allowed and rejected URLs", () => {
    expect(isSafeQrLandingUrl("https://example.com/auth")).toBe(true);
    expect(isSafeQrLandingUrl("http://127.0.0.1:8080/cb")).toBe(true);
    expect(isSafeQrLandingUrl("http://localhost:3000/cb")).toBe(true);
    expect(isSafeQrLandingUrl("")).toBe(false);
    expect(isSafeQrLandingUrl(123)).toBe(false);
    expect(isSafeQrLandingUrl("https://example.com\\evil")).toBe(false);
    expect(isSafeQrLandingUrl("https://user:pass@example.com")).toBe(false);
    expect(isSafeQrLandingUrl("http://evil.com/auth")).toBe(false);
    expect(isSafeQrLandingUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeQrLandingUrl("not-a-url")).toBe(false);
  });

  it("useQamEventSubscriptions processes playback and system events and cleans up", async () => {
    const handlers = {
      setIsDucked: vi.fn(),
      setHasGameOverride: vi.fn(),
      setEffectiveVolume: vi.fn(),
      setActiveGameAppId: vi.fn(),
      setIsPlaying: vi.fn(),
      setServerPositionMs: vi.fn(),
      setDurationMs: vi.fn(),
      setVolume: vi.fn(),
      setTrackMeta: vi.fn(),
      setIsLiked: vi.fn(),
      setResilienceStatus: vi.fn(),
      setEcoStatus: vi.fn(),
      setPlaybackSpeed: vi.fn(),
      setTravelModeEnabled: vi.fn(),
      setOutboxPendingCount: vi.fn(),
      setOutboxFailedCount: vi.fn(),
      dockToastEnabledRef: { current: true },
      resilienceToastEnabledRef: { current: true },
    };
    const { unmount } = renderHook(() => useQamEventSubscriptions(handlers));
    await waitFor(() => expect(handlers.setIsDucked).toHaveBeenCalledWith(true));

    const emit = (name: string, payload: unknown) => {
      const fn = mockEvents.get(name);
      if (fn) fn(payload);
    };
    emit("ducking_state_changed", { is_ducked: false, has_game_override: true, effective_volume: 40 });
    emit("librespot_event", { event: "playing", position_ms: 500, duration_ms: 2000, volume: 70 });
    emit("librespot_event", { event: "paused" });
    emit("track_metadata", { name: "Track", duration_ms: 3000, is_liked: true });
    emit("playback_speed_changed", { speed: 1.5 });
    emit("travel_mode_changed", { travel_mode_enabled: true });
    emit("soundtrack_prompt_switch", { app_name: "Portal" });
    emit("dock_audio_switched", { action: "docked", sink_label: "HDMI" });
    emit("dock_audio_switched", { action: "undocked", sink: "Speakers" });
    emit("dock_audio_switched", { action: "error" });
    emit("resilience_status", { held_reason: "remote_active" });
    emit("eco_status_changed", { animations_suspended: true });
    emit("session_restored", { track_name: "Song", artist: "Art" });
    emit("offline_outbox_ready", { pending_count: 2, failed_count: 1 });
    emit("offline_outbox_updated", { pending_count: 0, failed_count: 0 });

    expect(handlers.setIsPlaying).toHaveBeenCalledWith(true);
    expect(handlers.setIsPlaying).toHaveBeenCalledWith(false);
    expect(handlers.setIsLiked).toHaveBeenCalledWith(true);
    expect(handlers.setPlaybackSpeed).toHaveBeenCalledWith(1.5);
    expect(handlers.setTravelModeEnabled).toHaveBeenCalledWith(true);
    expect(mockRuntime.applyThemeBusSync).toHaveBeenCalled();
    expect(handlers.setOutboxPendingCount).toHaveBeenCalledWith(2);
    expect(handlers.setOutboxFailedCount).toHaveBeenCalledWith(1);
    expect(mockToast).toHaveBeenCalled();

    unmount();
    expect(mockEvents.size).toBe(0);
  });

  it("renders QamOverlayControls, QamTvLayoutOverride, QamStatusBanner, and QamAuthAndAlerts", () => {
    const setSettings = vi.fn();
    render(
      <QamOverlayControls
        settings={{ overlay_enabled: true, overlay_position: "top-right", overlay_autohide: false, overlay_show_progress: true, overlay_lyrics_enabled: false } as EngineSettings}
        setSettings={setSettings}
      />,
    );
    const toggles = screen.getAllByRole("switch");
    toggles.forEach((t) => fireEvent.click(t));
    const select = screen.getByRole("combobox");
    fireEvent.change(select, { target: { value: "bottom-left" } });
    expect(mockRuntime.backendSetSetting).toHaveBeenCalled();

    const onSelect = vi.fn();
    render(<QamTvLayoutOverride currentOverride="auto" onSelect={onSelect} />);
    fireEvent.click(screen.getByTestId("qam-tv-override-tv"));
    expect(onSelect).toHaveBeenCalledWith("tv");

    const onSwitchToDeck = vi.fn();
    render(
      <QamStatusBanner
        fsmState="playing"
        fsmReason={null}
        deviceScope="remote"
        remoteDeviceName="Phone"
        activeBackend="librespot"
        switchingToDeck={false}
        error="Oops"
        onRefreshStatus={vi.fn()}
        onStartEngine={vi.fn()}
        onSwitchToDeck={onSwitchToDeck}
      />,
    );
    fireEvent.click(screen.getByTestId("qam-switch-to-deck-btn"));
    expect(onSwitchToDeck).toHaveBeenCalled();
    expect(screen.getByText("Oops")).toBeTruthy();

    const onConfirm = vi.fn();
    const onReject = vi.fn();
    const onRestore = vi.fn();
    const onWake = vi.fn();
    render(
      <QamAuthAndAlerts
        authenticated={true}
        needsReauth={true}
        qrUrl="https://example.com/qr"
        onStartLogin={vi.fn()}
        pendingClientId={{ maskedClientId: "abc***123", expiresInSeconds: 60 }}
        onConfirmPendingClientId={onConfirm}
        onRejectPendingClientId={onReject}
        resilienceStatus={{ held_bookmark: { track_name: "Saved", artist: "Art" } } as unknown as ResilienceStatusInfo}
        resiliencePromptHeldEnabled={true}
        onRestoreBookmark={onRestore}
        ecoSleepVisible={true}
        onWakeAndPlay={onWake}
      />,
    );
    fireEvent.click(screen.getByTestId("qam-pending-client-id-confirm"));
    fireEvent.click(screen.getByTestId("qam-pending-client-id-reject"));
    fireEvent.click(screen.getByText("Resume Bookmark"));
    fireEvent.click(screen.getByText("Wake & Play"));
    expect(onConfirm).toHaveBeenCalled();
    expect(onReject).toHaveBeenCalled();
    expect(onRestore).toHaveBeenCalled();
    expect(onWake).toHaveBeenCalled();
  });
});

describe("QamPinnedQueueSection R7 gap coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders QamOfflineOutboxCard and QamPinnedStrip variants", () => {
    const onSync = vi.fn();
    const onClear = vi.fn();
    const { rerender, container } = render(
      <QamOfflineOutboxCard pendingCount={0} failedCount={0} busy={false} onSync={onSync} onClear={onClear} />,
    );
    expect(container.innerHTML).toBe("");

    rerender(<QamOfflineOutboxCard pendingCount={2} failedCount={1} busy={false} onSync={onSync} onClear={onClear} />);
    fireEvent.click(screen.getByTestId("qam-outbox-sync-btn"));
    fireEvent.click(screen.getByTestId("qam-outbox-clear-btn"));
    expect(onSync).toHaveBeenCalled();
    expect(onClear).toHaveBeenCalled();

    const onQuickPlayPinned = vi.fn();
    const pins: PinnedPlaylistItem[] = [
      { uri: "u1", name: "Liked", type: "liked_songs" },
      { uri: "u2", name: "Alb", type: "album" },
      { uri: "u3", name: "Pl", type: "playlist" },
    ];
    render(<QamPinnedStrip pinnedPlaylists={pins} activeContextUri="u1" onQuickPlayPinned={onQuickPlayPinned} />);
    fireEvent.click(screen.getByText("Liked"));
    fireEvent.click(screen.getByText("Alb"));
    fireEvent.click(screen.getByText("Pl"));
    expect(onQuickPlayPinned).toHaveBeenCalledTimes(3);
  });

  it("covers useQamEngineActions and useQamOutboxAndSettingsActions success and failure paths", async () => {
    const s = makeQamStateStub({ activeGameAppId: 12345, devices: [] });
    const refreshStatus = vi.fn().mockResolvedValue(undefined);
    const refreshDevices = vi.fn().mockResolvedValue(undefined);
    const refreshOutboxState = vi.fn().mockResolvedValue(undefined);
    const showActionError = vi.fn();

    mockRuntime.backendControlPlayback.mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error("e")).mockResolvedValueOnce({ ok: true });
    mockRuntime.backendStart.mockResolvedValueOnce({ ok: false, error: "start err" });
    mockRuntime.backendStop.mockResolvedValueOnce({ ok: false, error: "stop err" });
    mockRuntime.backendGetDevices.mockResolvedValueOnce({ ok: true, local_device_name: "MyDeck", devices: [{ id: "d1", name: "MyDeck", is_active: true }] });
    mockRuntime.backendTransferPlayback.mockResolvedValueOnce({ ok: false, error: "tx err" }).mockResolvedValueOnce({ ok: true });

    const { result: eng } = renderHook(() => useQamEngineActions(s, refreshStatus, refreshDevices, showActionError));
    await act(async () => { await eng.current.handleWakeAndPlay(); });
    await act(async () => { await eng.current.handleWakeAndPlay(); });
    await act(async () => { await eng.current.handleWakeAndPlay(); });
    await act(async () => { await eng.current.handleToggleEngine(true); });
    await act(async () => { await eng.current.handleToggleEngine(false); });
    await act(async () => { await eng.current.handleSwitchToDeck(); });
    await act(async () => { await eng.current.handleTransfer({ data: "d1", label: "MyDeck" }); });
    expect(s.setError).toHaveBeenCalledWith("start err");
    expect(s.setError).toHaveBeenCalledWith("stop err");
    expect(showActionError).toHaveBeenCalledWith("tx err");

    mockRuntime.backendReplayOfflineMutations.mockResolvedValueOnce({ ok: true, replayed: 3 }).mockResolvedValueOnce({ ok: false, error: "sync err" }).mockRejectedValueOnce(new Error("boom"));
    mockRuntime.backendClearOfflineOutbox.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error("boom"));
    mockRuntime.backendRestoreBookmark.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, error: "bm err" }).mockRejectedValueOnce(new Error("boom"));
    mockRuntime.backendBindCurrentMusicToGame.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error("boom"));
    mockRuntime.backendQuickPlayPinned.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, error: "qp err" }).mockRejectedValueOnce(new Error("boom"));
    mockRuntime.backendSetPlaybackSpeed.mockResolvedValueOnce({ ok: true, speed: 1.25 }).mockResolvedValueOnce({ ok: false, unsupported_backend: true }).mockRejectedValueOnce(new Error("boom"));
    mockRuntime.backendStartOAuth.mockResolvedValueOnce({ ok: true, landing_url: "https://example.com/ok" }).mockResolvedValueOnce({ ok: true, landing_url: "javascript:bad" });
    mockRuntime.backendConfirmPendingClientId.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });
    mockRuntime.backendRejectPendingClientId.mockResolvedValueOnce({ ok: true });
    mockRuntime.backendSetTravelMode.mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error("boom"));

    const { result: actHook } = renderHook(() => useQamOutboxAndSettingsActions(s, refreshStatus, refreshOutboxState));
    await act(async () => {
      await actHook.current.handleSyncOutboxNow();
      await actHook.current.handleSyncOutboxNow();
      await actHook.current.handleSyncOutboxNow();
      await actHook.current.handleClearOutbox();
      await actHook.current.handleClearOutbox();
      await actHook.current.handleRestoreBookmark();
      await actHook.current.handleRestoreBookmark();
      await actHook.current.handleRestoreBookmark();
      await actHook.current.handleQuickBind();
      await actHook.current.handleQuickBind();
      await actHook.current.handleQuickPlayPinned({ uri: "u1", name: "P", type: "playlist" });
      await actHook.current.handleQuickPlayPinned({ uri: "u1", name: "P", type: "playlist" });
      await actHook.current.handleQuickPlayPinned({ uri: "u1", name: "P", type: "playlist" });
      await actHook.current.handleCycleSpeed();
      await actHook.current.handleCycleSpeed();
      await actHook.current.handleCycleSpeed();
      await actHook.current.handleStartLogin();
      await actHook.current.handleStartLogin();
      await actHook.current.handleConfirmPendingClientId();
      await actHook.current.handleConfirmPendingClientId();
      await actHook.current.handleRejectPendingClientId();
      await actHook.current.handleTravelModeChange(true);
      await actHook.current.handleTravelModeChange(true);
      await actHook.current.handleSelectTvOverride("tv");
      await actHook.current.handleToggleTvMiniHud();
    });
    const evSpy = vi.fn();
    window.addEventListener("deckify:pocket_mode_toggle", evSpy);
    actHook.current.handleEnterPocketMode();
    expect(evSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener("deckify:pocket_mode_toggle", evSpy);
    expect(s.setQrUrl).toHaveBeenCalledWith("https://example.com/ok");
  });
});

describe("QamControlsLeaf R7 gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mockEvents.clear();
    mockRpc.getVoiceSearchStatus.mockResolvedValue({ available: true, enabled: true, state: "idle" });
    mockRpc.startVoiceSearch.mockResolvedValue({ ok: true });
    mockRpc.stopVoiceSearch.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders QamMiniPlayer with voice search listening/stop toggle and repeat track badge", async () => {
    render(
      <QamMiniPlayer
        trackMeta={{ id: "t1", name: "Track", artist: "Art", album: "Alb", artwork_url: "https://img/1.jpg", duration_ms: 120000 }}
        isPlaying={true}
        serverPositionMs={10000}
        durationMs={120000}
        isPodcast={true}
        playbackSpeed={1.25}
        shuffleState={true}
        repeatState="track"
        isLiked={true}
        onSeekCommit={vi.fn().mockResolvedValue(undefined)}
        onCycleSpeed={vi.fn()}
        onToggleShuffle={vi.fn()}
        onPrev={vi.fn()}
        onPlayPause={vi.fn()}
        onNext={vi.fn()}
        onCycleRepeat={vi.fn()}
        onToggleLike={vi.fn()}
      />,
    );
    expect(screen.getByText("Playing")).toBeTruthy();
    expect(screen.getByText("1")).toBeTruthy();
    const voiceBtn = screen.getByTestId("qam-voice-search-btn");
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(voiceBtn);
    expect(mockRpc.startVoiceSearch).toHaveBeenCalledWith("qam");

    act(() => {
      mockEvents.get("voice_search_state")?.({ state: "listening" });
    });
    fireEvent.click(voiceBtn);
    expect(mockRpc.stopVoiceSearch).toHaveBeenCalled();
  });

  it("renders QamSecondaryControls in idle and active-expanded modes with DUCKED badge", () => {
    const base = {
      hasTrack: false,
      volume: 60,
      isDucked: true,
      hasGameOverride: false,
      effectiveVolume: 20,
      onVolumeChange: vi.fn(),
      activeGameAppId: 99,
      onQuickBind: vi.fn(),
      travelModeEnabled: false,
      onTravelModeChange: vi.fn(),
      controlsExpanded: true,
      onToggleControlsExpanded: vi.fn(),
      devices: [{ id: "d1", name: "Deck", is_active: true, type: "Computer", volume_percent: 60 }],
      activeDeviceId: "d1",
      onTransfer: vi.fn(),
      currentTvOverride: "auto" as const,
      onSelectTvOverride: vi.fn(),
      settings: { audio_backend: "spotify_client" } as EngineSettings,
      setSettings: vi.fn(),
      activeBackend: "spotify_client",
      running: true,
      toggling: false,
      audioStreamInfo: { format_label: "320 kbps" },
      onToggleEngine: vi.fn(),
    };
    const { rerender } = render(<QamSecondaryControls {...base} />);
    expect(screen.getByText("Spotify Client")).toBeTruthy();
    expect(screen.getByText("Bind current music to game")).toBeTruthy();

    rerender(<QamSecondaryControls {...base} hasTrack={true} />);
    expect(screen.getByText("DUCKED")).toBeTruthy();
    expect(screen.getByText("Controls & Settings")).toBeTruthy();
  });

  it("covers useQamTransportActions optimistic rollback and coalesced volume/step calls", async () => {
    const s = makeQamStateStub({ isPlaying: true, shuffleState: false, repeatState: "off", isLiked: false });
    const refreshStatus = vi.fn().mockResolvedValue(undefined);
    const showActionError = vi.fn();

    mockRuntime.backendControlPlayback.mockResolvedValue({ ok: false, error: "pb err" });
    mockRuntime.backendSetShuffle.mockResolvedValueOnce({ ok: false, error: "sh err" });
    mockRuntime.backendSetRepeat.mockRejectedValueOnce(new Error("rp err"));
    mockRuntime.backendToggleLike.mockResolvedValueOnce({ ok: false, error: "lk err" }).mockResolvedValueOnce({ ok: true, is_liked: true });
    mockRuntime.backendSetVolume.mockResolvedValueOnce({ ok: false, error: "vol err" });

    const { result } = renderHook(() => useQamTransportActions(s, refreshStatus, showActionError));
    await act(async () => {
      await result.current.handlePlayPause();
      await result.current.handleToggleShuffle();
      await result.current.handleCycleRepeat();
      await result.current.handleToggleLike();
      await result.current.handleToggleLike();
      result.current.handleVolumeChange(75);
      result.current.trackStepAccumulatorRef.current.step(1);
    });
    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
    });
    expect(showActionError).toHaveBeenCalledWith("pb err");
    expect(showActionError).toHaveBeenCalledWith("sh err");
    expect(showActionError).toHaveBeenCalledWith("rp err");
    expect(showActionError).toHaveBeenCalledWith("lk err");
    expect(mockRuntime.runtimeState.cachedIsLiked).toBe(true);
    expect(mockRuntime.runtimeState.cachedVolume).toBe(75);
  });
});

describe("QuickAccessMenu R7 gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mockEvents.clear();
    mockRuntime.backendGetStatus.mockResolvedValue({
      ok: true,
      seq: 1,
      boot_id: "b1",
      running: true,
      authenticated: false,
      needs_reauth: true,
      is_playing: false,
      volume: 50,
      settings: { audio_backend: "librespot", tv_mini_hud_mode: "auto" },
    });
    mockRuntime.backendGetDevices.mockRejectedValue(new Error("dev fail"));
    mockRuntime.backendGetOfflineOutboxState.mockRejectedValue(new Error("outbox fail"));
    mockRuntime.backendGetAuthStatus.mockResolvedValue({ authenticated: false, needs_reauth: true });
    mockRuntime.backendGetPendingClientId.mockResolvedValue({ pending: true, masked_client_id: "xyz***", expires_in_seconds: 90 });
    mockRuntime.backendStartOAuth.mockResolvedValue({ ok: true, landing_url: "https://example.com/login" });
    mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [], active_profile_id: "" });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as Record<string, unknown>).App;
  });

  it("handles refresh error paths, Steam App.GetCurrentUser fallback, and pending client ID polling", async () => {
    (window as unknown as { App: unknown }).App = {
      GetCurrentUser: () => ({ strSteamID: "76561198012345678" }),
    };
    mockRpc.notifyActiveSteamUser.mockResolvedValueOnce({ ok: true, switched: false });

    render(<QuickAccessMenu />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Click Show Login QR Code so qrUrl is set and next poll checks pending client ID
    const loginBtn = screen.getByText("Show Login QR Code");
    await act(async () => {
      fireEvent.click(loginBtn);
      await Promise.resolve();
    });

    // Advance idle poll interval (5s) to trigger statusSync -> syncQamPendingClientId
    await act(async () => {
      vi.advanceTimersByTime(5100);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockRuntime.backendGetPendingClientId).toHaveBeenCalled();

    // Eco quick actions
    fireEvent.click(screen.getByTestId("qam-tv-mini-hud-toggle"));
    expect(mockRuntime.backendSetSetting).toHaveBeenCalledWith("tv_mini_hud_mode", "on");
    fireEvent.click(screen.getByTestId("qam-pocket-mode-btn"));
  });

  it("QamProgressLeaf scrubs position via SliderField", () => {
    const onSeekCommit = vi.fn().mockResolvedValue(undefined);
    render(
      <QamProgressLeaf
        serverPositionMs={5000}
        isPlaying={false}
        durationMs={60000}
        trackId="t1"
        isPodcast={false}
        playbackSpeed={1}
        onSeekCommit={onSeekCommit}
        onCycleSpeed={vi.fn()}
      />,
    );
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "20" } });
    expect(screen.getByText(/0:20/)).toBeTruthy();
  });
});
