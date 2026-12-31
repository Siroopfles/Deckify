import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(async () => ({ ok: false })),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({ src }: { src?: string | null }) => (
    <div data-testid="mock-deckify-image" data-src={src ?? ""} />
  ),
}));

import { DeckifyOverlay } from "./DeckifyOverlay";
import { computeLyricDisplay } from "./overlayLyricDisplay";
import { resetThemeBusForTest } from "../../core/themeBus";

describe("DeckifyOverlay optional translation line (Phase 55, D-02)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    resetThemeBusForTest();
    vi.useRealTimers();
  });

  it("hides overlay-lyric-translation by default and renders it when translationOverlayEnabled is true", () => {
    const translatedSample = [
      { time_ms: 1000, text: "ありがとう", romanized: "arigatou", translation: "Thank you" },
    ];
    const { rerender } = render(
      <DeckifyOverlay
        track={{ track_id: "t-tr", name: "Translated Song" }}
        isPlaying={true}
        visible={true}
        lyricsEnabled={true}
        lyricsLoaded={true}
        syncedLyrics={translatedSample}
        positionMs={1200}
      />,
    );
    expect(screen.queryByTestId("overlay-lyric-translation")).toBeNull();

    rerender(
      <DeckifyOverlay
        track={{ track_id: "t-tr", name: "Translated Song" }}
        isPlaying={true}
        visible={true}
        lyricsEnabled={true}
        lyricsLoaded={true}
        syncedLyrics={translatedSample}
        positionMs={1200}
        translationOverlayEnabled={true}
      />,
    );
    expect(screen.getByTestId("overlay-lyric-translation").textContent).toBe("Thank you");

    rerender(
      <DeckifyOverlay
        track={{ track_id: "t-tr", name: "Translated Song" }}
        isPlaying={true}
        visible={true}
        lyricsEnabled={true}
        lyricsLoaded={true}
        syncedLyrics={translatedSample}
        positionMs={1200}
        romanizeOverlayEnabled={true}
        romanizeDisplayStyle="dual"
        translationOverlayEnabled={true}
      />,
    );
    expect(screen.getByTestId("overlay-lyric-romanized").textContent).toBe("arigatou");
    expect(screen.getByTestId("overlay-lyric-translation").textContent).toBe("Thank you");
  });

  it("computeLyricDisplay returns translation flags consistently for empty and placeholder states", () => {
    expect(
      computeLyricDisplay({
        syncedLyrics: [],
        lyricsLoaded: true,
        activeLineIndex: -1,
        effectiveRomanizeOverlayEnabled: false,
        romanizeDisplayStyle: "dual",
        effectiveTranslationOverlayEnabled: true,
      }).showTranslation,
    ).toBe(false);

    expect(
      computeLyricDisplay({
        syncedLyrics: [{ time_ms: 5000, text: "Line", translation: "Ligne" }],
        lyricsLoaded: true,
        activeLineIndex: -1,
        effectiveRomanizeOverlayEnabled: false,
        romanizeDisplayStyle: "dual",
        effectiveTranslationOverlayEnabled: true,
      }).showTranslation,
    ).toBe(false);
  });
});
