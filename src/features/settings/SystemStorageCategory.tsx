import { FC, useEffect, useState } from "react";
import { Focusable, TextField, ToggleField } from "@decky/ui";
import type { StatusResponse } from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { BackupManagerCard } from "./BackupManagerCard";
import { PrivacyDiagnosticsCard } from "./PrivacyDiagnosticsCard";
import { SafeModeRecoveryCard } from "./SafeModeRecoveryCard";
import { StorageDashboardCard } from "./StorageDashboardCard";
import { DeckyHealthRow } from "./DeckyHealthRow";
import type { SettingsEntry } from "./settingsRegistry";
import {
  OfflineTravelSection,
  SettingsMap,
  SettingsTabProps,
  firstDefined,
  readBoolSetting,
  readNumSetting,
  readStrSetting,
  renderDevDeprecationBanner,
  renderModulesAdvancedCard,
  renderResilienceSettingsCard,
  resolveOfflineProps,
  useSettingsTabController,
} from "./settingsCards";

const WOL_MAC_RE = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/;

export interface WolHostItem {
  id: string;
  name: string;
  mac: string;
  broadcast_ip: string;
  port: number;
}

function normalizeWolHostList(raw: unknown): WolHostItem[] {
  if (!Array.isArray(raw)) return [];
  const out: WolHostItem[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const rec = item as Record<string, unknown>;
    const mac = typeof rec.mac === "string" ? rec.mac.trim() : "";
    if (!mac) return;
    const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : mac;
    const broadcast_ip =
      typeof rec.broadcast_ip === "string" && rec.broadcast_ip.trim()
        ? rec.broadcast_ip.trim()
        : "255.255.255.255";
    const port = typeof rec.port === "number" && Number.isFinite(rec.port) ? rec.port : 9;
    const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `${mac}-${idx}`;
    out.push({ id, name, mac, broadcast_ip, port });
  });
  return out;
}

const SECRET_INPUT_STYLE = {
  width: "100%",
  boxSizing: "border-box" as const,
  padding: "8px 10px",
  borderRadius: 6,
  border: "1px solid rgba(255,255,255,0.18)",
  background: "rgba(0,0,0,0.35)",
  color: "#FFFFFF",
  fontSize: 13,
};

export const WolSettingsCard: FC<{
  hosts: WolHostItem[];
  updateSetting: (key: string, val: unknown) => Promise<void> | void;
  showToast: (msg: string) => void;
  t: ReturnType<typeof useTranslation>["t"];
}> = ({ hosts, updateSetting, showToast, t }) => {
  const [name, setName] = useState("");
  const [mac, setMac] = useState("");
  const [broadcastIp, setBroadcastIp] = useState("255.255.255.255");
  const [port, setPort] = useState("9");
  const [macError, setMacError] = useState<string | null>(null);
  const [wakingId, setWakingId] = useState<string | null>(null);

  const handleAdd = async () => {
    const cleanedMac = mac.trim();
    if (!WOL_MAC_RE.test(cleanedMac) || (cleanedMac.includes(":") && cleanedMac.includes("-"))) {
      setMacError(t("wol.invalidMac"));
      return;
    }
    setMacError(null);
    const parsedPort = Number.parseInt(port, 10);
    const safePort = Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 9;
    const safeName = name.trim() || cleanedMac.toUpperCase();
    const safeBroadcast = broadcastIp.trim() || "255.255.255.255";
    const nextHost: WolHostItem = {
      id: `${Date.now()}`,
      name: safeName,
      mac: cleanedMac.replace(/-/g, ":").toUpperCase(),
      broadcast_ip: safeBroadcast,
      port: safePort,
    };
    await updateSetting("wol_hosts", [...hosts, nextHost]);
    setName("");
    setMac("");
    setBroadcastIp("255.255.255.255");
    setPort("9");
  };

  const handleRemove = async (id: string) => {
    const nextHosts = hosts.filter((h) => h.id !== id);
    await updateSetting("wol_hosts", nextHosts);
  };

  const handleWake = async (host: WolHostItem) => {
    setWakingId(host.id);
    try {
      const res = await rpcClient.sendWolPacket(host.mac, host.broadcast_ip, host.port);
      if (res?.ok) {
        showToast(t("wol.wakeSent", { name: host.name }));
      } else {
        showToast(String(res?.error || `Failed to wake ${host.name}`));
      }
    } catch {
      showToast(`Failed to wake ${host.name}`);
    } finally {
      setWakingId(null);
    }
  };

  return (
    <div
      data-testid="settings-wol-card"
      style={{
        marginBottom: 20,
        padding: 14,
        borderRadius: 10,
        background: "var(--deckify-surface, rgba(255,255,255,0.04))",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 4 }}>
          {t("wol.title")}
        </h3>
        <div style={{ fontSize: 12, opacity: 0.72 }}>{t("wol.desc")}</div>
      </div>

      {hosts.length === 0 ? (
        <div style={{ fontSize: 12, opacity: 0.65 }}>{t("wol.emptyHosts")}</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {hosts.map((host) => (
            <div
              key={host.id}
              data-testid={`settings-wol-host-${host.id}`}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "8px 10px",
                borderRadius: 8,
                background: "rgba(255,255,255,0.04)",
                flexWrap: "wrap",
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{host.name}</div>
                <div style={{ fontSize: 11, opacity: 0.68 }}>
                  {host.mac} · {host.broadcast_ip}:{host.port}
                </div>
              </div>
              <Focusable
                flow-children="horizontal"
                style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}
              >
                <DeckifyPillButton
                  data-testid={`settings-wol-wake-${host.id}`}
                  disabled={wakingId === host.id}
                  onClick={() => void handleWake(host)}
                  style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "0 12px", fontSize: 12 }}
                >
                  {wakingId === host.id ? t("wol.waking") : t("wol.wakeNow")}
                </DeckifyPillButton>
                <DeckifyPillButton
                  data-testid={`settings-wol-remove-${host.id}`}
                  onClick={() => void handleRemove(host.id)}
                  style={{
                    width: "auto",
                    minWidth: "auto",
                    minHeight: 34,
                    padding: "0 12px",
                    fontSize: 12,
                    background: "rgba(255,85,85,0.16)",
                    color: "#FF7777",
                  }}
                >
                  {t("wol.removeHost")}
                </DeckifyPillButton>
              </Focusable>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <TextField label={t("wol.hostName")} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t("wol.macAddress")}
          value={mac}
          description={macError ?? t("wol.invalidMac")}
          onChange={(e) => {
            setMac(e.target.value);
            if (macError) setMacError(null);
          }}
        />
        <TextField
          label={t("wol.broadcastIp")}
          value={broadcastIp}
          onChange={(e) => setBroadcastIp(e.target.value)}
        />
        <TextField label={t("wol.port")} value={port} onChange={(e) => setPort(e.target.value)} />
      </div>

      {macError && (
        <div data-testid="settings-wol-mac-error" style={{ fontSize: 12, color: "#FF7777" }}>
          {macError}
        </div>
      )}

      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <DeckifyPillButton
          data-testid="settings-wol-add-btn"
          onClick={() => void handleAdd()}
          style={{ width: "auto", minWidth: "auto", minHeight: 36, padding: "0 14px", fontSize: 12 }}
        >
          {t("wol.addHost")}
        </DeckifyPillButton>
      </Focusable>
    </div>
  );
};

export const HaEmitterSettingsCard: FC<{
  enabled: boolean;
  webhookUrl: string;
  mqttHost: string;
  mqttPort: number;
  mqttTopic: string;
  allowNonLocal: boolean;
  privacyRedact: boolean;
  updateSetting: (key: string, val: unknown) => Promise<void> | void;
  showToast: (msg: string) => void;
  t: ReturnType<typeof useTranslation>["t"];
}> = ({
  enabled,
  webhookUrl,
  mqttHost,
  mqttPort,
  mqttTopic,
  allowNonLocal,
  privacyRedact,
  updateSetting,
  showToast,
  t,
}) => {
  const [hasWebhookToken, setHasWebhookToken] = useState(false);
  const [hasMqttCreds, setHasMqttCreds] = useState(false);
  const [webhookTokenInput, setWebhookTokenInput] = useState("");
  const [mqttUsernameInput, setMqttUsernameInput] = useState("");
  const [mqttPasswordInput, setMqttPasswordInput] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    rpcClient
      .getHaStatus()
      .then((res) => {
        if (cancelled || !res?.ok) return;
        setHasWebhookToken(Boolean(res.has_webhook_token));
        setHasMqttCreds(Boolean(res.has_mqtt_credentials));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveSecrets = async () => {
    setBusy(true);
    try {
      const res = await rpcClient.saveHaSecrets(
        webhookTokenInput.trim() ? webhookTokenInput.trim() : null,
        mqttUsernameInput.trim() ? mqttUsernameInput.trim() : null,
        mqttPasswordInput ? mqttPasswordInput : null,
      );
      if (res?.ok) {
        setHasWebhookToken(Boolean(res.has_webhook_token ?? (hasWebhookToken || webhookTokenInput.trim())));
        setHasMqttCreds(Boolean(res.has_mqtt_credentials ?? (hasMqttCreds || mqttPasswordInput || mqttUsernameInput.trim())));
        setWebhookTokenInput("");
        setMqttUsernameInput("");
        setMqttPasswordInput("");
        showToast(t("haEmitter.secretsSaved"));
      } else {
        showToast(String(res?.error || "Failed to save credentials"));
      }
    } catch {
      showToast("Failed to save credentials");
    } finally {
      setBusy(false);
    }
  };

  const handleClearSecrets = async () => {
    setBusy(true);
    try {
      const res = await rpcClient.clearHaSecrets();
      if (res?.ok) {
        setHasWebhookToken(false);
        setHasMqttCreds(false);
        setWebhookTokenInput("");
        setMqttUsernameInput("");
        setMqttPasswordInput("");
        showToast(t("haEmitter.secretsCleared"));
      } else {
        showToast(String(res?.error || "Failed to clear credentials"));
      }
    } catch {
      showToast("Failed to clear credentials");
    } finally {
      setBusy(false);
    }
  };

  const handleTestEmit = async () => {
    setBusy(true);
    try {
      const res = await rpcClient.testHaEmit();
      if (res?.ok) {
        const msg = t("haEmitter.testOk");
        setTestResult({ ok: true, text: msg });
        showToast(msg);
      } else {
        const msg = t("haEmitter.testFailed", { error: String(res?.error || "error") });
        setTestResult({ ok: false, text: msg });
        showToast(msg);
      }
    } catch (err) {
      const msg = t("haEmitter.testFailed", { error: err instanceof Error ? err.message : String(err) });
      setTestResult({ ok: false, text: msg });
      showToast(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="settings-ha-card"
      style={{
        marginBottom: 20,
        padding: 14,
        borderRadius: 10,
        background: "var(--deckify-surface, rgba(255,255,255,0.04))",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 4 }}>
          {t("haEmitter.title")}
        </h3>
        <div style={{ fontSize: 12, opacity: 0.72 }}>{t("haEmitter.desc")}</div>
      </div>

      <ToggleField
        label={t("haEmitter.enableLabel")}
        checked={enabled}
        onChange={(checked) => void updateSetting("ha_enabled", checked)}
      />

      <TextField
        label={t("haEmitter.webhookUrl")}
        value={webhookUrl}
        onChange={(e) => void updateSetting("ha_webhook_url", e.target.value)}
      />
      <TextField
        label={t("haEmitter.mqttHost")}
        value={mqttHost}
        onChange={(e) => void updateSetting("ha_mqtt_host", e.target.value)}
      />
      <TextField
        label={t("haEmitter.mqttPort")}
        value={String(mqttPort)}
        onChange={(e) => {
          const parsed = Number.parseInt(e.target.value, 10);
          if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 65535) {
            void updateSetting("ha_mqtt_port", parsed);
          }
        }}
      />
      <TextField
        label={t("haEmitter.mqttTopic")}
        value={mqttTopic}
        onChange={(e) => void updateSetting("ha_mqtt_topic", e.target.value)}
      />

      <ToggleField
        label={t("haEmitter.allowNonLocal")}
        description={t("haEmitter.localOnlyHint")}
        checked={allowNonLocal}
        onChange={(checked) => void updateSetting("ha_allow_non_local", checked)}
      />
      <ToggleField
        label={t("haEmitter.privacyRedact")}
        checked={privacyRedact}
        onChange={(checked) => void updateSetting("ha_privacy_redact", checked)}
      />

      <div
        data-testid="settings-ha-secrets-section"
        style={{
          padding: 10,
          borderRadius: 8,
          background: "rgba(0,0,0,0.22)",
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", gap: 12, fontSize: 11, opacity: 0.8, flexWrap: "wrap" }}>
          <span data-testid="settings-ha-webhook-secret-status">
            {t("haEmitter.webhookToken")}: {hasWebhookToken ? "Set" : "Not set"}
          </span>
          <span data-testid="settings-ha-mqtt-secret-status">
            {t("haEmitter.mqttPassword")}: {hasMqttCreds ? "Set" : "Not set"}
          </span>
        </div>

        <label style={{ fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }}>
          <span>{t("haEmitter.webhookToken")}</span>
          <input
            data-testid="settings-ha-webhook-token-input"
            type="password"
            autoComplete="off"
            value={webhookTokenInput}
            placeholder={hasWebhookToken ? "••••••••" : ""}
            onChange={(e) => setWebhookTokenInput(e.target.value)}
            style={SECRET_INPUT_STYLE}
          />
        </label>

        <label style={{ fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }}>
          <span>{t("haEmitter.mqttUsername")}</span>
          <input
            data-testid="settings-ha-mqtt-username-input"
            type="text"
            autoComplete="off"
            value={mqttUsernameInput}
            onChange={(e) => setMqttUsernameInput(e.target.value)}
            style={SECRET_INPUT_STYLE}
          />
        </label>

        <label style={{ fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }}>
          <span>{t("haEmitter.mqttPassword")}</span>
          <input
            data-testid="settings-ha-mqtt-password-input"
            type="password"
            autoComplete="off"
            value={mqttPasswordInput}
            placeholder={hasMqttCreds ? "••••••••" : ""}
            onChange={(e) => setMqttPasswordInput(e.target.value)}
            style={SECRET_INPUT_STYLE}
          />
        </label>

        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
        >
          <DeckifyPillButton
            data-testid="settings-ha-save-secrets-btn"
            disabled={busy}
            onClick={() => void handleSaveSecrets()}
            style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "0 12px", fontSize: 12 }}
          >
            {t("haEmitter.saveSecrets")}
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="settings-ha-clear-secrets-btn"
            disabled={busy}
            onClick={() => void handleClearSecrets()}
            style={{
              width: "auto",
              minWidth: "auto",
              minHeight: 34,
              padding: "0 12px",
              fontSize: 12,
              background: "rgba(255,85,85,0.16)",
              color: "#FF7777",
            }}
          >
            {t("haEmitter.clearSecrets")}
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="settings-ha-test-emit-btn"
            disabled={busy}
            onClick={() => void handleTestEmit()}
            style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "0 12px", fontSize: 12 }}
          >
            {t("haEmitter.testEmit")}
          </DeckifyPillButton>
        </Focusable>

        {testResult && (
          <div
            data-testid="settings-ha-test-result"
            style={{ fontSize: 12, color: testResult.ok ? "var(--deckify-accent, #1DB954)" : "#FF7777" }}
          >
            {testResult.text}
          </div>
        )}
      </div>
    </div>
  );
};

export interface SystemStorageCategoryProps {
  props: SettingsTabProps;
  status: StatusResponse | null;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}

export function buildSystemStorageEntries({
  props,
  status,
  c,
  t,
  showToast,
  refreshStatus,
}: SystemStorageCategoryProps): SettingsEntry[] {
  const rs = status?.settings as SettingsMap | undefined;
  const ls = c.localSettings;
  const offline = resolveOfflineProps(props, ls, rs);

  const entries: SettingsEntry[] = [];

  if (c.isDevMode && c.deprecationWarnings.length > 0) {
    entries.push({
      id: "system-dev-deprecation",
      categoryId: "system_storage",
      title: "Deprecation Warnings",
      keywords: "dev mode deprecation warning migration",
      node: renderDevDeprecationBanner({ warnings: c.deprecationWarnings }),
    });
  }

  entries.push(
    {
      id: "system-storage-dashboard",
      categoryId: "system_storage",
      title: t("storageDashboard.title"),
      keywords: "storage cache disk usage image lyrics spotify offline clear free space",
      node: <StorageDashboardCard showToast={showToast} />,
    },
    {
      id: "system-decky-health",
      categoryId: "system_storage",
      title: t("deckyHealth.title"),
      keywords: "decky loader health runtime cef debugger 9229 version status",
      node: <DeckyHealthRow />,
    },
    {
      id: "system-offline-travel",
      categoryId: "system_storage",
      title: "Offline & Travel Mode",
      keywords: "offline travel mode downloads quota path outbox sync",
      node: (
        <OfflineTravelSection
          {...offline}
          onToggleTravelMode={props.onToggleTravelMode}
          onUpdateSetting={c.updateSetting}
          onReloadOfflineDownloads={props.onReloadOfflineDownloads}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />
      ),
    },
    {
      id: "system-resilience",
      categoryId: "system_storage",
      title: "Resilience & Auto-Recovery",
      keywords: "resilience recovery bookmark reconnect watchdog restart suspend",
      node: renderResilienceSettingsCard({
        status,
        localSettings: ls,
        resilienceStatus: firstDefined([c.liveResilienceStatus, status?.resilience_status], null),
        setLiveResilienceStatus: c.setLiveResilienceStatus,
        updateSetting: c.updateSetting,
        showToast,
        refreshStatus,
        t,
      }),
    },
  );

  if (isFeatureActive(c.effectiveFeatureStatuses, "backup")) {
    entries.push({
      id: "system-backup",
      categoryId: "system_storage",
      title: "Backup & Restore",
      keywords: "backup restore export import profile json",
      node: <BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />,
    });
  }

  entries.push(
    {
      id: "system-wol-hosts",
      categoryId: "system_storage",
      title: t("wol.title"),
      keywords: "wake on lan wol magic packet pc steam machine mac broadcast",
      node: (
        <WolSettingsCard
          hosts={normalizeWolHostList(firstDefined([ls.wol_hosts, rs?.wol_hosts], []))}
          updateSetting={c.updateSetting}
          showToast={showToast}
          t={t}
        />
      ),
    },
    {
      id: "system-ha-emitter",
      categoryId: "system_storage",
      title: t("haEmitter.title"),
      keywords: "home assistant webhook mqtt automation smart home emitter token",
      node: (
        <HaEmitterSettingsCard
          enabled={readBoolSetting(ls, rs, "ha_enabled", false)}
          webhookUrl={readStrSetting(ls, rs, "ha_webhook_url", "")}
          mqttHost={readStrSetting(ls, rs, "ha_mqtt_host", "")}
          mqttPort={readNumSetting(ls, rs, "ha_mqtt_port", 1883)}
          mqttTopic={readStrSetting(ls, rs, "ha_mqtt_topic", "deckify/state")}
          allowNonLocal={readBoolSetting(ls, rs, "ha_allow_non_local", false)}
          privacyRedact={readBoolSetting(ls, rs, "ha_privacy_redact", false)}
          updateSetting={c.updateSetting}
          showToast={showToast}
          t={t}
        />
      ),
    },
    {
      id: "system-privacy-diagnostics",
      categoryId: "system_storage",
      title: "Privacy & Diagnostics",
      keywords: "privacy diagnostics logs telemetry export bug report clear",
      node: <PrivacyDiagnosticsCard refreshStatus={refreshStatus} showToast={showToast} />,
    },
    {
      id: "system-safe-mode-recovery",
      categoryId: "system_storage",
      title: t("safeMode.title"),
      keywords: "safe mode recovery diagnostics quarantine restore snapshot",
      node: (
        <SafeModeRecoveryCard
          featureStatuses={c.effectiveFeatureStatuses}
          refreshStatus={refreshStatus}
          showToast={showToast}
        />
      ),
    },
    {
      id: "system-modules-advanced",
      categoryId: "system_storage",
      title: "Modules & Advanced",
      keywords: "modules features optional quarantine advanced toggle",
      node: renderModulesAdvancedCard({
        featureStatuses: c.effectiveFeatureStatuses,
        onToggleFeature: (id, en) => void c.handleToggleFeature(id, en),
      }),
    },
  );

  return entries;
}

export const SystemStorageCategory: FC<SystemStorageCategoryProps> = (props) => (
  <>
    {buildSystemStorageEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
