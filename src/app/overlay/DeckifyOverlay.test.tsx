import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock React JSX runtime
vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(async () => ({ ok: false })),
}));

vi.mock("@decky/ui", () => ({
  Focusable: ({ children, ...props }: any) => ({ type: "Focusable", props: { children, ...props } }),
  DialogButton: ({ children, ...props }: any) => ({ type: "DialogButton", props: { children, ...props } }),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: any) => ({
    type: "DeckifyImage",
    props,
  }),
}));

let stateSlots: any[] = [];
let stateIndex = 0;
let refSlots: any[] = [];
let refIndex = 0;
let effectSlots: Array<{
  effect: () => void | (() => void);
  deps?: any[];
  cleanup?: () => void;
  ran?: boolean;
}> = [];
let effectIndex = 0;
let triggerRerender: (() => void) | null = null;

vi.mock("react", () => ({
  Component: class {
    props: any;
    state: any;
    constructor(props: any) {
      this.props = props;
      this.state = {};
    }
    setState() {}
  },
  useState: (initial: any) => {
    const idx = stateIndex++;
    if (stateSlots[idx] === undefined) {
      stateSlots[idx] = typeof initial === "function" ? initial() : initial;
    }
    const setState = (next: any) => {
      const val = typeof next === "function" ? next(stateSlots[idx]) : next;
      if (stateSlots[idx] !== val) {
        stateSlots[idx] = val;
        if (triggerRerender) {
          triggerRerender();
        }
      }
    };
    return [stateSlots[idx], setState];
  },
  useRef: (initial: any) => {
    const idx = refIndex++;
    if (refSlots[idx] === undefined) {
      refSlots[idx] = { current: initial };
    }
    return refSlots[idx];
  },
  useEffect: (effect: () => void | (() => void), deps?: any[]) => {
    const idx = effectIndex++;
    const prev = effectSlots[idx];
    let hasChanged = true;
    if (prev && prev.deps && deps) {
      hasChanged = deps.some((dep, i) => !Object.is(dep, prev.deps![i]));
    }
    if (hasChanged) {
      if (prev?.cleanup) {
        try {
          prev.cleanup();
        } catch { /* test harness: ignore cleanup errors */ }
      }
      effectSlots[idx] = { effect, deps };
    }
  },
  useCallback: (fn: any) => fn,
  useMemo: (fn: any) => fn(),
}));

import { DeckifyOverlay, DeckifyOverlayProps, resolveSafeCoverUrl } from "./DeckifyOverlay";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { syncThemeFromState, resetThemeBusForTest } from "../../core/themeBus";

function resetHooks() {
  for (const entry of effectSlots) {
    if (entry?.cleanup) {
      try {
        entry.cleanup();
      } catch { /* test harness: ignore cleanup errors */ }
    }
  }
  stateSlots = [];
  stateIndex = 0;
  refSlots = [];
  refIndex = 0;
  effectSlots = [];
  effectIndex = 0;
  triggerRerender = null;
}

function flushEffects() {
  for (let i = 0; i < effectSlots.length; i++) {
    const entry = effectSlots[i];
    if (entry && !entry.ran) {
      entry.ran = true;
      const res = entry.effect();
      if (typeof res === "function") {
        entry.cleanup = res;
      }
    }
  }
}

function render(initialProps: DeckifyOverlayProps) {
  resetHooks();
  let currentProps = { ...initialProps };
  let currentTree: any = null;

  triggerRerender = () => {
    stateIndex = 0;
    refIndex = 0;
    effectIndex = 0;
    currentTree = DeckifyOverlay(currentProps);
    flushEffects();
  };

  stateIndex = 0;
  refIndex = 0;
  effectIndex = 0;
  currentTree = DeckifyOverlay(currentProps);
  flushEffects();

  return {
    getTree: () => currentTree,
    rerender: (nextProps: Partial<DeckifyOverlayProps>) => {
      currentProps = { ...currentProps, ...nextProps };
      stateIndex = 0;
      refIndex = 0;
      effectIndex = 0;
      currentTree = DeckifyOverlay(currentProps);
      flushEffects();
      return currentTree;
    },
  };
}

function findNodes(
  tree: any,
  predicate: (node: any) => boolean,
  results: any[] = []
): any[] {
  if (!tree) return results;
  if (predicate(tree)) results.push(tree);
  if (typeof tree.type === "function" && tree.type.name === "OverlayCanvasVideo") {
    findNodes(tree.type(tree.props), predicate, results);
  }
  if (tree.props && tree.props.children) {
    const children = Array.isArray(tree.props.children)
      ? tree.props.children
      : [tree.props.children];
    for (const child of children) {
      findNodes(child, predicate, results);
    }
  }
  return results;
}

function findText(tree: any): string {
  if (!tree) return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (tree.props && tree.props.children) {
    const children = Array.isArray(tree.props.children)
      ? tree.props.children
      : [tree.props.children];
    return children.map(findText).join(" ");
  }
  return "";
}

describe("DeckifyOverlay Component", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    resetHooks();
    resetThemeBusForTest();
    vi.useRealTimers();
  });

  describe("Non-blocking and Positioning (HUD-01)", () => {
    it("enforces pointer-events: none, position: fixed, and z-index 9999", () => {
      const { getTree } = render({
        track: { name: "Test Song", artist: "Test Artist" },
        visible: true,
        isPlaying: true,
      });

      const tree = getTree();
      expect(tree).not.toBeNull();
      expect(tree.props.style.pointerEvents).toBe("none");
      expect(tree.props.style.position).toBe("fixed");
      expect(tree.props.style.zIndex).toBe(9999);
      expect(tree.props.style.margin).toBeUndefined();
    });

    it("positions correctly in all 4 corners", () => {
      // top-right (default)
      const r1 = render({
        track: { name: "Song" },
        position: "top-right",
      });
      expect(r1.getTree().props.style.top).toBe(16);
      expect(r1.getTree().props.style.right).toBe(16);
      expect(r1.getTree().props.style.bottom).toBeUndefined();
      expect(r1.getTree().props.style.left).toBeUndefined();

      // top-left
      const r2 = render({
        track: { name: "Song" },
        position: "top-left",
      });
      expect(r2.getTree().props.style.top).toBe(16);
      expect(r2.getTree().props.style.left).toBe(16);
      expect(r2.getTree().props.style.bottom).toBeUndefined();
      expect(r2.getTree().props.style.right).toBeUndefined();

      // bottom-left
      const r3 = render({
        track: { name: "Song" },
        position: "bottom-left",
      });
      expect(r3.getTree().props.style.bottom).toBe(16);
      expect(r3.getTree().props.style.left).toBe(16);
      expect(r3.getTree().props.style.top).toBeUndefined();
      expect(r3.getTree().props.style.right).toBeUndefined();

      // bottom-right
      const r4 = render({
        track: { name: "Song" },
        position: "bottom-right",
      });
      expect(r4.getTree().props.style.bottom).toBe(16);
      expect(r4.getTree().props.style.right).toBe(16);
      expect(r4.getTree().props.style.top).toBeUndefined();
      expect(r4.getTree().props.style.left).toBeUndefined();
    });

    it("returns null when track is missing or has no name", () => {
      const r1 = render({ track: null });
      expect(r1.getTree()).toBeNull();

      const r2 = render({ track: { name: "" } });
      expect(r2.getTree()).toBeNull();
    });
  });

  describe("Artwork & Track Metadata (HUD-02)", () => {
    it("renders DeckifyImage when artwork_url or image_url is available", () => {
      const { getTree } = render({
        track: {
          name: "Cover Song",
          artwork_url: "https://i.scdn.co/image/abc1234",
        },
        isPlaying: true,
      });

      const images = findNodes(
        getTree(),
        (node) =>
          node.type === DeckifyImage ||
          node.type === "DeckifyImage" ||
          node.type?.name === "DeckifyImage"
      );
      expect(images.length).toBe(1);
      expect(images[0].props.src).toBe("https://i.scdn.co/image/abc1234");
      expect(images[0].props.width).toBe(36);
      expect(images[0].props.height).toBe(36);
    });

    it("renders FaMusic fallback icon when no artwork is provided", () => {
      const { getTree } = render({
        track: { name: "Acoustic Song", artist: "Folk" },
        isPlaying: true,
      });

      const images = findNodes(
        getTree(),
        (node) =>
          node.type === DeckifyImage ||
          node.type === "DeckifyImage" ||
          node.type?.name === "DeckifyImage"
      );
      expect(images.length).toBe(0);

      // FaMusic icon exists in children
      const text = findText(getTree());
      expect(text).toContain("Acoustic Song");
      expect(text).toContain("Folk");
    });

    it("truncates track titles longer than 45 characters with an ellipsis", () => {
      const longTitle =
        "This is an extraordinarily long track title that will definitely exceed forty five characters";
      const { getTree } = render({
        track: { name: longTitle, artist: "Test Artist" },
        isPlaying: true,
      });

      const text = findText(getTree());
      const expectedTruncated = `${longTitle.slice(0, 45)}...`;
      expect(text).toContain(expectedTruncated);
      expect(text).not.toContain(longTitle);
    });

    it("renders play indicator when playing and pause indicator when paused", () => {
      const rPlay = render({
        track: { name: "Playing Song" },
        isPlaying: true,
      });
      const playIcons = findNodes(
        rPlay.getTree(),
        (n) =>
          n.props &&
          n.props.color === "var(--deckify-accent, #1DB954)" &&
          n.props.size === 9
      );
      expect(playIcons.length).toBe(1);

      const rPause = render({
        track: { name: "Paused Song" },
        isPlaying: false,
      });
      const pauseIcons = findNodes(
        rPause.getTree(),
        (n) => n.props && n.props.color === "#888" && n.props.size === 9
      );
      expect(pauseIcons.length).toBe(1);
    });
  });

  describe("Auto-Hide 6-Second Timer (HUD-01, D-01)", () => {
    it("fades out opacity after 6000ms when autoHide is true and playing", () => {
      const { getTree } = render({
        track: { name: "Autohide Song" },
        isPlaying: true,
        autoHide: true,
        visible: true,
      });

      expect(getTree().props.style.opacity).toBe(1);

      // Advance by 5999ms: still visible
      vi.advanceTimersByTime(5999);
      expect(getTree().props.style.opacity).toBe(1);

      // Advance 1ms (6000ms total): fades out to opacity 0
      vi.advanceTimersByTime(1);
      expect(getTree().props.style.opacity).toBe(0);
    });

    it("remains visible permanently when autoHide is false", () => {
      const { getTree } = render({
        track: { name: "Permanent Song" },
        isPlaying: true,
        autoHide: false,
        visible: true,
      });

      expect(getTree().props.style.opacity).toBe(1);
      vi.advanceTimersByTime(12000);
      expect(getTree().props.style.opacity).toBe(1);
    });

    it("resets the 6000ms timer when track changes while playing", () => {
      const { getTree, rerender } = render({
        track: { name: "First Song", track_id: "1" },
        isPlaying: true,
        autoHide: true,
        visible: true,
      });

      vi.advanceTimersByTime(4000);
      expect(getTree().props.style.opacity).toBe(1);

      // Track changes at 4000ms
      rerender({
        track: { name: "Second Song", track_id: "2" },
      });

      // Advance another 4000ms (total 8000ms from start, but 4000ms from reset): still visible
      vi.advanceTimersByTime(4000);
      expect(getTree().props.style.opacity).toBe(1);

      // Advance remaining 2000ms: fades out
      vi.advanceTimersByTime(2000);
      expect(getTree().props.style.opacity).toBe(0);
    });
  });

  describe("Pause Grace Period & Fade-Out (HUD-02, D-04)", () => {
    it("maintains visibility for 3500ms after pausing before fading out", () => {
      const { getTree, rerender } = render({
        track: { name: "Grace Song" },
        isPlaying: true,
        autoHide: true,
        autoHideDurationMs: 10000,
        visible: true,
      });

      expect(getTree().props.style.opacity).toBe(1);

      // Pause playback
      rerender({ isPlaying: false });

      // Immediately after pause: still visible (opacity 1) with pause icon
      expect(getTree().props.style.opacity).toBe(1);
      const pauseIcons = findNodes(
        getTree(),
        (n) => n.props && n.props.color === "#888" && n.props.size === 9
      );
      expect(pauseIcons.length).toBe(1);

      // Advance 3499ms: still visible
      vi.advanceTimersByTime(3499);
      expect(getTree().props.style.opacity).toBe(1);

      // Advance 1ms (3500ms total): fades out
      vi.advanceTimersByTime(1);
      expect(getTree().props.style.opacity).toBe(0);
    });

    it("cancels pause grace fade if playback resumes before 3500ms", () => {
      const { getTree, rerender } = render({
        track: { name: "Resume Song" },
        isPlaying: true,
        autoHide: true,
        autoHideDurationMs: 10000,
        visible: true,
      });

      // Pause
      rerender({ isPlaying: false });
      vi.advanceTimersByTime(2000);
      expect(getTree().props.style.opacity).toBe(1);

      // Resume playback
      rerender({ isPlaying: true });
      vi.advanceTimersByTime(2000); // would have exceeded 3500ms if not cancelled
      expect(getTree().props.style.opacity).toBe(1);
    });

    it("keeps overlay visible when autoHide={false} even after isPlaying transitions to false and 4000ms elapses", () => {
      const { getTree, rerender } = render({
        track: { name: "Permanent Song" },
        isPlaying: true,
        autoHide: false,
        visible: true,
      });

      expect(getTree().props.style.opacity).toBe(1);
      rerender({ isPlaying: false });
      vi.advanceTimersByTime(4000);
      expect(getTree().props.style.opacity).toBe(1);
    });
  });

  describe("2px Progress Bar (HUD-02, D-03)", () => {
    it("renders 2px green progress bar when showProgress is true and durationMs > 0", () => {
      const { getTree } = render({
        track: { name: "Progress Song" },
        isPlaying: true,
        showProgress: true,
        positionMs: 30000,
        durationMs: 120000,
      });

      const bars = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-progress-bar"
      );
      expect(bars.length).toBe(1);
      expect(bars[0].props.style.height).toBe(2);

      const fill = bars[0].props.children;
      expect(fill.props.style.width).toBe("25%");
      expect(fill.props.style.background).toBe("var(--deckify-accent, #1DB954)");
    });

    it("omits progress bar when showProgress is false", () => {
      const { getTree } = render({
        track: { name: "No Progress Song" },
        isPlaying: true,
        showProgress: false,
        positionMs: 30000,
        durationMs: 120000,
      });

      const bars = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-progress-bar"
      );
      expect(bars.length).toBe(0);
    });

    it("omits progress bar when durationMs is 0", () => {
      const { getTree } = render({
        track: { name: "Zero Duration Song" },
        isPlaying: true,
        showProgress: true,
        positionMs: 0,
        durationMs: 0,
      });

      const bars = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-progress-bar"
      );
      expect(bars.length).toBe(0);
    });
  });

  describe("Live Synced Lyrics & Autohide 2.0 (Phase 10)", () => {
    const sampleLyrics = [
      { time_ms: 1000, text: "First lyric line" },
      { time_ms: 3000, text: "Second lyric line" },
      { time_ms: 6000, text: "Third lyric line" },
    ];

    it("advances synced lyrics via discrete setTimeout without setInterval or rAF", () => {
      const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
      const { getTree } = render({
        track: { track_id: "t1", name: "Lyric Track", artist: "Artist" },
        isPlaying: true,
        visible: true,
        lyricsEnabled: true,
        lyricsLoaded: true,
        syncedLyrics: sampleLyrics,
        positionMs: 0,
      });

      expect(setIntervalSpy).not.toHaveBeenCalled();

      let row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row).toBeDefined();
      expect(row.props.style.height).toBe(18);
      expect(row.props.children.props.children).toBe("♪ •••");

      // Advance to 1000ms -> line 0
      vi.advanceTimersByTime(1000);
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("First lyric line");

      // Advance another 2000ms (3000ms total) -> line 1
      vi.advanceTimersByTime(2000);
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("Second lyric line");

      setIntervalSpy.mockRestore();
    });

    it("recalculates active line and reschedules when lyricsOffsetMs changes", () => {
      const { getTree, rerender } = render({
        track: { track_id: "t2", name: "Offset Track" },
        isPlaying: true,
        visible: true,
        lyricsEnabled: true,
        lyricsLoaded: true,
        syncedLyrics: sampleLyrics,
        positionMs: 2500,
        lyricsOffsetMs: 0,
      });

      let row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("First lyric line");

      // Positive offset +600ms pushes effectivePosMs to 3100ms -> Second lyric line
      rerender({ lyricsOffsetMs: 600 });
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("Second lyric line");

      // Negative offset -1600ms pushes effectivePosMs to 900ms -> ♪ •••, then +100ms -> First lyric line
      rerender({ lyricsOffsetMs: -1600 });
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("♪ •••");

      vi.advanceTimersByTime(100);
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("First lyric line");
    });

    it("freezes activeLineIndex, clears pending timer, and dims to opacity 0.5 on pause (D-06)", () => {
      const { getTree, rerender } = render({
        track: { track_id: "t3", name: "Pause Track" },
        isPlaying: true,
        visible: true,
        lyricsEnabled: true,
        lyricsLoaded: true,
        syncedLyrics: sampleLyrics,
        positionMs: 1200,
      });

      let row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("First lyric line");
      expect(row.props.style.opacity).toBe(1);

      // Pause playback before 3000ms line
      rerender({ isPlaying: false });
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.style.opacity).toBe(0.5);
      expect(row.props.children.props.children).toBe("First lyric line");

      // Advance past 3000ms while paused: lyric remains frozen on line 0
      vi.advanceTimersByTime(3000);
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("First lyric line");
    });

    it("shows 'No synced lyrics' when lyricsLoaded is true and syncedLyrics is empty, and '♪ •••' while loading", () => {
      const { getTree, rerender } = render({
        track: { track_id: "t4", name: "Empty Lyrics Track" },
        isPlaying: true,
        visible: true,
        lyricsEnabled: true,
        lyricsLoaded: false,
        syncedLyrics: [],
        positionMs: 500,
      });

      let row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("♪ •••");

      rerender({ lyricsLoaded: true, syncedLyrics: [] });
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("No synced lyrics");
    });

    it("strictly respects autoHide=false and configurable autoHideDurationMs=10000 (D-08, D-09)", () => {
      const { getTree: getTreeNoHide } = render({
        track: { track_id: "t5", name: "Always On" },
        isPlaying: true,
        visible: true,
        autoHide: false,
        autoHideDurationMs: 3000,
      });

      vi.advanceTimersByTime(20000);
      expect(getTreeNoHide().props.style.opacity).toBe(1);

      const { getTree: getTree10s } = render({
        track: { track_id: "t6", name: "Ten Seconds" },
        isPlaying: true,
        visible: true,
        autoHide: true,
        autoHideDurationMs: 10000,
      });

      vi.advanceTimersByTime(9999);
      expect(getTree10s().props.style.opacity).toBe(1);
      vi.advanceTimersByTime(1);
      expect(getTree10s().props.style.opacity).toBe(0);
    });

    it("preserves pointerEvents: 'none' on .deckify-ingame-overlay root container (HUD-04)", () => {
      const { getTree } = render({
        track: { track_id: "t7", name: "Input Safe" },
        isPlaying: true,
        visible: true,
        lyricsEnabled: true,
        lyricsLoaded: true,
        syncedLyrics: sampleLyrics,
      });

      expect(getTree().props.className).toBe("deckify-ingame-overlay");
      expect(getTree().props.style.pointerEvents).toBe("none");
    });

    it("subtracts clamped trackLyricsOffsetMs so +500ms shifts HUD lines later and composes with lyricsOffsetMs (D-09, T-23-04)", () => {
      const { getTree, rerender } = render({
        track: { track_id: "t8", name: "Track Offset Song" },
        isPlaying: true,
        visible: true,
        lyricsEnabled: true,
        lyricsLoaded: true,
        syncedLyrics: sampleLyrics,
        positionMs: 3100,
        lyricsOffsetMs: 0,
        trackLyricsOffsetMs: 500,
      });

      // effectivePosMs = 3100 - 500 = 2600ms -> still on line 0 (1000ms), not line 1 (3000ms)
      let row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("First lyric line");

      // Advance 400ms -> effectivePosMs = 3500 - 500 = 3000ms -> line 1
      vi.advanceTimersByTime(400);
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("Second lyric line");

      // Additive with lyricsOffsetMs: +200ms global - 500ms track = -300ms net
      // At positionMs=3200ms, effective = 3200 + 200 - 500 = 2900ms -> back to line 0
      rerender({ positionMs: 3200, lyricsOffsetMs: 200, trackLyricsOffsetMs: 500 });
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("First lyric line");

      // Clamp extreme trackLyricsOffsetMs (25000ms -> 10000ms)
      // At positionMs=11100ms, effective = 11100 - 10000 = 1100ms -> line 0 (1000ms)
      rerender({ positionMs: 11100, lyricsOffsetMs: 0, trackLyricsOffsetMs: 25000 });
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.children.props.children).toBe("First lyric line");
    });

    it("renders dual and romanized_only sub-lines when romanizeOverlayEnabled is true", () => {
      const romanizedSample = [
        { time_ms: 1000, text: "ありがとう", romanized: "arigatou" },
        { time_ms: 3000, text: "Hello", romanized: undefined },
      ];

      const { getTree, rerender } = render({
        track: { track_id: "t9", name: "CJK Song" },
        isPlaying: true,
        visible: true,
        lyricsEnabled: true,
        lyricsLoaded: true,
        syncedLyrics: romanizedSample,
        positionMs: 1200,
        romanizeOverlayEnabled: true,
        romanizeDisplayStyle: "dual",
      });

      let row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.style.minHeight).toBe(32);
      expect(row.props.children[0].props.children).toBe("ありがとう");
      const romaSpan = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-romanized"
      );
      expect(romaSpan.length).toBe(1);
      expect(romaSpan[0].props.children).toBe("arigatou");

      // Switch to romanized_only
      rerender({ romanizeDisplayStyle: "romanized_only" });
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.style.height).toBe(20);
      expect(row.props.children.props.children).toBe("arigatou");
      expect(
        findNodes(
          getTree(),
          (n) => n.props && n.props["data-testid"] === "overlay-lyric-romanized"
        ).length
      ).toBe(0);

      // Non-CJK line without romanized falls back to standard single-line
      rerender({ positionMs: 3200, romanizeDisplayStyle: "dual" });
      row = findNodes(
        getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(row.props.style.height).toBe(18);
      expect(row.props.children.props.children).toBe("Hello");
    });
  });

  describe("Theme Animation Suspension (THEME-01)", () => {
    it("disables fade, lyric, and progress bar transitions when animationsSuspended is true", async () => {
      await syncThemeFromState({ accentTheme: "spotify_green", animationsSuspended: true });

      const { getTree } = render({
        track: { track_id: "t-anim", name: "Eco Track", artist: "Eco Artist" },
        isPlaying: true,
        visible: true,
        showProgress: true,
        positionMs: 5000,
        durationMs: 20000,
        lyricsEnabled: true,
        lyricsLoaded: true,
        syncedLyrics: [{ time_ms: 1000, text: "Suspended line" }],
      });

      const tree = getTree();
      expect(tree.props.style.transition).toBe("none");
      expect(tree.props.style["--deckify-accent-transition"]).toBe("none");

      const styleTags = findNodes(tree, (n) => n.type === "style");
      expect(styleTags.length).toBe(0);

      const lyricRow = findNodes(
        tree,
        (n) => n.props && n.props["data-testid"] === "overlay-lyric-row"
      )[0];
      expect(lyricRow.props.style.transition).toBe("none");
      expect(lyricRow.props.children.props.style.animation).toBe("none");

      const progressBar = findNodes(
        tree,
        (n) => n.props && n.props["data-testid"] === "overlay-progress-bar"
      )[0];
      expect(progressBar.props.children.props.style.transition).toBe("none");
    });
  });

  describe("DJ Interlude Progress Bar (DISC-04)", () => {
    it("renders overlay-progress-bar for dj_interlude even when durationMs <= 0, and hides for regular tracks with durationMs <= 0", () => {
      const regular = render({
        track: { track_id: "reg1", name: "Unknown Duration", media_type: "track" },
        isPlaying: true,
        visible: true,
        showProgress: true,
        positionMs: 5000,
        durationMs: 0,
      });
      expect(
        findNodes(
          regular.getTree(),
          (n) => n.props && n.props["data-testid"] === "overlay-progress-bar"
        ).length
      ).toBe(0);

      const dj = render({
        track: { track_id: "dj1", name: "DJ X Commentary", media_type: "dj_interlude" },
        isPlaying: true,
        visible: true,
        showProgress: true,
        positionMs: 12500,
        durationMs: 0,
      });
      const bars = findNodes(
        dj.getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-progress-bar"
      );
      expect(bars.length).toBe(1);
      expect(bars[0].props.children.props.style.width).toBe("50%");

      // Clamps to minimum 8% at positionMs=0
      dj.rerender({ positionMs: 0 });
      const barsStart = findNodes(
        dj.getTree(),
        (n) => n.props && n.props["data-testid"] === "overlay-progress-bar"
      );
      expect(barsStart[0].props.children.props.style.width).toBe("8%");
    });
  });

  describe("TV Corner Mini-HUD & Opt-In Canvas Fallback (ECO-01, ECO-02)", () => {
    it("renders data-display-mode='tv-corner' with 10-foot sizing and preserves pointerEvents: 'none'", () => {
      const { getTree } = render({
        track: {
          name: "Living Room Track",
          artist: "TV Artist",
          artwork_url: "https://i.scdn.co/image/tvart",
        },
        isPlaying: true,
        visible: true,
        displayMode: "tv-corner",
      });

      const tree = getTree();
      expect(tree.props["data-display-mode"]).toBe("tv-corner");
      expect(tree.props.style.pointerEvents).toBe("none");
      expect(tree.props.style.maxWidth).toBe(420);
      expect(tree.props.style.margin).toBeUndefined();
      expect(tree.props.style.top).toBe(24);
      expect(tree.props.style.right).toBe(24);

      const images = findNodes(
        tree,
        (node) => node.type === DeckifyImage || node.type === "DeckifyImage"
      );
      expect(images.length).toBe(1);
      expect(images[0].props.width).toBe(56);
      expect(images[0].props.height).toBe(56);
    });

    it("keeps compact data-display-mode by default", () => {
      const { getTree } = render({
        track: { name: "Compact Track" },
        isPlaying: true,
        visible: true,
      });
      expect(getTree().props["data-display-mode"]).toBe("compact");
      expect(getTree().props.style.maxWidth).toBe(320);
      expect(getTree().props.style.margin).toBeUndefined();
    });

    it("bypasses autoHideDurationMs and pause grace period when alwaysVisible is true", () => {
      const { getTree, rerender } = render({
        track: { name: "Always Visible TV Track" },
        isPlaying: true,
        visible: true,
        autoHide: true,
        autoHideDurationMs: 4000,
        alwaysVisible: true,
      });

      expect(getTree().props.style.opacity).toBe(1);
      vi.advanceTimersByTime(10000);
      expect(getTree().props.style.opacity).toBe(1);

      rerender({ isPlaying: false });
      vi.advanceTimersByTime(10000);
      expect(getTree().props.style.opacity).toBe(1);
    });

    it("renders muted looping <video> for https:// canvasUrl when ecoActive is false", () => {
      const { getTree } = render({
        track: {
          name: "Canvas Track",
          artwork_url: "https://i.scdn.co/image/static",
        },
        isPlaying: true,
        visible: true,
        canvasUrl: "https://canvaz.scdn.co/upload/artist/video.mp4",
        ecoActive: false,
      });

      const videos = findNodes(getTree(), (n) => n.type === "video");
      expect(videos.length).toBe(1);
      expect(videos[0].props.src).toBe("https://canvaz.scdn.co/upload/artist/video.mp4");
      expect(videos[0].props.muted).toBe(true);
      expect(videos[0].props.loop).toBe(true);
      expect(videos[0].props.autoPlay).toBe(true);
      expect(videos[0].props.playsInline).toBe(true);
    });

    it("suppresses Canvas <video> when canvasUrl is non-https:// or ecoActive is true", () => {
      const nonHttps = render({
        track: { name: "Http Track", artwork_url: "https://i.scdn.co/image/static" },
        isPlaying: true,
        visible: true,
        canvasUrl: "http://insecure.example/canvas.mp4",
        ecoActive: false,
      });
      expect(findNodes(nonHttps.getTree(), (n) => n.type === "video").length).toBe(0);
      expect(
        findNodes(nonHttps.getTree(), (n) => n.type === DeckifyImage || n.type === "DeckifyImage").length
      ).toBe(1);

      const eco = render({
        track: { name: "Eco Track", artwork_url: "https://i.scdn.co/image/static" },
        isPlaying: true,
        visible: true,
        canvasUrl: "https://canvaz.scdn.co/upload/artist/video.mp4",
        ecoActive: true,
      });
      expect(findNodes(eco.getTree(), (n) => n.type === "video").length).toBe(0);
      expect(
        findNodes(eco.getTree(), (n) => n.type === DeckifyImage || n.type === "DeckifyImage").length
      ).toBe(1);
    });

    it("falls back immediately to static DeckifyImage on Canvas video onError and resets on new canvasUrl", () => {
      const { getTree, rerender } = render({
        track: { name: "Fallback Track", artwork_url: "https://i.scdn.co/image/fallback" },
        isPlaying: true,
        visible: true,
        canvasUrl: "https://canvaz.scdn.co/upload/bad.mp4",
        ecoActive: false,
      });

      const videos = findNodes(getTree(), (n) => n.type === "video");
      expect(videos.length).toBe(1);

      videos[0].props.onError();

      expect(findNodes(getTree(), (n) => n.type === "video").length).toBe(0);
      const fallbackImages = findNodes(
        getTree(),
        (n) => n.type === DeckifyImage || n.type === "DeckifyImage"
      );
      expect(fallbackImages.length).toBe(1);
      expect(fallbackImages[0].props.src).toBe("https://i.scdn.co/image/fallback");

      // Updating canvasUrl resets error state and attempts the new URL
      rerender({ canvasUrl: "https://canvaz.scdn.co/upload/good.mp4" });
      const newVideos = findNodes(getTree(), (n) => n.type === "video");
      expect(newVideos.length).toBe(1);
      expect(newVideos[0].props.src).toBe("https://canvaz.scdn.co/upload/good.mp4");
    });
  });
});

describe("47-05 APP-25 overlay cover/canvas validation", () => {
  afterEach(() => {
    resetHooks();
    resetThemeBusForTest();
    vi.useRealTimers();
  });

  it("rejects prefix-bypass loopback and SVG/HTML data URIs, keeps proxied CDN artwork", () => {
    expect(resolveSafeCoverUrl("http://127.0.0.1.evil.com/img.png")).toBeNull();
    expect(resolveSafeCoverUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(resolveSafeCoverUrl("data:text/html;base64,PHNjcmlwdD4=")).toBeNull();
    expect(resolveSafeCoverUrl("https://evil.example/img.png")).toBeNull();
    expect(resolveSafeCoverUrl("data:image/jpeg;base64,ABC123")).toBe(
      "data:image/jpeg;base64,ABC123",
    );
    expect(resolveSafeCoverUrl("http://127.0.0.1:39281/art.jpg")).toBe(
      "http://127.0.0.1:39281/art.jpg",
    );
    // Allowlisted remote artwork stays for the DeckifyImage Base64 proxy.
    expect(resolveSafeCoverUrl("https://i.scdn.co/image/abc")).toBe(
      "https://i.scdn.co/image/abc",
    );
  });

  it("renders no cover image or canvas video for unsafe URLs", () => {
    const { getTree } = render({
      track: { name: "Evil Song", artwork_url: "http://127.0.0.1.evil.com/img.png" },
      isPlaying: true,
      canvasUrl: "https://evil.example/canvas.mp4",
    });
    expect(
      findNodes(getTree(), (n) => n.type === DeckifyImage || n.type === "DeckifyImage"),
    ).toHaveLength(0);
    expect(findNodes(getTree(), (n) => n.type === "video")).toHaveLength(0);
  });
});
