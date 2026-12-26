import { FC, useEffect, useState } from "react";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";

type DeckyHealth = Awaited<ReturnType<typeof rpcClient.getDeckyHealth>>;

const OK_COLOR = "var(--deckify-accent, #1DB954)";
const ERR_COLOR = "#FF5555";

export const DeckyHealthRow: FC = () => {
  const { t } = useTranslation();
  const [health, setHealth] = useState<DeckyHealth | null>(null);
  const [failed, setFailed] = useState(false);

  // Lazy, read-only: fetched once when System & Storage mounts.
  useEffect(() => {
    let cancelled = false;
    rpcClient
      .getDeckyHealth()
      .then((res) => {
        if (cancelled) return;
        if (res?.ok === false) setFailed(true);
        else setHealth(res ?? null);
      })
      .catch((err) => {
        console.debug("[DeckyHealthRow] Failed to load Decky health:", err);
        /* v8 ignore start -- error after unmount ignored */
        if (!cancelled) setFailed(true);
        /* v8 ignore stop -- end error after unmount ignored */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const unavailable = failed || !health;
  const cefPort = health?.cef_port ?? 9229;

  return (
    <div
      data-testid="decky-health-row"
      style={{
        marginBottom: 20, padding: 14, borderRadius: 10,
        background: "var(--deckify-surface, rgba(255,255,255,0.04))",
      }}
    >
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>
        {t("deckyHealth.title")}
      </h3>
      {unavailable ? (
        <p data-testid="decky-health-unavailable" style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)" }}>
          {t("deckyHealth.unavailable")}
        </p>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontSize: 12 }}>
          <span data-testid="decky-health-version">
            {t("deckyHealth.deckyVersion", { version: health?.decky_version ?? "?" })}
          </span>
          <span
            data-testid="decky-health-runtime"
            style={{ color: health?.plugin_runtime_ok ? OK_COLOR : ERR_COLOR }}
          >
            {health?.plugin_runtime_ok ? t("deckyHealth.runtimeOk") : t("deckyHealth.runtimeError")}
          </span>
          <span
            data-testid="decky-health-cef"
            style={{ color: health?.cef_cdp_reachable ? OK_COLOR : ERR_COLOR }}
          >
            {`${health?.cef_cdp_reachable ? t("deckyHealth.cefReachable") : t("deckyHealth.cefUnreachable")} (${cefPort})`}
          </span>
        </div>
      )}
    </div>
  );
};
