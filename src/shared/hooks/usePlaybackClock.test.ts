import { act, renderHook } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

import {
  getScrubStepMs,
  MAX_CLOCK_DELTA_MS,
  PlaybackClockController,
  useClockPosition,
  usePlaybackClock,
  usePlaybackClockController,
} from "./usePlaybackClock";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getScrubStepMs (D-03)", () => {
    it("returns 5000ms for tracks under 5 minutes (< 300,000ms)", () => {
      expect(getScrubStepMs(0)).toBe(5000);
      expect(getScrubStepMs(180000)).toBe(5000); // 3 minutes
      expect(getScrubStepMs(299999)).toBe(5000);
    });

    it("returns 10000ms for tracks between 5 and 30 minutes", () => {
      expect(getScrubStepMs(300000)).toBe(10000); // 5 minutes
      expect(getScrubStepMs(600000)).toBe(10000); // 10 minutes
      expect(getScrubStepMs(1800000)).toBe(10000); // 30 minutes
    });

    it("returns 30000ms for tracks over 30 minutes", () => {
      expect(getScrubStepMs(1800001)).toBe(30000);
      expect(getScrubStepMs(2400000)).toBe(30000); // 40 minutes
      expect(getScrubStepMs(3600000)).toBe(30000); // 60 minutes
    });
  });

  describe("Monotonic Ticking & Interpolation", () => {
    it("advances position monotonically when isPlaying is true", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
      });

      expect(clock.positionMs).toBe(10000);
      vi.advanceTimersByTime(1000);
      expect(clock.positionMs).toBe(11000);
      vi.advanceTimersByTime(2500);
      expect(clock.positionMs).toBe(13500);
      clock.destroy();
    });

    it("freezes position when isPlaying is false", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: false,
        durationMs: 60000,
      });

      expect(clock.positionMs).toBe(10000);
      vi.advanceTimersByTime(1000);
      expect(clock.positionMs).toBe(10000);
      vi.advanceTimersByTime(5000);
      expect(clock.positionMs).toBe(10000);
      clock.destroy();
    });

    it("clamps position to durationMs when reaching the end", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 59000,
        isPlaying: true,
        durationMs: 60000,
      });

      vi.advanceTimersByTime(2000);
      expect(clock.positionMs).toBe(60000);
      clock.destroy();
    });
  });

  describe("Drift Tolerance Gating (D-01)", () => {
    it("ignores server updates with drift <= 1200ms to eliminate rubberbanding", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        driftThresholdMs: 1200,
      });

      // Advance by 1500ms -> local interpolated is 11500ms
      vi.advanceTimersByTime(1500);
      expect(clock.positionMs).toBe(11500);

      // Incoming server status poll arrives with 11100ms (drift is 400ms <= 1200ms)
      clock.updateOptions({
        serverPositionMs: 11100,
        isPlaying: true,
        durationMs: 60000,
      });

      // Must remain on smooth local monotonic clock without snapping backwards!
      expect(clock.positionMs).toBe(11500);
      clock.destroy();
    });

    it("re-anchors base position when drift exceeds 1200ms", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        driftThresholdMs: 1200,
      });

      vi.advanceTimersByTime(1500); // local pos is 11500ms

      // Major server drift (e.g. track jumped forward externally by 5s)
      clock.updateOptions({
        serverPositionMs: 16500,
        isPlaying: true,
        durationMs: 60000,
      });

      expect(clock.positionMs).toBe(16500);
      clock.destroy();
    });

    it("re-anchors when trackId changes regardless of drift", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        trackId: "track_1",
      });

      vi.advanceTimersByTime(1000); // local pos 11000ms

      clock.updateOptions({
        serverPositionMs: 500, // new track start
        isPlaying: true,
        durationMs: 180000,
        trackId: "track_2",
      });

      expect(clock.positionMs).toBe(500);
      clock.destroy();
    });

    it("re-anchors when isPlaying state toggles", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
      });

      vi.advanceTimersByTime(2000); // 12000ms

      clock.updateOptions({
        serverPositionMs: 12000,
        isPlaying: false, // paused
        durationMs: 60000,
      });

      expect(clock.positionMs).toBe(12000);
      vi.advanceTimersByTime(2000);
      expect(clock.positionMs).toBe(12000);
      clock.destroy();
    });
  });

  describe("Optimistic Scrubbing & 220ms Debounce (D-04)", () => {
    it("updates position immediately and debounces onSeekCommit by 220ms", () => {
      const onSeekCommit = vi.fn();
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        onSeekCommit,
      });

      // Rapid scrubbing
      clock.scrubTo(15000);
      expect(clock.positionMs).toBe(15000);
      expect(clock.isCurrentlyScrubbing).toBe(true);

      clock.scrubTo(20000);
      expect(clock.positionMs).toBe(20000);

      clock.scrubTo(25000);
      expect(clock.positionMs).toBe(25000);

      // RPC not called yet
      expect(onSeekCommit).not.toHaveBeenCalled();

      // Advance by 219ms: still debouncing
      vi.advanceTimersByTime(219);
      expect(onSeekCommit).not.toHaveBeenCalled();
      expect(clock.isCurrentlyScrubbing).toBe(true);

      // Advance 1ms (total 220ms): onSeekCommit fires once with 25000ms
      vi.advanceTimersByTime(1);
      expect(onSeekCommit).toHaveBeenCalledTimes(1);
      expect(onSeekCommit).toHaveBeenCalledWith(25000);
      expect(clock.isCurrentlyScrubbing).toBe(false);
      expect(clock.positionMs).toBe(25000);
      clock.destroy();
    });

    it("refreshes lastSeekTime on every scrubDelta tap so stale polls do not overwrite mid-burst", () => {
      const onSeekCommit = vi.fn();
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        suppressServerWindowMs: 1800,
        onSeekCommit,
      });

      // First tap at t=0
      clock.scrubDelta(5000); // 15000
      // Stale poll at t=150ms
      vi.advanceTimersByTime(150);
      clock.updateOptions({
        serverPositionMs: 10150,
        isPlaying: true,
        durationMs: 60000,
        suppressServerWindowMs: 1800,
        onSeekCommit,
      });
      expect(clock.positionMs).toBe(15000);

      // Second tap at t=150ms resets both 220ms debounce and 1800ms suppression window
      clock.scrubDelta(5000); // 20000
      vi.advanceTimersByTime(219);
      expect(onSeekCommit).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(onSeekCommit).toHaveBeenCalledTimes(1);
      expect(onSeekCommit).toHaveBeenCalledWith(20000);

      // Stale poll at 1700ms after the second tap is still suppressed (< 1800ms)
      vi.advanceTimersByTime(1480);
      clock.updateOptions({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        suppressServerWindowMs: 1800,
        onSeekCommit,
      });
      expect(clock.positionMs).toBeGreaterThanOrEqual(20000);
      clock.destroy();
    });

    it("supports relative scrubDelta calls", () => {
      const onSeekCommit = vi.fn();
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        onSeekCommit,
      });

      clock.scrubDelta(5000); // 10000 + 5000 = 15000
      expect(clock.positionMs).toBe(15000);

      clock.scrubDelta(-2000); // 15000 - 2000 = 13000
      expect(clock.positionMs).toBe(13000);

      vi.advanceTimersByTime(220);
      expect(onSeekCommit).toHaveBeenCalledTimes(1);
      expect(onSeekCommit).toHaveBeenCalledWith(13000);
      clock.destroy();
    });

    it("seekImmediate bypasses debounce and commits synchronously", () => {
      const onSeekCommit = vi.fn();
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        onSeekCommit,
      });

      clock.seekImmediate(42000);
      expect(onSeekCommit).toHaveBeenCalledTimes(1);
      expect(onSeekCommit).toHaveBeenCalledWith(42000);
      expect(clock.positionMs).toBe(42000);
      clock.destroy();
    });
  });

  describe("Post-Seek Suppression Window (D-05)", () => {
    it("drops incoming server position updates within 1500ms of seek commit", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        suppressServerWindowMs: 1500,
      });

      clock.seekImmediate(35000);
      expect(clock.positionMs).toBe(35000);

      // Stale server poll arrives 500ms later with old position 10500ms
      vi.advanceTimersByTime(500);
      clock.updateOptions({
        serverPositionMs: 10500,
        isPlaying: true,
        durationMs: 60000,
      });

      // Must NOT revert to stale 10500ms!
      expect(clock.positionMs).toBe(35500); // 35000 + 500ms local tick

      // Advance past the 1500ms suppression window
      vi.advanceTimersByTime(1100); // Total 1600ms since seek

      // New server poll arrives synced at 36600ms
      clock.updateOptions({
        serverPositionMs: 36600,
        isPlaying: true,
        durationMs: 60000,
      });

      // Now server updates are accepted (or drift-gated)
      expect(clock.positionMs).toBe(36600);
      clock.destroy();
    });
  });

  describe("usePlaybackClock Hook Interface", () => {
    it("exports usePlaybackClock hook function", () => {
      expect(typeof usePlaybackClock).toBe("function");
    });
  });

  describe("Playback Speed Scaling (D-07, T-24-03)", () => {
    it("advances clock.positionMs by 2000ms when 1000ms elapses at playbackSpeed 2.0", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        playbackSpeed: 2.0,
      });

      vi.advanceTimersByTime(1000);
      expect(clock.positionMs).toBe(12000);
      clock.destroy();
    });

    it("advances clock.positionMs by 1000ms when 2000ms elapses at playbackSpeed 0.5", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        playbackSpeed: 0.5,
      });

      vi.advanceTimersByTime(2000);
      expect(clock.positionMs).toBe(11000);
      clock.destroy();
    });

    it("re-anchors basePosition and syncTime on mid-playback speed change without jumping", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        playbackSpeed: 1.0,
      });

      vi.advanceTimersByTime(2000);
      expect(clock.positionMs).toBe(12000);

      clock.updateOptions({
        serverPositionMs: 11500,
        isPlaying: true,
        durationMs: 60000,
        playbackSpeed: 2.0,
      });
      expect(clock.positionMs).toBe(12000);

      vi.advanceTimersByTime(1000);
      expect(clock.positionMs).toBe(14000);
      clock.destroy();
    });

    it("falls back to 1.0x when playbackSpeed is non-positive or NaN", () => {
      const clock = new PlaybackClockController({
        serverPositionMs: 10000,
        isPlaying: true,
        durationMs: 60000,
        playbackSpeed: -1,
      });

      vi.advanceTimersByTime(1000);
      expect(clock.positionMs).toBe(11000);

      clock.updateOptions({
        serverPositionMs: 11000,
        isPlaying: true,
        durationMs: 60000,
        playbackSpeed: Number.NaN,
      });
      vi.advanceTimersByTime(1000);
    expect(clock.positionMs).toBe(12000);
    clock.destroy();
  });
});

describe("test_monotonic_clock_ntp_jump_resilience (BUG-05)", () => {
  it("ignores forward and backward Date.now() wall-clock jumps while advancing monotonically", () => {
    const perfSpy = vi.spyOn(performance, "now");
    const dateSpy = vi.spyOn(Date, "now");
    let monoMs = 50_000;
    let wallMs = 1_700_000_000_000;
    perfSpy.mockImplementation(() => monoMs);
    dateSpy.mockImplementation(() => wallMs);

    try {
      const clock = new PlaybackClockController({
        serverPositionMs: 10_000,
        isPlaying: true,
        durationMs: 180_000,
      });

      expect(clock.positionMs).toBe(10_000);

      // Simulate +1 hour NTP forward jump; monotonic clock advances only 1s
      wallMs += 3_600_000;
      monoMs += 1_000;
      expect(clock.positionMs).toBe(11_000);

      // Simulate -2 hour NTP backward jump; monotonic clock advances 2s more
      wallMs -= 7_200_000;
      monoMs += 2_000;
      expect(clock.positionMs).toBe(13_000);

      clock.destroy();
    } finally {
      perfSpy.mockRestore();
      dateSpy.mockRestore();
    }
  });
});

describe("PlaybackClockController edge cases", () => {
  it("resets scrub state on suspend/resume gap > MAX_CLOCK_DELTA_MS", () => {
    const clock = new PlaybackClockController({
      serverPositionMs: 10000,
      isPlaying: true,
      durationMs: 60000,
    });
    const listener = vi.fn();
    const unsub = clock.subscribe(listener);

    clock.scrubTo(25000);
    expect(clock.isCurrentlyScrubbing).toBe(true);
    const beforeGap = listener.mock.calls.length;

    const now = performance.now();
    const spy = vi.spyOn(performance, "now").mockReturnValue(now + MAX_CLOCK_DELTA_MS + 5000);
    try {
      expect(clock.getInterpolatedPosition()).toBe(10000);
      expect(clock.isCurrentlyScrubbing).toBe(false);
      expect(listener.mock.calls.length).toBeGreaterThan(beforeGap);
    } finally {
      spy.mockRestore();
    }
    unsub();
    clock.destroy();
  });

  it("handles playState and speed changes during post-seek suppression window", () => {
    const clock = new PlaybackClockController({
      serverPositionMs: 10000,
      isPlaying: true,
      durationMs: 60000,
      suppressServerWindowMs: 2000,
    });
    clock.seekImmediate(20000);
    vi.advanceTimersByTime(500);

    // Pause during suppression window -> still honors playState change
    clock.updateOptions({
      serverPositionMs: 5000,
      isPlaying: false,
      durationMs: 60000,
      suppressServerWindowMs: 2000,
    });
    expect(clock.positionMs).toBe(20500);

    // Speed change during suppression window
    clock.updateOptions({
      serverPositionMs: 5000,
      isPlaying: false,
      durationMs: 60000,
      playbackSpeed: 1.5,
      suppressServerWindowMs: 2000,
    });
    expect(clock.positionMs).toBe(20500);

    // While scrubbing, playState toggle updates ticker without overwriting scrubPosition
    clock.scrubTo(30000);
    clock.updateOptions({
      serverPositionMs: 5000,
      isPlaying: true,
      durationMs: 60000,
    });
    expect(clock.positionMs).toBe(30000);
    clock.destroy();
  });

  it("swallows rejected promise and thrown error from onSeekCommit", async () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const clock1 = new PlaybackClockController({
      serverPositionMs: 0,
      isPlaying: false,
      durationMs: 0,
      onSeekCommit: () => Promise.reject(new Error("rejected")),
    });
    clock1.seekImmediate(5000);
    await Promise.resolve();
    await Promise.resolve();
    expect(clock1.positionMs).toBe(5000);
    clock1.destroy();

    const clock2 = new PlaybackClockController({
      serverPositionMs: 0,
      isPlaying: false,
      durationMs: 60000,
      onSeekCommit: () => {
        throw new Error("sync throw");
      },
    });
    clock2.seekImmediate(8000);
    expect(clock2.positionMs).toBe(8000);
    clock2.destroy();
    debugSpy.mockRestore();
  });
});

describe("usePlaybackClockController & useClockPosition hooks", () => {
  it("subscribes leaf hook to controller ticks and falls back when null", () => {
    const { result: fallbackRes } = renderHook(() => useClockPosition(null, 1234));
    expect(fallbackRes.current).toBe(1234);

    const { result, rerender, unmount } = renderHook(
      (props: { pos: number; playing: boolean; trackId: string }) => {
        const ctrl = usePlaybackClockController({
          serverPositionMs: props.pos,
          isPlaying: props.playing,
          durationMs: 60000,
          trackId: props.trackId,
          tickIntervalMs: 250,
        });
        const pos = useClockPosition(ctrl);
        return { ctrl, pos };
      },
      { initialProps: { pos: 5000, playing: true, trackId: "t1" } },
    );

    expect(result.current.pos).toBe(5000);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.pos).toBeGreaterThanOrEqual(5750);

    rerender({ pos: 1000, playing: false, trackId: "t2" });
    expect(result.current.pos).toBe(1000);
    unmount();
  });
});

describe("usePlaybackClock hook", () => {
  it("ticks, scrubs, seeks immediately, handles track change, speed change, and errors", async () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    const onSeekCommit: (ms: number) => Promise<void> | void = vi.fn(() => Promise.resolve());
    const { result, rerender, unmount } = renderHook(
      (props: {
        serverPositionMs: number;
        isPlaying: boolean;
        durationMs: number;
        trackId: string;
        playbackSpeed?: number;
        onSeekCommit?: (ms: number) => Promise<void> | void;
      }) => usePlaybackClock(props),
      {
        initialProps: {
          serverPositionMs: 10000,
          isPlaying: true,
          durationMs: 60000,
          trackId: "t1",
          playbackSpeed: 1.0,
          onSeekCommit,
        },
      },
    );

    expect(result.current.positionMs).toBe(10000);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.positionMs).toBe(11000);

    // Scrub relative & commit via debounce
    act(() => {
      result.current.scrubDelta(5000);
    });
    expect(result.current.isScrubbing).toBe(true);
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(onSeekCommit).toHaveBeenCalledWith(16000);
    expect(result.current.isScrubbing).toBe(false);

    // Scrub during speed change & immediate seek
    act(() => {
      result.current.scrubTo(25000);
    });
    rerender({
      serverPositionMs: 12000,
      isPlaying: true,
      durationMs: 60000,
      trackId: "t1",
      playbackSpeed: 2.0,
      onSeekCommit,
    });
    act(() => {
      result.current.seekImmediate(30000);
    });
    expect(onSeekCommit).toHaveBeenLastCalledWith(30000);

    // Speed change while not scrubbing
    rerender({
      serverPositionMs: 30000,
      isPlaying: true,
      durationMs: 60000,
      trackId: "t1",
      playbackSpeed: 1.5,
      onSeekCommit,
    });

    // Track change resets scrub state
    act(() => {
      result.current.scrubTo(40000);
    });
    rerender({
      serverPositionMs: 500,
      isPlaying: false,
      durationMs: 90000,
      trackId: "t2",
      playbackSpeed: 1.0,
      onSeekCommit: () => {
        throw new Error("sync boom");
      },
    });
    expect(result.current.isScrubbing).toBe(false);
    expect(result.current.positionMs).toBe(500);

    act(() => {
      result.current.seekImmediate(2000);
    });
    expect(result.current.positionMs).toBe(2000);

    // Rejected promise path
    rerender({
      serverPositionMs: 2000,
      isPlaying: false,
      durationMs: 90000,
      trackId: "t2",
      playbackSpeed: 1.0,
      onSeekCommit: () => Promise.reject(new Error("async boom")),
    });
    act(() => {
      result.current.seekImmediate(4000);
    });
    await Promise.resolve();
    await Promise.resolve();

    unmount();
    debugSpy.mockRestore();
  });

  it("updates local position cleanly when seekImmediate is called without onSeekCommit", () => {
    const { result, unmount } = renderHook(() =>
      usePlaybackClock({
        serverPositionMs: 1000,
        isPlaying: false,
        durationMs: 60000,
        trackId: "t-no-cb",
      }),
    );

    act(() => {
      result.current.seekImmediate(15000);
    });
    expect(result.current.positionMs).toBe(15000);
    unmount();
  });
});
