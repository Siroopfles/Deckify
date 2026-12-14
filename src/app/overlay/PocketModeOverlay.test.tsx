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
        } catch {}
      }
      effectSlots[idx] = { effect, deps };
    }
  },
  useCallback: (fn: any) => fn,
  useMemo: (fn: any) => fn(),
}));

import { PocketModeOverlay, PocketModeOverlayProps } from "./PocketModeOverlay";

type ListenerMap = Record<string, Array<(e: any) => void>>;

let listeners: ListenerMap = {};
const mockWindow = {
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
};

function resetHooks() {
  for (const entry of effectSlots) {
    if (entry?.cleanup) {
      try {
        entry.cleanup();
      } catch {}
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
    mockWindow.addEventListener.mockClear();
    mockWindow.removeEventListener.mockClear();
    vi.stubGlobal("window", mockWindow);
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

    vi.advanceTimersByTime(3000);
    expect(onUnlock).not.toHaveBeenCalled();
  });
});
