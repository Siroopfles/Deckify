import { FC, RefObject, useEffect, useRef, useState } from "react";
import { Focusable, ToggleField } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { FaFileArchive, FaShieldAlt, FaTrashAlt } from "react-icons/fa";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { useVgpOnCancel } from "../../shared/hooks/useVgpOnCancel";

const COMPACT_BTN_STYLE = { width: "auto", minWidth: "auto", flexShrink: 0, borderRadius: 4 } as const;

function useModalEscapeAndFocus(
  modalRef: RefObject<HTMLDivElement | null>,
  onCancel: () => void,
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
  }, [modalRef]);

  return onCancelRef;
}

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
  const onCancelRef = useModalEscapeAndFocus(modalRef, onCancel);
  useVgpOnCancel(modalRef, () => onCancelRef.current());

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

interface DiagResult {
  path: string;
  sizeBytes: number;
  manifest: string[];
}

function usePrivacyDiagnostics(
  refreshStatus: () => void | Promise<void>,
  showToast: (msg: string) => void,
) {
  const [exporting, setExporting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [preserveBackups, setPreserveBackups] = useState(true);
  const [diagResult, setDiagResult] = useState<DiagResult | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleExportDiagnostics = async () => {
    if (exporting || resetting) return;
    setExporting(true);
    setErrorText(null);
    try {
      const res = await rpcClient.exportDiagnosticsZip();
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
      const res = await rpcClient.factoryReset(preserveBackups);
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

  return {
    exporting,
    resetting,
    showResetModal,
    setShowResetModal,
    preserveBackups,
    setPreserveBackups,
    diagResult,
    errorText,
    handleExportDiagnostics,
    handleConfirmFactoryReset,
  };
}

function renderDiagnosticsResultPanel(diagResult: DiagResult) {
  return (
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
  );
}

function renderDiagnosticsHeader() {
  return (
  <>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 8 }}>
      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8 }}>
        <FaShieldAlt /> Privacy &amp; Diagnostics
      </h3>
    </div>
    <p style={{ margin: "0 0 12px 0", fontSize: 14, opacity: 0.72, lineHeight: 1.5 }}>
      Export an anonymized diagnostics bundle (tokens &amp; secrets redacted, 0600 permissions) for bug reports, or wipe all local credentials and caches.
    </p>
  </>
  );
}

function renderDiagnosticsActions(props: {
  exporting: boolean;
  resetting: boolean;
  hasFeedback: boolean;
  onExport: () => void;
  onOpenReset: () => void;
}) {
  const { exporting, resetting, hasFeedback, onExport, onOpenReset } = props;
  return (
  <Focusable
    flow-children="horizontal"
    style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: hasFeedback ? 12 : 0 }}
  >
    <DeckifyPillButton
      data-testid="export-diagnostics-zip-btn"
      disabled={exporting || resetting}
      onClick={onExport}
      style={{ ...COMPACT_BTN_STYLE, border: "1px solid var(--deckify-accent, #1DB954)", padding: "8px 16px", display: "flex", alignItems: "center", gap: 8 }}
    >
      <FaFileArchive /> {exporting ? "Exporting..." : "Export Diagnostics Zip"}
    </DeckifyPillButton>
    <DeckifyPillButton
      data-testid="open-factory-reset-btn"
      disabled={exporting || resetting}
      onClick={onOpenReset}
      style={{ ...COMPACT_BTN_STYLE, border: "1px solid rgba(255, 107, 107, 0.65)", color: "#FF8A8A", padding: "8px 16px", display: "flex", alignItems: "center", gap: 8 }}
    >
      <FaTrashAlt /> Factory Reset / Clear All Local Data
    </DeckifyPillButton>
  </Focusable>
  );
}

export const PrivacyDiagnosticsCard: FC<PrivacyDiagnosticsCardProps> = ({
  refreshStatus,
  showToast,
}) => {
  const s = usePrivacyDiagnostics(refreshStatus, showToast);

  return (
    <div
      data-testid="privacy-diagnostics-card"
      style={{ marginBottom: 20, padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}
    >
      {renderDiagnosticsHeader()}
      {renderDiagnosticsActions({
        exporting: s.exporting,
        resetting: s.resetting,
        hasFeedback: Boolean(s.diagResult || s.errorText),
        onExport: () => void s.handleExportDiagnostics(),
        onOpenReset: () => s.setShowResetModal(true),
      })}
      {s.errorText && (
        <div
          data-testid="privacy-diagnostics-error"
          style={{
            marginBottom: s.diagResult ? 10 : 0,
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(220, 53, 69, 0.14)",
            border: "1px solid rgba(220, 53, 69, 0.45)",
            fontSize: 13,
            color: "#FF8A8A",
          }}
        >
          {s.errorText}
        </div>
      )}
      {s.diagResult && renderDiagnosticsResultPanel(s.diagResult)}
      {s.showResetModal && (
        <FactoryResetConfirmModal
          isBusy={s.resetting}
          preserveBackups={s.preserveBackups}
          onTogglePreserveBackups={s.setPreserveBackups}
          onCancel={() => { if (!s.resetting) s.setShowResetModal(false); }}
          onConfirm={() => void s.handleConfirmFactoryReset()}
        />
      )}
    </div>
  );
};
