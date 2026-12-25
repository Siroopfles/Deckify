import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChordBindingsMap, StatusResponse } from "../contracts/types";

const {
  apiListeners,
  findInReactTreeMock,
  getReactRootMock,
  mockCallableFn,
  rpcMock,
  cardCallbacks,
  imgMemoryCache,
  fetchWithQueueAndCacheMock,
} = vi.hoisted(() => ({
  apiListeners: new Map<string, Array<(...args: unknown[]) => unknown>>(),
  findInReactTreeMock: vi.fn(),
  getReactRootMock: vi.fn(),
  mockCallableFn: vi.fn(),
  rpcMock: {
    setSinkLatencyOffset: vi.fn(),
  },
  cardCallbacks: {} as Record<string, Record<string, unknown>>,
  imgMemoryCache: new Map<string, string>(),
  fetchWithQueueAndCacheMock: vi.fn(),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    findInReactTree: (...args: unknown[]) => findInReactTreeMock(...args),
    getReactRoot: (...args: unknown[]) => getReactRootMock(...args),
    ModalRoot: ({ children }: { children?: unknown }) => createElement("div", { "data-testid": "modal-root" }, children as never),
    staticClasses: { Title: "title" },
  };
});

vi.mock("@decky/api", () => ({
  callable: () => mockCallableFn,
  addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => unknown) => {
    const list = apiListeners.get(event) ?? [];
    list.push(cb);
    apiListeners.set(event, list);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, cb: (...args: unknown[]) => unknown) => {
    const list = apiListeners.get(event) ?? [];
    apiListeners.set(event, list.filter((x) => x !== cb));
  }),
}));

vi.mock("./rpcClient", () => ({ rpcClient: rpcMock }));

vi.mock("../shared/components/imagePipeline", () => ({
  imgMemoryCache,
  fetchWithQueueAndCache: (...args: unknown[]) => fetchWithQueueAndCacheMock(...args),
}));

vi.mock("../features/settings/settingsCards", () => ({
  useSettingsTabController: vi.fn(),
  renderEqualizerSettingsCard: (p: Record<string, unknown>) => {
    cardCallbacks.eq = p;
    return createElement("div", { "data-testid": "eq-card" });
  },
  renderBluetoothProfilesCard: (p: Record<string, unknown>) => {
    cardCallbacks.bt = p;
    return createElement("div", { "data-testid": "bt-card" });
  },
  renderAudioSinksCard: (p: Record<string, unknown>) => {
    cardCallbacks.sinks = p;
    return createElement("div", { "data-testid": "sinks-card" });
  },
  renderDockAudioCard: (p: Record<string, unknown>) => {
    cardCallbacks.dock = p;
    return createElement("div", { "data-testid": "dock-card" });
  },
  renderAudioDuckingSettingsCard: (p: Record<string, unknown>) => {
    cardCallbacks.duck = p;
    return createElement("div", { "data-testid": "duck-card" });
  },
  renderSmartDuckingCard: (p: Record<string, unknown>) => {
    cardCallbacks.smartDuck = p;
    return createElement("div", { "data-testid": "smart-duck-card" });
  },
  renderLatencyCalibrationCard: (p: Record<string, unknown>) => {
    cardCallbacks.latency = p;
    return createElement("div", { "data-testid": "latency-card" });
  },
}));

import { getMenuPosition, registerSteamMenu, setMenuPosition } from "./steamMenu";
import {
  clearLoadedLocales,
  detectSteamLocale,
  formatPlural,
  getResolvedLocale,
  getUiLanguage,
  isLocaleLoaded,
  loadLocale,
  setUiLanguage,
  translate,
  useTranslation,
} from "../i18n";
import {
  ACCENT_TRANSITION_NORMAL,
  cancelPendingThemeSync,
  getActiveAccent,
  getAnimationsSuspended,
  getThemeCssVars,
  registerThemeDocument,
  resetThemeBusForTest,
  syncThemeFromState,
  useAccentTheme,
} from "./themeBus";
import {
  createChordMatcher,
  findSoftConflict,
  formatButtonName,
  formatChordChips,
  GAMEPAD_BUTTON,
  isChordRecordingActive,
  isValveReservedChord,
  mapControllerInputButton,
  normalizeChord,
  setChordRecordingActive,
  validateChordBinding,
} from "./chords";
// eslint-disable-next-line no-restricted-imports
import { AudioDspCategory, type AudioDspCategoryProps } from "../features/settings/AudioDspCategory";
// eslint-disable-next-line no-restricted-imports
import {
  BEAT_INTERVAL_MS,
  clampLatencyOffsetMs,
  computeAverageOffsetMs,
  computeTapDeltaMs,
  LatencyCalibrationModal,
} from "../features/settings/LatencyCalibrationModal";
import {
  createStepAccumulator,
  createTrailingCoalescer,
  isAbortError,
  withAbortSignal,
} from "./coalesce";
import { createExternalStore, createStoreHook, shallowEqual } from "./stores/storeFactory";

const makeIcon = () => createElement("span", null, "i");

describe("coreSettingsR16Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiListeners.clear();
    imgMemoryCache.clear();
    for (const k of Object.keys(cardCallbacks)) delete cardCallbacks[k];
    delete (window as unknown as Record<string, unknown>).__deckifySteamMenuV1;
    localStorage.clear();
    clearLoadedLocales();
    resetThemeBusForTest();
    rpcMock.setSinkLatencyOffset.mockResolvedValue({ ok: true });
    mockCallableFn.mockResolvedValue({ ok: false });
    fetchWithQueueAndCacheMock.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("steamMenu", () => {
    it("handles localStorage errors, empty values, non-finite, and clamping", () => {
      const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("denied");
      });
      const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("quota");
      });
      expect(getMenuPosition()).toBe(3);
      expect(setMenuPosition(Number.NaN)).toBe(3);
      expect(setMenuPosition(99)).toBe(9);
      expect(setMenuPosition(-4)).toBe(1);
      getSpy.mockReturnValue("   ");
      expect(getMenuPosition()).toBe(3);
      getSpy.mockReturnValue("not-a-num");
      expect(getMenuPosition()).toBe(3);
      getSpy.mockReturnValue("12");
      expect(getMenuPosition()).toBe(3);
      getSpy.mockReturnValue("5.9");
      expect(getMenuPosition()).toBe(5);
      setSpy.mockRestore();
      getSpy.mockRestore();
    });

    it("covers revision reset, patchRenderResult guards, inject fallbacks, and dispose", () => {
      vi.useFakeTimers();
      const root = document.createElement("div");
      root.id = "root";
      document.body.appendChild(root);

      const staleDispose = vi.fn();
      const win = window as unknown as Record<string, unknown>;
      win.__deckifySteamMenuV1 = { entries: new Map(), dispose: staleDispose, revision: 99 };

      const menuTemplate = (p: Record<string, unknown>) => createElement("div", p);
      const itemA = createElement(menuTemplate, { key: "a", label: "Home", route: "/home", onFocus: vi.fn() });
      const owned = createElement(menuTemplate, { key: "deckify", label: "Old", route: "/deckify", onFocus: vi.fn() });
      const circular: Record<string, unknown> = { props: {} };
      (circular.props as Record<string, unknown>).children = circular;
      const items = [owned, itemA, circular];
      const innerOrig = vi.fn(() => createElement("div", null, items as unknown as ReactElement[]));
      const outerOrig = vi.fn(() => ({
        props: { children: { props: { children: [{ type: innerOrig as unknown as (...args: unknown[]) => unknown, props: { foo: 1 } as Record<string, unknown> }] } } },
      }));
      const alt = { type: outerOrig };
      const parent = { type: outerOrig, alternate: alt };
      const navNode = { memoizedProps: { navID: "MainNavMenuContainer" }, return: parent };

      getReactRootMock.mockReturnValue({});
      findInReactTreeMock.mockImplementation((tree: unknown, pred: (n: unknown) => boolean) => {
        if (tree && typeof tree === "object" && Object.keys(tree).length === 0) return navNode;
        if (pred(items)) return items;
        return null;
      });

      const unreg1 = registerSteamMenu({
        id: "b",
        label: "B",
        route: "/b",
        icon: makeIcon(),
        order: 1,
        onSecondary: vi.fn(),
      });
      expect(staleDispose).toHaveBeenCalledTimes(1);
      const unreg2 = registerSteamMenu({ id: "a", label: "A", route: "/a", icon: makeIcon(), order: 1 });

      // Trigger outer wrapper (plain object element/middle/result)
      const patched = parent.type() as { props: { children: { props: { children: Array<{ type: () => ReactElement }> } } } };
      const innerOut = patched.props.children.props.children[0].type();
      expect(innerOut).toBeTruthy();

      // Re-run with different element.type -> returns result unchanged
      outerOrig.mockReturnValueOnce({
        props: { children: { props: { children: [{ type: () => null, props: {} }] } } },
      });
      expect(parent.type()).toBeTruthy();

      // Inject error branch when findInReactTree throws
      findInReactTreeMock.mockImplementationOnce(() => {
        throw new Error("boom");
      });
      expect(() => patched.props.children.props.children[0].type()).not.toThrow();

      // Stale unregister + multi-entry unregister + dispose restoring alternate
      registerSteamMenu({ id: "a", label: "A2", route: "/a2", icon: makeIcon(), order: 2 });
      unreg2(); // stale entry ref -> no-op
      unreg1();
      expect(parent.type).not.toBe(outerOrig); // still has "a"
      (win.__deckifySteamMenuV1 as { dispose?: () => void }).dispose?.();
      expect(parent.type).toBe(outerOrig);
      expect(alt.type).toBe(outerOrig);
      expect(innerOrig()).toBeTruthy();
      expect(parent.type()).toBeTruthy();

      root.remove();
    });

    it("covers replaceArrayInTree returning replaced:false and retries exhaustion", () => {
      vi.useFakeTimers();
      findInReactTreeMock.mockReturnValue(null);
      const unreg = registerSteamMenu({ id: "retry", label: "R", route: "/r", icon: makeIcon(), order: 1 });
      vi.advanceTimersByTime(2000 * 31);
      unreg();
    });
  });

  describe("i18n", () => {
    it("covers SteamClient/LocalizationManager errors, normalize fallbacks, and navigator", () => {
      const win = window as unknown as Record<string, unknown>;
      win.SteamClient = {
        Settings: {
          GetCurrentLanguage: () => {
            throw new Error("not ready");
          },
        },
      };
      win.LocalizationManager = {
        get m_rgLocalesToUse() {
          throw new Error("missing");
        },
      };
      Object.defineProperty(navigator, "language", { value: "de-AT", configurable: true });
      expect(detectSteamLocale()).toBe("de");
      Object.defineProperty(navigator, "language", { value: "zz-ZZ", configurable: true });
      expect(detectSteamLocale()).toBe("en");
      delete win.SteamClient;
      delete win.LocalizationManager;
    });

    it("covers loadLocale dedupe, invalid payload, throw fallback, and setUiLanguage", async () => {
      expect(await loadLocale("en")).toBeTruthy();
      expect(await loadLocale("xx" as unknown as "en")).toBeTruthy();
      expect(isLocaleLoaded("nl")).toBe(false);

      let resolveRpc: ((v: unknown) => void) | undefined;
      mockCallableFn.mockImplementationOnce(() => new Promise((r) => { resolveRpc = r; }));
      const p1 = loadLocale("nl");
      const p2 = loadLocale("nl");
      await vi.waitFor(() => expect(resolveRpc).toBeTypeOf("function"));
      resolveRpc!({ ok: true, locale: "nl", dictionary: { common: { close: "Sluiten" } } });
      const [d1, d2] = await Promise.all([p1, p2]);
      expect(d1).toBe(d2);
      expect(isLocaleLoaded("nl")).toBe(true);
      expect(await loadLocale("nl")).toBe(d1);

      mockCallableFn.mockRejectedValueOnce(new Error("rpc down"));
      expect(await loadLocale("fr")).toBeTruthy();
      mockCallableFn.mockResolvedValueOnce({ ok: false });
      expect(await loadLocale("es")).toBeTruthy();

      await setUiLanguage("unknown-lang");
      expect(getUiLanguage()).toBe("auto");
      await setUiLanguage("auto");
      await setUiLanguage("ja");
      expect(getResolvedLocale()).toBe("ja");
      await setUiLanguage("en");
    });

    it("covers translate, formatPlural fallback when Intl.PluralRules throws, and useTranslation hook", () => {
      const prSpy = vi.spyOn(Intl, "PluralRules").mockImplementation(() => {
        throw new Error("intl unsupported");
      });
      expect(formatPlural("common.missing" as unknown as Parameters<typeof formatPlural>[0], 1, { x: 0 })).toBe(
        "common.missing",
      );
      expect(formatPlural("common.missing" as unknown as Parameters<typeof formatPlural>[0], 2)).toBe(
        "common.missing",
      );
      prSpy.mockRestore();

      expect(translate("nonexistent.key" as unknown as Parameters<typeof translate>[0], { foo: "bar" })).toBe(
        "nonexistent.key",
      );
      const { result, rerender, unmount } = renderHook(() => useTranslation());
      expect(result.current.locale).toBe("en");
      rerender();
      expect(typeof result.current.formatPlural).toBe("function");
      unmount();
    });
  });

  describe("themeBus", () => {
    it("covers registerThemeDocument refcounting, dead document pruning, and subscriber error", async () => {
      const noop = registerThemeDocument(null);
      noop();

      const fakeDoc = document.implementation.createHTMLDocument("qam");
      const unreg1 = registerThemeDocument(fakeDoc);
      const unreg2 = registerThemeDocument(fakeDoc);
      const unregGlobal = registerThemeDocument(document);
      unreg1();
      unreg1(); // idempotent double release

      // Dead doc pruned on applyCssVariables
      const deadDoc = {
        documentElement: null,
        defaultView: null,
      } as unknown as Document;
      registerThemeDocument(deadDoc);

      await syncThemeFromState({ accentTheme: "obsidian" as unknown as "spotify_green", animationsSuspended: true });
      expect(getAnimationsSuspended()).toBe(true);
      expect(getThemeCssVars().transition).toBeUndefined();
      expect(ACCENT_TRANSITION_NORMAL).toContain("350ms");

      unreg2();
      unregGlobal();
    });

    it("covers dynamic_album fallbacks, errors, cancellation, and useAccentTheme", async () => {
      await syncThemeFromState({ accentTheme: "dynamic_album", artworkUrl: null });
      expect(getActiveAccent().hex).toBeTruthy();

      imgMemoryCache.set("https://i.scdn.co/a", "data:image/png;base64,AA");
      fetchWithQueueAndCacheMock.mockRejectedValueOnce(new Error("net fail"));
      await syncThemeFromState({
        accentTheme: "dynamic_album",
        artworkUrl: "https://i.scdn.co/fail",
        animationsSuspended: true,
      });

      const pending = syncThemeFromState({
        accentTheme: "dynamic_album",
        artworkUrl: "https://i.scdn.co/slow",
      });
      cancelPendingThemeSync();
      await pending;

      const origImage = globalThis.Image;
      vi.stubGlobal("Image", class {
        onerror: (() => void) | null = null;
        set src(_: string) { queueMicrotask(() => this.onerror?.()); }
      });
      try {
        await syncThemeFromState({
          accentTheme: "dynamic_album",
          artworkUrl: "data:image/png;base64,invalid",
        });
      } finally {
        vi.stubGlobal("Image", origImage);
      }

      const { result, unmount } = renderHook(() => useAccentTheme());
      expect(result.current.accent.hex).toBeTruthy();
      await act(async () => {
        await syncThemeFromState({ accentTheme: "spotify_green", animationsSuspended: false });
      });
      unmount();
    });
  });

  describe("chords", () => {
    it("covers helpers, validation, soft conflicts, and formatting", () => {
      setChordRecordingActive(true);
      expect(isChordRecordingActive()).toBe(true);
      setChordRecordingActive(false);
      expect(mapControllerInputButton(1.5)).toBeNull();
      expect(mapControllerInputButton(999)).toBeNull();
      expect(mapControllerInputButton(34)).toBe(GAMEPAD_BUTTON.STEAM_GUIDE);
      expect(normalizeChord([-1, GAMEPAD_BUTTON.STEAM_QUICK_MENU, GAMEPAD_BUTTON.OK])).toEqual([
        GAMEPAD_BUTTON.OK,
        GAMEPAD_BUTTON.STEAM_GUIDE,
      ]);
      expect(isValveReservedChord([GAMEPAD_BUTTON.STEAM_GUIDE])).toBe(true);
      expect(isValveReservedChord([GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.CANCEL, GAMEPAD_BUTTON.STEAM_GUIDE])).toBe(false);
      expect(isValveReservedChord([GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.STEAM_GUIDE])).toBe(false);
      expect(findSoftConflict([])).toBeNull();
      expect(findSoftConflict([GAMEPAD_BUTTON.STEAM_GUIDE])).toBeNull();
      expect(findSoftConflict([GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.SELECT])).toBeTruthy();
      expect(findSoftConflict([GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.CANCEL])).toBeNull();
      expect(formatButtonName(99)).toBe("Btn 99");
      expect(formatChordChips([GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.STEAM_GUIDE])).toEqual(["STEAM / QAM", "A"]);

      const bindings = {
        next: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.REAR_RIGHT_UPPER],
        previous: [],
        play_pause: "invalid" as unknown as number[],
      } as unknown as ChordBindingsMap;
      expect(validateChordBinding("next", [1, 2, 3, 4, 5], bindings).ok).toBe(false);
      expect(validateChordBinding("next", [GAMEPAD_BUTTON.STEAM_GUIDE], bindings).ok).toBe(false);
      expect(validateChordBinding("previous", [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.REAR_RIGHT_UPPER], bindings).ok).toBe(false);
      expect(validateChordBinding("previous", [GAMEPAD_BUTTON.SELECT, GAMEPAD_BUTTON.START], bindings).ok).toBe(true);
      expect(validateChordBinding("previous", [GAMEPAD_BUTTON.REAR_LEFT_LOWER], bindings).ok).toBe(true);
    });

    it("covers createChordMatcher suppression, guide expiry, subset disarm, and dispose", () => {
      vi.useFakeTimers();
      let now = 1000;
      const onFire = vi.fn();
      const onRelease = vi.fn();
      const matcher = createChordMatcher(undefined, { getNow: () => now, onFire, onRelease });
      matcher.setBindings({
        next: [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.DIR_RIGHT],
        play_pause: [GAMEPAD_BUTTON.DIR_RIGHT],
      } as unknown as ChordBindingsMap);

      expect(matcher.onButtonDown(0)).toBeNull();
      matcher.onButtonUp(0);
      matcher.setSuppressed(false); // same value no-op
      matcher.setSuppressed(true);
      expect(matcher.onButtonDown(GAMEPAD_BUTTON.DIR_RIGHT)).toBeNull();
      matcher.setSuppressed(false);

      expect(matcher.onButtonDown(GAMEPAD_BUTTON.STEAM_GUIDE, now)).toBeNull();
      expect(matcher.isGuideHeld(now)).toBe(true);
      expect(matcher.onButtonDown(GAMEPAD_BUTTON.STEAM_GUIDE, now)).toBeNull(); // already held
      expect(matcher.onButtonDown(GAMEPAD_BUTTON.DIR_RIGHT, now)).toBe("next");
      expect(onFire).toHaveBeenCalledWith("next");

      matcher.onButtonUp(GAMEPAD_BUTTON.STEAM_GUIDE);
      expect(onRelease).toHaveBeenCalledWith("next");

      matcher.onButtonDown(GAMEPAD_BUTTON.STEAM_GUIDE, now);
      now += 15000;
      expect(matcher.isGuideHeld(now)).toBe(false);
      matcher.dispose();
      expect(matcher.isGuideHeld()).toBe(false);
      expect(matcher.onButtonDown(GAMEPAD_BUTTON.DIR_RIGHT)).toBeNull();
      matcher.onButtonUp(GAMEPAD_BUTTON.DIR_RIGHT);
    });
  });

  describe("AudioDspCategory", () => {
    it("covers all card callbacks, modal save (profile & global), failure toast, and close", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const loadBtProfiles = vi.fn().mockResolvedValue(undefined);
      const eq = {
        localEqPreset: "flat",
        localBands: [0, 0, 0, 0, 0],
        preampMode: "auto",
        preampDb: 0,
        handleSelectPreset: vi.fn(),
        handleBandChange: vi.fn(),
        handlePreampModeChange: vi.fn(),
        handlePreampDbChange: vi.fn(),
      };
      const props = {
        status: { has_acp5x: false, settings: { audio_latency_offset_ms: 20 } } as unknown as StatusResponse,
        c: {
          effectiveFeatureStatuses: { equalizer: { state: "active" }, dock: { state: "active" } },
          eq,
          liveGameOverride: null,
          btProfiles: [],
          audioSinks: [{ name: "sink1", description: "Sink 1" }],
          localSettings: {},
          handleSaveCurrentBtProfile: vi.fn(),
          handleDeleteBtProfile: vi.fn(),
          loadAudioSinks: vi.fn(),
          loadBtProfiles,
          updateSetting: vi.fn(),
        } as unknown as AudioDspCategoryProps["c"],
        t: ((k: string) => k) as unknown as AudioDspCategoryProps["t"],
        showToast,
        refreshStatus,
      } satisfies AudioDspCategoryProps;

      render(createElement(AudioDspCategory, props));

      (cardCallbacks.eq.onSelectPreset as (eq: string) => void)("rock");
      (cardCallbacks.eq.onBandChange as (idx: number, val: number) => void)(0, 3);
      (cardCallbacks.eq.onPreampModeChange as (m: string) => void)("manual");
      (cardCallbacks.eq.onPreampDbChange as (db: number) => void)(-2);
      (cardCallbacks.bt.onSaveCurrent as (s: string, d: string) => void)("sink1", "S1");
      (cardCallbacks.bt.onDelete as (p: string) => void)("AA:BB");
      expect(eq.handleSelectPreset).toHaveBeenCalledWith("rock");
      expect(eq.handleBandChange).toHaveBeenCalledWith(0, 3);
      expect(eq.handlePreampModeChange).toHaveBeenCalledWith("manual");
      expect(eq.handlePreampDbChange).toHaveBeenCalledWith(-2);

      // Open calibration for BT profile & save ok
      act(() => {
        (cardCallbacks.bt.onCalibrateProfile as (p: { prefix: string; display_name: string }) => void)({
          prefix: "AA:BB",
          display_name: "Buds",
        });
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("latency-save-btn"));
      });
      expect(rpcMock.setSinkLatencyOffset).toHaveBeenCalledWith("AA:BB", 20);
      expect(loadBtProfiles).toHaveBeenCalledTimes(1);

      // Open global calibration & fail save
      rpcMock.setSinkLatencyOffset.mockResolvedValueOnce({ ok: false });
      act(() => {
        (cardCallbacks.latency.onLaunch as () => void)();
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("latency-save-btn"));
      });
      expect(showToast).toHaveBeenCalledWith("Failed to save latency offset");

      // External onOpenCalibration delegate branch
      const extOpen = vi.fn();
      render(createElement(AudioDspCategory, { ...props, onOpenCalibration: extOpen }));
      (cardCallbacks.latency.onLaunch as () => void)();
      expect(extOpen).toHaveBeenCalled();
    });
  });

  describe("LatencyCalibrationModal", () => {
    it("covers math helpers and modal closed/fallback/audio/controls/save paths", async () => {
      vi.useFakeTimers();
      expect(clampLatencyOffsetMs(Number.NaN)).toBe(0);
      expect(clampLatencyOffsetMs(-999)).toBe(-500);
      expect(clampLatencyOffsetMs(999)).toBe(500);
      expect(computeTapDeltaMs(Number.NaN, 0)).toBe(0);
      expect(computeTapDeltaMs(100, 40)).toBe(60);
      expect(computeAverageOffsetMs([])).toBe(0);
      expect(computeAverageOffsetMs([Number.NaN])).toBe(0);
      expect(computeAverageOffsetMs([10, 20, Number.POSITIVE_INFINITY])).toBe(15);

      const { rerender, unmount } = render(
        createElement(LatencyCalibrationModal, { isOpen: false, onSave: vi.fn(), onClose: vi.fn() }),
      );
      expect(screen.queryByTestId("latency-calibration-modal")).toBeNull();

      // Mock AudioContext throwing on create, then suspended -> running
      const osc = {
        type: "",
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      const gain = { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
      const ctx = {
        state: "suspended",
        currentTime: 0,
        destination: {},
        createOscillator: vi.fn(() => osc),
        createGain: vi.fn(() => gain),
        resume: vi.fn(async () => { ctx.state = "running"; }),
        close: vi.fn(() => Promise.reject(new Error("close err"))),
      };
      (window as unknown as Record<string, unknown>).AudioContext = function () { return ctx; };

      const onSave = vi.fn().mockResolvedValue(undefined);
      const onClose = vi.fn();
      rerender(createElement(LatencyCalibrationModal, { isOpen: true, targetLabel: "TV", sinkKey: "hdmi", initialOffsetMs: 30, onSave, onClose }));
      await act(async () => { vi.advanceTimersByTime(BEAT_INTERVAL_MS); });
      fireEvent.click(screen.getByTestId("latency-tap-btn"));
      fireEvent.click(screen.getByTestId("latency-nudge-plus"));
      fireEvent.click(screen.getByTestId("latency-nudge-minus"));
      fireEvent.change(screen.getByTestId("latency-offset-slider"), { target: { value: "50" } });
      fireEvent.click(screen.getByTestId("latency-reset-btn"));
      await act(async () => { fireEvent.click(screen.getByTestId("latency-save-btn")); });
      expect(onSave).toHaveBeenCalledWith(0);
      expect(onClose).toHaveBeenCalled();
      unmount();
      delete (window as unknown as Record<string, unknown>).AudioContext;
    });
  });

  describe("coalesce", () => {
    it("covers trailing coalescer, step accumulator, invokeSafely errors, and AbortError without DOMException", async () => {
      vi.useFakeTimers();
      const preAborted = AbortSignal.abort();
      const origDomEx = globalThis.DOMException;
      vi.stubGlobal("DOMException", undefined);
      try {
        await expect(withAbortSignal(Promise.resolve(1), preAborted)).rejects.toSatisfy(isAbortError);
      } finally {
        vi.stubGlobal("DOMException", origDomEx);
      }
      expect(isAbortError(new Error("nope"))).toBe(false);

      const syncThrow = vi.fn(() => { throw new Error("sync"); });
      const asyncReject = vi.fn(() => Promise.reject(new Error("async")));
      const c1 = createTrailingCoalescer(50, syncThrow);
      c1.flush(); // no pending -> no-op
      c1.trigger(1);
      c1.trigger(2);
      c1.flush();
      expect(syncThrow).toHaveBeenCalledWith(2);
      c1.trigger(3);
      c1.cancel();
      vi.advanceTimersByTime(100);
      expect(syncThrow).toHaveBeenCalledTimes(1);

      const s1 = createStepAccumulator(50, asyncReject);
      s1.step(1);
      s1.step(-1);
      vi.advanceTimersByTime(60);
      expect(asyncReject).not.toHaveBeenCalled();
      s1.step(2);
      vi.advanceTimersByTime(60);
      expect(asyncReject).toHaveBeenCalledWith(2);
      s1.step(1);
      s1.cancel();

      expect(await withAbortSignal(Promise.resolve(42))).toBe(42);
      const ctrl = new AbortController();
      let res!: (v: number) => void;
      const pAbort = withAbortSignal(new Promise<number>((r) => { res = r; }), ctrl.signal);
      ctrl.abort();
      res(99); // ignored after abort
      await expect(pAbort).rejects.toMatchObject({ name: "AbortError" });
      await expect(withAbortSignal(Promise.reject(new Error("boom")), new AbortController().signal)).rejects.toThrow("boom");
    });
  });

  describe("storeFactory", () => {
    it("covers shallowEqual, ExternalStore bailouts/errors, and createStoreHook selector caching", () => {
      expect(shallowEqual({ a: 1 }, null as unknown as { a: number })).toBe(false);
      expect(shallowEqual({ a: 1, t: 1 }, { a: 1, t: 2 }, ["t"])).toBe(true);
      expect(shallowEqual({ a: 1 }, { a: 1, b: 2 } as unknown as { a: number })).toBe(false);
      expect(shallowEqual({ a: 1 }, { b: 1 } as unknown as { a: number })).toBe(false);
      expect(shallowEqual({ a: Number.NaN }, { a: Number.NaN })).toBe(true);

      const store = createExternalStore({ count: 0, list: [1, 2], stamp: new Date(1), tag: "x" }, { ignoreKeys: ["tag"] });
      const badListener = vi.fn(() => { throw new Error("sub err"); });
      const unsub = store.subscribe(badListener);
      store.setState({ count: 0 }); // bailout
      store.setState((prev) => ({ count: prev.count + 1 }));
      store.replaceState({ ...store.getSnapshot() }); // bailout
      store.replaceState({ ...store.getSnapshot(), tag: "y" }); // ignored key bailout
      store.reset();
      store.reset(); // clones array field so notifies again
      expect(badListener).toHaveBeenCalledTimes(3);
      unsub();

      const useStore = createStoreHook(store);
      const { result: full } = renderHook(() => useStore());
      expect(full.current.count).toBe(0);

      const selArr = (s: { list: number[] }) => [...s.list];
      const { result: arr, rerender: rerenderArr } = renderHook(({ sel }) => useStore(sel), {
        initialProps: { sel: selArr },
      });
      const firstArr = arr.current;
      rerenderArr({ sel: selArr });
      expect(arr.current).toBe(firstArr);
      act(() => { store.setState({ list: [1, 2, 3] }); });
      expect(arr.current).toEqual([1, 2, 3]);

      const { result: dateSel } = renderHook(() => useStore((s) => s.stamp));
      expect(dateSel.current).toBeInstanceOf(Date);
    });
  });
});
