import { FC, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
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
    const win = typeof window !== "undefined" ? (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }) : null;
    const Ctor = win?.AudioContext ?? win?.webkitAudioContext;
    if (typeof Ctor !== "function") return null;
    return new Ctor();
  } catch {
    return null;
  }
}

function playClickTone(ctx: AudioContext | null): boolean {
  if (!ctx || ctx.state !== "running") return false;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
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

export const LatencyCalibrationModal: FC<LatencyCalibrationModalProps> = ({
  isOpen = true,
  targetLabel,
  sinkKey = null,
  initialOffsetMs = 0,
  onSave,
  onClose,
}) => {
  const { t } = useTranslation();
  const [offsetMs, setOffsetMs] = useState<number>(() => clampLatencyOffsetMs(initialOffsetMs));
  const [samples, setSamples] = useState<number[]>([]);
  const [pulseActive, setPulseActive] = useState<boolean>(false);
  const [audioFallback, setAudioFallback] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastBeatRef = useRef<number>(nowMs());
  const pulseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setOffsetMs(clampLatencyOffsetMs(initialOffsetMs));
    setSamples([]);
  }, [initialOffsetMs, sinkKey, isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const ctx = createAudioContextSafe();
    audioCtxRef.current = ctx;
    if (!ctx) {
      setAudioFallback(true);
    } else if (ctx.state === "suspended") {
      setAudioFallback(true);
    } else {
      setAudioFallback(false);
    }

    const triggerBeat = () => {
      lastBeatRef.current = nowMs();
      setPulseActive(true);
      if (pulseTimeoutRef.current !== null) clearTimeout(pulseTimeoutRef.current);
      pulseTimeoutRef.current = setTimeout(() => {
        setPulseActive(false);
      }, 140);
      const activeCtx = audioCtxRef.current;
      if (activeCtx && activeCtx.state === "running") {
        const played = playClickTone(activeCtx);
        setAudioFallback(!played);
      } else {
        setAudioFallback(true);
      }
    };

    if (ctx && ctx.state === "suspended") {
      void resumeAudioContextSafe(ctx).then((running) => {
        if (audioCtxRef.current === ctx) {
          setAudioFallback(!running);
        }
      });
    }

    triggerBeat();
    const interval = setInterval(triggerBeat, BEAT_INTERVAL_MS);

    return () => {
      clearInterval(interval);
      if (pulseTimeoutRef.current !== null) {
        clearTimeout(pulseTimeoutRef.current);
        pulseTimeoutRef.current = null;
      }
      const existing = audioCtxRef.current;
      audioCtxRef.current = null;
      if (existing && typeof existing.close === "function") {
        try {
          void Promise.resolve(existing.close()).catch(() => {});
        } catch {
          // Ignore close errors in suspended CEF contexts
        }
      }
    };
  }, [isOpen]);

  const unlockClickAudio = useCallback(() => {
    let ctx = audioCtxRef.current;
    if (!ctx || ctx.state === "closed") {
      ctx = createAudioContextSafe();
      audioCtxRef.current = ctx;
    }
    if (!ctx) {
      setAudioFallback(true);
      return;
    }
    void resumeAudioContextSafe(ctx).then((running) => {
      if (audioCtxRef.current === ctx) {
        setAudioFallback(!running);
        if (running) playClickTone(ctx);
      }
    });
  }, []);

  const handleTap = useCallback(() => {
    unlockClickAudio();
    const now = nowMs();
    const prevBeat = lastBeatRef.current;
    const nextBeat = prevBeat + BEAT_INTERVAL_MS;
    const nearestBeat = Math.abs(now - prevBeat) <= Math.abs(nextBeat - now) ? prevBeat : nextBeat;
    const delta = computeTapDeltaMs(now, nearestBeat);
    setSamples((prev) => {
      const next = [...prev, delta].slice(-MAX_TAP_SAMPLES);
      setOffsetMs(computeAverageOffsetMs(next));
      return next;
    });
  }, [unlockClickAudio]);

  const handleNudge = useCallback((delta: number) => {
    setOffsetMs((prev) => clampLatencyOffsetMs(prev + delta));
  }, []);

  const handleReset = useCallback(() => {
    setSamples([]);
    setOffsetMs(0);
  }, []);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await onSave(clampLatencyOffsetMs(offsetMs));
      onClose();
    } finally {
      setSaving(false);
    }
  }, [offsetMs, onClose, onSave]);

  if (!isOpen) return null;

  const resolvedSinkLabel = sinkKey ?? t("latencyCalibration.globalFallback");
  const resolvedTitle = targetLabel
    ? t("latencyCalibration.titleWithTarget", { target: targetLabel })
    : t("latencyCalibration.title");

  return (
    <ModalRootCompat onCancel={onClose} closeModal={onClose}>
      <div
        data-testid="latency-calibration-modal"
        style={{
          padding: 16,
          minWidth: 360,
          maxWidth: 460,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div>
          <div style={{ fontSize: 18, fontWeight: 700, color: "var(--deckify-text, #FFFFFF)" }}>
            {resolvedTitle}
          </div>
          <div
            data-testid="latency-target-sink"
            style={{ fontSize: 12, color: "var(--deckify-text-muted, rgba(255,255,255,0.68))", marginTop: 2 }}
          >
            {t("latencyCalibration.target", { sink: resolvedSinkLabel })}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
            padding: "12px 0",
          }}
        >
          <div
            data-testid="latency-pulse-ring"
            data-active={pulseActive ? "true" : "false"}
            style={{
              width: 64,
              height: 64,
              borderRadius: "50%",
              border: `3px solid ${pulseActive ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.28)"}`,
              background: pulseActive
                ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.28)"
                : "rgba(255,255,255,0.06)",
              transform: pulseActive ? "scale(1.14)" : "scale(1.0)",
              transition: "transform 110ms ease-out, background 110ms ease-out, border-color 110ms ease-out",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 700,
              fontSize: 14,
              color: "var(--deckify-text, #FFFFFF)",
            }}
          >
            {offsetMs > 0 ? `+${offsetMs}` : `${offsetMs}`}ms
          </div>

          {audioFallback ? (
            <div
              data-testid="latency-visual-fallback-note"
              style={{ fontSize: 11, color: "var(--deckify-text-muted, rgba(255,255,255,0.65))", textAlign: "center" }}
            >
              {t("latencyCalibration.visualFallbackNote")}
            </div>
          ) : null}

          <DialogButton
            data-testid="latency-tap-btn"
            onClick={handleTap}
            style={{ minWidth: 180, fontWeight: 700 }}
          >
            {t("latencyCalibration.tapOnBeat")}
          </DialogButton>
          <div
            data-testid="latency-sample-count"
            style={{ fontSize: 11, color: "var(--deckify-text-muted, rgba(255,255,255,0.65))" }}
          >
            {samples.length > 0
              ? t("latencyCalibration.sampleCount", {
                  count: samples.length,
                  max: MAX_TAP_SAMPLES,
                  avg: computeAverageOffsetMs(samples),
                })
              : t("latencyCalibration.tapHint")}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>{t("latencyCalibration.fineOffset")}</span>
            <span data-testid="latency-offset-value" style={{ fontWeight: 700 }}>
              {offsetMs > 0 ? `+${offsetMs} ms` : `${offsetMs} ms`}
            </span>
          </div>
          <Focusable
            flow-children="horizontal"
            style={{ display: "flex", alignItems: "center", gap: 8 }}
          >
            <DialogButton
              data-testid="latency-nudge-minus"
              onClick={() => handleNudge(-10)}
              style={{ minWidth: 54, padding: "4px 8px" }}
            >
              -10
            </DialogButton>
            <input
              data-testid="latency-offset-slider"
              type="range"
              min={MIN_LATENCY_OFFSET_MS}
              max={MAX_LATENCY_OFFSET_MS}
              step={10}
              value={offsetMs}
              onChange={(e) => setOffsetMs(clampLatencyOffsetMs(Number(e.target.value)))}
              style={{ flex: 1 }}
            />
            <DialogButton
              data-testid="latency-nudge-plus"
              onClick={() => handleNudge(10)}
              style={{ minWidth: 54, padding: "4px 8px" }}
            >
              +10
            </DialogButton>
          </Focusable>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, opacity: 0.65 }}>
            <span>{t("latencyCalibration.minOffsetLabel")}</span>
            <span>{t("latencyCalibration.zeroOffsetLabel")}</span>
            <span>{t("latencyCalibration.maxOffsetLabel")}</span>
          </div>
        </div>

        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}
        >
          <DialogButton data-testid="latency-reset-btn" onClick={handleReset} style={{ minWidth: 76 }}>
            {t("latencyCalibration.reset")}
          </DialogButton>
          <DialogButton data-testid="latency-cancel-btn" onClick={onClose} style={{ minWidth: 80 }}>
            {t("latencyCalibration.cancel")}
          </DialogButton>
          <DialogButton
            data-testid="latency-save-btn"
            disabled={saving}
            onClick={() => void handleSave()}
            style={{ minWidth: 88, fontWeight: 700 }}
          >
            {saving ? t("latencyCalibration.saving") : t("latencyCalibration.save")}
          </DialogButton>
        </Focusable>
      </div>
    </ModalRootCompat>
  );
};
