import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    setSetting: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

import { LyricsTab, LyricsTabProps } from "./LyricsTab";
import { setUiLanguage } from "../../i18n";

function makeBaseProps(overrides: Partial<LyricsTabProps> = {}): LyricsTabProps {
  return {
    trackName: "Idol",
    artistName: "YOASOBI",
    lyricsSource: "LRCLIB",
    lyricsCached: false,
    handleNextLyricsSource: vi.fn(),
    onSelectLyricsSource: vi.fn(),
    loadingLyrics: false,
    syncedLyrics: [
      { time_ms: 5000, text: "無敵の笑顔で荒らすメディア", romanized: "muteki no egao de arasu media" },
      { time_ms: 9000, text: "Dancing in the moonlight" },
    ],
    plainLyrics: null,
    currentLineIndex: 0,
    onSeekPlayback: vi.fn(),
    trackOffsetMs: 0,
    onNudgeOffset: vi.fn(),
    onResetOffset: vi.fn(),
    romanizeEnabled: false,
    romanizeDisplayStyle: "dual",
    onToggleRomanize: vi.fn(),
    ...overrides,
  };
}

describe("LyricsTab", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("displays Source: {name} (Cached) when lyricsCached is true", () => {
    const { container } = render(<LyricsTab {...makeBaseProps({ lyricsCached: true })} />);
    expect(container.textContent).toContain("Source: LRCLIB (Cached)");
  });

  it("displays Source: {name} without (Cached) when lyricsCached is false", () => {
    const { container } = render(<LyricsTab {...makeBaseProps({ lyricsCached: false })} />);
    expect(container.textContent).toContain("Source: LRCLIB");
    expect(container.textContent).not.toContain("(Cached)");
  });

  it("renders horizontal nudge/romanize toolbar and invokes callbacks with focus feedback", () => {
    const onNudgeOffset = vi.fn();
    const onResetOffset = vi.fn();
    const onToggleRomanize = vi.fn();
    const { container } = render(
      <LyricsTab
        {...makeBaseProps({
          trackOffsetMs: 1500,
          onNudgeOffset,
          onResetOffset,
          onToggleRomanize,
        })}
      />,
    );

    expect(container.textContent).toContain("+1.5s");
    expect(container.textContent).toContain("X -0.5s · Y +0.5s");

    const rows = Array.from(container.querySelectorAll('[data-decky-ui="Focusable"]'));
    const minusBtn = rows.find((r) => r.textContent?.includes("-0.5s") && r.textContent.length < 15) as HTMLElement;
    const plusBtn = rows.find((r) => r.textContent?.includes("+0.5s") && r.textContent.length < 15) as HTMLElement;
    const resetBtn = rows.find((r) => r.textContent?.trim() === "Reset") as HTMLElement;
    const romanizeBtn = rows.find((r) => r.textContent?.trim() === "Romanize") as HTMLElement;

    expect(minusBtn).toBeDefined();
    expect(plusBtn).toBeDefined();
    expect(resetBtn).toBeDefined();
    expect(romanizeBtn).toBeDefined();

    fireEvent.focus(minusBtn);
    fireEvent.click(minusBtn);
    fireEvent.click(plusBtn);
    fireEvent.click(resetBtn);
    fireEvent.click(romanizeBtn);

    expect(onNudgeOffset).toHaveBeenNthCalledWith(1, -500);
    expect(onNudgeOffset).toHaveBeenNthCalledWith(2, 500);
    expect(onResetOffset).toHaveBeenCalledTimes(1);
    expect(onToggleRomanize).toHaveBeenCalledTimes(1);
  });

  it("renders dual-line CJK + romanized sub-lines and leaves non-CJK single-line", () => {
    const { container } = render(
      <LyricsTab
        {...makeBaseProps({
          romanizeEnabled: true,
          romanizeDisplayStyle: "dual",
        })}
      />,
    );
    const rows = Array.from(container.querySelectorAll('[data-decky-ui="Focusable"]'));
    const cjkRow = rows.find((r) => r.textContent?.includes("無敵の笑顔で荒らすメディア"));
    const englishRow = rows.find((r) => r.textContent?.includes("Dancing in the moonlight"));

    expect(cjkRow?.textContent).toContain("muteki no egao de arasu media");
    expect(englishRow?.textContent).toBe("Dancing in the moonlight");
  });

  it("renders romanized-only when romanizeDisplayStyle is romanized_only", () => {
    const { container } = render(
      <LyricsTab
        {...makeBaseProps({
          romanizeEnabled: true,
          romanizeDisplayStyle: "romanized_only",
        })}
      />,
    );
    const rows = Array.from(container.querySelectorAll('[data-decky-ui="Focusable"]'));
    const cjkRow = rows.find((r) => r.textContent?.trim() === "muteki no egao de arasu media");

    expect(cjkRow).toBeDefined();
    expect(cjkRow?.textContent).not.toContain("無敵の笑顔で荒らすメディア");
  });

  it("seeks playback with Math.max(0, line.time_ms + trackOffsetMs)", () => {
    const onSeekPlayback = vi.fn();
    const { container } = render(
      <LyricsTab
        {...makeBaseProps({
          trackOffsetMs: -1000,
          onSeekPlayback,
        })}
      />,
    );
    const cjkRow = screen.getByText("無敵の笑顔で荒らすメディア").closest('[data-decky-ui="Focusable"]') as HTMLElement;
    expect(cjkRow).not.toBeNull();
    fireEvent.focus(cjkRow);
    fireEvent.click(cjkRow);
    expect(onSeekPlayback).toHaveBeenCalledWith(4000);
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);
  });

  it("renders empty-state copy when no synced or plain lyrics exist", () => {
    const { container } = render(
      <LyricsTab
        {...makeBaseProps({
          syncedLyrics: [],
          plainLyrics: null,
        })}
      />,
    );
    expect(container.textContent).toContain("No Lyrics Available");
    expect(container.textContent).toContain("Press Try Next Source to search another provider.");
  });

  it("renders Offline Mode · Cached .lrc pill only when travelModeEnabled is true (CDP-02)", () => {
    const { rerender } = render(<LyricsTab {...makeBaseProps({ travelModeEnabled: true })} />);
    expect(screen.getByTestId("lyrics-offline-pill").textContent).toBe("Offline Mode · Cached .lrc");

    rerender(<LyricsTab {...makeBaseProps({ travelModeEnabled: false })} />);
    expect(screen.queryByTestId("lyrics-offline-pill")).toBeNull();
  });
});
