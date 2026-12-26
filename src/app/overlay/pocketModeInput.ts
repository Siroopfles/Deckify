import { GAMEPAD_BUTTON, mapControllerInputButton } from "../../core/chords";

export interface PocketGamepadWindow {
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

export const unregisterGamepadHandle = (handle: unknown): void => {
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

export const parseUlButtons = (raw: unknown): bigint | null => {
  try {
    if (typeof raw === "bigint") return raw;
    if (typeof raw === "number" && Number.isFinite(raw)) return BigInt(Math.trunc(raw));
    if (typeof raw === "string" && raw.trim().length > 0) return BigInt(raw.trim());
  } catch {
    return null;
  }
  return null;
};

function subscribeInputMessages(
  reg: ((cb: (messages: unknown, button?: unknown, pressed?: unknown) => void) => unknown) | undefined,
  onButton: (btn: number, pressed: boolean) => void,
): unknown | null {
  if (typeof reg !== "function") return null;
  try {
    return reg((messages: unknown, button?: unknown, pressed?: unknown) => {
      if (typeof button === "number" && typeof pressed === "boolean") {
        const mapped = mapControllerInputButton(button);
        if (mapped !== null) onButton(mapped, pressed);
        return;
      }
      const list = Array.isArray(messages) ? messages : messages ? [messages] : [];
      for (const raw of list) {
        if (!raw || typeof raw !== "object") continue;
        const msg = raw as { nA?: unknown; bS?: unknown };
        const mapped = typeof msg.nA === "number" ? mapControllerInputButton(msg.nA) : null;
        if (mapped !== null && typeof msg.bS === "boolean") onButton(mapped, msg.bS);
      }
    });
  } catch {
    return null;
  }
}

function subscribeStateChanges(
  reg: ((cb: (states: unknown) => void) => unknown) | undefined,
  onButton: (btn: number, pressed: boolean) => void,
): unknown | null {
  if (typeof reg !== "function") return null;
  try {
    const prevByCtrl = new Map<number, bigint>();
    return reg((states: unknown) => {
      const list = Array.isArray(states) ? states : states ? [states] : [];
      for (const rawState of list) {
        if (!rawState || typeof rawState !== "object") continue;
        const st = rawState as { unControllerIndex?: unknown; nControllerIndex?: unknown; ulButtons?: unknown };
        const idx = typeof st.unControllerIndex === "number"
          ? st.unControllerIndex
          : typeof st.nControllerIndex === "number" ? st.nControllerIndex : 0;
        /* v8 ignore start -- optional ulButtons fallback for malformed gamepad state */
        const curr = parseUlButtons(st.ulButtons ?? 0);
        /* v8 ignore stop -- end optional ulButtons fallback for malformed gamepad state */
        if (curr === null) continue;
        const prev = prevByCtrl.get(idx) ?? 0n;
        const changed = curr ^ prev;
        if (changed === 0n) continue;
        prevByCtrl.set(idx, curr);
        for (const btn of [GAMEPAD_BUTTON.BUMPER_LEFT, GAMEPAD_BUTTON.BUMPER_RIGHT]) {
          const mask = 1n << BigInt(btn);
          if ((changed & mask) !== 0n) onButton(btn, (curr & mask) !== 0n);
        }
      }
    });
  } catch {
    return null;
  }
}

function subscribeFocusNav(
  win: PocketGamepadWindow,
  onButton: (btn: number, pressed: boolean) => void,
): unknown[] {
  const src = win?.FocusNavController?.m_rgGamepadInputSources?.[0];
  if (!src?.RegisterForGamepadButtonDown) return [];
  try {
    const out: unknown[] = [];
    const downHandle = src.RegisterForGamepadButtonDown((btn: number) => onButton(btn, true));
    const upHandle = src.RegisterForGamepadButtonUp?.((btn: number) => onButton(btn, false));
    if (downHandle != null) out.push(downHandle);
    if (upHandle != null) out.push(upHandle);
    return out;
  } catch {
    return [];
  }
}

export function subscribePocketGamepadInputs(
  win: PocketGamepadWindow,
  onButton: (btn: number, pressed: boolean) => void,
): unknown[] {
  const input = win?.SteamClient?.Input;
  const msgHandle = subscribeInputMessages(input?.RegisterForControllerInputMessages, onButton);
  if (msgHandle != null) return [msgHandle];
  const stateHandle = subscribeStateChanges(input?.RegisterForControllerStateChanges, onButton);
  if (stateHandle != null) return [stateHandle];
  return subscribeFocusNav(win, onButton);
}
