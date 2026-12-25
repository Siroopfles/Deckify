import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

const eventHandlers = new Map<string, (...args: unknown[]) => void>();

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: (event: string, cb: (...args: unknown[]) => void) => {
    eventHandlers.set(event, cb);
    return { event, cb };
  },
  removeEventListener: (event: string) => {
    eventHandlers.delete(event);
  },
}));

const mockRpc = {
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
  sendWolPacket: vi.fn(),
  getHaStatus: vi.fn(),
  saveHaSecrets: vi.fn(),
  clearHaSecrets: vi.fn(),
  testHaEmit: vi.fn(),
  getStorageUsage: vi.fn(),
  getDeckyHealth: vi.fn(),
  listProfileBackups: vi.fn(),
  getSafeModeStatus: vi.fn(),
  getPrivacyStatus: vi.fn(),
};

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
    sendWolPacket: (...args: unknown[]) => mockRpc.sendWolPacket(...args),
    getHaStatus: (...args: unknown[]) => mockRpc.getHaStatus(...args),
    saveHaSecrets: (...args: unknown[]) => mockRpc.saveHaSecrets(...args),
    clearHaSecrets: (...args: unknown[]) => mockRpc.clearHaSecrets(...args),
    testHaEmit: (...args: unknown[]) => mockRpc.testHaEmit(...args),
    getStorageUsage: (...args: unknown[]) => mockRpc.getStorageUsage(...args),
    getDeckyHealth: (...args: unknown[]) => mockRpc.getDeckyHealth(...args),
    listProfileBackups: (...args: unknown[]) => mockRpc.listProfileBackups(...args),
    getSafeModeStatus: (...args: unknown[]) => mockRpc.getSafeModeStatus(...args),
    getPrivacyStatus: (...args: unknown[]) => mockRpc.getPrivacyStatus(...args),
  },
}));

import {
  BulkDeleteConfirmModal,
  formatBytesMb,
  getTextFieldValue,
  readBoolSetting,
  readNumSetting,
  readStrSetting,
  firstDefined,
  fetchOfflineDownloadsList,
  fetchCacheAndOutbox,
  useOfflineOutboxActions,
  useSettingsTabController,
  renderDevDeprecationBanner,
  renderUiLanguageCard,
} from "./settingsSystemCards";
import {
  CrossfadeSettingRow,
  OfflineTravelSection,
  applyOfflineStoragePath,
  formatSleepRemaining,
  renderOfflineSyncQueueCard,
  renderPlaybackEngineCard,
  renderResilienceSettingsCard,
  renderSleepTimerSettingsCard,
  __resetPendingSleepShutdownPref,
} from "./settingsPlaybackCards";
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
  renderAudioSinksCard,
  renderAudiophileFeaturesCard,
  renderBluetoothProfilesCard,
  renderEqualizerSettingsCard,
  renderSmartDuckingCard,
  useSettingsEqState,
} from "./settingsAudioCards";
import { HaEmitterSettingsCard, WolSettingsCard, buildSystemStorageEntries } from "./SystemStorageCategory";
import {
  LatencyCalibrationModal,
  clampLatencyOffsetMs,
  computeAverageOffsetMs,
  computeTapDeltaMs,
} from "./LatencyCalibrationModal";
import { setUiLanguage, useTranslation } from "../../i18n";
import type { AudioSinkInfo, BluetoothAudioProfile, StatusResponse } from "../../contracts/types";

function makeStatus(overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    authenticated: true,
    librespot_running: true,
    audio_backend: "librespot",
    play_state: "playing",
    track: null,
    position_ms: 0,
    is_playing: false,
    volume: 50,
    settings: {
      eq_preset: "flat",
      eq_custom_bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      overlay_enabled: true,
      overlay_autohide: true,
      overlay_autohide_duration_s: 6,
    } as StatusResponse["settings"],
    ...overrides,
  };
}

describe("settingsSystemCards R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    eventHandlers.clear();
    mockRpc.getAudioSinks.mockResolvedValue({ ok: true, sinks: [] });
    mockRpc.getBtAudioProfiles.mockResolvedValue({ ok: true, profiles: [] });
    mockRpc.getSpotifyClientAuthStatus.mockResolvedValue({ ok: true, running: false, logged_in: false });
    mockRpc.getDeprecationWarnings.mockResolvedValue({ ok: true, warnings: [] });
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.getFeatureStatuses.mockResolvedValue([]);
  });

  it("covers formatting, readers, event listeners, and offline outbox actions", async () => {
    expect(formatBytesMb(undefined)).toBe("");
    expect(formatBytesMb(50 * 1024 * 1024)).toBe("50 MB");
    expect(formatBytesMb(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
    expect(getTextFieldValue("raw")).toBe("raw");
    expect(getTextFieldValue({ target: { value: "ev" } })).toBe("ev");
    expect(getTextFieldValue(42)).toBe("");
    expect(readBoolSetting({}, { a: true }, "a", false)).toBe(true);
    expect(readNumSetting({}, { b: "bad" }, "b", 7)).toBe(7);
    expect(readStrSetting({}, { c: "hi" }, "c", "fallback")).toBe("hi");
    expect(firstDefined([undefined, "ok"], "no")).toBe("ok");

    const setDl = vi.fn();
    mockRpc.getOfflineDownloadsList.mockRejectedValueOnce(new Error("fail"));
    await fetchOfflineDownloadsList(setDl);

    const setUsage = vi.fn();
    const setOutbox = vi.fn();
    mockRpc.getCacheUsage.mockRejectedValueOnce(new Error("fail"));
    mockRpc.getOfflineOutboxState.mockRejectedValueOnce(new Error("fail"));
    await fetchCacheAndOutbox(500, setUsage, setOutbox);

    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    mockRpc.clearAllCache.mockResolvedValueOnce({ ok: false, error: "denied" });
    mockRpc.replayOfflineMutations.mockResolvedValueOnce({ ok: true, replayed: 2 });
    mockRpc.clearOfflineOutbox.mockRejectedValueOnce(new Error("err"));
    mockRpc.dismissFailedOutboxItems.mockResolvedValueOnce({ ok: true, dismissed: 1 });

    const { result } = renderHook(() =>
      useOfflineOutboxActions({
        cacheQuotaMb: 500,
        setCacheUsage: setUsage,
        setOutboxState: setOutbox,
        showToast,
        refreshStatus,
      }),
    );

    await act(async () => {
      await result.current.handleClearAllCache();
      await result.current.handleSyncNowOutbox();
      await result.current.handleClearOutbox();
      await result.current.handleDismissFailedOutbox();
    });
    expect(showToast).toHaveBeenCalledTimes(4);
  });

  it("renders BulkDeleteConfirmModal, deprecation banner, UI language card, and event listeners", async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<BulkDeleteConfirmModal count={3} isBusy={false} onCancel={onCancel} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByTestId("confirm-bulk-delete-btn"));
    expect(onConfirm).toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalled();

    const { unmount } = render(
      renderDevDeprecationBanner({ warnings: [{ category: "settings", key: "old_key", replacement: "new_key" }] }),
    );
    expect(screen.getByTestId("dev-deprecation-banner")).toBeTruthy();
    unmount();

    const refreshStatus = vi.fn();
    const showToast = vi.fn();
    const devStatus = makeStatus({ settings: { dev_mode: true } as unknown as StatusResponse["settings"] });
    const { result } = renderHook(() =>
      useSettingsTabController({
        status: devStatus,
        refreshStatus,
        showToast,
      }),
    );

    act(() => {
      eventHandlers.get("settings_changed")?.({ eq_preset: "rock" });
      eventHandlers.get("dock_audio_switched")?.();
      eventHandlers.get("resilience_status")?.({ onevent_healthy: true, polling_mode: "onevent" });
      eventHandlers.get("mpris_status")?.({ bus_registered: true, proxy_running: true });
      eventHandlers.get("game_audio_override_changed")?.({ active: true, app_id: 1, app_name: "Game", eq_preset: "rock" });
      eventHandlers.get("game_audio_override_changed")?.({ active: false });
      eventHandlers.get("eco_status_changed")?.({ enabled: true, engine_sleeping: true });
    });

    mockRpc.setFeatureEnabled.mockResolvedValueOnce({ ok: false, error: "quarantined" });
    await act(async () => {
      await result.current.handleToggleFeature("stats", true);
    });
    expect(showToast).toHaveBeenCalledWith("quarantined");

    mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.updateSetting("autoplay", false);
    });
    expect(showToast).toHaveBeenCalledWith("Failed to save setting — please try again.");
  });

  it("renders UI language dropdown card", () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useTranslation());
    render(renderUiLanguageCard({ t: result.current.t, currentUiLang: "auto", updateSetting }));
    fireEvent.change(screen.getByTestId("ui-language-dropdown").querySelector("select")!, { target: { value: "de" } });
    expect(updateSetting).toHaveBeenCalledWith("ui_language", "de");
    setUiLanguage("en");
  });
});

describe("settingsPlaybackCards R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    __resetPendingSleepShutdownPref();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.setSleepTimer.mockResolvedValue({ ok: true });
    mockRpc.restoreBookmark.mockResolvedValue({ ok: true });
    mockRpc.dismissBookmark.mockResolvedValue({ ok: true });
    mockRpc.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [], disk: { free_gb: 20 } });
    mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 12.5, quota_mb: 500 });
    mockRpc.getOfflineOutboxState.mockResolvedValue({ ok: true, pending_count: 1, failed_count: 1, pending: [], failed: [{ id: 1, mutation_type: "like", target_uri: "spotify:track:1", http_status: 500 }] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers CrossfadeSettingRow debounce save & failure rollback", async () => {
    vi.useFakeTimers();
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    mockRpc.setSetting.mockResolvedValueOnce({ ok: false });

    render(
      <CrossfadeSettingRow
        initialValue={0}
        audioBackend="spotify_client"
        showToast={showToast}
        refreshStatus={refreshStatus}
      />,
    );

    fireEvent.change(screen.getByRole("slider"), { target: { value: "6" } });
    await act(async () => {
      vi.advanceTimersByTime(350);
    });
    expect(showToast).toHaveBeenCalled();
  });

  it("covers playback engine, resilience, sleep timer, and offline sync cards", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useTranslation());
    const t = result.current.t;

    expect(formatSleepRemaining({ active: true, fading: true, remaining_seconds: 10, shutdown_on_finish: false })).toBe("Fading out...");
    expect(formatSleepRemaining({ active: true, fading: false, remaining_seconds: 120, shutdown_on_finish: false })).toBe("Remaining: 2 min");

    const { unmount } = render(
      <div>
        {renderPlaybackEngineCard({
          t,
          audioBackend: "spotify_client",
          audioQuality: "320",
          officialClientStatus: { running: true, logged_in: true },
          checkOfficialClient: vi.fn(),
          showToast,
          refreshStatus,
        })}
        {renderResilienceSettingsCard({
          t,
          status: makeStatus(),
          localSettings: {},
          resilienceStatus: {
            onevent_healthy: true,
            polling_mode: "onevent",
            poll_interval_s: 20,
            last_event_at: null,
            recovering: false,
            held_reason: "remote_active",
            held_bookmark: { track_uri: "spotify:track:1", track_name: "Track 1", artist: "Art 1", position_ms: 1000, saved_at: 100, was_playing: true },
          },
          setLiveResilienceStatus: vi.fn(),
          updateSetting,
          showToast,
          refreshStatus,
        })}
        {renderSleepTimerSettingsCard({
          status: makeStatus({ sleep_timer: { active: true, remaining_seconds: 300, shutdown_on_finish: false, end_of_track: false } }),
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        })}
        {renderOfflineSyncQueueCard({
          t,
          outboxState: {
            pendingCount: 1,
            failedCount: 1,
            pending: [],
            failed: [{ id: 1, mutation_type: "like", target_uri: "spotify:track:1", http_status: 429 }],
          },
          isSyncingOutbox: false,
          onDismissFailed: vi.fn(),
          onClear: vi.fn(),
          onSyncNow: vi.fn(),
        })}
      </div>,
    );

    fireEvent.click(screen.getByText("FLAC Lossless"));
    fireEvent.click(screen.getByText("Resume Bookmark"));
    fireEvent.click(screen.getByText("Dismiss"));
    fireEvent.click(screen.getByText("15m"));
    fireEvent.click(screen.getByText("End of Track"));
    fireEvent.click(screen.getByText("Off"));
    fireEvent.click(screen.getByText("Power off Steam Deck when timer finishes"));
    unmount();

    // Test applyOfflineStoragePath empty, error, ok
    const setBusy = vi.fn();
    const loadDownloads = vi.fn().mockResolvedValue(undefined);
    await applyOfflineStoragePath({ pathInput: "  ", setIsApplyingPath: setBusy, showToast, loadDownloads, refreshStatus });
    mockRpc.setOfflineStoragePath.mockResolvedValueOnce({ ok: true, path: "/new/path" });
    await applyOfflineStoragePath({ pathInput: "/new/path", setIsApplyingPath: setBusy, showToast, loadDownloads, refreshStatus });
    mockRpc.setOfflineStoragePath.mockRejectedValueOnce(new Error("boom"));
    await applyOfflineStoragePath({ pathInput: "/bad", setIsApplyingPath: setBusy, showToast, loadDownloads, refreshStatus });

    render(
      <OfflineTravelSection
        travelModeEnabled={false}
        travelModeAutoEnabled={true}
        offlineMinFreeGb={3}
        offlineStoragePath="~/.local/share/spotify"
        onUpdateSetting={updateSetting}
        showToast={showToast}
        refreshStatus={refreshStatus}
      />,
    );
    await waitFor(() => expect(mockRpc.getOfflineDownloadsList).toHaveBeenCalled());
  });
});

describe("settingsIntegrationCards & settingsAudioCards R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.setSetting.mockResolvedValue({ ok: true });
    mockRpc.clearLyricsCache.mockResolvedValue({ ok: true });
    mockRpc.resetListeningStats.mockResolvedValue({ ok: true });
    mockRpc.setAudioSink.mockResolvedValue({ ok: true });
    mockRpc.setEqBands.mockResolvedValue({ ok: true });
    mockRpc.setEqPreamp.mockResolvedValue({ ok: true });
  });

  it("covers badge helpers, TV, MPRIS, Dock, Overlay, Notifications, Stats, Controller, Modules, Menu Pos, Accent, Eco", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useTranslation());
    const t = result.current.t;

    expect(getMprisBadgeInfo(false, null).label).toBe("Disabled");
    expect(getMprisBadgeInfo(true, { enabled: true, bus_registered: true, proxy_running: true, proxy_managed: true, proxy_available: true, status: "active", bus_name: "org.mpris.MediaPlayer2.deckify" }).label).toBe("Active (Bluetooth Ready)");
    expect(getDockBadgeInfo(false, undefined).label).toBe("Disabled");
    expect(getDockBadgeInfo(true, { status: "docked", active_sink: "usb", active_sink_label: "DAC", pre_dock_sink: null, manual_override: false }).label).toBe("Docked: DAC");
    expect(getDockBadgeInfo(true, { status: "bluetooth_held", active_sink: "", active_sink_label: "", pre_dock_sink: null, manual_override: false }).label).toBe("Bluetooth Held");
    expect(getDockBadgeInfo(true, { status: "manual_override", active_sink: "", active_sink_label: "", pre_dock_sink: null, manual_override: true }).label).toBe("Manual Override");
    expect(getEcoBadgeInfo({ enabled: true, has_battery: true, on_battery: true, is_docked: false, is_game_running: false, animations_suspended: false, engine_sleeping: true, status: "engine_sleeping", timeout_minutes: 15, sleep_spotify_client: false, paused_seconds: 900 }).label).toBe("Engine Sleeping");
    expect(getEcoBadgeInfo({ enabled: true, has_battery: true, on_battery: true, is_docked: false, is_game_running: false, animations_suspended: false, engine_sleeping: false, status: "on_battery_active", timeout_minutes: 15, sleep_spotify_client: false, paused_seconds: 10 }).label).toBe("On Battery — Active");

    const sinks: AudioSinkInfo[] = [{ name: "alsa_output.usb-dac", description: "USB DAC", is_default: true }];
    render(
      <div>
        <TvSettingsCard
          autoActivateMode="off"
          visualizerEnabled={true}
          visualizerStyle="left_bars"
          burnInGuardEnabled={false}
          tvConnected={true}
          hardwareLabel="LG OLED"
          onUpdateSetting={updateSetting}
        />
        {renderMprisSettingsCard({ t, status: makeStatus(), localSettings: {}, mprisStatus: null, updateSetting, showToast })}
        {renderDockAudioCard({ t, status: makeStatus(), localSettings: {}, audioSinks: sinks, updateSetting, showToast })}
        {renderOverlayHudSettingsCard({ status: makeStatus(), localSettings: {}, updateSetting, showToast, refreshStatus })}
        {renderNotificationsChordsCard({
          t,
          status: makeStatus(),
          localSettings: {},
          chordsActive: false,
          currentChordBindings: {} as never,
          handleSaveChordBindings: vi.fn().mockResolvedValue(true),
          updateSetting,
          showToast,
          refreshStatus,
        })}
        {renderStatsSettingsCard({
          status: makeStatus(),
          localSettings: {},
          showResetStatsModal: false,
          setShowResetStatsModal: vi.fn(),
          resettingStats: false,
          setResettingStats: vi.fn(),
          updateSetting,
          showToast,
        })}
        {renderControllerNavCard({ status: makeStatus(), localSettings: {}, updateSetting, showToast })}
        {renderModulesAdvancedCard({
          featureStatuses: [
            { feature_id: "stats", label: "Stats", enabled: true, running: false, quarantined: true, last_error: "oops" },
          ],
          onToggleFeature: vi.fn(),
        })}
        {renderSteamMenuPositionCard({ steamMenuPos: 5, setSteamMenuPos: vi.fn(), showToast })}
        {renderAccentThemeCard("dynamic_album", vi.fn())}
        <EcoModeCard ecoStatus={null} ecoEnabled={true} timeoutMinutes={15} sleepSpotifyClient={false} onUpdateSetting={updateSetting} />
      </div>,
    );

    fireEvent.click(screen.getByTestId("tv-auto-hotplug-btn"));
    expect(updateSetting).toHaveBeenCalledWith("tv_auto_activate_mode", "live_hotplug");
    fireEvent.click(screen.getByText("Clear Lyrics Cache"));
    await waitFor(() => expect(mockRpc.clearLyricsCache).toHaveBeenCalled());
    fireEvent.click(screen.getByText("3"));
    expect(showToast).toHaveBeenCalledWith("Menu position set to #3");

    // Chord bindings hook rollback on error
    const setLocal = vi.fn();
    mockRpc.setSetting.mockResolvedValueOnce({ ok: false });
    const { result: chordHook } = renderHook(() =>
      useChordBindingsSave({ localSettings: {}, status: makeStatus(), setLocalSettings: setLocal, refreshStatus, showToast }),
    );
    const saved = await chordHook.current.handleSaveChordBindings({} as never);
    expect(saved).toBe(false);
  });

  it("covers settingsAudioCards EQ state, audiophile features, sinks, BT profiles, and smart ducking", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useTranslation());
    const t = result.current.t;

    const baseStatus = makeStatus();
    const { result: eqHook } = renderHook(() => useSettingsEqState(baseStatus, showToast, refreshStatus));
    mockRpc.setEqBands.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await eqHook.current.handleBandChange(0, 6);
      await eqHook.current.handlePreampModeChange("manual");
      await eqHook.current.handlePreampDbChange(3);
      await eqHook.current.handleSelectPreset({ id: "gaming", label: "Gaming" });
    });
    expect(showToast).toHaveBeenCalled();

    const btProfiles: BluetoothAudioProfile[] = [
      { prefix: "bluez_1", display_name: "WH-1000XM5", target_volume: 65, eq_preamp_db: -2, latency_offset_ms: 40 },
    ];
    const btSinks: AudioSinkInfo[] = [{ name: "bluez_output.11_22", description: "Sony BT", is_default: false, is_active: true }];
    const onSaveCurrent = vi.fn();
    const onDelete = vi.fn();
    const onCalibrateProfile = vi.fn();

    render(
      <div>
        {renderAudiophileFeaturesCard({ t, status: makeStatus(), localSettings: {}, audioBackend: "librespot", updateSetting, showToast, refreshStatus })}
        {renderEqualizerSettingsCard({
          localEqPreset: "custom",
          localBands: [6, 0, 0, 0, 0, 0, 0, 0, 0, 0],
          liveGameOverride: { app_id: 123, app_name: "Hades", eq_preset: "gaming" },
          onSelectPreset: vi.fn(),
          onBandChange: vi.fn(),
          hasAcp5x: false,
          preampMode: "manual",
          preampDb: 2,
          t,
        })}
        {renderAudioSinksCard({ audioSinks: btSinks, loadAudioSinks: vi.fn().mockResolvedValue(undefined), refreshStatus, showToast })}
        {renderBluetoothProfilesCard({ profiles: btProfiles, audioSinks: btSinks, onSaveCurrent, onDelete, onCalibrateProfile, showToast, t })}
        {renderSmartDuckingCard({
          status: makeStatus(),
          localSettings: { auto_mute_on_overlay: true, cutscene_auto_pause_enabled: true, cutscene_action: "duck" },
          updateSetting,
          showToast,
          t,
        })}
      </div>,
    );

    expect(screen.getByTestId("active-game-eq-override-badge")).toBeTruthy();
    expect(screen.getByTestId("eq-clip-warning")).toBeTruthy();
    fireEvent.click(screen.getByTestId("bt-profile-save-current"));
    expect(onSaveCurrent).toHaveBeenCalledWith("bluez_output.11_22", "Sony BT");
    fireEvent.click(screen.getByTestId("bt-profile-calibrate-bluez_1"));
    expect(onCalibrateProfile).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("bt-profile-delete-bluez_1"));
    expect(onDelete).toHaveBeenCalledWith("bluez_1");
  });
});

describe("SystemStorageCategory & LatencyCalibrationModal R3 coverage", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockRpc.getHaStatus.mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false });
    mockRpc.getStorageUsage.mockResolvedValue({ ok: true, total_bytes: 0, categories: [] });
    mockRpc.getDeckyHealth.mockResolvedValue({ ok: true });
    mockRpc.listProfileBackups.mockResolvedValue({ ok: true, backups: [] });
    mockRpc.getSafeModeStatus.mockResolvedValue({ ok: true });
    mockRpc.getPrivacyStatus.mockResolvedValue({ ok: true });
    mockRpc.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [] });
    mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 0, quota_mb: 500 });
    mockRpc.getOfflineOutboxState.mockResolvedValue({ ok: true, pending_count: 0, failed_count: 0, pending: [], failed: [] });
  });

  it("covers WolSettingsCard validation/add/wake/remove and HaEmitterSettingsCard secrets", async () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const { result } = renderHook(() => useTranslation());
    const t = result.current.t;

    mockRpc.sendWolPacket.mockResolvedValueOnce({ ok: false, error: "unreachable" });
    render(
      <div>
        <WolSettingsCard
          hosts={[{ id: "h1", name: "Deck PC", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "255.255.255.255", port: 9 }]}
          updateSetting={updateSetting}
          showToast={showToast}
          t={t}
        />
        <HaEmitterSettingsCard
          enabled={true}
          webhookUrl="http://ha.local/hook"
          mqttHost="192.168.1.2"
          mqttPort={1883}
          mqttTopic="deckify/state"
          allowNonLocal={false}
          privacyRedact={true}
          updateSetting={updateSetting}
          showToast={showToast}
          t={t}
        />
      </div>,
    );

    // Wake error path
    fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("unreachable"));

    // Invalid mixed MAC separator
    fireEvent.change(screen.getByLabelText(t("wol.macAddress")), { target: { value: "AA:BB-CC:DD:EE:FF" } });
    fireEvent.click(screen.getByTestId("settings-wol-add-btn"));
    expect(screen.getByTestId("settings-wol-mac-error")).toBeTruthy();

    // Valid add
    fireEvent.change(screen.getByLabelText(t("wol.macAddress")), { target: { value: "11:22:33:44:55:66" } });
    fireEvent.click(screen.getByTestId("settings-wol-add-btn"));
    await waitFor(() => expect(updateSetting).toHaveBeenCalled());

    // HA secrets save/clear/test
    mockRpc.saveHaSecrets.mockResolvedValueOnce({ ok: true, has_webhook_token: true, has_mqtt_credentials: true });
    mockRpc.clearHaSecrets.mockResolvedValueOnce({ ok: true });
    mockRpc.testHaEmit.mockRejectedValueOnce(new Error("timeout"));
    fireEvent.change(screen.getByTestId("settings-ha-webhook-token-input"), { target: { value: "tok" } });
    fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
    await waitFor(() => expect(mockRpc.saveHaSecrets).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
    await waitFor(() => expect(screen.getByTestId("settings-ha-test-result")).toBeTruthy());
    fireEvent.click(screen.getByTestId("settings-ha-clear-secrets-btn"));
    await waitFor(() => expect(mockRpc.clearHaSecrets).toHaveBeenCalled());
  });

  it("builds SystemStorageEntries with dev warnings and backup enabled", () => {
    const { result } = renderHook(() => useTranslation());
    const t = result.current.t;
    const baseStatus = makeStatus();
    const refreshStatus = vi.fn();
    const showToast = vi.fn();
    const { result: ctrl } = renderHook(() =>
      useSettingsTabController({ status: baseStatus, refreshStatus, showToast }),
    );
    const entries = buildSystemStorageEntries({
      props: { status: baseStatus, refreshStatus, showToast },
      status: makeStatus({ settings: { wol_hosts: [{ mac: "aa:bb:cc:dd:ee:ff" }] } as unknown as StatusResponse["settings"] }),
      c: {
        ...ctrl.current,
        isDevMode: true,
        deprecationWarnings: [{ category: "settings", key: "legacy" }],
        effectiveFeatureStatuses: [{ feature_id: "backup", label: "Backup", enabled: true, running: true, quarantined: false }],
      },
      t,
      showToast,
      refreshStatus,
    });
    expect(entries.some((e) => e.id === "system-dev-deprecation")).toBe(true);
    expect(entries.some((e) => e.id === "system-backup")).toBe(true);
  });

  it("covers LatencyCalibrationModal math helpers, tap/nudge/slider/reset/save/closed", async () => {
    expect(clampLatencyOffsetMs(Number.NaN)).toBe(0);
    expect(clampLatencyOffsetMs(900)).toBe(500);
    expect(clampLatencyOffsetMs(-900)).toBe(-500);
    expect(computeTapDeltaMs(1050, 1000)).toBe(50);
    expect(computeTapDeltaMs(Number.NaN, 1000)).toBe(0);
    expect(computeAverageOffsetMs([])).toBe(0);
    expect(computeAverageOffsetMs([20, 40, Number.NaN])).toBe(30);

    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const { rerender } = render(<LatencyCalibrationModal isOpen={false} onSave={onSave} onClose={onClose} />);
    expect(screen.queryByTestId("latency-calibration-modal")).toBeNull();

    rerender(
      <LatencyCalibrationModal
        isOpen={true}
        targetLabel="Headphones"
        sinkKey="bt-1"
        initialOffsetMs={10}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByTestId("latency-tap-btn"));
    expect(screen.getByTestId("latency-sample-count")).toBeTruthy();
    fireEvent.click(screen.getByTestId("latency-nudge-plus"));
    fireEvent.click(screen.getByTestId("latency-nudge-minus"));
    fireEvent.change(screen.getByTestId("latency-offset-slider"), { target: { value: "80" } });
    fireEvent.click(screen.getByTestId("latency-save-btn"));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(80));
    expect(onClose).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("latency-reset-btn"));
    expect(screen.getByTestId("latency-offset-value").textContent).toBe("0 ms");
  });
});
