import { beforeEach, describe, expect, it, vi } from "vitest";

interface RefCell<T> {
  current: T;
}

interface CallbackCell {
  fn: unknown;
  deps: readonly unknown[] | undefined;
}

const hookState = {
  refs: [] as RefCell<unknown>[],
  refIdx: 0,
  callbacks: [] as CallbackCell[],
  cbIdx: 0,
  lastGetSnapshot: null as (() => unknown) | null,
  lastSubscribe: null as ((listener: () => void) => () => void) | null,
  renderCount: 0,
  resetForRender() {
    this.refIdx = 0;
    this.cbIdx = 0;
  },
  resetAll() {
    this.refs = [];
    this.callbacks = [];
    this.lastGetSnapshot = null;
    this.lastSubscribe = null;
    this.renderCount = 0;
    this.resetForRender();
  },
};

function depsEqual(
  prev: readonly unknown[] | undefined,
  next: readonly unknown[] | undefined,
): boolean {
  if (!prev || !next || prev.length !== next.length) return false;
  return prev.every((item, i) => Object.is(item, next[i]));
}

vi.mock("react", () => ({
  useRef: <T>(initial: T): RefCell<T> => {
    const idx = hookState.refIdx++;
    if (idx >= hookState.refs.length) {
      hookState.refs.push({ current: initial });
    }
    return hookState.refs[idx] as RefCell<T>;
  },
  useCallback: <T extends (...args: never[]) => unknown>(
    fn: T,
    deps?: readonly unknown[],
  ): T => {
    const idx = hookState.cbIdx++;
    const prev = hookState.callbacks[idx];
    if (prev && depsEqual(prev.deps, deps)) {
      return prev.fn as T;
    }
    hookState.callbacks[idx] = { fn, deps };
    return fn;
  },
  useSyncExternalStore: (
    subscribe: (listener: () => void) => () => void,
    getSnapshot: () => unknown,
  ) => {
    hookState.lastSubscribe = subscribe;
    hookState.lastGetSnapshot = getSnapshot;
    return getSnapshot();
  },
}));

import { createExternalStore, createStoreHook } from "./storeFactory";

interface TestState {
  count: number;
  label: string;
  unrelated: number;
}

describe("createStoreHook selector stability (FE-CORE-06)", () => {
  beforeEach(() => {
    hookState.resetAll();
  });

  it("returns the same derived object reference across unchanged snapshots and avoids calling selector repeatedly", () => {
    const store = createExternalStore<TestState>({
      count: 1,
      label: "alpha",
      unrelated: 0,
    });
    const useStore = createStoreHook(store);
    const selector = vi.fn((s: TestState) => ({ count: s.count, label: s.label }));

    hookState.resetForRender();
    const first = useStore(selector);

    // Calling getSnapshot again with unchanged snapshot must return identical ref without re-running selector
    const second = hookState.lastGetSnapshot!();
    expect(second).toBe(first);
    expect(selector).toHaveBeenCalledTimes(1);

    // Re-render with unchanged snapshot and same selector
    hookState.resetForRender();
    const third = useStore(selector);
    expect(third).toBe(first);
    expect(selector).toHaveBeenCalledTimes(1);
  });

  it("preserves derived object reference when unrelated store fields change (no render loop)", () => {
    const store = createExternalStore<TestState>({
      count: 1,
      label: "alpha",
      unrelated: 0,
    });
    const useStore = createStoreHook(store);
    const selector = (s: TestState) => ({ count: s.count, label: s.label });

    hookState.resetForRender();
    const first = useStore(selector);

    // Update unrelated field
    store.setState({ unrelated: 42 });
    hookState.resetForRender();
    const afterUnrelated = useStore(selector);
    expect(afterUnrelated).toBe(first);

    // Update a selected field -> new reference returned
    store.setState({ count: 2 });
    hookState.resetForRender();
    const afterSelected = useStore(selector);
    expect(afterSelected).not.toBe(first);
    expect(afterSelected).toEqual({ count: 2, label: "alpha" });
  });

  it("preserves derived array reference when elements are shallow-equal", () => {
    const store = createExternalStore<TestState>({
      count: 5,
      label: "beta",
      unrelated: 0,
    });
    const useStore = createStoreHook(store);

    hookState.resetForRender();
    const first = useStore((s) => [s.count, s.label]);

    store.setState({ unrelated: 99 });
    hookState.resetForRender();
    const second = useStore((s) => [s.count, s.label]);
    expect(second).toBe(first);
  });

  it("simulates React useSyncExternalStore tearing check without infinite loop", () => {
    const store = createExternalStore<TestState>({
      count: 1,
      label: "gamma",
      unrelated: 0,
    });
    const useStore = createStoreHook(store);

    // Inline derived object selector would previously loop forever because every call returned a new object
    hookState.resetForRender();
    const value1 = useStore((s) => ({ count: s.count, label: s.label }));
    const value2 = hookState.lastGetSnapshot!();
    const value3 = hookState.lastGetSnapshot!();

    expect(Object.is(value1, value2)).toBe(true);
    expect(Object.is(value2, value3)).toBe(true);
  });

  it("returns raw snapshot when no selector is provided", () => {
    const store = createExternalStore<TestState>({
      count: 1,
      label: "raw",
      unrelated: 0,
    });
    const useStore = createStoreHook(store);

    hookState.resetForRender();
    const snap1 = useStore();
    expect(snap1).toBe(store.getSnapshot());
  });
});
