import { useSyncExternalStore } from "react";

export type StoreListener = () => void;

export interface ExternalStore<TState extends object> {
  getSnapshot: () => TState;
  subscribe: (listener: StoreListener) => () => void;
  setState: (partial: Partial<TState> | ((prev: TState) => Partial<TState>)) => void;
  replaceState: (next: TState) => void;
  reset: () => void;
}

/**
 * Shallow-equality comparison for plain state snapshots.
 * Uses Object.is per own enumerable key so NaN === NaN and -0 !== +0.
 */
export function shallowEqual<T extends object>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  const keysA = Object.keys(a) as Array<keyof T>;
  const keysB = Object.keys(b) as Array<keyof T>;
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !Object.is(a[key], b[key])) {
      return false;
    }
  }
  return true;
}

/**
 * Creates a zero-dependency external store compatible with React's `useSyncExternalStore`.
 * Includes shallow-equality bailout so listeners are only notified when at least one field changes.
 */
export function createExternalStore<TState extends object>(
  initialState: TState,
): ExternalStore<TState> {
  let state: TState = { ...initialState };
  const listeners = new Set<StoreListener>();

  const notify = (): void => {
    for (const listener of listeners) {
      listener();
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
      if (shallowEqual(state, next)) return;
      state = next;
      notify();
    },
    replaceState: (next) => {
      if (shallowEqual(state, next)) return;
      state = { ...next };
      notify();
    },
    reset: () => {
      const next = { ...initialState };
      if (shallowEqual(state, next)) return;
      state = next;
      notify();
    },
  };
}

/**
 * React hook factory wrapping `useSyncExternalStore` for any `ExternalStore`.
 */
export function createStoreHook<TState extends object>(store: ExternalStore<TState>) {
  function useStore(): TState;
  function useStore<TSelected>(selector: (state: TState) => TSelected): TSelected;
  function useStore<TSelected>(selector?: (state: TState) => TSelected): TState | TSelected {
    return useSyncExternalStore(
      store.subscribe,
      () => (selector ? selector(store.getSnapshot()) : store.getSnapshot()),
      () => (selector ? selector(store.getSnapshot()) : store.getSnapshot()),
    );
  }
  return useStore;
}
