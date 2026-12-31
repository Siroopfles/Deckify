import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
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
const mockGetDuckingState = vi.fn().mockResolvedValue({ is_ducked: false, effective_volume: 50, base_volume: 50, duck_reasons: [] });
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
const mockScrubDelta = vi.fn();
const mockScrubTo = vi.fn();
const mockToasterToast = vi.fn();

let capturedPluginFactory: (() => any) | null = null;
let lastOverlayProps: Record<string, any> | null = null;
let lastSilentBannerProps: Record<string, any> | null = null;

function normalizeMockStatus(raw: any) {
  if (!raw || typeof raw !== "object") return raw;
  const track =
    raw.track && typeof raw.track === "object"
      ? { name: "", artist: "", album: "", duration_ms: 0, ...raw.track }
      : raw.track ?? null;
  const track_meta =
    raw.track_meta && typeof raw.track_meta === "object"
      ? { name: "", artist: "", album: "", duration_ms: 0, ...raw.track_meta }
      : raw.track_meta;
  const isPlaying = Boolean(raw.is_playing);
  return {
    state: isPlaying ? "playing" : "idle",
    seq: 1,
    device_scope: "local",
    authenticated: true,
    librespot_running: true,
    play_state: isPlaying ? "playing" : null,
    position_ms: 0,
    is_playing: isPlaying,
    volume: null,
    ...raw,
    track,
    ...(track_meta !== undefined ? { track_meta } : {}),
  };
}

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
};

vi.mock("@decky/api", () => ({
  callable: (name: string) => rpcMap[name] ?? vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn(() => vi.fn()),
  removeEventListener: vi.fn(),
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
    Router: { MainRunningApp: { appid: 1091500, display_name: "Cyberpunk 2077" } },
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
vi.mock("./DeckifyOverlay", () => ({
  DeckifyOverlay: (props: Record<string, any>) => {
    lastOverlayProps = props;
    return <div data-testid="mock-overlay" data-visible={String(props.visible)} />;
  },
}));
vi.mock("./SilentBanner", () => ({
  SilentBanner: (props: Record<string, any>) => {
    lastSilentBannerProps = props;
    return (
      <div
        data-testid="mock-silent-banner"
        data-enabled={String(props.enabled)}
        data-position={String(props.position)}
      />
    );
  },
}));
vi.mock("../../shared/hooks/usePlaybackClock", () => ({
  usePlaybackClock: () => ({
    positionMs: 0,
    notifySeek: vi.fn(),
    scrubDelta: (...args: any[]) => mockScrubDelta(...args),
    scrubTo: (...args: any[]) => mockScrubTo(...args),
  }),
}));
vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, any>) => (
    <div data-testid="mock-deckify-image" data-src={props.src ?? ""} />
  ),
}));
vi.mock("qrcode.react", () => ({
  QRCodeSVG: () => <svg data-testid="mock-qr-svg" />,
}));

import { subscribeBanner, resetBannerBusForTests } from "../../core/bannerBus";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { imgMemoryCache } from "../../shared/components/imagePipeline";

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
  }
}

describe("DeckifyOverlayWrapper Phase 10 Gating & Modal Suppression (RTL)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    lastOverlayProps = null;
    lastSilentBannerProps = null;
    resetBannerBusForTests();
    imgMemoryCache.clear();
    mockGetStatus.mockResolvedValue(null);
    mockGetLyrics.mockResolvedValue({ ok: true, synced_lyrics: "[00:01.00]Line one" });
    (window as any).SteamClient = {
      GameSessions: {
        RegisterForAppLifetimeNotifications: mockRegisterForAppLifetime,
      },
      Input: {},
    };
  });

  afterEach(() => {
    resetBannerBusForTests();
    imgMemoryCache.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("gates get_lyrics on overlay_enabled && overlay_lyrics_enabled and deduplicates per track", async () => {
    await import("../../index");
    const { routerHook } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const WrapperComp = (routerHook.addGlobalComponent as any).mock.calls[0][1];

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "trk1", name: "Song A", artist: "Artist A", duration_ms: 180000 },
        is_playing: true,
        position_ms: 0,
        duration_ms: 180000,
        settings: { overlay_enabled: true, overlay_lyrics_enabled: false },
      }),
    );

    const { unmount } = render(<WrapperComp />);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(lastOverlayProps?.lyricsEnabled).toBe(false);
    expect(mockGetLyrics).not.toHaveBeenCalled();

    // Advance poll to trigger status refresh with overlay_lyrics_enabled: true
    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "trk1", name: "Song A", artist: "Artist A", duration_ms: 180000 },
        is_playing: true,
        position_ms: 4000,
        duration_ms: 180000,
        settings: {
          overlay_enabled: true,
          overlay_lyrics_enabled: true,
          overlay_autohide_duration_s: 9,
          overlay_lyrics_offset_ms: 200,
        },
      }),
    );
    await act(async () => {
      vi.advanceTimersByTime(4000);
      await flushMicrotasks();
    });

    expect(mockGetLyrics).toHaveBeenCalledTimes(1);
    expect(mockGetLyrics).toHaveBeenCalledWith("Song A", "Artist A", 180, 0, "trk1");
    expect(lastOverlayProps?.lyricsEnabled).toBe(true);
    expect(lastOverlayProps?.translationOverlayEnabled).toBe(false);
    expect(lastOverlayProps?.autoHideDurationMs).toBe(9000);
    expect(lastOverlayProps?.lyricsOffsetMs).toBe(200);
    expect(lastOverlayProps?.syncedLyrics).toEqual([{ time_ms: 1000, text: "Line one" }]);
    expect(lastOverlayProps?.lyricsLoaded).toBe(true);
    expect(lastOverlayProps?.visible).toBe(true);

    unmount();
    plugin.onDismount?.();
  });

  it("suppresses HUD visibility via modalOpenListeners while modal is open and restores on close (D-10)", async () => {
    await import("../../index");
    const { routerHook } = await import("@decky/api");
    const { showModal } = await import("@decky/ui");
    const plugin = capturedPluginFactory!();
    const WrapperComp = (routerHook.addGlobalComponent as any).mock.calls[0][1];

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "trk2", name: "Song B", artist: "Artist B", duration_ms: 120000 },
        is_playing: true,
        settings: { overlay_enabled: true, overlay_lyrics_enabled: false },
      }),
    );

    const { unmount } = render(<WrapperComp />);
    await act(async () => {
      await flushMicrotasks();
    });
    expect(lastOverlayProps?.visible).toBe(true);

    const routeCalls = (routerHook.addRoute as any).mock.calls;
    const RouteOpener = routeCalls[routeCalls.length - 1][1];
    render(<RouteOpener />);
    await act(async () => {
      vi.advanceTimersByTime(150);
      await flushMicrotasks();
    });

    expect(showModal).toHaveBeenCalledTimes(1);
    expect(lastOverlayProps?.visible).toBe(false);

    const modalEl = (showModal as any).mock.calls[0][0];
    act(() => {
      modalEl.props.closeModal();
    });
    expect(lastOverlayProps?.visible).toBe(true);

    unmount();
    plugin.onDismount?.();
  });

  it("preserves overlay_lyrics_enabled from settings_changed across partial get_status() polls", async () => {
    await import("../../index");
    const { addEventListener, routerHook } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const WrapperComp = (routerHook.addGlobalComponent as any).mock.calls[0][1];

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "trk1", name: "Song A", artist: "Artist A", duration_ms: 180000 },
        is_playing: true,
        settings: { overlay_enabled: true, overlay_lyrics_enabled: false },
      }),
    );

    const { unmount } = render(<WrapperComp />);
    await act(async () => {
      await flushMicrotasks();
    });

    const settingsChangedHandlers = (addEventListener as any).mock.calls
      .filter((c: any[]) => c[0] === "settings_changed")
      .map((c: any[]) => c[1]);
    expect(settingsChangedHandlers.length).toBeGreaterThan(0);

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "trk1", name: "Song A", artist: "Artist A", duration_ms: 180000 },
        is_playing: true,
        settings: { overlay_enabled: true },
      }),
    );

    act(() => {
      settingsChangedHandlers.forEach((handler: any) =>
        handler({ overlay_enabled: true, overlay_lyrics_enabled: true }),
      );
    });
    expect(lastOverlayProps?.lyricsEnabled).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(4000);
      await flushMicrotasks();
    });
    expect(lastOverlayProps?.lyricsEnabled).toBe(true);

    unmount();
    plugin.onDismount?.();
  });

  it("proxies track_metadata toast cover via get_image at 48x48 and respects toast_sound_enabled", async () => {
    mockToasterToast.mockClear();
    mockGetImage.mockClear();
    await import("../../index");
    const { addEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();

    const trackMetaCall = (addEventListener as any).mock.calls.find(
      (c: any[]) => c[0] === "track_metadata",
    );
    expect(trackMetaCall).toBeDefined();

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        settings: {
          toast_enabled: true,
          toast_sound_enabled: true,
          silent_banner_enabled: false,
        },
      }),
    );
    await trackMetaCall[1]({
      track_id: "trk-toast-1",
      name: "Toast Song",
      artist: "Toast Artist",
      artwork_url: "https://i.scdn.co/image/abc123",
    });

    expect(mockGetImage).toHaveBeenCalledWith("https://i.scdn.co/image/abc123");
    expect(mockToasterToast).toHaveBeenCalledTimes(1);
    const toastArg = mockToasterToast.mock.calls[0][0];
    expect(toastArg.sound).toBe(1);
    expect(toastArg.playSound).toBe(true);
    expect(toastArg.logo.type).toBe(DeckifyImage);
    expect(toastArg.logo.props.src).toBe("data:image/jpeg;base64,MOCKCOVER");
    expect(toastArg.logo.props.width).toBe(48);
    expect(toastArg.logo.props.height).toBe(48);

    plugin.onDismount?.();
  });

  it("always mounts SilentBanner when overlay_enabled is false while omitting Overlay", async () => {
    await import("../../index");
    const { routerHook } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const WrapperComp = (routerHook.addGlobalComponent as any).mock.calls[0][1];

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "trk-off-1", name: "Hidden HUD Track", artist: "Artist" },
        is_playing: true,
        settings: {
          overlay_enabled: false,
          toast_enabled: true,
          toast_sound_enabled: false,
          silent_banner_enabled: true,
          overlay_position: "top-right",
          silent_banner_position: "bottom-left",
        },
      }),
    );

    const { unmount } = render(<WrapperComp />);
    await act(async () => {
      await flushMicrotasks();
    });

    expect(screen.queryByTestId("mock-overlay")).toBeNull();
    expect(screen.getByTestId("mock-silent-banner")).toBeTruthy();
    expect(lastSilentBannerProps).toMatchObject({
      enabled: true,
      position: "bottom-left",
      hudVisible: false,
    });

    unmount();
    plugin.onDismount?.();
  });

  it("emits silent banner on track_metadata without calling toaster.toast when toast_sound_enabled is false", async () => {
    mockToasterToast.mockClear();
    mockGetImage.mockClear();
    await import("../../index");
    const { addEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();

    const received: any[] = [];
    const unsub = subscribeBanner((b) => received.push(b));
    const trackMetaCall = (addEventListener as any).mock.calls.find(
      (c: any[]) => c[0] === "track_metadata",
    );

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        settings: {
          toast_enabled: true,
          toast_sound_enabled: false,
          silent_banner_enabled: true,
        },
      }),
    );

    mockGetImage.mockImplementationOnce(() => new Promise(() => {}));
    await trackMetaCall[1]({
      track_id: "trk-silent-uncached",
      name: "Silent Uncached Song",
      artist: "Silent Artist",
      artwork_url: "https://i.scdn.co/image/silent-uncached",
    });

    expect(mockToasterToast).not.toHaveBeenCalled();
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      text: "Silent Uncached Song",
      secondaryText: "Silent Artist",
      tone: "accent",
      imageUrl: null,
    });

    imgMemoryCache.set("https://i.scdn.co/image/silent-cached", "data:image/jpeg;base64,CACHED");
    await trackMetaCall[1]({
      track_id: "trk-silent-cached",
      name: "Silent Cached Song",
      artist: "Cached Artist",
      artwork_url: "https://i.scdn.co/image/silent-cached",
    });

    expect(mockToasterToast).not.toHaveBeenCalled();
    expect(received).toHaveLength(2);
    expect(received[1]).toMatchObject({
      text: "Silent Cached Song",
      secondaryText: "Cached Artist",
      tone: "accent",
      imageUrl: "data:image/jpeg;base64,CACHED",
    });

    unsub();
    plugin.onDismount?.();
  });

  it("subscribes to lyrics_offset_changed, fetches offset, and cleans up listener on unmount", async () => {
    mockGetTrackLyricsOffset.mockResolvedValue({ ok: true, offset_ms: 450 });
    mockGetLyrics.mockResolvedValue({ ok: true, synced_lyrics: "[00:01.00]こんにちは" });
    await import("../../index");
    const { routerHook, addEventListener, removeEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const WrapperComp = (routerHook.addGlobalComponent as any).mock.calls[0][1];

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "trk-cjk", name: "Yoru ni Kakeru", artist: "YOASOBI", duration_ms: 258000 },
        is_playing: true,
        position_ms: 1000,
        duration_ms: 258000,
        settings: {
          overlay_enabled: true,
          overlay_lyrics_enabled: true,
          romanize_overlay_enabled: true,
          romanize_display_style: "romanized_only",
        },
      }),
    );

    const { unmount } = render(<WrapperComp />);
    await act(async () => {
      await flushMicrotasks();
    });

    expect(mockGetTrackLyricsOffset).toHaveBeenCalledWith("trk-cjk");
    expect(lastOverlayProps?.trackLyricsOffsetMs).toBe(450);
    expect(lastOverlayProps?.romanizeOverlayEnabled).toBe(true);
    expect(lastOverlayProps?.romanizeDisplayStyle).toBe("romanized_only");

    const offsetCalls = (addEventListener as any).mock.calls.filter(
      (c: any[]) => c[0] === "lyrics_offset_changed",
    );
    const offsetHandler = offsetCalls[offsetCalls.length - 1][1];
    act(() => {
      offsetHandler({ track_id: "other-trk", offset_ms: -900 });
    });
    expect(lastOverlayProps?.trackLyricsOffsetMs).toBe(450);

    act(() => {
      offsetHandler({ track_id: "trk-cjk", offset_ms: -300 });
    });
    expect(lastOverlayProps?.trackLyricsOffsetMs).toBe(-300);

    unmount();
    expect(removeEventListener).toHaveBeenCalledWith("lyrics_offset_changed", expect.anything());
    plugin.onDismount?.();
  });

  it("keeps Gamescope SetComposition(1) enabled when pocketModeActive is true even with no HUD banner visible", async () => {
    const mockSetComposition = vi.fn();
    (window as any).SteamClient = {
      ...(window as any).SteamClient,
      Window: { SetComposition: mockSetComposition },
    };

    await import("../../index");
    const { routerHook, addEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const WrapperComp = (routerHook.addGlobalComponent as any).mock.calls[0][1];

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: null,
        is_playing: false,
        settings: { overlay_enabled: false, silent_banner_enabled: false },
      }),
    );

    const { unmount } = render(<WrapperComp />);
    await act(async () => {
      await flushMicrotasks();
    });
    mockSetComposition.mockClear();

    const pocketCalls = (addEventListener as any).mock.calls.filter(
      (c: any[]) => c[0] === "pocket_mode_changed",
    );
    expect(pocketCalls.length).toBeGreaterThanOrEqual(1);
    const pocketHandler = pocketCalls[pocketCalls.length - 1][1];

    act(() => {
      pocketHandler({ active: true });
    });
    expect(mockSetComposition).toHaveBeenCalledWith(1, [], 0);

    act(() => {
      pocketHandler({ active: false });
    });
    expect(mockSetComposition).toHaveBeenCalledWith(0, [], 0);

    unmount();
    plugin.onDismount?.();
  });

  it("ignores stale get_lyrics rejection after switching to a newer track", async () => {
    let rejectFirst!: (err: Error) => void;
    const firstLyrics = new Promise((_resolve, reject) => {
      rejectFirst = reject;
    });
    mockGetLyrics
      .mockReturnValueOnce(firstLyrics)
      .mockResolvedValueOnce({ ok: true, synced_lyrics: "[00:01.00]Second song line" });

    await import("../../index");
    const { routerHook } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const WrapperComp = (routerHook.addGlobalComponent as any).mock.calls[0][1];

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "old-trk", name: "Old Song", artist: "Artist A", duration_ms: 180000 },
        is_playing: true,
        settings: { overlay_enabled: true, overlay_lyrics_enabled: true },
      }),
    );

    const { unmount } = render(<WrapperComp />);
    await act(async () => {
      await flushMicrotasks();
    });

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "new-trk", name: "New Song", artist: "Artist B", duration_ms: 180000 },
        is_playing: true,
        settings: { overlay_enabled: true, overlay_lyrics_enabled: true },
      }),
    );
    await act(async () => {
      vi.advanceTimersByTime(4000);
      await flushMicrotasks();
    });
    expect(lastOverlayProps?.syncedLyrics).toEqual([{ time_ms: 1000, text: "Second song line" }]);

    await act(async () => {
      rejectFirst(new Error("stale failure"));
      await flushMicrotasks();
    });
    expect(lastOverlayProps?.syncedLyrics).toEqual([{ time_ms: 1000, text: "Second song line" }]);

    unmount();
    plugin.onDismount?.();
  });

  it("matches tlyric translations onto syncedLyrics and passes translationOverlayEnabled", async () => {
    mockGetLyrics.mockResolvedValue({
      ok: true,
      synced_lyrics: "[00:01.00]Bonjour",
      tlyric: "[00:01.00]Hello",
    });
    await import("../../index");
    const { routerHook } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const WrapperComp = (routerHook.addGlobalComponent as any).mock.calls[0][1];

    mockGetStatus.mockResolvedValue(
      normalizeMockStatus({
        track: { track_id: "trk-tr-1", name: "Translated Track", artist: "Artist", duration_ms: 180500 },
        duration_ms: 180500,
        is_playing: true,
        settings: {
          overlay_enabled: true,
          overlay_lyrics_enabled: true,
          overlay_lyrics_translation_enabled: true,
        },
      }),
    );

    const { unmount } = render(<WrapperComp />);
    await act(async () => {
      vi.advanceTimersByTime(4000);
      await flushMicrotasks();
    });

    expect(mockGetLyrics).toHaveBeenLastCalledWith("Translated Track", "Artist", 181, 0, "trk-tr-1");
    expect(lastOverlayProps?.translationOverlayEnabled).toBe(true);
    expect(lastOverlayProps?.syncedLyrics).toEqual([
      { time_ms: 1000, text: "Bonjour", translation: "Hello" },
    ]);

    unmount();
    plugin.onDismount?.();
  });
});
