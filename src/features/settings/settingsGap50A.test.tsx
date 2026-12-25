import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  // Backup
  listProfileBackups: vi.fn(),
  createProfileBackup: vi.fn(),
  previewProfileBackup: vi.fn(),
  restoreProfileBackup: vi.fn(),
  deleteProfileBackup: vi.fn(),
  // Safe Mode
  getSafeModeStatus: vi.fn(),
  runSafeModeDiagnostics: vi.fn(),
  activateSafeMode: vi.fn(),
  restoreSafeModeSnapshot: vi.fn(),
  // Storage
  getStorageUsage: vi.fn(),
  clearImageCache: vi.fn(),
  clearLyricsCache: vi.fn(),
  clearSpotifyCache: vi.fn(),
  clearAllCache: vi.fn(),
  deleteVoiceModel: vi.fn(),
  // WoL & HA
  sendWolPacket: vi.fn(),
  getHaStatus: vi.fn(),
  saveHaSecrets: vi.fn(),
  clearHaSecrets: vi.fn(),
  testHaEmit: vi.fn(),
  // Accounts
  getProfiles: vi.fn(),
  getSteamUsers: vi.fn(),
  switchProfile: vi.fn(),
  linkProfileToSteamUser: vi.fn(),
  renameProfile: vi.fn(),
  removeProfile: vi.fn(),
  startOAuth: vi.fn(),
  // Events
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    listProfileBackups: mocks.listProfileBackups,
    createProfileBackup: mocks.createProfileBackup,
    previewProfileBackup: mocks.previewProfileBackup,
    restoreProfileBackup: mocks.restoreProfileBackup,
    deleteProfileBackup: mocks.deleteProfileBackup,
    getSafeModeStatus: mocks.getSafeModeStatus,
    runSafeModeDiagnostics: mocks.runSafeModeDiagnostics,
    activateSafeMode: mocks.activateSafeMode,
    restoreSafeModeSnapshot: mocks.restoreSafeModeSnapshot,
    getStorageUsage: mocks.getStorageUsage,
    clearImageCache: mocks.clearImageCache,
    clearLyricsCache: mocks.clearLyricsCache,
    clearSpotifyCache: mocks.clearSpotifyCache,
    clearAllCache: mocks.clearAllCache,
    deleteVoiceModel: mocks.deleteVoiceModel,
    sendWolPacket: mocks.sendWolPacket,
    getHaStatus: mocks.getHaStatus,
    saveHaSecrets: mocks.saveHaSecrets,
    clearHaSecrets: mocks.clearHaSecrets,
    testHaEmit: mocks.testHaEmit,
    getProfiles: mocks.getProfiles,
    getSteamUsers: mocks.getSteamUsers,
    switchProfile: mocks.switchProfile,
    linkProfileToSteamUser: mocks.linkProfileToSteamUser,
    renameProfile: mocks.renameProfile,
    removeProfile: mocks.removeProfile,
    startOAuth: mocks.startOAuth,
  },
}));

const eventHandlers = new Map<string, (...args: unknown[]) => void>();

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
  BackupManagerCard,
  RestoreBackupConfirmModal,
  DeleteBackupConfirmModal,
  formatBackupSummary,
  formatBackupTimestamp,
  readSteamMenuPositionFromStorage,
  writeSteamMenuPositionToStorage,
  type ProfileBackupPreviewResult,
} from "./BackupManagerCard";
import { SafeModeRecoveryCard } from "./SafeModeRecoveryCard";
import {
  StorageDashboardCard,
  formatStorageBytes,
  normalizeVoiceModelId,
} from "./StorageDashboardCard";
import { WolSettingsCard, HaEmitterSettingsCard } from "./SystemStorageCategory";
import { AccountsCard } from "./AccountsCard";
import { setUiLanguage } from "../../i18n";
import type { ProfileBackupEntry, FeatureStatus } from "../../contracts/types";

const sampleBackup: ProfileBackupEntry = {
  filename: "backup-1.json",
  created_at: "2026-12-01T10:30:00Z",
  size_bytes: 2048,
  summary: { game_profiles: 3, pinned_playlists: 2, lyric_offsets: 4, listening_hours: 12.5 },
};

const sampleFeatureStatuses: FeatureStatus[] = [
  { feature_id: "stats", label: "Stats", enabled: true, running: true, quarantined: false },
  { feature_id: "spectrum", label: "Spectrum", enabled: false, running: false, quarantined: true },
  { feature_id: "eco", label: "Eco", enabled: false, running: false, quarantined: false },
];

beforeEach(() => {
  vi.clearAllMocks();
  eventHandlers.clear();
  window.localStorage.clear();
  setUiLanguage("en");
  mocks.listProfileBackups.mockResolvedValue({ ok: true, backups: [sampleBackup] });
  mocks.createProfileBackup.mockResolvedValue({ ok: true, filename: "new-backup.json" });
  mocks.previewProfileBackup.mockResolvedValue({
    ok: true,
    scope: "full",
    source_device: "Deck",
    schema_version: 2,
    checksum_valid: true,
    summary: { profiles: 3, pinned: 2, offsets: 4, stats_hours: 12.5 },
    diff: { added_profiles: 1, updated_profiles: 2, added_pinned: 1, added_offsets: 1, updated_offsets: 0 },
  });
  mocks.restoreProfileBackup.mockResolvedValue({ ok: true, warnings: [] });
  mocks.deleteProfileBackup.mockResolvedValue({ ok: true });
  mocks.getSafeModeStatus.mockResolvedValue({ ok: true, safe_mode_active: false, has_snapshot: false });
  mocks.runSafeModeDiagnostics.mockResolvedValue({ ok: true, checks: [], failing_features: [] });
  mocks.activateSafeMode.mockResolvedValue({ ok: true });
  mocks.restoreSafeModeSnapshot.mockResolvedValue({ ok: true });
  mocks.getStorageUsage.mockResolvedValue({
    ok: true,
    image_cache: { bytes: 2 * 1024 ** 2, files: 5 },
    lyrics_cache: { bytes: 4096, files: 2 },
    spotify_cache: { bytes: 2 * 1024 ** 3, files: 10 },
    offline_summary: { bytes: 512, count: 1 },
    voice_models: { bytes: 1024 * 1024, files: 1, models: [{ id: "ggml-tiny.bin", bytes: 1024 * 1024 }, { id: "unknown" }] },
    disk: { free_bytes: 10 * 1024 ** 3, total_bytes: 100 * 1024 ** 3 },
    profiles_breakdown: [
      { profile_id: "p1", label: "Alice", bytes: 1024 * 100 },
      { profile_id: "p2", label: "Bob", bytes: 1024 * 50 },
    ],
  });
  mocks.clearImageCache.mockResolvedValue({ ok: true, freed_bytes: 2048 });
  mocks.clearLyricsCache.mockResolvedValue({ ok: false, freed_bytes: 0 });
  mocks.clearSpotifyCache.mockResolvedValue({ ok: true, freed_bytes: 4096 });
  mocks.clearAllCache.mockRejectedValue(new Error("boom"));
  mocks.deleteVoiceModel.mockResolvedValue({ ok: true, freed_bytes: 1024 });
  mocks.sendWolPacket.mockResolvedValue({ ok: true });
  mocks.getHaStatus.mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false });
  mocks.saveHaSecrets.mockResolvedValue({ ok: true, has_webhook_token: true, has_mqtt_credentials: true });
  mocks.clearHaSecrets.mockResolvedValue({ ok: true, has_webhook_token: false, has_mqtt_credentials: false });
  mocks.testHaEmit.mockResolvedValue({ ok: true });
  mocks.getProfiles.mockResolvedValue({
    ok: true,
    active_profile_id: "p1",
    max_profiles: 2,
    profiles: [
      { profile_id: "p1", spotify_user_id: "alice_id", display_name: "Alice", nickname: "Ali", linked_steam_id64: "s1", linked_steam_name: "SteamOne" },
      { profile_id: "p2", spotify_user_id: "bob_id", display_name: "Bob" },
    ],
  });
  mocks.getSteamUsers.mockResolvedValue({
    ok: true,
    users: [
      { steam_id64: "s1", persona_name: "SteamOne", account_name: "steam1" },
      { steam_id64: "s2", display_name: "SteamTwo" },
    ],
  });
  mocks.switchProfile.mockResolvedValue({ ok: true });
  mocks.linkProfileToSteamUser.mockResolvedValue({ ok: true, unlinked_profile_id: "p1" });
  mocks.renameProfile.mockResolvedValue({ ok: true });
  mocks.removeProfile.mockResolvedValue({ ok: true });
  mocks.startOAuth.mockResolvedValue({ ok: true, landing_url: "https://auth.example/qr" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("BackupManagerCard helpers and flows", () => {
  it("handles menu position storage helpers and backup formatters", () => {
    expect(readSteamMenuPositionFromStorage()).toBeNull();
    expect(writeSteamMenuPositionToStorage(0)).toBe(false);
    expect(writeSteamMenuPositionToStorage("12")).toBe(false);
    expect(writeSteamMenuPositionToStorage("3")).toBe(true);
    expect(readSteamMenuPositionFromStorage()).toBe(3);
    expect(writeSteamMenuPositionToStorage(7)).toBe(true);
    expect(readSteamMenuPositionFromStorage()).toBe(7);

    expect(formatBackupSummary()).toContain("0 game profiles");
    expect(formatBackupTimestamp()).toBe("Unknown date");
    expect(formatBackupTimestamp("not-a-date")).toBe("not-a-date");
    expect(formatBackupTimestamp("2026-12-01T10:30:00Z")).toContain("2026");
  });

  it("creates full and layout backups, handles errors, and switches sources", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    writeSteamMenuPositionToStorage(4);
    render(<BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />);

    await waitFor(() => expect(screen.getByTestId("backup-row-backup-1.json")).toBeTruthy());

    fireEvent.click(screen.getByTestId("backup-mode-layout-btn"));
    fireEvent.click(screen.getByTestId("create-backup-btn"));
    await waitFor(() => expect(mocks.createProfileBackup).toHaveBeenCalledWith("backups", "layout", { steam_menu_position: 4 }));

    mocks.createProfileBackup.mockResolvedValueOnce({ ok: false, error: "disk full" });
    fireEvent.click(screen.getByTestId("backup-mode-full-btn"));
    fireEvent.click(screen.getByTestId("create-backup-btn"));
    await waitFor(() => expect(screen.getByTestId("backup-error-banner").textContent).toContain("disk full"));

    mocks.createProfileBackup.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(screen.getByTestId("create-backup-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());

    mocks.listProfileBackups.mockResolvedValueOnce({ ok: false, error: "cant list" });
    fireEvent.click(screen.getByTestId("backup-source-downloads-btn"));
    await waitFor(() => expect(screen.getByTestId("backup-error-banner").textContent).toContain("cant list"));

    mocks.listProfileBackups.mockRejectedValueOnce(new Error("io"));
    fireEvent.click(screen.getByTestId("backup-source-backups-btn"));
    await waitFor(() => expect(screen.getByTestId("backup-error-banner")).toBeTruthy());
  });

  it("restores with preview/warnings, handles integrity override, deletes, and handles Escape", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    mocks.restoreProfileBackup.mockResolvedValueOnce({
      ok: true,
      warnings: ["Minor mismatch"],
      applied_ui_state: { steam_menu_position: 5 },
    });
    render(<BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />);
    await waitFor(() => expect(screen.getByTestId("restore-backup-btn-backup-1.json")).toBeTruthy());

    fireEvent.click(screen.getByTestId("restore-backup-btn-backup-1.json"));
    await waitFor(() => expect(screen.getByTestId("merge-restore-backup-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("merge-restore-backup-btn"));
    await waitFor(() => expect(screen.getByTestId("backup-warning-banner").textContent).toContain("Minor mismatch"));
    expect(readSteamMenuPositionFromStorage()).toBe(5);

    // Delete flow (error then success)
    fireEvent.click(screen.getByTestId("delete-backup-btn-backup-1.json"));
    expect(screen.getByTestId("delete-backup-confirm-modal")).toBeTruthy();
    mocks.deleteProfileBackup.mockResolvedValueOnce({ ok: false, error: "locked" });
    fireEvent.click(screen.getByTestId("confirm-delete-backup-btn"));
    await waitFor(() => expect(screen.getByTestId("backup-error-banner").textContent).toContain("locked"));

    mocks.deleteProfileBackup.mockRejectedValueOnce(new Error("fs"));
    fireEvent.click(screen.getByTestId("confirm-delete-backup-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());

    mocks.deleteProfileBackup.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByTestId("confirm-delete-backup-btn"));
    await waitFor(() => expect(screen.queryByTestId("delete-backup-confirm-modal")).toBeNull());

    // Restore error branch
    mocks.previewProfileBackup.mockRejectedValueOnce(new Error("bad preview"));
    fireEvent.click(screen.getByTestId("restore-backup-btn-backup-1.json"));
    await waitFor(() => expect(screen.getByTestId("replace-restore-backup-btn")).toBeTruthy());
    mocks.restoreProfileBackup.mockRejectedValueOnce(new Error("restore boom"));
    fireEvent.click(screen.getByTestId("replace-restore-backup-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("restore-backup-confirm-modal")).toBeNull());
  });

  it("renders layout preview diffs, integrity warning override, and delete modal cancel", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const preview: ProfileBackupPreviewResult = {
      ok: true,
      scope: "layout",
      checksum_valid: false,
      version_mismatch: true,
      changed_layout_keys: [
        { key: "theme", current: undefined, incoming: null },
        { key: "obj", current: { a: 1 }, incoming: true },
        { key: "str", current: "old", incoming: 42 },
      ],
      protected_local_keys: ["api_key", "token"],
      ui_state: { steam_menu_position: 2 },
    };
    const { rerender } = render(
      <RestoreBackupConfirmModal
        backup={sampleBackup}
        preview={preview}
        previewLoading={false}
        isBusy={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByTestId("layout-preview-diff-table")).toBeTruthy();
    expect(screen.getByTestId("layout-preview-ui-state")).toBeTruthy();
    expect(screen.getByTestId("layout-preview-protected-keys").textContent).toContain("api_key");
    expect(screen.getByTestId("backup-integrity-warning")).toBeTruthy();

    fireEvent.click(screen.getByTestId("import-anyway-backup-btn"));
    fireEvent.click(screen.getByTestId("confirm-apply-layout-btn"));
    expect(onConfirm).toHaveBeenCalledWith("merge", true);

    rerender(
      <RestoreBackupConfirmModal
        backup={sampleBackup}
        preview={{ ok: true, scope: "layout", changed_layout_keys: [], protected_local_keys: [] }}
        previewLoading
        isBusy
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByTestId("cancel-restore-backup-btn"));
    expect(onCancel).not.toHaveBeenCalled();

    const delCancel = vi.fn();
    const delConfirm = vi.fn();
    render(<DeleteBackupConfirmModal backup={sampleBackup} isBusy={false} onCancel={delCancel} onConfirm={delConfirm} />);
    fireEvent.click(screen.getByTestId("cancel-delete-backup-btn"));
    expect(delCancel).toHaveBeenCalled();
  });
});

describe("SafeModeRecoveryCard branches", () => {
  it("handles failing checks, disable confirm/cancel, restore, and error states", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    mocks.getSafeModeStatus.mockResolvedValue({ ok: true, safe_mode_active: true, has_snapshot: true });
    mocks.runSafeModeDiagnostics.mockResolvedValueOnce({
      ok: true,
      safe_mode_active: false,
      has_snapshot: false,
      failing_features: ["lyrics"],
      checks: [
        { id: "cdp_9229", name: "CDP", status: "fail", detail: "unreachable" },
        { id: "pipewire", name: "PipeWire", status: "warn", detail: "slow" },
        { id: "sqlite_settings", name: "SQLite", status: "ok", detail: "ok" },
        { id: "log_tail", name: "Logs", status: "ok", detail: "ok" },
        { id: "custom_check", name: "Custom", status: "ok", detail: "" },
      ],
    });
    render(<SafeModeRecoveryCard featureStatuses={sampleFeatureStatuses} refreshStatus={refreshStatus} showToast={showToast} />);

    await waitFor(() => expect(screen.getByTestId("safe-mode-active-badge")).toBeTruthy());
    fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
    await waitFor(() => expect(screen.getByTestId("safe-mode-failing-panel")).toBeTruthy());

    fireEvent.click(screen.getByTestId("safe-mode-prepare-disable-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-cancel-disable-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-prepare-disable-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-confirm-disable-btn"));
    await waitFor(() => expect(mocks.activateSafeMode).toHaveBeenCalledWith(["lyrics"], false));

    // Restore failure then success
    mocks.restoreSafeModeSnapshot.mockResolvedValueOnce({ ok: false, error: "no snap" });
    fireEvent.click(screen.getByTestId("safe-mode-restore-btn"));
    await waitFor(() => expect(screen.getByTestId("safe-mode-error").textContent).toContain("no snap"));

    mocks.restoreSafeModeSnapshot.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getByTestId("safe-mode-restore-btn"));
    await waitFor(() => expect(screen.getByTestId("safe-mode-error").textContent).toContain("boom"));

    mocks.restoreSafeModeSnapshot.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByTestId("safe-mode-restore-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
  });

  it("handles healthy diagnostics manual override and diagnostics error", async () => {
    const showToast = vi.fn();
    mocks.runSafeModeDiagnostics.mockResolvedValueOnce({ ok: false, error: "diag fail" });
    render(<SafeModeRecoveryCard featureStatuses={sampleFeatureStatuses} showToast={showToast} />);

    fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
    await waitFor(() => expect(screen.getByTestId("safe-mode-error").textContent).toContain("diag fail"));

    mocks.runSafeModeDiagnostics.mockResolvedValueOnce({ ok: true, checks: [], failing_features: [] });
    fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
    await waitFor(() => expect(screen.getByTestId("safe-mode-healthy-panel")).toBeTruthy());

    fireEvent.click(screen.getByTestId("safe-mode-override-toggle-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-override-opt-stats"));
    fireEvent.click(screen.getByTestId("safe-mode-override-opt-stats"));
    fireEvent.click(screen.getByTestId("safe-mode-override-opt-spectrum"));
    fireEvent.click(screen.getByTestId("safe-mode-override-prepare-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-override-cancel-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-override-prepare-btn"));
    fireEvent.click(screen.getByTestId("safe-mode-override-confirm-btn"));
    await waitFor(() => expect(mocks.activateSafeMode).toHaveBeenCalledWith(["spectrum"], true));
  });
});

describe("StorageDashboardCard branches", () => {
  it("formats bytes and normalizes voice model ids", () => {
    expect(formatStorageBytes(undefined)).toBe("0 B");
    expect(formatStorageBytes(500)).toBe("500 B");
    expect(formatStorageBytes(2048)).toBe("2 KB");
    expect(formatStorageBytes(3 * 1024 ** 2)).toBe("3.0 MB");
    expect(formatStorageBytes(2 * 1024 ** 3)).toBe("2.00 GB");
    expect(normalizeVoiceModelId("ggml-tiny.bin")).toBe("tiny");
    expect(normalizeVoiceModelId("BASE")).toBe("base");
    expect(normalizeVoiceModelId("invalid")).toBeNull();
  });

  it("renders profile breakdown and exercises all clear actions", async () => {
    const showToast = vi.fn();
    render(<StorageDashboardCard showToast={showToast} />);
    await waitFor(() => expect(screen.getByTestId("storage-profile-breakdown")).toBeTruthy());

    fireEvent.click(screen.getByTestId("storage-clear-image-btn"));
    await waitFor(() => expect(mocks.clearImageCache).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("storage-clear-lyrics-btn"));
    await waitFor(() => expect(mocks.clearLyricsCache).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("storage-clear-spotify-btn"));
    fireEvent.click(screen.getByTestId("storage-clear-cancel-btn"));
    fireEvent.click(screen.getByTestId("storage-clear-spotify-btn"));
    fireEvent.click(screen.getByTestId("storage-clear-confirm-btn"));
    await waitFor(() => expect(mocks.clearSpotifyCache).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("storage-clear-voice-models-btn"));
    fireEvent.click(screen.getByTestId("storage-clear-confirm-btn"));
    await waitFor(() => expect(mocks.deleteVoiceModel).toHaveBeenCalledWith("tiny"));

    fireEvent.click(screen.getByTestId("storage-clear-all-btn"));
    fireEvent.click(screen.getByTestId("storage-clear-confirm-btn"));
    await waitFor(() => expect(mocks.clearAllCache).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("storage-refresh-btn"));
    await waitFor(() => expect(mocks.getStorageUsage).toHaveBeenCalled());
  });
});

describe("SystemStorageCategory WoL & HA cards", () => {
  const t = ((k: string, vars?: Record<string, string | number>) =>
    vars ? `${k}:${JSON.stringify(vars)}` : k) as unknown as Parameters<typeof WolSettingsCard>[0]["t"];

  it("validates MAC, adds, wakes (ok/error/throw), and removes WoL hosts", async () => {
    const updateSetting = vi.fn();
    const showToast = vi.fn();
    render(
      <WolSettingsCard
        hosts={[{ id: "h1", name: "PC", mac: "AA:BB:CC:DD:EE:FF", broadcast_ip: "255.255.255.255", port: 9 }]}
        updateSetting={updateSetting}
        showToast={showToast}
        t={t}
      />,
    );

    const inputs = screen.getAllByRole("textbox");
    // Invalid MAC
    fireEvent.change(inputs[1], { target: { value: "bad-mac" } });
    fireEvent.click(screen.getByTestId("settings-wol-add-btn"));
    expect(screen.getByTestId("settings-wol-mac-error")).toBeTruthy();

    // Valid MAC
    fireEvent.change(inputs[0], { target: { value: "Rig" } });
    fireEvent.change(inputs[1], { target: { value: "11-22-33-44-55-66" } });
    fireEvent.change(inputs[3], { target: { value: "99999" } });
    fireEvent.click(screen.getByTestId("settings-wol-add-btn"));
    await waitFor(() => expect(updateSetting).toHaveBeenCalledWith("wol_hosts", expect.any(Array)));

    // Wake ok / error / reject
    fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
    await waitFor(() => expect(mocks.sendWolPacket).toHaveBeenCalled());
    mocks.sendWolPacket.mockResolvedValueOnce({ ok: false, error: "no route" });
    fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("no route"));
    mocks.sendWolPacket.mockRejectedValueOnce(new Error("fail"));
    fireEvent.click(screen.getByTestId("settings-wol-wake-h1"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to wake PC"));

    fireEvent.click(screen.getByTestId("settings-wol-remove-h1"));
    await waitFor(() => expect(updateSetting).toHaveBeenCalledWith("wol_hosts", []));
  });

  it("handles HA emitter settings, save/clear secrets, and test emit branches", async () => {
    const updateSetting = vi.fn();
    const showToast = vi.fn();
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
        t={t}
      />,
    );

    fireEvent.change(screen.getByTestId("settings-ha-webhook-token-input"), { target: { value: "tok" } });
    fireEvent.change(screen.getByTestId("settings-ha-mqtt-username-input"), { target: { value: "user" } });
    fireEvent.change(screen.getByTestId("settings-ha-mqtt-password-input"), { target: { value: "pass" } });
    fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
    await waitFor(() => expect(mocks.saveHaSecrets).toHaveBeenCalledWith("tok", "user", "pass"));

    mocks.saveHaSecrets.mockRejectedValueOnce(new Error("save err"));
    fireEvent.click(screen.getByTestId("settings-ha-save-secrets-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to save credentials"));

    fireEvent.click(screen.getByTestId("settings-ha-clear-secrets-btn"));
    await waitFor(() => expect(mocks.clearHaSecrets).toHaveBeenCalled());

    mocks.testHaEmit.mockResolvedValueOnce({ ok: false, error: "timeout" });
    fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
    await waitFor(() => expect(screen.getByTestId("settings-ha-test-result")).toBeTruthy());

    mocks.testHaEmit.mockRejectedValueOnce(new Error("conn"));
    fireEvent.click(screen.getByTestId("settings-ha-test-emit-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
  });
});

describe("AccountsCard branches", () => {
  it("handles switching, nickname edit, steam link move, remove, limit, and QR OAuth", async () => {
    const showToast = vi.fn();
    render(<AccountsCard showToast={showToast} />);
    await waitFor(() => expect(screen.getByTestId("account-row-p1")).toBeTruthy());
    expect(screen.getByTestId("accounts-limit-hint")).toBeTruthy();

    // Switch failure & success
    mocks.switchProfile.mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByTestId("account-switch-btn-p2"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("account-switch-btn-p2"));
    await waitFor(() => expect(mocks.switchProfile).toHaveBeenCalledWith("p2"));

    // Rename nickname
    fireEvent.click(screen.getByTestId("account-nickname-btn-p1"));
    fireEvent.change(screen.getByTestId("account-nickname-input-p1"), { target: { value: "Alicia" } });
    fireEvent.click(screen.getByTestId("account-nickname-save-btn"));
    await waitFor(() => expect(mocks.renameProfile).toHaveBeenCalledWith("p1", "Alicia"));

    // Reauth starts QR OAuth modal and closes on cancel/event
    fireEvent.click(screen.getByTestId("account-reauth-btn-p1"));
    await waitFor(() => expect(screen.getByTestId("accounts-oauth-qr-modal")).toBeTruthy());
    fireEvent.click(screen.getByTestId("accounts-oauth-qr-close-btn"));
    await waitFor(() => expect(screen.queryByTestId("accounts-oauth-qr-modal")).toBeNull());

    // profiles_changed event clears QR modal
    fireEvent.click(screen.getByTestId("account-reauth-btn-p1"));
    await waitFor(() => expect(screen.getByTestId("accounts-oauth-qr-modal")).toBeTruthy());
    const cb = eventHandlers.get("profiles_changed");
    cb?.({ profiles: [], active_profile_id: "p2" });

    // Remove error then confirm
    mocks.getProfiles.mockResolvedValueOnce({
      ok: true,
      active_profile_id: "p1",
      max_profiles: 5,
      profiles: [{ profile_id: "p1", display_name: "Alice" }],
    });
    // Reload triggers via switch or re-render; test remove modal directly
    render(<AccountsCard showToast={showToast} />);
    await waitFor(() => expect(screen.getAllByTestId("account-remove-btn-p1").length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByTestId("account-remove-btn-p1")[0]);
    expect(screen.getByTestId("accounts-remove-confirm-modal")).toBeTruthy();
    mocks.removeProfile.mockResolvedValueOnce({ ok: false, error: "busy" });
    fireEvent.click(screen.getByTestId("accounts-remove-confirm-btn"));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("busy"));
  });
});
