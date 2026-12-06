import type { CSSProperties, FC } from "react";
import { Focusable } from "@decky/ui";

export type ControllerButton = "A" | "B" | "X" | "Y" | "LB" | "RB" | "L2" | "R2";

export interface ActionLegendItem {
  button: ControllerButton;
  label: string;
}

export interface ActionLegendBarProps {
  items: ActionLegendItem[];
  style?: CSSProperties;
  "data-testid"?: string;
}

export const ActionLegendBar: FC<ActionLegendBarProps> = ({
  items,
  style,
  "data-testid": testId = "deckify-action-legend-bar",
}) => {
  if (!items || items.length === 0) {
    return null;
  }

  return (
    <Focusable
      flow-children="horizontal"
      data-testid={testId}
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 16,
        padding: "8px 16px",
        background: "var(--deckify-surface, #1A222C)",
        color: "var(--deckify-text-muted, #B8BCBF)",
        fontSize: "calc(12px * var(--deckify-scale, 1))",
        borderTop: "1px solid var(--deckify-surface-hover, rgba(255, 255, 255, 0.12))",
        boxSizing: "border-box",
        ...style,
      }}
    >
      {items.map((item) => (
        <div
          key={`${item.button}:${item.label}`}
          data-testid={`legend-item-${item.button}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            whiteSpace: "nowrap",
          }}
        >
          <span
            data-testid={`legend-button-${item.button}`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--deckify-text, #FFFFFF)",
              border: "1px solid var(--deckify-surface-hover, rgba(255,255,255,0.2))",
              borderRadius: 4,
              padding: "2px 6px",
              fontWeight: 700,
              fontSize: "calc(11px * var(--deckify-scale, 1))",
              lineHeight: 1.2,
            }}
          >
            {item.button}
          </span>
          <span>{item.label}</span>
        </div>
      ))}
    </Focusable>
  );
};
