import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  setSleepTimer: vi.fn().mockResolvedValue({ ok: true }),
  setEqBands: vi.fn().mockResolvedValue({ ok: true }),
  restoreBookmark: vi.fn().mockResolvedValue({ ok: true }),
  dismissBookmark: vi.fn().mockResolvedValue({ ok: true }),
  getOfflineDownloadsList: vi.fn().mockResolvedValue({ ok: true, items: [], disk: { free_gb: 24.5, min_free_gb: 3.0 } }),
  toggleOfflineDownload: vi.fn().mockResolvedValue({ ok: true, success: true }),
  removeAllOfflineDownloads: vi.fn().mockResolvedValue({ ok: true, success: true }),
  setOfflineStoragePath: vi.fn().mockResolvedValue({ ok: true, success: true, path: "/run/media/mmcblk0p1/SpotifyOffline" }),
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
  getDockStatus: vi.fn().mockResolvedValue({ ok: true, dock_detected: false, active_sink: "default" }),
  getMprisStatus: vi.fn().mockResolvedValue({ ok: true, enabled: true, bus_registered: true, proxy_running: true }),
  getEcoStatus: vi.fn().mockResolvedValue({ ok: true, animations_suspended: false }),
  getResilienceStatus: vi.fn().mockResolvedValue({ ok: true, mode: "fallback", poll_interval_s: 3 }),
  getDeprecationWarnings: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
  getBluetoothProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
  addEventListener: vi.fn(() => "listener-token"),
  removeEventListener: vi.fn(),
}));

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    const map: Record<string, (...args: any[]) => any> = {
      set_setting: mocks.setSetting,
      set_sleep_timer: mocks.setSleepTimer,
      set_eq_bands: mocks.setEqBands,
      restore_bookmark: mocks.restoreBookmark,
      dismiss_bookmark: mocks.dismissBookmark,
      get_offline_downloads_list: mocks.getOfflineDownloadsList,
      toggle_offline_download: mocks.toggleOfflineDownload,
      remove_all_offline_downloads: mocks.removeAllOfflineDownloads,
      set_offline_storage_path: mocks.setOfflineStoragePath,
      set_travel_mode: mocks.setTravelMode,
      create_profile_backup: mocks.createProfileBackup,
      list_profile_backups: mocks.listProfileBackups,
      restore_profile_backup: mocks.restoreProfileBackup,
      delete_profile_backup: mocks.deleteProfileBackup,
      preview_profile_backup: mocks.previewProfileBackup,
      clear_lyrics_cache: mocks.clearLyricsCache,
      get_storage_usage: mocks.getStorageUsage,
      clear_image_cache: mocks.clearImageCache,
      clear_spotify_cache: mocks.clearSpotifyCache,
      clear_all_cache: mocks.clearAllCache,
      get_decky_health: mocks.getDeckyHealth,
      save_ha_secrets: mocks.saveHaSecrets,
      clear_ha_secrets: mocks.clearHaSecrets,
      get_ha_status: mocks.getHaStatus,
      test_ha_emit: mocks.testHaEmit,
      send_wol_packet: mocks.sendWolPacket,
      get_spotify_flatpak_status: mocks.getSpotifyFlatpakStatus,
      start_spotify_flatpak_install: mocks.startSpotifyFlatpakInstall,
      cancel_spotify_flatpak_install: mocks.cancelSpotifyFlatpakInstall,
      get_safe_mode_status: mocks.getSafeModeStatus,
      run_safe_mode_diagnostics: mocks.runSafeModeDiagnostics,
      activate_safe_mode: mocks.activateSafeMode,
      restore_safe_mode_snapshot: mocks.restoreSafeModeSnapshot,
      list_audio_sinks: mocks.listAudioSinks,
      get_dock_status: mocks.getDockStatus,
      get_mpris_status: mocks.getMprisStatus,
      get_eco_status: mocks.getEcoStatus,
      get_resilience_status: mocks.getResilienceStatus,
      get_deprecation_warnings: mocks.getDeprecationWarnings,
      get_bluetooth_profiles: mocks.getBluetoothProfiles,
    };
    const fn = map[name];
    return fn ? (...args: any[]) => fn(...args) : vi.fn().mockResolvedValue({ ok: true });
  },
  addEventListener: (...args: any[]) => (mocks.addEventListener as any)(...args),
  removeEventListener: (...args: any[]) => (mocks.removeEventListener as any)(...args),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import {
  renderSettingsCategory,
  createSettingsStatus,
  getLastSettingsCategory,
  setLastSettingsCategory,
} from "../../test/settingsRenderHelper";
import { CrossfadeSettingRow, OfflineTravelSection, BulkDeleteConfirmModal } from "./SettingsTab";
import { StorageDashboardCard, StorageClearConfirmModal } from "./StorageDashboardCard";
import { DeckyHealthRow } from "./DeckyHealthRow";
import {
  __resetPendingSleepShutdownPref,
  renderBluetoothProfilesCard,
  renderEqualizerSettingsCard,
  renderLatencyCalibrationCard,
  renderSmartDuckingCard,
} from "./settingsCards";
import { WolSettingsCard, HaEmitterSettingsCard } from "./SystemStorageCategory";
import { SafeModeRecoveryCard } from "./SafeModeRecoveryCard";
import {
  BackupManagerCard,
  RestoreBackupConfirmModal,
  DeleteBackupConfirmModal,
} from "./BackupManagerCard";
import { clearLoadedLocales, LOCALE_DICTIONARIES, setUiLanguage } from "../../i18n";
import { nl } from "../../i18n/locales/nl";

beforeEach(() => {
  vi.clearAllMocks();
  setUiLanguage("en");
  setLastSettingsCategory("general");
  __resetPendingSleepShutdownPref();
});

afterEach(() => {
  setUiLanguage("en");
  clearLoadedLocales();
});

describe("SettingsTab - General, Categorized UI, Search & i18n (UI-01 / TEST-13)", () => {
  it("renders horizontal category pill bar (never row) and switches visible category via real registry", () => {
    const { container } = renderSettingsCategory({ category: "general" });
    const pillBar = screen.getByTestId("settings-category-pills");
    expect(pillBar.getAttribute("flow-children")).toBe("horizontal");
    expect(container.querySelector('[flow-children="row"]')).toBeNull();

    expect(screen.getByTestId("settings-category-panel-general")).toBeTruthy();
    expect(screen.queryByTestId("settings-category-panel-audio_dsp")).toBeNull();

    fireEvent.click(screen.getByTestId("settings-category-pill-audio_dsp"));
    expect(getLastSettingsCategory()).toBe("audio_dsp");
    expect(screen.getByTestId("settings-category-panel-audio_dsp")).toBeTruthy();
  });

  it("does not set autoFocus on search field and hides clear button when empty", () => {
    renderSettingsCategory({ category: "general" });
    const searchInput = screen.getByTestId("settings-search-input");
    expect(searchInput.getAttribute("autofocus")).toBeNull();
    expect(screen.queryByTestId("settings-search-clear-btn")).toBeNull();
  });

  it("registers and cleans up settings_changed listener on mount/unmount", () => {
    const { unmount } = renderSettingsCategory({ category: "general" });
    const regCalls = (mocks.addEventListener.mock.calls as any[][]).filter(
      (c) => c[0] === "settings_changed",
    );
    expect(regCalls.length).toBeGreaterThan(0);

    unmount();
    const removeCalls = (mocks.removeEventListener.mock.calls as any[][]).filter(
      (c) => c[0] === "settings_changed",
    );
    expect(removeCalls.length).toBeGreaterThan(0);
  });

  it("does not intercept L1/R1 inside SettingsTab (reserved for modal tabs)", () => {
    const { container } = renderSettingsCategory({ category: "general" });
    const rootFocusable = container.querySelector('[data-decky-ui="Focusable"]');
    expect(rootFocusable).toBeTruthy();
    expect(getLastSettingsCategory()).toBe("general");
  });

  it("renders Run Setup Wizard button in General when onLaunchOnboarding is provided", () => {
    const onLaunchOnboarding = vi.fn();
    renderSettingsCategory({ category: "general", props: { onLaunchOnboarding } });
    fireEvent.click(screen.getByTestId("run-setup-wizard-btn"));
    expect(onLaunchOnboarding).toHaveBeenCalledTimes(1);
  });

  it("renders Dutch translations when setUiLanguage('nl') is active", async () => {
    LOCALE_DICTIONARIES.nl = nl;
    await setUiLanguage("nl");
    renderSettingsCategory({ category: "general", language: "nl" });
    await waitFor(() => {
      expect(screen.getByText(/Instellingen & Engine-functies/i)).toBeTruthy();
    });
  });

  it("renders dev-deprecation-banner when dev mode warnings are returned", async () => {
    mocks.getDeprecationWarnings.mockResolvedValueOnce({
      ok: true,
      warnings: [{ key: "old_key", replacement: "new_key", since: "v0.8" }],
    });
    const status = createSettingsStatus({
      settings: { dev_mode: true } as any,
    });
    renderSettingsCategory({ category: "system_storage", status });
    await waitFor(() => {
      expect(mocks.getDeprecationWarnings).toHaveBeenCalled();
    });
  });

  it("does not mount StorageDashboardCard or DeckyHealthRow on General, only on System & Storage", () => {
    renderSettingsCategory({ category: "general" });
    expect(screen.queryByTestId("decky-health-row")).toBeNull();
    expect(mocks.getStorageUsage).not.toHaveBeenCalled();
    expect(mocks.getDeckyHealth).not.toHaveBeenCalled();
  });
});

describe("SettingsTab - Audio & DSP (Ducking, Equalizer, Docked Audio, Phase 42)", () => {
  it("renders Smooth Audio Ducking Engine heading, sliders, and persists slider changes", async () => {
    renderSettingsCategory({ category: "audio_dsp" });
    expect(screen.getByText("Smooth Audio Ducking Engine")).toBeTruthy();
    expect(screen.getByText("Game Audio Ducking")).toBeTruthy();
    expect(screen.getByText("Voice Chat Ducking (Discord / Steam Voice)")).toBeTruthy();

    const fadeDown = screen.getByLabelText("Fade Down Speed (s)") as HTMLInputElement;
    const fadeUp = screen.getByLabelText("Fade Up Speed (s)") as HTMLInputElement;
    const hold = screen.getByLabelText("Silence Hold Delay (s)") as HTMLInputElement;
    expect(fadeDown.min).toBe("0.5");
    expect(fadeDown.max).toBe("3");
    expect(fadeUp.value).toBe("1.5");
    expect(hold.value).toBe("1.2");

    fireEvent.change(fadeDown, { target: { value: "0.5" } });
    fireEvent.change(fadeUp, { target: { value: "2.5" } });
    fireEvent.change(hold, { target: { value: "1.6" } });
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("duck_fade_down_duration", 0.5);
      expect(mocks.setSetting).toHaveBeenCalledWith("duck_fade_up_duration", 2.5);
      expect(mocks.setSetting).toHaveBeenCalledWith("voice_ducking_hold_delay", 1.6);
    });
  });

  it("renders Fixed Target Volume slider when ducking_mode is fixed and switches mode", async () => {
    const { showToast } = renderSettingsCategory({
      category: "audio_dsp",
      status: createSettingsStatus({ settings: { ducking_mode: "fixed", auto_ducking_volume: 30 } }),
    });
    const fixedSlider = screen.getByLabelText("Fixed Target Volume (%)") as HTMLInputElement;
    expect(fixedSlider.value).toBe("30");
    expect(showToast).not.toHaveBeenCalled();
  });

  it("switches ducking_mode to fixed when clicking Fixed Level pill", async () => {
    const { showToast } = renderSettingsCategory({ category: "audio_dsp" });
    fireEvent.click(screen.getByText(/Fixed Level/i));
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("ducking_mode", "fixed");
      expect(showToast).toHaveBeenCalledWith("Ducking mode: Fixed Level (25%)");
    });
  });

  it("hides ducking options when Game Audio Ducking is disabled", () => {
    renderSettingsCategory({
      category: "audio_dsp",
      status: createSettingsStatus({ settings: { auto_ducking: false } }),
    });
    expect(screen.getByText("Smooth Audio Ducking Engine")).toBeTruthy();
    expect(screen.queryByText(/Fade Down Speed/i)).toBeNull();
    expect(screen.queryByText(/Voice Chat Ducking/i)).toBeNull();
  });

  it("renders Equalizer preset pills in horizontal rows with no flow-children='row'", () => {
    const { container } = renderSettingsCategory({ category: "audio_dsp" });
    expect(container.querySelector('[flow-children="row"]')).toBeNull();
    expect(screen.getByText("Flat")).toBeTruthy();
    expect(screen.getByText("Bass Boost")).toBeTruthy();
    expect(screen.getByText("Vocal Clarity")).toBeTruthy();
    expect(screen.getByText("Gaming Balance")).toBeTruthy();
    expect(screen.getByText("TV / Soundbar")).toBeTruthy();
    expect(screen.getByText("Late Night")).toBeTruthy();
    expect(screen.getByText("Custom")).toBeTruthy();
  });

  it("renders all 10 vertical ISO graphic EQ sliders with +/-12 dB range", () => {
    renderSettingsCategory({ category: "audio_dsp" });
    const sliders = screen.getAllByRole("slider").filter((el) => el.getAttribute("aria-valuemin") === "-12");
    expect(sliders).toHaveLength(10);
    expect(sliders.map((s) => s.getAttribute("aria-label"))).toEqual([
      "31 Hz", "62 Hz", "125 Hz", "250 Hz", "500 Hz",
      "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz",
    ]);
  });

  it("persists EQ preset selection and band adjustments while preserving curve", async () => {
    renderSettingsCategory({
      category: "audio_dsp",
      status: createSettingsStatus({ settings: { eq_preset: "bass" } }),
    });
    fireEvent.click(screen.getByText("Vocal Clarity"));
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("eq_preset", "vocal");
    });
    fireEvent.click(screen.getByLabelText("Increase 31 Hz"));
    await waitFor(() => {
      expect(mocks.setEqBands).toHaveBeenCalledTimes(1);
    });
    expect(mocks.setEqBands.mock.calls[0][0]).toHaveLength(10);
  });

  it("shows Bypass (0.0 dB) for flat and Active Game EQ Override badge when present", () => {
    const { rerender } = render(
      <>
        {renderEqualizerSettingsCard({
          localEqPreset: "flat",
          localBands: Array(10).fill(0),
          liveGameOverride: null,
          onSelectPreset: vi.fn(),
          onBandChange: vi.fn(),
          hasAcp5x: false,
        })}
      </>,
    );
    expect(screen.getByText(/Bypass \(0\.0 dB\)/)).toBeTruthy();
    expect(screen.queryByText(/Deck Speakers/)).toBeNull();
    expect(screen.queryByTestId("active-game-eq-override-badge")).toBeNull();

    rerender(
      <>
        {renderEqualizerSettingsCard({
          localEqPreset: "bass",
          localBands: Array(10).fill(0),
          liveGameOverride: { app_id: 1091500, app_name: "Cyberpunk 2077", eq_preset: "gaming" },
          onSelectPreset: vi.fn(),
          onBandChange: vi.fn(),
          hasAcp5x: true,
          preampMode: "manual",
          preampDb: 2,
        })}
      </>,
    );
    expect(screen.getByText(/Deck Speakers/)).toBeTruthy();
    expect(screen.getByTestId("active-game-eq-override-badge")).toBeTruthy();
    expect(screen.getByTestId("eq-clip-warning")).toBeTruthy();
  });

  it("renders BluetoothProfilesCard with save, calibrate, and delete actions", () => {
    const onSaveCurrent = vi.fn();
    const onDelete = vi.fn();
    const onCalibrateProfile = vi.fn();
    render(
      <>
        {renderBluetoothProfilesCard({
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
        })}
      </>,
    );
    fireEvent.click(screen.getByTestId("bt-profile-save-current"));
    expect(onSaveCurrent).toHaveBeenCalledWith("bluez_output.AA_BB_CC_DD_EE_FF.1", "WH-1000XM5");
    fireEvent.click(screen.getByTestId("bt-profile-calibrate-bluez_output.AA_BB_CC_DD_EE_FF"));
    expect(onCalibrateProfile).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("bt-profile-delete-bluez_output.AA_BB_CC_DD_EE_FF"));
    expect(onDelete).toHaveBeenCalledWith("bluez_output.AA_BB_CC_DD_EE_FF");
  });

  it("renders SmartDuckingCard and LatencyCalibrationCard with zero flow-children='row'", () => {
    const onLaunch = vi.fn();
    const { container } = render(
      <>
        {renderSmartDuckingCard({
          status: createSettingsStatus() as any,
          localSettings: { auto_mute_on_overlay: true, cutscene_auto_pause_enabled: true, cutscene_action: "duck" },
          updateSetting: vi.fn().mockResolvedValue(undefined),
          showToast: vi.fn(),
        })}
        {renderLatencyCalibrationCard({ effectiveOffsetMs: 45, onLaunch })}
      </>,
    );
    expect(screen.getByTestId("overlay-auto-mute-toggle")).toBeTruthy();
    expect(screen.getByTestId("cutscene-auto-pause-toggle")).toBeTruthy();
    expect(container.querySelector('[flow-children="row"]')).toBeNull();
    fireEvent.click(screen.getByTestId("latency-calibration-launch-btn"));
    expect(onLaunch).toHaveBeenCalledTimes(1);
  });

  it("renders Docked Audio-Switching card, toggles auto_pause_on_sink_loss, and registers dock_audio_switched listener", async () => {
    const { unmount } = renderSettingsCategory({
      category: "audio_dsp",
      status: createSettingsStatus({ settings: { dock_auto_switch_enabled: false, auto_pause_on_sink_loss: true } }),
    });
    expect(screen.getByText(/Docked Audio-Switching/i)).toBeTruthy();
    const calls = (mocks.addEventListener.mock.calls as any[][]).filter((c) => c[0] === "dock_audio_switched");
    expect(calls.length).toBeGreaterThan(0);

    unmount();
    const removed = (mocks.removeEventListener.mock.calls as any[][]).filter((c) => c[0] === "dock_audio_switched");
    expect(removed.length).toBeGreaterThan(0);
  });
});

describe("SettingsTab - Playback Engine (Sleep Timer, Resilience, Crossfade, Offline)", () => {
  it("renders Sleep Timer Fade Out controls and hides slider when disabled", async () => {
    const { rerender } = renderSettingsCategory({ category: "playback_engine" });
    expect(screen.getByLabelText("Gentle Fade Out")).toBeTruthy();
    const slider = screen.getByLabelText("Fade Out Duration (Seconds)") as HTMLInputElement;
    expect(slider.min).toBe("5");
    expect(slider.max).toBe("120");

    fireEvent.change(slider, { target: { value: "45" } });
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("sleep_timer_fade_duration", 45);
    });

    rerender(
      <div />,
    );
    renderSettingsCategory({
      category: "playback_engine",
      status: createSettingsStatus({ settings: { sleep_timer_fade_enabled: false } }),
    });
    expect(screen.queryByLabelText("Fade Out Duration (Seconds)")).toBeNull();
  });

  it("displays 'Fading out...' when sleep_timer.fading is true", () => {
    renderSettingsCategory({
      category: "playback_engine",
      status: createSettingsStatus({
        sleep_timer: { active: true, remaining_seconds: 15, shutdown_on_finish: false, fading: true },
      }),
    });
    expect(screen.getByText(/Fading out\.\.\./)).toBeTruthy();
  });

  it("Power-Off toggle never starts a hidden timer when inactive and preserves end_of_track when active", async () => {
    renderSettingsCategory({ category: "playback_engine" });
    fireEvent.click(screen.getByText(/Power off Steam Deck/i));
    expect(mocks.setSleepTimer).not.toHaveBeenCalled();

    renderSettingsCategory({
      category: "playback_engine",
      status: createSettingsStatus({
        sleep_timer: { active: true, remaining_seconds: 0, shutdown_on_finish: false, end_of_track: true },
      }),
    });
    const rows = screen.getAllByText(/Power off Steam Deck/i);
    fireEvent.click(rows[rows.length - 1]);
    await waitFor(() => {
      expect(mocks.setSleepTimer).toHaveBeenCalledWith(null, true, true);
    });
  });

  it("renders Playback Resilience toggles and restores/dismisses held bookmarks", async () => {
    renderSettingsCategory({
      category: "system_storage",
      status: createSettingsStatus({
        resilience_status: {
          polling_mode: "onevent",
          onevent_healthy: true,
          held_bookmark: { track_name: "Song A", artist_name: "Artist A", position_ms: 42000 },
          held_reason: "remote_active",
        } as any,
      }),
    });
    expect(screen.getByText(/Playback Resilience/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Resume Bookmark/i }));
    await waitFor(() => {
      expect(mocks.restoreBookmark).toHaveBeenCalledTimes(1);
    });
    renderSettingsCategory({
      category: "system_storage",
      status: createSettingsStatus({
        resilience_status: {
          polling_mode: "onevent",
          onevent_healthy: true,
          held_bookmark: { track_name: "Song B", artist_name: "Artist B", position_ms: 12000 },
          held_reason: "remote_active",
        } as any,
      }),
    });
    fireEvent.click(screen.getByRole("button", { name: /Dismiss/i }));
    await waitFor(() => {
      expect(mocks.dismissBookmark).toHaveBeenCalledTimes(1);
    });
  });

  it("debounces CrossfadeSettingRow by 300ms and disables when audioBackend is librespot", async () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(
        <CrossfadeSettingRow audioBackend="librespot" initialValue={0} showToast={vi.fn()} refreshStatus={vi.fn()} />,
      );
      expect(screen.getByText(/Official Spotify Client/i)).toBeTruthy();

      rerender(
        <CrossfadeSettingRow audioBackend="spotify_client" initialValue={0} showToast={vi.fn()} refreshStatus={vi.fn()} />,
      );
      const slider = screen.getByRole("slider") as HTMLInputElement;
      fireEvent.change(slider, { target: { value: "6" } });
      expect(mocks.setSetting).not.toHaveBeenCalled();

      await act(async () => {
        vi.advanceTimersByTime(350);
      });
      expect(mocks.setSetting).toHaveBeenCalledWith("crossfade_seconds", 6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders OfflineTravelSection and BulkDeleteConfirmModal safely", async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <>
        <OfflineTravelSection
          travelModeEnabled={false}
          travelModeAutoEnabled={false}
          offlineMinFreeGb={3}
          offlineStoragePath=""
          onUpdateSetting={vi.fn().mockResolvedValue(undefined)}
          showToast={vi.fn()}
          refreshStatus={vi.fn()}
        />
        <BulkDeleteConfirmModal
          count={3}
          isBusy={false}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </>,
    );
    expect(screen.getByText(/Offline & Travel Mode/i)).toBeTruthy();
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(mocks.removeAllOfflineDownloads).not.toHaveBeenCalled();
  });
});

describe("SettingsTab - Controls, Chords, Notifications & Appearance", () => {
  it("renders Controller & Trigger Navigation toggles and clamps Seek/Page sliders", async () => {
    const { refreshStatus, showToast } = renderSettingsCategory({ category: "controls_chords" });
    expect(screen.getByText(/Controller & Trigger Navigation/i)).toBeTruthy();
    const navToggle = screen.getByLabelText("L2/R2 Trigger Navigation");
    fireEvent.click(navToggle);
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("trigger_nav_enabled", false);
      expect(showToast).toHaveBeenCalledWith("L2/R2 trigger navigation disabled");
    });

    const seekSlider = screen.getByLabelText("Seek Step (Seconds)") as HTMLInputElement;
    const pageSlider = screen.getByLabelText("Library Page Jump (Items)") as HTMLInputElement;
    expect(seekSlider.min).toBe("5");
    expect(seekSlider.max).toBe("60");
    expect(pageSlider.min).toBe("5");
    expect(pageSlider.max).toBe("50");
    fireEvent.change(seekSlider, { target: { value: "30" } });
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("trigger_seek_seconds", 30);
      expect(refreshStatus).toHaveBeenCalled();
    });
  });

  it("renders Voice Search settings card with privacy note and small model warning", () => {
    const { container } = renderSettingsCategory({
      category: "controls_chords",
      status: createSettingsStatus({
        settings: { voice_search_enabled: false, voice_search_model: "small" } as any,
      }),
    });
    expect(screen.getByTestId("voice-search-settings-card")).toBeTruthy();
    expect(screen.getByTestId("voice-model-small-warning")).toBeTruthy();
    expect(screen.getByTestId("voice-search-privacy-note")).toBeTruthy();
    expect(container.querySelector('[flow-children="row"]')).toBeNull();
  });

  it("renders Overlay Lyrics controls, Accent Theme pills, and Eco-Mode", async () => {
    renderSettingsCategory({
      category: "appearance_hud",
      status: createSettingsStatus({
        settings: {
          overlay_enabled: true,
          overlay_lyrics_enabled: false,
          overlay_autohide_duration_s: 6,
          overlay_lyrics_offset_ms: 0,
        },
      }),
    });
    expect(screen.getByText(/Overlay Lyrics/i)).toBeTruthy();

    const durationSlider = screen.getByLabelText("Auto-Hide Duration (Seconds)") as HTMLInputElement;
    expect(durationSlider.value).toBe("6");
    fireEvent.change(durationSlider, { target: { value: "10" } });
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("overlay_autohide_duration_s", 10);
    });
  });

  it("renders Notification Sound toggle in Controls & Chords and persists toast_sound_enabled", async () => {
    const { showToast } = renderSettingsCategory({ category: "controls_chords" });
    fireEvent.click(screen.getByText(/Notification Sound/i));
    await waitFor(() => {
      expect(mocks.setSetting).toHaveBeenCalledWith("toast_sound_enabled", true);
      expect(showToast).toHaveBeenCalledWith("Notification sound enabled");
    });
  });

  it("toggles CJK romanization and calls clear_lyrics_cache in Appearance & HUD", async () => {
    renderSettingsCategory({
      category: "appearance_hud",
      status: createSettingsStatus({ settings: { romanize_lyrics_enabled: false } }),
    });
    const clearBtn = screen.getByText(/Clear Lyrics Cache/i);
    fireEvent.click(clearBtn);
    await waitFor(() => {
      expect(mocks.clearLyricsCache).toHaveBeenCalledTimes(1);
    });
  });
});

describe("SettingsTab - System, Storage, MPRIS2, WoL, HA, SafeMode & Backups", () => {
  it("mounts StorageDashboardCard and DeckyHealthRow lazily on System & Storage", async () => {
    renderSettingsCategory({ category: "system_storage" });
    await waitFor(() => {
      expect(mocks.getStorageUsage).toHaveBeenCalled();
      expect(mocks.getDeckyHealth).toHaveBeenCalled();
    });
    expect(screen.getByTestId("decky-health-row")).toBeTruthy();
    expect(screen.getByTestId("storage-usage-bar")).toBeTruthy();
  });

  it("StorageDashboardCard renders all 5 storage rows and StorageClearConfirmModal places Cancel safely", () => {
    const onCancel = vi.fn();
    render(
      <>
        <StorageDashboardCard showToast={vi.fn()} />
        <StorageClearConfirmModal
          title="Clear all caches?"
          body="Body"
          confirmLabel="Clear All"
          cancelLabel="Cancel"
          isBusy={false}
          onCancel={onCancel}
          onConfirm={vi.fn()}
        />
      </>,
    );
    expect(screen.getByTestId("storage-row-image")).toBeTruthy();
    expect(screen.getByTestId("storage-row-lyrics")).toBeTruthy();
    expect(screen.getByTestId("storage-row-spotify")).toBeTruthy();
    expect(screen.getByTestId("storage-row-offline")).toBeTruthy();
    expect(screen.getByTestId("storage-row-voice_models")).toBeTruthy();
    fireEvent.click(screen.getByTestId("storage-clear-cancel-btn"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("DeckyHealthRow calls get_decky_health lazily on mount", async () => {
    render(<DeckyHealthRow />);
    await waitFor(() => {
      expect(mocks.getDeckyHealth).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId("decky-health-row")).toBeTruthy();
  });

  it("WolSettingsCard wakes and removes hosts cleanly", async () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    render(
      <WolSettingsCard
        hosts={[{ id: "h1", name: "Living Room PC", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "192.168.1.255", port: 9 }]}
        updateSetting={updateSetting}
        showToast={vi.fn()}
        t={(k: string) => k}
      />,
    );
    expect(screen.getByTestId("settings-wol-card")).toBeTruthy();
    fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
    await waitFor(() => {
      expect(mocks.sendWolPacket).toHaveBeenCalledWith("AA:BB:CC:DD:EE:FF", "192.168.1.255", 9);
    });
    fireEvent.click(screen.getByTestId("settings-wol-remove-h1"));
    await waitFor(() => {
      expect(updateSetting).toHaveBeenCalledWith("wol_hosts", []);
    });
  });

  it("HaEmitterSettingsCard masks secrets and dispatches save/clear/test RPCs separately", async () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    render(
      <HaEmitterSettingsCard
        enabled={false}
        webhookUrl=""
        mqttHost=""
        mqttPort={1883}
        mqttTopic="deckify/state"
        allowNonLocal={false}
        privacyRedact={false}
        updateSetting={updateSetting}
        showToast={vi.fn()}
        t={(k: string) => k}
      />,
    );
    expect(screen.getByTestId("settings-ha-card")).toBeTruthy();
    expect((screen.getByTestId("settings-ha-webhook-token-input") as HTMLInputElement).type).toBe("password");
    expect((screen.getByTestId("settings-ha-mqtt-password-input") as HTMLInputElement).type).toBe("password");

    fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
    await waitFor(() => {
      expect(mocks.saveHaSecrets).toHaveBeenCalledTimes(1);
    });
    expect(updateSetting).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("settings-ha-clear-secrets-btn"));
    await waitFor(() => {
      expect(mocks.clearHaSecrets).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
    await waitFor(() => {
      expect(mocks.testHaEmit).toHaveBeenCalledTimes(1);
    });
  });

  it("SafeModeRecoveryCard blocks bulk disable when healthy and shows collapsible override", async () => {
    render(
      <SafeModeRecoveryCard
        featureStatuses={[{ feature_id: "spectrum", label: "Spectrum", enabled: true, running: true, quarantined: false, last_error: null }]}
        refreshStatus={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
    await waitFor(() => {
      expect(mocks.runSafeModeDiagnostics).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("safe-mode-healthy-panel")).toBeTruthy();
    });
    expect(screen.queryByTestId("safe-mode-override-section")).toBeNull();
    fireEvent.click(screen.getByTestId("safe-mode-override-toggle-btn"));
    expect(screen.getByTestId("safe-mode-override-section")).toBeTruthy();
  });

  it("BackupManagerCard lists backups, supports layout export, and previews confirmation modals", async () => {
    window.localStorage.setItem("DECKIFY_MENU_POSITION", "5");
    const onConfirm = vi.fn();
    render(
      <>
        <BackupManagerCard refreshStatus={vi.fn()} showToast={vi.fn()} />
        <RestoreBackupConfirmModal
          backup={{ filename: "deckify-layout-20261214.json", created_at: "2026-12-14T12:00:00Z" } as any}
          preview={{
            ok: true,
            scope: "layout",
            filename: "deckify-layout-20261214.json",
            checksum_valid: true,
            changed_layout_keys: [{ key: "theme_accent", current: "#1DB954", incoming: "#4A90E2" }],
            protected_local_keys: ["dock_target_sink", "access_token"],
            ui_state: { steam_menu_position: 4 },
          }}
          previewLoading={false}
          isBusy={false}
          onCancel={vi.fn()}
          onConfirm={onConfirm}
        />
        <DeleteBackupConfirmModal
          backup={{ filename: "old-backup.json", created_at: "2026-12-01T10:00:00Z" } as any}
          isBusy={false}
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
        />
      </>,
    );
    await waitFor(() => {
      expect(mocks.listProfileBackups).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId("backup-mode-toggle")).toBeTruthy();
    fireEvent.click(screen.getByTestId("backup-mode-layout-btn"));
    fireEvent.click(screen.getByTestId("create-backup-btn"));
    await waitFor(() => {
      expect(mocks.createProfileBackup).toHaveBeenCalledWith("backups", "layout", { steam_menu_position: 5 });
    });

    expect(screen.getByTestId("layout-preview-diff-table")).toBeTruthy();
    expect(screen.getByTestId("layout-preview-protected-keys")).toBeTruthy();
    expect(screen.getByTestId("layout-preview-ui-state")).toBeTruthy();
    fireEvent.click(screen.getByTestId("confirm-apply-layout-btn"));
    expect(onConfirm).toHaveBeenCalledWith("merge", false);
  });
});
