import { FC, useEffect, useRef, useState } from "react";
import { Focusable, SliderField } from "@decky/ui";
import { useTranslation } from "../../i18n";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import {
  AudioFilterState,
  BPM_MAX_BOUND,
  BPM_MIN_BOUND,
  DEFAULT_AUDIO_FILTER,
  ENERGY_MAX_BOUND,
  ENERGY_MIN_BOUND,
} from "../../shared/components/TrackFilterSortBar";

export interface AudioFeaturesFilterModalProps {
  value: AudioFilterState;
  cachedCount: number;
  totalCount: number;
  onApply: (next: AudioFilterState) => void;
  onClose: () => void;
  returnFocusTarget?: HTMLElement | null;
}

const BPM_STEP = 5;

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function useFilterModalFocusRestore(
  containerRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
  returnFocusTarget?: HTMLElement | null,
): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const latestOnCloseRef = useRef(onClose);
  latestOnCloseRef.current = onClose;

  useEffect(() => {
    previousFocusRef.current =
      returnFocusTarget ??
      (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
    const el = containerRef.current;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      (e as unknown as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
      latestOnCloseRef.current();
    };
    el?.addEventListener?.("vgp_oncancel", handleCancel);
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const firstBtn = containerRef.current?.querySelector('[tabindex="0"]') as HTMLElement | null;
            firstBtn?.focus?.();
          })
        : 0;
    return () => {
      el?.removeEventListener?.("vgp_oncancel", handleCancel);
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      target?.focus?.();
    };
  }, [containerRef, returnFocusTarget]);
}

export const AudioFeaturesFilterModal: FC<AudioFeaturesFilterModalProps> = ({
  value,
  cachedCount,
  totalCount,
  onApply,
  onClose,
  returnFocusTarget,
}) => {
  const { t } = useTranslation();
  const modalRef = useRef<HTMLDivElement | null>(null);
  useFilterModalFocusRestore(modalRef, onClose, returnFocusTarget);

  const [bpmMin, setBpmMin] = useState(value.bpmMin);
  const [bpmMax, setBpmMax] = useState(value.bpmMax);
  const [energyMin, setEnergyMin] = useState(value.energyMin);
  const [energyMax, setEnergyMax] = useState(value.energyMax);

  const handleReset = () => {
    setBpmMin(DEFAULT_AUDIO_FILTER.bpmMin);
    setBpmMax(DEFAULT_AUDIO_FILTER.bpmMax);
    setEnergyMin(DEFAULT_AUDIO_FILTER.energyMin);
    setEnergyMax(DEFAULT_AUDIO_FILTER.energyMax);
  };

  const handleApply = () => {
    onApply({
      bpmMin: clamp(bpmMin, BPM_MIN_BOUND, bpmMax),
      bpmMax: clamp(bpmMax, bpmMin, BPM_MAX_BOUND),
      energyMin: clamp(energyMin, ENERGY_MIN_BOUND, energyMax),
      energyMax: clamp(energyMax, energyMin, ENERGY_MAX_BOUND),
    });
    onClose();
  };

  const stepBtnStyle = {
    width: "auto",
    minWidth: 36,
    minHeight: 36,
    padding: "6px 10px",
    borderRadius: 8,
    fontSize: 12,
    fontWeight: 600,
    justifyContent: "center" as const,
    background: "rgba(255,255,255,0.08)",
  };

  return (
    <div
      ref={modalRef}
      data-testid="audio-features-filter-modal"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 250,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={onClose}
        style={{
          width: 420,
          maxWidth: "90vw",
          padding: 24,
          borderRadius: 14,
          background: "#1c1c1c",
          border: "1px solid rgba(255,255,255,0.15)",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.2 }}>
          {t("audioFeatures.modalTitle")}
        </h3>

        {/* BPM Range steppers (no autoFocus per D-06/D-10) */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: "var(--deckify-text-muted, #B8BCBF)" }}>
            {t("audioFeatures.bpmRange")}
          </div>
          <Focusable
            flow-children="horizontal"
            style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)" }}>
                {t("audioFeatures.bpmMin")}
              </span>
              <InteractiveRow
                data-testid="audio-filter-bpm-min-dec"
                tabIndex={0}
                onClick={() => setBpmMin((v) => clamp(v - BPM_STEP, BPM_MIN_BOUND, bpmMax))}
                style={stepBtnStyle}
              >
                -5
              </InteractiveRow>
              <span
                data-testid="audio-filter-bpm-min-val"
                style={{ minWidth: 34, textAlign: "center", fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
              >
                {bpmMin}
              </span>
              <InteractiveRow
                data-testid="audio-filter-bpm-min-inc"
                onClick={() => setBpmMin((v) => clamp(v + BPM_STEP, BPM_MIN_BOUND, bpmMax))}
                style={stepBtnStyle}
              >
                +5
              </InteractiveRow>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)" }}>
                {t("audioFeatures.bpmMax")}
              </span>
              <InteractiveRow
                data-testid="audio-filter-bpm-max-dec"
                onClick={() => setBpmMax((v) => clamp(v - BPM_STEP, bpmMin, BPM_MAX_BOUND))}
                style={stepBtnStyle}
              >
                -5
              </InteractiveRow>
              <span
                data-testid="audio-filter-bpm-max-val"
                style={{ minWidth: 34, textAlign: "center", fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
              >
                {bpmMax}
              </span>
              <InteractiveRow
                data-testid="audio-filter-bpm-max-inc"
                onClick={() => setBpmMax((v) => clamp(v + BPM_STEP, bpmMin, BPM_MAX_BOUND))}
                style={stepBtnStyle}
              >
                +5
              </InteractiveRow>
            </div>
          </Focusable>
        </div>

        {/* Energy sliders */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: "var(--deckify-text-muted, #B8BCBF)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {t("audioFeatures.energyLabel", { min: energyMin, max: energyMax })}
          </div>
          <SliderField
            label={t("audioFeatures.bpmMin")}
            value={energyMin}
            min={ENERGY_MIN_BOUND}
            max={ENERGY_MAX_BOUND}
            step={5}
            showValue
            onChange={(val) => setEnergyMin(clamp(val, ENERGY_MIN_BOUND, energyMax))}
          />
          <SliderField
            label={t("audioFeatures.bpmMax")}
            value={energyMax}
            min={ENERGY_MIN_BOUND}
            max={ENERGY_MAX_BOUND}
            step={5}
            showValue
            onChange={(val) => setEnergyMax(clamp(val, energyMin, ENERGY_MAX_BOUND))}
          />
        </div>

        {/* Coverage count */}
        <div
          data-testid="audio-filter-coverage"
          style={{
            fontSize: 12,
            color: "var(--deckify-text-muted, #B8BCBF)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {t("audioFeatures.coverageCount", { cached: cachedCount, total: totalCount })}
        </div>

        {/* Footer */}
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", gap: 8, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
        >
          <InteractiveRow
            data-testid="audio-filter-reset-btn"
            onClick={handleReset}
            style={{
              width: "auto",
              minWidth: "auto",
              minHeight: 40,
              padding: "8px 12px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600,
              background: "rgba(255,255,255,0.06)",
            }}
          >
            {t("audioFeatures.resetBtn")}
          </InteractiveRow>

          <div style={{ display: "flex", gap: 8 }}>
            <InteractiveRow
              data-testid="audio-filter-cancel-btn"
              onClick={onClose}
              style={{
                width: "auto",
                minWidth: "auto",
                minHeight: 40,
                padding: "8px 12px",
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 600,
                background: "rgba(255,255,255,0.08)",
              }}
            >
              {t("audioFeatures.cancelBtn")}
            </InteractiveRow>
            <InteractiveRow
              data-testid="audio-filter-apply-btn"
              onClick={handleApply}
              style={{
                width: "auto",
                minWidth: "auto",
                minHeight: 40,
                padding: "8px 16px",
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 600,
                border: "1px solid var(--deckify-accent, #1DB954)",
                background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
                color: "var(--deckify-accent, #1DB954)",
              }}
            >
              {t("audioFeatures.applyBtn")}
            </InteractiveRow>
          </div>
        </Focusable>
      </Focusable>
    </div>
  );
};
