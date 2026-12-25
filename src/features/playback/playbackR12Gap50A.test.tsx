import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { StatusResponse, TrackMeta } from "../../contracts/types";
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
  getStatus: vi.fn(),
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


import { NowPlayingTab, ProgressScrubBar, type NowPlayingTabProps } from "./NowPlayingTab";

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

