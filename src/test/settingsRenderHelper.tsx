import { render, type RenderResult } from "@testing-library/react";
import { vi } from "vitest";
import type { StatusResponse } from "../contracts/types";
import { SettingsTab, type SettingsTabProps } from "../features/settings/SettingsTab";
import {
  SETTINGS_CATEGORIES,
  getLastSettingsCategory,
  setLastSettingsCategory,
  type SettingsCategoryId,
} from "../features/settings/settingsRegistry";
import { setUiLanguage } from "../i18n";

export {
  SETTINGS_CATEGORIES,
  getLastSettingsCategory,
  setLastSettingsCategory,
  type SettingsCategoryId,
};

export const baseSettingsStatus: StatusResponse = {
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

export function createSettingsStatus(
  overrides: Partial<Omit<StatusResponse, "settings" | "sleep_timer">> & {
    settings?: Partial<NonNullable<StatusResponse["settings"]>>;
    sleep_timer?: Partial<NonNullable<StatusResponse["sleep_timer"]>>;
  } = {},
): StatusResponse {
  return {
    ...baseSettingsStatus,
    ...overrides,
    settings: {
      ...baseSettingsStatus.settings,
      ...(overrides.settings ?? {}),
    },
    sleep_timer: overrides.sleep_timer === null
      ? null
      : {
          ...baseSettingsStatus.sleep_timer!,
          ...(overrides.sleep_timer ?? {}),
        },
  } as StatusResponse;
}

export interface SettingsRenderOptions {
  category?: SettingsCategoryId;
  language?: "en" | "nl" | "de" | "fr" | "es";
  status?: StatusResponse;
  props?: Partial<SettingsTabProps>;
}

export interface SettingsRenderHandle extends RenderResult {
  refreshStatus: SettingsTabProps["refreshStatus"];
  showToast: SettingsTabProps["showToast"];
  onLaunchOnboarding: NonNullable<SettingsTabProps["onLaunchOnboarding"]>;
  status: StatusResponse;
}

/**
 * Shared RTL render helper for SettingsTab section tests (D-03, TEST-13).
 *
 * Uses the real settingsRegistry.ts category state instead of hardcoded
 * manifest mocks and mounts SettingsTab with real React + jsdom lifecycle.
 */
export function renderSettingsCategory(options: SettingsRenderOptions = {}): SettingsRenderHandle {
  const {
    category = "general",
    language = "en",
    status = baseSettingsStatus,
    props = {},
  } = options;

  setUiLanguage(language);
  setLastSettingsCategory(category);

  const refreshStatus: SettingsTabProps["refreshStatus"] = props.refreshStatus ?? vi.fn();
  const showToast: SettingsTabProps["showToast"] = props.showToast ?? vi.fn();
  const onLaunchOnboarding: NonNullable<SettingsTabProps["onLaunchOnboarding"]> =
    props.onLaunchOnboarding ?? vi.fn();

  const mergedProps: SettingsTabProps = {
    ...props,
    status,
    refreshStatus,
    showToast,
    onLaunchOnboarding,
  };

  const result = render(<SettingsTab {...mergedProps} />);
  return {
    ...result,
    refreshStatus,
    showToast,
    onLaunchOnboarding,
    status,
  };
}

function createStorageAndBackupMocks() {
  return {
    getOfflineDownloadsList: vi.fn().mockResolvedValue({
      ok: true,
      items: [],
      disk: { free_gb: 24.5, min_free_gb: 3.0 },
    }),
    toggleOfflineDownload: vi.fn().mockResolvedValue({ ok: true, success: true }),
    removeAllOfflineDownloads: vi.fn().mockResolvedValue({ ok: true, success: true }),
    setOfflineStoragePath: vi.fn().mockResolvedValue({
      ok: true,
      success: true,
      path: "/run/media/mmcblk0p1/SpotifyOffline",
    }),
    setTravelMode: vi.fn().mockResolvedValue({ ok: true, travel_mode_enabled: true }),
    createProfileBackup: vi.fn().mockResolvedValue({ ok: true, filename: "deckify-backup-20261202-120000.json" }),
    listProfileBackups: vi.fn().mockResolvedValue({ ok: true, backups: [] }),
    restoreProfileBackup: vi.fn().mockResolvedValue({ ok: true, mode: "merge", warnings: [] }),
    deleteProfileBackup: vi.fn().mockResolvedValue({ ok: true }),
    previewProfileBackup: vi.fn().mockResolvedValue({
      ok: true,
      scope: "layout",
      filename: "deckify-layout-20261214.json",
      checksum_valid: true,
      changed_layout_keys: [{ key: "theme_accent", current: "#1DB954", incoming: "#4A90E2" }],
      protected_local_keys: ["dock_target_sink", "offline_storage_path", "access_token"],
      ui_state: { steam_menu_position: 4 },
    }),
    clearLyricsCache: vi.fn().mockResolvedValue({ ok: true, deleted: 4 }),
    getStorageUsage: vi.fn().mockResolvedValue({
      ok: true,
      image_cache: { bytes: 1024 * 1024 * 12, files: 42, path: "/home/deck/.cache/deckify/images" },
      lyrics_cache: { bytes: 1024 * 256, files: 8, path: "/home/deck/.cache/deckify/lyrics" },
      spotify_cache: { bytes: 1024 * 1024 * 120, files: 300, path: "/home/deck/.var/app/com.spotify.Client/cache/spotify" },
      offline_summary: { bytes: 1024 * 1024 * 50, count: 10 },
      disk: { free_bytes: 1024 ** 3 * 25, total_bytes: 1024 ** 3 * 512, path: "/home/deck" },
    }),
    clearImageCache: vi.fn().mockResolvedValue({ ok: true, freed_bytes: 1024 * 1024 * 12 }),
    clearSpotifyCache: vi.fn().mockResolvedValue({ ok: true, freed_bytes: 1024 * 1024 * 120 }),
    clearAllCache: vi.fn().mockResolvedValue({ ok: true, freed_bytes: 1024 * 1024 * 132 }),
  };
}

function createSafeModeAndSystemMocks() {
  return {
    getDeckyHealth: vi.fn().mockResolvedValue({
      ok: true,
      decky_version: "3.1.0",
      plugin_runtime_ok: true,
      cef_cdp_reachable: true,
      cef_port: 9229,
    }),
    saveHaSecrets: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: true, has_mqtt_credentials: true }),
    clearHaSecrets: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false }),
    getHaStatus: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false }),
    testHaEmit: vi.fn().mockResolvedValue({ ok: true }),
    sendWolPacket: vi.fn().mockResolvedValue({ ok: true }),
    getSpotifyFlatpakStatus: vi.fn().mockResolvedValue({
      ok: true,
      state: "idle",
      installed: false,
      scope: "none",
      flatpak_available: true,
      running: false,
    }),
    startSpotifyFlatpakInstall: vi.fn().mockResolvedValue({ ok: true }),
    cancelSpotifyFlatpakInstall: vi.fn().mockResolvedValue({ ok: true }),
    getSafeModeStatus: vi.fn().mockResolvedValue({
      ok: true,
      safe_mode_active: false,
      has_snapshot: false,
      snapshot_features: {},
      quarantined_features: [],
    }),
    runSafeModeDiagnostics: vi.fn().mockResolvedValue({
      ok: true,
      healthy: true,
      checks: [
        { id: "registry", name: "Feature Registry", ok: true, status: "ok", detail: "All healthy", affected_features: [], evidence: [] },
      ],
      failing_features: [],
      safe_mode_active: false,
      has_snapshot: false,
    }),
    activateSafeMode: vi.fn().mockResolvedValue({ ok: true, safe_mode_active: true }),
    restoreSafeModeSnapshot: vi.fn().mockResolvedValue({ ok: true, safe_mode_active: false }),
    listAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
    getDeprecationWarnings: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
    getEqPresets: vi.fn().mockResolvedValue({ ok: true, presets: [] }),
    getEcoStatus: vi.fn().mockResolvedValue({ ok: true, animations_suspended: false }),
    getDockStatus: vi.fn().mockResolvedValue({ ok: true }),
    getMprisStatus: vi.fn().mockResolvedValue({ ok: true }),
    getBluetoothProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
    addEventListener: vi.fn(() => "listener-token"),
    removeEventListener: vi.fn(),
  };
}

export function createMockSettingsApi() {
  return {
    setSetting: vi.fn().mockResolvedValue({ ok: true }),
    setSleepTimer: vi.fn().mockResolvedValue({ ok: true }),
    setEqBands: vi.fn().mockResolvedValue({ ok: true }),
    restoreBookmark: vi.fn().mockResolvedValue({ ok: true }),
    dismissBookmark: vi.fn().mockResolvedValue({ ok: true }),
    ...createStorageAndBackupMocks(),
    ...createSafeModeAndSystemMocks(),
  };
}
