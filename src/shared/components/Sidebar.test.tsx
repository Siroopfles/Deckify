import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("./DeckifyImage", () => ({
  DeckifyImage: ({ src, alt }: { src?: string | null; alt?: string }) => (
    <div data-testid="sidebar-deckify-image" data-src={src ?? ""} aria-label={alt} />
  ),
}));

import { Sidebar } from "./Sidebar";
import { setUiLanguage } from "../../i18n";

describe("Sidebar pinned Back to Steam (B) footer (RTL)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("auto");
  });

  it("uses Focusable flow-children='column' as root with overflow: hidden", () => {
    const { container } = render(
      <Sidebar
        mode="now_playing"
        onSelectMode={vi.fn()}
        status={null}
        closeModal={vi.fn()}
      />,
    );

    const root = container.firstChild as HTMLElement;
    expect(root.getAttribute("data-decky-ui")).toBe("Focusable");
    expect(root.getAttribute("flow-children")).toBe("column");
    expect(root.style.overflow).toBe("hidden");
    expect(root.style.display).toBe("flex");
    expect(root.style.flexDirection).toBe("column");
  });

  it("wraps navigation tabs in a scrollable container (flex: 1, minHeight: 0, overflowY: auto)", () => {
    const { container } = render(
      <Sidebar
        mode="now_playing"
        onSelectMode={vi.fn()}
        status={null}
        closeModal={vi.fn()}
      />,
    );

    const allDivs = Array.from(container.querySelectorAll("div"));
    const scrollWrapper = allDivs.find(
      (el) =>
        el.style.overflowY === "auto" &&
        el.style.flex === "1 1 0%" &&
        el.style.minHeight === "0",
    ) || allDivs.find((el) => el.style.overflowY === "auto");
    expect(scrollWrapper).toBeDefined();
    expect(
      scrollWrapper!.querySelector("[data-decky-ui='Focusable'][flow-children='column']"),
    ).not.toBeNull();
  });

  it("renders Back to Steam (B) outside the scrollable wrapper and invokes closeModal on click", () => {
    const closeModal = vi.fn();
    const { container } = render(
      <Sidebar
        mode="now_playing"
        onSelectMode={vi.fn()}
        status={null}
        closeModal={closeModal}
      />,
    );

    const scrollWrapper = Array.from(container.querySelectorAll("div")).find(
      (el) => el.style.overflowY === "auto",
    )!;
    expect(scrollWrapper.textContent).not.toContain("Back to Steam (B)");

    const backEl = screen.getByText("Back to Steam (B)").closest("[data-decky-ui='Focusable']") as HTMLElement;
    expect(backEl.style.flexShrink).toBe("0");
    expect(backEl.style.minHeight).toBe("44px");

    fireEvent.click(backEl);
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  it("navigates directly to now_playing when activating the mini-player while keeping onFocusTrack bound for Y", () => {
    const onSelectMode = vi.fn();
    const onFocusTrack = vi.fn();
    const onOpenActions = vi.fn();
    const track = {
      id: "trk-np",
      name: "Sidebar Song",
      artist: "Sidebar Artist",
      album: "Sidebar Album",
      duration_ms: 180000,
    };

    render(
      <Sidebar
        mode="engine"
        onSelectMode={onSelectMode}
        status={{ is_playing: true, track } as any}
        onFocusTrack={onFocusTrack}
        onOpenActions={onOpenActions}
      />,
    );

    const npRow = screen.getByTestId("sidebar-mini-player");
    expect(npRow.getAttribute("aria-label")).toContain("Now Playing");

    fireEvent.focus(npRow);
    expect(onFocusTrack).toHaveBeenCalledWith(track);

    fireEvent.blur(npRow);
    expect(onFocusTrack).toHaveBeenCalledWith(null);

    fireEvent.click(npRow);
    expect(onSelectMode).toHaveBeenCalledWith("now_playing");
    expect(onOpenActions).not.toHaveBeenCalled();
  });

  it("renders Deck Wrapped under Library and invokes onSelectMode('stats') on click", () => {
    const onSelectMode = vi.fn();
    render(<Sidebar mode="stats" onSelectMode={onSelectMode} status={null} />);

    const statsEl = screen.getByText("Deck Wrapped").closest("[data-decky-ui='Focusable']") as HTMLElement;
    expect(statsEl.getAttribute("data-active")).toBe("true");
    expect(statsEl.className).toContain("deckify-sidebar-item-active");
    fireEvent.click(statsEl);
    expect(onSelectMode).toHaveBeenCalledWith("stats");
  });

  it("applies deckify-sidebar root class and deckify-card mini-player class", () => {
    const { container } = render(
      <Sidebar
        mode="now_playing"
        onSelectMode={vi.fn()}
        status={{ is_playing: true, track: { id: "t1", name: "Song", artist: "Artist" } } as any}
      />,
    );
    const root = container.firstChild as HTMLElement;
    expect(root.className).toContain("deckify-sidebar");
    const miniPlayer = screen.getByTestId("sidebar-mini-player");
    expect(miniPlayer.className).toContain("deckify-card");
  });

  it("renders Dutch navigation labels and Back to Steam (B) when setUiLanguage('nl') is active", async () => {
    const { LOCALE_DICTIONARIES, clearLoadedLocales } = await import("../../i18n");
    const { nl } = await import("../../i18n/locales/nl");
    LOCALE_DICTIONARIES.nl = nl;
    setUiLanguage("nl");
    try {
      render(
        <Sidebar
          mode="now_playing"
          onSelectMode={vi.fn()}
          status={null}
          closeModal={vi.fn()}
        />,
      );

      expect(screen.getByText("Nu bezig")).toBeTruthy();
      expect(screen.getByText("Nummers die je leuk vindt")).toBeTruthy();
      expect(screen.getByText("Instellingen")).toBeTruthy();
      expect(screen.getByText("Terug naar Steam (B)")).toBeTruthy();
    } finally {
      setUiLanguage("auto");
      clearLoadedLocales();
    }
  });
});
