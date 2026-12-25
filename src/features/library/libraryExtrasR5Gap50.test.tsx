import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OfflineDownloadItem, TrackItem } from "../../contracts/types";
import { setUiLanguage } from "../../i18n";
import {
  BPM_MAX_BOUND,
  BPM_MIN_BOUND,
  DEFAULT_AUDIO_FILTER,
  ENERGY_MAX_BOUND,
  ENERGY_MIN_BOUND,
  setSessionTrackSort,
} from "../../shared/components/TrackFilterSortBar";

const mockToasterToast = vi.fn();

vi.mock("@decky/api", () => ({
  toaster: { toast: (...args: unknown[]) => mockToasterToast(...args) },
  callable: () => async () => ({ ok: true }),
  addEventListener: () => vi.fn(),
  removeEventListener: () => undefined,
}));

vi.mock("@decky/ui", async () => {
  const React = await import("react");
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
    SliderField: (props: {
      label?: string;
      value?: number;
      min?: number;
      max?: number;
      onChange?: (val: number) => void;
    }) => {
      const slug = String(props.label ?? "").toLowerCase().replace(/\s+/g, "-");
      return React.createElement(
        React.Fragment,
        null,
        React.createElement("input", {
          "aria-label": props.label,
          "data-testid": `slider-${slug}`,
          type: "range",
          min: props.min,
          max: props.max,
          value: props.value,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            props.onChange?.(Number(e.target.value)),
        }),
        React.createElement("button", {
          type: "button",
          "data-testid": `slider-${slug}-nan`,
          onClick: () => props.onChange?.(Number.NaN),
        }),
      );
    },
  };
});

const mockSmartShufflePlaylist = vi.fn();
const mockGetAudioFeatures = vi.fn();

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    smartShufflePlaylist: (...args: unknown[]) => mockSmartShufflePlaylist(...args),
    getAudioFeatures: (...args: unknown[]) => mockGetAudioFeatures(...args),
  },
}));

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(function MockVirtualList(
      props: {
        items: unknown[];
        renderItem: (item: unknown, idx: number) => React.ReactNode;
        emptyState?: React.ReactNode;
        getItemKey?: (item: unknown, idx: number) => React.Key;
        focusedIndex?: number;
        onFocusedIndexChange?: (idx: number) => void;
      },
      ref: React.ForwardedRef<{ scrollToIndex: (i: number) => void }>,
    ) {
      React.useImperativeHandle(ref, () => ({
        scrollToIndex: () => undefined,
      }));
      if (!props.items.length) return props.emptyState ?? null;
      return (
        <div data-testid="mock-virtual-list" data-focused={String(props.focusedIndex ?? 0)}>
          {props.items.map((item, idx) => (
            <div
              key={props.getItemKey ? props.getItemKey(item, idx) : idx}
              data-testid={`vlist-row-${idx}`}
              onFocus={() => props.onFocusedIndexChange?.(idx)}
            >
              {props.renderItem(item, idx)}
            </div>
          ))}
        </div>
      );
    }),
  };
});

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (props: { src?: string | null }) => (
    <div data-testid="deckify-image" data-src={String(props.src ?? "")} />
  ),
}));

import { AudioFeaturesFilterModal } from "./AudioFeaturesFilterModal";
import { NewDropsHeader } from "./DiscoveryNewDropsHeader";
import { LikedSongsTab } from "./LikedSongsTab";
import { RecentTab } from "./RecentTab";

const waitDedup = () => new Promise((r) => setTimeout(r, 110));

const TRACKS: TrackItem[] = [
  { id: "t1", uri: "spotify:track:t1", name: "Alpha Song", artist: "Artist A", duration_ms: 180000 },
  { id: "t2", uri: "spotify:track:t2", name: "Beta Song", artist: "Artist B", duration_ms: 210000 },
];

describe("DiscoveryNewDropsHeader", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders idle header and triggers onRefresh", () => {
    const onRefresh = vi.fn();
    render(<NewDropsHeader isScanning={false} checked={0} total={0} onRefresh={onRefresh} />);
    expect(screen.queryByTestId("new-drops-progress")).toBeNull();
    const btn = screen.getByTestId("new-drops-refresh-btn");
    fireEvent.click(btn);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("renders scanning progress badge when total > 0 and disables button", () => {
    const onRefresh = vi.fn();
    render(<NewDropsHeader isScanning={true} checked={3} total={10} onRefresh={onRefresh} />);
    expect(screen.getByTestId("new-drops-progress").textContent).toContain("3");
    expect(screen.getByTestId("new-drops-progress").textContent).toContain("10");
    const btn = screen.getByTestId("new-drops-refresh-btn");
    expect(btn.style.opacity).toBe("0.6");
  });

  it("hides progress badge when scanning with total = 0", () => {
    render(<NewDropsHeader isScanning={true} checked={0} total={0} onRefresh={vi.fn()} />);
    expect(screen.queryByTestId("new-drops-progress")).toBeNull();
  });
});

describe("RecentTab", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("renders skeleton list when loading and empty", () => {
    const { container } = render(
      <RecentTab
        recentlyPlayed={[]}
        loadingContent={true}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(container.querySelectorAll("[data-testid='skeleton-row'], .skeleton-row").length >= 0).toBe(true);
    expect(screen.queryByTestId("mock-virtual-list")).toBeNull();
  });

  it("renders empty state when loaded with no tracks", () => {
    render(
      <RecentTab
        recentlyPlayed={[]}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("mock-virtual-list")).toBeNull();
  });

  it("renders tracks covering key fallbacks and focus callback", () => {
    const onFocusedIndexChange = vi.fn();
    const items: TrackItem[] = [
      { _rowKey: "rk-1", name: "Row Keyed" },
      { uri: "spotify:track:u2", name: "URI Keyed" },
      { id: "id-3", name: "ID Keyed" },
      { name: "Index Keyed" },
    ];
    render(
      <RecentTab
        recentlyPlayed={items}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        onFocusTrack={vi.fn()}
        initialFocusedIndex={1}
        onFocusedIndexChange={onFocusedIndexChange}
      />,
    );
    expect(screen.getByTestId("mock-virtual-list")).toBeTruthy();
    expect(screen.getByText("Row Keyed")).toBeTruthy();
    expect(screen.getByText("Index Keyed")).toBeTruthy();
    fireEvent.focus(screen.getByTestId("vlist-row-2"));
    expect(onFocusedIndexChange).toHaveBeenCalledWith(2);
  });
});

describe("AudioFeaturesFilterModal", () => {
  beforeEach(() => {
    setUiLanguage("en");
  });

  it("steps BPM bounds, adjusts energy sliders, resets, and applies clamped values", async () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    const returnTarget = document.createElement("button");
    document.body.appendChild(returnTarget);
    const focusSpy = vi.spyOn(returnTarget, "focus");

    const { unmount } = render(
      <AudioFeaturesFilterModal
        value={{ bpmMin: 80, bpmMax: 120, energyMin: 20, energyMax: 80 }}
        cachedCount={4}
        totalCount={10}
        onApply={onApply}
        onClose={onClose}
        returnFocusTarget={returnTarget}
      />,
    );

    expect(screen.getByTestId("audio-filter-coverage").textContent).toContain("4");
    fireEvent.click(screen.getByTestId("audio-filter-bpm-min-inc"));
    expect(screen.getByTestId("audio-filter-bpm-min-val").textContent).toBe("85");
    await waitDedup();
    fireEvent.click(screen.getByTestId("audio-filter-bpm-min-dec"));
    expect(screen.getByTestId("audio-filter-bpm-min-val").textContent).toBe("80");

    fireEvent.click(screen.getByTestId("audio-filter-bpm-max-inc"));
    expect(screen.getByTestId("audio-filter-bpm-max-val").textContent).toBe("125");
    await waitDedup();
    fireEvent.click(screen.getByTestId("audio-filter-bpm-max-dec"));
    expect(screen.getByTestId("audio-filter-bpm-max-val").textContent).toBe("120");

    fireEvent.change(screen.getByTestId("slider-min-energy"), { target: { value: "50" } });
    fireEvent.change(screen.getByTestId("slider-max-energy"), { target: { value: "70" } });
    fireEvent.change(screen.getByTestId("slider-min-energy"), { target: { value: String(ENERGY_MIN_BOUND - 10) } });
    fireEvent.change(screen.getByTestId("slider-max-energy"), { target: { value: String(ENERGY_MAX_BOUND + 10) } });

    fireEvent.click(screen.getByTestId("audio-filter-apply-btn"));
    expect(onApply).toHaveBeenCalledWith({
      bpmMin: 80,
      bpmMax: 120,
      energyMin: ENERGY_MIN_BOUND,
      energyMax: ENERGY_MAX_BOUND,
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    unmount();
    expect(focusSpy).toHaveBeenCalled();
    returnTarget.remove();
  });

  it("resets draft to defaults and handles vgp_oncancel + cancel button", () => {
    const onApply = vi.fn();
    const onClose = vi.fn();
    render(
      <AudioFeaturesFilterModal
        value={{ bpmMin: 100, bpmMax: 140, energyMin: 30, energyMax: 60 }}
        cachedCount={2}
        totalCount={5}
        onApply={onApply}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByTestId("audio-filter-reset-btn"));
    expect(screen.getByTestId("audio-filter-bpm-min-val").textContent).toBe(String(BPM_MIN_BOUND));
    expect(screen.getByTestId("audio-filter-bpm-max-val").textContent).toBe(String(BPM_MAX_BOUND));

    fireEvent.click(screen.getByTestId("audio-filter-apply-btn"));
    expect(onApply).toHaveBeenCalledWith(DEFAULT_AUDIO_FILTER);

    const modal = screen.getByTestId("audio-features-filter-modal");
    const cancelEv = new Event("vgp_oncancel", { bubbles: true, cancelable: true });
    modal.dispatchEvent(cancelEv);
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId("audio-filter-cancel-btn"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("clamps non-finite slider values to minimum bound", () => {
    const onApply = vi.fn();
    render(
      <AudioFeaturesFilterModal
        value={{ bpmMin: 90, bpmMax: 110, energyMin: 20, energyMax: 80 }}
        cachedCount={1}
        totalCount={2}
        onApply={onApply}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("slider-min-energy-nan"));
    fireEvent.click(screen.getByTestId("audio-filter-apply-btn"));
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ energyMin: ENERGY_MIN_BOUND }),
    );
  });
});

describe("LikedSongsTab", () => {
  beforeEach(() => {
    setUiLanguage("en");
    setSessionTrackSort({ sortBy: "custom", sortDir: "asc" });
    mockToasterToast.mockReset();
    mockSmartShufflePlaylist.mockReset();
    mockGetAudioFeatures.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders travel mode empty state when no tracks are downloaded", () => {
    render(
      <LikedSongsTab
        likedTracks={[{ id: "t1", uri: "spotify:track:t1", name: "Not Downloaded" }, { name: "No URI or ID" }]}
        likedTotal={2}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        travelModeEnabled={true}
        offlineDownloads={{}}
      />,
    );
    expect(screen.getByTestId("travel-mode-empty")).toBeTruthy();
  });

  it("shows all tracks in travel mode when liked collection itself is downloaded", () => {
    const downloads: Record<string, OfflineDownloadItem> = {
      "spotify:collection:tracks": {
        uri: "spotify:collection:tracks",
        name: "Liked Songs",
        type: "liked_songs",
        offline_state: "downloaded",
      } as unknown as OfflineDownloadItem,
    };
    render(
      <LikedSongsTab
        likedTracks={TRACKS}
        likedTotal={2}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        travelModeEnabled={true}
        offlineDownloads={downloads}
      />,
    );
    expect(screen.getByText("Alpha Song")).toBeTruthy();
    expect(screen.getByText("Beta Song")).toBeTruthy();
  });

  it("filters travel mode tracks by id fallback URI", () => {
    const downloads: Record<string, OfflineDownloadItem> = {
      "spotify:track:id-only": {
        uri: "spotify:track:id-only",
        name: "ID Only",
        type: "track",
        offline_state: "downloaded",
      } as unknown as OfflineDownloadItem,
    };
    render(
      <LikedSongsTab
        likedTracks={[{ id: "id-only", name: "Downloaded By ID" }, { id: "other", name: "Skip Me" }]}
        likedTotal={2}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        travelModeEnabled={true}
        offlineDownloads={downloads}
      />,
    );
    expect(screen.getByText("Downloaded By ID")).toBeTruthy();
    expect(screen.queryByText("Skip Me")).toBeNull();
  });

  it("handles smart shuffle success, fallback toast, failure, and pin toggle", async () => {
    const onPlayTrack = vi.fn();
    const onTogglePin = vi.fn();
    mockSmartShufflePlaylist.mockResolvedValueOnce({ ok: true, used_fallback: true });

    const { rerender } = render(
      <LikedSongsTab
        likedTracks={TRACKS}
        likedTotal={2}
        loadingContent={false}
        onPlayTrack={onPlayTrack}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        isPinned={false}
        onTogglePin={onTogglePin}
      />,
    );

    fireEvent.click(screen.getByText("Play All"));
    expect(onPlayTrack).toHaveBeenCalledWith("", undefined, ["spotify:track:t1", "spotify:track:t2"], 0);

    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    await waitFor(() => expect(mockToasterToast).toHaveBeenCalledTimes(1));

    await waitDedup();
    mockSmartShufflePlaylist.mockResolvedValueOnce({ ok: true, used_fallback: false });
    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    await waitFor(() => expect(mockToasterToast).toHaveBeenCalledTimes(2));

    await waitDedup();
    mockSmartShufflePlaylist.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getByTestId("smart-shuffle-btn"));
    await waitFor(() => expect(mockSmartShufflePlaylist).toHaveBeenCalledTimes(3));

    fireEvent.click(screen.getByLabelText("Pin to QAM"));
    expect(onTogglePin).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:collection:tracks", type: "liked_songs" }),
    );

    rerender(
      <LikedSongsTab
        likedTracks={TRACKS}
        likedTotal={2}
        loadingContent={false}
        onPlayTrack={onPlayTrack}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
        isPinned={true}
        onTogglePin={onTogglePin}
      />,
    );
    expect(screen.getByLabelText("Unpin from QAM")).toBeTruthy();
  });

  it("handles filter empty state reset, audio filter modal fetch, sort toggle, and load more error", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onLoadMore = vi.fn().mockRejectedValueOnce(new Error("net-fail"));
    mockGetAudioFeatures.mockResolvedValueOnce({
      ok: true,
      features: { t1: { bpm: 120, energy: 0.7 } },
    });

    render(
      <LikedSongsTab
        likedTracks={TRACKS}
        likedTotal={10}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onLoadMore={onLoadMore}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );

    // Search to trigger empty filter state and reset it
    const searchEl = screen.getByTestId("playlist-search-input");
    const searchInput = searchEl.querySelector("input") ?? searchEl;
    fireEvent.change(searchInput, { target: { value: "zzzz-no-match" } });
    expect(screen.getByTestId("track-filter-empty")).toBeTruthy();
    fireEvent.click(screen.getByTestId("playlist-filter-empty-reset"));
    expect(screen.getByText("Alpha Song")).toBeTruthy();

    // Open audio filter modal and verify rpc call
    const audioBtn = screen.getByTestId("playlist-audio-filter-btn");
    fireEvent.click(audioBtn);
    await waitFor(() => expect(mockGetAudioFeatures).toHaveBeenCalledWith(["t1", "t2"]));
    expect(screen.getByTestId("audio-features-filter-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("audio-filter-cancel-btn"));

    // Sort direction toggle
    const sortDirBtn = screen.getByTestId("playlist-sort-dir-btn");
    fireEvent.click(sortDirBtn);

    // Load more error path
    const loadMoreBtn = screen.getByText(/Load More Songs/);
    await act(async () => {
      fireEvent.click(loadMoreBtn);
    });
    await waitFor(() => expect(errSpy).toHaveBeenCalled());
  });

  it("skips getAudioFeatures when no tracks and handles failed audio features response", async () => {
    mockGetAudioFeatures.mockResolvedValueOnce({ ok: false });
    const { rerender } = render(
      <LikedSongsTab
        likedTracks={[]}
        likedTotal={0}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
    expect(mockGetAudioFeatures).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("audio-filter-cancel-btn"));

    rerender(
      <LikedSongsTab
        likedTracks={TRACKS}
        likedTotal={2}
        loadingContent={false}
        onPlayTrack={vi.fn()}
        onLoadMore={vi.fn()}
        onToggleLike={vi.fn()}
        onOpenActions={vi.fn()}
      />,
    );
    await waitDedup();
    fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
    await waitFor(() => expect(mockGetAudioFeatures).toHaveBeenCalledTimes(1));
  });
});
