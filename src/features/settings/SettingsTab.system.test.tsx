import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  restoreBookmark: vi.fn().mockResolvedValue({ ok: true }),
  dismissBookmark: vi.fn().mockResolvedValue({ ok: true }),
  getStorageUsage: vi.fn().mockResolvedValue({
    ok: true,
    image_cache: { bytes: 1024 * 1024 * 12, files: 42, path: "/home/deck/.cache/deckify/images" },
    lyrics_cache: { bytes: 1024 * 256, files: 8, path: "/home/deck/.cache/deckify/lyrics" },
    spotify_cache: { bytes: 1024 * 1024 * 120, files: 300, path: "/home/deck/.var/app/com.spotify.Client/cache/spotify" },
    offline_summary: { bytes: 1024 * 1024 * 50, count: 10 },
    disk: { free_bytes: 1024 ** 3 * 25, total_bytes: 1024 ** 3 * 512, path: "/home/deck" },
  }),
  getDeckyHealth: vi.fn().mockResolvedValue({
    ok: true,
    decky_version: "3.1.0",
    plugin_runtime_ok: true,
    cef_cdp_reachable: true,
    cef_port: 9229,
  }),
  sendWolPacket: vi.fn().mockResolvedValue({ ok: true }),
  saveHaSecrets: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: true, has_mqtt_credentials: true }),
  clearHaSecrets: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false }),
  testHaEmit: vi.fn().mockResolvedValue({ ok: true }),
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
  listProfileBackups: vi.fn().mockResolvedValue({ ok: true, backups: [] }),
  createProfileBackup: vi.fn().mockResolvedValue({ ok: true, filename: "deckify-backup-20261202-120000.json" }),
  addEventListener: vi.fn(() => "listener-token"),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    restoreBookmark: mocks.restoreBookmark,
    dismissBookmark: mocks.dismissBookmark,
    getStorageUsage: mocks.getStorageUsage,
    clearImageCache: vi.fn().mockResolvedValue({ ok: true, freed_bytes: 0 }),
    clearSpotifyCache: vi.fn().mockResolvedValue({ ok: true, freed_bytes: 0 }),
    clearLyricsCache: vi.fn().mockResolvedValue({ ok: true, deleted: 0 }),
    clearAllCache: vi.fn().mockResolvedValue({ ok: true, freed_bytes: 0 }),
    getDeckyHealth: mocks.getDeckyHealth,
    sendWolPacket: mocks.sendWolPacket,
    saveHaSecrets: mocks.saveHaSecrets,
    clearHaSecrets: mocks.clearHaSecrets,
    getHaStatus: vi.fn().mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false }),
    testHaEmit: mocks.testHaEmit,
    getSafeModeStatus: vi.fn().mockResolvedValue({ ok: true, safe_mode_active: false, has_snapshot: false, snapshot_features: {}, quarantined_features: [] }),
    runSafeModeDiagnostics: mocks.runSafeModeDiagnostics,
    activateSafeMode: vi.fn().mockResolvedValue({ ok: true, safe_mode_active: true }),
    restoreSafeModeSnapshot: vi.fn().mockResolvedValue({ ok: true, safe_mode_active: false }),
    listProfileBackups: mocks.listProfileBackups,
    createProfileBackup: mocks.createProfileBackup,
    restoreProfileBackup: vi.fn().mockResolvedValue({ ok: true, mode: "merge", warnings: [] }),
    deleteProfileBackup: vi.fn().mockResolvedValue({ ok: true }),
    previewProfileBackup: vi.fn().mockResolvedValue({ ok: true, scope: "layout", filename: "", checksum_valid: true, changed_layout_keys: [], protected_local_keys: [], ui_state: {} }),
    getSpotifyFlatpakStatus: vi.fn().mockResolvedValue({ ok: true, state: "idle", installed: false, scope: "none", flatpak_available: true, running: false }),
    startSpotifyFlatpakInstall: vi.fn().mockResolvedValue({ ok: true }),
    cancelSpotifyFlatpakInstall: vi.fn().mockResolvedValue({ ok: true }),
    listAudioSinks: vi.fn().mockResolvedValue({ ok: true, sinks: [] }),
    getDeprecationWarnings: vi.fn().mockResolvedValue({ ok: true, warnings: [] }),
    getEqPresets: vi.fn().mockResolvedValue({ ok: true, presets: [] }),
    getEcoStatus: vi.fn().mockResolvedValue({ ok: true, animations_suspended: false }),
    getDockStatus: vi.fn().mockResolvedValue({ ok: true }),
    getMprisStatus: vi.fn().mockResolvedValue({ ok: true }),
    getBluetoothProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: [] }),
    getOfflineDownloadsList: vi.fn().mockResolvedValue({ ok: true, items: [], disk: { free_gb: 24.5, min_free_gb: 3.0 } }),
  },
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: (...args: unknown[]) => (mocks.addEventListener as (...a: unknown[]) => unknown)(...args),
  removeEventListener: (...args: unknown[]) => (mocks.removeEventListener as (...a: unknown[]) => unknown)(...args),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import {
  renderSettingsCategory,
  createSettingsStatus,
} from "../../test/settingsRenderHelper";
import { StorageDashboardCard, StorageClearConfirmModal } from "./StorageDashboardCard";
import { DeckyHealthRow } from "./DeckyHealthRow";
import { WolSettingsCard, HaEmitterSettingsCard } from "./SystemStorageCategory";
import { SafeModeRecoveryCard } from "./SafeModeRecoveryCard";
import {
  BackupManagerCard,
  RestoreBackupConfirmModal,
  DeleteBackupConfirmModal,
} from "./BackupManagerCard";
import { setUiLanguage } from "../../i18n";

beforeEach(() => {
  vi.clearAllMocks();
  setUiLanguage("en");
});

describe("SettingsTab - System, Storage, Resilience, MPRIS2, WoL, HA, SafeMode & Backups", () => {
  it("renders Playback Resilience toggles and restores/dismisses held bookmarks", async () => {
    renderSettingsCategory({
      category: "system_storage",
      status: createSettingsStatus({
        resilience_status: {
          polling_mode: "onevent",
          onevent_healthy: true,
          held_bookmark: { track_name: "Song A", artist_name: "Artist A", position_ms: 42000 },
          held_reason: "remote_active",
        } as unknown as import("../../contracts/types").StatusResponse["resilience_status"],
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
        } as unknown as import("../../contracts/types").StatusResponse["resilience_status"],
      }),
    });
    fireEvent.click(screen.getByRole("button", { name: /Dismiss/i }));
    await waitFor(() => {
      expect(mocks.dismissBookmark).toHaveBeenCalledTimes(1);
    });
  });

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
          backup={{ filename: "deckify-layout-20261214.json", created_at: "2026-12-14T12:00:00Z" } as unknown as Parameters<typeof RestoreBackupConfirmModal>[0]["backup"]}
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
          backup={{ filename: "old-backup.json", created_at: "2026-12-01T10:00:00Z" } as unknown as Parameters<typeof DeleteBackupConfirmModal>[0]["backup"]}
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

  it("ignores non-Escape keydown events in backup confirmation modals", () => {
    const onCancel = vi.fn();
    render(
      <DeleteBackupConfirmModal
        backup={{ filename: "keep-open.json", created_at: "2026-12-01T10:00:00Z" } as unknown as Parameters<typeof DeleteBackupConfirmModal>[0]["backup"]}
        isBusy={false}
        onCancel={onCancel}
        onConfirm={vi.fn()}
      />,
    );
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onCancel).not.toHaveBeenCalled();
  });
});
