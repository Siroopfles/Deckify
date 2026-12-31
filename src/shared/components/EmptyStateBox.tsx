import type { FC } from "react";

export interface EmptyStateBoxProps {
  heading: string;
  body?: string;
  "data-testid"?: string;
}

export const EmptyStateBox: FC<EmptyStateBoxProps> = ({
  heading,
  body,
  "data-testid": testId = "empty-state-box",
}) => (
  <div
    className="deckify-card deckify-flex-col"
    data-testid={testId}
    style={{
      alignItems: "center",
      justifyContent: "center",
      textAlign: "center",
      padding: "32px 16px",
      minHeight: 180,
      opacity: 0.85,
    }}
  >
    <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>{heading}</div>
    {body && <div className="deckify-muted" style={{ fontSize: 13, maxWidth: 420 }}>{body}</div>}
  </div>
);
