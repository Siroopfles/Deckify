import { describe, expect, it, vi } from "vitest";
import { GAMEPAD_BUTTON } from "../../core/chords";
import {
  parseUlButtons,
  subscribePocketGamepadInputs,
  unregisterGamepadHandle,
  type PocketGamepadWindow,
} from "./pocketModeInput";

describe("pocketModeInput", () => {
  describe("unregisterGamepadHandle", () => {
    it("is a no-op for null/undefined/primitive values", () => {
      expect(() => unregisterGamepadHandle(null)).not.toThrow();
      expect(() => unregisterGamepadHandle(undefined)).not.toThrow();
      expect(() => unregisterGamepadHandle(42)).not.toThrow();
    });

    it("calls function handles directly", () => {
      const fn = vi.fn();
      unregisterGamepadHandle(fn);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it("calls object unregister() methods", () => {
      const unregister = vi.fn();
      unregisterGamepadHandle({ unregister });
      expect(unregister).toHaveBeenCalledTimes(1);
    });

    it("swallows errors thrown by stale handles", () => {
      expect(() =>
        unregisterGamepadHandle(() => {
          throw new Error("stale");
        }),
      ).not.toThrow();
      expect(() =>
        unregisterGamepadHandle({
          unregister: () => {
            throw new Error("stale");
          },
        }),
      ).not.toThrow();
    });
  });

  describe("parseUlButtons", () => {
    it("parses bigint, finite numbers, and numeric strings", () => {
      expect(parseUlButtons(12n)).toBe(12n);
      expect(parseUlButtons(15.9)).toBe(15n);
      expect(parseUlButtons(" 256 ")).toBe(256n);
      expect(parseUlButtons("0x10")).toBe(16n);
    });

    it("returns null for invalid inputs", () => {
      expect(parseUlButtons(Number.NaN)).toBeNull();
      expect(parseUlButtons(Number.POSITIVE_INFINITY)).toBeNull();
      expect(parseUlButtons("   ")).toBeNull();
      expect(parseUlButtons("not-a-bigint")).toBeNull();
      expect(parseUlButtons({})).toBeNull();
      expect(parseUlButtons(null)).toBeNull();
    });
  });

  describe("subscribePocketGamepadInputs", () => {
    it("subscribes to RegisterForControllerInputMessages and maps valid messages", () => {
      let cb: ((msgs: unknown, btn?: unknown, pressed?: unknown) => void) | undefined;
      const handle = { unregister: vi.fn() };
      const win: PocketGamepadWindow = {
        SteamClient: {
          Input: {
            RegisterForControllerInputMessages: (fn) => {
              cb = fn;
              return handle;
            },
          },
        },
      };
      const onButton = vi.fn();
      const handles = subscribePocketGamepadInputs(win, onButton);
      expect(handles).toEqual([handle]);

      // Array, single object, 3-arg form, and invalid entries (bS matches SteamClient contract)
      cb?.([null, "bad", { nA: "nope", bS: true }, { nA: 9999, bS: true }, { nA: 9, bS: true }]);
      cb?.({ nA: 10, bS: false });
      cb?.(0, 9, true);
      cb?.(0, 9999, true);
      cb?.(null);

      // mapControllerInputButton(9) maps to 13; verify bS-shaped array and 3-arg events both fire
      expect(onButton).toHaveBeenCalledTimes(2);
      expect(onButton).toHaveBeenNthCalledWith(1, 13, true);
      expect(onButton).toHaveBeenNthCalledWith(2, 13, true);
    });

    it("falls back to RegisterForControllerStateChanges when input messages unavailable", () => {
      let cb: ((states: unknown) => void) | undefined;
      const stateHandle = { unregister: vi.fn() };
      const win: PocketGamepadWindow = {
        SteamClient: {
          Input: {
            RegisterForControllerInputMessages: () => {
              throw new Error("boom");
            },
            RegisterForControllerStateChanges: (fn) => {
              cb = fn;
              return stateHandle;
            },
          },
        },
      };
      const onButton = vi.fn();
      const handles = subscribePocketGamepadInputs(win, onButton);
      expect(handles).toEqual([stateHandle]);

      const lbMask = 1n << BigInt(GAMEPAD_BUTTON.BUMPER_LEFT);
      const rbMask = 1n << BigInt(GAMEPAD_BUTTON.BUMPER_RIGHT);

      // Press LB on controller 0
      cb?.([{ unControllerIndex: 0, ulButtons: lbMask.toString() }]);
      expect(onButton).toHaveBeenCalledWith(GAMEPAD_BUTTON.BUMPER_LEFT, true);

      // Unchanged state ignored
      cb?.([{ unControllerIndex: 0, ulButtons: lbMask }]);
      expect(onButton).toHaveBeenCalledTimes(1);

      // Invalid state entries ignored
      cb?.([null, "bad", { nControllerIndex: 1, ulButtons: "invalid" }]);
      expect(onButton).toHaveBeenCalledTimes(1);

      // Release LB and press RB on controller 0
      cb?.({ nControllerIndex: 0, ulButtons: rbMask });
      expect(onButton).toHaveBeenCalledWith(GAMEPAD_BUTTON.BUMPER_LEFT, false);
      expect(onButton).toHaveBeenCalledWith(GAMEPAD_BUTTON.BUMPER_RIGHT, true);

      // Missing controller index defaults to 0 and empty payload ignored
      cb?.({ ulButtons: 0 });
      expect(onButton).toHaveBeenCalledWith(GAMEPAD_BUTTON.BUMPER_RIGHT, false);
      cb?.({ unControllerIndex: 0, ulButtons: lbMask });
      expect(onButton).toHaveBeenLastCalledWith(GAMEPAD_BUTTON.BUMPER_LEFT, true);
      // Missing ulButtons defaults to 0 (releases held bumper)
      cb?.({ unControllerIndex: 0 });
      expect(onButton).toHaveBeenLastCalledWith(GAMEPAD_BUTTON.BUMPER_LEFT, false);
      cb?.(null);
    });

    it("falls back to FocusNavController when SteamClient input APIs throw or are missing", () => {
      let downCb: ((btn: number) => void) | undefined;
      let upCb: ((btn: number) => void) | undefined;
      const downHandle = { unregister: vi.fn() };
      const upHandle = { unregister: vi.fn() };
      const win: PocketGamepadWindow = {
        SteamClient: {
          Input: {
            RegisterForControllerStateChanges: () => {
              throw new Error("boom");
            },
          },
        },
        FocusNavController: {
          m_rgGamepadInputSources: [
            {
              RegisterForGamepadButtonDown: (fn) => {
                downCb = fn;
                return downHandle;
              },
              RegisterForGamepadButtonUp: (fn) => {
                upCb = fn;
                return upHandle;
              },
            },
          ],
        },
      };
      const onButton = vi.fn();
      const handles = subscribePocketGamepadInputs(win, onButton);
      expect(handles).toEqual([downHandle, upHandle]);

      downCb?.(GAMEPAD_BUTTON.BUMPER_LEFT);
      upCb?.(GAMEPAD_BUTTON.BUMPER_LEFT);
      expect(onButton).toHaveBeenNthCalledWith(1, GAMEPAD_BUTTON.BUMPER_LEFT, true);
      expect(onButton).toHaveBeenNthCalledWith(2, GAMEPAD_BUTTON.BUMPER_LEFT, false);
    });

    it("returns empty array when no sources exist or FocusNavController throws", () => {
      expect(subscribePocketGamepadInputs({}, vi.fn())).toEqual([]);
      const throwingWin: PocketGamepadWindow = {
        FocusNavController: {
          m_rgGamepadInputSources: [
            {
              RegisterForGamepadButtonDown: () => {
                throw new Error("fail");
              },
            },
          ],
        },
      };
      expect(subscribePocketGamepadInputs(throwingWin, vi.fn())).toEqual([]);
    });

    it("handles FocusNavController without RegisterForGamepadButtonUp and null handles", () => {
      const win: PocketGamepadWindow = {
        FocusNavController: {
          m_rgGamepadInputSources: [
            {
              RegisterForGamepadButtonDown: () => null,
            },
          ],
        },
      };
      expect(subscribePocketGamepadInputs(win, vi.fn())).toEqual([]);
    });
  });
});
