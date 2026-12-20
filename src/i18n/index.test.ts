import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface MemoCell {
  value: unknown;
  deps: readonly unknown[] | undefined;
}

interface StateCell {
  value: unknown;
}

const hookState = {
  states: [] as StateCell[],
  stateIdx: 0,
  memos: [] as MemoCell[],
  memoIdx: 0,
  callbacks: [] as MemoCell[],
  cbIdx: 0,
  effects: [] as Array<() => void | (() => void)>,
  cleanups: [] as Array<() => void>,
  resetForRender() {
    this.stateIdx = 0;
    this.memoIdx = 0;
    this.cbIdx = 0;
    this.effects = [];
  },
  resetAll() {
    for (const c of this.cleanups) c();
    this.cleanups = [];
    this.states = [];
    this.memos = [];
    this.callbacks = [];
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
  useState: <T>(initial: T | (() => T)) => {
    const idx = hookState.stateIdx++;
    if (idx >= hookState.states.length) {
      const value = typeof initial === "function" ? (initial as () => T)() : initial;
      hookState.states.push({ value });
    }
    const cell = hookState.states[idx];
    const setState = (next: T | ((prev: T) => T)) => {
      cell.value = typeof next === "function" ? (next as (prev: T) => T)(cell.value as T) : next;
    };
    return [cell.value as T, setState] as const;
  },
  useSyncExternalStore: <T>(
    subscribe: (cb: () => void) => () => void,
    getSnapshot: () => T,
  ): T => {
    hookState.effects.push(() => subscribe(() => {}));
    return getSnapshot();
  },
  useEffect: (effect: () => void | (() => void)) => {
    hookState.effects.push(effect);
  },
  useCallback: <T extends (...args: never[]) => unknown>(
    fn: T,
    deps?: readonly unknown[],
  ): T => {
    const idx = hookState.cbIdx++;
    const prev = hookState.callbacks[idx];
    if (prev && depsEqual(prev.deps, deps)) {
      return prev.value as T;
    }
    hookState.callbacks[idx] = { value: fn, deps };
    return fn;
  },
  useMemo: <T>(factory: () => T, deps?: readonly unknown[]): T => {
    const idx = hookState.memoIdx++;
    const prev = hookState.memos[idx];
    if (prev && depsEqual(prev.deps, deps)) {
      return prev.value as T;
    }
    const value = factory();
    hookState.memos[idx] = { value, deps };
    return value;
  },
}));

import { clearLoadedLocales, setUiLanguage, useTranslation } from "./index";

describe("useTranslation reference stability (SH-02)", () => {
  beforeEach(() => {
    hookState.resetAll();
    clearLoadedLocales();
    setUiLanguage("en");
  });

  afterEach(() => {
    hookState.resetAll();
    setUiLanguage("auto");
    clearLoadedLocales();
  });

  it("returns referentially identical t, formatPlural, and container object across re-renders when locale is unchanged", () => {
    hookState.resetForRender();
    const first = useTranslation();
    for (const eff of hookState.effects) {
      const cleanup = eff();
      if (typeof cleanup === "function") hookState.cleanups.push(cleanup);
    }

    // Re-render without changing locale
    hookState.resetForRender();
    const second = useTranslation();

    expect(second.t).toBe(first.t);
    expect(second.formatPlural).toBe(first.formatPlural);
    expect(second).toBe(first);
    expect(second.setUiLanguage).toBe(first.setUiLanguage);
  });

  it("updates t, formatPlural, and container object references when locale changes", () => {
    hookState.resetForRender();
    const enResult = useTranslation();
    for (const eff of hookState.effects) {
      const cleanup = eff();
      if (typeof cleanup === "function") hookState.cleanups.push(cleanup);
    }

    // Switch locale
    setUiLanguage("nl");

    hookState.resetForRender();
    const nlResult = useTranslation();

    expect(nlResult.locale).toBe("nl");
    expect(nlResult.t).not.toBe(enResult.t);
    expect(nlResult.formatPlural).not.toBe(enResult.formatPlural);
    expect(nlResult).not.toBe(enResult);
  });
});
