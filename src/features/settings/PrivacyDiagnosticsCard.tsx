import { FC, useEffect, useRef, useState } from "react";
import { DialogButton, Focusable, ToggleField } from "@decky/ui";
import { callable } from "@decky/api";
import { FaFileArchive, FaShieldAlt, FaTrashAlt } from "react-icons/fa";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";

const backendFactoryReset = callable<
  [boolean],
  { ok: boolean; cleared?: string[]; preserved_backups?: boolean; error?: string }
>("factory_reset");

const backendExportDiagnosticsZip = callable<
  [],
  { ok: boolean; path?: string; size_bytes?: number; manifest?: string[]; error?: string }
>("export_diagnostics_zip");

const COMPACT_BTN_STYLE = { width: "auto", minWidth: "auto", flexShrink: 0 } as const;

export interface FactoryResetConfirmModalProps {
  isBusy: boolean;
  preserveBackups: boolean;
  onTogglePreserveBackups: (val: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export const FactoryResetConfirmModal: FC<FactoryResetConfirmModalProps> = ({
  isBusy,
  preserveBackups,
  onTogglePreserveBackups,
  onCancel,
  onConfirm,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    previousFocusRef.current =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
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
  }, []);

  return (
    <div
      ref={modalRef}
      data-testid="factory-reset-confirm-modal"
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
          border: "1px solid rgba(255,82,82,0.4)",
          borderRadius: 14,
          padding: 24,
          width: 480,
          maxWidth: "92%",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#FF6B6B" }}>
          Factory Reset / Clear All Local Data?
        </h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>
          This permanently removes local Spotify tokens, settings, listening stats database (deckify.db), and cached images/lyrics. You will need to sign in again.
        </p>
        <ToggleField
          label="Preserve profile backups (backups/)"
          description="Keep exported profile backup JSON files in ~/.config/deckify/backups/"
          checked={preserveBackups}
          disabled={isBusy}
          onChange={(val: boolean) => onTogglePreserveBackups(val)}
        />
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
        >
          <DeckifyPillButton
            data-testid="cancel-factory-reset-btn"
            disabled={isBusy}
            onClick={() => onCancel()}
          >
            Cancel
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="confirm-factory-reset-btn"
            active
            disabled={isBusy}
            onClick={() => onConfirm()}
            style={{
              background: "rgba(220, 53, 69, 0.85)",
              borderColor: "#FF6B6B",
            }}
          >
            {isBusy ? "Resetting..." : "Confirm Factory Reset"}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

export interface PrivacyDiagnosticsCardProps {
  refreshStatus: () => void | Promise<void>;
  showToast: (msg: string) => void;
}

export const PrivacyDiagnosticsCard: FC<PrivacyDiagnosticsCardProps> = ({
  refreshStatus,
  showToast,
}) => {
  const [exporting, setExporting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [preserveBackups, setPreserveBackups] = useState(true);
  const [diagResult, setDiagResult] = useState<{
    path: string;
    sizeBytes: number;
    manifest: string[];
  } | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleExportDiagnostics = async () => {
    if (exporting || resetting) return;
    setExporting(true);
    setErrorText(null);
    try {
      const res = await backendExportDiagnosticsZip();
      if (res?.ok && res.path) {
        const sizeBytes = Number(res.size_bytes ?? 0);
        const manifest = Array.isArray(res.manifest) ? res.manifest : [];
        setDiagResult({ path: res.path, sizeBytes, manifest });
        showToast(`Diagnostics saved: ${res.path}`);
      } else {
        const msg = res?.error || "Failed to export diagnostics zip";
        setErrorText(msg);
        showToast(msg);
      }
    } catch {
      const msg = "Failed to export diagnostics zip";
      setErrorText(msg);
      showToast(msg);
    } finally {
      setExporting(false);
    }
  };

  const handleConfirmFactoryReset = async () => {
    if (resetting || exporting) return;
    setResetting(true);
    setErrorText(null);
    try {
      const res = await backendFactoryReset(preserveBackups);
      if (res?.ok) {
        setShowResetModal(false);
        setDiagResult(null);
        await refreshStatus();
        showToast(
          preserveBackups
            ? "Local data cleared (backups preserved)"
            : "All local data and backups cleared"
        );
      } else {
        const msg = res?.error || "Factory reset failed";
        setErrorText(msg);
        showToast(msg);
      }
    } catch {
      const msg = "Factory reset failed";
      setErrorText(msg);
      showToast(msg);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      data-testid="privacy-diagnostics-card"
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
          <FaShieldAlt /> Privacy &amp; Diagnostics
        </h3>
      </div>

      <p style={{ margin: "0 0 12px 0", fontSize: 14, opacity: 0.72, lineHeight: 1.5 }}>
        Export an anonymized diagnostics bundle (tokens &amp; secrets redacted, 0600 permissions) for bug reports, or wipe all local credentials and caches.
      </p>

      <Focusable
        flow-children="horizontal"
        style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: diagResult || errorText ? 12 : 0 }}
      >
        <DialogButton
          data-testid="export-diagnostics-zip-btn"
          disabled={exporting || resetting}
          onClick={() => void handleExportDiagnostics()}
          style={{
            ...COMPACT_BTN_STYLE,
            border: "1px solid var(--deckify-accent, #1DB954)",
            padding: "8px 16px",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <FaFileArchive /> {exporting ? "Exporting..." : "Export Diagnostics Zip"}
        </DialogButton>

        <DialogButton
          data-testid="open-factory-reset-btn"
          disabled={exporting || resetting}
          onClick={() => setShowResetModal(true)}
          style={{
            ...COMPACT_BTN_STYLE,
            border: "1px solid rgba(255, 107, 107, 0.65)",
            color: "#FF8A8A",
            padding: "8px 16px",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <FaTrashAlt /> Factory Reset / Clear All Local Data
        </DialogButton>
      </Focusable>

      {errorText && (
        <div
          data-testid="privacy-diagnostics-error"
          style={{
            marginBottom: diagResult ? 10 : 0,
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(220, 53, 69, 0.14)",
            border: "1px solid rgba(220, 53, 69, 0.45)",
            fontSize: 13,
            color: "#FF8A8A",
          }}
        >
          {errorText}
        </div>
      )}

      {diagResult && (
        <div
          data-testid="diagnostics-zip-result"
          style={{
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(29, 185, 84, 0.1)",
            border: "1px solid rgba(29, 185, 84, 0.35)",
            fontSize: 13,
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 4 }}>
            Exported: <code data-testid="diagnostics-zip-path">{diagResult.path}</code> ({diagResult.sizeBytes} bytes)
          </div>
          <div style={{ opacity: 0.85, marginBottom: 4 }}>Included files:</div>
          <ul data-testid="diagnostics-zip-manifest" style={{ margin: 0, paddingLeft: 18 }}>
            {diagResult.manifest.map((entry) => (
              <li key={entry}>
                <code>{entry}</code>
              </li>
            ))}
          </ul>
        </div>
      )}

      {showResetModal && (
        <FactoryResetConfirmModal
          isBusy={resetting}
          preserveBackups={preserveBackups}
          onTogglePreserveBackups={setPreserveBackups}
          onCancel={() => {
            if (!resetting) setShowResetModal(false);
          }}
          onConfirm={() => void handleConfirmFactoryReset()}
        />
      )}
    </div>
  );
};
