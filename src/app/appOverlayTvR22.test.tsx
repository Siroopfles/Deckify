import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { StatusResponse, SyncedLine, TrackItem, TrackMeta } from "../contracts/types";

const mockState = vi.hoisted(() => ({
  listeners: new Map<string, Set<(...args: unknown[]) => void>>(),
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  definePlugin: (fn: unknown) => fn,
  routerHook: {
    addRoute: vi.fn(),
    removeRoute: vi.fn(),
    addGlobalComponent: vi.fn(),
    removeGlobalComponent: vi.fn(),
  },
  addEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    const set = mockState.listeners.get(event) ?? new Set();
    set.add(fn);
    mockState.listeners.set(event, set);
    return fn;
  }),
  removeEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    mockState.listeners.get(event)?.delete(fn);
  }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockRpc = vi.hoisted(() => ({
  setOverlayMuted: vi.fn(),
  enterPocketMode: vi.fn(),
  exitPocketMode: vi.fn(),
  getFeatureStatuses: vi.fn(),
  getTrackCanvasUrl: vi.fn(),
}));

vi.mock("../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_t, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) =>
            (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

const mockRuntime = vi.hoisted(() => ({
  runtimeState: {
    cachedContextUri: null as string | null,
    qamOpen: false,
    bigOpen: false,
    cachedAnimationsSuspended: false,
    cachedArtworkUrl: null as string | null,
  },
  modalOpenListeners: new Set<(open: boolean) => void>(),
  backendGetStatus: vi.fn(),
  backendGetLyrics: vi.fn(),
  backendGetTrackLyricsOffset: vi.fn(),
  syncNotificationSettings: vi.fn(),
  syncRuntimeStatus: vi.fn(),
  unregisterHandle: vi.fn(),
}));

vi.mock("../core/pluginRuntime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/pluginRuntime")>()),
  ...mockRuntime,
}));

import { PocketModeOverlay } from "./overlay/PocketModeOverlay";
import { DeckifyOverlay } from "./overlay/DeckifyOverlay";
import { DeckifyOverlayWrapper } from "./overlay/DeckifyOverlayWrapper";
import { TvSplitView } from "./tv/TvSplitView";
import { SpectrumVisualizer } from "./tv/tvShared";

function deferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function emitEvent(name: string, payload: unknown) {
  for (const fn of mockState.listeners.get(name) ?? []) {
    fn(payload);
  }
}

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    seq: 1,
    boot_id: "boot-1",
    authenticated: true,
    needs_reauth: false,
    running: true,
    is_playing: true,
    position_ms: 1000,
    duration_ms: 180000,
    volume: 50,
    settings: {
      audio_backend: "librespot",
      overlay_enabled: true,
      overlay_lyrics_enabled: true,
      tv_layout_override: "auto",
    },
    ...overrides,
  } as StatusResponse;
}

const EMPTY_QUEUE: TrackItem[] = [];
const STABLE_FEATURES: NonNullable<StatusResponse["settings"]>[] = [];

function resetMocks() {
  vi.clearAllMocks();
  mockState.listeners.clear();
  mockRuntime.runtimeState.qamOpen = false;
  mockRuntime.runtimeState.bigOpen = false;
  mockRuntime.modalOpenListeners.clear();
  mockRpc.setOverlayMuted.mockResolvedValue({ ok: true });
  mockRpc.enterPocketMode.mockResolvedValue({ ok: true });
  mockRpc.exitPocketMode.mockResolvedValue({ ok: true });
  mockRpc.getFeatureStatuses.mockResolvedValue({ ok: true, features: STABLE_FEATURES });
  mockRpc.getTrackCanvasUrl.mockResolvedValue({ ok: true, canvas_url: null });
  mockRuntime.backendGetStatus.mockResolvedValue(makeStatus());
  mockRuntime.backendGetLyrics.mockResolvedValue({ ok: true, synced_lyrics: "" });
  mockRuntime.backendGetTrackLyricsOffset.mockResolvedValue({ ok: true, offset_ms: 0 });
}

describe("appOverlayTvR22 - PocketModeOverlay", () => {
  beforeEach(() => {
    resetMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("safely skips releasePointerCapture when missing and handles stale interval tick", () => {
    const onUnlock = vi.fn();
    let capturedCb: (() => void) | null = null;
    const origSetInterval = globalThis.setInterval;
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval").mockImplementation(((
      fn: TimerHandler,
      ms?: number,
    ) => {
      if (typeof fn === "function") {
        capturedCb = fn as () => void;
      }
      return origSetInterval(() => {}, ms);
    }) as unknown as typeof setInterval);

    render(<PocketModeOverlay active={true} onUnlock={onUnlock} holdDurationMs={500} />);
    const overlay = screen.getByTestId("pocket-mode-overlay");

    // Start hold with pointer down (no releasePointerCapture on jsdom element)
    fireEvent.pointerDown(overlay, { pointerId: 1 });
    expect(setIntervalSpy).toHaveBeenCalled();
    expect(capturedCb).not.toBeNull();

    // Stop hold -> clears holdStartRef.current to null and hits releaseCaptureSafely guard
    fireEvent.pointerUp(overlay, { pointerId: 1 });

    // Invoke captured interval callback after stopHold so holdStartRef.current === null returns early
    act(() => {
      capturedCb?.();
    });

    expect(onUnlock).not.toHaveBeenCalled();
  });

  it("handles keyup events with an empty key string", () => {
    const onUnlock = vi.fn();
    render(<PocketModeOverlay active={true} onUnlock={onUnlock} />);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "" }));
    });

    expect(onUnlock).not.toHaveBeenCalled();
  });

  it("tolerates missing pointerId on pointerUp and pointerCancel", () => {
    const onUnlock = vi.fn();
    render(<PocketModeOverlay active={true} onUnlock={onUnlock} />);
    const overlay = screen.getByTestId("pocket-mode-overlay");

    fireEvent.pointerDown(overlay, {});
    fireEvent.pointerCancel(overlay, {});
    expect(onUnlock).not.toHaveBeenCalled();
  });
});

describe("appOverlayTvR22 - DeckifyOverlayWrapper", () => {
  beforeEach(() => {
    resetMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("ignores stale backendGetTrackLyricsOffset responses after track changes", async () => {
    const firstOffset = deferred<{ ok: boolean; offset_ms: number }>();
    const secondOffset = deferred<{ ok: boolean; offset_ms: number }>();

    mockRuntime.backendGetTrackLyricsOffset.mockImplementation((trackId: string) => {
      if (trackId === "track-a") return firstOffset.promise;
      if (trackId === "track-b") return secondOffset.promise;
      return Promise.resolve({ ok: true, offset_ms: 0 });
    });

    mockRuntime.backendGetStatus.mockResolvedValue(
      makeStatus({
        track: {
          track_id: "track-a",
          name: "Song A",
          artist: "Artist A",
          duration_ms: 180000,
        } as TrackMeta,
      }),
    );

    render(<DeckifyOverlayWrapper />);

    await waitFor(() => {
      expect(mockRuntime.backendGetTrackLyricsOffset).toHaveBeenCalledWith("track-a");
    });

    act(() => {
      emitEvent("track_metadata", {
        track_id: "track-b",
        name: "Song B",
        artist: "Artist B",
        duration_ms: 200000,
      } satisfies Partial<TrackMeta>);
    });

    await waitFor(() => {
      expect(mockRuntime.backendGetTrackLyricsOffset).toHaveBeenCalledWith("track-b");
    });

    // Resolve stale track-a response after track-b is active -> hits line 413 early return
    await act(async () => {
      firstOffset.resolve({ ok: true, offset_ms: 750 });
      secondOffset.resolve({ ok: true, offset_ms: -250 });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockRuntime.backendGetTrackLyricsOffset).toHaveBeenCalledTimes(2);
  });
});

describe("appOverlayTvR22 - DeckifyOverlay", () => {
  beforeEach(() => {
    resetMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders canvas video and updates lyric timer across position changes", () => {
    vi.useFakeTimers();
    const syncedLyrics: SyncedLine[] = [
      { time_ms: 0, text: "Line one" },
      { time_ms: 5000, text: "Line two" },
    ];
    const track = { track_id: "t1", name: "Track One", artist: "Artist" };

    const { rerender } = render(
      <DeckifyOverlay
        track={track}
        isPlaying={true}
        visible={true}
        lyricsEnabled={true}
        syncedLyrics={syncedLyrics}
        lyricsLoaded={true}
        positionMs={0}
        durationMs={10000}
        showProgress={true}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video/test.cnvs.mp4"
      />,
    );

    expect(screen.getByTestId("overlay-canvas-video")).toBeTruthy();

    rerender(
      <DeckifyOverlay
        track={track}
        isPlaying={true}
        visible={true}
        lyricsEnabled={true}
        syncedLyrics={syncedLyrics}
        lyricsLoaded={true}
        positionMs={1000}
        durationMs={10000}
        showProgress={true}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video/test.cnvs.mp4"
      />,
    );

    expect(screen.getByTestId("overlay-lyric-row").textContent).toContain("Line one");
  });
});

describe("appOverlayTvR22 - TvSplitView", () => {
  beforeEach(() => {
    resetMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("matches fallback klyricRaw words and displays inline translation", () => {
    const syncedLyrics: SyncedLine[] = [
      {
        time_ms: 1000,
        text: "こんにちは",
        translation: "Hello there",
      } as SyncedLine,
      {
        time_ms: 12000,
        text: "No karaoke match",
      },
    ];
    const klyricRaw = "[1000,2000](0,500)こんに(500,500)ちは";
    const status = makeStatus({
      track: {
        track_id: "tv-1",
        name: "TV Track",
        artist: "TV Artist",
        duration_ms: 180000,
      } as TrackMeta,
    });

    const { rerender } = render(
      <TvSplitView
        status={status}
        currentPositionMs={1200}
        queueTracks={EMPTY_QUEUE}
        syncedLyrics={syncedLyrics}
        klyricRaw={klyricRaw}
        karaokeEnabled={true}
        translationEnabled={true}
        currentLineIndex={0}
        romanizeEnabled={false}
        visualizerEnabled={false}
        visualizerStyle="left_bars"
        burnInGuardEnabled={false}
        onControl={vi.fn()}
        onToggleLike={vi.fn()}
        onSeek={vi.fn()}
        onPlayQueueItem={vi.fn()}
        onToggleRomanize={vi.fn()}
        onToggleVisualizer={vi.fn()}
        onCycleVisualizerStyle={vi.fn()}
        onOpenJamModal={vi.fn()}
        onExitTvMode={vi.fn()}
      />,
    );

    // Karaoke words matched from klyricRaw fallback (line 180)
    expect(screen.getAllByTestId("tv-klyric-word")).toHaveLength(2);
    // Inline translation returned directly (line 189)
    expect(screen.getByTestId("tv-tlyric-line").textContent).toBe("Hello there");

    // Second line has no matching klyric line within 1500ms -> covers matched?.words ?? []
    rerender(
      <TvSplitView
        status={status}
        currentPositionMs={12000}
        queueTracks={EMPTY_QUEUE}
        syncedLyrics={syncedLyrics}
        klyricRaw={klyricRaw}
        karaokeEnabled={true}
        translationEnabled={true}
        currentLineIndex={1}
        romanizeEnabled={false}
        visualizerEnabled={false}
        visualizerStyle="left_bars"
        burnInGuardEnabled={false}
        onControl={vi.fn()}
        onToggleLike={vi.fn()}
        onSeek={vi.fn()}
        onPlayQueueItem={vi.fn()}
        onToggleRomanize={vi.fn()}
        onToggleVisualizer={vi.fn()}
        onCycleVisualizerStyle={vi.fn()}
        onOpenJamModal={vi.fn()}
        onExitTvMode={vi.fn()}
      />,
    );

    expect(screen.queryAllByTestId("tv-klyric-word")).toHaveLength(0);
  });
});

describe("appOverlayTvR22 - tvShared", () => {
  beforeEach(() => {
    resetMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders spectrum bands and handles visibilitychange reset", () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1000);
    render(
      <SpectrumVisualizer
        enabled={true}
        isPlaying={true}
        styleMode="mirrored_bars"
        animationsSuspended={false}
      />,
    );

    act(() => {
      emitEvent("spectrum_bands", { bands: [0.5, 1.5, -0.2, Number.NaN] });
    });
    expect(screen.getAllByTestId("spectrum-bar")).toHaveLength(16);

    nowSpy.mockReturnValue(2000);
    const hiddenGetter = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    hiddenGetter.mockRestore();

    expect(screen.getByTestId("tv-spectrum-container")).toBeTruthy();
  });
});
