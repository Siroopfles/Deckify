import { act, renderHook } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChordBindingsMap } from "../contracts/types";

const {
  apiListeners,
  toastMock,
  rpcMock,
  extractAccentMock,
  steamRootRef,
  findInTreeImpl,
} = vi.hoisted(() => ({
  apiListeners: new Map<string, Array<(...args: unknown[]) => unknown>>(),
  toastMock: vi.fn(),
  rpcMock: {
    getStatus: vi.fn(),
    setVolume: vi.fn(),
    toggleLikeTrack: vi.fn(),
    quickPlayPinned: vi.fn(),
    setSetting: vi.fn(),
    seekPlayback: vi.fn(),
    controlPlayback: vi.fn(),
    startVoiceSearch: vi.fn(),
  },
  extractAccentMock: vi.fn(),
  steamRootRef: { current: null as unknown },
  findInTreeImpl: {
    fn: null as null | ((tree: unknown, predicate: (n: unknown) => boolean) => unknown),
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    getReactRoot: () => steamRootRef.current,
    findInReactTree: (tree: unknown, predicate: (n: unknown) => boolean) => {
      if (findInTreeImpl.fn) return findInTreeImpl.fn(tree, predicate);
      const seen = new Set<object>();
      const walk = (node: unknown): unknown => {
        if (!node || typeof node !== "object" || seen.has(node)) return null;
        seen.add(node);
        if (predicate(node)) return node;
        if (Array.isArray(node)) {
          for (const item of node) {
            const found = walk(item);
            if (found != null) return found;
          }
          return null;
        }
        const obj = node as Record<string, unknown>;
        for (const key of ["props", "children", "child", "sibling", "menuItems"]) {
          if (key in obj) {
            const found = walk(obj[key]);
            if (found != null) return found;
          }
        }
        return null;
      };
      return walk(tree);
    },
  };
});

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(),
  toaster: { toast: (...args: unknown[]) => toastMock(...args) },
  addEventListener: (event: string, cb: (...args: unknown[]) => unknown) => {
    const list = apiListeners.get(event) ?? [];
    list.push(cb);
    apiListeners.set(event, list);
    return cb;
  },
  removeEventListener: (event: string, cb: (...args: unknown[]) => unknown) => {
    const list = apiListeners.get(event) ?? [];
    apiListeners.set(
      event,
      list.filter((x) => x !== cb),
    );
  },
}));

vi.mock("./rpcClient", () => ({
  rpcClient: rpcMock,
  isValidationFailureEnvelope: (v: unknown) =>
    Boolean(v && typeof v === "object" && (v as { ok?: unknown }).ok === false),
}));

vi.mock("../shared/utils/accentTheme", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../shared/utils/accentTheme")>();
  return {
    ...actual,
    extractAccentFromDataUri: (...args: unknown[]) => extractAccentMock(...args),
  };
});

import { GAMEPAD_BUTTON } from "./chords";
import {
  handleTrackMetadataNotification,
  resetModuleRuntimeState,
  setupChordListener,
  syncNotificationSettings,
} from "./pluginRuntime";
import { registerSteamMenu } from "./steamMenu";
import { createExternalStore, createStoreHook } from "./stores/storeFactory";
import {
  cancelPendingThemeSync,
  getActiveAccent,
  resetThemeBusForTest,
  syncThemeFromState,
} from "./themeBus";
import {
  clearLoadedLocales,
  detectSteamLocale,
  formatPlural,
  LOCALE_DICTIONARIES,
  setUiLanguage,
  translate,
  useTranslation,
  type PluralPrefix,
  type TranslationDictionary,
  type TranslationKey,
} from "../i18n";

function createDeferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

const emitApi = (event: string, payload: unknown) => {
  const list = [...(apiListeners.get(event) ?? [])];
  for (const fn of list) fn(payload);
};

const TEST_CHORD_BINDINGS: ChordBindingsMap = {
  toggle_like: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.OK],
  pocket_mode: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.SECONDARY],
};

describe("coreSniperR22", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiListeners.clear();
    steamRootRef.current = null;
    findInTreeImpl.fn = null;
    extractAccentMock.mockResolvedValue({ hex: "#123456", rgb: "18, 52, 86" });
    resetModuleRuntimeState();
    resetThemeBusForTest();
    clearLoadedLocales();
    rpcMock.getStatus.mockResolvedValue(null);
    rpcMock.setVolume.mockResolvedValue({ ok: true });
    rpcMock.toggleLikeTrack.mockResolvedValue({ ok: true, is_liked: true });
    rpcMock.quickPlayPinned.mockResolvedValue({ ok: true });
    rpcMock.setSetting.mockResolvedValue({ ok: true });
    rpcMock.seekPlayback.mockResolvedValue({ ok: true });
    rpcMock.controlPlayback.mockResolvedValue({ ok: true });
    rpcMock.startVoiceSearch.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    const win = window as unknown as Record<string, unknown>;
    delete win.__deckifySteamMenuV1;
    delete win.FocusNavController;
    delete win.SteamClient;
    document.getElementById("root")?.remove();
    clearLoadedLocales();
    void setUiLanguage("auto");
  });

  describe("pluginRuntime gaps", () => {
    it("covers null status in handleTrackMetadataNotification (B69[1]) and fetchTrackIdFromStatus (B77[1])", async () => {
      syncNotificationSettings({ gamepad_chord_bindings: TEST_CHORD_BINDINGS });
      const cleanup = setupChordListener();
      expect(cleanup).toBeTypeOf("function");

      // Fire like chord BEFORE any track is cached so fetchTrackIdFromStatus runs with null status (B77[1])
      rpcMock.getStatus.mockResolvedValueOnce(null);
      await act(async () => {
        emitApi("controller_input", { button: GAMEPAD_BUTTON.REAR_LEFT_UPPER, pressed: true });
        emitApi("controller_input", { button: GAMEPAD_BUTTON.OK, pressed: true });
        emitApi("controller_input", { button: GAMEPAD_BUTTON.OK, pressed: false });
        emitApi("controller_input", { button: GAMEPAD_BUTTON.REAR_LEFT_UPPER, pressed: false });
        await flushMicrotasks();
      });

      rpcMock.getStatus.mockResolvedValueOnce(null);
      await handleTrackMetadataNotification({ track_id: "t-null-status", name: "Song" });

      expect(rpcMock.getStatus).toHaveBeenCalledTimes(2);
      cleanup?.();
    });

    it("covers pocket_mode rejection catch (F70), window===undefined (B108[1]), and non-active matcher cleanup (B179[1])", async () => {
      syncNotificationSettings({ gamepad_chord_bindings: TEST_CHORD_BINDINGS });

      const cleanup1 = setupChordListener();
      const cleanup2 = setupChordListener();
      // cleanup1 runs while activeChordMatcher === matcher2 -> hits B179[1]
      cleanup1?.();

      // Make window.dispatchEvent throw so executeChordAction rejects -> hits F70 (.catch(() => {}))
      const dispatchSpy = vi.spyOn(window, "dispatchEvent").mockImplementation(() => {
        throw new Error("boom-pocket");
      });
      await act(async () => {
        emitApi("controller_input", { button: GAMEPAD_BUTTON.REAR_LEFT_UPPER, pressed: true });
        emitApi("controller_input", { button: GAMEPAD_BUTTON.SECONDARY, pressed: true });
        emitApi("controller_input", { button: GAMEPAD_BUTTON.SECONDARY, pressed: false });
        emitApi("controller_input", { button: GAMEPAD_BUTTON.REAR_LEFT_UPPER, pressed: false });
        await flushMicrotasks();
      });
      expect(dispatchSpy).toHaveBeenCalled();

      // Fire pocket_mode while window is undefined -> hits B108[1]
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:01.000Z"));
      vi.stubGlobal("window", undefined);
      await act(async () => {
        emitApi("controller_input", { button: GAMEPAD_BUTTON.REAR_LEFT_UPPER, pressed: true });
        emitApi("controller_input", { button: GAMEPAD_BUTTON.SECONDARY, pressed: true });
        emitApi("controller_input", { button: GAMEPAD_BUTTON.SECONDARY, pressed: false });
        emitApi("controller_input", { button: GAMEPAD_BUTTON.REAR_LEFT_UPPER, pressed: false });
        await flushMicrotasks();
      });

      cleanup2?.();
    });
  });

  describe("steamMenu gaps", () => {
    const setupRootAndFiber = (outerRender: () => unknown) => {
      const rootEl = document.createElement("div");
      rootEl.id = "root";
      document.body.appendChild(rootEl);

      const parentFiber: { type: (...args: unknown[]) => unknown; alternate: null } = {
        type: outerRender,
        alternate: null,
      };
      steamRootRef.current = {
        memoizedProps: { navID: "MainNavMenuContainer" },
        return: parentFiber,
      };
      return parentFiber;
    };

    const makeEntry = (id = "home") => ({
      id,
      label: "Deckify",
      route: "/deckify",
      icon: createElement("span", null, "icon"),
      order: 1,
    });

    it("covers replaceArrayInTree null/primitive/array-unchanged/child-unchanged (S30, B11[0], B15[1], B18[1])", () => {
      const menuItems = [
        createElement("div", {
          key: "steam-home",
          label: "Home",
          route: "/home",
          onFocus: () => {},
        }),
      ];
      const innerComponent = () => {
        const circular: Record<string, unknown> = { props: {} };
        circular.props = { children: circular };
        return {
          props: {
            children: [
              null,
              42,
              circular,
              ["unchanged-a", "unchanged-b"],
              { props: { children: "no-match-child" } },
              menuItems,
            ],
          },
        };
      };
      const parentFiber = setupRootAndFiber(() => ({
        props: {
          children: {
            props: {
              children: [{ type: innerComponent, props: {} }],
            },
          },
        },
      }));

      const dispose = registerSteamMenu(makeEntry());
      const patched = parentFiber.type() as {
        props: { children: { props: { children: Array<{ type: () => unknown }> } } };
      };
      const result = patched.props.children.props.children[0].type() as {
        props: { children: unknown[] };
      };
      const injected = result.props.children[5] as Array<{ key?: string }>;
      expect(injected.some((el) => el?.key === "deckify-menu:home")).toBe(true);
      dispose();
    });

    it("covers missing template.type (S54, B22[0]), unreplaceable items (B32[1]), and wrapper error catch (S111, S112)", () => {
      // 1. template with falsy type -> S54, B22[0]
      const badTemplate = [{ props: { label: "Home", route: "/home", onFocus: () => {} } }];
      const innerBadTemplate = () => ({ props: { children: badTemplate } });
      const fiber1 = setupRootAndFiber(() => ({
        props: { children: { props: { children: [{ type: innerBadTemplate, props: {} }] } } },
      }));
      const d1 = registerSteamMenu(makeEntry("t1"));
      const p1 = fiber1.type() as {
        props: { children: { props: { children: Array<{ type: () => unknown }> } } };
      };
      expect(p1.props.children.props.children[0].type()).toEqual({ props: { children: badTemplate } });
      d1();

      // 2. items found under non-children prop -> replaceArrayInTree returns replaced:false -> B32[1]
      const validItems = [
        createElement("div", {
          key: "steam-home",
          label: "Home",
          route: "/home",
          onFocus: () => {},
        }),
      ];
      const innerNonChild = () => ({ menuItems: validItems });
      const fiber2 = setupRootAndFiber(() => ({
        props: { children: { props: { children: [{ type: innerNonChild, props: {} }] } } },
      }));
      const d2 = registerSteamMenu(makeEntry("t2"));
      const p2 = fiber2.type() as {
        props: { children: { props: { children: Array<{ type: () => unknown }> } } };
      };
      const out2 = p2.props.children.props.children[0].type() as { menuItems: unknown[] };
      expect(out2.menuItems).toBe(validItems);
      d2();

      // 3. outer render returns object with throwing props.children -> wrapper catch S111, S112
      const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
      const throwingResult = {
        get props() {
          throw new Error("boom-wrapper");
        },
      };
      const fiber3 = setupRootAndFiber(() => throwingResult);
      const d3 = registerSteamMenu(makeEntry("t3"));
      expect(fiber3.type()).toBe(throwingResult);
      expect(debugSpy).toHaveBeenCalledWith(
        "[Deckify Steam Menu] wrapper error:",
        expect.any(Error),
      );
      d3();
    });
  });

  describe("storeFactory gaps", () => {
    it("covers isPlainObject null/primitive (S49, B15[0]), proto===null (B17[1]), Object.is shortcut (S53, B18[0]), and non-plain return false (S64, B23[1])", () => {
      interface TestState {
        count: number;
        tag: string;
        sameObj: { id: number };
        val: unknown;
      }
      const sharedRef = { id: 1 };
      const nullProto1 = Object.assign(Object.create(null) as Record<string, unknown>, { a: 1 });
      const nullProto2 = Object.assign(Object.create(null) as Record<string, unknown>, { a: 1 });
      const store = createExternalStore<TestState>({
        count: 0,
        tag: "a",
        sameObj: sharedRef,
        val: null,
      });
      const useStore = createStoreHook(store);

      const selectSame = (s: TestState) => s.sameObj;
      const selectVal = (s: TestState) => s.val;

      const rSame = renderHook(() => useStore(selectSame));
      const rVal = renderHook(() => useStore(selectVal));

      // Change unrelated key -> new snapshot, Object.is(prev, next) is true (S53, B18[0])
      act(() => {
        store.setState({ count: 1 });
      });
      expect(rSame.result.current).toBe(sharedRef);

      // null -> number hits isPlainObject(null) === false (S49, B15[0]) and returns false (S64, B23[1])
      act(() => {
        store.setState({ val: 42 });
      });
      expect(rVal.result.current).toBe(42);

      // proto === null objects stay referentially stable (B17[1])
      act(() => {
        store.setState({ val: nullProto1 });
      });
      const firstNullProto = rVal.result.current;
      act(() => {
        store.setState({ val: nullProto2 });
      });
      expect(rVal.result.current).toBe(firstNullProto);

      // Non-plain objects (Date) hit return false (S64, B23[1])
      const d1 = new Date(1000);
      const d2 = new Date(2000);
      act(() => {
        store.setState({ val: d1 });
      });
      act(() => {
        store.setState({ val: d2 });
      });
      expect(rVal.result.current).toBe(d2);

      rSame.unmount();
      rVal.unmount();
    });
  });

  describe("themeBus gaps", () => {
    it("covers stale requestId after extractAccentFromDataUri (S89, B24[0])", async () => {
      const deferred = createDeferred<{ hex: string; rgb: string }>();
      extractAccentMock.mockReturnValueOnce(deferred.promise);

      const syncPromise = syncThemeFromState({
        accentTheme: "dynamic_album",
        artworkUrl: "data:image/png;base64,abc",
      });
      cancelPendingThemeSync();
      deferred.resolve({ hex: "#abcdef", rgb: "171, 205, 239" });
      await syncPromise;

      expect(getActiveAccent().hex).not.toBe("#abcdef");
    });

    it("covers document===undefined in applyCssVariables (B4[1], B5[1]) and resetThemeBusForTest (B30[1])", async () => {
      vi.stubGlobal("document", undefined);
      await syncThemeFromState({ accentTheme: "steamos_blue" });
      resetThemeBusForTest();
      expect(getActiveAccent().hex).toBeDefined();
    });

    it("covers subscriber error catch in notifySubscribers (S50)", async () => {
      const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
      vi.resetModules();
      vi.doMock("react", async (importOriginal) => {
        const actual = await importOriginal<typeof import("react")>();
        return {
          ...actual,
          useState: (init: unknown) => {
            const value = typeof init === "function" ? (init as () => unknown)() : init;
            let calls = 0;
            const throwingSetter = () => {
              calls += 1;
              if (calls > 1) {
                throw new Error("subscriber-boom");
              }
            };
            return [value, throwingSetter] as const;
          },
          useEffect: (fn: () => void | (() => void)) => {
            fn();
          },
        };
      });
      try {
        const isolatedThemeBus = await import("./themeBus");
        isolatedThemeBus.useAccentTheme();
        await isolatedThemeBus.syncThemeFromState({ accentTheme: "steamos_blue" });
        expect(debugSpy).toHaveBeenCalledWith(
          "Deckify: themeBus subscriber error:",
          expect.any(Error),
        );
        isolatedThemeBus.resetThemeBusForTest();
      } finally {
        vi.doUnmock("react");
        vi.resetModules();
      }
    });
  });

  describe("i18n gaps", () => {
    it("covers useTranslation().formatPlural (S122, F22)", () => {
      const { result, unmount } = renderHook(() => useTranslation());
      const out = result.current.formatPlural("missing.plural" as PluralPrefix, 2);
      expect(out).toBe("missing.plural");
      unmount();
    });

    it("covers detectSteamLocale with window===undefined (B5[1]) and navigator===undefined (B8[1])", () => {
      vi.stubGlobal("window", undefined);
      expect(detectSteamLocale()).toBeTypeOf("string");

      vi.stubGlobal("navigator", undefined);
      expect(detectSteamLocale()).toBe("en");
    });

    it("covers lookupRaw non-string (B26[1]), formatPlural unloaded locale fallback (B31[1]), and translate resolvedKey!==key dict fallback (B38[0])", () => {
      // B26[1]: key points to an object section rather than a string leaf
      const objKey = "common" as TranslationKey;
      expect(translate(objKey)).toBe(objKey);

      // B31[1]: locale not loaded in LOCALE_DICTIONARIES falls back to en
      expect(formatPlural("missing.key" as PluralPrefix, 1, undefined, "de")).toBe("missing.key");

      // B38[0]: resolvedKey !== key, dict has original `key` (_one) but not resolved `pluralKey` (_other)
      LOCALE_DICTIONARIES.fr = {
        items_one: "un element",
      } as unknown as TranslationDictionary;
      expect(translate("items_one" as TranslationKey, { count: 2 }, "fr")).toBe("un element");
    });
  });
});
