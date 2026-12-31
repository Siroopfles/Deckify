import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockPreviewEqBands = vi.fn();
const mockClearEqPreview = vi.fn();
const mockShowModal = vi.fn();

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
    showModal: (...args: unknown[]) => mockShowModal(...args),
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
import { SoundtracksTab } from "./SoundtracksTab";
import { defaultProfile } from "./soundtrackUtils";
import {
  EQ_BAND_LABELS,
  EQ_PRESET_CURVES,
  EqBandFaders,
  normalizeEqBands,
} from "../../shared/components/EqBandFaders";
import { setUiLanguage } from "../../i18n";

describe("GameEqModal Component", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockPreviewEqBands.mockResolvedValue({ ok: true });
    mockClearEqPreview.mockResolvedValue({ ok: true, restored: true });
  });

  it("renders null when isOpen is false without calling clear_eq_preview", () => {
    const { container } = render(<GameEqModal isOpen={false} gameName="Hades" onSave={vi.fn()} />);
    expect(container.firstChild).toBeNull();
    expect(mockClearEqPreview).not.toHaveBeenCalled();
  });

  it("seeds initial bands from seedBands when initialBands is null and prefers initialBands when provided (D-02)", () => {
    const seed = [3, 2, 1, 0, -1, -2, 0, 1, 2, 3];
    const { unmount } = render(
      <GameEqModal gameName="Hades" initialBands={null} seedBands={seed} onSave={vi.fn()} />,
    );
    expect(screen.getAllByRole("slider").map((s) => Number(s.getAttribute("aria-valuenow")))).toEqual(seed);
    unmount();

    const custom = [15, -15, 3.7, 0, 0, 0, 0, 0, 0, 0];
    render(
      <GameEqModal gameName="Cyberpunk 2077" initialBands={custom} seedBands={seed} onSave={vi.fn()} />,
    );
    expect(screen.getAllByRole("slider").map((s) => Number(s.getAttribute("aria-valuenow")))).toEqual([
      12, -12, 3.5, 0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it("displays neutral empty caption when all bands are 0 and Preamp readout when boosted", () => {
    const { container, unmount } = render(<GameEqModal gameName="Celeste" onSave={vi.fn()} />);
    expect(container.textContent).toContain("Celeste — Custom Game EQ");
    expect(container.textContent).toContain("Bypass (0.0 dB)");
    expect(container.textContent).toContain(
      "Flat Curve (0.0 dB) — Adjust any band slider or choose Copy from Preset to sculpt this game's EQ.",
    );
    unmount();

    const { container: bassContainer } = render(
      <GameEqModal gameName="DOOM Eternal" initialBands={EQ_PRESET_CURVES.bass} onSave={vi.fn()} />,
    );
    expect(bassContainer.textContent).toContain("Preamp: -6.0 dB");
    expect(bassContainer.textContent).toContain("Live PipeWire audio preview active");
  });

  it("renders all 10 ISO role='slider' controls and stepping +0.5 dB triggers preview_eq_bands", async () => {
    const { container } = render(<GameEqModal gameName="Hades" onSave={vi.fn()} />);

    const sliders = screen.getAllByRole("slider");
    expect(sliders).toHaveLength(10);
    expect(sliders.map((s) => s.getAttribute("aria-label"))).toEqual(EQ_BAND_LABELS);
    for (const s of sliders) {
      expect(s.getAttribute("aria-valuemin")).toBe("-12");
      expect(s.getAttribute("aria-valuemax")).toBe("12");
    }

    const inc31 = container.querySelector('[aria-label="Increase 31 Hz"]') as HTMLElement;
    fireEvent.focus(inc31);
    fireEvent.click(inc31);
    await waitFor(() => {
      expect(mockPreviewEqBands).toHaveBeenCalledWith([0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    });
    expect(container.textContent).toContain("Preamp: -0.5 dB");

    expect(
      normalizeEqBands([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]),
    ).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("supports Copy from Preset pills (Bass Boost, Global) and Reset to Flat with live preview", async () => {
    const seed = [1, 1, 0, 0, 0, 0, 0, 0, 0, 0];
    render(<GameEqModal gameName="Elden Ring" seedBands={seed} onSave={vi.fn()} />);

    fireEvent.click(screen.getByText("Bass Boost").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    await waitFor(() => {
      expect(mockPreviewEqBands).toHaveBeenLastCalledWith(EQ_PRESET_CURVES.bass);
    });

    fireEvent.click(screen.getByText("Global").closest('[data-decky-ui="Focusable"]') as HTMLElement);
    await waitFor(() => {
      expect(mockPreviewEqBands).toHaveBeenLastCalledWith(seed);
    });

    fireEvent.click(screen.getByRole("button", { name: /Reset to Flat/i }));
    await waitFor(() => {
      expect(mockPreviewEqBands).toHaveBeenLastCalledWith(EQ_PRESET_CURVES.flat);
    });
  });

  it("handles failed or rejected preview_eq_bands gracefully without losing local slider edits", async () => {
    const showToast = vi.fn();
    mockPreviewEqBands.mockResolvedValueOnce({ ok: false, error: "PipeWire down" });

    const { container } = render(<GameEqModal gameName="Hades" showToast={showToast} onSave={vi.fn()} />);
    fireEvent.click(container.querySelector('[aria-label="Increase 31 Hz"]') as HTMLElement);

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(
        "Equalizer preview unavailable — audio routed directly to hardware output. Check PipeWire status in Settings.",
      );
    });
    expect(Number(screen.getAllByRole("slider")[0].getAttribute("aria-valuenow"))).toBe(0.5);

    mockPreviewEqBands.mockRejectedValueOnce(new Error("RPC timeout"));
    fireEvent.click(container.querySelector('[aria-label="Increase 62 Hz"]') as HTMLElement);
    await waitFor(() => {
      expect(Number(screen.getAllByRole("slider")[1].getAttribute("aria-valuenow"))).toBe(0.5);
    });
    expect(Number(screen.getAllByRole("slider")[0].getAttribute("aria-valuenow"))).toBe(0.5);
  });

  it("calls clear_eq_preview on Save Game EQ, Discard Changes, and unmount when isRunningGame is false (D-02)", () => {
    const onSave = vi.fn();
    const closeModal = vi.fn();
    const onClose = vi.fn();

    const { unmount } = render(
      <GameEqModal gameName="Portal 2" isRunningGame={false} onSave={onSave} closeModal={closeModal} onClose={onClose} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Save Game EQ/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(mockClearEqPreview).toHaveBeenCalledTimes(1);
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(mockClearEqPreview).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    const onSave2 = vi.fn();
    const closeModal2 = vi.fn();
    render(<GameEqModal gameName="Portal 2" isRunningGame={false} onSave={onSave2} closeModal={closeModal2} />);
    fireEvent.click(screen.getByRole("button", { name: /Discard Changes/i }));
    expect(onSave2).not.toHaveBeenCalled();
    expect(mockClearEqPreview).toHaveBeenCalledTimes(1);
    expect(closeModal2).toHaveBeenCalledTimes(1);
  });

  it("skips clear_eq_preview on Save when isRunningGame is true, calls it on Discard/unmount-without-save", () => {
    const onSave = vi.fn();
    const closeModal = vi.fn();
    const { unmount } = render(
      <GameEqModal gameName="Cyberpunk 2077" isRunningGame={true} onSave={onSave} closeModal={closeModal} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Save Game EQ/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(mockClearEqPreview).not.toHaveBeenCalled();
    unmount();
    expect(mockClearEqPreview).not.toHaveBeenCalled();

    vi.clearAllMocks();
    const { unmount: unmount2 } = render(
      <GameEqModal gameName="Cyberpunk 2077" isRunningGame={true} onSave={vi.fn()} />,
    );
    unmount2();
    expect(mockClearEqPreview).toHaveBeenCalledTimes(1);
  });

  it("uses flow-children='horizontal' and never 'row'", () => {
    const { container } = render(<GameEqModal gameName="Hades" onSave={vi.fn()} />);
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);
    expect(container.querySelectorAll('[flow-children="horizontal"]')).toHaveLength(5);
  });

  it("calls clear_eq_preview when running-game onSave resolves { ok: false } or rejects", async () => {
    const closeFail = vi.fn();
    const { unmount } = render(
      <GameEqModal
        gameName="Cyberpunk 2077"
        isRunningGame={true}
        onSave={vi.fn().mockResolvedValue({ ok: false, error: "disk full" })}
        closeModal={closeFail}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save Game EQ/i }));
    });
    await waitFor(() => {
      expect(mockClearEqPreview).toHaveBeenCalledTimes(1);
      expect(closeFail).toHaveBeenCalledTimes(1);
    });
    unmount();

    vi.clearAllMocks();
    const closeReject = vi.fn();
    render(
      <GameEqModal
        gameName="Cyberpunk 2077"
        isRunningGame={true}
        onSave={vi.fn().mockRejectedValue(new Error("RPC error"))}
        closeModal={closeReject}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save Game EQ/i }));
    });
    await waitFor(() => {
      expect(mockClearEqPreview).toHaveBeenCalledTimes(1);
      expect(closeReject).toHaveBeenCalledTimes(1);
    });
  });

  it("renders title with ellipsis truncation and guards EqBandFaders wrapper", () => {
    const longGame = "A".repeat(220);
    const { unmount } = render(<GameEqModal gameName={longGame} onSave={vi.fn()} />);
    const titleSpan = screen.getByText(`${longGame} — Custom Game EQ`) as HTMLElement;
    expect(titleSpan.style.textOverflow).toBe("ellipsis");
    expect(titleSpan.style.whiteSpace).toBe("nowrap");
    unmount();

    const onBandChange = vi.fn();
    const { container } = render(
      <EqBandFaders bands={[1, 0, 0, 0, 0, 0, 0, 0, 0, -2]} onBandChange={onBandChange} />,
    );
    fireEvent.click(container.querySelector('[aria-label="Increase 31 Hz"]') as HTMLElement);
    expect(onBandChange).toHaveBeenCalledWith(0, 1.5);
  });

  it("hides Deck Speakers preset when hasAcp5x is false and shows it when true (D-14)", () => {
    const { unmount } = render(<GameEqModal gameName="Hades" hasAcp5x={false} onSave={vi.fn()} />);
    expect(screen.queryByText("Deck Speakers")).toBeNull();
    unmount();

    render(<GameEqModal gameName="Hades" hasAcp5x={true} onSave={vi.fn()} />);
    expect(screen.getByText("Deck Speakers")).toBeTruthy();
  });

  it("threads hasAcp5x from SoundtracksTab into GameEqModal", () => {
    const game = { app_id: 1145360, name: "Hades", is_running: false };
    render(
      <SoundtracksTab
        initialGames={[game]}
        initialProfiles={{
          "1145360": {
            ...defaultProfile(game),
            eq_preset: "custom",
            eq_custom_bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
          },
        }}
        hasAcp5x={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Edit Game EQ/i }));
    expect(mockShowModal).toHaveBeenCalledTimes(1);
    const modalEl = mockShowModal.mock.calls[0][0] as { type: unknown; props: { hasAcp5x?: boolean } };
    expect(modalEl.type).toBe(GameEqModal);
    expect(modalEl.props.hasAcp5x).toBe(false);
  });
});
