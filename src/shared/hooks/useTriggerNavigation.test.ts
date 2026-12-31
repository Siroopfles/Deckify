import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTriggerNavigation } from "./useTriggerNavigation";

describe("useTriggerNavigation idle & visibility throttling (54-03)", () => {
  let rafCallbacks: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let rafSpy: ReturnType<typeof vi.spyOn>;
  let cafSpy: ReturnType<typeof vi.spyOn>;
  let origGetGamepads: PropertyDescriptor | undefined;
  let origHidden: PropertyDescriptor | undefined;
  let hiddenValue: boolean;

  const flushNextRaf = () => {
    const entries = Array.from(rafCallbacks.entries());
    rafCallbacks.clear();
    for (const [, cb] of entries) {
      cb(performance.now());
    }
  };

  beforeEach(() => {
    rafCallbacks = new Map();
    nextRafId = 1;
    hiddenValue = false;

    rafSpy = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    cafSpy = vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => {
      rafCallbacks.delete(id);
    });

    origGetGamepads = Object.getOwnPropertyDescriptor(navigator, "getGamepads");
    origHidden = Object.getOwnPropertyDescriptor(document, "hidden");
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hiddenValue,
    });
  });

  afterEach(() => {
    rafSpy.mockRestore();
    cafSpy.mockRestore();
    if (origGetGamepads) {
      Object.defineProperty(navigator, "getGamepads", origGetGamepads);
    } else {
      delete (navigator as unknown as Record<string, unknown>).getGamepads;
    }
    if (origHidden) {
      Object.defineProperty(document, "hidden", origHidden);
    } else {
      delete (document as unknown as Record<string, unknown>).hidden;
    }
  });

  const setGamepads = (gamepads: Array<Partial<Gamepad> | null>) => {
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: vi.fn(() => gamepads as Array<Gamepad | null>),
    });
  };

  it("keeps scheduling rAF while a connected gamepad is present", () => {
    const onTrigger = vi.fn();
    setGamepads([
      {
        connected: true,
        index: 0,
        buttons: [{ value: 0 }, { value: 0 }, { value: 0 }, { value: 0 }, { value: 0 }, { value: 0 }, { value: 0 }, { value: 1 }] as GamepadButton[],
      },
    ]);

    const { unmount } = renderHook(() =>
      useTriggerNavigation({
        enabled: true,
        suppressed: false,
        onTrigger,
        onAction: vi.fn(),
      }),
    );

    expect(rafCallbacks.size).toBe(1);
    flushNextRaf();
    expect(onTrigger).toHaveBeenCalledWith("R2");
    expect(rafCallbacks.size).toBe(1);

    unmount();
    expect(cafSpy).toHaveBeenCalled();
    expect(rafCallbacks.size).toBe(0);
  });

  it("stops scheduling rAF when idle (no connected gamepads) and resumes on gamepadconnected", () => {
    setGamepads([]);
    const { unmount } = renderHook(() =>
      useTriggerNavigation({
        enabled: true,
        suppressed: false,
        onTrigger: vi.fn(),
        onAction: vi.fn(),
      }),
    );

    expect(rafCallbacks.size).toBe(1);
    flushNextRaf();
    expect(rafCallbacks.size).toBe(0);

    // Connect a gamepad and fire gamepadconnected
    setGamepads([
      {
        connected: true,
        index: 0,
        buttons: Array.from({ length: 8 }, () => ({ value: 0 })) as GamepadButton[],
      },
    ]);
    window.dispatchEvent(new Event("gamepadconnected"));
    expect(rafCallbacks.size).toBe(1);
    flushNextRaf();
    expect(rafCallbacks.size).toBe(1);

    unmount();
  });

  it("stops rAF when document.hidden becomes true and resumes on visibilitychange", () => {
    setGamepads([
      {
        connected: true,
        index: 0,
        buttons: Array.from({ length: 8 }, () => ({ value: 0 })) as GamepadButton[],
      },
    ]);

    const { unmount } = renderHook(() =>
      useTriggerNavigation({
        enabled: true,
        suppressed: false,
        onTrigger: vi.fn(),
        onAction: vi.fn(),
      }),
    );

    expect(rafCallbacks.size).toBe(1);
    flushNextRaf();
    expect(rafCallbacks.size).toBe(1);

    // Hide document -> stops rAF immediately
    hiddenValue = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(cafSpy).toHaveBeenCalled();
    expect(rafCallbacks.size).toBe(0);

    // Show document -> resumes rAF
    hiddenValue = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafCallbacks.size).toBe(1);

    unmount();
  });

  it("removes visibilitychange and gamepadconnected listeners on unmount", () => {
    setGamepads([]);
    const docRemoveSpy = vi.spyOn(document, "removeEventListener");
    const winRemoveSpy = vi.spyOn(window, "removeEventListener");

    const { unmount } = renderHook(() =>
      useTriggerNavigation({
        enabled: true,
        suppressed: false,
        onTrigger: vi.fn(),
        onAction: vi.fn(),
      }),
    );

    unmount();

    expect(docRemoveSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    expect(winRemoveSpy).toHaveBeenCalledWith("gamepadconnected", expect.any(Function));
    expect(winRemoveSpy).toHaveBeenCalledWith("vgp_onbuttondown", expect.any(Function));
    expect(winRemoveSpy).toHaveBeenCalledWith("vgp_onbuttonup", expect.any(Function));
    expect(winRemoveSpy).toHaveBeenCalledWith("keydown", expect.any(Function));

    docRemoveSpy.mockRestore();
    winRemoveSpy.mockRestore();
  });
});
