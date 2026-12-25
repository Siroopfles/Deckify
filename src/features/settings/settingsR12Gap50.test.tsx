import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type {
  FeatureStatus,
  ProfileBackupEntry,
  StatusResponse,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockEventListeners = vi.hoisted(() => new Map<string, Set<(payload: unknown) => void>>());
const mockAddEventListener = vi.hoisted(() =>
  vi.fn((event: string, cb: (payload: unknown) => void) => {
    const set = mockEventListeners.get(event) ?? new Set();
    set.add(cb);
    mockEventListeners.set(event, set);
    return cb;
  }),
);
const mockRemoveEventListener = vi.hoisted(() =>
  vi.fn((event: string, cb: (payload: unknown) => void) => {
    mockEventListeners.get(event)?.delete(cb);
  }),
);

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: mockAddEventListener,
  removeEventListener: mockRemoveEventListener,
}));

const mockRpc = vi.hoisted(() => ({
  getOfflineDownloadsList: vi.fn(),
  getCacheUsage: vi.fn(),
  getOfflineOutboxState: vi.fn(),
  clearAllCache: vi.fn(),
  replayOfflineMutations: vi.fn(),
  clearOfflineOutbox: vi.fn(),
  dismissFailedOutboxItems: vi.fn(),
  getDeprecationWarnings: vi.fn(),
  getAudioSinks: vi.fn(),
  getBtAudioProfiles: vi.fn(),
  saveCurrentBtDeviceProfile: vi.fn(),
  deleteBtAudioProfile: vi.fn(),
  getSpotifyClientAuthStatus: vi.fn(),
  setFeatureEnabled: vi.fn(),
  getFeatureStatuses: vi.fn(),
  setSetting: vi.fn(),
  sendWolPacket: vi.fn(),
  getHaStatus: vi.fn(),
  saveHaSecrets: vi.fn(),
  clearHaSecrets: vi.fn(),
  testHaEmit: vi.fn(),
  listProfileBackups: vi.fn(),
  createProfileBackup: vi.fn(),
  previewProfileBackup: vi.fn(),
  restoreProfileBackup: vi.fn(),
  deleteProfileBackup: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) =>
            (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

import {
  BulkDeleteConfirmModal,
  fetchCacheAndOutbox,
  fetchOfflineDownloadsList,
  firstDefined,
  formatBytesMb,
  getTextFieldValue,
  readBoolSetting,
  readNumSetting,
  readStrSetting,
  renderDevDeprecationBanner,
  renderToggleRowBadge,
  renderUiLanguageCard,
  resolveOfflineProps,
  useDeprecationWarnings,
  useEscapeAndRestoreFocus,
  useOfflineOutboxActions,
  useSettingsEventListeners,
  useSettingsTabController,
  type SettingsTabProps,
} from "./settingsSystemCards";
import {
  HaEmitterSettingsCard,
  SystemStorageCategory,
  WolSettingsCard,
  buildSystemStorageEntries,
} from "./SystemStorageCategory";
import {
  BackupManagerCard,
  DeleteBackupConfirmModal,
  RestoreBackupConfirmModal,
  formatBackupSummary,
  formatBackupTimestamp,
  readSteamMenuPositionFromStorage,
  writeSteamMenuPositionToStorage,
  type ProfileBackupPreviewResult,
} from "./BackupManagerCard";

const mockT = (key: string, params?: Record<string, string>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

function emitEvent(name: string, payload: unknown) {
  const listeners = mockEventListeners.get(name);
  if (!listeners) return;
  for (const cb of Array.from(listeners)) {
    cb(payload);
  }
}

function makeBackupEntry(overrides?: Partial<ProfileBackupEntry>): ProfileBackupEntry {
  return {
    filename: "deckify-backup-1.json",
    size_bytes: 2048,
    created_at: "2026-01-15T10:30:00Z",
    summary: {
      game_profiles: 2,
      pinned_playlists: 3,
      lyric_offsets: 1,
      listening_hours: 12.5,
    },
    ...overrides,
  };
}

function makeBaseStatus(overrides?: Partial<StatusResponse>): StatusResponse {
  return {
    authenticated: true,
    is_playing: false,
    repeat_state: "off",
    shuffle_state: false,
    audio_backend: "librespot",
    settings: {
      dev_mode: false,
      wol_hosts: [],
      ha_enabled: false,
      ha_webhook_url: "",
      ha_mqtt_host: "",
      ha_mqtt_port: 1883,
      ha_mqtt_topic: "deckify/state",
      ha_allow_non_local: false,
      ha_privacy_redact: false,
    },
    ...overrides,
  } as unknown as StatusResponse;
}

describe("settingsSystemCards helpers and hooks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEventListeners.clear();
    localStorage.clear();
    mockRpc.getAudioSinks.mockResolvedValue({ ok: true, sinks: [] });
    mockRpc.getBtAudioProfiles.mockResolvedValue({ ok: true, profiles: [] });
    mockRpc.getSpotifyClientAuthStatus.mockResolvedValue({
      ok: true,
      running: false,
      logged_in: false,
    });
    mockRpc.getDeprecationWarnings.mockResolvedValue({ ok: true, warnings: [] });
    mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 120, quota_mb: 500 });
    mockRpc.getOfflineOutboxState.mockResolvedValue({
      pending_count: 1,
      failed_count: 2,
      pending: [{ id: 1, mutation_type: "like", target_uri: "spotify:track:1", created_at: 100 }],
      failed: [{ id: 2, mutation_type: "unlike", target_uri: "spotify:track:2", last_error: "500" }],
    });
    mockRpc.getOfflineDownloadsList.mockResolvedValue({
      ok: true,
      items: [{ id: "d1" }],
      disk: { free_gb: 42.5 },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("formats bytes, extracts text field values, and reads typed settings", () => {
    expect(formatBytesMb(undefined)).toBe("");
    expect(formatBytesMb(0)).toBe("");
    expect(formatBytesMb(-100)).toBe("");
    expect(formatBytesMb(512 * 1024 * 1024)).toBe("512 MB");
    expect(formatBytesMb(2.5 * 1024 * 1024 * 1024)).toBe("2.50 GB");

    expect(getTextFieldValue("raw")).toBe("raw");
    expect(getTextFieldValue({ target: { value: "evt" } })).toBe("evt");
    expect(getTextFieldValue({ target: { value: 42 } })).toBe("");
    expect(getTextFieldValue(null)).toBe("");

    expect(readBoolSetting({ a: true }, { a: false }, "a", false)).toBe(true);
    expect(readBoolSetting({}, { a: 1 }, "a", false)).toBe(true);
    expect(readBoolSetting({}, undefined, "a", true)).toBe(true);

    expect(readNumSetting({ n: "7" }, { n: 2 }, "n", 9)).toBe(7);
    expect(readNumSetting({ n: "bad" }, undefined, "n", 9)).toBe(9);
    expect(readNumSetting({}, { n: 3 }, "n", 9)).toBe(3);

    expect(readStrSetting({ s: "local" }, { s: "remote" }, "s", "fb")).toBe("local");
    expect(readStrSetting({ s: "" }, { s: "remote" }, "s", "fb")).toBe("fb");
    expect(readStrSetting({}, { s: "remote" }, "s", "fb")).toBe("remote");
    expect(readStrSetting({}, {}, "s", "fb")).toBe("fb");

    expect(firstDefined([undefined, "first", "second"], "fb")).toBe("first");
    expect(firstDefined([undefined, undefined], "fb")).toBe("fb");
  });

  it("resolves offline props with prop > local > remote > default precedence", () => {
    const props: SettingsTabProps = {
      status: makeBaseStatus(),
      refreshStatus: vi.fn(),
      showToast: vi.fn(),
      travelModeEnabled: true,
      offlineMinFreeGb: 5,
    };
    const resolved = resolveOfflineProps(
      props,
      { travel_mode_auto_enabled: false, offline_storage_path: "/custom" },
      { travel_mode_auto_enabled: true, offline_storage_path: "/remote", cache_quota_mb: 750 },
    );
    expect(resolved).toEqual({
      travelModeEnabled: true,
      travelModeAutoEnabled: false,
      travelModeShowWhenOnline: false,
      offlineMinFreeGb: 5,
      offlineStoragePath: "/custom",
      cacheQuotaMb: 750,
    });
  });

  it("handles fetchOfflineDownloadsList and fetchCacheAndOutbox success and error branches", async () => {
    const setDownloads = vi.fn();
    await fetchOfflineDownloadsList(setDownloads);
    expect(setDownloads).toHaveBeenCalledWith({
      items: [{ id: "d1" }],
      freeGb: 42.5,
      loaded: true,
    });

    mockRpc.getOfflineDownloadsList.mockResolvedValueOnce({
      ok: true,
      items: "bad",
      disk: {},
    });
    await fetchOfflineDownloadsList(setDownloads);
    expect(setDownloads).toHaveBeenLastCalledWith({
      items: [],
      freeGb: null,
      loaded: true,
    });

    mockRpc.getOfflineDownloadsList.mockRejectedValueOnce(new Error("boom"));
    await fetchOfflineDownloadsList(setDownloads);

    const setCacheUsage = vi.fn();
    const setOutboxState = vi.fn();
    await fetchCacheAndOutbox(500, setCacheUsage, setOutboxState);
    expect(setCacheUsage).toHaveBeenCalledWith({ usedMb: 120, quotaMb: 500 });
    expect(setOutboxState).toHaveBeenCalledWith({
      pendingCount: 1,
      failedCount: 2,
      pending: [{ id: 1, mutation_type: "like", target_uri: "spotify:track:1", created_at: 100 }],
      failed: [{ id: 2, mutation_type: "unlike", target_uri: "spotify:track:2", last_error: "500" }],
    });

    mockRpc.getCacheUsage.mockRejectedValueOnce(new Error("cache fail"));
    mockRpc.getOfflineOutboxState.mockRejectedValueOnce(new Error("outbox fail"));
    await fetchCacheAndOutbox(500, setCacheUsage, setOutboxState);

    mockRpc.getCacheUsage.mockResolvedValueOnce({ ok: true });
    mockRpc.getOfflineOutboxState.mockResolvedValueOnce({});
    await fetchCacheAndOutbox(300, setCacheUsage, setOutboxState);
    expect(setCacheUsage).toHaveBeenLastCalledWith({ usedMb: 0, quotaMb: 300 });
    expect(setOutboxState).toHaveBeenLastCalledWith({
      pendingCount: 0,
      failedCount: 0,
      pending: [],
      failed: [],
    });
  });

  it("handles BulkDeleteConfirmModal and useEscapeAndRestoreFocus", () => {
    const outerBtn = document.createElement("button");
    document.body.appendChild(outerBtn);
    outerBtn.focus();

    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const { rerender, unmount } = render(
      <BulkDeleteConfirmModal count={4} isBusy={false} onCancel={onCancel} onConfirm={onConfirm} />,
    );

    expect(screen.getByText(/all 4 offline downloads/i)).toBeTruthy();
    fireEvent.click(screen.getByTestId("cancel-bulk-delete-btn"));
    fireEvent.click(screen.getByTestId("confirm-bulk-delete-btn"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);

    rerender(
      <BulkDeleteConfirmModal count={4} isBusy={true} onCancel={onCancel} onConfirm={onConfirm} />,
    );
    expect(screen.getByTestId("confirm-bulk-delete-btn").textContent).toBe("Removing...");
    expect((screen.getByTestId("cancel-bulk-delete-btn") as HTMLButtonElement).disabled).toBe(true);

    unmount();
    expect(document.activeElement).toBe(outerBtn);
    outerBtn.remove();
  });

  it("exercises useEscapeAndRestoreFocus hook rAF focus path", () => {
    const onCancel = vi.fn();
    let rafCb: FrameRequestCallback | null = null;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCb = cb;
      return 7;
    });
    const cancelRaf = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);

    const Harness = () => {
      const ref = React.useRef<HTMLDivElement | null>(null);
      useEscapeAndRestoreFocus(ref, onCancel);
      return (
        <div ref={ref}>
          <button type="button" data-testid="modal-focus-btn">
            Focus
          </button>
        </div>
      );
    };

    const { unmount } = render(<Harness />);
    expect(rafCb).toBeTruthy();
    act(() => {
      rafCb?.(0);
    });
    expect(document.activeElement).toBe(screen.getByTestId("modal-focus-btn"));

    unmount();
    expect(cancelRaf).toHaveBeenCalledWith(7);
  });

  it("exercises useOfflineOutboxActions for cache clear and outbox mutations", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const setCacheUsage = vi.fn();
    const setOutboxState = vi.fn();

    mockRpc.clearAllCache
      .mockResolvedValueOnce({ ok: true, cleared_entries: 9 })
      .mockResolvedValueOnce({ ok: false, error: "busy" })
      .mockRejectedValueOnce(new Error("boom"));
    mockRpc.replayOfflineMutations
      .mockResolvedValueOnce({ ok: true, replayed: 3 })
      .mockResolvedValueOnce({ ok: false, error: "sync err" })
      .mockRejectedValueOnce(new Error("sync throw"));
    mockRpc.clearOfflineOutbox
      .mockResolvedValueOnce({ ok: true, cleared: 2 })
      .mockResolvedValueOnce({ ok: false });
    mockRpc.dismissFailedOutboxItems
      .mockResolvedValueOnce({ ok: true, dismissed: 1 })
      .mockRejectedValueOnce(new Error("dismiss err"));

    const { result } = renderHook(() =>
      useOfflineOutboxActions({
        cacheQuotaMb: 500,
        setCacheUsage,
        setOutboxState,
        showToast,
        refreshStatus,
      }),
    );

    await act(async () => {
      await result.current.handleClearAllCache();
    });
    expect(mockRpc.clearAllCache).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalled();

    await act(async () => {
      await result.current.handleClearAllCache();
    });
    expect(showToast).toHaveBeenLastCalledWith("busy");

    await act(async () => {
      await result.current.handleClearAllCache();
    });
    expect(showToast).toHaveBeenLastCalledWith("Failed to clear cache");

    await act(async () => {
      await result.current.handleSyncNowOutbox();
    });
    expect(showToast).toHaveBeenLastCalledWith("Synced 3 offline change(s)");
    expect(refreshStatus).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.handleSyncNowOutbox();
    });
    expect(showToast).toHaveBeenLastCalledWith("sync err");

    await act(async () => {
      await result.current.handleSyncNowOutbox();
    });
    expect(showToast).toHaveBeenLastCalledWith("Failed to sync offline queue");

    await act(async () => {
      await result.current.handleClearOutbox();
    });
    expect(showToast).toHaveBeenLastCalledWith("Cleared 2 queued item(s)");

    await act(async () => {
      await result.current.handleClearOutbox();
    });
    expect(showToast).toHaveBeenLastCalledWith("Failed to clear offline queue");

    await act(async () => {
      await result.current.handleDismissFailedOutbox();
    });
    expect(showToast).toHaveBeenLastCalledWith("Dismissed 1 failed item(s)");

    await act(async () => {
      await result.current.handleDismissFailedOutbox();
    });
    expect(showToast).toHaveBeenLastCalledWith("Failed to dismiss failed items");
  });

  it("handles useSettingsEventListeners for all 6 event channels and cleanup", () => {
    const refreshStatus = vi.fn();
    const loadAudioSinks = vi.fn();
    const setLocalSettings = vi.fn();
    const setLiveResilienceStatus = vi.fn();
    const setLiveMprisStatus = vi.fn();
    const setLiveGameOverride = vi.fn();
    const setLiveEcoStatus = vi.fn();

    const { unmount } = renderHook(() =>
      useSettingsEventListeners({
        refreshStatus,
        loadAudioSinks,
        setLocalSettings,
        setLiveResilienceStatus,
        setLiveMprisStatus,
        setLiveGameOverride,
        setLiveEcoStatus,
      }),
    );

    act(() => {
      emitEvent("settings_changed", { dev_mode: true });
      emitEvent("dock_audio_switched", {});
      emitEvent("resilience_status", { healthy: true });
      emitEvent("mpris_status", { active: true });
      emitEvent("game_audio_override_changed", { active: true, app_id: 42, app_name: "Portal", eq_preset: "bass" });
      emitEvent("game_audio_override_changed", { active: false });
      emitEvent("eco_status_changed", { enabled: true });
    });

    expect(setLocalSettings).toHaveBeenCalledTimes(1);
    const updater = setLocalSettings.mock.calls[0][0] as (prev: Record<string, unknown>) => Record<string, unknown>;
    expect(updater({ a: 1 })).toEqual({ a: 1, dev_mode: true });
    expect(loadAudioSinks).toHaveBeenCalledTimes(1);
    expect(setLiveResilienceStatus).toHaveBeenCalledWith({ healthy: true });
    expect(setLiveMprisStatus).toHaveBeenCalledWith({ active: true });
    expect(setLiveGameOverride).toHaveBeenCalledWith({ app_id: 42, app_name: "Portal", eq_preset: "bass" });
    expect(setLiveGameOverride).toHaveBeenCalledWith(null);
    expect(setLiveEcoStatus).toHaveBeenCalledWith({ enabled: true });
    expect(refreshStatus).toHaveBeenCalledTimes(6);

    unmount();
    expect(mockRemoveEventListener).toHaveBeenCalledTimes(6);
  });

  it("renders deprecation banner, toggle row badge, and UI language card", () => {
    const warnings = [
      { category: "settings", key: "old_1", replacement: "new_1" },
      { category: "settings", key: "old_2" },
      { category: "settings", key: "old_3", replacement: "new_3" },
      { category: "settings", key: "old_4" },
      { category: "settings", key: "old_5" },
    ];
    const onToggle = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);

    render(
      <div>
        {renderDevDeprecationBanner({ warnings })}
        {renderToggleRowBadge({
          active: true,
          label: "Active Row",
          description: "Desc",
          onClick: onToggle,
        })}
        {renderToggleRowBadge({
          active: false,
          label: "Inactive Row",
          onClick: onToggle,
        })}
        {renderUiLanguageCard({
          t: mockT as never,
          currentUiLang: "auto",
          updateSetting,
        })}
      </div>,
    );

    expect(screen.getByTestId("dev-deprecation-banner").textContent).toContain("5 deprecated v1");
    expect(screen.getByTestId("dev-deprecation-banner").textContent).toContain("old_1 → new_1");
    expect(screen.getByTestId("dev-deprecation-banner").textContent).not.toContain("old_5");
    expect(screen.getByText("ON")).toBeTruthy();
    expect(screen.getByText("OFF")).toBeTruthy();

    fireEvent.click(screen.getByText("Active Row"));
    expect(onToggle).toHaveBeenCalledTimes(1);

    const select = screen.getByLabelText("settings.uiLanguage") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "en" } });
    expect(updateSetting).toHaveBeenCalledWith("ui_language", "en");
  });

  it("fetches deprecation warnings only in dev mode and handles rejection", async () => {
    const { result, rerender } = renderHook(
      ({ isDev }) => useDeprecationWarnings(isDev),
      { initialProps: { isDev: false } },
    );
    expect(result.current).toEqual([]);
    expect(mockRpc.getDeprecationWarnings).not.toHaveBeenCalled();

    mockRpc.getDeprecationWarnings.mockResolvedValueOnce({
      ok: true,
      warnings: [{ category: "api", key: "legacy_rpc", replacement: "new_rpc" }],
    });
    rerender({ isDev: true });
    await waitFor(() => {
      expect(result.current).toHaveLength(1);
    });

    mockRpc.getDeprecationWarnings.mockRejectedValueOnce(new Error("fail"));
    rerender({ isDev: false });
    expect(result.current).toEqual([]);
    rerender({ isDev: true });
    await waitFor(() => {
      expect(mockRpc.getDeprecationWarnings).toHaveBeenCalledTimes(2);
    });
  });

  it("exercises useSettingsTabController feature toggles, settings updates, and BT profiles", async () => {
    localStorage.setItem("DECKIFY_MENU_POSITION", "7");
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const onFeatureToggled = vi.fn();
    const initialFeatures: FeatureStatus[] = [
      { feature_id: "backup", label: "Backup", running: false, enabled: false, quarantined: true },
    ];

    mockRpc.setFeatureEnabled
      .mockResolvedValueOnce({ ok: false, error: "denied" })
      .mockResolvedValueOnce({ ok: true, status: { enabled: true } });
    mockRpc.getFeatureStatuses.mockRejectedValueOnce(new Error("statuses err"));

    mockRpc.setSetting
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("net err"));

    mockRpc.saveCurrentBtDeviceProfile
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("bt save err"));
    mockRpc.deleteBtAudioProfile
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("bt del err"));

    const status = makeBaseStatus();
    const { result } = renderHook(() =>
      useSettingsTabController({
        status,
        refreshStatus,
        showToast,
        featureStatuses: initialFeatures,
        onFeatureToggled,
      }),
    );

    expect(result.current.steamMenuPos).toBe(7);

    await act(async () => {
      await result.current.handleToggleFeature("backup", true);
    });
    expect(showToast).toHaveBeenLastCalledWith("denied");

    await act(async () => {
      await result.current.handleToggleFeature("backup", true);
    });
    expect(onFeatureToggled).toHaveBeenCalledWith([
      expect.objectContaining({ feature_id: "backup", enabled: true, quarantined: false }),
    ]);

    await act(async () => {
      await result.current.updateSetting("ha_enabled", true);
    });
    expect(result.current.localSettings.ha_enabled).toBe(true);
    expect(refreshStatus).toHaveBeenCalled();

    await act(async () => {
      await result.current.updateSetting("ha_enabled", "bad");
    });
    expect(showToast).toHaveBeenLastCalledWith("Failed to save setting — please try again.");
    expect(result.current.localSettings.ha_enabled).toBe(true);

    await act(async () => {
      await result.current.updateSetting("ha_enabled", false);
    });
    expect(showToast).toHaveBeenLastCalledWith("Failed to save setting — please try again.");

    await act(async () => {
      await result.current.handleSaveCurrentBtProfile("bluez_sink.1", "Sony XM5");
      await result.current.handleSaveCurrentBtProfile("bluez_sink.1", "Sony XM5");
      await result.current.handleSaveCurrentBtProfile("bluez_sink.1", "Sony XM5");
    });
    expect(showToast).toHaveBeenCalledWith("Saved Bluetooth profile: Sony XM5");
    expect(showToast).toHaveBeenCalledWith("Failed to save Bluetooth profile");

    await act(async () => {
      await result.current.handleDeleteBtProfile("bluez_sink");
      await result.current.handleDeleteBtProfile("bluez_sink");
      await result.current.handleDeleteBtProfile("bluez_sink");
    });
    expect(showToast).toHaveBeenCalledWith("Deleted Bluetooth profile: bluez_sink");
    expect(showToast).toHaveBeenCalledWith("Failed to delete Bluetooth profile");
  });
});

describe("SystemStorageCategory cards and entries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.getHaStatus.mockResolvedValue({
      ok: true,
      has_webhook_token: false,
      has_mqtt_credentials: false,
    });
    mockRpc.getAudioSinks.mockResolvedValue({ ok: true, sinks: [] });
    mockRpc.getBtAudioProfiles.mockResolvedValue({ ok: true, profiles: [] });
    mockRpc.getSpotifyClientAuthStatus.mockResolvedValue({
      ok: true,
      running: false,
      logged_in: false,
    });
    mockRpc.getDeprecationWarnings.mockResolvedValue({ ok: true, warnings: [] });
  });

  it("validates, adds, wakes, and removes Wake-on-LAN hosts", async () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const existingHost = {
      id: "h1",
      name: "Living Room PC",
      mac: "AA:BB:CC:DD:EE:FF",
      broadcast_ip: "192.168.1.255",
      port: 9,
    };

    const { rerender } = render(
      <WolSettingsCard hosts={[]} updateSetting={updateSetting} showToast={showToast} t={mockT as never} />,
    );

    expect(screen.getByText("wol.emptyHosts")).toBeTruthy();

    // Invalid mixed-separator MAC
    fireEvent.change(screen.getByLabelText("wol.macAddress"), { target: { value: "AA:BB-CC:DD:EE:FF" } });
    fireEvent.click(screen.getByTestId("settings-wol-add-btn"));
    expect(screen.getByTestId("settings-wol-mac-error")).toBeTruthy();
    expect(updateSetting).not.toHaveBeenCalled();

    // Valid MAC clears error and normalizes dashes to colons with fallback port 9
    fireEvent.change(screen.getByLabelText("wol.macAddress"), { target: { value: "aa-bb-cc-dd-ee-11" } });
    expect(screen.queryByTestId("settings-wol-mac-error")).toBeNull();
    fireEvent.change(screen.getByLabelText("wol.port"), { target: { value: "99999" } });
    fireEvent.click(screen.getByTestId("settings-wol-add-btn"));

    await waitFor(() => {
      expect(updateSetting).toHaveBeenCalledWith("wol_hosts", [
        expect.objectContaining({
          name: "AA-BB-CC-DD-EE-11",
          mac: "AA:BB:CC:DD:EE:11",
          broadcast_ip: "255.255.255.255",
          port: 9,
        }),
      ]);
    });

    // Wake and remove existing host
    rerender(
      <WolSettingsCard
        hosts={[existingHost]}
        updateSetting={updateSetting}
        showToast={showToast}
        t={mockT as never}
      />,
    );

    mockRpc.sendWolPacket
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "no route" })
      .mockRejectedValueOnce(new Error("socket fail"));

    fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith('wol.wakeSent:{"name":"Living Room PC"}');
    });

    fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("no route");
    });

    fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith("Failed to wake Living Room PC");
    });

    fireEvent.click(screen.getByTestId("settings-wol-remove-h1"));
    await waitFor(() => {
      expect(updateSetting).toHaveBeenCalledWith("wol_hosts", []);
    });
  });

  it("handles HaEmitterSettingsCard toggles, fields, secrets, and test emit", async () => {
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();

    mockRpc.getHaStatus.mockResolvedValueOnce({
      ok: true,
      has_webhook_token: true,
      has_mqtt_credentials: false,
    });
    mockRpc.saveHaSecrets
      .mockResolvedValueOnce({ ok: true, has_webhook_token: true, has_mqtt_credentials: true })
      .mockResolvedValueOnce({ ok: false, error: "save failed" })
      .mockRejectedValueOnce(new Error("save boom"));
    mockRpc.clearHaSecrets
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "clear failed" })
      .mockRejectedValueOnce(new Error("clear boom"));
    mockRpc.testHaEmit
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "bad host" })
      .mockRejectedValueOnce(new Error("timeout"));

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
        showToast={showToast}
        t={mockT as never}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("settings-ha-webhook-secret-status").textContent).toContain("Set");
    });

    fireEvent.click(screen.getByLabelText("haEmitter.enableLabel"));
    fireEvent.change(screen.getByLabelText("haEmitter.webhookUrl"), { target: { value: "http://ha.local" } });
    fireEvent.change(screen.getByLabelText("haEmitter.mqttHost"), { target: { value: "127.0.0.1" } });
    fireEvent.change(screen.getByLabelText("haEmitter.mqttPort"), { target: { value: "1884" } });
    fireEvent.change(screen.getByLabelText("haEmitter.mqttPort"), { target: { value: "70000" } });
    fireEvent.change(screen.getByLabelText("haEmitter.mqttTopic"), { target: { value: "custom/topic" } });
    fireEvent.click(screen.getByLabelText("haEmitter.allowNonLocal"));
    fireEvent.click(screen.getByLabelText("haEmitter.privacyRedact"));

    expect(updateSetting).toHaveBeenCalledWith("ha_enabled", true);
    expect(updateSetting).toHaveBeenCalledWith("ha_webhook_url", "http://ha.local");
    expect(updateSetting).toHaveBeenCalledWith("ha_mqtt_host", "127.0.0.1");
    expect(updateSetting).toHaveBeenCalledWith("ha_mqtt_port", 1884);
    expect(updateSetting).not.toHaveBeenCalledWith("ha_mqtt_port", 70000);
    expect(updateSetting).toHaveBeenCalledWith("ha_mqtt_topic", "custom/topic");
    expect(updateSetting).toHaveBeenCalledWith("ha_allow_non_local", true);
    expect(updateSetting).toHaveBeenCalledWith("ha_privacy_redact", true);

    fireEvent.change(screen.getByTestId("settings-ha-webhook-token-input"), { target: { value: "tok1" } });
    fireEvent.change(screen.getByTestId("settings-ha-mqtt-username-input"), { target: { value: "user1" } });
    fireEvent.change(screen.getByTestId("settings-ha-mqtt-password-input"), { target: { value: "pass1" } });
    fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
    await waitFor(() => {
      expect(mockRpc.saveHaSecrets).toHaveBeenCalledWith("tok1", "user1", "pass1");
      expect(screen.getByTestId("settings-ha-mqtt-secret-status").textContent).toContain("Set");
    });

    fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith("save failed"));

    fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith("Failed to save credentials"));

    fireEvent.click(screen.getByTestId("settings-ha-clear-secrets-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("settings-ha-webhook-secret-status").textContent).toContain("Not set");
    });

    fireEvent.click(screen.getByTestId("settings-ha-clear-secrets-btn"));
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith("clear failed"));

    fireEvent.click(screen.getByTestId("settings-ha-clear-secrets-btn"));
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith("Failed to clear credentials"));

    fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
    await waitFor(() => expect(screen.getByTestId("settings-ha-test-result").textContent).toBe("haEmitter.testOk"));

    fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("settings-ha-test-result").textContent).toContain("bad host"),
    );

    fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("settings-ha-test-result").textContent).toContain("timeout"),
    );
  });

  it("builds system storage entries conditionally for dev warnings and backup feature", () => {
    const status = makeBaseStatus({
      settings: {
        wol_hosts: [null, { mac: "  " }, { mac: "AA:BB:CC:DD:EE:01" }],
      } as unknown as StatusResponse["settings"],
    });
    const baseStatus = makeBaseStatus();
    const refreshStatus = vi.fn();
    const showToast = vi.fn();
    const featureStatuses: FeatureStatus[] = [
      { feature_id: "backup", label: "Backup", running: false, enabled: false, quarantined: false },
    ];
    const props: SettingsTabProps = { status: baseStatus, refreshStatus, showToast };
    const controller = renderHook(() =>
      useSettingsTabController({
        status,
        refreshStatus,
        showToast,
        featureStatuses,
      }),
    ).result.current;

    const entriesWithoutBackup = buildSystemStorageEntries({
      props,
      status: baseStatus,
      c: { ...controller, isDevMode: true, deprecationWarnings: [{ category: "c", key: "k" }] },
      t: mockT as never,
      showToast,
      refreshStatus,
    });
    expect(entriesWithoutBackup.some((e) => e.id === "system-dev-deprecation")).toBe(true);
    expect(entriesWithoutBackup.some((e) => e.id === "system-backup")).toBe(false);

    const { container } = render(
      <SystemStorageCategory
        props={props}
        status={baseStatus}
        c={{
          ...controller,
          effectiveFeatureStatuses: [{ feature_id: "backup", label: "Backup", running: true, enabled: true, quarantined: false }],
        }}
        t={mockT as never}
        showToast={showToast}
        refreshStatus={refreshStatus}
      />,
    );
    expect(container.querySelector('[data-testid="backup-manager-card"]')).toBeTruthy();
  });
});

describe("BackupManagerCard and helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("reads and writes valid steam menu positions and formats backup metadata", () => {
    expect(readSteamMenuPositionFromStorage()).toBeNull();
    expect(writeSteamMenuPositionToStorage(0)).toBe(false);
    expect(writeSteamMenuPositionToStorage(10)).toBe(false);
    expect(writeSteamMenuPositionToStorage("abc")).toBe(false);
    expect(writeSteamMenuPositionToStorage("4")).toBe(true);
    expect(readSteamMenuPositionFromStorage()).toBe(4);
    expect(writeSteamMenuPositionToStorage(9)).toBe(true);
    expect(readSteamMenuPositionFromStorage()).toBe(9);

    expect(formatBackupSummary()).toBe("0 game profiles · 0 pinned · 0 lyric offsets · 0.0h");
    expect(formatBackupSummary({ game_profiles: 2, pinned_playlists: 3, lyric_offsets: 4, listening_hours: 1.25 })).toBe(
      "2 game profiles · 3 pinned · 4 lyric offsets · 1.3h",
    );
    expect(formatBackupTimestamp()).toBe("Unknown date");
    expect(formatBackupTimestamp("not-a-date")).toBe("not-a-date");
    expect(formatBackupTimestamp("2026-01-15T10:30:00Z")).toContain("2026");
  });

  it("handles RestoreBackupConfirmModal for loading, integrity warning, and layout diff", () => {
    const backup = makeBackupEntry();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    const { rerender } = render(
      <RestoreBackupConfirmModal
        backup={backup}
        preview={null}
        previewLoading={true}
        isBusy={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText(/loading/i)).toBeTruthy();
    expect((screen.getByTestId("merge-restore-backup-btn") as HTMLButtonElement).disabled).toBe(true);

    // Integrity warning blocks merge/replace until user clicks "import anyway"
    const warnPreview: ProfileBackupPreviewResult = {
      ok: true,
      checksum_valid: false,
      source_device: "Deck",
      schema_version: 2,
      summary: { profiles: 1, pinned: 2, offsets: 3, stats_hours: 4.2 },
      diff: { added_profiles: 1, updated_profiles: 0, added_pinned: 2, added_offsets: 1, updated_offsets: 1 },
    };
    rerender(
      <RestoreBackupConfirmModal
        backup={backup}
        preview={warnPreview}
        previewLoading={false}
        isBusy={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByTestId("backup-integrity-warning")).toBeTruthy();
    fireEvent.click(screen.getByTestId("import-anyway-backup-btn"));
    fireEvent.click(screen.getByTestId("replace-restore-backup-btn"));
    expect(onConfirm).toHaveBeenCalledWith("replace", true);

    // Layout scope preview with diff table, UI state, and protected keys
    const layoutPreview: ProfileBackupPreviewResult = {
      ok: true,
      scope: "layout",
      checksum_valid: true,
      changed_layout_keys: [
        { key: "k_undef", current: undefined, incoming: "on" },
        { key: "k_null", current: null, incoming: 42 },
        { key: "k_bool", current: false, incoming: true },
        { key: "k_obj", current: { a: 1 }, incoming: { a: 2 } },
      ],
      protected_local_keys: ["audio_sink", "token"],
      ui_state: { steam_menu_position: 6 },
    };
    rerender(
      <RestoreBackupConfirmModal
        backup={backup}
        preview={layoutPreview}
        previewLoading={false}
        isBusy={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByTestId("layout-preview-diff-table")).toBeTruthy();
    expect(screen.getByTestId("layout-preview-ui-state").textContent).toContain("6");
    expect(screen.getByTestId("layout-preview-protected-keys").textContent).toContain("audio_sink, token");
    fireEvent.click(screen.getByTestId("confirm-apply-layout-btn"));
    expect(onConfirm).toHaveBeenLastCalledWith("merge", false);

    // Layout preview with no changes
    rerender(
      <RestoreBackupConfirmModal
        backup={backup}
        preview={{ ok: true, scope: "layout", changed_layout_keys: [] }}
        previewLoading={false}
        isBusy={true}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText("No layout differences detected.")).toBeTruthy();
    expect(screen.getByTestId("confirm-apply-layout-btn").textContent).toBe("Applying...");
  });

  it("handles DeleteBackupConfirmModal busy and action states", () => {
    const backup = makeBackupEntry();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const { rerender } = render(
      <DeleteBackupConfirmModal backup={backup} isBusy={false} onCancel={onCancel} onConfirm={onConfirm} />,
    );
    fireEvent.click(screen.getByTestId("cancel-delete-backup-btn"));
    fireEvent.click(screen.getByTestId("confirm-delete-backup-btn"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <DeleteBackupConfirmModal backup={backup} isBusy={true} onCancel={onCancel} onConfirm={onConfirm} />,
    );
    expect(screen.getByTestId("confirm-delete-backup-btn").textContent).toBe("Deleting...");
  });

  it("exercises BackupManagerCard create, restore, delete, source toggle, and error banners", async () => {
    const refreshStatus = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();
    const entry = makeBackupEntry();

    mockRpc.listProfileBackups
      .mockResolvedValueOnce({ ok: true, backups: [] })
      .mockResolvedValueOnce({ ok: true, backups: [entry] })
      .mockResolvedValueOnce({ ok: true, backups: [entry] })
      .mockResolvedValueOnce({ ok: false, error: "list failed" });

    mockRpc.createProfileBackup
      .mockResolvedValueOnce({ ok: true, filename: "layout-1.json" })
      .mockResolvedValueOnce({ ok: false, error: "disk full" })
      .mockRejectedValueOnce(new Error("create throw"));

    mockRpc.previewProfileBackup.mockResolvedValueOnce({
      ok: true,
      scope: "full",
      checksum_valid: true,
      summary: { profiles: 2, pinned: 3, offsets: 1, stats_hours: 12.5 },
    });

    mockRpc.restoreProfileBackup.mockResolvedValueOnce({
      ok: true,
      warnings: ["Minor schema mismatch"],
      applied_ui_state: { steam_menu_position: 3 },
    });

    mockRpc.deleteProfileBackup
      .mockResolvedValueOnce({ ok: false, error: "locked" })
      .mockResolvedValueOnce({ ok: true });

    localStorage.setItem("DECKIFY_MENU_POSITION", "5");

    render(<BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />);

    await waitFor(() => {
      expect(screen.getByTestId("backup-empty-state")).toBeTruthy();
    });

    // Switch to layout mode and create backup
    fireEvent.click(screen.getByTestId("backup-mode-layout-btn"));
    fireEvent.click(screen.getByTestId("create-backup-btn"));
    await waitFor(() => {
      expect(mockRpc.createProfileBackup).toHaveBeenCalledWith("backups", "layout", { steam_menu_position: 5 });
      expect(screen.getByTestId(`backup-row-${entry.filename}`)).toBeTruthy();
    });

    // Create backup error branches
    fireEvent.click(screen.getByTestId("backup-mode-full-btn"));
    fireEvent.click(screen.getByTestId("create-backup-btn"));
    await waitFor(() => expect(screen.getByTestId("backup-error-banner").textContent).toBe("disk full"));

    fireEvent.click(screen.getByTestId("create-backup-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("backup-error-banner").textContent).toContain("Backup action failed"),
    );

    // Restore backup with warning banner and applied_ui_state persistence
    fireEvent.click(screen.getByTestId(`restore-backup-btn-${entry.filename}`));
    await waitFor(() => expect(screen.getByTestId("merge-restore-backup-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("merge-restore-backup-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("backup-warning-banner").textContent).toBe("Minor schema mismatch");
      expect(readSteamMenuPositionFromStorage()).toBe(3);
      expect(refreshStatus).toHaveBeenCalled();
    });

    // Delete backup failure then success
    fireEvent.click(screen.getByTestId(`delete-backup-btn-${entry.filename}`));
    fireEvent.click(screen.getByTestId("confirm-delete-backup-btn"));
    await waitFor(() => expect(screen.getByTestId("backup-error-banner").textContent).toBe("locked"));

    fireEvent.click(screen.getByTestId("confirm-delete-backup-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(`Deleted ${entry.filename}`));

    // Switch source to downloads triggers list error banner
    fireEvent.click(screen.getByTestId("backup-source-downloads-btn"));
    await waitFor(() => expect(screen.getByTestId("backup-error-banner").textContent).toBe("list failed"));
  });
});
