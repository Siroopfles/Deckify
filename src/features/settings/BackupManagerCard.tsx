import { FC, RefObject, useCallback, useEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import {
  rpcClient,
  type RpcBackupScope,
  type RpcLayoutKeyDiff,
} from "../../core/rpcClient";
import { FaHdd, FaTrashAlt, FaUndo } from "react-icons/fa";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import {
  ProfileBackupEntry,
  ProfileBackupSummary,
} from "../../contracts/types";
import { useTranslation } from "../../i18n";

export type BackupSource = "backups" | "downloads";
export type BackupMode = RpcBackupScope;

const STEAM_MENU_POS_KEY = "DECKIFY_MENU_POSITION";

function parseValidMenuPosition(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= 9) {
    return raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^[1-9]$/.test(trimmed)) {
      return Number.parseInt(trimmed, 10);
    }
  }
  return null;
}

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

function formatDiffValue(val: unknown): string {
  if (val === undefined) return "—";
  if (val === null) return "null";
  if (typeof val === "string") return val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export interface ProfileBackupPreviewResult {
  ok: boolean;
  filename?: string;
  source?: BackupSource;
  scope?: BackupMode;
  source_device?: string;
  schema_version?: unknown;
  checksum_valid?: boolean;
  version_mismatch?: boolean;
  created_at?: string;
  deckify_version?: string;
  changed_layout_keys?: RpcLayoutKeyDiff[];
  protected_local_keys?: string[];
  ui_state?: Record<string, unknown>;
  summary?: {
    profiles?: number;
    pinned?: number;
    offsets?: number;
    stats_hours?: number;
  };
  diff?: {
    added_profiles?: number;
    updated_profiles?: number;
    added_pinned?: number;
    added_offsets?: number;
    updated_offsets?: number;
    preserved_local_keys?: string[];
  };
  error?: string | null;
}

const COMPACT_BTN_STYLE = { width: "auto", minWidth: "auto", flexShrink: 0, borderRadius: 4 } as const;

function useBackupModalFocus(
  modalRef: RefObject<HTMLDivElement | null>,
  onCancel: () => void,
  preferredFocusRef?: RefObject<HTMLElement | null>,
) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    previousFocusRef.current =
      /* v8 ignore start -- SSR/non-browser guard */
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
      /* v8 ignore stop -- end SSR/non-browser guard */
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            if (preferredFocusRef?.current) {
              preferredFocusRef.current.focus();
              return;
            }
            const target = modalRef.current?.querySelector('button, [tabindex="0"]') as HTMLElement | null;
            target?.focus?.();
          })
        : 0;
    const onKeyDown = (e: KeyboardEvent) => {
      /* v8 ignore start -- non-Escape keydowns are ignored */
      if (e.key === "Escape") {
      /* v8 ignore stop -- end non-Escape keydowns are ignored */
        e.preventDefault();
        e.stopPropagation();
        onCancelRef.current();
      }
    };
    /* v8 ignore start -- SSR/non-browser guard */
    if (typeof window !== "undefined") {
    /* v8 ignore stop -- end SSR/non-browser guard */
      window.addEventListener("keydown", onKeyDown, true);
    }
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) {
        cancelAnimationFrame(rafId);
      }
      /* v8 ignore start -- SSR/non-browser guard */
      if (typeof window !== "undefined") {
      /* v8 ignore stop -- end SSR/non-browser guard */
        window.removeEventListener("keydown", onKeyDown, true);
      }
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [modalRef, preferredFocusRef]);

  return onCancelRef;
}

export function formatBackupSummary(summary?: ProfileBackupSummary): string {
  const gameProfiles = summary?.game_profiles ?? 0;
  const pinnedPlaylists = summary?.pinned_playlists ?? 0;
  const lyricOffsets = summary?.lyric_offsets ?? 0;
  const listeningHours = Number(summary?.listening_hours ?? 0).toFixed(1);
  return `${gameProfiles} game profiles · ${pinnedPlaylists} pinned · ${lyricOffsets} lyric offsets · ${listeningHours}h`;
}

export function formatBackupTimestamp(iso?: string): string {
  if (!iso) return "Unknown date";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface RestoreBackupConfirmModalProps {
  backup: ProfileBackupEntry;
  preview?: ProfileBackupPreviewResult | null;
  previewLoading?: boolean;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: (mode: "merge" | "replace", allowUnverified: boolean) => void;
}

function formatRestorePreviewSummary(
  backup: ProfileBackupEntry,
  preview: ProfileBackupPreviewResult | null,
  t: ReturnType<typeof useTranslation>["t"],
): string {
  if (!preview?.ok) {
    return `Restoring ${backup.filename} (${formatBackupTimestamp(backup.created_at)}) — ${formatBackupSummary(backup.summary)}.`;
  }
  return t("settings.backupPreviewSummary", {
    device: preview.source_device || "Local Device",
    version: String(preview.schema_version ?? "?"),
    profiles: String(preview.summary?.profiles ?? 0),
    playlists: String(preview.summary?.pinned ?? 0),
    offsets: String(preview.summary?.offsets ?? 0),
    hours: Number(preview.summary?.stats_hours ?? 0).toFixed(1),
  });
}

function formatRestoreDiffSummary(diff: NonNullable<ProfileBackupPreviewResult["diff"]>): string {
  return `+${diff.added_profiles ?? 0} new / ${diff.updated_profiles ?? 0} updated profiles · +${diff.added_pinned ?? 0} pinned · +${diff.added_offsets ?? 0} / ${diff.updated_offsets ?? 0} offsets`;
}

function renderBackupCancelButton(
  cancelBtnRef: RefObject<HTMLSpanElement | null>,
  isBusy: boolean,
  label: string,
  onCancel: () => void,
) {
  return (
    <span ref={cancelBtnRef} style={{ display: "inline-flex" }}>
      <DeckifyPillButton data-testid="cancel-restore-backup-btn" disabled={isBusy} style={{ minHeight: 44 }} onClick={() => onCancel()}>
        {label}
      </DeckifyPillButton>
    </span>
  );
}

function renderRestoreActionButtons(props: {
  cancelBtnRef: RefObject<HTMLSpanElement | null>;
  isBusy: boolean;
  previewLoading: boolean;
  isLayoutScope: boolean;
  hasIntegrityWarning: boolean;
  overrideUnlocked: boolean;
  t: ReturnType<typeof useTranslation>["t"];
  onCancel: () => void;
  onUnlockOverride: () => void;
  onConfirm: (mode: "merge" | "replace", allowUnverified: boolean) => void;
}) {
  const { cancelBtnRef, isBusy, previewLoading, isLayoutScope, hasIntegrityWarning, overrideUnlocked, t, onCancel, onUnlockOverride, onConfirm } = props;
  const actionDisabled = isBusy || previewLoading;
  return (
    <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
      {renderBackupCancelButton(cancelBtnRef, isBusy, t("common.cancel"), onCancel)}
      {hasIntegrityWarning && !overrideUnlocked ? (
        <DeckifyPillButton
          data-testid="import-anyway-backup-btn"
          disabled={actionDisabled}
          style={{ minHeight: 44, background: "rgba(229, 72, 77, 0.2)", color: "#FF8A8A", border: "1px solid rgba(229, 72, 77, 0.5)" }}
          onClick={onUnlockOverride}
        >
          {t("settings.backupImportAnyway")}
        </DeckifyPillButton>
      ) : isLayoutScope ? (
        <DeckifyPillButton data-testid="confirm-apply-layout-btn" active disabled={actionDisabled} style={{ minHeight: 44 }} onClick={() => onConfirm("merge", hasIntegrityWarning)}>
          {isBusy ? "Applying..." : t("layoutProfile.confirmApply")}
        </DeckifyPillButton>
      ) : (
        <>
          <DeckifyPillButton data-testid="merge-restore-backup-btn" disabled={actionDisabled} style={{ minHeight: 44 }} onClick={() => onConfirm("merge", hasIntegrityWarning)}>
            {isBusy ? "Restoring..." : t("settings.backupMerge")}
          </DeckifyPillButton>
          <DeckifyPillButton data-testid="replace-restore-backup-btn" active disabled={actionDisabled} style={{ minHeight: 44 }} onClick={() => onConfirm("replace", hasIntegrityWarning)}>
            {isBusy ? "Restoring..." : t("settings.backupOverwrite")}
          </DeckifyPillButton>
        </>
      )}
    </Focusable>
  );
};

const RESTORE_MODAL_OVERLAY_STYLE = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.85)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 250,
} as const;

const RESTORE_MODAL_PANEL_STYLE = {
  background: "#1C1C1C",
  border: "1px solid rgba(255,255,255,0.15)",
  borderRadius: 14,
  padding: 24,
  width: 480,
  maxWidth: "92%",
  display: "flex",
  flexDirection: "column",
  gap: 14,
} as const;

function renderLayoutPreviewDetails(
  preview: ProfileBackupPreviewResult,
  t: ReturnType<typeof useTranslation>["t"],
) {
  const changedKeys = Array.isArray(preview.changed_layout_keys) ? preview.changed_layout_keys : [];
  const protectedKeys = Array.isArray(preview.protected_local_keys) ? preview.protected_local_keys : [];
  const incomingMenuPos = parseValidMenuPosition(preview.ui_state?.steam_menu_position);

  return (
    <div data-testid="layout-preview-panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
          {t("layoutProfile.changedKeysLabel")}
        </div>
        {changedKeys.length === 0 ? (
          <div style={{ fontSize: 12, opacity: 0.72 }}>{t("layoutProfile.noChanges")}</div>
        ) : (
          <div style={{ maxHeight: 160, overflowY: "auto", borderRadius: 6, border: "1px solid rgba(255,255,255,0.1)" }}>
            <table
              data-testid="layout-preview-diff-table"
              style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}
            >
              <thead>
                <tr style={{ background: "rgba(255,255,255,0.06)", textAlign: "left" }}>
                  <th style={{ padding: "4px 8px" }}>Key</th>
                  <th style={{ padding: "4px 8px" }}>Current</th>
                  <th style={{ padding: "4px 8px" }}>Incoming</th>
                </tr>
              </thead>
              <tbody>
                {changedKeys.map((row) => (
                  <tr key={row.key} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                    <td style={{ padding: "4px 8px", fontFamily: "monospace" }}>{row.key}</td>
                    <td style={{ padding: "4px 8px", opacity: 0.72 }}>{formatDiffValue(row.current)}</td>
                    <td style={{ padding: "4px 8px", color: "#6FE092" }}>{formatDiffValue(row.incoming)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {incomingMenuPos !== null && (
        <div
          data-testid="layout-preview-ui-state"
          style={{ fontSize: 12, opacity: 0.85 }}
        >
          <strong>{t("layoutProfile.uiStateLabel")}:</strong>{" "}
          {t("layoutProfile.steamMenuPosLabel")}: {incomingMenuPos}
        </div>
      )}

      <div
        data-testid="layout-preview-protected-keys"
        style={{
          padding: "8px 10px",
          borderRadius: 6,
          background: "rgba(255, 193, 7, 0.1)",
          border: "1px solid rgba(255, 193, 7, 0.35)",
          fontSize: 11,
          lineHeight: 1.4,
        }}
      >
        <div style={{ fontWeight: 700, color: "#FFD54F", marginBottom: 2 }}>
          {t("layoutProfile.protectedKeysLabel")}
        </div>
        <div style={{ opacity: 0.8 }}>{t("layoutProfile.protectedKeysDesc")}</div>
        {protectedKeys.length > 0 && (
          <div style={{ marginTop: 4, fontFamily: "monospace", opacity: 0.78, wordBreak: "break-word" }}>
            {protectedKeys.join(", ")}
          </div>
        )}
      </div>
    </div>
  );
}

function renderRestorePreviewBody(input: {
  previewLoading: boolean;
  isLayoutScope: boolean;
  preview: ProfileBackupPreviewResult | null;
  previewSummaryText: string;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { previewLoading, isLayoutScope, preview, previewSummaryText, t } = input;
  if (previewLoading) {
    return <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.75 }}>{t("common.loading")}</p>;
  }
  if (isLayoutScope && preview?.ok) return renderLayoutPreviewDetails(preview, t);
  return <p data-testid="backup-preview-summary" style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>{previewSummaryText}</p>;
}

export const RestoreBackupConfirmModal: FC<RestoreBackupConfirmModalProps> = ({
  backup,
  preview = null,
  previewLoading = false,
  isBusy,
  onCancel,
  onConfirm,
}) => {
  const { t } = useTranslation();
  const modalRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLSpanElement | null>(null);
  const hasIntegrityWarning = Boolean(
    preview && (preview.checksum_valid === false || preview.version_mismatch === true)
  );
  const isLayoutScope = preview?.scope === "layout";
  const [overrideUnlocked, setOverrideUnlocked] = useState(false);

  useEffect(() => { setOverrideUnlocked(false); }, [backup.filename, hasIntegrityWarning]);

  const onCancelRef = useBackupModalFocus(
    modalRef,
    onCancel,
    hasIntegrityWarning ? cancelBtnRef : undefined,
  );
  const previewSummaryText = formatRestorePreviewSummary(backup, preview, t);

  return (
    <div ref={modalRef} data-testid="restore-backup-confirm-modal" style={RESTORE_MODAL_OVERLAY_STYLE}>
      <Focusable
        flow-children="column"
        onCancelButton={() => onCancelRef.current()}
        {...({ vgp_oncancel: () => onCancelRef.current() } as Record<string, unknown>)}
        style={RESTORE_MODAL_PANEL_STYLE}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#FFFFFF" }}>
          {isLayoutScope ? t("layoutProfile.previewTitle") : "Restore Profile Backup?"}
        </h3>
        {renderRestorePreviewBody({ previewLoading, isLayoutScope, preview, previewSummaryText, t })}
        {!isLayoutScope && preview?.ok && preview.diff && (
          <div style={{ fontSize: 12, opacity: 0.75, lineHeight: 1.4 }}>{formatRestoreDiffSummary(preview.diff)}</div>
        )}
        {hasIntegrityWarning && (
          <div
            role="alert"
            data-testid="backup-integrity-warning"
            style={{ padding: "10px 12px", borderRadius: 8, background: "rgba(229, 72, 77, 0.16)", border: "1px solid rgba(229, 72, 77, 0.5)", color: "#FF8A8A", fontSize: 13, lineHeight: 1.45 }}
          >
            {t("settings.backupIntegrityWarning")}
          </div>
        )}
        {renderRestoreActionButtons({
          cancelBtnRef,
          isBusy,
          previewLoading,
          isLayoutScope,
          hasIntegrityWarning,
          overrideUnlocked,
          t,
          onCancel,
          onUnlockOverride: () => setOverrideUnlocked(true),
          onConfirm,
        })}
      </Focusable>
    </div>
  );
};

export interface DeleteBackupConfirmModalProps {
  backup: ProfileBackupEntry;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const DeleteBackupConfirmModal: FC<DeleteBackupConfirmModalProps> = ({
  backup,
  isBusy,
  onCancel,
  onConfirm,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const onCancelRef = useBackupModalFocus(modalRef, onCancel);

  return (
    <div
      ref={modalRef}
      data-testid="delete-backup-confirm-modal"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.85)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 200,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={() => onCancelRef.current()}
        {...({ vgp_oncancel: () => onCancelRef.current() } as Record<string, unknown>)}
        style={{
          background: "#1C1C1C",
          border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: 14,
          padding: 24,
          width: 420,
          maxWidth: "90%",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#FF5555" }}>
          Delete Backup?
        </h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>
          {`Remove ${backup.filename} from ~/.config/deckify/backups/? This cannot be undone.`}
        </p>
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
        >
          <DeckifyPillButton
            data-testid="cancel-delete-backup-btn"
            disabled={isBusy}
            onClick={() => onCancel()}
          >
            Cancel
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="confirm-delete-backup-btn"
            disabled={isBusy}
            onClick={() => onConfirm()}
            style={{
              background: "rgba(255, 85, 85, 0.2)",
              color: "#FF5555",
              border: "1px solid rgba(255, 85, 85, 0.5)",
            }}
          >
            {isBusy ? "Deleting..." : "Delete Backup"}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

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
