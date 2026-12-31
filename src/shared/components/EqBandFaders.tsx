import { FC } from "react";
import { Focusable, NavEntryPositionPreferences } from "@decky/ui";
import { EqualizerPreset } from "../../contracts/types";
import { InteractiveRow } from "./InteractiveRow";

export const EQ_BAND_LABELS = [
  "31 Hz",
  "62 Hz",
  "125 Hz",
  "250 Hz",
  "500 Hz",
  "1 kHz",
  "2 kHz",
  "4 kHz",
  "8 kHz",
  "16 kHz",
];

export const EQ_SHORT_LABELS = [
  "31",
  "62",
  "125",
  "250",
  "500",
  "1k",
  "2k",
  "4k",
  "8k",
  "16k",
];

export const EQ_PRESET_CURVES: Record<Exclude<EqualizerPreset, "custom">, number[]> = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [5, 6, 4.5, 2, 0, 0, 0.5, 1, 1.5, 1],
  vocal: [-2, -1.5, -1, 0, 1.5, 3.5, 4.5, 3.5, 1.5, 0],
  gaming: [2.5, 2, 0.5, -2.5, -3.5, -3, -1.5, 1, 2.5, 2],
  deck_speakers: [0, 1.5, 4, 2.5, -2, 0, 1.5, 3, 3.5, 2],
  tv_soundbar: [2.5, 3.0, 2.0, 0.5, 0.0, 1.5, 2.5, 2.0, 1.0, 0.5],
  late_night: [4, 3.5, 2, 0, -0.5, -1, -1.5, -1, 2, 3],
};

export function normalizeEqBands(bands?: unknown): number[] {
  if (!Array.isArray(bands)) return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  return Array.from({ length: 10 }, (_, idx) => {
    const raw = Number(bands[idx]);
    if (!Number.isFinite(raw)) return 0;
    return Math.min(12, Math.max(-12, Math.round(raw * 2) / 2));
  });
}

export interface EqBandFadersProps {
  bands: number[];
  onBandChange: (bandIndex: number, nextDb: number) => void;
}

function clampDb(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(12, Math.max(-12, value));
}

function handleSliderPointer(
  bandIdx: number,
  clientY: number,
  rect: DOMRect,
  onBandChange: EqBandFadersProps["onBandChange"]
) {
  if (rect.height <= 0) return;
  const ratio = Math.min(1, Math.max(0, (rect.bottom - clientY) / rect.height));
  const rawDb = clampDb(-12 + ratio * 24);
  onBandChange(bandIdx, rawDb);
}

function renderSliderTrack(
  idx: number,
  gain: number,
  label: string,
  onBandChange: EqBandFadersProps["onBandChange"]
) {
  const clamped = clampDb(gain);
  const pct = ((clamped + 12) / 24) * 100;
  const fillBottom = clamped >= 0 ? 50 : pct;
  const fillHeight = Math.abs(pct - 50);

  return (
    <div
      role="slider"
      className="deckify-eq-track"
      aria-label={label}
      aria-valuemin={-12}
      aria-valuemax={12}
      aria-valuenow={clamped}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        handleSliderPointer(idx, e.clientY, e.currentTarget.getBoundingClientRect(), onBandChange);
      }}
      onPointerMove={(e) => {
        if (e.buttons === 1) {
          handleSliderPointer(idx, e.clientY, e.currentTarget.getBoundingClientRect(), onBandChange);
        }
      }}
      style={{
        position: "relative", width: 32, height: 112,
        display: "flex", justifyContent: "center",
        cursor: "ns-resize", touchAction: "none",
      }}
    >
      <div
        style={{
          position: "absolute", top: 0, bottom: 0, width: 4, borderRadius: 2,
          background: "var(--deckify-surface-hover, rgba(255,255,255,0.12))",
        }}
      />
      <div
        style={{
          position: "absolute", top: "50%", width: 16, height: 1,
          background: "rgba(255,255,255,0.28)",
        }}
      />
      <div
        className="deckify-eq-fill"
        style={{
          position: "absolute", bottom: `${fillBottom}%`, height: `${fillHeight}%`,
          width: 4, borderRadius: 2, background: "var(--deckify-accent, #1DB954)",
        }}
      />
      <div
        className="deckify-eq-thumb"
        style={{
          position: "absolute", bottom: `calc(${pct}% - 8px)`, width: 16, height: 16, borderRadius: "50%",
          background: clamped !== 0 ? "var(--deckify-accent, #1DB954)" : "#ffffff",
          boxShadow: "0 0 8px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.5)",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}

function renderSingleEqBand(
  idx: number,
  gain: number,
  onBandChange: EqBandFadersProps["onBandChange"]
) {
  const label = EQ_BAND_LABELS[idx];
  const clamped = clampDb(gain);
  const gainText = clamped > 0 ? `+${clamped.toFixed(1)}` : clamped.toFixed(1);

  return (
    <Focusable
      key={idx}
      className="deckify-eq-band"
      flow-children="column"
      aria-label={label}
      style={{ flex: 1, minWidth: 0 }}
    >
      <span
        className="deckify-tabular deckify-eq-value"
        style={{
          fontSize: 10,
          fontWeight: 700,
          color: clamped !== 0 ? "var(--deckify-accent-text, #1DB954)" : "var(--deckify-text-muted, #B8BCBF)",
          lineHeight: 1.2,
        }}
      >
        {gainText}
      </span>
      <InteractiveRow
        className="deckify-eq-step"
        onClick={() => onBandChange(idx, clampDb(clamped + 0.5))}
        aria-label={`Increase ${label}`}
        style={{
          width: "100%",
          justifyContent: "center",
          padding: "4px 0",
          minHeight: 30,
          fontSize: 13,
          fontWeight: 700,
        }}
      >
        +
      </InteractiveRow>
      {renderSliderTrack(idx, clamped, label, onBandChange)}
      <InteractiveRow
        className="deckify-eq-step"
        onClick={() => onBandChange(idx, clampDb(clamped - 0.5))}
        aria-label={`Decrease ${label}`}
        style={{
          width: "100%",
          justifyContent: "center",
          padding: "4px 0",
          minHeight: 30,
          fontSize: 13,
          fontWeight: 700,
        }}
      >
        -
      </InteractiveRow>
      <span className="deckify-eq-label deckify-muted" style={{ fontSize: 10, fontWeight: 700, lineHeight: 1.2 }}>
        {EQ_SHORT_LABELS[idx]}
      </span>
    </Focusable>
  );
}

export function renderEqBandFaders({ bands, onBandChange }: EqBandFadersProps) {
  return (
    <Focusable
      className="deckify-eq deckify-card"
      flow-children="horizontal"
      navEntryPreferPosition={NavEntryPositionPreferences.MAINTAIN_X}
      style={{
        alignItems: "stretch",
        gap: 4,
        padding: "12px 8px",
        background: "rgba(0,0,0,0.22)",
      }}
    >
      {EQ_BAND_LABELS.map((_, idx) => renderSingleEqBand(idx, bands[idx] ?? 0, onBandChange))}
    </Focusable>
  );
}

/**
 * Thin JSX component wrapper over `renderEqBandFaders`.
 * `SettingsTab` and `GameEqModal` call `renderEqBandFaders` directly for shallow tree compatibility.
 */
export const EqBandFaders: FC<EqBandFadersProps> = (props) => renderEqBandFaders(props);
