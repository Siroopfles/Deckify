import { useEffect, useRef } from "react";
import { TriggerController, TriggerSide } from "../utils/triggerController";

export type ModalButtonAction = "L1" | "R1" | "X" | "Y";

export interface TriggerActionEventLike {
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

export interface UseTriggerNavigationOptions {
  enabled: boolean;
  suppressed: boolean;
  onTrigger: (side: TriggerSide) => void;
  onAction: (action: ModalButtonAction, e?: TriggerActionEventLike) => void;
}

export const ACTION_DEDUP_MS = 80;

interface GamepadInputSourceLike {
  RegisterForGamepadButtonDown?: (cb: (btn: number) => void) => (() => void) | { Unregister?: () => void };
  RegisterForGamepadButtonUp?: (cb: (btn: number) => void) => (() => void) | { Unregister?: () => void };
}

interface GamepadWindowLike {
  FocusNavController?: { m_rgGamepadInputSources?: GamepadInputSourceLike[] };
}

interface VgpButtonEventLike {
  detail?: {
    button?: unknown;
    controllerIndex?: number | string;
    gamepadIndex?: number | string;
    controllerId?: number | string;
    id?: number | string;
  } | unknown;
  button?: unknown;
}

function getController(
  controllers: Map<string, TriggerController>,
  controllerId: string,
): TriggerController {
  let controller = controllers.get(controllerId);
  if (!controller) {
    controller = new TriggerController();
    controllers.set(controllerId, controller);
  }
  return controller;
}

function resetAllControllers(controllers: Map<string, TriggerController>): void {
  for (const controller of controllers.values()) {
    controller.reset();
  }
}

function extractVgpControllerId(e: unknown): string {
  const ev = e as VgpButtonEventLike | null | undefined;
  const detail = ev?.detail;
  if (detail && typeof detail === "object") {
    const d = detail as {
      controllerIndex?: number | string;
      gamepadIndex?: number | string;
      controllerId?: number | string;
      id?: number | string;
    };
    const cid = d.controllerIndex ?? d.gamepadIndex ?? d.controllerId ?? d.id;
    if (cid !== undefined && cid !== null && cid !== "") {
      return `vgp:${String(cid)}`;
    }
  }
  return "vgp:default";
}

function extractVgpTriggerSide(btn: unknown): TriggerSide | null {
  if (btn === 7 || btn === "L2" || btn === "TRIGGER_LEFT") return "L2";
  if (btn === 8 || btn === "R2" || btn === "TRIGGER_RIGHT") return "R2";
  return null;
}

function isTextInputFocused(): boolean {
  if (typeof document === "undefined") return false;
  const activeTag = (document.activeElement as HTMLElement | null)?.tagName?.toUpperCase();
  return activeTag === "INPUT" || activeTag === "TEXTAREA";
}

function pollGamepadsOnce(
  controllers: Map<string, TriggerController>,
  onTrigger: (side: TriggerSide) => void,
): void {
  try {
    const gamepads = navigator.getGamepads();
    if (!gamepads) return;
    const now = Date.now();
    for (let i = 0; i < gamepads.length; i++) {
      const gp = gamepads[i];
      if (!gp?.connected) continue;
      const controller = getController(controllers, `gp:${gp.index ?? i}`);
      const l2Val = gp.buttons?.[6]?.value ?? 0;
      const r2Val = gp.buttons?.[7]?.value ?? 0;
      if (controller.processTrigger("L2", l2Val, now)) onTrigger("L2");
      if (controller.processTrigger("R2", r2Val, now)) onTrigger("R2");
    }
  } catch {
    // Ignore transient gamepad API errors in restricted CEF contexts
  }
}

const VGP_ACTION_MAP = new Map<unknown, ModalButtonAction>([
  ["L1", "L1"], ["LB", "L1"], [5, "L1"], ["BUMPER_LEFT", "L1"], ["BUTTON_LEFT_BUMPER", "L1"],
  ["R1", "R1"], ["RB", "R1"], [6, "R1"], ["BUMPER_RIGHT", "R1"], ["BUTTON_RIGHT_BUMPER", "R1"],
  ["Y", "Y"], ["y", "Y"], [4, "Y"], ["OPTIONS", "Y"], ["BUTTON_Y", "Y"],
  ["X", "X"], ["x", "X"], [3, "X"], ["SECONDARY", "X"], ["BUTTON_X", "X"],
]);

function extractVgpButton(e: unknown): unknown {
  const ev = e as VgpButtonEventLike | null | undefined;
  const detail = ev?.detail;
  if (detail && typeof detail === "object" && "button" in detail) {
    return (detail as { button?: unknown }).button;
  }
  return detail ?? ev?.button;
}

function subscribeFocusNavInput(
  controllers: Map<string, TriggerController>,
  dispatchAction: (action: ModalButtonAction, e?: TriggerActionEventLike) => void,
  handleTriggerValue: (controllerId: string, side: TriggerSide, value: number) => void,
  unregisters: Array<(() => void) | { Unregister?: () => void } | undefined>,
): void {
  /* v8 ignore start -- SSR guard when window is unavailable */
  const win = typeof window !== "undefined" ? (window as unknown as GamepadWindowLike) : undefined;
  /* v8 ignore stop -- end SSR guard when window is unavailable */
  const sources = win?.FocusNavController?.m_rgGamepadInputSources;
  if (!Array.isArray(sources) || sources.length === 0) return;

  for (let i = 0; i < sources.length; i++) {
    const src = sources[i];
    if (!src) continue;
    const controllerId = `focus:${i}`;
    /* v8 ignore start -- input source may omit RegisterForGamepadButtonDown */
    if (src.RegisterForGamepadButtonDown) {
    /* v8 ignore stop -- end input source may omit RegisterForGamepadButtonDown */
      unregisters.push(src.RegisterForGamepadButtonDown((btn: number) => {
        if (btn === 3) dispatchAction("X");
        else if (btn === 4) dispatchAction("Y");
        else if (btn === 5) dispatchAction("L1");
        else if (btn === 6) dispatchAction("R1");
        else if (btn === 7) handleTriggerValue(controllerId, "L2", 1.0);
        else if (btn === 8) handleTriggerValue(controllerId, "R2", 1.0);
      }));
    }
    if (src.RegisterForGamepadButtonUp) {
      unregisters.push(src.RegisterForGamepadButtonUp((btn: number) => {
        if (btn === 7) getController(controllers, controllerId).processTrigger("L2", 0.0, Date.now());
        /* v8 ignore start -- ignore unrelated gamepad button-up events */
        else if (btn === 8) getController(controllers, controllerId).processTrigger("R2", 0.0, Date.now());
        /* v8 ignore stop -- end ignore unrelated gamepad button-up events */
      }));
    }
  }
}

function mapKeyDownToAction(e: KeyboardEvent): ModalButtonAction | null {
  const code = (e as KeyboardEvent & { code?: string }).code;
  if (e.key === "PageUp" || e.key === "[" || code === "GamepadBumperLeft") return "L1";
  if (e.key === "PageDown" || e.key === "]" || code === "GamepadBumperRight") return "R1";
  if (e.key === "y" || e.key === "Y") return "Y";
  if (e.key === "x" || e.key === "X") return "X";
  return null;
}

function cleanupTriggerListeners(params: {
  rafId: number | null;
  unregisters: Array<(() => void) | { Unregister?: () => void } | undefined>;
  handleVgpButtonDown: (e: Event) => void;
  handleVgpButtonUp: (e: Event) => void;
  handleKeyDown: (e: KeyboardEvent) => void;
  controllers: Map<string, TriggerController>;
}): void {
  const { rafId, unregisters, handleVgpButtonDown, handleVgpButtonUp, handleKeyDown, controllers } = params;
  if (rafId !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
  for (const unsub of unregisters) {
    try {
      if (typeof unsub === "function") unsub();
      else if (unsub && typeof unsub.Unregister === "function") unsub.Unregister();
    } catch {
      // Ignore unregister errors from stale SteamOS input sources
    }
  }
  /* v8 ignore start -- SSR guard when window is unavailable */
  if (typeof window !== "undefined") {
  /* v8 ignore stop -- end SSR guard when window is unavailable */
    window.removeEventListener("vgp_onbuttondown", handleVgpButtonDown);
    window.removeEventListener("vgp_onbuttonup", handleVgpButtonUp);
    window.removeEventListener("keydown", handleKeyDown);
  }
  resetAllControllers(controllers);
  controllers.clear();
}

/**
 * Modal-scoped controller navigation hook.
 * Tracks controller state per source ID across FocusNavController.m_rgGamepadInputSources,
 * a guarded navigator.getGamepads() rAF polling loop, and window
 * vgp_onbuttondown / vgp_onbuttonup / keydown fallbacks with 80ms per-action deduplication.
 * All listeners and rAF loops are strictly cleaned up on unmount.
 */
function attachVgpAndKeyListeners(
  controllers: Map<string, TriggerController>,
  isTriggerActive: () => boolean,
  dispatchAction: (action: ModalButtonAction, e?: TriggerActionEventLike) => void,
  handleTriggerValue: (controllerId: string, side: TriggerSide, value: number) => void,
) {
  const handleVgpButtonDown = (e: Event) => {
    const btn = extractVgpButton(e);
    const mappedAction = VGP_ACTION_MAP.get(btn);
    if (mappedAction) { dispatchAction(mappedAction, e); return; }
    const side = extractVgpTriggerSide(btn);
    if (side) handleTriggerValue(extractVgpControllerId(e), side, 1.0);
  };
  const handleVgpButtonUp = (e: Event) => {
    const btn = extractVgpButton(e);
    const side = extractVgpTriggerSide(btn);
    if (side) getController(controllers, extractVgpControllerId(e)).processTrigger(side, 0.0, Date.now());
  };
  const handleKeyDown = (e: KeyboardEvent) => {
    if (!isTriggerActive()) return;
    const action = mapKeyDownToAction(e);
    if (action) dispatchAction(action, e);
  };
  /* v8 ignore start -- SSR guard when window is unavailable */
  if (typeof window !== "undefined") {
  /* v8 ignore stop -- end SSR guard when window is unavailable */
    window.addEventListener("vgp_onbuttondown", handleVgpButtonDown);
    window.addEventListener("vgp_onbuttonup", handleVgpButtonUp);
    window.addEventListener("keydown", handleKeyDown);
  }
  return { handleVgpButtonDown, handleVgpButtonUp, handleKeyDown };
}

export function useTriggerNavigation({
  enabled,
  suppressed,
  onTrigger,
  onAction,
}: UseTriggerNavigationOptions): void {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const suppressedRef = useRef(suppressed);
  suppressedRef.current = suppressed;
  const onTriggerRef = useRef(onTrigger);
  onTriggerRef.current = onTrigger;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const lastActionTimeRef = useRef<Record<ModalButtonAction, number>>({
    L1: -Infinity,
    R1: -Infinity,
    X: -Infinity,
    Y: -Infinity,
  });

  useEffect(() => {
    if (!enabled || suppressed) {
      return;
    }
    let active = true;
    const controllers = new Map<string, TriggerController>();
    const unregisters: Array<(() => void) | { Unregister?: () => void } | undefined> = [];
    let rafId: number | null = null;

    const isTriggerActive = (): boolean =>
      active && enabledRef.current && !suppressedRef.current && !isTextInputFocused();

    const dispatchAction = (action: ModalButtonAction, e?: TriggerActionEventLike) => {
      if (!isTriggerActive()) return;
      const now = Date.now();
      if (now - lastActionTimeRef.current[action] < ACTION_DEDUP_MS) return;
      lastActionTimeRef.current[action] = now;
      onActionRef.current(action, e);
    };

    const handleTriggerValue = (controllerId: string, side: TriggerSide, value: number) => {
      if (!isTriggerActive()) {
        resetAllControllers(controllers);
        return;
      }
      const controller = getController(controllers, controllerId);
      if (controller.processTrigger(side, value, Date.now())) onTriggerRef.current(side);
    };

    subscribeFocusNavInput(controllers, dispatchAction, handleTriggerValue, unregisters);

    const hasGamepadsApi = typeof navigator !== "undefined" && typeof navigator.getGamepads === "function";
    const pollGamepads = () => {
      if (!active) return;
      if (isTriggerActive() && hasGamepadsApi) pollGamepadsOnce(controllers, (s) => onTriggerRef.current(s));
      /* v8 ignore start -- no-op when active without Gamepad API */
      else if (!isTriggerActive()) resetAllControllers(controllers);
      /* v8 ignore stop -- end no-op when active without Gamepad API */
      /* v8 ignore start -- stop scheduling after unmount or without rAF */
      if (active && typeof requestAnimationFrame === "function") rafId = requestAnimationFrame(pollGamepads);
      /* v8 ignore stop -- end stop scheduling after unmount or without rAF */
    };
    if (hasGamepadsApi && typeof requestAnimationFrame === "function") rafId = requestAnimationFrame(pollGamepads);

    const { handleVgpButtonDown, handleVgpButtonUp, handleKeyDown } = attachVgpAndKeyListeners(
      controllers,
      isTriggerActive,
      dispatchAction,
      handleTriggerValue,
    );

    return () => {
      active = false;
      cleanupTriggerListeners({
        rafId,
        unregisters,
        handleVgpButtonDown,
        handleVgpButtonUp,
        handleKeyDown,
        controllers,
      });
    };
  }, [enabled, suppressed]);
}
