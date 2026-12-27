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
      /* v8 ignore start -- unreachable non-DOM fallback in jsdom */
      (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
      /* v8 ignore stop -- end unreachable non-DOM fallback in jsdom */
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
        /* v8 ignore start -- unreachable fallback when requestAnimationFrame is unavailable */
        : 0;
        /* v8 ignore stop -- end unreachable fallback when requestAnimationFrame is unavailable */
    return () => {
      el?.removeEventListener?.("vgp_oncancel", handleCancel);
      /* v8 ignore start -- SSR: cancelAnimationFrame is always defined in browser/jsdom */
      if (rafId && typeof cancelAnimationFrame === "function") {
      /* v8 ignore stop -- end SSR: cancelAnimationFrame is always defined in browser/jsdom */
        cancelAnimationFrame(rafId);
      }
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      target?.focus?.();
    };
  }, [containerRef, returnFocusTarget]);
}

const STEP_BTN_STYLE = {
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

const BpmStepperRow: FC<{
  label: string;
  value: number;
  testIdPrefix: string;
  onDec: () => void;
  onInc: () => void;
}> = ({ label, value, testIdPrefix, onDec, onInc }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
    <span style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)" }}>{label}</span>
    <InteractiveRow data-testid={`${testIdPrefix}-dec`} tabIndex={0} onClick={onDec} style={STEP_BTN_STYLE}>
      -5
    </InteractiveRow>
    <span
      data-testid={`${testIdPrefix}-val`}
      style={{ minWidth: 34, textAlign: "center", fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
    >
      {value}
    </span>
    <InteractiveRow data-testid={`${testIdPrefix}-inc`} onClick={onInc} style={STEP_BTN_STYLE}>
      +5
    </InteractiveRow>
  </div>
);

const EnergyRangeSection: FC<{
  energyMin: number;
  energyMax: number;
  onMinChange: (next: number) => void;
  onMaxChange: (next: number) => void;
}> = ({ energyMin, energyMax, onMinChange, onMaxChange }) => {
  const { t } = useTranslation();
  return (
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
        label="Min Energy"
        value={energyMin}
        min={ENERGY_MIN_BOUND}
        max={ENERGY_MAX_BOUND}
        step={5}
        showValue
        onChange={(val) => onMinChange(clamp(val, ENERGY_MIN_BOUND, energyMax))}
      />
      <SliderField
        label="Max Energy"
        value={energyMax}
        min={ENERGY_MIN_BOUND}
        max={ENERGY_MAX_BOUND}
        step={5}
        showValue
        onChange={(val) => onMaxChange(clamp(val, energyMin, ENERGY_MAX_BOUND))}
      />
    </div>
  );
};

const AudioFilterFooter: FC<{
  onReset: () => void;
  onCancel: () => void;
  onApply: () => void;
}> = ({ onReset, onCancel, onApply }) => {
  const { t } = useTranslation();
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
    >
      <InteractiveRow
        data-testid="audio-filter-reset-btn"
        onClick={onReset}
        style={{ width: "auto", minWidth: "auto", minHeight: 40, padding: "8px 12px", borderRadius: 8, fontSize: 12, fontWeight: 600, background: "rgba(255,255,255,0.06)" }}
      >
        {t("audioFeatures.resetBtn")}
      </InteractiveRow>
      <div style={{ display: "flex", gap: 8 }}>
        <InteractiveRow
          data-testid="audio-filter-cancel-btn"
          onClick={onCancel}
          style={{ width: "auto", minWidth: "auto", minHeight: 40, padding: "8px 12px", borderRadius: 8, fontSize: 12, fontWeight: 600, background: "rgba(255,255,255,0.08)" }}
        >
          {t("audioFeatures.cancelBtn")}
        </InteractiveRow>
        <InteractiveRow
          data-testid="audio-filter-apply-btn"
          onClick={onApply}
          style={{ width: "auto", minWidth: "auto", minHeight: 40, padding: "8px 16px", borderRadius: 8, fontSize: 12, fontWeight: 600, border: "1px solid var(--deckify-accent, #1DB954)", background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)", color: "var(--deckify-accent, #1DB954)" }}
        >
          {t("audioFeatures.applyBtn")}
        </InteractiveRow>
      </div>
    </Focusable>
  );
};

const BpmRangeSection: FC<{
  bpmMin: number;
  bpmMax: number;
  setBpmMin: React.Dispatch<React.SetStateAction<number>>;
  setBpmMax: React.Dispatch<React.SetStateAction<number>>;
}> = ({ bpmMin, bpmMax, setBpmMin, setBpmMax }) => {
  const { t } = useTranslation();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--deckify-text-muted, #B8BCBF)" }}>
        {t("audioFeatures.bpmRange")}
      </div>
      <Focusable
        flow-children="horizontal"
        style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}
      >
        <BpmStepperRow
          label={t("audioFeatures.bpmMin")}
          value={bpmMin}
          testIdPrefix="audio-filter-bpm-min"
          onDec={() => setBpmMin((v) => clamp(v - BPM_STEP, BPM_MIN_BOUND, bpmMax))}
          onInc={() => setBpmMin((v) => clamp(v + BPM_STEP, BPM_MIN_BOUND, bpmMax))}
        />
        <BpmStepperRow
          label={t("audioFeatures.bpmMax")}
          value={bpmMax}
          testIdPrefix="audio-filter-bpm-max"
          onDec={() => setBpmMax((v) => clamp(v - BPM_STEP, bpmMin, BPM_MAX_BOUND))}
          onInc={() => setBpmMax((v) => clamp(v + BPM_STEP, bpmMin, BPM_MAX_BOUND))}
        />
      </Focusable>
    </div>
  );
};

function useAudioFilterDraft(value: AudioFilterState, onApply: (v: AudioFilterState) => void, onClose: () => void) {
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
  return { bpmMin, bpmMax, energyMin, energyMax, setBpmMin, setBpmMax, setEnergyMin, setEnergyMax, handleReset, handleApply };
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
  const draft = useAudioFilterDraft(value, onApply, onClose);

  return (
    <div
      ref={modalRef}
      data-testid="audio-features-filter-modal"
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 250,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={onClose}
        style={{
          width: 420, maxWidth: "90vw", padding: 24, borderRadius: 14,
          background: "#1c1c1c", border: "1px solid rgba(255,255,255,0.15)",
          display: "flex", flexDirection: "column", gap: 16,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.2 }}>
          {t("audioFeatures.modalTitle")}
        </h3>
        <BpmRangeSection bpmMin={draft.bpmMin} bpmMax={draft.bpmMax} setBpmMin={draft.setBpmMin} setBpmMax={draft.setBpmMax} />
        <EnergyRangeSection energyMin={draft.energyMin} energyMax={draft.energyMax} onMinChange={draft.setEnergyMin} onMaxChange={draft.setEnergyMax} />
        <div
          data-testid="audio-filter-coverage"
          style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", fontVariantNumeric: "tabular-nums" }}
        >
          {t("audioFeatures.coverageCount", { cached: cachedCount, total: totalCount })}
        </div>
        <AudioFilterFooter onReset={draft.handleReset} onCancel={onClose} onApply={draft.handleApply} />
      </Focusable>
    </div>
  );
};
