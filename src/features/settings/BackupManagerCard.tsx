import { FC, useCallback, useEffect, useState } from "react";
import { Focusable } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { FaHdd, FaTrashAlt, FaUndo } from "react-icons/fa";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { ProfileBackupEntry } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import {
  DeleteBackupConfirmModal,
  RestoreBackupConfirmModal,
  formatBackupSummary,
  formatBackupTimestamp,
  parseValidMenuPosition,
  type BackupMode,
  type BackupSource,
  type ProfileBackupPreviewResult,
} from "./BackupConfirmModals";

export {
  DeleteBackupConfirmModal,
  RestoreBackupConfirmModal,
  formatBackupSummary,
  formatBackupTimestamp,
  type BackupMode,
  type BackupSource,
  type DeleteBackupConfirmModalProps,
  type ProfileBackupPreviewResult,
  type RestoreBackupConfirmModalProps,
} from "./BackupConfirmModals";

const STEAM_MENU_POS_KEY = "DECKIFY_MENU_POSITION";

export function readSteamMenuPositionFromStorage(): number | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return parseValidMenuPosition(window.localStorage.getItem(STEAM_MENU_POS_KEY));
  } catch {
    return null;
  }
}

export function writeSteamMenuPositionToStorage(raw: unknown): boolean {
  const valid = parseValidMenuPosition(raw);
  if (valid === null) return false;
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    window.localStorage.setItem(STEAM_MENU_POS_KEY, String(valid));
    return true;
  } catch {
    return false;
  }
}

const COMPACT_BTN_STYLE = { width: "auto", minWidth: "auto", flexShrink: 0, borderRadius: 4 } as const;

export interface BackupManagerCardProps {
  refreshStatus: () => void | Promise<void>;
  showToast: (msg: string) => void;
}

const DEFAULT_BACKUP_ERROR =
  "Backup action failed. Verify the backup file is valid JSON and try again.";

async function executeCreateBackup(opts: {
  source: BackupSource;
  mode: BackupMode;
  setCreating: (v: boolean) => void;
  setErrorText: (v: string | null) => void;
  showToast: (msg: string) => void;
  exportedToast: string;
  reportError: (msg?: string | null) => void;
  loadBackups: () => Promise<void>;
}) {
  opts.setCreating(true);
  opts.setErrorText(null);
  try {
    const uiState =
      opts.mode === "layout"
        ? (() => {
            const pos = readSteamMenuPositionFromStorage();
            return pos !== null ? { steam_menu_position: pos } : null;
          })()
        : null;
    const res =
      opts.mode === "layout"
        ? await rpcClient.createProfileBackup(opts.source, "layout", uiState)
        : await rpcClient.createProfileBackup(opts.source);
    if (res?.ok) {
      opts.showToast(
        opts.mode === "layout"
          ? opts.exportedToast
          : `Backup saved: ${res.filename ?? "snapshot"}`,
      );
      await opts.loadBackups();
    } else {
      opts.reportError(res?.error);
    }
  } catch {
    opts.reportError();
  } finally {
    opts.setCreating(false);
  }
}

async function executeRestoreBackup(opts: {
  filename: string;
  mode: "merge" | "replace";
  source: BackupSource;
  allowUnverified: boolean;
  isLayoutScope: boolean;
  appliedToast: string;
  setBusyAction: (v: "restoring" | "deleting" | null) => void;
  setErrorText: (v: string | null) => void;
  setPendingRestore: (v: ProfileBackupEntry | null) => void;
  setRestorePreview: (v: ProfileBackupPreviewResult | null) => void;
  setWarningBanner: (v: string | null) => void;
  refreshStatus: () => void | Promise<void>;
  showToast: (msg: string) => void;
  reportError: (msg?: string | null) => void;
}) {
  opts.setBusyAction("restoring");
  opts.setErrorText(null);
  try {
    const res = await rpcClient.restoreProfileBackup(opts.filename, opts.mode, opts.source, opts.allowUnverified);
    if (res?.ok) {
      const appliedUiState = (res as { applied_ui_state?: Record<string, unknown> }).applied_ui_state;
      if (appliedUiState && typeof appliedUiState === "object") {
        writeSteamMenuPositionToStorage(appliedUiState.steam_menu_position);
      }
      opts.setPendingRestore(null);
      opts.setRestorePreview(null);
      await opts.refreshStatus();
      const warnMsg = Array.isArray(res.warnings) && res.warnings.length > 0 ? res.warnings.join(" ") : null;
      opts.setWarningBanner(warnMsg);
      opts.showToast(warnMsg || (opts.isLayoutScope ? opts.appliedToast : `Profile restored (${opts.mode})`));
    } else {
      opts.reportError(res?.error);
    }
  } catch {
    opts.reportError();
  } finally {
    opts.setBusyAction(null);
  }
}

async function executeDeleteBackup(opts: {
  filename: string;
  source: BackupSource;
  setBusyAction: (v: "restoring" | "deleting" | null) => void;
  setErrorText: (v: string | null) => void;
  setPendingDelete: (v: ProfileBackupEntry | null) => void;
  showToast: (msg: string) => void;
  reportError: (msg?: string | null) => void;
  loadBackups: () => Promise<void>;
}) {
  opts.setBusyAction("deleting");
  opts.setErrorText(null);
  try {
    const res = await rpcClient.deleteProfileBackup(opts.filename, opts.source);
    if (res?.ok) {
      opts.setPendingDelete(null);
      opts.showToast(`Deleted ${opts.filename}`);
      await opts.loadBackups();
    } else {
      opts.reportError(res?.error);
    }
  } catch {
    opts.reportError();
  } finally {
    opts.setBusyAction(null);
  }
}

async function fetchBackupsList(
  source: BackupSource,
  setLoading: (v: boolean) => void,
  setBackups: (v: ProfileBackupEntry[]) => void,
  setErrorText: (v: string | null) => void,
) {
  setLoading(true);
  try {
    const res = await rpcClient.listProfileBackups(source);
    if (res?.ok) {
      setBackups(Array.isArray(res.backups) ? res.backups : []);
      setErrorText(null);
    } else {
      setErrorText(res?.error || DEFAULT_BACKUP_ERROR);
    }
  } catch {
    setErrorText(DEFAULT_BACKUP_ERROR);
  } finally {
    setLoading(false);
  }
}

function useBackupManagerState(
  refreshStatus: () => void | Promise<void>,
  showToast: (msg: string) => void,
  t: ReturnType<typeof useTranslation>["t"],
) {
  const [backupMode, setBackupMode] = useState<BackupMode>("full");
  const [source, setSource] = useState<BackupSource>("backups");
  const [backups, setBackups] = useState<ProfileBackupEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<"restoring" | "deleting" | null>(null);
  const [pendingRestore, setPendingRestore] = useState<ProfileBackupEntry | null>(null);
  const [restorePreview, setRestorePreview] = useState<ProfileBackupPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [pendingDelete, setPendingDelete] = useState<ProfileBackupEntry | null>(null);
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const reportError = (msg?: string | null) => {
    const resolved = msg || DEFAULT_BACKUP_ERROR;
    setErrorText(resolved);
    showToast(resolved);
  };
  const loadBackups = useCallback(() => fetchBackupsList(source, setLoading, setBackups, setErrorText), [source]);
  useEffect(() => { void loadBackups(); }, [loadBackups]);

  const handleOpenRestorePreview = async (entry: ProfileBackupEntry) => {
    setPendingRestore(entry);
    setRestorePreview(null);
    setPreviewLoading(true);
    try { setRestorePreview((await rpcClient.previewProfileBackup(entry.filename, source)) ?? null); }
    catch { setRestorePreview(null); }
    finally { setPreviewLoading(false); }
  };
  const handleCreateBackup = () => {
    if (creating || busyAction !== null) return;
    return executeCreateBackup({ source, mode: backupMode, setCreating, setErrorText, showToast, exportedToast: t("layoutProfile.exportedToast"), reportError, loadBackups });
  };
  const handleConfirmRestore = (mode: "merge" | "replace", allowUnverified = false) => {
    if (!pendingRestore || busyAction !== null) return;
    return executeRestoreBackup({
      filename: pendingRestore.filename, mode, source, allowUnverified, isLayoutScope: restorePreview?.scope === "layout",
      appliedToast: t("layoutProfile.appliedToast"), setBusyAction, setErrorText, setPendingRestore, setRestorePreview, setWarningBanner, refreshStatus, showToast, reportError,
    });
  };
  const handleConfirmDelete = () => {
    if (!pendingDelete || busyAction !== null) return;
    return executeDeleteBackup({ filename: pendingDelete.filename, source, setBusyAction, setErrorText, setPendingDelete, showToast, reportError, loadBackups });
  };

  return {
    backupMode, setBackupMode, source, setSource, backups, loading, creating, busyAction,
    pendingRestore, setPendingRestore, restorePreview, setRestorePreview, previewLoading,
    pendingDelete, setPendingDelete, warningBanner, errorText,
    handleOpenRestorePreview, handleCreateBackup, handleConfirmRestore, handleConfirmDelete,
  };
}

function renderBackupRowItem(props: {
  entry: ProfileBackupEntry;
  disabled: boolean;
  onRestore: (entry: ProfileBackupEntry) => void;
  onDelete: (entry: ProfileBackupEntry) => void;
}) {
  const { entry, disabled, onRestore, onDelete } = props;
  return (
  <div
    key={entry.filename}
    data-testid={`backup-row-${entry.filename}`}
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      padding: "10px 12px",
      borderRadius: 8,
      background: "#1C1C1C",
      border: "1px solid rgba(255,255,255,0.08)",
    }}
  >
    <div style={{ minWidth: 0, flex: 1 }}>
      <div
        style={{
          fontSize: 13,
          fontWeight: 600,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {entry.filename}
      </div>
      <div style={{ fontSize: 11, opacity: 0.65, marginTop: 2 }}>
        {formatBackupTimestamp(entry.created_at)}
      </div>
      <div style={{ fontSize: 11, opacity: 0.78, marginTop: 2 }}>
        {formatBackupSummary(entry.summary)}
      </div>
    </div>
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, flexShrink: 0 }}
    >
      <DeckifyPillButton
        data-testid={`restore-backup-btn-${entry.filename}`}
        disabled={disabled}
        onClick={() => onRestore(entry)}
        style={{ padding: "6px 12px", fontSize: 12 }}
      >
        <FaUndo size={11} /> Restore
      </DeckifyPillButton>
      <DeckifyPillButton
        data-testid={`delete-backup-btn-${entry.filename}`}
        disabled={disabled}
        onClick={() => onDelete(entry)}
        style={{
          padding: "6px 12px",
          fontSize: 12,
          background: "rgba(255, 85, 85, 0.16)",
          color: "#FF5555",
          border: "1px solid rgba(255, 85, 85, 0.4)",
        }}
      >
        <FaTrashAlt size={11} /> Delete
      </DeckifyPillButton>
    </Focusable>
  </div>
  );
}

function renderBackupListSection(props: {
  loading: boolean;
  backups: ProfileBackupEntry[];
  disabled: boolean;
  onRestore: (entry: ProfileBackupEntry) => void;
  onDelete: (entry: ProfileBackupEntry) => void;
}) {
  const { loading, backups, disabled, onRestore, onDelete } = props;
  if (loading && backups.length === 0) {
    return (
      <div style={{ fontSize: 13, opacity: 0.7, padding: "8px 0" }}>
        Loading saved backups...
      </div>
    );
  }
  if (backups.length === 0) {
    return (
      <div
        data-testid="backup-empty-state"
        style={{
          padding: 14,
          borderRadius: 8,
          background: "#1C1C1C",
          border: "1px solid rgba(255,255,255,0.08)",
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>No Backups Saved</div>
        <div style={{ fontSize: 13, opacity: 0.72, lineHeight: 1.45 }}>
          Select Create Backup above to save a secret-redacted JSON snapshot of your settings, game profiles, and stats.
        </div>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {backups.map((entry) => renderBackupRowItem({ entry, disabled, onRestore, onDelete }))}
    </div>
  );
}

function renderBackupCardHeader(props: {
  backupMode: BackupMode;
  creating: boolean;
  disabled: boolean;
  source: BackupSource;
  sourceDisabled: boolean;
  t: ReturnType<typeof useTranslation>["t"];
  onSelectMode: (mode: BackupMode) => void;
  onCreate: () => void;
  onSelectSource: (source: BackupSource) => void;
}) {
  const { backupMode, creating, disabled, source, sourceDisabled, t, onSelectMode, onCreate, onSelectSource } = props;
  const isLayoutMode = backupMode === "layout";
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 8 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8 }}>
          <FaHdd /> {isLayoutMode ? t("layoutProfile.exportTitle") : "Profile Backup & Restore"}
        </h3>
        <DeckifyPillButton data-testid="create-backup-btn" disabled={disabled} onClick={onCreate} style={{ ...COMPACT_BTN_STYLE, border: "1px solid var(--deckify-accent, #1DB954)", padding: "8px 16px" }}>
          {creating ? "Creating..." : isLayoutMode ? t("layoutProfile.exportButton") : "Create Backup"}
        </DeckifyPillButton>
      </div>
      <Focusable data-testid="backup-mode-toggle" flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <DeckifyPillButton data-testid="backup-mode-full-btn" active={backupMode === "full"} disabled={sourceDisabled} style={{ minHeight: 36, padding: "6px 12px", fontSize: 12 }} onClick={() => onSelectMode("full")}>
          {t("layoutProfile.modeFull")}
        </DeckifyPillButton>
        <DeckifyPillButton data-testid="backup-mode-layout-btn" active={backupMode === "layout"} disabled={sourceDisabled} style={{ minHeight: 36, padding: "6px 12px", fontSize: 12 }} onClick={() => onSelectMode("layout")}>
          {t("layoutProfile.modeLayout")}
        </DeckifyPillButton>
      </Focusable>
      <p style={{ margin: "0 0 12px 0", fontSize: 14, opacity: 0.72, lineHeight: 1.5 }}>
        {isLayoutMode
          ? t("layoutProfile.exportDesc")
          : "Save a secret-redacted JSON snapshot of your settings, game profiles, lyric offsets, pinned playlists, and Deck Wrapped stats to ~/.config/deckify/backups/ or ~/Downloads."}
      </p>
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: 12, opacity: 0.75 }}>{t("settings.backupSourceLabel")}:</span>
        <DeckifyPillButton data-testid="backup-source-backups-btn" active={source === "backups"} disabled={sourceDisabled} style={{ minHeight: 36, padding: "6px 12px", fontSize: 12 }} onClick={() => onSelectSource("backups")}>
          {t("settings.backupSourceBackups")}
        </DeckifyPillButton>
        <DeckifyPillButton data-testid="backup-source-downloads-btn" active={source === "downloads"} disabled={sourceDisabled} style={{ minHeight: 36, padding: "6px 12px", fontSize: 12 }} onClick={() => onSelectSource("downloads")}>
          {t("settings.backupSourceDownloads")}
        </DeckifyPillButton>
      </Focusable>
    </>
  );
};

function renderBackupBanners(props: { warningBanner: string | null; errorText: string | null }) {
  const { warningBanner, errorText } = props;
  return (
  <>
    {warningBanner && (
      <div
        data-testid="backup-warning-banner"
        style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 8, background: "rgba(255, 193, 7, 0.14)", border: "1px solid rgba(255, 193, 7, 0.45)", fontSize: 13, lineHeight: 1.4, color: "#FFD54F" }}
      >
        {warningBanner}
      </div>
    )}
    {errorText && (
      <div
        data-testid="backup-error-banner"
        style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 8, background: "rgba(255, 85, 85, 0.14)", border: "1px solid rgba(255, 85, 85, 0.45)", fontSize: 13, lineHeight: 1.4, color: "#FF8A8A" }}
      >
        {errorText}
      </div>
    )}
  </>
  );
}

export const BackupManagerCard: FC<BackupManagerCardProps> = ({
  refreshStatus,
  showToast,
}) => {
  const { t } = useTranslation();
  const s = useBackupManagerState(refreshStatus, showToast, t);

  return (
    <div
      data-testid="backup-manager-card"
      style={{ marginBottom: 20, padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}
    >
      {renderBackupCardHeader({
        backupMode: s.backupMode,
        creating: s.creating,
        disabled: s.creating || s.busyAction !== null,
        source: s.source,
        sourceDisabled: s.loading || s.busyAction !== null,
        t,
        onSelectMode: s.setBackupMode,
        onCreate: () => s.handleCreateBackup(),
        onSelectSource: s.setSource,
      })}
      {renderBackupBanners({ warningBanner: s.warningBanner, errorText: s.errorText })}
      {renderBackupListSection({
        loading: s.loading,
        backups: s.backups,
        disabled: s.busyAction !== null || s.creating,
        onRestore: (entry) => void s.handleOpenRestorePreview(entry),
        onDelete: (entry) => s.setPendingDelete(entry),
      })}
      {s.pendingRestore && (
        <RestoreBackupConfirmModal
          backup={s.pendingRestore}
          preview={s.restorePreview}
          previewLoading={s.previewLoading}
          isBusy={s.busyAction === "restoring"}
          onCancel={() => { s.setPendingRestore(null); s.setRestorePreview(null); }}
          onConfirm={(mode, allowUnverified) => void s.handleConfirmRestore(mode, allowUnverified)}
        />
      )}
      {s.pendingDelete && (
        <DeleteBackupConfirmModal
          backup={s.pendingDelete}
          isBusy={s.busyAction === "deleting"}
          onCancel={() => s.setPendingDelete(null)}
          onConfirm={() => void s.handleConfirmDelete()}
        />
      )}
    </div>
  );
};
