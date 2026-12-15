import { FC, useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "../../i18n";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { nowMs } from "../../core/time";
import { GAMEPAD_BUTTON, mapControllerInputButton } from "../../core/chords";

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

interface PocketGamepadWindow {
  SteamClient?: {
    Input?: {
      RegisterForControllerInputMessages?: (cb: (messages: unknown) => void) => unknown;
      RegisterForControllerStateChanges?: (cb: (states: unknown) => void) => unknown;
    };
  };
  FocusNavController?: {
    m_rgGamepadInputSources?: Array<{
      RegisterForGamepadButtonDown?: (cb: (btn: number) => void) => unknown;
      RegisterForGamepadButtonUp?: (cb: (btn: number) => void) => unknown;
    }>;
  };
}

const unregisterGamepadHandle = (handle: unknown): void => {
  if (!handle) return;
  try {
    if (typeof handle === "function") {
      (handle as () => void)();
    } else if (typeof (handle as { unregister?: () => void }).unregister === "function") {
      (handle as { unregister: () => void }).unregister();
    }
  } catch {
    // Ignore cleanup errors on synthetic/stale SteamClient handles
  }
};

const parseUlButtons = (raw: unknown): bigint | null => {
  try {
    if (typeof raw === "bigint") return raw;
    if (typeof raw === "number" && Number.isFinite(raw)) return BigInt(Math.trunc(raw));
    if (typeof raw === "string" && raw.trim().length > 0) return BigInt(raw.trim());
  } catch {
    return null;
  }
  return null;
};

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
  const lastTickRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const unlockedRef = useRef<boolean>(false);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const pressedButtonsRef = useRef<Set<number>>(new Set());
  const activePointerIdRef = useRef<number | null>(null);

  const safeDuration = Math.max(100, holdDurationMs);
  const safeDurationRef = useRef<number>(safeDuration);
  safeDurationRef.current = safeDuration;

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
      const delta = lastTickRef.current !== null ? current - lastTickRef.current : 0;
      lastTickRef.current = current;
      if (delta > SUSPEND_DELTA_THRESHOLD_MS) {
        stopHold();
        return;
      }
      const elapsed = current - holdStartRef.current;
      const next = Math.min(1, elapsed / safeDurationRef.current);
      setProgress(next);
      if (elapsed >= safeDurationRef.current && !unlockedRef.current) {
        unlockedRef.current = true;
        if (timerRef.current !== null) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        holdStartRef.current = null;
        lastTickRef.current = null;
        onUnlockRef.current();
      }
    }, PROGRESS_TICK_MS);
  }, [stopHold]);

  const startHoldRef = useRef(startHold);
  startHoldRef.current = startHold;
  const stopHoldRef = useRef(stopHold);
  stopHoldRef.current = stopHold;

  useEffect(() => {
    if (!active) {
      unlockedRef.current = false;
      activePointerIdRef.current = null;
      pressedKeysRef.current.clear();
      pressedButtonsRef.current.clear();
      stopHoldRef.current();
      return;
    }

    unlockedRef.current = false;
    const pressedKeys = pressedKeysRef.current;
    const pressedButtons = pressedButtonsRef.current;

    const isKeyUnlockChordHeld = (keys: Set<string>): boolean =>
      keys.has("y") || (keys.has("b") && keys.has("a"));

    const isGamepadUnlockChordHeld = (buttons: Set<number>): boolean =>
      buttons.has(GAMEPAD_BUTTON.BUMPER_LEFT) && buttons.has(GAMEPAD_BUTTON.BUMPER_RIGHT);

    const handleGamepadButton = (btn: number, pressed: boolean) => {
      if (btn !== GAMEPAD_BUTTON.BUMPER_LEFT && btn !== GAMEPAD_BUTTON.BUMPER_RIGHT) {
        return;
      }
      if (pressed) {
        pressedButtons.add(btn);
        if (isGamepadUnlockChordHeld(pressedButtons)) {
          startHoldRef.current();
        }
      } else {
        pressedButtons.delete(btn);
        if (!isGamepadUnlockChordHeld(pressedButtons) && !isKeyUnlockChordHeld(pressedKeys) && activePointerIdRef.current === null) {
          stopHoldRef.current();
        }
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = (e.key || "").toLowerCase();
      if (key !== "y" && key !== "a" && key !== "b") {
        // Do not intercept global volume/skip or unrelated keys
        return;
      }
      if (e.repeat) return;
      pressedKeys.add(key);
      if (isKeyUnlockChordHeld(pressedKeys)) {
        startHoldRef.current();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const key = (e.key || "").toLowerCase();
      if (key !== "y" && key !== "a" && key !== "b") {
        return;
      }
      pressedKeys.delete(key);
      if (!isKeyUnlockChordHeld(pressedKeys) && !isGamepadUnlockChordHeld(pressedButtons) && activePointerIdRef.current === null) {
        stopHoldRef.current();
      }
    };

    const resetAllHolds = () => {
      pressedKeys.clear();
      pressedButtons.clear();
      activePointerIdRef.current = null;
      stopHoldRef.current();
    };

    const handleBlur = () => {
      resetAllHolds();
    };

    const handleVisibilityChange = () => {
      resetAllHolds();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    const gamepadHandles: unknown[] = [];
    const win = window as unknown as PocketGamepadWindow;
    const regInputMessages = win?.SteamClient?.Input?.RegisterForControllerInputMessages;
    const regStateChanges = win?.SteamClient?.Input?.RegisterForControllerStateChanges;

    if (typeof regInputMessages === "function") {
      try {
        const handle = regInputMessages((messages: unknown) => {
          const list = Array.isArray(messages) ? messages : messages ? [messages] : [];
          for (const raw of list) {
            if (!raw || typeof raw !== "object") continue;
            const msg = raw as { nA?: unknown; bA?: unknown };
            const mapped = typeof msg.nA === "number" ? mapControllerInputButton(msg.nA) : null;
            if (mapped !== null && typeof msg.bA === "boolean") {
              handleGamepadButton(mapped, msg.bA);
            }
          }
        });
        if (handle != null) gamepadHandles.push(handle);
      } catch {
        // Fallback to other input channels
      }
    }

    if (gamepadHandles.length === 0 && typeof regStateChanges === "function") {
      try {
        const prevButtonsByController = new Map<number, bigint>();
        const handle = regStateChanges((states: unknown) => {
          const list = Array.isArray(states) ? states : states ? [states] : [];
          for (const rawState of list) {
            if (!rawState || typeof rawState !== "object") continue;
            const st = rawState as { unControllerIndex?: unknown; nControllerIndex?: unknown; ulButtons?: unknown };
            const idx = typeof st.unControllerIndex === "number"
              ? st.unControllerIndex
              : typeof st.nControllerIndex === "number" ? st.nControllerIndex : 0;
            const curr = parseUlButtons(st.ulButtons ?? 0);
            if (curr === null) continue;
            const prev = prevButtonsByController.get(idx) ?? 0n;
            const changed = curr ^ prev;
            if (changed === 0n) continue;
            prevButtonsByController.set(idx, curr);
            for (const btn of [GAMEPAD_BUTTON.BUMPER_LEFT, GAMEPAD_BUTTON.BUMPER_RIGHT]) {
              const mask = 1n << BigInt(btn);
              if ((changed & mask) !== 0n) {
                handleGamepadButton(btn, (curr & mask) !== 0n);
              }
            }
          }
        });
        if (handle != null) gamepadHandles.push(handle);
      } catch {
        // Fallback to FocusNavController input sources
      }
    }

    if (gamepadHandles.length === 0) {
      const src = win?.FocusNavController?.m_rgGamepadInputSources?.[0];
      if (src?.RegisterForGamepadButtonDown) {
        try {
          const downHandle = src.RegisterForGamepadButtonDown((btn: number) => {
            handleGamepadButton(btn, true);
          });
          const upHandle = src.RegisterForGamepadButtonUp?.((btn: number) => {
            handleGamepadButton(btn, false);
          });
          if (downHandle != null) gamepadHandles.push(downHandle);
          if (upHandle != null) gamepadHandles.push(upHandle);
        } catch {
          // Ignore unavailable FocusNavController input
        }
      }
    }

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
      if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      for (const h of gamepadHandles) {
        unregisterGamepadHandle(h);
      }
      pressedKeys.clear();
      pressedButtons.clear();
      activePointerIdRef.current = null;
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

  const releaseCaptureSafely = (
    target: { releasePointerCapture?: (pointerId: number) => void } | null | undefined,
    pointerId: number | undefined,
  ) => {
    if (typeof pointerId !== "number" || typeof target?.releasePointerCapture !== "function") return;
    try {
      target.releasePointerCapture(pointerId);
    } catch {
      // Ignore synthetic events lacking active pointer capture
    }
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
          if (typeof e.pointerId === "number") {
            activePointerIdRef.current = e.pointerId;
            try {
              e.currentTarget?.setPointerCapture?.(e.pointerId);
            } catch {
              // Ignore synthetic events lacking pointer capture
            }
          }
          startHold();
        }}
        onPointerUp={(e) => {
          absorbEvent(e);
          if (
            activePointerIdRef.current !== null &&
            typeof e.pointerId === "number" &&
            e.pointerId !== activePointerIdRef.current
          ) {
            return;
          }
          releaseCaptureSafely(e.currentTarget, e.pointerId);
          activePointerIdRef.current = null;
          stopHold();
        }}
        onPointerCancel={(e) => {
          absorbEvent(e);
          if (
            activePointerIdRef.current !== null &&
            typeof e.pointerId === "number" &&
            e.pointerId !== activePointerIdRef.current
          ) {
            return;
          }
          releaseCaptureSafely(e.currentTarget, e.pointerId);
          activePointerIdRef.current = null;
          stopHold();
        }}
        onPointerLeave={(e) => {
          if (
            activePointerIdRef.current !== null &&
            typeof e.pointerId === "number" &&
            e.pointerId !== activePointerIdRef.current
          ) {
            return;
          }
          activePointerIdRef.current = null;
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
          <span
            data-testid="pocket-mode-gamepad-hint"
            style={{
              fontSize: 11,
              letterSpacing: 0.25,
              opacity: 0.75,
              textAlign: "center",
            }}
          >
            Touch hold (2s) · Gamepad L1+R1 (2s)
          </span>
        </div>
      </div>
    </DeckifyErrorBoundary>
  );
};

export default PocketModeOverlay;
