import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const listeners: Record<string, Array<(payload: unknown) => void>> = {};

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn((event: string, cb: (payload: unknown) => void) => {
    if (!listeners[event]) listeners[event] = [];
    listeners[event].push(cb);
  }),
  removeEventListener: vi.fn((event: string, cb: (payload: unknown) => void) => {
    if (!listeners[event]) return;
    listeners[event] = listeners[event].filter((fn) => fn !== cb);
  }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src, alt }: { src?: string | null; alt?: string }) => (
    <div data-testid="mock-deckify-image" data-src={src ?? ""} aria-label={alt} />
  ),
}));

vi.mock("../../features/playback/NowPlayingTab", () => ({
  ProgressScrubBar: (props: Record<string, unknown>) => (
    <div data-testid="mock-progress-scrub-bar" data-pos={String(props.positionMs ?? 0)} />
  ),
}));

const mockThemeState = {
  accent: { hex: "#1DB954", rgb: "29, 185, 84" },
  animationsSuspended: false,
};

vi.mock("../../core/themeBus", () => ({
  useAccentTheme: () => mockThemeState,
}));

import { TvSplitView, TvSplitViewProps, isValidCanvasUrl } from "./TvSplitView";
import { SpectrumBandsEvent, StatusResponse, TrackItem } from "../../contracts/types";

function emitSpectrum(payload: SpectrumBandsEvent) {
  act(() => {
    for (const cb of listeners["spectrum_bands"] ?? []) {
      cb(payload);
    }
  });
}

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    authenticated: true,
    librespot_running: true,
    play_state: "playing",
    is_playing: true,
    position_ms: 42000,
    duration_ms: 180000,
    volume: 80,
    is_liked: false,
    track: {
      track_id: "trk1",
      name: "Midnight City",
      artist: "M83",
      album: "Hurry Up, We're Dreaming",
      artwork_url: "https://i.scdn.co/image/abc",
      duration_ms: 180000,
      is_liked: false,
    },
    ...overrides,
  };
}

function makeProps(overrides: Partial<TvSplitViewProps> = {}): TvSplitViewProps {
  return {
    status: makeStatus(),
    currentPositionMs: 42000,
    queueTracks: [
      { id: "q1", uri: "spotify:track:q1", name: "Next Track 1", artist: "Artist 1" },
      { id: "q2", uri: "spotify:track:q2", name: "Next Track 2", artist: "Artist 2" },
    ],
    syncedLyrics: [
      { time_ms: 10000, text: "Waiting in a car", romanized: "Machi no naka" },
      { time_ms: 40000, text: "Waiting for a ride in the dark", romanized: "Yoru no michi" },
    ],
    plainLyrics: null,
    plainRomanizedLines: null,
    loadingLyrics: false,
    currentLineIndex: 1,
    romanizeEnabled: true,
    romanizeDisplayStyle: "dual",
    visualizerEnabled: true,
    visualizerStyle: "left_bars",
    burnInGuardEnabled: false,
    jamSession: null,
    onControl: vi.fn(),
    onToggleLike: vi.fn(),
    onSeek: vi.fn(),
    onPlayQueueItem: vi.fn(),
    onToggleRomanize: vi.fn(),
    onToggleVisualizer: vi.fn(),
    onCycleVisualizerStyle: vi.fn(),
    onOpenJamModal: vi.fn(),
    onExitTvMode: vi.fn(),
    ...overrides,
  };
}

describe("TvSplitView (RTL)", () => {
  beforeEach(() => {
    mockThemeState.animationsSuspended = false;
    for (const k of Object.keys(listeners)) delete listeners[k];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders Nothing Playing empty state when status.track is null", () => {
    const { container } = render(
      <TvSplitView {...makeProps({ status: makeStatus({ track: null, is_playing: false }) })} />,
    );
    expect(container.textContent).toContain("Nothing Playing");
    expect(container.textContent).toContain(
      "Start playback from your library or another Spotify Connect device",
    );
    expect(screen.getByTestId("mock-deckify-image").getAttribute("data-src")).toBe("");
  });

  it("renders 50/50 split with DeckifyImage, ProgressScrubBar, horizontal transport, and invokes callbacks", () => {
    const props = makeProps();
    const { container } = render(<TvSplitView {...props} />);

    expect(container.textContent).toContain("Midnight City");
    expect(container.textContent).toContain("M83");
    expect(screen.getByTestId("mock-deckify-image")).toBeTruthy();
    expect(screen.getByTestId("mock-progress-scrub-bar")).toBeTruthy();
    expect(screen.getByTestId("tv-transport-bar").getAttribute("flow-children")).toBe("horizontal");
    expect(screen.getByTestId("tv-top-bar").getAttribute("flow-children")).toBe("horizontal");

    fireEvent.click(screen.getByLabelText("Previous track"));
    fireEvent.click(screen.getByLabelText("Pause"));
    fireEvent.click(screen.getByLabelText("Next track"));
    fireEvent.click(screen.getByLabelText("Like track"));

    expect(props.onControl).toHaveBeenCalledWith("previous");
    expect(props.onControl).toHaveBeenCalledWith("play_pause");
    expect(props.onControl).toHaveBeenCalledWith("next");
    expect(props.onToggleLike).toHaveBeenCalledWith("trk1");
  });

  it("renders dual-line romanized karaoke lyrics and skeleton indicator while loading", () => {
    const { container, rerender } = render(<TvSplitView {...makeProps()} />);
    expect(container.textContent).toContain("Waiting for a ride in the dark");
    expect(container.textContent).toContain("Yoru no michi");

    rerender(<TvSplitView {...makeProps({ syncedLyrics: [], plainLyrics: null, loadingLyrics: true })} />);
    expect(screen.getAllByTestId("skeleton-lyrics").length).toBeGreaterThan(0);
  });

  it("collapses lyrics and expands Up Next up to 10 items when no lyrics exist, or shows Queue is empty", () => {
    const manyTracks: TrackItem[] = Array.from({ length: 12 }, (_, i) => ({
      id: `t${i}`,
      uri: `spotify:track:t${i}`,
      name: `Track ${i}`,
      artist: `Artist ${i}`,
    }));
    const props = makeProps({
      syncedLyrics: [],
      plainLyrics: null,
      loadingLyrics: false,
      queueTracks: manyTracks,
    });
    const { container, rerender } = render(<TvSplitView {...props} />);

    expect(screen.queryByTestId("tv-lyrics-pane")).toBeNull();
    expect(screen.getByTestId("tv-up-next-pane").style.flex).toBe("1 1 0%");

    const rows = screen.getAllByTestId("tv-up-next-row");
    expect(rows).toHaveLength(10);
    fireEvent.click(rows[2]);
    expect(props.onPlayQueueItem).toHaveBeenCalledWith(manyTracks[2], 2);

    rerender(
      <TvSplitView
        {...makeProps({ syncedLyrics: [], plainLyrics: null, loadingLyrics: false, queueTracks: [] })}
      />,
    );
    expect(container.textContent).toContain("Queue is empty");
  });

  it("renders 16 scaleY spectrum bars on spectrum_bands and supports left_bars, bottom_strip, mirrored_bars, and paused baseline", () => {
    const { rerender } = render(<TvSplitView {...makeProps({ visualizerStyle: "left_bars" })} />);

    const sampleBands = Array.from({ length: 16 }, (_, i) => (i + 1) / 16);
    emitSpectrum({ bands: sampleBands, active: true, reason: "playing" });

    let bars = screen.getAllByTestId("spectrum-bar");
    expect(bars).toHaveLength(16);
    expect(bars[0].style.transform).toBe(`scaleY(${sampleBands[0]})`);
    expect(bars[0].style.transformOrigin).toBe("bottom");

    rerender(<TvSplitView {...makeProps({ visualizerStyle: "mirrored_bars" })} />);
    bars = screen.getAllByTestId("spectrum-bar");
    expect(bars[0].style.transformOrigin).toBe("center");

    rerender(<TvSplitView {...makeProps({ visualizerStyle: "bottom_strip" })} />);
    expect(screen.getAllByTestId("spectrum-bar")).toHaveLength(16);

    rerender(<TvSplitView {...makeProps({ status: makeStatus({ is_playing: false }) })} />);
    bars = screen.getAllByTestId("spectrum-bar");
    expect(bars[5].style.transform).toBe("scaleY(0.04)");
  });

  it("hides bars and renders gating pills on remote_device, parec_unavailable, and Eco-Mode", () => {
    const { container, rerender } = render(<TvSplitView {...makeProps()} />);

    emitSpectrum({ bands: [], active: false, reason: "remote_device" });
    expect(screen.queryAllByTestId("spectrum-bar")).toHaveLength(0);
    expect(container.textContent).toContain("Remote device — local spectrum off");

    emitSpectrum({ bands: [], active: false, reason: "parec_unavailable" });
    expect(container.textContent).toContain("Remote device — local spectrum off");

    emitSpectrum({ bands: [], active: false, reason: "eco_mode" });
    expect(screen.queryAllByTestId("spectrum-bar")).toHaveLength(0);
    expect(container.textContent).toContain("Eco-Mode active");

    emitSpectrum({ bands: [], active: true, reason: "playing" });
    mockThemeState.animationsSuspended = true;
    rerender(<TvSplitView {...makeProps()} />);
    expect(container.textContent).toContain("Eco-Mode active");
  });

  it("triggers Jam QR and Exit TV Mode buttons and handles 5-minute Burn-in Guard dimming", () => {
    vi.useFakeTimers();
    const props = makeProps({ burnInGuardEnabled: true, jamSession: { active: true, guest_count: 3 } });
    render(<TvSplitView {...props} />);

    const jamBtn = screen.getByTestId("tv-jam-btn");
    const exitBtn = screen.getByTestId("tv-exit-btn");
    expect(jamBtn.textContent).toContain("Jam Active · 3");

    fireEvent.click(jamBtn);
    fireEvent.click(exitBtn);
    expect(props.onOpenJamModal).toHaveBeenCalledTimes(1);
    expect(props.onExitTvMode).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(300_000);
    });
    expect(screen.getByTestId("tv-split-view").style.opacity).toBe("0.72");

    fireEvent.keyDown(screen.getByTestId("tv-split-view"));
    expect(screen.getByTestId("tv-split-view").style.opacity).toBe("1");
  });

  it("applies visible focusHalo highlight to all 5 top-bar pills on controller focus and clears on blur", () => {
    render(<TvSplitView {...makeProps()} />);
    const pillIds = ["tv-romanize-btn", "tv-visualizer-btn", "tv-style-btn", "tv-jam-btn", "tv-exit-btn"];

    for (const id of pillIds) {
      const pill = screen.getByTestId(id);
      expect(pill.style.boxShadow).toBe("none");

      fireEvent.focus(pill);
      expect(pill.style.boxShadow).toContain("0 0 0 2px #fff");
      expect(pill.style.transform).toBe("scale(1.02)");

      fireEvent.blur(pill);
      expect(pill.style.boxShadow).toBe("none");
    }
  });

  it("renders opt-in Canvas <video> only when enabled and not in Eco-Mode, falling back on error", () => {
    const { rerender } = render(
      <TvSplitView {...makeProps({ canvasUrl: "https://canvaz.scdn.co/upload/test.mp4" })} />,
    );
    expect(screen.queryByTestId("tv-canvas-video")).toBeNull();
    expect(screen.getByTestId("mock-deckify-image")).toBeTruthy();

    rerender(
      <TvSplitView
        {...makeProps({ canvasEnabled: true, canvasUrl: "https://canvaz.scdn.co/upload/test.mp4" })}
      />,
    );
    const video = screen.getByTestId("tv-canvas-video") as HTMLVideoElement;
    expect(video.src).toBe("https://canvaz.scdn.co/upload/test.mp4");
    expect(video.muted).toBe(true);
    expect(video.loop).toBe(true);

    fireEvent.error(video);
    expect(screen.queryByTestId("tv-canvas-video")).toBeNull();
    expect(screen.getByTestId("mock-deckify-image")).toBeTruthy();

    mockThemeState.animationsSuspended = true;
    rerender(
      <TvSplitView
        {...makeProps({ canvasEnabled: true, canvasUrl: "https://canvaz.scdn.co/upload/eco.mp4" })}
      />,
    );
    expect(screen.queryByTestId("tv-canvas-video")).toBeNull();
    expect(screen.getByTestId("mock-deckify-image")).toBeTruthy();
  });

  it("renders NetEase klyric karaoke words by default and tlyric translation lines only when opted in (D-02)", () => {
    const { rerender } = render(
      <TvSplitView
        {...makeProps({
          syncedLyrics: [],
          plainLyrics: null,
          klyricRaw: "[1000,2000](0,500,0)Hel(500,500,0)lo\n[4000,2000](0,500,0)Wor(500,500,0)ld",
          tlyricRaw: "[00:01.00]Bonjour\n[00:04.00]Monde",
          currentLineIndex: 0,
          currentPositionMs: 1200,
        })}
      />,
    );
    expect(screen.getAllByTestId("tv-klyric-word")).toHaveLength(2);
    expect(screen.queryAllByTestId("tv-tlyric-line")).toHaveLength(0);

    rerender(
      <TvSplitView
        {...makeProps({
          syncedLyrics: [],
          plainLyrics: null,
          klyricRaw: "[1000,2000](0,500,0)Hel(500,500,0)lo\n[4000,2000](0,500,0)Wor(500,500,0)ld",
          tlyricRaw: "[00:01.00]Bonjour\n[00:04.00]Monde",
          translationEnabled: true,
          currentLineIndex: 0,
          currentPositionMs: 1200,
        })}
      />,
    );
    const wordNodes = screen.getAllByTestId("tv-klyric-word");
    const tlyricNodes = screen.getAllByTestId("tv-tlyric-line");
    expect(wordNodes).toHaveLength(2);
    expect(wordNodes.map((n) => n.textContent).join("")).toBe("Hello");
    expect(tlyricNodes).toHaveLength(2);
    expect(tlyricNodes[0].textContent).toBe("Bonjour");
    expect(tlyricNodes[1].textContent).toBe("Monde");
  });

  it("suspends per-word karaoke highlight in Eco mode when animationsSuspended is true", () => {
    mockThemeState.animationsSuspended = true;
    render(
      <TvSplitView
        {...makeProps({
          syncedLyrics: [],
          plainLyrics: null,
          klyricRaw: "[1000,2000](0,500,0)Hel(500,500,0)lo",
          currentLineIndex: 0,
          currentPositionMs: 1000,
        })}
      />,
    );
    const words = screen.getAllByTestId("tv-klyric-word");
    expect(words[0].style.color).toBe("var(--deckify-accent, #1DB954)");
    expect(words[1].style.color).toBe("var(--deckify-accent, #1DB954)");
  });
});

describe("47-05 APP-22 canvasUrl allowlist", () => {
  it("accepts only https Spotify Canvas CDN hosts", () => {
    expect(isValidCanvasUrl("https://canvaz.scdn.co/upload/video.mp4")).toBe(true);
    expect(isValidCanvasUrl("https://scdn.co/video.mp4")).toBe(true);
    expect(isValidCanvasUrl("https://evil.example/video.mp4")).toBe(false);
    expect(isValidCanvasUrl("https://canvaz.scdn.co.evil.example/video.mp4")).toBe(false);
    expect(isValidCanvasUrl("https://evilscdn.co/video.mp4")).toBe(false);
    expect(isValidCanvasUrl("http://canvaz.scdn.co/video.mp4")).toBe(false);
    expect(isValidCanvasUrl("https://user:pass@canvaz.scdn.co/video.mp4")).toBe(false);
    expect(isValidCanvasUrl("https://canvaz.scdn.co\\@evil.example/video.mp4")).toBe(false);
    expect(isValidCanvasUrl(null)).toBe(false);
    expect(isValidCanvasUrl("not a url")).toBe(false);
  });

  it("does not render a <video> for a non-scdn.co canvasUrl", () => {
    render(
      <TvSplitView
        {...makeProps({ canvasEnabled: true, canvasUrl: "https://evil.example/video.mp4" })}
      />,
    );
    expect(screen.queryByTestId("tv-canvas-video")).toBeNull();
  });

  it("applies Phase 56 responsive TV design-system classes and --deckify-scale sizing", () => {
    const { container } = render(<TvSplitView {...makeProps()} />);
    const root = screen.getByTestId("tv-split-view");
    expect(root.className).toContain("deckify-tv");
    expect(root.style.fontSize).toContain("--deckify-scale");
    expect(root.style.padding).toContain("--deckify-scale");
    expect(container.querySelector(".deckify-tv-split")).not.toBeNull();
    expect(screen.getByTestId("tv-lyrics-pane").className).toContain("deckify-card");
    expect(container.querySelector(".deckify-lyric-line-active")).not.toBeNull();
  });
});
