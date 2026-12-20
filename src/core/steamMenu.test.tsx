import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

const mockFindInReactTree = vi.fn<(tree: unknown, predicate: (node: unknown) => boolean) => unknown>();
const mockGetReactRoot = vi.fn<(el: unknown) => unknown>();
const mockCreateElement = vi.fn((type: unknown, props: Record<string, unknown>) => ({
  key: props?.key ?? null,
  type,
  props,
}));

vi.mock("react", () => ({
  cloneElement: (el: Record<string, unknown>, props?: Record<string, unknown>, children?: unknown) => ({
    ...el,
    props: {
      ...(el.props as Record<string, unknown>),
      ...(props ?? {}),
      ...(children !== undefined ? { children } : {}),
    },
  }),
  createElement: (type: unknown, props: Record<string, unknown>) => mockCreateElement(type, props),
  isValidElement: () => false,
  default: {},
}));

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: vi.fn(),
  Fragment: Symbol("Fragment"),
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: vi.fn(),
  jsxs: vi.fn(),
  Fragment: Symbol("Fragment"),
}));

vi.mock("@decky/ui", () => ({
  findInReactTree: (tree: unknown, predicate: (node: unknown) => boolean) =>
    mockFindInReactTree(tree, predicate),
  getReactRoot: (el: unknown) => mockGetReactRoot(el),
}));

import { registerSteamMenu, type SteamMenuEntry } from "./steamMenu";

interface MockGlobals {
  window?: PropertyDescriptor;
  document?: PropertyDescriptor;
  localStorage?: PropertyDescriptor;
}

function makeEntry(overrides: Partial<SteamMenuEntry> = {}): SteamMenuEntry {
  return {
    id: overrides.id ?? "main",
    label: overrides.label ?? "Deckify",
    route: overrides.route ?? "/deckify",
    icon: overrides.icon ?? ({ type: "svg", props: {} } as unknown as ReactElement),
    order: overrides.order ?? 1,
    ...(overrides.onSecondary ? { onSecondary: overrides.onSecondary } : {}),
  };
}

function makeMenuItems(count = 4, useGamepadFocus = true): Array<Record<string, unknown>> {
  return Array.from({ length: count }, (_, idx) => ({
    key: `item-${idx}`,
    type: "MenuItem",
    props: {
      label: `Item ${idx + 1}`,
      route: `/route-${idx + 1}`,
      ...(useGamepadFocus ? { onGamepadFocus: vi.fn() } : { onFocus: vi.fn() }),
      icon: { type: "svg", props: { id: idx } },
    },
  }));
}

function setupFiberTree(innerFn: (...args: unknown[]) => unknown) {
  const innerEl: { type: (...args: unknown[]) => unknown } = { type: innerFn };
  const originalParent = vi.fn(() => ({
    props: { children: { props: { children: [innerEl] } } },
  }));
  const alternate = { type: originalParent as (...args: unknown[]) => unknown };
  const parent: {
    type: (...args: unknown[]) => unknown;
    alternate: { type: (...args: unknown[]) => unknown } | null;
  } = {
    type: originalParent,
    alternate,
  };
  const fiberNode = {
    memoizedProps: { navID: "MainNavMenuContainer" },
    return: parent,
  };
  return { innerEl, originalParent, alternate, parent, fiberNode };
}

describe("steamMenu", () => {
  const savedDescriptors: MockGlobals = {};
  let fakeWindow: Record<string, unknown>;
  let fakeDocument: { getElementById: ReturnType<typeof vi.fn> };
  let storageMap: Map<string, string>;
  let fakeLocalStorage: { getItem: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();

    savedDescriptors.window = Object.getOwnPropertyDescriptor(globalThis, "window");
    savedDescriptors.document = Object.getOwnPropertyDescriptor(globalThis, "document");
    savedDescriptors.localStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

    fakeWindow = {};
    fakeDocument = {
      getElementById: vi.fn(() => ({ id: "root" })),
    };
    storageMap = new Map<string, string>();
    fakeLocalStorage = {
      getItem: vi.fn((key: string) => storageMap.get(key) ?? null),
    };

    Object.defineProperty(globalThis, "window", {
      value: fakeWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: fakeDocument,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: fakeLocalStorage,
      configurable: true,
      writable: true,
    });

    mockGetReactRoot.mockReturnValue({ rootFiber: true });
    mockFindInReactTree.mockImplementation((tree, predicate) => {
      if (predicate(tree)) return tree;
      return null;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    for (const key of ["window", "document", "localStorage"] as const) {
      const desc = savedDescriptors[key];
      if (desc) {
        Object.defineProperty(globalThis, key, desc);
      } else {
        delete (globalThis as Record<string, unknown>)[key];
      }
    }
  });

  it("installs into MainNavMenuContainer, injects sorted entries, and cleans up on dispose", () => {
    const items = makeMenuItems(4, true);
    // Include previously owned items to verify deduplication before re-injection
    items.splice(
      1,
      0,
      { key: "deckify-menu:stale", props: { route: "/old", label: "Old", onFocus: vi.fn() } },
      { key: "deckify", props: { route: "/deckify", label: "Legacy", onFocus: vi.fn() } },
    );

    const innerFn = vi.fn(() => items);
    const { innerEl, originalParent, alternate, parent, fiberNode } = setupFiberTree(innerFn);

    mockFindInReactTree.mockImplementation((tree, predicate) => {
      if (tree && typeof tree === "object" && "rootFiber" in tree) {
        return predicate(fiberNode) ? fiberNode : null;
      }
      return predicate(tree) ? tree : null;
    });

    const onSecondary = vi.fn();
    const disposeB = registerSteamMenu(makeEntry({ id: "b", label: "Beta", order: 2 }));
    const disposeA = registerSteamMenu(
      makeEntry({ id: "a", label: "Alpha", order: 1, onSecondary }),
    );
    const disposeA2 = registerSteamMenu(makeEntry({ id: "a-tie", label: "Alpha Tie", order: 1 }));

    expect(parent.type).not.toBe(originalParent);
    expect(alternate.type).toBe(parent.type);

    // Invoke outer wrapper to return a cloned tree with patched inner element (no in-place mutation)
    const patchedResult = parent.type() as { props: { children: { props: { children: Array<{ type: () => unknown }> } } } };
    const patchedInner = patchedResult.props.children.props.children[0];
    expect(innerEl.type).toBe(innerFn);
    expect(patchedInner.type).not.toBe(innerFn);

    // Invoke inner wrapper to inject menu items without mutating original array
    const rendered = patchedInner.type() as Array<Record<string, unknown>>;
    expect(rendered).not.toBe(items);

    const injected = rendered.filter((el) => String(el.key || "").startsWith("deckify-menu:"));
    expect(injected.map((el) => el.key)).toEqual([
      "deckify-menu:a",
      "deckify-menu:a-tie",
      "deckify-menu:b",
    ]);
    // Default position is 3 (index 2)
    expect(rendered[2]?.key).toBe("deckify-menu:a");
    // Secondary action metadata attached only where provided
    expect((rendered[2]?.props as Record<string, unknown>).onSecondaryActionDescription).toBe(
      "Change Position",
    );
    expect((rendered[2]?.props as Record<string, unknown>).onSecondaryButton).toBe(onSecondary);
    expect((rendered[2]?.props as Record<string, unknown>).onGamepadFocus).toBeTypeOf("function");

    // Partial unregister does not tear down while entries remain
    disposeA();
    expect(parent.type).not.toBe(originalParent);

    // Removing a stale/replaced entry is a no-op
    const disposeAOverride = registerSteamMenu(makeEntry({ id: "b", label: "Beta 2", order: 2 }));
    disposeB();
    expect(parent.type).not.toBe(originalParent);

    // Removing the last entries restores original functions and strips owned items
    disposeA2();
    disposeAOverride();
    expect(parent.type).toBe(originalParent);
    expect(alternate.type).toBe(originalParent);
    expect(innerEl.type).toBe(innerFn);
    // CR-09: steamMenu never mutates `items` in-place; disposed wrapper returns original tree
    expect((patchedInner.type() as Array<Record<string, unknown>>)).toBe(items);
  });

  it("supports stored menu positions (1-9), invalid values, localStorage errors, onFocus, and children fallback", () => {
    const items = makeMenuItems(3, false);
    delete (items[0].props as Record<string, unknown>).icon;
    const innerFn = vi.fn(() => items);
    const { innerEl, parent, fiberNode } = setupFiberTree(innerFn);

    mockFindInReactTree.mockImplementation((tree, predicate) => {
      if (tree && typeof tree === "object" && "rootFiber" in tree) {
        return predicate(fiberNode) ? fiberNode : null;
      }
      return predicate(tree) ? tree : null;
    });

    const dispose = registerSteamMenu(makeEntry({ id: "pos", label: "Deckify", order: 1 }));
    const patchedResult = parent.type() as { props: { children: { props: { children: Array<{ type: () => Array<Record<string, unknown>> }> } } } };
    const patchedInner = patchedResult.props.children.props.children[0];

    // Position 9 appends after last menu item
    storageMap.set("DECKIFY_MENU_POSITION", "9");
    let renderedPos = patchedInner.type();
    expect(renderedPos[renderedPos.length - 1]?.key).toBe("deckify-menu:pos");
    const injectedProps = renderedPos[renderedPos.length - 1]?.props as Record<string, unknown>;
    expect(injectedProps.onFocus).toBeTypeOf("function");
    expect(injectedProps.children).toBeDefined();
    expect(injectedProps.icon).toBeUndefined();

    // Position beyond array length appends after last menu item
    storageMap.set("DECKIFY_MENU_POSITION", "8");
    renderedPos = patchedInner.type();
    expect(renderedPos[renderedPos.length - 1]?.key).toBe("deckify-menu:pos");

    // Out-of-range / NaN falls back to default 3 (index 2)
    storageMap.set("DECKIFY_MENU_POSITION", "99");
    renderedPos = patchedInner.type();
    expect(renderedPos[2]?.key).toBe("deckify-menu:pos");

    // Throwing localStorage falls back cleanly to default 3
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    fakeLocalStorage.getItem.mockImplementationOnce(() => {
      throw new Error("storage blocked");
    });
    renderedPos = patchedInner.type();
    expect(debugSpy).toHaveBeenCalled();
    expect(renderedPos[2]?.key).toBe("deckify-menu:pos");

    dispose();
  });

  it("handles missing menu items, missing template, and non-function inner element gracefully", () => {
    const nonFnInner = { type: "div" };
    const originalParent = vi.fn(() => ({
      props: { children: { props: { children: [nonFnInner] } } },
    }));
    const parent = { type: originalParent as (...args: unknown[]) => unknown, alternate: null };
    const fiberNode = {
      memoizedProps: { navID: "MainNavMenuContainer" },
      return: parent,
    };

    mockFindInReactTree.mockImplementation((tree, predicate) => {
      if (tree && typeof tree === "object" && "rootFiber" in tree) {
        return predicate(fiberNode) ? fiberNode : null;
      }
      return predicate(tree) ? tree : null;
    });

    const dispose1 = registerSteamMenu(makeEntry({ id: "non-fn" }));
    const res = parent.type();
    expect(res).toBeDefined();
    dispose1();

    // When findInReactTree finds no menu item array, output is returned unchanged
    const innerFn = vi.fn(() => ({ notItems: true }));
    const tree2 = setupFiberTree(innerFn);
    mockFindInReactTree.mockImplementation((tree, predicate) => {
      if (tree && typeof tree === "object" && "rootFiber" in tree) {
        return predicate(tree2.fiberNode) ? tree2.fiberNode : null;
      }
      return null;
    });
    const dispose2 = registerSteamMenu(makeEntry({ id: "no-items" }));
    tree2.parent.type();
    expect(tree2.innerEl.type()).toEqual({ notItems: true });

    // When all items are owned (no template left after removal), output is returned unchanged
    const ownedOnly = [
      { key: "deckify-menu:only", type: "MenuItem", props: { route: "/deckify", label: "D", onFocus: vi.fn() } },
    ];
    innerFn.mockReturnValue(ownedOnly as unknown as { notItems: boolean });
    mockFindInReactTree.mockImplementation((tree, predicate) => {
      if (tree && typeof tree === "object" && "rootFiber" in tree) {
        return predicate(tree2.fiberNode) ? tree2.fiberNode : null;
      }
      return predicate(tree) ? tree : null;
    });
    expect(tree2.innerEl.type()).toBe(ownedOnly);
    dispose2();
  });

  it("evicts oldest tracked elements and arrays beyond 32 entries", () => {
    const innerFn = vi.fn(() => makeMenuItems(2, true));
    const { originalParent, parent, fiberNode } = setupFiberTree(innerFn);

    const renderedElements: Array<{ type: (...args: unknown[]) => unknown }> = [];
    originalParent.mockImplementation(() => {
      const el = { type: innerFn as (...args: unknown[]) => unknown };
      renderedElements.push(el);
      return { props: { children: { props: { children: [el] } } } };
    });

    mockFindInReactTree.mockImplementation((tree, predicate) => {
      if (tree && typeof tree === "object" && "rootFiber" in tree) {
        return predicate(fiberNode) ? fiberNode : null;
      }
      return predicate(tree) ? tree : null;
    });

    const dispose = registerSteamMenu(makeEntry({ id: "cap" }));
    for (let i = 0; i < 35; i++) {
      parent.type();
      innerFn.mockReturnValueOnce(makeMenuItems(2, true));
      renderedElements[i].type();
    }
    dispose();
    // Oldest evicted element remains wrapped while newest is restored
    expect(renderedElements[34].type).toBe(innerFn);
  });

  it("retries up to 30 times when root/fiber is missing and clears timer on error or max attempts", () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    fakeDocument.getElementById.mockReturnValue(null);

    const dispose = registerSteamMenu(makeEntry({ id: "retry" }));
    // Initial attempt already ran
    vi.advanceTimersByTime(2000 * 30);
    // Subsequent ticks should not run anything after reaching 30 attempts
    const callsAfterCap = fakeDocument.getElementById.mock.calls.length;
    vi.advanceTimersByTime(2000 * 5);
    expect(fakeDocument.getElementById.mock.calls.length).toBe(callsAfterCap);
    dispose();

    // Missing fiber / non-function return type returns false and retries
    fakeDocument.getElementById.mockReturnValue({ id: "root" });
    mockFindInReactTree.mockReturnValue({
      memoizedProps: { navID: "MainNavMenuContainer" },
      return: { type: "not-a-function" },
    });
    const disposeBadType = registerSteamMenu(makeEntry({ id: "bad-type" }));
    vi.advanceTimersByTime(2000);
    disposeBadType();

    // Error during install is caught and logged at debug level
    mockGetReactRoot.mockImplementationOnce(() => {
      throw new Error("fiber crash");
    });
    const disposeErr = registerSteamMenu(makeEntry({ id: "err" }));
    expect(debugSpy).toHaveBeenCalled();
    disposeErr();
  });

  it("resets stale state revision by clearing previous timer and calling previous dispose", () => {
    const prevDispose = vi.fn();
    const prevTimer = setInterval(() => {}, 1000);
    fakeWindow.__deckifySteamMenuV1 = {
      entries: new Map(),
      dispose: prevDispose,
      timer: prevTimer,
      revision: 0,
    };
    fakeDocument.getElementById.mockReturnValue(null);

    const dispose = registerSteamMenu(makeEntry({ id: "rev" }));
    expect(prevDispose).toHaveBeenCalledTimes(1);
    expect((fakeWindow.__deckifySteamMenuV1 as { revision: number }).revision).toBe(1);
    dispose();
  });
});
