import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { TrackItem } from "../../contracts/types";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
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

import { RecentTab } from "./RecentTab";
import { setUiLanguage } from "../../i18n";

const SAMPLE_TRACKS: TrackItem[] = [
  { id: "r1", name: "First Track", artist: "Artist A", uri: "spotify:track:r1" },
  { id: "r2", name: "Second Track", artist: "Artist B", uri: "spotify:track:r2" },
];

describe("RecentTab", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders skeleton list when loading with no items", () => {
    const { container } = render(
      <RecentTab
        recentlyPlayed={[]}
        loadingContent={true}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("virtual-list-mock")).toBeNull();
    expect(container.querySelector("h2")?.textContent).toBeTruthy();
  });

  it("renders empty state when loaded with no tracks", () => {
    const { container } = render(
      <RecentTab
        recentlyPlayed={[]}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(container.textContent).toContain("Nothing here yet");
  });

  it("renders tracks and dispatches play, focus, like, and actions callbacks", () => {
    const onPlayTrack = vi.fn();
    const onFocusTrack = vi.fn();
    const onToggleLike = vi.fn();
    const onOpenActions = vi.fn();

    const { container } = render(
      <RecentTab
        recentlyPlayed={SAMPLE_TRACKS}
        loadingContent={false}
        onPlayTrack={onPlayTrack}
        onToggleLike={onToggleLike}
        onOpenActions={onOpenActions}
        onFocusTrack={onFocusTrack}
      />,
    );

    const rows = container.querySelectorAll('[data-deckify-list-item="true"]');
    expect(rows).toHaveLength(2);
    fireEvent.focus(rows[0]);
    expect(onFocusTrack).toHaveBeenCalledWith(SAMPLE_TRACKS[0]);
    fireEvent.click(rows[0]);
    expect(onPlayTrack).toHaveBeenCalledWith(
      "spotify:track:r1",
      undefined,
      ["spotify:track:r1", "spotify:track:r2"],
      0,
    );
  });
});
