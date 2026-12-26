import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockPreviewEqBands = vi.fn();
const mockClearEqPreview = vi.fn();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "preview_eq_bands") return (...args: unknown[]) => mockPreviewEqBands(...args);
    if (name === "clear_eq_preview") return (...args: unknown[]) => mockClearEqPreview(...args);
    return vi.fn().mockResolvedValue({ ok: true });
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return {
    ...createDeckyUiMock(),
    NavEntryPositionPreferences: {
      FIRST: 0,
      LAST: 1,
      MAINTAIN_X: 2,
      MAINTAIN_Y: 3,
      PREFERRED_CHILD: 4,
    },
  };
});

import { GameEqModal } from "./GameEqModal";
import { setUiLanguage } from "../../i18n";

describe("GameEqModal sniper R23", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockPreviewEqBands.mockResolvedValue({ ok: true });
    mockClearEqPreview.mockResolvedValue({ ok: true, restored: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("displays Preamp: 0.0 dB when all non-zero bands are negative (maxBoost <= 0 branch)", () => {
    const cutOnly = [-3, -2, -1, 0, 0, 0, 0, 0, -1, -2];
    render(<GameEqModal gameName="Celeste" initialBands={cutOnly} onSave={vi.fn()} />);

    expect(screen.getByText("Preamp: 0.0 dB")).toBeTruthy();
  });

  it("swallows clearEqPreview rejection on save when game is not running", async () => {
    mockClearEqPreview.mockRejectedValueOnce(new Error("pipewire down"));
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const onClose = vi.fn();

    render(
      <GameEqModal
        gameName="Hades"
        isRunningGame={false}
        initialBands={[0, 0, 0, 0, 0, 0, 0, 0, 0, 0]}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Save Game EQ"));
    });

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(mockClearEqPreview).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("swallows clearEqPreview rejection on unmount without saving", async () => {
    mockClearEqPreview.mockRejectedValueOnce(new Error("unmount clear fail"));

    const { unmount } = render(
      <GameEqModal
        gameName="Portal 2"
        isRunningGame={false}
        initialBands={[1, 0, 0, 0, 0, 0, 0, 0, 0, 0]}
        onSave={vi.fn()}
      />,
    );

    await act(async () => {
      unmount();
    });

    expect(mockClearEqPreview).toHaveBeenCalledTimes(1);
  });

  it("restores focus synchronously on close when requestAnimationFrame is unavailable", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    const returnTarget = document.createElement("button");
    const focusSpy = vi.spyOn(returnTarget, "focus");
    const onAfterCloseRestoreFocus = vi.fn();

    const { rerender } = render(
      <GameEqModal
        isOpen
        gameName="Hollow Knight"
        onSave={vi.fn()}
        returnFocusTarget={returnTarget}
        onAfterCloseRestoreFocus={onAfterCloseRestoreFocus}
      />,
    );

    rerender(
      <GameEqModal
        isOpen={false}
        gameName="Hollow Knight"
        onSave={vi.fn()}
        returnFocusTarget={returnTarget}
        onAfterCloseRestoreFocus={onAfterCloseRestoreFocus}
      />,
    );

    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(onAfterCloseRestoreFocus).toHaveBeenCalledTimes(1);
  });
});
