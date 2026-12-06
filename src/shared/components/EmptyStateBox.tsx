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
    data-testid={testId}
    style={{
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      textAlign: "center",
      padding: "32px 16px",
      minHeight: 180,
      opacity: 0.75,
    }}
  >
    <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>{heading}</div>
    {body && <div style={{ fontSize: 13, opacity: 0.8, maxWidth: 420 }}>{body}</div>}
  </div>
);
