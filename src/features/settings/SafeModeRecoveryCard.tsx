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
    case "cdp":
    case "cdp_9229":
      return t("safeMode.checkCdp");
    case "pipewire":
    case "audio":
      return t("safeMode.checkPipewire");
    case "storage":
    case "sqlite_settings":
      return t("safeMode.checkStorage");
    case "logs":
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

export const SafeModeRecoveryCard: FC<SafeModeRecoveryCardProps> = ({
  featureStatuses = [],
  refreshStatus,
  showToast,
}) => {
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

  const loadStatus = useCallback(async () => {
    try {
      const res = await rpcClient.getSafeModeStatus();
      if (res?.ok) {
        setSafeModeActive(Boolean(res.safe_mode_active));
        setHasSnapshot(Boolean(res.has_snapshot));
      }
    } catch {
      // Best-effort status load on mount
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleRunDiagnostics = async () => {
    if (runningDiagnostics || busyAction !== null) return;
    setRunningDiagnostics(true);
    setErrorText(null);
    setConfirmingDisable(false);
    setConfirmingOverride(false);
    try {
      const res = await rpcClient.runSafeModeDiagnostics();
      if (res?.ok) {
        setDiagnostics(res);
        if (typeof res.safe_mode_active === "boolean") setSafeModeActive(res.safe_mode_active);
        if (typeof res.has_snapshot === "boolean") setHasSnapshot(res.has_snapshot);
      } else {
        const msg = String(res?.error || "Diagnostics failed");
        setErrorText(msg);
        showToast(t("safeMode.failedToast", { error: msg }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorText(msg);
      showToast(t("safeMode.failedToast", { error: msg }));
    } finally {
      setRunningDiagnostics(false);
    }
  };

  const handleConfirmDisableFailing = async () => {
    const failing = diagnostics?.failing_features ?? [];
    if (failing.length === 0 || runningDiagnostics || busyAction !== null) return;
    setBusyAction("disable");
    setErrorText(null);
    try {
      const res = await rpcClient.activateSafeMode(failing, false);
      if (res?.ok) {
        setConfirmingDisable(false);
        setSafeModeActive(true);
        setHasSnapshot(true);
        await loadStatus();
        await refreshStatus?.();
        showToast(t("safeMode.disabledToast", { count: String(failing.length) }));
      } else {
        const msg = String(res?.error || "Failed to activate Safe Mode");
        setErrorText(msg);
        showToast(t("safeMode.failedToast", { error: msg }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorText(msg);
      showToast(t("safeMode.failedToast", { error: msg }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmManualOverride = async () => {
    if (selectedOverrideIds.length === 0 || runningDiagnostics || busyAction !== null) return;
    setBusyAction("disable");
    setErrorText(null);
    try {
      const res = await rpcClient.activateSafeMode(selectedOverrideIds, true);
      if (res?.ok) {
        setConfirmingOverride(false);
        setSelectedOverrideIds([]);
        setSafeModeActive(true);
        setHasSnapshot(true);
        await loadStatus();
        await refreshStatus?.();
        showToast(t("safeMode.disabledToast", { count: String(selectedOverrideIds.length) }));
      } else {
        const msg = String(res?.error || "Failed to activate Safe Mode override");
        setErrorText(msg);
        showToast(t("safeMode.failedToast", { error: msg }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorText(msg);
      showToast(t("safeMode.failedToast", { error: msg }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreSnapshot = async () => {
    if (runningDiagnostics || busyAction !== null) return;
    setBusyAction("restore");
    setErrorText(null);
    try {
      const res = await rpcClient.restoreSafeModeSnapshot();
      if (res?.ok) {
        setSafeModeActive(false);
        setHasSnapshot(false);
        setConfirmingDisable(false);
        setConfirmingOverride(false);
        await loadStatus();
        await refreshStatus?.();
        showToast(t("safeMode.restoredToast"));
      } else {
        const msg = String(res?.error || "Failed to restore snapshot");
        setErrorText(msg);
        showToast(t("safeMode.failedToast", { error: msg }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorText(msg);
      showToast(t("safeMode.failedToast", { error: msg }));
    } finally {
      setBusyAction(null);
    }
  };

  const toggleOverrideFeature = (featureId: string) => {
    setConfirmingOverride(false);
    setSelectedOverrideIds((prev) =>
      prev.includes(featureId) ? prev.filter((id) => id !== featureId) : [...prev, featureId],
    );
  };

  const checks = Array.isArray(diagnostics?.checks) ? diagnostics.checks : [];
  const failingFeatures = Array.isArray(diagnostics?.failing_features) ? diagnostics.failing_features : [];
  const isHealthy = Boolean(diagnostics && failingFeatures.length === 0);
  const optionalFeatures = featureStatuses.filter((f) => f.enabled !== false || f.quarantined);

  return (
    <div
      data-testid="safe-mode-recovery-card"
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
          gap: 10,
          marginBottom: 8,
          flexWrap: "wrap",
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
          <FaShieldAlt /> {t("safeMode.title")}
        </h3>
        {(safeModeActive || hasSnapshot) && (
          <span
            data-testid="safe-mode-active-badge"
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: "3px 8px",
              borderRadius: 999,
              background: "rgba(255, 193, 7, 0.16)",
              border: "1px solid rgba(255, 193, 7, 0.45)",
              color: "#FFD54F",
            }}
          >
            {t("safeMode.activeBadge")}
          </span>
        )}
      </div>

      <p style={{ margin: "0 0 12px 0", fontSize: 14, opacity: 0.72, lineHeight: 1.5 }}>
        {t("safeMode.desc")}
      </p>

      <Focusable
        flow-children="horizontal"
        style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 12 }}
      >
        <DeckifyPillButton
          data-testid="safe-mode-run-diagnostics-btn"
          disabled={runningDiagnostics || busyAction !== null}
          onClick={() => void handleRunDiagnostics()}
          style={{
            ...COMPACT_BTN_STYLE,
            border: "1px solid var(--deckify-accent, #1DB954)",
            padding: "8px 16px",
          }}
        >
          {runningDiagnostics ? t("safeMode.running") : t("safeMode.runDiagnostics")}
        </DeckifyPillButton>

        {(safeModeActive || hasSnapshot) && (
          <DeckifyPillButton
            data-testid="safe-mode-restore-btn"
            disabled={runningDiagnostics || busyAction !== null}
            onClick={() => void handleRestoreSnapshot()}
            style={{
              ...COMPACT_BTN_STYLE,
              border: "1px solid rgba(255, 193, 7, 0.55)",
              color: "#FFD54F",
              padding: "8px 16px",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <FaUndo size={12} />
            {busyAction === "restore" ? t("safeMode.restoring") : t("safeMode.restoreSnapshot")}
          </DeckifyPillButton>
        )}
      </Focusable>

      {errorText && (
        <div
          data-testid="safe-mode-error"
          style={{
            marginBottom: 12,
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

      {checks.length > 0 && (
        <div
          data-testid="safe-mode-checks-list"
          style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}
        >
          {checks.map((check) => {
            const badge = getStatusBadge(check.status, t);
            return (
              <div
                key={check.id}
                data-testid={`safe-mode-check-${check.id}`}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "8px 10px",
                  borderRadius: 8,
                  background: "rgba(0,0,0,0.22)",
                  border: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>{getCheckLabel(check, t)}</div>
                  {check.detail && (
                    <div style={{ fontSize: 12, opacity: 0.72, marginTop: 2, wordBreak: "break-word" }}>
                      {check.detail}
                    </div>
                  )}
                </div>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: badge.bg,
                    border: `1px solid ${badge.border}`,
                    color: badge.color,
                    flexShrink: 0,
                  }}
                >
                  {badge.label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {diagnostics && failingFeatures.length > 0 && (
        <div
          data-testid="safe-mode-failing-panel"
          style={{
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(220, 53, 69, 0.12)",
            border: "1px solid rgba(220, 53, 69, 0.4)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: "#FF8A8A" }}>
            <FaExclamationTriangle />
            {t("safeMode.failingTitle", { count: String(failingFeatures.length) })}
          </div>
          <div style={{ fontSize: 12, opacity: 0.85 }}>{failingFeatures.join(", ")}</div>
          <Focusable flow-children="horizontal" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {!confirmingDisable ? (
              <DeckifyPillButton
                data-testid="safe-mode-prepare-disable-btn"
                disabled={busyAction !== null}
                onClick={() => setConfirmingDisable(true)}
                style={{
                  ...COMPACT_BTN_STYLE,
                  padding: "6px 14px",
                  fontSize: 12,
                  border: "1px solid rgba(255, 107, 107, 0.65)",
                  color: "#FF8A8A",
                }}
              >
                {t("safeMode.disableSelected")}
              </DeckifyPillButton>
            ) : (
              <>
                {/* Cancel first so default gamepad focus lands on the safe action (D-16, FE-FEAT-19). */}
                <DeckifyPillButton
                  data-testid="safe-mode-cancel-disable-btn"
                  data-default-focus="true"
                  disabled={busyAction !== null || runningDiagnostics}
                  onClick={() => setConfirmingDisable(false)}
                  style={{ ...COMPACT_BTN_STYLE, padding: "6px 14px", fontSize: 12 }}
                >
                  {t("common.cancel")}
                </DeckifyPillButton>
                <DeckifyPillButton
                  data-testid="safe-mode-confirm-disable-btn"
                  disabled={busyAction !== null || runningDiagnostics}
                  onClick={() => void handleConfirmDisableFailing()}
                  style={{
                    ...COMPACT_BTN_STYLE,
                    padding: "6px 14px",
                    fontSize: 12,
                    background: "rgba(220, 53, 69, 0.85)",
                    border: "1px solid #FF6B6B",
                    color: "#FFFFFF",
                  }}
                >
                  {t("safeMode.confirmDisable")}
                </DeckifyPillButton>
              </>
            )}
          </Focusable>
        </div>
      )}

      {isHealthy && (
        <div
          data-testid="safe-mode-healthy-panel"
          style={{
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(29, 185, 84, 0.1)",
            border: "1px solid rgba(29, 185, 84, 0.35)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: "#6FE092" }}>
            <FaCheckCircle /> {t("safeMode.healthyTitle")}
          </div>
          <div style={{ fontSize: 12, opacity: 0.82, lineHeight: 1.45 }}>
            {t("safeMode.healthyDesc")}
          </div>
          <div>
            <DeckifyPillButton
              data-testid="safe-mode-override-toggle-btn"
              onClick={() => setOverrideOpen((prev) => !prev)}
              style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", fontSize: 12 }}
            >
              {t("safeMode.overrideToggle")}
            </DeckifyPillButton>
          </div>

          {overrideOpen && (
            <div
              data-testid="safe-mode-override-section"
              style={{
                padding: 10,
                borderRadius: 8,
                background: "rgba(0,0,0,0.28)",
                border: "1px solid rgba(255, 193, 7, 0.35)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ fontSize: 12, color: "#FFD54F", lineHeight: 1.4 }}>
                {t("safeMode.overrideWarning")}
              </div>
              <Focusable
                flow-children="horizontal"
                style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
              >
                {optionalFeatures.map((feat) => {
                  const selected = selectedOverrideIds.includes(feat.feature_id);
                  return (
                    <DeckifyPillButton
                      key={feat.feature_id}
                      data-testid={`safe-mode-override-opt-${feat.feature_id}`}
                      active={selected}
                      onClick={() => toggleOverrideFeature(feat.feature_id)}
                      style={{
                        ...COMPACT_BTN_STYLE,
                        padding: "4px 10px",
                        fontSize: 11,
                        border: selected
                          ? "1px solid #FFD54F"
                          : "1px solid rgba(255,255,255,0.16)",
                      }}
                    >
                      {feat.feature_id}
                    </DeckifyPillButton>
                  );
                })}
              </Focusable>
              {selectedOverrideIds.length > 0 && (
                <Focusable flow-children="horizontal" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {!confirmingOverride ? (
                    <DeckifyPillButton
                      data-testid="safe-mode-override-prepare-btn"
                      disabled={busyAction !== null}
                      onClick={() => setConfirmingOverride(true)}
                      style={{
                        ...COMPACT_BTN_STYLE,
                        padding: "6px 12px",
                        fontSize: 12,
                        border: "1px solid rgba(255, 193, 7, 0.55)",
                        color: "#FFD54F",
                      }}
                    >
                      {t("safeMode.disableSelected")}
                    </DeckifyPillButton>
                  ) : (
                    <>
                      {/* Cancel first so default gamepad focus lands on the safe action (D-16, FE-FEAT-19). */}
                      <DeckifyPillButton
                        data-testid="safe-mode-override-cancel-btn"
                        data-default-focus="true"
                        disabled={busyAction !== null || runningDiagnostics}
                        onClick={() => setConfirmingOverride(false)}
                        style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", fontSize: 12 }}
                      >
                        {t("common.cancel")}
                      </DeckifyPillButton>
                      <DeckifyPillButton
                        data-testid="safe-mode-override-confirm-btn"
                        disabled={busyAction !== null || runningDiagnostics}
                        onClick={() => void handleConfirmManualOverride()}
                        style={{
                          ...COMPACT_BTN_STYLE,
                          padding: "6px 12px",
                          fontSize: 12,
                          background: "rgba(220, 53, 69, 0.85)",
                          border: "1px solid #FF6B6B",
                          color: "#FFFFFF",
                        }}
                      >
                        {t("safeMode.confirmDisable")}
                      </DeckifyPillButton>
                    </>
                  )}
                </Focusable>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
