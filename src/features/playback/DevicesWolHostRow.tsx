import { FC } from "react";
import { Focusable } from "@decky/ui";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";

export interface WolHostRowData {
  id?: string;
  name: string;
  mac: string;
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
