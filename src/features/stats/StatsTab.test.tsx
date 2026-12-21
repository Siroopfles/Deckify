import { describe, it, expect, vi, beforeEach } from "vitest";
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

import { StatsTab, ResetStatsConfirmModal } from "./StatsTab";
import { ListeningStatsResponse } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";

const SAMPLE_STATS: ListeningStatsResponse = {
  ok: true,
  time_range: "all_time",
  total_ms: 5_400_000,
  music_ms: 3_600_000,
  podcast_ms: 1_800_000,
  top_tracks: [
    {
      id: "trk-1",
      name: "Starlight",
      artist: "Muse",
      artist_id: "art-1",
      album: "Black Holes",
      image_url: "https://i.scdn.co/image/trk1",
      uri: "spotify:track:trk-1",
      ms: 2_400_000,
      play_count: 8,
    },
  ],
  top_artists: [
    {
      id: "art-1",
      name: "Muse",
      image_url: "https://i.scdn.co/image/art1",
      ms: 2_400_000,
      play_count: 8,
    },
  ],
  top_shows: [
    {
      id: "show-1",
      name: "Waveform",
      image_url: "https://i.scdn.co/image/show1",
      ms: 1_800_000,
      play_count: 2,
    },
  ],
  top_episodes: [
    {
      id: "ep-1",
      name: "Steam Deck Review",
      show_name: "Waveform",
      show_id: "show-1",
      image_url: "https://i.scdn.co/image/ep1",
      uri: "spotify:episode:ep-1",
      ms: 1_800_000,
      play_count: 1,
      is_spoken: true,
    },
  ],
  game_pairings: [
    {
      app_id: 1145360,
      name: "Hades",
      icon_url: "https://cdn.cloudflare.steamstatic.com/steam/apps/1145360/library_600x900.jpg",
      total_ms: 3_000_000,
      top_tracks: [
        {
          id: "trk-1",
          name: "Starlight",
          artist: "Muse",
          uri: "spotify:track:trk-1",
          ms: 2_400_000,
          play_count: 8,
        },
      ],
    },
    {
      app_id: 999999999,
      name: "Non-Steam Retro",
      icon_url: "data:image/png;base64,AAAA",
      total_ms: 1_200_000,
      top_tracks: [],
    },
    {
      app_id: 0,
      name: "SteamOS / No Game",
      icon_url: "",
      total_ms: 1_200_000,
      top_tracks: [],
    },
  ],
};

function renderStatsTab(props: Partial<Parameters<typeof StatsTab>[0]> = {}) {
  return render(
    <StatsTab
      statsTrackingEnabled={true}
      onPlayTrack={vi.fn()}
      onOpenActions={vi.fn()}
      onOpenArtist={vi.fn()}
      onOpenShow={vi.fn()}
      showToast={vi.fn()}
      {...props}
    />,
  );
}

describe("StatsTab (Deck Wrapped)", () => {
  beforeEach(() => {
    setUiLanguage("en");
    vi.clearAllMocks();
    mockGetListeningStats.mockResolvedValue(SAMPLE_STATS);
    mockResetListeningStats.mockResolvedValue({ ok: true });
  });

  it("renders Week / Month / All Time horizontal filter pills and triggers get_listening_stats on switch", async () => {
    renderStatsTab();
    await waitFor(() => {
      expect(mockGetListeningStats).toHaveBeenCalledWith("all_time");
    });

    const filterBar = screen.getByTestId("stats-filter-bar");
    expect(filterBar.getAttribute("flow-children")).toBe("horizontal");

    const weekBtn = screen.getByTestId("stats-range-week");
    expect(weekBtn.textContent).toBe("Week");
    fireEvent.focus(weekBtn);
    fireEvent.click(weekBtn);
    await waitFor(() => {
      expect(mockGetListeningStats).toHaveBeenCalledWith("week");
    });

    fireEvent.click(screen.getByTestId("stats-range-month"));
    await waitFor(() => {
      expect(mockGetListeningStats).toHaveBeenCalledWith("month");
    });
  });

  it("displays Hero Summary cards and cleanly separates Music from Podcasts", async () => {
    renderStatsTab();
    await waitFor(() => {
      expect(screen.getByTestId("stats-hero-strip")).not.toBeNull();
    });

    const heroText = screen.getByTestId("stats-hero-strip").textContent ?? "";
    expect(heroText).toContain("1h 30m");
    expect(heroText).toContain("Music: 1h · Podcasts: 30m");
    expect(heroText).toContain("Hades");

    const musicText = screen.getByTestId("stats-music-section").textContent ?? "";
    const podcastsText = screen.getByTestId("stats-podcasts-section").textContent ?? "";
    expect(musicText).toContain("Starlight");
    expect(musicText).toContain("Muse");
    expect(musicText).not.toContain("Waveform");
    expect(podcastsText).toContain("Waveform");
    expect(podcastsText).toContain("Steam Deck Review");
    expect(podcastsText).not.toContain("Starlight");
  });

  it("renders Top Game + Soundtrack Pairings with DeckifyImage for external URLs, <img> for data:image/, and SteamOS / No Game", async () => {
    renderStatsTab();
    await waitFor(() => {
      expect(screen.getByTestId("stats-games-section")).not.toBeNull();
    });

    const gamesText = screen.getByTestId("stats-games-section").textContent ?? "";
    expect(gamesText).toContain("Hades");
    expect(gamesText).toContain("Non-Steam Retro");
    expect(gamesText).toContain("SteamOS / No Game");

    const hadesRow = screen.getByTestId("stats-game-row-1145360");
    expect(hadesRow.querySelector('[data-testid="deckify-image"]')?.getAttribute("data-src")).toContain("1145360");

    const nonSteamRow = screen.getByTestId("stats-game-row-999999999");
    expect(nonSteamRow.querySelector('[data-testid="deckify-image"]')?.getAttribute("data-src")).toBe("data:image/png;base64,AAAA");
  });

  it("invokes onPlayTrack, onOpenActions, and onOpenArtist from interactive rows", async () => {
    const onPlayTrack = vi.fn();
    const onOpenActions = vi.fn();
    const onOpenArtist = vi.fn();
    renderStatsTab({ onPlayTrack, onOpenActions, onOpenArtist });

    await waitFor(() => {
      expect(screen.getByTestId("stats-track-row-0")).not.toBeNull();
    });

    fireEvent.click(screen.getByTestId("stats-track-row-0"));
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:track:trk-1");

    fireEvent.click(screen.getByTestId("stats-track-actions-0"));
    expect(onOpenActions).toHaveBeenCalledWith(expect.objectContaining({ id: "trk-1", name: "Starlight" }));

    fireEvent.click(screen.getByTestId("stats-artist-row-0"));
    expect(onOpenArtist).toHaveBeenCalledWith({
      id: "art-1",
      name: "Muse",
      image_url: "https://i.scdn.co/image/art1",
    });

    fireEvent.click(screen.getByTestId("stats-game-row-1145360"));
    expect(onPlayTrack).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId("stats-game-actions-1145360"));
    expect(onOpenActions).toHaveBeenCalledTimes(2);
  });

  it("shows paused banner, empty state, error state with Retry, and Reset Stats modal focusing Cancel", async () => {
    mockGetListeningStats.mockResolvedValueOnce({
      ok: true,
      time_range: "all_time",
      total_ms: 0,
      music_ms: 0,
      podcast_ms: 0,
      top_tracks: [],
      top_artists: [],
      top_episodes: [],
      top_shows: [],
      game_pairings: [],
    });

    const { container, unmount } = renderStatsTab({ statsTrackingEnabled: false });
    await waitFor(() => {
      expect(container.textContent).toContain("No Listening Stats Yet");
    });
    expect(container.textContent).toContain(
      "Listening stats tracking is paused in Settings. Existing stats are preserved.",
    );
    unmount();

    mockGetListeningStats.mockRejectedValueOnce(new Error("RPC down"));
    const { container: errContainer, unmount: unmount2 } = renderStatsTab();
    await waitFor(() => {
      expect(errContainer.textContent).toContain("Failed to load listening stats.");
    });
    expect(screen.getByTestId("stats-retry-btn")).not.toBeNull();
    unmount2();

    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ResetStatsConfirmModal isBusy={false} onCancel={onCancel} onConfirm={onConfirm} />);

    await waitFor(() => {
      expect(document.activeElement?.getAttribute("data-testid")).toBe("cancel-reset-stats-btn");
    });

    fireEvent.click(screen.getByTestId("confirm-reset-stats-btn"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(mockResetListeningStats).not.toHaveBeenCalled();
  });
});
