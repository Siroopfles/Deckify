import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { setStrictValidationOverride } from "../../core/rpcClient";
import { setUiLanguage } from "../../i18n";

setStrictValidationOverride(false);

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

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "handle_app_lifetime_event") return (...args: any[]) => mockHandleAppLifetimeEvent(...args);
    if (name === "trigger_ducking") return (...args: any[]) => mockTriggerDucking(...args);
    if (name === "get_status") return (...args: any[]) => mockGetStatus(...args);
    if (name === "get_auth_status") return (...args: any[]) => mockGetAuthStatus(...args);
    if (name === "get_devices") return (...args: any[]) => mockGetDevices(...args);
    if (name === "get_ducking_state") return (...args: any[]) => mockGetDuckingState(...args);
    if (name === "bind_current_music_to_game") return (...args: any[]) => mockBindCurrentMusicToGame(...args);
    if (name === "quick_play_pinned") return (...args: any[]) => mockQuickPlayPinned(...args);
    if (name === "get_lyrics") return (...args: any[]) => mockGetLyrics(...args);
    if (name === "set_setting") return (...args: any[]) => mockSetSetting(...args);
    if (name === "get_image") return (...args: any[]) => mockGetImage(...args);
    if (name === "restore_bookmark") return (...args: any[]) => mockRestoreBookmark(...args);
    if (name === "dismiss_bookmark") return (...args: any[]) => mockDismissBookmark(...args);
    if (name === "control_playback") return (...args: any[]) => mockControlPlayback(...args);
    if (name === "set_volume") return (...args: any[]) => mockSetVolume(...args);
    if (name === "toggle_like_track") return (...args: any[]) => mockToggleLike(...args);
    if (name === "get_track_lyrics_offset") return (...args: any[]) => mockGetTrackLyricsOffset(...args);
    if (name === "set_playback_speed") return (...args: any[]) => mockSetPlaybackSpeed(...args);
    if (name === "set_travel_mode") return (...args: any[]) => mockSetTravelMode(...args);
    return vi.fn().mockResolvedValue({ ok: true });
  },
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

vi.mock("@decky/ui", () => ({
  PanelSection: ({ children }: any) => ({ type: "PanelSection", props: { children } }),
  PanelSectionRow: ({ children }: any) => ({ type: "PanelSectionRow", props: { children } }),
  ToggleField: (props: any) => ({ type: "ToggleField", props }),
  Field: (props: any) => ({ type: "Field", props }),
  DropdownItem: (props: any) => ({ type: "DropdownItem", props }),
  ButtonItem: ({ children, ...props }: any) => ({ type: "ButtonItem", props: { children, ...props } }),
  SliderField: (props: any) => ({ type: "SliderField", props }),
  Focusable: ({ children, ...props }: any) => ({ type: "Focusable", props: { children, ...props } }),
  DialogButton: ({ children, ...props }: any) => ({ type: "DialogButton", props: { children, ...props } }),
  Navigation: { Navigate: vi.fn() },
  Router: { MainRunningApp: { appid: 1091500, display_name: "Cyberpunk 2077" } },
  showModal: vi.fn(),
  staticClasses: { Title: "Title" },
}));

vi.mock("../../core/steamMenu", () => ({
  registerSteamMenu: vi.fn(() => vi.fn()),
  getMenuPosition: vi.fn(() => 3),
  setMenuPosition: vi.fn((pos: number) => pos),
}));
vi.mock("../modal/DeckifyExpandedModal", () => ({ DeckifyExpandedModal: () => ({ type: "Modal", props: {} }) }));
vi.mock("./DeckifyOverlay", () => ({ DeckifyOverlay: (props: any) => ({ type: "Overlay", props }) }));
vi.mock("../../shared/hooks/usePlaybackClock", () => ({
  usePlaybackClock: () => ({
    positionMs: 0,
    notifySeek: vi.fn(),
    scrubDelta: (...args: any[]) => mockScrubDelta(...args),
    scrubTo: (...args: any[]) => mockScrubTo(...args),
  }),
}));
vi.mock("../../shared/components/InteractiveRow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../shared/components/InteractiveRow")>();
  return {
    ...actual,
    formatMs: (ms: number) => String(ms),
  };
});
vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: any) => ({ type: "DeckifyImage", props }),
}));
vi.mock("react-icons/fa", () => {
  const Icon = () => ({ type: "Icon", props: {} });
  return {
    FaMusic: Icon,
    FaSpotify: Icon,
    FaPlay: Icon,
    FaPause: Icon,
    FaStepBackward: Icon,
    FaStepForward: Icon,
    FaRandom: Icon,
    FaRedo: Icon,
    FaHeart: Icon,
    FaRegHeart: Icon,
    FaPlus: Icon,
    FaCompactDisc: Icon,
    FaChevronDown: Icon,
    FaChevronRight: Icon,
    FaMoon: Icon,
  };
});
vi.mock("qrcode.react", () => ({ QRCodeSVG: () => ({ type: "QRCodeSVG", props: {} }) }));

vi.mock("react/jsx-dev-runtime", () => ({
  Fragment: "Fragment",
  jsxDEV: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

vi.mock("react/jsx-runtime", () => ({
  Fragment: "Fragment",
  jsx: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));

let hookValues: any[] = [];
let hookIdx = 0;
// Slots are shared across components rendered in one test (QAM content and
// the overlay wrapper both restart at hookIdx 0), so a slot's kind can
// change between renders. Track ref slots explicitly: since the 47-02-GAP
// QAM hooks (pendingClientId) shifted QAM state slots, the activeGameAppId
// state (1091500) otherwise lands on the wrapper's activeUriRef slot and
// useRef returns the number instead of a { current } object.
let refSlots = new Set<number>();
let effectCleanups: Array<() => void> = [];
function resetHooks() {
  hookValues = [];
  hookIdx = 0;
  refSlots = new Set();
  effectCleanups = [];
}

vi.mock("react", () => ({
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  Component: class {
    props: any;
    state: any;
    constructor(props: any) {
      this.props = props;
      this.state = {};
    }
    setState() {}
  },
  useState: (init: any) => {
    const i = hookIdx++;
    if (!(i in hookValues) || refSlots.has(i)) {
      refSlots.delete(i);
      hookValues[i] = typeof init === "function" ? init() : init;
    }
    const setter = (val: any) => {
      hookValues[i] = typeof val === "function" ? val(hookValues[i]) : val;
    };
    return [hookValues[i], setter];
  },
  useRef: (init: any) => {
    const i = hookIdx++;
    if (!refSlots.has(i)) {
      refSlots.add(i);
      hookValues[i] = { current: init };
    }
    return hookValues[i];
  },
  useEffect: (fn: any) => {
    if (hookIdx === 0) return;
    const cleanup = fn();
    if (typeof cleanup === "function") {
      effectCleanups.push(cleanup);
    }
  },
  useCallback: (fn: any) => fn,
}));

import { subscribeBanner, resetBannerBusForTests } from "../../core/bannerBus";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { imgMemoryCache } from "../../shared/components/imagePipeline";
import { DeckifyOverlay } from "./DeckifyOverlay";
import { SilentBanner } from "./SilentBanner";

function findWrapperChild(wrapperTree: any, typeTarget: "Overlay" | "SilentBanner"): any {
  const children = wrapperTree?.props?.children;
  const list = Array.isArray(children) ? children : children ? [children] : [];
  for (const child of list) {
    if (!child || typeof child !== "object") continue;
    if (
      typeTarget === "Overlay" &&
      (child.type === DeckifyOverlay || child.type?.name === "DeckifyOverlay" || child.type === "Overlay")
    ) {
      return child;
    }
    if (
      typeTarget === "SilentBanner" &&
      (child.type === SilentBanner || child.type?.name === "SilentBanner" || child.type === "SilentBanner")
    ) {
      return child;
    }
  }
  return undefined;
}

function flattenNodes(node: any): any[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(flattenNodes);
  let resolved = node;
  if (typeof node.type === "function") {
    if (node.type.prototype && typeof node.type.prototype.render === "function") {
      const inst = new node.type(node.props || {});
      resolved = inst.render();
    } else {
      resolved = node.type(node.props || {});
    }
  }
  if (!resolved || typeof resolved !== "object") return [];
  const children = resolved.props?.children;
  return [resolved, ...flattenNodes(children)];
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}


describe("src/index.tsx DeckifyOverlayWrapper Phase 10 Gating & Modal Suppression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    resetHooks();
    resetBannerBusForTests();
    imgMemoryCache.clear();
    mockGetStatus.mockResolvedValue(null);
    mockGetLyrics.mockResolvedValue({ ok: true, synced_lyrics: "[00:01.00]Line one" });
    (globalThis as any).window = {
      SteamClient: {
        GameSessions: {
          RegisterForAppLifetimeNotifications: mockRegisterForAppLifetime,
        },
        Input: {},
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
  });

  afterEach(() => {
    resetBannerBusForTests();
    imgMemoryCache.clear();
    vi.useRealTimers();
  });

  it("gates get_lyrics on overlay_enabled && overlay_lyrics_enabled and deduplicates per track", async () => {
    await import("../../index");
    const { routerHook } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const wrapperFactory = (routerHook.addGlobalComponent as any).mock.calls[0][1];
    const renderWrapper = () => {
      hookIdx = 0;
      const el = wrapperFactory();
      return el.type(el.props || {});
    };

    // Case 1: overlay_enabled=true, overlay_lyrics_enabled=false -> no get_lyrics
    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      track: { track_id: "trk1", name: "Song A", artist: "Artist A", duration_ms: 180000 },
      is_playing: true,
      position_ms: 0,
      duration_ms: 180000,
      settings: { overlay_enabled: true, overlay_lyrics_enabled: false },
    }));
    renderWrapper();
    await Promise.resolve();
    await Promise.resolve();
    const overlayOff = findWrapperChild(renderWrapper(), "Overlay");
    expect(overlayOff.props.lyricsEnabled).toBe(false);
    expect(mockGetLyrics).not.toHaveBeenCalled();

    // Case 2: enable overlay_lyrics_enabled=true -> calls get_lyrics once, deduplicates across re-renders/polls
    mockGetStatus.mockResolvedValue(normalizeMockStatus({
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
    }));
    renderWrapper();
    await Promise.resolve();
    await Promise.resolve();
    const overlayOn1 = findWrapperChild(renderWrapper(), "Overlay");
    await Promise.resolve();
    await Promise.resolve();
    const overlayOn2 = findWrapperChild(renderWrapper(), "Overlay");

    expect(mockGetLyrics).toHaveBeenCalledTimes(1);
    expect(mockGetLyrics).toHaveBeenCalledWith("Song A", "Artist A", 180000, 0, "trk1");
    expect(overlayOn2.props.lyricsEnabled).toBe(true);
    expect(overlayOn2.props.autoHideDurationMs).toBe(9000);
    expect(overlayOn2.props.lyricsOffsetMs).toBe(200);
    expect(overlayOn2.props.syncedLyrics).toEqual([{ time_ms: 1000, text: "Line one" }]);
    expect(overlayOn2.props.lyricsLoaded).toBe(true);
    expect(overlayOn1.props.visible).toBe(true);

    plugin.onDismount?.();
  });

  it("suppresses HUD visibility via modalOpenListeners while modal is open and restores on close (D-10)", async () => {
    await import("../../index");
    const { routerHook } = await import("@decky/api");
    const { showModal } = await import("@decky/ui");
    const plugin = capturedPluginFactory!();
    const wrapperFactory = (routerHook.addGlobalComponent as any).mock.calls[0][1];
    const renderWrapper = () => {
      hookIdx = 0;
      const el = wrapperFactory();
      return el.type(el.props || {});
    };

    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      track: { track_id: "trk2", name: "Song B", artist: "Artist B", duration_ms: 120000 },
      is_playing: true,
      settings: { overlay_enabled: true, overlay_lyrics_enabled: false },
    }));

    renderWrapper();
    await Promise.resolve();
    await Promise.resolve();
    expect(findWrapperChild(renderWrapper(), "Overlay").props.visible).toBe(true);

    // Open expanded modal via DeckifyRouteOpener
    const routeCalls = (routerHook.addRoute as any).mock.calls;
    const RouteOpener = routeCalls[routeCalls.length - 1][1];
    RouteOpener({});
    vi.advanceTimersByTime(100);

    expect(showModal).toHaveBeenCalledTimes(1);
    expect(findWrapperChild(renderWrapper(), "Overlay").props.visible).toBe(false);

    // Close modal via closeModal prop passed to DeckifyExpandedModal
    const modalEl = (showModal as any).mock.calls[0][0];
    modalEl.props.closeModal();
    expect(findWrapperChild(renderWrapper(), "Overlay").props.visible).toBe(true);

    plugin.onDismount?.();
  });

  it("renders Overlay Lyrics ToggleField in QAM when overlay_enabled is true and persists overlay_lyrics_enabled", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    const settingsIdx = hookValues.findIndex(
      (v) => v && typeof v === "object" && "audio_backend" in v
    );
    expect(settingsIdx).toBeGreaterThanOrEqual(0);
    hookValues[settingsIdx] = {
      ...hookValues[settingsIdx],
      overlay_enabled: true,
      overlay_lyrics_enabled: false,
      overlay_autohide_duration_s: 10,
    };

    const nodes = flattenNodes(renderContent());
    const autoHideToggle = nodes.find(
      (n) => n.type === "ToggleField" && n.props?.label === "Auto-Hide Overlay (10s)"
    );
    const overlayLyricsToggle = nodes.find(
      (n) => n.type === "ToggleField" && n.props?.label === "Overlay Lyrics"
    );
    expect(autoHideToggle).toBeDefined();
    expect(overlayLyricsToggle).toBeDefined();
    expect(overlayLyricsToggle.props.checked).toBe(false);

    // QAM must stay compact (no duration or latency sliders)
    const sliders = nodes.filter((n) => n.type === "SliderField");
    expect(
      sliders.some(
        (s) =>
          s.props?.label === "Auto-Hide Duration (Seconds)" ||
          s.props?.label === "Lyrics Latency Offset (ms)"
      )
    ).toBe(false);

    await overlayLyricsToggle.props.onChange(true);
    expect(mockSetSetting).toHaveBeenCalledWith("overlay_lyrics_enabled", true);

    plugin.onDismount?.();
  });

  it("preserves overlay_lyrics_enabled from settings_changed across subsequent partial get_status() polls", async () => {
    await import("../../index");
    const { addEventListener, routerHook } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const wrapperFactory = (routerHook.addGlobalComponent as any).mock.calls[0][1];
    const renderWrapper = () => {
      hookIdx = 0;
      const el = wrapperFactory();
      return el.type(el.props || {});
    };

    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      track: { track_id: "trk1", name: "Song A", artist: "Artist A", duration_ms: 180000 },
      is_playing: true,
      settings: { overlay_enabled: true, overlay_lyrics_enabled: false },
    }));

    renderWrapper();
    await Promise.resolve();
    await Promise.resolve();

    const settingsChangedHandlers = (addEventListener as any).mock.calls
      .filter((c: any[]) => c[0] === "settings_changed")
      .map((c: any[]) => c[1]);
    expect(settingsChangedHandlers.length).toBeGreaterThan(0);

    // Simulate a subsequent 4s poll whose settings payload omits overlay_lyrics_enabled
    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      track: { track_id: "trk1", name: "Song A", artist: "Artist A", duration_ms: 180000 },
      is_playing: true,
      settings: { overlay_enabled: true },
    }));

    // Simulate settings_changed event enabling overlay_lyrics_enabled
    settingsChangedHandlers.forEach((handler: any) =>
      handler({ overlay_enabled: true, overlay_lyrics_enabled: true })
    );
    expect(findWrapperChild(renderWrapper(), "Overlay").props.lyricsEnabled).toBe(true);

    vi.advanceTimersByTime(4000);
    await Promise.resolve();
    await Promise.resolve();

    expect(findWrapperChild(renderWrapper(), "Overlay").props.lyricsEnabled).toBe(true);

    plugin.onDismount?.();
  });

  it("proxies track_metadata toast cover via get_image at 48x48 and respects toast_sound_enabled", async () => {
    mockToasterToast.mockClear();
    mockGetImage.mockClear();
    await import("../../index");
    const { addEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();

    const trackMetaCall = (addEventListener as any).mock.calls.find(
      (c: any[]) => c[0] === "track_metadata"
    );
    expect(trackMetaCall).toBeDefined();
    const trackMetaHandler = trackMetaCall[1];

    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      settings: {
        toast_enabled: true,
        toast_sound_enabled: true,
        silent_banner_enabled: false,
      },
    }));
    await trackMetaHandler({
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
    expect(toastArg.logo.props.style).toMatchObject({ width: 48, height: 48, objectFit: "cover" });

    plugin.onDismount?.();
  });

  it("always mounts SilentBanner even when overlay_enabled is false while omitting Overlay (TOAST-01, D-01, D-05)", async () => {
    await import("../../index");
    const { routerHook } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const wrapperFactory = (routerHook.addGlobalComponent as any).mock.calls[0][1];
    const renderWrapper = () => {
      hookIdx = 0;
      const el = wrapperFactory();
      return el.type(el.props || {});
    };

    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      track: { track_id: "trk-off-1", name: "Hidden HUD Track", artist: "Artist" },
      is_playing: true,
      settings: {
        overlay_enabled: false,
        toast_enabled: true,
        toast_sound_enabled: false,
        silent_banner_enabled: true,
        overlay_position: "top-right",
      },
    }));

    renderWrapper();
    await Promise.resolve();
    await Promise.resolve();
    const wrapperTree = renderWrapper();

    expect(findWrapperChild(wrapperTree, "Overlay")).toBeUndefined();
    const bannerEl = findWrapperChild(wrapperTree, "SilentBanner");
    expect(bannerEl).toBeDefined();
    expect(bannerEl.props).toMatchObject({
      enabled: true,
      position: "top-right",
      hudVisible: false,
    });

    // silent_banner_position takes precedence over overlay_position even when overlay_enabled is false
    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      track: { track_id: "trk-off-2", name: "Hidden HUD Track 2", artist: "Artist" },
      is_playing: true,
      settings: {
        overlay_enabled: false,
        toast_enabled: true,
        toast_sound_enabled: false,
        silent_banner_enabled: true,
        overlay_position: "top-right",
        silent_banner_position: "bottom-left",
      },
    }));
    renderWrapper();
    await Promise.resolve();
    await Promise.resolve();
    const bannerElCustomPos = findWrapperChild(renderWrapper(), "SilentBanner");
    expect(bannerElCustomPos).toBeDefined();
    expect(bannerElCustomPos.props.position).toBe("bottom-left");

    plugin.onDismount?.();
  });

  it("emits silent banner on track_metadata without awaiting get_image or calling toaster.toast when toast_sound_enabled is false (TOAST-01, D-04)", async () => {
    mockToasterToast.mockClear();
    mockGetImage.mockClear();
    await import("../../index");
    const { addEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();

    const received: any[] = [];
    const unsub = subscribeBanner((b) => received.push(b));

    const trackMetaCall = (addEventListener as any).mock.calls.find(
      (c: any[]) => c[0] === "track_metadata"
    );
    expect(trackMetaCall).toBeDefined();
    const trackMetaHandler = trackMetaCall[1];

    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      settings: {
        toast_enabled: true,
        toast_sound_enabled: false,
        silent_banner_enabled: true,
      },
    }));

    // Uncached cover: get_image stays unresolved; banner still emits immediately with imageUrl: null
    mockGetImage.mockImplementationOnce(() => new Promise(() => {}));
    await trackMetaHandler({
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

    // Cached cover in imgMemoryCache: banner emits synchronously with cached data URL
    imgMemoryCache.set("https://i.scdn.co/image/silent-cached", "data:image/jpeg;base64,CACHED");
    await trackMetaHandler({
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

  it("keeps SilentBanner mounted for D-11 chord confirmations when toast_enabled is false while suppressing track_metadata notifications (D-01, D-11)", async () => {
    mockToasterToast.mockClear();
    let onButtonDown: ((btn: number) => void) | null = null;
    (globalThis as any).window.FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
            onButtonDown = cb;
            return vi.fn();
          },
          RegisterForGamepadButtonUp: vi.fn(() => vi.fn()),
        },
      ],
    };

    await import("../../index");
    const { addEventListener, routerHook } = await import("@decky/api");
    const plugin = capturedPluginFactory!();

    const wrapperFactory = (routerHook.addGlobalComponent as any).mock.calls[0][1];
    const renderWrapper = () => {
      hookIdx = 0;
      const el = wrapperFactory();
      return el.type(el.props || {});
    };

    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      settings: {
        overlay_enabled: false,
        toast_enabled: false,
        toast_sound_enabled: false,
        silent_banner_enabled: true,
        gamepad_chord_bindings: { next: [23, 12] },
      },
    }));

    renderWrapper();
    await Promise.resolve();
    await Promise.resolve();
    const bannerEl = findWrapperChild(renderWrapper(), "SilentBanner");
    expect(bannerEl).toBeDefined();
    expect(bannerEl.props.enabled).toBe(true);

    const received: any[] = [];
    const unsub = subscribeBanner((b) => received.push(b));
    const trackMetaCall = (addEventListener as any).mock.calls.find(
      (c: any[]) => c[0] === "track_metadata"
    );
    await trackMetaCall[1]({
      track_id: "trk-muted-1",
      name: "Suppressed Track",
      artist: "Artist",
    });

    expect(received).toHaveLength(0);
    expect(mockToasterToast).not.toHaveBeenCalled();

    expect(onButtonDown).toBeTypeOf("function");
    onButtonDown!(23);
    onButtonDown!(12);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      text: "⏭ Next",
      tone: "accent",
    });
    expect(mockToasterToast).not.toHaveBeenCalled();

    unsub();
    plugin.onDismount?.();
  });
});


describe("Phase 23: DeckifyOverlayWrapper Lyrics Offset & Romanization (LYRICS-01, LYRICS-02)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetHooks();
    resetBannerBusForTests();
    mockGetTrackLyricsOffset.mockResolvedValue({ ok: true, offset_ms: 450 });
    mockGetLyrics.mockResolvedValue({ ok: true, synced_lyrics: "[00:01.00]こんにちは" });
  });

  afterEach(() => {
    while (effectCleanups.length > 0) {
      const cleanup = effectCleanups.pop();
      try {
        cleanup?.();
      } catch { /* test harness: ignore cleanup errors */ }
    }
    resetBannerBusForTests();
  });

  it("subscribes to lyrics_offset_changed, fetches get_track_lyrics_offset, passes trackId to get_lyrics, and forwards romanization props", async () => {
    await import("../../index");
    const { routerHook, addEventListener, removeEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const wrapperCalls = (routerHook.addGlobalComponent as any).mock.calls;
    const wrapperFactory = wrapperCalls[wrapperCalls.length - 1][1];

    const renderWrapper = () => {
      hookIdx = 0;
      const el = wrapperFactory();
      return el.type(el.props || {});
    };

    mockGetStatus.mockResolvedValue(normalizeMockStatus({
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
    }));

    renderWrapper();
    await flushMicrotasks();
    await flushMicrotasks();
    renderWrapper();
    await flushMicrotasks();
    await flushMicrotasks();

    expect(mockGetTrackLyricsOffset).toHaveBeenCalledWith("trk-cjk");
    expect(mockGetLyrics).toHaveBeenCalledWith("Yoru ni Kakeru", "YOASOBI", 258000, 0, "trk-cjk");

    let overlay = findWrapperChild(renderWrapper(), "Overlay");
    expect(overlay.props.trackLyricsOffsetMs).toBe(450);
    expect(overlay.props.romanizeOverlayEnabled).toBe(true);
    expect(overlay.props.romanizeDisplayStyle).toBe("romanized_only");

    const offsetCalls = (addEventListener as any).mock.calls.filter(
      (c: any[]) => c[0] === "lyrics_offset_changed"
    );
    expect(offsetCalls.length).toBeGreaterThanOrEqual(1);
    const offsetHandler = offsetCalls[offsetCalls.length - 1][1];

    // Matching track_id updates trackLyricsOffsetMs; mismatched track_id is ignored
    offsetHandler({ track_id: "other-trk", offset_ms: -900 });
    overlay = findWrapperChild(renderWrapper(), "Overlay");
    expect(overlay.props.trackLyricsOffsetMs).toBe(450);

    offsetHandler({ track_id: "trk-cjk", offset_ms: -300 });
    overlay = findWrapperChild(renderWrapper(), "Overlay");
    expect(overlay.props.trackLyricsOffsetMs).toBe(-300);

    while (effectCleanups.length > 0) {
      effectCleanups.pop()?.();
    }
    expect(removeEventListener).toHaveBeenCalledWith("lyrics_offset_changed", expect.anything());
    plugin.onDismount?.();
  });

  it("keeps Gamescope SetComposition(1) enabled when pocketModeActive is true even with no HUD banner visible (APP-08)", async () => {
    const mockSetComposition = vi.fn();
    (globalThis as any).window.SteamClient = {
      ...(globalThis as any).window.SteamClient,
      Window: { SetComposition: mockSetComposition },
    };

    await import("../../index");
    const { routerHook, addEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();
    const wrapperCalls = (routerHook.addGlobalComponent as any).mock.calls;
    const wrapperFactory = wrapperCalls[wrapperCalls.length - 1][1];

    const renderWrapper = () => {
      hookIdx = 0;
      const el = wrapperFactory();
      return el.type(el.props || {});
    };

    mockGetStatus.mockResolvedValue(normalizeMockStatus({
      track: null,
      is_playing: false,
      settings: { overlay_enabled: false, silent_banner_enabled: false },
    }));

    renderWrapper();
    await flushMicrotasks();
    mockSetComposition.mockClear();

    const pocketChangedCalls = (addEventListener as any).mock.calls.filter(
      (c: any[]) => c[0] === "pocket_mode_changed",
    );
    expect(pocketChangedCalls.length).toBeGreaterThanOrEqual(1);
    const pocketChangedHandler = pocketChangedCalls[pocketChangedCalls.length - 1][1];

    pocketChangedHandler({ active: true });
    renderWrapper();

    expect(mockSetComposition).toHaveBeenCalledWith(1, [], 0);

    pocketChangedHandler({ active: false });
    renderWrapper();
    expect(mockSetComposition).toHaveBeenCalledWith(0, [], 0);

    while (effectCleanups.length > 0) {
      effectCleanups.pop()?.();
    }
    plugin.onDismount?.();
  });
});

