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

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return {
    ...actual,
    backendGetStatus: vi.fn().mockResolvedValue(null),
    backendGetAuthStatus: vi.fn().mockResolvedValue({ authenticated: true, needs_reauth: false }),
    backendGetPendingClientId: vi.fn().mockResolvedValue({ pending: false }),
    backendGetDevices: vi.fn().mockResolvedValue({ ok: true, devices: [] }),
    backendGetDuckingState: vi.fn().mockResolvedValue({ is_ducked: false, has_game_override: false, effective_volume: 50 }),
    backendGetOfflineOutboxState: vi.fn().mockResolvedValue({ pending_count: 0, failed_count: 0 }),
    backendControlPlayback: vi.fn().mockResolvedValue({ ok: true }),
    backendSetShuffle: vi.fn().mockResolvedValue({ ok: true }),
    backendSetRepeat: vi.fn().mockResolvedValue({ ok: true }),
    backendSetVolume: vi.fn().mockResolvedValue({ ok: true }),
    backendToggleLike: vi.fn().mockResolvedValue({ ok: true, is_liked: true }),
    backendSetSetting: vi.fn().mockResolvedValue({ ok: true }),
    backendSeekPlayback: vi.fn().mockResolvedValue({ ok: true }),
    openExpandedView: vi.fn(),
  };
});

vi.mock("../../shared/hooks/usePlaybackClock", () => ({
  usePlaybackClock: () => ({
    positionMs: 12000,
    scrubTo: vi.fn(),
    scrubDelta: vi.fn(),
  }),
}));

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({ featureStatuses: [] }),
}));

vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => <div data-testid="mock-qr">{value}</div>,
}));

import {
  backendControlPlayback,
  backendGetStatus,
  backendSetRepeat,
  backendSetSetting,
  backendSetShuffle,
  backendSetVolume,
  backendToggleLike,
} from "../../core/pluginRuntime";
import {
  QamMiniPlayer,
  QamPodcastControls,
  QamSecondaryControls,
  useQamTransportActions,
} from "./QamControlsLeaf";
import {
  QamAuthAndAlerts,
  QamOverlayControls,
  QamStatusBanner,
  QamTvLayoutOverride,
  isSafeQrLandingUrl,
  useQamEventSubscriptions,
} from "./QamQrLoginPanel";
import { QamProgressLeaf, QuickAccessMenu, type QamState } from "./QuickAccessMenu";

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

const sampleTrack: TrackMeta = {
  id: "t1",
  track_id: "t1",
  name: "Track One",
  artist: "Artist One",
  album: "Album One",
  duration_ms: 180000,
  media_type: "track",
};

const baseSettings: EngineSettings = {
  audio_backend: "librespot",
  audio_quality: "320",
  bitrate: 320,
  normalisation: true,
  gapless: true,
  autoplay: true,
  overlay_enabled: true,
  overlay_position: "top-right",
  overlay_autohide: true,
  overlay_autohide_duration_s: 6,
  overlay_show_progress: true,
  overlay_lyrics_enabled: true,
};

describe("qamGap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    apiListeners.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("isSafeQrLandingUrl validates protocols, credentials, control chars, and localhost", () => {
    expect(isSafeQrLandingUrl("https://example.com/auth")).toBe(true);
    expect(isSafeQrLandingUrl("http://127.0.0.1:8888/cb")).toBe(true);
    expect(isSafeQrLandingUrl("http://localhost:8888/cb")).toBe(true);
    expect(isSafeQrLandingUrl("http://evil.com/auth")).toBe(false);
    expect(isSafeQrLandingUrl("https://user:pass@example.com")).toBe(false);
    expect(isSafeQrLandingUrl("https://example.com/\n")).toBe(false);
    expect(isSafeQrLandingUrl("not-a-url")).toBe(false);
    expect(isSafeQrLandingUrl("")).toBe(false);
    expect(isSafeQrLandingUrl(123)).toBe(false);
  });

  it("QamProgressLeaf renders DJ interlude bar, zero-duration null, and podcast controls", () => {
    const { rerender, container } = render(
      <QamProgressLeaf
        serverPositionMs={5000}
        isPlaying={true}
        durationMs={0}
        trackId="t1"
        mediaType="dj_interlude"
        isPodcast={false}
        playbackSpeed={1.0}
        onSeekCommit={async () => {}}
        onCycleSpeed={() => {}}
      />,
    );
    expect(screen.getByText("DJ X")).toBeTruthy();

    rerender(
      <QamProgressLeaf
        serverPositionMs={0}
        isPlaying={false}
        durationMs={0}
        trackId="t1"
        mediaType="track"
        isPodcast={false}
        playbackSpeed={1.0}
        onSeekCommit={async () => {}}
        onCycleSpeed={() => {}}
      />,
    );
    expect(container.innerHTML).toBe("");

    const onSeekDelta = vi.fn();
    const onCycleSpeed = vi.fn();
    render(<QamPodcastControls playbackSpeed={1.5} onSeekDelta={onSeekDelta} onCycleSpeed={onCycleSpeed} />);
    fireEvent.click(screen.getByText("-15s"));
    fireEvent.click(screen.getByText("1.5x"));
    fireEvent.click(screen.getByText("+15s"));
    expect(onSeekDelta).toHaveBeenCalledWith(-15);
    expect(onSeekDelta).toHaveBeenCalledWith(15);
    expect(onCycleSpeed).toHaveBeenCalledTimes(1);
  });

  it("QamMiniPlayer covers transport buttons, voice search states, and artwork fallback", async () => {
    const callbacks = {
      onSeekCommit: vi.fn().mockResolvedValue(undefined),
      onCycleSpeed: vi.fn(),
      onToggleShuffle: vi.fn(),
      onPrev: vi.fn(),
      onPlayPause: vi.fn(),
      onNext: vi.fn(),
      onCycleRepeat: vi.fn(),
      onToggleLike: vi.fn(),
    };
    const { rerender } = render(
      <QamMiniPlayer
        trackMeta={null}
        isPlaying={false}
        serverPositionMs={0}
        durationMs={0}
        isPodcast={false}
        playbackSpeed={1.0}
        shuffleState={false}
        repeatState="off"
        isLiked={false}
        {...callbacks}
      />,
    );
    expect(screen.queryByLabelText("Play")).toBeNull();

    rerender(
      <QamMiniPlayer
        trackMeta={sampleTrack}
        isPlaying={true}
        serverPositionMs={12000}
        durationMs={180000}
        isPodcast={false}
        playbackSpeed={1.0}
        shuffleState={true}
        repeatState="track"
        isLiked={true}
        {...callbacks}
      />,
    );
    await act(async () => {
      await flushPromises();
    });

    fireEvent.click(screen.getByLabelText("Shuffle"));
    fireEvent.click(screen.getByLabelText("Previous"));
    fireEvent.click(screen.getByLabelText("Pause"));
    fireEvent.click(screen.getByLabelText("Next"));
    fireEvent.click(screen.getByLabelText("Repeat"));
    fireEvent.click(screen.getByLabelText("Unlike"));
    fireEvent.click(screen.getByTestId("qam-voice-search-btn"));

    expect(callbacks.onToggleShuffle).toHaveBeenCalled();
    expect(callbacks.onPrev).toHaveBeenCalled();
    expect(callbacks.onPlayPause).toHaveBeenCalled();
    expect(callbacks.onNext).toHaveBeenCalled();
    expect(callbacks.onCycleRepeat).toHaveBeenCalled();
    expect(callbacks.onToggleLike).toHaveBeenCalled();
    expect(mockStartVoiceSearch).toHaveBeenCalledWith("qam");

    // Emit listening state -> clicking stops voice search
    act(() => {
      emitEvent("voice_search_state", { state: "listening" });
    });
    fireEvent.click(screen.getByTestId("qam-voice-search-btn"));
    expect(mockStopVoiceSearch).toHaveBeenCalled();
  });

  it("QamSecondaryControls renders active expanded and idle states", () => {
    const setSettings = vi.fn();
    const onToggleControlsExpanded = vi.fn();
    const onQuickBind = vi.fn();
    const baseProps = {
      volume: 60,
      isDucked: true,
      hasGameOverride: false,
      effectiveVolume: 30,
      onVolumeChange: vi.fn(),
      activeGameAppId: 1234,
      onQuickBind,
      travelModeEnabled: false,
      onTravelModeChange: vi.fn(),
      controlsExpanded: true,
      onToggleControlsExpanded,
      devices: [{ id: "d1", name: "Deck", is_active: true, type: "Computer", volume_percent: 60 }],
      activeDeviceId: "d1",
      onTransfer: vi.fn(),
      currentTvOverride: "auto" as const,
      onSelectTvOverride: vi.fn(),
      settings: baseSettings,
      setSettings,
      activeBackend: "librespot",
      running: true,
      toggling: false,
      audioStreamInfo: { format_label: "Ogg 320" },
      onToggleEngine: vi.fn(),
    };

    const { rerender } = render(<QamSecondaryControls hasTrack={true} {...baseProps} />);
    expect(screen.getByText("DUCKED")).toBeTruthy();
    expect(screen.getByText("Bind current music to game")).toBeTruthy();
    fireEvent.click(screen.getByText("Controls & Settings"));
    expect(onToggleControlsExpanded).toHaveBeenCalled();

    rerender(<QamSecondaryControls hasTrack={false} {...baseProps} isDucked={false} hasGameOverride={true} />);
    expect(screen.getByText("Bind current music to game")).toBeTruthy();
    expect(screen.queryByText("Controls & Settings")).toBeNull();
  });

  it("useQamTransportActions covers optimistic toggles, errors, volume coalescing, and track step", async () => {
    vi.useFakeTimers();
    const refreshStatus = vi.fn().mockResolvedValue(undefined);
    const showActionError = vi.fn();
    const s = {
      isPlaying: true,
      shuffleState: false,
      repeatState: "off" as const,
      isLiked: false,
      trackMeta: sampleTrack,
      setShuffleState: vi.fn(),
      setRepeatState: vi.fn(),
      setIsLiked: vi.fn(),
      setVolume: vi.fn(),
    } as unknown as QamState;

    const { result } = renderHook(() => useQamTransportActions(s, refreshStatus, showActionError));

    vi.mocked(backendControlPlayback).mockResolvedValueOnce({ ok: false, error: "fail" } as never);
    await act(async () => {
      await result.current.handlePlayPause();
    });
    expect(showActionError).toHaveBeenCalledWith("fail");

    vi.mocked(backendControlPlayback).mockResolvedValueOnce({ ok: true } as never);
    await act(async () => {
      await result.current.handlePlayPause();
    });

    vi.mocked(backendSetShuffle).mockResolvedValueOnce({ ok: false, error: "sh" } as never);
    await act(async () => {
      await result.current.handleToggleShuffle();
    });
    expect(s.setShuffleState).toHaveBeenCalledWith(true);
    expect(s.setShuffleState).toHaveBeenCalledWith(false);

    vi.mocked(backendSetShuffle).mockResolvedValueOnce({ ok: true } as never);
    await act(async () => {
      await result.current.handleToggleShuffle();
    });

    vi.mocked(backendSetRepeat).mockRejectedValueOnce(new Error("net"));
    await act(async () => {
      await result.current.handleCycleRepeat();
    });
    expect(s.setRepeatState).toHaveBeenCalledWith("context");
    expect(s.setRepeatState).toHaveBeenCalledWith("off");

    vi.mocked(backendToggleLike).mockResolvedValueOnce({ ok: true, is_liked: true } as never);
    await act(async () => {
      await result.current.handleToggleLike();
    });
    expect(s.setIsLiked).toHaveBeenCalledWith(true);

    vi.mocked(backendToggleLike).mockResolvedValueOnce({ ok: false, error: "lk" } as never);
    await act(async () => {
      await result.current.handleToggleLike();
    });
    expect(showActionError).toHaveBeenCalledWith("lk");

    act(() => {
      result.current.handleVolumeChange(75);
      vi.advanceTimersByTime(250);
    });
    expect(backendSetVolume).toHaveBeenCalledWith(75);

    act(() => {
      result.current.trackStepAccumulatorRef.current.step(1);
      vi.advanceTimersByTime(200);
    });
    expect(backendControlPlayback).toHaveBeenCalledWith("next", "");
  });

  it("QamOverlayControls, QamTvLayoutOverride, QamStatusBanner, and QamAuthAndAlerts cover all branches", async () => {
    const setSettings = vi.fn();
    render(<QamOverlayControls settings={baseSettings} setSettings={setSettings} />);
    const toggles = screen.getAllByRole("switch");
    await act(async () => {
      fireEvent.click(toggles[0]);
      fireEvent.click(toggles[1]);
      fireEvent.click(toggles[2]);
      fireEvent.click(toggles[3]);
    });
    expect(backendSetSetting).toHaveBeenCalledWith("overlay_enabled", false);

    const onSelect = vi.fn();
    render(<QamTvLayoutOverride currentOverride="tv" onSelect={onSelect} />);
    fireEvent.click(screen.getByTestId("qam-tv-override-handheld"));
    expect(onSelect).toHaveBeenCalledWith("handheld");

    const onSwitchToDeck = vi.fn();
    render(
      <QamStatusBanner
        fsmState="playing"
        fsmReason={null}
        deviceScope="remote"
        remoteDeviceName="Phone"
        activeBackend="spotify_client"
        switchingToDeck={false}
        error="Something broke"
        onRefreshStatus={vi.fn()}
        onStartEngine={vi.fn()}
        onSwitchToDeck={onSwitchToDeck}
      />,
    );
    fireEvent.click(screen.getByTestId("qam-switch-to-deck-btn"));
    expect(onSwitchToDeck).toHaveBeenCalled();
    expect(screen.getByText("Something broke")).toBeTruthy();

    const onConfirm = vi.fn();
    const onReject = vi.fn();
    const onRestore = vi.fn();
    const onWake = vi.fn();
    render(
      <QamAuthAndAlerts
        authenticated={false}
        needsReauth={true}
        qrUrl="https://example.com/qr"
        onStartLogin={vi.fn()}
        pendingClientId={{ maskedClientId: "ab***cd", expiresInSeconds: 60 }}
        onConfirmPendingClientId={onConfirm}
        onRejectPendingClientId={onReject}
        resilienceStatus={{ held_bookmark: { track_name: "Saved Song", artist: "Art" } } as never}
        resiliencePromptHeldEnabled={true}
        onRestoreBookmark={onRestore}
        ecoSleepVisible={true}
        onWakeAndPlay={onWake}
      />,
    );
    expect(screen.getByTestId("mock-qr")).toBeTruthy();
    fireEvent.click(screen.getByTestId("qam-pending-client-id-confirm"));
    fireEvent.click(screen.getByTestId("qam-pending-client-id-reject"));
    fireEvent.click(screen.getByText("Resume Bookmark"));
    fireEvent.click(screen.getByText("Wake & Play"));
    expect(onConfirm).toHaveBeenCalled();
    expect(onReject).toHaveBeenCalled();
    expect(onRestore).toHaveBeenCalled();
    expect(onWake).toHaveBeenCalled();
  });

  it("useQamEventSubscriptions handles playback and system events", async () => {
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
    const { unmount } = renderHook(() => useQamEventSubscriptions(h));
    await act(async () => {
      await flushPromises();
    });

    act(() => {
      emitEvent("ducking_state_changed", { is_ducked: true, has_game_override: true, effective_volume: 25 });
      emitEvent("librespot_event", { event: "playing", position_ms: 1000, duration_ms: 200000, volume: 70 });
      emitEvent("librespot_event", { event: "paused" });
      emitEvent("track_metadata", { ...sampleTrack, is_liked: true });
      emitEvent("playback_speed_changed", { speed: 1.5 });
      emitEvent("travel_mode_changed", { travel_mode_enabled: true });
      emitEvent("soundtrack_prompt_switch", { app_name: "Hades" });
      emitEvent("dock_audio_switched", { action: "docked", sink_label: "HDMI" });
      emitEvent("dock_audio_switched", { action: "undocked", sink: "Speakers" });
      emitEvent("dock_audio_switched", { action: "error" });
      emitEvent("resilience_status", { offline: false });
      emitEvent("eco_status_changed", { animations_suspended: true });
      emitEvent("session_restored", { track_name: "Old", artist: "Artist" });
      emitEvent("offline_outbox_ready", { pending_count: 2, failed_count: 1 });
      emitEvent("offline_outbox_updated", { pending_count: 0, failed_count: 0 });
    });

    expect(h.setIsDucked).toHaveBeenCalledWith(true);
    expect(h.setIsPlaying).toHaveBeenCalledWith(true);
    expect(h.setIsPlaying).toHaveBeenCalledWith(false);
    expect(h.setOutboxPendingCount).toHaveBeenCalledWith(2);
    expect(h.setOutboxPendingCount).toHaveBeenCalledWith(0);
    expect(mockToasterToast).toHaveBeenCalled();
    unmount();
  });

  it("QuickAccessMenu mounts with profile switcher (single + multiple profiles)", async () => {
    mockGetProfiles.mockResolvedValueOnce({
      ok: true,
      profiles: [{ profile_id: "p1", display_name: "Alice" }],
      active_profile_id: "p1",
    });
    vi.mocked(backendGetStatus).mockResolvedValueOnce({
      ok: true,
      seq: 1,
      authenticated: true,
      needs_reauth: false,
      is_playing: false,
      track_meta: null,
      settings: { audio_backend: "librespot", pinned_playlists: [] },
    } as never);

    render(<QuickAccessMenu />);
    await act(async () => {
      await flushPromises();
    });
    expect(screen.getByTestId("qam-add-account-btn")).toBeTruthy();
    fireEvent.click(screen.getByTestId("qam-add-account-btn"));
    expect(mockStartOAuth).toHaveBeenCalledWith("qr", "add_account");
  });
});
