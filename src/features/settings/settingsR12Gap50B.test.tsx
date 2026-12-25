import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { FeatureStatus, ProfileBackupEntry, StatusResponse } from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});


vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: () => ({}),
  removeEventListener: () => undefined,
}));

const mockRpc = vi.hoisted(() => ({
  getDeprecationWarnings: vi.fn(),
  getAudioSinks: vi.fn(),
  getBtAudioProfiles: vi.fn(),
  getSpotifyClientAuthStatus: vi.fn(),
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


import { useSettingsTabController, type SettingsTabProps } from "./settingsSystemCards";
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
