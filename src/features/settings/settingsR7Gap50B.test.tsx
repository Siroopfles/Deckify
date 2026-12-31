import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  ActiveGameOverrideInfo,
  AudioSinkInfo,
  BluetoothAudioProfile,
  ChordBindingsMap,
  EcoStatusInfo,
  FeatureStatus,
  StatusResponse,
} from "../../contracts/types";
import { DEFAULT_CHORD_BINDINGS } from "../../core/chords";
import { setUiLanguage, useTranslation } from "../../i18n";

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  setAudioSink: vi.fn().mockResolvedValue({ ok: true }),
  setEqBands: vi.fn().mockResolvedValue({ ok: true }),
  setEqPreamp: vi.fn().mockResolvedValue({ ok: true }),
  setSleepTimer: vi.fn().mockResolvedValue({ ok: true }),
  restoreBookmark: vi.fn().mockResolvedValue({ ok: true }),
  dismissBookmark: vi.fn().mockResolvedValue({ ok: true }),
  clearLyricsCache: vi.fn().mockResolvedValue({ ok: true }),
  resetListeningStats: vi.fn().mockResolvedValue({ ok: true }),
  setTravelMode: vi.fn().mockResolvedValue({ ok: true }),
  toggleOfflineDownload: vi.fn().mockResolvedValue({ ok: true }),
  removeAllOfflineDownloads: vi.fn().mockResolvedValue({ ok: true }),
  setOfflineStoragePath: vi.fn().mockResolvedValue({ ok: true, path: "/mnt/sd/deckify" }),
  getOfflineDownloadsList: vi.fn().mockResolvedValue({ ok: true, items: [], disk: { free_gb: 20.5, min_free_gb: 2.0 } }),
  getOfflineCacheUsage: vi.fn().mockResolvedValue({ ok: true, used_mb: 10, quota_mb: 500 }),
  clearOfflineCache: vi.fn().mockResolvedValue({ ok: true }),
  getOutboxQueue: vi.fn().mockResolvedValue({ ok: true, pending: [], failed: [] }),
  dismissFailedOutbox: vi.fn().mockResolvedValue({ ok: true }),
  clearOutbox: vi.fn().mockResolvedValue({ ok: true }),
  syncOutboxNow: vi.fn().mockResolvedValue({ ok: true }),
  getStorageUsage: vi.fn().mockResolvedValue({ ok: true, image_cache: { bytes: 0, files: 0, path: "" }, lyrics_cache: { bytes: 0, files: 0, path: "" }, spotify_cache: { bytes: 0, files: 0, path: "" }, offline_summary: { bytes: 0, count: 0 }, disk: { free_bytes: 1024, total_bytes: 2048, path: "/tmp" } }),
  getDeckyHealth: vi.fn().mockResolvedValue({ ok: true, decky_version: "3.1.0", plugin_runtime_ok: true, cef_cdp_reachable: true, cef_port: 9229 }),
  getDeprecationWarnings: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
  getAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
  getBtAudioProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
  getSpotifyClientAuthStatus: vi.fn().mockResolvedValue({ ok: true, running: false, logged_in: false }),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: (...args: unknown[]) => mockRpc.setSetting(...args),
    setAudioSink: (...args: unknown[]) => mockRpc.setAudioSink(...args),
    setEqBands: (...args: unknown[]) => mockRpc.setEqBands(...args),
    setEqPreamp: (...args: unknown[]) => mockRpc.setEqPreamp(...args),
    setSleepTimer: (...args: unknown[]) => mockRpc.setSleepTimer(...args),
    restoreBookmark: (...args: unknown[]) => mockRpc.restoreBookmark(...args),
    dismissBookmark: (...args: unknown[]) => mockRpc.dismissBookmark(...args),
    clearLyricsCache: (...args: unknown[]) => mockRpc.clearLyricsCache(...args),
    resetListeningStats: (...args: unknown[]) => mockRpc.resetListeningStats(...args),
    setTravelMode: (...args: unknown[]) => mockRpc.setTravelMode(...args),
    toggleOfflineDownload: (...args: unknown[]) => mockRpc.toggleOfflineDownload(...args),
    removeAllOfflineDownloads: (...args: unknown[]) => mockRpc.removeAllOfflineDownloads(...args),
    setOfflineStoragePath: (...args: unknown[]) => mockRpc.setOfflineStoragePath(...args),
    getOfflineDownloadsList: (...args: unknown[]) => mockRpc.getOfflineDownloadsList(...args),
    getOfflineCacheUsage: (...args: unknown[]) => mockRpc.getOfflineCacheUsage(...args),
    clearOfflineCache: (...args: unknown[]) => mockRpc.clearOfflineCache(...args),
    getOutboxQueue: (...args: unknown[]) => mockRpc.getOutboxQueue(...args),
    dismissFailedOutbox: (...args: unknown[]) => mockRpc.dismissFailedOutbox(...args),
    clearOutbox: (...args: unknown[]) => mockRpc.clearOutbox(...args),
    syncOutboxNow: (...args: unknown[]) => mockRpc.syncOutboxNow(...args),
    getStorageUsage: (...args: unknown[]) => mockRpc.getStorageUsage(...args),
    getDeckyHealth: (...args: unknown[]) => mockRpc.getDeckyHealth(...args),
    getDeprecationWarnings: (...args: unknown[]) => mockRpc.getDeprecationWarnings(...args),
    getAudioSinks: (...args: unknown[]) => mockRpc.getAudioSinks(...args),
    listAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
    getBtAudioProfiles: (...args: unknown[]) => mockRpc.getBtAudioProfiles(...args),
    getSpotifyClientAuthStatus: (...args: unknown[]) => mockRpc.getSpotifyClientAuthStatus(...args),
    getEqPresets: vi.fn().mockResolvedValue({ ok: true, presets: [] }),
    getEcoStatus: vi.fn().mockResolvedValue({ ok: true, animations_suspended: false }),
    getDockStatus: vi.fn().mockResolvedValue({ ok: true }),
    getMprisStatus: vi.fn().mockResolvedValue({ ok: true }),
    getBluetoothProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
    listProfileBackups: vi.fn().mockResolvedValue({ ok: true, backups: [] }),
    getHaStatus: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false }),
    getSpotifyFlatpakStatus: vi.fn().mockResolvedValue({ ok: true, state: "idle", installed: false, scope: "none", flatpak_available: true, running: false }),
    getSafeModeStatus: vi.fn().mockResolvedValue({ ok: true, safe_mode_active: false, has_snapshot: false, snapshot_features: {}, quarantined_features: [] }),
    getProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [], active_profile_id: null, max_profiles: 5 }),
    getSteamUsers: vi.fn().mockResolvedValue({ ok: true, users: [] }),
    getResilienceStatus: vi.fn().mockResolvedValue({ ok: true }),
    getFeatureStatuses: vi.fn().mockResolvedValue({ ok: true, features: [] }),
  },
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn(() => "tok-r7"),
  removeEventListener: vi.fn(),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import {
  EcoModeCard, TvSettingsCard, getDockBadgeInfo, getEcoBadgeInfo, getMprisBadgeInfo,
  renderAccentThemeCard, renderControllerNavCard, renderDockAudioCard, renderModulesAdvancedCard,
  renderMprisSettingsCard, renderNotificationsChordsCard, renderOverlayHudSettingsCard,
  renderStatsSettingsCard, renderSteamMenuPositionCard, useChordBindingsSave,
} from "./settingsIntegrationCards";
import {
  renderAudioSinksCard, renderAudiophileFeaturesCard, renderBluetoothProfilesCard,
  renderEqualizerSettingsCard, renderSmartDuckingCard, useSettingsEqState,
} from "./settingsAudioCards";

type TFn = ReturnType<typeof useTranslation>["t"];
const fakeT = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as unknown as TFn;
const waitDedup = () => new Promise((r) => setTimeout(r, 110));
const sampleStatus = (settings: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  ({ authenticated: true, audio_backend: "librespot", settings, ...extra }) as unknown as StatusResponse;

describe("settingsR7Gap50B", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setAudioSink.mockResolvedValue({ ok: true });
    mockRpc.setEqBands.mockResolvedValue({ ok: true });
    mockRpc.setEqPreamp.mockResolvedValue({ ok: true });
    mockRpc.clearLyricsCache.mockResolvedValue({ ok: true });
    mockRpc.resetListeningStats.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("settingsIntegrationCards", () => {
    it("covers TvSettingsCard fallbacks, toggles, and disabled visualizer styles", () => {
      const onUpdate = vi.fn();
      const { rerender } = render(
        <TvSettingsCard
          autoActivateMode="off"
          visualizerEnabled={false}
          visualizerStyle="left_bars"
          burnInGuardEnabled={false}
          tvConnected
          onUpdateSetting={onUpdate}
        />,
      );
      expect(screen.getByText("TV / Dock Connected")).toBeTruthy();

      const switches = screen.getAllByRole("switch");
      fireEvent.click(switches[0]);
      fireEvent.click(switches[1]);
      expect(onUpdate).toHaveBeenCalledWith("tv_visualizer_enabled", true);
      expect(onUpdate).toHaveBeenCalledWith("tv_burnin_guard_enabled", true);

      rerender(
        <TvSettingsCard
          autoActivateMode="live_hotplug"
          visualizerEnabled
          visualizerStyle="bottom_strip"
          burnInGuardEnabled
          tvConnected={false}
          onUpdateSetting={onUpdate}
        />,
      );
      fireEvent.click(screen.getByTestId("tv-auto-off-btn"));
      fireEvent.click(screen.getByTestId("tv-style-left-bars-btn"));
      expect(onUpdate).toHaveBeenCalledWith("tv_auto_activate_mode", "off");
      expect(onUpdate).toHaveBeenCalledWith("tv_visualizer_style", "left_bars");
    });

    it("covers MPRIS and Dock Audio toggles, active_sink fallback, and external dock sink detection", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();

      expect(getDockBadgeInfo(true, { status: "docked", active_sink: "usb-1" } as never).label).toBe("Docked: usb-1");
      expect(getMprisBadgeInfo(true, { bus_registered: false, proxy_running: false } as never).label).toContain("D-Bus Active");

      const { rerender } = render(
        renderMprisSettingsCard({
          t: fakeT,
          status: sampleStatus({ mpris_enabled: true, mpris_auto_proxy: true }),
          localSettings: {},
          mprisStatus: { bus_registered: true, proxy_running: true } as never,
          updateSetting,
          showToast,
        }),
      );
      const mprisSwitches = screen.getAllByRole("switch");
      fireEvent.click(mprisSwitches[0]);
      fireEvent.click(mprisSwitches[1]);
      expect(updateSetting).toHaveBeenCalledWith("mpris_enabled", false);
      expect(updateSetting).toHaveBeenCalledWith("mpris_auto_proxy", false);

      rerender(
        renderDockAudioCard({
          t: fakeT,
          status: sampleStatus({ dock_auto_switch_enabled: false }),
          localSettings: {},
          audioSinks: [{ name: "alsa_output.usb-dac" } as AudioSinkInfo],
          updateSetting,
          showToast,
        }),
      );
      // External sink detected -> empty state note is hidden
      expect(screen.queryByText("No External Dock / DAC Sinks Detected")).toBeNull();
      for (const sw of screen.getAllByRole("switch")) {
        fireEvent.click(sw);
      }
      fireEvent.click(screen.getByText("Auto (USB-DAC / HDMI)"));
      expect(updateSetting).toHaveBeenCalledWith("dock_target_sink", "auto");
    });

    it("covers Overlay HUD toggles, sliders, romanize controls, and clearLyricsCache success", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();
      const refreshStatus = vi.fn();

      render(
        renderOverlayHudSettingsCard({
          status: sampleStatus({
            overlay_enabled: true,
            overlay_autohide: false,
            overlay_show_progress: false,
            overlay_lyrics_enabled: false,
            romanize_lyrics_enabled: false,
            romanize_overlay_enabled: false,
            romanize_display_style: "dual",
          }),
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );

      fireEvent.click(screen.getByText("Mini Overlay HUD"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("overlay_enabled", false));
      fireEvent.click(screen.getByText(/Auto-Hide Overlay/));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("overlay_autohide", true));
      fireEvent.click(screen.getByText(/Show Progress Bar/));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("overlay_show_progress", true));
      fireEvent.click(screen.getByText("Overlay Lyrics"));
      expect(updateSetting).toHaveBeenCalledWith("overlay_lyrics_enabled", true);
      fireEvent.click(screen.getByText("Romanize CJK Lyrics"));
      expect(updateSetting).toHaveBeenCalledWith("romanize_lyrics_enabled", true);
      fireEvent.click(screen.getByText("Romanized Only"));
      expect(updateSetting).toHaveBeenCalledWith("romanize_display_style", "romanized_only");
      fireEvent.click(screen.getByText("Romanize In-Game Overlay"));
      expect(updateSetting).toHaveBeenCalledWith("romanize_overlay_enabled", true);

      await waitDedup();
      mockRpc.clearLyricsCache.mockResolvedValueOnce({ ok: true });
      fireEvent.click(screen.getByText("Clear Lyrics Cache"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Lyrics cache cleared."));
    });

    it("covers NotificationsChords toggles, channel success/error, chordsActive, Stats modal, ControllerNav, Modules, SteamMenu, Eco, and useChordBindingsSave success", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();
      const refreshStatus = vi.fn();

      const { rerender } = render(
        renderNotificationsChordsCard({
          t: fakeT,
          status: sampleStatus({ toast_enabled: true, toast_sound_enabled: false, gamepad_chords_enabled: true }),
          localSettings: {},
          chordsActive: true,
          currentChordBindings: DEFAULT_CHORD_BINDINGS,
          handleSaveChordBindings: vi.fn().mockResolvedValue(true),
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      fireEvent.click(screen.getByText("Track Change Notifications"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("toast_enabled", false));
      fireEvent.click(screen.getByText("Notification Sound"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("toast_sound_enabled", true));
      fireEvent.click(screen.getByText("Gamepad Quick Chords"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("gamepad_chords_enabled", false));

      // Notification channel success and thrown error
      fireEvent.click(screen.getAllByText("Toast")[0]);
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("notification_channels", expect.any(Object)));
      mockRpc.setSetting.mockRejectedValueOnce(new Error("net"));
      fireEvent.click(screen.getAllByText("Banner")[0]);
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to save notification channel — please try again."));

      // Desktop chords opt-in switch
      fireEvent.click(screen.getAllByRole("switch")[0]);
      expect(updateSetting).toHaveBeenCalledWith("desktop_chords_opt_in", true);

      // Stats settings modal confirm success, error, cancel
      const setShowReset = vi.fn();
      const setResetting = vi.fn();
      rerender(
        renderStatsSettingsCard({
          status: sampleStatus(),
          localSettings: {},
          showResetStatsModal: true,
          setShowResetStatsModal: setShowReset,
          resettingStats: false,
          setResettingStats: setResetting,
          updateSetting,
          showToast,
        }),
      );
      fireEvent.click(screen.getByRole("switch"));
      expect(updateSetting).toHaveBeenCalledWith("stats_tracking_enabled", false);
      mockRpc.resetListeningStats.mockResolvedValueOnce({ ok: true });
      fireEvent.click(screen.getByTestId("confirm-reset-stats-btn"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Listening stats reset"));

      // ControllerNav
      rerender(renderControllerNavCard({ status: sampleStatus(), localSettings: {}, updateSetting, showToast }));
      for (const sw of screen.getAllByRole("switch")) fireEvent.click(sw);
      for (const sl of screen.getAllByRole("slider")) fireEvent.change(sl, { target: { value: "20" } });
      expect(updateSetting).toHaveBeenCalledWith("trigger_nav_enabled", false);
      expect(updateSetting).toHaveBeenCalledWith("show_controller_hints", false);

      // ModulesAdvanced
      const onToggleFeature = vi.fn();
      const features: FeatureStatus[] = [
        { feature_id: "stats", label: "", enabled: true, running: false, quarantined: false } as FeatureStatus,
        { feature_id: "eco", label: "Mod Two", enabled: false, running: false, quarantined: true } as FeatureStatus,
      ];
      rerender(renderModulesAdvancedCard({ featureStatuses: features, onToggleFeature }));
      fireEvent.click(screen.getAllByRole("switch")[0]);
      expect(onToggleFeature).toHaveBeenCalledWith("stats", false);
      expect(screen.getByText("Enabled (Standby)")).toBeTruthy();

      // SteamMenuPosition normal path
      const setMenuPos = vi.fn();
      rerender(renderSteamMenuPositionCard({ steamMenuPos: 2, setSteamMenuPos: setMenuPos, showToast }));
      fireEvent.click(screen.getByText("4"));
      expect(setMenuPos).toHaveBeenCalledWith(4);
      expect(showToast).toHaveBeenCalledWith("Menu position set to #4");

      // AccentThemeCard
      const onSelectTheme = vi.fn();
      rerender(renderAccentThemeCard("spotify_green", onSelectTheme));
      fireEvent.click(screen.getByText(/Dynamic Album/i));
      expect(onSelectTheme).toHaveBeenCalledWith("dynamic_album");

      // EcoModeCard controls & enabled+on_battery badge
      expect(getEcoBadgeInfo({ enabled: true, on_battery: true, is_docked: false } as EcoStatusInfo).label).toBe(
        "On Battery — Active",
      );
      rerender(
        <EcoModeCard
          ecoStatus={{ enabled: true, on_battery: true, is_docked: false } as EcoStatusInfo}
          ecoEnabled
          timeoutMinutes={10}
          sleepSpotifyClient={false}
          onUpdateSetting={updateSetting}
        />,
      );
      const ecoSwitches = screen.getAllByRole("switch");
      fireEvent.click(ecoSwitches[0]);
      fireEvent.click(ecoSwitches[1]);
      fireEvent.change(screen.getByRole("slider"), { target: { value: "20" } });
      expect(updateSetting).toHaveBeenCalledWith("eco_mode_enabled", false);
      expect(updateSetting).toHaveBeenCalledWith("eco_sleep_spotify_client", true);
      expect(updateSetting).toHaveBeenCalledWith("eco_timeout_minutes", 20);

      // useChordBindingsSave success path
      const setLocal = vi.fn();
      const { result } = renderHook(() =>
        useChordBindingsSave({
          localSettings: {},
          status: sampleStatus(),
          setLocalSettings: setLocal,
          refreshStatus,
          showToast,
        }),
      );
      mockRpc.setSetting.mockResolvedValueOnce({ ok: true });
      const ok = await act(() => result.current.handleSaveChordBindings({} as ChordBindingsMap));
      expect(ok).toBe(true);
      expect(refreshStatus).toHaveBeenCalled();
    });
  });

  describe("settingsAudioCards", () => {
    it("covers useSettingsEqState syncFromSettings dirty/same-sig/manual clamping and success paths", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const { result } = renderHook(() =>
        useSettingsEqState(
          sampleStatus({ eq_preset: "flat", eq_preamp_mode: "manual", eq_preamp_db: 99 }),
          showToast,
          refreshStatus,
        ),
      );
      expect(result.current.preampMode).toBe("manual");
      expect(result.current.preampDb).toBe(6);

      // Sync from settings updates preset, mode, db; calling again with same sig is no-op
      act(() => result.current.syncFromSettings({ eq_preset: "bass", eq_preamp_mode: "auto", eq_preamp_db: -2.5 }));
      expect(result.current.localEqPreset).toBe("bass");
      expect(result.current.preampMode).toBe("auto");
      act(() => result.current.syncFromSettings({ eq_preset: "bass", eq_preamp_mode: "auto", eq_preamp_db: -2.5 }));

      // Handle preset select success + dirty window ignores sync
      mockRpc.setSetting.mockResolvedValueOnce({ ok: true });
      await act(() => result.current.handleSelectPreset({ id: "vocal", label: "Vocal" }));
      expect(showToast).toHaveBeenCalledWith("Audio preset: Vocal");
      act(() => result.current.syncFromSettings({ eq_preset: "flat" }));
      expect(result.current.localEqPreset).toBe("vocal");

      // Handle band change ok + preamp mode change ok + preamp db error
      mockRpc.setEqBands.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        result.current.handleBandChange(1, 20);
        await new Promise((r) => setTimeout(r, 150));
      });
      expect(result.current.localBands[1]).toBe(12);

      mockRpc.setEqPreamp.mockResolvedValueOnce({ ok: true });
      await act(() => result.current.handlePreampModeChange("auto"));
      expect(result.current.preampMode).toBe("auto");

      mockRpc.setEqPreamp.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        result.current.handlePreampDbChange(-20);
        await new Promise((r) => setTimeout(r, 150));
      });
      expect(result.current.preampDb).toBe(-12);
      expect(showToast).toHaveBeenCalledWith("Equalizer engine unavailable — preamp not saved");
    });

    it("covers AudiophileFeatures toggles, normalisation dropdown, Equalizer controls, AudioSinks, BluetoothProfiles, and SmartDucking sliders", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();
      const refreshStatus = vi.fn();

      const { rerender } = render(
        renderAudiophileFeaturesCard({
          t: fakeT,
          status: sampleStatus({ normalisation: true, normalisation_pregain: 0 }),
          localSettings: {},
          audioBackend: "librespot",
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      fireEvent.click(screen.getByText("Bit-Perfect Output Clock"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("bit_perfect_clock", false));
      fireEvent.click(screen.getByText("Gapless Playback"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("gapless", false));
      fireEvent.click(screen.getByText("Autoplay Similar Music"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("autoplay", false));
      fireEvent.change(screen.getByRole("combobox"), { target: { value: "album" } });
      expect(updateSetting).toHaveBeenCalledWith("normalisation_gain_type", "album");

      // Equalizer with no app_name fallback, hasAcp5x=true, manual preamp, and preset/mode/slider callbacks
      const onSelectPreset = vi.fn();
      const onPreampMode = vi.fn();
      const onPreampDb = vi.fn();
      const override: ActiveGameOverrideInfo = { app_id: 999, app_name: "", eq_preset: "custom" as never };
      rerender(
        renderEqualizerSettingsCard({
          localEqPreset: "flat",
          localBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
          liveGameOverride: override,
          onSelectPreset,
          onBandChange: vi.fn(),
          hasAcp5x: true,
          preampMode: "auto",
          preampDb: 0,
          onPreampModeChange: onPreampMode,
          onPreampDbChange: onPreampDb,
          t: fakeT,
        }),
      );
      expect(screen.getByText(/App 999/)).toBeTruthy();
      fireEvent.click(screen.getByTestId("eq-preamp-mode-manual"));
      expect(onPreampMode).toHaveBeenCalledWith("manual");
      fireEvent.change(screen.getAllByRole("slider")[0], { target: { value: "2" } });
      expect(onPreampDb).toHaveBeenCalledWith(2);

      // AudioSinks with missing description and is_default fallback
      const loadSinks = vi.fn().mockResolvedValue(undefined);
      mockRpc.setAudioSink.mockResolvedValueOnce({ ok: true });
      rerender(
        renderAudioSinksCard({
          audioSinks: [{ name: "sink.raw", is_default: true } as AudioSinkInfo],
          loadAudioSinks: loadSinks,
          refreshStatus,
          showToast,
        }),
      );
      expect(screen.getByText("Default")).toBeTruthy();
      fireEvent.click(screen.getByText("sink.raw"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Output set to sink.raw"));

      // BluetoothProfiles with missing display_name and negative latency
      const profiles: BluetoothAudioProfile[] = [
        { prefix: "bt-neg", latency_offset_ms: -25 } as BluetoothAudioProfile,
      ];
      rerender(
        renderBluetoothProfilesCard({
          profiles,
          audioSinks: [{ name: "bluez_output.fallback" } as AudioSinkInfo],
          onSaveCurrent: vi.fn(),
          onDelete: vi.fn(),
          onCalibrateProfile: vi.fn(),
          showToast,
          t: fakeT,
        }),
      );
      expect(screen.getByText("-25 ms")).toBeTruthy();
      fireEvent.click(screen.getByTestId("bt-profile-save-current"));

      // SmartDucking toggles and all cutscene sliders
      rerender(
        renderSmartDuckingCard({
          status: sampleStatus({ auto_mute_on_overlay: true, cutscene_auto_pause_enabled: true, cutscene_action: "duck" }),
          localSettings: {},
          updateSetting,
          showToast,
          t: fakeT,
        }),
      );
      fireEvent.click(screen.getByText("audioDsp.overlayAutoMuteToggle"));
      await waitFor(() => expect(updateSetting).toHaveBeenCalledWith("auto_mute_on_overlay", false));
      fireEvent.click(screen.getByText("audioDsp.cutsceneEnabledToggle"));
      await waitFor(() => expect(updateSetting).toHaveBeenCalledWith("cutscene_auto_pause_enabled", false));

      const duckSliders = screen.getAllByRole("slider");
      fireEvent.change(duckSliders[0], { target: { value: "-30" } });
      fireEvent.change(duckSliders[1], { target: { value: "2000" } });
      fireEvent.change(duckSliders[2], { target: { value: "4000" } });
      fireEvent.change(duckSliders[3], { target: { value: "70" } });
      expect(updateSetting).toHaveBeenCalledWith("cutscene_threshold_db", -30);
      expect(updateSetting).toHaveBeenCalledWith("cutscene_hold_ms", 2000);
      expect(updateSetting).toHaveBeenCalledWith("cutscene_resume_ms", 4000);
      expect(updateSetting).toHaveBeenCalledWith("cutscene_duck_pct", 70);
    });
  });
});
