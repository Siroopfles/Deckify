import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockGetListeningStats = vi.fn();
const mockResetListeningStats = vi.fn();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_listening_stats") return (...args: unknown[]) => mockGetListeningStats(...args);
    if (name === "reset_listening_stats") return (...args: unknown[]) => mockResetListeningStats(...args);
    return vi.fn().mockResolvedValue({ ok: true });
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: Record<string, unknown>) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

import { ResetStatsConfirmModal, StatsTab } from "./StatsTab";
import { ListeningStatsResponse } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

describe("StatsTab sniper R23", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mounts ResetStatsConfirmModal cleanly and handles Escape when requestAnimationFrame is unavailable", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    const onCancel = vi.fn();

    render(<ResetStatsConfirmModal isBusy={false} onCancel={onCancel} onConfirm={vi.fn()} />);

    expect(screen.getByTestId("reset-stats-confirm-modal")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("falls back to pairing.name in game actions aria-label when topTrack.name is empty and tolerates undefined total_ms", async () => {
    const statsWithMissingTotal: ListeningStatsResponse = {
      ok: true,
      time_range: "all_time",
      music_ms: 60_000,
      podcast_ms: 0,
      top_tracks: [
        {
          id: "trk-1",
          name: "Track One",
          artist: "Artist One",
          ms: 60_000,
          play_count: 1,
          uri: "spotify:track:trk-1",
        },
      ],
      top_artists: [],
      top_shows: [],
      top_episodes: [],
      game_pairings: [
        {
          app_id: 1145360,
          name: "Hades",
          icon_url: "https://cdn.example/hades.png",
          total_ms: 60_000,
          top_tracks: [
            {
              id: "trk-empty",
              name: "",
              artist: "Darren Korb",
              ms: 60_000,
              play_count: 2,
              uri: "spotify:track:trk-empty",
            },
          ],
        },
      ],
    };
    mockGetListeningStats.mockResolvedValueOnce(statsWithMissingTotal);

    const onOpenActions = vi.fn();
    render(
      <StatsTab
        onPlayTrack={vi.fn()}
        onOpenActions={onOpenActions}
        onOpenArtist={vi.fn()}
        onOpenShow={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("stats-game-actions-1145360")).toBeTruthy();
    });

    const actionsBtn = screen.getByTestId("stats-game-actions-1145360");
    expect(actionsBtn.getAttribute("aria-label")).toBe("Actions for Hades");

    fireEvent.click(actionsBtn);
    expect(onOpenActions).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("stats-hero-strip").textContent).toContain("0m");
  });
});
