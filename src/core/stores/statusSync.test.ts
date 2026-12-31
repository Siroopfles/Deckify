import { createElement, Fragment } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

const mockGetStatus = vi.fn();
const eventListeners = new Map<string, Set<(payload: unknown) => void>>();

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn((ev: string, cb: (payload: unknown) => void) => {
    if (!eventListeners.has(ev)) eventListeners.set(ev, new Set());
    eventListeners.get(ev)!.add(cb);
    return cb;
  }),
  removeEventListener: vi.fn((ev: string, token: unknown) => {
    eventListeners.get(ev)?.delete(token as (payload: unknown) => void);
  }),
}));

vi.mock("../rpcClient", () => ({
  rpcClient: {
    getStatus: (...args: unknown[]) => mockGetStatus(...args),
  },
}));

import {
  POLL_IDLE_MS,
  POLL_PLAYING_MS,
  acquireStatusSync,
  playbackStore,
  resetPlaybackStoreForTest,
  resetSettingsStoreForTest,
  resetStatusSyncForTest,
  settingsStore,
  shouldAcceptStatusSeq,
  usePlaybackStore,
  useSettingsStore,
  useStatusSync,
} from "./index";

function emitEvent(ev: string, payload: unknown): void {
  const set = eventListeners.get(ev);
  if (!set) return;
  for (const cb of Array.from(set)) cb(payload);
}

function makeStatus(overrides: Record<string, unknown> = {}) {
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

function Consumer({ id }: { id: string }) {
  useStatusSync();
  const isPlaying = usePlaybackStore((s) => s.isPlaying);
  const trackName = usePlaybackStore((s) => s.currentTrack?.name ?? "none");
  const overlayEnabled = useSettingsStore((s) => Boolean(s.settings?.overlay_enabled));
  return createElement(
    "div",
    { "data-testid": `consumer-${id}` },
    `${isPlaying ? "playing" : "idle"}|${trackName}|${overlayEnabled ? "ov:on" : "ov:off"}`,
  );
}

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
}

describe("statusSync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    eventListeners.clear();
    mockGetStatus.mockReset();
    mockGetStatus.mockResolvedValue(makeStatus());
    resetStatusSyncForTest();
    resetPlaybackStoreForTest();
    resetSettingsStoreForTest();
    setDocumentHidden(false);
  });

  afterEach(() => {
    resetStatusSyncForTest();
    resetPlaybackStoreForTest();
    resetSettingsStoreForTest();
    setDocumentHidden(false);
    vi.useRealTimers();
  });

  it("shares one ref-counted poll loop and event bridge across multiple React consumers", async () => {
    render(
      createElement(
        Fragment,
        null,
        createElement(Consumer, { id: "a" }),
        createElement(Consumer, { id: "b" }),
        createElement(Consumer, { id: "c" }),
      ),
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetStatus).toHaveBeenCalledTimes(1);
    expect(eventListeners.get("playback_status_changed")?.size).toBe(1);
    expect(eventListeners.get("librespot_event")?.size).toBe(1);
    expect(eventListeners.get("settings_changed")?.size).toBe(1);
    expect(eventListeners.get("track_metadata")?.size).toBe(1);

    await act(async () => {
      emitEvent("playback_status_changed", makeStatus({
        seq: 2,
        is_playing: true,
        state: "playing",
        play_state: "playing",
        track: { name: "Starboy", artist: "The Weeknd", album: "Starboy", duration_ms: 230000 },
        settings: { overlay_enabled: true },
      }));
    });

    expect(screen.getByTestId("consumer-a").textContent).toBe("playing|Starboy|ov:on");
    expect(screen.getByTestId("consumer-b").textContent).toBe("playing|Starboy|ov:on");
    expect(screen.getByTestId("consumer-c").textContent).toBe("playing|Starboy|ov:on");
  });

  it("switches adaptive polling cadence between 2s (playing) and 5s (idle)", async () => {
    mockGetStatus.mockResolvedValueOnce(makeStatus({ seq: 1, is_playing: false }));
    render(createElement(Consumer, { id: "a" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockGetStatus).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(POLL_IDLE_MS - 100);
    });
    expect(mockGetStatus).toHaveBeenCalledTimes(1);

    mockGetStatus.mockResolvedValueOnce(makeStatus({ seq: 2, is_playing: true, state: "playing" }));
    await act(async () => {
      vi.advanceTimersByTime(100);
      await Promise.resolve();
    });
    expect(mockGetStatus).toHaveBeenCalledTimes(2);

    mockGetStatus.mockResolvedValueOnce(makeStatus({ seq: 3, is_playing: true, state: "playing" }));
    await act(async () => {
      vi.advanceTimersByTime(POLL_PLAYING_MS);
      await Promise.resolve();
    });
    expect(mockGetStatus).toHaveBeenCalledTimes(3);
  });

  it("pauses polling when document.hidden is true and resumes immediately on visibilitychange", async () => {
    render(createElement(Consumer, { id: "a" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockGetStatus).toHaveBeenCalledTimes(1);

    setDocumentHidden(true);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      vi.advanceTimersByTime(POLL_IDLE_MS * 3);
    });
    expect(mockGetStatus).toHaveBeenCalledTimes(1);

    setDocumentHidden(false);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(mockGetStatus).toHaveBeenCalledTimes(2);
  });

  it("clears timer and removes all listeners when ref-count drops to 0", async () => {
    const view = render(createElement(Consumer, { id: "a" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(eventListeners.get("playback_status_changed")?.size).toBe(1);

    view.unmount();
    expect(eventListeners.get("playback_status_changed")?.size).toBe(0);
    expect(eventListeners.get("librespot_event")?.size).toBe(0);
    expect(eventListeners.get("settings_changed")?.size).toBe(0);

    await act(async () => {
      vi.advanceTimersByTime(POLL_IDLE_MS * 4);
    });
    expect(mockGetStatus).toHaveBeenCalledTimes(1);
  });

  it("ignores stale seq payloads unless boot_id changes", async () => {
    expect(shouldAcceptStatusSeq({ seq: 5, boot_id: "b1" }, 4, "b1")).toBe(false);
    expect(shouldAcceptStatusSeq({ seq: 5, boot_id: "b1" }, 1, "b2")).toBe(true);
    expect(shouldAcceptStatusSeq({ seq: 5, boot_id: "b1" }, 5, "b1")).toBe(true);

    render(createElement(Consumer, { id: "a" }));
    await act(async () => {
      await Promise.resolve();
      emitEvent("playback_status_changed", makeStatus({
        seq: 10,
        boot_id: "b1",
        is_playing: true,
        state: "playing",
        track: { name: "Fresh", artist: "Artist", album: "Album", duration_ms: 100000 },
      }));
    });
    expect(screen.getByTestId("consumer-a").textContent).toContain("Fresh");

    await act(async () => {
      emitEvent("playback_status_changed", makeStatus({
        seq: 9,
        boot_id: "b1",
        is_playing: false,
        state: "idle",
        track: { name: "Stale", artist: "Artist", album: "Album", duration_ms: 100000 },
      }));
    });
    expect(screen.getByTestId("consumer-a").textContent).toContain("Fresh");

    await act(async () => {
      emitEvent("playback_status_changed", makeStatus({
        seq: 1,
        boot_id: "b2",
        is_playing: false,
        state: "idle",
        track: { name: "Rebooted", artist: "Artist", album: "Album", duration_ms: 100000 },
      }));
    });
    expect(screen.getByTestId("consumer-a").textContent).toContain("Rebooted");
  });

  it("updates settings and discards in-flight responses after release", async () => {
    let resolveDeferred: ((val: unknown) => void) | null = null;
    mockGetStatus.mockImplementationOnce(
      () => new Promise((resolve) => { resolveDeferred = resolve; }),
    );
    const release = acquireStatusSync();
    await act(async () => {
      emitEvent("settings_changed", { overlay_enabled: true });
    });
    release();
    // Second release is idempotent
    release();
    await act(async () => {
      resolveDeferred?.(makeStatus({ seq: 99, is_playing: true, state: "playing" }));
      await Promise.resolve();
    });
    expect(playbackStore.getSnapshot().isPlaying).toBe(false);
    expect(settingsStore.getSnapshot().settings?.overlay_enabled).toBe(true);
  });
});
