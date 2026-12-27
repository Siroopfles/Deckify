import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { FeatureStatus, StatusResponse } from "../../contracts/types";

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

const mockT = (key: string, params?: Record<string, string>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

function emitEvent(name: string, payload: unknown) {
  const listeners = mockEventListeners.get(name);
  if (!listeners) return;
  for (const cb of Array.from(listeners)) {
    cb(payload);
  }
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

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onCancel).toHaveBeenCalledTimes(1);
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

    mockRpc.setFeatureEnabled.mockResolvedValueOnce({ ok: true });
    mockRpc.getFeatureStatuses.mockResolvedValueOnce([]);
    await act(async () => {
      await result.current.handleToggleFeature("backup", false);
    });
    expect(onFeatureToggled).toHaveBeenLastCalledWith([
      expect.objectContaining({ feature_id: "backup", enabled: false, quarantined: false }),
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

