import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StatusResponse } from "../contracts/types";
import { createDeckyUiMock } from "../test/deckyUiMock";

const eventListeners = new Map<string, Array<{ cb: (payload: unknown) => void; token: symbol | null }>>();
let nextListenerToken: "symbol" | "null" = "symbol";
const mockToast = vi.fn();
const mockGetStatus = vi.fn();
const mockSeekPlayback = vi.fn();

vi.mock("@decky/ui", () => ({
  ...createDeckyUiMock(),
  GamepadButton: {
    DIR_UP: 9,
    DIR_DOWN: 10,
    DIR_LEFT: 11,
    DIR_RIGHT: 12,
  },
}));

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn((event: string, cb: (payload: unknown) => void) => {
    const token = nextListenerToken === "null" ? null : Symbol(event);
    const list = eventListeners.get(event) ?? [];
    list.push({ cb, token });
    eventListeners.set(event, list);
    return token;
  }),
  removeEventListener: vi.fn((event: string, token: unknown) => {
    const list = eventListeners.get(event) ?? [];
    eventListeners.set(
      event,
      list.filter((entry) => entry.token !== token),
    );
  }),
  toaster: {
    toast: (...args: unknown[]) => mockToast(...args),
  },
}));

vi.mock("../core/rpcClient", () => ({
  rpcClient: {
    getStatus: (...args: unknown[]) => mockGetStatus(...args),
    seekPlayback: (...args: unknown[]) => mockSeekPlayback(...args),
  },
}));

import {
  deriveFsmState,
  shouldAcceptSeq,
  usePlaybackStatus,
} from "./hooks/usePlaybackStatus";
import { ACTION_DEDUP_MS, useTriggerNavigation } from "./hooks/useTriggerNavigation";

function emitDeckyEvent(event: string, payload: unknown): void {
  const list = eventListeners.get(event) ?? [];
  for (const entry of list) {
    entry.cb(payload);
  }
}

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    state: "idle",
    seq: 1,
    boot_id: "boot-1",
    device_scope: "local",
    authenticated: true,
    librespot_running: true,
    play_state: null,
    track: null,
    position_ms: 0,
    is_playing: false,
    volume: 50,
    ...overrides,
  };
}

describe("sharedR13Gap50A: usePlaybackStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    eventListeners.clear();
    nextListenerToken = "symbol";
    mockToast.mockReset();
    mockGetStatus.mockReset();
    mockSeekPlayback.mockReset();
    mockGetStatus.mockResolvedValue(makeStatus({ seq: 1, boot_id: "boot-1" }));
    mockSeekPlayback.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles started/session_disconnected events, pre-poll events, null tokens, and track_meta fallback", async () => {
    nextListenerToken = "null";
    let resolveInitialPoll: ((s: StatusResponse | null) => void) | undefined;
    mockGetStatus.mockImplementationOnce(
      () => new Promise<StatusResponse | null>((resolve) => { resolveInitialPoll = resolve; }),
    );

    const { result, unmount } = renderHook(() => usePlaybackStatus());
    expect(result.current.deviceScope).toBe("local");
    expect(result.current.reason).toBeNull();
    expect(result.current.fsmState).toBe("idle");

    // Emit events while status is still null (exercises prev ?? createBaseStatus() paths)
    act(() => {
      emitDeckyEvent("playback_speed_changed", { speed: 1.25 });
      emitDeckyEvent("ai_dj_state", {});
      emitDeckyEvent("track_metadata", {
        id: "m1",
        name: "Meta Only",
        duration_ms: 0,
      });
      emitDeckyEvent("librespot_event", {
        event: "started",
        seq: 2,
        boot_id: "boot-1",
        device_scope: "bogus",
        state: "not_a_real_state",
        error_message: 123,
      });
    });
    expect(result.current.status?.playback_speed).toBe(1.25);
    expect(result.current.status?.is_playing).toBe(true);
    // Invalid ev.state is ignored by applyLibrespotEvent and leaves status.state as "idle"
    expect(result.current.status?.state).toBe("idle");

    // Session disconnected event with explicit state
    act(() => {
      emitDeckyEvent("librespot_event", {
        event: "session_disconnected",
        seq: 3,
        boot_id: "boot-1",
        state: "offline",
        error_message: null,
      });
    });
    expect(result.current.status?.is_playing).toBe(false);
    expect(result.current.status?.state).toBe("offline");
    expect(result.current.status?.error_message).toBeNull();

    // Update with track_id when next.track exists vs absent
    act(() => {
      emitDeckyEvent("librespot_event", {
        event: "playing",
        seq: 4,
        boot_id: "boot-2",
        track_id: "new-id",
      });
    });
    expect(result.current.status?.track?.track_id).toBe("new-id");

    // Complete initial poll with null (ignored)
    await act(async () => {
      resolveInitialPoll?.(null);
      await Promise.resolve();
    });

    // Seek ok: true produces no toast
    act(() => {
      result.current.clock.seekImmediate(4000);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockSeekPlayback).toHaveBeenCalledWith(4000, "");
    expect(mockToast).not.toHaveBeenCalled();

    // Unmount with null listener tokens exercises unsub !== null false branch
    unmount();
  });

  it("handles in-flight poll dedupe, boot_id poll advance, interval poll, and unmount cleanup", async () => {
    const { result, unmount } = renderHook(() => usePlaybackStatus());
    await act(async () => {
      await Promise.resolve();
    });

    // Optimistic intent with null -> base status and boot_id poll advance clearing intent
    act(() => {
      result.current.beginOptimisticIntent({ is_playing: true, state: "playing", position_ms: 5000 });
    });
    mockGetStatus.mockResolvedValueOnce(
      makeStatus({ seq: 0, boot_id: "boot-2", is_playing: false, state: "paused" }),
    );
    await act(async () => {
      await result.current.refreshStatus();
    });
    expect(result.current.status?.boot_id).toBe("boot-2");
    expect(result.current.status?.is_playing).toBe(false);

    // Concurrent refreshStatus calls are deduped by inFlightRef
    let resolveDelayed: ((s: StatusResponse) => void) | undefined;
    mockGetStatus.mockImplementationOnce(
      () => new Promise<StatusResponse>((resolve) => { resolveDelayed = resolve; }),
    );
    const first = result.current.refreshStatus();
    const second = result.current.refreshStatus();
    await act(async () => {
      resolveDelayed?.(makeStatus({ seq: 1, boot_id: "boot-2", position_ms: 100 }));
      await Promise.all([first, second]);
    });

    // Interval tick triggers another poll (5s idle poll per statusSync D-01)
    const callsBefore = mockGetStatus.mock.calls.length;
    await act(async () => {
      vi.advanceTimersByTime(5100);
      await Promise.resolve();
    });
    expect(mockGetStatus.mock.calls.length).toBeGreaterThan(callsBefore);

    // shouldAcceptSeq / deriveFsmState with undefined/null inputs
    expect(shouldAcceptSeq(makeStatus({ seq: 2, boot_id: undefined }), 1, "b1")).toBe(false);
    expect(deriveFsmState(makeStatus({ state: "reconnecting" }))).toBe("reconnecting");

    // Stale poll for the same boot_id returned by backend is ignored
    const prevSeq = result.current.status?.seq ?? 0;
    const prevBootId = result.current.status?.boot_id;
    mockGetStatus.mockResolvedValueOnce(
      makeStatus({ seq: prevSeq - 1, boot_id: prevBootId, is_playing: true }),
    );
    await act(async () => {
      await result.current.refreshStatus();
    });
    expect(result.current.status?.seq).toBe(prevSeq);

    // Stale event with no track_meta fallback
    act(() => {
      result.current.setStatus({
        ...makeStatus({ seq: 10, boot_id: "boot-2", track: null }),
        track_meta: { id: "tm1", name: "TM", duration_ms: 90000 } as unknown as StatusResponse["track_meta"],
        position_ms: undefined as unknown as number,
        duration_ms: 0,
        playback_speed: undefined,
      });
    });
    expect(result.current.status?.track_meta?.id).toBe("tm1");

    // Unmount with an in-flight poll should safely discard result
    let resolveAfterUnmount: ((s: StatusResponse) => void) | undefined;
    mockGetStatus.mockImplementationOnce(
      () => new Promise<StatusResponse>((resolve) => { resolveAfterUnmount = resolve; }),
    );
    const pending = result.current.refreshStatus();
    unmount();
    await act(async () => {
      resolveAfterUnmount?.(makeStatus({ seq: 99, boot_id: "boot-3" }));
      await pending;
    });
  });
});

describe("sharedR13Gap50A: useTriggerNavigation", () => {
  const win = window as unknown as Record<string, unknown>;
  const origGetGamepads = navigator.getGamepads;
  let origRaf: typeof requestAnimationFrame;
  let origCancelRaf: typeof cancelAnimationFrame;

  beforeEach(() => {
    vi.useFakeTimers();
    origRaf = globalThis.requestAnimationFrame;
    origCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = vi.fn(() => 1) as unknown as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = vi.fn() as unknown as typeof cancelAnimationFrame;
  });

  afterEach(() => {
    delete win.FocusNavController;
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: origGetGamepads });
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
    vi.useRealTimers();
  });

  it("handles vgp id variants, keydown codes/brackets, textarea suppression, and empty sources", () => {
    win.FocusNavController = { m_rgGamepadInputSources: [] };
    const onTrigger = vi.fn();
    const onAction = vi.fn();
    const { unmount } = renderHook(() =>
      useTriggerNavigation({ enabled: true, suppressed: false, onTrigger, onAction }),
    );

    // Bracket & code fallbacks
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "[" }));
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "]" }));
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Y" }));
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "X" }));
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "GamepadBumperLeft" }));
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "GamepadBumperRight" }));

    expect(onAction).toHaveBeenCalledWith("L1", expect.anything());
    expect(onAction).toHaveBeenCalledWith("R1", expect.anything());
    expect(onAction).toHaveBeenCalledWith("Y", expect.anything());
    expect(onAction).toHaveBeenCalledWith("X", expect.anything());

    // VGP controllerId / id / empty controllerIndex / button fallback
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: "TRIGGER_LEFT", controllerId: "c1" } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttonup", { detail: { button: "TRIGGER_LEFT", controllerId: "c1" } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: "TRIGGER_RIGHT", id: "id-9" } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttonup", { detail: { button: "TRIGGER_RIGHT", id: "id-9" } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: 7, controllerIndex: "" } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttonup", { detail: { button: 7, controllerIndex: "" } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: "UNKNOWN_BTN" }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttonup", { detail: "UNKNOWN_BTN" }));
    expect(onTrigger).toHaveBeenCalledWith("L2");
    expect(onTrigger).toHaveBeenCalledWith("R2");

    // TEXTAREA focused suppresses trigger handling and resets controllers
    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    textarea.focus();
    const triggersBefore = onTrigger.mock.calls.length;
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: 8, id: "id-9" } }));
    expect(onTrigger.mock.calls.length).toBe(triggersBefore);
    document.body.removeChild(textarea);

    // Event with button on root object (no detail)
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    const evWithButton = Object.assign(new Event("vgp_onbuttondown"), { button: "LB" });
    window.dispatchEvent(evWithButton);
    expect(onAction.mock.calls.filter((c) => c[0] === "L1").length).toBeGreaterThanOrEqual(2);

    unmount();
  });

  it("handles FocusNav source missing unregister/callbacks and gamepad polling edge cases", () => {
    let downCb: ((btn: number) => void) | undefined;
    win.FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
            downCb = cb;
            return undefined as unknown as () => void;
          },
        },
      ],
    };

    const rafBox: { cb: FrameRequestCallback | null } = { cb: null };
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafBox.cb = cb;
      return 77;
    }) as unknown as typeof requestAnimationFrame;

    const getGamepads = vi.fn()
      .mockReturnValueOnce(null)
      .mockReturnValueOnce([
        {
          connected: true,
          index: undefined,
          buttons: [
            { value: 0 }, { value: 0 }, { value: 0 }, { value: 0 },
            { value: 0 }, { value: 0 }, { value: 0 }, { value: 1 },
          ],
        },
      ])
      .mockReturnValueOnce([
        {
          connected: true,
          index: 2,
          buttons: undefined,
        },
      ]);
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: getGamepads });

    const onTrigger = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ suppressed }) => useTriggerNavigation({ enabled: true, suppressed, onTrigger, onAction: vi.fn() }),
      { initialProps: { suppressed: false } },
    );

    downCb?.(99); // unknown button ignored
    rafBox.cb?.(16); // null gamepads
    rafBox.cb?.(32); // R2 pressed with missing index
    expect(onTrigger).toHaveBeenCalledWith("R2");
    rafBox.cb?.(48); // missing buttons array

    // TEXTAREA focused during rAF poll resets controllers
    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    textarea.focus();
    rafBox.cb?.(64);
    document.body.removeChild(textarea);

    // Ensure rAF is actively scheduled (connected gamepad) before toggling suppressed
    getGamepads.mockReturnValueOnce([{ connected: true, index: 0, buttons: [] }]);
    window.dispatchEvent(new Event("gamepadconnected"));

    // Toggling suppressed triggers cleanup
    rerender({ suppressed: true });
    expect(globalThis.cancelAnimationFrame).toHaveBeenCalledWith(77);
    unmount();
  });

  it("handles missing navigator.getGamepads cleanly", () => {
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: undefined });
    const { unmount } = renderHook(() =>
      useTriggerNavigation({ enabled: true, suppressed: false, onTrigger: vi.fn(), onAction: vi.fn() }),
    );
    unmount();
  });

  it("handles FocusNav source without RegisterForGamepadButtonDown and processes R2/unrelated button-up", () => {
    let downCb: ((btn: number) => void) | undefined;
    let upCb: ((btn: number) => void) | undefined;
    let upOnlyCb: ((btn: number) => void) | undefined;
    win.FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
            downCb = cb;
            return () => undefined;
          },
          RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
            upCb = cb;
            return () => undefined;
          },
        },
        {
          RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
            upOnlyCb = cb;
            return () => undefined;
          },
        },
      ],
    };

    const onTrigger = vi.fn();
    const { unmount } = renderHook(() =>
      useTriggerNavigation({ enabled: true, suppressed: false, onTrigger, onAction: vi.fn() }),
    );

    downCb?.(8);
    expect(onTrigger).toHaveBeenCalledTimes(1);
    expect(onTrigger).toHaveBeenCalledWith("R2");

    upCb?.(99);
    upCb?.(8);
    upOnlyCb?.(7);
    vi.advanceTimersByTime(500);
    downCb?.(8);
    expect(onTrigger).toHaveBeenCalledTimes(2);
    unmount();
  });
});
