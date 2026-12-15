import { FC, useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "../../i18n";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { nowMs } from "../../core/time";

export interface PocketModeOverlayProps {
  active: boolean;
  onUnlock: () => void;
  holdDurationMs?: number;
}

const DEFAULT_HOLD_DURATION_MS = 2000;
const PROGRESS_TICK_MS = 50;
const RING_RADIUS = 18;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const PocketModeOverlay: FC<PocketModeOverlayProps> = ({
  active,
  onUnlock,
  holdDurationMs = DEFAULT_HOLD_DURATION_MS,
}) => {
  const { t } = useTranslation();
  const [progress, setProgress] = useState<number>(0);

  const onUnlockRef = useRef(onUnlock);
  onUnlockRef.current = onUnlock;

  const holdStartRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const unlockedRef = useRef<boolean>(false);
  const pressedKeysRef = useRef<Set<string>>(new Set());

  const safeDuration = Math.max(100, holdDurationMs);
  const safeDurationRef = useRef<number>(safeDuration);
  safeDurationRef.current = safeDuration;

  const stopHold = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    holdStartRef.current = null;
    setProgress(0);
  }, []);

  const startHold = useCallback(() => {
    if (holdStartRef.current !== null || unlockedRef.current) return;
    holdStartRef.current = nowMs();
    setProgress(0);

    timerRef.current = setInterval(() => {
      if (holdStartRef.current === null) return;
      const elapsed = nowMs() - holdStartRef.current;
      const next = Math.min(1, elapsed / safeDurationRef.current);
      setProgress(next);
      if (elapsed >= safeDurationRef.current && !unlockedRef.current) {
        unlockedRef.current = true;
        if (timerRef.current !== null) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        holdStartRef.current = null;
        onUnlockRef.current();
      }
    }, PROGRESS_TICK_MS);
  }, []);

  const startHoldRef = useRef(startHold);
  startHoldRef.current = startHold;
  const stopHoldRef = useRef(stopHold);
  stopHoldRef.current = stopHold;

  useEffect(() => {
    if (!active) {
      unlockedRef.current = false;
      pressedKeysRef.current.clear();
      stopHoldRef.current();
      return;
    }

    unlockedRef.current = false;

    const isUnlockChordHeld = (keys: Set<string>): boolean =>
      keys.has("y") || (keys.has("b") && keys.has("a"));

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = (e.key || "").toLowerCase();
      if (key !== "y" && key !== "a" && key !== "b") {
        // Do not intercept global volume/skip or unrelated keys
        return;
      }
      if (e.repeat) return;
      pressedKeysRef.current.add(key);
      if (isUnlockChordHeld(pressedKeysRef.current)) {
        startHoldRef.current();
      }
    };

    const pressedKeys = pressedKeysRef.current;

    const handleKeyUp = (e: KeyboardEvent) => {
      const key = (e.key || "").toLowerCase();
      if (key !== "y" && key !== "a" && key !== "b") {
        return;
      }
      pressedKeys.delete(key);
      if (!isUnlockChordHeld(pressedKeys)) {
        stopHoldRef.current();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      pressedKeys.clear();
      stopHoldRef.current();
    };
  }, [active]);

  if (!active) return null;

  const pct = Math.round(progress * 100);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);

  const absorbEvent = (e: { stopPropagation?: () => void; preventDefault?: () => void }) => {
    e.stopPropagation?.();
    e.preventDefault?.();
  };

  return (
    <DeckifyErrorBoundary mode="silent" label="PocketModeOverlay">
      <div
        data-testid="pocket-mode-overlay"
        role="presentation"
        onClick={absorbEvent}
        onDoubleClick={absorbEvent}
        onContextMenu={absorbEvent}
        onPointerDown={(e) => {
          absorbEvent(e);
          startHold();
        }}
        onPointerUp={(e) => {
          absorbEvent(e);
          stopHold();
        }}
        onPointerCancel={(e) => {
          absorbEvent(e);
          stopHold();
        }}
        onPointerLeave={() => {
          stopHold();
        }}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 10050,
          background: "#000000",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          userSelect: "none",
          touchAction: "none",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
            padding: "16px 24px",
            borderRadius: 999,
            border: "1px solid rgba(255, 255, 255, 0.08)",
            background: "rgba(255, 255, 255, 0.03)",
            color: "rgba(255, 255, 255, 0.35)",
            pointerEvents: "none",
          }}
        >
          <svg
            width={44}
            height={44}
            viewBox="0 0 44 44"
            aria-hidden="true"
            data-testid="pocket-mode-progress-ring"
          >
            <circle
              cx={22}
              cy={22}
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(255, 255, 255, 0.12)"
              strokeWidth={3}
            />
            <circle
              cx={22}
              cy={22}
              r={RING_RADIUS}
              fill="none"
              stroke="var(--deckify-accent, #1DB954)"
              strokeWidth={3}
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              transform="rotate(-90 22 22)"
            />
          </svg>
          <span
            data-testid="pocket-mode-hint"
            style={{
              fontSize: 13,
              letterSpacing: 0.3,
              textAlign: "center",
            }}
          >
            {progress > 0
              ? t("pocketMode.unlockingProgress", { pct })
              : t("pocketMode.unlockHint")}
          </span>
        </div>
      </div>
    </DeckifyErrorBoundary>
  );
};

export default PocketModeOverlay;
