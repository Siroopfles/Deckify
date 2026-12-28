import { FC, useEffect, useState } from "react";
import { Focusable } from "@decky/ui";
import { FaDesktop } from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";

export interface WolHostEntry {
  id?: string;
  name: string;
  mac: string;
  broadcast_ip?: string;
  port?: number;
  host?: string;
  check_port?: number;
}

export interface WolHostRowData {
  id?: string;
  name: string;
  mac: string;
}

const WOL_MAC_RE = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/;
const WOL_IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isValidWolMac(raw: unknown): raw is string {
  return typeof raw === "string" && WOL_MAC_RE.test(raw.trim());
}

export function isValidWolIpv4(raw: unknown): raw is string {
  return typeof raw === "string" && WOL_IPV4_RE.test(raw.trim());
}

export function isValidWolPort(raw: unknown): raw is number {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= 65535;
}

function parseWolHostItem(item: unknown): WolHostEntry | null {
  if (!item || typeof item !== "object") return null;
  const rec = item as Record<string, unknown>;
  const mac = typeof rec.mac === "string" ? rec.mac.trim() : "";
  if (!isValidWolMac(mac)) return null;
  const name = typeof rec.name === "string" ? rec.name.trim() : mac;
  const rawBroadcast = typeof rec.broadcast_ip === "string" ? rec.broadcast_ip.trim() : "";
  const host = typeof rec.host === "string" && rec.host.trim() ? rec.host.trim() : undefined;
  return {
    id: typeof rec.id === "string" ? rec.id : undefined,
    name: name || mac,
    mac,
    broadcast_ip: isValidWolIpv4(rawBroadcast) ? rawBroadcast : "255.255.255.255",
    port: isValidWolPort(rec.port) ? rec.port : 9,
    host,
    check_port: isValidWolPort(rec.check_port) ? rec.check_port : 22,
  };
}

export function parseWolHosts(raw: unknown): WolHostEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: WolHostEntry[] = [];
  for (const item of raw) {
    const parsed = parseWolHostItem(item);
    if (parsed) out.push(parsed);
  }
  return out;
}

export function useWolHosts(hostsProp: WolHostEntry[] | undefined, showToast: (msg: string) => void) {
  const { t } = useTranslation();
  const [loadedHosts, setLoadedHosts] = useState<WolHostEntry[]>([]);
  const [wakingKey, setWakingKey] = useState<string | null>(null);
  const [checkingKey, setCheckingKey] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (hostsProp !== undefined) return;
    let cancelled = false;
    rpcClient
      .getStatus()
      .then((res) => {
        if (cancelled) return;
        const settings = (res as unknown as { settings?: Record<string, unknown> })?.settings;
        setLoadedHosts(parseWolHosts(settings?.wol_hosts));
      })
      .catch(() => {
        if (!cancelled) setLoadedHosts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [hostsProp]);

  const hosts = hostsProp !== undefined ? hostsProp : loadedHosts;

  const handleWake = async (host: WolHostEntry, key: string) => {
    setWakingKey(key);
    try {
      const res = await rpcClient.sendWolPacket(
        host.mac,
        host.broadcast_ip || "255.255.255.255",
        host.port || 9,
      );
      if (res?.ok) {
        showToast(t("wol.wakeSent", { name: host.name }));
      } else {
        showToast(String(res?.error || `Failed to wake ${host.name}`));
      }
    } catch {
      showToast(`Failed to wake ${host.name}`);
    } finally {
      setWakingKey(null);
    }
  };

  const handleCheck = async (host: WolHostEntry, key: string) => {
    const targetHost =
      host.host ||
      (host.broadcast_ip && host.broadcast_ip !== "255.255.255.255" ? host.broadcast_ip : "");
    if (!targetHost) {
      showToast(`No host or IP configured for ${host.name}`);
      return;
    }
    setCheckingKey(key);
    try {
      const res = await rpcClient.checkWolHostStatus(targetHost, host.check_port || 22);
      if (res?.ok) {
        const reachable = Boolean(res.reachable);
        setStatuses((cur) => ({ ...cur, [key]: reachable }));
      } else {
        showToast(String(res?.error || `Failed to check ${host.name}`));
      }
    } catch {
      showToast(`Failed to check ${host.name}`);
    } finally {
      setCheckingKey(null);
    }
  };

  return { hosts, wakingKey, checkingKey, statuses, handleWake, handleCheck };
}

export const WolHostRow: FC<{
  host: WolHostRowData;
  rowKey: string;
  hasStatus: boolean;
  isOnline: boolean;
  waking: boolean;
  checking: boolean;
  onWake: () => void;
  onCheck: () => void;
}> = ({ host, rowKey, hasStatus, isOnline, waking, checking, onWake, onCheck }) => {
  const { t } = useTranslation();
  return (
    <div
      data-testid={`wol-host-row-${rowKey}`}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "8px 12px",
        borderRadius: 8,
        background: "rgba(255,255,255,0.04)",
        flexWrap: "wrap",
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>{host.name}</span>
          {hasStatus && (
            <span
              data-testid={`wol-host-status-${rowKey}`}
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: 999,
                background: isOnline ? "rgba(29, 185, 84, 0.18)" : "rgba(255, 85, 85, 0.18)",
                color: isOnline ? "var(--deckify-accent, #1DB954)" : "#FF7777",
              }}
            >
              {isOnline ? t("wol.statusOnline") : t("wol.statusOffline")}
            </span>
          )}
        </div>
        <div style={{ fontSize: 11, opacity: 0.65 }}>{host.mac}</div>
      </div>
      <Focusable
        flow-children="horizontal"
        style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}
      >
        <DeckifyPillButton
          data-testid={`wol-wake-btn-${rowKey}`}
          disabled={waking}
          onClick={onWake}
          style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "0 12px", fontSize: 12 }}
        >
          {waking ? t("wol.waking") : t("wol.wakeNow")}
        </DeckifyPillButton>
        <DeckifyPillButton
          data-testid={`wol-check-btn-${rowKey}`}
          disabled={checking}
          onClick={onCheck}
          style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "0 12px", fontSize: 12 }}
        >
          {t("wol.checkStatus")}
        </DeckifyPillButton>
      </Focusable>
    </div>
  );
};

export const WolDevicesSection: FC<{
  hosts: WolHostEntry[];
  wakingKey: string | null;
  checkingKey: string | null;
  statuses: Record<string, boolean>;
  onWake: (host: WolHostEntry, key: string) => void;
  onCheck: (host: WolHostEntry, key: string) => void;
}> = ({ hosts, wakingKey, checkingKey, statuses, onWake, onCheck }) => {
  const { t } = useTranslation();

  return (
    <div
      data-testid="wol-devices-section"
      style={{
        marginTop: 16,
        padding: "12px 16px",
        borderRadius: 10,
        background: "rgba(255,255,255,0.04)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        minWidth: 0,
        maxWidth: "100%",
        boxSizing: "border-box",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <FaDesktop size={14} color="var(--deckify-accent, #1DB954)" />
        <span style={{ fontSize: 13, fontWeight: 700 }}>{t("wol.title")}</span>
      </div>
      {hosts.length === 0 ? (
        <div data-testid="wol-empty-state" style={{ fontSize: 12, opacity: 0.65 }}>
          {t("wol.emptyHosts")}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {hosts.map((host, idx) => {
            const key = host.id || `${host.mac}-${idx}`;
            return (
              <WolHostRow
                key={key}
                host={host}
                rowKey={key}
                hasStatus={Object.prototype.hasOwnProperty.call(statuses, key)}
                isOnline={Boolean(statuses[key])}
                waking={wakingKey === key}
                checking={checkingKey === key}
                onWake={() => onWake(host, key)}
                onCheck={() => onCheck(host, key)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};
