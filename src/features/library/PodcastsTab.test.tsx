import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { EpisodeItem, ShowItem } from "../../contracts/types";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn(),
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

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: ({ items, renderItem, emptyState }: { items: unknown[]; renderItem: (item: unknown, idx: number, focused: boolean) => React.ReactNode; emptyState?: React.ReactNode }) => (
    <div data-testid="virtual-list-mock">
      {items.length === 0 ? emptyState : items.map((item, idx) => <div key={idx}>{renderItem(item, idx, false)}</div>)}
    </div>
  ),
}));

import { PodcastsTab } from "./PodcastsTab";
import { setUiLanguage } from "../../i18n";

const mockShows: ShowItem[] = [
  {
    id: "show1",
    name: "Tech Talk Weekly",
    publisher: "Deck Media",
    image_url: "https://i.scdn.co/image/show1",
    total_episodes: 42,
    uri: "spotify:show:show1",
  },
];

const mockEpisodes: EpisodeItem[] = [
  {
    id: "ep_played",
    name: "Finished Episode",
    show_name: "Tech Talk Weekly",
    image_url: "https://i.scdn.co/image/ep1",
    duration_ms: 1800000,
    uri: "spotify:episode:ep_played",
    resume_position_ms: 1800000,
    fully_played: true,
  },
  {
    id: "ep_progress",
    name: "In Progress Episode",
    show_name: "Tech Talk Weekly",
    image_url: "https://i.scdn.co/image/ep2",
    duration_ms: 1800000,
    uri: "spotify:episode:ep_progress",
    resume_position_ms: 900000,
    fully_played: false,
  },
  {
    id: "ep_unplayed",
    name: "Brand New Episode",
    show_name: "Tech Talk Weekly",
    image_url: "https://i.scdn.co/image/ep3",
    duration_ms: 1200000,
    uri: "spotify:episode:ep_unplayed",
    resume_position_ms: 0,
    fully_played: false,
  },
];

describe("PodcastsTab layout and show drill-down", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders Followed Podcasts and Saved Episodes with horizontal EpisodeFilterBar", () => {
    const { container } = render(
      <PodcastsTab
        savedShows={mockShows}
        savedEpisodes={mockEpisodes}
        onPlayTrack={vi.fn()}
      />,
    );

    expect(screen.getByText(/Followed Podcasts \(1\)/)).not.toBeNull();
    expect(screen.getAllByText("Tech Talk Weekly").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Saved Episodes \(3\)/)).not.toBeNull();

    expect(container.querySelectorAll('[flow-children="horizontal"]').length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll('[flow-children="row"]')).toHaveLength(0);

    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(["All", "Unplayed", "In Progress"]);
  });

  it("opens a show on click and renders ShowEpisodesView with Back to Podcasts", () => {
    const onOpenShow = vi.fn();
    const onCloseShow = vi.fn();
    const onPlayTrack = vi.fn();

    const { container, rerender } = render(
      <PodcastsTab
        savedShows={mockShows}
        savedEpisodes={mockEpisodes}
        onPlayTrack={onPlayTrack}
        onOpenShow={onOpenShow}
      />,
    );

    const showRow = container.querySelector('[data-deckify-label="Tech Talk Weekly"]') as HTMLElement;
    expect(showRow).not.toBeNull();
    fireEvent.focus(showRow);
    fireEvent.click(showRow);
    expect(onOpenShow).toHaveBeenCalledWith(mockShows[0]);

    rerender(
      <PodcastsTab
        savedShows={mockShows}
        savedEpisodes={mockEpisodes}
        onPlayTrack={onPlayTrack}
        activeShow={mockShows[0]}
        showEpisodes={mockEpisodes}
        onCloseShow={onCloseShow}
      />,
    );

    expect(screen.getByText(/Back to Podcasts/)).not.toBeNull();
    const backBtn = screen.getByText(/Back to Podcasts/).closest('[data-decky-ui="Focusable"]') as HTMLElement;
    fireEvent.focus(backBtn);
    fireEvent.click(backBtn);
    expect(onCloseShow).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('[flow-children="horizontal"]').length).toBeGreaterThanOrEqual(1);
  });
});

describe("PodcastsTab progress bars and filtering", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders Played badge + 100% bar, remaining time badge + partial bar, and omits bar/badge when unplayed", () => {
    const { container } = render(
      <PodcastsTab
        savedShows={[]}
        savedEpisodes={mockEpisodes}
        onPlayTrack={vi.fn()}
      />,
    );

    const episodeRows = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(episodeRows).toHaveLength(3);

    const playedRow = episodeRows[0];
    expect(playedRow.textContent).toContain("Played");
    expect(playedRow.querySelector('div[style*="width: 100%"]')).not.toBeNull();

    const progressRow = episodeRows[1];
    expect(progressRow.textContent).toContain("15m left");
    expect(progressRow.querySelector('div[style*="width: 50%"]')).not.toBeNull();

    const unplayedRow = episodeRows[2];
    expect(unplayedRow.textContent).not.toContain("Played");
    expect(unplayedRow.textContent).not.toContain("left");
    expect(unplayedRow.querySelector('div[style*="height: 100%"]')).toBeNull();
  });

  it("filters episodes via Unplayed / In Progress pills and renders No Matching Episodes when empty", () => {
    const { container, rerender } = render(
      <PodcastsTab
        savedShows={[]}
        savedEpisodes={mockEpisodes}
        onPlayTrack={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Unplayed" }));
    const unplayedRows = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(unplayedRows).toHaveLength(1);
    expect(unplayedRows[0].textContent).toContain("Brand New Episode");

    fireEvent.click(screen.getByRole("button", { name: "In Progress" }));
    const inProgressRows = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(inProgressRows).toHaveLength(1);
    expect(inProgressRows[0].textContent).toContain("In Progress Episode");

    rerender(
      <PodcastsTab
        savedShows={[]}
        savedEpisodes={[mockEpisodes[0]]}
        onPlayTrack={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Unplayed" }));
    expect(screen.getByText(/No Matching Episodes/i)).not.toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });
});

describe("PodcastsTab Travel Mode filtering & offline badges (CDP-02)", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("filters shows and episodes to downloaded items in Travel Mode, renders OfflineBadge, and shows travel-mode-empty when empty", () => {
    const offlineDownloads = {
      "spotify:episode:ep_progress": {
        uri: "spotify:episode:ep_progress",
        name: "In Progress Episode",
        type: "episode" as const,
        offline_state: "downloaded" as const,
        offline_progress: 100,
      },
    };
    const onExitTravelMode = vi.fn();

    const { container, rerender } = render(
      <PodcastsTab
        savedShows={mockShows}
        savedEpisodes={mockEpisodes}
        onPlayTrack={vi.fn()}
        travelModeEnabled={true}
        onExitTravelMode={onExitTravelMode}
        offlineDownloads={offlineDownloads}
        onToggleOfflineDownload={vi.fn()}
      />,
    );

    expect(screen.getByTestId("travel-mode-banner")).not.toBeNull();
    const text = container.textContent ?? "";
    expect(text).toContain("In Progress Episode");
    expect(text).not.toContain("Finished Episode");
    expect(text).not.toContain("Brand New Episode");
    expect(text).not.toContain("Followed Podcasts");
    expect(container.querySelectorAll('[aria-label="Downloaded for offline"]')).toHaveLength(1);

    rerender(
      <PodcastsTab
        savedShows={mockShows}
        savedEpisodes={mockEpisodes}
        onPlayTrack={vi.fn()}
        travelModeEnabled={true}
        offlineDownloads={{}}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).not.toBeNull();
  });
});

describe("PodcastsTab zero-API chapter preview badge (FEAT-06)", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("shows chapter count badge only when >= 2 strict chapters are detected", () => {
    const episodesWithChapters: Array<EpisodeItem & { description?: string; html_description?: string }> = [
      {
        ...mockEpisodes[2],
        id: "ep_ch_plain",
        name: "Chapters Plain",
        uri: "spotify:episode:ep_ch_plain",
        duration_ms: 600000,
        description: "00:00 Intro\n01:30 Deep Dive\n05:00 Outro",
      },
      {
        ...mockEpisodes[2],
        id: "ep_ch_html",
        name: "Chapters HTML",
        uri: "spotify:episode:ep_ch_html",
        duration_ms: 600000,
        html_description: "<p>00:00 Start &amp; Welcome</p><p>02:00 Q&amp;A</p>",
      },
      {
        ...mockEpisodes[2],
        id: "ep_ch_none",
        name: "No Chapters",
        uri: "spotify:episode:ep_ch_none",
        duration_ms: 600000,
        description: "We recorded at 12:30 yesterday with no chapter list.",
      },
    ];

    const { container } = render(
      <PodcastsTab
        savedShows={[]}
        savedEpisodes={episodesWithChapters}
        onPlayTrack={vi.fn()}
      />,
    );

    const badges = container.querySelectorAll('[data-testid="episode-chapters-badge"]');
    expect(badges).toHaveLength(2);
    expect(badges[0].textContent).toBe("3 ch");
    expect(badges[1].textContent).toBe("2 ch");

    const rows = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(rows[2].querySelector('[data-testid="episode-chapters-badge"]')).toBeNull();
  });
});
