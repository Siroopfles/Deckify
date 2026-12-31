// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(async () => ({ ok: false })),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import { DeckifyOverlay } from "./DeckifyOverlay";
import { ensureDeckifyStyles } from "../../core/styles";

describe("DeckifyOverlay SteamOS design-system & pointer-events guarantees", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    ensureDeckifyStyles(document);
  });

  it("injects #deckify-semantic-tokens stylesheet and enforces computed pointer-events: none with no blur", () => {
    expect(document.getElementById("deckify-semantic-tokens")).not.toBeNull();

    const { container, unmount } = render(
      <DeckifyOverlay
        track={{ name: "Test Track", artist: "Test Artist" }}
        isPlaying={true}
        visible={true}
        position="top-right"
      />,
    );

    const overlayEl = container.querySelector('[data-deckify-overlay="true"]') as HTMLElement | null;
    expect(overlayEl).not.toBeNull();
    expect(overlayEl!.classList.contains("deckify-overlay")).toBe(true);
    expect(overlayEl!.classList.contains("deckify-overlay-card")).toBe(true);

    const computed = window.getComputedStyle(overlayEl!);
    expect(computed.pointerEvents).toBe("none");
    expect(overlayEl!.style.backdropFilter).toBe("");
    expect(computed.backdropFilter || "").not.toContain("blur");

    unmount();
  });

  it("keeps computed pointer-events: none and no backdrop-filter in tv-corner displayMode", () => {
    const { container, unmount } = render(
      <DeckifyOverlay
        track={{ name: "TV Track", artist: "TV Artist" }}
        isPlaying={true}
        visible={true}
        displayMode="tv-corner"
      />,
    );

    const overlayEl = container.querySelector('[data-deckify-overlay="true"]') as HTMLElement | null;
    expect(overlayEl).not.toBeNull();
    const computed = window.getComputedStyle(overlayEl!);
    expect(computed.pointerEvents).toBe("none");
    expect(overlayEl!.style.backdropFilter).toBe("");
    expect(computed.backdropFilter || "").not.toContain("blur");

    unmount();
  });
});
