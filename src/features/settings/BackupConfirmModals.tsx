import { FC, RefObject, useEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import type { RpcBackupScope, RpcLayoutKeyDiff } from "../../core/rpcClient";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { useVgpOnCancel } from "../../shared/hooks/useVgpOnCancel";
import {
  ProfileBackupEntry,
  ProfileBackupSummary,
} from "../../contracts/types";
import { useTranslation } from "../../i18n";

export type BackupSource = "backups" | "downloads";
export type BackupMode = RpcBackupScope;

export function parseValidMenuPosition(raw: unknown): number | null {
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
      if (e.key === "Escape") {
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
}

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
  useVgpOnCancel(modalRef, () => onCancelRef.current());
  const previewSummaryText = formatRestorePreviewSummary(backup, preview, t);

  return (
    <div ref={modalRef} data-testid="restore-backup-confirm-modal" style={RESTORE_MODAL_OVERLAY_STYLE}>
      <Focusable
        flow-children="column"
        onCancelButton={() => onCancelRef.current()}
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
  useVgpOnCancel(modalRef, () => onCancelRef.current());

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
