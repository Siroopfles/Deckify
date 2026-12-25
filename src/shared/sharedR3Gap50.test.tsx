import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUiLanguage } from "../i18n";
import type { TrackItem } from "../contracts/types";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn(() => vi.fn()),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    GamepadButton: { DIR_UP: 9, DIR_DOWN: 10 },
  };
});

vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => <div data-testid="mock-qr">{value}</div>,
}));

import {
  JamQrErrorBoundary,
  JamQrModal,
  buildSpotifyDeepLink,
  isValidJamJoinUrl,
} from "./components/JamQrModal";
import { PlaybackClockController, getScrubStepMs } from "./hooks/usePlaybackClock";
import { useTriggerNavigation } from "./hooks/useTriggerNavigation";
import { assignStableRowKeys, useGrabMoveOrder } from "./hooks/useGrabMoveOrder";
import { playNotificationChime, resetChimeContextForTests } from "./utils/chime";

describe("sharedR3Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    resetChimeContextForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as { FocusNavController?: unknown }).FocusNavController;
    delete (globalThis as { AudioContext?: unknown }).AudioContext;
  });

  it("JamQrModal: URL validation, deep link builder, error boundary, and rendering", () => {
    expect(isValidJamJoinUrl("https://spotify.link/abc")).toBe(true);
    expect(isValidJamJoinUrl("https://open.spotify.com/track/123")).toBe(true);
    expect(isValidJamJoinUrl("https://evil.com/abc")).toBe(false);
    expect(isValidJamJoinUrl("http://open.spotify.com/track/123")).toBe(false);
    expect(isValidJamJoinUrl("https://user:pass@open.spotify.com/track/123")).toBe(false);
    expect(isValidJamJoinUrl("https://open.spotify.com/" + "a".repeat(2100))).toBe(false);
    expect(isValidJamJoinUrl("https://open.spotify.com/a\\b")).toBe(false);

    expect(buildSpotifyDeepLink("spotify:track:abc123")).toBe("https://open.spotify.com/track/abc123");
    expect(buildSpotifyDeepLink("invalid")).toBe("");
    expect(buildSpotifyDeepLink(null)).toBe("");

    const Boom = () => {
      throw new Error("qr boom");
    };
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(
      <JamQrErrorBoundary fallback={<div>fallback</div>}>
        <Boom />
      </JamQrErrorBoundary>,
    );
    expect(screen.getByText("fallback")).toBeTruthy();
    errSpy.mockRestore();

    rerender(
      <JamQrModal
        audioBackend="spotify_client"
        jamSession={{ active: true, join_url: "https://spotify.link/join1", guest_count: 1, guests: [] }}
        onClose={vi.fn()}
        onEndJam={vi.fn()}
      />,
    );
    expect(screen.getByTestId("mock-qr")).toBeTruthy();

    rerender(
      <JamQrModal
        audioBackend="librespot"
        jamSession={{ active: false }}
        shareUri="spotify:track:abc123"
        loading={false}
        onClose={vi.fn()}
        onSwitchAndStartJam={vi.fn()}
      />,
    );
    expect(screen.getByTestId("mock-qr")).toBeTruthy();
  });

  it("usePlaybackClock: getScrubStepMs and PlaybackClockController edge paths", () => {
    vi.useFakeTimers();
    expect(getScrubStepMs(60000)).toBe(5000);
    expect(getScrubStepMs(600000)).toBe(10000);
    expect(getScrubStepMs(2000000)).toBe(30000);

    const onSeekCommit = vi.fn();
    const ctrl = new PlaybackClockController({
      serverPositionMs: 1000,
      isPlaying: true,
      durationMs: 120000,
      trackId: "t1",
      playbackSpeed: 1,
      onSeekCommit,
    });
    const sub = vi.fn();
    const unsub = ctrl.subscribe(sub);

    // Speed change while playing
    ctrl.updateOptions({
      serverPositionMs: 1000,
      isPlaying: true,
      durationMs: 120000,
      trackId: "t1",
      playbackSpeed: 1.5,
      onSeekCommit,
    });
    // Scrub triggers suppression window
    ctrl.scrubTo(15000);
    expect(ctrl.isCurrentlyScrubbing).toBe(true);
    vi.advanceTimersByTime(250);
    expect(onSeekCommit).toHaveBeenCalledWith(15000);

    // Play state change inside suppression window
    ctrl.updateOptions({
      serverPositionMs: 1000,
      isPlaying: false,
      durationMs: 120000,
      trackId: "t1",
      playbackSpeed: 1.5,
      onSeekCommit,
    });
    // Speed change inside suppression window
    ctrl.updateOptions({
      serverPositionMs: 1000,
      isPlaying: false,
      durationMs: 120000,
      trackId: "t1",
      playbackSpeed: 2.0,
      onSeekCommit,
    });
    // Suspend jump (> MAX_CLOCK_DELTA_MS)
    vi.advanceTimersByTime(12000);
    expect(ctrl.positionMs).toBeGreaterThanOrEqual(0);
    // Track change resets scrub state
    ctrl.updateOptions({
      serverPositionMs: 500,
      isPlaying: true,
      durationMs: 90000,
      trackId: "t2",
      playbackSpeed: 1.0,
      onSeekCommit,
    });
    unsub();
    ctrl.destroy();
  });

  it("useTriggerNavigation: FocusNavController, vgp events, keydown, and cleanup", () => {
    let downCb: ((btn: number) => void) | undefined;
    let upCb: ((btn: number) => void) | undefined;
    const unregDown = vi.fn();
    const unregUp = vi.fn();
    (window as { FocusNavController?: unknown }).FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: (cb: (btn: number) => void) => { downCb = cb; return unregDown; },
          RegisterForGamepadButtonUp: (cb: (btn: number) => void) => { upCb = cb; return { Unregister: unregUp }; },
        },
      ],
    };

    const onTrigger = vi.fn();
    const onAction = vi.fn();
    const { unmount } = renderHook(() =>
      useTriggerNavigation({ enabled: true, suppressed: false, onTrigger, onAction }),
    );

    downCb?.(3);
    downCb?.(4);
    downCb?.(5);
    downCb?.(6);
    downCb?.(7);
    upCb?.(7);
    downCb?.(8);
    upCb?.(8);
    expect(onAction).toHaveBeenCalledWith("X", undefined);
    expect(onAction).toHaveBeenCalledWith("Y", undefined);
    expect(onTrigger).toHaveBeenCalledWith("L2");
    expect(onTrigger).toHaveBeenCalledWith("R2");

    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: "L1", controllerIndex: 1 } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { button: "L2", controllerIndex: 1 } }));
    window.dispatchEvent(new CustomEvent("vgp_onbuttonup", { detail: { button: "L2", controllerIndex: 1 } }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "y" }));

    unmount();
    expect(unregDown).toHaveBeenCalled();
    expect(unregUp).toHaveBeenCalled();
  });

  it("useGrabMoveOrder: assignStableRowKeys and grab/move/commit/cancel", async () => {
    const raw: TrackItem[] = [
      { id: "1", uid: "dup", uri: "spotify:track:1", name: "A" },
      { id: "2", uid: "dup", uri: "spotify:track:2", name: "B" },
      { id: "3", uri: "spotify:track:3", name: "C" },
    ];
    const keyed = assignStableRowKeys(raw, "q");
    expect(new Set(keyed.map((k) => k._rowKey)).size).toBe(3);

    const setItems = vi.fn();
    const onCommit = vi.fn().mockResolvedValue(true);
    const onCancelToast = vi.fn();
    const { result, rerender } = renderHook(
      ({ items }) => useGrabMoveOrder({ items, setItems, onCommit, onCancelToast }),
      { initialProps: { items: keyed } },
    );

    act(() => { result.current.enterGrabMode(keyed[0]._rowKey!); });
    expect(result.current.grabbedKey).toBe(keyed[0]._rowKey);

    act(() => {
      result.current.handleGamepadDirection({ detail: { button: 10 }, preventDefault: vi.fn(), stopPropagation: vi.fn() });
    });
    expect(setItems).toHaveBeenCalled();

    await act(async () => { await result.current.commitGrab(); });
    expect(result.current.grabbedKey).toBeNull();

    // Cancel path
    act(() => { result.current.enterGrabMode(keyed[1]._rowKey!); });
    act(() => { expect(result.current.cancelGrab()).toBe(true); });
    expect(onCancelToast).toHaveBeenCalled();

    // Item removed while grabbing clears grabbedKey
    act(() => { result.current.enterGrabMode(keyed[0]._rowKey!); });
    rerender({ items: keyed.slice(1) });
    expect(result.current.grabbedKey).toBeNull();
  });

  it("chime: playNotificationChime handles volume guards, suspended context, and onended", () => {
    const osc = {
      type: "",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null as (() => void) | null,
    };
    const gain = {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    const resume = vi.fn().mockResolvedValue(undefined);
    class MockAudioContext {
      state = "suspended";
      currentTime = 0;
      destination = {};
      resume = resume;
      createOscillator() { return osc; }
      createGain() { return gain; }
    }
    (globalThis as { AudioContext?: unknown }).AudioContext = MockAudioContext;

    playNotificationChime(0);
    playNotificationChime(Number.NaN);
    expect(resume).not.toHaveBeenCalled();

    playNotificationChime(60);
    expect(resume).toHaveBeenCalled();
    osc.onended?.();
    expect(osc.disconnect).toHaveBeenCalled();
    expect(gain.disconnect).toHaveBeenCalled();
  });
});
