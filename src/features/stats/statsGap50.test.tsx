import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  getListeningStats: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    getListeningStats: mocks.getListeningStats,
  },
}));

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

import { StatsTab, ResetStatsConfirmModal, formatListeningDuration } from "./StatsTab";
import { setUiLanguage } from "../../i18n";

const fullStats = {
  ok: true,
  total_ms: 5_400_000,
  music_ms: 3_600_000,
  podcast_ms: 1_800_000,
  top_tracks: [
    { id: "t1", name: "Track One", artist: "Artist One", ms: 600_000, play_count: 3, image_url: "https://img/t1.png" },
    { id: "t2", uri: "spotify:track:t2", name: "Track Two", ms: 120_000, play_count: Number.NaN },
  ],
  top_artists: [
    { id: "a1", name: "Artist One", ms: 1_200_000, play_count: 5 },
    { name: "Artist No Id", ms: 60_000, play_count: Number.NaN },
  ],
  top_shows: [
    { id: "s1", name: "Show One", ms: 900_000, play_count: 2 },
  ],
  top_episodes: [
    { id: "e1", name: "Ep One", show_name: "Show One", ms: 900_000, is_spoken: true },
  ],
  game_pairings: [
    {
      app_id: 0,
      name: "SteamOS",
      total_ms: 1_800_000,
      top_tracks: [{ id: "g1", name: "Menu Theme", ms: 300_000, play_count: 4 }],
    },
    {
      app_id: 1145360,
      name: "Hades",
      icon_url: "https://img/hades.png",
      total_ms: 3_600_000,
      top_tracks: [],
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  setUiLanguage("en");
  mocks.getListeningStats.mockResolvedValue(fullStats);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("StatsTab formatters, interactions, and edge states", () => {
  it("formats durations across edge boundaries", () => {
    expect(formatListeningDuration(undefined)).toBe("0m");
    expect(formatListeningDuration(-100)).toBe("0m");
    expect(formatListeningDuration(500)).toBe("0m");
    expect(formatListeningDuration(45_000)).toBe("45s");
    expect(formatListeningDuration(5 * 60_000)).toBe("5m");
    expect(formatListeningDuration(60 * 60_000)).toBe("1h");
    expect(formatListeningDuration(90 * 60_000)).toBe("1h 30m");
  });

  it("renders full stats, handles paused banner, interactions, and range changes", async () => {
    const onPlayTrack = vi.fn();
    const onOpenActions = vi.fn();
    const onFocusTrack = vi.fn();
    const onOpenArtist = vi.fn();
    const onOpenShow = vi.fn();

    render(
      <StatsTab
        statsTrackingEnabled={false}
        onPlayTrack={onPlayTrack}
        onOpenActions={onOpenActions}
        onFocusTrack={onFocusTrack}
        onOpenArtist={onOpenArtist}
        onOpenShow={onOpenShow}
      />,
    );

    expect(screen.getByTestId("stats-paused-banner")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("stats-hero-strip")).toBeTruthy());

    fireEvent.focus(screen.getByTestId("stats-track-row-0"));
    fireEvent.blur(screen.getByTestId("stats-track-row-0"));
    fireEvent.click(screen.getByTestId("stats-track-row-0"));
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:track:t1");

    fireEvent.click(screen.getByTestId("stats-track-actions-0"));
    expect(onOpenActions).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("stats-artist-row-0"));
    expect(onOpenArtist).toHaveBeenCalledWith({ id: "a1", name: "Artist One", image_url: undefined });

    fireEvent.click(screen.getByTestId("stats-show-row-0"));
    expect(onOpenShow).toHaveBeenCalledWith({ id: "s1", name: "Show One", uri: "spotify:show:s1", image_url: undefined });

    fireEvent.focus(screen.getByTestId("stats-episode-row-0"));
    fireEvent.blur(screen.getByTestId("stats-episode-row-0"));
    fireEvent.click(screen.getByTestId("stats-episode-row-0"));
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:episode:e1");

    fireEvent.focus(screen.getByTestId("stats-game-row-0"));
    fireEvent.blur(screen.getByTestId("stats-game-row-0"));
    fireEvent.click(screen.getByTestId("stats-game-row-0"));
    fireEvent.click(screen.getByTestId("stats-game-actions-0"));
    fireEvent.click(screen.getByTestId("stats-game-row-1145360"));

    // Switch time range to week
    fireEvent.click(screen.getByTestId("stats-range-week"));
    await waitFor(() => expect(mocks.getListeningStats).toHaveBeenCalledWith("week"));
  });

  it("handles error state + retry, empty lists, and ResetStatsConfirmModal Escape", async () => {
    mocks.getListeningStats.mockResolvedValueOnce({ ok: false, error: "backend down" });
    render(
      <StatsTab
        onPlayTrack={vi.fn()}
        onOpenActions={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenShow={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByTestId("stats-error-state")).toBeTruthy());

    mocks.getListeningStats.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getByTestId("stats-retry-btn"));
    await waitFor(() => expect(screen.getByTestId("stats-error-state")).toBeTruthy());

    mocks.getListeningStats.mockResolvedValueOnce({
      ok: true,
      total_ms: 1000,
      music_ms: 1000,
      podcast_ms: 0,
      top_tracks: [],
      top_artists: [],
      top_shows: [],
      top_episodes: [],
      game_pairings: [],
    });
    fireEvent.click(screen.getByTestId("stats-retry-btn"));
    await waitFor(() => expect(screen.getByText("No music tracks in this range")).toBeTruthy());
    expect(screen.getByText("No artists in this range")).toBeTruthy();
    expect(screen.getByText("No podcast episodes in this range")).toBeTruthy();
    expect(screen.getByText("No game pairings in this range")).toBeTruthy();

    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ResetStatsConfirmModal isBusy={false} onCancel={onCancel} onConfirm={onConfirm} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("confirm-reset-stats-btn"));
    expect(onConfirm).toHaveBeenCalled();
  });
});
