import { FC, useCallback, useEffect, useRef, useState } from "react";
import { DialogButton, Focusable } from "@decky/ui";
import { callable } from "@decky/api";
import { FaHdd, FaTrashAlt, FaUndo } from "react-icons/fa";
import {
  ProfileBackupEntry,
  ProfileBackupRestoreResult,
  ProfileBackupSummary,
} from "../../types";

const backendCreateProfileBackup = callable<
  [],
  {
    ok: boolean;
    filename?: string;
    created_at?: string;
    size_bytes?: number;
    summary?: ProfileBackupSummary;
    error?: string;
  }
>("create_profile_backup");

const backendListProfileBackups = callable<
  [],
  { ok: boolean; backups?: ProfileBackupEntry[]; error?: string }
>("list_profile_backups");

const backendRestoreProfileBackup = callable<
  [string, "replace" | "merge"],
  ProfileBackupRestoreResult
>("restore_profile_backup");

const backendDeleteProfileBackup = callable<
  [string],
  { ok: boolean; error?: string }
>("delete_profile_backup");

const COMPACT_BTN_STYLE = { width: "auto", minWidth: "auto", flexShrink: 0 } as const;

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
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: (mode: "merge" | "replace") => void;
}

export const RestoreBackupConfirmModal: FC<RestoreBackupConfirmModalProps> = ({
  backup,
  isBusy,
  onCancel,
  onConfirm,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const target =
              cancelBtnRef.current ??
              (modalRef.current?.querySelector('button, [tabindex="0"]') as HTMLElement | null);
            target?.focus?.();
          })
        : 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", onKeyDown, true);
    }
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) {
        cancelAnimationFrame(rafId);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", onKeyDown, true);
      }
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [onCancel]);

  return (
    <div
      ref={modalRef}
      data-testid="restore-backup-confirm-modal"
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
        onCancelButton={() => onCancel()}
        {...({ vgp_oncancel: () => onCancel() } as Record<string, unknown>)}
        style={{
          background: "#1C1C1C",
          border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: 14,
          padding: 24,
          width: 460,
          maxWidth: "92%",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#FFFFFF" }}>
          Restore Profile Backup?
        </h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>
          {`Restoring ${backup.filename} (${formatBackupTimestamp(backup.created_at)}) — ${formatBackupSummary(backup.summary)}. Choose Replace to overwrite settings and stats, or Merge to combine them with your current setup. Your Spotify login tokens are preserved.`}
        </p>
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}
        >
          <DialogButton
            ref={cancelBtnRef as any}
            data-testid="cancel-restore-backup-btn"
            disabled={isBusy}
            onClick={() => onCancel()}
            style={COMPACT_BTN_STYLE}
          >
            Cancel
          </DialogButton>
          <DialogButton
            data-testid="merge-restore-backup-btn"
            disabled={isBusy}
            onClick={() => onConfirm("merge")}
            style={COMPACT_BTN_STYLE}
          >
            {isBusy ? "Restoring..." : "Merge"}
          </DialogButton>
          <DialogButton
            data-testid="replace-restore-backup-btn"
            disabled={isBusy}
            onClick={() => onConfirm("replace")}
            style={{
              ...COMPACT_BTN_STYLE,
              background: "var(--deckify-accent, #1DB954)",
              color: "#000000",
              fontWeight: 700,
            }}
          >
            {isBusy ? "Restoring..." : "Replace"}
          </DialogButton>
        </Focusable>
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
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const target =
              cancelBtnRef.current ??
              (modalRef.current?.querySelector('button, [tabindex="0"]') as HTMLElement | null);
            target?.focus?.();
          })
        : 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", onKeyDown, true);
    }
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) {
        cancelAnimationFrame(rafId);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", onKeyDown, true);
      }
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [onCancel]);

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
        onCancelButton={() => onCancel()}
        {...({ vgp_oncancel: () => onCancel() } as Record<string, unknown>)}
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
          <DialogButton
            ref={cancelBtnRef as any}
            data-testid="cancel-delete-backup-btn"
            disabled={isBusy}
            onClick={() => onCancel()}
            style={COMPACT_BTN_STYLE}
          >
            Cancel
          </DialogButton>
          <DialogButton
            data-testid="confirm-delete-backup-btn"
            disabled={isBusy}
            onClick={() => onConfirm()}
            style={{
              ...COMPACT_BTN_STYLE,
              background: "rgba(255, 85, 85, 0.2)",
              color: "#FF5555",
              border: "1px solid rgba(255, 85, 85, 0.5)",
            }}
          >
            {isBusy ? "Deleting..." : "Delete Backup"}
          </DialogButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

export interface BackupManagerCardProps {
  refreshStatus: () => void | Promise<void>;
  showToast: (msg: string) => void;
}

export const BackupManagerCard: FC<BackupManagerCardProps> = ({
  refreshStatus,
  showToast,
}) => {
  const [backups, setBackups] = useState<ProfileBackupEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<"restoring" | "deleting" | null>(null);
  const [pendingRestore, setPendingRestore] = useState<ProfileBackupEntry | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ProfileBackupEntry | null>(null);
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    try {
      const res = await backendListProfileBackups();
      if (res?.ok) {
        setBackups(Array.isArray(res.backups) ? res.backups : []);
        setErrorText(null);
      } else {
        setErrorText(
          res?.error ||
            "Backup action failed. Verify the backup file is valid JSON and try again."
        );
      }
    } catch {
      setErrorText("Backup action failed. Verify the backup file is valid JSON and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleCreateBackup = async () => {
    if (creating || busyAction !== null) return;
    setCreating(true);
    setErrorText(null);
    try {
      const res = await backendCreateProfileBackup();
      if (res?.ok) {
        showToast(`Backup saved: ${res.filename ?? "snapshot"}`);
        await loadBackups();
      } else {
        const msg =
          res?.error ||
          "Backup action failed. Verify the backup file is valid JSON and try again.";
        setErrorText(msg);
        showToast(msg);
      }
    } catch {
      const msg = "Backup action failed. Verify the backup file is valid JSON and try again.";
      setErrorText(msg);
      showToast(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmRestore = async (mode: "merge" | "replace") => {
    if (!pendingRestore || busyAction !== null) return;
    setBusyAction("restoring");
    setErrorText(null);
    try {
      const res = await backendRestoreProfileBackup(pendingRestore.filename, mode);
      if (res?.ok) {
        setPendingRestore(null);
        await refreshStatus();
        if (Array.isArray(res.warnings) && res.warnings.length > 0) {
          const warnMsg = res.warnings.join(" ");
          setWarningBanner(warnMsg);
          showToast(warnMsg);
        } else {
          setWarningBanner(null);
          showToast(`Profile restored (${mode})`);
        }
      } else {
        const msg =
          res?.error ||
          "Backup action failed. Verify the backup file is valid JSON and try again.";
        setErrorText(msg);
        showToast(msg);
      }
    } catch {
      const msg = "Backup action failed. Verify the backup file is valid JSON and try again.";
      setErrorText(msg);
      showToast(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || busyAction !== null) return;
    const filename = pendingDelete.filename;
    setBusyAction("deleting");
    setErrorText(null);
    try {
      const res = await backendDeleteProfileBackup(filename);
      if (res?.ok) {
        setPendingDelete(null);
        showToast(`Deleted ${filename}`);
        await loadBackups();
      } else {
        const msg =
          res?.error ||
          "Backup action failed. Verify the backup file is valid JSON and try again.";
        setErrorText(msg);
        showToast(msg);
      }
    } catch {
      const msg = "Backup action failed. Verify the backup file is valid JSON and try again.";
      setErrorText(msg);
      showToast(msg);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      data-testid="backup-manager-card"
      style={{
        marginBottom: 20,
        padding: "12px 16px",
        borderRadius: 10,
        background: "rgba(255,255,255,0.04)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 8,
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: 16,
            fontWeight: 700,
            color: "var(--deckify-accent, #1DB954)",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <FaHdd /> Profile Backup &amp; Restore
        </h3>
        <DialogButton
          data-testid="create-backup-btn"
          disabled={creating || busyAction !== null}
          onClick={() => void handleCreateBackup()}
          style={{
            ...COMPACT_BTN_STYLE,
            border: "1px solid var(--deckify-accent, #1DB954)",
            padding: "8px 16px",
          }}
        >
          {creating ? "Creating..." : "Create Backup"}
        </DialogButton>
      </div>

      <p style={{ margin: "0 0 12px 0", fontSize: 14, opacity: 0.72, lineHeight: 1.5 }}>
        Save a secret-redacted JSON snapshot of your settings, game profiles, lyric offsets, pinned playlists, and Deck Wrapped stats to ~/.config/deckify/backups/.
      </p>

      {warningBanner && (
        <div
          data-testid="backup-warning-banner"
          style={{
            marginBottom: 12,
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(255, 193, 7, 0.14)",
            border: "1px solid rgba(255, 193, 7, 0.45)",
            fontSize: 13,
            lineHeight: 1.4,
            color: "#FFD54F",
          }}
        >
          {warningBanner}
        </div>
      )}

      {errorText && (
        <div
          data-testid="backup-error-banner"
          style={{
            marginBottom: 12,
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(255, 85, 85, 0.14)",
            border: "1px solid rgba(255, 85, 85, 0.45)",
            fontSize: 13,
            lineHeight: 1.4,
            color: "#FF8A8A",
          }}
        >
          {errorText}
        </div>
      )}

      {loading && backups.length === 0 ? (
        <div style={{ fontSize: 13, opacity: 0.7, padding: "8px 0" }}>
          Loading saved backups...
        </div>
      ) : backups.length === 0 ? (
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
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {backups.map((entry) => (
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
                <DialogButton
                  data-testid={`restore-backup-btn-${entry.filename}`}
                  disabled={busyAction !== null || creating}
                  onClick={() => setPendingRestore(entry)}
                  style={{
                    ...COMPACT_BTN_STYLE,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 12px",
                  }}
                >
                  <FaUndo size={11} /> Restore
                </DialogButton>
                <DialogButton
                  data-testid={`delete-backup-btn-${entry.filename}`}
                  disabled={busyAction !== null || creating}
                  onClick={() => setPendingDelete(entry)}
                  style={{
                    ...COMPACT_BTN_STYLE,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 12px",
                    background: "rgba(255, 85, 85, 0.16)",
                    color: "#FF5555",
                    border: "1px solid rgba(255, 85, 85, 0.4)",
                  }}
                >
                  <FaTrashAlt size={11} /> Delete
                </DialogButton>
              </Focusable>
            </div>
          ))}
        </div>
      )}

      {pendingRestore && (
        <RestoreBackupConfirmModal
          backup={pendingRestore}
          isBusy={busyAction === "restoring"}
          onCancel={() => setPendingRestore(null)}
          onConfirm={(mode) => void handleConfirmRestore(mode)}
        />
      )}

      {pendingDelete && (
        <DeleteBackupConfirmModal
          backup={pendingDelete}
          isBusy={busyAction === "deleting"}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}
    </div>
  );
};
