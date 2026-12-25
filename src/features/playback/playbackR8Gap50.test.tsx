import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  DevicesResponse,
  EngineSettings,
  FeatureStatus,
  SpotifyDevice,
  StatusResponse,
  SyncedLine,
  TrackMeta,
} from "../../contracts/types";
import type { PlaybackClockController } from "../../shared/hooks/usePlaybackClock";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const mock = createDeckyUiMock();
  return {
    ...mock,
    GamepadButton: { DIR_UP: 9, DIR_DOWN: 10, DIR_LEFT: 11, DIR_RIGHT: 12 },
    Dropdown: (props: {
      rgOptions?: { data: unknown; label?: string }[];
      onChange?: (opt: { data: unknown }) => void;
      disabled?: boolean;
      selectedOption?: unknown;
    }) => (
      <select
        data-testid="mock-dropdown"
        disabled={props.disabled}
        value={String(props.selectedOption ?? "")}
        onChange={(e) => {
          const val = e.target.value;
          props.onChange?.({ data: val === "bad" ? "bad" : Number(val) });
        }}
      >
        {(props.rgOptions ?? []).map((o) => (
          <option key={String(o.data)} value={String(o.data)}>
            {o.label ?? String(o.data)}
          </option>
        ))}
        <option value="bad">Bad</option>
        <option value="0">Zero</option>
      </select>
    ),
  };
});

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
}));

const mockRpc = vi.hoisted(() => ({
  getAudioFeatures: vi.fn(),
  getTrackCanvas: vi.fn(),
  enterPocketMode: vi.fn(),
  getDevices: vi.fn(),
  pullPlaybackToDeck: vi.fn(),
  startSpotifyClient: vi.fn(),
  startLibrespot: vi.fn(),
  transferPlayback: vi.fn(),
  setDeviceVolume: vi.fn(),
  getStatus: vi.fn(),
  sendWolPacket: vi.fn(),
  checkWolHostStatus: vi.fn(),
  setSetting: vi.fn(),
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

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src }: { src?: string }) => <div data-testid="deckify-img" data-src={src} />,
}));

import {
  AudioFeaturesBadgesRow,
  ConnectBanner,
  PodcastChaptersSection,
  VolumeBar,
  extractSpotifyTrackId,
  parsePodcastChapters,
  renderAiDjButton,
  renderAiDjIndicator,
  renderJamActionBar,
  renderNowPlayingProgress,
  renderSpokenSpeedDropdown,
  renderTransportRow,
  useTrackAudioFeatures,
} from "./NowPlayingControlsLeaf";
import { NowPlayingTab, ProgressScrubBar } from "./NowPlayingTab";
import {
  DevicesTab,
  canControlVolume,
  getDeviceTypeIcon,
  getEngineBadgeLabel,
  isLocalDevice,
  parseWolHosts,
} from "./DevicesTab";
import { LyricsTab } from "./LyricsTab";

function makeTrack(overrides: Partial<TrackMeta> = {}): TrackMeta {
  return {
    id: "4uLU6hMCjMI75M1A2tKUQC", name: "Test Track", artist: "Test Artist",
    album: "Test Album", duration_ms: 180000, uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
    ...overrides,
  };
}

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    authenticated: true, librespot_running: true, play_state: "playing",
    track: makeTrack(), position_ms: 30000, is_playing: true, volume: 50,
    repeat_state: "off", shuffle_state: false, is_liked: false,
    audio_backend: "librespot", device_scope: "local",
    ...overrides,
  };
}

function makeDevice(overrides: Partial<SpotifyDevice> = {}): SpotifyDevice {
  return {
    id: "dev-1", is_active: false, is_restricted: false,
    name: "Remote Speaker", type: "Speaker", volume_percent: 50, supports_volume: true,
    ...overrides,
  };
}

function makeDevicesResponse(overrides: Partial<DevicesResponse> = {}): DevicesResponse {
  return {
    ok: true, devices: [], local_device_name: "Deckify", local_hostname: "steamdeck",
    local_hardware_label: "Steam Deck", audio_backend: "librespot",
    engine_running: true, engine_sleeping: false,
    ...overrides,
  };
}

function makeFeatureStatus(overrides: Partial<FeatureStatus> = {}): FeatureStatus {
  return {
    feature_id: "romanize", label: "CJK Lyrics Romanization",
    enabled: false, running: false, quarantined: false, last_error: null,
    ...overrides,
  };
}

function makeClockController(initialMs = 0): PlaybackClockController & { emit: (ms: number) => void } {
  let pos = initialMs;
  const listeners = new Set<() => void>();
  return {
    get positionMs() { return pos; },
    isPlaying: true, durationMs: 180000, syncFromStatus: vi.fn(),
    subscribe: (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    destroy: vi.fn(),
    emit: (ms: number) => { pos = ms; listeners.forEach((cb) => cb()); },
  } as unknown as PlaybackClockController & { emit: (ms: number) => void };
}

describe("NowPlayingControlsLeaf R8 gaps", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.getAudioFeatures.mockResolvedValue({ features: {} });
  });

  it("parses out-of-order chapters, rejects invalid timestamps/empty labels, and trims track ids", () => {
    const desc = [
      "2:00 Second",
      "0:00 First",
      "0:00 Duplicate First",
      "1:02:65 Bad Three Part Sec",
      "1:65:00 Bad Three Part Min",
      "5:00 Out Of Bounds",
      "1:00 Third",
    ].join("\n");
    const chapters = parsePodcastChapters(desc, 200000);
    expect(chapters.map((c) => c.label)).toEqual(["First", "Third", "Second"]);
    expect(parsePodcastChapters("0:00 Only One\n1:00   ", 200000)).toEqual([]);

    expect(extractSpotifyTrackId(makeTrack({ id: "  4uLU6hMCjMI75M1A2tKUQC  " }))).toBe("4uLU6hMCjMI75M1A2tKUQC");
    expect(extractSpotifyTrackId(makeTrack({ id: "", uri: "spotify:track:short" }))).toBeNull();
    expect(extractSpotifyTrackId(makeTrack({ id: "", uri: "  spotify:track:4uLU6hMCjMI75M1A2tKUQC  " }))).toBe(
      "4uLU6hMCjMI75M1A2tKUQC",
    );
  });

  it("handles useTrackAudioFeatures missing entry and unmount cancellation", async () => {
    let resolveDeferred: ((v: { features: Record<string, { bpm: number }> }) => void) | undefined;
    mockRpc.getAudioFeatures.mockReturnValueOnce(
      new Promise((res) => {
        resolveDeferred = res;
      }),
    );
    const { result, unmount } = renderHook(() =>
      useTrackAudioFeatures("4uLU6hMCjMI75M1A2tKUQC", true, false, true),
    );
    unmount();
    await act(async () => {
      resolveDeferred?.({ features: { "4uLU6hMCjMI75M1A2tKUQC": { bpm: 123 } } });
    });
    expect(result.current).toBeNull();

    mockRpc.getAudioFeatures.mockResolvedValueOnce({ features: undefined });
    const { result: r2 } = renderHook(() =>
      useTrackAudioFeatures("4uLU6hMCjMI75M1A2tKUQC", true, false, false),
    );
    await waitFor(() => expect(r2.current).toBeNull());
  });

  it("covers AudioFeaturesBadgesRow invalid/partial states and PodcastChaptersSection collapsed/hidden", () => {
    const onToggle = vi.fn();
    const { container, rerender } = render(
      <>
        <AudioFeaturesBadgesRow
          feature={{ bpm: 0, energy: -0.5, key_standard: "   ", key_camelot: "" }}
          keyFormat="standard"
        />
        <PodcastChaptersSection
          chapters={[{ startMs: 0, label: "Only", timestampLabel: "0:00" }]}
          positionMs={0}
          expanded={false}
          onToggleExpanded={onToggle}
        />
      </>,
    );
    expect(container.innerHTML).toBe("");

    rerender(
      <>
        <AudioFeaturesBadgesRow feature={{ bpm: 128, energy: null, key_standard: "Am" }} keyFormat="standard" />
        <PodcastChaptersSection
          chapters={[
            { startMs: 0, label: "Intro", timestampLabel: "0:00" },
            { startMs: 60000, label: "Body", timestampLabel: "1:00" },
          ]}
          positionMs={1000}
          expanded={false}
          onToggleExpanded={onToggle}
        />
      </>,
    );
    expect(screen.getByTestId("audio-badge-bpm")).toBeTruthy();
    expect(screen.queryByTestId("audio-badge-energy")).toBeNull();
    expect(screen.getByTestId("audio-badge-key").textContent).toContain("Am");
    expect(screen.getByTestId("current-chapter-label").textContent).toContain("Intro");
    expect(screen.queryAllByTestId("chapter-row")).toHaveLength(0);
  });

  it("covers music transport row, speed dropdown validation, VolumeBar click/gamepad, AI DJ, Jam, ConnectBanner, progress", () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onShuffle = vi.fn();
    const onOpenActions = vi.fn();
    const onSelectSpeed = vi.fn();
    const onVolumeDelta = vi.fn();
    const onEndJam = vi.fn();

    render(
      <div>
        {renderTransportRow({
          isSpoken: false,
          isPlaying: false,
          status: makeStatus({ repeat_state: "off", shuffle_state: false, is_liked: false }),
          track: makeTrack(),
          handlePlayPause: vi.fn(),
          handleNext: onNext,
          handlePrev: onPrev,
          handleToggleRepeat: vi.fn(),
          handleToggleLike: vi.fn(),
          handleSeekDelta: vi.fn(),
          onSetShuffle: onShuffle,
          onOpenActions,
        })}
        {renderSpokenSpeedDropdown({ playbackSpeed: 1, disabled: false, onSelect: onSelectSpeed })}
        <VolumeBar volume={40} handleVolumeDelta={onVolumeDelta} />
        {renderAiDjIndicator(false, false)}
        {renderAiDjIndicator(true, false)}
        {renderAiDjButton({ aiDjActive: true, isSpotifyClient: true, onPlayAiDj: vi.fn() })}
        {renderJamActionBar({
          jamSession: { active: true, guest_count: 0, is_host: false },
          onEndJam,
        })}
        <ConnectBanner
          status={makeStatus()}
          fsmState="playing"
          deviceScope="remote"
          remoteDeviceName="Speaker"
          onSwitchToDeck={vi.fn()}
          switchingToDeck={true}
        />
        {renderNowPlayingProgress({
          track: null,
          aiDjSpeaking: false,
          currentPositionMs: 0,
          handleSeekDelta: vi.fn(),
        })}
      </div>,
    );

    fireEvent.click(screen.getByLabelText("Previous"));
    fireEvent.click(screen.getByLabelText("Next"));
    fireEvent.click(screen.getByLabelText("Shuffle"));
    fireEvent.click(screen.getByLabelText("Add to Playlist"));
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onShuffle).toHaveBeenCalledWith(true);
    expect(onOpenActions).toHaveBeenCalledTimes(1);

    const dd = screen.getByTestId("mock-dropdown");
    fireEvent.change(dd, { target: { value: "bad" } });
    fireEvent.change(dd, { target: { value: "0" } });
    expect(onSelectSpeed).not.toHaveBeenCalled();
    fireEvent.change(dd, { target: { value: "1.5" } });
    expect(onSelectSpeed).toHaveBeenCalledWith(1.5);

    const slider = screen.getByLabelText("Volume");
    Object.defineProperty(slider, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 100, top: 0, height: 10, right: 100, bottom: 10 }),
      configurable: true,
    });
    fireEvent.click(slider, { clientX: 75 });
    expect(onVolumeDelta).toHaveBeenCalledWith(35);

    Object.defineProperty(slider, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 0, top: 0, height: 10, right: 0, bottom: 10 }),
      configurable: true,
    });
    fireEvent.click(slider, { clientX: 50 });

    expect(screen.getByTestId("ai-dj-indicator").textContent).toBe("AI DJ Active");
    expect(screen.queryByText("Requires Official Spotify Client")).toBeNull();
    expect(screen.getByTestId("now-playing-jam-pill").textContent).toContain("Jam Active");
    expect(screen.queryByTestId("now-playing-end-jam-btn")).toBeNull();
    expect(screen.getByTestId("now-playing-switch-to-deck-btn").textContent).toContain("Switching");
  });
});

describe("NowPlayingTab R8 gaps", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.getAudioFeatures.mockResolvedValue({ features: {} });
    mockRpc.getTrackCanvas.mockResolvedValue({ ok: true, canvas_url: "https://cdn.example/canvas.mp4" });
    mockRpc.enterPocketMode.mockResolvedValue({ ok: true });
  });

  it("handles ProgressScrubBar pointer drag, cancel, right-click ignore, capture errors, and fallback seek", () => {
    const onSeekDelta = vi.fn();
    render(
      <ProgressScrubBar
        durationMs={100000}
        currentPositionMs={20000}
        handleSeekDelta={onSeekDelta}
        chapters={[{ startMs: 0 }, { startMs: 50000 }] as unknown as { startMs: number; label: string; timestampLabel: string }[]}
      />,
    );

    const slider = screen.getByRole("slider", { name: "Seek" });
    Object.defineProperty(slider, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 200, top: 0, height: 20, right: 200, bottom: 20 }),
      configurable: true,
    });
    (slider as unknown as { setPointerCapture: () => void }).setPointerCapture = () => {
      throw new Error("unsupported");
    };
    (slider as unknown as { releasePointerCapture: () => void }).releasePointerCapture = () => {
      throw new Error("unsupported");
    };

    fireEvent.pointerDown(slider, { pointerType: "mouse", button: 2, clientX: 100 });
    fireEvent.pointerDown(slider, { pointerType: "mouse", button: 0, pointerId: 1, clientX: 100 });
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 150 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 160 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 160 });
    expect(onSeekDelta).toHaveBeenCalledWith(60);

    // Click immediately after drag is suppressed
    fireEvent.click(slider, { clientX: 50 });
    expect(onSeekDelta).toHaveBeenCalledTimes(1);

    // Cancel path
    fireEvent.pointerDown(slider, { pointerType: "touch", pointerId: 3, clientX: 40 });
    fireEvent.pointerCancel(window, { pointerId: 3 });

    // Keyboard & focus
    const focusable = screen.getByLabelText("Seek Playback");
    fireEvent.focus(focusable);
    fireEvent.keyDown(focusable, { key: "ArrowRight" });
    fireEvent.keyDown(focusable, { key: "ArrowLeft" });
    fireEvent.keyDown(focusable, { key: "Enter" });
    fireEvent.blur(focusable);
    expect(screen.getAllByTestId("chapter-marker")).toHaveLength(2);
  });

  it("handles canvas error fallback, non-https canvas ignored, and PocketModeLaunchButton event", async () => {
    const dispatchSpy = vi.spyOn(window, "dispatchEvent");
    const status = makeStatus({
      track: makeTrack({ artwork_url: "https://i.scdn.co/art.jpg" }),
      settings: { canvas_enabled: true } as EngineSettings,
    });
    const { rerender } = render(
      <NowPlayingTab
        status={status}
        currentPositionMs={10000}
        handlePlayPause={vi.fn()}
        handleNext={vi.fn()}
        handlePrev={vi.fn()}
        handleToggleRepeat={vi.fn()}
        handleToggleLike={vi.fn()}
        handleSeekDelta={vi.fn()}
        handleVolumeDelta={vi.fn()}
        onSetShuffle={vi.fn()}
      />,
    );

    const video = await screen.findByTestId("now-playing-canvas-video");
    fireEvent.error(video);
    await waitFor(() => expect(screen.getByTestId("deckify-img")).toBeTruthy());

    fireEvent.click(screen.getByTestId("now-playing-pocket-mode-btn"));
    expect(mockRpc.enterPocketMode).toHaveBeenCalledWith(false);
    expect(dispatchSpy).toHaveBeenCalledWith(expect.objectContaining({ type: "deckify:pocket_mode_toggle" }));

    mockRpc.getTrackCanvas.mockResolvedValueOnce({ ok: true, canvas_url: "http://insecure.example/v.mp4" });
    rerender(
      <NowPlayingTab
        status={makeStatus({
          track: makeTrack({ id: "5uLU6hMCjMI75M1A2tKUQC", uri: "spotify:track:5uLU6hMCjMI75M1A2tKUQC", artwork_url: null }),
          settings: { canvas_enabled: true, audio_features_badges_enabled: false } as EngineSettings,
        })}
        currentPositionMs={0}
        handlePlayPause={vi.fn()}
        handleNext={vi.fn()}
        handlePrev={vi.fn()}
        handleToggleRepeat={vi.fn()}
        handleToggleLike={vi.fn()}
        handleSeekDelta={vi.fn()}
        handleVolumeDelta={vi.fn()}
        onSetShuffle={vi.fn()}
      />,
    );
    await waitFor(() => expect(mockRpc.getTrackCanvas).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("now-playing-canvas-video")).toBeNull();
    dispatchSpy.mockRestore();
  });
});

describe("DevicesTab R8 gaps", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers icon mapping, engine badge labels, local device matching, volume eligibility, and parseWolHosts", () => {
    for (const type of ["GameConsole", "Computer", "Smartphone", "Tablet", "Speaker", "AVR", "CastAudio", "AudioDongle", "TV", "STB", "CastVideo", "Automobile", "Other"]) {
      expect(getDeviceTypeIcon(type, false)).toBeTruthy();
    }
    expect(getEngineBadgeLabel("spotify_client")).toBe("Spotify Client");
    expect(getEngineBadgeLabel("spotifyd")).toBe("spotifyd");
    expect(getEngineBadgeLabel("librespot")).toBe("librespot");
    expect(getEngineBadgeLabel(undefined)).toBe("librespot");

    expect(isLocalDevice(makeDevice({ name: "" }), "Deckify")).toBe(false);
    expect(isLocalDevice(makeDevice({ name: "SteamDeck" }), "Other", "steamdeck")).toBe(true);
    expect(isLocalDevice(makeDevice({ name: "Deckify" }), "Other")).toBe(true);
    expect(canControlVolume(makeDevice({ volume_percent: null }))).toBe(false);
    expect(canControlVolume(makeDevice({ is_restricted: true }))).toBe(false);
    expect(canControlVolume(makeDevice({ supports_volume: false }))).toBe(false);
    expect(canControlVolume(makeDevice())).toBe(true);

    expect(parseWolHosts("invalid")).toEqual([]);
    expect(
      parseWolHosts([
        null,
        { mac: "bad-mac", name: "Bad" },
        { mac: "AA:BB:CC:DD:EE:FF", name: "  ", broadcast_ip: "999.0.0.1", port: 99999, check_port: 0 },
      ]),
    ).toEqual([
      {
        id: undefined,
        name: "AA:BB:CC:DD:EE:FF",
        mac: "AA:BB:CC:DD:EE:FF",
        broadcast_ip: "255.255.255.255",
        port: 9,
        host: undefined,
        check_port: 22,
      },
    ]);
  });

  it("handles getDevices failure, wake/pull/transfer failures, no-remote-devices state, and debounced volume revert", async () => {
    const showToast = vi.fn();
    mockRpc.getDevices.mockResolvedValueOnce({ ok: false });
    mockRpc.getStatus.mockResolvedValueOnce({ settings: { wol_hosts: [] } });
    const { rerender } = render(<DevicesTab showToast={showToast} />);
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Could not load Spotify Connect devices")),
    );

    mockRpc.getDevices.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getAllByText("Refresh")[0]);
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));

    // Empty devices -> wake spotify_client fails
    mockRpc.getDevices.mockResolvedValueOnce(makeDevicesResponse({ audio_backend: "spotify_client", devices: [] }));
    mockRpc.startSpotifyClient.mockResolvedValueOnce({ ok: false, error: "Client missing" });
    mockRpc.getDevices.mockResolvedValueOnce(makeDevicesResponse({ audio_backend: "spotify_client", devices: [] }));
    fireEvent.click(screen.getAllByText("Refresh")[0]);
    await waitFor(() => expect(screen.getByText("Wake Local Engine")).toBeTruthy());
    fireEvent.click(screen.getByText("Wake Local Engine"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Client missing"));

    // Local device only -> renders no-remote-devices-message and pull CTA when sleeping
    const localResp = makeDevicesResponse({
      devices: [makeDevice({ id: "local", name: "Deckify", is_active: false, volume_percent: 60 })],
      engine_sleeping: true,
    });
    mockRpc.getDevices.mockResolvedValueOnce(localResp).mockResolvedValueOnce(localResp);
    mockRpc.pullPlaybackToDeck.mockRejectedValueOnce(new Error("pull err"));
    fireEvent.click(screen.getAllByText("Refresh")[0]);
    await waitFor(() => expect(screen.getByTestId("no-remote-devices-message")).toBeTruthy());
    fireEvent.click(screen.getByText("Pull Playback to Steam Deck"));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Could not pull playback to Steam Deck")),
    );

    // Debounced volume failure reverts and toasts
    vi.useFakeTimers();
    mockRpc.setDeviceVolume.mockRejectedValueOnce(new Error("vol err"));
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "80" } });
    fireEvent.change(slider, { target: { value: "85" } });
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(mockRpc.setDeviceVolume).toHaveBeenCalledTimes(1);
    expect(mockRpc.setDeviceVolume).toHaveBeenCalledWith("local", 85);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Failed to adjust device volume"));

    rerender(
      <DevicesTab
        showToast={showToast}
        jamSession={{ active: true, guest_count: 0, is_host: false }}
      />,
    );
    expect(screen.getByTestId("devices-jam-pill").textContent).toContain("Jam Active");
    expect(screen.queryByTestId("devices-end-jam-btn")).toBeNull();
  });

  it("handles WOL host wake/check errors, missing host IP, and online/offline status pills", async () => {
    const showToast = vi.fn();
    mockRpc.getDevices.mockResolvedValue(makeDevicesResponse());
    mockRpc.sendWolPacket.mockResolvedValueOnce({ ok: false, error: "Send fail" });
    mockRpc.checkWolHostStatus
      .mockResolvedValueOnce({ ok: true, reachable: true })
      .mockResolvedValueOnce({ ok: true, reachable: false })
      .mockResolvedValueOnce({ ok: false, error: "Check fail" });

    render(
      <DevicesTab
        showToast={showToast}
        wolHosts={[
          { id: "h1", name: "NoIP", mac: "AA:BB:CC:DD:EE:01", broadcast_ip: "255.255.255.255", port: 9 },
          { id: "h2", name: "PC", mac: "AA:BB:CC:DD:EE:02", broadcast_ip: "192.168.1.255", port: 9, check_port: 22 },
        ]}
      />,
    );

    await waitFor(() => expect(screen.getByTestId("wol-host-row-h1")).toBeTruthy());
    fireEvent.click(screen.getByTestId("wol-wake-btn-h1"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Send fail"));

    fireEvent.click(screen.getByTestId("wol-check-btn-h1"));
    expect(showToast).toHaveBeenCalledWith("No host or IP configured for NoIP");

    fireEvent.click(screen.getByTestId("wol-check-btn-h2"));
    await waitFor(() => expect(screen.getByTestId("wol-host-status-h2").textContent).toBe("Online"));

    fireEvent.click(screen.getByTestId("wol-check-btn-h2"));
    await waitFor(() => expect(screen.getByTestId("wol-host-status-h2").textContent).toBe("Offline"));

    fireEvent.click(screen.getByTestId("wol-check-btn-h2"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Check fail"));
  });
});

describe("LyricsTab R8 gaps", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
  });

  it("covers karaoke word states, clockController sync, sink latency clamping, and dual+translation", () => {
    const clock = makeClockController(1700);
    const synced: SyncedLine[] = [
      {
        time_ms: 1000,
        text: "Hello World",
        romanized: "he-lo",
        words: [
          { start_ms: 1000, duration_ms: 100, text: "Done " },
          { start_ms: 1100, duration_ms: 200, text: "Act" },
          { start_ms: 1150, duration_ms: 0, text: "ZeroDur" },
          { start_ms: 2000, duration_ms: 300, text: "Next" },
        ],
        translation: "Hallo Welt",
      } as SyncedLine,
    ];
    const onSeek = vi.fn();
    const { rerender } = render(
      <LyricsTab
        trackName="Song"
        artistName="Art"
        clockController={clock}
        handleNextLyricsSource={vi.fn()}
        loadingLyrics={false}
        syncedLyrics={synced}
        currentLineIndex={0}
        onSeekPlayback={onSeek}
        trackOffsetMs={0}
        sinkLatencyOffsetMs={999}
        romanizeEnabled={true}
        romanizeDisplayStyle="dual"
        karaokeEnabled={true}
        translationEnabled={true}
      />,
    );
    expect(screen.getAllByTestId("klyric-word")).toHaveLength(4);
    expect(screen.getByTestId("tlyric-line").textContent).toBe("Hallo Welt");

    fireEvent.click(screen.getByTestId("tlyric-line"));
    // sinkLatency clamped to 500 -> 1000 + 0 + 500 = 1500
    expect(onSeek).toHaveBeenCalledWith(1500);

    // romanized_only with translation still renders both
    rerender(
      <LyricsTab
        trackName="Song"
        artistName="Art"
        clockController={clock}
        handleNextLyricsSource={vi.fn()}
        loadingLyrics={false}
        syncedLyrics={synced}
        currentLineIndex={0}
        onSeekPlayback={onSeek}
        trackOffsetMs={-500}
        sinkLatencyOffsetMs={Number.NaN}
        romanizeEnabled={true}
        romanizeDisplayStyle="romanized_only"
        karaokeEnabled={true}
        translationEnabled={true}
      />,
    );
    expect(screen.getByText("he-lo")).toBeTruthy();
    expect(screen.getByTestId("tlyric-line")).toBeTruthy();
  });

  it("covers local karaoke/translation toggles, hidden romanize toggle, plain lyrics without romanize, and abortable action error", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failingNext = vi.fn().mockRejectedValue(new Error("source boom"));
    const failingSelect = vi.fn().mockRejectedValue(new Error("select boom"));

    render(
      <LyricsTab
        trackName="Plain Song"
        artistName="Plain Artist"
        lyricsSource="LRCLIB"
        handleNextLyricsSource={failingNext}
        onSelectLyricsSource={failingSelect}
        loadingLyrics={false}
        syncedLyrics={[]}
        plainLyrics={"Line one\nLine two"}
        currentLineIndex={-1}
        onSeekPlayback={vi.fn()}
        trackOffsetMs={500}
        featureStatuses={[makeFeatureStatus({ feature_id: "romanize", enabled: false })]}
      />,
    );

    expect(screen.queryByText("Romanize")).toBeNull();
    expect(screen.getAllByText("+0.5s").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Line one/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("lyrics-karaoke-toggle"));
    fireEvent.click(screen.getByTestId("lyrics-translation-toggle"));
    expect(mockRpc.setSetting).toHaveBeenCalledWith("lyrics_karaoke_enabled", false);
    expect(mockRpc.setSetting).toHaveBeenCalledWith("lyrics_translation_enabled", true);

    fireEvent.click(screen.getByText("Try Next Source"));
    await waitFor(() => expect(errSpy).toHaveBeenCalledWith("[Deckify LyricsTab] Next lyrics source error:", expect.any(Error)));

    fireEvent.click(screen.getByText("NetEase"));
    await waitFor(() => expect(errSpy).toHaveBeenCalledWith("[Deckify LyricsTab] Select lyrics source error:", expect.any(Error)));

    errSpy.mockRestore();
  });
});
