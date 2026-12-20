import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: Record<string, unknown>) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
  DialogButton: ({ children, ...props }: Record<string, unknown>) => ({
    type: "DialogButton",
    props: { children, ...props },
  }),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => ({
    type: "DeckifyImage",
    props,
  }),
}));

vi.mock("../../shared/components/InteractiveRow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../shared/components/InteractiveRow")>();
  return {
    ...actual,
    InteractiveRow: ({ children, ...props }: Record<string, unknown>) => ({
      type: "InteractiveRow",
      props: { children, ...props },
    }),
    RoundBtn: ({ children, ...props }: Record<string, unknown>) => ({
      type: "RoundBtn",
      props: { children, ...props },
    }),
  };
});

vi.mock("../../features/playback/NowPlayingTab", () => ({
  ProgressScrubBar: (props: Record<string, unknown>) => ({
    type: "ProgressScrubBar",
    props,
  }),
}));

const mockThemeState = {
  accent: { hex: "#1DB954", rgb: "29, 185, 84" },
  animationsSuspended: false,
};

vi.mock("../../core/themeBus", () => ({
  useAccentTheme: () => mockThemeState,
}));

vi.mock("react-icons/fa", () => {
  const Icon = () => ({ type: "Icon", props: {} });
  return {
    FaHeart: Icon,
    FaPause: Icon,
    FaPlay: Icon,
    FaQrcode: Icon,
    FaRegHeart: Icon,
    FaSignOutAlt: Icon,
    FaStepBackward: Icon,
    FaStepForward: Icon,
  };
});

vi.mock("react/jsx-dev-runtime", () => ({
  Fragment: "Fragment",
  jsxDEV: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  Fragment: "Fragment",
  jsx: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: unknown, props: Record<string, unknown>, key: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

let stateValues: unknown[] = [];
let stateIdx = 0;
let refValues: Array<{ current: unknown }> = [];
let refIdx = 0;
let effectSlots: Array<{ deps?: unknown[]; cleanup?: () => void }> = [];
let effectIdx = 0;

function depsChanged(prev?: unknown[], next?: unknown[]): boolean {
  if (!prev || !next) return true;
  if (prev.length !== next.length) return true;
  return next.some((v, i) => !Object.is(v, prev[i]));
}

vi.mock("react", () => ({
  useMemo: (fn: () => unknown) => fn(),
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  Component: class {
    props: unknown;
    state: unknown;
    constructor(props: unknown) {
      this.props = props;
      this.state = {};
    }
    setState() {}
  },
  useState: (init: unknown) => {
    const idx = stateIdx++;
    if (!(idx in stateValues)) {
      stateValues[idx] = typeof init === "function" ? (init as () => unknown)() : init;
    }
    const setter = (val: unknown) => {
      stateValues[idx] = typeof val === "function" ? (val as (p: unknown) => unknown)(stateValues[idx]) : val;
    };
    return [stateValues[idx], setter];
  },
  useRef: (init: unknown) => {
    const idx = refIdx++;
    if (!(idx in refValues)) {
      refValues[idx] = { current: init };
    }
    return refValues[idx];
  },
  useCallback: (fn: unknown) => fn,
  useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
    const idx = effectIdx++;
    const prev = effectSlots[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      prev?.cleanup?.();
      const cleanup = fn();
      effectSlots[idx] = {
        deps,
        cleanup: typeof cleanup === "function" ? cleanup : undefined,
      };
    }
  },
}));

import { TvSplitView, TvSplitViewProps, isValidCanvasUrl } from "./TvSplitView";
import { SpectrumBandsEvent, StatusResponse, TrackItem } from "../../contracts/types";

interface VNode {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}

function isVNode(val: unknown): val is VNode {
  return Boolean(val) && typeof val === "object" && "type" in (val as Record<string, unknown>);
}

function expandTree(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expandTree);
  if (!isVNode(node)) return node;
  if (typeof node.type === "function") {
    const fn = node.type as any;
    if (fn.prototype && typeof fn.prototype.render === "function") {
      const inst = new fn(node.props);
      return expandTree(inst.render());
    }
    return expandTree((node.type as (p: Record<string, unknown>) => unknown)(node.props));
  }
  if (node.props?.children !== undefined) {
    return {
      ...node,
      props: {
        ...node.props,
        children: expandTree(node.props.children),
      },
    };
  }
  return node;
}

function renderView(props: TvSplitViewProps): unknown {
  stateIdx = 0;
  refIdx = 0;
  effectIdx = 0;
  return expandTree(TvSplitView(props));
}

function findNodes(node: unknown, predicate: (n: VNode) => boolean): VNode[] {
  const out: VNode[] = [];
  if (Array.isArray(node)) {
    for (const child of node) out.push(...findNodes(child, predicate));
    return out;
  }
  if (!isVNode(node)) return out;
  if (predicate(node)) out.push(node);
  if (node.props?.children !== undefined) {
    out.push(...findNodes(node.props.children, predicate));
  }
  return out;
}

function collectText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (!isVNode(node)) return "";
  return node.props?.children !== undefined ? collectText(node.props.children) : "";
}

function emitSpectrum(payload: SpectrumBandsEvent) {
  for (const cb of listeners["spectrum_bands"] ?? []) {
    cb(payload);
  }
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

describe("TvSplitView", () => {
  beforeEach(() => {
    stateValues = [];
    stateIdx = 0;
    refValues = [];
    refIdx = 0;
    effectSlots = [];
    effectIdx = 0;
    mockThemeState.animationsSuspended = false;
    for (const k of Object.keys(listeners)) delete listeners[k];
  });

  afterEach(() => {
    for (const slot of effectSlots) slot.cleanup?.();
    vi.useRealTimers();
  });

  it("renders Nothing Playing empty state when status.track is null", () => {
    const props = makeProps({ status: makeStatus({ track: null, is_playing: false }) });
    const tree = renderView(props);
    const text = collectText(tree);

    expect(text).toContain("Nothing Playing");
    expect(text).toContain("Start playback from your library or another Spotify Connect device");
    const imgs = findNodes(tree, (n) => n.type === "DeckifyImage");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].props.src).toBeNull();
  });

  it("renders 50/50 split with DeckifyImage, ProgressScrubBar, horizontal transport, and invokes callbacks", () => {
    const props = makeProps();
    const tree = renderView(props);
    const text = collectText(tree);

    expect(text).toContain("Midnight City");
    expect(text).toContain("M83");
    expect(findNodes(tree, (n) => n.type === "DeckifyImage")).toHaveLength(1);
    expect(findNodes(tree, (n) => n.type === "ProgressScrubBar")).toHaveLength(1);

    const transport = findNodes(tree, (n) => n.props["data-testid"] === "tv-transport-bar")[0];
    expect(transport.props["flow-children"]).toBe("horizontal");

    const topBar = findNodes(tree, (n) => n.props["data-testid"] === "tv-top-bar")[0];
    expect(topBar.props["flow-children"]).toBe("horizontal");

    const prevBtn = findNodes(tree, (n) => n.props["aria-label"] === "Previous track")[0];
    const pauseBtn = findNodes(tree, (n) => n.props["aria-label"] === "Pause")[0];
    const nextBtn = findNodes(tree, (n) => n.props["aria-label"] === "Next track")[0];
    const likeBtn = findNodes(tree, (n) => n.props["aria-label"] === "Like track")[0];

    (prevBtn.props.onClick as () => void)();
    (pauseBtn.props.onClick as () => void)();
    (nextBtn.props.onClick as () => void)();
    (likeBtn.props.onClick as () => void)();

    expect(props.onControl).toHaveBeenCalledWith("previous");
    expect(props.onControl).toHaveBeenCalledWith("play_pause");
    expect(props.onControl).toHaveBeenCalledWith("next");
    expect(props.onToggleLike).toHaveBeenCalledWith("trk1");
  });

  it("renders dual-line romanized karaoke lyrics and Loading lyrics… indicator", () => {
    const props = makeProps();
    const tree = renderView(props);
    const text = collectText(tree);

    expect(text).toContain("Waiting for a ride in the dark");
    expect(text).toContain("Yoru no michi");

    const loadingTree = renderView(
      makeProps({ syncedLyrics: [], plainLyrics: null, loadingLyrics: true }),
    );
    expect(findNodes(loadingTree, (n) => n.props?.["data-testid"] === "skeleton-lyrics").length).toBeGreaterThan(0);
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
    const tree = renderView(props);

    expect(findNodes(tree, (n) => n.props["data-testid"] === "tv-lyrics-pane")).toHaveLength(0);
    const upNextPane = findNodes(tree, (n) => n.props["data-testid"] === "tv-up-next-pane")[0];
    expect((upNextPane.props.style as Record<string, unknown>).flex).toBe(1);

    const rows = findNodes(tree, (n) => n.props["data-testid"] === "tv-up-next-row");
    expect(rows).toHaveLength(10);

    (rows[2].props.onClick as () => void)();
    expect(props.onPlayQueueItem).toHaveBeenCalledWith(manyTracks[2], 2);

    const emptyTree = renderView(
      makeProps({ syncedLyrics: [], plainLyrics: null, loadingLyrics: false, queueTracks: [] }),
    );
    expect(collectText(emptyTree)).toContain("Queue is empty");
  });

  it("renders 16 scaleY spectrum bars on spectrum_bands and supports left_bars, bottom_strip, mirrored_bars, and paused baseline", () => {
    const props = makeProps({ visualizerStyle: "left_bars" });
    renderView(props);

    const sampleBands = Array.from({ length: 16 }, (_, i) => (i + 1) / 16);
    emitSpectrum({ bands: sampleBands, active: true, reason: "playing" });
    const tree = renderView(props);

    const bars = findNodes(tree, (n) => n.props["data-testid"] === "spectrum-bar");
    expect(bars).toHaveLength(16);
    const bar0Style = bars[0].props.style as Record<string, unknown>;
    expect(bar0Style.background).toBe("var(--deckify-accent, #1DB954)");
    expect(bar0Style.transform).toBe(`scaleY(${sampleBands[0]})`);
    expect(bar0Style.transformOrigin).toBe("bottom");

    // Mirrored style
    const mirroredTree = renderView(makeProps({ visualizerStyle: "mirrored_bars" }));
    const mirroredBars = findNodes(mirroredTree, (n) => n.props["data-testid"] === "spectrum-bar");
    expect((mirroredBars[0].props.style as Record<string, unknown>).transformOrigin).toBe("center");

    // Bottom strip style (mounts leaf SpectrumVisualizer in a different tree branch)
    stateValues = [];
    refValues = [];
    effectSlots = [];
    const bottomTree = renderView(makeProps({ visualizerStyle: "bottom_strip" }));
    const bottomBars = findNodes(bottomTree, (n) => n.props["data-testid"] === "spectrum-bar");
    expect(bottomBars).toHaveLength(16);

    // Paused -> scaleY(0.04) idle baseline (back to left_bars branch)
    stateValues = [];
    refValues = [];
    effectSlots = [];
    const pausedTree = renderView(makeProps({ status: makeStatus({ is_playing: false }) }));
    const pausedBars = findNodes(pausedTree, (n) => n.props["data-testid"] === "spectrum-bar");
    expect((pausedBars[5].props.style as Record<string, unknown>).transform).toBe("scaleY(0.04)");
  });

  it("hides bars and renders gating pills on remote_device, parec_unavailable, and Eco-Mode", () => {
    const props = makeProps();
    renderView(props);

    emitSpectrum({ bands: [], active: false, reason: "remote_device" });
    const remoteTree = renderView(props);
    expect(findNodes(remoteTree, (n) => n.props["data-testid"] === "spectrum-bar")).toHaveLength(0);
    expect(collectText(remoteTree)).toContain("Remote device — local spectrum off");

    emitSpectrum({ bands: [], active: false, reason: "parec_unavailable" });
    const unavailTree = renderView(props);
    expect(collectText(unavailTree)).toContain("Remote device — local spectrum off");

    emitSpectrum({ bands: [], active: false, reason: "eco_mode" });
    const ecoTree = renderView(props);
    expect(findNodes(ecoTree, (n) => n.props["data-testid"] === "spectrum-bar")).toHaveLength(0);
    expect(collectText(ecoTree)).toContain("Eco-Mode active");

    emitSpectrum({ bands: [], active: true, reason: "playing" });
    mockThemeState.animationsSuspended = true;
    const suspendedTree = renderView(props);
    expect(collectText(suspendedTree)).toContain("Eco-Mode active");
  });

  it("triggers Jam QR and Exit TV Mode buttons and handles 5-minute Burn-in Guard dimming", () => {
    vi.useFakeTimers();
    const props = makeProps({ burnInGuardEnabled: true, jamSession: { active: true, guest_count: 3 } });
    const tree = renderView(props);

    const jamBtn = findNodes(tree, (n) => n.props["data-testid"] === "tv-jam-btn")[0];
    const exitBtn = findNodes(tree, (n) => n.props["data-testid"] === "tv-exit-btn")[0];
    expect(collectText(jamBtn)).toContain("Jam Active · 3");

    (jamBtn.props.onClick as () => void)();
    (exitBtn.props.onClick as () => void)();
    expect(props.onOpenJamModal).toHaveBeenCalledTimes(1);
    expect(props.onExitTvMode).toHaveBeenCalledTimes(1);

    // Advance 5 minutes (300,000 ms) -> dims to 0.72
    vi.advanceTimersByTime(300_000);
    const dimmedTree = renderView(props);
    const rootDimmed = findNodes(dimmedTree, (n) => n.props["data-testid"] === "tv-split-view")[0];
    expect((rootDimmed.props.style as Record<string, unknown>).opacity).toBe(0.72);

    // Trigger user input -> restores to 1
    (rootDimmed.props.onKeyDown as () => void)();
    const restoredTree = renderView(props);
    const rootRestored = findNodes(restoredTree, (n) => n.props["data-testid"] === "tv-split-view")[0];
    expect((rootRestored.props.style as Record<string, unknown>).opacity).toBe(1);
  });

  it("applies visible focusHalo highlight to all 5 top-bar pills on controller focus and clears on blur", () => {
    const props = makeProps();
    const pillIds = ["tv-romanize-btn", "tv-visualizer-btn", "tv-style-btn", "tv-jam-btn", "tv-exit-btn"];

    for (const id of pillIds) {
      const tree = renderView(props);
      const pill = findNodes(tree, (n) => n.props["data-testid"] === id)[0];
      expect((pill.props.style as Record<string, unknown>).boxShadow).toBe("none");

      (pill.props.onGamepadFocus as () => void)();
      const focusedTree = renderView(props);
      const focusedPill = findNodes(focusedTree, (n) => n.props["data-testid"] === id)[0];
      expect(String((focusedPill.props.style as Record<string, unknown>).boxShadow)).toContain("0 0 0 2px #fff");
      expect((focusedPill.props.style as Record<string, unknown>).transform).toBe("scale(1.02)");

      (focusedPill.props.onGamepadBlur as () => void)();
      const blurredTree = renderView(props);
      const blurredPill = findNodes(blurredTree, (n) => n.props["data-testid"] === id)[0];
      expect((blurredPill.props.style as Record<string, unknown>).boxShadow).toBe("none");
    }
  });

  it("renders opt-in Canvas <video> only when enabled and not in Eco-Mode, falling back on onError", () => {
    // Default (opt-in OFF) -> static DeckifyImage only
    const defaultTree = renderView(makeProps({ canvasUrl: "https://canvaz.scdn.co/upload/test.mp4" }));
    expect(findNodes(defaultTree, (n) => n.props["data-testid"] === "tv-canvas-video")).toHaveLength(0);
    expect(findNodes(defaultTree, (n) => n.type === "DeckifyImage")).toHaveLength(1);

    // Enabled + https:// + not Eco-Mode -> muted looping <video>
    const canvasTree = renderView(
      makeProps({
        canvasEnabled: true,
        canvasUrl: "https://canvaz.scdn.co/upload/test.mp4",
      }),
    );
    const videos = findNodes(canvasTree, (n) => n.props["data-testid"] === "tv-canvas-video");
    expect(videos).toHaveLength(1);
    expect(videos[0].props.src).toBe("https://canvaz.scdn.co/upload/test.mp4");
    expect(videos[0].props.muted).toBe(true);
    expect(videos[0].props.loop).toBe(true);
    expect(videos[0].props.playsInline).toBe(true);

    // onError immediately falls back to static DeckifyImage
    (videos[0].props.onError as () => void)();
    const fallbackTree = renderView(
      makeProps({
        canvasEnabled: true,
        canvasUrl: "https://canvaz.scdn.co/upload/test.mp4",
      }),
    );
    expect(findNodes(fallbackTree, (n) => n.props["data-testid"] === "tv-canvas-video")).toHaveLength(0);
    expect(findNodes(fallbackTree, (n) => n.type === "DeckifyImage")).toHaveLength(1);

    // Eco-Mode suppresses Canvas video even when opted in
    mockThemeState.animationsSuspended = true;
    const ecoTree = renderView(
      makeProps({
        canvasEnabled: true,
        canvasUrl: "https://canvaz.scdn.co/upload/eco.mp4",
      }),
    );
    expect(findNodes(ecoTree, (n) => n.props["data-testid"] === "tv-canvas-video")).toHaveLength(0);
    expect(findNodes(ecoTree, (n) => n.type === "DeckifyImage")).toHaveLength(1);
  });

  it("renders NetEase klyric karaoke words and tlyric translation lines via lyricsParsing helpers", () => {
    const props = makeProps({
      syncedLyrics: [],
      plainLyrics: null,
      klyricRaw: "[1000,2000](0,500,0)Hel(500,500,0)lo\n[4000,2000](0,500,0)Wor(500,500,0)ld",
      tlyricRaw: "[00:01.00]Bonjour\n[00:04.00]Monde",
      currentLineIndex: 0,
      currentPositionMs: 1200,
    });
    const tree = renderView(props);
    const wordNodes = findNodes(tree, (n) => n.props?.["data-testid"] === "tv-klyric-word");
    const tlyricNodes = findNodes(tree, (n) => n.props?.["data-testid"] === "tv-tlyric-line");

    expect(wordNodes).toHaveLength(2);
    expect(wordNodes.map((n) => collectText(n)).join("")).toBe("Hello");
    expect(tlyricNodes).toHaveLength(2);
    expect(collectText(tlyricNodes[0])).toBe("Bonjour");
    expect(collectText(tlyricNodes[1])).toBe("Monde");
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
    const tree = renderView(
      makeProps({ canvasEnabled: true, canvasUrl: "https://evil.example/video.mp4" }),
    );
    expect(findNodes(tree, (n) => n.props["data-testid"] === "tv-canvas-video")).toHaveLength(0);
  });
});
