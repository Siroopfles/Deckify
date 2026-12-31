import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureStatus, StatusResponse, TrackItem } from "../contracts/types";
import { createDeckyUiMock } from "../test/deckyUiMock";

const eventListeners = new Map<string, Array<{ cb: (payload: unknown) => void; token: symbol }>>();
const mockToast = vi.fn();
const mockGetStatus = vi.fn();
const mockSeekPlayback = vi.fn();
const mockGetFeatureStatuses = vi.fn();
const mockGetTrackCanvas = vi.fn();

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
    const token = Symbol(event);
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
    getFeatureStatuses: (...args: unknown[]) => mockGetFeatureStatuses(...args),
    getTrackCanvas: (...args: unknown[]) => mockGetTrackCanvas(...args),
  },
}));

import {
  deriveFsmState,
  shouldAcceptSeq,
  usePlaybackStatus,
} from "./hooks/usePlaybackStatus";
import { ACTION_DEDUP_MS, useTriggerNavigation } from "./hooks/useTriggerNavigation";
import { assignStableRowKeys, useGrabMoveOrder } from "./hooks/useGrabMoveOrder";
import { useFeatureStatuses } from "./hooks/useFeatureStatuses";
import { useTrackCanvasUrl } from "./hooks/useTrackCanvasUrl";
import { useVirtualListJump } from "./hooks/useVirtualListJump";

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

function makeTrack(overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id: "t1",
    uri: "spotify:track:t1",
    name: "Track 1",
    artist: "Artist 1",
    album: "Album 1",
    duration_ms: 180000,
    ...overrides,
  };
}

describe("usePlaybackStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    eventListeners.clear();
    mockToast.mockReset();
    mockGetStatus.mockReset();
    mockSeekPlayback.mockReset();
    mockGetStatus.mockResolvedValue(makeStatus({ seq: 1 }));
    mockSeekPlayback.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("evaluates shouldAcceptSeq and deriveFsmState accurately", () => {
    expect(shouldAcceptSeq(null, 5, "b1")).toBe(true);
    expect(shouldAcceptSeq(makeStatus({ seq: 5, boot_id: "b1" }), 3, "b2")).toBe(true);
    expect(shouldAcceptSeq(makeStatus({ seq: 5, boot_id: "b1" }), 3, "b1")).toBe(false);
    expect(shouldAcceptSeq(makeStatus({ seq: 5, boot_id: "b1" }), 5, "b1")).toBe(true);
    expect(shouldAcceptSeq(makeStatus({ seq: 5, boot_id: "b1" }), null, null)).toBe(true);

    expect(deriveFsmState(null)).toBe("idle");
    expect(deriveFsmState(makeStatus({ state: "buffering" }))).toBe("buffering");
    expect(deriveFsmState(makeStatus({ state: "unknown" as StatusResponse["state"], is_playing: true }))).toBe("playing");
    expect(deriveFsmState(makeStatus({ state: "unknown" as StatusResponse["state"], is_playing: false, play_state: "paused" }))).toBe("paused");
    expect(deriveFsmState(makeStatus({ state: "unknown" as StatusResponse["state"], is_playing: false, play_state: null }))).toBe("idle");
  });

  it("polls status, handles transient poll errors, and processes Decky events", async () => {
    const { result, unmount } = renderHook(() => usePlaybackStatus());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status?.seq).toBe(1);

    // Emit track metadata with valid duration and is_liked
    act(() => {
      emitDeckyEvent("track_metadata", null);
      emitDeckyEvent("track_metadata", {
        id: "trk-1",
        track_id: "trk-1",
        name: "Hello",
        artist: "World",
        duration_ms: 200000,
        is_liked: true,
      });
    });
    expect(result.current.status?.track?.name).toBe("Hello");
    expect(result.current.status?.duration_ms).toBe(200000);
    expect(result.current.status?.is_liked).toBe(true);

    // Emit librespot events covering playing, paused, stopped, track_id, seq reject, boot change
    act(() => {
      emitDeckyEvent("librespot_event", null);
      emitDeckyEvent("librespot_event", {
        event: "playing",
        seq: 3,
        boot_id: "boot-1",
        position_ms: 12000,
        duration_ms: 210000,
        volume: 80,
        device_scope: "remote",
        error_message: null,
        track_id: "trk-2",
      });
    });
    expect(result.current.status?.is_playing).toBe(true);
    expect(result.current.status?.state).toBe("playing");
    expect(result.current.status?.device_scope).toBe("remote");
    expect(result.current.status?.track?.track_id).toBe("trk-2");

    // Stale seq ignored
    act(() => {
      emitDeckyEvent("librespot_event", {
        event: "paused",
        seq: 2,
        boot_id: "boot-1",
      });
    });
    expect(result.current.status?.is_playing).toBe(true);

    // Paused accepted + explicit state
    act(() => {
      emitDeckyEvent("librespot_event", {
        event: "paused",
        seq: 4,
        boot_id: "boot-1",
        state: "paused",
      });
    });
    expect(result.current.status?.state).toBe("paused");
    expect(result.current.status?.is_playing).toBe(false);

    unmount();
  });

  it("handles stopped, playback_speed_changed, and ai_dj_state events", async () => {
    const { result, unmount } = renderHook(() => usePlaybackStatus());
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      emitDeckyEvent("librespot_event", {
        event: "stopped",
        seq: 5,
        boot_id: "boot-2",
        error_message: "Disconnected",
      });
      emitDeckyEvent("playback_speed_changed", null);
      emitDeckyEvent("playback_speed_changed", { speed: "fast" });
      emitDeckyEvent("playback_speed_changed", { speed: 1.5 });
      emitDeckyEvent("ai_dj_state", null);
      emitDeckyEvent("ai_dj_state", {
        ai_dj_active: true,
        ai_dj_speaking: false,
        context_uri: "spotify:playlist:dj",
      });
    });
    expect(result.current.status?.state).toBe("idle");
    expect(result.current.status?.playback_speed).toBe(1.5);
    expect(result.current.status?.ai_dj_active).toBe(true);
    expect(result.current.status?.ai_dj_speaking).toBe(false);
    expect(result.current.status?.context_uri).toBe("spotify:playlist:dj");
    expect(result.current.reason).toBe("Disconnected");

    unmount();
  });

  it("handles optimistic intent protection, timer expiry, poll errors, and seek failure toasts", async () => {
    const { result, unmount } = renderHook(() => usePlaybackStatus());
    await act(async () => {
      await Promise.resolve();
    });

    mockGetStatus.mockResolvedValueOnce(makeStatus({ seq: 1, boot_id: "boot-1", is_playing: false, state: "paused" }));
    act(() => {
      result.current.beginOptimisticIntent({ is_playing: true, state: "playing", position_ms: 9999 }, 500);
    });
    await act(async () => {
      await result.current.refreshStatus();
    });
    expect(result.current.status?.is_playing).toBe(true);

    // Advance seq via poll clears intent protection
    mockGetStatus.mockResolvedValueOnce(makeStatus({ seq: 2, boot_id: "boot-1", is_playing: false, state: "paused" }));
    await act(async () => {
      await result.current.refreshStatus();
    });
    expect(result.current.status?.is_playing).toBe(false);

    // Optimistic intent timer expiry restores authoritative
    act(() => {
      result.current.beginOptimisticIntent({ is_playing: true, state: "playing" }, 200);
      vi.advanceTimersByTime(250);
    });
    expect(result.current.status?.is_playing).toBe(false);

    // Poll error is ignored cleanly
    mockGetStatus.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await result.current.refreshStatus();
    });

    // Seek failure toasts (ok: false and throw)
    const clockPriv = result.current.clock as unknown as { commitSeek: (ms: number) => Promise<void> };
    mockSeekPlayback.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await clockPriv.commitSeek(5000);
    });
    expect(mockToast).toHaveBeenCalledTimes(1);

    mockSeekPlayback.mockRejectedValueOnce(new Error("seek failed"));
    await act(async () => {
      await clockPriv.commitSeek(8000);
    });
    expect(mockToast).toHaveBeenCalledTimes(2);

    // Track metadata without positive duration preserves existing duration
    act(() => {
      emitDeckyEvent("track_metadata", {
        id: "trk-3",
        name: "NoDur",
        artist: "Art",
        duration_ms: 0,
      });
    });
    expect(result.current.status?.track?.name).toBe("NoDur");

    unmount();
  });

  it("handles session_disconnected events and optimistic timer expiry before initial status", async () => {
    const { setPlaybackStatus } = await import("../core/stores");
    setPlaybackStatus(null);
    let resolveStatus: (s: StatusResponse) => void = () => {};
    mockGetStatus.mockImplementationOnce(
      () => new Promise<StatusResponse>((resolve) => { resolveStatus = resolve; }),
    );
    const { result, unmount } = renderHook(() => usePlaybackStatus());

    act(() => {
      result.current.beginOptimisticIntent({ is_playing: true, state: "playing" }, 100);
      vi.advanceTimersByTime(150);
    });
    expect(result.current.status?.is_playing).toBe(true);

    await act(async () => {
      resolveStatus(makeStatus({ seq: 1, boot_id: "b1", is_playing: true, state: "playing" }));
      await Promise.resolve();
    });

    act(() => {
      emitDeckyEvent("librespot_event", {
        event: "session_disconnected",
        seq: 2,
        boot_id: "b1",
      });
    });
    expect(result.current.status?.is_playing).toBe(false);
    expect(result.current.status?.play_state).toBeNull();
    expect(result.current.status?.state).toBe("idle");

    act(() => {
      emitDeckyEvent("librespot_event", {
        event: "session_disconnected",
        seq: 3,
        boot_id: "b1",
        state: "offline",
      });
      emitDeckyEvent("librespot_event", {
        event: "unhandled_event",
        seq: 4,
        boot_id: "b1",
      });
    });
    expect(result.current.status?.state).toBe("offline");
    expect(result.current.status?.seq).toBe(4);

    unmount();
  });
});

describe("useTriggerNavigation", () => {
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

  it("handles FocusNavController sources, vgp events, keyboard fallbacks, and dedup", () => {
    let downCb: ((btn: number) => void) | undefined;
    let upCb: ((btn: number) => void) | undefined;
    const unregFn = vi.fn();
    const unregObj = { Unregister: vi.fn(() => { throw new Error("stale"); }) };

    win.FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
            downCb = cb;
            return unregFn;
          },
          RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
            upCb = cb;
            return unregObj;
          },
        },
        null,
      ],
    };

    const onTrigger = vi.fn();
    const onAction = vi.fn();
    const { unmount } = renderHook(() =>
      useTriggerNavigation({ enabled: true, suppressed: false, onTrigger, onAction }),
    );

    // FocusNav button down/up
    downCb?.(3);
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    downCb?.(4);
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    downCb?.(5);
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    downCb?.(6);
    downCb?.(7);
    upCb?.(7);
    downCb?.(8);
    upCb?.(8);

    expect(onAction).toHaveBeenCalledWith("X", undefined);
    expect(onAction).toHaveBeenCalledWith("Y", undefined);
    expect(onAction).toHaveBeenCalledWith("L1", undefined);
    expect(onAction).toHaveBeenCalledWith("R1", undefined);
    expect(onTrigger).toHaveBeenCalledWith("L2");
    expect(onTrigger).toHaveBeenCalledWith("R2");

    // VGP events with detail objects and direct button values
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: "L1", controllerIndex: 1 } }));
    // Deduped within ACTION_DEDUP_MS
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: "L1", controllerIndex: 1 } }));
    const l1Calls = onAction.mock.calls.filter((c) => c[0] === "L1").length;
    expect(l1Calls).toBe(2);

    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: "L2", gamepadIndex: 2 } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttonup", { detail: { button: "L2", gamepadIndex: 2 } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: "R2" }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttonup", { detail: "R2" }));

    // Keyboard fallback
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

    // Suppressed when text input is focused
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    vi.advanceTimersByTime(ACTION_DEDUP_MS + 10);
    const beforeInputCalls = onAction.mock.calls.length;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" }));
    expect(onAction.mock.calls.length).toBe(beforeInputCalls);
    document.body.removeChild(input);

    unmount();
    expect(unregFn).toHaveBeenCalledTimes(1);
    expect(unregObj.Unregister).toHaveBeenCalledTimes(1);
  });

  it("polls navigator.getGamepads and ignores thrown errors", () => {
    const rafBox: { cb: FrameRequestCallback | null } = { cb: null };
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafBox.cb = cb;
      return 42;
    }) as unknown as typeof requestAnimationFrame;

    const getGamepads = vi.fn()
      .mockReturnValueOnce([
        {
          connected: true,
          index: 0,
          buttons: Array.from({ length: 8 }, (_, i) => ({ value: i === 6 ? 1 : 0 })),
        },
        { connected: false, index: 1, buttons: [] },
      ])
      .mockImplementationOnce(() => { throw new Error("restricted CEF"); })
      .mockReturnValue([{ connected: true, index: 0, buttons: [] }]);
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: getGamepads });

    const onTrigger = vi.fn();
    const { unmount } = renderHook(() =>
      useTriggerNavigation({ enabled: true, suppressed: false, onTrigger, onAction: vi.fn() }),
    );

    rafBox.cb?.(16);
    expect(onTrigger).toHaveBeenCalledWith("L2");
    rafBox.cb?.(32);

    // Ensure rAF is actively scheduled (connected gamepad) before unmount
    window.dispatchEvent(new Event("gamepadconnected"));

    unmount();
    expect(globalThis.cancelAnimationFrame).toHaveBeenCalledWith(42);
  });

  it("does nothing when disabled or suppressed", () => {
    const onTrigger = vi.fn();
    const onAction = vi.fn();
    renderHook(() =>
      useTriggerNavigation({ enabled: false, suppressed: true, onTrigger, onAction }),
    );
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" }));
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe("useGrabMoveOrder", () => {
  it("assigns stable row keys including colliding rowKey and uid", () => {
    const items = [
      makeTrack({ id: "1", uid: "u1", _rowKey: "rk-1" }),
      makeTrack({ id: "2", uid: "u1", _rowKey: "rk-1" }),
      makeTrack({ id: "3", uid: "u1" }),
      makeTrack({ id: "4", uid: undefined, uri: "spotify:track:4" }),
    ];
    const keyed = assignStableRowKeys(items, "q");
    const unique = new Set(keyed.map((i) => i._rowKey));
    expect(unique.size).toBe(4);
    expect(keyed[0]._rowKey).toBe("rk-1");
    expect(keyed[1]._rowKey).toBe("uid:u1");
    expect(keyed[2]._rowKey?.startsWith("q:")).toBe(true);
  });

  it("supports enter, move, direction events, commit success/rollback/error, cancel, and item removal cleanup", async () => {
    const initial = assignStableRowKeys(
      [makeTrack({ id: "1", uid: "u1" }), makeTrack({ id: "2", uid: "u2" }), makeTrack({ id: "3", uid: "u3" })],
      "pl",
    );
    let items = initial;
    const setItems = vi.fn((next) => {
      items = typeof next === "function" ? next(items) : next;
    });
    const onCommit = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("fail")).mockResolvedValueOnce(true);
    const onCancelToast = vi.fn();

    const rowEl = document.createElement("div");
    rowEl.setAttribute("data-row-key", initial[0]._rowKey ?? "");
    rowEl.scrollIntoView = vi.fn();
    rowEl.focus = vi.fn();
    document.body.appendChild(rowEl);

    const setActiveNode = vi.fn();
    (window as unknown as Record<string, unknown>).FocusNavController = {
      GetActiveNavTree: () => ({ m_rgNodes: [{ m_element: rowEl }], SetActiveNode: setActiveNode }),
    };

    const { result, rerender, unmount } = renderHook(
      ({ list }) => useGrabMoveOrder({ items: list, setItems, onCommit, onCancelToast }),
      { initialProps: { list: items } },
    );

    // Invalid key / empty key / cancel while inactive
    act(() => {
      result.current.enterGrabMode("");
      result.current.enterGrabMode("missing");
      expect(result.current.cancelGrab()).toBe(false);
      expect(result.current.handleGamepadDirection({ detail: { button: 9 } })).toBe(false);
    });

    // Enter grab, move via handleGamepadDirection, commit returning false (rollback)
    act(() => {
      result.current.enterGrabMode(initial[0]._rowKey!);
    });
    expect(result.current.grabbedKey).toBe(initial[0]._rowKey);
    expect(setActiveNode).toHaveBeenCalled();

    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    act(() => {
      const handled = result.current.handleGamepadDirection({ detail: { button: 10 }, preventDefault, stopPropagation });
      expect(handled).toBe(true);
      expect(result.current.handleGamepadDirection({ detail: { button: 11 } })).toBe(false);
    });
    expect(preventDefault).toHaveBeenCalled();
    expect(stopPropagation).toHaveBeenCalled();

    await act(async () => {
      await result.current.commitGrab();
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(result.current.grabbedKey).toBeNull();
    expect(items[0].id).toBe("1");

    // Enter grab, move, commit throwing error (rollback)
    rerender({ list: items });
    act(() => {
      result.current.enterGrabMode(initial[0]._rowKey!);
      result.current.moveGrabbed(1);
    });
    rerender({ list: items });
    await act(async () => {
      await result.current.commitGrab();
    });
    expect(onCommit).toHaveBeenCalledTimes(2);
    expect(items[0].id).toBe("1");

    // Cancel grab restores snapshot and triggers toast
    rerender({ list: items });
    act(() => {
      result.current.enterGrabMode(initial[1]._rowKey!);
      result.current.moveGrabbed(-1);
      expect(result.current.cancelGrab()).toBe(true);
    });
    expect(onCancelToast).toHaveBeenCalledTimes(1);
    expect(result.current.grabbedKey).toBeNull();

    // Grabbed item removed from list clears grabbedKey
    rerender({ list: items });
    act(() => {
      result.current.enterGrabMode(initial[2]._rowKey!);
    });
    expect(result.current.grabbedKey).toBe(initial[2]._rowKey);
    rerender({ list: [initial[0], initial[1]] });
    expect(result.current.grabbedKey).toBeNull();

    unmount();
    document.body.removeChild(rowEl);
    delete (window as unknown as Record<string, unknown>).FocusNavController;
  });
});

describe("useFeatureStatuses, useTrackCanvasUrl, useVirtualListJump", () => {
  beforeEach(() => {
    eventListeners.clear();
    mockGetFeatureStatuses.mockReset();
    mockGetTrackCanvas.mockReset();
  });

  it("fetches feature statuses, respects externalStatuses, and handles feature_quarantined", async () => {
    const ext: FeatureStatus[] = [
      { feature_id: "stats", label: "Stats", enabled: true, running: true, quarantined: false },
    ];
    const { result: extRes, rerender: extRerender } = renderHook(
      ({ s }) => useFeatureStatuses(s),
      { initialProps: { s: ext as FeatureStatus[] | undefined } },
    );
    expect(extRes.current.featureStatuses).toHaveLength(1);
    extRerender({ s: [] });
    expect(extRes.current.featureStatuses).toEqual([]);

    mockGetFeatureStatuses.mockResolvedValue({
      ok: true,
      features: [
        { feature_id: "canvas", name: "Canvas", enabled: true, running: true, quarantined: false, failure_count: 0, last_error: null },
      ],
    });
    const { result, unmount } = renderHook(() => useFeatureStatuses());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.featureStatuses[0]?.feature_id).toBe("canvas");

    act(() => {
      emitDeckyEvent("feature_quarantined", { feature_id: "canvas", last_error: "crash" });
    });
    expect(result.current.featureStatuses[0]?.quarantined).toBe(true);
    expect(result.current.featureStatuses[0]?.last_error).toBe("crash");

    mockGetFeatureStatuses.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      const next = await result.current.refreshFeatureStatuses();
      expect(next).toEqual([]);
    });

    unmount();
  });

  it("fetches, validates, and guards stale responses in useTrackCanvasUrl", async () => {
    mockGetTrackCanvas.mockResolvedValueOnce({ ok: true, canvas_url: "https://canvaz.scdn.co/upload/abc.mp4" });
    const { result, rerender } = renderHook(
      ({ enabled, uri }) => useTrackCanvasUrl(enabled, uri),
      { initialProps: { enabled: false, uri: "spotify:track:1" } },
    );
    expect(result.current).toBeNull();

    rerender({ enabled: true, uri: "spotify:track:1" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBe("https://canvaz.scdn.co/upload/abc.mp4");

    mockGetTrackCanvas.mockResolvedValueOnce({ ok: true, canvas_url: "javascript:alert(1)" });
    rerender({ enabled: true, uri: "spotify:track:2" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBeNull();

    mockGetTrackCanvas.mockRejectedValueOnce(new Error("network"));
    rerender({ enabled: true, uri: "spotify:track:3" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBeNull();

    // Non-string canvas_url fallback returns null
    mockGetTrackCanvas.mockResolvedValueOnce({ ok: true, canvas_url: 12345 as unknown as string });
    rerender({ enabled: true, uri: "spotify:track:4" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBeNull();

    // Rejection after track change is ignored
    let rejectStale!: (err: Error) => void;
    mockGetTrackCanvas.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectStale = reject;
        }),
    );
    mockGetTrackCanvas.mockResolvedValueOnce({ ok: true, canvas_url: "https://canvaz.scdn.co/upload/fresh.mp4" });
    rerender({ enabled: true, uri: "spotify:track:5" });
    rerender({ enabled: true, uri: "spotify:track:6" });
    await act(async () => {
      rejectStale(new Error("stale failure"));
      await Promise.resolve();
    });
    expect(result.current).toBe("https://canvaz.scdn.co/upload/fresh.mp4");
  });

  it("computes trigger jumps and invokes scrollToIndex and onLoadMore in useVirtualListJump", () => {
    const onFocusedIndexChange = vi.fn();
    const onLoadMore = vi.fn();
    const labels = Array.from({ length: 20 }, (_, i) => `Item ${String.fromCharCode(65 + (i % 26))}`);
    const { result } = renderHook(() =>
      useVirtualListJump({
        labels,
        enabled: true,
        sortedAz: false,
        pageSize: 8,
        initialFocusedIndex: 0,
        onFocusedIndexChange,
        onLoadMore,
      }),
    );

    const scrollToIndex = vi.fn();
    result.current.virtualListRef.current = { scrollToIndex };

    act(() => {
      result.current.handleFocusedIndexChange(2);
    });
    expect(onFocusedIndexChange).toHaveBeenCalledWith(2);

    act(() => {
      window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: "R2" } }));
    });
    expect(scrollToIndex).toHaveBeenCalled();
  });
});
