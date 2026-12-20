import { useCallback, useRef, useSyncExternalStore } from "react";

export type StoreListener = () => void;

export interface ExternalStore<TState extends object> {
  getSnapshot: () => TState;
  subscribe: (listener: StoreListener) => () => void;
  setState: (partial: Partial<TState> | ((prev: TState) => Partial<TState>)) => void;
  replaceState: (next: TState) => void;
  reset: () => void;
}

export interface ExternalStoreOptions {
  ignoreKeys?: readonly string[];
}

/**
 * Shallow-equality comparison for plain state snapshots.
 * Uses Object.is per own enumerable key so NaN === NaN and -0 !== +0.
 */
export function shallowEqual<T extends object>(
  a: T,
  b: T,
  ignoreKeys?: readonly string[],
): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  const ignored = ignoreKeys && ignoreKeys.length > 0 ? new Set(ignoreKeys) : null;
  const keysA = (Object.keys(a) as Array<keyof T>).filter(
    (k) => !ignored || !ignored.has(String(k)),
  );
  const keysB = (Object.keys(b) as Array<keyof T>).filter(
    (k) => !ignored || !ignored.has(String(k)),
  );
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !Object.is(a[key], b[key])) {
      return false;
    }
  }
  return true;
}

function cloneShallowState<T extends object>(src: T): T {
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    const val = (src as Record<string, unknown>)[key];
    copy[key] = Array.isArray(val) ? [...val] : val;
  }
  return copy as T;
}

/**
 * Creates a zero-dependency external store compatible with React's `useSyncExternalStore`.
 * Includes shallow-equality bailout so listeners are only notified when at least one field changes.
 */
export function createExternalStore<TState extends object>(
  initialState: TState,
  options?: ExternalStoreOptions,
): ExternalStore<TState> {
  let state: TState = cloneShallowState(initialState);
  const listeners = new Set<StoreListener>();
  const ignoreKeys = options?.ignoreKeys;

  const notify = (): void => {
    for (const listener of Array.from(listeners)) {
      try {
        listener();
      } catch (err) {
        console.debug("[Deckify Store] subscriber error:", err);
      }
    }
  };

  return {
    getSnapshot: () => state,
    subscribe: (listener: StoreListener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setState: (partial) => {
      const patch = typeof partial === "function" ? partial(state) : partial;
      const next = { ...state, ...patch };
      if (shallowEqual(state, next, ignoreKeys)) return;
      state = next;
      notify();
    },
    replaceState: (next) => {
      if (shallowEqual(state, next, ignoreKeys)) return;
      state = { ...next };
      notify();
    },
    reset: () => {
      const next = cloneShallowState(initialState);
      if (shallowEqual(state, next, ignoreKeys)) return;
      state = next;
      notify();
    },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function areSelectedEqual(prev: unknown, next: unknown): boolean {
  if (Object.is(prev, next)) return true;
  if (Array.isArray(prev) && Array.isArray(next)) {
    if (prev.length !== next.length) return false;
    for (let i = 0; i < prev.length; i++) {
      if (!Object.is(prev[i], next[i])) return false;
    }
    return true;
  }
  if (isPlainObject(prev) && isPlainObject(next)) {
    return shallowEqual(prev, next);
  }
  return false;
}

interface SelectorCache<TState, TSelected> {
  initialized: boolean;
  snapshot: TState | undefined;
  selector: ((state: TState) => TSelected) | undefined;
  selected: TSelected | undefined;
}

/**
 * React hook factory wrapping `useSyncExternalStore` for any `ExternalStore`.
 * Caches the last `(snapshot, selector, selected)` tuple so derived object/array
 * selectors stay referentially stable across unchanged snapshots.
 */
export function createStoreHook<TState extends object>(store: ExternalStore<TState>) {
  function useStore(): TState;
  function useStore<TSelected>(selector: (state: TState) => TSelected): TSelected;
  function useStore<TSelected>(selector?: (state: TState) => TSelected): TState | TSelected {
    const cacheRef = useRef<SelectorCache<TState, TSelected>>({
      initialized: false,
      snapshot: undefined,
      selector: undefined,
      selected: undefined,
    });

    const getSnapshot = useCallback((): TState | TSelected => {
      const snapshot = store.getSnapshot();
      if (!selector) {
        return snapshot;
      }
      const cache = cacheRef.current;
      if (
        cache.initialized &&
        Object.is(snapshot, cache.snapshot) &&
        Object.is(selector, cache.selector)
      ) {
        return cache.selected as TSelected;
      }
      const next = selector(snapshot);
      if (cache.initialized && areSelectedEqual(cache.selected, next)) {
        cache.snapshot = snapshot;
        cache.selector = selector;
        return cache.selected as TSelected;
      }
      cache.initialized = true;
      cache.snapshot = snapshot;
      cache.selector = selector;
      cache.selected = next;
      return next;
    }, [selector]);

    return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
  }
  return useStore;
}
