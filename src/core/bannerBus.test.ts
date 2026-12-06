import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BANNER_DEDUP_WINDOW_MS,
  emitBanner,
  notifyToast,
  resetBannerBusForTests,
  subscribeBanner,
  type BannerPayload,
} from "./bannerBus";

describe("bannerBus deduplication and priority preemption", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T12:00:00Z"));
    resetBannerBusForTests();
  });

  afterEach(() => {
    resetBannerBusForTests();
    vi.useRealTimers();
  });

  it("deduplicates repeated keys within 4000ms and allows them again after cooldown", () => {
    const received: BannerPayload[] = [];
    const unsub = subscribeBanner((b) => received.push(b));

    const first = emitBanner({ key: "like:track-1", text: "Liked Track" });
    const duplicate = emitBanner({ key: "like:track-1", text: "Liked Track" });

    expect(first).not.toBeNull();
    expect(duplicate).toBeNull();
    expect(received).toHaveLength(1);

    vi.advanceTimersByTime(BANNER_DEDUP_WINDOW_MS - 1);
    expect(emitBanner({ key: "like:track-1", text: "Liked Track" })).toBeNull();

    vi.advanceTimersByTime(1);
    const afterWindow = emitBanner({ key: "like:track-1", text: "Liked Track" });
    expect(afterWindow).not.toBeNull();
    expect(received).toHaveLength(2);

    unsub();
  });

  it("allows replace: true or higher priority to bypass the 4000ms key cooldown", () => {
    const received: BannerPayload[] = [];
    subscribeBanner((b) => received.push(b));

    emitBanner({ key: "status", text: "Track A", priority: "low" });
    expect(emitBanner({ key: "status", text: "Track A", priority: "low" })).toBeNull();

    const replaced = emitBanner({
      key: "status",
      text: "Track A (replaced)",
      priority: "low",
      replace: true,
    });
    expect(replaced).not.toBeNull();

    const escalated = emitBanner({
      key: "status",
      text: "Playback error",
      tone: "error",
      priority: "critical",
    });
    expect(escalated).not.toBeNull();
    expect(received).toHaveLength(3);
  });

  it("prevents low-priority banners from preempting an active critical error banner within 4000ms", () => {
    const received: BannerPayload[] = [];
    subscribeBanner((b) => received.push(b));

    const errorBanner = emitBanner({
      key: "rpc-err",
      text: "Spotify rate limited",
      tone: "error",
    });
    expect(errorBanner?.priority).toBe("critical");

    // Track change (low priority) must not overwrite active critical error banner
    const trackBanner = emitBanner({
      key: "track-change",
      text: "New Song",
      priority: "low",
    });
    expect(trackBanner).toBeNull();
    expect(received).toHaveLength(1);

    // After 4000ms window expires, low-priority banner is allowed again
    vi.advanceTimersByTime(BANNER_DEDUP_WINDOW_MS);
    const laterTrack = emitBanner({
      key: "track-change",
      text: "New Song",
      priority: "low",
    });
    expect(laterTrack).not.toBeNull();
    expect(received).toHaveLength(2);
  });

  it("deduplicates notifyToast calls by key within 4000ms unless priority escalates", () => {
    const toastFn = vi.fn();

    expect(notifyToast("sink-switch", toastFn)).toBe(true);
    expect(notifyToast("sink-switch", toastFn)).toBe(false);
    expect(toastFn).toHaveBeenCalledTimes(1);

    // Higher priority can preempt cooldown
    expect(notifyToast("sink-switch", toastFn, "critical")).toBe(true);
    expect(toastFn).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(BANNER_DEDUP_WINDOW_MS);
    expect(notifyToast("sink-switch", toastFn)).toBe(true);
    expect(toastFn).toHaveBeenCalledTimes(3);
  });
});
