import React from "react";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUiLanguage } from "../../i18n";
import type { EngineSettings, StatusResponse, TrackMeta } from "../../contracts/types";
import type { PlaybackClockController } from "../../shared/hooks/usePlaybackClock";
import { GAMEPAD_BUTTON } from "../../core/chords";

const { apiListeners, mockToasterToast, gamepadDirHandlers, mockRpc } = vi.hoisted(() => ({
  apiListeners: new Map<string, Array<(...args: unknown[]) => void>>(),
  mockToasterToast: vi.fn(),
  gamepadDirHandlers: new Map<string, (e: { detail?: { button?: number }; preventDefault?: () => void; stopPropagation?: () => void }) => boolean>(),
  mockRpc: {
    getVoiceSearchStatus: vi.fn(),
    startVoiceSearch: vi.fn(),
    stopVoiceSearch: vi.fn(),
    getAudioFeatures: vi.fn(),
    getProfiles: vi.fn(),
    switchProfile: vi.fn(),
    startOAuth: vi.fn(),
    notifyActiveSteamUser: vi.fn(),
  },
}));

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
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
    Field: (props: { label?: React.ReactNode; description?: React.ReactNode; icon?: React.ReactNode; children?: React.ReactNode }) => (
      <div data-decky-ui="Field">
        {props.icon ?? null}
        {props.label ? <span>{props.label}</span> : null}
        {props.description ? <span>{props.description}</span> : null}
        {props.children}
      </div>
    ),
    Focusable: (props: React.HTMLAttributes<HTMLDivElement> & {
      onGamepadDirection?: (e: { detail?: { button?: number }; preventDefault?: () => void; stopPropagation?: () => void }) => boolean;
      onGamepadFocus?: (e: React.FocusEvent<HTMLDivElement>) => void;
      onGamepadBlur?: (e: React.FocusEvent<HTMLDivElement>) => void;
    }) => {
      const { onGamepadDirection, ...rest } = props;
      const aria = rest["aria-label"];
      if (aria && onGamepadDirection) {
        gamepadDirHandlers.set(aria, onGamepadDirection);
      }
      return React.createElement(base.Focusable, rest);
    },
    GamepadButton: {
      DIR_UP: 9,
      DIR_DOWN: 10,
      DIR_LEFT: 11,
      DIR_RIGHT: 12,
    },
  };
});

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string) => {
        const fn = (mockRpc as Record<string, unknown>)[prop];
        if (typeof fn === "function") return fn;
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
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

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

vi.mock("../../shared/hooks/usePlaybackClock", () => ({
  usePlaybackClock: () => ({
    positionMs: 12000,
    scrubTo: vi.fn(),
    scrubDelta: vi.fn(),
  }),
  useClockPosition: (_clock: unknown, fallbackMs = 0) => fallbackMs,
}));

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({ featureStatuses: [] }),
}));

vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => <div data-testid="mock-qr">{value}</div>,
}));

import {
  backendControlPlayback,
  backendSetRepeat,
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
import type { QamState } from "./QuickAccessMenu";
import {
  AudioFeaturesBadgesRow, ConnectBanner, PodcastChaptersSection, VolumeBar,
  extractSpotifyTrackId, parsePodcastChapters, renderAiDjButton, renderAiDjIndicator,
  renderJamActionBar, renderNowPlayingProgress, renderSpokenSpeedDropdown,
  renderTransportRow, resolveIsLossless, useTrackAudioFeatures,
} from "../../features/playback/NowPlayingControlsLeaf";
import { PocketModeOverlay } from "../overlay/PocketModeOverlay";

function emitApiEvent(name: string, payload: unknown) {
  for (const cb of apiListeners.get(name) ?? []) {
    cb(payload);
  }
}

async function flush() {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
  }
}

const TRACK_ID = "4uLU6hMCjMI75M1A2tKUQC";
const baseTrack: TrackMeta = {
  id: TRACK_ID, track_id: TRACK_ID, name: "Track Alpha",
  artist: "Artist Alpha", album: "Album Alpha", duration_ms: 180000, media_type: "track",
};

const baseSettings: EngineSettings = {
  audio_backend: "librespot", audio_quality: "320", bitrate: 320,
  normalisation: true, gapless: true, autoplay: true,
  overlay_enabled: true, overlay_position: "top-right", overlay_autohide: true,
  overlay_autohide_duration_s: 6, overlay_show_progress: true, overlay_lyrics_enabled: true,
};

function makeStatus(overrides?: Partial<StatusResponse>): StatusResponse {
  return {
    running: true, is_playing: false, position_ms: 10000, volume: 50,
    shuffle_state: false, repeat_state: "off", is_liked: false, ...overrides,
  } as unknown as StatusResponse;
}

describe("leafOverlayR14Gap50 — QamControlsLeaf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    apiListeners.clear();
    mockRpc.getVoiceSearchStatus.mockResolvedValue({ available: true, enabled: true, state: "idle" });
    mockRpc.startVoiceSearch.mockResolvedValue({ ok: true });
    mockRpc.stopVoiceSearch.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles voice search unavailable toast error, start/stop rejections, non-object payload, and unmount cancellation", async () => {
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

    // Case 1: unavailable + toaster throws
    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({ available: false, enabled: true, state: "idle" });
    mockToasterToast.mockImplementationOnce(() => {
      throw new Error("toast failed");
    });
    const { unmount } = render(
      <QamMiniPlayer
        trackMeta={{ name: "No Art", duration_ms: 0 } as unknown as TrackMeta}
        isPlaying={false}
        serverPositionMs={0}
        durationMs={0}
        isPodcast={false}
        playbackSpeed={1.0}
        shuffleState={false}
        repeatState="context"
        isLiked={false}
        {...callbacks}
      />,
    );
    await act(async () => { await flush(); });
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(screen.getByText("Unknown")).toBeTruthy();
    fireEvent.click(screen.getByTestId("qam-voice-search-btn"));
    expect(mockToasterToast).toHaveBeenCalledTimes(1);

    // Non-object event payload ignored
    act(() => {
      emitApiEvent("voice_search_state", null);
      emitApiEvent("voice_search_state", "bad");
    });
    unmount();

    // Case 2: status rejects + artwork_url rendered + listening/start rejections
    mockRpc.getVoiceSearchStatus.mockRejectedValueOnce(new Error("rpc down"));
    mockRpc.startVoiceSearch.mockRejectedValueOnce(new Error("start fail"));
    mockRpc.stopVoiceSearch.mockRejectedValueOnce(new Error("stop fail"));
    const second = render(
      <QamMiniPlayer
        trackMeta={{ ...baseTrack, artwork_url: "https://img.example/a.jpg" }}
        isPlaying={true}
        serverPositionMs={5000}
        durationMs={180000}
        isPodcast={true}
        playbackSpeed={1.0}
        shuffleState={true}
        repeatState="off"
        isLiked={true}
        {...callbacks}
      />,
    );
    await act(async () => { await flush(); });
    expect(screen.getByTestId("deckify-image").getAttribute("data-src")).toBe("https://img.example/a.jpg");

    // Because status rejected, voice is unavailable; simulate listening via event on third render
    second.unmount();

    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({ available: true, enabled: true, state: "listening" });
    const third = render(
      <QamMiniPlayer
        trackMeta={{ ...baseTrack, image_url: "https://img.example/b.jpg" }}
        isPlaying={true}
        serverPositionMs={5000}
        durationMs={180000}
        isPodcast={false}
        playbackSpeed={1.0}
        shuffleState={false}
        repeatState="track"
        isLiked={false}
        {...callbacks}
      />,
    );
    await act(async () => { await flush(); });
    expect(screen.getByTestId("deckify-image").getAttribute("data-src")).toBe("https://img.example/b.jpg");

    // Focus/blur triggers gamepadFocusProps setFocusedKey callbacks
    const voiceBtn = screen.getByTestId("qam-voice-search-btn");
    fireEvent.focus(voiceBtn);
    fireEvent.blur(voiceBtn);
    fireEvent.click(voiceBtn);
    await act(async () => { await flush(); });
    expect(mockRpc.stopVoiceSearch).toHaveBeenCalledTimes(1);

    // Emit idle -> startVoiceSearch rejection shows toast
    act(() => {
      emitApiEvent("voice_search_state", { state: "idle" });
    });
    fireEvent.click(voiceBtn);
    await act(async () => { await flush(); });
    expect(mockRpc.startVoiceSearch).toHaveBeenCalledWith("qam");
    expect(mockToasterToast).toHaveBeenCalledTimes(2);

    // Unmount and emit -> cancelled guard prevents updates
    third.unmount();
    act(() => {
      emitApiEvent("voice_search_state", { state: "listening" });
    });

    // Non-promise return and malformed/post-unmount voice search status responses
    mockRpc.getVoiceSearchStatus.mockReturnValueOnce(undefined);
    const nonPromise = render(
      <QamMiniPlayer
        trackMeta={baseTrack}
        isPlaying={false}
        serverPositionMs={0}
        durationMs={180000}
        isPodcast={false}
        playbackSpeed={1.0}
        shuffleState={false}
        repeatState="off"
        isLiked={false}
        {...callbacks}
      />,
    );
    await act(async () => { await flush(); });
    nonPromise.unmount();

    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce(null);
    const malformed = render(
      <QamMiniPlayer
        trackMeta={baseTrack}
        isPlaying={false}
        serverPositionMs={0}
        durationMs={180000}
        isPodcast={false}
        playbackSpeed={1.0}
        shuffleState={false}
        repeatState="off"
        isLiked={false}
        {...callbacks}
      />,
    );
    await act(async () => { await flush(); });
    malformed.unmount();

    let resolveLate!: (v: unknown) => void;
    mockRpc.getVoiceSearchStatus.mockReturnValueOnce(new Promise((r) => { resolveLate = r; }));
    const lateUnmount = render(
      <QamMiniPlayer
        trackMeta={baseTrack}
        isPlaying={false}
        serverPositionMs={0}
        durationMs={180000}
        isPodcast={false}
        playbackSpeed={1.0}
        shuffleState={false}
        repeatState="off"
        isLiked={false}
        {...callbacks}
      />,
    );
    lateUnmount.unmount();
    await act(async () => {
      resolveLate({ available: true, enabled: true, state: "listening" });
      await flush();
    });

    // Also cover QamPodcastControls default 1.0x style and focus/blur
    const { container } = render(
      <QamPodcastControls playbackSpeed={1.0} onSeekDelta={vi.fn()} onCycleSpeed={vi.fn()} />,
    );
    const speedBtn = screen.getByText("1.0x");
    fireEvent.focus(speedBtn);
    fireEvent.blur(speedBtn);
    expect(container.textContent).toContain("1.0x");
  });

  it("covers QamSecondaryControls collapsed, spotify_client, stopped, GAME VOL null effectiveVolume, no devices, and device fallback", () => {
    const onToggleControlsExpanded = vi.fn();
    const onTransfer = vi.fn();
    const props = {
      volume: 42,
      isDucked: false,
      hasGameOverride: true,
      effectiveVolume: null,
      onVolumeChange: vi.fn(),
      activeGameAppId: null,
      onQuickBind: vi.fn(),
      travelModeEnabled: true,
      onTravelModeChange: vi.fn(),
      controlsExpanded: false,
      onToggleControlsExpanded,
      devices: [],
      activeDeviceId: null,
      onTransfer,
      currentTvOverride: "auto" as const,
      onSelectTvOverride: vi.fn(),
      settings: baseSettings,
      setSettings: vi.fn(),
      activeBackend: "spotify_client",
      running: false,
      toggling: true,
      audioStreamInfo: null,
      onToggleEngine: vi.fn(),
    };

    const { rerender } = render(<QamSecondaryControls hasTrack={true} {...props} />);
    expect(screen.getByText("GAME VOL")).toBeTruthy();
    expect(screen.queryByText("Bind current music to game")).toBeNull();
    expect(screen.queryByText("Spotify Client")).toBeNull();

    // Expanded with spotify_client, stopped, no devices
    rerender(<QamSecondaryControls hasTrack={true} {...props} controlsExpanded={true} />);
    expect(screen.getByText("Spotify Client")).toBeTruthy();
    expect(screen.getByText("Stopped")).toBeTruthy();

    // Running without format_label + device fallback (no activeDeviceId, none is_active)
    rerender(
      <QamSecondaryControls
        hasTrack={true}
        {...props}
        hasGameOverride={false}
        controlsExpanded={true}
        running={true}
        activeBackend="librespot"
        devices={[
          { id: "d-1", name: "First", is_active: false, type: "Speaker", volume_percent: 50 },
          { id: "d-2", name: "Second", is_active: false, type: "Computer", volume_percent: 60 },
        ]}
      />,
    );
    expect(screen.queryByText("GAME VOL")).toBeNull();
    expect(screen.getByText("librespot Engine")).toBeTruthy();
    expect(screen.getByText("Running")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Playback Device"), { target: { value: "d-2" } });
    expect(onTransfer).toHaveBeenCalled();
  });

  it("covers useQamTransportActions error paths, coalescers, previous steps, and missing track id", async () => {
    vi.useFakeTimers();
    const refreshStatus = vi.fn().mockResolvedValue(undefined);
    const showActionError = vi.fn();
    const state = {
      isPlaying: false,
      shuffleState: true,
      repeatState: "track" as const,
      isLiked: true,
      trackMeta: { name: "NoId" } as TrackMeta,
      setShuffleState: vi.fn(),
      setRepeatState: vi.fn(),
      setIsLiked: vi.fn(),
      setVolume: vi.fn(),
    } as unknown as QamState;

    const { result, unmount } = renderHook(() => useQamTransportActions(state, refreshStatus, showActionError));

    // Missing track id -> handleToggleLike returns early
    await act(async () => {
      await result.current.handleToggleLike();
    });
    expect(backendToggleLike).not.toHaveBeenCalled();

    // handlePlayPause rejection
    vi.mocked(backendControlPlayback).mockRejectedValueOnce(new Error("play err"));
    await act(async () => {
      await result.current.handlePlayPause();
    });
    expect(showActionError).toHaveBeenCalledWith("play err");

    // handleToggleShuffle rejection
    vi.mocked(backendSetShuffle).mockRejectedValueOnce(new Error("shuf err"));
    await act(async () => {
      await result.current.handleToggleShuffle();
    });
    expect(showActionError).toHaveBeenCalledWith("shuf err");

    // handleCycleRepeat ok:false (track -> off)
    vi.mocked(backendSetRepeat).mockResolvedValueOnce({ ok: false, error: "rep fail" } as never);
    await act(async () => {
      await result.current.handleCycleRepeat();
    });
    expect(showActionError).toHaveBeenCalledWith("rep fail");

    // Volume coalescer ok:false and rejection
    vi.mocked(backendSetVolume).mockResolvedValueOnce({ ok: false, error: "vol fail" } as never);
    await act(async () => {
      result.current.handleVolumeChange(25);
      vi.advanceTimersByTime(250);
      await flush();
    });
    expect(showActionError).toHaveBeenCalledWith("vol fail");

    vi.mocked(backendSetVolume).mockRejectedValueOnce(new Error("vol throw"));
    await act(async () => {
      result.current.handleVolumeChange(35);
      vi.advanceTimersByTime(250);
      await flush();
    });
    expect(showActionError).toHaveBeenCalledWith("vol throw");

    // Track step accumulator: negative steps (previous) with ok:false breaking loop
    vi.mocked(backendControlPlayback).mockResolvedValueOnce({ ok: false, error: "prev fail" } as never);
    await act(async () => {
      result.current.trackStepAccumulatorRef.current.step(-3);
      vi.advanceTimersByTime(200);
      await flush();
    });
    expect(backendControlPlayback).toHaveBeenCalledWith("previous", "");
    expect(showActionError).toHaveBeenCalledWith("prev fail");

    // Track step accumulator: rejection
    vi.mocked(backendControlPlayback).mockRejectedValueOnce(new Error("step throw"));
    await act(async () => {
      result.current.trackStepAccumulatorRef.current.step(1);
      vi.advanceTimersByTime(200);
      await flush();
    });
    expect(showActionError).toHaveBeenCalledWith("step throw");

    unmount();

    // handleToggleLike rejection using track.id only (no track_id)
    const stateWithId = { ...state, trackMeta: { id: "t-only", name: "Only Id" } as TrackMeta } as unknown as QamState;
    const { result: r2 } = renderHook(() => useQamTransportActions(stateWithId, refreshStatus, showActionError));
    vi.mocked(backendToggleLike).mockRejectedValueOnce(new Error("like throw"));
    await act(async () => {
      await r2.current.handleToggleLike();
    });
    expect(showActionError).toHaveBeenCalledWith("like throw");
  });
});

describe("leafOverlayR14Gap50 — NowPlayingControlsLeaf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    gamepadDirHandlers.clear();
    mockRpc.getAudioFeatures.mockResolvedValue({ features: {} });
  });

  it("covers chapter parsing edge cases, active chapter selection, and audio features hook guards/errors", async () => {
    expect(parsePodcastChapters("", 100000)).toEqual([]);
    const chapters = parsePodcastChapters("[0:00] - Intro\n(1:30): Middle\n1:02:03 Hour Mark", 4000000);
    expect(chapters).toHaveLength(3);
    expect(chapters[2].timestampLabel).toBe("1:02:03");

    expect(extractSpotifyTrackId(null)).toBeNull();
    expect(extractSpotifyTrackId({ id: "bad", uri: "spotify:episode:abc" } as TrackMeta)).toBeNull();

    // Disabled / spoken / null trackId -> skips RPC
    const { result: disabledRes } = renderHook(() => useTrackAudioFeatures(TRACK_ID, false, false, false));
    expect(disabledRes.current).toBeNull();
    expect(mockRpc.getAudioFeatures).not.toHaveBeenCalled();

    // Rejection -> sets null
    mockRpc.getAudioFeatures.mockRejectedValueOnce(new Error("features fail"));
    const { result: errRes } = renderHook(() => useTrackAudioFeatures(TRACK_ID, true, false, true));
    await waitFor(() => expect(mockRpc.getAudioFeatures).toHaveBeenCalledTimes(1));
    expect(errRes.current).toBeNull();

    // Unmount before rejection -> ignored
    let rejectDeferred: ((e: Error) => void) | undefined;
    mockRpc.getAudioFeatures.mockReturnValueOnce(new Promise((_res, rej) => { rejectDeferred = rej; }));
    const { unmount } = renderHook(() => useTrackAudioFeatures(TRACK_ID, true, false, true));
    unmount();
    await act(async () => { rejectDeferred?.(new Error("late")); });

    // Valid feature returned
    mockRpc.getAudioFeatures.mockResolvedValueOnce({
      features: { [TRACK_ID]: { bpm: 120, energy: 0, key_camelot: "8A", key_standard: "Am" } },
    });
    const { result: okRes } = renderHook(() => useTrackAudioFeatures(TRACK_ID, true, false, false));
    await waitFor(() => expect(okRes.current?.bpm).toBe(120));
  });

  it("covers AudioFeaturesBadgesRow camelot, expanded PodcastChaptersSection, spoken transport, VolumeBar, and banners", () => {
    const onSeekPlayback = vi.fn();
    const onSeekDelta = vi.fn();
    const onToggleExpanded = vi.fn();
    const onVolumeDelta = vi.fn();
    const onOpenJamModal = vi.fn();
    const onEndJam = vi.fn();
    const onEnterTvMode = vi.fn();
    const onSwitchToDeck = vi.fn();
    const onPlayAiDj = vi.fn();

    const chapters = [
      { startMs: 0, label: "Intro", timestampLabel: "0:00" },
      { startMs: 60000, label: "Body", timestampLabel: "1:00" },
      { startMs: 120000, label: "Outro", timestampLabel: "2:00" },
    ];

    render(
      <div>
        <AudioFeaturesBadgesRow feature={null} keyFormat="camelot" />
        <AudioFeaturesBadgesRow feature={{ bpm: 120, energy: 0, key_camelot: "8A" }} keyFormat="camelot" />
        <PodcastChaptersSection
          chapters={chapters}
          positionMs={70000}
          expanded={true}
          onToggleExpanded={onToggleExpanded}
          onSeekPlayback={onSeekPlayback}
        />
        {renderTransportRow({
          isSpoken: true,
          isPlaying: true,
          status: makeStatus({ repeat_state: "track", is_liked: true }),
          track: null,
          handlePlayPause: vi.fn(),
          handleNext: vi.fn(),
          handlePrev: vi.fn(),
          handleToggleRepeat: vi.fn(),
          handleToggleLike: vi.fn(),
          handleSeekDelta: onSeekDelta,
          onSetShuffle: vi.fn(),
          onOpenActions: vi.fn(),
        })}
        {renderSpokenSpeedDropdown({ playbackSpeed: 1.25, disabled: true, onSelect: vi.fn() })}
        <VolumeBar volume={40} handleVolumeDelta={onVolumeDelta} />
        {renderAiDjIndicator(true, true)}
        {renderAiDjButton({ aiDjActive: false, isSpotifyClient: false, onPlayAiDj })}
        {renderAiDjButton({ aiDjActive: true, isSpotifyClient: false, onPlayAiDj })}
        {renderJamActionBar({
          jamSession: { active: true, guest_count: 3, is_host: true },
          onOpenJamModal,
          onEndJam,
          onEnterTvMode,
        })}
        {renderJamActionBar({
          jamSession: { active: false },
          onOpenJamModal,
          onEnterTvMode,
        })}
        <ConnectBanner
          status={makeStatus()}
          fsmState="error"
          deviceScope="remote"
          remoteDeviceName="Speaker"
          onSwitchToDeck={onSwitchToDeck}
          switchingToDeck={false}
        />
        {renderNowPlayingProgress({
          track: { ...baseTrack, duration_ms: 0, media_type: "dj_interlude" },
          aiDjSpeaking: true,
          currentPositionMs: 10000,
          clockController: null as unknown as PlaybackClockController,
          handleSeekDelta: onSeekDelta,
        })}
      </div>,
    );

    expect(screen.getByTestId("audio-badge-key").textContent).toContain("8A");
    expect(screen.getByTestId("current-chapter-label").textContent).toContain("Body");
    const rows = screen.getAllByTestId("chapter-row");
    fireEvent.click(rows[2]);
    expect(onSeekPlayback).toHaveBeenCalledWith(120000);
    fireEvent.click(screen.getByTestId("chapters-toggle-btn"));
    expect(onToggleExpanded).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Rewind 15s"));
    fireEvent.click(screen.getByLabelText("Forward 15s"));
    expect(onSeekDelta).toHaveBeenCalledWith(-15);
    expect(onSeekDelta).toHaveBeenCalledWith(15);
    expect(screen.getByLabelText("Pause")).toBeTruthy();
    expect(screen.getByLabelText("Unlike")).toBeTruthy();
    expect(screen.getByText("Playback speed requires Official Spotify Client")).toBeTruthy();
    expect(screen.getByText("AI DJ Speaking...")).toBeTruthy();
    expect(screen.getByText("Requires Official Spotify Client")).toBeTruthy();
    expect(screen.getByTestId("now-playing-jam-pill").textContent).toContain("3");
    expect(screen.getByTestId("now-playing-end-jam-btn")).toBeTruthy();
    expect(screen.getByTestId("now-playing-start-jam-btn")).toBeTruthy();
    expect(screen.queryByTestId("now-playing-switch-to-deck-btn")).toBeNull();
    expect(screen.getByTestId("dj-interlude-progress-bar")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Volume Down"));
    fireEvent.click(screen.getByLabelText("Volume Up"));
    const slider = screen.getByLabelText("Volume");
    Object.defineProperty(slider, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 0, top: 0, height: 10, right: 0, bottom: 10 }),
      configurable: true,
    });
    fireEvent.click(slider, { clientX: 50 });
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyDown(slider, { key: "ArrowUp" });

    const dirHandler = gamepadDirHandlers.get("Volume");
    expect(dirHandler).toBeDefined();
    expect(dirHandler?.({ detail: { button: 11 }, preventDefault: vi.fn(), stopPropagation: vi.fn() })).toBe(true);
    expect(dirHandler?.({ detail: { button: 12 }, preventDefault: vi.fn(), stopPropagation: vi.fn() })).toBe(true);
    expect(dirHandler?.({ detail: { button: 9 } })).toBe(false);

    expect(resolveIsLossless(null)).toBe(false);
    expect(resolveIsLossless({ stream_info: { is_lossless_rate: true } } as unknown as StatusResponse)).toBe(true);
    expect(resolveIsLossless(makeStatus({ audio_stream_info: { is_lossless_rate: true } as StatusResponse["audio_stream_info"] }))).toBe(true);
  });
});

describe("leafOverlayR14Gap50 — PocketModeOverlay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    delete (window as unknown as { FocusNavController?: unknown }).FocusNavController;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("handles pointer capture errors, foreign pointers, pointerLeave, double-click/contextMenu, repeat keys, and active toggle", () => {
    let onDown: ((btn: number) => void) | null = null;
    let onUp: ((btn: number) => void) | null = null;
    (window as unknown as { FocusNavController: unknown }).FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
            onDown = cb;
            return vi.fn();
          },
          RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
            onUp = cb;
            return vi.fn();
          },
        },
      ],
    };

    const onUnlock = vi.fn();
    const { rerender } = render(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={50} />);
    const overlay = screen.getByTestId("pocket-mode-overlay");

    // setPointerCapture & releasePointerCapture throw -> swallowed safely
    Object.defineProperty(overlay, "setPointerCapture", {
      value: () => { throw new Error("no capture"); },
      configurable: true,
    });
    Object.defineProperty(overlay, "releasePointerCapture", {
      value: () => { throw new Error("no release"); },
      configurable: true,
    });

    fireEvent.doubleClick(overlay);
    fireEvent.contextMenu(overlay);

    // Primary pointer down -> second foreign pointer ignored on down/up/leave
    fireEvent.pointerDown(overlay, { pointerId: 1 });
    fireEvent.pointerDown(overlay, { pointerId: 2 });
    fireEvent.pointerUp(overlay, { pointerId: 2 });
    fireEvent.pointerLeave(overlay, { pointerId: 2 });

    // Repeat/unrelated keydown and unrelated keyup
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "y", repeat: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "" }));
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "x" }));
      // Key Y up while pointer 1 still active -> does NOT stop hold
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Y" }));
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "Y" }));
      // Unrelated gamepad button ignored
      onDown?.(999);
      onUp?.(999);
    });

    // pointerLeave on active pointer stops hold
    fireEvent.pointerLeave(overlay, { pointerId: 1 });
    expect(onUnlock).not.toHaveBeenCalled();

    // Pointer up throws releasePointerCapture cleanly
    fireEvent.pointerDown(overlay, { pointerId: 4 });
    fireEvent.pointerUp(overlay, { pointerId: 4 });
    expect(onUnlock).not.toHaveBeenCalled();

    // Gamepad bumper release while Y key held does not cancel
    act(() => {
      onDown?.(GAMEPAD_BUTTON.BUMPER_LEFT);
      onDown?.(GAMEPAD_BUTTON.BUMPER_RIGHT);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Y" }));
      onUp?.(GAMEPAD_BUTTON.BUMPER_LEFT);
      vi.advanceTimersByTime(150);
    });
    // holdDurationMs=50 clamped to 100ms, so 150ms unlocks once
    expect(onUnlock).toHaveBeenCalledTimes(1);

    // Switching active -> false resets cleanly
    rerender(<PocketModeOverlay active={false} onUnlock={onUnlock} holdDurationMs={50} />);
    expect(screen.queryByTestId("pocket-mode-overlay")).toBeNull();
  });
});
