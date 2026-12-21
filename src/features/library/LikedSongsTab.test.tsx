import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TrackItem } from "../../contracts/types";

const { mockGetAudioFeatures, mockSmartShufflePlaylist } = vi.hoisted(() => ({
  mockGetAudioFeatures: vi.fn().mockResolvedValue({ ok: true, features: {}, cached_count: 0 }),
  mockSmartShufflePlaylist: vi.fn().mockResolvedValue({ ok: true, used_fallback: false }),
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: (name: string) => {
    if (name === "get_audio_features") return mockGetAudioFeatures;
    if (name === "smart_shuffle_playlist") return mockSmartShufflePlaylist;
    return vi.fn().mockResolvedValue({ ok: true });
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
  };
});

vi.mock("../../shared/components/VirtualList", () => ({
  VirtualList: React.forwardRef(function VirtualListMock(
    {
      items,
      renderItem,
      emptyState,
      getItemKey,
    }: {
      items: TrackItem[];
      renderItem: (item: TrackItem, idx: number, focused: boolean) => React.ReactNode;
      emptyState?: React.ReactNode;
      getItemKey?: (item: TrackItem, idx: number) => string | number;
    },
    _ref,
  ) {
    if (items.length === 0) return <>{emptyState ?? null}</>;
    return (
      <div data-testid="virtual-list-mock">
        {items.map((item, idx) => (
          <div key={getItemKey ? getItemKey(item, idx) : idx}>{renderItem(item, idx, false)}</div>
        ))}
      </div>
    );
  }),
}));

import { LikedSongsTab } from "./LikedSongsTab";
import { setUiLanguage } from "../../i18n";
import { resetSessionTrackSort } from "../../shared/components/TrackFilterSortBar";

const SAMPLE_TRACKS: TrackItem[] = [
  { id: "l1", name: "Alpha Song", artist: "Artist 1", uri: "spotify:track:l1", is_liked: true },
  { id: "l2", name: "Beta Song", artist: "Artist 2", uri: "spotify:track:l2", is_liked: true },
];

describe("LikedSongsTab", () => {
  beforeEach(() => {
    setUiLanguage("en");
    resetSessionTrackSort();
    vi.clearAllMocks();
  });

  it("renders skeleton when loading with no tracks", () => {
    render(
      <LikedSongsTab
        likedTracks={[]}
        likedTotal={0}
        loadingContent={true}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("virtual-list-mock")).toBeNull();
  });

  it("renders tracks, filters by query, and supports smart shuffle & load more", async () => {
    const onLoadMore = vi.fn();
    const { container } = render(
      <LikedSongsTab
        likedTracks={SAMPLE_TRACKS}
        likedTotal={10}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onLoadMore={onLoadMore}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );

    expect(container.querySelectorAll('[data-deckify-list-item="true"]')).toHaveLength(2);
    expect(screen.getByText(/Load More Songs/i)).not.toBeNull();

    fireEvent.click(screen.getByText(/Load More Songs/i).closest('[data-decky-ui="Focusable"]') as HTMLElement);
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    await waitFor(() => {
      expect(mockSmartShufflePlaylist).toHaveBeenCalledWith(
        "liked_songs",
        ["spotify:track:l1", "spotify:track:l2"],
        86400,
        true,
      );
    });

    const filterInput = screen.getByTestId("playlist-search-input").querySelector("input") as HTMLInputElement;
    fireEvent.change(filterInput, { target: { value: "zzzz" } });
    expect(screen.getByTestId("track-filter-empty")).not.toBeNull();
    fireEvent.click(screen.getByTestId("playlist-filter-empty-reset"));
    expect(container.querySelectorAll('[data-deckify-list-item="true"]')).toHaveLength(2);
  });

  it("shows travel mode empty state when no offline tracks exist", () => {
    render(
      <LikedSongsTab
        likedTracks={SAMPLE_TRACKS}
        likedTotal={2}
        loadingContent={false}
        travelModeEnabled={true}
        offlineDownloads={{}}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.getByTestId("travel-mode-banner")).not.toBeNull();
    expect(screen.getByTestId("travel-mode-empty")).not.toBeNull();
  });
});
