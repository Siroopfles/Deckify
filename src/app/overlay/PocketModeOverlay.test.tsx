import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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

vi.mock("../../i18n", () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === "pocketMode.unlockingProgress") {
        return `Unlocking... ${params?.pct ?? 0}%`;
      }
      if (key === "pocketMode.unlockHint") {
        return "Hold Y or B+A for 2s to unlock";
      }
      return key;
    },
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
        if (triggerRerender) triggerRerender();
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

import { PocketModeOverlay, PocketModeOverlayProps } from "./PocketModeOverlay";
import { GAMEPAD_BUTTON } from "../../core/chords";

type ListenerMap = Record<string, Array<(e: any) => void>>;

let listeners: ListenerMap = {};
let docListeners: ListenerMap = {};
let mockNowValue = 0;

const mockDocument = {
  addEventListener: vi.fn((type: string, cb: (e: any) => void) => {
    if (!docListeners[type]) docListeners[type] = [];
    docListeners[type].push(cb);
  }),
  removeEventListener: vi.fn((type: string, cb: (e: any) => void) => {
    if (!docListeners[type]) return;
    docListeners[type] = docListeners[type].filter((fn) => fn !== cb);
  }),
  dispatchEvent: (type: string) => {
    for (const cb of [...(docListeners[type] || [])]) {
      cb({ type });
    }
  },
};

const mockWindow: any = {
  addEventListener: vi.fn((type: string, cb: (e: any) => void) => {
    if (!listeners[type]) listeners[type] = [];
    listeners[type].push(cb);
  }),
  removeEventListener: vi.fn((type: string, cb: (e: any) => void) => {
    if (!listeners[type]) return;
    listeners[type] = listeners[type].filter((fn) => fn !== cb);
  }),
  dispatchKey: (type: "keydown" | "keyup", key: string, repeat = false) => {
    for (const cb of [...(listeners[type] || [])]) {
      cb({ key, repeat });
    }
  },
  dispatchWindowEvent: (type: string) => {
    for (const cb of [...(listeners[type] || [])]) {
      cb({ type });
    }
  },
};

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

function render(initialProps: PocketModeOverlayProps) {
  resetHooks();
  let currentProps = { ...initialProps };
  let currentTree: any = null;

  triggerRerender = () => {
    stateIndex = 0;
    refIndex = 0;
    effectIndex = 0;
    currentTree = PocketModeOverlay(currentProps);
    flushEffects();
  };

  stateIndex = 0;
  refIndex = 0;
  effectIndex = 0;
  currentTree = PocketModeOverlay(currentProps);
  flushEffects();

  return {
    getTree: () => currentTree,
    rerender: (nextProps: Partial<PocketModeOverlayProps>) => {
      currentProps = { ...currentProps, ...nextProps };
      stateIndex = 0;
      refIndex = 0;
      effectIndex = 0;
      currentTree = PocketModeOverlay(currentProps);
      flushEffects();
      return currentTree;
    },
    unmount: () => resetHooks(),
  };
}

function findNodes(tree: any, predicate: (node: any) => boolean, results: any[] = []): any[] {
  if (!tree) return results;
  if (predicate(tree)) results.push(tree);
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

describe("PocketModeOverlay (ECO-03)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    listeners = {};
    docListeners = {};
    mockNowValue = 0;
    mockWindow.addEventListener.mockClear();
    mockWindow.removeEventListener.mockClear();
    mockDocument.addEventListener.mockClear();
    mockDocument.removeEventListener.mockClear();
    delete mockWindow.SteamClient;
    delete mockWindow.FocusNavController;
    vi.stubGlobal("window", mockWindow);
    vi.stubGlobal("document", mockDocument);
  });

  afterEach(() => {
    resetHooks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("renders null when active is false", () => {
    const onUnlock = vi.fn();
    const { getTree } = render({ active: false, onUnlock });
    expect(getTree()).toBeNull();
  });

  it("renders pure #000000 fullscreen overlay with data-testid and i18n hint when active", () => {
    const onUnlock = vi.fn();
    const { getTree } = render({ active: true, onUnlock });

    const overlays = findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-overlay");
    expect(overlays.length).toBe(1);
    const overlay = overlays[0];
    expect(overlay.props.style.position).toBe("fixed");
    expect(overlay.props.style.inset).toBe(0);
    expect(overlay.props.style.zIndex).toBe(10050);
    expect(overlay.props.style.background).toBe("#000000");

    const hints = findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint");
    expect(hints.length).toBe(1);
    expect(hints[0].props.children).toBe("Hold Y or B+A for 2s to unlock");
  });

  it("captures stray clicks with preventDefault and stopPropagation", () => {
    const onUnlock = vi.fn();
    const { getTree } = render({ active: true, onUnlock });

    const overlay = findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-overlay")[0];
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    overlay.props.onClick(event);

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onUnlock).not.toHaveBeenCalled();
  });

  it("resets progress and does not unlock when pointer is released early", () => {
    const onUnlock = vi.fn();
    const { getTree } = render({ active: true, onUnlock, holdDurationMs: 2000 });

    const overlay = findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-overlay")[0];
    overlay.props.onPointerDown({ preventDefault: vi.fn(), stopPropagation: vi.fn() });

    vi.advanceTimersByTime(1000);
    expect(onUnlock).not.toHaveBeenCalled();
    const midHint = findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint")[0];
    expect(midHint.props.children).toBe("Unlocking... 50%");

    overlay.props.onPointerUp({ preventDefault: vi.fn(), stopPropagation: vi.fn() });
    const resetHint = findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint")[0];
    expect(resetHint.props.children).toBe("Hold Y or B+A for 2s to unlock");

    vi.advanceTimersByTime(3000);
    expect(onUnlock).not.toHaveBeenCalled();
  });

  it("calls onUnlock exactly once after sustained 2000ms Y key hold", () => {
    const onUnlock = vi.fn();
    render({ active: true, onUnlock, holdDurationMs: 2000 });

    mockWindow.dispatchKey("keydown", "y");
    vi.advanceTimersByTime(1999);
    expect(onUnlock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(51);
    expect(onUnlock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2000);
    expect(onUnlock).toHaveBeenCalledTimes(1);
  });

  it("supports B+A chord hold and ignores unrelated keys", () => {
    const onUnlock = vi.fn();
    render({ active: true, onUnlock, holdDurationMs: 2000 });

    // Unrelated keys (volume/skip pass-through) do not start unlock timer
    mockWindow.dispatchKey("keydown", "AudioVolumeUp");
    mockWindow.dispatchKey("keydown", "MediaTrackNext");
    vi.advanceTimersByTime(2500);
    expect(onUnlock).not.toHaveBeenCalled();

    // Holding B+A for 2000ms triggers unlock
    mockWindow.dispatchKey("keydown", "b");
    vi.advanceTimersByTime(1000);
    expect(onUnlock).not.toHaveBeenCalled();

    mockWindow.dispatchKey("keydown", "a");
    vi.advanceTimersByTime(2000);
    expect(onUnlock).toHaveBeenCalledTimes(1);
  });

  it("cleans up timers and window listeners on unmount", () => {
    const onUnlock = vi.fn();
    const { unmount } = render({ active: true, onUnlock, holdDurationMs: 2000 });

    mockWindow.dispatchKey("keydown", "y");
    vi.advanceTimersByTime(500);
    unmount();

    expect(mockWindow.removeEventListener).toHaveBeenCalledWith("keydown", expect.any(Function));
    expect(mockWindow.removeEventListener).toHaveBeenCalledWith("keyup", expect.any(Function));
    expect(mockWindow.removeEventListener).toHaveBeenCalledWith("blur", expect.any(Function));
    expect(mockDocument.removeEventListener).toHaveBeenCalledWith("visibilitychange", expect.any(Function));

    vi.advanceTimersByTime(3000);
    expect(onUnlock).not.toHaveBeenCalled();
  });

  it("captures active pointerId, ignores mismatched pointerId up/cancel, and unlocks on 2s touch hold", () => {
    const onUnlock = vi.fn();
    const { getTree } = render({ active: true, onUnlock, holdDurationMs: 2000 });
    const overlay = findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-overlay")[0];
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();

    overlay.props.onPointerDown({
      pointerId: 7,
      currentTarget: { setPointerCapture, releasePointerCapture },
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(setPointerCapture).toHaveBeenCalledWith(7);

    vi.advanceTimersByTime(1000);
    expect(findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint")[0].props.children)
      .toBe("Unlocking... 50%");

    // Mismatched pointerId must NOT cancel or release active hold
    overlay.props.onPointerUp({
      pointerId: 99,
      currentTarget: { releasePointerCapture },
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    overlay.props.onPointerCancel({
      pointerId: 99,
      currentTarget: { releasePointerCapture },
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(releasePointerCapture).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1050);
    expect(onUnlock).toHaveBeenCalledTimes(1);
  });

  it("unlocks via 2s gamepad L1+R1 hold through FocusNavController and drives progress", () => {
    let onDown: ((btn: number) => void) | null = null;
    let onUp: ((btn: number) => void) | null = null;
    const unregDown = vi.fn();
    const unregUp = vi.fn();
    mockWindow.FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
            onDown = cb;
            return unregDown;
          },
          RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
            onUp = cb;
            return unregUp;
          },
        },
      ],
    };

    const onUnlock = vi.fn();
    const { getTree, unmount } = render({ active: true, onUnlock, holdDurationMs: 2000 });
    expect(onDown).toBeTypeOf("function");
    expect(onUp).toBeTypeOf("function");
    expect(findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-gamepad-hint").length).toBe(1);

    // Only L1 does not start hold
    onDown!(GAMEPAD_BUTTON.BUMPER_LEFT);
    vi.advanceTimersByTime(1000);
    expect(onUnlock).not.toHaveBeenCalled();
    expect(findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint")[0].props.children)
      .toBe("Hold Y or B+A for 2s to unlock");

    // L1 + R1 drives progress and unlocks after 2s
    onDown!(GAMEPAD_BUTTON.BUMPER_RIGHT);
    vi.advanceTimersByTime(1000);
    expect(findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint")[0].props.children)
      .toBe("Unlocking... 50%");
    expect(onUnlock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1050);
    expect(onUnlock).toHaveBeenCalledTimes(1);

    unmount();
    expect(unregDown).toHaveBeenCalledTimes(1);
    expect(unregUp).toHaveBeenCalledTimes(1);
  });

  it("resets hold progress on visibilitychange, blur, pointercancel, and >500ms suspend delta jump", () => {
    const onUnlock = vi.fn();
    const { getTree } = render({ active: true, onUnlock, holdDurationMs: 2000 });
    const overlay = findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-overlay")[0];

    // 1. visibilitychange resets
    mockWindow.dispatchKey("keydown", "y");
    vi.advanceTimersByTime(1000);
    mockDocument.dispatchEvent("visibilitychange");
    expect(findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint")[0].props.children)
      .toBe("Hold Y or B+A for 2s to unlock");
    vi.advanceTimersByTime(2500);
    expect(onUnlock).not.toHaveBeenCalled();

    // 2. blur resets
    mockWindow.dispatchKey("keydown", "y");
    vi.advanceTimersByTime(1000);
    mockWindow.dispatchWindowEvent("blur");
    expect(findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint")[0].props.children)
      .toBe("Hold Y or B+A for 2s to unlock");
    vi.advanceTimersByTime(2500);
    expect(onUnlock).not.toHaveBeenCalled();

    // 3. pointercancel resets
    overlay.props.onPointerDown({
      pointerId: 3,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    vi.advanceTimersByTime(1000);
    overlay.props.onPointerCancel({
      pointerId: 3,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint")[0].props.children)
      .toBe("Hold Y or B+A for 2s to unlock");
    vi.advanceTimersByTime(2500);
    expect(onUnlock).not.toHaveBeenCalled();

    // 4. >500ms monotonic clock jump (sleep/wake) resets instead of unlocking
    const origPerfNow = globalThis.performance.now.bind(globalThis.performance);
    mockNowValue = 1000;
    const perfSpy = vi.spyOn(globalThis.performance, "now").mockImplementation(() => mockNowValue);
    try {
      mockWindow.dispatchKey("keydown", "y");
      mockNowValue = 1050;
      vi.advanceTimersByTime(50);
      mockNowValue = 4000; // +2950ms suspend jump
      vi.advanceTimersByTime(50);
      expect(onUnlock).not.toHaveBeenCalled();
      expect(findNodes(getTree(), (n) => n.props?.["data-testid"] === "pocket-mode-hint")[0].props.children)
        .toBe("Hold Y or B+A for 2s to unlock");
    } finally {
      perfSpy.mockRestore();
      void origPerfNow;
    }
  });
});
