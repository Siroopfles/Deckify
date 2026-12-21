// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockSetSetting = vi.fn().mockResolvedValue({ ok: true });
const mockSetSleepTimer = vi.fn().mockResolvedValue({ ok: true });
const mockSetEqBands = vi.fn().mockResolvedValue({ ok: true });
const mockRestoreBookmark = vi.fn().mockResolvedValue({ ok: true });
const mockDismissBookmark = vi.fn().mockResolvedValue({ ok: true });
const mockGetOfflineDownloadsList = vi.fn().mockResolvedValue({ ok: true, items: [], disk: { free_gb: 24.5, min_free_gb: 3.0 } });
const mockToggleOfflineDownload = vi.fn().mockResolvedValue({ ok: true, success: true });
const mockRemoveAllOfflineDownloads = vi.fn().mockResolvedValue({ ok: true, success: true });
const mockSetOfflineStoragePath = vi.fn().mockResolvedValue({ ok: true, success: true, path: "/run/media/mmcblk0p1/SpotifyOffline" });
const mockSetTravelMode = vi.fn().mockResolvedValue({ ok: true, travel_mode_enabled: true });
const mockCreateProfileBackup = vi.fn().mockResolvedValue({ ok: true, filename: "deckify-backup-20261202-120000.json" });
const mockListProfileBackups = vi.fn().mockResolvedValue({ ok: true, backups: [] });
const mockRestoreProfileBackup = vi.fn().mockResolvedValue({ ok: true, mode: "merge", warnings: [] });
const mockDeleteProfileBackup = vi.fn().mockResolvedValue({ ok: true });
const mockClearLyricsCache = vi.fn().mockResolvedValue({ ok: true, deleted: 4 });
const mockGetStorageUsage = vi.fn().mockResolvedValue({
  ok: true,
  image_cache: { bytes: 1024 * 1024 * 12, files: 42, path: "/home/deck/.cache/deckify/images" },
  lyrics_cache: { bytes: 1024 * 256, files: 8, path: "/home/deck/.cache/deckify/lyrics" },
  spotify_cache: { bytes: 1024 * 1024 * 120, files: 300, path: "/home/deck/.var/app/com.spotify.Client/cache/spotify" },
  offline_summary: { bytes: 1024 * 1024 * 50, count: 10 },
  disk: { free_bytes: 1024 ** 3 * 25, total_bytes: 1024 ** 3 * 512, path: "/home/deck" },
});
const mockClearImageCache = vi.fn().mockResolvedValue({ ok: true, freed_bytes: 1024 * 1024 * 12 });
const mockClearSpotifyCache = vi.fn().mockResolvedValue({ ok: true, freed_bytes: 1024 * 1024 * 120 });
const mockClearAllCache = vi.fn().mockResolvedValue({ ok: true, freed_bytes: 1024 * 1024 * 132 });
const mockGetDeckyHealth = vi.fn().mockResolvedValue({
  ok: true,
  decky_version: "3.1.0",
  plugin_runtime_ok: true,
  cef_cdp_reachable: true,
  cef_port: 9229,
});
const mockSaveHaSecrets = vi.fn().mockResolvedValue({ ok: true, has_webhook_token: true, has_mqtt_credentials: true });
const mockClearHaSecrets = vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false });
const mockGetHaStatus = vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false });
const mockTestHaEmit = vi.fn().mockResolvedValue({ ok: true });
const mockSendWolPacket = vi.fn().mockResolvedValue({ ok: true });
const mockGetSpotifyFlatpakStatus = vi.fn().mockResolvedValue({
  ok: true,
  state: "idle",
  installed: false,
  scope: "none",
  flatpak_available: true,
  running: false,
});
const mockStartSpotifyFlatpakInstall = vi.fn().mockResolvedValue({ ok: true });
const mockCancelSpotifyFlatpakInstall = vi.fn().mockResolvedValue({ ok: true });
const mockGetSafeModeStatus = vi.fn().mockResolvedValue({
  ok: true,
  safe_mode_active: false,
  has_snapshot: false,
  snapshot_features: {},
  quarantined_features: [],
});
const mockRunSafeModeDiagnostics = vi.fn().mockResolvedValue({
  ok: true,
  healthy: true,
  checks: [
    { id: "registry", name: "Feature Registry", ok: true, status: "ok", detail: "All healthy", affected_features: [], evidence: [] },
  ],
  failing_features: [],
  safe_mode_active: false,
  has_snapshot: false,
});
const mockActivateSafeMode = vi.fn().mockResolvedValue({ ok: true, safe_mode_active: true });
const mockRestoreSafeModeSnapshot = vi.fn().mockResolvedValue({ ok: true, safe_mode_active: false });
const mockPreviewProfileBackup = vi.fn().mockResolvedValue({
  ok: true,
  scope: "layout",
  filename: "deckify-layout-20261214.json",
  checksum_valid: true,
  changed_layout_keys: [{ key: "theme_accent", current: "#1DB954", incoming: "#4A90E2" }],
  protected_local_keys: ["dock_target_sink", "offline_storage_path", "access_token"],
  ui_state: { steam_menu_position: 4 },
});
const mockAddEventListener = vi.fn(() => "listener-token");
const mockRemoveEventListener = vi.fn();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "set_setting") {
      return (...args: any[]) => mockSetSetting(...args);
    }
    if (name === "set_sleep_timer") {
      return (...args: any[]) => mockSetSleepTimer(...args);
    }
    if (name === "set_eq_bands") {
      return (...args: any[]) => mockSetEqBands(...args);
    }
    if (name === "restore_bookmark") {
      return (...args: any[]) => mockRestoreBookmark(...args);
    }
    if (name === "dismiss_bookmark") {
      return (...args: any[]) => mockDismissBookmark(...args);
    }
    if (name === "get_offline_downloads_list") {
      return (...args: any[]) => mockGetOfflineDownloadsList(...args);
    }
    if (name === "toggle_offline_download") {
      return (...args: any[]) => mockToggleOfflineDownload(...args);
    }
    if (name === "remove_all_offline_downloads") {
      return (...args: any[]) => mockRemoveAllOfflineDownloads(...args);
    }
    if (name === "set_offline_storage_path") {
      return (...args: any[]) => mockSetOfflineStoragePath(...args);
    }
    if (name === "set_travel_mode") {
      return (...args: any[]) => mockSetTravelMode(...args);
    }
    if (name === "create_profile_backup") {
      return (...args: any[]) => mockCreateProfileBackup(...args);
    }
    if (name === "list_profile_backups") {
      return (...args: any[]) => mockListProfileBackups(...args);
    }
    if (name === "restore_profile_backup") {
      return (...args: any[]) => mockRestoreProfileBackup(...args);
    }
    if (name === "delete_profile_backup") {
      return (...args: any[]) => mockDeleteProfileBackup(...args);
    }
    if (name === "clear_lyrics_cache") {
      return (...args: any[]) => mockClearLyricsCache(...args);
    }
    if (name === "get_storage_usage") {
      return (...args: any[]) => mockGetStorageUsage(...args);
    }
    if (name === "clear_image_cache") {
      return (...args: any[]) => mockClearImageCache(...args);
    }
    if (name === "clear_spotify_cache") {
      return (...args: any[]) => mockClearSpotifyCache(...args);
    }
    if (name === "clear_all_cache") {
      return (...args: any[]) => mockClearAllCache(...args);
    }
    if (name === "get_decky_health") {
      return (...args: any[]) => mockGetDeckyHealth(...args);
    }
    if (name === "save_ha_secrets") {
      return (...args: any[]) => mockSaveHaSecrets(...args);
    }
    if (name === "clear_ha_secrets") {
      return (...args: any[]) => mockClearHaSecrets(...args);
    }
    if (name === "get_ha_status") {
      return (...args: any[]) => mockGetHaStatus(...args);
    }
    if (name === "test_ha_emit") {
      return (...args: any[]) => mockTestHaEmit(...args);
    }
    if (name === "send_wol_packet") {
      return (...args: any[]) => mockSendWolPacket(...args);
    }
    if (name === "get_spotify_flatpak_status") {
      return (...args: any[]) => mockGetSpotifyFlatpakStatus(...args);
    }
    if (name === "start_spotify_flatpak_install") {
      return (...args: any[]) => mockStartSpotifyFlatpakInstall(...args);
    }
    if (name === "cancel_spotify_flatpak_install") {
      return (...args: any[]) => mockCancelSpotifyFlatpakInstall(...args);
    }
    if (name === "get_safe_mode_status") {
      return (...args: any[]) => mockGetSafeModeStatus(...args);
    }
    if (name === "run_safe_mode_diagnostics") {
      return (...args: any[]) => mockRunSafeModeDiagnostics(...args);
    }
    if (name === "activate_safe_mode") {
      return (...args: any[]) => mockActivateSafeMode(...args);
    }
    if (name === "restore_safe_mode_snapshot") {
      return (...args: any[]) => mockRestoreSafeModeSnapshot(...args);
    }
    if (name === "preview_profile_backup") {
      return (...args: any[]) => mockPreviewProfileBackup(...args);
    }
    return vi.fn().mockResolvedValue({ ok: true });
  },
  addEventListener: (...args: any[]) => (mockAddEventListener as any)(...args),
  removeEventListener: (...args: any[]) => (mockRemoveEventListener as any)(...args),
}));

vi.mock("@decky/ui", () => ({
  DialogButton: ({ children, ...props }: any) => ({
    type: "DialogButton",
    props: { children, ...props },
  }),
  DropdownItem: (props: any) => ({
    type: "DropdownItem",
    props,
  }),
  Focusable: ({ children, ...props }: any) => ({
    type: "Focusable",
    props: { children, ...props },
  }),
  ModalRoot: ({ children, ...props }: any) => ({
    type: "ModalRoot",
    props: { children, ...props },
  }),
  SliderField: (props: any) => ({
    type: "SliderField",
    props,
  }),
  TextField: (props: any) => ({
    type: "TextField",
    props,
  }),
  ToggleField: (props: any) => ({
    type: "ToggleField",
    props,
  }),
  NavEntryPositionPreferences: {
    FIRST: 0,
    LAST: 1,
    MAINTAIN_X: 2,
    MAINTAIN_Y: 3,
    PREFERRED_CHILD: 4,
  },
}));

vi.mock("react-icons/fa", () => ({
  FaSlidersH: () => ({ type: "FaSlidersH" }),
  FaClock: () => ({ type: "FaClock" }),
  FaPowerOff: () => ({ type: "FaPowerOff" }),
  FaPlug: () => ({ type: "FaPlug" }),
  FaBluetooth: () => ({ type: "FaBluetooth" }),
  FaGamepad: () => ({ type: "FaGamepad" }),
  FaUndo: () => ({ type: "FaUndo" }),
  FaTimes: () => ({ type: "FaTimes" }),
  FaCircle: () => ({ type: "FaCircle" }),
  FaPalette: () => ({ type: "FaPalette" }),
  FaLeaf: () => ({ type: "FaLeaf" }),
  FaTrashAlt: () => ({ type: "FaTrashAlt" }),
  FaWifi: () => ({ type: "FaWifi" }),
  FaHdd: () => ({ type: "FaHdd" }),
  FaTv: () => ({ type: "FaTv" }),
  FaShieldAlt: () => ({ type: "FaShieldAlt" }),
  FaCheckCircle: () => ({ type: "FaCheckCircle" }),
  FaExclamationTriangle: () => ({ type: "FaExclamationTriangle" }),
}));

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

let mockAudioSinksState: any[] | null = null;
let mockDeprecationWarningsState: any[] | null = null;
let mockEmptyArrayCallCount = 0;
let statefulHookMode = false;
let statefulValues: any[] = [];
let statefulIdx = 0;

function beginStatefulRender() {
  statefulHookMode = true;
  statefulIdx = 0;
}

function resetStatefulHooks() {
  statefulHookMode = true;
  statefulValues = [];
  statefulIdx = 0;
}

function endStatefulHooks() {
  statefulHookMode = false;
  statefulValues = [];
  statefulIdx = 0;
}

vi.mock("react", () => ({
  useSyncExternalStore: <T,>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
  useState: (init: any) => {
    if (statefulHookMode) {
      const i = statefulIdx++;
      if (!(i in statefulValues)) {
        statefulValues[i] = typeof init === "function" ? init() : init;
      }
      const setter = (next: any) => {
        statefulValues[i] = typeof next === "function" ? next(statefulValues[i]) : next;
      };
      return [statefulValues[i], setter];
    }
    const val = typeof init === "function" ? init() : init;
    if (Array.isArray(val) && val.length === 0) {
      mockEmptyArrayCallCount += 1;
      if (mockAudioSinksState !== null) {
        return [mockAudioSinksState, vi.fn()];
      }
      if (mockDeprecationWarningsState !== null && mockEmptyArrayCallCount === 4) {
        return [mockDeprecationWarningsState, vi.fn()];
      }
    }
    return [val, vi.fn()];
  },
  useEffect: (fn: any) => {
    if (statefulHookMode) return;
    fn();
  },
  useCallback: (fn: any) => fn,
  useRef: (init: any) => ({ current: init }),
  useMemo: (fn: any) => fn(),
}));

import { SettingsTab, CrossfadeSettingRow, OfflineTravelSection, BulkDeleteConfirmModal, type SettingsTabProps } from "./SettingsTab";
import {
  SETTINGS_CATEGORIES,
  getLastSettingsCategory,
  setLastSettingsCategory,
} from "./settingsRegistry";
import { StorageDashboardCard, StorageClearConfirmModal } from "./StorageDashboardCard";
import { DeckyHealthRow } from "./DeckyHealthRow";
import { GeneralCategory } from "./GeneralCategory";
import { PlaybackEngineCategory } from "./PlaybackEngineCategory";
import { AudioDspCategory } from "./AudioDspCategory";
import {
  renderBluetoothProfilesCard,
  renderEqualizerSettingsCard,
  renderLatencyCalibrationCard,
  renderSmartDuckingCard,
} from "./settingsCards";
import { AppearanceHudCategory } from "./AppearanceHudCategory";
import { ControlsChordsCategory } from "./ControlsChordsCategory";
import { SystemStorageCategory, WolSettingsCard, HaEmitterSettingsCard } from "./SystemStorageCategory";
import { SafeModeRecoveryCard } from "./SafeModeRecoveryCard";
import {
  BackupManagerCard,
  RestoreBackupConfirmModal,
  DeleteBackupConfirmModal,
} from "./BackupManagerCard";
import { ChordBindingsCard } from "./ChordBindingsCard";
import { CHORD_ACTIONS, DEFAULT_CHORD_BINDINGS } from "../../core/chords";
import { DialogButton, Focusable, SliderField, TextField, ToggleField } from "@decky/ui";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { EcoModeCard, __resetPendingSleepShutdownPref } from "./settingsCards";
import { StatusResponse } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

beforeEach(() => {
  setUiLanguage("en");
  setLastSettingsCategory("general");
});

const CATEGORY_COMPONENTS = new Set<any>([
  GeneralCategory,
  PlaybackEngineCategory,
  AudioDspCategory,
  AppearanceHudCategory,
  ControlsChordsCategory,
  SystemStorageCategory,
  EcoModeCard,
]);

function expandCategoryNodes(tree: any): any {
  if (!tree) return tree;
  if (Array.isArray(tree)) return tree.map(expandCategoryNodes);
  if (typeof tree === "object" && CATEGORY_COMPONENTS.has(tree.type)) {
    return expandCategoryNodes(tree.type(tree.props));
  }
  if (typeof tree === "object" && tree.props && tree.props.children) {
    const children = Array.isArray(tree.props.children)
      ? tree.props.children.map(expandCategoryNodes)
      : expandCategoryNodes(tree.props.children);
    return { ...tree, props: { ...tree.props, children } };
  }
  return tree;
}

/**
 * Legacy test helper: renders SettingsTab across all 6 categories and returns
 * a combined tree so pre-Phase-39 tests keep every assertion intact while
 * exercising the real categorized SettingsTab component.
 */
function renderAllCategories(props: SettingsTabProps): any {
  const prev = getLastSettingsCategory();
  const prevEmptyCount = mockEmptyArrayCallCount;
  try {
    return SETTINGS_CATEGORIES.map((cat) => {
      mockEmptyArrayCallCount = prevEmptyCount;
      setLastSettingsCategory(cat.id);
      return expandCategoryNodes(SettingsTab(props));
    });
  } finally {
    setLastSettingsCategory(prev);
  }
}

function findNodes(tree: any, predicate: (node: any) => boolean, results: any[] = []): any[] {
  if (!tree) return results;
  if (Array.isArray(tree)) {
    for (const item of tree) {
      findNodes(item, predicate, results);
    }
    return results;
  }
  if (predicate(tree)) results.push(tree);
  if (tree.props && tree.props.children) {
    const children = Array.isArray(tree.props.children)
      ? tree.props.children
      : [tree.props.children];
    for (const child of children) {
      findNodes(child, predicate, results);
    }
  }
  return results;
}

function findText(tree: any): string {
  if (!tree) return "";
  if (typeof tree === "string" || typeof tree === "number") return String(tree);
  if (Array.isArray(tree)) return tree.map(findText).join("");
  if (tree.props && tree.props.children) {
    const children = Array.isArray(tree.props.children)
      ? tree.props.children
      : [tree.props.children];
    return children.map(findText).join("");
  }
  return "";
}

const mockStatus: StatusResponse = {
  authenticated: true,
  running: true,
  librespot_running: true,
  spotify_client_running: false,
  play_state: "playing",
  track: null,
  position_ms: 0,
  is_playing: true,
  volume: 80,
  settings: {
    audio_backend: "librespot",
    audio_quality: "320",
    bitrate: 320,
    normalisation: true,
    normalisation_pregain: 0,
    gapless: true,
    autoplay: true,
    auto_ducking: true,
    auto_ducking_volume: 25,
    duck_fade_down_duration: 1.0,
    duck_fade_up_duration: 1.5,
    ducking_mode: "proportional",
    ducking_proportional_pct: 50,
    voice_ducking_enabled: true,
    voice_ducking_volume: 25,
    voice_ducking_hold_delay: 1.2,
    gamepad_chords_enabled: true,
    toast_enabled: true,
    toast_position: "top-right",
    overlay_enabled: false,
    overlay_position: "top-right",
    overlay_autohide: false,
    overlay_show_progress: false,
    eq_preset: "flat",
    eq_custom_bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  audio_stream_info: null,
  sleep_timer: {
    active: false,
    remaining_seconds: 0,
    shutdown_on_finish: false,
    end_of_track: false,
  },
};

describe("SettingsTab - Smooth Audio Ducking Engine UI (Phase 06)", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Smooth Audio Ducking Engine card heading and description", () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const fullText = findText(tree);
    expect(fullText).toContain("Smooth Audio Ducking Engine");
    expect(fullText).toContain("Fade music volume smoothly when games launch or during voice chat");
    expect(fullText).toContain("Game Audio Ducking");
  });

  it("renders SliderFields for Fade Down Speed, Fade Up Speed, and Attenuation Percentage", () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const attenSlider = sliders.find((n) => n.props?.label === "Attenuation Percentage");
    const fadeDownSlider = sliders.find((n) => n.props?.label === "Fade Down Speed (s)");
    const fadeUpSlider = sliders.find((n) => n.props?.label === "Fade Up Speed (s)");
    expect(attenSlider?.props).toMatchObject({ min: 10, max: 90, step: 5, showValue: true, value: 50 });
    expect(fadeDownSlider?.props).toMatchObject({ min: 0.5, max: 3.0, step: 0.1, showValue: true, value: 1.0 });
    expect(fadeUpSlider?.props).toMatchObject({ min: 0.5, max: 3.0, step: 0.1, showValue: true, value: 1.5 });
  });

  it("renders Fixed Target Volume (%) SliderField when ducking_mode is fixed", () => {
    const fixedStatus: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        ducking_mode: "fixed",
        auto_ducking_volume: 30,
      },
    };
    const tree = renderAllCategories({
      status: fixedStatus,
      refreshStatus,
      showToast,
    });

    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const fixedSlider = sliders.find((n) => n.props?.label === "Fixed Target Volume (%)");
    expect(fixedSlider?.props).toMatchObject({ min: 0, max: 100, step: 5, showValue: true, value: 30 });
  });

  it("renders Attenuation Mode options (Proportional vs Fixed Level)", () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const fullText = findText(tree);
    expect(fullText).toContain("Attenuation Mode");
    expect(fullText).toContain("Proportional (-50%)");
    expect(fullText).toContain("Fixed Level (25%)");
  });

  it("renders Voice Chat Ducking toggle and Silence Hold Delay SliderField", () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const fullText = findText(tree);
    expect(fullText).toContain("Voice Chat Ducking (Discord / Steam Voice)");
    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const holdSlider = sliders.find((n) => n.props?.label === "Silence Hold Delay (s)");
    expect(holdSlider?.props).toMatchObject({ min: 0.5, max: 3.0, step: 0.1, showValue: true, value: 1.2 });
  });

  it("invokes backendSetSetting when changing Fade Down Speed, Fade Up Speed, and Silence Hold Delay sliders", async () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const fadeDownSlider = sliders.find((n) => n.props?.label === "Fade Down Speed (s)");
    const fadeUpSlider = sliders.find((n) => n.props?.label === "Fade Up Speed (s)");
    const holdSlider = sliders.find((n) => n.props?.label === "Silence Hold Delay (s)");

    await fadeDownSlider.props.onChange(0.5);
    expect(mockSetSetting).toHaveBeenCalledWith("duck_fade_down_duration", 0.5);

    await fadeUpSlider.props.onChange(2.5);
    expect(mockSetSetting).toHaveBeenCalledWith("duck_fade_up_duration", 2.5);

    await holdSlider.props.onChange(1.6);
    expect(mockSetSetting).toHaveBeenCalledWith("voice_ducking_hold_delay", 1.6);
  });

  it("renders Notification Sound toggle and persists toast_sound_enabled", async () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const clickableRows = findNodes(tree, (n) => typeof n.props?.onClick === "function");
    const soundRow = clickableRows.find((n) => findText(n).includes("Notification Sound"));
    expect(soundRow).toBeDefined();

    await soundRow.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("toast_sound_enabled", true);
    expect(showToast).toHaveBeenCalledWith("Notification sound enabled");
  });

  it("invokes backendSetSetting with ducking_mode when selecting Fixed Level", async () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const clickableRows = findNodes(tree, (n) => typeof n.props?.onClick === "function");
    const fixedPill = clickableRows.find((n) => findText(n).includes("Fixed Level"));
    expect(fixedPill).toBeDefined();

    await fixedPill.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("ducking_mode", "fixed");
    expect(showToast).toHaveBeenCalledWith("Ducking mode: Fixed Level (25%)");
  });

  it("hides ducking options when Game Audio Ducking is disabled", () => {
    const disabledStatus: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        auto_ducking: false,
      },
    };
    const tree = renderAllCategories({
      status: disabledStatus,
      refreshStatus,
      showToast,
    });

    const fullText = findText(tree);
    expect(fullText).toContain("Smooth Audio Ducking Engine");
    expect(fullText).not.toContain("Fade Down Speed");
    expect(fullText).not.toContain("Fade Up Speed");
    expect(fullText).not.toContain("Voice Chat Ducking");
  });

  it("renders Controller & Trigger Navigation card with ToggleFields and SliderFields and persists clamped settings", async () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const fullText = findText(tree);
    expect(fullText).toContain("Controller & Trigger Navigation");

    const toggles = findNodes(tree, (n) => n.type === ToggleField || n.type === "ToggleField");
    const navToggle = toggles.find((n) => n.props?.label === "L2/R2 Trigger Navigation");
    const hintToggle = toggles.find((n) => n.props?.label === "Controller Hint Bar");
    expect(navToggle).toBeDefined();
    expect(hintToggle).toBeDefined();
    expect(navToggle.props.checked).toBe(true);
    expect(hintToggle.props.checked).toBe(true);

    await navToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("trigger_nav_enabled", false);
    expect(showToast).toHaveBeenCalledWith("L2/R2 trigger navigation disabled");

    await hintToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("show_controller_hints", false);

    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const seekSlider = sliders.find((n) => n.props?.label === "Seek Step (Seconds)");
    const pageSlider = sliders.find((n) => n.props?.label === "Library Page Jump (Items)");
    expect(seekSlider).toBeDefined();
    expect(pageSlider).toBeDefined();
    expect(seekSlider.props).toMatchObject({ min: 5, max: 60, step: 5, showValue: true, value: 10 });
    expect(pageSlider.props).toMatchObject({ min: 5, max: 50, step: 5, showValue: true, value: 15 });

    await seekSlider.props.onChange(90);
    expect(mockSetSetting).toHaveBeenCalledWith("trigger_seek_seconds", 60);

    await pageSlider.props.onChange(2);
    expect(mockSetSetting).toHaveBeenCalledWith("trigger_page_size", 5);
    expect(refreshStatus).toHaveBeenCalled();
  });

  it("renders Overlay Lyrics toggle, Auto-Hide Duration slider, and Lyrics Latency Offset slider when overlay_enabled is true and clamps values", async () => {
    const overlayEnabledStatus: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        overlay_enabled: true,
        overlay_lyrics_enabled: false,
        overlay_autohide_duration_s: 6,
        overlay_lyrics_offset_ms: 0,
      },
    };
    const tree = renderAllCategories({
      status: overlayEnabledStatus,
      refreshStatus,
      showToast,
    });

    const rows = findNodes(tree, (n) => n.type === InteractiveRow);
    const overlayLyricsRow = rows.find((n) => findText(n).includes("Overlay Lyrics"));
    expect(overlayLyricsRow).toBeDefined();
    await overlayLyricsRow.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("overlay_lyrics_enabled", true);
    expect(showToast).toHaveBeenCalledWith("Overlay lyrics enabled");

    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const durationSlider = sliders.find((n) => n.props?.label === "Auto-Hide Duration (Seconds)");
    const offsetSlider = sliders.find((n) => n.props?.label === "Lyrics Latency Offset (ms)");
    expect(durationSlider).toBeDefined();
    expect(offsetSlider).toBeDefined();
    expect(durationSlider.props).toMatchObject({ min: 3, max: 15, step: 1, showValue: true, value: 6 });
    expect(offsetSlider.props).toMatchObject({ min: -2000, max: 2000, step: 50, showValue: true, value: 0 });

    await durationSlider.props.onChange(20);
    expect(mockSetSetting).toHaveBeenCalledWith("overlay_autohide_duration_s", 15);
    await durationSlider.props.onChange(1);
    expect(mockSetSetting).toHaveBeenCalledWith("overlay_autohide_duration_s", 3);

    await offsetSlider.props.onChange(2500);
    expect(mockSetSetting).toHaveBeenCalledWith("overlay_lyrics_offset_ms", 2000);
    await offsetSlider.props.onChange(-3000);
    expect(mockSetSetting).toHaveBeenCalledWith("overlay_lyrics_offset_ms", -2000);
  });

  it("registers and cleans up settings_changed listener and applies optimistic updates", async () => {
    mockAddEventListener.mockClear();
    mockRemoveEventListener.mockClear();
    mockSetSetting.mockClear();

    const overlayEnabledStatus: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        overlay_enabled: true,
        overlay_lyrics_enabled: false,
        overlay_autohide_duration_s: 6,
        overlay_lyrics_offset_ms: 0,
      },
    };
    const cleanup = renderAllCategories({
      status: overlayEnabledStatus,
      refreshStatus,
      showToast,
    });
    expect(cleanup).toBeDefined();

    const settingsListenerCall = (mockAddEventListener.mock.calls as any[][]).find(
      (c) => c[0] === "settings_changed"
    );
    expect(settingsListenerCall).toBeDefined();

    const sliders = findNodes(cleanup, (n) => n.type === SliderField || n.type === "SliderField");
    const durationSlider = sliders.find((n) => n.props?.label === "Auto-Hide Duration (Seconds)");
    const offsetSlider = sliders.find((n) => n.props?.label === "Lyrics Latency Offset (ms)");
    const seekSlider = sliders.find((n) => n.props?.label === "Seek Step (Seconds)");
    const pageSlider = sliders.find((n) => n.props?.label === "Library Page Jump (Items)");

    await durationSlider.props.onChange(20);
    expect(mockSetSetting).toHaveBeenCalledWith("overlay_autohide_duration_s", 15);
    await offsetSlider.props.onChange(-2500);
    expect(mockSetSetting).toHaveBeenCalledWith("overlay_lyrics_offset_ms", -2000);
    await seekSlider.props.onChange(90);
    expect(mockSetSetting).toHaveBeenCalledWith("trigger_seek_seconds", 60);
    await pageSlider.props.onChange(2);
    expect(mockSetSetting).toHaveBeenCalledWith("trigger_page_size", 5);
  });

  it("renders Sleep Timer Fade Out ToggleField and SliderField", () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });
    const toggles = findNodes(tree, (n) => n.type === ToggleField || n.type === "ToggleField");
    const fadeToggle = toggles.find((n) => n.props?.label === "Gentle Fade Out");
    expect(fadeToggle).toBeDefined();
    expect(fadeToggle.props.checked).toBe(true);

    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const fadeSlider = sliders.find((n) => n.props?.label === "Fade Out Duration (Seconds)");
    expect(fadeSlider).toBeDefined();
    expect(fadeSlider.props.min).toBe(5);
    expect(fadeSlider.props.max).toBe(120);
    expect(fadeSlider.props.step).toBe(5);
    expect(fadeSlider.props.value).toBe(30);

    const disabledStatus: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        sleep_timer_fade_enabled: false,
      },
    };
    const disabledTree = renderAllCategories({
      status: disabledStatus,
      refreshStatus,
      showToast,
    });
    const disabledSliders = findNodes(disabledTree, (n) => n.type === SliderField || n.type === "SliderField");
    expect(disabledSliders.find((n) => n.props?.label === "Fade Out Duration (Seconds)")).toBeUndefined();
  });

  it("updates sleep_timer_fade_enabled and sleep_timer_fade_duration via set_setting", async () => {
    mockSetSetting.mockClear();
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });
    const toggles = findNodes(tree, (n) => n.type === ToggleField || n.type === "ToggleField");
    const fadeToggle = toggles.find((n) => n.props?.label === "Gentle Fade Out");
    await fadeToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("sleep_timer_fade_enabled", false);

    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const fadeSlider = sliders.find((n) => n.props?.label === "Fade Out Duration (Seconds)");
    await fadeSlider.props.onChange(2);
    expect(mockSetSetting).toHaveBeenCalledWith("sleep_timer_fade_duration", 5);
    await fadeSlider.props.onChange(200);
    expect(mockSetSetting).toHaveBeenCalledWith("sleep_timer_fade_duration", 120);
  });

  it("displays 'Fading out...' when sleep_timer.fading is true", () => {
    const fadingStatus: StatusResponse = {
      ...mockStatus,
      sleep_timer: {
        active: true,
        remaining_seconds: 15,
        shutdown_on_finish: false,
        fading: true,
      },
    };
    const tree = renderAllCategories({
      status: fadingStatus,
      refreshStatus,
      showToast,
    });
    const text = findText(tree);
    expect(text).toContain("Fading out...");
    expect(text).not.toContain("Remaining:");
  });

  describe("Power-Off toggle (FE-FEAT-08)", () => {
    const findPowerRow = (tree: any) =>
      findNodes(tree, (n) => n.type === InteractiveRow).find((n) => findText(n).includes("Power off Steam Deck"));

    beforeEach(() => {
      mockSetSleepTimer.mockClear();
      __resetPendingSleepShutdownPref();
    });

    it("never starts a hidden timer when no sleep timer is active", async () => {
      const tree = renderAllCategories({ status: mockStatus, refreshStatus, showToast });
      const row = findPowerRow(tree);
      expect(row).toBeDefined();
      await row.props.onClick();
      expect(mockSetSleepTimer).not.toHaveBeenCalled();
    });

    it("preserves end_of_track=true while updating shutdown_on_finish on an active timer", async () => {
      const status = {
        ...mockStatus,
        sleep_timer: { active: true, remaining_seconds: 0, shutdown_on_finish: false, end_of_track: true },
      } as StatusResponse;
      const tree = renderAllCategories({ status, refreshStatus, showToast });
      await findPowerRow(tree).props.onClick();
      expect(mockSetSleepTimer).toHaveBeenCalledTimes(1);
      expect(mockSetSleepTimer).toHaveBeenCalledWith(null, true, true);
    });

    it("keeps remaining minutes for an active countdown timer", async () => {
      const status = {
        ...mockStatus,
        sleep_timer: { active: true, remaining_seconds: 600, shutdown_on_finish: true, end_of_track: false },
      } as StatusResponse;
      const tree = renderAllCategories({ status, refreshStatus, showToast });
      await findPowerRow(tree).props.onClick();
      expect(mockSetSleepTimer).toHaveBeenCalledWith(10, false, false);
    });

    it("applies pending shutdown preference when starting End of Track timer", async () => {
      const tree1 = renderAllCategories({ status: mockStatus, refreshStatus, showToast });
      await findPowerRow(tree1).props.onClick();
      expect(mockSetSleepTimer).not.toHaveBeenCalled();

      const tree2 = renderAllCategories({ status: mockStatus, refreshStatus, showToast });
      const eotBtn = findNodes(tree2, (n) => n.type === InteractiveRow).find((n) => findText(n).includes("End of Track"));
      expect(eotBtn).toBeDefined();
      await eotBtn.props.onClick();
      expect(mockSetSleepTimer).toHaveBeenCalledWith(null, true, true);
    });
  });
});

describe("Equalizer & Audio Presets", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders 7 preset pills across two horizontal Focusable rows with no flow-children='row'", () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });
    const rowFocusables = findNodes(tree, (n) => n.props?.["flow-children"] === "row");
    expect(rowFocusables.length).toBe(0);

    const horizontalRows = findNodes(
      tree,
      (n) => (n.type === "Focusable" || n.props?.["flow-children"] === "horizontal") && n.props?.["flow-children"] === "horizontal"
    );
    const eqRows = horizontalRows.filter((row) => {
      const text = findText(row);
      return text.includes("Flat") || text.includes("Deck Speakers");
    });
    expect(eqRows.length).toBe(2);

    const row1Pills = findNodes(eqRows[0], (n) => n.type === InteractiveRow);
    const row2Pills = findNodes(eqRows[1], (n) => n.type === InteractiveRow);
    expect(row1Pills.map((p) => findText(p))).toEqual([
      "Flat",
      "Bass Boost",
      "Vocal Clarity",
      "Gaming Balance",
    ]);
    expect(row2Pills.map((p) => findText(p))).toEqual([
      "Deck Speakers",
      "TV / Soundbar",
      "Late Night",
      "Custom",
    ]);
  });

  it("renders all 10 vertical ISO graphic EQ sliders (31 Hz to 16 kHz) side-by-side with +/-12 dB range", () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });
    const sliders = findNodes(tree, (n) => n.props?.role === "slider");
    const expectedLabels = ["31 Hz", "62 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz"];
    expect(sliders.length).toBe(10);
    expect(sliders.map((s) => s.props?.["aria-label"])).toEqual(expectedLabels);
    for (const s of sliders) {
      expect(s.props["aria-valuemin"]).toBe(-12);
      expect(s.props["aria-valuemax"]).toBe(12);
    }
  });

  it("calls set_setting on preset click and set_eq_bands (+0.5 dB) preserving curve on band adjustment", async () => {
    mockSetSetting.mockClear();
    mockSetEqBands.mockClear();
    const bassStatus: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        eq_preset: "bass",
      },
    };
    const tree = renderAllCategories({
      status: bassStatus,
      refreshStatus,
      showToast,
    });
    const pills = findNodes(tree, (n) => n.type === InteractiveRow);
    const deckSpeakersPill = pills.find((p) => findText(p) === "Deck Speakers");
    const lateNightPill = pills.find((p) => findText(p) === "Late Night");
    expect(deckSpeakersPill).toBeDefined();
    expect(lateNightPill).toBeDefined();

    await deckSpeakersPill.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("eq_preset", "deck_speakers");

    await lateNightPill.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("eq_preset", "late_night");

    const inc31 = pills.find((p) => p.props?.["aria-label"] === "Increase 31 Hz");
    expect(inc31).toBeDefined();
    await inc31.props.onClick();
    expect(mockSetEqBands).toHaveBeenCalledTimes(1);
    const sentBands = mockSetEqBands.mock.calls[0][0];
    expect(sentBands).toHaveLength(10);
    expect(sentBands[0]).toBe(5.5);
    expect(sentBands[1]).toBe(3.5);
  });

  it("displays 'Bypass (0.0 dB)' for flat and 'Preamp: -6.0 dB' for bass preset", () => {
    const flatTree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });
    expect(findText(flatTree)).toContain("Bypass (0.0 dB)");

    const bassStatus: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        eq_preset: "bass",
      },
    };
    const bassTree = renderAllCategories({
      status: bassStatus,
      refreshStatus,
      showToast,
    });
    expect(findText(bassTree)).toContain("Preamp: -6.0 dB");
  });

  it("renders Active Game EQ Override badge and global isolation caption only when active_game_override is present", () => {
    const idleTree = renderAllCategories({
      status: { ...mockStatus, active_game_override: null },
      refreshStatus,
      showToast,
    });
    expect(findText(idleTree)).not.toContain("Active Game EQ Override:");
    expect(findText(idleTree)).not.toContain("Edits below update your global baseline");

    const overrideTree = renderAllCategories({
      status: {
        ...mockStatus,
        active_game_override: {
          app_id: 1091500,
          app_name: "Cyberpunk 2077",
          eq_preset: "gaming",
        },
      },
      refreshStatus,
      showToast,
    });
    const text = findText(overrideTree);
    expect(text).toContain("Active Game EQ Override: Cyberpunk 2077 (Gaming Balance)");
    expect(text).toContain(
      "Edits below update your global baseline and apply automatically after Cyberpunk 2077 exits."
    );
  });

  it("keeps global preset pills and 10-band sliders bound to global persistence while an active game override runs (D-03)", async () => {
    const overrideStatus: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        eq_preset: "bass",
      },
      active_game_override: {
        app_id: 1091500,
        app_name: "Cyberpunk 2077",
        eq_preset: "gaming",
      },
    };
    const tree = renderAllCategories({
      status: overrideStatus,
      refreshStatus,
      showToast,
    });

    expect(findText(tree)).toContain("Active Game EQ Override: Cyberpunk 2077 (Gaming Balance)");

    const pills = findNodes(tree, (n) => n.type === InteractiveRow);
    const vocalPill = pills.find((p) => findText(p) === "Vocal Clarity");
    expect(vocalPill).toBeDefined();
    await vocalPill.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("eq_preset", "vocal");

    const inc31 = pills.find((p) => p.props?.["aria-label"] === "Increase 31 Hz");
    expect(inc31).toBeDefined();
    await inc31.props.onClick();
    expect(mockSetEqBands).toHaveBeenCalledTimes(1);
    const sentBands = mockSetEqBands.mock.calls[0][0];
    expect(sentBands).toHaveLength(10);
    expect(sentBands[0]).toBe(5.5);
    expect(sentBands[1]).toBe(-1.5);
  });

  it("renders Active Game EQ Override on a dedicated full-width banner row below the Equalizer header and subscribes to game_audio_override_changed", () => {
    const longName =
      "A Very Long Steam Game Title That Exceeds The Header Width On Handheld 1280x800 Screen";
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        active_game_override: {
          app_id: 999999,
          app_name: longName,
          eq_preset: "custom",
        },
      },
      refreshStatus,
      showToast,
    });

    const eqHeading = findNodes(
      tree,
      (n) => n.type === "h3" && findText(n).includes("Equalizer & Audio Presets")
    )[0];
    expect(eqHeading).toBeDefined();

    const headerRow = findNodes(
      tree,
      (n) =>
        n.type === "div" &&
        Array.isArray(n.props?.children) &&
        n.props.children.some((c: any) => c?.type === "h3" && findText(c).includes("Equalizer & Audio Presets"))
    )[0];
    expect(headerRow).toBeDefined();
    expect(
      findNodes(headerRow, (n) => n.props?.["data-testid"] === "active-game-eq-override-badge")
    ).toHaveLength(0);
    expect(findText(headerRow)).toContain("Bypass (0.0 dB)");

    const badge = findNodes(
      tree,
      (n) => n.props?.["data-testid"] === "active-game-eq-override-badge"
    )[0];
    expect(badge).toBeDefined();
    expect(badge.type).toBe("div");
    expect(findText(badge)).toBe(`Active Game EQ Override: ${longName} (Custom)`);
    expect(badge.props.style).toMatchObject({
      display: "flex",
      alignItems: "center",
      width: "100%",
      boxSizing: "border-box",
      minWidth: 0,
    });

    const badgeSpans = findNodes(badge, (n) => n.type === "span");
    expect(badgeSpans).toHaveLength(3);
    expect(findText(badgeSpans[0])).toBe("Active Game EQ Override: ");
    expect(badgeSpans[0].props.style).toMatchObject({ flexShrink: 0 });
    expect(findText(badgeSpans[1])).toBe(longName);
    expect(badgeSpans[1].props.style).toMatchObject({
      minWidth: 0,
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    });
    expect(findText(badgeSpans[2])).toBe(" (Custom)");
    expect(badgeSpans[2].props.style).toMatchObject({ flexShrink: 0 });

    const regCall = (
      mockAddEventListener.mock.calls as unknown as Array<[string, (data: unknown) => void]>
    ).find((call) => call[0] === "game_audio_override_changed");
    expect(regCall).toBeDefined();
    regCall?.[1]?.({ active: false, app_id: null });
    expect(refreshStatus).toHaveBeenCalled();
  });
});

describe("SettingsTab Docked Audio-Switching (Phase 16)", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockAudioSinksState = null;
  });

  it("renders Docked Audio-Switching card with Disabled badge and live dock_status badges", () => {
    const disabledTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: { ...mockStatus.settings!, dock_auto_switch_enabled: false },
        dock_status: {
          status: "disabled",
          active_sink: null,
          active_sink_label: "",
          pre_dock_sink: null,
          manual_override: false,
        },
      },
      refreshStatus,
      showToast,
    });
    expect(findText(disabledTree)).toContain("Docked Audio-Switching");
    expect(findText(disabledTree)).toContain("Disabled");

    const dockedTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: { ...mockStatus.settings!, dock_auto_switch_enabled: true },
        dock_status: {
          status: "docked",
          active_sink: "alsa_output.usb-FiiO_K7-00.analog-stereo",
          active_sink_label: "FiiO K7 USB DAC",
          pre_dock_sink: "alsa_output.pci-0000_04_00.6.analog-stereo",
          manual_override: false,
        },
      },
      refreshStatus,
      showToast,
    });
    expect(findText(dockedTree)).toContain("Docked: FiiO K7 USB DAC");

    const btTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: { ...mockStatus.settings!, dock_auto_switch_enabled: true },
        dock_status: {
          status: "bluetooth_held",
          active_sink: null,
          active_sink_label: "",
          pre_dock_sink: null,
          manual_override: false,
        },
      },
      refreshStatus,
      showToast,
    });
    expect(findText(btTree)).toContain("Bluetooth Held");

    const overrideTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: { ...mockStatus.settings!, dock_auto_switch_enabled: true },
        dock_status: {
          status: "manual_override",
          active_sink: null,
          active_sink_label: "",
          pre_dock_sink: null,
          manual_override: true,
        },
      },
      refreshStatus,
      showToast,
    });
    expect(findText(overrideTree)).toContain("Manual Override");

    const monitoringTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: { ...mockStatus.settings!, dock_auto_switch_enabled: true },
        dock_status: {
          status: "monitoring",
          active_sink: null,
          active_sink_label: "",
          pre_dock_sink: null,
          manual_override: false,
        },
      },
      refreshStatus,
      showToast,
    });
    expect(findText(monitoringTree)).toContain("Monitoring");
  });

  it("renders all 4 ToggleFields inside Focusable flow-children='column' and toggles Auto-Switch on Dock", async () => {
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          dock_auto_switch_enabled: false,
          dock_respect_bluetooth: true,
          dock_pause_on_undock: false,
          dock_toast_enabled: true,
        },
      },
      refreshStatus,
      showToast,
    });

    const columnFocusables = findNodes(
      tree,
      (n) =>
        (n.type === Focusable || n.type === "Focusable") &&
        n.props?.["flow-children"] === "column" &&
        !n.props?.onButtonDown
    );
    const toggleFocusable = columnFocusables.find((f) => {
      const t = findNodes(f, (n) => n.type === ToggleField || n.type === "ToggleField");
      return t.some((x) => x.props?.label === "Auto-Switch on Dock");
    });
    expect(toggleFocusable).toBeDefined();

    const toggles = findNodes(toggleFocusable, (n) => n.type === ToggleField || n.type === "ToggleField");
    expect(toggles.map((t) => t.props?.label)).toEqual([
      "Auto-Switch on Dock",
      "Respect Bluetooth Headphones",
      "Pause on Undock",
      "Auto-Pause on Audio Disconnect",
      "Dock Switch Toasts",
    ]);

    const autoPauseToggle = toggles.find((t) => t.props?.label === "Auto-Pause on Audio Disconnect");
    expect(autoPauseToggle?.props?.checked).toBe(true);
    await autoPauseToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("auto_pause_on_sink_loss", false);

    const autoSwitchToggle = toggles.find((t) => t.props?.label === "Auto-Switch on Dock");
    await autoSwitchToggle.props.onChange(true);
    expect(mockSetSetting).toHaveBeenCalledWith("dock_auto_switch_enabled", true);
  });

  it("renders Auto (USB-DAC / HDMI) first in Target Dock / DAC Sink selector and selects detected sink", async () => {
    mockAudioSinksState = [
      {
        name: "alsa_output.pci-0000_04_00.6.analog-stereo",
        description: "Steam Deck Speakers",
        is_default: true,
      },
      {
        name: "alsa_output.usb-FiiO_K7-00.analog-stereo",
        description: "FiiO K7 USB DAC",
        is_default: false,
      },
    ];

    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          dock_auto_switch_enabled: true,
          dock_target_sink: "auto",
        },
      },
      refreshStatus,
      showToast,
    });

    const columnFocusables = findNodes(
      tree,
      (n) =>
        (n.type === Focusable || n.type === "Focusable") &&
        n.props?.["flow-children"] === "column" &&
        !n.props?.onButtonDown
    );
    const targetFocusable = columnFocusables.find((f) => {
      const rows = findNodes(f, (n) => n.type === InteractiveRow);
      return rows.some((r) => findText(r).includes("Auto (USB-DAC / HDMI)"));
    });
    expect(targetFocusable).toBeDefined();

    const rows = findNodes(targetFocusable, (n) => n.type === InteractiveRow);
    expect(findText(rows[0])).toContain("Auto (USB-DAC / HDMI)");
    const dacRow = rows.find((r) => findText(r).includes("FiiO K7 USB DAC"));
    expect(dacRow).toBeDefined();

    await dacRow.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith(
      "dock_target_sink",
      "alsa_output.usb-FiiO_K7-00.analog-stereo"
    );
  });

  it("renders empty-state guidance when no USB-DAC or HDMI sinks are detected", () => {
    mockAudioSinksState = [
      {
        name: "alsa_output.pci-0000_04_00.6.analog-stereo",
        description: "Steam Deck Speakers",
        is_default: true,
      },
    ];

    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const text = findText(tree);
    expect(text).toContain("Auto (USB-DAC / HDMI)");
    expect(text).toContain("No External Dock / DAC Sinks Detected");
    expect(text).toContain(
      "Connect a USB-DAC or HDMI dock/display to route Deckify automatically, or keep Auto (USB-DAC / HDMI) selected for hotplug detection."
    );
  });

  it("registers dock_audio_switched listener to refresh status and sinks without firing a duplicate toast", () => {
    renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const dockListenerCall = (mockAddEventListener.mock.calls as any[][]).find(
      (c) => c[0] === "dock_audio_switched"
    );
    expect(dockListenerCall).toBeDefined();

    const handler = dockListenerCall![1];
    refreshStatus.mockClear();
    showToast.mockClear();

    handler({ action: "docked", sink: "alsa_output.usb-FiiO_K7-00.analog-stereo", sink_label: "FiiO K7 USB DAC", toast_enabled: true });
    expect(refreshStatus).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe("SettingsTab - Playback Resilience UI (Phase 17, RESIL-01 & RESIL-02)", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockAudioSinksState = null;
  });

  it("renders Playback Resilience card with live status badge ('--onevent Live (20s poll)' vs 'Fallback Poll (3s)')", () => {
    const liveTree = renderAllCategories({
      status: {
        ...mockStatus,
        resilience_status: {
          onevent_healthy: true,
          poll_interval_s: 20,
          polling_mode: "onevent",
          last_event_at: 100,
          held_bookmark: null,
          held_reason: null,
          recovering: false,
        },
      },
      refreshStatus,
      showToast,
    });
    const liveText = findText(liveTree);
    expect(liveText).toContain("Playback Resilience");
    expect(liveText).toContain("--onevent Live (20s poll)");

    const fallbackTree = renderAllCategories({
      status: {
        ...mockStatus,
        resilience_status: {
          onevent_healthy: false,
          poll_interval_s: 3,
          polling_mode: "fallback",
          last_event_at: null,
          held_bookmark: null,
          held_reason: null,
          recovering: false,
        },
      },
      refreshStatus,
      showToast,
    });
    const fallbackText = findText(fallbackTree);
    expect(fallbackText).toContain("Playback Resilience");
    expect(fallbackText).toContain("Fallback Poll (3s)");
  });

  it("toggles all 4 resilience ToggleFields and persists resilience_* keys via set_setting", async () => {
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          resilience_auto_resume: true,
          resilience_bookmark_never_expires: false,
          resilience_toast_enabled: true,
          resilience_prompt_held_enabled: true,
        },
      },
      refreshStatus,
      showToast,
    });

    const toggles = findNodes(tree, (n) => n.type === ToggleField || n.type === "ToggleField");
    const autoResumeToggle = toggles.find((t) => t.props?.label === "Auto-Resume on Wake / Wi-Fi");
    const neverExpiresToggle = toggles.find((t) => t.props?.label === "Never Expire Bookmark");
    const toastToggle = toggles.find((t) => t.props?.label === "Restore Toast Notifications");
    const promptToggle = toggles.find((t) => t.props?.label === "Prompt Held Bookmark in QAM");

    expect(autoResumeToggle?.props?.checked).toBe(true);
    expect(neverExpiresToggle?.props?.checked).toBe(false);
    expect(toastToggle?.props?.checked).toBe(true);
    expect(promptToggle?.props?.checked).toBe(true);

    await autoResumeToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("resilience_auto_resume", false);

    await neverExpiresToggle.props.onChange(true);
    expect(mockSetSetting).toHaveBeenCalledWith("resilience_bookmark_never_expires", true);

    await toastToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("resilience_toast_enabled", false);

    await promptToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("resilience_prompt_held_enabled", false);
  });

  it("renders Bookmark Expiry (Hours) SliderField (1..24, step 1) when never_expires is false and hides when true", async () => {
    const expiringTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          resilience_bookmark_never_expires: false,
          resilience_bookmark_expiry_hours: 12,
        },
      },
      refreshStatus,
      showToast,
    });

    const sliders = findNodes(
      expiringTree,
      (n) => n.type === SliderField || n.type === "SliderField"
    );
    const expirySlider = sliders.find((s) => s.props?.label === "Bookmark Expiry (Hours)");
    expect(expirySlider).toBeDefined();
    expect(expirySlider.props).toMatchObject({
      min: 1,
      max: 24,
      step: 1,
      showValue: true,
      value: 12,
    });

    await expirySlider.props.onChange(18);
    expect(mockSetSetting).toHaveBeenCalledWith("resilience_bookmark_expiry_hours", 18);

    // Clamps out-of-range values to 1..24
    await expirySlider.props.onChange(99);
    expect(mockSetSetting).toHaveBeenCalledWith("resilience_bookmark_expiry_hours", 24);

    // Hidden when resilience_bookmark_never_expires is true
    const neverTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          resilience_bookmark_never_expires: true,
          resilience_bookmark_expiry_hours: 12,
        },
      },
      refreshStatus,
      showToast,
    });
    const neverSliders = findNodes(
      neverTree,
      (n) => n.type === SliderField || n.type === "SliderField"
    );
    expect(neverSliders.find((s) => s.props?.label === "Bookmark Expiry (Hours)")).toBeUndefined();
  });

  it("renders manual Resume Bookmark and Dismiss buttons inside flow-children='horizontal' when held_bookmark is present", async () => {
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        resilience_status: {
          onevent_healthy: true,
          poll_interval_s: 20,
          polling_mode: "onevent",
          last_event_at: 100,
          held_bookmark: {
            track_uri: "spotify:track:held999",
            context_uri: "spotify:album:ctx999",
            position_ms: 95000,
            was_playing: true,
            track_name: "Nightcall",
            artist: "Kavinsky",
            saved_at: 1700000000,
          },
          held_reason: "remote_active",
          recovering: false,
        },
      },
      refreshStatus,
      showToast,
    });

    const text = findText(tree);
    expect(text).toContain("Held Session Bookmark: Nightcall — Kavinsky");
    expect(text).toContain("Yielded to another active device");

    const horizontalFocusables = findNodes(
      tree,
      (n) => (n.type === Focusable || n.type === "Focusable") && n.props?.["flow-children"] === "horizontal"
    );
    const heldButtonsGroup = horizontalFocusables.find((f) => {
      const ft = findText(f);
      return ft.includes("Resume Bookmark") && ft.includes("Dismiss");
    });
    expect(heldButtonsGroup).toBeDefined();

    const buttons = findNodes(
      heldButtonsGroup,
      (n) => n.type === DialogButton || n.type === "DialogButton" || n.type?.name === "DeckifyPillButton"
    );
    const resumeBtn = buttons.find((b) => findText(b) === "Resume Bookmark");
    const dismissBtn = buttons.find((b) => findText(b) === "Dismiss");
    expect(resumeBtn).toBeDefined();
    expect(dismissBtn).toBeDefined();

    await resumeBtn.props.onClick();
    expect(mockRestoreBookmark).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Bookmark restored");

    await dismissBtn.props.onClick();
    expect(mockDismissBookmark).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Bookmark dismissed");
  });
});

describe("SettingsTab - Bluetooth & Media Controls (MPRIS2) UI (Phase 18)", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockAudioSinksState = null;
  });

  it("renders Bluetooth & Media Controls (MPRIS2) card with 'Active (Bluetooth Ready)' badge in #1db954 when enabled, bus registered, and proxy running", () => {
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          mpris_enabled: true,
          mpris_auto_proxy: true,
        },
        mpris_status: {
          enabled: true,
          bus_registered: true,
          proxy_running: true,
          proxy_managed: true,
          proxy_available: true,
          status: "active",
          bus_name: "org.mpris.MediaPlayer2.deckify",
        },
      },
      refreshStatus,
      showToast,
    });

    const text = findText(tree);
    expect(text).toContain("Bluetooth & Media Controls (MPRIS2)");
    expect(text).toContain("Active (Bluetooth Ready)");

    const spans = findNodes(tree, (n) => n.type === "span");
    const badgeSpan = spans.find((s) => findText(s) === "Active (Bluetooth Ready)");
    expect(badgeSpan).toBeDefined();
    expect(badgeSpan.props.style.color).toBe("var(--deckify-accent, #1DB954)");
  });

  it("displays 'D-Bus Active (mpris-proxy unavailable)' when proxy_running is false and 'Disabled' when mpris_enabled is false", () => {
    const unavailableTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          mpris_enabled: true,
          mpris_auto_proxy: true,
        },
        mpris_status: {
          enabled: true,
          bus_registered: true,
          proxy_running: false,
          proxy_managed: false,
          proxy_available: false,
          status: "proxy_unavailable",
          bus_name: "org.mpris.MediaPlayer2.deckify",
        },
      },
      refreshStatus,
      showToast,
    });
    expect(findText(unavailableTree)).toContain("D-Bus Active (mpris-proxy unavailable)");

    const disabledTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          mpris_enabled: false,
          mpris_auto_proxy: true,
        },
        mpris_status: {
          enabled: false,
          bus_registered: false,
          proxy_running: false,
          proxy_managed: false,
          proxy_available: true,
          status: "disabled",
          bus_name: "org.mpris.MediaPlayer2.deckify",
        },
      },
      refreshStatus,
      showToast,
    });
    expect(findText(disabledTree)).toContain("Disabled");
  });

  it("toggles Enable MPRIS2 Media Controls and Auto-Start BlueZ mpris-proxy and persists via set_setting", async () => {
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          mpris_enabled: true,
          mpris_auto_proxy: true,
        },
        mpris_status: {
          enabled: true,
          bus_registered: true,
          proxy_running: true,
          proxy_managed: true,
          proxy_available: true,
          status: "active",
          bus_name: "org.mpris.MediaPlayer2.deckify",
        },
      },
      refreshStatus,
      showToast,
    });

    const toggles = findNodes(
      tree,
      (n) => n.type === ToggleField || n.type === "ToggleField"
    );
    const mprisToggle = toggles.find((t) => t.props?.label === "Enable MPRIS2 Media Controls");
    const proxyToggle = toggles.find((t) => t.props?.label === "Auto-Start BlueZ mpris-proxy");

    expect(mprisToggle).toBeDefined();
    expect(proxyToggle).toBeDefined();

    await mprisToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("mpris_enabled", false);
    expect(showToast).toHaveBeenCalledWith("MPRIS2 media controls disabled");

    await proxyToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("mpris_auto_proxy", false);
    expect(showToast).toHaveBeenCalledWith("Auto mpris-proxy disabled");
  });

  it("hides Auto-Start BlueZ mpris-proxy ToggleField when mpris_enabled is false", () => {
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          mpris_enabled: false,
          mpris_auto_proxy: true,
        },
        mpris_status: {
          enabled: false,
          bus_registered: false,
          proxy_running: false,
          proxy_managed: false,
          proxy_available: true,
          status: "disabled",
          bus_name: "org.mpris.MediaPlayer2.deckify",
        },
      },
      refreshStatus,
      showToast,
    });

    const toggles = findNodes(
      tree,
      (n) => n.type === ToggleField || n.type === "ToggleField"
    );
    expect(toggles.find((t) => t.props?.label === "Enable MPRIS2 Media Controls")).toBeDefined();
    expect(toggles.find((t) => t.props?.label === "Auto-Start BlueZ mpris-proxy")).toBeUndefined();
  });
});

describe("SettingsTab - Silent HUD Banner & In-Game Quick Chords (Phase 20)", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockAudioSinksState = null;
    mockSetSetting.mockResolvedValue({ ok: true });
  });

  it("mounts ChordBindingsCard as JSX inside Notifications & Controller Shortcuts with defaults and custom status settings", () => {
    const defaultTree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });
    const notificationsCard = findNodes(
      defaultTree,
      (n) => n.type === "div" && findText(n).includes("Notifications & Controller Shortcuts") && !findText(n).includes("Playback Engine")
    )[0];
    expect(notificationsCard).toBeDefined();

    const defaultCard = findNodes(notificationsCard, (n) => n.type === ChordBindingsCard)[0];
    expect(defaultCard).toBeDefined();
    expect(defaultCard.props.silentBannerEnabled).toBe(true);
    expect(defaultCard.props.chordsEnabled).toBe(true);
    expect(defaultCard.props.bindings).toEqual(DEFAULT_CHORD_BINDINGS);

    const customBindings = {
      ...DEFAULT_CHORD_BINDINGS,
      toggle_like: [3, 23],
      cycle_pinned: [24],
    };
    const customTree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          silent_banner_enabled: false,
          gamepad_chords_enabled: false,
          gamepad_chord_bindings: customBindings,
        },
      },
      refreshStatus,
      showToast,
    });
    const customCard = findNodes(customTree, (n) => n.type === ChordBindingsCard)[0];
    expect(customCard.props.silentBannerEnabled).toBe(false);
    expect(customCard.props.chordsEnabled).toBe(false);
    expect(customCard.props.bindings).toEqual(customBindings);
  });

  it("persists silent_banner_enabled and shows toast via ChordBindingsCard onToggleSilentBanner", async () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });
    const card = findNodes(tree, (n) => n.type === ChordBindingsCard)[0];

    await card.props.onToggleSilentBanner(false);
    expect(mockSetSetting).toHaveBeenCalledWith("silent_banner_enabled", false);
    expect(showToast).toHaveBeenCalledWith("Silent HUD banner disabled");
    expect(refreshStatus).toHaveBeenCalledTimes(1);

    await card.props.onToggleSilentBanner(true);
    expect(mockSetSetting).toHaveBeenCalledWith("silent_banner_enabled", true);
    expect(showToast).toHaveBeenCalledWith("Silent HUD banner enabled");
  });

  it("saves full 8-action gamepad_chord_bindings map and rolls back with toast on backend failure or rejection", async () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });
    const card = findNodes(tree, (n) => n.type === ChordBindingsCard)[0];

    const savedOk = await card.props.onSaveBindings({
      toggle_like: [3, 23],
    });
    expect(savedOk).toBe(true);
    const savedPayload = mockSetSetting.mock.calls[0]?.[1];
    expect(mockSetSetting).toHaveBeenCalledWith("gamepad_chord_bindings", expect.any(Object));
    expect(Object.keys(savedPayload).sort()).toEqual(CHORD_ACTIONS.map((a) => a.id).sort());
    expect(savedPayload.toggle_like).toEqual([3, 23]);
    expect(savedPayload.previous).toEqual(DEFAULT_CHORD_BINDINGS.previous);
    expect(refreshStatus).toHaveBeenCalledTimes(1);

    refreshStatus.mockClear();
    showToast.mockClear();
    mockSetSetting.mockResolvedValueOnce({ ok: false, error: "Rejected" });
    const failedOkFalse = await card.props.onSaveBindings({
      ...DEFAULT_CHORD_BINDINGS,
      toggle_like: [4, 24],
    });
    expect(failedOkFalse).toBe(false);
    expect(showToast).toHaveBeenCalledWith("Failed to save chord bindings — try again.");
    expect(refreshStatus).not.toHaveBeenCalled();

    showToast.mockClear();
    mockSetSetting.mockRejectedValueOnce(new Error("RPC error"));
    const failedReject = await card.props.onSaveBindings({
      ...DEFAULT_CHORD_BINDINGS,
      toggle_like: [4, 24],
    });
    expect(failedReject).toBe(false);
    expect(showToast).toHaveBeenCalledWith("Failed to save chord bindings — try again.");
    expect(refreshStatus).not.toHaveBeenCalled();
  });

  it("renders Notification / Banner Corner 4-button selector even when overlay_enabled is false and saves silent_banner_position", async () => {
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          overlay_enabled: false,
          overlay_position: "top-right",
          silent_banner_position: "bottom-left",
        },
      },
      refreshStatus,
      showToast,
    });

    const notificationsCard = findNodes(
      tree,
      (n) => n.type === "div" && findText(n).includes("Notifications & Controller Shortcuts") && !findText(n).includes("Playback Engine")
    )[0];
    expect(notificationsCard).toBeDefined();
    expect(findText(notificationsCard)).toContain("Notification / Banner Corner");

    const cornerRows = findNodes(
      notificationsCard,
      (n) =>
        n.type === InteractiveRow &&
        ["top left", "top right", "bottom left", "bottom right"].includes(findText(n).trim().toLowerCase())
    );
    expect(cornerRows).toHaveLength(4);
    expect(cornerRows.find((r) => findText(r).trim().toLowerCase() === "bottom left")?.props.active).toBe(true);
    expect(cornerRows.find((r) => findText(r).trim().toLowerCase() === "top right")?.props.active).toBe(false);

    const topLeftRow = cornerRows.find((r) => findText(r).trim().toLowerCase() === "top left")!;
    await topLeftRow.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("silent_banner_position", "top-left");
    expect(showToast).toHaveBeenCalledWith("Notification corner: top-left");
  });
});

describe("SettingsTab - Accent Theme & Handheld Battery Eco-Mode (Phase 21, THEME-01 & ECO-01)", () => {
  let refreshStatus: any;
  let showToast: any;

  const baseStatus: StatusResponse = {
    authenticated: true,
    librespot_running: true,
    play_state: "playing",
    track: null,
    position_ms: 0,
    is_playing: true,
    volume: 50,
    settings: {
      audio_backend: "librespot",
      audio_quality: "320",
      bitrate: 320,
      normalisation: true,
      gapless: true,
      autoplay: true,
      accent_theme: "spotify_green",
      eco_mode_enabled: true,
      eco_timeout_minutes: 15,
      eco_sleep_spotify_client: false,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAudioSinksState = null;
    refreshStatus = vi.fn();
    showToast = vi.fn();
  });

  it("renders Accent Theme card with 3 horizontal auto-width pills and saves accent_theme", async () => {
    const tree = renderAllCategories({
      status: {
        ...baseStatus,
        settings: { ...baseStatus.settings!, accent_theme: "dynamic_album" },
      },
      refreshStatus,
      showToast,
    });

    const themeCard = findNodes(
      tree,
      (n) => n.type === "div" && findText(n).includes("Accent Theme") && !findText(n).includes("Playback Engine")
    )[0];
    expect(themeCard).toBeDefined();
    expect(findText(themeCard)).toContain("Adapts to the active track's album art");

    const horizontalRow = findNodes(
      themeCard,
      (n) => n.type === Focusable && n.props?.["flow-children"] === "horizontal"
    )[0];
    expect(horizontalRow).toBeDefined();

    const pills = findNodes(horizontalRow, (n) => typeof n.type === "function" && n.type.name === "InteractiveRow");
    expect(pills).toHaveLength(3);
    for (const pill of pills) {
      expect(pill.props.style).toMatchObject({
        width: "auto",
        minHeight: 44,
      });
    }

    const bluePill = pills.find((p) => findText(p).includes("SteamOS Deck Blue"))!;
    expect(bluePill).toBeDefined();
    await bluePill.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("accent_theme", "steamos_blue");
  });

  it("renders Handheld Battery Eco-Mode live status badges and persists eco settings", async () => {
    const onBatteryTree = renderAllCategories({
      status: baseStatus,
      ecoStatus: {
        enabled: true,
        has_battery: true,
        on_battery: true,
        is_docked: false,
        is_game_running: true,
        animations_suspended: true,
        engine_sleeping: false,
        sleep_spotify_client: false,
        timeout_minutes: 15,
        paused_seconds: 0,
        status: "on_battery_active",
      },
      refreshStatus,
      showToast,
    });
    expect(findText(onBatteryTree)).toContain("On Battery — Active");

    const sleepingTree = renderAllCategories({
      status: baseStatus,
      ecoStatus: {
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
      },
      refreshStatus,
      showToast,
    });
    expect(findText(sleepingTree)).toContain("Engine Sleeping");

    const bypassedTree = renderAllCategories({
      status: {
        ...baseStatus,
        settings: { ...baseStatus.settings!, eco_mode_enabled: false },
      },
      ecoStatus: {
        enabled: false,
        has_battery: true,
        on_battery: false,
        is_docked: true,
        is_game_running: false,
        animations_suspended: false,
        engine_sleeping: false,
        sleep_spotify_client: false,
        timeout_minutes: 15,
        paused_seconds: 0,
        status: "bypassed",
      },
      refreshStatus,
      showToast,
    });
    expect(findText(bypassedTree)).toContain("Bypassed (AC / Docked / Desktop)");

    const ecoCard = findNodes(
      onBatteryTree,
      (n) => n.type === "div" && findText(n).includes("Handheld Battery Eco-Mode") && !findText(n).includes("Playback Engine")
    )[0];
    const toggles = findNodes(ecoCard, (n) => n.type === ToggleField);
    const enableToggle = toggles.find((t) => t.props?.label === "Enable Battery Eco-Mode")!;
    const spotifyClientToggle = toggles.find((t) => t.props?.label === "Sleep Official Spotify Client")!;
    const timeoutSlider = findNodes(ecoCard, (n) => n.type === SliderField).find(
      (s) => s.props?.label === "Inactivity Sleep Timeout"
    )!;

    expect(timeoutSlider.props).toMatchObject({ min: 5, max: 30, step: 5, showValue: true, value: 15 });

    await enableToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("eco_mode_enabled", false);

    await timeoutSlider.props.onChange(20);
    expect(mockSetSetting).toHaveBeenCalledWith("eco_timeout_minutes", 20);

    await spotifyClientToggle.props.onChange(true);
    expect(mockSetSetting).toHaveBeenCalledWith("eco_sleep_spotify_client", true);

    const disabledEcoCard = findNodes(
      bypassedTree,
      (n) => n.type === "div" && findText(n).includes("Handheld Battery Eco-Mode") && !findText(n).includes("Playback Engine")
    )[0];
    const disabledSlider = findNodes(disabledEcoCard, (n) => n.type === SliderField).find(
      (s) => s.props?.label === "Inactivity Sleep Timeout"
    )!;
    const disabledSpotifyToggle = findNodes(disabledEcoCard, (n) => n.type === ToggleField).find(
      (t) => t.props?.label === "Sleep Official Spotify Client"
    )!;
    expect(disabledSlider.props.disabled).toBe(true);
    expect(disabledSpotifyToggle.props.disabled).toBe(true);
  });
});

describe("Native Crossfade (RADIO-02)", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockSetSetting.mockResolvedValue({ ok: true });
  });

  it("renders CrossfadeSettingRow inside Playback & Audiophile Features with Crossfade SliderField", () => {
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        audio_backend: "spotify_client",
        settings: {
          ...mockStatus.settings!,
          audio_backend: "spotify_client",
          crossfade_seconds: 5,
        },
      },
      refreshStatus,
      showToast,
    });

    const playbackCard = findNodes(
      tree,
      (n) => n.type === "div" && findText(n).includes("Playback & Audiophile Features") && !findText(n).includes("Playback Engine")
    )[0];
    expect(playbackCard).toBeDefined();

    const rowNode = findNodes(playbackCard, (n) => n.type === CrossfadeSettingRow)[0];
    expect(rowNode).toBeDefined();
    expect(rowNode.props.initialValue).toBe(5);
    expect(rowNode.props.audioBackend).toBe("spotify_client");

    const rowTree = CrossfadeSettingRow(rowNode.props);
    const slider = findNodes(rowTree, (n) => n.type === SliderField || n.type === "SliderField")[0];
    expect(slider).toBeDefined();
    expect(slider.props).toMatchObject({
      label: "Crossfade",
      description: "Smoothly blend between tracks (0s = Off). Syncs live with Official Spotify Client.",
      disabled: false,
      min: 0,
      max: 12,
      step: 1,
      showValue: true,
      valueSuffix: "s",
      value: 5,
    });
  });

  it("disables CrossfadeSettingRow with Official Spotify Client explanation when audioBackend is librespot", async () => {
    vi.useFakeTimers();
    try {
      const rowTree = CrossfadeSettingRow({
        initialValue: 4,
        audioBackend: "librespot",
        showToast,
        refreshStatus,
      });
      expect((rowTree as any).props.style).toMatchObject({ opacity: 0.6 });
      const slider = findNodes(rowTree, (n) => n.type === SliderField || n.type === "SliderField")[0];
      expect(slider).toBeDefined();
      expect(slider.props.disabled).toBe(true);
      expect(slider.props.description).toBe(
        "Requires Official Spotify Client. librespot streams a single track at a time and does not support overlapping crossfade."
      );

      slider.props.onChange(8);
      await vi.advanceTimersByTimeAsync(300);
      expect(mockSetSetting).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("debounces set_setting('crossfade_seconds', clamped) by 300ms and shows error toast on failure", async () => {
    vi.useFakeTimers();
    try {
      const rowTree = CrossfadeSettingRow({
        initialValue: 0,
        audioBackend: "spotify_client",
        showToast,
        refreshStatus,
      });
      const slider = findNodes(rowTree, (n) => n.type === SliderField || n.type === "SliderField")[0];

      // Trigger rapid changes; should clamp 20 -> 12 and debounce 300ms
      slider.props.onChange(4);
      slider.props.onChange(20);
      expect(mockSetSetting).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(299);
      expect(mockSetSetting).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(mockSetSetting).toHaveBeenCalledTimes(1);
      expect(mockSetSetting).toHaveBeenCalledWith("crossfade_seconds", 12);
      expect(refreshStatus).toHaveBeenCalledTimes(1);

      // Failure path shows error toast
      mockSetSetting.mockResolvedValueOnce({ ok: false, error: "save failed" });
      slider.props.onChange(6);
      await vi.advanceTimersByTimeAsync(300);
      expect(mockSetSetting).toHaveBeenCalledWith("crossfade_seconds", 6);
      expect(showToast).toHaveBeenCalledWith("Failed to save Crossfade setting — please try again.");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("SettingsTab - Offline Travel Mode & Storage Downloads Manager (Phase 28)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Offline & Travel Mode toggles and invokes set_travel_mode / updateSetting", async () => {
    const onUpdateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const refreshStatus = vi.fn();

    const tree = OfflineTravelSection({
      travelModeEnabled: false,
      travelModeAutoEnabled: true,
      offlineMinFreeGb: 3.0,
      offlineStoragePath: "~/.local/share/spotify",
      onUpdateSetting,
      showToast,
      refreshStatus,
    });

    const toggles = findNodes(tree, (n) => n.type === ToggleField || n.type === "ToggleField");
    const manualToggle = toggles.find((t) => t.props.label === "Offline / Travel Mode");
    const autoToggle = toggles.find((t) => t.props.label === "Auto-Activate on Wi-Fi Disconnect");
    expect(manualToggle).toBeDefined();
    expect(autoToggle).toBeDefined();

    await manualToggle.props.onChange(true);
    expect(mockSetTravelMode).toHaveBeenCalledWith(true, true);

    await autoToggle.props.onChange(false);
    expect(mockSetTravelMode).toHaveBeenCalledWith(false, false, false);
    expect(onUpdateSetting).toHaveBeenCalledWith("travel_mode_auto_enabled", false);
  });

  it("renders Minimum Free Space Guardrail slider, Offline Storage Path TextField, and Apply Storage Path button", async () => {
    const onUpdateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const refreshStatus = vi.fn();

    const tree = OfflineTravelSection({
      travelModeEnabled: false,
      travelModeAutoEnabled: true,
      offlineMinFreeGb: 3.0,
      offlineStoragePath: "/run/media/mmcblk0p1/SpotifyOffline",
      onUpdateSetting,
      showToast,
      refreshStatus,
    });

    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const minFreeSlider = sliders.find((s) => s.props.label === "Minimum Free Space Guardrail (GB)");
    expect(minFreeSlider).toBeDefined();
    expect(minFreeSlider.props.value).toBe(3.0);
    await minFreeSlider.props.onChange(5.0);
    expect(onUpdateSetting).toHaveBeenCalledWith("offline_min_free_gb", 5.0);

    const textFields = findNodes(tree, (n) => n.type === TextField || n.type === "TextField");
    expect(textFields.some((f) => f.props.label === "Offline Storage Path")).toBe(true);

    const applyBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "apply-storage-path-btn")[0];
    expect(applyBtn).toBeDefined();
    expect(applyBtn.props.style.width).toBe("auto");
    expect(applyBtn.props.style.flexShrink).toBe(0);
    await applyBtn.props.onClick();
    expect(mockSetOfflineStoragePath).toHaveBeenCalledWith("/run/media/mmcblk0p1/SpotifyOffline");
  });

  it("renders BulkDeleteConfirmModal with onCancelButton/vgp_oncancel trap and guarded remove_all_offline_downloads", async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const modalTree = BulkDeleteConfirmModal({
      count: 4,
      isBusy: false,
      onCancel,
      onConfirm,
    });

    expect(JSON.stringify(modalTree)).toContain("Are you sure you want to remove all 4 offline downloads?");
    const focusables = findNodes(modalTree, (n) => n.type === Focusable || n.type === "Focusable");
    const modalFocusable = focusables.find((f) => typeof f.props?.onCancelButton === "function");
    expect(modalFocusable).toBeDefined();
    expect(typeof modalFocusable.props.vgp_oncancel).toBe("function");

    modalFocusable.props.onCancelButton();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(mockRemoveAllOfflineDownloads).not.toHaveBeenCalled();

    const confirmBtn = findNodes(modalTree, (n) => n.props?.["data-testid"] === "confirm-bulk-delete-btn")[0];
    expect(confirmBtn.props.style.width).toBe("auto");
    expect(confirmBtn.props.style.flexShrink).toBe(0);
    confirmBtn.props.onClick();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("SettingsTab TvSettingsCard (TV-01 / TV-02)", () => {
  it("renders TvSettingsCard with tv_auto_activate_mode, tv_visualizer_enabled, tv_visualizer_style, and tv_burnin_guard_enabled controls", () => {
    const tree = renderAllCategories({
      status: {
        settings: {
          tv_auto_activate_mode: "on_open",
          tv_visualizer_enabled: true,
          tv_visualizer_style: "mirrored_bars",
          tv_burnin_guard_enabled: true,
        },
        tv_context: {
          is_steam_machine: true,
          is_tv_connected: true,
          hardware_label: "Steam Machine (HDMI)",
        },
      } as any,
      refreshStatus: vi.fn(),
      showToast: vi.fn(),
    }) as any;

    const cardNode = findNodes(
      tree,
      (n) => typeof n.type === "function" && n.props?.autoActivateMode === "on_open"
    )[0];
    expect(cardNode).toBeDefined();
    expect(cardNode.props.visualizerEnabled).toBe(true);
    expect(cardNode.props.visualizerStyle).toBe("mirrored_bars");
    expect(cardNode.props.burnInGuardEnabled).toBe(true);
    expect(cardNode.props.tvConnected).toBe(true);

    const renderedCard = (cardNode.type as (p: any) => any)(cardNode.props);
    expect(JSON.stringify(renderedCard)).toContain("TV Split-View");
    expect(JSON.stringify(renderedCard)).toContain("Steam Machine (HDMI)");

    const hotplugBtn = findNodes(renderedCard, (n) => n.props?.["data-testid"] === "tv-auto-hotplug-btn")[0];
    expect(hotplugBtn).toBeDefined();
    hotplugBtn.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("tv_auto_activate_mode", "live_hotplug");

    const stripBtn = findNodes(renderedCard, (n) => n.props?.["data-testid"] === "tv-style-bottom-strip-btn")[0];
    expect(stripBtn).toBeDefined();
    stripBtn.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("tv_visualizer_style", "bottom_strip");

    const toggles = findNodes(renderedCard, (n) => n.type === ToggleField || n.type === "ToggleField");
    expect(toggles.some((t) => t.props.label === "Enable 16-Band Spectrum Visualizer")).toBe(true);
    expect(toggles.some((t) => t.props.label === "Ambient / Burn-in Guard")).toBe(true);
  });
});

describe("SettingsTab Deck Wrapped & BackupManagerCard (STATS-01 / STATS-02)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders 'Track Deck Wrapped Listening Stats' ToggleField bound to stats_tracking_enabled and BackupManagerCard", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...(mockStatus.settings as any),
          stats_tracking_enabled: true,
        },
      },
      refreshStatus,
      showToast,
    }) as any;

    const toggles = findNodes(tree, (n) => n.type === ToggleField || n.type === "ToggleField");
    const statsToggle = toggles.find((t) => t.props.label === "Track Deck Wrapped Listening Stats");
    expect(statsToggle).toBeDefined();
    expect(statsToggle.props.checked).toBe(true);

    await statsToggle.props.onChange(false);
    expect(mockSetSetting).toHaveBeenCalledWith("stats_tracking_enabled", false);
    expect(showToast).toHaveBeenCalledWith("Deck Wrapped tracking paused");

    const backupCardNode = findNodes(
      tree,
      (n) => n.type === BackupManagerCard
    )[0];
    expect(backupCardNode).toBeDefined();
    expect(backupCardNode.props.refreshStatus).toBe(refreshStatus);
    expect(backupCardNode.props.showToast).toBe(showToast);
  });

  it("BackupManagerCard loads list_profile_backups, renders 'No Backups Saved' when empty, and calls create_profile_backup on 'Create Backup'", async () => {
    mockListProfileBackups.mockResolvedValueOnce({ ok: true, backups: [] });
    const showToast = vi.fn();
    const refreshStatus = vi.fn();

    const tree = BackupManagerCard({ refreshStatus, showToast }) as any;
    expect(mockListProfileBackups).toHaveBeenCalledTimes(1);
    expect(findText(tree)).toContain("Profile Backup & Restore");
    expect(findText(tree)).toContain("No Backups Saved");

    const createBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "create-backup-btn")[0];
    expect(createBtn).toBeDefined();
    expect(createBtn.props.style.width).toBe("auto");
    await createBtn.props.onClick();
    expect(mockCreateProfileBackup).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Backup saved: deckify-backup-20261202-120000.json");
  });

  it("RestoreBackupConfirmModal sets initial focus on Cancel via requestAnimationFrame, traps B/Escape, and displays timestamp + summary", () => {
    const cancelFocus = vi.fn();
    const origRaf = globalThis.requestAnimationFrame;
    const origCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as any;
    globalThis.cancelAnimationFrame = vi.fn() as any;

    try {
      const onCancel = vi.fn();
      const onConfirm = vi.fn();
      const backup = {
        filename: "deckify-backup-20261202-120000.json",
        created_at: "2026-12-02T12:00:00+00:00",
        size_bytes: 2048,
        summary: {
          game_profiles: 3,
          pinned_playlists: 2,
          lyric_offsets: 4,
          listening_hours: 12.5,
        },
      };

      const modalTree = RestoreBackupConfirmModal({
        backup,
        isBusy: false,
        onCancel,
        onConfirm,
      }) as any;

      const text = findText(modalTree);
      expect(text).toContain("Restore Profile Backup?");
      expect(text).toContain("deckify-backup-20261202-120000.json");
      expect(text).toContain("3 game profiles · 2 pinned · 4 lyric offsets · 12.5h");

      const focusables = findNodes(modalTree, (n) => n.type === Focusable || n.type === "Focusable");
      const modalFocusable = focusables.find((f) => typeof f.props?.onCancelButton === "function");
      expect(modalFocusable).toBeDefined();
      expect(typeof modalFocusable.props.vgp_oncancel).toBe("function");

      const cancelBtn = findNodes(modalTree, (n) => n.props?.["data-testid"] === "cancel-restore-backup-btn")[0];
      expect(cancelBtn).toBeDefined();
      cancelBtn.props.ref = { current: { focus: cancelFocus } };

      modalFocusable.props.onCancelButton();
      expect(onCancel).toHaveBeenCalledTimes(1);

      const mergeBtn = findNodes(modalTree, (n) => n.props?.["data-testid"] === "merge-restore-backup-btn")[0];
      const replaceBtn = findNodes(modalTree, (n) => n.props?.["data-testid"] === "replace-restore-backup-btn")[0];
      mergeBtn.props.onClick();
      expect(onConfirm).toHaveBeenCalledWith("merge", false);
      replaceBtn.props.onClick();
      expect(onConfirm).toHaveBeenCalledWith("replace", false);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancelRaf;
    }
  });

  it("DeleteBackupConfirmModal traps B/Escape on Cancel and invokes delete_profile_backup only on confirm", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const backup = {
      filename: "deckify-backup-20261202-120000.json",
      created_at: "2026-12-02T12:00:00+00:00",
      size_bytes: 1024,
      summary: { game_profiles: 1, pinned_playlists: 1, lyric_offsets: 0, listening_hours: 1.0 },
    };

    const modalTree = DeleteBackupConfirmModal({
      backup,
      isBusy: false,
      onCancel,
      onConfirm,
    }) as any;

    expect(findText(modalTree)).toContain("Remove deckify-backup-20261202-120000.json from ~/.config/deckify/backups/?");
    const focusables = findNodes(modalTree, (n) => n.type === Focusable || n.type === "Focusable");
    const modalFocusable = focusables.find((f) => typeof f.props?.onCancelButton === "function");
    modalFocusable.props.vgp_oncancel();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(mockDeleteProfileBackup).not.toHaveBeenCalled();

    const confirmBtn = findNodes(modalTree, (n) => n.props?.["data-testid"] === "confirm-delete-backup-btn")[0];
    confirmBtn.props.onClick();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("SettingsTab - CJK Romanization & Clear Lyrics Cache (Phase 23, LYRICS-01 & LYRICS-02)", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockAudioSinksState = null;
    mockClearLyricsCache.mockResolvedValue({ ok: true, deleted: 4 });
  });

  it("toggles Romanize CJK Lyrics, switches Romanization Display (Dual-Line / Romanized Only), and toggles Romanize In-Game Overlay", async () => {
    const tree = renderAllCategories({
      status: {
        ...mockStatus,
        settings: {
          ...mockStatus.settings!,
          romanize_lyrics_enabled: false,
          romanize_display_style: "dual",
          romanize_overlay_enabled: false,
        },
      },
      refreshStatus,
      showToast,
    });

    const rows = findNodes(tree, (n) => n.type === InteractiveRow);
    const romanizeRow = rows.find((r) => findText(r).includes("Romanize CJK Lyrics"));
    expect(romanizeRow).toBeDefined();
    expect(findText(romanizeRow)).toContain("OFF");
    await romanizeRow.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("romanize_lyrics_enabled", true);
    expect(showToast).toHaveBeenCalledWith("CJK lyric romanization enabled");

    const dualBtn = rows.find((r) => findText(r).trim() === "Dual-Line");
    const romOnlyBtn = rows.find((r) => findText(r).trim() === "Romanized Only");
    expect(dualBtn).toBeDefined();
    expect(romOnlyBtn).toBeDefined();
    expect(dualBtn.props.active).toBe(true);
    expect(romOnlyBtn.props.active).toBe(false);

    await romOnlyBtn.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("romanize_display_style", "romanized_only");

    const overlayRow = rows.find((r) => findText(r).includes("Romanize In-Game Overlay"));
    expect(overlayRow).toBeDefined();
    expect(findText(overlayRow)).toContain("OFF");
    await overlayRow.props.onClick();
    expect(mockSetSetting).toHaveBeenCalledWith("romanize_overlay_enabled", true);
    expect(showToast).toHaveBeenCalledWith("Overlay romanization enabled");
  });

  it("invokes clear_lyrics_cache RPC on Clear Lyrics Cache button click and handles failure", async () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });

    const buttons = findNodes(tree, (n) => n.type === DialogButton || n.type === "DialogButton" || n.type?.name === "DeckifyPillButton");
    const clearBtn = buttons.find((b) => findText(b).includes("Clear Lyrics Cache"));
    expect(clearBtn).toBeDefined();

    await clearBtn.props.onClick();
    expect(mockClearLyricsCache).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Lyrics cache cleared.");

    mockClearLyricsCache.mockResolvedValueOnce({ ok: false, error: "Permission denied" });
    await clearBtn.props.onClick();
    expect(showToast).toHaveBeenCalledWith("Failed to clear lyrics cache — check filesystem permissions.");
  });
});

describe("SettingsTab - 32-UI-SPEC Compliance (261203-u7s)", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockAudioSinksState = null;
    mockDeprecationWarningsState = null;
    mockEmptyArrayCallCount = 0;
  });

  it("renders SettingsTab section h2 with fontWeight 700", () => {
    const tree = renderAllCategories({
      status: mockStatus,
      refreshStatus,
      showToast,
    });
    const h2s = findNodes(tree, (n) => n.type === "h2");
    expect(h2s.length).toBeGreaterThan(0);
    expect(h2s[0].props.style).toMatchObject({ fontSize: 20, fontWeight: 700 });
  });

  it("renders dev-deprecation-banner with 32-UI-SPEC copy, typography, spacing, and rgba tokens", () => {
    mockDeprecationWarningsState = [
      { category: "settings", key: "old_key_1", replacement: "new_key_1" },
      { category: "rpc", key: "legacy_rpc", replacement: "new_rpc" },
    ];
    const devStatus: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        dev_mode: true,
      } as any,
    };

    const tree = renderAllCategories({
      status: devStatus,
      refreshStatus,
      showToast,
    });

    const banner = findNodes(tree, (n) => n.props?.["data-testid"] === "dev-deprecation-banner")[0];
    expect(banner).toBeDefined();
    expect(banner.props.style).toMatchObject({
      padding: "12px 16px",
      background: "rgba(255, 193, 7, 0.14)",
      border: "1px solid rgba(255, 193, 7, 0.35)",
      color: "#FFD54F",
    });
    expect(banner.props.style.fontSize).toBeUndefined();

    const children = banner.props.children;
    const heading = children[0];
    expect(heading.props.style).toMatchObject({
      fontSize: 16,
      fontWeight: 700,
      lineHeight: 1.2,
    });
    expect(heading.props.children).toBe(
      "Dev Notice: 2 deprecated v1 setting key(s) or legacy API alias(es) used this session. Check Decky logs for migration details.",
    );

    const warningRows = children[1];
    expect(warningRows.length).toBe(2);
    expect(warningRows[0].props.style).toMatchObject({
      fontSize: 14,
      fontWeight: 400,
      lineHeight: 1.5,
      opacity: 0.9,
    });
  });

  it("binds all 8 remaining SliderField controls to SETTINGS_META min, max, step, and default", async () => {
    const { SETTINGS_META } = await import("../../contracts/settingsMeta");
    const statusWithAllSections: StatusResponse = {
      ...mockStatus,
      settings: {
        ...mockStatus.settings!,
        auto_ducking: true,
        ducking_mode: "fixed",
        voice_ducking_enabled: true,
        overlay_enabled: true,
      },
    };
    const settingsAny = statusWithAllSections.settings as any;
    delete settingsAny.auto_ducking_volume;
    delete settingsAny.duck_fade_down_duration;
    delete settingsAny.duck_fade_up_duration;
    delete settingsAny.voice_ducking_hold_delay;
    delete settingsAny.overlay_autohide_duration_s;
    delete settingsAny.overlay_lyrics_offset_ms;
    delete settingsAny.trigger_seek_seconds;
    delete settingsAny.trigger_page_size;

    const tree = renderAllCategories({
      status: statusWithAllSections,
      refreshStatus,
      showToast,
    });

    const sliders = findNodes(tree, (n) => n.type === SliderField || n.type === "SliderField");
    const checkSlider = (label: string, metaKey: string) => {
      const slider = sliders.find((s) => s.props?.label === label);
      expect(slider, `Missing slider: ${label}`).toBeDefined();
      const meta = SETTINGS_META[metaKey];
      expect(slider.props).toMatchObject({
        min: meta.min,
        max: meta.max,
        step: meta.step,
        value: meta.default,
      });
    };

    checkSlider("Fixed Target Volume (%)", "audio.auto_ducking_volume");
    checkSlider("Fade Down Speed (s)", "audio.duck_fade_down_duration");
    checkSlider("Fade Up Speed (s)", "audio.duck_fade_up_duration");
    checkSlider("Silence Hold Delay (s)", "audio.voice_ducking_hold_delay");
    checkSlider("Auto-Hide Duration (Seconds)", "overlay.overlay_autohide_duration_s");
    checkSlider("Lyrics Latency Offset (ms)", "overlay.overlay_lyrics_offset_ms");
    checkSlider("Seek Step (Seconds)", "chords.trigger_seek_seconds");
    checkSlider("Library Page Jump (Items)", "chords.trigger_page_size");
  });

  it("renders translated page title and section headers when setUiLanguage('nl') is active", async () => {
    const { setUiLanguage, LOCALE_DICTIONARIES, clearLoadedLocales } = await import("../../i18n");
    const { nl } = await import("../../i18n/locales/nl");
    LOCALE_DICTIONARIES.nl = nl;
    setUiLanguage("nl");
    try {
      const tree = renderAllCategories({
        status: mockStatus,
        refreshStatus,
        showToast,
      });

      expect(findNodes(tree, (n) => n === "Instellingen & Engine-functies").length).toBeGreaterThan(0);
      expect(findNodes(tree, (n) => n === "Afspeelengine").length).toBeGreaterThan(0);
      expect(findNodes(tree, (n) => n === "Audiokwaliteit").length).toBeGreaterThan(0);
    } finally {
      setUiLanguage("auto");
      clearLoadedLocales();
    }
  });
});

describe("SettingsTab - Phase 39 Categorized UI, Live Search & Storage Dashboard (UI-01 / UI-02)", () => {
  const refreshStatus = vi.fn();
  const showToast = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    setLastSettingsCategory("general");
  });

  it("renders horizontal category pill bar (never row) and switches visible category + persists in memory", () => {
    const tree = SettingsTab({ status: mockStatus, refreshStatus, showToast });
    const pillBar = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-category-pills")[0];
    expect(pillBar).toBeDefined();
    expect(pillBar.props["flow-children"]).toBe("horizontal");
    expect(pillBar.props["flow-children"]).not.toBe("row");

    // Default active panel is general
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "settings-category-panel-general").length).toBe(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "settings-category-panel-audio_dsp").length).toBe(0);

    // Clicking Audio & DSP pill updates in-memory session category
    const audioPill = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-category-pill-audio_dsp")[0];
    expect(audioPill).toBeDefined();
    audioPill.props.onClick();
    expect(getLastSettingsCategory()).toBe("audio_dsp");

    const afterSwitch = SettingsTab({ status: mockStatus, refreshStatus, showToast });
    expect(findNodes(afterSwitch, (n) => n.props?.["data-testid"] === "settings-category-panel-audio_dsp").length).toBe(1);
  });

  it("does not set autoFocus on the search field", () => {
    const tree = SettingsTab({ status: mockStatus, refreshStatus, showToast });
    const searchInput = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-search-input")[0];
    expect(searchInput).toBeDefined();
    expect(searchInput.props.autoFocus).toBeUndefined();
    // Clear button hidden when search query is empty
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "settings-search-clear-btn").length).toBe(0);
  });

  it("does not intercept L1/R1 inside SettingsTab (reserved for modal tabs)", () => {
    const tree = SettingsTab({ status: mockStatus, refreshStatus, showToast });
    const rootFocusable = findNodes(tree, (n) => typeof n.props?.onButtonDown === "function")[0];
    expect(rootFocusable).toBeDefined();

    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    rootFocusable.props.onButtonDown({ detail: { button: "L1" }, preventDefault, stopPropagation });
    rootFocusable.props.onButtonDown({ detail: { button: "R1" }, preventDefault, stopPropagation });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(stopPropagation).not.toHaveBeenCalled();
  });

  it("handles L2/R2 category switching without touching L1/R1", () => {
    const tree = SettingsTab({ status: mockStatus, refreshStatus, showToast });
    const rootFocusable = findNodes(tree, (n) => typeof n.props?.onButtonDown === "function")[0];
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    rootFocusable.props.onButtonDown({ detail: { button: "R2" }, preventDefault, stopPropagation });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(stopPropagation).toHaveBeenCalledTimes(1);
  });

  it("does not mount StorageDashboardCard or DeckyHealthRow on General, only on System & Storage", () => {
    const generalTree = expandCategoryNodes(SettingsTab({ status: mockStatus, refreshStatus, showToast }));
    expect(findNodes(generalTree, (n) => n.type === StorageDashboardCard).length).toBe(0);
    expect(findNodes(generalTree, (n) => n.type === DeckyHealthRow).length).toBe(0);
    expect(mockGetStorageUsage).not.toHaveBeenCalled();
    expect(mockGetDeckyHealth).not.toHaveBeenCalled();

    setLastSettingsCategory("system_storage");
    const sysTree = expandCategoryNodes(SettingsTab({ status: mockStatus, refreshStatus, showToast }));
    expect(findNodes(sysTree, (n) => n.type === StorageDashboardCard).length).toBe(1);
    expect(findNodes(sysTree, (n) => n.type === DeckyHealthRow).length).toBe(1);
  });

  it("StorageDashboardCard loads usage lazily on mount and renders 4 rows + usage bar", () => {
    const tree = StorageDashboardCard({ showToast });
    expect(mockGetStorageUsage).toHaveBeenCalledTimes(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "storage-usage-bar").length).toBe(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "storage-row-image").length).toBe(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "storage-row-lyrics").length).toBe(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "storage-row-spotify").length).toBe(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "storage-row-offline").length).toBe(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "storage-row-voice_models").length).toBe(1);
  });

  it("StorageClearConfirmModal displays Cancel button before Confirm for safe default focus", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const tree = StorageClearConfirmModal({
      title: "Clear all caches?",
      body: "Body",
      confirmLabel: "Clear All",
      cancelLabel: "Cancel",
      isBusy: false,
      onCancel,
      onConfirm,
    });
    const cancelBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "storage-clear-cancel-btn")[0];
    const confirmBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "storage-clear-confirm-btn")[0];
    expect(cancelBtn).toBeDefined();
    expect(confirmBtn).toBeDefined();
    cancelBtn.props.onClick();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("DeckyHealthRow calls get_decky_health lazily on mount", () => {
    const tree = DeckyHealthRow({});
    expect(mockGetDeckyHealth).toHaveBeenCalledTimes(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "decky-health-row").length).toBe(1);
  });

  it("renders Run Setup Wizard button in General when onLaunchOnboarding is provided", () => {
    const onLaunchOnboarding = vi.fn();
    const tree = expandCategoryNodes(
      SettingsTab({ status: mockStatus, refreshStatus, showToast, onLaunchOnboarding }),
    );
    const btn = findNodes(tree, (n) => n.props?.["data-testid"] === "run-setup-wizard-btn")[0];
    expect(btn).toBeDefined();
    btn.props.onClick();
    expect(onLaunchOnboarding).toHaveBeenCalledTimes(1);
  });
});

describe("Phase 42 Audio DSP 2.0 UI cards", () => {
  it("renders TV / Soundbar and hides Deck Speakers strictly when hasAcp5x is false", () => {
    const hiddenTree = renderEqualizerSettingsCard({
      localEqPreset: "flat",
      localBands: Array(10).fill(0),
      liveGameOverride: null,
      onSelectPreset: vi.fn(),
      onBandChange: vi.fn(),
      hasAcp5x: false,
    });
    const hiddenText = JSON.stringify(hiddenTree);
    expect(hiddenText).toContain("TV / Soundbar");
    expect(hiddenText).not.toContain("Deck Speakers");

    const shownTree = renderEqualizerSettingsCard({
      localEqPreset: "flat",
      localBands: Array(10).fill(0),
      liveGameOverride: null,
      onSelectPreset: vi.fn(),
      onBandChange: vi.fn(),
      hasAcp5x: true,
    });
    const shownText = JSON.stringify(shownTree);
    expect(shownText).toContain("TV / Soundbar");
    expect(shownText).toContain("Deck Speakers");
  });

  it("renders Auto/Manual preamp toggle and soft clipping warning when manual preamp + peak > 0", () => {
    const noClipTree = renderEqualizerSettingsCard({
      localEqPreset: "custom",
      localBands: [4, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      liveGameOverride: null,
      onSelectPreset: vi.fn(),
      onBandChange: vi.fn(),
      preampMode: "auto",
      preampDb: 0,
    });
    expect(findNodes(noClipTree, (n) => n.props?.["data-testid"] === "eq-preamp-mode-auto").length).toBe(1);
    expect(findNodes(noClipTree, (n) => n.props?.["data-testid"] === "eq-preamp-mode-manual").length).toBe(1);
    expect(findNodes(noClipTree, (n) => n.props?.["data-testid"] === "eq-clip-warning").length).toBe(0);

    const clipTree = renderEqualizerSettingsCard({
      localEqPreset: "custom",
      localBands: [4, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      liveGameOverride: null,
      onSelectPreset: vi.fn(),
      onBandChange: vi.fn(),
      preampMode: "manual",
      preampDb: 2,
    });
    expect(findNodes(clipTree, (n) => n.props?.["data-testid"] === "eq-clip-warning").length).toBe(1);
  });

  it("renders BT profiles card with 1-click save, calibrate, and delete controls", () => {
    const onSaveCurrent = vi.fn();
    const onDelete = vi.fn();
    const onCalibrateProfile = vi.fn();
    const tree = renderBluetoothProfilesCard({
      profiles: [
        {
          prefix: "bluez_output.AA_BB_CC_DD_EE_FF",
          display_name: "WH-1000XM5",
          target_volume: 65,
          eq_preamp_db: -2,
          latency_offset_ms: 120,
        },
      ],
      audioSinks: [
        { name: "bluez_output.AA_BB_CC_DD_EE_FF.1", description: "WH-1000XM5", is_active: true, is_default: true },
      ],
      onSaveCurrent,
      onDelete,
      onCalibrateProfile,
      showToast: vi.fn(),
    });
    const saveBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "bt-profile-save-current")[0];
    expect(saveBtn).toBeDefined();
    saveBtn.props.onClick();
    expect(onSaveCurrent).toHaveBeenCalledWith("bluez_output.AA_BB_CC_DD_EE_FF.1", "WH-1000XM5");

    const calBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "bt-profile-calibrate-bluez_output.AA_BB_CC_DD_EE_FF")[0];
    expect(calBtn).toBeDefined();
    calBtn.props.onClick();
    expect(onCalibrateProfile).toHaveBeenCalledTimes(1);

    const delBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "bt-profile-delete-bluez_output.AA_BB_CC_DD_EE_FF")[0];
    expect(delBtn).toBeDefined();
    delBtn.props.onClick();
    expect(onDelete).toHaveBeenCalledWith("bluez_output.AA_BB_CC_DD_EE_FF");
  });

  it("renders Overlay Auto-Mute, Cutscene Auto-Pause, and Latency Calibration launcher", () => {
    const duckTree = renderSmartDuckingCard({
      status: { ok: true, settings: { auto_mute_on_overlay: true, cutscene_auto_pause_enabled: true, cutscene_action: "duck" } } as any,
      localSettings: { auto_mute_on_overlay: true, cutscene_auto_pause_enabled: true, cutscene_action: "duck" },
      updateSetting: vi.fn().mockResolvedValue(undefined),
      showToast: vi.fn(),
    });
    expect(findNodes(duckTree, (n) => n.props?.["data-testid"] === "overlay-auto-mute-toggle").length).toBe(1);
    expect(findNodes(duckTree, (n) => n.props?.["data-testid"] === "cutscene-auto-pause-toggle").length).toBe(1);
    expect(JSON.stringify(duckTree)).not.toContain('"flow-children":"row"');

    const onLaunch = vi.fn();
    const calTree = renderLatencyCalibrationCard({ effectiveOffsetMs: 45, onLaunch });
    const launchBtn = findNodes(calTree, (n) => n.props?.["data-testid"] === "latency-calibration-launch-btn")[0];
    expect(launchBtn).toBeDefined();
    launchBtn.props.onClick();
    expect(onLaunch).toHaveBeenCalledTimes(1);
  });

  it("renders Voice Search settings card with opt-in default OFF, small model warning, and zero flow-children='row'", () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const expandFn = (node: any): any => {
      if (!node || typeof node !== "object") return node;
      if (Array.isArray(node)) return node.map(expandFn);
      if (typeof node.type === "function") return expandFn(node.type(node.props || {}));
      if (node.props && node.props.children !== undefined) {
        return { ...node, props: { ...node.props, children: expandFn(node.props.children) } };
      }
      return node;
    };
    const tree = expandFn(
      ControlsChordsCategory({
        status: { ok: true, settings: { voice_search_enabled: false, voice_search_model: "small" } } as any,
        c: {
          localSettings: { voice_search_enabled: false, voice_search_model: "small", voice_search_language: "auto", voice_search_mic_source: "" },
          effectiveFeatureStatuses: {},
          updateSetting,
        } as any,
        t: (key: string) => key,
        currentChordBindings: {} as any,
        handleSaveChordBindings: vi.fn().mockResolvedValue(true),
        showToast: vi.fn(),
        refreshStatus: vi.fn(),
      }),
    );

    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "voice-search-settings-card").length).toBe(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "voice-model-small-warning").length).toBe(1);
    expect(findNodes(tree, (n) => n.props?.["data-testid"] === "voice-search-privacy-note").length).toBe(1);
    expect(JSON.stringify(tree)).not.toContain('"flow-children":"row"');
  });

  it("renders WoL host manager card and dispatches sendWolPacket and wol_hosts updates", async () => {
    mockSendWolPacket.mockClear();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const hosts = [
      { id: "h1", name: "Living Room PC", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "192.168.1.255", port: 9 },
    ];
    const tree = WolSettingsCard({ hosts, updateSetting, showToast, t: (k: string) => k }) as any;
    expect(tree.props["data-testid"]).toBe("settings-wol-card");
    expect(JSON.stringify(tree)).not.toContain('"flow-children":"row"');

    const wakeBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-wol-wake-h1")[0];
    await wakeBtn.props.onClick();
    expect(mockSendWolPacket).toHaveBeenCalledWith("AA:BB:CC:DD:EE:FF", "192.168.1.255", 9);

    const removeBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-wol-remove-h1")[0];
    await removeBtn.props.onClick();
    expect(updateSetting).toHaveBeenCalledWith("wol_hosts", []);
  });

  it("renders HA emitter card default OFF with masked inputs and separate secret RPC actions", async () => {
    mockSaveHaSecrets.mockClear();
    mockClearHaSecrets.mockClear();
    mockTestHaEmit.mockClear();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const tree = HaEmitterSettingsCard({
      enabled: false,
      webhookUrl: "",
      mqttHost: "",
      mqttPort: 1883,
      mqttTopic: "deckify/state",
      allowNonLocal: false,
      privacyRedact: false,
      updateSetting,
      showToast,
      t: (k: string) => k,
    }) as any;

    expect(tree.props["data-testid"]).toBe("settings-ha-card");
    expect(JSON.stringify(tree)).not.toContain('"flow-children":"row"');

    const tokenInput = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-ha-webhook-token-input")[0];
    const pwdInput = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-ha-mqtt-password-input")[0];
    expect(tokenInput.props.type).toBe("password");
    expect(pwdInput.props.type).toBe("password");

    const saveBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-ha-save-secrets-btn")[0];
    await saveBtn.props.onClick();
    expect(mockSaveHaSecrets).toHaveBeenCalledTimes(1);
    expect(updateSetting).not.toHaveBeenCalled();

    const clearBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-ha-clear-secrets-btn")[0];
    await clearBtn.props.onClick();
    expect(mockClearHaSecrets).toHaveBeenCalledTimes(1);

    const testBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "settings-ha-test-emit-btn")[0];
    await testBtn.props.onClick();
    expect(mockTestHaEmit).toHaveBeenCalledTimes(1);
  });

  it("mounts SafeModeRecoveryCard inside SystemStorageCategory with zero flow-children='row'", () => {
    const tree = SystemStorageCategory({
      props: { status: null } as any,
      status: null,
      c: {
        isDevMode: false,
        deprecationWarnings: [],
        localSettings: {},
        liveResilienceStatus: null,
        setLiveResilienceStatus: vi.fn(),
        effectiveFeatureStatuses: [],
        handleToggleFeature: vi.fn(),
        updateSetting: vi.fn(),
      } as any,
      t: (k: string) => k,
      showToast: vi.fn(),
      refreshStatus: vi.fn(),
    }) as any;

    expect(findNodes(tree, (n) => n.type === SafeModeRecoveryCard).length).toBe(1);
    expect(JSON.stringify(tree)).not.toContain('"flow-children":"row"');
  });

  it("SafeModeRecoveryCard blocks bulk disable when healthy and shows collapsible override", async () => {
    mockRunSafeModeDiagnostics.mockClear();
    mockRunSafeModeDiagnostics.mockResolvedValue({
      ok: true,
      healthy: true,
      checks: [
        { id: "registry", name: "Feature Registry", ok: true, status: "ok", detail: "All healthy", affected_features: [], evidence: [] },
      ],
      failing_features: [],
      safe_mode_active: false,
      has_snapshot: false,
    });
    const showToast = vi.fn();
    try {
      resetStatefulHooks();
      let tree = SafeModeRecoveryCard({
        featureStatuses: [{ feature_id: "spectrum", label: "Spectrum", enabled: true, running: true, quarantined: false, last_error: null }],
        refreshStatus: vi.fn(),
        showToast,
      }) as any;

      const runBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-run-diagnostics-btn")[0];
      runBtn.props.onClick();
      await new Promise((r) => setTimeout(r, 0));
      expect(mockRunSafeModeDiagnostics).toHaveBeenCalledTimes(1);

      beginStatefulRender();
      tree = SafeModeRecoveryCard({
        featureStatuses: [{ feature_id: "spectrum", label: "Spectrum", enabled: true, running: true, quarantined: false, last_error: null }],
        refreshStatus: vi.fn(),
        showToast,
      }) as any;
      expect(findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-healthy-panel").length).toBe(1);
      expect(findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-failing-panel").length).toBe(0);
      expect(findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-override-section").length).toBe(0);

      const overrideToggle = findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-override-toggle-btn")[0];
      overrideToggle.props.onClick();

      beginStatefulRender();
      tree = SafeModeRecoveryCard({
        featureStatuses: [{ feature_id: "spectrum", label: "Spectrum", enabled: true, running: true, quarantined: false, last_error: null }],
        refreshStatus: vi.fn(),
        showToast,
      }) as any;
      expect(findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-override-section").length).toBe(1);
      expect(JSON.stringify(tree)).not.toContain('"flow-children":"row"');
    } finally {
      endStatefulHooks();
    }
  });

  it("SafeModeRecoveryCard requires explicit confirmation before disabling failing modules and supports 1-click restore", async () => {
    mockActivateSafeMode.mockClear();
    mockRestoreSafeModeSnapshot.mockClear();
    mockRunSafeModeDiagnostics.mockResolvedValue({
      ok: true,
      healthy: false,
      checks: [
        { id: "registry", name: "Feature Registry", ok: false, status: "fail", detail: "spectrum quarantined", affected_features: ["spectrum"], evidence: [] },
      ],
      failing_features: ["spectrum"],
      safe_mode_active: false,
      has_snapshot: false,
    });
    const showToast = vi.fn();
    try {
      resetStatefulHooks();
      let tree = SafeModeRecoveryCard({
        featureStatuses: [{ feature_id: "spectrum", label: "Spectrum", enabled: true, running: false, quarantined: true, last_error: "boom" }],
        refreshStatus: vi.fn(),
        showToast,
      }) as any;

      const runBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-run-diagnostics-btn")[0];
      runBtn.props.onClick();
      await new Promise((r) => setTimeout(r, 0));

      beginStatefulRender();
      tree = SafeModeRecoveryCard({
        featureStatuses: [{ feature_id: "spectrum", label: "Spectrum", enabled: true, running: false, quarantined: true, last_error: "boom" }],
        refreshStatus: vi.fn(),
        showToast,
      }) as any;
      expect(findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-failing-panel").length).toBe(1);
      expect(mockActivateSafeMode).not.toHaveBeenCalled();

      const prepareBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-prepare-disable-btn")[0];
      prepareBtn.props.onClick();
      expect(mockActivateSafeMode).not.toHaveBeenCalled();

      beginStatefulRender();
      tree = SafeModeRecoveryCard({
        featureStatuses: [{ feature_id: "spectrum", label: "Spectrum", enabled: true, running: false, quarantined: true, last_error: "boom" }],
        refreshStatus: vi.fn(),
        showToast,
      }) as any;
      mockGetSafeModeStatus.mockResolvedValueOnce({
        ok: true,
        safe_mode_active: true,
        has_snapshot: true,
        snapshot_features: { spectrum: true },
        quarantined_features: [],
      });
      const confirmBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-confirm-disable-btn")[0];
      confirmBtn.props.onClick();
      await new Promise((r) => setTimeout(r, 0));
      expect(mockActivateSafeMode).toHaveBeenCalledWith(["spectrum"], false);

      beginStatefulRender();
      tree = SafeModeRecoveryCard({
        featureStatuses: [],
        refreshStatus: vi.fn(),
        showToast,
      }) as any;
      const restoreBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "safe-mode-restore-btn")[0];
      expect(restoreBtn).toBeDefined();
      restoreBtn.props.onClick();
      await new Promise((r) => setTimeout(r, 0));
      expect(mockRestoreSafeModeSnapshot).toHaveBeenCalledTimes(1);
    } finally {
      endStatefulHooks();
    }
  });

  it("BackupManagerCard supports Layout & Device Profile mode toggle, export with ui_state, and preview confirmation", async () => {
    mockCreateProfileBackup.mockClear();
    const prevWindow = (globalThis as any).window;
    const storageMap = new Map<string, string>([["DECKIFY_MENU_POSITION", "5"]]);
    (globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => { storageMap.set(k, v); },
      },
    };
    try {
      const showToast = vi.fn();
      resetStatefulHooks();
      let tree = BackupManagerCard({ refreshStatus: vi.fn(), showToast }) as any;
      expect(findNodes(tree, (n) => n.props?.["data-testid"] === "backup-mode-toggle").length).toBe(1);
      expect(JSON.stringify(tree)).not.toContain('"flow-children":"row"');

      const layoutModeBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "backup-mode-layout-btn")[0];
      layoutModeBtn.props.onClick();

      beginStatefulRender();
      tree = BackupManagerCard({ refreshStatus: vi.fn(), showToast }) as any;
      const exportBtn = findNodes(tree, (n) => n.props?.["data-testid"] === "create-backup-btn")[0];
      await exportBtn.props.onClick();
      expect(mockCreateProfileBackup).toHaveBeenCalledWith("backups", "layout", { steam_menu_position: 5 });

      // Layout preview modal renders diff table, protected keys notice, and requires explicit confirmation
      resetStatefulHooks();
      const onConfirm = vi.fn();
      const modalTree = RestoreBackupConfirmModal({
        backup: { filename: "deckify-layout-20261214.json", created_at: "2026-12-14T12:00:00Z" } as any,
        preview: {
          ok: true,
          scope: "layout",
          filename: "deckify-layout-20261214.json",
          checksum_valid: true,
          changed_layout_keys: [{ key: "theme_accent", current: "#1DB954", incoming: "#4A90E2" }],
          protected_local_keys: ["dock_target_sink", "access_token"],
          ui_state: { steam_menu_position: 4 },
        },
        previewLoading: false,
        isBusy: false,
        onCancel: vi.fn(),
        onConfirm,
      }) as any;
      expect(findNodes(modalTree, (n) => n.props?.["data-testid"] === "layout-preview-diff-table").length).toBe(1);
      expect(findNodes(modalTree, (n) => n.props?.["data-testid"] === "layout-preview-protected-keys").length).toBe(1);
      expect(findNodes(modalTree, (n) => n.props?.["data-testid"] === "layout-preview-ui-state").length).toBe(1);
      const confirmApplyBtn = findNodes(modalTree, (n) => n.props?.["data-testid"] === "confirm-apply-layout-btn")[0];
      confirmApplyBtn.props.onClick();
      expect(onConfirm).toHaveBeenCalledWith("merge", false);
    } finally {
      endStatefulHooks();
      (globalThis as any).window = prevWindow;
    }
  });
});
