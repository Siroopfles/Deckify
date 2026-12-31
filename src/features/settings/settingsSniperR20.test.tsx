import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { StatusResponse } from "../../contracts/types";

const captured = vi.hoisted(() => ({
  dialogButtons: new Map<string, () => void>(),
  focusableCancels: [] as Array<{ onCancelButton?: () => void; vgp_oncancel?: () => void }>,
  returnUndefinedMeta: false,
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  const OrigDialogButton = base.DialogButton;
  const OrigFocusable = base.Focusable;

  const WrappedDialogButton = React.forwardRef<
    HTMLButtonElement,
    React.ComponentProps<typeof OrigDialogButton> & { "data-testid"?: string }
  >((props, ref) => {
    const id = props["data-testid"];
    if (id && typeof props.onClick === "function") {
      captured.dialogButtons.set(id, props.onClick as () => void);
    }
    return <OrigDialogButton ref={ref} {...props} />;
  });
  WrappedDialogButton.displayName = "WrappedDialogButton";

  const WrappedFocusable = React.forwardRef<
    HTMLDivElement,
    React.ComponentProps<typeof OrigFocusable> & {
      onCancelButton?: () => void;
      vgp_oncancel?: () => void;
    }
  >((props, ref) => {
    if (props.onCancelButton || props.vgp_oncancel) {
      captured.focusableCancels.push({
        onCancelButton: props.onCancelButton,
        vgp_oncancel: props.vgp_oncancel,
      });
    }
    return <OrigFocusable ref={ref} {...props} />;
  });
  WrappedFocusable.displayName = "WrappedFocusable";

  return { ...base, DialogButton: WrappedDialogButton, Focusable: WrappedFocusable };
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

const mockRpc = vi.hoisted(() => ({
  setSetting: vi.fn(),
  setSleepTimer: vi.fn(),
  setTravelMode: vi.fn(),
  getOfflineDownloadsList: vi.fn(),
  toggleOfflineDownload: vi.fn(),
  removeAllOfflineDownloads: vi.fn(),
  setOfflineStoragePath: vi.fn(),
  getCacheUsage: vi.fn(),
  clearAllCache: vi.fn(),
  getOfflineOutboxState: vi.fn(),
  replayOfflineMutations: vi.fn(),
  clearOfflineOutbox: vi.fn(),
  dismissFailedOutboxItems: vi.fn(),
  exportDiagnosticsZip: vi.fn(),
  factoryReset: vi.fn(),
  listProfileBackups: vi.fn(),
  createProfileBackup: vi.fn(),
  previewProfileBackup: vi.fn(),
  restoreProfileBackup: vi.fn(),
  deleteProfileBackup: vi.fn(),
  getSafeModeStatus: vi.fn(),
  runSafeModeDiagnostics: vi.fn(),
  activateSafeMode: vi.fn(),
  restoreSafeModeSnapshot: vi.fn(),
  getStorageUsage: vi.fn(),
  clearImageCache: vi.fn(),
  clearLyricsCache: vi.fn(),
  clearSpotifyCache: vi.fn(),
  deleteVoiceModel: vi.fn(),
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

vi.mock("../../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../core/pluginRuntime")>();
  return { ...actual };
});

vi.mock("./settingsCardHelpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./settingsCardHelpers")>();
  return {
    ...actual,
    getSettingMeta: (key: string) =>
      captured.returnUndefinedMeta ? undefined : actual.getSettingMeta(key),
  };
});

import {
  CrossfadeSettingRow,
  OfflineTravelSection,
  __resetPendingSleepShutdownPref,
  applyOfflineStoragePath,
  renderOfflineCacheQuotaRow,
  renderOfflineStoragePathRow,
  renderPlaybackEngineCard,
  renderResilienceSettingsCard,
  renderSleepTimerSettingsCard,
} from "./settingsPlaybackCards";
import { FactoryResetConfirmModal, PrivacyDiagnosticsCard } from "./PrivacyDiagnosticsCard";
import { BackupManagerCard, DeleteBackupConfirmModal } from "./BackupManagerCard";
import { SafeModeRecoveryCard } from "./SafeModeRecoveryCard";
import { StorageClearConfirmModal, StorageDashboardCard } from "./StorageDashboardCard";

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tStub = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as Parameters<
  typeof renderPlaybackEngineCard
>[0]["t"];

describe("settingsSniperR20", () => {
  let fakeNow = 10_000;
  let origRaf: typeof globalThis.requestAnimationFrame;
  let origCaf: typeof globalThis.cancelAnimationFrame;

  beforeEach(() => {
    vi.clearAllMocks();
    captured.dialogButtons.clear();
    captured.focusableCancels.length = 0;
    captured.returnUndefinedMeta = false;
    __resetPendingSleepShutdownPref();
    fakeNow = 10_000;
    vi.spyOn(Date, "now").mockImplementation(() => {
      fakeNow += 200;
      return fakeNow;
    });
    origRaf = globalThis.requestAnimationFrame;
    origCaf = globalThis.cancelAnimationFrame;
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.clear();
    }

    mockRpc.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [], free_gb: 20 });
    mockRpc.getCacheUsage.mockResolvedValue({ ok: true, used_mb: 12, quota_mb: 500 });
    mockRpc.getOfflineOutboxState.mockResolvedValue({ ok: true, pending: [], failed: [] });
    mockRpc.clearAllCache.mockResolvedValue({ ok: true, freed_bytes: 1024 });
    mockRpc.setOfflineStoragePath.mockResolvedValue({ ok: true });
    mockRpc.setTravelMode.mockResolvedValue({ ok: true });
    mockRpc.removeAllOfflineDownloads.mockResolvedValue({ ok: true });
    mockRpc.listProfileBackups.mockResolvedValue({ ok: true, backups: [] });
    mockRpc.getSafeModeStatus.mockResolvedValue({ ok: true, safe_mode_active: false, has_snapshot: false });
    mockRpc.getStorageUsage.mockResolvedValue({ ok: true, disk: { total_bytes: 1000, free_bytes: 500 } });
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
    vi.restoreAllMocks();
  });

  describe("settingsPlaybackCards gaps", () => {
    it("falls back when getSettingMeta returns undefined for Crossfade and PlaybackEngine", () => {
      captured.returnUndefinedMeta = true;
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      render(
        <div>
          <CrossfadeSettingRow
            initialValue={4}
            audioBackend="spotify_client"
            showToast={showToast}
            refreshStatus={refreshStatus}
          />
          {renderPlaybackEngineCard({
            t: tStub,
            audioBackend: "librespot",
            audioQuality: "320",
            officialClientStatus: null,
            checkOfficialClient: vi.fn(),
            showToast,
            refreshStatus,
          })}
        </div>,
      );
      expect(screen.getByText("FLAC Lossless")).toBeTruthy();
      expect(screen.getByText("96k")).toBeTruthy();
    });

    it("covers auto-resume disable toast, sleep timer 0s remaining, and fade-out enable toast", async () => {
      const showToast = vi.fn();
      const updateSetting = vi.fn().mockResolvedValue(undefined);
      const refreshStatus = vi.fn();
      mockRpc.setSleepTimer.mockResolvedValue({ ok: true });

      const status = {
        settings: { sleep_timer_fade_enabled: false },
        sleep_timer: {
          active: true,
          remaining_seconds: 0,
          shutdown_on_finish: false,
          end_of_track: false,
        },
      } as unknown as StatusResponse;

      render(
        <div>
          {renderResilienceSettingsCard({
            t: tStub,
            status,
            localSettings: {},
            resilienceStatus: null,
            setLiveResilienceStatus: vi.fn(),
            updateSetting,
            showToast,
            refreshStatus,
          })}
          {renderSleepTimerSettingsCard({
            status,
            localSettings: {},
            updateSetting,
            showToast,
            refreshStatus,
          })}
        </div>,
      );

      // Toggle auto-resume off -> "Auto-resume disabled"
      const toggles = screen.getAllByRole("switch");
      fireEvent.click(toggles[0]);
      expect(showToast).toHaveBeenCalledWith("Auto-resume disabled");

      // Render with auto-resume off and toggle on -> "Auto-resume enabled"
      const enableView = render(
        <div>
          {renderResilienceSettingsCard({
            t: tStub,
            status,
            localSettings: { resilience_auto_resume: false },
            resilienceStatus: null,
            setLiveResilienceStatus: vi.fn(),
            updateSetting,
            showToast,
            refreshStatus,
          })}
        </div>,
      );
      fireEvent.click(enableView.container.querySelector('[role="switch"]') as HTMLElement);
      expect(showToast).toHaveBeenCalledWith("Auto-resume enabled");
      enableView.unmount();

      // Toggle power off while activeTimer.remaining_seconds === 0 and eot === false
      fireEvent.click(screen.getByText("Power off Steam Deck when timer finishes"));
      await waitFor(() => {
        expect(mockRpc.setSleepTimer).toHaveBeenCalledWith(1, true, false);
      });

      // Toggle Gentle Fade Out on -> "Gentle fade out enabled"
      const fadeToggle = screen.getByLabelText("Gentle Fade Out") as HTMLInputElement;
      fireEvent.click(fadeToggle);
      await waitFor(() => {
        expect(showToast).toHaveBeenCalledWith("Gentle fade out enabled");
      });
    });

    it("renders applying/clearing busy labels and applyOfflineStoragePath without res.path", async () => {
      render(
        <div>
          {renderOfflineStoragePathRow({
            pathInput: "/deck/offline",
            isApplyingPath: true,
            onChangePathInput: vi.fn(),
            onApplyPath: vi.fn(),
          })}
          {renderOfflineCacheQuotaRow({
            t: tStub,
            cacheQuotaMb: 500,
            usedMb: 10,
            isClearingCache: true,
            onChangeQuota: vi.fn(),
            onClearCache: vi.fn(),
          })}
        </div>,
      );
      expect(screen.getByText("Applying...")).toBeTruthy();
      expect(screen.getByText("common.loading")).toBeTruthy();

      const showToast = vi.fn();
      const loadDownloads = vi.fn().mockResolvedValue(undefined);
      const refreshStatus = vi.fn();
      mockRpc.setOfflineStoragePath.mockResolvedValue({ ok: true });
      await applyOfflineStoragePath({
        pathInput: "  /custom/path  ",
        setIsApplyingPath: vi.fn(),
        showToast,
        loadDownloads,
        refreshStatus,
      });
      expect(showToast).toHaveBeenCalledWith("Offline storage path updated: /custom/path");
    });

    it("covers OfflineTravelSection travel toggle branches, bulk delete fallback, apply path, and clear cache", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn();
      const onUpdateSetting = vi.fn().mockResolvedValue(undefined);
      mockRpc.getOfflineDownloadsList.mockResolvedValue({
        ok: true,
        items: [{ uri: "spotify:album:1", name: "Album 1", type: "album", size_bytes: 1024 }],
        free_gb: 15,
      });

      const { rerender } = render(
        <OfflineTravelSection
          travelModeEnabled={false}
          travelModeAutoEnabled={false}
          offlineMinFreeGb={2}
          offlineStoragePath="/deck/offline"
          onUpdateSetting={onUpdateSetting}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />,
      );
      await waitFor(() => expect(screen.getByText("Album 1")).toBeTruthy());

      // Toggle travel mode ON -> ok: true
      const checkboxes = screen.getAllByRole("switch");
      mockRpc.setTravelMode.mockResolvedValueOnce({ ok: true });
      fireEvent.click(checkboxes[0]);
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Offline Travel Mode enabled"));

      // Rerender with travelModeEnabled=true to toggle OFF -> ok: true
      rerender(
        <OfflineTravelSection
          travelModeEnabled={true}
          travelModeAutoEnabled={false}
          offlineMinFreeGb={2}
          offlineStoragePath="/deck/offline"
          onUpdateSetting={onUpdateSetting}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />,
      );
      mockRpc.setTravelMode.mockResolvedValueOnce({ ok: true });
      fireEvent.click(screen.getAllByRole("switch")[0]);
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Offline Travel Mode disabled"));

      // Toggle with ok: false and explicit error
      mockRpc.setTravelMode.mockResolvedValueOnce({ ok: false, error: "Custom travel error" });
      fireEvent.click(screen.getAllByRole("switch")[0]);
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Custom travel error"));

      // Toggle with ok: false and no error
      mockRpc.setTravelMode.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getAllByRole("switch")[0]);
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Failed to update Travel Mode"));

      // Trigger onApplyPath and onClearCache callbacks from OfflineTravelSection
      fireEvent.click(screen.getByTestId("apply-storage-path-btn"));
      await waitFor(() => expect(mockRpc.setOfflineStoragePath).toHaveBeenCalledWith("/deck/offline"));

      fireEvent.click(screen.getByTestId("clear-cache-btn"));
      await waitFor(() => expect(mockRpc.clearAllCache).toHaveBeenCalled());

      // Bulk delete returning { ok: false } without error -> fallback message
      mockRpc.removeAllOfflineDownloads.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("remove-all-offline-btn"));
      const confirmBtn = await screen.findByTestId("confirm-bulk-delete-btn");
      fireEvent.click(confirmBtn);
      await waitFor(() =>
        expect(showToast).toHaveBeenCalledWith("Failed to remove all offline downloads"),
      );
    });
  });

  describe("PrivacyDiagnosticsCard gaps", () => {
    it("invokes Focusable cancel handlers and tolerates missing rAF/cAF in FactoryResetConfirmModal", () => {
      // @ts-expect-error simulating missing rAF/cAF
      globalThis.requestAnimationFrame = undefined;
      // @ts-expect-error simulating missing rAF/cAF
      globalThis.cancelAnimationFrame = undefined;
      const onCancel = vi.fn();
      const { unmount } = render(
        <FactoryResetConfirmModal
          isBusy={false}
          preserveBackups={true}
          onTogglePreserveBackups={vi.fn()}
          onCancel={onCancel}
          onConfirm={vi.fn()}
        />,
      );
      expect(captured.focusableCancels.length).toBeGreaterThan(0);
      const last = captured.focusableCancels[captured.focusableCancels.length - 1];
      last.onCancelButton?.();
      act(() => {
        screen.getByTestId("factory-reset-confirm-modal").dispatchEvent(
          new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
        );
      });
      expect(onCancel).toHaveBeenCalledTimes(2);
      unmount();
    });

    it("guards duplicate export/reset clicks and ignores cancel while resetting", async () => {
      const exportDeferred = makeDeferred<{ ok: boolean; path?: string }>();
      mockRpc.exportDiagnosticsZip.mockReturnValue(exportDeferred.promise);
      const resetDeferred = makeDeferred<{ ok: boolean }>();
      mockRpc.factoryReset.mockReturnValue(resetDeferred.promise);

      render(<PrivacyDiagnosticsCard refreshStatus={vi.fn()} showToast={vi.fn()} />);

      // Start export and invoke duplicate onClick while exporting === true
      fireEvent.click(screen.getByTestId("export-diagnostics-zip-btn"));
      await act(async () => {
        captured.dialogButtons.get("export-diagnostics-zip-btn")?.();
      });
      expect(mockRpc.exportDiagnosticsZip).toHaveBeenCalledTimes(1);
      await act(async () => {
        exportDeferred.resolve({ ok: true, path: "/tmp/diag.zip" });
      });

      // Open reset modal, start reset, invoke duplicate confirm & cancel while resetting === true
      fireEvent.click(screen.getByTestId("open-factory-reset-btn"));
      await screen.findByTestId("factory-reset-confirm-modal");
      fireEvent.click(screen.getByTestId("confirm-factory-reset-btn"));
      await act(async () => {
        captured.dialogButtons.get("confirm-factory-reset-btn")?.();
        captured.dialogButtons.get("cancel-factory-reset-btn")?.();
      });
      expect(mockRpc.factoryReset).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("factory-reset-confirm-modal")).toBeTruthy();

      await act(async () => {
        resetDeferred.resolve({ ok: true });
      });
    });
  });

  describe("BackupManagerCard gaps", () => {
    it("focuses first button via rAF when preferredFocusRef is absent and tolerates missing rAF/cAF", () => {
      let rafCb: FrameRequestCallback | null = null;
      globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
        rafCb = cb;
        return 7;
      });
      globalThis.cancelAnimationFrame = vi.fn();

      const entry = {
        filename: "b1.json",
        created_at: "2026-01-01T00:00:00Z",
        size_bytes: 128,
        summary: { game_profiles: 0, pinned_playlists: 0, lyric_offsets: 0, listening_hours: 0 },
      };
      const { unmount } = render(
        <DeleteBackupConfirmModal backup={entry} isBusy={false} onCancel={vi.fn()} onConfirm={vi.fn()} />,
      );
      expect(rafCb).not.toBeNull();
      act(() => {
        rafCb?.(0);
      });
      unmount();

      // Missing rAF/cAF branch
      // @ts-expect-error simulating missing rAF/cAF
      globalThis.requestAnimationFrame = undefined;
      // @ts-expect-error simulating missing rAF/cAF
      globalThis.cancelAnimationFrame = undefined;
      const res = render(
        <DeleteBackupConfirmModal backup={entry} isBusy={false} onCancel={vi.fn()} onConfirm={vi.fn()} />,
      );
      res.unmount();
    });

    it("handles layout backup without menu position, full restore toast, and duplicate action guards", async () => {
      const showToast = vi.fn();
      const refreshStatus = vi.fn().mockResolvedValue(undefined);
      const entry = {
        filename: "snap.json",
        created_at: "2026-01-01T00:00:00Z",
        summary: { game_profiles: 1, pinned_playlists: 0, lyric_offsets: 0, listening_hours: 0 },
      };
      mockRpc.listProfileBackups.mockResolvedValue({ ok: true, backups: [entry] });
      mockRpc.previewProfileBackup.mockResolvedValue({ ok: true, scope: "full", checksum_valid: true });

      render(<BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />);
      await screen.findByTestId("backup-row-snap.json");

      // Switch to layout mode with no localStorage DECKIFY_MENU_POSITION -> uiState is null
      fireEvent.click(screen.getByTestId("backup-mode-layout-btn"));
      const createDeferred = makeDeferred<{ ok: boolean; filename?: string }>();
      mockRpc.createProfileBackup.mockReturnValue(createDeferred.promise);
      fireEvent.click(screen.getByTestId("create-backup-btn"));
      await act(async () => {
        captured.dialogButtons.get("create-backup-btn")?.();
      });
      expect(mockRpc.createProfileBackup).toHaveBeenCalledTimes(1);
      expect(mockRpc.createProfileBackup).toHaveBeenCalledWith("backups", "layout", null);
      await act(async () => {
        createDeferred.resolve({ ok: true, filename: "layout.json" });
      });

      // Open restore preview for full backup, guard duplicate merge click, resolve without warnings
      fireEvent.click(screen.getByTestId("restore-backup-btn-snap.json"));
      await screen.findByTestId("merge-restore-backup-btn");
      const restoreDeferred = makeDeferred<{ ok: boolean; warnings?: string[] }>();
      mockRpc.restoreProfileBackup.mockReturnValue(restoreDeferred.promise);
      fireEvent.click(screen.getByTestId("merge-restore-backup-btn"));
      await act(async () => {
        captured.dialogButtons.get("merge-restore-backup-btn")?.();
      });
      expect(mockRpc.restoreProfileBackup).toHaveBeenCalledTimes(1);
      await act(async () => {
        restoreDeferred.resolve({ ok: true, warnings: [] });
      });
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Profile restored (merge)"));

      // Open delete modal, guard duplicate confirm click
      fireEvent.click(screen.getByTestId("delete-backup-btn-snap.json"));
      await screen.findByTestId("confirm-delete-backup-btn");
      const deleteDeferred = makeDeferred<{ ok: boolean }>();
      mockRpc.deleteProfileBackup.mockReturnValue(deleteDeferred.promise);
      fireEvent.click(screen.getByTestId("confirm-delete-backup-btn"));
      await act(async () => {
        captured.dialogButtons.get("confirm-delete-backup-btn")?.();
      });
      expect(mockRpc.deleteProfileBackup).toHaveBeenCalledTimes(1);
      await act(async () => {
        deleteDeferred.resolve({ ok: true });
      });
    });
  });

  describe("SafeModeRecoveryCard gaps", () => {
    it("covers registry/sqlite_settings/logs labels, rejected diagnostics/activate, and duplicate guards", async () => {
      const showToast = vi.fn();
      const diagDeferred = makeDeferred<{
        ok: boolean;
        checks?: Array<{ id: string; name?: string; status: string; detail?: string }>;
        failing_features?: string[];
      }>();
      mockRpc.runSafeModeDiagnostics.mockReturnValueOnce(diagDeferred.promise);

      render(<SafeModeRecoveryCard showToast={showToast} refreshStatus={vi.fn()} />);

      // Run diagnostics & guard duplicate click
      fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
      await act(async () => {
        captured.dialogButtons.get("safe-mode-run-diagnostics-btn")?.();
      });
      expect(mockRpc.runSafeModeDiagnostics).toHaveBeenCalledTimes(1);

      await act(async () => {
        diagDeferred.resolve({
          ok: true,
          checks: [
            { id: "registry", status: "pass" },
            { id: "cdp_9229", status: "pass" },
            { id: "pipewire", status: "pass" },
            { id: "sqlite_settings", status: "warn" },
            { id: "logs", status: "fail" },
          ],
          failing_features: ["lyrics"],
        });
      });
      expect(await screen.findByTestId("safe-mode-check-registry")).toBeTruthy();
      expect(screen.getByTestId("safe-mode-check-sqlite_settings")).toBeTruthy();
      expect(screen.getByTestId("safe-mode-check-logs")).toBeTruthy();

      // Activate safe mode -> guard duplicate click, then reject to hit catch block
      fireEvent.click(screen.getByTestId("safe-mode-prepare-disable-btn"));
      await screen.findByTestId("safe-mode-confirm-disable-btn");
      const actDeferred = makeDeferred<{ ok: boolean }>();
      mockRpc.activateSafeMode.mockReturnValueOnce(actDeferred.promise);
      fireEvent.click(screen.getByTestId("safe-mode-confirm-disable-btn"));
      await act(async () => {
        captured.dialogButtons.get("safe-mode-confirm-disable-btn")?.();
      });
      expect(mockRpc.activateSafeMode).toHaveBeenCalledTimes(1);
      await act(async () => {
        actDeferred.reject(new Error("Activate boom"));
      });
      await waitFor(() => expect(screen.getByTestId("safe-mode-error").textContent).toContain("Activate boom"));

      // Reject runSafeModeDiagnostics to hit catch block
      mockRpc.runSafeModeDiagnostics.mockRejectedValueOnce(new Error("Diag boom"));
      fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
      await waitFor(() => expect(screen.getByTestId("safe-mode-error").textContent).toContain("Diag boom"));

      // Show active restore button and guard duplicate restore click
      mockRpc.runSafeModeDiagnostics.mockResolvedValueOnce({
        ok: true,
        checks: [],
        failing_features: [],
        safe_mode_active: true,
        has_snapshot: true,
      });
      fireEvent.click(screen.getByTestId("safe-mode-run-diagnostics-btn"));
      await screen.findByTestId("safe-mode-restore-btn");
      const restoreDeferred = makeDeferred<{ ok: boolean }>();
      mockRpc.restoreSafeModeSnapshot.mockReturnValueOnce(restoreDeferred.promise);
      fireEvent.click(screen.getByTestId("safe-mode-restore-btn"));
      await act(async () => {
        captured.dialogButtons.get("safe-mode-restore-btn")?.();
      });
      expect(mockRpc.restoreSafeModeSnapshot).toHaveBeenCalledTimes(1);
      await act(async () => {
        restoreDeferred.resolve({ ok: true });
      });
    });
  });

  describe("StorageDashboardCard gaps", () => {
    it("invokes Focusable onCancelButton and vgp_oncancel on StorageClearConfirmModal", () => {
      const onCancel = vi.fn();
      render(
        <StorageClearConfirmModal
          title="Confirm"
          body="Body"
          confirmLabel="Yes"
          cancelLabel="No"
          isBusy={false}
          onCancel={onCancel}
          onConfirm={vi.fn()}
        />,
      );
      const last = captured.focusableCancels[captured.focusableCancels.length - 1];
      last.onCancelButton?.();
      act(() => {
        screen.getByTestId("storage-clear-confirm-modal").dispatchEvent(
          new Event("vgp_oncancel", { bubbles: true, cancelable: true }),
        );
      });
      expect(onCancel).toHaveBeenCalledTimes(2);
    });

    it("covers voice model delete fallbacks and getStorageUsage ok:false / undefined", async () => {
      const showToast = vi.fn();
      // First load: voice model with empty id/model_id/name and bytes: 0 -> hits || "" and || 0
      mockRpc.getStorageUsage.mockResolvedValueOnce({
        ok: true,
        disk: { total_bytes: 1000, free_bytes: 500 },
        voice_models: {
          bytes: 0,
          files: 2,
          models: [{}, { id: "tiny" }],
        },
      });
      mockRpc.deleteVoiceModel.mockResolvedValueOnce({ ok: true }); // no freed_bytes -> else-if false

      render(<StorageDashboardCard showToast={showToast} />);
      await screen.findByTestId("storage-clear-voice-models-btn");
      fireEvent.click(screen.getByTestId("storage-clear-voice-models-btn"));
      await screen.findByTestId("storage-clear-confirm-modal");

      // After clear reloads, return ok: false
      mockRpc.getStorageUsage.mockResolvedValueOnce({ ok: false });
      fireEvent.click(screen.getByTestId("storage-clear-confirm-btn"));
      await waitFor(() => expect(mockRpc.deleteVoiceModel).toHaveBeenCalledWith("tiny"));

      // Next refresh returns usage with voice_models missing `models` array -> hits ?? []
      mockRpc.getStorageUsage.mockResolvedValueOnce({
        ok: true,
        disk: { total_bytes: 1000, free_bytes: 500 },
        voice_models: { bytes: 0, files: 1 },
      });
      fireEvent.click(screen.getByTestId("storage-refresh-btn"));
      await waitFor(() => expect(mockRpc.getStorageUsage).toHaveBeenCalledTimes(3));
      fireEvent.click(screen.getByTestId("storage-clear-voice-models-btn"));
      await screen.findByTestId("storage-clear-confirm-modal");

      // Refresh after clear returns undefined -> hits res ?? null
      mockRpc.getStorageUsage.mockResolvedValueOnce(undefined);
      fireEvent.click(screen.getByTestId("storage-clear-confirm-btn"));
      await waitFor(() => expect(mockRpc.getStorageUsage).toHaveBeenCalledTimes(4));
    });

    it("confirms clearing spotify cache", async () => {
      mockRpc.getStorageUsage.mockResolvedValueOnce({
        ok: true,
        disk: { total_bytes: 1000, free_bytes: 500 },
        spotify_cache: { bytes: 200 },
      });
      mockRpc.clearSpotifyCache.mockResolvedValueOnce({ ok: true, freed_bytes: 200 });
      mockRpc.getStorageUsage.mockResolvedValueOnce({
        ok: true,
        disk: { total_bytes: 1000, free_bytes: 700 },
        spotify_cache: { bytes: 0 },
      });

      render(<StorageDashboardCard showToast={vi.fn()} />);
      const spotifyBtn = await screen.findByTestId("storage-clear-spotify-btn");
      fireEvent.click(spotifyBtn);
      await screen.findByTestId("storage-clear-confirm-modal");
      fireEvent.click(screen.getByTestId("storage-clear-confirm-btn"));
      await waitFor(() => expect(mockRpc.clearSpotifyCache).toHaveBeenCalledTimes(1));
    });
  });
});
