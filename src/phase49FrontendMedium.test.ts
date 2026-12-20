import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockToasterToast, mockSetSetting, mockToggleLike } = vi.hoisted(() => ({
  mockToasterToast: vi.fn(),
  mockSetSetting: vi.fn(async () => ({ ok: true })),
  mockToggleLike: vi.fn(async () => ({ ok: true, is_liked: true })),
}));

vi.mock("react", () => ({
  Component: class Component {
    props: unknown;
    state: unknown;
    constructor(props: unknown) { this.props = props; }
  },
  useState: (init: unknown) => [typeof init === "function" ? (init as () => unknown)() : init, vi.fn()],
  useEffect: vi.fn(),
  useRef: (init: unknown) => ({ current: init }),
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useSyncExternalStore: (_sub: unknown, getSnapshot: () => unknown) => getSnapshot(),
  createContext: (defaultValue: unknown) => ({ Provider: ({ children }: { children?: unknown }) => children, Consumer: () => null, _currentValue: defaultValue }),
  useContext: (ctx: { _currentValue?: unknown }) => ctx?._currentValue,
  forwardRef: (fn: unknown) => fn,
  memo: (c: unknown) => c,
  createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
  Fragment: Symbol("Fragment"),
  default: {},
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: (type: unknown, props: unknown) => ({ type, props }),
  jsxs: (type: unknown, props: unknown) => ({ type, props }),
  Fragment: Symbol("Fragment"),
}));

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: (type: unknown, props: unknown) => ({ type, props }),
  Fragment: Symbol("Fragment"),
}));

vi.mock("react-icons/fa", () => {
  const icon = () => null;
  return {
    FaSpotify: icon, FaMusic: icon, FaCar: icon, FaDesktop: icon, FaGamepad: icon,
    FaMobileAlt: icon, FaQrcode: icon, FaSyncAlt: icon, FaTabletAlt: icon, FaTv: icon,
    FaVolumeMute: icon, FaVolumeUp: icon, FaPlay: icon, FaPause: icon, FaStepForward: icon,
    FaStepBackward: icon, FaHeart: icon, FaRegHeart: icon, FaRandom: icon, FaRedo: icon,
    FaList: icon, FaListUl: icon, FaExpand: icon, FaCog: icon, FaCheck: icon,
    FaTimes: icon, FaPlus: icon, FaMinus: icon, FaVolumeDown: icon, FaVolumeOff: icon,
    FaMicrophone: icon, FaBluetooth: icon, FaWifi: icon, FaHeadphones: icon,
    FaSlidersH: icon, FaCompactDisc: icon, FaBroadcastTower: icon, FaThumbtack: icon,
    FaPodcast: icon, FaSearch: icon, FaUser: icon, FaClock: icon, FaChartBar: icon,
    FaExclamationTriangle: icon, FaInfoCircle: icon, FaRedoAlt: icon, FaStop: icon,
    FaForward: icon, FaBackward: icon, FaExternalLinkAlt: icon, FaDownload: icon,
    FaCheckCircle: icon, FaLock: icon, FaMoon: icon, FaSun: icon, FaBook: icon,
    FaHome: icon, FaArrowLeft: icon, FaArrowRight: icon, FaChevronDown: icon,
    FaChevronUp: icon, FaChevronRight: icon, FaChevronLeft: icon, FaEllipsisH: icon,
    FaEllipsisV: icon, FaSave: icon, FaTrash: icon, FaUndo: icon, FaEye: icon,
    FaEyeSlash: icon, FaBatteryFull: icon, FaBatteryHalf: icon, FaPlug: icon,
  };
});
vi.mock("qrcode.react", () => ({ QRCodeSVG: () => null }));

vi.mock("@decky/api", () => ({
  toaster: {
    toast: mockToasterToast,
  },
  addEventListener: vi.fn(() => () => {}),
  removeEventListener: vi.fn(),
}));

vi.mock("./core/rpcClient", () => ({
  rpcClient: {
    getStatus: vi.fn(async () => ({ ok: true, volume: 50, is_playing: false })),
    setSetting: mockSetSetting,
    toggleLikeTrack: mockToggleLike,
    getImage: vi.fn(async () => ({ ok: false })),
    startLibrespot: vi.fn(async () => ({ ok: true })),
    stopLibrespot: vi.fn(async () => ({ ok: true })),
    startOAuth: vi.fn(async () => ({ ok: true })),
    getAuthStatus: vi.fn(async () => ({ ok: true })),
    getPendingClientId: vi.fn(async () => ({ ok: true })),
    confirmPendingClientId: vi.fn(async () => ({ ok: true })),
    rejectPendingClientId: vi.fn(async () => ({ ok: true })),
    controlPlayback: vi.fn(async () => ({ ok: true })),
    setVolume: vi.fn(async () => ({ ok: true })),
    seekPlayback: vi.fn(async () => ({ ok: true })),
    setShuffle: vi.fn(async () => ({ ok: true })),
    setRepeat: vi.fn(async () => ({ ok: true })),
    getDevices: vi.fn(async () => ({ ok: true, devices: [] })),
    transferPlayback: vi.fn(async () => ({ ok: true })),
    triggerDucking: vi.fn(async () => ({ ok: true })),
    getDuckingState: vi.fn(async () => ({ ok: true })),
    handleAppLifetimeEvent: vi.fn(async () => ({ ok: true })),
    bindCurrentMusicToGame: vi.fn(async () => ({ ok: true })),
    quickPlayPinned: vi.fn(async () => ({ ok: true })),
    getLyrics: vi.fn(async () => ({ ok: false })),
    getTrackLyricsOffset: vi.fn(async () => ({ ok: true, offset_ms: 0 })),
    restoreBookmark: vi.fn(async () => ({ ok: true })),
    dismissBookmark: vi.fn(async () => ({ ok: true })),
    setPlaybackSpeed: vi.fn(async () => ({ ok: true })),
    setTravelMode: vi.fn(async () => ({ ok: true })),
    replayOfflineMutations: vi.fn(async () => ({ ok: true })),
    clearOfflineOutbox: vi.fn(async () => ({ ok: true })),
    getOfflineOutboxState: vi.fn(async () => ({ ok: true })),
    getSteamosMode: vi.fn(async () => ({ ok: true, mode: "gamepadui" })),
    startVoiceSearch: vi.fn(async () => ({ ok: true })),
  },
}));

vi.mock("@decky/ui", () => ({
  showModal: vi.fn(),
  Focusable: "div",
  DialogButton: "button",
  SliderField: "input",
  ToggleField: "input",
}));

vi.mock("./app/modal/DeckifyExpandedModal", () => ({
  DeckifyExpandedModal: () => null,
}));

import {
  DEFAULT_NOTIFICATION_CHANNELS,
  dispatchNotification,
  getNotificationChannel,
  resetNotificationPrefsForTests,
  setNotificationChannel,
  syncNotificationChannelPrefs,
} from "./core/notifications";
import {
  MAX_RECENT_NOTIFICATION_KEYS,
  emitBanner,
  resetBannerBusForTests,
  subscribeBanner,
} from "./core/bannerBus";
import {
  DECKIFY_SURFACE_HOVER_VALUE,
  DECKIFY_TEXT_MUTED_VALUE,
  resetThemeBusForTest,
} from "./core/themeBus";
import {
  GAMEPAD_BUTTON,
  RESERVED_VALVE_TARGET_BUTTONS,
  createChordMatcher,
} from "./core/chords";
import { handleOfflineOutboxReady, resetModuleRuntimeState } from "./core/pluginRuntime";
import { ImageLruCache, ImageRequestQueue } from "./shared/components/imagePipeline";
import {
  isValidWolIpv4,
  isValidWolMac,
  isValidWolPort,
  parseWolHosts,
} from "./features/playback/DevicesTab";
import { isSafeQrLandingUrl } from "./app/qam/QuickAccessMenu";

describe("Phase 49 Frontend MEDIUM regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetNotificationPrefsForTests();
    resetBannerBusForTests();
    resetThemeBusForTest();
    resetModuleRuntimeState();
  });

  describe("notifications (FE-CORE-19, D-13)", () => {
    it("routes each event to at most ONE channel (banner OR toast, never both)", () => {
      const receivedBanners: string[] = [];
      const unsub = subscribeBanner((b) => receivedBanners.push(b.text));

      try {
        // Default for offline_sync is silent_banner
        const r1 = dispatchNotification({
          type: "offline_sync",
          key: "offline_1",
          text: "3 changes ready",
        });
        expect(r1.channel).toBe("silent_banner");
        expect(r1.delivered).toBe(true);
        expect(receivedBanners).toEqual(["3 changes ready"]);
        expect(mockToasterToast).not.toHaveBeenCalled();

        // Switch offline_sync preference to toast
        setNotificationChannel("offline_sync", "toast");
        const r2 = dispatchNotification({
          type: "offline_sync",
          key: "offline_2",
          text: "4 changes ready",
        });
        expect(r2.channel).toBe("toast");
        expect(r2.delivered).toBe(true);
        expect(receivedBanners).toHaveLength(1);
        expect(mockToasterToast).toHaveBeenCalledTimes(1);

        // Switch to off -> neither fires
        setNotificationChannel("offline_sync", "off");
        const r3 = dispatchNotification({
          type: "offline_sync",
          key: "offline_3",
          text: "5 changes ready",
        });
        expect(r3.channel).toBe("off");
        expect(r3.delivered).toBe(false);
        expect(receivedBanners).toHaveLength(1);
        expect(mockToasterToast).toHaveBeenCalledTimes(1);
      } finally {
        unsub();
      }
    });

    it("handleOfflineOutboxReady no longer fires both banner and toast", () => {
      const receivedBanners: string[] = [];
      const unsub = subscribeBanner((b) => receivedBanners.push(b.text));
      try {
        handleOfflineOutboxReady({ pending_count: 2 });
        expect(receivedBanners.length + mockToasterToast.mock.calls.length).toBe(1);
      } finally {
        unsub();
      }
    });

    it("syncNotificationChannelPrefs applies per-type overrides and ignores invalid values", () => {
      syncNotificationChannelPrefs({
        track_change: "toast",
        chord_action: "invalid_channel",
        bt_profile_switch: "off",
      });
      expect(getNotificationChannel("track_change")).toBe("toast");
      expect(getNotificationChannel("chord_action")).toBe(DEFAULT_NOTIFICATION_CHANNELS.chord_action);
      expect(getNotificationChannel("bt_profile_switch")).toBe("off");
    });
  });

  describe("bannerBus (FE-CORE-20)", () => {
    it("bounds recentBannerKeys under heavy emission load", () => {
      for (let i = 0; i < MAX_RECENT_NOTIFICATION_KEYS + 50; i++) {
        emitBanner({ key: `k-${i}`, text: `msg-${i}`, replace: true });
      }
      // Re-emitting the newest key within dedup window is suppressed
      expect(emitBanner({ key: `k-${MAX_RECENT_NOTIFICATION_KEYS + 49}`, text: "dup" })).toBeNull();
      // Oldest evicted key is accepted again
      expect(emitBanner({ key: "k-0", text: "evicted-reemit" })).not.toBeNull();
    });
  });

  describe("themeBus (FE-CORE-22)", () => {
    it("uses distinct values for --deckify-surface-hover and --deckify-text-muted", () => {
      expect(DECKIFY_SURFACE_HOVER_VALUE).not.toBe(DECKIFY_TEXT_MUTED_VALUE);
    });
  });

  describe("chords (FE-CORE-26)", () => {
    it("aligns RESERVED_VALVE_TARGET_BUTTONS with CANCEL instead of SECONDARY", () => {
      expect(RESERVED_VALVE_TARGET_BUTTONS).toContain(GAMEPAD_BUTTON.CANCEL);
      expect(RESERVED_VALVE_TARGET_BUTTONS).not.toContain(GAMEPAD_BUTTON.SECONDARY);
    });

    it("invokes onRelease for push-to-talk chords and does not let disarmed winner block lower candidate", () => {
      const fired: string[] = [];
      const released: string[] = [];
      const matcher = createChordMatcher(
        {
          voice_search: [GAMEPAD_BUTTON.REAR_LEFT_UPPER],
          play_pause: [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.REAR_RIGHT_UPPER],
        },
        {
          onFire: (id) => fired.push(id),
          onRelease: (id) => released.push(id),
        },
      );

      matcher.onButtonDown(GAMEPAD_BUTTON.REAR_LEFT_UPPER, 100);
      expect(fired).toEqual(["voice_search"]);

      matcher.onButtonUp(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
      expect(released).toEqual(["voice_search"]);
      matcher.dispose();
    });
  });

  describe("APP-27 landing_url validation", () => {
    it("accepts https and loopback http OAuth URLs and rejects unsafe schemes", () => {
      expect(isSafeQrLandingUrl("https://accounts.spotify.com/authorize?client_id=abc")).toBe(true);
      expect(isSafeQrLandingUrl("http://127.0.0.1:8888/callback")).toBe(true);
      expect(isSafeQrLandingUrl("http://localhost:8888/login")).toBe(true);

      expect(isSafeQrLandingUrl("javascript:alert(1)")).toBe(false);
      expect(isSafeQrLandingUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
      expect(isSafeQrLandingUrl("http://evil.example.com/phish")).toBe(false);
      expect(isSafeQrLandingUrl("http://127.0.0.1.evil.com/phish")).toBe(false);
      expect(isSafeQrLandingUrl("https://user:pass@accounts.spotify.com/")).toBe(false);
      expect(isSafeQrLandingUrl("")).toBe(false);
    });
  });

  describe("imagePipeline (SH-15)", () => {
    it("releases concurrency slot even when task throws synchronously", async () => {
      const queue = new ImageRequestQueue(1);
      await expect(
        queue.enqueue(() => {
          throw new Error("sync boom");
        }),
      ).rejects.toThrow("sync boom");

      expect(queue.active).toBe(0);
      expect(queue.pending).toBe(0);

      const next = await queue.enqueue(async () => "recovered");
      expect(next).toBe("recovered");
    });

    it("enforces bounded LRU eviction", () => {
      const cache = new ImageLruCache(2);
      cache.set("a", "1");
      cache.set("b", "2");
      expect(cache.get("a")).toBe("1");
      cache.set("c", "3");
      expect(cache.size).toBe(2);
      expect(cache.has("b")).toBe(false);
      expect(cache.has("a")).toBe(true);
      expect(cache.has("c")).toBe(true);
    });
  });

  describe("DevicesTab WoL validation (FE-FEAT-24)", () => {
    it("validates MAC, IPv4, and port fields", () => {
      expect(isValidWolMac("AA:BB:CC:DD:EE:FF")).toBe(true);
      expect(isValidWolMac("aa-bb-cc-dd-ee-ff")).toBe(true);
      expect(isValidWolMac("not-a-mac")).toBe(false);

      expect(isValidWolIpv4("192.168.1.255")).toBe(true);
      expect(isValidWolIpv4("999.168.1.1")).toBe(false);

      expect(isValidWolPort(9)).toBe(true);
      expect(isValidWolPort(65535)).toBe(true);
      expect(isValidWolPort(0)).toBe(false);
      expect(isValidWolPort(70000)).toBe(false);

      const parsed = parseWolHosts([
        { name: "Bad MAC", mac: "INVALID" },
        { name: "Valid PC", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "bad-ip", port: 99999, check_port: 0 },
      ]);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].name).toBe("Valid PC");
      expect(parsed[0].broadcast_ip).toBe("255.255.255.255");
      expect(parsed[0].port).toBe(9);
      expect(parsed[0].check_port).toBe(22);
    });
  });
});
