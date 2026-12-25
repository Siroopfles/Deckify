import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  DevicesResponse,
  JamSessionStatus,
  SpotifyDevice,
  StatusResponse,
  TrackItem,
  TrackMeta,
} from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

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
          props.onChange?.({ data: Number(e.target.value) });
        }}
      >
        {(props.rgOptions ?? []).map((o) => (
          <option key={String(o.data)} value={String(o.data)}>
            {o.label ?? String(o.data)}
          </option>
        ))}
      </select>
    ),
    SliderField: (props: {
      label?: string;
      value?: number;
      min?: number;
      max?: number;
      onChange?: (val: number) => void;
    }) => (
      <label>
        <span>{props.label}</span>
        <input
          data-testid="mock-slider"
          type="range"
          min={props.min ?? 0}
          max={props.max ?? 100}
          value={props.value ?? 0}
          onChange={(e) => props.onChange?.(Number(e.target.value))}
        />
      </label>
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
  DeckifyImage: ({ src }: { src?: string }) => <div data-testid="deckify-img" data-src={src ?? ""} />,
}));

const mockScrollToIndex = vi.hoisted(() => vi.fn());

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(
      (
        props: {
          items: TrackItem[];
          getItemKey?: (item: TrackItem, idx: number) => string | number;
          renderItem: (item: TrackItem, idx: number, focused: boolean) => React.ReactNode;
          onGamepadDirection?: React.DOMAttributes<HTMLDivElement>["onKeyDown"];
        },
        ref: React.ForwardedRef<{ scrollToIndex: (idx: number, opts?: unknown) => void }>,
      ) => {
        React.useImperativeHandle(ref, () => ({
          scrollToIndex: mockScrollToIndex,
        }));
        return (
          <div data-testid="virtual-list" onKeyDown={props.onGamepadDirection}>
            {props.items.map((item, idx) => (
              <div key={String(props.getItemKey ? props.getItemKey(item, idx) : idx)}>
                {props.renderItem(item, idx, false)}
              </div>
            ))}
          </div>
        );
      },
    ),
  };
});

import { NowPlayingTab, ProgressScrubBar, type NowPlayingTabProps } from "./NowPlayingTab";
import {
  DevicesTab,
  canControlVolume,
  getDeviceTypeIcon,
  getEngineBadgeLabel,
  isLocalDevice,
  parseWolHosts,
  type WolHostEntry,
} from "./DevicesTab";
import { QueueTab, escapeCssAttrValue } from "./QueueTab";

function makeTrack(overrides: Partial<TrackMeta> = {}): TrackMeta {
  return {
    id: "4uLU6hMCjMI75M1A2tKUQC",
    name: "Midnight Track",
    artist: "Night Artist",
    album: "Night Album",
    duration_ms: 200000,
    uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
    media_type: "track",
    ...overrides,
  };
}

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    authenticated: true,
    running: true,
    librespot_running: false,
    spotify_client_running: true,
    play_state: "playing",
    track: null,
    track_meta: makeTrack(),
    position_ms: 40000,
    is_playing: true,
    volume: 65,
    shuffle_state: false,
    repeat_state: "off",
    is_liked: false,
    audio_backend: "spotify_client",
    playback_speed: 1.0,
    ...overrides,
  };
}

function makeNowPlayingProps(overrides: Partial<NowPlayingTabProps> = {}): NowPlayingTabProps {
  return {
    status: makeStatus(),
    currentPositionMs: 40000,
    handlePlayPause: vi.fn(),
    handleNext: vi.fn(),
    handlePrev: vi.fn(),
    handleToggleRepeat: vi.fn(),
    handleToggleLike: vi.fn(),
    handleSeekDelta: vi.fn(),
    handleVolumeDelta: vi.fn(),
    onSetShuffle: vi.fn(),
    onSeekPlayback: vi.fn(),
    onOpenActions: vi.fn(),
    playbackSpeed: 1.0,
    onSetPlaybackSpeed: vi.fn(),
    ...overrides,
  };
}

function makeDevice(overrides: Partial<SpotifyDevice> = {}): SpotifyDevice {
  return {
    id: "dev-1",
    name: "Living Room Speaker",
    type: "Speaker",
    is_active: false,
    is_restricted: false,
    supports_volume: true,
    volume_percent: 50,
    ...overrides,
  };
}

function makeQueueTrack(overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id: "q1",
    name: "Queue Song 1",
    artist: "Artist 1",
    uri: "spotify:track:q1",
    duration_ms: 180000,
    is_liked: false,
    artwork_url: "https://i.scdn.co/image/q1",
    ...overrides,
  };
}

describe("NowPlayingTab R12 gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getAudioFeatures.mockResolvedValue({ ok: true, features: {} });
    mockRpc.getTrackCanvas.mockResolvedValue({ ok: false });
    mockRpc.enterPocketMode.mockResolvedValue({ ok: true });
    mockRpc.getStatus.mockResolvedValue({ settings: {} });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles ProgressScrubBar focus/blur, activate/cancel, key/gamepad, and zero duration", () => {
    const handleSeekDelta = vi.fn();
    const { container } = render(
      <ProgressScrubBar
        durationMs={0}
        currentPositionMs={0}
        handleSeekDelta={handleSeekDelta}
        chapters={[
          { startMs: 0, label: "Intro", timestampLabel: "0:00" },
          { startMs: 30000, label: "Main", timestampLabel: "0:30" },
        ]}
      />,
    );

    expect(screen.queryAllByTestId("chapter-marker")).toHaveLength(0);

    const focusable = container.querySelector('[aria-label="Seek Playback"]') as HTMLElement;
    expect(focusable).not.toBeNull();

    fireEvent.focus(focusable);
    expect(focusable.getAttribute("data-deckify-focused")).toBe("true");
    fireEvent.blur(focusable);
    expect(focusable.getAttribute("data-deckify-focused")).toBeNull();

    fireEvent.keyDown(focusable, { key: "Enter" });
    expect(handleSeekDelta).not.toHaveBeenCalled();

    fireEvent.keyDown(focusable, { key: "ArrowRight" });
    fireEvent.keyDown(focusable, { key: "ArrowLeft" });
    expect(handleSeekDelta).toHaveBeenCalledTimes(2);
    expect(handleSeekDelta.mock.calls[0][0]).toBeGreaterThan(0);
    expect(handleSeekDelta.mock.calls[1][0]).toBeLessThan(0);
  });

  it("handles ProgressScrubBar pointer drag, pointerId mismatch, capture error, cancel, and fallback seek", () => {
    const handleSeekDelta = vi.fn();
    const { unmount } = render(
      <ProgressScrubBar
        durationMs={100000}
        currentPositionMs={20000}
        handleSeekDelta={handleSeekDelta}
        chapters={[
          { startMs: 0, label: "Intro", timestampLabel: "0:00" },
          { startMs: 50000, label: "Mid", timestampLabel: "0:50" },
        ]}
      />,
    );

    expect(screen.getAllByTestId("chapter-marker")).toHaveLength(2);

    const slider = screen.getByRole("slider", { name: "Seek" });
    Object.defineProperty(slider, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ left: 0, width: 200, top: 0, height: 20, right: 200, bottom: 20 }),
    });
    Object.defineProperty(slider, "setPointerCapture", {
      configurable: true,
      value: () => {
        throw new Error("capture unsupported");
      },
    });
    Object.defineProperty(slider, "releasePointerCapture", {
      configurable: true,
      value: () => {
        throw new Error("release unsupported");
      },
    });

    // Right-click mouse ignored
    fireEvent.pointerDown(slider, { pointerType: "mouse", button: 2, clientX: 100, pointerId: 1 });
    expect(handleSeekDelta).not.toHaveBeenCalled();

    // Drag start -> mismatched pointer move/up/cancel ignored -> matching move/up commits
    fireEvent.pointerDown(slider, { pointerType: "mouse", button: 0, clientX: 40, pointerId: 7 });
    fireEvent(window, new MouseEvent("pointermove", { clientX: 180 }));
    fireEvent(
      window,
      Object.assign(new Event("pointermove"), { pointerId: 99, clientX: 190 }),
    );
    fireEvent(
      window,
      Object.assign(new Event("pointerup"), { pointerId: 99, clientX: 190 }),
    );
    expect(handleSeekDelta).not.toHaveBeenCalled();

    fireEvent(
      window,
      Object.assign(new Event("pointerup"), { pointerId: 7, clientX: 100 }),
    );
    // 100 / 200 * 100000 = 50000ms; delta from 20000ms = +30s
    expect(handleSeekDelta).toHaveBeenCalledWith(30);

    // Next click is suppressed after pointer drag
    fireEvent.click(slider, { clientX: 150 });
    expect(handleSeekDelta).toHaveBeenCalledTimes(1);

    // Direct click invokes fallback seekDelta
    fireEvent.click(slider, { clientX: 160 });
    expect(handleSeekDelta).toHaveBeenCalledTimes(2);
    expect(handleSeekDelta).toHaveBeenLastCalledWith(60);

    // Drag start -> matching pointercancel resets without seeking
    fireEvent.pointerDown(slider, { pointerType: "touch", button: 0, clientX: 20, pointerId: 5 });
    fireEvent(
      window,
      Object.assign(new Event("pointercancel"), { pointerId: 5 }),
    );
    expect(handleSeekDelta).toHaveBeenCalledTimes(2);

    // Drag with zero width returns early without committing
    Object.defineProperty(slider, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ left: 0, width: 0, top: 0, height: 20, right: 0, bottom: 20 }),
    });
    fireEvent.pointerDown(slider, { pointerType: "mouse", button: 0, clientX: 10, pointerId: 8 });
    fireEvent.click(slider, { clientX: 10 });
    expect(handleSeekDelta).toHaveBeenCalledTimes(2);

    unmount();
  });

  it("renders idle state when status is null and handles remote ConnectBanner + track fallbacks", () => {
    const { rerender } = render(<NowPlayingTab {...makeNowPlayingProps({ status: null })} />);
    expect(screen.getByText("Playback Idle")).not.toBeNull();
    expect(screen.getByText(/Start playing on Spotify/i)).not.toBeNull();

    rerender(
      <NowPlayingTab
        {...makeNowPlayingProps({
          status: makeStatus({
            track_meta: null,
            track: makeTrack({
              id: "fallback-1",
              name: "Fallback Track",
              artist: "Fallback Artist",
              image_url: "https://i.scdn.co/image/fallback",
              artwork_url: undefined,
            }),
            device_scope: "remote",
            device_name: undefined,
            active_device: {
              id: "r1",
              name: "Kitchen HomePod",
              type: "Speaker",
            },
            playback_speed: 1.5,
            settings: {
              audio_features_badges_enabled: false,
              audio_features_key_format: "camelot",
              audio_features_external_fallback: true,
            } as StatusResponse["settings"],
          }),
          playbackSpeed: undefined,
        })}
      />,
    );

    expect(screen.getByText("Fallback Track")).not.toBeNull();
    expect(screen.getByTestId("deckify-img").getAttribute("data-src")).toBe(
      "https://i.scdn.co/image/fallback",
    );
    expect(screen.getByText(/Kitchen HomePod/)).not.toBeNull();
  });

  it("handles canvas https video, onError fallback, rejection, and pocket mode launch rejection", async () => {
    mockRpc.getTrackCanvas.mockResolvedValueOnce({
      ok: true,
      canvas_url: "https://cdn.example.com/canvas.mp4",
    });
    mockRpc.enterPocketMode.mockRejectedValueOnce(new Error("rpc fail"));

    const pocketListener = vi.fn();
    window.addEventListener("deckify:pocket_mode_toggle", pocketListener);

    const { rerender } = render(
      <NowPlayingTab
        {...makeNowPlayingProps({
          status: makeStatus({
            settings: { canvas_enabled: true } as StatusResponse["settings"],
          }),
        })}
      />,
    );

    const video = await screen.findByTestId("now-playing-canvas-video");
    expect(video.getAttribute("src")).toBe("https://cdn.example.com/canvas.mp4");

    fireEvent.error(video);
    await waitFor(() => {
      expect(screen.queryByTestId("now-playing-canvas-video")).toBeNull();
    });

    fireEvent.click(screen.getByTestId("now-playing-pocket-mode-btn"));
    expect(mockRpc.enterPocketMode).toHaveBeenCalledWith(false);
    expect(pocketListener).toHaveBeenCalledTimes(1);

    // Non-https canvas ignored
    mockRpc.getTrackCanvas.mockResolvedValueOnce({
      ok: true,
      canvas_url: "http://insecure.example.com/canvas.mp4",
    });
    rerender(
      <NowPlayingTab
        {...makeNowPlayingProps({
          status: makeStatus({
            track_meta: makeTrack({ id: "t2", uri: "spotify:track:t2" }),
            settings: { canvas_enabled: true } as StatusResponse["settings"],
          }),
        })}
      />,
    );
    await waitFor(() => expect(mockRpc.getTrackCanvas).toHaveBeenCalledWith("spotify:track:t2"));
    expect(screen.queryByTestId("now-playing-canvas-video")).toBeNull();

    // Rejected canvas request handled silently
    mockRpc.getTrackCanvas.mockRejectedValueOnce(new Error("network"));
    rerender(
      <NowPlayingTab
        {...makeNowPlayingProps({
          status: makeStatus({
            track_meta: makeTrack({ id: "t3", uri: "spotify:track:t3" }),
            settings: { canvas_enabled: true } as StatusResponse["settings"],
          }),
        })}
      />,
    );
    await waitFor(() => expect(mockRpc.getTrackCanvas).toHaveBeenCalledWith("spotify:track:t3"));
    expect(screen.queryByTestId("now-playing-canvas-video")).toBeNull();

    window.removeEventListener("deckify:pocket_mode_toggle", pocketListener);
  });

  it("renders spoken podcast chapters, toggles expanded state, resets on track change, and updates speed", () => {
    const onSetPlaybackSpeed = vi.fn();
    const { rerender } = render(
      <NowPlayingTab
        {...makeNowPlayingProps({
          onSetPlaybackSpeed,
          status: makeStatus({
            track_meta: makeTrack({
              id: "ep1",
              uri: "spotify:episode:ep1",
              media_type: "episode",
              duration_ms: 600000,
              description: "00:00 Intro\n02:00 Deep Dive\n05:00 Wrap Up",
            } as unknown as TrackMeta),
          }),
        })}
      />,
    );

    expect(screen.getAllByTestId("chapter-marker")).toHaveLength(3);
    const speedDropdown = screen.getByTestId("mock-dropdown");
    fireEvent.change(speedDropdown, { target: { value: "1.5" } });
    expect(onSetPlaybackSpeed).toHaveBeenCalledWith(1.5);

    rerender(
      <NowPlayingTab
        {...makeNowPlayingProps({
          onSetPlaybackSpeed,
          status: makeStatus({
            track_meta: makeTrack({
              id: "ep2",
              uri: "spotify:episode:ep2",
              media_type: "episode",
              duration_ms: 600000,
              description: "not a chapter list",
            } as unknown as TrackMeta),
          }),
        })}
      />,
    );
    expect(screen.queryAllByTestId("chapter-marker")).toHaveLength(0);
  });
});

describe("DevicesTab R12 gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getStatus.mockResolvedValue({ settings: { wol_hosts: [] } });
    mockRpc.getDevices.mockResolvedValue({
      ok: true,
      devices: [],
      local_device_name: "Deckify",
      local_hardware_label: "Steam Deck",
      audio_backend: "librespot",
      engine_running: true,
      engine_sleeping: false,
    } satisfies DevicesResponse);
    mockRpc.pullPlaybackToDeck.mockResolvedValue({ ok: true });
    mockRpc.startSpotifyClient.mockResolvedValue({ ok: true });
    mockRpc.startLibrespot.mockResolvedValue({ ok: true });
    mockRpc.transferPlayback.mockResolvedValue({ ok: true });
    mockRpc.setDeviceVolume.mockResolvedValue({ ok: true });
    mockRpc.sendWolPacket.mockResolvedValue({ ok: true });
    mockRpc.checkWolHostStatus.mockResolvedValue({ ok: true, reachable: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers device helpers, volume eligibility, and WOL host parser edge cases", () => {
    expect(getDeviceTypeIcon("GameConsole", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Computer", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Smartphone", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Tablet", false)).toBeTruthy();
    expect(getDeviceTypeIcon("AVR", false)).toBeTruthy();
    expect(getDeviceTypeIcon("CastAudio", false)).toBeTruthy();
    expect(getDeviceTypeIcon("AudioDongle", false)).toBeTruthy();
    expect(getDeviceTypeIcon("STB", false)).toBeTruthy();
    expect(getDeviceTypeIcon("CastVideo", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Automobile", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Unknown", false)).toBeTruthy();
    expect(getDeviceTypeIcon("Unknown", true)).toBeTruthy();

    expect(getEngineBadgeLabel("spotify_client")).toBe("Spotify Client");
    expect(getEngineBadgeLabel("spotifyd")).toBe("spotifyd");
    expect(getEngineBadgeLabel("librespot")).toBe("librespot");
    expect(getEngineBadgeLabel(undefined)).toBe("librespot");

    expect(isLocalDevice(makeDevice({ name: "  " }), "Deck", "steamdeck")).toBe(false);
    expect(isLocalDevice(makeDevice({ name: "steamdeck" }), "Deck", "STEAMDECK")).toBe(true);
    expect(isLocalDevice(makeDevice({ name: "Deckify" }), "Other", "host")).toBe(true);
    expect(isLocalDevice(makeDevice({ name: "Phone" }), "Deck", "host")).toBe(false);

    expect(canControlVolume(makeDevice({ volume_percent: null }))).toBe(false);
    expect(canControlVolume(makeDevice({ is_restricted: true }))).toBe(false);
    expect(canControlVolume(makeDevice({ supports_volume: false }))).toBe(false);
    expect(canControlVolume(makeDevice({ volume_percent: 40 }))).toBe(true);

    expect(parseWolHosts("not-array")).toEqual([]);
    const parsed = parseWolHosts([
      null,
      42,
      { name: "Bad MAC", mac: "invalid" },
      { mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "999.1.1.1", port: 99999, check_port: 0 },
      {
        id: "pc-1",
        name: "Gaming PC",
        mac: "11-22-33-44-55-66",
        broadcast_ip: "192.168.1.255",
        port: 7,
        host: " 192.168.1.50 ",
        check_port: 443,
      },
    ]);
    expect(parsed).toEqual([
      {
        id: undefined,
        name: "AA:BB:CC:DD:EE:FF",
        mac: "AA:BB:CC:DD:EE:FF",
        broadcast_ip: "255.255.255.255",
        port: 9,
        host: undefined,
        check_port: 22,
      },
      {
        id: "pc-1",
        name: "Gaming PC",
        mac: "11-22-33-44-55-66",
        broadcast_ip: "192.168.1.255",
        port: 7,
        host: "192.168.1.50",
        check_port: 443,
      },
    ]);
  });

  it("handles Jam bar states for inactive, guest, and host sessions", async () => {
    const onOpenJamModal = vi.fn();
    const onEndJam = vi.fn();
    const { rerender } = render(
      <DevicesTab showToast={vi.fn()} wolHosts={[]} onOpenJamModal={onOpenJamModal} onEndJam={onEndJam} />,
    );

    const startBtn = await screen.findByTestId("devices-start-jam-btn");
    fireEvent.click(startBtn);
    expect(onOpenJamModal).toHaveBeenCalledTimes(1);

    const guestJam: JamSessionStatus = {
      active: true,
      is_host: false,
      guest_count: 0,
    };
    rerender(
      <DevicesTab
        showToast={vi.fn()}
        wolHosts={[]}
        jamSession={guestJam}
        onOpenJamModal={onOpenJamModal}
        onEndJam={onEndJam}
      />,
    );
    expect(screen.getByTestId("devices-jam-pill").textContent).toContain("Jam Active");
    expect(screen.queryByTestId("devices-end-jam-btn")).toBeNull();
    fireEvent.click(screen.getByTestId("devices-jam-pill"));
    expect(onOpenJamModal).toHaveBeenCalledTimes(2);

    const hostJam: JamSessionStatus = {
      active: true,
      is_host: true,
      guest_count: 3,
    };
    rerender(
      <DevicesTab
        showToast={vi.fn()}
        wolHosts={[]}
        jamSession={hostJam}
        onOpenJamModal={onOpenJamModal}
        onEndJam={onEndJam}
      />,
    );
    expect(screen.getByTestId("devices-jam-pill").textContent).toContain("Jam Active · 3");
    fireEvent.click(screen.getByTestId("devices-end-jam-btn"));
    expect(onEndJam).toHaveBeenCalledTimes(1);
  });

  it("handles getDevices errors, empty wake (spotify_client), and local-only message", async () => {
    const showToast = vi.fn();
    mockRpc.getDevices.mockResolvedValueOnce({
      ok: true,
      devices: [makeDevice({ id: "local-1", name: "Deckify", is_active: true })],
      local_device_name: "Deckify",
      local_hostname: "steamdeck",
      audio_backend: "spotify_client",
      engine_running: true,
      engine_sleeping: false,
    });

    render(<DevicesTab showToast={showToast} wolHosts={[]} />);

    expect(await screen.findByTestId("no-remote-devices-message")).not.toBeNull();
    expect(showToast).not.toHaveBeenCalled();

    // Now return empty devices with spotify_client and test wake failure
    mockRpc.getDevices.mockResolvedValue({
      ok: true,
      devices: [],
      audio_backend: "spotify_client",
      engine_running: false,
      engine_sleeping: true,
    });
    fireEvent.click(screen.getAllByRole("button", { name: /Refresh/i })[0]);
    const wakeBtn = await screen.findByRole("button", { name: "Wake Local Engine" });

    const nowSpy = vi.spyOn(Date, "now");
    let fakeNow = Date.now();
    nowSpy.mockImplementation(() => fakeNow);

    mockRpc.startSpotifyClient.mockResolvedValueOnce({ ok: false });
    fireEvent.click(wakeBtn);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Failed to wake local engine");
      expect((wakeBtn as HTMLButtonElement).disabled).toBe(false);
    });

    fakeNow += 200;
    mockRpc.startSpotifyClient.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getByRole("button", { name: "Wake Local Engine" }));
    await waitFor(() => expect(mockRpc.startSpotifyClient).toHaveBeenCalledTimes(2));
    nowSpy.mockRestore();

    // getDevices returning ok:false and rejecting
    mockRpc.getDevices.mockResolvedValueOnce({ ok: false, devices: [] });
    fireEvent.click(screen.getAllByRole("button", { name: /Refresh/i })[0]);
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Could not load Spotify Connect devices"));
    });

    const callsBeforeReject = mockRpc.getDevices.mock.calls.length;
    mockRpc.getDevices.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(screen.getAllByRole("button", { name: /Refresh/i })[0]);
    await waitFor(() => expect(mockRpc.getDevices).toHaveBeenCalledTimes(callsBeforeReject + 1));
  });

  it("handles transfer, pull playback, fixed volume, and debounced volume revert + unmount cleanup", async () => {
    vi.useFakeTimers();
    const showToast = vi.fn();
    mockRpc.getDevices.mockResolvedValue({
      ok: true,
      local_device_name: "Deckify",
      local_hardware_label: "Steam Deck",
      audio_backend: "librespot",
      engine_running: true,
      engine_sleeping: false,
      devices: [
        makeDevice({ id: "speaker-1", name: "AVR", type: "AVR", is_active: true, volume_percent: 40 }),
        makeDevice({ id: "fixed-1", name: "Car Audio", type: "Automobile", is_active: false, supports_volume: false }),
      ],
    });

    const { unmount } = render(<DevicesTab showToast={showToast} wolHosts={[]} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // Pull playback failure & throw
    mockRpc.pullPlaybackToDeck.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByRole("button", { name: /Pull Playback to Steam Deck/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Could not pull playback"));

    mockRpc.pullPlaybackToDeck.mockRejectedValueOnce(new Error("fail"));
    fireEvent.click(screen.getByRole("button", { name: /Pull Playback to Steam Deck/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // Rapid volume changes debounce first timer; !res.ok reverts volume
    const slider = screen.getByTestId("mock-slider") as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "70" } });
    fireEvent.change(slider, { target: { value: "85" } });
    mockRpc.setDeviceVolume.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(mockRpc.setDeviceVolume).toHaveBeenCalledTimes(1);
    expect(mockRpc.setDeviceVolume).toHaveBeenCalledWith("speaker-1", 85);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Failed to adjust device volume"));
    expect(slider.value).toBe("40");

    // Transfer to fixed-volume device fails without error message -> shows Fixed Volume notice
    mockRpc.transferPlayback.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByText("Car Audio"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(showToast).toHaveBeenCalledWith("Failed to transfer to Car Audio");
    expect(screen.getByText("This device does not support remote volume control.")).not.toBeNull();

    // Transfer throws
    mockRpc.transferPlayback.mockRejectedValueOnce(new Error("down"));
    fireEvent.click(screen.getByText("AVR"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(showToast).toHaveBeenCalledWith("Failed to transfer to AVR");

    // Pending debounce timer cleared cleanly on unmount
    const activeSlider = screen.getByTestId("mock-slider");
    fireEvent.change(activeSlider, { target: { value: "90" } });
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(mockRpc.setDeviceVolume).toHaveBeenCalledTimes(1);
  });

  it("loads WOL hosts from status when prop omitted and handles wake/check success & error paths", async () => {
    const showToast = vi.fn();
    const hosts: WolHostEntry[] = [
      { id: "h1", name: "Desktop", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "192.168.1.255", port: 9, check_port: 22 },
      { id: "h2", name: "NoHost", mac: "11:22:33:44:55:66", broadcast_ip: "255.255.255.255" },
    ];
    mockRpc.getStatus.mockResolvedValueOnce({ settings: { wol_hosts: hosts } });

    const { rerender } = render(<DevicesTab showToast={showToast} />);

    const wake1 = await screen.findByTestId("wol-wake-btn-h1");
    mockRpc.sendWolPacket.mockResolvedValueOnce({ ok: true });
    fireEvent.click(wake1);
    await waitFor(() => expect(mockRpc.sendWolPacket).toHaveBeenCalledWith("AA:BB:CC:DD:EE:FF", "192.168.1.255", 9));

    mockRpc.sendWolPacket.mockResolvedValueOnce({ ok: false });
    fireEvent.click(wake1);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to wake Desktop"));

    mockRpc.sendWolPacket.mockRejectedValueOnce(new Error("udp"));
    fireEvent.click(wake1);
    await waitFor(() => expect(mockRpc.sendWolPacket).toHaveBeenCalledTimes(3));

    // Check falls back to broadcast_ip when host is absent
    mockRpc.checkWolHostStatus.mockResolvedValueOnce({ ok: true, reachable: true });
    fireEvent.click(screen.getByTestId("wol-check-btn-h1"));
    await waitFor(() => {
      expect(mockRpc.checkWolHostStatus).toHaveBeenCalledWith("192.168.1.255", 22);
      expect(screen.getByTestId("wol-host-status-h1").textContent).toBeTruthy();
    });

    mockRpc.checkWolHostStatus.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("wol-check-btn-h1"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to check Desktop"));

    mockRpc.checkWolHostStatus.mockRejectedValueOnce(new Error("tcp"));
    fireEvent.click(screen.getByTestId("wol-check-btn-h1"));
    await waitFor(() => expect(mockRpc.checkWolHostStatus).toHaveBeenCalledTimes(3));

    // Missing host/non-broadcast IP shows toast without RPC call
    fireEvent.click(screen.getByTestId("wol-check-btn-h2"));
    expect(showToast).toHaveBeenCalledWith("No host or IP configured for NoHost");

    // Empty WOL hosts prop renders empty state
    rerender(<DevicesTab showToast={showToast} wolHosts={[]} />);
    expect(screen.getByTestId("wol-empty-state")).not.toBeNull();
  });
});

describe("QueueTab R12 gap coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("escapeCssAttrValue supports both CSS.escape and fallback escaping", () => {
    const originalCss = (globalThis as { CSS?: unknown }).CSS;
    Object.defineProperty(globalThis, "CSS", {
      configurable: true,
      value: { escape: (v: string) => `esc:${v}` },
    });
    expect(escapeCssAttrValue('a"b')).toBe('esc:a"b');

    Object.defineProperty(globalThis, "CSS", { configurable: true, value: undefined });
    expect(escapeCssAttrValue('a"b\\c]d\u0007')).toBe('a\\"b\\\\c\\]d ');

    Object.defineProperty(globalThis, "CSS", { configurable: true, value: originalCss });
  });

  it("handles empty queue and clear-queue confirm/cancel flow", () => {
    const onClearQueue = vi.fn();
    const { rerender } = render(
      <QueueTab queueTracks={[]} handleToggleLike={vi.fn()} onClearQueue={onClearQueue} />,
    );
    expect(screen.getByText(/Queue is empty/i)).not.toBeNull();
    expect(screen.queryByLabelText("Clear Queue")).toBeNull();

    rerender(
      <QueueTab
        queueTracks={[makeQueueTrack()]}
        handleToggleLike={vi.fn()}
        onClearQueue={onClearQueue}
      />,
    );
    fireEvent.click(screen.getByLabelText("Clear Queue"));
    fireEvent.click(screen.getByLabelText("Cancel Clear Queue"));
    expect(onClearQueue).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText("Clear Queue"));
    fireEvent.click(screen.getByLabelText("Confirm Clear Queue"));
    expect(onClearQueue).toHaveBeenCalledTimes(1);
  });

  it("renders currentlyPlaying card variants for playing/paused, fallback art/text, and actions", () => {
    const onFocusTrack = vi.fn();
    const onOpenActions = vi.fn();
    const { rerender } = render(
      <QueueTab
        queueTracks={[]}
        currentlyPlaying={{ name: undefined, artist: undefined, duration_ms: undefined }}
        isPlaying={false}
        handleToggleLike={vi.fn()}
        onFocusTrack={onFocusTrack}
        onOpenActions={onOpenActions}
      />,
    );
    expect(screen.getByTestId("now-playing-badge").textContent).toBe("CURRENT TRACK");
    expect(screen.getByText("Unknown Track")).not.toBeNull();
    expect(screen.getByText("Unknown Artist")).not.toBeNull();
    const optBtn = screen.getByLabelText("Track Options");
    fireEvent.focus(optBtn);
    fireEvent.click(optBtn);
    expect(onFocusTrack).toHaveBeenCalled();
    expect(onOpenActions).toHaveBeenCalledTimes(1);

    rerender(
      <QueueTab
        queueTracks={[]}
        currentlyPlaying={{
          id: "cp2",
          name: "Now Song",
          artist: "Now Artist",
          duration_ms: 120000,
          image_url: "https://i.scdn.co/image/cp2",
        }}
        isPlaying={true}
        handleToggleLike={vi.fn()}
      />,
    );
    expect(screen.getByTestId("now-playing-badge").textContent).toBe("NOW PLAYING");
    expect(screen.getByTestId("deckify-img").getAttribute("data-src")).toBe(
      "https://i.scdn.co/image/cp2",
    );
    expect(screen.queryByLabelText("Track Options")).toBeNull();
  });

  it("handles play fallback, like guard, actions, reorder grab refs, commit on row click, and remove focus handoff", async () => {
    const handlePlayTrack = vi.fn();
    const handleToggleLike = vi.fn();
    const onOpenActions = vi.fn();
    const onFocusTrack = vi.fn();
    const onRemoveQueueTrack = vi.fn();
    const onReorderQueueTrack = vi.fn().mockResolvedValue(true);
    const onGrabStateChange = vi.fn();
    const setQueueTracks = vi.fn();
    const grabTriggerRef: { current: ((t: TrackItem) => void) | null } = { current: null };
    const grabCancelRef: { current: (() => boolean) | null } = { current: null };
    const grabCommitRef: { current: (() => Promise<void> | void) | null } = { current: null };

    const originalRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    };

    const tracks = [
      makeQueueTrack({ id: "t1", name: "First", uri: "spotify:track:t1", is_liked: true }),
      makeQueueTrack({ id: undefined, name: "NoId", uri: undefined, artwork_url: undefined }),
      makeQueueTrack({ id: "t3", name: "Third", uri: "spotify:track:t3" }),
    ];

    render(
      <QueueTab
        queueTracks={tracks}
        setQueueTracks={setQueueTracks}
        handlePlayTrack={handlePlayTrack}
        handleToggleLike={handleToggleLike}
        onFocusTrack={onFocusTrack}
        onOpenActions={onOpenActions}
        onRemoveQueueTrack={onRemoveQueueTrack}
        onReorderQueueTrack={onReorderQueueTrack}
        onGrabStateChange={onGrabStateChange}
        grabTriggerRef={grabTriggerRef}
        grabCancelRef={grabCancelRef}
        grabCommitRef={grabCommitRef}
      />,
    );

    // Fallback play when uri exists
    fireEvent.click(screen.getByText("First"));
    expect(handlePlayTrack).toHaveBeenCalledWith(
      "spotify:track:t1",
      undefined,
      ["spotify:track:t1", "spotify:track:t3"],
      0,
    );

    // No-op play when uri missing
    fireEvent.click(screen.getByText("NoId"));
    expect(handlePlayTrack).toHaveBeenCalledTimes(1);

    // Row focus + actions click
    const firstRow = screen.getByText("First").closest('[data-deckify-list-item="true"]') as HTMLElement;
    fireEvent.focus(firstRow);
    expect(onFocusTrack).toHaveBeenCalled();

    const optionIcons = screen.getAllByLabelText("Track Options");
    fireEvent.click(optionIcons[0]);
    expect(onOpenActions).toHaveBeenCalledTimes(1);

    // Grab trigger matches by uri, non-match is ignored, inline controls hide while grabbing
    act(() => {
      grabTriggerRef.current?.({ id: "missing", name: "Missing" });
    });
    expect(screen.getAllByLabelText("Remove track")).toHaveLength(3);

    act(() => {
      grabTriggerRef.current?.({ uri: "spotify:track:t1", name: "First" });
    });
    expect(onGrabStateChange).toHaveBeenCalledWith(true);
    expect(screen.queryByLabelText("Remove track")).toBeNull();

    // Clicking a row while grabbing commits grab instead of playing
    fireEvent.click(screen.getByText("Third"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(handlePlayTrack).toHaveBeenCalledTimes(1);
    expect(onGrabStateChange).toHaveBeenCalledWith(false);

    // Reorder button enters grab mode, cancel ref exits
    const reorderBtns = screen.getAllByLabelText("Reorder track");
    fireEvent.click(reorderBtns[0]);
    expect(onGrabStateChange).toHaveBeenCalledWith(true);
    act(() => {
      grabCancelRef.current?.();
    });
    expect(onGrabStateChange).toHaveBeenCalledWith(false);

    // Remove track invokes callback and runs rAF adjacent focus lookup
    const removeBtns = screen.getAllByLabelText("Remove track");
    fireEvent.click(removeBtns[0]);
    fireEvent.click(removeBtns[2]);
    expect(onRemoveQueueTrack).toHaveBeenCalledTimes(2);

    globalThis.requestAnimationFrame = originalRaf;
  });
});
