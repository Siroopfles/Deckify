import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const stateSlots: unknown[] = [];
let stateCursor = 0;
let effectCallbacks: Array<() => unknown> = [];
const effectCleanups: Array<() => void> = [];

function resetHooks() {
  stateCursor = 0;
  effectCallbacks = [];
}

function flushEffects() {
  for (const fn of effectCallbacks) {
    const cleanup = fn();
    if (typeof cleanup === "function") {
      effectCleanups.push(cleanup as () => void);
    }
  }
  effectCallbacks = [];
}

function cleanupEffects() {
  while (effectCleanups.length > 0) {
    const fn = effectCleanups.pop();
    if (fn) fn();
  }
}

vi.mock("react", () => ({
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  useState: (init: unknown) => {
    const idx = stateCursor++;
    if (!(idx in stateSlots)) {
      stateSlots[idx] = typeof init === "function" ? (init as () => unknown)() : init;
    }
    const setter = (val: unknown) => {
      stateSlots[idx] = typeof val === "function" ? (val as (prev: unknown) => unknown)(stateSlots[idx]) : val;
    };
    return [stateSlots[idx], setter];
  },
  useEffect: (fn: () => unknown) => {
    effectCallbacks.push(fn);
  },
  useRef: (init: unknown) => {
    const idx = stateCursor++;
    if (!(idx in stateSlots)) {
      stateSlots[idx] = { current: init };
    }
    return stateSlots[idx];
  },
  useCallback: (fn: unknown) => fn,
}));

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: (type: unknown, props: Record<string, unknown>, key?: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: (type: unknown, props: Record<string, unknown>, key?: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: unknown, props: Record<string, unknown>, key?: unknown) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("@decky/ui", () => ({
  ModalRoot: "ModalRoot",
  DialogButton: "DialogButton",
  Focusable: "Focusable",
}));

import { setUiLanguage } from "../../i18n";
import {
  LatencyCalibrationModal,
  LatencyCalibrationModalProps,
  clampLatencyOffsetMs,
  computeTapDeltaMs,
  computeAverageOffsetMs,
} from "./LatencyCalibrationModal";

interface VNode {
  type: unknown;
  props: Record<string, unknown>;
}

function findAll(node: unknown, pred: (n: VNode) => boolean, out: VNode[] = []): VNode[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, pred, out);
    return out;
  }
  const vn = node as VNode;
  if (vn.props && pred(vn)) out.push(vn);
  if (vn.props?.children) findAll(vn.props.children, pred, out);
  return out;
}

function findByTestId(root: unknown, id: string): VNode | undefined {
  return findAll(root, (n) => n.props["data-testid"] === id)[0];
}

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join("");
  const vn = node as VNode;
  return collectText(vn.props?.children);
}

function renderModal(props: LatencyCalibrationModalProps) {
  resetHooks();
  const tree = LatencyCalibrationModal(props);
  flushEffects();
  return tree;
}

function rerenderModal(props: LatencyCalibrationModalProps) {
  resetHooks();
  return LatencyCalibrationModal(props);
}

describe("LatencyCalibrationModal helpers", () => {
  it("clamps latency offset to [-500, 500] and handles non-finite inputs", () => {
    expect(clampLatencyOffsetMs(-999)).toBe(-500);
    expect(clampLatencyOffsetMs(999)).toBe(500);
    expect(clampLatencyOffsetMs(NaN)).toBe(0);
    expect(clampLatencyOffsetMs(Infinity)).toBe(0);
    expect(clampLatencyOffsetMs(180)).toBe(180);
    expect(clampLatencyOffsetMs(-125.4)).toBe(-125);
  });

  it("computes signed tap delta clamped to [-500, 500]", () => {
    expect(computeTapDeltaMs(1180, 1000)).toBe(180);
    expect(computeTapDeltaMs(850, 1000)).toBe(-150);
    expect(computeTapDeltaMs(2000, 1000)).toBe(500);
    expect(computeTapDeltaMs(100, 1000)).toBe(-500);
  });

  it("computes rounded mean offset across samples", () => {
    expect(computeAverageOffsetMs([])).toBe(0);
    expect(computeAverageOffsetMs([100, 200, 150])).toBe(150);
    expect(computeAverageOffsetMs([600, 700])).toBe(500);
    expect(computeAverageOffsetMs([NaN, 120, 180])).toBe(150);
  });
});

describe("LatencyCalibrationModal component", () => {
  const originalWindow = (globalThis as unknown as { window?: unknown }).window;

  beforeEach(() => {
    setUiLanguage("en");
    vi.useFakeTimers();
    stateSlots.length = 0;
    cleanupEffects();
  });

  afterEach(() => {
    cleanupEffects();
    vi.useRealTimers();
    setUiLanguage("auto");
    (globalThis as unknown as { window?: unknown }).window = originalWindow;
  });

  it("uses flow-children='horizontal' and falls back cleanly when AudioContext is undefined", () => {
    (globalThis as unknown as { window?: unknown }).window = { AudioContext: undefined };
    const props: LatencyCalibrationModalProps = {
      isOpen: true,
      targetLabel: "Sony WH-1000XM5",
      sinkKey: "bluez_output.AA_BB_CC_DD_EE_FF",
      initialOffsetMs: 120,
      onSave: vi.fn(),
      onClose: vi.fn(),
    };

    renderModal(props);
    const tree = rerenderModal(props);

    expect(findByTestId(tree, "latency-pulse-ring")).toBeTruthy();
    expect(findByTestId(tree, "latency-tap-btn")).toBeTruthy();
    expect(findByTestId(tree, "latency-offset-slider")).toBeTruthy();
    expect(findByTestId(tree, "latency-visual-fallback-note")).toBeTruthy();
    expect(collectText(findByTestId(tree, "latency-target-sink"))).toContain("bluez_output.AA_BB_CC_DD_EE_FF");
    expect(collectText(findByTestId(tree, "latency-offset-value"))).toBe("+120 ms");

    const focusables = findAll(tree, (n) => n.type === "Focusable");
    expect(focusables.length).toBeGreaterThanOrEqual(3);
    expect(focusables[0].props["flow-children"]).toBe("column");
    expect(focusables[0].props.onCancelButton).toBe(props.onClose);
    const horizontalRows = focusables.filter((f) => f.props["flow-children"] === "horizontal");
    expect(horizontalRows.length).toBeGreaterThanOrEqual(2);
  });

  it("falls back gracefully when AudioContext constructor throws", () => {
    (globalThis as unknown as { window?: unknown }).window = {
      AudioContext: function ThrowingAudioContext() {
        throw new Error("CEF AudioContext blocked");
      },
    };
    const props: LatencyCalibrationModalProps = {
      isOpen: true,
      initialOffsetMs: 0,
      onSave: vi.fn(),
      onClose: vi.fn(),
    };

    renderModal(props);
    const tree = rerenderModal(props);

    expect(findByTestId(tree, "latency-visual-fallback-note")).toBeTruthy();
    expect(collectText(findByTestId(tree, "latency-target-sink"))).toContain("Global Fallback");
  });

  it("adjusts offset with slider/nudge and invokes onSave with clamped value", async () => {
    (globalThis as unknown as { window?: unknown }).window = { AudioContext: undefined };
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const props: LatencyCalibrationModalProps = {
      isOpen: true,
      initialOffsetMs: 100,
      onSave,
      onClose,
    };

    renderModal(props);
    let tree = rerenderModal(props);

    const slider = findByTestId(tree, "latency-offset-slider")!;
    (slider.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: "220" } });
    tree = rerenderModal(props);
    expect(collectText(findByTestId(tree, "latency-offset-value"))).toBe("+220 ms");

    (findByTestId(tree, "latency-nudge-plus")!.props.onClick as () => void)();
    tree = rerenderModal(props);
    expect(collectText(findByTestId(tree, "latency-offset-value"))).toBe("+230 ms");

    (findByTestId(tree, "latency-nudge-minus")!.props.onClick as () => void)();
    tree = rerenderModal(props);
    expect(collectText(findByTestId(tree, "latency-offset-value"))).toBe("+220 ms");

    await (findByTestId(tree, "latency-save-btn")!.props.onClick as () => Promise<void>)();
    expect(onSave).toHaveBeenCalledWith(220);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("records tap timing samples and updates average offset", () => {
    (globalThis as unknown as { window?: unknown }).window = { AudioContext: undefined };
    const props: LatencyCalibrationModalProps = {
      isOpen: true,
      initialOffsetMs: 0,
      onSave: vi.fn(),
      onClose: vi.fn(),
    };

    renderModal(props);
    vi.advanceTimersByTime(180);

    let tree = rerenderModal(props);
    (findByTestId(tree, "latency-tap-btn")!.props.onClick as () => void)();
    tree = rerenderModal(props);
    expect(collectText(findByTestId(tree, "latency-sample-count"))).toContain("Samples: 1/8");
    expect(collectText(findByTestId(tree, "latency-offset-value"))).toBe("+180 ms");

    (findByTestId(tree, "latency-reset-btn")!.props.onClick as () => void)();
    tree = rerenderModal(props);
    expect(collectText(findByTestId(tree, "latency-offset-value"))).toBe("0 ms");
  });

  it("cleans up cleanly on close when AudioContext has no close method", () => {
    class MockAudioContextWithoutClose {
      state = "suspended";
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
    }
    (globalThis as unknown as { window?: unknown }).window = {
      AudioContext: MockAudioContextWithoutClose,
    };
    const props: LatencyCalibrationModalProps = {
      isOpen: true,
      initialOffsetMs: 0,
      onSave: vi.fn(),
      onClose: vi.fn(),
    };

    renderModal(props);
    vi.advanceTimersByTime(500);
    expect(() => cleanupEffects()).not.toThrow();
  });

  it("auto-focuses tap button on open, closes on vgp_oncancel, and schedules synthetic click bursts", () => {
    const tapFocus = vi.fn();
    const listeners = new Map<string, EventListener>();
    const fakePanel = {
      addEventListener: (ev: string, fn: EventListener) => listeners.set(ev, fn),
      removeEventListener: (ev: string) => listeners.delete(ev),
      querySelector: (sel: string) => (sel === '[data-testid="latency-tap-btn"]' ? { focus: tapFocus } : null),
      contains: () => false,
    };
    const origRaf = (globalThis as unknown as { requestAnimationFrame?: unknown }).requestAnimationFrame;
    const origCaf = (globalThis as unknown as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;
    (globalThis as unknown as { requestAnimationFrame: (cb: () => void) => number }).requestAnimationFrame = (cb) => {
      cb();
      return 1;
    };
    (globalThis as unknown as { cancelAnimationFrame: (id: number) => void }).cancelAnimationFrame = vi.fn();

    const createdOscs: Array<{ type: string; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> = [];
    class MockAudioContext {
      state = "running";
      currentTime = 1.0;
      destination = {};
      createOscillator = () => {
        const osc = {
          type: "",
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        createdOscs.push(osc);
        return osc;
      };
      createGain = () => ({
        gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
      });
      close = vi.fn().mockResolvedValue(undefined);
    }
    (globalThis as unknown as { window?: unknown }).window = { AudioContext: MockAudioContext };

    const onClose = vi.fn();
    const props: LatencyCalibrationModalProps = {
      isOpen: true,
      initialOffsetMs: 0,
      onSave: vi.fn(),
      onClose,
    };

    try {
      resetHooks();
      const tree = LatencyCalibrationModal(props);
      const modalDiv = findByTestId(tree, "latency-calibration-modal")!;
      // Attach mock DOM panel ref before flushing effects
      const refObj = modalDiv.props.ref as { current: unknown } | undefined;
      if (refObj) refObj.current = fakePanel;
      flushEffects();

      expect(tapFocus).toHaveBeenCalledTimes(1);
      expect(createdOscs.length).toBeGreaterThanOrEqual(2);
      expect(createdOscs[0].type).toBe("triangle");
      expect(createdOscs[1].type).toBe("sine");
      expect(createdOscs[0].start).toHaveBeenCalledTimes(1);
      expect(createdOscs[1].start).toHaveBeenCalledTimes(1);

      const cancelHandler = listeners.get("vgp_oncancel");
      expect(cancelHandler).toBeDefined();
      cancelHandler!({ preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as unknown as Event);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      (globalThis as unknown as { requestAnimationFrame?: unknown }).requestAnimationFrame = origRaf;
      (globalThis as unknown as { cancelAnimationFrame?: unknown }).cancelAnimationFrame = origCaf;
    }
  });
});
