import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("react", () => ({
  useCallback: (fn: unknown) => fn,
  useEffect: () => {},
  useRef: (init: unknown) => ({ current: init }),
  useState: (init: unknown) => [typeof init === "function" ? (init as () => unknown)() : init, vi.fn()],
  useSyncExternalStore: () => undefined,
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(),
  addEventListener: vi.fn(() => () => {}),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
}));

import {
  GAMEPAD_BUTTON,
  GUIDE_BUTTON_IDS,
  createChordMatcher,
  isValidButtonId,
} from "./core/chords";
import { createExternalStore, shallowEqual } from "./core/stores/storeFactory";
import { DECKIFY_CSS_TOKENS } from "./core/styles";
import { registerThemeDocument, resetThemeBusForTest } from "./core/themeBus";
import { PlaybackClockController } from "./shared/hooks/usePlaybackClock";
import { playNotificationChime, resetChimeContextForTests } from "./shared/utils/chime";

describe("Phase 49 core HIGH defects (Task 2)", () => {
  beforeEach(() => {
    resetThemeBusForTest();
    resetChimeContextForTests();
  });

  it("chord: isValidButtonId(0) returns false and SELECT/START are isolated from STEAM_GUIDE", () => {
    expect(isValidButtonId(0)).toBe(false);
    expect(isValidButtonId(1)).toBe(true);
    expect(GUIDE_BUTTON_IDS).not.toContain(GAMEPAD_BUTTON.SELECT);
    expect(GUIDE_BUTTON_IDS).not.toContain(GAMEPAD_BUTTON.START);

    const onFire = vi.fn();
    const matcher = createChordMatcher(
      { next: [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.DIR_RIGHT] },
      { onFire },
    );
    // Pressing SELECT + D-Pad Right in a game must NEVER trigger STEAM_GUIDE + Right
    expect(matcher.onButtonDown(GAMEPAD_BUTTON.SELECT, 1000)).toBeNull();
    expect(matcher.onButtonDown(GAMEPAD_BUTTON.DIR_RIGHT, 1050)).toBeNull();
    expect(onFire).not.toHaveBeenCalled();

    matcher.reset();
    // Pressing actual STEAM_GUIDE + D-Pad Right DOES fire
    matcher.onButtonDown(GAMEPAD_BUTTON.STEAM_GUIDE, 2000);
    expect(matcher.onButtonDown(GAMEPAD_BUTTON.DIR_RIGHT, 2050)).toBe("next");
    expect(onFire).toHaveBeenCalledWith("next");
    matcher.dispose();
  });

  it("store: notify isolates throwing subscribers and shallowEqual ignores lastSyncedAt", () => {
    const store = createExternalStore({ count: 0, items: ["a"], lastSyncedAt: 1 });
    const bad = vi.fn(() => {
      throw new Error("boom");
    });
    const good = vi.fn();
    store.subscribe(bad);
    store.subscribe(good);

    store.setState({ count: 1 });
    expect(bad).toHaveBeenCalledTimes(1);
    expect(good).toHaveBeenCalledTimes(1);

    // Generic shallowEqual compares all keys by default; ignoreKeys opts into skipping lastSyncedAt
    expect(
      shallowEqual(
        { count: 1, lastSyncedAt: 100 },
        { count: 1, lastSyncedAt: 200 },
        ["lastSyncedAt"],
      ),
    ).toBe(true);
    expect(
      shallowEqual(
        { count: 1, lastSyncedAt: 100 },
        { count: 1, lastSyncedAt: 200 },
      ),
    ).toBe(false);
    // Playback store passes ignoreKeys: ["lastSyncedAt"], generic store triggers notifications
    store.setState({ lastSyncedAt: 999 });
    expect(good).toHaveBeenCalledTimes(2);

    // reset() clones mutable arrays cleanly back to initial contents
    const snapBefore = store.getSnapshot();
    snapBefore.items.push("mutated");
    store.reset();
    expect(store.getSnapshot().items).toEqual(["a"]);
  });

  it("theme: registerThemeDocument uses ref-counting and DECKIFY_CSS_TOKENS uses unitless --deckify-scale", () => {
    expect(DECKIFY_CSS_TOKENS).toContain("--deckify-scale: 1;");
    expect(DECKIFY_CSS_TOKENS).not.toContain("clamp(0.875, 1vw, 1.35)");

    const setProp = vi.fn();
    const fakeDoc = {
      documentElement: { style: { setProperty: setProp } },
      defaultView: {},
      head: { appendChild: vi.fn() },
      getElementById: vi.fn(() => ({ id: "deckify-semantic-tokens" })),
      createElement: vi.fn(() => ({ id: "", textContent: "" })),
    } as unknown as Document;

    const unsub1 = registerThemeDocument(fakeDoc);
    const unsub2 = registerThemeDocument(fakeDoc);
    // Double-unsubbing unsub1 must only decrement refcount once
    unsub1();
    unsub1();
    unsub2();
    expect(setProp).toHaveBeenCalled();
  });
});

describe("Phase 49 shared hooks & utils HIGH defects (Task 3)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetChimeContextForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as Record<string, unknown>).AudioContext;
  });

  it("usePlaybackClock passes isPlaying changes through during post-seek suppression without resetting ticker", () => {
    const ctrl = new PlaybackClockController({
      serverPositionMs: 10000,
      isPlaying: true,
      durationMs: 200000,
      trackId: "track-1",
      suppressServerWindowMs: 1800,
      tickIntervalMs: 250,
    });

    const spy = vi.fn();
    ctrl.subscribe(spy);

    ctrl.seekImmediate(50000);
    expect(ctrl.positionMs).toBe(50000);

    // Toggle isPlaying to false DURING post-seek suppression window: must NOT be swallowed
    vi.advanceTimersByTime(200);
    ctrl.updateOptions({
      serverPositionMs: 10000, // stale server position must still be suppressed
      isPlaying: false,
      durationMs: 200000,
      trackId: "track-1",
      suppressServerWindowMs: 1800,
      tickIntervalMs: 250,
    });

    // Position stays near suppressed seek position, NOT jumped back to 10000
    expect(ctrl.positionMs).toBeGreaterThanOrEqual(50000);

    // Advancing time while paused must NOT advance position
    const pausedPos = ctrl.positionMs;
    vi.advanceTimersByTime(1000);
    expect(ctrl.positionMs).toBe(pausedPos);

    ctrl.destroy();
  });

  it("chime replaces a closed AudioContext cleanly without throwing", () => {
    const created: Array<{ state: string }> = [];
    class FakeAudioContext {
      state = "closed";
      currentTime = 0;
      destination = {};
      constructor() {
        created.push(this);
      }
      createOscillator() {
        return {
          type: "sine",
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          onended: null,
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
      }
      resume() {
        return Promise.resolve();
      }
    }

    (globalThis as Record<string, unknown>).AudioContext = FakeAudioContext;
    playNotificationChime(50);
    expect(created.length).toBe(1);
    // Second call sees state === "closed" and MUST construct a fresh AudioContext
    playNotificationChime(50);
    expect(created.length).toBe(2);
  });
});
