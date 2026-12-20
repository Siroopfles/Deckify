import { describe, expect, it } from "vitest";
import {
  CHORD_ACTIONS,
  DEFAULT_CHORD_BINDINGS,
  GAMEPAD_BUTTON,
  SOFT_CONFLICT_SHORTCUTS,
  isHardReservedChord,
  validateChordBinding,
} from "./chords";

describe("chords collision registry", () => {
  it("rejects hard-reserved SteamOS system combos", () => {
    const hardCases: number[][] = [
      [GAMEPAD_BUTTON.STEAM_GUIDE],
      [GAMEPAD_BUTTON.STEAM_QUICK_MENU],
      [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.CANCEL],
      [GAMEPAD_BUTTON.STEAM_QUICK_MENU, GAMEPAD_BUTTON.CANCEL],
      [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.BUMPER_LEFT],
      [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.BUMPER_RIGHT],
      [GAMEPAD_BUTTON.STEAM_QUICK_MENU, GAMEPAD_BUTTON.BUMPER_LEFT],
      [GAMEPAD_BUTTON.STEAM_QUICK_MENU, GAMEPAD_BUTTON.BUMPER_RIGHT],
    ];

    for (const combo of hardCases) {
      expect(isHardReservedChord(combo)).toBe(true);
      const res = validateChordBinding("play_pause", combo, DEFAULT_CHORD_BINDINGS);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe("reserved");
      }
    }
  });

  it("allows soft-conflict SteamOS/overlay/plugin combos with warning and conflictName", () => {
    const softCases: Array<{ buttons: number[]; expectedName: string }> = [
      {
        buttons: [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.DIR_UP],
        expectedName: "SteamOS Brightness Up",
      },
      {
        buttons: [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.DIR_DOWN],
        expectedName: "SteamOS Brightness Down",
      },
      {
        buttons: [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.SECONDARY],
        expectedName: "SteamOS On-Screen Keyboard",
      },
      {
        buttons: [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.START],
        expectedName: "SteamOS Game Menu",
      },
      {
        buttons: [GAMEPAD_BUTTON.STEAM_GUIDE, GAMEPAD_BUTTON.SELECT],
        expectedName: "SteamOS View",
      },
      {
        buttons: [GAMEPAD_BUTTON.SELECT, GAMEPAD_BUTTON.START],
        expectedName: "Game / RetroArch Menu",
      },
      {
        buttons: [GAMEPAD_BUTTON.BUMPER_LEFT, GAMEPAD_BUTTON.BUMPER_RIGHT],
        expectedName: "In-Game Shoulder Combo",
      },
      {
        buttons: [GAMEPAD_BUTTON.LSTICK_CLICK, GAMEPAD_BUTTON.RSTICK_CLICK],
        expectedName: "Decky Plugin / Overlay Toggle",
      },
    ];

    expect(SOFT_CONFLICT_SHORTCUTS.length).toBeGreaterThanOrEqual(8);

    for (const testCase of softCases) {
      const res = validateChordBinding("next", testCase.buttons, DEFAULT_CHORD_BINDINGS);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.conflictName).toBe(testCase.expectedName);
        expect(res.warning).toContain(testCase.expectedName);
      }
    }
  });

  it("allows clean back-paddle combinations without conflict warnings", () => {
    const res = validateChordBinding(
      "toggle_like",
      [GAMEPAD_BUTTON.REAR_LEFT_UPPER, GAMEPAD_BUTTON.REAR_RIGHT_UPPER],
      DEFAULT_CHORD_BINDINGS,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warning).toBeUndefined();
      expect(res.conflictName).toBeUndefined();
    }
  });

  it("rejects duplicate bindings across actions", () => {
    const bindings = {
      ...DEFAULT_CHORD_BINDINGS,
      previous: [GAMEPAD_BUTTON.REAR_LEFT_LOWER, GAMEPAD_BUTTON.OK],
    };
    const res = validateChordBinding(
      "next",
      [GAMEPAD_BUTTON.OK, GAMEPAD_BUTTON.REAR_LEFT_LOWER],
      bindings,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("duplicate");
      expect(res.conflictActionId).toBe("previous");
    }
  });

  it("registers voice_search chord action unbound by default", () => {
    const action = CHORD_ACTIONS.find((a) => a.id === "voice_search");
    expect(action).toBeDefined();
    expect(DEFAULT_CHORD_BINDINGS.voice_search).toEqual([]);
  });

  it("registers pocket_mode chord action unbound by default", () => {
    const action = CHORD_ACTIONS.find((a) => a.id === "pocket_mode");
    expect(action).toBeDefined();
    expect(DEFAULT_CHORD_BINDINGS.pocket_mode).toEqual([]);
  });
});
