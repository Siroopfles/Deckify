import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const callableMock = vi.fn();
const toastMock = vi.fn();
const fetchWithQueueMock = vi.fn();
const extractAccentMock = vi.fn();

vi.mock("@decky/api", () => ({
  callable: (method: string) => {
    return (...args: unknown[]) => callableMock(method, ...args);
  },
  toaster: {
    toast: (...args: unknown[]) => toastMock(...args),
  },
}));

vi.mock("../shared/components/imagePipeline", () => {
  const imgMemoryCache = new Map<string, string>();
  return {
    imgMemoryCache,
    fetchWithQueueAndCache: (...args: unknown[]) => fetchWithQueueMock(...args),
  };
});

vi.mock("../shared/utils/accentTheme", () => ({
  CLASSIC_SPOTIFY_GREEN: { hex: "#1DB954", rgb: "29, 185, 84" },
  DEFAULT_ELEVATED_BG_HEX: "#1A222C",
  WCAG_TEXT_CONTRAST_MIN: 4.5,
  resolvePresetAccent: (mode: string) =>
    mode === "steamos_blue"
      ? { hex: "#1A9FFF", rgb: "26, 159, 255" }
      : { hex: "#1DB954", rgb: "29, 185, 84" },
  ensureAccessibleAccent: (accent: { hex: string; rgb: string }) => accent,
  extractAccentFromDataUri: (...args: unknown[]) => extractAccentMock(...args),
}));

import {
  createStepAccumulator,
  createTrailingCoalescer,
  isAbortError,
  withAbortSignal,
} from "./coalesce";
import {
  CHORD_ACTIONS,
  GAMEPAD_BUTTON,
  createChordMatcher,
  findSoftConflict,
  formatButtonName,
  formatChordChips,
  isChordRecordingActive,
  isHardReservedChord,
  isValidButtonId,
  isValveReservedChord,
  mapControllerInputButton,
  normalizeChord,
  setChordRecordingActive,
  validateChordBinding,
} from "./chords";
import {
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
  createExternalStore,
  createStoreHook,
  shallowEqual,
} from "./stores/storeFactory";
import {
  MAX_RECENT_NOTIFICATION_KEYS,
  emitBanner,
  notifyToast,
  resetBannerBusForTests,
  subscribeBanner,
} from "./bannerBus";
import {
  dispatchNotification,
  getNotificationChannel,
  resetNotificationPrefsForTests,
  setNotificationChannel,
  syncNotificationChannelPrefs,
} from "./notifications";
import {
  RpcTimeoutError,
  RpcValidationError,
  invokeValidated,
  invokeValidatedWithSignal,
  isValidationFailureEnvelope,
  redactIssues,
} from "./rpc/base";
import { DECKIFY_STYLE_ELEMENT_ID, ensureDeckifyStyles, getSemanticThemeVars } from "./styles";
import * as v from "valibot";
import { imgMemoryCache } from "../shared/components/imagePipeline";

describe("coalesce.ts gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles trailing coalescer re-trigger, flush when empty, cancel, sync throw and async reject", async () => {
    const fn = vi.fn(() => {
      throw new Error("sync boom");
    });
    const c = createTrailingCoalescer<number>(50, fn);
    c.flush(); // no-op when not pending
    c.trigger(1);
    c.trigger(2); // clears existing timer
    c.flush(); // invokes immediately with 2, swallows sync throw
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(2);

    const asyncReject = vi.fn(() => Promise.reject(new Error("async boom")));
    const c2 = createTrailingCoalescer<string>(50, asyncReject);
    c2.trigger("a");
    vi.advanceTimersByTime(50);
    await Promise.resolve();
    expect(asyncReject).toHaveBeenCalledWith("a");

    c2.trigger("b");
    c2.cancel();
    vi.advanceTimersByTime(100);
    expect(asyncReject).toHaveBeenCalledTimes(1);
  });

  it("handles step accumulator net=0 skip, re-trigger clear, and cancel", () => {
    const fn = vi.fn();
    const acc = createStepAccumulator(40, fn);
    acc.step(1);
    acc.step(-1); // clears timer, net becomes 0
    vi.advanceTimersByTime(50);
    expect(fn).not.toHaveBeenCalled();

    acc.step(2);
    acc.step(3);
    vi.advanceTimersByTime(40);
    expect(fn).toHaveBeenCalledWith(5);

    acc.step(1);
    acc.cancel();
    vi.advanceTimersByTime(50);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("handles withAbortSignal without signal, pre-aborted, abort mid-flight, resolve, and reject", async () => {
    const p = Promise.resolve(42);
    expect(await withAbortSignal(p)).toBe(42);

    const preAborted = new AbortController();
    preAborted.abort();
    await expect(withAbortSignal(Promise.resolve(1), preAborted.signal)).rejects.toMatchObject({
      name: "AbortError",
    });

    const mid = new AbortController();
    let resolveInner!: (v: string) => void;
    const pending = withAbortSignal(
      new Promise<string>((r) => {
        resolveInner = r;
      }),
      mid.signal,
    );
    mid.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    resolveInner("late"); // settled guard branch

    let rejectInner!: (e: Error) => void;
    const rejCtrl = new AbortController();
    const rejPromise = withAbortSignal(
      new Promise<string>((_, rej) => {
        rejectInner = rej;
      }),
      rejCtrl.signal,
    );
    rejectInner(new Error("boom"));
    await expect(rejPromise).rejects.toThrow("boom");
    expect(isAbortError(new Error("other"))).toBe(false);
    expect(isAbortError("not an error")).toBe(false);
  });
});

describe("chords.ts gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setChordRecordingActive(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    setChordRecordingActive(false);
  });

  it("covers helper validators, reserved checks, soft conflicts, and formatting", () => {
    expect(mapControllerInputButton(1.5)).toBeNull();
    expect(mapControllerInputButton(999)).toBeNull();
    expect(mapControllerInputButton(0)).toBe(GAMEPAD_BUTTON.OK);

    setChordRecordingActive(true);
    expect(isChordRecordingActive()).toBe(true);
    setChordRecordingActive(false);
    expect(isChordRecordingActive()).toBe(false);

    expect(isValidButtonId(0)).toBe(false);
    expect(isValidButtonId(29)).toBe(false);
    expect(isValidButtonId(1)).toBe(true);

    expect(normalizeChord([0, 99, GAMEPAD_BUTTON.STEAM_QUICK_MENU, GAMEPAD_BUTTON.OK])).toEqual([
      GAMEPAD_BUTTON.OK,
      GAMEPAD_BUTTON.STEAM_GUIDE,
    ]);

    expect(isValveReservedChord([GAMEPAD_BUTTON.STEAM_GUIDE])).toBe(true);
    expect(isValveReservedChord([GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.CANCEL])).toBe(true);
    expect(isValveReservedChord([GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.BUMPER_LEFT])).toBe(true);
    expect(isValveReservedChord([GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.BUMPER_RIGHT])).toBe(true);
    expect(isValveReservedChord([GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.CANCEL])).toBe(false);
    expect(isValveReservedChord([GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.CANCEL, GAMEPAD_BUTTON.STEAM_GUIDE])).toBe(false);

    expect(isHardReservedChord([GAMEPAD_BUTTON.STEAM_QUICK_MENU])).toBe(true);
    expect(findSoftConflict([GAMEPAD_BUTTON.STEAM_GUIDE])).toBeNull();
    expect(findSoftConflict([])).toBeNull();
    expect(findSoftConflict([GAMEPAD_BUTTON.SELECT, GAMEPAD_BUTTON.OK])?.conflictName).toBe(
      "SteamOS / Decky Plugin Shortcut",
    );

    expect(
      validateChordBinding("play_pause", [1, 2, 3, 4, 5], {}).ok,
    ).toBe(false);
    expect(
      validateChordBinding("play_pause", [GAMEPAD_BUTTON.STEAM_GUIDE], {}).ok,
    ).toBe(false);
    expect(
      validateChordBinding("next", [GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.CANCEL], {
        previous: [GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.CANCEL],
      }),
    ).toMatchObject({ ok: false, reason: "duplicate", conflictActionId: "previous" });
    expect(
      validateChordBinding("play_pause", [GAMEPAD_BUTTON.DIR_UP, GAMEPAD_BUTTON.STEAM_GUIDE], {}),
    ).toMatchObject({ ok: true, conflictName: "SteamOS Brightness Up" });
    expect(formatButtonName(999)).toBe("Btn 999");
    expect(formatChordChips([GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.STEAM_GUIDE])).toEqual([
      "STEAM / QAM",
      "A",
    ]);
    expect(formatChordChips([GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.CANCEL])).toEqual(["A", "B"]);
    expect(CHORD_ACTIONS.length).toBeGreaterThan(0);
  });

  it("covers matcher guide timer expiry, stuck buttons, suppression, setBindings, and dispose", () => {
    let now = 1000;
    const fired: string[] = [];
    const released: string[] = [];
    const matcher = createChordMatcher(
      {
        play_pause: [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.OK],
        next: [GAMEPAD_BUTTON.REAR_LEFT_UPPER],
      },
      {
        getNow: () => now,
        onFire: (id) => fired.push(id),
        onRelease: (id) => released.push(id),
      },
    );

    expect(matcher.onButtonDown(0)).toBeNull();
    expect(matcher.onButtonDown(GAMEPAD_BUTTON.STEAM_GUIDE)).toBeNull();
    expect(matcher.isGuideHeld()).toBe(true);
    // Repeated press while held is ignored
    expect(matcher.onButtonDown(GAMEPAD_BUTTON.STEAM_GUIDE)).toBeNull();
    // Firing chord disarms it
    expect(matcher.onButtonDown(GAMEPAD_BUTTON.OK)).toBe("play_pause");
    expect(fired).toEqual(["play_pause"]);
    // Guide expiry timer clears guide and disarmed guide chord
    vi.advanceTimersByTime(4500);
    expect(matcher.isGuideHeld()).toBe(false);

    // Stuck button expiry clears held state without firing duplicate while disarmed
    matcher.onButtonDown(GAMEPAD_BUTTON.REAR_LEFT_UPPER, now);
    now += 15000;
    matcher.onButtonDown(GAMEPAD_BUTTON.REAR_LEFT_UPPER, now);
    expect(fired).toEqual(["play_pause", "next"]);

    // Release emits onRelease
    matcher.onButtonUp(0); // invalid no-op
    matcher.onButtonUp(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
    expect(released).toContain("next");

    // Suppression
    matcher.setSuppressed(true);
    matcher.setSuppressed(true); // no-op branch
    expect(matcher.onButtonDown(GAMEPAD_BUTTON.REAR_LEFT_UPPER)).toBeNull();
    matcher.setSuppressed(false);

    // setBindings updates bindings
    matcher.setBindings({ volume_up: [GAMEPAD_BUTTON.TRIGGER_RIGHT] });
    expect(matcher.onButtonDown(GAMEPAD_BUTTON.TRIGGER_RIGHT)).toBe("volume_up");

    // dispose prevents further events
    matcher.dispose();
    expect(matcher.isGuideHeld()).toBe(false);
    expect(matcher.onButtonDown(GAMEPAD_BUTTON.TRIGGER_RIGHT)).toBeNull();
    matcher.onButtonUp(GAMEPAD_BUTTON.TRIGGER_RIGHT);
  });
});

describe("themeBus.ts gap coverage", () => {
  beforeEach(() => {
    resetThemeBusForTest();
    imgMemoryCache.clear();
    fetchWithQueueMock.mockReset();
    extractAccentMock.mockReset();
  });

  afterEach(() => {
    resetThemeBusForTest();
  });

  it("handles registerThemeDocument ref-counting, secondary docs, and cleanup", () => {
    expect(registerThemeDocument(null)).toBeTypeOf("function");

    const fakeDoc = document.implementation.createHTMLDocument("secondary");
    const unreg1 = registerThemeDocument(fakeDoc);
    const unreg2 = registerThemeDocument(fakeDoc);
    expect(fakeDoc.documentElement.style.getPropertyValue("--deckify-accent")).toBe("#1DB954");
    unreg1();
    unreg1(); // double release no-op
    unreg2();
    expect(getThemeCssVars().color).toBeUndefined();
  });

  it("handles dynamic_album error paths, stale requests, subscriber errors, and useAccentTheme", async () => {
    // Missing artwork falls back to Spotify green
    await syncThemeFromState({ accentTheme: "dynamic_album", artworkUrl: null, animationsSuspended: true });
    expect(getActiveAccent().hex).toBe("#1DB954");
    expect(getAnimationsSuspended()).toBe(true);

    // Subscriber throws safely
    const { result } = renderHook(() => useAccentTheme());
    expect(result.current.animationsSuspended).toBe(true);

    // fetch throws -> fallback
    fetchWithQueueMock.mockRejectedValueOnce(new Error("img fail"));
    await syncThemeFromState({
      accentTheme: "dynamic_album",
      artworkUrl: "https://i.scdn.co/fail.jpg",
      animationsSuspended: false,
    });
    expect(getActiveAccent().hex).toBe("#1DB954");

    // data URI with extract throw -> fallback
    extractAccentMock.mockRejectedValueOnce(new Error("canvas fail"));
    await syncThemeFromState({
      accentTheme: "dynamic_album",
      artworkUrl: "data:image/png;base64,abc",
    });
    expect(getActiveAccent().hex).toBe("#1DB954");

    // Stale request discarded after cancelPendingThemeSync
    let resolveImg!: (v: string | null) => void;
    fetchWithQueueMock.mockImplementationOnce(
      () => new Promise<string | null>((r) => { resolveImg = r; }),
    );
    const pending = syncThemeFromState({
      accentTheme: "dynamic_album",
      artworkUrl: "https://i.scdn.co/slow.jpg",
    });
    cancelPendingThemeSync();
    resolveImg("data:image/png;base64,xyz");
    await pending;
    expect(extractAccentMock).toHaveBeenCalledTimes(1);

    // Cached image + successful extraction
    imgMemoryCache.set("https://i.scdn.co/ok.jpg", "data:image/png;base64,ok");
    extractAccentMock.mockResolvedValueOnce({ hex: "#FF00AA", rgb: "255, 0, 170" });
    await act(async () => {
      await syncThemeFromState({
        accentTheme: "dynamic_album",
        artworkUrl: "https://i.scdn.co/ok.jpg",
      });
    });
    expect(getActiveAccent().hex).toBe("#FF00AA");
  });
});

describe("storeFactory.ts gap coverage", () => {
  it("handles shallowEqual edge cases, subscriber errors, ignoreKeys, replaceState, and selector caching", () => {
    expect(shallowEqual({ a: 1 }, null as unknown as object)).toBe(false);
    expect(shallowEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallowEqual({ a: 1, ig: 1 }, { a: 1, ig: 2 }, ["ig"])).toBe(true);

    const store = createExternalStore({ count: 0, list: [1, 2], ignore: 0 }, { ignoreKeys: ["ignore"] });
    const badListener = vi.fn(() => {
      throw new Error("listener fail");
    });
    const unsub = store.subscribe(badListener);

    // Ignored key change bails out
    store.setState({ ignore: 5 });
    expect(badListener).not.toHaveBeenCalled();

    // replaceState with unchanged snapshot bails out
    store.replaceState(store.getSnapshot());
    expect(badListener).not.toHaveBeenCalled();

    // Functional setState notifies & catches listener error
    store.setState((prev) => ({ count: prev.count + 1 }));
    expect(badListener).toHaveBeenCalledTimes(1);
    unsub();

    // Hook with array selector and object selector
    const useStore = createStoreHook(store);
    const arrSel = (s: { count: number; list: number[] }) => [s.count];
    const { result, rerender } = renderHook(() => useStore(arrSel));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);

    act(() => {
      store.reset();
    });
    expect(result.current).toEqual([0]);
  });
});

describe("bannerBus, notifications, rpc/base, styles gap coverage", () => {
  beforeEach(() => {
    resetBannerBusForTests();
    resetNotificationPrefsForTests();
    toastMock.mockReset();
    callableMock.mockReset();
  });

  it("prunes recent notification keys past MAX_RECENT_NOTIFICATION_KEYS", () => {
    const sub = vi.fn();
    const unsub = subscribeBanner(sub);
    for (let i = 0; i < MAX_RECENT_NOTIFICATION_KEYS + 5; i++) {
      emitBanner({ text: `msg-${i}`, key: `k-${i}` });
    }
    expect(sub).toHaveBeenCalledTimes(MAX_RECENT_NOTIFICATION_KEYS + 5);
    expect(notifyToast("t1", () => {})).toBe(true);
    expect(notifyToast("t1", () => {})).toBe(false);
    unsub();
  });

  it("handles notification invalid channel, chime throw, and toast throw", () => {
    setNotificationChannel("chord_action", "invalid" as never);
    expect(getNotificationChannel("chord_action")).toBe("silent_banner");

    syncNotificationChannelPrefs({ track_change: "off" }, false);
    expect(getNotificationChannel("track_change")).toBe("off");
    expect(getNotificationChannel("chord_action")).toBe("toast");

    setNotificationChannel("chord_action", "silent_banner");
    const res = dispatchNotification({
      type: "chord_action",
      text: "hello",
      onBannerChime: () => {
        throw new Error("chime fail");
      },
    });
    expect(res).toEqual({ channel: "silent_banner", delivered: true });

    setNotificationChannel("audio_sink", "toast");
    toastMock.mockImplementationOnce(() => {
      throw new Error("toast boom");
    });
    const toastRes = dispatchNotification({
      type: "audio_sink",
      text: "sink",
      secondaryText: "bt",
      playSound: true,
      sound: 1,
      onClick: () => {},
      logo: "logo",
    });
    expect(toastRes.channel).toBe("toast");
    expect(toastRes.delivered).toBe(false);
  });

  it("covers rpc/base errors, redaction, timeout, validation failure envelope, and signal", async () => {
    const schema = v.object({ ok: v.boolean() });
    const parsed = v.safeParse(schema, { ok: "bad" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const err = new RpcValidationError("test_m", parsed.issues);
      expect(err.method).toBe("test_m");
      expect(err.message).toContain("test_m");
      expect(redactIssues(parsed.issues)[0]?.path).toBe("ok");
    }

    const timeoutErr = new RpcTimeoutError("slow_m", 100);
    expect(timeoutErr.name).toBe("RpcTimeoutError");
    expect(isValidationFailureEnvelope(null)).toBe(false);
    expect(isValidationFailureEnvelope([])).toBe(false);
    expect(
      isValidationFailureEnvelope({
        ok: false,
        error: { code: "validation_error", message: "bad", retryable: false },
      }),
    ).toBe(true);

    callableMock.mockResolvedValueOnce({ ok: "not-a-bool" });
    const failRes = await invokeValidated("bad_m", schema);
    expect(isValidationFailureEnvelope(failRes)).toBe(true);

    callableMock.mockRejectedValueOnce(new Error("transport"));
    await expect(invokeValidated("fail_m", schema)).rejects.toThrow("transport");

    callableMock.mockResolvedValueOnce({ ok: true });
    expect(await invokeValidatedWithSignal("ok_m", schema, undefined)).toEqual({ ok: true });
  });

  it("covers ensureDeckifyStyles null head guard and getSemanticThemeVars", () => {
    const docNoHead = { head: null } as unknown as Document;
    ensureDeckifyStyles(docNoHead);
    ensureDeckifyStyles(document);
    expect(document.getElementById(DECKIFY_STYLE_ELEMENT_ID)).not.toBeNull();
    // Second call hits idempotency guard
    ensureDeckifyStyles(document);
    expect(getSemanticThemeVars()).toHaveProperty("--deckify-danger", "#E5484D");
  });
});
