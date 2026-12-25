import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUiLanguage } from "../../i18n";
import type { EngineSettings, TrackMeta } from "../../contracts/types";

const apiListeners = new Map<string, Array<(...args: unknown[]) => void>>();
const mockToasterToast = vi.fn();
const mockGetVoiceSearchStatus = vi.fn().mockResolvedValue({ available: true, enabled: true, state: "idle" });
const mockStartVoiceSearch = vi.fn().mockResolvedValue({ ok: true });
const mockStopVoiceSearch = vi.fn().mockResolvedValue({ ok: true });
const mockGetProfiles = vi.fn().mockResolvedValue({ ok: true, profiles: [], active_profile_id: "" });
const mockSwitchProfile = vi.fn().mockResolvedValue({ ok: true });
const mockStartOAuth = vi.fn().mockResolvedValue({ ok: true });
const mockNotifyActiveSteamUser = vi.fn().mockResolvedValue({ switched: false });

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
    getVoiceSearchStatus: () => mockGetVoiceSearchStatus(),
    startVoiceSearch: (s: string) => mockStartVoiceSearch(s),
    stopVoiceSearch: () => mockStopVoiceSearch(),
    getProfiles: () => mockGetProfiles(),
    switchProfile: (id: string) => mockSwitchProfile(id),
    startOAuth: (m: string, r?: string) => mockStartOAuth(m, r),
    notifyActiveSteamUser: (id: string) => mockNotifyActiveSteamUser(id),
  },
}));

const mockBackend = vi.hoisted(() => ({
  getStatus: vi.fn().mockResolvedValue(null),
  getAuthStatus: vi.fn().mockResolvedValue({ authenticated: true, needs_reauth: false }),
  getPendingClientId: vi.fn().mockResolvedValue({ pending: false }),
  getDevices: vi.fn().mockResolvedValue({ ok: true, devices: [] }),
  getDuckingState: vi.fn().mockResolvedValue({ is_ducked: false, has_game_override: false, effective_volume: 50 }),
  getOfflineOutboxState: vi.fn().mockResolvedValue({ pending_count: 0, failed_count: 0 }),
  controlPlayback: vi.fn().mockResolvedValue({ ok: true }),
  start: vi.fn().mockResolvedValue({ ok: true }),
  stop: vi.fn().mockResolvedValue({ ok: true }),
  transferPlayback: vi.fn().mockResolvedValue({ ok: true }),
  replayOfflineMutations: vi.fn().mockResolvedValue({ ok: true, replayed: 2 }),
  clearOfflineOutbox: vi.fn().mockResolvedValue({ ok: true }),
  startOAuth: vi.fn().mockResolvedValue({ ok: true, landing_url: "https://example.com/login" }),
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  seekPlayback: vi.fn().mockResolvedValue({ ok: true }),
  openExpandedView: vi.fn(),
}));

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return {
    ...actual,
    backendGetStatus: () => mockBackend.getStatus(),
    backendGetAuthStatus: () => mockBackend.getAuthStatus(),
    backendGetPendingClientId: () => mockBackend.getPendingClientId(),
    backendGetDevices: () => mockBackend.getDevices(),
    backendGetDuckingState: () => mockBackend.getDuckingState(),
    backendGetOfflineOutboxState: () => mockBackend.getOfflineOutboxState(),
    backendControlPlayback: (...args: unknown[]) => mockBackend.controlPlayback(...args),
    backendStart: () => mockBackend.start(),
    backendStop: () => mockBackend.stop(),
    backendTransferPlayback: (...args: unknown[]) => mockBackend.transferPlayback(...args),
    backendReplayOfflineMutations: () => mockBackend.replayOfflineMutations(),
    backendClearOfflineOutbox: () => mockBackend.clearOfflineOutbox(),
    backendStartOAuth: (...args: unknown[]) => mockBackend.startOAuth(...args),
    backendSetSetting: (...args: unknown[]) => mockBackend.setSetting(...args),
    backendSeekPlayback: (...args: unknown[]) => mockBackend.seekPlayback(...args),
    openExpandedView: () => mockBackend.openExpandedView(),
  };
});

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({
    featureStatuses: [{ id: "eco", enabled: true, active: true, quarantined: true }],
  }),
}));

vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => <div data-testid="mock-qr">{value}</div>,
}));

import { QamProgressLeaf, QuickAccessMenu, type QamState } from "./QuickAccessMenu";
import { QamOfflineOutboxCard, QamPinnedStrip, useQamEngineActions } from "./QamPinnedQueueSection";
import {
  QamAuthAndAlerts,
  QamOverlayControls,
  QamStatusBanner,
  QamTvLayoutOverride,
  isSafeQrLandingUrl,
  useQamEventSubscriptions,
} from "./QamQrLoginPanel";
import { QamMiniPlayer } from "./QamControlsLeaf";

function emitEvent(name: string, payload: unknown) {
  for (const cb of apiListeners.get(name) ?? []) {
    cb(payload);
  }
}

async function flush() {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

describe("qamR3Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    apiListeners.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as { SteamClient?: unknown }).SteamClient;
  });

  it("renders QuickAccessMenu with profile switcher, quarantine banner, and quick actions", async () => {
    (window as { SteamClient?: unknown }).SteamClient = {
      User: { CurrentUser: { strSteamID: "76561198000000001" } },
    };
    mockNotifyActiveSteamUser.mockResolvedValueOnce({ switched: true, profile_name: "Alex" });
    mockGetProfiles.mockResolvedValue({
      ok: true,
      active_profile_id: "p1",
      profiles: [
        { profile_id: "p1", nickname: "Main" },
        { profile_id: "p2", display_name: "Second" },
      ],
    });
    mockBackend.getStatus.mockResolvedValueOnce({
      ok: true,
      seq: 1,
      boot_id: "b1",
      running: true,
      is_playing: true,
      position_ms: 15000,
      duration_ms: 180000,
      volume: 60,
      track_meta: { name: "Track 1", artist: "Artist 1", uri: "spotify:track:1", duration_ms: 180000 },
      settings: {
        audio_backend: "librespot",
        tv_mini_hud_mode: "on",
        pinned_playlists: [{ uri: "spotify:playlist:1", name: "Favs", type: "playlist" }],
      },
    });
    mockBackend.getOfflineOutboxState.mockResolvedValueOnce({ pending_count: 2, failed_count: 1 });

    await act(async () => {
      render(<QuickAccessMenu />);
      await flush();
    });

    expect(screen.getByTestId("qam-quarantine-banner")).toBeTruthy();
    fireEvent.click(screen.getByTestId("qam-quarantine-action-btn"));
    expect(mockBackend.openExpandedView).toHaveBeenCalled();

    expect(screen.getByTestId("qam-offline-outbox")).toBeTruthy();
    expect(screen.getByTestId("qam-eco44-quick-actions")).toBeTruthy();
    fireEvent.click(screen.getByTestId("qam-tv-mini-hud-toggle"));
    fireEvent.click(screen.getByTestId("qam-pocket-mode-btn"));

    const voiceBtn = screen.getByTestId("qam-voice-search-btn");
    fireEvent.click(voiceBtn);
    act(() => { emitEvent("voice_search_state", { state: "listening" }); });
    fireEvent.click(voiceBtn);
    await flush();
    expect(mockStartVoiceSearch).toHaveBeenCalled();
    expect(mockStopVoiceSearch).toHaveBeenCalled();

    act(() => {
      emitEvent("profiles_changed", {
        profiles: [{ profile_id: "p1", display_name: "OnlyOne" }],
        active_profile_id: "p1",
      });
    });
    expect(screen.getByTestId("qam-add-account-btn")).toBeTruthy();
    fireEvent.click(screen.getByTestId("qam-add-account-btn"));
    expect(mockStartOAuth).toHaveBeenCalledWith("qr", "add_account");
  });

  it("covers QamProgressLeaf DJ interlude and podcast controls + QamMiniPlayer", () => {
    const onSeekCommit = vi.fn().mockResolvedValue(undefined);
    const onCycleSpeed = vi.fn();
    const { rerender } = render(
      <QamProgressLeaf
        serverPositionMs={5000}
        isPlaying={true}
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
        serverPositionMs={5000}
        isPlaying={false}
        durationMs={0}
        trackId="none"
        isPodcast={false}
        playbackSpeed={1}
        onSeekCommit={onSeekCommit}
        onCycleSpeed={onCycleSpeed}
      />,
    );

    rerender(
      <QamMiniPlayer
        trackMeta={{ name: "Pod", artist: "Host", duration_ms: 60000 } as TrackMeta}
        isPlaying={false}
        serverPositionMs={10000}
        durationMs={60000}
        isPodcast={true}
        playbackSpeed={1.25}
        shuffleState={true}
        repeatState="track"
        isLiked={true}
        onSeekCommit={onSeekCommit}
        onCycleSpeed={onCycleSpeed}
        onToggleShuffle={vi.fn()}
        onPrev={vi.fn()}
        onPlayPause={vi.fn()}
        onNext={vi.fn()}
        onCycleRepeat={vi.fn()}
        onToggleLike={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("-15s"));
    fireEvent.click(screen.getByText("+15s"));
    fireEvent.click(screen.getByText("1.25x"));
    expect(onCycleSpeed).toHaveBeenCalled();
  });

  it("covers QamQrLoginPanel URL safety, banners, overlay controls, and event subscriptions", async () => {
    expect(isSafeQrLandingUrl("https://accounts.spotify.com/login")).toBe(true);
    expect(isSafeQrLandingUrl("http://127.0.0.1:8888/cb")).toBe(true);
    expect(isSafeQrLandingUrl("http://localhost:3000/cb")).toBe(true);
    expect(isSafeQrLandingUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeQrLandingUrl("http://evil.com")).toBe(false);
    expect(isSafeQrLandingUrl("https://user:pass@example.com")).toBe(false);
    expect(isSafeQrLandingUrl("not-a-url")).toBe(false);

    const onStartEngine = vi.fn();
    const onRefreshStatus = vi.fn();
    const onSwitchToDeck = vi.fn();
    const { rerender } = render(
      <QamStatusBanner
        fsmState="offline"
        fsmReason="network"
        deviceScope="remote"
        remoteDeviceName="Speaker"
        activeBackend="librespot"
        switchingToDeck={false}
        error="Oops"
        onRefreshStatus={onRefreshStatus}
        onStartEngine={onStartEngine}
        onSwitchToDeck={onSwitchToDeck}
      />,
    );
    expect(screen.getByText("Oops")).toBeTruthy();

    rerender(
      <QamStatusBanner
        fsmState="playing"
        fsmReason={null}
        deviceScope="remote"
        remoteDeviceName="Speaker"
        activeBackend="librespot"
        switchingToDeck={false}
        error={null}
        onRefreshStatus={onRefreshStatus}
        onStartEngine={onStartEngine}
        onSwitchToDeck={onSwitchToDeck}
      />,
    );
    fireEvent.click(screen.getByTestId("qam-switch-to-deck-btn"));
    expect(onSwitchToDeck).toHaveBeenCalled();

    const onConfirm = vi.fn();
    const onReject = vi.fn();
    const onWake = vi.fn();
    rerender(
      <QamAuthAndAlerts
        authenticated={true}
        needsReauth={true}
        qrUrl="https://example.com/qr"
        onStartLogin={vi.fn()}
        pendingClientId={{ maskedClientId: "abcd***", expiresInSeconds: 120 }}
        onConfirmPendingClientId={onConfirm}
        onRejectPendingClientId={onReject}
        resilienceStatus={{ held_bookmark: { track_name: "Saved", artist: "Art" } } as never}
        resiliencePromptHeldEnabled={true}
        onRestoreBookmark={vi.fn()}
        ecoSleepVisible={true}
        onWakeAndPlay={onWake}
      />,
    );
    fireEvent.click(screen.getByTestId("qam-pending-client-id-confirm"));
    fireEvent.click(screen.getByTestId("qam-pending-client-id-reject"));
    expect(onConfirm).toHaveBeenCalled();
    expect(onReject).toHaveBeenCalled();

    const setSettings = vi.fn();
    rerender(
      <QamOverlayControls
        settings={{ overlay_enabled: true, overlay_position: "top-right", overlay_autohide: false } as EngineSettings}
        setSettings={setSettings}
      />,
    );
    expect(screen.getByText("Overlay Lyrics")).toBeTruthy();

    const onSelect = vi.fn();
    rerender(<QamTvLayoutOverride currentOverride="auto" onSelect={onSelect} />);
    fireEvent.click(screen.getByTestId("qam-tv-override-tv"));
    expect(onSelect).toHaveBeenCalledWith("tv");

    const h = {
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
    renderHook(() => useQamEventSubscriptions(h));
    act(() => {
      emitEvent("ducking_state_changed", { is_ducked: true, has_game_override: true, effective_volume: 30 });
      emitEvent("librespot_event", { event: "playing", position_ms: 100, duration_ms: 5000, volume: 40 });
      emitEvent("librespot_event", { event: "paused" });
      emitEvent("track_metadata", { name: "M", duration_ms: 12000, is_liked: true });
      emitEvent("playback_speed_changed", { speed: 1.5 });
      emitEvent("travel_mode_changed", { travel_mode_enabled: true });
      emitEvent("soundtrack_prompt_switch", { app_name: "Hades" });
      emitEvent("dock_audio_switched", { action: "docked", sink_label: "HDMI" });
      emitEvent("dock_audio_switched", { action: "undocked", sink: "Speakers" });
      emitEvent("dock_audio_switched", { action: "error" });
      emitEvent("resilience_status", { network_online: false });
      emitEvent("eco_status_changed", { engine_sleeping: true, animations_suspended: true });
      emitEvent("session_restored", { track_name: "Old", artist: "By" });
      emitEvent("offline_outbox_ready", { pending_count: 3, failed_count: 1 });
      emitEvent("offline_outbox_updated", { pending_count: 1, failed_count: 0 });
    });
    expect(h.setIsPlaying).toHaveBeenCalledWith(true);
    expect(h.setIsPlaying).toHaveBeenCalledWith(false);
    expect(h.setOutboxPendingCount).toHaveBeenCalledWith(1);
    await flush();
  });

  it("covers QamPinnedQueueSection cards and useQamEngineActions error branches", async () => {
    const onSync = vi.fn();
    const onClear = vi.fn();
    const { rerender } = render(
      <QamOfflineOutboxCard pendingCount={2} failedCount={0} busy={false} onSync={onSync} onClear={onClear} />,
    );
    fireEvent.click(screen.getByTestId("qam-outbox-sync-btn"));
    fireEvent.click(screen.getByTestId("qam-outbox-clear-btn"));
    expect(onSync).toHaveBeenCalled();
    expect(onClear).toHaveBeenCalled();

    const onQuickPlay = vi.fn();
    rerender(
      <QamPinnedStrip
        pinnedPlaylists={[
          { uri: "spotify:collection:tracks", name: "Liked", type: "liked_songs" },
          { uri: "spotify:album:1", name: "Alb", type: "album" },
          { uri: "spotify:playlist:1", name: "PL", type: "playlist" },
        ]}
        activeContextUri="spotify:album:1"
        onQuickPlayPinned={onQuickPlay}
      />,
    );
    fireEvent.click(screen.getByText("Liked"));
    expect(onQuickPlay).toHaveBeenCalled();

    const s = {
      setEcoStatus: vi.fn(),
      setToggling: vi.fn(),
      setError: vi.fn(),
      switchingToDeck: false,
      setSwitchingToDeck: vi.fn(),
      devices: [],
      setDevices: vi.fn(),
      localDeviceName: "Deckify",
      setLocalDeviceName: vi.fn(),
      settings: { device_name: "Deckify" },
      setActiveDeviceId: vi.fn(),
    } as unknown as QamState;
    const refreshStatus = vi.fn().mockResolvedValue(undefined);
    const refreshDevices = vi.fn().mockResolvedValue(undefined);
    const showActionError = vi.fn();
    const { result } = renderHook(() =>
      useQamEngineActions(s, refreshStatus, refreshDevices, showActionError),
    );

    mockBackend.controlPlayback.mockResolvedValueOnce({ ok: false });
    await act(async () => { await result.current.handleWakeAndPlay(); });
    mockBackend.controlPlayback.mockRejectedValueOnce(new Error("wk"));
    await act(async () => { await result.current.handleWakeAndPlay(); });

    mockBackend.start.mockResolvedValueOnce({ ok: false, error: "no-start" });
    await act(async () => { await result.current.handleToggleEngine(true); });
    mockBackend.stop.mockResolvedValueOnce({ ok: false, error: "no-stop" });
    await act(async () => { await result.current.handleToggleEngine(false); });
    expect(s.setError).toHaveBeenCalledWith("no-start");
    expect(s.setError).toHaveBeenCalledWith("no-stop");

    mockBackend.getDevices.mockResolvedValueOnce({ ok: true, devices: [] });
    await act(async () => { await result.current.handleSwitchToDeck(); });
    mockBackend.getDevices.mockResolvedValueOnce({
      ok: true,
      local_device_name: "MyDeck",
      devices: [{ id: "d1", name: "MyDeck", is_active: false, type: "Computer", volume_percent: 50 }],
    });
    mockBackend.transferPlayback.mockResolvedValueOnce({ ok: false, error: "xfer-err" });
    await act(async () => { await result.current.handleSwitchToDeck(); });
    mockBackend.getDevices.mockRejectedValueOnce(new Error("net"));
    await act(async () => { await result.current.handleSwitchToDeck(); });
    await act(async () => { await result.current.handleTransfer({ data: "d1", label: "MyDeck" }); });
    expect(showActionError).toHaveBeenCalled();
  });
});
