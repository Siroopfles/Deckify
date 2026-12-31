import { FC, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Focusable, ModalRoot } from "@decky/ui";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { useVgpOnCancel } from "../../shared/hooks/useVgpOnCancel";
import { useTranslation } from "../../i18n";
import { nowMs } from "../../core/time";

export const BEAT_INTERVAL_MS = 750;
export const MAX_TAP_SAMPLES = 8;
export const MIN_LATENCY_OFFSET_MS = -500;
export const MAX_LATENCY_OFFSET_MS = 500;

type ModalRootPropsLike = {
  onCancel?: () => void;
  closeModal?: () => void;
  children?: ReactNode;
};

const ModalRootCompat = ModalRoot as unknown as FC<ModalRootPropsLike>;

/** Round and clamp an AV latency offset in milliseconds to [-500, 500]. */
export function clampLatencyOffsetMs(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.min(MAX_LATENCY_OFFSET_MS, Math.max(MIN_LATENCY_OFFSET_MS, Math.round(ms)));
}

/** Compute signed tap delta (tap - nearestBeat) clamped to [-500, 500] ms. */
export function computeTapDeltaMs(tapTimestampMs: number, nearestBeatMs: number): number {
  if (!Number.isFinite(tapTimestampMs) || !Number.isFinite(nearestBeatMs)) return 0;
  return clampLatencyOffsetMs(tapTimestampMs - nearestBeatMs);
}

/** Compute rounded mean latency offset across samples, clamped to [-500, 500] ms. */
export function computeAverageOffsetMs(samples: number[]): number {
  if (!Array.isArray(samples) || samples.length === 0) return 0;
  let sum = 0;
  let count = 0;
  for (const s of samples) {
    if (Number.isFinite(s)) {
      sum += s;
      count += 1;
    }
  }
  if (count === 0) return 0;
  return clampLatencyOffsetMs(sum / count);
}

function createAudioContextSafe(): AudioContext | null {
  try {
    /* v8 ignore start -- SSR/non-browser guard */
    const win = typeof window !== "undefined" ? (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }) : null;
    /* v8 ignore stop -- end SSR/non-browser guard */
    const Ctor = win?.AudioContext ?? win?.webkitAudioContext;
    if (typeof Ctor !== "function") return null;
    return new Ctor();
  } catch {
    return null;
  }
}

function playClickTone(ctx: AudioContext | null): boolean {
  /* v8 ignore start -- invariant: callers only invoke playClickTone when AudioContext is running */
  if (!ctx || ctx.state !== "running") return false;
  /* v8 ignore stop -- end invariant: callers only invoke playClickTone when AudioContext is running */
  try {
    const now = ctx.currentTime;
    const pulses: ReadonlyArray<{ offset: number; freq: number; peak: number; dur: number; type: OscillatorType }> = [
      { offset: 0, freq: 1050, peak: 0.34, dur: 0.022, type: "triangle" },
      { offset: 0.024, freq: 1680, peak: 0.22, dur: 0.021, type: "sine" },
    ];
    for (const p of pulses) {
      const start = now + p.offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(p.freq, start);
      gain.gain.setValueAtTime(p.peak, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + p.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + p.dur + 0.004);
    }
    return true;
  } catch {
    return false;
  }
}

async function resumeAudioContextSafe(ctx: AudioContext | null): Promise<boolean> {
  if (!ctx || ctx.state === "closed") return false;
  if (ctx.state === "running") return true;
  if (typeof ctx.resume !== "function") return false;
  try {
    await Promise.resolve(ctx.resume());
  } catch {
    return false;
  }
  return (ctx.state as string) === "running";
}

export interface LatencyCalibrationModalProps {
  isOpen?: boolean;
  targetLabel?: string;
  sinkKey?: string | null;
  initialOffsetMs?: number;
  onSave: (offsetMs: number) => Promise<void> | void;
  onClose: () => void;
  t?: (key: string) => string;
}

function useLatencyCalibrationEngine(isOpen: boolean, initialOffsetMs: number, sinkKey: string | null) {
  const [offsetMs, setOffsetMs] = useState<number>(() => clampLatencyOffsetMs(initialOffsetMs));
  const [samples, setSamples] = useState<number[]>([]);
  const [pulseActive, setPulseActive] = useState<boolean>(false);
  const [audioFallback, setAudioFallback] = useState<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastBeatRef = useRef<number>(nowMs());
  const pulseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { setOffsetMs(clampLatencyOffsetMs(initialOffsetMs)); setSamples([]); }, [initialOffsetMs, sinkKey, isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const ctx = createAudioContextSafe();
    audioCtxRef.current = ctx;
    setAudioFallback(!ctx || ctx.state === "suspended");
    const triggerBeat = () => {
      lastBeatRef.current = nowMs();
      setPulseActive(true);
      if (pulseTimeoutRef.current !== null) clearTimeout(pulseTimeoutRef.current);
      pulseTimeoutRef.current = setTimeout(() => setPulseActive(false), 140);
      const activeCtx = audioCtxRef.current;
      setAudioFallback(!(activeCtx?.state === "running" && playClickTone(activeCtx)));
    };
    if (ctx && ctx.state === "suspended") {
      void resumeAudioContextSafe(ctx).then((running) => { if (audioCtxRef.current === ctx) setAudioFallback(!running); });
    }
    triggerBeat();
    const interval = setInterval(triggerBeat, BEAT_INTERVAL_MS);
    return () => {
      clearInterval(interval);
      /* v8 ignore start -- triggerBeat sets pulseTimeoutRef and never resets it to null until cleanup */
      if (pulseTimeoutRef.current !== null) { clearTimeout(pulseTimeoutRef.current); pulseTimeoutRef.current = null; }
      /* v8 ignore stop -- end triggerBeat sets pulseTimeoutRef and never resets it to null until cleanup */
      const existing = audioCtxRef.current;
      audioCtxRef.current = null;
      if (existing && typeof existing.close === "function") {
        try { void Promise.resolve(existing.close()).catch(() => {}); } catch { /* ignore */ }
      }
    };
  }, [isOpen]);

  const handleTap = useCallback(() => {
    let ctx = audioCtxRef.current;
    if (!ctx || ctx.state === "closed") { ctx = createAudioContextSafe(); audioCtxRef.current = ctx; }
    if (!ctx) setAudioFallback(true);
    else void resumeAudioContextSafe(ctx).then((running) => { if (audioCtxRef.current === ctx) { setAudioFallback(!running); if (running) playClickTone(ctx); } });
    const now = nowMs();
    const prevBeat = lastBeatRef.current;
    const nextBeat = prevBeat + BEAT_INTERVAL_MS;
    const delta = computeTapDeltaMs(now, Math.abs(now - prevBeat) <= Math.abs(nextBeat - now) ? prevBeat : nextBeat);
    setSamples((prev) => { const next = [...prev, delta].slice(-MAX_TAP_SAMPLES); setOffsetMs(computeAverageOffsetMs(next)); return next; });
  }, []);

  return { offsetMs, setOffsetMs, samples, setSamples, pulseActive, audioFallback, handleTap };
}

function renderLatencyPulseSection(input: {
  pulseActive: boolean;
  offsetMs: number;
  audioFallback: boolean;
  samples: number[];
  handleTap: () => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { pulseActive, offsetMs, audioFallback, samples, handleTap, t } = input;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "12px 0" }}>
      <div
        data-testid="latency-pulse-ring"
        data-active={pulseActive ? "true" : "false"}
        style={{
          width: 64, height: 64, borderRadius: "50%",
          border: `3px solid ${pulseActive ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.28)"}`,
          background: pulseActive ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.28)" : "rgba(255,255,255,0.06)",
          transform: pulseActive ? "scale(1.14)" : "scale(1.0)",
          transition: "transform 110ms ease-out, background 110ms ease-out, border-color 110ms ease-out",
          display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 14, color: "var(--deckify-text, #FFFFFF)",
        }}
      >
        {offsetMs > 0 ? `+${offsetMs}` : `${offsetMs}`}ms
      </div>
      {audioFallback ? (
        <div data-testid="latency-visual-fallback-note" style={{ fontSize: 11, color: "var(--deckify-text-muted, rgba(255,255,255,0.65))", textAlign: "center" }}>
          {t("latencyCalibration.visualFallbackNote")}
        </div>
      ) : null}
      <DeckifyPillButton data-testid="latency-tap-btn" onClick={handleTap} style={{ minWidth: 180, fontWeight: 700 }}>
        {t("latencyCalibration.tapOnBeat")}
      </DeckifyPillButton>
      <div data-testid="latency-sample-count" style={{ fontSize: 11, color: "var(--deckify-text-muted, rgba(255,255,255,0.65))" }}>
        {samples.length > 0 ? t("latencyCalibration.sampleCount", { count: samples.length, max: MAX_TAP_SAMPLES, avg: computeAverageOffsetMs(samples) }) : t("latencyCalibration.tapHint")}
      </div>
    </div>
  );
}

function renderLatencyOffsetControls(input: {
  offsetMs: number;
  setOffsetMs: (v: number) => void;
  handleNudge: (d: number) => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { offsetMs, setOffsetMs, handleNudge, t } = input;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
        <span>{t("latencyCalibration.fineOffset")}</span>
        <span data-testid="latency-offset-value" style={{ fontWeight: 700 }}>{offsetMs > 0 ? `+${offsetMs} ms` : `${offsetMs} ms`}</span>
      </div>
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <DeckifyPillButton data-testid="latency-nudge-minus" onClick={() => handleNudge(-10)} style={{ minWidth: 54, padding: "4px 8px" }}>-10</DeckifyPillButton>
        <input data-testid="latency-offset-slider" type="range" min={MIN_LATENCY_OFFSET_MS} max={MAX_LATENCY_OFFSET_MS} step={10} value={offsetMs} onChange={(e) => setOffsetMs(clampLatencyOffsetMs(Number(e.target.value)))} style={{ flex: 1 }} />
        <DeckifyPillButton data-testid="latency-nudge-plus" onClick={() => handleNudge(10)} style={{ minWidth: 54, padding: "4px 8px" }}>+10</DeckifyPillButton>
      </Focusable>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, opacity: 0.65 }}>
        <span>{t("latencyCalibration.minOffsetLabel")}</span>
        <span>{t("latencyCalibration.zeroOffsetLabel")}</span>
        <span>{t("latencyCalibration.maxOffsetLabel")}</span>
      </div>
    </div>
  );
}

export const LatencyCalibrationModal: FC<LatencyCalibrationModalProps> = ({
  isOpen = true,
  targetLabel,
  sinkKey = null,
  initialOffsetMs = 0,
  onSave,
  onClose,
}) => {
  const { t } = useTranslation();
  const [saving, setSaving] = useState<boolean>(false);
  const modalPanelRef = useRef<HTMLDivElement | null>(null);
  useVgpOnCancel(modalPanelRef, onClose, isOpen);

  useEffect(() => {
    if (!isOpen) return undefined;
    const raf = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(() => {
        const tapBtn = modalPanelRef.current?.querySelector?.('[data-testid="latency-tap-btn"]') as HTMLElement | null;
        tapBtn?.focus?.();
      })
      : null;
    return () => {
      if (raf !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
    };
  }, [isOpen]);

  const { offsetMs, setOffsetMs, samples, setSamples, pulseActive, audioFallback, handleTap } =
    useLatencyCalibrationEngine(isOpen, initialOffsetMs, sinkKey);
  const handleNudge = useCallback((delta: number) => setOffsetMs((prev) => clampLatencyOffsetMs(prev + delta)), [setOffsetMs]);
  const handleReset = useCallback(() => { setSamples([]); setOffsetMs(0); }, [setOffsetMs, setSamples]);
  const handleSave = useCallback(async () => {
    setSaving(true);
    try { await onSave(clampLatencyOffsetMs(offsetMs)); onClose(); }
    finally { setSaving(false); }
  }, [offsetMs, onClose, onSave]);

  if (!isOpen) return null;
  const resolvedSinkLabel = sinkKey ?? t("latencyCalibration.globalFallback");
  const resolvedTitle = targetLabel ? t("latencyCalibration.titleWithTarget", { target: targetLabel }) : t("latencyCalibration.title");

  return (
    <ModalRootCompat onCancel={onClose} closeModal={onClose}>
      <div ref={modalPanelRef} data-testid="latency-calibration-modal" style={{ padding: 16, minWidth: 360, maxWidth: 460, display: "flex", flexDirection: "column", gap: 14 }}>
        <Focusable flow-children="column" onCancelButton={onClose} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: "var(--deckify-text, #FFFFFF)" }}>{resolvedTitle}</div>
            <div data-testid="latency-target-sink" style={{ fontSize: 12, color: "var(--deckify-text-muted, rgba(255,255,255,0.68))", marginTop: 2 }}>{t("latencyCalibration.target", { sink: resolvedSinkLabel })}</div>
          </div>
          {renderLatencyPulseSection({ pulseActive, offsetMs, audioFallback, samples, handleTap, t })}
          {renderLatencyOffsetControls({ offsetMs, setOffsetMs, handleNudge, t })}
          <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <DeckifyPillButton data-testid="latency-reset-btn" onClick={handleReset} style={{ minWidth: 76 }}>{t("latencyCalibration.reset")}</DeckifyPillButton>
            <DeckifyPillButton data-testid="latency-cancel-btn" onClick={onClose} style={{ minWidth: 80 }}>{t("latencyCalibration.cancel")}</DeckifyPillButton>
            <DeckifyPillButton data-testid="latency-save-btn" disabled={saving} onClick={() => void handleSave()} style={{ minWidth: 88, fontWeight: 700 }}>
              {saving ? t("latencyCalibration.saving") : t("latencyCalibration.save")}
            </DeckifyPillButton>
          </Focusable>
        </Focusable>
      </div>
    </ModalRootCompat>
  );
};
