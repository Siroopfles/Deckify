import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(async () => ({ ok: false })),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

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

import { DeckifyOverlay, resolveSafeCoverUrl } from "./DeckifyOverlay";
import { syncThemeFromState, resetThemeBusForTest } from "../../core/themeBus";

describe("DeckifyOverlay Component (RTL)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    resetThemeBusForTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("Non-blocking and Positioning (HUD-01)", () => {
    it("enforces pointer-events: none, position: fixed, and z-index 9999", () => {
      const { container } = render(
        <DeckifyOverlay
          track={{ name: "Test Song", artist: "Test Artist" }}
          visible={true}
          isPlaying={true}
        />,
      );
      const root = container.firstChild as HTMLElement;
      expect(root).not.toBeNull();
      expect(root.style.pointerEvents).toBe("none");
      expect(root.style.position).toBe("fixed");
      expect(root.style.zIndex).toBe("9999");
      expect(root.style.margin).toBe("");
    });

    it("positions correctly in all 4 corners", () => {
      const { container, rerender } = render(
        <DeckifyOverlay track={{ name: "Song" }} position="top-right" />,
      );
      let root = container.firstChild as HTMLElement;
      expect(root.style.top).toBe("16px");
      expect(root.style.right).toBe("16px");
      expect(root.style.bottom).toBe("");
      expect(root.style.left).toBe("");

      rerender(<DeckifyOverlay track={{ name: "Song" }} position="top-left" />);
      root = container.firstChild as HTMLElement;
      expect(root.style.top).toBe("16px");
      expect(root.style.left).toBe("16px");

      rerender(<DeckifyOverlay track={{ name: "Song" }} position="bottom-left" />);
      root = container.firstChild as HTMLElement;
      expect(root.style.bottom).toBe("16px");
      expect(root.style.left).toBe("16px");

      rerender(<DeckifyOverlay track={{ name: "Song" }} position="bottom-right" />);
      root = container.firstChild as HTMLElement;
      expect(root.style.bottom).toBe("16px");
      expect(root.style.right).toBe("16px");
    });

    it("returns null when track is missing or has no name", () => {
      const { container, rerender } = render(<DeckifyOverlay track={null} />);
      expect(container.firstChild).toBeNull();

      rerender(<DeckifyOverlay track={{ name: "" }} />);
      expect(container.firstChild).toBeNull();
    });
  });

  describe("Artwork & Track Metadata (HUD-02)", () => {
    it("renders DeckifyImage when artwork_url is available", () => {
      render(
        <DeckifyOverlay
          track={{ name: "Cover Song", artwork_url: "https://i.scdn.co/image/abc1234" }}
          isPlaying={true}
        />,
      );
      const img = screen.getByTestId("mock-deckify-image");
      expect(img.getAttribute("data-src")).toBe("https://i.scdn.co/image/abc1234");
      expect(img.getAttribute("data-width")).toBe("36");
      expect(img.getAttribute("data-height")).toBe("36");
    });

    it("renders fallback icon when no artwork is provided", () => {
      const { container } = render(
        <DeckifyOverlay
          track={{ name: "Acoustic Song", artist: "Folk" }}
          isPlaying={true}
        />,
      );
      expect(screen.queryByTestId("mock-deckify-image")).toBeNull();
      expect(container.textContent).toContain("Acoustic Song");
      expect(container.textContent).toContain("Folk");
    });

    it("truncates track titles longer than 45 characters with an ellipsis", () => {
      const longTitle =
        "This is an extraordinarily long track title that will definitely exceed forty five characters";
      const { container } = render(
        <DeckifyOverlay track={{ name: longTitle, artist: "Test Artist" }} isPlaying={true} />,
      );
      expect(container.textContent).toContain(`${longTitle.slice(0, 45)}...`);
      expect(container.textContent).not.toContain(longTitle);
    });

    it("renders play indicator when playing and pause indicator when paused", () => {
      const { container, rerender } = render(
        <DeckifyOverlay track={{ name: "Playing Song" }} isPlaying={true} />,
      );
      const playSvg = container.querySelector("svg[color='var(--deckify-accent, #1DB954)']");
      expect(playSvg).not.toBeNull();

      rerender(<DeckifyOverlay track={{ name: "Paused Song" }} isPlaying={false} />);
      const pauseSvg = container.querySelector("svg[color='#888']");
      expect(pauseSvg).not.toBeNull();
    });
  });

  describe("Auto-Hide 6-Second Timer (HUD-01, D-01)", () => {
    it("fades out opacity after 6000ms when autoHide is true and playing", () => {
      const { container } = render(
        <DeckifyOverlay
          track={{ name: "Autohide Song" }}
          isPlaying={true}
          autoHide={true}
          visible={true}
        />,
      );
      const root = container.firstChild as HTMLElement;
      expect(root.style.opacity).toBe("1");

      act(() => {
        vi.advanceTimersByTime(5999);
      });
      expect(root.style.opacity).toBe("1");

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(root.style.opacity).toBe("0");
    });

    it("remains visible permanently when autoHide is false", () => {
      const { container } = render(
        <DeckifyOverlay
          track={{ name: "Permanent Song" }}
          isPlaying={true}
          autoHide={false}
          visible={true}
        />,
      );
      const root = container.firstChild as HTMLElement;
      expect(root.style.opacity).toBe("1");

      act(() => {
        vi.advanceTimersByTime(12000);
      });
      expect(root.style.opacity).toBe("1");
    });

    it("resets the 6000ms timer when track changes while playing", () => {
      const { container, rerender } = render(
        <DeckifyOverlay
          track={{ name: "First Song", track_id: "1" }}
          isPlaying={true}
          autoHide={true}
          visible={true}
        />,
      );
      const root = container.firstChild as HTMLElement;

      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(root.style.opacity).toBe("1");

      rerender(
        <DeckifyOverlay
          track={{ name: "Second Song", track_id: "2" }}
          isPlaying={true}
          autoHide={true}
          visible={true}
        />,
      );

      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(root.style.opacity).toBe("1");

      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(root.style.opacity).toBe("0");
    });
  });

  describe("Pause Grace Period & Fade-Out (HUD-02, D-04)", () => {
    it("maintains visibility for 3500ms after pausing before fading out", () => {
      const { container, rerender } = render(
        <DeckifyOverlay
          track={{ name: "Grace Song" }}
          isPlaying={true}
          autoHide={true}
          autoHideDurationMs={10000}
          visible={true}
        />,
      );
      const root = container.firstChild as HTMLElement;
      expect(root.style.opacity).toBe("1");

      rerender(
        <DeckifyOverlay
          track={{ name: "Grace Song" }}
          isPlaying={false}
          autoHide={true}
          autoHideDurationMs={10000}
          visible={true}
        />,
      );
      expect(root.style.opacity).toBe("1");

      act(() => {
        vi.advanceTimersByTime(3499);
      });
      expect(root.style.opacity).toBe("1");

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(root.style.opacity).toBe("0");
    });

    it("cancels pause grace fade if playback resumes before 3500ms", () => {
      const { container, rerender } = render(
        <DeckifyOverlay
          track={{ name: "Resume Song" }}
          isPlaying={true}
          autoHide={true}
          autoHideDurationMs={10000}
          visible={true}
        />,
      );
      const root = container.firstChild as HTMLElement;

      rerender(
        <DeckifyOverlay
          track={{ name: "Resume Song" }}
          isPlaying={false}
          autoHide={true}
          autoHideDurationMs={10000}
          visible={true}
        />,
      );
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(root.style.opacity).toBe("1");

      rerender(
        <DeckifyOverlay
          track={{ name: "Resume Song" }}
          isPlaying={true}
          autoHide={true}
          autoHideDurationMs={10000}
          visible={true}
        />,
      );
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(root.style.opacity).toBe("1");
    });

    it("keeps overlay visible when autoHide={false} even after pausing for 4000ms", () => {
      const { container, rerender } = render(
        <DeckifyOverlay
          track={{ name: "Permanent Song" }}
          isPlaying={true}
          autoHide={false}
          visible={true}
        />,
      );
      const root = container.firstChild as HTMLElement;
      rerender(
        <DeckifyOverlay
          track={{ name: "Permanent Song" }}
          isPlaying={false}
          autoHide={false}
          visible={true}
        />,
      );
      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(root.style.opacity).toBe("1");
    });
  });

  describe("2px Progress Bar (HUD-02, D-03)", () => {
    it("renders 2px progress bar when showProgress is true and durationMs > 0", () => {
      render(
        <DeckifyOverlay
          track={{ name: "Progress Song" }}
          isPlaying={true}
          showProgress={true}
          positionMs={30000}
          durationMs={120000}
        />,
      );
      const bar = screen.getByTestId("overlay-progress-bar");
      expect(bar.style.height).toBe("2px");
      const fill = bar.firstChild as HTMLElement;
      expect(fill.style.width).toBe("25%");
    });

    it("omits progress bar when showProgress is false or durationMs is 0", () => {
      const { rerender } = render(
        <DeckifyOverlay
          track={{ name: "No Progress" }}
          isPlaying={true}
          showProgress={false}
          positionMs={30000}
          durationMs={120000}
        />,
      );
      expect(screen.queryByTestId("overlay-progress-bar")).toBeNull();

      rerender(
        <DeckifyOverlay
          track={{ name: "Zero Duration" }}
          isPlaying={true}
          showProgress={true}
          positionMs={0}
          durationMs={0}
        />,
      );
      expect(screen.queryByTestId("overlay-progress-bar")).toBeNull();
    });
  });

  describe("Live Synced Lyrics & Autohide 2.0 (Phase 10)", () => {
    const sampleLyrics = [
      { time_ms: 1000, text: "First lyric line" },
      { time_ms: 3000, text: "Second lyric line" },
      { time_ms: 6000, text: "Third lyric line" },
    ];

    it("advances synced lyrics via discrete setTimeout without setInterval", () => {
      const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
      render(
        <DeckifyOverlay
          track={{ track_id: "t1", name: "Lyric Track", artist: "Artist" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={sampleLyrics}
          positionMs={0}
        />,
      );
      expect(setIntervalSpy).not.toHaveBeenCalled();

      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("♪ •••");

      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("First lyric line");

      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("Second lyric line");
    });

    it("recalculates active line and reschedules when lyricsOffsetMs changes", () => {
      const { rerender } = render(
        <DeckifyOverlay
          track={{ track_id: "t2", name: "Offset Track" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={sampleLyrics}
          positionMs={2500}
          lyricsOffsetMs={0}
        />,
      );
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("First lyric line");

      rerender(
        <DeckifyOverlay
          track={{ track_id: "t2", name: "Offset Track" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={sampleLyrics}
          positionMs={2500}
          lyricsOffsetMs={600}
        />,
      );
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("Second lyric line");

      rerender(
        <DeckifyOverlay
          track={{ track_id: "t2", name: "Offset Track" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={sampleLyrics}
          positionMs={2500}
          lyricsOffsetMs={-1600}
        />,
      );
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("♪ •••");

      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("First lyric line");
    });

    it("freezes activeLineIndex and dims to opacity 0.5 on pause (D-06)", () => {
      const { rerender } = render(
        <DeckifyOverlay
          track={{ track_id: "t3", name: "Pause Track" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={sampleLyrics}
          positionMs={1200}
        />,
      );
      expect(screen.getByTestId("overlay-lyric-row").style.opacity).toBe("1");

      rerender(
        <DeckifyOverlay
          track={{ track_id: "t3", name: "Pause Track" }}
          isPlaying={false}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={sampleLyrics}
          positionMs={1200}
        />,
      );
      const row = screen.getByTestId("overlay-lyric-row");
      expect(row.style.opacity).toBe("0.5");
      expect(row.textContent).toBe("First lyric line");

      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("First lyric line");
    });

    it("shows 'No synced lyrics' when loaded and empty, and '♪ •••' while loading", () => {
      const { rerender } = render(
        <DeckifyOverlay
          track={{ track_id: "t4", name: "Empty Lyrics" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={false}
          syncedLyrics={[]}
          positionMs={500}
        />,
      );
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("♪ •••");

      rerender(
        <DeckifyOverlay
          track={{ track_id: "t4", name: "Empty Lyrics" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={[]}
          positionMs={500}
        />,
      );
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("No synced lyrics");
    });

    it("respects autoHide=false and configurable autoHideDurationMs=10000", () => {
      const { container, unmount } = render(
        <DeckifyOverlay
          track={{ track_id: "t5", name: "Always On" }}
          isPlaying={true}
          visible={true}
          autoHide={false}
          autoHideDurationMs={3000}
        />,
      );
      act(() => {
        vi.advanceTimersByTime(20000);
      });
      expect((container.firstChild as HTMLElement).style.opacity).toBe("1");
      unmount();

      const res2 = render(
        <DeckifyOverlay
          track={{ track_id: "t6", name: "Ten Seconds" }}
          isPlaying={true}
          visible={true}
          autoHide={true}
          autoHideDurationMs={10000}
        />,
      );
      const root2 = res2.container.firstChild as HTMLElement;
      act(() => {
        vi.advanceTimersByTime(9999);
      });
      expect(root2.style.opacity).toBe("1");
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(root2.style.opacity).toBe("0");
    });

    it("subtracts clamped trackLyricsOffsetMs and composes with lyricsOffsetMs", () => {
      const { rerender } = render(
        <DeckifyOverlay
          track={{ track_id: "t8", name: "Track Offset Song" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={sampleLyrics}
          positionMs={3100}
          lyricsOffsetMs={0}
          trackLyricsOffsetMs={500}
        />,
      );
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("First lyric line");

      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("Second lyric line");

      rerender(
        <DeckifyOverlay
          track={{ track_id: "t8", name: "Track Offset Song" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={sampleLyrics}
          positionMs={3200}
          lyricsOffsetMs={200}
          trackLyricsOffsetMs={500}
        />,
      );
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("First lyric line");
    });

    it("renders dual and romanized_only sub-lines when romanizeOverlayEnabled is true", () => {
      const romanizedSample = [
        { time_ms: 1000, text: "ありがとう", romanized: "arigatou" },
        { time_ms: 3000, text: "Hello", romanized: undefined },
      ];
      const { rerender } = render(
        <DeckifyOverlay
          track={{ track_id: "t9", name: "CJK Song" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={romanizedSample}
          positionMs={1200}
          romanizeOverlayEnabled={true}
          romanizeDisplayStyle="dual"
        />,
      );
      expect(screen.getByTestId("overlay-lyric-romanized").textContent).toBe("arigatou");
      expect(screen.getByTestId("overlay-lyric-row").textContent).toContain("ありがとう");

      rerender(
        <DeckifyOverlay
          track={{ track_id: "t9", name: "CJK Song" }}
          isPlaying={true}
          visible={true}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={romanizedSample}
          positionMs={1200}
          romanizeOverlayEnabled={true}
          romanizeDisplayStyle="romanized_only"
        />,
      );
      expect(screen.queryByTestId("overlay-lyric-romanized")).toBeNull();
      expect(screen.getByTestId("overlay-lyric-row").textContent).toBe("arigatou");
    });
  });

  describe("Theme Animation Suspension (THEME-01)", () => {
    it("disables transitions when animationsSuspended is true", async () => {
      await act(async () => {
        await syncThemeFromState({ accentTheme: "spotify_green", animationsSuspended: true });
      });

      const { container } = render(
        <DeckifyOverlay
          track={{ track_id: "t-anim", name: "Eco Track", artist: "Eco Artist" }}
          isPlaying={true}
          visible={true}
          showProgress={true}
          positionMs={5000}
          durationMs={20000}
          lyricsEnabled={true}
          lyricsLoaded={true}
          syncedLyrics={[{ time_ms: 1000, text: "Suspended line" }]}
        />,
      );
      const root = container.firstChild as HTMLElement;
      expect(root.style.transition).toBe("none");
      expect(container.querySelectorAll("style")).toHaveLength(0);
      expect(screen.getByTestId("overlay-lyric-row").style.transition).toBe("none");
      expect((screen.getByTestId("overlay-progress-bar").firstChild as HTMLElement).style.transition).toBe("none");
    });
  });

  describe("DJ Interlude Progress Bar (DISC-04)", () => {
    it("renders overlay-progress-bar for dj_interlude even when durationMs <= 0", () => {
      const { rerender } = render(
        <DeckifyOverlay
          track={{ track_id: "reg1", name: "Unknown Duration", media_type: "track" }}
          isPlaying={true}
          visible={true}
          showProgress={true}
          positionMs={5000}
          durationMs={0}
        />,
      );
      expect(screen.queryByTestId("overlay-progress-bar")).toBeNull();

      rerender(
        <DeckifyOverlay
          track={{ track_id: "dj1", name: "DJ X Commentary", media_type: "dj_interlude" }}
          isPlaying={true}
          visible={true}
          showProgress={true}
          positionMs={12500}
          durationMs={0}
        />,
      );
      expect((screen.getByTestId("overlay-progress-bar").firstChild as HTMLElement).style.width).toBe("50%");

      rerender(
        <DeckifyOverlay
          track={{ track_id: "dj1", name: "DJ X Commentary", media_type: "dj_interlude" }}
          isPlaying={true}
          visible={true}
          showProgress={true}
          positionMs={0}
          durationMs={0}
        />,
      );
      expect((screen.getByTestId("overlay-progress-bar").firstChild as HTMLElement).style.width).toBe("8%");
    });
  });

  describe("TV Corner Mini-HUD & Opt-In Canvas Fallback (ECO-01, ECO-02)", () => {
    it("renders data-display-mode='tv-corner' with 10-foot sizing and preserves pointerEvents: 'none'", () => {
      const { container } = render(
        <DeckifyOverlay
          track={{
            name: "Living Room Track",
            artist: "TV Artist",
            artwork_url: "https://i.scdn.co/image/tvart",
          }}
          isPlaying={true}
          visible={true}
          displayMode="tv-corner"
        />,
      );
      const root = container.firstChild as HTMLElement;
      expect(root.getAttribute("data-display-mode")).toBe("tv-corner");
      expect(root.style.pointerEvents).toBe("none");
      expect(root.style.maxWidth).toBe("420px");
      expect(root.style.top).toBe("24px");
      expect(root.style.right).toBe("24px");

      const img = screen.getByTestId("mock-deckify-image");
      expect(img.getAttribute("data-width")).toBe("56");
      expect(img.getAttribute("data-height")).toBe("56");
    });

    it("renders muted looping <video> for https:// canvasUrl when ecoActive is false and falls back on error", () => {
      const { container, rerender } = render(
        <DeckifyOverlay
          track={{ name: "Canvas Track", artwork_url: "https://i.scdn.co/image/fallback" }}
          isPlaying={true}
          visible={true}
          canvasUrl="https://canvaz.scdn.co/upload/bad.mp4"
          ecoActive={false}
        />,
      );
      const video = container.querySelector("video") as HTMLVideoElement;
      expect(video).not.toBeNull();
      expect(video.src).toBe("https://canvaz.scdn.co/upload/bad.mp4");
      expect(video.muted).toBe(true);
      expect(video.loop).toBe(true);

      fireEvent.error(video);
      expect(container.querySelector("video")).toBeNull();
      expect(screen.getByTestId("mock-deckify-image").getAttribute("data-src")).toBe(
        "https://i.scdn.co/image/fallback",
      );

      rerender(
        <DeckifyOverlay
          track={{ name: "Canvas Track", artwork_url: "https://i.scdn.co/image/fallback" }}
          isPlaying={true}
          visible={true}
          canvasUrl="https://canvaz.scdn.co/upload/good.mp4"
          ecoActive={false}
        />,
      );
      expect((container.querySelector("video") as HTMLVideoElement).src).toBe(
        "https://canvaz.scdn.co/upload/good.mp4",
      );
    });

    it("suppresses Canvas <video> when canvasUrl is non-https:// or ecoActive is true", () => {
      const { container, rerender } = render(
        <DeckifyOverlay
          track={{ name: "Http Track", artwork_url: "https://i.scdn.co/image/static" }}
          isPlaying={true}
          visible={true}
          canvasUrl="http://insecure.example/canvas.mp4"
          ecoActive={false}
        />,
      );
      expect(container.querySelector("video")).toBeNull();

      rerender(
        <DeckifyOverlay
          track={{ name: "Eco Track", artwork_url: "https://i.scdn.co/image/static" }}
          isPlaying={true}
          visible={true}
          canvasUrl="https://canvaz.scdn.co/upload/artist/video.mp4"
          ecoActive={true}
        />,
      );
      expect(container.querySelector("video")).toBeNull();
    });
  });

  describe("47-05 APP-25 overlay cover/canvas validation", () => {
    it("rejects prefix-bypass loopback and SVG/HTML data URIs, keeps proxied CDN artwork", () => {
      expect(resolveSafeCoverUrl("http://127.0.0.1.evil.com/img.png")).toBeNull();
      expect(resolveSafeCoverUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
      expect(resolveSafeCoverUrl("data:text/html;base64,PHNjcmlwdD4=")).toBeNull();
      expect(resolveSafeCoverUrl("https://evil.example/img.png")).toBeNull();
      expect(resolveSafeCoverUrl("data:image/jpeg;base64,ABC123")).toBe(
        "data:image/jpeg;base64,ABC123",
      );
      expect(resolveSafeCoverUrl("http://127.0.0.1:39281/art.jpg")).toBe(
        "http://127.0.0.1:39281/art.jpg",
      );
      expect(resolveSafeCoverUrl("https://i.scdn.co/image/abc")).toBe(
        "https://i.scdn.co/image/abc",
      );
    });

    it("renders no cover image or canvas video for unsafe URLs", () => {
      const { container } = render(
        <DeckifyOverlay
          track={{ name: "Evil Song", artwork_url: "http://127.0.0.1.evil.com/img.png" }}
          isPlaying={true}
          canvasUrl="https://evil.example/canvas.mp4"
        />,
      );
      expect(screen.queryByTestId("mock-deckify-image")).toBeNull();
      expect(container.querySelector("video")).toBeNull();
    });
  });

  describe("Lyric timer cleanup", () => {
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
});
