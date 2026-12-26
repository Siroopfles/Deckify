import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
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
  VirtualList: ({
    items,
    renderItem,
    getItemKey,
  }: {
    items: unknown[];
    renderItem: (item: unknown, idx: number, focused: boolean) => React.ReactNode;
    getItemKey?: (item: unknown, idx: number) => string | number;
  }) => (
    <div data-testid="virtual-list-mock">
      {items.map((item, idx) => (
        <div key={String(getItemKey ? getItemKey(item, idx) : idx)}>
          {renderItem(item, idx, false)}
        </div>
      ))}
    </div>
  ),
}));

import { PodcastsTab } from "./PodcastsTab";
import { setUiLanguage } from "../../i18n";

describe("PodcastsTab sniper R23", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("handles shows and saved episodes with missing name, uri, and id", () => {
    const shows: ShowItem[] = [
      {
        id: "s-noname",
        name: "",
        publisher: "",
        image_url: "",
        total_episodes: 5,
        uri: "spotify:show:s-noname",
      },
    ];
    const episodes: EpisodeItem[] = [
      {
        id: "ep-no-uri",
        name: "",
        show_name: "Show A",
        duration_ms: 60000,
        uri: undefined as unknown as string,
      },
      {
        id: undefined as unknown as string,
        name: "No URI or ID",
        show_name: "Show A",
        duration_ms: 60000,
        uri: undefined as unknown as string,
      },
    ];

    const { container } = render(
      <PodcastsTab
        savedShows={shows}
        savedEpisodes={episodes}
        onPlayTrack={vi.fn()}
      />,
    );

    const items = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(items.length).toBe(3);
    expect(items[0].getAttribute("data-deckify-label")).toBe("");
    expect(items[1].getAttribute("data-deckify-label")).toBe("");
    expect(screen.getByText("No URI or ID")).not.toBeNull();
  });

  it("filters ShowEpisodesView in Travel Mode and covers missing publisher/name/uri/id", () => {
    const activeShow: ShowItem = {
      id: "show-detail",
      name: "Detail Show",
      publisher: "",
      total_episodes: 10,
      uri: "spotify:show:detail",
    };
    const showEpisodes: EpisodeItem[] = [
      {
        id: "ep-dl",
        name: "",
        show_name: "Detail Show",
        duration_ms: 120000,
        uri: "spotify:episode:ep-dl",
      },
      {
        id: "ep-not-dl",
        name: "Not Downloaded",
        show_name: "Detail Show",
        duration_ms: 120000,
        uri: "spotify:episode:ep-not-dl",
      },
    ];
    const offlineDownloads = {
      "spotify:episode:ep-dl": {
        uri: "spotify:episode:ep-dl",
        name: "Downloaded",
        type: "episode" as const,
        offline_state: "downloaded" as const,
        offline_progress: 100,
      },
    };

    const { container, rerender } = render(
      <PodcastsTab
        savedShows={[]}
        savedEpisodes={[]}
        activeShow={activeShow}
        showEpisodes={showEpisodes}
        travelModeEnabled={true}
        offlineDownloads={offlineDownloads}
        onPlayTrack={vi.fn()}
      />,
    );

    expect(screen.getByTestId("travel-mode-banner")).not.toBeNull();
    expect(container.textContent).toContain("10 episodes");
    expect(container.textContent).not.toContain("Not Downloaded");
    expect(container.textContent).not.toContain(" · 10 episodes");

    rerender(
      <PodcastsTab
        savedShows={[]}
        savedEpisodes={[]}
        activeShow={activeShow}
        showEpisodes={[
          {
            id: "ep-key-id",
            name: "Fallback ID Key",
            show_name: "Detail Show",
            duration_ms: 60000,
            uri: undefined as unknown as string,
          },
          {
            id: undefined as unknown as string,
            name: "Fallback Index Key",
            show_name: "Detail Show",
            duration_ms: 60000,
            uri: undefined as unknown as string,
          },
        ]}
        onPlayTrack={vi.fn()}
      />,
    );

    expect(screen.getByText("Fallback ID Key")).not.toBeNull();
    expect(screen.getByText("Fallback Index Key")).not.toBeNull();
  });
});
