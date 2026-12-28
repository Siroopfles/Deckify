import {
  MAX_BUTTON_ID,
  MIN_BUTTON_ID,
  createChordMatcher,
  mapControllerInputButton,
} from "./chords";

export interface GamepadInputSourceLike {
  RegisterForGamepadButtonDown?: (cb: (btn: number) => void) => unknown;
  RegisterForGamepadButtonUp?: (cb: (btn: number) => void) => unknown;
}

export interface SteamInputWindow {
  SteamClient?: {
    Input?: {
      RegisterForControllerInputMessages?: (
        cb: (arg0: unknown, arg1?: unknown, arg2?: unknown) => void
      ) => unknown;
      RegisterForControllerStateChanges?: (cb: (states: unknown) => void) => unknown;
    };
    System?: {
      RegisterForOnResumeFromSuspend?: (cb: () => void) => unknown;
    };
  };
}

export type ButtonEventHandler = (
  btn: number,
  isPressed: boolean,
  source: "frontend" | "backend",
) => void;

export const CHORD_EVENT_DEDUP_MS = 50;

const getInputSource = (): GamepadInputSourceLike | null => {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    GamepadNavTree?: { m_context?: { m_controller?: { m_rgGamepadInputSources?: GamepadInputSourceLike[] } } };
    FocusNavController?: { m_rgGamepadInputSources?: GamepadInputSourceLike[] };
  };
  const fc = win?.GamepadNavTree?.m_context?.m_controller || win?.FocusNavController;
  return fc?.m_rgGamepadInputSources?.[0] ?? null;
};

export const unregisterHandle = (handle: unknown): void => {
  if (typeof handle === "function") {
    (handle as () => void)();
  } else if (handle && typeof (handle as { unregister?: unknown }).unregister === "function") {
    (handle as { unregister: () => void }).unregister();
  } else if (handle && typeof (handle as { Unregister?: unknown }).Unregister === "function") {
    (handle as { Unregister: () => void }).Unregister();
  }
};

export const subscribeControllerInputMessages = (
  win: SteamInputWindow | null,
  handleButtonEvent: ButtonEventHandler,
  frontendHandles: unknown[],
): boolean => {
  const registerControllerInput = win?.SteamClient?.Input?.RegisterForControllerInputMessages;
  if (typeof registerControllerInput !== "function") return false;
  try {
    const inputHandle = registerControllerInput((arg0: unknown, arg1?: unknown, arg2?: unknown) => {
      if (Array.isArray(arg0)) {
        for (const msg of arg0) {
          if (!msg || typeof msg !== "object") continue;
          const { nA, bS } = msg as { nA?: unknown; bS?: unknown };
          if (typeof nA !== "number" || typeof bS !== "boolean") continue;
          const mapped = mapControllerInputButton(nA);
          if (mapped !== null) handleButtonEvent(mapped, bS, "frontend");
        }
        return;
      }
      if (typeof arg1 !== "number" || typeof arg2 !== "boolean") return;
      const mapped = mapControllerInputButton(arg1);
      if (mapped !== null) handleButtonEvent(mapped, arg2, "frontend");
    });
    if (inputHandle != null) frontendHandles.push(inputHandle);
    return true;
  } catch (err) {
    console.debug("Deckify: RegisterForControllerInputMessages unavailable:", err);
    return false;
  }
};

const parseControllerButtons = (rawButtons: unknown): bigint | null => {
  if (typeof rawButtons !== "number" && typeof rawButtons !== "bigint" && typeof rawButtons !== "string") {
    return null;
  }
  try {
    return BigInt(rawButtons);
  } catch (err) {
    console.debug("Deckify: invalid controller button mask:", err);
    return null;
  }
};

export const subscribeControllerStateChanges = (
  win: SteamInputWindow | null,
  handleButtonEvent: ButtonEventHandler,
  frontendHandles: unknown[],
): boolean => {
  const registerStateChanges = win?.SteamClient?.Input?.RegisterForControllerStateChanges;
  if (typeof registerStateChanges !== "function") return false;
  try {
    const prevButtonsByController = new Map<number, bigint>();
    const stateHandle = registerStateChanges((states: unknown) => {
      const list = Array.isArray(states) ? states : states ? [states] : [];
      for (const rawState of list) {
        if (!rawState || typeof rawState !== "object") continue;
        const st = rawState as { unControllerIndex?: unknown; nControllerIndex?: unknown; ulButtons?: unknown };
        const idx = typeof st.unControllerIndex === "number"
          ? st.unControllerIndex
          : typeof st.nControllerIndex === "number" ? st.nControllerIndex : 0;
        const curr = parseControllerButtons(st.ulButtons ?? 0);
        if (curr === null) continue;
        const prev = prevButtonsByController.get(idx) ?? 0n;
        const changed = curr ^ prev;
        if (changed === 0n) continue;
        prevButtonsByController.set(idx, curr);
        for (let btn = 1; btn <= MAX_BUTTON_ID; btn++) {
          const mask = 1n << BigInt(btn);
          if ((changed & mask) !== 0n) handleButtonEvent(btn, (curr & mask) !== 0n, "frontend");
        }
      }
    });
    if (stateHandle != null) frontendHandles.push(stateHandle);
    return true;
  } catch (err) {
    console.debug("Deckify: RegisterForControllerStateChanges unavailable:", err);
    return false;
  }
};

export const subscribeInputSourceButtons = (
  handleButtonEvent: ButtonEventHandler,
  frontendHandles: unknown[],
): void => {
  try {
    const src = getInputSource();
    if (!src?.RegisterForGamepadButtonDown) return;
    const downHandle = src.RegisterForGamepadButtonDown((btn: number) => {
      handleButtonEvent(btn, true, "frontend");
    });
    const upHandle = src.RegisterForGamepadButtonUp
      ? src.RegisterForGamepadButtonUp((btn: number) => {
          handleButtonEvent(btn, false, "frontend");
        })
      : null;
    if (downHandle != null) frontendHandles.push(downHandle);
    if (upHandle != null) frontendHandles.push(upHandle);
  } catch (err) {
    console.debug("Deckify: FocusNavController input unavailable:", err);
  }
};

export const createChordButtonHandler = (
  matcher: ReturnType<typeof createChordMatcher>,
  isBlocked: () => boolean,
  isDisposed: () => boolean,
): ButtonEventHandler => {
  // Bounded to at most (MAX_BUTTON_ID - MIN_BUTTON_ID + 1) * 2 <= 58 keys (T-20-17)
  const lastEventByKey = new Map<string, { ts: number; source: "frontend" | "backend" }>();

  return (btn, isPressed, source) => {
    if (!Number.isInteger(btn) || btn < MIN_BUTTON_ID || btn > MAX_BUTTON_ID || typeof isPressed !== "boolean") {
      return;
    }
    const now = Date.now();
    const dedupKey = `${btn}:${isPressed ? 1 : 0}`;
    const prev = lastEventByKey.get(dedupKey);
    if (prev !== undefined && prev.source !== source && now - prev.ts < CHORD_EVENT_DEDUP_MS) {
      return;
    }
    lastEventByKey.set(dedupKey, { ts: now, source });

    if (isPressed) {
      if (isBlocked()) {
        matcher.reset();
        return;
      }
      matcher.onButtonDown(btn);
    } else if (!isDisposed()) {
      matcher.onButtonUp(btn);
    }
  };
};

export const registerSteamResumeListener = (
  win: SteamInputWindow | null,
  onResume: () => void,
): unknown => {
  const registerOnResume = win?.SteamClient?.System?.RegisterForOnResumeFromSuspend;
  if (typeof registerOnResume !== "function") return null;
  try {
    return registerOnResume(onResume);
  } catch (err) {
    console.debug("Deckify: RegisterForOnResumeFromSuspend unavailable:", err);
    return null;
  }
};

const VOICE_ACTION_MESSAGES: Record<string, [string, "accent" | "neutral"]> = {
  empty: ["No speech detected", "neutral"],
  pause: ["Playback paused", "accent"],
  resume: ["Playback resumed", "accent"],
  next: ["Skipped to next track", "accent"],
  previous: ["Returned to previous track", "accent"],
  like: ["Added to Liked Songs", "accent"],
};

export const handleVoiceSearchStatePayload = (
  payload: { state?: string; source?: string; action?: string; query?: string; reason?: string } | null | undefined,
  notify: (text: string, tone: "accent" | "neutral") => void,
): void => {
  if (!payload || typeof payload !== "object" || payload.source !== "chord") return;
  if (payload.state === "listening") {
    notify("Listening...", "accent");
    return;
  }
  if (payload.state === "transcribing" || payload.state === "routing") {
    notify("Processing...", "neutral");
    return;
  }
  if (payload.reason === "unavailable") {
    notify("Microphone or whisper-cli unavailable", "neutral");
    return;
  }
  if (payload.action === "played") {
    notify(payload.query ? `Playing ${payload.query}` : "Playing", "accent");
    return;
  }
  const msg = payload.action ? VOICE_ACTION_MESSAGES[payload.action] : undefined;
  if (msg) notify(msg[0], msg[1]);
};
