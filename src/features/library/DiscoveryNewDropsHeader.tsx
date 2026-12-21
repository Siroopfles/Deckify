import { FC } from "react";
import { Focusable } from "@decky/ui";
import { FaSync } from "react-icons/fa";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { useTranslation } from "../../i18n";

export const NewDropsHeader: FC<{
  isScanning: boolean;
  checked: number;
  total: number;
  onRefresh: () => void;
}> = ({ isScanning, checked, total, onRefresh }) => {
  const { t } = useTranslation();
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
          {t("newDrops.sectionTitle")}
        </div>
        {isScanning && total > 0 && (
          <span
            data-testid="new-drops-progress"
            style={{
              fontSize: 12,
              fontVariantNumeric: "tabular-nums",
              color: "var(--deckify-text-muted, #B8BCBF)",
              padding: "2px 8px",
              borderRadius: 12,
              background: "var(--deckify-surface, rgba(255,255,255,0.06))",
            }}
          >
            {t("newDrops.progress", { checked, total })}
          </span>
        )}
      </div>
      <DeckifyPillButton
        data-testid="new-drops-refresh-btn"
        disabled={isScanning}
        onClick={onRefresh}
        style={{
          minHeight: 36,
          width: "auto",
          padding: "6px 14px",
          fontSize: 12,
          fontWeight: 600,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          opacity: isScanning ? 0.6 : 1,
        }}
      >
        <FaSync size={10} />
        <span>{t("newDrops.refreshBtn")}</span>
      </DeckifyPillButton>
    </Focusable>
  );
};
