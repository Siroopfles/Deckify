import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  setSetting: vi.fn(),
  getOfflineDownloadsList: vi.fn(),
  getCacheUsage: vi.fn(),
  getOfflineOutboxState: vi.fn(),
  clearAllCache: vi.fn(),
  replayOfflineMutations: vi.fn(),
  clearOfflineOutbox: vi.fn(),
  dismissFailedOutboxItems: vi.fn(),
  getDeprecationWarnings: vi.fn(),
  clearLyricsCache: vi.fn(),
  resetListeningStats: vi.fn(),
  restoreBookmark: vi.fn(),
  dismissBookmark: vi.fn(),
  setSleepTimer: vi.fn(),
  setEqBands: vi.fn(),
  setEqPreamp: vi.fn(),
  getSpotifyFlatpakStatus: vi.fn(),
  startSpotifyFlatpakInstall: vi.fn(),
  cancelSpotifyFlatpakInstall: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

const eventHandlers = new Map<string, (...args: unknown[]) => void>();

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: mocks.setSetting,
    getOfflineDownloadsList: mocks.getOfflineDownloadsList,
    getCacheUsage: mocks.getCacheUsage,
    getOfflineOutboxState: mocks.getOfflineOutboxState,
    clearAllCache: mocks.clearAllCache,
    replayOfflineMutations: mocks.replayOfflineMutations,
    clearOfflineOutbox: mocks.clearOfflineOutbox,
    dismissFailedOutboxItems: mocks.dismissFailedOutboxItems,
    getDeprecationWarnings: mocks.getDeprecationWarnings,
    clearLyricsCache: mocks.clearLyricsCache,
    resetListeningStats: mocks.resetListeningStats,
    restoreBookmark: mocks.restoreBookmark,
    dismissBookmark: mocks.dismissBookmark,
    setSleepTimer: mocks.setSleepTimer,
    setEqBands: mocks.setEqBands,
    setEqPreamp: mocks.setEqPreamp,
    getSpotifyFlatpakStatus: mocks.getSpotifyFlatpakStatus,
    startSpotifyFlatpakInstall: mocks.startSpotifyFlatpakInstall,
    cancelSpotifyFlatpakInstall: mocks.cancelSpotifyFlatpakInstall,
  },
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: (event: string, cb: (...args: unknown[]) => void) => {
    eventHandlers.set(event, cb);
    return mocks.addEventListener(event, cb);
  },
  removeEventListener: (...args: unknown[]) => mocks.removeEventListener(...args),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import {
  BulkDeleteConfirmModal,
  formatBytesMb,
  getTextFieldValue,
  fetchOfflineDownloadsList,
  fetchCacheAndOutbox,
  readBoolSetting,
  readNumSetting,
  readStrSetting,
  renderDevDeprecationBanner,
  renderToggleRowBadge,
  renderUiLanguageCard,
  useOfflineOutboxActions,
  useDeprecationWarnings,
} from "./settingsSystemCards";
import {
  TvSettingsCard,
  getMprisBadgeInfo,
  getDockBadgeInfo,
  renderDockAudioCard,
  renderOverlayHudSettingsCard,
  renderNotificationsChordsCard,
  renderStatsSettingsCard,
  renderControllerNavCard,
} from "./settingsIntegrationCards";
import {
  CrossfadeSettingRow,
  renderPlaybackEngineCard,
  renderResilienceSettingsCard,
  formatSleepRemaining,
  renderSleepTimerSettingsCard,
  renderOfflineTravelModeCard,
  renderOfflineDownloadsList,
  renderOfflineSyncQueueCard,
  __resetPendingSleepShutdownPref,
} from "./settingsPlaybackCards";
import {
  useSettingsEqState,
  renderAudiophileFeaturesCard,
  renderEqualizerSettingsCard,
} from "./settingsAudioCards";
import { FlatpakInstallerCard } from "./PlaybackEngineCategory";
import { DEFAULT_CHORD_BINDINGS } from "../../core/chords";
import { setUiLanguage } from "../../i18n";
import type { StatusResponse, ResilienceStatusInfo } from "../../contracts/types";
import { useState } from "react";

const t = ((k: string, vars?: Record<string, string | number>) =>
  vars ? `${k}:${JSON.stringify(vars)}` : k) as unknown as Parameters<typeof FlatpakInstallerCard>[0]["t"];

const baseStatus = {
  audio_backend: "spotify_client",
  settings: {
    overlay_enabled: true,
    overlay_position: "top-right",
    overlay_autohide: true,
    overlay_autohide_duration_s: 6,
    overlay_show_progress: true,
    toast_enabled: true,
    toast_sound_enabled: false,
    gamepad_chords_enabled: true,
    normalisation: true,
    normalisation_pregain: 0,
    crossfade_seconds: 3,
    eq_preset: "flat",
  },
  sleep_timer: { active: true, remaining_seconds: 120, end_of_track: false, shutdown_on_finish: false, fading: false },
  dock_status: { status: "docked", active_sink_label: "USB DAC" },
} as unknown as StatusResponse;

beforeEach(() => {
  vi.clearAllMocks();
  eventHandlers.clear();
  setUiLanguage("en");
  __resetPendingSleepShutdownPref();
  mocks.setSetting.mockResolvedValue({ ok: true });
  mocks.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [], disk: { free_gb: 20 } });
  mocks.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 100, quota_mb: 500 });
  mocks.getOfflineOutboxState.mockResolvedValue({ pending_count: 1, failed_count: 1, pending: [], failed: [{ id: 1, mutation_type: "like", target_uri: "spotify:track:1", http_status: 500 }] });
  mocks.clearAllCache.mockResolvedValue({ ok: true, cleared_entries: 5 });
  mocks.replayOfflineMutations.mockResolvedValue({ ok: true, replayed: 2 });
  mocks.clearOfflineOutbox.mockResolvedValue({ ok: true, cleared: 1 });
  mocks.dismissFailedOutboxItems.mockResolvedValue({ ok: true, dismissed: 1 });
  mocks.getDeprecationWarnings.mockResolvedValue({ ok: true, warnings: [{ category: "cfg", key: "old_key", replacement: "new_key" }] });
  mocks.clearLyricsCache.mockResolvedValue({ ok: true });
  mocks.resetListeningStats.mockResolvedValue({ ok: true });
  mocks.restoreBookmark.mockResolvedValue({ ok: true });
  mocks.dismissBookmark.mockResolvedValue({ ok: true });
  mocks.setSleepTimer.mockResolvedValue({ ok: true });
  mocks.setEqBands.mockResolvedValue({ ok: true });
  mocks.setEqPreamp.mockResolvedValue({ ok: true });
  mocks.getSpotifyFlatpakStatus.mockResolvedValue({ ok: true, state: "idle", installed: false, flatpak_available: true, running: false });
  mocks.startSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
  mocks.cancelSpotifyFlatpakInstall.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("settingsSystemCards helpers & actions", () => {
  it("handles formatters, readers, fetchers, and deprecation banner", async () => {
    expect(formatBytesMb(undefined)).toBe("");
    expect(formatBytesMb(1024 * 1024 * 50)).toBe("50 MB");
    expect(formatBytesMb(1024 ** 3 * 2)).toBe("2.00 GB");
    expect(getTextFieldValue("hello")).toBe("hello");
    expect(getTextFieldValue({ target: { value: "ev" } })).toBe("ev");
    expect(getTextFieldValue(123)).toBe("");
    expect(readBoolSetting({}, { a: true }, "a", false)).toBe(true);
    expect(readBoolSetting({}, undefined, "a", true)).toBe(true);
    expect(readNumSetting({}, { n: "42" }, "n", 1)).toBe(42);
    expect(readNumSetting({}, { n: "bad" }, "n", 7)).toBe(7);
    expect(readStrSetting({}, { s: "ok" }, "s", "fb")).toBe("ok");
    expect(readStrSetting({}, { s: "" }, "s", "fb")).toBe("fb");

    const setDl = vi.fn();
    await fetchOfflineDownloadsList(setDl);
    expect(setDl).toHaveBeenCalledWith({ items: [], freeGb: 20, loaded: true });
    mocks.getOfflineDownloadsList.mockRejectedValueOnce(new Error("fail"));
    await fetchOfflineDownloadsList(setDl);

    const setCache = vi.fn();
    const setOutbox = vi.fn();
    await fetchCacheAndOutbox(500, setCache, setOutbox);
    expect(setCache).toHaveBeenCalledWith({ usedMb: 100, quotaMb: 500 });
    expect(setOutbox).toHaveBeenCalled();

    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <div>
        <BulkDeleteConfirmModal count={4} isBusy={false} onCancel={onCancel} onConfirm={onConfirm} />
        {renderDevDeprecationBanner({ warnings: [{ category: "cfg", key: "old", replacement: "new" }] })}
        {renderToggleRowBadge({ active: true, label: "L", description: "D", onClick: onConfirm })}
        {renderUiLanguageCard({ t, currentUiLang: "en", updateSetting: vi.fn().mockResolvedValue(undefined) })}
      </div>,
    );
    fireEvent.click(screen.getByTestId("cancel-bulk-delete-btn"));
    expect(onCancel).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("confirm-bulk-delete-btn"));
    expect(onConfirm).toHaveBeenCalled();
  });

  it("exercises useOfflineOutboxActions and useDeprecationWarnings", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const Harness = () => {
      const warnings = useDeprecationWarnings(true);
      const actions = useOfflineOutboxActions({
        cacheQuotaMb: 500,
        setCacheUsage: vi.fn(),
        setOutboxState: vi.fn(),
        showToast,
        refreshStatus,
      });
      return (
        <div>
          <span data-testid="warn-count">{warnings.length}</span>
          <button data-testid="clear-cache" onClick={() => void actions.handleClearAllCache()}>c</button>
          <button data-testid="sync-outbox" onClick={() => void actions.handleSyncNowOutbox()}>s</button>
          <button data-testid="clear-outbox" onClick={() => void actions.handleClearOutbox()}>cl</button>
          <button data-testid="dismiss-outbox" onClick={() => void actions.handleDismissFailedOutbox()}>d</button>
        </div>
      );
    };
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId("warn-count").textContent).toBe("1"));

    fireEvent.click(screen.getByTestId("clear-cache"));
    await waitFor(() => expect(mocks.clearAllCache).toHaveBeenCalled());
    mocks.clearAllCache.mockResolvedValueOnce({ ok: false, error: "err" });
    fireEvent.click(screen.getByTestId("clear-cache"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("err"));
    mocks.clearAllCache.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getByTestId("clear-cache"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to clear cache"));

    fireEvent.click(screen.getByTestId("sync-outbox"));
    await waitFor(() => expect(mocks.replayOfflineMutations).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("clear-outbox"));
    await waitFor(() => expect(mocks.clearOfflineOutbox).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("dismiss-outbox"));
    await waitFor(() => expect(mocks.dismissFailedOutboxItems).toHaveBeenCalled());
  });
});

describe("settingsIntegrationCards branches", () => {
  it("renders badges, TV card, Dock card, Overlay HUD, Notifications, Stats reset, Controller nav", async () => {
    expect(getMprisBadgeInfo(false, null).label).toBe("Disabled");
    expect(getMprisBadgeInfo(true, { enabled: true, proxy_managed: true, proxy_available: true, status: "active", bus_name: "org.mpris", bus_registered: true, proxy_running: true }).label).toContain("Active");
    expect(getMprisBadgeInfo(true, { enabled: true, proxy_managed: true, proxy_available: false, status: "proxy_unavailable", bus_name: "org.mpris", bus_registered: true, proxy_running: false }).label).toContain("unavailable");
    expect(getDockBadgeInfo(false, undefined).label).toBe("Disabled");
    expect(getDockBadgeInfo(true, { status: "docked", active_sink: "dac", active_sink_label: "DAC", pre_dock_sink: null, manual_override: false }).label).toContain("DAC");
    expect(getDockBadgeInfo(true, { status: "bluetooth_held", active_sink: null, active_sink_label: "", pre_dock_sink: null, manual_override: false }).label).toBe("Bluetooth Held");
    expect(getDockBadgeInfo(true, { status: "manual_override", active_sink: null, active_sink_label: "", pre_dock_sink: null, manual_override: true }).label).toBe("Manual Override");
    expect(getDockBadgeInfo(true, { status: "monitoring", active_sink: null, active_sink_label: "", pre_dock_sink: null, manual_override: false }).label).toBe("Monitoring");

    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const setShowReset = vi.fn();
    const setResetting = vi.fn();
    render(
      <div>
        <TvSettingsCard autoActivateMode="off" visualizerEnabled visualizerStyle="left_bars" burnInGuardEnabled tvConnected hardwareLabel="LG OLED" onUpdateSetting={updateSetting} />
        {renderDockAudioCard({ t, status: baseStatus, localSettings: { dock_auto_switch_enabled: true }, audioSinks: [{ name: "alsa_output.usb-dac", description: "USB DAC", is_active: true, is_default: false }], updateSetting, showToast })}
        {renderOverlayHudSettingsCard({ status: baseStatus, localSettings: {}, updateSetting, showToast, refreshStatus })}
        {renderNotificationsChordsCard({ t, status: baseStatus, localSettings: {}, chordsActive: true, currentChordBindings: DEFAULT_CHORD_BINDINGS, handleSaveChordBindings: vi.fn().mockResolvedValue(true), updateSetting, showToast, refreshStatus })}
        {renderStatsSettingsCard({ status: baseStatus, localSettings: {}, showResetStatsModal: true, setShowResetStatsModal: setShowReset, resettingStats: false, setResettingStats: setResetting, updateSetting, showToast })}
        {renderControllerNavCard({ status: baseStatus, localSettings: {}, updateSetting, showToast })}
      </div>,
    );

    fireEvent.click(screen.getByTestId("tv-auto-hotplug-btn"));
    expect(updateSetting).toHaveBeenCalledWith("tv_auto_activate_mode", "live_hotplug");
    fireEvent.click(screen.getByTestId("tv-style-bottom-strip-btn"));
    expect(updateSetting).toHaveBeenCalledWith("tv_visualizer_style", "bottom_strip");

    fireEvent.click(screen.getByText("Clear Lyrics Cache"));
    await waitFor(() => expect(mocks.clearLyricsCache).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("open-reset-stats-btn"));
    expect(setShowReset).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByTestId("confirm-reset-stats-btn"));
    await waitFor(() => expect(mocks.resetListeningStats).toHaveBeenCalled());
  });
});

describe("settingsPlaybackCards branches", () => {
  it("renders crossfade, playback engine, resilience bookmark, sleep timer, offline cards", async () => {
    expect(formatSleepRemaining({ active: true, fading: true, remaining_seconds: 10, shutdown_on_finish: false })).toBe("Fading out...");
    expect(formatSleepRemaining({ active: true, fading: false, remaining_seconds: 120, shutdown_on_finish: false })).toBe("Remaining: 2 min");

    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const setRes = vi.fn();
    const checkClient = vi.fn();
    const onRemove = vi.fn();
    const resState: ResilienceStatusInfo = {
      polling_mode: "onevent",
      onevent_healthy: true,
      poll_interval_s: 5,
      last_event_at: 1000,
      recovering: false,
      held_bookmark: { track_uri: "spotify:track:1", track_name: "Track", artist: "Artist", position_ms: 1000, was_playing: true, saved_at: 1000 },
      held_reason: "remote_active",
    };

    render(
      <div>
        <CrossfadeSettingRow initialValue={2} audioBackend="spotify_client" showToast={showToast} refreshStatus={refreshStatus} />
        <CrossfadeSettingRow initialValue={2} audioBackend="librespot" showToast={showToast} refreshStatus={refreshStatus} />
        {renderPlaybackEngineCard({ t, audioBackend: "spotify_client", audioQuality: "320", officialClientStatus: { running: true, logged_in: true }, checkOfficialClient: checkClient, showToast, refreshStatus })}
        {renderResilienceSettingsCard({ t, status: baseStatus, localSettings: {}, resilienceStatus: resState, setLiveResilienceStatus: setRes, updateSetting, showToast, refreshStatus })}
        {renderSleepTimerSettingsCard({ status: baseStatus, localSettings: {}, updateSetting, showToast, refreshStatus })}
        {renderOfflineTravelModeCard({ travelModeEnabled: false, travelModeAutoEnabled: true, travelModeShowWhenOnline: true, onToggleTravel: vi.fn(), onToggleAutoTravel: vi.fn(), onToggleShowOnline: vi.fn(), t })}
        {renderOfflineDownloadsList({ items: [{ uri: "u1", name: "Album 1", type: "album", offline_state: "downloading", offline_progress: 50, size_bytes: 1024 * 1024 * 10 }], onRemoveSingle: onRemove })}
        {renderOfflineDownloadsList({ items: [], onRemoveSingle: onRemove })}
        {renderOfflineSyncQueueCard({ t, outboxState: { pendingCount: 1, failedCount: 1, pending: [], failed: [{ id: 1, mutation_type: "save", target_uri: "u1", http_status: 500 }] }, isSyncingOutbox: false, onDismissFailed: vi.fn(), onClear: vi.fn(), onSyncNow: vi.fn() })}
        {renderOfflineSyncQueueCard({ t, outboxState: { pendingCount: 0, failedCount: 0, pending: [], failed: [] }, isSyncingOutbox: false, onDismissFailed: vi.fn(), onClear: vi.fn(), onSyncNow: vi.fn() })}
      </div>,
    );

    fireEvent.click(screen.getByText("Resume Bookmark"));
    await waitFor(() => expect(mocks.restoreBookmark).toHaveBeenCalled());
    fireEvent.click(screen.getByText("Dismiss"));
    await waitFor(() => expect(mocks.dismissBookmark).toHaveBeenCalled());

    fireEvent.click(screen.getByText("15m"));
    await waitFor(() => expect(mocks.setSleepTimer).toHaveBeenCalledWith(15, false, false));
    fireEvent.click(screen.getByText("End of Track"));
    await waitFor(() => expect(mocks.setSleepTimer).toHaveBeenCalledWith(null, false, true));
    fireEvent.click(screen.getByText("Off"));
    await waitFor(() => expect(mocks.setSleepTimer).toHaveBeenCalledWith(null, false, false));
    fireEvent.click(screen.getByText("Power off Steam Deck when timer finishes"));

    fireEvent.click(screen.getByTestId("remove-offline-item-u1"));
    expect(onRemove).toHaveBeenCalled();
  });
});

describe("settingsAudioCards & FlatpakInstallerCard", () => {
  it("exercises EQ state hook, audiophile card, and preamp clip warning", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const EqHarness = () => {
      const eq = useSettingsEqState(baseStatus, showToast, refreshStatus);
      const [localSettings] = useState({});
      return (
        <div>
          {renderEqualizerSettingsCard({
            localEqPreset: eq.localEqPreset,
            localBands: [6, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            liveGameOverride: { app_id: 123, app_name: "Hades", eq_preset: "bass" },
            onSelectPreset: (p) => void eq.handleSelectPreset(p),
            onBandChange: (i, v) => void eq.handleBandChange(i, v),
            hasAcp5x: false,
            preampMode: "manual",
            preampDb: 3,
            onPreampModeChange: (m) => void eq.handlePreampModeChange(m),
            onPreampDbChange: (d) => void eq.handlePreampDbChange(d),
            t,
          })}
          {renderAudiophileFeaturesCard({ t, status: baseStatus, localSettings, audioBackend: "spotify_client", updateSetting: vi.fn().mockResolvedValue(undefined), showToast, refreshStatus })}
          <button data-testid="eq-sync" onClick={() => eq.syncFromSettings({ eq_preset: "jazz", eq_preamp_mode: "manual", eq_preamp_db: -3 })}>sync</button>
          <button data-testid="eq-band" onClick={() => void eq.handleBandChange(0, 4)}>band</button>
        </div>
      );
    };
    render(<EqHarness />);
    expect(screen.getByTestId("active-game-eq-override-badge")).toBeTruthy();
    expect(screen.getByTestId("eq-clip-warning")).toBeTruthy();

    fireEvent.click(screen.getByTestId("eq-preamp-mode-auto"));
    await waitFor(() => expect(mocks.setEqPreamp).toHaveBeenCalledWith("auto", 0));

    fireEvent.click(screen.getByTestId("eq-band"));
    await waitFor(() => expect(mocks.setEqBands).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("eq-sync"));
  });

  it("handles Flatpak install, progress events, cancel, error, and recheck", async () => {
    const showToast = vi.fn();
    render(<FlatpakInstallerCard showToast={showToast} t={t} />);
    await waitFor(() => expect(screen.getByTestId("settings-flatpak-install-btn")).toBeTruthy());

    fireEvent.click(screen.getByTestId("settings-flatpak-install-btn"));
    await waitFor(() => expect(mocks.startSpotifyFlatpakInstall).toHaveBeenCalled());

    const cb = eventHandlers.get("flatpak_install_progress");
    act(() => {
      cb?.({ state: "installing", running: true, percent: 45, step: "Downloading", speed: "5 MB/s" });
    });
    expect(screen.getByTestId("settings-flatpak-progress")).toBeTruthy();
    fireEvent.click(screen.getByTestId("settings-flatpak-cancel-btn"));
    await waitFor(() => expect(mocks.cancelSpotifyFlatpakInstall).toHaveBeenCalled());

    act(() => {
      cb?.({ state: "cancelled", running: false });
    });
    expect(screen.getByTestId("settings-flatpak-cancelled")).toBeTruthy();

    act(() => {
      cb?.({ state: "error", running: false, error: "disk full" });
    });
    expect(screen.getByTestId("settings-flatpak-error")).toBeTruthy();

    act(() => {
      cb?.({ state: "completed", running: false, installed: true, scope: "user" });
    });
    expect(screen.getByTestId("settings-flatpak-completed")).toBeTruthy();
    fireEvent.click(screen.getByTestId("settings-flatpak-recheck-btn"));
    await waitFor(() => expect(mocks.getSpotifyFlatpakStatus).toHaveBeenCalledWith(true));
  });
});
