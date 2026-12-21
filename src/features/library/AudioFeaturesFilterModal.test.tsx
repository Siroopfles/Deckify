import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import { AudioFeaturesFilterModal } from "./AudioFeaturesFilterModal";
import { DEFAULT_AUDIO_FILTER } from "../../shared/components/TrackFilterSortBar";
import { setUiLanguage } from "../../i18n";

describe("AudioFeaturesFilterModal", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders BPM steppers, Energy sliders, coverage count, and applies/resets filters", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();

    render(
      <AudioFeaturesFilterModal
        value={{ bpmMin: 100, bpmMax: 140, energyMin: 20, energyMax: 80 }}
        cachedCount={5}
        totalCount={10}
        onApply={onApply}
        onClose={onClose}
      />,
    );

    expect(screen.getByTestId("audio-features-filter-modal")).not.toBeNull();
    expect(screen.getByTestId("audio-filter-bpm-min-val").textContent).toBe("100");
    expect(screen.getByTestId("audio-filter-bpm-max-val").textContent).toBe("140");
    expect(screen.getByTestId("audio-filter-coverage").textContent).toContain("5");

    fireEvent.click(screen.getByTestId("audio-filter-bpm-min-inc"));
    expect(screen.getByTestId("audio-filter-bpm-min-val").textContent).toBe("105");

    fireEvent.click(screen.getByTestId("audio-filter-bpm-max-dec"));
    expect(screen.getByTestId("audio-filter-bpm-max-val").textContent).toBe("135");

    fireEvent.click(screen.getByTestId("audio-filter-apply-btn"));
    expect(onApply).toHaveBeenCalledWith({
      bpmMin: 105,
      bpmMax: 135,
      energyMin: 20,
      energyMax: 80,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("resets draft values to defaults and cancels without applying", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();

    render(
      <AudioFeaturesFilterModal
        value={{ bpmMin: 110, bpmMax: 130, energyMin: 30, energyMax: 70 }}
        cachedCount={2}
        totalCount={4}
        onApply={onApply}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByTestId("audio-filter-reset-btn"));
    expect(screen.getByTestId("audio-filter-bpm-min-val").textContent).toBe(String(DEFAULT_AUDIO_FILTER.bpmMin));
    expect(screen.getByTestId("audio-filter-bpm-max-val").textContent).toBe(String(DEFAULT_AUDIO_FILTER.bpmMax));

    fireEvent.click(screen.getByTestId("audio-filter-cancel-btn"));
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
