import { FC } from "react";
import { Focusable } from "@decky/ui";
import { FaExclamationTriangle, FaHeadphones, FaSyncAlt, FaWifi } from "react-icons/fa";
import type { FsmState } from "../../contracts/types";
import { DeckifyPillButton } from "./InteractiveRow";

export interface PlaybackStatusPillProps {
  state?: FsmState | null;
  reason?: string | null;
  deviceScope?: "local" | "remote";
  deviceName?: string | null;
  onRetry?: () => void;
  compact?: boolean;
}

const DEGRADED_STATE_META: Record<
  "reconnecting" | "offline" | "error",
  { label: string; color: string; bg: string; border: string }
> = {
  reconnecting: {
    label: "Reconnecting\u2026",
    color: "#FFD54F",
    bg: "rgba(255, 193, 7, 0.14)",
    border: "rgba(255, 193, 7, 0.35)",
  },
  offline: {
    label: "Offline",
    color: "#FFD54F",
    bg: "rgba(255, 193, 7, 0.14)",
    border: "rgba(255, 193, 7, 0.35)",
  },
  error: {
    label: "Playback Error",
    color: "#FF4444",
    bg: "rgba(255, 68, 68, 0.14)",
    border: "rgba(255, 68, 68, 0.40)",
  },
};

export function isDegradedFsmState(
  state?: FsmState | null,
): state is "reconnecting" | "offline" | "error" {
  return state === "reconnecting" || state === "offline" || state === "error";
}

function renderRemoteDevicePill(deviceName: string) {
  const remoteLabel = `Playing on ${deviceName}`;
  return (
    <Focusable
      flow-children="horizontal"
      data-testid="playback-remote-device-pill"
      data-device-scope="remote"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        minHeight: 24,
        padding: "4px 8px",
        borderRadius: 999,
        background: "rgba(255, 255, 255, 0.06)",
        border: "1px solid rgba(255, 255, 255, 0.14)",
        color: "rgba(255, 255, 255, 0.88)",
        flexShrink: 0,
      }}
    >
      <FaHeadphones size={11} style={{ flexShrink: 0 }} />
      <span
        aria-label={remoteLabel}
        style={{
          fontSize: 12,
          fontWeight: 700,
          lineHeight: 1.5,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          maxWidth: 160,
        }}
      >
        {remoteLabel}
      </span>
    </Focusable>
  );
}

export const PlaybackStatusPill: FC<PlaybackStatusPillProps> = ({
  state,
  reason,
  deviceScope,
  deviceName,
  onRetry,
}) => {
  if (!isDegradedFsmState(state)) {
    /* v8 ignore start -- defensive runtime guard for non-string deviceName */
    const trimmedDevice = typeof deviceName === "string" ? deviceName.trim() : "";
    /* v8 ignore stop -- end defensive runtime guard for non-string deviceName */
    if (deviceScope === "remote" && trimmedDevice.length > 0) {
      return renderRemoteDevicePill(trimmedDevice);
    }
    return null;
  }

  const meta = DEGRADED_STATE_META[state];
  const displayLabel =
    state === "error" && reason && reason.trim().length > 0
      ? `Playback error: ${reason.trim()}. Check your Spotify connection or press Retry Connection.`
      : state === "reconnecting" && reason === "rate_limited"
      ? "Rate limited — pausing\u2026"
      : meta.label;

  return (
    <Focusable
      flow-children="horizontal"
      data-testid="playback-status-pill"
      data-fsm-state={state}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        minHeight: 24,
        padding: "4px 8px",
        borderRadius: 999,
        background: meta.bg,
        border: `1px solid ${meta.border}`,
        color: meta.color,
        flexShrink: 0,
      }}
    >
      {state === "error" ? (
        <FaExclamationTriangle size={11} style={{ flexShrink: 0 }} />
      ) : state === "offline" ? (
        <FaWifi size={11} style={{ flexShrink: 0 }} />
      ) : (
        <FaSyncAlt size={11} style={{ flexShrink: 0 }} />
      )}
      <span
        aria-label={displayLabel}
        style={{
          fontSize: 12,
          fontWeight: 700,
          lineHeight: 1.5,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          maxWidth: 160,
        }}
      >
        {displayLabel}
      </span>
      {onRetry && (
        <DeckifyPillButton
          data-testid="playback-status-retry-btn"
          aria-label="Retry Connection"
          onClick={onRetry}
          style={{
            minHeight: 44,
            padding: "4px 8px",
            fontSize: 12,
            lineHeight: 1.5,
            color: meta.color,
            border: `1px solid ${meta.border}`,
          }}
        >
          Retry Connection
        </DeckifyPillButton>
      )}
    </Focusable>
  );
};
