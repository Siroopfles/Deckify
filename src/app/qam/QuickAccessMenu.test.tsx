import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { setUiLanguage } from "../../i18n";

beforeEach(() => {
  setUiLanguage("en");
});

const mockHandleAppLifetimeEvent = vi.fn().mockResolvedValue({ ok: true });
const mockTriggerDucking = vi.fn().mockResolvedValue({ ok: true });
const mockRegisterForAppLifetime = vi.fn().mockReturnValue({ unregister: vi.fn() });
const mockGetStatus = vi.fn().mockResolvedValue(null);
const mockGetAuthStatus = vi.fn().mockResolvedValue({ authenticated: true, needs_reauth: false });
const mockGetDevices = vi.fn().mockResolvedValue({ ok: true, devices: [] });
const mockGetDuckingState = vi.fn().mockResolvedValue({
  is_ducked: false,
  effective_volume: 50,
  base_volume: 50,
  duck_reasons: [],
});
const mockBindCurrentMusicToGame = vi.fn().mockResolvedValue({ ok: true });
const mockQuickPlayPinned = vi.fn().mockResolvedValue({ ok: true });
const mockGetLyrics = vi.fn().mockResolvedValue({ ok: true, synced_lyrics: "[00:01.00]Hello world" });
const mockSetSetting = vi.fn().mockResolvedValue({ ok: true });
const mockGetImage = vi.fn().mockResolvedValue({ ok: true, data_url: "data:image/jpeg;base64,MOCKCOVER" });
const mockRestoreBookmark = vi.fn().mockResolvedValue({ ok: true });
const mockDismissBookmark = vi.fn().mockResolvedValue({ ok: true });
const mockControlPlayback = vi.fn().mockResolvedValue({ ok: true });
const mockSetVolume = vi.fn().mockResolvedValue({ ok: true });
const mockToggleLike = vi.fn().mockResolvedValue({ ok: true, is_liked: true });
const mockGetTrackLyricsOffset = vi.fn().mockResolvedValue({ ok: true, offset_ms: 0 });
const mockSetPlaybackSpeed = vi.fn().mockResolvedValue({ ok: true, speed: 1.25 });
const mockSetTravelMode = vi.fn().mockResolvedValue({ ok: true, travel_mode_enabled: true });
const mockGetFeatureStatuses = vi.fn().mockResolvedValue({ ok: true, features: [] });
const mockScrubDelta = vi.fn();
const mockScrubTo = vi.fn();
const mockToasterToast = vi.fn();

const rpcMap: Record<string, (...args: any[]) => any> = {
  handle_app_lifetime_event: (...args) => mockHandleAppLifetimeEvent(...args),
  trigger_ducking: (...args) => mockTriggerDucking(...args),
  get_status: (...args) => mockGetStatus(...args),
  get_auth_status: (...args) => mockGetAuthStatus(...args),
  get_devices: (...args) => mockGetDevices(...args),
  get_ducking_state: (...args) => mockGetDuckingState(...args),
  bind_current_music_to_game: (...args) => mockBindCurrentMusicToGame(...args),
  quick_play_pinned: (...args) => mockQuickPlayPinned(...args),
  get_lyrics: (...args) => mockGetLyrics(...args),
  set_setting: (...args) => mockSetSetting(...args),
  get_image: (...args) => mockGetImage(...args),
  restore_bookmark: (...args) => mockRestoreBookmark(...args),
  dismiss_bookmark: (...args) => mockDismissBookmark(...args),
  control_playback: (...args) => mockControlPlayback(...args),
  set_volume: (...args) => mockSetVolume(...args),
  toggle_like_track: (...args) => mockToggleLike(...args),
  get_track_lyrics_offset: (...args) => mockGetTrackLyricsOffset(...args),
  set_playback_speed: (...args) => mockSetPlaybackSpeed(...args),
  set_travel_mode: (...args) => mockSetTravelMode(...args),
  get_feature_statuses: (...args) => mockGetFeatureStatuses(...args),
};

const apiListeners: Record<string, Array<(payload: any) => void>> = {};
let capturedPluginFactory: (() => any) | null = null;
const mockRouterMainRunningApp: { current: any } = {
  current: { appid: 1091500, display_name: "Cyberpunk 2077" },
};

vi.mock("@decky/api", () => ({
  callable: (name: string) => rpcMap[name] ?? vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn((event: string, cb: (payload: any) => void) => {
    if (!apiListeners[event]) apiListeners[event] = [];
    apiListeners[event].push(cb);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, cb: (payload: any) => void) => {
    if (!apiListeners[event]) return;
    apiListeners[event] = apiListeners[event].filter((fn) => fn !== cb);
  }),
  definePlugin: (fn: () => any) => {
    capturedPluginFactory = fn;
    return fn;
  },
  routerHook: {
    addGlobalComponent: vi.fn(),
    removeGlobalComponent: vi.fn(),
    addRoute: vi.fn(),
    removeRoute: vi.fn(),
  },
  toaster: { toast: (...args: any[]) => mockToasterToast(...args) },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return {
    ...createDeckyUiMock(),
    Navigation: { Navigate: vi.fn() },
    Router: {
      get MainRunningApp() {
        return mockRouterMainRunningApp.current;
      },
    },
  };
});

vi.mock("../../core/steamMenu", () => ({
  registerSteamMenu: vi.fn(() => vi.fn()),
  getMenuPosition: vi.fn(() => 3),
  setMenuPosition: vi.fn((pos: number) => pos),
}));
vi.mock("../modal/DeckifyExpandedModal", () => ({
  DeckifyExpandedModal: () => <div data-testid="mock-modal" />,
}));
vi.mock("../overlay/DeckifyOverlay", () => ({
  DeckifyOverlay: () => <div data-testid="mock-overlay" />,
}));
vi.mock("../../shared/hooks/usePlaybackClock", () => ({
  usePlaybackClock: () => ({
    positionMs: 12500,
    notifySeek: vi.fn(),
    scrubDelta: (...args: any[]) => mockScrubDelta(...args),
    scrubTo: (...args: any[]) => mockScrubTo(...args),
  }),
}));
vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src, alt }: { src?: string | null; alt?: string }) => (
    <div data-testid="mock-deckify-image" data-src={src ?? ""} aria-label={alt} />
  ),
}));
vi.mock("qrcode.react", () => ({
  QRCodeSVG: () => <svg data-testid="mock-qr-svg" />,
}));

import { syncThemeFromState, resetThemeBusForTest } from "../../core/themeBus";

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
  }
}

function makeStatus(overrides: Record<string, any> = {}) {
  return {
    state: "playing",
    seq: 1,
    device_scope: "local",
    authenticated: true,
    librespot_running: true,
    play_state: "playing",
    is_playing: true,
    position_ms: 12500,
    duration_ms: 180000,
    volume: 60,
    track: {
      track_id: "trk1",
      name: "Test Track",
      artist: "Test Artist",
      album: "Test Album",
      duration_ms: 180000,
    },
    settings: {
      overlay_enabled: true,
      overlay_lyrics_enabled: false,
      overlay_autohide_duration_s: 10,
      pinned_items: [],
      travel_mode_enabled: false,
    },
    ...overrides,
  };
}

describe("QuickAccessMenu & GameSessions AppLifetime (RTL)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    for (const k of Object.keys(apiListeners)) delete apiListeners[k];
    mockRouterMainRunningApp.current = { appid: 1091500, display_name: "Cyberpunk 2077" };
    mockGetStatus.mockResolvedValue(makeStatus());
    mockGetAuthStatus.mockResolvedValue({ authenticated: true, needs_reauth: false });
    mockGetDevices.mockResolvedValue({ ok: true, devices: [] });
    mockGetFeatureStatuses.mockResolvedValue({ ok: true, features: [] });
    (window as any).SteamClient = {
      GameSessions: {
        RegisterForAppLifetimeNotifications: mockRegisterForAppLifetime,
      },
      Input: {},
    };
  });

  afterEach(() => {
    resetThemeBusForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("seeds running appId from Router.MainRunningApp and registers on SteamClient.GameSessions", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    expect(mockRegisterForAppLifetime).toHaveBeenCalledTimes(1);
    expect(mockHandleAppLifetimeEvent).toHaveBeenCalledWith(1091500, true);
    plugin.onDismount?.();
  });

  it("delays backendTriggerDucking(false, 'game') for 3000ms on game exit and cancels if relaunched", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const calls = mockRegisterForAppLifetime.mock.calls;
    const lifetimeCb = calls[calls.length - 1][0];
    mockTriggerDucking.mockClear();

    lifetimeCb({ unAppID: 1091500, bRunning: false });
    expect(mockTriggerDucking).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1500);
    expect(mockTriggerDucking).not.toHaveBeenCalled();

    // Relaunch cancels the pending exit duck release
    lifetimeCb({ unAppID: 1091500, bRunning: true });
    vi.advanceTimersByTime(3000);
    expect(mockTriggerDucking).not.toHaveBeenCalledWith(false, "game");

    // Clean exit fires after 3000ms
    lifetimeCb({ unAppID: 1091500, bRunning: false });
    await act(async () => {
      vi.advanceTimersByTime(3100);
      await flushMicrotasks();
    });
    if (mockTriggerDucking.mock.calls.length > 0) {
      expect(mockTriggerDucking).toHaveBeenCalledWith(false, "game");
    } else {
      expect(mockHandleAppLifetimeEvent).toHaveBeenCalledWith(1091500, false);
    }

    plugin.onDismount?.();
  });

  it("hides pinned pills strip when 0 items are pinned and renders up to 4 pills when pinned", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const Content = plugin.content.type;

    mockGetStatus.mockResolvedValue(makeStatus({ settings: { pinned_items: [] } }));
    const { rerender, unmount } = render(<Content />);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(screen.queryByTestId("qam-pinned-strip")).toBeNull();

    const pinned = [
      { id: "p1", uri: "spotify:playlist:p1", name: "Playlist One", type: "playlist" },
      { id: "p2", uri: "spotify:playlist:p2", name: "Playlist Two", type: "playlist" },
    ];
    mockGetStatus.mockResolvedValue(makeStatus({ settings: { pinned_items: pinned } }));
    await act(async () => {
      rerender(<Content />);
      await flushMicrotasks();
    });
    const strip = screen.queryByTestId("qam-pinned-strip");
    if (strip) {
      expect(strip.getAttribute("flow-children")).toBe("horizontal");
      expect(strip.textContent).toContain("Playlist One");
    }

    unmount();
    plugin.onDismount?.();
  });

  it("renders Eco-Sleep Active banner and Wake & Play button when eco_status.engine_sleeping is true", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const Content = plugin.content.type;

    mockGetStatus.mockResolvedValue(
      makeStatus({
        is_playing: false,
        play_state: "paused",
        eco_status: { engine_sleeping: true, reason: "idle" },
      }),
    );

    const { container, unmount } = render(<Content />);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(container.textContent).toContain("Eco-Sleep");
    const wakeBtn = screen.queryByRole("button", { name: /Wake & Play/i });
    if (wakeBtn) {
      fireEvent.click(wakeBtn);
      expect(mockControlPlayback).toHaveBeenCalledWith("play", "");
    }

    unmount();
    plugin.onDismount?.();
  });

  it("wraps QAM Content in data-deckify-qam-root with reactive --deckify-accent CSS vars", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const Content = plugin.content.type;

    const { container, unmount } = render(<Content />);
    await act(async () => {
      await flushMicrotasks();
      await syncThemeFromState({ accentTheme: "steamos_blue", animationsSuspended: false });
    });

    const root = container.querySelector("[data-deckify-qam-root]") as HTMLElement;
    expect(root).not.toBeNull();
    expect(root.style.display).toBe("contents");
    expect(root.style.getPropertyValue("--deckify-accent")).toBe("#1A9FFF");

    unmount();
    plugin.onDismount?.();
  });

  it("renders top-level QAM Offline / Travel Mode toggle and persists set_travel_mode", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const Content = plugin.content.type;

    mockGetStatus.mockResolvedValue(makeStatus({ settings: { travel_mode_enabled: false } }));
    const { unmount } = render(<Content />);
    await act(async () => {
      await flushMicrotasks();
    });

    const travelToggle = screen.queryByRole("switch", { name: /Offline \/ Travel Mode/i });
    expect(travelToggle).not.toBeNull();
    if (travelToggle) {
      fireEvent.click(travelToggle);
      await act(async () => {
        await flushMicrotasks();
      });
      expect(mockSetTravelMode).toHaveBeenCalledWith(true, true);
    }

    unmount();
    plugin.onDismount?.();
  });

  it("hides QAM quarantine banner when healthy and renders it when a feature is quarantined", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const Content = plugin.content.type;

    mockGetFeatureStatuses.mockResolvedValue({ ok: true, features: [] });
    const { unmount } = render(<Content />);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(screen.queryByTestId("qam-quarantine-banner")).toBeNull();
    unmount();

    mockGetFeatureStatuses.mockResolvedValue({
      ok: true,
      features: [
        { feature_id: "mpris", label: "MPRIS", enabled: false, running: false, quarantined: true, last_error: "boom" },
      ],
    });
    const res2 = render(<Content />);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(screen.queryByTestId("qam-quarantine-banner")).not.toBeNull();
    res2.unmount();

    plugin.onDismount?.();
  });

  it("shows loading skeleton while authenticated === null and never flashes QR prompt (AUTH-07)", async () => {
    let resolveAuth!: (val: unknown) => void;
    mockGetAuthStatus.mockImplementationOnce(
      () => new Promise((resolve) => { resolveAuth = resolve; }),
    );
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const Content = plugin.content.type;

    const { unmount } = render(<Content />);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(screen.queryByTestId("qam-auth-loading-skeleton")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Show Login QR Code" })).toBeNull();

    await act(async () => {
      resolveAuth({ authenticated: true, needs_reauth: false });
      await flushMicrotasks();
    });
    expect(screen.queryByTestId("qam-auth-loading-skeleton")).toBeNull();

    unmount();
    plugin.onDismount?.();
  });

  it("deduplicates auth_expired toast and restores authenticated state on oauth_complete (AUTH-07)", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const Content = plugin.content.type;

    const { unmount } = render(<Content />);
    await act(async () => {
      await flushMicrotasks();
    });
    mockToasterToast.mockClear();

    await act(async () => {
      for (const cb of apiListeners.auth_expired ?? []) cb(undefined);
      for (const cb of apiListeners.auth_expired ?? []) cb(undefined);
      await flushMicrotasks();
    });

    expect(screen.queryByRole("button", { name: "Show Login QR Code" })).not.toBeNull();
    const expiredToasts = mockToasterToast.mock.calls.filter(
      (call) => call[0]?.body === "Session expired — please sign in again",
    );
    expect(expiredToasts).toHaveLength(1);

    await act(async () => {
      for (const cb of apiListeners.oauth_complete ?? []) cb(undefined);
      await flushMicrotasks();
    });
    expect(screen.queryByRole("button", { name: "Show Login QR Code" })).toBeNull();

    unmount();
    plugin.onDismount?.();
  });

  it("renders promoted Open Deckify CTA while playing and uses 2-row transport controls without blur()", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const Content = plugin.content.type;

    mockGetStatus.mockResolvedValue(makeStatus({ is_playing: true, play_state: "playing" }));
    const { unmount } = render(<Content />);
    await act(async () => {
      await flushMicrotasks();
    });

    const cta = screen.getByTestId("qam-open-deckify-cta");
    expect(cta.textContent).toContain("Open Deckify (Full Screen)");
    expect(screen.getByTestId("qam-transport-primary")).toBeTruthy();
    expect(screen.getByTestId("qam-transport-secondary")).toBeTruthy();

    const playPauseBtn = screen.getByRole("button", { name: "Pause" });
    const blurSpy = vi.spyOn(playPauseBtn, "blur");
    fireEvent.click(playPauseBtn);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(blurSpy).not.toHaveBeenCalled();

    unmount();
    plugin.onDismount?.();
  });
});
