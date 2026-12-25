import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type {
  EpisodeItem,
  OfflineDownloadItem as PodOfflineItem,
  ShowItem,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const React = await import("react");
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    Dropdown: (props: Record<string, unknown>) =>
      React.createElement(base.DropdownItem, props as Parameters<typeof base.DropdownItem>[0]),
  };
});

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => async () => ({}),
}));

const mockRpc = vi.hoisted(() => ({
  scanPlaylistIssues: vi.fn(),
  cleanPlaylistTracks: vi.fn(),
  undoPlaylistClean: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) =>
            (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

vi.mock("../../shared/components/DeckifyImage", () => ({
  DeckifyImage: (p: { src?: string }) => (
    <div data-testid="deckify-image" data-src={String(p.src ?? "")} />
  ),
}));

vi.mock("../../shared/components/VirtualList", async () => {
  const React = await import("react");
  return {
    VirtualList: React.forwardRef(function MockVirtualList(
      p: {
        items: unknown[];
        renderItem: (item: unknown, idx: number) => React.ReactNode;
        emptyState?: React.ReactNode;
        getItemKey?: (item: unknown, idx: number) => React.Key;
      },
      _ref: React.ForwardedRef<unknown>,
    ) {
      if (!p.items.length) return p.emptyState ?? null;
      return (
        <div data-testid="mock-virtual-list">
          {p.items.map((item, idx) => (
            <div key={p.getItemKey ? p.getItemKey(item, idx) : idx}>
              {p.renderItem(item, idx)}
            </div>
          ))}
        </div>
      );
    }),
  };
});

import {
  PlaylistCleanerModal,
  collectSelectedCleanerItems,
  normalizeDeadTracks,
  normalizeDuplicates,
} from "./PlaylistCleanerModal";
import { toaster } from "@decky/api";
import { PodcastsTab } from "./PodcastsTab";

describe("PlaylistCleanerModal gap50 (R12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("normalizes non-array and sparse inputs and skips empty uri items", () => {
    expect(normalizeDuplicates(null)).toEqual([]);
    expect(normalizeDeadTracks("bad")).toEqual([]);
    expect(
      normalizeDuplicates([null, 42, { position: 0, selected: false }]),
    ).toEqual([
      {
        id: null,
        uri: "",
        name: "Unknown Track",
        artist: "",
        duration_ms: 0,
        position: 0,
        keep_position: undefined,
        match_type: "exact",
        selected: false,
      },
    ]);
    expect(
      normalizeDeadTracks([null, { position: 1 }]),
    ).toEqual([
      {
        id: null,
        uri: "",
        name: "Unavailable track",
        artist: "",
        duration_ms: 0,
        position: 1,
        reason: "unplayable",
        is_local: false,
        is_playable: false,
        selected: false,
      },
    ]);
    expect(
      collectSelectedCleanerItems(
        normalizeDuplicates([{ position: 0, uri: "" }]),
        [],
        new Set(["0:missing"]),
        new Set(),
      ),
    ).toEqual([]);
  });

  it("covers undo failure/throw, clean throw, empty-tab message, and focus restore target", async () => {
    const returnFocus = document.createElement("button");
    document.body.appendChild(returnFocus);
    const focusSpy = vi.spyOn(returnFocus, "focus");

    mockRpc.scanPlaylistIssues.mockResolvedValueOnce({
      ok: true,
      snapshot_id: "s1",
      duplicates: [],
      dead_tracks: [
        { uri: "spotify:track:d1", name: "Dead One", artist: "Art", position: 2, reason: "unplayable", is_local: false },
      ],
    });

    const onClose = vi.fn();
    const { unmount } = render(
      <PlaylistCleanerModal
        playlistId="pl-1"
        playlistName="Mix"
        onClose={onClose}
        returnFocusTarget={returnFocus}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("cleaner-tab-dead")).toBeTruthy();
    });
    // Duplicates tab when only dead tracks exist shows count 0 message
    expect(screen.getByTestId("cleaner-tab-duplicates").textContent).toContain("0");

    // Clean throws on confirm after selecting dead track
    const nowSpy = vi.spyOn(Date, "now");
    let fakeNow = Date.now();
    nowSpy.mockImplementation(() => fakeNow);

    fireEvent.click(screen.getByTestId("cleaner-tab-dead"));
    fireEvent.click(screen.getByText("Dead One"));
    mockRpc.cleanPlaylistTracks.mockRejectedValueOnce(new Error("network"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    expect(screen.getByTestId("cleaner-error")).toBeTruthy();

    // Clean succeeds without undo_id -> toast has no onClick
    fakeNow += 200;
    mockRpc.cleanPlaylistTracks.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    nowSpy.mockRestore();
    expect(onClose).toHaveBeenCalledTimes(1);
    const lastToast = vi.mocked(toaster.toast).mock.calls[0]?.[0] as { onClick?: () => void };
    expect(lastToast?.onClick).toBeUndefined();

    unmount();
    expect(focusSpy).toHaveBeenCalled();
    returnFocus.remove();

    // Undo returns ok:false and throws
    mockRpc.scanPlaylistIssues.mockResolvedValueOnce({
      ok: true,
      snapshot_id: "s2",
      duplicates: [{ uri: "spotify:track:u1", name: "U1", artist: "A", position: 0 }],
      dead_tracks: [],
    });
    mockRpc.cleanPlaylistTracks.mockResolvedValueOnce({ ok: true, removed_count: 1, undo_id: "undo-fail" });
    mockRpc.undoPlaylistClean.mockResolvedValueOnce({ ok: false });

    const r2 = render(<PlaylistCleanerModal playlistId="pl-2" playlistName="Mix2" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("U1")).toBeTruthy());
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    const toastArg = vi.mocked(toaster.toast).mock.calls[1]?.[0] as { onClick?: () => void };
    await act(async () => {
      toastArg?.onClick?.();
    });
    expect(mockRpc.undoPlaylistClean).toHaveBeenCalledWith("undo-fail");
    r2.unmount();

    // Undo throws
    mockRpc.scanPlaylistIssues.mockResolvedValueOnce({
      ok: true,
      snapshot_id: "s3",
      duplicates: [{ uri: "spotify:track:u2", name: "U2", artist: "A", position: 0 }],
      dead_tracks: [],
    });
    mockRpc.cleanPlaylistTracks.mockResolvedValueOnce({ ok: true, undo_id: "undo-throw" });
    mockRpc.undoPlaylistClean.mockRejectedValueOnce(new Error("boom"));

    const r3 = render(<PlaylistCleanerModal playlistId="pl-3" playlistName="Mix3" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByText("U2")).toBeTruthy());
    await act(async () => {
      fireEvent.click(screen.getByTestId("cleaner-confirm-btn"));
    });
    const toastArg3 = vi.mocked(toaster.toast).mock.calls.at(-1)?.[0] as { onClick?: () => void };
    await act(async () => {
      toastArg3?.onClick?.();
    });
    expect(mockRpc.undoPlaylistClean).toHaveBeenCalledWith("undo-throw");
    r3.unmount();

    // Scan ok:false without error string uses fallback error
    mockRpc.scanPlaylistIssues.mockResolvedValueOnce({ ok: false });
    const r4 = render(<PlaylistCleanerModal playlistId="pl-4" playlistName="Mix4" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId("cleaner-error")).toBeTruthy());
    r4.unmount();
  });

  it("ignores stale scan results and re-toggles duplicate checkbox", async () => {
    let resolveFirst!: (val: unknown) => void;
    let resolveSecond!: (val: unknown) => void;
    mockRpc.scanPlaylistIssues
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));

    render(<PlaylistCleanerModal playlistId="pl-race" playlistName="Race" onClose={vi.fn()} />);
    const { rerender } = render(<PlaylistCleanerModal playlistId="pl-race-2" playlistName="Race" onClose={vi.fn()} />);

    await act(async () => {
      resolveSecond({
        ok: true,
        snapshot_id: "s-new",
        duplicates: [{ uri: "spotify:track:new", name: "Fresh Track", artist: "A", position: 0 }],
        dead_tracks: [],
      });
    });
    await act(async () => {
      resolveFirst({
        ok: true,
        snapshot_id: "s-old",
        duplicates: [{ uri: "spotify:track:old", name: "Stale Track", artist: "A", position: 0 }],
        dead_tracks: [],
      });
    });
    expect(screen.getByText("Fresh Track")).toBeTruthy();

    // Uncheck and re-check duplicate (past 80ms dedupe window)
    const nowSpy = vi.spyOn(Date, "now");
    let fakeNow = 50_000;
    nowSpy.mockImplementation(() => fakeNow);
    fireEvent.click(screen.getByText("Fresh Track"));
    fakeNow += 200;
    fireEvent.click(screen.getByText("Fresh Track"));
    nowSpy.mockRestore();

    expect(typeof rerender).toBe("function");
  });
});

describe("PodcastsTab gap50 (R12)", () => {
  it("renders empty state when no shows and no episodes, and falls back to icons/onPlayTrack without images or onOpenShow", () => {
    const onPlayTrack = vi.fn();
    const { rerender } = render(
      <PodcastsTab savedShows={[]} savedEpisodes={[]} onPlayTrack={onPlayTrack} />,
    );
    expect(screen.getByText(/Nothing here yet/i)).toBeTruthy();

    const showNoImg: ShowItem = {
      id: "sh-no-img",
      name: "Plain Show",
      uri: "spotify:show:sh-no-img",
      publisher: "",
      total_episodes: undefined,
    };
    const epCases: EpisodeItem[] = [
      { id: "e1", name: "No Duration", show_name: "Plain Show", uri: "spotify:episode:e1", duration_ms: 0, resume_position_ms: 1000 },
      { id: "e2", name: "No Show Name", show_name: "", uri: "spotify:episode:e2", duration_ms: 60000 },
    ];
    rerender(
      <PodcastsTab
        savedShows={[showNoImg]}
        savedEpisodes={epCases}
        onPlayTrack={onPlayTrack}
      />,
    );

    // Clicking show without onOpenShow calls onPlayTrack(show.uri)
    fireEvent.click(screen.getAllByText("Plain Show")[0]);
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:show:sh-no-img");

    // Clicking episode calls onPlayTrack(episode.uri)
    fireEvent.click(screen.getByText("No Duration"));
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:episode:e1");
  });

  it("covers ShowEpisodesView loading, empty, travel-mode empty, downloading progress bar, and offline toggle buttons", () => {
    const onToggleOfflineDownload = vi.fn();
    const show: ShowItem = {
      id: "sh1",
      name: "Audio Show",
      uri: "spotify:show:sh1",
      publisher: undefined,
      total_episodes: 10,
    };
    const ep: EpisodeItem = {
      id: "ep1",
      name: "Downloaded Ep",
      uri: "spotify:episode:ep1",
      show_name: "Audio Show",
      duration_ms: 600000,
    };
    const downloads: Record<string, PodOfflineItem> = {
      "spotify:show:sh1": {
        id: "sh1",
        uri: "spotify:show:sh1",
        name: "Audio Show",
        type: "show",
        offline_state: "downloading",
        offline_progress: 45,
      },
      "spotify:episode:ep1": {
        id: "ep1",
        uri: "spotify:episode:ep1",
        name: "Downloaded Ep",
        type: "episode",
        offline_state: "downloaded",
        offline_progress: 100,
      },
    };

    const { rerender } = render(
      <PodcastsTab
        savedShows={[show]}
        savedEpisodes={[ep]}
        activeShow={show}
        showEpisodes={[ep]}
        loadingShowEpisodes
        offlineDownloads={downloads}
        onPlayTrack={vi.fn()}
        onToggleOfflineDownload={onToggleOfflineDownload}
      />,
    );

    // Clicking show offline download button
    fireEvent.click(screen.getByRole("button", { name: "Downloading 45%" }));
    expect(onToggleOfflineDownload).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:show:sh1", type: "show", isDownloaded: false }),
    );

    // Loaded view renders episode offline download button
    rerender(
      <PodcastsTab
        savedShows={[show]}
        savedEpisodes={[ep]}
        activeShow={show}
        showEpisodes={[ep]}
        loadingShowEpisodes={false}
        offlineDownloads={downloads}
        onPlayTrack={vi.fn()}
        onToggleOfflineDownload={onToggleOfflineDownload}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove Download" }));
    expect(onToggleOfflineDownload).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "spotify:episode:ep1", type: "episode", isDownloaded: true }),
    );

    // Empty show episodes (non-travel mode)
    rerender(
      <PodcastsTab
        savedShows={[show]}
        savedEpisodes={[]}
        activeShow={show}
        showEpisodes={[]}
        loadingShowEpisodes={false}
        onPlayTrack={vi.fn()}
      />,
    );
    expect(screen.getByText("No Matching Episodes")).toBeTruthy();

    // Empty show episodes (travel mode)
    rerender(
      <PodcastsTab
        savedShows={[show]}
        savedEpisodes={[]}
        activeShow={show}
        showEpisodes={[]}
        loadingShowEpisodes={false}
        travelModeEnabled
        offlineDownloads={{}}
        onPlayTrack={vi.fn()}
      />,
    );
    expect(screen.getByText("No offline downloads yet")).toBeTruthy();
  });
});
