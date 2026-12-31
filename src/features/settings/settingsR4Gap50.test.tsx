import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

const mockEvents = new Map<string, (...args: unknown[]) => void>();

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: (event: string, cb: (...args: unknown[]) => void) => {
    mockEvents.set(event, cb);
    return { event, cb };
  },
  removeEventListener: (event: string) => {
    mockEvents.delete(event);
  },
}));

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn(),
  getAudioSinks: vi.fn(),
  setAudioSink: vi.fn(),
  getBtAudioProfiles: vi.fn(),
  saveCurrentBtDeviceProfile: vi.fn(),
  deleteBtAudioProfile: vi.fn(),
  getSpotifyClientAuthStatus: vi.fn(),
  getDeprecationWarnings: vi.fn(),
  getOfflineDownloadsList: vi.fn(),
  getCacheUsage: vi.fn(),
  clearAllCache: vi.fn(),
  getOfflineOutboxState: vi.fn(),
  replayOfflineMutations: vi.fn(),
  clearOfflineOutbox: vi.fn(),
  dismissFailedOutboxItems: vi.fn(),
  setOfflineStoragePath: vi.fn(),
  setTravelMode: vi.fn(),
  toggleOfflineDownload: vi.fn(),
  removeAllOfflineDownloads: vi.fn(),
  restoreBookmark: vi.fn(),
  dismissBookmark: vi.fn(),
  setSleepTimer: vi.fn(),
  clearLyricsCache: vi.fn(),
  resetListeningStats: vi.fn(),
  setEqBands: vi.fn(),
  setEqPreamp: vi.fn(),
  setFeatureEnabled: vi.fn(),
  getFeatureStatuses: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: (...args: unknown[]) => mockRpc.setSetting(...args),
    getAudioSinks: (...args: unknown[]) => mockRpc.getAudioSinks(...args),
    setAudioSink: (...args: unknown[]) => mockRpc.setAudioSink(...args),
    getBtAudioProfiles: (...args: unknown[]) => mockRpc.getBtAudioProfiles(...args),
    saveCurrentBtDeviceProfile: (...args: unknown[]) => mockRpc.saveCurrentBtDeviceProfile(...args),
    deleteBtAudioProfile: (...args: unknown[]) => mockRpc.deleteBtAudioProfile(...args),
    getSpotifyClientAuthStatus: (...args: unknown[]) => mockRpc.getSpotifyClientAuthStatus(...args),
    getDeprecationWarnings: (...args: unknown[]) => mockRpc.getDeprecationWarnings(...args),
    getOfflineDownloadsList: (...args: unknown[]) => mockRpc.getOfflineDownloadsList(...args),
    getCacheUsage: (...args: unknown[]) => mockRpc.getCacheUsage(...args),
    clearAllCache: (...args: unknown[]) => mockRpc.clearAllCache(...args),
    getOfflineOutboxState: (...args: unknown[]) => mockRpc.getOfflineOutboxState(...args),
    replayOfflineMutations: (...args: unknown[]) => mockRpc.replayOfflineMutations(...args),
    clearOfflineOutbox: (...args: unknown[]) => mockRpc.clearOfflineOutbox(...args),
    dismissFailedOutboxItems: (...args: unknown[]) => mockRpc.dismissFailedOutboxItems(...args),
    setOfflineStoragePath: (...args: unknown[]) => mockRpc.setOfflineStoragePath(...args),
    setTravelMode: (...args: unknown[]) => mockRpc.setTravelMode(...args),
    toggleOfflineDownload: (...args: unknown[]) => mockRpc.toggleOfflineDownload(...args),
    removeAllOfflineDownloads: (...args: unknown[]) => mockRpc.removeAllOfflineDownloads(...args),
    restoreBookmark: (...args: unknown[]) => mockRpc.restoreBookmark(...args),
    dismissBookmark: (...args: unknown[]) => mockRpc.dismissBookmark(...args),
    setSleepTimer: (...args: unknown[]) => mockRpc.setSleepTimer(...args),
    clearLyricsCache: (...args: unknown[]) => mockRpc.clearLyricsCache(...args),
    resetListeningStats: (...args: unknown[]) => mockRpc.resetListeningStats(...args),
    setEqBands: (...args: unknown[]) => mockRpc.setEqBands(...args),
    setEqPreamp: (...args: unknown[]) => mockRpc.setEqPreamp(...args),
    setFeatureEnabled: (...args: unknown[]) => mockRpc.setFeatureEnabled(...args),
    getFeatureStatuses: (...args: unknown[]) => mockRpc.getFeatureStatuses(...args),
  },
}));

import {
  TvSettingsCard,
  EcoModeCard,
  getMprisBadgeInfo,
  renderMprisSettingsCard,
  getDockBadgeInfo,
  renderDockAudioCard,
  renderOverlayHudSettingsCard,
  renderNotificationsChordsCard,
  renderStatsSettingsCard,
  renderControllerNavCard,
  renderModulesAdvancedCard,
  renderSteamMenuPositionCard,
  useChordBindingsSave,
  renderAccentThemeCard,
  getEcoBadgeInfo,
} from "./settingsIntegrationCards";
import {
  CrossfadeSettingRow,
  renderPlaybackEngineCard,
  renderResilienceSettingsCard,
  formatSleepRemaining,
  renderSleepTimerSettingsCard,
  __resetPendingSleepShutdownPref,
  renderOfflineSyncQueueCard,
  applyOfflineStoragePath,
  OfflineTravelSection,
} from "./settingsPlaybackCards";
import {
  formatBytesMb,
  getTextFieldValue,
  useOfflineOutboxActions,
  readBoolSetting,
  readNumSetting,
  readStrSetting,
  renderDevDeprecationBanner,
  renderUiLanguageCard,
  useSettingsTabController,
  resolveOfflineProps,
  BulkDeleteConfirmModal,
} from "./settingsSystemCards";
import {
  useSettingsEqState,
  renderAudiophileFeaturesCard,
  renderEqualizerSettingsCard,
  renderAudioSinksCard,
  renderBluetoothProfilesCard,
  renderSmartDuckingCard,
} from "./settingsAudioCards";
import type { AudioSinkInfo, BluetoothAudioProfile, StatusResponse } from "../../contracts/types";
import { DEFAULT_CHORD_BINDINGS } from "../../core/chords";

const tStub = (k: string) => k;

describe("settingsIntegrationCards R4 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.clearLyricsCache.mockResolvedValue({ ok: true });
    mockRpc.resetListeningStats.mockResolvedValue({ ok: true });
  });

  it("renders TvSettingsCard, EcoModeCard, AccentThemeCard, ModulesAdvancedCard, and badges", () => {
    const onUpdate = vi.fn();
    render(
      <div>
        <TvSettingsCard
          autoActivateMode="on_open"
          visualizerEnabled
          visualizerStyle="left_bars"
          burnInGuardEnabled={false}
          tvConnected
          hardwareLabel="Living Room TV"
          onUpdateSetting={onUpdate}
        />
        <EcoModeCard
          ecoStatus={{ enabled: true, has_battery: true, on_battery: true, is_docked: false, is_game_running: false, animations_suspended: false, engine_sleeping: false, status: "on_battery_active" } as unknown as NonNullable<Parameters<typeof EcoModeCard>[0]["ecoStatus"]>}
          ecoEnabled
          timeoutMinutes={15}
          sleepSpotifyClient={false}
          onUpdateSetting={onUpdate}
        />
        {renderAccentThemeCard("dynamic_album", onUpdate)}
        {renderModulesAdvancedCard({ featureStatuses: [], onToggleFeature: onUpdate })}
        {renderModulesAdvancedCard({
          featureStatuses: [
            { feature_id: "soundtrack", label: "Soundtracks", enabled: true, running: false, quarantined: true, last_error: "err" },
          ],
          onToggleFeature: onUpdate,
        })}
      </div>,
    );
    expect(screen.getByText("Living Room TV")).toBeTruthy();
    fireEvent.click(screen.getByTestId("tv-auto-hotplug-btn"));
    expect(onUpdate).toHaveBeenCalledWith("tv_auto_activate_mode", "live_hotplug");
    fireEvent.click(screen.getByTestId("tv-style-bottom-strip-btn"));
    expect(onUpdate).toHaveBeenCalledWith("tv_visualizer_style", "bottom_strip");
    expect(screen.getByTestId("modules-empty-state")).toBeTruthy();
    expect(screen.getByTestId("module-quarantine-soundtrack")).toBeTruthy();

    expect(getEcoBadgeInfo({ enabled: true, engine_sleeping: true } as unknown as Parameters<typeof getEcoBadgeInfo>[0]).label).toBe("Engine Sleeping");
    expect(getEcoBadgeInfo(null).label).toContain("Bypassed");
    expect(getMprisBadgeInfo(false, null).label).toBe("Disabled");
    expect(getMprisBadgeInfo(true, { enabled: true, proxy_managed: true, proxy_available: true, status: "active", bus_name: "org.mpris", bus_registered: true, proxy_running: true }).label).toContain("Bluetooth Ready");
    expect(getMprisBadgeInfo(true, null).label).toContain("D-Bus Active");
    expect(getDockBadgeInfo(false, undefined).label).toBe("Disabled");
    expect(getDockBadgeInfo(true, { status: "docked", active_sink: "dac", active_sink_label: "USB DAC", pre_dock_sink: null, manual_override: false }).label).toContain("USB DAC");
    expect(getDockBadgeInfo(true, { status: "bluetooth_held", active_sink: null, active_sink_label: "", pre_dock_sink: null, manual_override: false }).label).toBe("Bluetooth Held");
    expect(getDockBadgeInfo(true, { status: "manual_override", active_sink: null, active_sink_label: "", pre_dock_sink: null, manual_override: true }).label).toBe("Manual Override");
    expect(getDockBadgeInfo(true, { status: "monitoring", active_sink: null, active_sink_label: "", pre_dock_sink: null, manual_override: false }).label).toBe("Monitoring");
  });

  it("renders MPRIS, Dock, Overlay HUD, Notifications, Stats, Controller Nav, SteamMenuPos cards", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const setShowReset = vi.fn();
    const setResetting = vi.fn();
    const setMenuPos = vi.fn();
    const status = {
      ok: true,
      settings: {
        overlay_enabled: true,
        overlay_autohide: true,
        overlay_show_progress: true,
        toast_enabled: true,
        gamepad_chords_enabled: true,
      },
      dock_status: { status: "docked", active_sink_label: "Dock" },
    } as unknown as StatusResponse;

    render(
      <div>
        {renderMprisSettingsCard({ t: tStub, status, localSettings: { mpris_enabled: true }, mprisStatus: { enabled: true, proxy_managed: true, proxy_available: true, status: "active", bus_name: "org.mpris", bus_registered: true, proxy_running: true }, updateSetting, showToast })}
        {renderDockAudioCard({ t: tStub, status, localSettings: { dock_auto_switch_enabled: true }, audioSinks: [{ name: "alsa_output.pci-hdmi", description: "HDMI Out", is_default: false }], updateSetting, showToast })}
        {renderOverlayHudSettingsCard({ status, localSettings: {}, updateSetting, showToast, refreshStatus })}
        {renderNotificationsChordsCard({ t: tStub, status, localSettings: {}, chordsActive: true, currentChordBindings: DEFAULT_CHORD_BINDINGS, handleSaveChordBindings: vi.fn().mockResolvedValue(true), updateSetting, showToast, refreshStatus })}
        {renderStatsSettingsCard({ status, localSettings: {}, showResetStatsModal: true, setShowResetStatsModal: setShowReset, resettingStats: false, setResettingStats: setResetting, updateSetting, showToast })}
        {renderControllerNavCard({ status, localSettings: {}, updateSetting, showToast })}
        {renderSteamMenuPositionCard({ steamMenuPos: 5, setSteamMenuPos: setMenuPos, showToast })}
      </div>,
    );

    fireEvent.click(screen.getByText("Clear Lyrics Cache"));
    await waitFor(() => expect(mockRpc.clearLyricsCache).toHaveBeenCalled());
    fireEvent.click(screen.getAllByText("top left")[0]);
    await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("overlay_position", "top-left"));
    fireEvent.click(screen.getByText("Romanized Only"));
    expect(updateSetting).toHaveBeenCalledWith("romanize_display_style", "romanized_only");
    fireEvent.click(screen.getByText("3"));
    expect(setMenuPos).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByTestId("open-reset-stats-btn"));
    expect(setShowReset).toHaveBeenCalledWith(true);

    // useChordBindingsSave rollback
    const setLocalSettings = vi.fn();
    mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
    const { result } = renderHook(() =>
      useChordBindingsSave({ localSettings: {}, status: null, setLocalSettings, refreshStatus, showToast }),
    );
    let ok = true;
    await act(async () => { ok = await result.current.handleSaveChordBindings(DEFAULT_CHORD_BINDINGS); });
    expect(ok).toBe(false);
    expect(showToast).toHaveBeenCalled();
  });
});

describe("settingsPlaybackCards R4 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetPendingSleepShutdownPref();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setSleepTimer.mockResolvedValue({ ok: true });
    mockRpc.restoreBookmark.mockResolvedValue({ ok: true });
    mockRpc.dismissBookmark.mockResolvedValue({ ok: true });
    mockRpc.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [], disk: { free_gb: 12.5 } });
    mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 100, quota_mb: 500 });
    mockRpc.getOfflineOutboxState.mockResolvedValue({ pending_count: 1, failed_count: 1, pending: [], failed: [{ id: 1, mutation_type: "like", target_uri: "u1", http_status: 500 }] });
  });

  it("renders CrossfadeSettingRow and PlaybackEngineCard", () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    render(
      <div>
        <CrossfadeSettingRow initialValue={2} audioBackend="spotify_client" showToast={showToast} refreshStatus={refreshStatus} />
        {renderPlaybackEngineCard({ t: tStub, audioBackend: "spotify_client", audioQuality: "320", officialClientStatus: { running: true, logged_in: true }, checkOfficialClient: vi.fn(), showToast, refreshStatus })}
      </div>,
    );
    expect(screen.getByText("Official Client Link")).toBeTruthy();
  });

  it("renders ResilienceCard and SleepTimerCard", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    render(
      <div>
        {renderResilienceSettingsCard({
          t: tStub,
          status: null,
          localSettings: {},
          resilienceStatus: {
            onevent_healthy: true,
            polling_mode: "onevent",
            poll_interval_s: 5,
            last_event_at: 1000,
            recovering: false,
            held_reason: "remote_active",
            held_bookmark: { track_uri: "spotify:track:1", track_name: "Song", artist: "Art", position_ms: 0, was_playing: true, saved_at: 1000 },
          },
          setLiveResilienceStatus: vi.fn(),
          updateSetting,
          showToast,
          refreshStatus,
        })}
        {renderSleepTimerSettingsCard({
          status: { ok: true, sleep_timer: { active: true, remaining_seconds: 600, shutdown_on_finish: false, end_of_track: false } } as unknown as StatusResponse,
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        })}
      </div>,
    );

    expect(formatSleepRemaining({ active: true, fading: true, remaining_seconds: 10, shutdown_on_finish: false })).toBe("Fading out...");
    expect(formatSleepRemaining({ active: true, fading: false, remaining_seconds: 120, shutdown_on_finish: false })).toBe("Remaining: 2 min");

    await act(async () => {
      fireEvent.click(screen.getByText("Resume Bookmark"));
      fireEvent.click(screen.getByText("Dismiss"));
      fireEvent.click(screen.getByText("15m"));
      fireEvent.click(screen.getByText("End of Track"));
      fireEvent.click(screen.getByText("Power off Steam Deck when timer finishes"));
      await Promise.resolve();
    });
    expect(mockRpc.restoreBookmark).toHaveBeenCalled();
    expect(mockRpc.dismissBookmark).toHaveBeenCalled();
    expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(15, false, false);
    expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(null, false, true);
    expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(10, true, false);
  });

  it("covers applyOfflineStoragePath, OfflineSyncQueueCard, and OfflineTravelSection", async () => {
    const showToast = vi.fn();
    const setApplying = vi.fn();
    const loadDownloads = vi.fn().mockResolvedValue(undefined);
    const refreshStatus = vi.fn();

    await applyOfflineStoragePath({ pathInput: "   ", setIsApplyingPath: setApplying, showToast, loadDownloads, refreshStatus });
    expect(showToast).toHaveBeenCalledWith("Please enter a valid storage path");

    mockRpc.setOfflineStoragePath.mockResolvedValueOnce({ ok: true, path: "/new/path" });
    await applyOfflineStoragePath({ pathInput: "/new/path", setIsApplyingPath: setApplying, showToast, loadDownloads, refreshStatus });
    expect(loadDownloads).toHaveBeenCalled();

    mockRpc.setOfflineStoragePath.mockResolvedValueOnce({ ok: false, error: "bad path" });
    await applyOfflineStoragePath({ pathInput: "/bad", setIsApplyingPath: setApplying, showToast, loadDownloads, refreshStatus });
    expect(showToast).toHaveBeenCalledWith("bad path");

    render(
      <div>
        {renderOfflineSyncQueueCard({
          t: tStub,
          outboxState: { pendingCount: 1, failedCount: 1, pending: [], failed: [{ id: 1, mutation_type: "like", target_uri: "u1", http_status: 500 }] },
          isSyncingOutbox: false,
          onDismissFailed: vi.fn(),
          onClear: vi.fn(),
          onSyncNow: vi.fn(),
        })}
        <OfflineTravelSection
          travelModeEnabled={false}
          travelModeAutoEnabled
          offlineMinFreeGb={3}
          offlineStoragePath="/tmp/sp"
          onUpdateSetting={vi.fn().mockResolvedValue(undefined)}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />
      </div>,
    );
    await waitFor(() => expect(mockRpc.getOfflineDownloadsList).toHaveBeenCalled());
    expect(screen.getAllByTestId("offline-sync-queue-failed").length).toBeGreaterThan(0);
  });
});

describe("settingsSystemCards & settingsAudioCards R4 gap closure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.clear();
    mockRpc.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [], disk: { free_gb: 12.5 } });
    mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 100, quota_mb: 500 });
    mockRpc.getOfflineOutboxState.mockResolvedValue({ pending_count: 0, failed_count: 0, pending: [], failed: [] });
    mockRpc.getAudioSinks.mockResolvedValue({ ok: true, sinks: [] });
    mockRpc.getBtAudioProfiles.mockResolvedValue({ ok: true, profiles: [] });
    mockRpc.getSpotifyClientAuthStatus.mockResolvedValue({ ok: true, running: false, logged_in: false });
    mockRpc.getDeprecationWarnings.mockResolvedValue({ ok: true, warnings: [] });
    mockRpc.getFeatureStatuses.mockResolvedValue({ ok: true, features: [] });
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setEqBands.mockResolvedValue({ ok: true });
    mockRpc.setEqPreamp.mockResolvedValue({ ok: true });
  });

  it("covers system helpers, BulkDeleteConfirmModal, outbox actions, and controller", async () => {
    expect(formatBytesMb(0)).toBe("");
    expect(formatBytesMb(50 * 1024 * 1024)).toBe("50 MB");
    expect(formatBytesMb(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
    expect(getTextFieldValue("hello")).toBe("hello");
    expect(getTextFieldValue({ target: { value: "ev" } })).toBe("ev");
    expect(getTextFieldValue(null)).toBe("");
    expect(readBoolSetting({}, { a: true }, "a", false)).toBe(true);
    expect(readNumSetting({}, { n: "7" }, "n", 1)).toBe(7);
    expect(readStrSetting({}, { s: "hi" }, "s", "def")).toBe("hi");
    const offline = resolveOfflineProps({ status: null, refreshStatus: vi.fn(), showToast: vi.fn() }, {}, undefined);
    expect(offline.cacheQuotaMb).toBeGreaterThan(0);

    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <div>
        <BulkDeleteConfirmModal count={3} isBusy={false} onCancel={onCancel} onConfirm={onConfirm} />
        {renderDevDeprecationBanner({ warnings: [{ category: "s", key: "old_k", replacement: "new_k" }] })}
        {renderUiLanguageCard({ t: tStub, currentUiLang: "auto", updateSetting: vi.fn().mockResolvedValue(undefined) })}
      </div>,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("confirm-bulk-delete-btn"));
    expect(onConfirm).toHaveBeenCalled();
    expect(screen.getByTestId("dev-deprecation-banner")).toBeTruthy();

    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    mockRpc.clearAllCache.mockResolvedValueOnce({ ok: true, cleared_entries: 4 });
    mockRpc.replayOfflineMutations.mockResolvedValueOnce({ ok: true, replayed: 2 });
    const setCacheUsage = vi.fn();
    const setOutboxState = vi.fn();
    const { result: outbox } = renderHook(() =>
      useOfflineOutboxActions({ cacheQuotaMb: 500, setCacheUsage, setOutboxState, showToast, refreshStatus }),
    );
    await act(async () => {
      await outbox.current.handleClearAllCache();
      await outbox.current.handleSyncNowOutbox();
    });
    expect(mockRpc.clearAllCache).toHaveBeenCalled();
    expect(mockRpc.replayOfflineMutations).toHaveBeenCalled();

    const devStatus = { ok: true, settings: { dev_mode: true } } as unknown as StatusResponse;
    const { result: ctrl } = renderHook(() =>
      useSettingsTabController({ status: devStatus, refreshStatus, showToast }),
    );
    act(() => {
      mockEvents.get("settings_changed")?.({ eq_preset: "bass" });
      mockEvents.get("dock_audio_switched")?.({});
      mockEvents.get("resilience_status")?.({ onevent_healthy: true });
      mockEvents.get("mpris_status")?.({ bus_registered: true });
      mockEvents.get("game_audio_override_changed")?.({ active: true, app_id: 1, app_name: "G", eq_preset: "bass" });
      mockEvents.get("eco_status_changed")?.({ enabled: true });
    });
    mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
    await act(async () => { await ctrl.current.updateSetting("foo", "bar"); });
    mockRpc.saveCurrentBtDeviceProfile.mockResolvedValueOnce({ ok: true });
    mockRpc.deleteBtAudioProfile.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await ctrl.current.handleSaveCurrentBtProfile("bt-1", "Headphones");
      await ctrl.current.handleDeleteBtProfile("bt-1");
    });
    expect(showToast).toHaveBeenCalledWith("Saved Bluetooth profile: Headphones");
  });

  it("covers useSettingsEqState and all audio cards", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const { result: eq } = renderHook(() => useSettingsEqState(null, showToast, refreshStatus));
    await act(async () => {
      eq.current.handleBandChange(0, 3);
      await eq.current.handleSelectPreset({ id: "bass", label: "Bass Boost" });
      await eq.current.handlePreampModeChange("manual");
      eq.current.handlePreampDbChange(2);
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(mockRpc.setEqBands).toHaveBeenCalled();
    expect(mockRpc.setEqPreamp).toHaveBeenCalledWith("manual", 2);

    const sinks: AudioSinkInfo[] = [{ name: "bluez_sink.1", description: "BT Headset", is_active: true, is_default: true }];
    const profiles: BluetoothAudioProfile[] = [{ prefix: "bt-1", display_name: "BT Headset", target_volume: 70, eq_preamp_db: -2, latency_offset_ms: 40 }];
    const onSave = vi.fn();
    const onDelete = vi.fn();
    const onCalibrate = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);

    render(
      <div>
        {renderAudiophileFeaturesCard({ t: tStub, status: null, localSettings: { normalisation: true }, audioBackend: "librespot", updateSetting, showToast, refreshStatus })}
        {renderEqualizerSettingsCard({
          localEqPreset: "custom",
          localBands: [4, 2, 0, 0, 0, 0, 0, 0, 0, 0],
          liveGameOverride: { app_id: 99, app_name: "Cyber", eq_preset: "bass" },
          onSelectPreset: vi.fn(),
          onBandChange: vi.fn(),
          hasAcp5x: false,
          preampMode: "manual",
          preampDb: 2,
          onPreampModeChange: vi.fn(),
          onPreampDbChange: vi.fn(),
        })}
        {renderAudioSinksCard({ audioSinks: sinks, loadAudioSinks: vi.fn().mockResolvedValue(undefined), refreshStatus, showToast })}
        {renderBluetoothProfilesCard({ profiles, audioSinks: sinks, onSaveCurrent: onSave, onDelete, onCalibrateProfile: onCalibrate, showToast })}
        {renderSmartDuckingCard({ status: null, localSettings: { auto_mute_on_overlay: true, cutscene_auto_pause_enabled: true, cutscene_action: "duck" }, updateSetting, showToast })}
      </div>,
    );

    expect(screen.getByTestId("active-game-eq-override-badge")).toBeTruthy();
    expect(screen.getByTestId("eq-clip-warning")).toBeTruthy();
    fireEvent.click(screen.getByTestId("bt-profile-save-current"));
    expect(onSave).toHaveBeenCalledWith("bluez_sink.1", "BT Headset");
    fireEvent.click(screen.getByTestId("bt-profile-calibrate-bt-1"));
    expect(onCalibrate).toHaveBeenCalledWith(profiles[0]);
    fireEvent.click(screen.getByTestId("bt-profile-delete-bt-1"));
    expect(onDelete).toHaveBeenCalledWith("bt-1");
    fireEvent.click(screen.getByText("+3 dB"));
    await waitFor(() => expect(mockRpc.setSetting).toHaveBeenCalledWith("normalisation_pregain", 3));
  });
});
