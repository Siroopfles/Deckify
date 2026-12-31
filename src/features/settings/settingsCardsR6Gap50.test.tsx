import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  ActiveGameOverrideInfo,
  AudioSinkInfo,
  BluetoothAudioProfile,
  ChordBindingsMap,
  EcoStatusInfo,
  FeatureStatus,
  OfflineDownloadItem,
  ResilienceStatusInfo,
  StatusResponse,
} from "../../contracts/types";
import { DEFAULT_CHORD_BINDINGS } from "../../core/chords";
import { useTranslation } from "../../i18n";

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
  getOfflineDownloadsList: vi.fn().mockResolvedValue({
    ok: true,
    items: [],
    disk: { free_gb: 20.5, min_free_gb: 2.0 },
  }),
  getOfflineCacheUsage: vi.fn().mockResolvedValue({ ok: true, used_mb: 10, quota_mb: 500 }),
  clearOfflineCache: vi.fn().mockResolvedValue({ ok: true }),
  getOutboxQueue: vi.fn().mockResolvedValue({ ok: true, pending: [], failed: [] }),
  dismissFailedOutbox: vi.fn().mockResolvedValue({ ok: true }),
  clearOutbox: vi.fn().mockResolvedValue({ ok: true }),
  syncOutboxNow: vi.fn().mockResolvedValue({ ok: true }),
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
  },
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn(() => "tok-1"),
  removeEventListener: vi.fn(),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import {
  EcoModeCard,
  TvSettingsCard,
  getDockBadgeInfo,
  getEcoBadgeInfo,
  getMprisBadgeInfo,
  renderAccentThemeCard,
  renderControllerNavCard,
  renderDockAudioCard,
  renderModulesAdvancedCard,
  renderMprisSettingsCard,
  renderNotificationsChordsCard,
  renderOverlayHudSettingsCard,
  renderStatsSettingsCard,
  renderSteamMenuPositionCard,
  useChordBindingsSave,
} from "./settingsIntegrationCards";
import {
  CrossfadeSettingRow,
  OfflineTravelSection,
  __resetPendingSleepShutdownPref,
  applyOfflineStoragePath,
  formatSleepRemaining,
  renderOfflineDownloadsList,
  renderOfflineSyncQueueCard,
  renderPlaybackEngineCard,
  renderResilienceSettingsCard,
  renderSleepTimerSettingsCard,
} from "./settingsPlaybackCards";
import {
  renderAudioSinksCard,
  renderAudiophileFeaturesCard,
  renderBluetoothProfilesCard,
  renderEqualizerSettingsCard,
  renderSmartDuckingCard,
  useSettingsEqState,
} from "./settingsAudioCards";

type TFn = ReturnType<typeof useTranslation>["t"];
const fakeT = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as unknown as TFn;

const waitDedup = () => new Promise((r) => setTimeout(r, 110));

const sampleStatus = (settings: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  ({
    authenticated: true,
    audio_backend: "librespot",
    settings,
    ...extra,
  }) as unknown as StatusResponse;

describe("settingsCardsR6Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetPendingSleepShutdownPref();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setAudioSink.mockResolvedValue({ ok: true });
    mockRpc.setEqBands.mockResolvedValue({ ok: true });
    mockRpc.setEqPreamp.mockResolvedValue({ ok: true });
    mockRpc.setSleepTimer.mockResolvedValue({ ok: true });
    mockRpc.restoreBookmark.mockResolvedValue({ ok: true });
    mockRpc.dismissBookmark.mockResolvedValue({ ok: true });
    mockRpc.clearLyricsCache.mockResolvedValue({ ok: true });
    mockRpc.resetListeningStats.mockResolvedValue({ ok: true });
    mockRpc.setTravelMode.mockResolvedValue({ ok: true });
    mockRpc.toggleOfflineDownload.mockResolvedValue({ ok: true });
    mockRpc.removeAllOfflineDownloads.mockResolvedValue({ ok: true });
    mockRpc.setOfflineStoragePath.mockResolvedValue({ ok: true, path: "/mnt/sd/deckify" });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("settingsIntegrationCards", () => {
    it("renders TvSettingsCard connected and handheld states and invokes callbacks", () => {
      const onUpdate = vi.fn();
      const { rerender } = render(
        <TvSettingsCard
          autoActivateMode="off"
          visualizerEnabled={false}
          visualizerStyle="left_bars"
          burnInGuardEnabled={false}
          tvConnected
          hardwareLabel="LG OLED"
          onUpdateSetting={onUpdate}
        />,
      );
      expect(screen.getByText("LG OLED")).toBeTruthy();
      fireEvent.click(screen.getByTestId("tv-auto-hotplug-btn"));
      expect(onUpdate).toHaveBeenCalledWith("tv_auto_activate_mode", "live_hotplug");

      rerender(
        <TvSettingsCard
          autoActivateMode="on_open"
          visualizerEnabled
          visualizerStyle="bottom_strip"
          burnInGuardEnabled
          tvConnected={false}
          onUpdateSetting={onUpdate}
        />,
      );
      expect(screen.getByText("Handheld / Internal")).toBeTruthy();
      fireEvent.click(screen.getByTestId("tv-style-mirrored-bars-btn"));
      expect(onUpdate).toHaveBeenCalledWith("tv_visualizer_style", "mirrored_bars");
    });

    it("covers badge helpers for MPRIS, Dock, and Eco", () => {
      expect(getMprisBadgeInfo(false, null).label).toBe("Disabled");
      expect(getMprisBadgeInfo(true, { bus_registered: true, proxy_running: true } as never).label).toBe(
        "Active (Bluetooth Ready)",
      );
      expect(getMprisBadgeInfo(true, null).label).toContain("D-Bus Active");

      expect(getDockBadgeInfo(false, undefined).label).toBe("Disabled");
      expect(getDockBadgeInfo(true, { status: "docked", active_sink_label: "USB DAC" } as never).label).toBe(
        "Docked: USB DAC",
      );
      expect(getDockBadgeInfo(true, { status: "docked" } as never).label).toBe("Docked: External");
      expect(getDockBadgeInfo(true, { status: "bluetooth_held" } as never).label).toBe("Bluetooth Held");
      expect(getDockBadgeInfo(true, { status: "manual_override" } as never).label).toBe("Manual Override");
      expect(getDockBadgeInfo(true, undefined).label).toBe("Monitoring");

      expect(getEcoBadgeInfo({ engine_sleeping: true } as EcoStatusInfo).label).toBe("Engine Sleeping");
      expect(getEcoBadgeInfo({ status: "on_battery_active" } as EcoStatusInfo).label).toBe("On Battery — Active");
      expect(getEcoBadgeInfo(null).label).toContain("Bypassed");
    });

    it("renders MPRIS, Dock Audio, Overlay HUD, and Clear Lyrics Cache error paths", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const sinks: AudioSinkInfo[] = [{ name: "alsa_output.usb-dac", description: "USB DAC" } as AudioSinkInfo];

      const { rerender } = render(
        renderMprisSettingsCard({
          t: fakeT,
          status: sampleStatus({ mpris_enabled: true }),
          localSettings: {},
          mprisStatus: null,
          updateSetting,
          showToast,
        }),
      );
      expect(screen.getByText("settings.mprisControls")).toBeTruthy();

      rerender(
        renderDockAudioCard({
          t: fakeT,
          status: sampleStatus({ dock_auto_switch_enabled: true }),
          localSettings: {},
          audioSinks: sinks,
          updateSetting,
          showToast,
        }),
      );
      fireEvent.click(screen.getByText("USB DAC"));
      expect(updateSetting).toHaveBeenCalledWith("dock_target_sink", "alsa_output.usb-dac");

      rerender(
        renderOverlayHudSettingsCard({
          status: sampleStatus({
            overlay_enabled: true,
            overlay_position: "top-right",
            overlay_autohide: false,
            overlay_show_progress: false,
          }),
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      fireEvent.click(screen.getByText("bottom left"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("overlay_position", "bottom-left"));

      mockRpc.clearLyricsCache.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByText("Clear Lyrics Cache"));
      await waitFor(() =>
        expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Failed to clear lyrics cache")),
      );

      mockRpc.clearLyricsCache.mockRejectedValueOnce(new Error("boom"));
      await waitDedup();
      fireEvent.click(screen.getByText("Clear Lyrics Cache"));
      await waitFor(() =>
        expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Failed to clear lyrics cache")),
      );
    });

    it("renders NotificationsChords, Stats, ControllerNav, ModulesAdvanced, SteamMenu, AccentTheme, and EcoMode", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const setShowReset = vi.fn();
      const setResetting = vi.fn();
      const onToggleFeature = vi.fn();

      const { rerender } = render(
        renderNotificationsChordsCard({
          t: fakeT,
          status: sampleStatus({ toast_enabled: true, toast_sound_enabled: false, gamepad_chords_enabled: true }),
          localSettings: {},
          chordsActive: false,
          currentChordBindings: DEFAULT_CHORD_BINDINGS,
          handleSaveChordBindings: vi.fn().mockResolvedValue(true),
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      fireEvent.click(screen.getByText("bottom right"));
      await waitFor(() => expect(updateSetting).toHaveBeenCalledWith("silent_banner_position", "bottom-right"));

      // Notification channel failure branch
      mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getAllByText("Off")[0]);
      await waitFor(() =>
        expect(showToast).toHaveBeenCalledWith("Failed to save notification channel — please try again."),
      );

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
      fireEvent.click(screen.getByTestId("open-reset-stats-btn"));
      expect(setShowReset).toHaveBeenCalledWith(true);

      rerender(renderControllerNavCard({ status: sampleStatus(), localSettings: {}, updateSetting, showToast }));
      expect(screen.getByText("Controller & Trigger Navigation")).toBeTruthy();

      const features: FeatureStatus[] = [
        { feature_id: "spectrum", label: "Spectrum", enabled: true, running: false, quarantined: true, last_error: "oops" },
        { feature_id: "eco", label: "Eco", enabled: true, running: true, quarantined: false } as FeatureStatus,
      ];
      rerender(renderModulesAdvancedCard({ featureStatuses: features, onToggleFeature }));
      expect(screen.getByTestId("module-quarantine-spectrum")).toBeTruthy();
      expect(screen.getByText("oops")).toBeTruthy();

      rerender(renderModulesAdvancedCard({ featureStatuses: [], onToggleFeature }));
      expect(screen.getByTestId("modules-empty-state")).toBeTruthy();

      const setMenuPos = vi.fn();
      vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
        throw new Error("quota");
      });
      rerender(renderSteamMenuPositionCard({ steamMenuPos: 1, setSteamMenuPos: setMenuPos, showToast }));
      fireEvent.click(screen.getByText("5"));
      expect(setMenuPos).toHaveBeenCalledWith(5);

      const onSelectTheme = vi.fn();
      rerender(renderAccentThemeCard("dynamic_album", onSelectTheme));
      expect(screen.getByText(/Adapts to the active track/i)).toBeTruthy();

      rerender(
        <EcoModeCard
          ecoStatus={null}
          ecoEnabled
          timeoutMinutes={15}
          sleepSpotifyClient={false}
          onUpdateSetting={updateSetting}
        />,
      );
      expect(screen.getByRole("heading", { name: /Eco/i })).toBeTruthy();
    });

    it("rolls back chord bindings when save fails or throws", async () => {
      const setLocal = vi.fn();
      const refreshStatus = vi.fn();
      const showToast = vi.fn();

      const { result } = renderHook(() =>
        useChordBindingsSave({
          localSettings: {},
          status: sampleStatus(),
          setLocalSettings: setLocal,
          refreshStatus,
          showToast,
        }),
      );

      mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
      const ok1 = await act(() => result.current.handleSaveChordBindings({} as ChordBindingsMap));
      expect(ok1).toBe(false);
      expect(showToast).toHaveBeenCalledWith("Failed to save chord bindings — try again.");

      mockRpc.setSetting.mockRejectedValueOnce(new Error("net"));
      const ok2 = await act(() => result.current.handleSaveChordBindings({} as ChordBindingsMap));
      expect(ok2).toBe(false);
      expect(refreshStatus).not.toHaveBeenCalled();
    });
  });

  describe("settingsPlaybackCards", () => {
    it("debounces CrossfadeSettingRow for spotify_client and handles error rollback", async () => {
      vi.useFakeTimers();
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const { rerender, unmount } = render(
        <CrossfadeSettingRow initialValue={2} audioBackend="librespot" showToast={showToast} refreshStatus={refreshStatus} />,
      );
      const sliderLib = screen.getByRole("slider") as HTMLInputElement;
      expect(sliderLib.disabled).toBe(true);

      rerender(
        <CrossfadeSettingRow initialValue={2} audioBackend="spotify_client" showToast={showToast} refreshStatus={refreshStatus} />,
      );
      mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
      fireEvent.change(screen.getByRole("slider"), { target: { value: "5" } });
      await act(async () => {
        vi.advanceTimersByTime(320);
      });
      expect(mockRpc.setSetting).toHaveBeenCalledWith("crossfade_seconds", 5);
      expect(showToast).toHaveBeenCalledWith("Failed to save Crossfade setting — please try again.");
      unmount();
    });

    it("renders PlaybackEngine, Resilience, and SleepTimer cards with interactions", async () => {
      const checkClient = vi.fn();
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const setLiveRes = vi.fn();

      const { rerender } = render(
        renderPlaybackEngineCard({
          t: fakeT,
          audioBackend: "spotify_client",
          audioQuality: "lossless",
          officialClientStatus: { running: true, logged_in: true },
          checkOfficialClient: checkClient,
          showToast,
          refreshStatus,
        }),
      );
      expect(screen.getByText("Connected & Logged In via Spotify Connect")).toBeTruthy();
      fireEvent.click(screen.getByText("Check Status"));
      expect(checkClient).toHaveBeenCalled();
      fireEvent.click(screen.getByText("320k"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("audio_quality", "320"));

      const resilience: ResilienceStatusInfo = {
        onevent_healthy: true,
        polling_mode: "onevent",
        held_reason: "remote_active",
        held_bookmark: { track_uri: "spotify:track:1", track_name: "Song A", artist: "Artist B" },
      } as ResilienceStatusInfo;

      rerender(
        renderResilienceSettingsCard({
          t: fakeT,
          status: sampleStatus({ resilience_bookmark_never_expires: false }),
          localSettings: {},
          resilienceStatus: resilience,
          setLiveResilienceStatus: setLiveRes,
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      expect(screen.getByText("--onevent Live (20s poll)")).toBeTruthy();
      expect(screen.getByText(/Song A — Artist B/)).toBeTruthy();
      fireEvent.click(screen.getByText("Resume Bookmark"));
      await waitFor(() => expect(mockRpc.restoreBookmark).toHaveBeenCalled());
      fireEvent.click(screen.getByText("Dismiss"));
      await waitFor(() => expect(mockRpc.dismissBookmark).toHaveBeenCalled());

      expect(formatSleepRemaining({ active: true, fading: true, remaining_seconds: 30, shutdown_on_finish: false })).toBe("Fading out...");
      expect(formatSleepRemaining({ active: true, fading: false, remaining_seconds: 61, shutdown_on_finish: false })).toBe("Remaining: 2 min");

      rerender(
        renderSleepTimerSettingsCard({
          status: sampleStatus({}, { sleep_timer: { active: true, remaining_seconds: 600, shutdown_on_finish: false, end_of_track: false } }),
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        }),
      );
      fireEvent.click(screen.getByText("End of Track"));
      await waitFor(() => expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(null, false, true));
      fireEvent.click(screen.getByText("Power off Steam Deck when timer finishes"));
      await waitFor(() => expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(10, true, false));
    });

    it("renders offline downloads, sync queue, applyOfflineStoragePath, and OfflineTravelSection", async () => {
      const showToast = vi.fn();
      const loadDownloads = vi.fn().mockResolvedValue(undefined);
      const refreshStatus = vi.fn();
      const setApplying = vi.fn();

      await applyOfflineStoragePath({
        pathInput: "   ",
        setIsApplyingPath: setApplying,
        showToast,
        loadDownloads,
        refreshStatus,
      });
      expect(showToast).toHaveBeenCalledWith("Please enter a valid storage path");

      mockRpc.setOfflineStoragePath.mockResolvedValueOnce({ ok: false, error: "denied" });
      await applyOfflineStoragePath({
        pathInput: "/bad",
        setIsApplyingPath: setApplying,
        showToast,
        loadDownloads,
        refreshStatus,
      });
      expect(showToast).toHaveBeenCalledWith("denied");

      const items: OfflineDownloadItem[] = [
        { uri: "spotify:pl:1", name: "Mix", type: "playlist", offline_state: "downloading", offline_progress: 40, size_bytes: 1024 * 1024 } as OfflineDownloadItem,
      ];
      const { rerender } = render(renderOfflineDownloadsList({ items: [], onRemoveSingle: vi.fn() }));
      expect(screen.getByText("No offline downloads yet")).toBeTruthy();

      const onRemove = vi.fn();
      rerender(renderOfflineDownloadsList({ items, onRemoveSingle: onRemove }));
      fireEvent.click(screen.getByTestId("remove-offline-item-spotify:pl:1"));
      expect(onRemove).toHaveBeenCalledWith(items[0]);

      rerender(
        renderOfflineSyncQueueCard({
          t: fakeT,
          outboxState: {
            pendingCount: 1,
            failedCount: 1,
            pending: [],
            failed: [{ id: "f1", mutation_type: "like", target_uri: "u1", http_status: 500 }] as never,
          },
          isSyncingOutbox: false,
          onDismissFailed: vi.fn(),
          onClear: vi.fn(),
          onSyncNow: vi.fn(),
        }),
      );
      expect(screen.getByTestId("offline-sync-queue-failed").textContent).toContain("HTTP 500");

      mockRpc.getOfflineDownloadsList.mockResolvedValueOnce({
        ok: true,
        items,
        disk: { free_gb: 15.0, min_free_gb: 2.0 },
      });
      rerender(
        <OfflineTravelSection
          travelModeEnabled={false}
          travelModeAutoEnabled={false}
          offlineMinFreeGb={2}
          offlineStoragePath="/tmp/off"
          onUpdateSetting={vi.fn().mockResolvedValue(undefined)}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />,
      );
      await waitFor(() => expect(mockRpc.getOfflineDownloadsList).toHaveBeenCalled());
      fireEvent.click(screen.getByTestId("remove-all-offline-btn"));
      expect(screen.getByRole("heading", { name: /Remove All/i })).toBeTruthy();
    });
  });

  describe("settingsAudioCards", () => {
    it("exercises useSettingsEqState sync, band changes, preset selection, and preamp errors", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const { result } = renderHook(() =>
        useSettingsEqState(sampleStatus({ eq_preset: "custom", eq_custom_bands: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0] }), showToast, refreshStatus),
      );
      expect(result.current.localEqPreset).toBe("custom");

      mockRpc.setEqBands.mockResolvedValueOnce({ ok: false });
      await act(async () => {
        result.current.handleBandChange(0, 6);
        await new Promise((r) => setTimeout(r, 150));
      });
      expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Equalizer engine unavailable"));

      mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
      await act(() => result.current.handleSelectPreset({ id: "bass", label: "Bass" }));
      expect(showToast).toHaveBeenCalledWith(expect.stringContaining("Equalizer engine unavailable"));

      mockRpc.setEqPreamp.mockResolvedValueOnce({ ok: false });
      await act(() => result.current.handlePreampModeChange("manual"));
      expect(showToast).toHaveBeenCalledWith("Equalizer engine unavailable — preamp not saved");

      mockRpc.setEqPreamp.mockResolvedValueOnce({ ok: true });
      await act(async () => {
        result.current.handlePreampDbChange(-3);
        await new Promise((r) => setTimeout(r, 150));
      });
      expect(result.current.preampDb).toBe(-3);
      expect(refreshStatus).toHaveBeenCalled();
    });

    it("renders AudiophileFeatures, Equalizer with clip warning, AudioSinks, BluetoothProfiles, and SmartDucking", async () => {
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const loadAudioSinks = vi.fn().mockResolvedValue(undefined);
      const onSaveBt = vi.fn();
      const onDeleteBt = vi.fn();
      const onCalibrateBt = vi.fn();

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
      fireEvent.click(screen.getByText("+3 dB"));
      await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("normalisation_pregain", 3));

      const override: ActiveGameOverrideInfo = { app_id: 123, app_name: "Game X", eq_preset: "bass" };
      rerender(
        renderEqualizerSettingsCard({
          localEqPreset: "bass",
          localBands: [6, 0, 0, 0, 0, 0, 0, 0, 0, 0],
          liveGameOverride: override,
          onSelectPreset: vi.fn(),
          onBandChange: vi.fn(),
          hasAcp5x: false,
          preampMode: "manual",
          preampDb: 3,
          onPreampModeChange: vi.fn(),
          onPreampDbChange: vi.fn(),
        }),
      );
      expect(screen.getByTestId("active-game-eq-override-badge")).toBeTruthy();
      expect(screen.getByTestId("eq-clip-warning")).toBeTruthy();

      const btSink: AudioSinkInfo = { name: "bluez_output.1", description: "BT Buds", is_active: true } as AudioSinkInfo;
      mockRpc.setAudioSink.mockResolvedValueOnce({ ok: false, error: "sink err" });
      rerender(renderAudioSinksCard({ audioSinks: [btSink], loadAudioSinks, refreshStatus, showToast }));
      fireEvent.click(screen.getByText("BT Buds"));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("sink err"));

      const profiles: BluetoothAudioProfile[] = [
        { prefix: "bt-1", display_name: "My Buds", target_volume: 70, eq_preamp_db: -2, latency_offset_ms: 40 },
      ];
      rerender(
        renderBluetoothProfilesCard({
          profiles,
          audioSinks: [],
          onSaveCurrent: onSaveBt,
          onDelete: onDeleteBt,
          onCalibrateProfile: onCalibrateBt,
          showToast,
        }),
      );
      fireEvent.click(screen.getByTestId("bt-profile-save-current"));
      expect(showToast).toHaveBeenCalledWith("No active Bluetooth audio sink detected");
      fireEvent.click(screen.getByTestId("bt-profile-calibrate-bt-1"));
      expect(onCalibrateBt).toHaveBeenCalledWith(profiles[0]);
      fireEvent.click(screen.getByTestId("bt-profile-delete-bt-1"));
      expect(onDeleteBt).toHaveBeenCalledWith("bt-1");

      rerender(
        renderBluetoothProfilesCard({
          profiles: [],
          audioSinks: [btSink],
          onSaveCurrent: onSaveBt,
          onDelete: onDeleteBt,
          onCalibrateProfile: onCalibrateBt,
          showToast,
        }),
      );
      fireEvent.click(screen.getByTestId("bt-profile-save-current"));
      expect(onSaveBt).toHaveBeenCalledWith("bluez_output.1", "BT Buds");

      rerender(
        renderSmartDuckingCard({
          status: sampleStatus({ auto_mute_on_overlay: true, cutscene_auto_pause_enabled: true, cutscene_action: "duck" }),
          localSettings: {},
          updateSetting,
          showToast,
        }),
      );
      expect(screen.getByTestId("smart-ducking-card")).toBeTruthy();
      fireEvent.click(screen.getByText("Pause / Resume"));
      expect(updateSetting).toHaveBeenCalledWith("auto_mute_action", "pause");
      fireEvent.click(screen.getByText("Pause"));
      expect(updateSetting).toHaveBeenCalledWith("cutscene_action", "pause");
    });
  });
});
