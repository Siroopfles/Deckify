import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeckifyOverlayProps } from "./DeckifyOverlay";
import type { FeatureStatus, SyncedLine } from "../../contracts/types";

const mockRpc = vi.hoisted(() => ({
  setOverlayMuted: vi.fn().mockResolvedValue({ ok: true }),
  enterPocketMode: vi.fn().mockResolvedValue({ ok: true }),
  exitPocketMode: vi.fn().mockResolvedValue({ ok: true }),
}));

const mockBackend = vi.hoisted(() => ({
  backendGetStatus: vi.fn().mockResolvedValue(null),
  backendGetLyrics: vi.fn().mockResolvedValue({ ok: false }),
  backendGetTrackLyricsOffset: vi.fn().mockResolvedValue({ ok: false }),
  syncNotificationSettings: vi.fn(),
  syncRuntimeStatus: vi.fn(),
  unregisterHandle: vi.fn((h: { unregister?: () => void } | null) => h?.unregister?.()),
}));

const overlayControl = vi.hoisted(() => ({
  useMock: true,
  lastOverlayProps: null as Record<string, unknown> | null,
  lastBannerProps: null as Record<string, unknown> | null,
  lastPocketProps: null as Record<string, unknown> | null,
}));

const eventHandlers = new Map<string, Array<(...args: unknown[]) => void>>();
const mockOverlayUnregister = vi.fn();
const mockSetComposition = vi.fn();
let capturedOverlayCallback: ((pid: number, appId: number, active: boolean) => void) | null = null;

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    const list = eventHandlers.get(event) ?? [];
    list.push(cb);
    eventHandlers.set(event, list);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    const list = eventHandlers.get(event) ?? [];
    eventHandlers.set(
      event,
      list.filter((x) => x !== cb),
    );
  }),
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  toaster: { toast: vi.fn() },
}));

vi.mock("../../core/notifications", () => ({
  dispatchNotification: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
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

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return {
    ...actual,
    backendGetStatus: mockBackend.backendGetStatus,
    backendGetLyrics: mockBackend.backendGetLyrics,
    backendGetTrackLyricsOffset: mockBackend.backendGetTrackLyricsOffset,
    syncNotificationSettings: mockBackend.syncNotificationSettings,
    syncRuntimeStatus: mockBackend.syncRuntimeStatus,
    unregisterHandle: mockBackend.unregisterHandle,
  };
});

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({ featureStatuses: [] as FeatureStatus[] }),
}));

vi.mock("../../shared/hooks/useTrackCanvasUrl", () => ({
  useTrackCanvasUrl: (enabled: boolean, uri: string) => (enabled && uri ? `canvas://${uri}` : null),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({
    src,
    width,
    height,
  }: {
    src?: string | null;
    width?: number;
    height?: number;
  }) => (
    <div
      data-testid="mock-deckify-image"
      data-src={src ?? ""}
      data-width={String(width ?? "")}
      data-height={String(height ?? "")}
    />
  ),
}));

vi.mock("./DeckifyOverlay", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./DeckifyOverlay")>();
  return {
    ...actual,
    DeckifyOverlay: (props: DeckifyOverlayProps) => {
      if (overlayControl.useMock) {
        overlayControl.lastOverlayProps = props as unknown as Record<string, unknown>;
        return <div data-testid="mock-deckify-overlay" />;
      }
      return actual.DeckifyOverlay(props);
    },
  };
});

vi.mock("./SilentBanner", () => ({
  SilentBanner: (props: Record<string, unknown>) => {
    overlayControl.lastBannerProps = props;
    return <div data-testid="mock-silent-banner" />;
  },
}));

vi.mock("./PocketModeOverlay", () => ({
  PocketModeOverlay: (props: Record<string, unknown>) => {
    overlayControl.lastPocketProps = props;
    return <div data-testid="mock-pocket-overlay" />;
  },
}));

import { dispatchNotification } from "../../core/notifications";
import { modalOpenListeners, runtimeState } from "../../core/pluginRuntime";
import { resetThemeBusForTest, syncThemeFromState } from "../../core/themeBus";
import {
  DeckifyOverlay,
  computeEffectiveLyricPosMs,
  normalizeOverlayCorner,
} from "./DeckifyOverlay";
import { DeckifyOverlayWrapper } from "./DeckifyOverlayWrapper";

function emitEvent(name: string, payload: unknown) {
  for (const cb of eventHandlers.get(name) ?? []) {
    cb(payload);
  }
}

async function flushPromises(times = 4) {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
}

describe("DeckifyOverlayWrapper R12 gap coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    eventHandlers.clear();
    capturedOverlayCallback = null;
    overlayControl.useMock = true;
    overlayControl.lastOverlayProps = null;
    overlayControl.lastBannerProps = null;
    overlayControl.lastPocketProps = null;
    runtimeState.bigOpen = false;
    runtimeState.qamOpen = false;
    modalOpenListeners.clear();
    setDocumentHidden(false);

    mockRpc.setOverlayMuted.mockResolvedValue({ ok: true });
    mockRpc.enterPocketMode.mockResolvedValue({ ok: true });
    mockRpc.exitPocketMode.mockResolvedValue({ ok: true });
    mockBackend.backendGetStatus.mockResolvedValue(null);
    mockBackend.backendGetLyrics.mockResolvedValue({ ok: false });
    mockBackend.backendGetTrackLyricsOffset.mockResolvedValue({ ok: false });

    (window as unknown as Record<string, unknown>).SteamClient = {
      Window: { SetComposition: mockSetComposition },
      Overlay: {
        RegisterForOverlayActivated: (cb: (pid: number, appId: number, active: boolean) => void) => {
          capturedOverlayCallback = cb;
          return { unregister: mockOverlayUnregister };
        },
      },
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    setDocumentHidden(false);
    delete (window as unknown as Record<string, unknown>).SteamClient;
  });

  it("catches SetComposition and RegisterForOverlayActivated errors gracefully", async () => {
    mockSetComposition.mockImplementationOnce(() => {
      throw new Error("composition unsupported");
    });
    (window as unknown as Record<string, unknown>).SteamClient = {
      Window: { SetComposition: mockSetComposition },
      Overlay: {
        RegisterForOverlayActivated: () => {
          throw new Error("overlay reg failed");
        },
      },
    };
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

    const { unmount } = render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    expect(debugSpy).toHaveBeenCalledWith(
      "Deckify: RegisterForOverlayActivated unavailable:",
      expect.any(Error),
    );
    expect(debugSpy).toHaveBeenCalledWith(
      "Deckify: SetComposition unavailable:",
      expect.any(Error),
    );
    unmount();
  });

  it("skips overlay activation registration when RegisterForOverlayActivated is not a function", async () => {
    (window as unknown as Record<string, unknown>).SteamClient = {
      Window: { SetComposition: mockSetComposition },
      Overlay: {},
    };

    const { unmount } = render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    expect(capturedOverlayCallback).toBeNull();
    expect(mockSetComposition).toHaveBeenCalledWith(0, [], 0);
    unmount();
  });

  it("handles Steam overlay mute debounce with bigOpen/qamOpen, rapid re-activation, rejections, and hidden HUD", async () => {
    mockRpc.setOverlayMuted.mockRejectedValue(new Error("mute rpc failed"));
    const { unmount } = render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    // Activate while bigOpen is true -> does NOT call setOverlayMuted(true)
    runtimeState.bigOpen = true;
    act(() => {
      capturedOverlayCallback?.(1, 2, true);
      vi.advanceTimersByTime(250);
    });
    expect(mockRpc.setOverlayMuted).not.toHaveBeenCalled();

    // Activate while qamOpen is true -> does NOT call setOverlayMuted(true)
    runtimeState.bigOpen = false;
    runtimeState.qamOpen = true;
    act(() => {
      capturedOverlayCallback?.(1, 2, true);
      vi.advanceTimersByTime(250);
    });
    expect(mockRpc.setOverlayMuted).not.toHaveBeenCalled();

    // Activate twice rapidly while neither modal is open -> clears first timer, fires once
    runtimeState.qamOpen = false;
    await act(async () => {
      capturedOverlayCallback?.(1, 2, true);
      vi.advanceTimersByTime(100);
      capturedOverlayCallback?.(1, 2, true);
      vi.advanceTimersByTime(250);
      await flushPromises();
    });
    expect(mockRpc.setOverlayMuted).toHaveBeenCalledTimes(1);
    expect(mockRpc.setOverlayMuted).toHaveBeenCalledWith(true);

    // While Steam overlay is active, HUD visibility toggle does not call SetComposition
    mockSetComposition.mockClear();
    act(() => {
      emitEvent("settings_changed", { overlay_enabled: true });
    });
    act(() => {
      (overlayControl.lastOverlayProps?.onVisibilityChange as (v: boolean) => void)(true);
    });
    expect(mockSetComposition).not.toHaveBeenCalled();

    // Deactivate while HUD is NOT visible -> does not restore composition(1)
    act(() => {
      (overlayControl.lastOverlayProps?.onVisibilityChange as (v: boolean) => void)(false);
    });
    mockSetComposition.mockClear();
    act(() => {
      capturedOverlayCallback?.(1, 2, false);
    });
    await act(async () => {
      await flushPromises();
    });
    expect(mockRpc.setOverlayMuted).toHaveBeenCalledWith(false);
    expect(mockSetComposition).not.toHaveBeenCalled();

    // Activate then unmount before debounce finishes -> clears timer
    mockRpc.setOverlayMuted.mockClear();
    act(() => {
      capturedOverlayCallback?.(1, 2, true);
    });
    unmount();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(mockRpc.setOverlayMuted).not.toHaveBeenCalled();
  });

  it("handles null and fallback bt_audio_profile_switched payloads", async () => {
    render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    act(() => {
      emitEvent("bt_audio_profile_switched", null);
      emitEvent("bt_audio_profile_switched", undefined);
      emitEvent("bt_audio_profile_switched", {});
    });

    expect(dispatchNotification).toHaveBeenCalledTimes(1);
    expect(dispatchNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "bt_profile:event:Bluetooth",
        text: "Audio profile applied: Bluetooth",
        tone: "accent",
      }),
    );
  });

  it("covers applyOverlayStatusSnapshot and applyOverlayTiming fallbacks", async () => {
    mockBackend.backendGetStatus
      .mockResolvedValueOnce({
        track_meta: { id: "tm1", name: "Meta Song", artist: "Meta Artist", duration_ms: 150000 },
        duration_ms: 0,
        position_ms: "invalid",
        is_playing: "yes",
        tv_context: { is_tv_connected: "unknown" },
        settings: {
          overlay_enabled: true,
          audio_latency_offset_ms: 85,
          tv_mini_hud_mode: "auto",
          tv_layout_override: "tv",
          silent_banner_position: "bottom-right",
          canvas_enabled: true,
          canvas_overlay_enabled: true,
        },
      })
      .mockResolvedValueOnce({
        track: { uri: "spotify:track:custom-uri", name: "URI Song", artist: "URI Artist", duration_ms: 123000 },
        duration_ms: "bad",
        position_ms: 4200,
      });

    render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    expect(overlayControl.lastOverlayProps?.track).toEqual(
      expect.objectContaining({ id: "tm1", name: "Meta Song" }),
    );
    expect(overlayControl.lastOverlayProps?.durationMs).toBe(150000);
    expect(overlayControl.lastOverlayProps?.sinkLatencyOffsetMs).toBe(85);
    expect(overlayControl.lastOverlayProps?.displayMode).toBe("tv-corner");
    expect(overlayControl.lastOverlayProps?.canvasUrl).toBe("canvas://spotify:track:tm1");
    expect(overlayControl.lastOverlayProps?.autoHideDurationMs).toBe(6000);
    expect(overlayControl.lastOverlayProps?.romanizeDisplayStyle).toBe("dual");
    expect(overlayControl.lastBannerProps?.position).toBe("bottom-right");

    // Advance 4s poll interval to trigger second snapshot
    await act(async () => {
      vi.advanceTimersByTime(4000);
      await flushPromises();
    });
    expect(overlayControl.lastOverlayProps?.durationMs).toBe(123000);
    expect(overlayControl.lastOverlayProps?.positionMs).toBe(4200);
    expect(overlayControl.lastOverlayProps?.canvasUrl).toBe("canvas://spotify:track:custom-uri");
  });

  it("handles in-flight poll guard, document.hidden skip, and visibilitychange resume", async () => {
    let resolvePoll: ((v: unknown) => void) | null = null;
    mockBackend.backendGetStatus.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePoll = resolve;
        }),
    );

    render(<DeckifyOverlayWrapper />);
    expect(mockBackend.backendGetStatus).toHaveBeenCalledTimes(1);

    // Concurrent poll while inFlight is true is skipped
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(mockBackend.backendGetStatus).toHaveBeenCalledTimes(1);

    // Resolve first poll
    await act(async () => {
      resolvePoll?.(null);
      await flushPromises();
    });

    // When document is hidden, poll and visibilitychange are skipped
    setDocumentHidden(true);
    act(() => {
      vi.advanceTimersByTime(4000);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(mockBackend.backendGetStatus).toHaveBeenCalledTimes(1);

    // When document becomes visible again, poll runs immediately
    setDocumentHidden(false);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await flushPromises();
    });
    expect(mockBackend.backendGetStatus).toHaveBeenCalledTimes(2);
  });

  it("covers null/edge payloads in subscribeOverlayEvents and eco resume", async () => {
    render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    act(() => {
      emitEvent("track_metadata", null);
      emitEvent("librespot_event", null);
      emitEvent("settings_changed", null);
      emitEvent("eco_status_changed", null);
    });
    expect(overlayControl.lastOverlayProps).toBeNull();

    // Enable overlay and send track without duration_ms, unknown librespot event, then stopped
    act(() => {
      emitEvent("settings_changed", { overlay_enabled: true });
      emitEvent("track_metadata", { name: "No Dur Song", artist: "Artist" });
      emitEvent("librespot_event", { event: "playing" });
      emitEvent("librespot_event", { event: "buffering" });
    });
    expect(overlayControl.lastOverlayProps?.isPlaying).toBe(true);
    expect(overlayControl.lastOverlayProps?.durationMs).toBe(0);
    expect(overlayControl.lastOverlayProps?.canvasUrl).toBeNull();

    act(() => {
      emitEvent("librespot_event", { event: "stopped" });
      emitEvent("eco_status_changed", { status: "on_battery_active", animations_suspended: true });
    });
    expect(overlayControl.lastOverlayProps?.isPlaying).toBe(false);
    expect(overlayControl.lastOverlayProps?.ecoActive).toBe(true);

    // Clearing eco status resumes polling on visibilitychange
    mockBackend.backendGetStatus.mockClear();
    act(() => {
      emitEvent("eco_status_changed", { status: "idle", animations_suspended: false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(overlayControl.lastOverlayProps?.ecoActive).toBe(false);
    expect(mockBackend.backendGetStatus).toHaveBeenCalledTimes(1);
  });

  it("handles stale/error/empty lyric and offset responses and duplicate trackKey skip", async () => {
    let resolveOffsetOld: ((v: unknown) => void) | null = null;
    let rejectOffsetOld: ((e: unknown) => void) | null = null;
    let resolveLyricsOld: ((v: unknown) => void) | null = null;

    mockBackend.backendGetTrackLyricsOffset
      .mockImplementationOnce(() => new Promise((res) => { resolveOffsetOld = res; }))
      .mockImplementationOnce(() => new Promise((_res, rej) => { rejectOffsetOld = rej; }))
      .mockResolvedValueOnce({ ok: false });

    mockBackend.backendGetLyrics
      .mockImplementationOnce(() => new Promise((res) => { resolveLyricsOld = res; }))
      .mockResolvedValueOnce({ ok: true, romanized_lines: [] })
      .mockRejectedValueOnce(new Error("lyrics boom"));

    render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    // Missing artist returns early without calling backendGetLyrics
    act(() => {
      emitEvent("settings_changed", { overlay_enabled: true, overlay_lyrics_enabled: true });
      emitEvent("track_metadata", { id: "t-no-artist", name: "Only Title" });
    });
    expect(mockBackend.backendGetLyrics).not.toHaveBeenCalled();

    // First track starts offset + lyrics fetch
    act(() => {
      emitEvent("track_metadata", { id: "t1", name: "Song 1", artist: "Artist 1" });
    });
    expect(mockBackend.backendGetLyrics).toHaveBeenCalledTimes(1);

    // Same trackKey re-emitted -> skips duplicate lyrics fetch
    act(() => {
      emitEvent("track_metadata", { id: "t1", name: "Song 1", artist: "Artist 1" });
    });
    expect(mockBackend.backendGetLyrics).toHaveBeenCalledTimes(1);

    // Wrong track_id / non-numeric offset event ignored
    act(() => {
      emitEvent("lyrics_offset_changed", { track_id: "other", offset_ms: 999 });
      emitEvent("lyrics_offset_changed", { track_id: "t1", offset_ms: "bad" });
    });
    expect(overlayControl.lastOverlayProps?.trackLyricsOffsetMs).toBe(0);

    // Switch to track t2 so t1 promises become stale
    act(() => {
      emitEvent("track_metadata", { id: "t2", name: "Song 2", artist: "Artist 2" });
    });
    await act(async () => {
      resolveOffsetOld?.({ ok: true, offset_ms: 777 });
      resolveLyricsOld?.({ ok: true, synced_lyrics: "[00:01.00]Stale line" });
      await flushPromises();
    });
    expect(overlayControl.lastOverlayProps?.trackLyricsOffsetMs).toBe(0);
    expect(overlayControl.lastOverlayProps?.syncedLyrics).toEqual([]);
    expect(overlayControl.lastOverlayProps?.lyricsLoaded).toBe(true);

    // Switch to track t3 so t2 offset rejection is stale and t3 lyrics rejects
    act(() => {
      emitEvent("track_metadata", { id: "t3", name: "Song 3", artist: "Artist 3" });
    });
    await act(async () => {
      rejectOffsetOld?.(new Error("stale offset error"));
      await flushPromises();
    });
    expect(overlayControl.lastOverlayProps?.trackLyricsOffsetMs).toBe(0);
    expect(overlayControl.lastOverlayProps?.syncedLyrics).toEqual([]);
    expect(overlayControl.lastOverlayProps?.lyricsLoaded).toBe(true);
  });

  it("handles pocket mode toggle off, invalid events, and RPC rejections", async () => {
    mockRpc.enterPocketMode.mockRejectedValueOnce(new Error("enter failed"));
    mockRpc.exitPocketMode.mockRejectedValue(new Error("exit failed"));

    render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    // Invalid pocket_mode_changed events are ignored
    act(() => {
      emitEvent("pocket_mode_changed", null);
      emitEvent("pocket_mode_changed", { active: "yes" });
    });
    expect(overlayControl.lastPocketProps?.active).toBe(false);

    // Toggle ON then OFF via window event
    await act(async () => {
      window.dispatchEvent(new Event("deckify:pocket_mode_toggle"));
      await flushPromises();
    });
    expect(mockRpc.enterPocketMode).toHaveBeenCalledWith(false);
    expect(overlayControl.lastPocketProps?.active).toBe(true);

    await act(async () => {
      window.dispatchEvent(new Event("deckify:pocket_mode_toggle"));
      await flushPromises();
    });
    expect(mockRpc.exitPocketMode).toHaveBeenCalledTimes(1);
    expect(overlayControl.lastPocketProps?.active).toBe(false);

    // Direct unlock also catches rejection
    await act(async () => {
      (overlayControl.lastPocketProps?.onUnlock as () => void)();
      await flushPromises();
    });
    expect(mockRpc.exitPocketMode).toHaveBeenCalledTimes(2);
  });
});

describe("DeckifyOverlay R12 gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    overlayControl.useMock = false;
    setDocumentHidden(false);
    resetThemeBusForTest();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    setDocumentHidden(false);
    resetThemeBusForTest();
  });

  it("normalizes overlay corners and falls back to top-right for invalid values", () => {
    expect(normalizeOverlayCorner(" BOTTOM_LEFT ")).toBe("bottom-left");
    expect(normalizeOverlayCorner("TOP_LEFT")).toBe("top-left");
    expect(normalizeOverlayCorner("bottom-right")).toBe("bottom-right");
    expect(normalizeOverlayCorner("center")).toBe("top-right");
  });

  it("clamps and defaults non-finite values in computeEffectiveLyricPosMs", () => {
    const anchor = { posMs: 1000, atMs: Date.now() };
    expect(computeEffectiveLyricPosMs(anchor, Number.NaN, Number.POSITIVE_INFINITY, Number.NaN)).toBe(1000);
    // global clamped to +2000, track clamped to -10000, sink clamped to -500 => 1000 + 2000 + 10000 + 500 = 13500
    expect(computeEffectiveLyricPosMs(anchor, 99999, -99999, -9999)).toBe(13500);
    // global clamped to -2000, track clamped to +10000, sink clamped to +500 => 1000 - 2000 - 10000 - 500 = -11500
    expect(computeEffectiveLyricPosMs(anchor, -99999, 99999, 9999)).toBe(-11500);
  });

  it("manages autoHide, pause grace period, alwaysVisible, and unmount callback", () => {
    const onVis = vi.fn();
    const { container, rerender, unmount } = render(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={true}
        visible={true}
        autoHide={true}
        autoHideDurationMs={1000} // clamped to 3000ms
        onVisibilityChange={onVis}
      />,
    );
    const root = container.firstChild as HTMLElement;
    expect(root.style.opacity).toBe("1");
    expect(onVis).toHaveBeenCalledWith(true);

    // After 3000ms autoHide hides it
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(root.style.opacity).toBe("0");

    // Re-show by rerendering with alwaysVisible while paused
    rerender(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={false}
        visible={true}
        autoHide={true}
        alwaysVisible={true}
        onVisibilityChange={onVis}
      />,
    );
    expect(root.style.opacity).toBe("1");
    act(() => {
      vi.advanceTimersByTime(20000);
    });
    expect(root.style.opacity).toBe("1");

    // Turn off alwaysVisible while playing, then pause -> 3500ms grace period hides it
    rerender(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={true}
        visible={true}
        autoHide={true}
        autoHideDurationMs={50000} // clamped to 15000ms
        alwaysVisible={false}
        onVisibilityChange={onVis}
      />,
    );
    rerender(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={false}
        visible={true}
        autoHide={true}
        alwaysVisible={false}
        onVisibilityChange={onVis}
      />,
    );
    expect(root.style.opacity).toBe("1");
    act(() => {
      vi.advanceTimersByTime(3500);
    });
    expect(root.style.opacity).toBe("0");

    // Visible false hides immediately
    rerender(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={true}
        visible={false}
        onVisibilityChange={onVis}
      />,
    );
    expect(root.style.opacity).toBe("0");

    unmount();
    expect(onVis).toHaveBeenLastCalledWith(false);
  });

  it("renders tv-corner layout, truncated title, image_url fallback, and dj_interlude progress bar", () => {
    const longName = "A Very Long Track Title That Definitely Exceeds Forty Five Characters";
    const { container } = render(
      <DeckifyOverlay
        track={{
          name: longName,
          image_url: "https://i.scdn.co/image/fallback123",
          media_type: "dj_interlude",
        }}
        displayMode="tv-corner"
        position="bottom-left"
        isPlaying={true}
        showProgress={true}
        positionMs={500}
        durationMs={0}
      />,
    );
    const root = container.firstChild as HTMLElement;
    expect(root.getAttribute("data-display-mode")).toBe("tv-corner");
    expect(root.style.bottom).toBe("24px");
    expect(root.style.left).toBe("24px");
    expect(root.textContent).toContain(`${longName.slice(0, 45)}...`);

    const img = screen.getByTestId("mock-deckify-image");
    expect(img.getAttribute("data-src")).toBe("https://i.scdn.co/image/fallback123");
    expect(img.getAttribute("data-width")).toBe("56");

    const bar = screen.getByTestId("overlay-progress-bar");
    expect((bar.firstChild as HTMLElement).style.width).toBe("8%");
  });

  it("handles dual and romanized_only lyrics while paused, track switch reset, and no synced lyrics", () => {
    const lines: SyncedLine[] = [
      { time_ms: 1000, text: "こんにちは", romanized: "Konnichiwa" },
      { time_ms: 5000, text: "さようなら", romanized: "Sayounara" },
    ];
    const activeFeature: FeatureStatus[] = [
      { id: "romanize", label: "Romanize", state: "active", reason: null } as unknown as FeatureStatus,
    ];

    const { rerender } = render(
      <DeckifyOverlay
        track={{ id: "l1", name: "Song 1" }}
        isPlaying={false}
        positionMs={2000}
        lyricsEnabled={true}
        syncedLyrics={lines}
        lyricsLoaded={true}
        romanizeOverlayEnabled={true}
        romanizeDisplayStyle="dual"
        featureStatuses={activeFeature}
        displayMode="tv-corner"
      />,
    );
    expect(screen.getByTestId("overlay-lyric-row").textContent).toContain("こんにちは");
    expect(screen.getByTestId("overlay-lyric-romanized").textContent).toBe("Konnichiwa");

    // Switch to romanized_only
    rerender(
      <DeckifyOverlay
        track={{ id: "l1", name: "Song 1" }}
        isPlaying={false}
        positionMs={2000}
        lyricsEnabled={true}
        syncedLyrics={lines}
        lyricsLoaded={true}
        romanizeOverlayEnabled={true}
        romanizeDisplayStyle="romanized_only"
        featureStatuses={activeFeature}
        displayMode="compact"
      />,
    );
    expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("Konnichiwa");
    expect(screen.queryByTestId("overlay-lyric-romanized")).toBeNull();

    // Switch track with empty lyrics -> "No synced lyrics"
    rerender(
      <DeckifyOverlay
        track={{ id: "l2", name: "Song 2" }}
        isPlaying={true}
        lyricsEnabled={true}
        syncedLyrics={[]}
        lyricsLoaded={true}
      />,
    );
    expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("No synced lyrics");

    // lyricsLoaded false -> placeholder
    rerender(
      <DeckifyOverlay
        track={{ id: "l2", name: "Song 2" }}
        isPlaying={true}
        lyricsEnabled={true}
        syncedLyrics={[]}
        lyricsLoaded={false}
      />,
    );
    expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("♪ •••");
  });

  it("handles OverlayCanvasVideo play/pause/error recovery and eco/hidden/suspended blur guards", () => {
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockRejectedValue(new Error("autoplay blocked"));
    const pauseSpy = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => {});

    const { container, rerender, unmount } = render(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
        lyricsEnabled={true}
        showProgress={true}
        positionMs={5000}
        durationMs={10000}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video.mp4"
      />,
    );
    const root = container.firstChild as HTMLElement;
    expect(root.style.backdropFilter).toBe("blur(12px)");
    expect(screen.getByTestId("overlay-canvas-video")).toBeTruthy();
    expect(playSpy).toHaveBeenCalled();

    // Pausing calls pause()
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={false}
        lyricsEnabled={true}
        showProgress={true}
        positionMs={5000}
        durationMs={10000}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video.mp4"
      />,
    );
    expect(pauseSpy).toHaveBeenCalled();

    // Error falls back to DeckifyImage
    fireEvent.error(screen.getByTestId("overlay-canvas-video"));
    expect(screen.queryByTestId("overlay-canvas-video")).toBeNull();
    expect(screen.getByTestId("mock-deckify-image")).toBeTruthy();

    // Changing canvasUrl resets error state
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
        lyricsEnabled={true}
        showProgress={true}
        positionMs={5000}
        durationMs={10000}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video2.mp4"
      />,
    );
    expect(screen.getByTestId("overlay-canvas-video")).toBeTruthy();

    // Eco active hides canvas and removes blur
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
        ecoActive={true}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video2.mp4"
      />,
    );
    expect(screen.queryByTestId("overlay-canvas-video")).toBeNull();
    expect(root.style.backdropFilter).toBe("");

    // animationsSuspended removes <style> keyframes and disables transitions
    syncThemeFromState({ animationsSuspended: true });
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
        lyricsEnabled={true}
        showProgress={true}
        positionMs={5000}
        durationMs={10000}
      />,
    );
    expect(container.querySelector("style")).toBeNull();
    expect(root.style.transition).toBe("none");

    // document.hidden disables blur
    syncThemeFromState({ animationsSuspended: false });
    setDocumentHidden(true);
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
      />,
    );
    expect(root.style.backdropFilter).toBe("");

    unmount();
  });
});
