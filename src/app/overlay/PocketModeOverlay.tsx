import { FC, useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "../../i18n";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { nowMs } from "../../core/time";
import { GAMEPAD_BUTTON } from "../../core/chords";
import {
  type PocketGamepadWindow,
  subscribePocketGamepadInputs,
  unregisterGamepadHandle,
} from "./pocketModeInput";

export interface PocketModeOverlayProps {
  active: boolean;
  onUnlock: () => void;
  holdDurationMs?: number;
}

const DEFAULT_HOLD_DURATION_MS = 2000;
const PROGRESS_TICK_MS = 50;
const SUSPEND_DELTA_THRESHOLD_MS = 500;
const RING_RADIUS = 18;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const isKeyUnlockChordHeld = (keys: Set<string>): boolean =>
  keys.has("y") || (keys.has("b") && keys.has("a"));

const isGamepadUnlockChordHeld = (buttons: Set<number>): boolean =>
  buttons.has(GAMEPAD_BUTTON.BUMPER_LEFT) && buttons.has(GAMEPAD_BUTTON.BUMPER_RIGHT);

const absorbEvent = (e: { stopPropagation?: () => void; preventDefault?: () => void }) => {
  e.stopPropagation?.();
  e.preventDefault?.();
};

const releaseCaptureSafely = (
  target: { releasePointerCapture?: (pointerId: number) => void } | null | undefined,
  pointerId: number | undefined,
) => {
  /* v8 ignore start -- defensive guard when pointer capture API is unavailable */
  if (typeof pointerId !== "number" || typeof target?.releasePointerCapture !== "function") return;
  /* v8 ignore stop -- end defensive guard when pointer capture API is unavailable */
  try {
    target.releasePointerCapture(pointerId);
  } catch {
    // Ignore synthetic events lacking active pointer capture
  }
};

function usePocketHold(onUnlock: () => void, holdDurationMs: number) {
  const [progress, setProgress] = useState<number>(0);
  const onUnlockRef = useRef(onUnlock);
  onUnlockRef.current = onUnlock;
  const holdStartRef = useRef<number | null>(null);
  const lastTickRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const unlockedRef = useRef<boolean>(false);
  const safeDurationRef = useRef<number>(Math.max(100, holdDurationMs));
  safeDurationRef.current = Math.max(100, holdDurationMs);

  const stopHold = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    holdStartRef.current = null;
    lastTickRef.current = null;
    setProgress(0);
  }, []);

  const startHold = useCallback(() => {
    if (holdStartRef.current !== null || unlockedRef.current) return;
    const start = nowMs();
    holdStartRef.current = start;
    lastTickRef.current = start;
    setProgress(0);
    timerRef.current = setInterval(() => {
      if (holdStartRef.current === null) return;
      const current = nowMs();
      /* v8 ignore start -- initial tick fallback before ref is populated */
      const prev = lastTickRef.current ?? current;
      /* v8 ignore stop -- end initial tick fallback before ref is populated */
      lastTickRef.current = current;
      if (current - prev > SUSPEND_DELTA_THRESHOLD_MS) {
        holdStartRef.current = current;
        setProgress(0);
        return;
      }
      const nextProgress = Math.min(1, Math.max(0, (current - holdStartRef.current) / safeDurationRef.current));
      setProgress(nextProgress);
      if (nextProgress >= 1) {
        stopHold();
        unlockedRef.current = true;
        onUnlockRef.current();
      }
    }, PROGRESS_TICK_MS);
  }, [stopHold]);

  return { progress, startHold, stopHold, unlockedRef };
}

function usePocketUnlockListeners(params: {
  active: boolean;
  startHold: () => void;
  stopHold: () => void;
  unlockedRef: { current: boolean };
  activePointerIdRef: { current: number | null };
}) {
  const { active, startHold, stopHold, unlockedRef, activePointerIdRef } = params;
  const startHoldRef = useRef(startHold);
  startHoldRef.current = startHold;
  const stopHoldRef = useRef(stopHold);
  stopHoldRef.current = stopHold;
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const pressedButtonsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const pressedKeys = pressedKeysRef.current;
    const pressedButtons = pressedButtonsRef.current;
    unlockedRef.current = false;
    if (!active) {
      activePointerIdRef.current = null;
      pressedKeys.clear();
      pressedButtons.clear();
      stopHoldRef.current();
      return;
    }
    const maybeStop = () => {
      if (!isKeyUnlockChordHeld(pressedKeys) && !isGamepadUnlockChordHeld(pressedButtons) && activePointerIdRef.current === null) {
        stopHoldRef.current();
      }
    };
    const handleGamepadButton = (btn: number, pressed: boolean) => {
      if (btn !== GAMEPAD_BUTTON.BUMPER_LEFT && btn !== GAMEPAD_BUTTON.BUMPER_RIGHT) return;
      if (pressed) {
        pressedButtons.add(btn);
        if (isGamepadUnlockChordHeld(pressedButtons)) startHoldRef.current();
      } else {
        pressedButtons.delete(btn);
        maybeStop();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = (e.key || "").toLowerCase();
      if ((key !== "y" && key !== "a" && key !== "b") || e.repeat) return;
      pressedKeys.add(key);
      if (isKeyUnlockChordHeld(pressedKeys)) startHoldRef.current();
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      const key = (e.key || "").toLowerCase();
      if (key !== "y" && key !== "a" && key !== "b") return;
      pressedKeys.delete(key);
      maybeStop();
    };
    const resetAll = () => {
      pressedKeys.clear();
      pressedButtons.clear();
      activePointerIdRef.current = null;
      stopHoldRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", resetAll);
    /* v8 ignore start -- SSR/non-browser document guard */
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", resetAll);
    }
    /* v8 ignore stop -- end SSR/non-browser document guard */
    const gamepadHandles = subscribePocketGamepadInputs(window as unknown as PocketGamepadWindow, handleGamepadButton);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", resetAll);
      /* v8 ignore start -- SSR/non-browser document guard */
      if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
        document.removeEventListener("visibilitychange", resetAll);
      }
      /* v8 ignore stop -- end SSR/non-browser document guard */
      for (const h of gamepadHandles) unregisterGamepadHandle(h);
      resetAll();
    };
  }, [active, activePointerIdRef, unlockedRef]);
}

const PocketModeRing: FC<{ progress: number }> = ({ progress }) => {
  const { t } = useTranslation();
  const pct = Math.round(progress * 100);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);
  return (
    <div
      style={{
        display: "flex", flexDirection: "column", alignItems: "center", gap: 12,
        padding: "16px 24px", borderRadius: 999,
        border: "1px solid rgba(255, 255, 255, 0.08)",
        background: "rgba(255, 255, 255, 0.03)",
        color: "rgba(255, 255, 255, 0.35)", pointerEvents: "none",
      }}
    >
      <svg width={44} height={44} viewBox="0 0 44 44" aria-hidden="true" data-testid="pocket-mode-progress-ring">
        <circle cx={22} cy={22} r={RING_RADIUS} fill="none" stroke="rgba(255, 255, 255, 0.12)" strokeWidth={3} />
        <circle
          cx={22} cy={22} r={RING_RADIUS} fill="none" stroke="var(--deckify-accent, #1DB954)"
          strokeWidth={3} strokeDasharray={RING_CIRCUMFERENCE} strokeDashoffset={strokeDashoffset}
          strokeLinecap="round" transform="rotate(-90 22 22)"
        />
      </svg>
      <span data-testid="pocket-mode-hint" style={{ fontSize: 13, letterSpacing: 0.3, textAlign: "center" }}>
        {progress > 0 ? t("pocketMode.unlockingProgress", { pct }) : t("pocketMode.unlockHint")}
      </span>
      <span data-testid="pocket-mode-gamepad-hint" style={{ fontSize: 11, letterSpacing: 0.25, opacity: 0.75, textAlign: "center" }}>
        Touch hold (2s) · Gamepad L1+R1 (2s)
      </span>
    </div>
  );
};

export const PocketModeOverlay: FC<PocketModeOverlayProps> = ({
  active,
  onUnlock,
  holdDurationMs = DEFAULT_HOLD_DURATION_MS,
}) => {
  const activePointerIdRef = useRef<number | null>(null);
  const { progress, startHold, stopHold, unlockedRef } = usePocketHold(onUnlock, holdDurationMs);
  usePocketUnlockListeners({ active, startHold, stopHold, unlockedRef, activePointerIdRef });

  if (!active) return null;

  const isForeignPointer = (pointerId: number | undefined) =>
    activePointerIdRef.current !== null && typeof pointerId === "number" && pointerId !== activePointerIdRef.current;

  const finishPointer = (
    e: React.PointerEvent<HTMLDivElement>,
    release: boolean,
  ) => {
    if (release) absorbEvent(e);
    if (isForeignPointer(e.pointerId)) return;
    if (release) releaseCaptureSafely(e.currentTarget, e.pointerId);
    activePointerIdRef.current = null;
    stopHold();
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
          if (activePointerIdRef.current !== null) return;
          /* v8 ignore start -- pointer events always include numeric pointerId in browser */
          if (typeof e.pointerId === "number") {
          /* v8 ignore stop -- end pointer events always include numeric pointerId in browser */
            activePointerIdRef.current = e.pointerId;
            try { e.currentTarget?.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
          }
          startHold();
        }}
        onPointerUp={(e) => finishPointer(e, true)}
        onPointerCancel={(e) => finishPointer(e, true)}
        onPointerLeave={(e) => finishPointer(e, false)}
        style={{
          position: "fixed", inset: 0, zIndex: 10050, background: "#000000",
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          userSelect: "none", touchAction: "none",
        }}
      >
        <PocketModeRing progress={progress} />
      </div>
    </DeckifyErrorBoundary>
  );
};

export default PocketModeOverlay;
