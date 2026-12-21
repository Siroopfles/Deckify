// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockFindInReactTree = vi.fn();
const mockGetReactRoot = vi.fn();

vi.mock("react", () => ({
  cloneElement: (el: Record<string, unknown>, props?: Record<string, unknown>, children?: unknown) => ({
    ...el,
    props: {
      ...(el.props as Record<string, unknown>),
      ...(props ?? {}),
      ...(children !== undefined ? { children } : {}),
    },
  }),
  createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
    type,
    key: props?.key ?? null,
    props: {
      ...(props ?? {}),
      ...(children.length > 0 ? { children: children.length === 1 ? children[0] : children } : {}),
    },
  }),
  isValidElement: () => false,
}));

vi.mock("@decky/ui", () => ({
  findInReactTree: (...args: unknown[]) => mockFindInReactTree(...args),
  getReactRoot: (...args: unknown[]) => mockGetReactRoot(...args),
}));

import { getMenuPosition, setMenuPosition, registerSteamMenu } from "./steamMenu";

describe("steamMenu position helpers & onSecondary", () => {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: vi.fn((key: string) => (store.has(key) ? store.get(key)! : null)),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(() => {
      store.clear();
    }),
  };

  let origWindow: unknown;
  let origDocument: unknown;
  let origLocalStorage: unknown;

  beforeEach(() => {
    vi.useFakeTimers();
    store.clear();
    mockLocalStorage.getItem.mockReset();
    mockLocalStorage.setItem.mockReset();
    mockLocalStorage.getItem.mockImplementation((key: string) =>
      store.has(key) ? store.get(key)! : null,
    );
    mockLocalStorage.setItem.mockImplementation((key: string, value: string) => {
      store.set(key, value);
    });
    mockFindInReactTree.mockReset();
    mockGetReactRoot.mockReset();

    origWindow = (globalThis as Record<string, unknown>).window;
    origDocument = (globalThis as Record<string, unknown>).document;
    origLocalStorage = (globalThis as Record<string, unknown>).localStorage;

    (globalThis as Record<string, unknown>).window = {};
    (globalThis as Record<string, unknown>).localStorage = mockLocalStorage;
    (globalThis as Record<string, unknown>).document = {
      getElementById: vi.fn(() => null),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    (globalThis as Record<string, unknown>).window = origWindow;
    (globalThis as Record<string, unknown>).document = origDocument;
    (globalThis as Record<string, unknown>).localStorage = origLocalStorage;
  });

  describe("getMenuPosition", () => {
    it("defaults to 3 when missing or empty", () => {
      expect(getMenuPosition()).toBe(3);
      store.set("DECKIFY_MENU_POSITION", "   ");
      expect(getMenuPosition()).toBe(3);
    });

    it("returns valid integer positions 1..9 and truncates decimals", () => {
      for (let i = 1; i <= 9; i++) {
        store.set("DECKIFY_MENU_POSITION", String(i));
        expect(getMenuPosition()).toBe(i);
      }
      store.set("DECKIFY_MENU_POSITION", "4.9");
      expect(getMenuPosition()).toBe(4);
    });

    it("falls back to 3 on out-of-range or invalid values", () => {
      for (const bad of ["0", "-5", "12", "NaN", "abc", "Infinity"]) {
        store.set("DECKIFY_MENU_POSITION", bad);
        expect(getMenuPosition()).toBe(3);
      }
    });

    it("falls back to 3 when localStorage throws", () => {
      const dbg = vi.spyOn(console, "debug").mockImplementation(() => {});
      mockLocalStorage.getItem.mockImplementation(() => {
        throw new Error("storage blocked");
      });
      expect(getMenuPosition()).toBe(3);
      dbg.mockRestore();
    });
  });

  describe("setMenuPosition", () => {
    it("clamps and persists integer positions 1..9", () => {
      expect(setMenuPosition(5)).toBe(5);
      expect(store.get("DECKIFY_MENU_POSITION")).toBe("5");

      expect(setMenuPosition(0)).toBe(1);
      expect(store.get("DECKIFY_MENU_POSITION")).toBe("1");

      expect(setMenuPosition(-3)).toBe(1);
      expect(store.get("DECKIFY_MENU_POSITION")).toBe("1");

      expect(setMenuPosition(99)).toBe(9);
      expect(store.get("DECKIFY_MENU_POSITION")).toBe("9");

      expect(setMenuPosition(6.8)).toBe(6);
      expect(store.get("DECKIFY_MENU_POSITION")).toBe("6");
    });

    it("falls back to 3 on non-finite / NaN input", () => {
      expect(setMenuPosition(Number.NaN)).toBe(3);
      expect(store.get("DECKIFY_MENU_POSITION")).toBe("3");

      expect(setMenuPosition(Number.POSITIVE_INFINITY)).toBe(3);
      expect(store.get("DECKIFY_MENU_POSITION")).toBe("3");
    });

    it("returns clamped value gracefully if localStorage.setItem throws", () => {
      const dbg = vi.spyOn(console, "debug").mockImplementation(() => {});
      mockLocalStorage.setItem.mockImplementation(() => {
        throw new Error("quota exceeded");
      });
      expect(setMenuPosition(7)).toBe(7);
      dbg.mockRestore();
    });
  });

  describe("registerSteamMenu onSecondary", () => {
    function setupMenuTree() {
      const menuItems: any[] = [
        {
          key: "home",
          type: "MenuItem",
          props: { label: "Home", route: "/home", onGamepadFocus: vi.fn(), icon: "H" },
        },
        {
          key: "library",
          type: "MenuItem",
          props: { label: "Library", route: "/library", onFocus: vi.fn(), icon: "L" },
        },
        {
          key: "store",
          type: "MenuItem",
          props: { label: "Store", route: "/store", onFocus: vi.fn(), icon: "S" },
        },
      ];
      const innerElement: any = { type: () => ({ props: { children: menuItems } }) };
      const parent: any = {
        type: () => ({ props: { children: { props: { children: [innerElement] } } } }),
        alternate: { type: null as unknown },
      };
      parent.alternate.type = parent.type;
      const rootNode = { memoizedProps: { navID: "MainNavMenuContainer" }, return: parent };

      (globalThis as Record<string, unknown>).document = {
        getElementById: vi.fn((id: string) => (id === "root" ? { id: "root" } : null)),
      };
      mockGetReactRoot.mockReturnValue({ root: true });
      mockFindInReactTree.mockImplementation((node: any, predicate: (n: unknown) => boolean) => {
        if (node?.root) return predicate(rootNode) ? rootNode : null;
        return predicate(menuItems) ? menuItems : null;
      });
      return { menuItems, innerElement, parent };
    }

    it("passes onSecondaryButton and custom secondaryLabel when provided", () => {
      store.set("DECKIFY_MENU_POSITION", "2");
      const { menuItems, parent } = setupMenuTree();
      const onSecondary = vi.fn();

      const unregister = registerSteamMenu({
        id: "deckify",
        label: "Spotify",
        route: "/deckify",
        icon: { type: "span", props: {} } as any,
        order: 2,
        onSecondary,
        secondaryLabel: "Positie wijzigen",
      });

      const patchedResult = parent.type() as any;
      const patchedInner = patchedResult.props.children.props.children[0];
      const rendered = patchedInner.type() as any;
      const renderedItems = rendered.props.children as any[];

      const injected = renderedItems.find((el) => el?.key === "deckify-menu:deckify");
      expect(injected).toBeDefined();
      expect(renderedItems.indexOf(injected)).toBe(1);
      expect(menuItems.some((el) => el?.key === "deckify-menu:deckify")).toBe(false);
      expect(injected.props.onSecondaryButton).toBe(onSecondary);
      expect(injected.props.onSecondaryActionDescription).toBe("Positie wijzigen");

      unregister();
    });

    it("uses 'Change Position' fallback when secondaryLabel is omitted", () => {
      const { parent } = setupMenuTree();
      const onSecondary = vi.fn();

      const unregister = registerSteamMenu({
        id: "deckify",
        label: "Spotify",
        route: "/deckify",
        icon: { type: "span", props: {} } as any,
        order: 3,
        onSecondary,
      });

      const patchedResult = parent.type() as any;
      const patchedInner = patchedResult.props.children.props.children[0];
      const rendered = patchedInner.type() as any;
      const renderedItems = rendered.props.children as any[];

      const injected = renderedItems.find((el) => el?.key === "deckify-menu:deckify");
      expect(injected.props.onSecondaryActionDescription).toBe("Change Position");
      expect(injected.props.onSecondaryButton).toBe(onSecondary);

      unregister();
    });
  });
});
