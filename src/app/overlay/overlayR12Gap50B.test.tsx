import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FeatureStatus, SyncedLine } from "../../contracts/types";

const overlayControl = vi.hoisted(() => ({
  useMock: false,
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  toaster: { toast: vi.fn() },
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: ({
    src,
    width,
    height,
  }: {
    src?: string | null;
    width?: number;
    height?: number;
  }) => (
    <div
      data-testid="mock-deckify-image"
      data-src={src ?? ""}
      data-width={String(width ?? "")}
      data-height={String(height ?? "")}
    />
  ),
}));

import { resetThemeBusForTest, syncThemeFromState } from "../../core/themeBus";
import {
  DeckifyOverlay,
  computeEffectiveLyricPosMs,
  normalizeOverlayCorner,
} from "./DeckifyOverlay";

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
}

describe("DeckifyOverlay R12 gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    overlayControl.useMock = false;
    setDocumentHidden(false);
    resetThemeBusForTest();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    setDocumentHidden(false);
    resetThemeBusForTest();
  });

  it("normalizes overlay corners and falls back to top-right for invalid values", () => {
    expect(normalizeOverlayCorner(" BOTTOM_LEFT ")).toBe("bottom-left");
    expect(normalizeOverlayCorner("TOP_LEFT")).toBe("top-left");
    expect(normalizeOverlayCorner("bottom-right")).toBe("bottom-right");
    expect(normalizeOverlayCorner("center")).toBe("top-right");
  });

  it("clamps and defaults non-finite values in computeEffectiveLyricPosMs", () => {
    const anchor = { posMs: 1000, atMs: Date.now() };
    expect(computeEffectiveLyricPosMs(anchor, Number.NaN, Number.POSITIVE_INFINITY, Number.NaN)).toBe(1000);
    // global clamped to +2000, track clamped to -10000, sink clamped to -500 => 1000 + 2000 + 10000 + 500 = 13500
    expect(computeEffectiveLyricPosMs(anchor, 99999, -99999, -9999)).toBe(13500);
    // global clamped to -2000, track clamped to +10000, sink clamped to +500 => 1000 - 2000 - 10000 - 500 = -11500
    expect(computeEffectiveLyricPosMs(anchor, -99999, 99999, 9999)).toBe(-11500);
  });

  it("manages autoHide, pause grace period, alwaysVisible, and unmount callback", () => {
    const onVis = vi.fn();
    const { container, rerender, unmount } = render(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={true}
        visible={true}
        autoHide={true}
        autoHideDurationMs={1000} // clamped to 3000ms
        onVisibilityChange={onVis}
      />,
    );
    const root = container.firstChild as HTMLElement;
    expect(root.style.opacity).toBe("1");
    expect(onVis).toHaveBeenCalledWith(true);

    // After 3000ms autoHide hides it
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(root.style.opacity).toBe("0");

    // Re-show by rerendering with alwaysVisible while paused
    rerender(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={false}
        visible={true}
        autoHide={true}
        alwaysVisible={true}
        onVisibilityChange={onVis}
      />,
    );
    expect(root.style.opacity).toBe("1");
    act(() => {
      vi.advanceTimersByTime(20000);
    });
    expect(root.style.opacity).toBe("1");

    // Turn off alwaysVisible while playing, then pause -> 3500ms grace period hides it
    rerender(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={true}
        visible={true}
        autoHide={true}
        autoHideDurationMs={50000} // clamped to 15000ms
        alwaysVisible={false}
        onVisibilityChange={onVis}
      />,
    );
    rerender(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={false}
        visible={true}
        autoHide={true}
        alwaysVisible={false}
        onVisibilityChange={onVis}
      />,
    );
    expect(root.style.opacity).toBe("1");
    act(() => {
      vi.advanceTimersByTime(3500);
    });
    expect(root.style.opacity).toBe("0");

    // Visible false hides immediately
    rerender(
      <DeckifyOverlay
        track={{ name: "Auto Hide Track" }}
        isPlaying={true}
        visible={false}
        onVisibilityChange={onVis}
      />,
    );
    expect(root.style.opacity).toBe("0");

    unmount();
    expect(onVis).toHaveBeenLastCalledWith(false);
  });

  it("renders tv-corner layout, truncated title, image_url fallback, and dj_interlude progress bar", () => {
    const longName = "A Very Long Track Title That Definitely Exceeds Forty Five Characters";
    const { container } = render(
      <DeckifyOverlay
        track={{
          name: longName,
          image_url: "https://i.scdn.co/image/fallback123",
          media_type: "dj_interlude",
        }}
        displayMode="tv-corner"
        position="bottom-left"
        isPlaying={true}
        showProgress={true}
        positionMs={500}
        durationMs={0}
      />,
    );
    const root = container.firstChild as HTMLElement;
    expect(root.getAttribute("data-display-mode")).toBe("tv-corner");
    expect(root.style.bottom).toBe("24px");
    expect(root.style.left).toBe("24px");
    expect(root.textContent).toContain(`${longName.slice(0, 45)}...`);

    const img = screen.getByTestId("mock-deckify-image");
    expect(img.getAttribute("data-src")).toBe("https://i.scdn.co/image/fallback123");
    expect(img.getAttribute("data-width")).toBe("56");

    const bar = screen.getByTestId("overlay-progress-bar");
    expect((bar.firstChild as HTMLElement).style.width).toBe("8%");
  });

  it("handles dual and romanized_only lyrics while paused, track switch reset, and no synced lyrics", () => {
    const lines: SyncedLine[] = [
      { time_ms: 1000, text: "こんにちは", romanized: "Konnichiwa" },
      { time_ms: 5000, text: "さようなら", romanized: "Sayounara" },
    ];
    const activeFeature: FeatureStatus[] = [
      { id: "romanize", label: "Romanize", state: "active", reason: null } as unknown as FeatureStatus,
    ];

    const { rerender } = render(
      <DeckifyOverlay
        track={{ id: "l1", name: "Song 1" }}
        isPlaying={false}
        positionMs={2000}
        lyricsEnabled={true}
        syncedLyrics={lines}
        lyricsLoaded={true}
        romanizeOverlayEnabled={true}
        romanizeDisplayStyle="dual"
        featureStatuses={activeFeature}
        displayMode="tv-corner"
      />,
    );
    expect(screen.getByTestId("overlay-lyric-row").textContent).toContain("こんにちは");
    expect(screen.getByTestId("overlay-lyric-romanized").textContent).toBe("Konnichiwa");

    // Switch to romanized_only
    rerender(
      <DeckifyOverlay
        track={{ id: "l1", name: "Song 1" }}
        isPlaying={false}
        positionMs={2000}
        lyricsEnabled={true}
        syncedLyrics={lines}
        lyricsLoaded={true}
        romanizeOverlayEnabled={true}
        romanizeDisplayStyle="romanized_only"
        featureStatuses={activeFeature}
        displayMode="compact"
      />,
    );
    expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("Konnichiwa");
    expect(screen.queryByTestId("overlay-lyric-romanized")).toBeNull();

    // Switch track with empty lyrics -> "No synced lyrics"
    rerender(
      <DeckifyOverlay
        track={{ id: "l2", name: "Song 2" }}
        isPlaying={true}
        lyricsEnabled={true}
        syncedLyrics={[]}
        lyricsLoaded={true}
      />,
    );
    expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("No synced lyrics");

    // lyricsLoaded false -> placeholder
    rerender(
      <DeckifyOverlay
        track={{ id: "l2", name: "Song 2" }}
        isPlaying={true}
        lyricsEnabled={true}
        syncedLyrics={[]}
        lyricsLoaded={false}
      />,
    );
    expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("♪ •••");
  });

  it("handles OverlayCanvasVideo play/pause/error recovery and eco/hidden/suspended blur guards", () => {
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockRejectedValue(new Error("autoplay blocked"));
    const pauseSpy = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => {});

    const { container, rerender, unmount } = render(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
        lyricsEnabled={true}
        showProgress={true}
        positionMs={5000}
        durationMs={10000}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video.mp4"
      />,
    );
    const root = container.firstChild as HTMLElement;
    expect(root.style.backdropFilter).toBe("blur(12px)");
    expect(screen.getByTestId("overlay-canvas-video")).toBeTruthy();
    expect(playSpy).toHaveBeenCalled();

    // Pausing calls pause()
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={false}
        lyricsEnabled={true}
        showProgress={true}
        positionMs={5000}
        durationMs={10000}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video.mp4"
      />,
    );
    expect(pauseSpy).toHaveBeenCalled();

    // Error falls back to DeckifyImage
    fireEvent.error(screen.getByTestId("overlay-canvas-video"));
    expect(screen.queryByTestId("overlay-canvas-video")).toBeNull();
    expect(screen.getByTestId("mock-deckify-image")).toBeTruthy();

    // Changing canvasUrl resets error state
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
        lyricsEnabled={true}
        showProgress={true}
        positionMs={5000}
        durationMs={10000}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video2.mp4"
      />,
    );
    expect(screen.getByTestId("overlay-canvas-video")).toBeTruthy();

    // Eco active hides canvas and removes blur
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
        ecoActive={true}
        canvasUrl="https://canvaz.scdn.co/upload/artist/video2.mp4"
      />,
    );
    expect(screen.queryByTestId("overlay-canvas-video")).toBeNull();
    expect(root.style.backdropFilter).toBe("");

    // animationsSuspended removes <style> keyframes and disables transitions
    syncThemeFromState({ animationsSuspended: true });
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
        lyricsEnabled={true}
        showProgress={true}
        positionMs={5000}
        durationMs={10000}
      />,
    );
    expect(container.querySelector("style")).toBeNull();
    expect(root.style.transition).toBe("none");

    // document.hidden disables blur
    syncThemeFromState({ animationsSuspended: false });
    setDocumentHidden(true);
    rerender(
      <DeckifyOverlay
        track={{ name: "Canvas Song", artwork_url: "https://i.scdn.co/image/art1" }}
        isPlaying={true}
      />,
    );
    expect(root.style.backdropFilter).toBe("");

    unmount();
  });

  it("clears a pending lyric timer when rerendered with a new position or paused", () => {
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    const lyrics = [
      { time_ms: 0, text: "First" },
      { time_ms: 5000, text: "Second" },
    ];
    const { rerender, unmount } = render(
      <DeckifyOverlay
        track={{ track_id: "t1", name: "Timer Song", artist: "Artist" }}
        isPlaying={true}
        visible={true}
        lyricsEnabled={true}
        lyricsLoaded={true}
        positionMs={1000}
        syncedLyrics={lyrics}
      />,
    );
    clearSpy.mockClear();

    rerender(
      <DeckifyOverlay
        track={{ track_id: "t1", name: "Timer Song", artist: "Artist" }}
        isPlaying={false}
        visible={true}
        lyricsEnabled={true}
        lyricsLoaded={true}
        positionMs={2000}
        syncedLyrics={lyrics}
      />,
    );
    expect(clearSpy).toHaveBeenCalled();
    unmount();
  });
});
