import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const eventHandlers = new Map<string, Array<(...args: unknown[]) => void>>();
const mockOverlayUnregister = vi.fn();
const mockSetComposition = vi.fn();
let capturedOverlayCallback: ((pid: number, appId: number, active: boolean) => void) | null = null;
let lastOverlayProps: Record<string, unknown> | null = null;
let lastBannerProps: Record<string, unknown> | null = null;
let lastPocketProps: Record<string, unknown> | null = null;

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
    eventHandlers.set(event, list.filter((x) => x !== cb));
  }),
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  toaster: { toast: vi.fn() },
}));

vi.mock("../../core/notifications", () => ({
  dispatchNotification: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setOverlayMuted: vi.fn().mockResolvedValue({ ok: true }),
    enterPocketMode: vi.fn().mockResolvedValue({ ok: true }),
    exitPocketMode: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return {
    ...actual,
    backendGetStatus: vi.fn().mockResolvedValue(null),
    backendGetLyrics: vi.fn().mockResolvedValue({ ok: false }),
    backendGetTrackLyricsOffset: vi.fn().mockResolvedValue({ ok: false }),
    syncNotificationSettings: vi.fn(),
    syncRuntimeStatus: vi.fn(),
    unregisterHandle: vi.fn((h: { unregister?: () => void } | null) => h?.unregister?.()),
  };
});

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({ featureStatuses: [] }),
}));

vi.mock("../../shared/hooks/useTrackCanvasUrl", () => ({
  useTrackCanvasUrl: (enabled: boolean, uri: string) => (enabled && uri ? `canvas://${uri}` : null),
}));

vi.mock("./DeckifyOverlay", () => ({
  DeckifyOverlay: (props: Record<string, unknown>) => {
    lastOverlayProps = props;
    return <div data-testid="mock-deckify-overlay" />;
  },
}));

vi.mock("./SilentBanner", () => ({
  SilentBanner: (props: Record<string, unknown>) => {
    lastBannerProps = props;
    return <div data-testid="mock-silent-banner" />;
  },
}));

vi.mock("./PocketModeOverlay", () => ({
  PocketModeOverlay: (props: Record<string, unknown>) => {
    lastPocketProps = props;
    return <div data-testid="mock-pocket-overlay" />;
  },
}));

import { dispatchNotification } from "../../core/notifications";
import { rpcClient } from "../../core/rpcClient";
import {
  backendGetLyrics,
  backendGetStatus,
  backendGetTrackLyricsOffset,
  modalOpenListeners,
  runtimeState,
} from "../../core/pluginRuntime";
import {
  resetPlaybackStoreForTest,
  resetSettingsStoreForTest,
  resetStatusSyncForTest,
} from "../../core/stores";
import { DeckifyOverlayWrapper } from "./DeckifyOverlayWrapper";

function emitEvent(name: string, payload: unknown) {
  for (const cb of eventHandlers.get(name) ?? []) {
    cb(payload);
  }
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("DeckifyOverlayWrapper gap coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStatusSyncForTest();
    resetPlaybackStoreForTest();
    resetSettingsStoreForTest();
    vi.useFakeTimers();
    eventHandlers.clear();
    capturedOverlayCallback = null;
    lastOverlayProps = null;
    lastBannerProps = null;
    lastPocketProps = null;
    runtimeState.bigOpen = false;
    runtimeState.qamOpen = false;
    modalOpenListeners.clear();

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
    delete (window as unknown as Record<string, unknown>).SteamClient;
  });

  it("handles Steam overlay activation/deactivation mute debounce, bt profile notifications, and pocket mode", async () => {
    vi.mocked(backendGetStatus).mockResolvedValueOnce({
      ok: true,
      is_playing: true,
      position_ms: 5000,
      duration_ms: 180000,
      effective_latency_offset_ms: 120,
      track: { id: "t1", track_id: "t1", name: "Song", artist: "Artist", duration_ms: 180000 },
      tv_context: { is_tv_connected: true },
      settings: {
        overlay_enabled: true,
        overlay_position: "bottom-left",
        toast_position: "top_left",
        overlay_autohide: true,
        overlay_autohide_duration_s: 4,
        overlay_show_progress: true,
        overlay_lyrics_enabled: true,
        tv_mini_hud_mode: "auto",
        canvas_enabled: true,
        canvas_overlay_enabled: true,
      },
    } as never);
    vi.mocked(backendGetTrackLyricsOffset).mockResolvedValueOnce({ ok: true, offset_ms: 250 } as never);
    vi.mocked(backendGetLyrics).mockResolvedValueOnce({
      ok: true,
      romanized_lines: [{ time_ms: 1000, text: "Line 1" }],
    } as never);

    const { unmount } = render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    expect(lastOverlayProps).not.toBeNull();
    expect(lastOverlayProps?.displayMode).toBe("tv-corner");
    expect(lastOverlayProps?.canvasUrl).toBe("canvas://spotify:track:t1");
    expect(lastOverlayProps?.sinkLatencyOffsetMs).toBe(120);
    expect(lastOverlayProps?.trackLyricsOffsetMs).toBe(250);
    expect(lastOverlayProps?.syncedLyrics).toEqual([{ time_ms: 1000, text: "Line 1" }]);
    expect(lastBannerProps?.position).toBe("top-left");

    // Simulate overlay becoming visible -> composition mode 1
    act(() => {
      (lastOverlayProps?.onVisibilityChange as (v: boolean) => void)(true);
    });
    expect(mockSetComposition).toHaveBeenCalledWith(1, [], 0);

    // Activate Steam overlay -> debounced mute
    act(() => {
      capturedOverlayCallback?.(1, 2, true);
      vi.advanceTimersByTime(250);
    });
    expect(rpcClient.setOverlayMuted).toHaveBeenCalledWith(true);

    // Deactivate Steam overlay -> unmute + restore composition 1
    act(() => {
      capturedOverlayCallback?.(1, 2, false);
    });
    expect(rpcClient.setOverlayMuted).toHaveBeenCalledWith(false);
    expect(mockSetComposition).toHaveBeenCalledWith(1, [], 0);

    // Bluetooth profile switch events (applied + restored)
    act(() => {
      emitEvent("bt_audio_profile_switched", { action: "applied", display_name: "AirPods" });
      emitEvent("bt_audio_profile_switched", { action: "restored", prefix: "WH-1000XM5" });
    });
    expect(dispatchNotification).toHaveBeenCalledTimes(2);

    // Pocket mode toggle event & unlock
    act(() => {
      window.dispatchEvent(new Event("deckify:pocket_mode_toggle"));
    });
    expect(rpcClient.enterPocketMode).toHaveBeenCalledWith(false);
    expect(lastPocketProps?.active).toBe(true);

    act(() => {
      (lastPocketProps?.onUnlock as () => void)();
    });
    expect(rpcClient.exitPocketMode).toHaveBeenCalled();
    expect(lastPocketProps?.active).toBe(false);

    act(() => {
      emitEvent("pocket_mode_changed", { active: true });
      emitEvent("lyrics_offset_changed", { track_id: "t1", offset_ms: -400 });
    });
    expect(lastPocketProps?.active).toBe(true);
    expect(lastOverlayProps?.trackLyricsOffsetMs).toBe(-400);

    unmount();
    expect(mockOverlayUnregister).toHaveBeenCalled();
  });

  it("handles librespot events, settings changes, eco mode, fallback LRC parsing, and errors", async () => {
    vi.mocked(backendGetStatus).mockRejectedValueOnce(new Error("poll failed"));
    vi.mocked(backendGetTrackLyricsOffset).mockRejectedValueOnce(new Error("offset failed"));
    vi.mocked(backendGetLyrics).mockResolvedValueOnce({
      ok: true,
      synced_lyrics: "[00:02.00]Parsed line",
    } as never);

    render(<DeckifyOverlayWrapper />);
    await act(async () => {
      await flushPromises();
    });

    act(() => {
      emitEvent("settings_changed", {
        overlay_enabled: true,
        overlay_lyrics_enabled: true,
        tv_mini_hud_mode: "off",
        silent_banner_enabled: false,
      });
      emitEvent("track_metadata", {
        id: "t2",
        name: "Track Two",
        artist: "Artist Two",
        duration_ms: 210000,
      });
      emitEvent("librespot_event", { event: "playing", position_ms: 1000, duration_ms: 210000 });
      emitEvent("eco_status_changed", { status: "on_battery_active", animations_suspended: true });
    });

    await act(async () => {
      await flushPromises();
    });

    expect(lastOverlayProps?.displayMode).toBe("compact");
    expect(lastOverlayProps?.isPlaying).toBe(true);
    expect(lastOverlayProps?.ecoActive).toBe(true);
    expect(lastOverlayProps?.syncedLyrics).toEqual([{ time_ms: 2000, text: "Parsed line" }]);
    expect(lastBannerProps?.enabled).toBe(false);

    // Pause event and modalOpen listener
    act(() => {
      emitEvent("librespot_event", { event: "paused", position_ms: 3000 });
      for (const l of modalOpenListeners) l(true);
    });
    expect(lastOverlayProps?.isPlaying).toBe(false);
    expect(lastOverlayProps?.visible).toBe(false);

    // Visibility change triggers poll while ecoPaused is true (no extra fetch)
    vi.mocked(backendGetStatus).mockClear();
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(backendGetStatus).not.toHaveBeenCalled();

    // Disable lyrics clears fetched lyrics
    act(() => {
      emitEvent("settings_changed", { overlay_lyrics_enabled: false, tv_mini_hud_mode: "on" });
    });
    expect(lastOverlayProps?.syncedLyrics).toEqual([]);
    expect(lastOverlayProps?.displayMode).toBe("tv-corner");
  });
});
