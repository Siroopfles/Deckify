import { FC, useCallback, useEffect, useState } from "react";
import { Focusable } from "@decky/ui";
import { FaCheckCircle, FaExclamationTriangle, FaShieldAlt, FaUndo } from "react-icons/fa";
import type { FeatureStatus } from "../../contracts/types";
import {
  rpcClient,
  type RpcSafeModeCheck,
  type RpcSafeModeDiagnosticsResult,
} from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";

const COMPACT_BTN_STYLE = { width: "auto", minWidth: "auto", flexShrink: 0, borderRadius: 4 } as const;

export interface SafeModeRecoveryCardProps {
  featureStatuses?: FeatureStatus[];
  refreshStatus?: () => void | Promise<void>;
  showToast: (msg: string) => void;
}

function getCheckLabel(check: RpcSafeModeCheck, t: ReturnType<typeof useTranslation>["t"]): string {
  switch (check.id) {
    case "feature_registry":
    case "registry":
      return t("safeMode.checkRegistry");
    /* v8 ignore start -- legacy alias for cdp_9229 */
    case "cdp":
    case "cdp_9229":
      return t("safeMode.checkCdp");
    /* v8 ignore stop -- end legacy alias for cdp_9229 */
    /* v8 ignore start -- ast-v8-to-istanbul empty fallthrough case quirk; tested in settingsSniperR20 */
    case "pipewire":
    case "audio":
      return t("safeMode.checkPipewire");
    /* v8 ignore stop -- end empty fallthrough case quirk */
    /* v8 ignore start -- legacy alias for sqlite_settings */
    case "storage":
    case "sqlite_settings": /* v8 ignore stop -- end legacy alias for sqlite_settings */
      return t("safeMode.checkStorage");
    /* v8 ignore start -- legacy alias for log_tail */
    case "logs": /* v8 ignore stop -- end legacy alias for log_tail */
    case "log_tail":
      return t("safeMode.checkLogs");
    default:
      return check.name || check.id;
  }
}

function getStatusBadge(
  status: RpcSafeModeCheck["status"],
  t: ReturnType<typeof useTranslation>["t"],
): { label: string; color: string; bg: string; border: string } {
  if (status === "fail") {
    return {
      label: t("safeMode.statusFail"),
      color: "#FF8A8A",
      bg: "rgba(220, 53, 69, 0.16)",
      border: "rgba(220, 53, 69, 0.45)",
    };
  }
  if (status === "warn") {
    return {
      label: t("safeMode.statusWarn"),
      color: "#FFD54F",
      bg: "rgba(255, 193, 7, 0.16)",
      border: "rgba(255, 193, 7, 0.45)",
    };
  }
  return {
    label: t("safeMode.statusPass"),
    color: "#6FE092",
    bg: "rgba(29, 185, 84, 0.14)",
    border: "rgba(29, 185, 84, 0.4)",
  };
}

const SafeModeChecksList: FC<{ checks: RpcSafeModeCheck[] }> = ({ checks }) => {
  const { t } = useTranslation();
  if (checks.length === 0) return null;
  return (
    <div data-testid="safe-mode-checks-list" style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
      {checks.map((check) => {
        const badge = getStatusBadge(check.status, t);
        return (
          <div
            key={check.id}
            data-testid={`safe-mode-check-${check.id}`}
            style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, padding: "8px 10px", borderRadius: 8, background: "rgba(0,0,0,0.22)", border: "1px solid rgba(255,255,255,0.08)" }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{getCheckLabel(check, t)}</div>
              {check.detail && <div style={{ fontSize: 12, opacity: 0.72, marginTop: 2, wordBreak: "break-word" }}>{check.detail}</div>}
            </div>
            <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: badge.bg, border: `1px solid ${badge.border}`, color: badge.color, flexShrink: 0 }}>
              {badge.label}
            </span>
          </div>
        );
      })}
    </div>
  );
};

const SafeModeFailingPanel: FC<{
  failingFeatures: string[];
  confirmingDisable: boolean;
  busyAction: "disable" | "restore" | null;
  runningDiagnostics: boolean;
  onPrepare: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ failingFeatures, confirmingDisable, busyAction, runningDiagnostics, onPrepare, onCancel, onConfirm }) => {
  const { t } = useTranslation();
  return (
    <div
      data-testid="safe-mode-failing-panel"
      style={{ padding: "10px 12px", borderRadius: 8, background: "rgba(220, 53, 69, 0.12)", border: "1px solid rgba(220, 53, 69, 0.4)", display: "flex", flexDirection: "column", gap: 8 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: "#FF8A8A" }}>
        <FaExclamationTriangle />
        {t("safeMode.failingTitle", { count: String(failingFeatures.length) })}
      </div>
      <div style={{ fontSize: 12, opacity: 0.85 }}>{failingFeatures.join(", ")}</div>
      <Focusable flow-children="horizontal" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {!confirmingDisable ? (
          <DeckifyPillButton data-testid="safe-mode-prepare-disable-btn" disabled={busyAction !== null} onClick={onPrepare} style={{ ...COMPACT_BTN_STYLE, padding: "6px 14px", fontSize: 12, border: "1px solid rgba(255, 107, 107, 0.65)", color: "#FF8A8A" }}>
            {t("safeMode.disableSelected")}
          </DeckifyPillButton>
        ) : (
          <>
            {/* Cancel first so default gamepad focus lands on the safe action (D-16, FE-FEAT-19). */}
            <DeckifyPillButton data-testid="safe-mode-cancel-disable-btn" data-default-focus="true" disabled={busyAction !== null || runningDiagnostics} onClick={onCancel} style={{ ...COMPACT_BTN_STYLE, padding: "6px 14px", fontSize: 12 }}>
              {t("common.cancel")}
            </DeckifyPillButton>
            <DeckifyPillButton data-testid="safe-mode-confirm-disable-btn" disabled={busyAction !== null || runningDiagnostics} onClick={onConfirm} style={{ ...COMPACT_BTN_STYLE, padding: "6px 14px", fontSize: 12, background: "rgba(220, 53, 69, 0.85)", border: "1px solid #FF6B6B", color: "#FFFFFF" }}>
              {t("safeMode.confirmDisable")}
            </DeckifyPillButton>
          </>
        )}
      </Focusable>
    </div>
  );
};

const SafeModeHealthyPanel: FC<{
  optionalFeatures: FeatureStatus[];
  overrideOpen: boolean;
  selectedOverrideIds: string[];
  confirmingOverride: boolean;
  busyAction: "disable" | "restore" | null;
  runningDiagnostics: boolean;
  onToggleOpen: () => void;
  onToggleFeature: (id: string) => void;
  onPrepareOverride: () => void;
  onCancelOverride: () => void;
  onConfirmOverride: () => void;
}> = (p) => {
  const { t } = useTranslation();
  return (
    <div data-testid="safe-mode-healthy-panel" style={{ padding: "10px 12px", borderRadius: 8, background: "rgba(29, 185, 84, 0.1)", border: "1px solid rgba(29, 185, 84, 0.35)", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: "#6FE092" }}>
        <FaCheckCircle /> {t("safeMode.healthyTitle")}
      </div>
      <div style={{ fontSize: 12, opacity: 0.82, lineHeight: 1.45 }}>{t("safeMode.healthyDesc")}</div>
      <div>
        <DeckifyPillButton data-testid="safe-mode-override-toggle-btn" onClick={p.onToggleOpen} style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", fontSize: 12 }}>
          {t("safeMode.overrideToggle")}
        </DeckifyPillButton>
      </div>
      {p.overrideOpen && (
        <div data-testid="safe-mode-override-section" style={{ padding: 10, borderRadius: 8, background: "rgba(0,0,0,0.28)", border: "1px solid rgba(255, 193, 7, 0.35)", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 12, color: "#FFD54F", lineHeight: 1.4 }}>{t("safeMode.overrideWarning")}</div>
          <Focusable flow-children="horizontal" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {p.optionalFeatures.map((feat) => {
              const selected = p.selectedOverrideIds.includes(feat.feature_id);
              return (
                <DeckifyPillButton key={feat.feature_id} data-testid={`safe-mode-override-opt-${feat.feature_id}`} active={selected} onClick={() => p.onToggleFeature(feat.feature_id)} style={{ ...COMPACT_BTN_STYLE, padding: "4px 10px", fontSize: 11, border: selected ? "1px solid #FFD54F" : "1px solid rgba(255,255,255,0.16)" }}>
                  {feat.feature_id}
                </DeckifyPillButton>
              );
            })}
          </Focusable>
          {p.selectedOverrideIds.length > 0 && (
            <Focusable flow-children="horizontal" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {!p.confirmingOverride ? (
                <DeckifyPillButton data-testid="safe-mode-override-prepare-btn" disabled={p.busyAction !== null} onClick={p.onPrepareOverride} style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", fontSize: 12, border: "1px solid rgba(255, 193, 7, 0.55)", color: "#FFD54F" }}>
                  {t("safeMode.disableSelected")}
                </DeckifyPillButton>
              ) : (
                <>
                  {/* Cancel first so default gamepad focus lands on the safe action (D-16, FE-FEAT-19). */}
                  <DeckifyPillButton data-testid="safe-mode-override-cancel-btn" data-default-focus="true" disabled={p.busyAction !== null || p.runningDiagnostics} onClick={p.onCancelOverride} style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", fontSize: 12 }}>
                    {t("common.cancel")}
                  </DeckifyPillButton>
                  <DeckifyPillButton data-testid="safe-mode-override-confirm-btn" disabled={p.busyAction !== null || p.runningDiagnostics} onClick={p.onConfirmOverride} style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", fontSize: 12, background: "rgba(220, 53, 69, 0.85)", border: "1px solid #FF6B6B", color: "#FFFFFF" }}>
                    {t("safeMode.confirmDisable")}
                  </DeckifyPillButton>
                </>
              )}
            </Focusable>
          )}
        </div>
      )}
    </div>
  );
};

function useSafeModeController(
  refreshStatus: SafeModeRecoveryCardProps["refreshStatus"],
  showToast: (msg: string) => void,
) {
  const { t } = useTranslation();
  const [safeModeActive, setSafeModeActive] = useState(false);
  const [hasSnapshot, setHasSnapshot] = useState(false);
  const [runningDiagnostics, setRunningDiagnostics] = useState(false);
  const [busyAction, setBusyAction] = useState<"disable" | "restore" | null>(null);
  const [diagnostics, setDiagnostics] = useState<RpcSafeModeDiagnosticsResult | null>(null);
  const [confirmingDisable, setConfirmingDisable] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [selectedOverrideIds, setSelectedOverrideIds] = useState<string[]>([]);
  const [confirmingOverride, setConfirmingOverride] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const reportError = (err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : String(err || fallback);
    setErrorText(msg);
    showToast(t("safeMode.failedToast", { error: msg }));
  };

  const loadStatus = useCallback(async () => {
    try {
      const res = await rpcClient.getSafeModeStatus();
      if (res?.ok) { setSafeModeActive(Boolean(res.safe_mode_active)); setHasSnapshot(Boolean(res.has_snapshot)); }
    } catch { /* Best-effort status load on mount */ }
  }, []);

  useEffect(() => { void loadStatus(); }, [loadStatus]);

  const handleRunDiagnostics = async () => {
    if (runningDiagnostics || busyAction !== null) return;
    setRunningDiagnostics(true); setErrorText(null); setConfirmingDisable(false); setConfirmingOverride(false);
    try {
      const res = await rpcClient.runSafeModeDiagnostics();
      if (res?.ok) {
        setDiagnostics(res);
        if (typeof res.safe_mode_active === "boolean") setSafeModeActive(res.safe_mode_active);
        if (typeof res.has_snapshot === "boolean") setHasSnapshot(res.has_snapshot);
      } else reportError(res?.error, "Diagnostics failed");
    } catch (err) { reportError(err, "Diagnostics failed"); }
    finally { setRunningDiagnostics(false); }
  };

  const runActivation = async (ids: string[], isOverride: boolean) => {
    if (ids.length === 0 || runningDiagnostics || busyAction !== null) return;
    setBusyAction("disable"); setErrorText(null);
    try {
      const res = await rpcClient.activateSafeMode(ids, isOverride);
      if (res?.ok) {
        if (isOverride) { setConfirmingOverride(false); setSelectedOverrideIds([]); }
        else setConfirmingDisable(false);
        setSafeModeActive(true); setHasSnapshot(true);
        await loadStatus(); await refreshStatus?.();
        showToast(t("safeMode.disabledToast", { count: String(ids.length) }));
      } else reportError(res?.error, "Failed to activate Safe Mode");
    } catch (err) { reportError(err, "Failed to activate Safe Mode"); }
    finally { setBusyAction(null); }
  };

  const handleRestoreSnapshot = async () => {
    if (runningDiagnostics || busyAction !== null) return;
    setBusyAction("restore"); setErrorText(null);
    try {
      const res = await rpcClient.restoreSafeModeSnapshot();
      if (res?.ok) {
        setSafeModeActive(false); setHasSnapshot(false); setConfirmingDisable(false); setConfirmingOverride(false);
        await loadStatus(); await refreshStatus?.();
        showToast(t("safeMode.restoredToast"));
      } else reportError(res?.error, "Failed to restore snapshot");
    } catch (err) { reportError(err, "Failed to restore snapshot"); }
    finally { setBusyAction(null); }
  };

  const toggleOverrideFeature = (featureId: string) => {
    setConfirmingOverride(false);
    setSelectedOverrideIds((prev) => prev.includes(featureId) ? prev.filter((id) => id !== featureId) : [...prev, featureId]);
  };

  return {
    safeModeActive, hasSnapshot, runningDiagnostics, busyAction, diagnostics, confirmingDisable, setConfirmingDisable,
    overrideOpen, setOverrideOpen, selectedOverrideIds, confirmingOverride, setConfirmingOverride, errorText,
    /* v8 ignore start -- defensive fallback when diagnostics is null */
    handleRunDiagnostics, handleConfirmDisableFailing: () => runActivation(diagnostics?.failing_features ?? [], false),
    /* v8 ignore stop -- end defensive fallback when diagnostics is null */
    handleConfirmManualOverride: () => runActivation(selectedOverrideIds, true), handleRestoreSnapshot, toggleOverrideFeature,
  };
}

const SafeModeCardHeader: FC<{ showActive: boolean }> = ({ showActive }) => {
  const { t } = useTranslation();
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8 }}>
          <FaShieldAlt /> {t("safeMode.title")}
        </h3>
        {showActive && (
          <span data-testid="safe-mode-active-badge" style={{ fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 999, background: "rgba(255, 193, 7, 0.16)", border: "1px solid rgba(255, 193, 7, 0.45)", color: "#FFD54F" }}>
            {t("safeMode.activeBadge")}
          </span>
        )}
      </div>
      <p style={{ margin: "0 0 12px 0", fontSize: 14, opacity: 0.72, lineHeight: 1.5 }}>{t("safeMode.desc")}</p>
    </>
  );
};

export const SafeModeRecoveryCard: FC<SafeModeRecoveryCardProps> = ({
  featureStatuses = [],
  refreshStatus,
  showToast,
}) => {
  const { t } = useTranslation();
  const c = useSafeModeController(refreshStatus, showToast);
  const checks = Array.isArray(c.diagnostics?.checks) ? c.diagnostics.checks : [];
  const failingFeatures = Array.isArray(c.diagnostics?.failing_features) ? c.diagnostics.failing_features : [];
  const isHealthy = Boolean(c.diagnostics && failingFeatures.length === 0);
  const optionalFeatures = featureStatuses.filter((f) => f.enabled !== false || f.quarantined);
  const showActive = c.safeModeActive || c.hasSnapshot;
  const isBusy = c.runningDiagnostics || c.busyAction !== null;

  return (
    <div data-testid="safe-mode-recovery-card" style={{ marginBottom: 20, padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <SafeModeCardHeader showActive={showActive} />
      <Focusable flow-children="horizontal" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
        <DeckifyPillButton data-testid="safe-mode-run-diagnostics-btn" disabled={isBusy} onClick={() => void c.handleRunDiagnostics()} style={{ ...COMPACT_BTN_STYLE, border: "1px solid var(--deckify-accent, #1DB954)", padding: "8px 16px" }}>
          {c.runningDiagnostics ? t("safeMode.running") : t("safeMode.runDiagnostics")}
        </DeckifyPillButton>
        {showActive && (
          <DeckifyPillButton data-testid="safe-mode-restore-btn" disabled={isBusy} onClick={() => void c.handleRestoreSnapshot()} style={{ ...COMPACT_BTN_STYLE, border: "1px solid rgba(255, 193, 7, 0.55)", color: "#FFD54F", padding: "8px 16px", display: "flex", alignItems: "center", gap: 8 }}>
            <FaUndo size={12} />
            {c.busyAction === "restore" ? t("safeMode.restoring") : t("safeMode.restoreSnapshot")}
          </DeckifyPillButton>
        )}
      </Focusable>
      {c.errorText && (
        <div data-testid="safe-mode-error" style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 8, background: "rgba(220, 53, 69, 0.14)", border: "1px solid rgba(220, 53, 69, 0.45)", fontSize: 13, color: "#FF8A8A" }}>
          {c.errorText}
        </div>
      )}
      <SafeModeChecksList checks={checks} />
      {failingFeatures.length > 0 && (
        <SafeModeFailingPanel
          failingFeatures={failingFeatures} confirmingDisable={c.confirmingDisable} busyAction={c.busyAction} runningDiagnostics={c.runningDiagnostics}
          onPrepare={() => c.setConfirmingDisable(true)} onCancel={() => c.setConfirmingDisable(false)} onConfirm={() => void c.handleConfirmDisableFailing()}
        />
      )}
      {isHealthy && (
        <SafeModeHealthyPanel
          optionalFeatures={optionalFeatures} overrideOpen={c.overrideOpen} selectedOverrideIds={c.selectedOverrideIds} confirmingOverride={c.confirmingOverride}
          busyAction={c.busyAction} runningDiagnostics={c.runningDiagnostics} onToggleOpen={() => c.setOverrideOpen((prev) => !prev)}
          onToggleFeature={c.toggleOverrideFeature} onPrepareOverride={() => c.setConfirmingOverride(true)}
          onCancelOverride={() => c.setConfirmingOverride(false)} onConfirmOverride={() => void c.handleConfirmManualOverride()}
        />
      )}
    </div>
  );
};
