import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const findInReactTreeMock = vi.fn();
const getReactRootMock = vi.fn();

vi.mock("@decky/ui", () => ({
  findInReactTree: (...args: unknown[]) => findInReactTreeMock(...args),
  getReactRoot: (...args: unknown[]) => getReactRootMock(...args),
}));

import { getMenuPosition, registerSteamMenu, setMenuPosition } from "./steamMenu";

describe("steamMenu.tsx gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    delete (window as unknown as Record<string, unknown>).__deckifySteamMenuV1;
    findInReactTreeMock.mockReset();
    getReactRootMock.mockReset();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as unknown as Record<string, unknown>).__deckifySteamMenuV1;
    document.body.innerHTML = "";
  });

  it("handles localStorage errors, whitespace, NaN, out-of-range, and clamping", () => {
    localStorage.setItem("DECKIFY_MENU_POSITION", "   ");
    expect(getMenuPosition()).toBe(3);

    localStorage.setItem("DECKIFY_MENU_POSITION", "abc");
    expect(getMenuPosition()).toBe(3);

    localStorage.setItem("DECKIFY_MENU_POSITION", "0");
    expect(getMenuPosition()).toBe(3);

    localStorage.setItem("DECKIFY_MENU_POSITION", "12");
    expect(getMenuPosition()).toBe(3);

    expect(setMenuPosition(Number.NaN)).toBe(3);
    expect(setMenuPosition(99)).toBe(9);
    expect(setMenuPosition(-4)).toBe(1);

    vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    expect(getMenuPosition()).toBe(3);

    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("quota");
    });
    expect(setMenuPosition(5)).toBe(5);
  });

  it("handles stale revision reset, install retry cap, and plain-object tree injection", () => {
    (window as unknown as Record<string, unknown>).__deckifySteamMenuV1 = {
      entries: new Map([["old", { id: "old" }]]),
      revision: 0,
      dispose: vi.fn(),
    };
    const unregister = registerSteamMenu({
      id: "deckify",
      label: "Spotify",
      route: "/deckify",
      icon: createElement("span", null, "icon"),
      order: 3,
    });
    // Advance past 30 attempts with no #root element
    vi.advanceTimersByTime(65_000);
    // Double unregister or mismatched entry safe
    unregister();
    unregister();
  });

  it("patches render output using non-element objects and handles inject errors and disposal", () => {
    const rootEl = document.createElement("div");
    rootEl.id = "root";
    document.body.appendChild(rootEl);

    const existingItem = {
      type: "MenuItem",
      key: "steam-home",
      props: {
        label: "Home",
        route: "/home",
        onFocus: () => {},
      },
    };
    const ownedExisting = {
      type: "MenuItem",
      key: "deckify",
      props: { label: "Spotify", route: "/deckify", onFocus: () => {} },
    };
    const items = [existingItem, ownedExisting];
    const innerOutput = { props: { children: items } };
    const innerComponent = () => innerOutput;
    const renderResult = {
      props: {
        children: {
          props: {
            children: [{ type: innerComponent, props: {} }],
          },
        },
      },
    };
    const parentFiber = {
      type: () => renderResult,
      alternate: { type: () => renderResult },
    };
    const targetFiber = {
      memoizedProps: { navID: "MainNavMenuContainer" },
      return: parentFiber,
    };

    getReactRootMock.mockReturnValue(targetFiber);
    findInReactTreeMock.mockImplementation((node: unknown, predicate: (n: unknown) => boolean) => {
      if (node === targetFiber && predicate(targetFiber)) return targetFiber;
      if (node === innerOutput && predicate(items)) return items;
      return null;
    });

    setMenuPosition(9);
    const unregister = registerSteamMenu({
      id: "deckify",
      label: "Spotify",
      route: "/deckify",
      icon: createElement("span", null, "ico"),
      order: 1,
      onSecondary: () => {},
    });

    const patched = (parentFiber.type as () => typeof renderResult)();
    const wrappedInner = patched.props.children.props.children[0].type as unknown as () => {
      props: { children: unknown[] };
    };
    const injected = wrappedInner();
    expect(injected.props.children.length).toBe(2);
    // Calling patched again hits innerOriginal equality check branch
    const patchedAgain = (parentFiber.type as () => typeof renderResult)();
    expect(patchedAgain).toBeDefined();

    // Inject throwing falls back to innerOutput
    findInReactTreeMock.mockImplementationOnce(() => {
      throw new Error("tree boom");
    });
    expect(wrappedInner()).toBe(innerOutput);

    // Unregister restores original parent.type and marks disposed
    unregister();
    expect(wrappedInner()).toBe(innerOutput);
    expect((parentFiber.type as () => unknown)()).toBe(renderResult);
  });

  it("handles wrapper throwing and install throwing gracefully", () => {
    const rootEl = document.createElement("div");
    rootEl.id = "root";
    document.body.appendChild(rootEl);

    getReactRootMock.mockImplementationOnce(() => {
      throw new Error("no fiber");
    });
    const unreg = registerSteamMenu({
      id: "x",
      label: "X",
      route: "/x",
      icon: createElement("i"),
      order: 2,
    });
    unreg();
  });
});
