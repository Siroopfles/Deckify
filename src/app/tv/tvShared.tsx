import { CSSProperties, FC, useEffect, useRef, useState } from "react";
import { addEventListener, removeEventListener } from "@decky/api";
import { SpectrumBandsEvent, TvVisualizerStyle } from "../../contracts/types";

const BAND_COUNT = 16;
const IDLE_SCALE = 0.04;
const SPECTRUM_ACTIVE_THROTTLE_MS = 16;
const SPECTRUM_ECO_THROTTLE_MS = 66;

export const BURNIN_GUARD_IDLE_MS = 5 * 60 * 1000;

export const CLAMP_2_LINES: CSSProperties = {
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
  textOverflow: "ellipsis",
  minWidth: 0,
};

export const ELLIPSIS_ROW_TEXT: CSSProperties = {
  minWidth: 0,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const STATUS_PILL_STYLE: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "4px 12px",
  borderRadius: 999,
  background: "#1C1C1C",
  color: "rgba(255,255,255,0.75)",
  fontSize: 14,
  fontWeight: 700,
  lineHeight: 1.2,
};

export function getVisualizerStyleLabel(style: TvVisualizerStyle): string {
  if (style === "bottom_strip") return "Bottom Strip";
  if (style === "mirrored_bars") return "Mirrored Bars";
  return "Left Bars";
}

function normalizeBands(input: unknown): number[] {
  /* v8 ignore start -- defensive guard for non-array spectrum input */
  if (!Array.isArray(input)) return new Array<number>(BAND_COUNT).fill(0);
  /* v8 ignore stop -- end defensive guard for non-array spectrum input */
  const out = new Array<number>(BAND_COUNT).fill(0);
  for (let i = 0; i < BAND_COUNT; i++) {
    const val = Number(input[i]);
    out[i] = Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
  }
  return out;
}

function getSpectrumGateMessage(
  reason: SpectrumBandsEvent["reason"] | undefined,
  animationsSuspended: boolean,
): string | null {
  if (animationsSuspended || reason === "eco_mode") {
    return "Eco-Mode active";
  }
  if (reason === "remote_device" || reason === "parec_unavailable") {
    return "Remote device — local spectrum off";
  }
  return null;
}

interface UseSpectrumBandsOptions {
  enabled: boolean;
  isPlaying: boolean;
  animationsSuspended: boolean;
}

function useSpectrumBands({ enabled, isPlaying, animationsSuspended }: UseSpectrumBandsOptions) {
  const [bands, setBands] = useState<number[]>(() => new Array<number>(BAND_COUNT).fill(0));
  const [spectrumReason, setSpectrumReason] = useState<SpectrumBandsEvent["reason"] | undefined>(undefined);
  const lastUpdateRef = useRef<number>(0);

  useEffect(() => {
    if (!enabled || !isPlaying || animationsSuspended) {
      setSpectrumReason(undefined);
      return;
    }
    if (typeof document !== "undefined" && document.hidden) return;
    /* v8 ignore start -- non-browser event API guard */
    if (typeof addEventListener !== "function" || typeof removeEventListener !== "function") return;
    /* v8 ignore stop -- end non-browser event API guard */

    let minIntervalMs = SPECTRUM_ACTIVE_THROTTLE_MS;
    const handler = (payload: SpectrumBandsEvent) => {
      if (!payload) return;
      if (typeof document !== "undefined" && document.hidden) return;
      const now = Date.now();
      if (payload.reason === "eco_mode") {
        minIntervalMs = SPECTRUM_ECO_THROTTLE_MS;
      }
      if (payload.reason !== undefined) {
        setSpectrumReason(payload.reason);
      }
      if (Array.isArray(payload.bands)) {
        if (now - lastUpdateRef.current < minIntervalMs) return;
        lastUpdateRef.current = now;
        setBands(normalizeBands(payload.bands));
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && document.hidden) {
        setBands(new Array<number>(BAND_COUNT).fill(0));
      }
    };

    addEventListener("spectrum_bands", handler);
    /* v8 ignore start -- SSR/non-browser document guard */
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    /* v8 ignore stop -- end SSR/non-browser document guard */
    return () => {
      removeEventListener("spectrum_bands", handler);
      /* v8 ignore start -- SSR/non-browser document guard */
      if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      /* v8 ignore stop -- end SSR/non-browser document guard */
    };
  }, [enabled, isPlaying, animationsSuspended]);

  return { bands, spectrumReason };
}

export interface SpectrumVisualizerProps {
  isPlaying: boolean;
  enabled: boolean;
  styleMode: TvVisualizerStyle;
  animationsSuspended: boolean;
}

export const SpectrumVisualizer: FC<SpectrumVisualizerProps> = ({
  isPlaying,
  enabled,
  styleMode,
  animationsSuspended,
}) => {
  const { bands, spectrumReason } = useSpectrumBands({
    enabled,
    isPlaying,
    animationsSuspended,
  });

  if (!enabled) return null;

  const gateMsg = getSpectrumGateMessage(spectrumReason, animationsSuspended);
  if (gateMsg) {
    return (
      <div
        data-testid="tv-status-pill"
        style={{ display: "flex", justifyContent: "center", width: "100%", padding: "4px 0" }}
      >
        <span style={STATUS_PILL_STYLE}>{gateMsg}</span>
      </div>
    );
  }

  const isPaused = !isPlaying || spectrumReason === "paused";
  const isMirrored = styleMode === "mirrored_bars";
  const barHeight = styleMode === "bottom_strip" ? 36 : 48;

  return (
    <div
      data-testid="tv-spectrum-container"
      style={{
        width: "100%",
        height: barHeight,
        overflow: "hidden",
        display: "flex",
        alignItems: isMirrored ? "center" : "flex-end",
        gap: 4,
        flexShrink: 0,
      }}
    >
      {bands.map((band, idx) => (
        <div
          key={idx}
          data-testid="spectrum-bar"
          style={{
            flex: 1,
            height: "100%",
            borderRadius: 2,
            background: "var(--deckify-accent, #1DB954)",
            transform: `scaleY(${isPaused ? IDLE_SCALE : Math.max(IDLE_SCALE, band)})`,
            transformOrigin: isMirrored ? "center" : "bottom",
            willChange: "transform",
            transition: "transform 65ms linear",
          }}
        />
      ))}
    </div>
  );
};
