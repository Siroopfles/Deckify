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
const mockGetFeatureStatuses = vi.fn().mockResolvedValue({ ok: true, features: [] });
const mockScrubDelta = vi.fn();
const mockScrubTo = vi.fn();
const mockToasterToast = vi.fn();

let capturedPluginFactory: (() => any) | null = null;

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
    if (name === "get_feature_statuses") return (...args: any[]) => mockGetFeatureStatuses(...args);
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
vi.mock("../overlay/DeckifyOverlay", () => ({ DeckifyOverlay: (props: any) => ({ type: "Overlay", props }) }));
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
    FaMicrophone: Icon,
    FaMicrophoneSlash: Icon,
    FaStop: Icon,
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
let effectCleanups: Array<() => void> = [];
let memoValues: Array<{ value: any; deps?: readonly unknown[] }> = [];
let memoIdx = 0;
let cbValues: Array<{ fn: any; deps?: readonly unknown[] }> = [];
let cbIdx = 0;
let trackCallbacksInTest = false;
function resetHooks() {
  hookValues = [];
  hookIdx = 0;
  effectCleanups = [];
  memoValues = [];
  memoIdx = 0;
  cbValues = [];
  cbIdx = 0;
  trackCallbacksInTest = false;
}
function depsEqual(prev?: readonly unknown[], next?: readonly unknown[]): boolean {
  if (!prev || !next || prev.length !== next.length) return false;
  return prev.every((item, i) => Object.is(item, next[i]));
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
    if (!(i in hookValues)) {
      hookValues[i] = typeof init === "function" ? init() : init;
    }
    const setter = (val: any) => {
      hookValues[i] = typeof val === "function" ? val(hookValues[i]) : val;
    };
    return [hookValues[i], setter];
  },
  useRef: (init: any) => {
    const i = hookIdx++;
    if (!(i in hookValues)) {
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
  useCallback: (fn: any, deps?: readonly unknown[]) => {
    if (!trackCallbacksInTest) return fn;
    const i = cbIdx++;
    const prev = cbValues[i];
    if (prev && depsEqual(prev.deps, deps)) {
      return prev.fn;
    }
    cbValues[i] = { fn, deps };
    return fn;
  },
  useMemo: (fn: any, deps?: readonly unknown[]) => {
    if (!trackCallbacksInTest) return fn();
    const i = memoIdx++;
    const prev = memoValues[i];
    if (prev && depsEqual(prev.deps, deps)) {
      return prev.value;
    }
    const value = fn();
    memoValues[i] = { value, deps };
    return value;
  },
}));

import { syncThemeFromState, resetThemeBusForTest } from "../../core/themeBus";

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

function textContent(node: any): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  if (typeof node === "object" && node.props) return textContent(node.props.children);
  return "";
}


async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}


describe("src/index.tsx GameSessions AppLifetime & QAM Pinned Playlists", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetHooks();
    mockGetStatus.mockResolvedValue(null);
    mockGetDevices.mockResolvedValue({ ok: true, devices: [] });
    mockQuickPlayPinned.mockResolvedValue({ ok: true });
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

  it("seeds running appId from Router.MainRunningApp and registers on SteamClient.GameSessions", async () => {
    await import("../../index");
    expect(capturedPluginFactory).toBeTypeOf("function");

    const plugin = capturedPluginFactory!();
    expect(mockHandleAppLifetimeEvent).toHaveBeenCalledWith(1091500, true);
    expect(mockRegisterForAppLifetime).toHaveBeenCalledTimes(1);

    const lifecycleCb = mockRegisterForAppLifetime.mock.calls[0][0];
    await lifecycleCb({ unAppID: 440, bRunning: true });
    expect(mockHandleAppLifetimeEvent).toHaveBeenCalledWith(440, true);

    plugin.onDismount?.();
  });

  it("delays backendTriggerDucking(false, 'game') for 3000ms on game exit and cancels if relaunched", async () => {
    vi.useFakeTimers();
    try {
      await import("../../index");
      const plugin = capturedPluginFactory!();
      const lifecycleCb = mockRegisterForAppLifetime.mock.calls[0][0];

      await lifecycleCb({ unAppID: 440, bRunning: true });
      mockHandleAppLifetimeEvent.mockClear();
      mockTriggerDucking.mockClear();

      await lifecycleCb({ unAppID: 440, bRunning: false });
      expect(mockHandleAppLifetimeEvent).toHaveBeenCalledWith(440, false);
      expect(mockTriggerDucking).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(2999);
      expect(mockTriggerDucking).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(mockTriggerDucking).toHaveBeenCalledWith(false, "game");

      mockTriggerDucking.mockClear();
      await lifecycleCb({ unAppID: 440, bRunning: true });
      await lifecycleCb({ unAppID: 440, bRunning: false });
      await vi.advanceTimersByTimeAsync(1500);
      await lifecycleCb({ unAppID: 440, bRunning: true });
      await vi.advanceTimersByTimeAsync(3000);
      expect(mockTriggerDucking).not.toHaveBeenCalled();

      plugin.onDismount?.();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hides pinned pills strip when 0 items are pinned", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    const tree = renderContent();
    const nodes = flattenNodes(tree);
    const horizontalStrips = nodes.filter(
      (n) => n.type === "Focusable" && n.props?.["flow-children"] === "horizontal" && n.props?.style?.overflowX === "auto"
    );
    expect(horizontalStrips.length).toBe(0);
    plugin.onDismount?.();
  });

  it("renders 1-4 pinned pills inside horizontal Focusable with DeckifyImage and ellipsis truncation", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    // Initial render initializes state hooks
    renderContent();
    // Inject trackMeta (hook 5), contextUri (hook 18), settings (hook 20) via status simulation:
    const pinned = [
      { uri: "spotify:playlist:1", name: "Very Long Playlist Name That Truncates", type: "playlist", image_url: "https://i.scdn.co/1.jpg" },
      { uri: "spotify:album:2", name: "Album Two", type: "album", image_url: null },
      { uri: "spotify:collection:tracks", name: "Liked Songs", type: "liked_songs", image_url: null },
      { uri: "spotify:playlist:4", name: "Fourth Mix", type: "playlist", image_url: "https://i.scdn.co/4.jpg" },
    ];
    const settingsIdx = hookValues.findIndex((v) => v && typeof v === "object" && "audio_backend" in v);
    expect(settingsIdx).toBeGreaterThan(-1);
    hookValues[settingsIdx] = { ...hookValues[settingsIdx], pinned_playlists: pinned };

    const tree = renderContent();
    const nodes = flattenNodes(tree);
    const strip = nodes.find(
      (n) => n.type === "Focusable" && n.props?.["flow-children"] === "horizontal" && n.props?.style?.flexWrap === "wrap"
    );
    expect(strip).toBeDefined();
    expect(strip.props.style.padding).toBe("2px 2px");
    expect(strip.props.style.maxWidth).toBe("100%");
    expect(strip.props.style.boxSizing).toBe("border-box");

    const pills = flattenNodes(strip).filter((n) => n.props?.["data-deckify-pinned-pill"] === "true");
    expect(pills.length).toBe(4);
    expect(pills.map((p) => textContent(p))).toEqual([
      "Very Long Playlist Name That Truncates",
      "Album Two",
      "Liked Songs",
      "Fourth Mix",
    ]);

    const images = flattenNodes(strip).filter((n) => n.type === "DeckifyImage");
    expect(images.length).toBe(4);
    expect(images[0].props.src).toBe("https://i.scdn.co/1.jpg");
    expect(images[0].props.width).toBe(18);
    expect(images[0].props.height).toBe(18);

    // No raw <img> tags for i.scdn.co
    const rawImgs = flattenNodes(strip).filter((n) => n.type === "img");
    expect(rawImgs.length).toBe(0);

    const labelSpan = flattenNodes(pills[0]).find((n) => n.type === "span");
    expect(labelSpan.props.style.textOverflow).toBe("ellipsis");
    expect(labelSpan.props.style.whiteSpace).toBe("nowrap");
    expect(pills[0].props.style.maxWidth).toBe(132);

    plugin.onDismount?.();
  });

  it("applies optimistic active highlight and rolls back with toast on quick_play_pinned failure", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    const settingsIdx = hookValues.findIndex((v) => v && typeof v === "object" && "audio_backend" in v);
    hookValues[settingsIdx] = {
      ...hookValues[settingsIdx],
      pinned_playlists: [
        { uri: "spotify:playlist:1", name: "Chill", type: "playlist", image_url: null },
      ],
    };

    let resolveRpc!: (v: any) => void;
    mockQuickPlayPinned.mockImplementationOnce(
      () => new Promise((r) => { resolveRpc = r; })
    );

    let nodes = flattenNodes(renderContent());
    let pill = nodes.find((n) => n.props?.["data-deckify-pinned-pill"] === "true" && textContent(n) === "Chill");
    expect(pill.props.style.color).toBe("#fff");

    // Click pill -> optimistic highlight should apply immediately before RPC resolves
    const clickPromise = pill.props.onClick();
    nodes = flattenNodes(renderContent());
    pill = nodes.find((n) => n.props?.["data-deckify-pinned-pill"] === "true" && textContent(n) === "Chill");
    expect(pill.props.style.color).toBe("var(--deckify-accent, #1DB954)");
    expect(pill.props.style.border).toBe("1px solid var(--deckify-accent, #1DB954)");
    expect(mockQuickPlayPinned).toHaveBeenCalledWith("spotify:playlist:1", "playlist");

    // Reject/fail RPC -> optimistic highlight rolls back and toast is shown
    resolveRpc({ ok: false, error: "Engine failed" });
    await clickPromise;
    nodes = flattenNodes(renderContent());
    pill = nodes.find((n) => n.props?.["data-deckify-pinned-pill"] === "true" && textContent(n) === "Chill");
    expect(pill.props.style.color).toBe("#fff");
    expect(mockToasterToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Deckify", body: "Engine failed" })
    );

    plugin.onDismount?.();
  });

  it("renders Bind current music to game without borderColor override and keeps secondary controls accessible", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    // 0: running(false), 1: toggling(false), 2: error(null), 3: audioStreamInfo(null), 4: trackMeta(null)
    hookValues[4] = { name: "Test Track", artist: "Artist", album: "Album", duration_ms: 180000 };

    let nodes = flattenNodes(renderContent());
    const bindBtn = nodes.find((n) => n.type === "ButtonItem" && textContent(n).includes("Bind current music to game"));
    expect(bindBtn).toBeDefined();
    expect(bindBtn.props.style?.borderColor).toBeUndefined();

    await bindBtn.props.onClick();
    expect(mockBindCurrentMusicToGame).toHaveBeenCalledWith(1091500, "Cyberpunk 2077");

    const uiMod = await import("@decky/ui");
    const prevApp = uiMod.Router.MainRunningApp;
    (uiMod.Router as any).MainRunningApp = { appid: "999999", display_name: "Wrong Game" };
    try {
      await bindBtn.props.onClick();
      expect(mockBindCurrentMusicToGame).toHaveBeenLastCalledWith(1091500, "");
    } finally {
      (uiMod.Router as any).MainRunningApp = prevApp;
    }

    // Secondary controls toggle is collapsed by default when playing
    const toggleBtn = nodes.find((n) => n.type === "ButtonItem" && textContent(n).includes("Controls & Settings"));
    expect(toggleBtn).toBeDefined();
    expect(nodes.find((n) => n.type === "ButtonItem" && textContent(n).includes("Open Deckify (Full Screen)"))).toBeUndefined();

    // Expanding Controls & Settings reveals Open Deckify, Engine toggle, and Overlay toggle
    toggleBtn.props.onClick();
    nodes = flattenNodes(renderContent());
    expect(nodes.find((n) => n.type === "ButtonItem" && textContent(n).includes("Open Deckify (Full Screen)"))).toBeDefined();
    expect(nodes.find((n) => n.type === "ToggleField" && n.props.label === "In-Game Overlay (HUD)")).toBeDefined();
    expect(nodes.find((n) => n.type === "ToggleField" && n.props.label === "librespot Engine")).toBeDefined();

    plugin.onDismount?.();
  });

  it("handleQuickBind forwards trimmed display_name only on exact appid match and empty string for missing, empty, or zero appid", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    const nodes = flattenNodes(renderContent());
    const bindBtn = nodes.find((n) => n.type === "ButtonItem" && textContent(n).includes("Bind current music to game"));
    expect(bindBtn).toBeDefined();

    const uiMod = await import("@decky/ui");
    const router = uiMod.Router as { MainRunningApp: unknown };
    const prevApp = router.MainRunningApp;
    try {
      for (const mainApp of [
        undefined,
        { display_name: "Stale Game" },
        { appid: "", display_name: "Empty AppId Game" },
        { appid: "0", display_name: "Zero String Game" },
        { appid: 0, display_name: "Zero Number Game" },
        { appid: "999999", display_name: "Wrong Game" },
      ]) {
        router.MainRunningApp = mainApp;
        await bindBtn.props.onClick();
        expect(mockBindCurrentMusicToGame).toHaveBeenLastCalledWith(1091500, "");
      }

      router.MainRunningApp = { appid: "1091500", display_name: "  Cyberpunk 2077  " };
      await bindBtn.props.onClick();
      expect(mockBindCurrentMusicToGame).toHaveBeenLastCalledWith(1091500, "Cyberpunk 2077");
    } finally {
      router.MainRunningApp = prevApp;
      plugin.onDismount?.();
    }
  });

  it("renders PinnedPill with focusHalo on focus/gamepadFocus, clears on blur, and activates on onActivate (G-09-2)", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();
    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    const settingsIdx = hookValues.findIndex((v) => v && typeof v === "object" && "audio_backend" in v);
    hookValues[settingsIdx] = {
      ...hookValues[settingsIdx],
      pinned_playlists: [
        { uri: "spotify:playlist:focus", name: "Focus Mix", type: "playlist", image_url: null },
      ],
    };

    let nodes = flattenNodes(renderContent());
    let pill = nodes.find((n) => n.props?.["data-deckify-pinned-pill"] === "true");
    expect(pill).toBeDefined();
    expect(pill.props.noFocusRing).toBe(true);
    expect(pill.props["data-focused"]).toBe("false");
    expect(pill.props.style.boxShadow).toBe("none");

    // Simulate gamepad focus
    pill.props.onGamepadFocus();
    nodes = flattenNodes(renderContent());
    pill = nodes.find((n) => n.props?.["data-deckify-pinned-pill"] === "true");
    expect(pill.props["data-focused"]).toBe("true");
    expect(pill.props.style.boxShadow).toContain("0 0 0 2px #fff");
    expect(pill.props.style.border).toBe("1px solid var(--deckify-focus-ring, #fff)");

    // Simulate gamepad blur
    pill.props.onGamepadBlur();
    nodes = flattenNodes(renderContent());
    pill = nodes.find((n) => n.props?.["data-deckify-pinned-pill"] === "true");
    expect(pill.props["data-focused"]).toBe("false");
    expect(pill.props.style.boxShadow).toBe("none");

    // Simulate DOM focus and activation
    pill.props.onFocus();
    nodes = flattenNodes(renderContent());
    pill = nodes.find((n) => n.props?.["data-deckify-pinned-pill"] === "true");
    expect(pill.props["data-focused"]).toBe("true");
    await pill.props.onActivate();
    expect(mockQuickPlayPinned).toHaveBeenCalledWith("spotify:playlist:focus", "playlist");

    plugin.onDismount?.();
  });
});


describe("Phase 21: QAM Eco-Sleep Active & Wake & Play (ECO-01)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hookIdx = 0;
    hookValues.length = 0;
  });

  it("renders Eco-Sleep Active banner and Wake & Play button when eco_status.engine_sleeping is true and invokes control_playback('play')", async () => {
    await import("../../index");
    const { addEventListener, removeEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();

    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    // Initial render registers QAM listeners including eco_status_changed
    let nodes = flattenNodes(renderContent());
    expect(nodes.find((n) => textContent(n).includes("Eco-Sleep Active"))).toBeUndefined();

    const ecoCalls = (addEventListener as any).mock.calls.filter(
      (c: any[]) => c[0] === "eco_status_changed"
    );
    expect(ecoCalls.length).toBeGreaterThanOrEqual(1);
    const qamEcoHandler = ecoCalls[ecoCalls.length - 1][1];

    qamEcoHandler({
      enabled: true,
      has_battery: true,
      on_battery: true,
      is_docked: false,
      is_game_running: false,
      animations_suspended: false,
      engine_sleeping: true,
      sleep_spotify_client: false,
      timeout_minutes: 15,
      paused_seconds: 900,
      status: "engine_sleeping",
    });

    nodes = flattenNodes(renderContent());
    expect(nodes.find((n) => textContent(n).includes("Eco-Sleep Active"))).toBeDefined();
    expect(nodes.find((n) => textContent(n).includes("Engine paused on battery to save power. Press Play to wake."))).toBeDefined();

    const wakeBtn = nodes.find(
      (n) => n.type === "DialogButton" && textContent(n).includes("Wake") && textContent(n).includes("Play")
    );
    expect(wakeBtn).toBeDefined();
    expect(wakeBtn.props.style.minHeight).toBe(44);

    await wakeBtn.props.onClick();
    expect(mockControlPlayback).toHaveBeenCalledWith("play", "");

    nodes = flattenNodes(renderContent());
    expect(nodes.find((n) => textContent(n).includes("Eco-Sleep Active"))).toBeUndefined();

    plugin.onDismount?.();
    expect(removeEventListener).toHaveBeenCalledWith("eco_status_changed", expect.anything());
  });
});


describe("Phase 21: QAM Accent Theme CSS Vars (G-21-1, G-21-2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hookIdx = 0;
    hookValues.length = 0;
    resetThemeBusForTest();
  });

  afterEach(() => {
    while (effectCleanups.length > 0) {
      const cleanup = effectCleanups.pop();
      try {
        cleanup?.();
      } catch { /* test harness: ignore cleanup errors */ }
    }
    resetThemeBusForTest();
  });

  it("wraps QAM Content in data-deckify-qam-root with display: contents and reactively updates --deckify-accent CSS vars", async () => {
    await import("../../index");
    const plugin = capturedPluginFactory!();

    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    let tree = renderContent();
    expect(tree.props["data-deckify-qam-root"]).toBe("true");
    expect(tree.props.style).toMatchObject({
      display: "contents",
      "--deckify-accent": "#1DB954",
      "--deckify-accent-rgb": "29, 185, 84",
    });

    await syncThemeFromState({ accentTheme: "steamos_blue" });
    tree = renderContent();
    expect(tree.props.style).toMatchObject({
      display: "contents",
      "--deckify-accent": "#1A9FFF",
      "--deckify-accent-rgb": "26, 159, 255",
    });

    await syncThemeFromState({
      accentTheme: "dynamic_album",
      artworkUrl: null,
      animationsSuspended: true,
    });
    tree = renderContent();
    expect(tree.props.style).toMatchObject({
      display: "contents",
      "--deckify-accent": "#1DB954",
      "--deckify-accent-rgb": "29, 185, 84",
      "--deckify-accent-transition": "none",
    });

    plugin.onDismount?.();
  });
});


describe("Phase 24, 26, 28: QAM Podcast Speed/Seek, DJ Interlude Progress, and Travel Mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetHooks();
    mockGetStatus.mockResolvedValue(null);
    mockSetPlaybackSpeed.mockResolvedValue({ ok: true, speed: 1.25 });
    mockSetTravelMode.mockResolvedValue({ ok: true, travel_mode_enabled: true });
  });

  afterEach(() => {
    while (effectCleanups.length > 0) {
      const cleanup = effectCleanups.pop();
      try {
        cleanup?.();
      } catch { /* test harness: ignore cleanup errors */ }
    }
  });

function makeValidStatus(overrides: Record<string, unknown> = {}) {
  return {
    state: "playing",
    seq: 1,
    device_scope: "local",
    authenticated: true,
    librespot_running: true,
    running: true,
    play_state: "playing",
    track: null,
    position_ms: 0,
    is_playing: true,
    volume: 50,
    settings: {},
    ...overrides,
  };
}

  it("renders spoken -15s/+15s and speed cycle DialogButton, and syncs playback_speed_changed (POD-01)", async () => {
    mockGetStatus.mockResolvedValue(makeValidStatus({
      playback_speed: 1.0,
      position_ms: 30000,
      duration_ms: 1200000,
      track_meta: {
        name: "Podcast Ep 1",
        artist: "Host",
        album: "",
        media_type: "episode",
        duration_ms: 1200000,
      },
    }));

    await import("../../index");
    const { addEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();

    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    await flushMicrotasks();
    await flushMicrotasks();

    let nodes = flattenNodes(renderContent());
    const minus15 = nodes.find((n) => n.type === "DialogButton" && textContent(n).trim() === "-15s");
    const plus15 = nodes.find((n) => n.type === "DialogButton" && textContent(n).trim() === "+15s");
    const speedBtn = nodes.find((n) => n.type === "DialogButton" && textContent(n).trim() === "1.0x");

    expect(minus15).toBeDefined();
    expect(plus15).toBeDefined();
    expect(speedBtn).toBeDefined();

    minus15.props.onClick();
    expect(mockScrubDelta).toHaveBeenCalledWith(-15000);

    plus15.props.onClick();
    expect(mockScrubDelta).toHaveBeenCalledWith(15000);

    await speedBtn.props.onClick();
    expect(mockSetPlaybackSpeed).toHaveBeenCalledWith(1.25);

    nodes = flattenNodes(renderContent());
    expect(nodes.find((n) => n.type === "DialogButton" && textContent(n).trim() === "1.25x")).toBeDefined();

    // Verify playback_speed_changed event listener updates speed label
    const speedCalls = (addEventListener as any).mock.calls.filter(
      (c: any[]) => c[0] === "playback_speed_changed"
    );
    expect(speedCalls.length).toBeGreaterThanOrEqual(1);
    speedCalls[speedCalls.length - 1][1]({ speed: 1.75 });

    nodes = flattenNodes(renderContent());
    expect(nodes.find((n) => n.type === "DialogButton" && textContent(n).trim() === "1.75x")).toBeDefined();

    plugin.onDismount?.();
  });

  it("renders QAM DJ X progress bar when durationMs <= 0 and track_meta.media_type === 'dj_interlude' (DISC-04)", async () => {
    mockGetStatus.mockResolvedValue(makeValidStatus({
      position_ms: 0,
      duration_ms: 0,
      track_meta: {
        name: "DJ X Intro",
        artist: "DJ X",
        album: "",
        media_type: "dj_interlude",
        duration_ms: 0,
      },
    }));

    await import("../../index");
    const plugin = capturedPluginFactory!();

    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    await flushMicrotasks();
    await flushMicrotasks();

    const nodes = flattenNodes(renderContent());
    expect(nodes.find((n) => textContent(n).includes("DJ X"))).toBeDefined();
    const fillBar = nodes.find(
      (n) => n.type === "div" && typeof n.props?.style?.width === "string" && n.props.style.width === "8%"
    );
    expect(fillBar).toBeDefined();
    expect(nodes.find((n) => n.type === "SliderField" && n.props?.valueSuffix !== "%")).toBeUndefined();

    plugin.onDismount?.();
  });

  it("renders top-level QAM Offline / Travel Mode ToggleField and syncs set_travel_mode + travel_mode_changed (CDP-02)", async () => {
    mockGetStatus.mockResolvedValue({
      running: true,
      is_playing: false,
      travel_mode_enabled: false,
      settings: { travel_mode_enabled: false },
    });

    await import("../../index");
    const { addEventListener } = await import("@decky/api");
    const plugin = capturedPluginFactory!();

    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    await flushMicrotasks();
    await flushMicrotasks();

    mockGetStatus.mockResolvedValue(null);
    let nodes = flattenNodes(renderContent());
    let travelToggle = nodes.find(
      (n) => n.type === "ToggleField" && n.props?.label === "Offline / Travel Mode"
    );
    expect(travelToggle).toBeDefined();
    expect(travelToggle.props.checked).toBe(false);

    await travelToggle.props.onChange(true);
    expect(mockSetTravelMode).toHaveBeenCalledWith(true, true);

    nodes = flattenNodes(renderContent());
    travelToggle = nodes.find(
      (n) => n.type === "ToggleField" && n.props?.label === "Offline / Travel Mode"
    );
    expect(travelToggle.props.checked).toBe(true);

    // travel_mode_changed event syncs state back to false
    const travelCalls = (addEventListener as any).mock.calls.filter(
      (c: any[]) => c[0] === "travel_mode_changed"
    );
    expect(travelCalls.length).toBeGreaterThanOrEqual(1);
    travelCalls[travelCalls.length - 1][1]({ travel_mode_enabled: false });

    nodes = flattenNodes(renderContent());
    travelToggle = nodes.find(
      (n) => n.type === "ToggleField" && n.props?.label === "Offline / Travel Mode"
    );
    expect(travelToggle.props.checked).toBe(false);

    plugin.onDismount?.();
  });

  it("hides QAM quarantine banner when no feature is quarantined (SAFE-01)", async () => {
    mockGetFeatureStatuses.mockResolvedValue({
      ok: true,
      features: [
        { feature_id: "spectrum", enabled: true, running: true, quarantined: false, error_count: 0, last_error: null },
      ],
    });
    mockGetStatus.mockResolvedValue({ running: true, is_playing: false });

    await import("../../index");
    const plugin = capturedPluginFactory!();
    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    await flushMicrotasks();
    await flushMicrotasks();

    const nodes = flattenNodes(renderContent());
    expect(nodes.find((n) => n.props?.["data-testid"] === "qam-quarantine-banner")).toBeUndefined();
    plugin.onDismount?.();
  });

  it("renders QAM quarantine banner when a feature is quarantined and links to Safe Mode (SAFE-01)", async () => {
    mockGetFeatureStatuses.mockResolvedValue({
      ok: true,
      features: [
        { feature_id: "spectrum", label: "Spectrum", enabled: true, running: false, quarantined: true, last_error: "crash" },
      ],
    });
    mockGetStatus.mockResolvedValue(makeValidStatus({ state: "paused", play_state: "paused", is_playing: false }));

    await import("../../index");
    const { showModal } = await import("@decky/ui");
    (showModal as any).mockClear();
    const plugin = capturedPluginFactory!();
    const renderContent = () => {
      hookIdx = 0;
      return plugin.content.type({});
    };

    renderContent();
    await flushMicrotasks();
    await flushMicrotasks();

    const nodes = flattenNodes(renderContent());
    const banner = nodes.find((n) => n.props?.["data-testid"] === "qam-quarantine-banner");
    expect(banner).toBeDefined();
    const actionBtn = nodes.find((n) => n.props?.["data-testid"] === "qam-quarantine-action-btn");
    expect(actionBtn).toBeDefined();
    actionBtn.props.onClick();
    expect(showModal).toHaveBeenCalledTimes(1);
    plugin.onDismount?.();
  });

  it("passes a referentially stable onSwitched callback to QamProfileSwitcher across re-renders (APP-04)", async () => {
    resetHooks();
    trackCallbacksInTest = true;
    mockGetStatus.mockResolvedValue({ running: true, is_playing: true });

    await import("../../index");
    const plugin = capturedPluginFactory!();

    const findProfileSwitcher = (node: any): any => {
      if (!node || typeof node !== "object") return undefined;
      if (Array.isArray(node)) {
        for (const child of node) {
          const found = findProfileSwitcher(child);
          if (found) return found;
        }
        return undefined;
      }
      if (typeof node.type === "function" && node.props && typeof node.props.onSwitched === "function") {
        return node;
      }
      return findProfileSwitcher(node.props?.children);
    };

    const renderRoot = () => {
      hookIdx = 0;
      cbIdx = 0;
      memoIdx = 0;
      return plugin.content.type({});
    };

    const tree1 = renderRoot();
    const switcher1 = findProfileSwitcher(tree1);
    expect(switcher1).toBeDefined();
    const firstOnSwitched = switcher1.props.onSwitched;

    const tree2 = renderRoot();
    const switcher2 = findProfileSwitcher(tree2);
    expect(switcher2).toBeDefined();
    expect(switcher2.props.onSwitched).toBe(firstOnSwitched);

    plugin.onDismount?.();
  });
});
