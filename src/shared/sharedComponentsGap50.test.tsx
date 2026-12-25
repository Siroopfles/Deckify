import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaylistItem, TrackItem } from "../contracts/types";
import { createDeckyUiMock } from "../test/deckyUiMock";

vi.mock("@decky/ui", () => ({
  ...createDeckyUiMock(),
  NavEntryPositionPreferences: {
    FIRST: 0,
    LAST: 1,
    MAINTAIN_X: 2,
    MAINTAIN_Y: 3,
  },
}));

vi.mock("@decky/api", () => ({
  call: vi.fn(),
  addEventListener: vi.fn(() => Symbol("ev")),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
}));

const mockFetchWithQueueAndCache = vi.fn();

vi.mock("./components/imagePipeline", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./components/imagePipeline")>();
  return {
    ...actual,
    fetchWithQueueAndCache: (...args: unknown[]) => mockFetchWithQueueAndCache(...args),
  };
});

import {
  TrackActionModal,
  getPlaylistAddCounts,
  recordPlaylistAddCount,
} from "./components/TrackActionModal";
import { TrackRowItem } from "./components/TrackRowItem";
import {
  DeckifyImage,
  getInitialDeckifyImageState,
  imgMemoryCache,
} from "./components/DeckifyImage";
import { EqBandFaders, normalizeEqBands } from "./components/EqBandFaders";

function makeTrack(overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id: "t1",
    uri: "spotify:track:t1",
    name: "Midnight",
    artist: "The Synth",
    artist_id: "ar1",
    album: "Neon",
    album_id: "al1",
    duration_ms: 215000,
    is_liked: false,
    _rowKey: "rk-1",
    ...overrides,
  };
}

function makePlaylist(overrides: Partial<PlaylistItem> = {}): PlaylistItem {
  return {
    id: "pl1",
    uri: "spotify:playlist:pl1",
    name: "Road Trip",
    track_count: 10,
    is_editable: true,
    ...overrides,
  };
}

describe("TrackActionModal", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("handles playlist add counts storage safely", () => {
    expect(getPlaylistAddCounts()).toEqual({});
    localStorage.setItem("deckify_playlist_add_counts", "not-json");
    expect(getPlaylistAddCounts()).toEqual({});
    localStorage.setItem("deckify_playlist_add_counts", "[]");
    expect(getPlaylistAddCounts()).toEqual({});
    localStorage.setItem("deckify_playlist_add_counts", JSON.stringify({ p1: 2, p2: -1, p3: "bad" }));
    expect(getPlaylistAddCounts()).toEqual({ p1: 2 });

    recordPlaylistAddCount("");
    recordPlaylistAddCount("p1");
    recordPlaylistAddCount("p4");
    expect(getPlaylistAddCounts()).toEqual({ p1: 3, p4: 1 });
  });

  it("renders music actions, navigation rows, queue and playlist context rows", () => {
    const onClose = vi.fn();
    const onPlayTrack = vi.fn();
    const onAddToQueue = vi.fn();
    const onOpenAddToPlaylist = vi.fn();
    const onStartRadio = vi.fn();
    const onOpenArtist = vi.fn();
    const onOpenAlbum = vi.fn();
    const onRemoveFromPlaylist = vi.fn();
    const onToggleLike = vi.fn();
    const onMoveInQueue = vi.fn();
    const onRemoveFromQueue = vi.fn();
    const onMoveInPlaylist = vi.fn();

    const returnFocus = document.createElement("button");
    document.body.appendChild(returnFocus);

    const { rerender, unmount } = render(
      <TrackActionModal
        actionTrack={makeTrack({ artwork_url: "data:image/png;base64,iVBORw0KGgo=" })}
        activePlaylist={makePlaylist()}
        showAddToPlaylistModal={false}
        allUserPlaylists={[makePlaylist()]}
        mode="queue"
        returnFocusTarget={returnFocus}
        onClose={onClose}
        onPlayTrack={onPlayTrack}
        onAddToQueue={onAddToQueue}
        onOpenAddToPlaylist={onOpenAddToPlaylist}
        onCloseAddToPlaylist={vi.fn()}
        onAddTrackToPlaylist={vi.fn()}
        onStartRadio={onStartRadio}
        onOpenArtist={onOpenArtist}
        onOpenAlbum={onOpenAlbum}
        onRemoveFromPlaylist={onRemoveFromPlaylist}
        onToggleLike={onToggleLike}
        onMoveInQueue={onMoveInQueue}
        onRemoveFromQueue={onRemoveFromQueue}
        onMoveInPlaylist={onMoveInPlaylist}
      />,
    );

    fireEvent.click(screen.getByText("Add to Queue"));
    expect(onAddToQueue).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Start Song Radio"));
    expect(onStartRadio).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(/Go to Artist/));
    expect(onOpenArtist).toHaveBeenCalledWith({ id: "ar1", name: "The Synth" });
    fireEvent.click(screen.getByText("Go to Album"));
    expect(onOpenAlbum).toHaveBeenCalledWith({
      id: "al1",
      name: "Neon",
      artist: "The Synth",
      uri: "spotify:album:al1",
    });
    fireEvent.click(screen.getByText("Move in Queue"));
    expect(onMoveInQueue).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Remove from Queue"));
    expect(onRemoveFromQueue).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Remove from 'Road Trip'"));
    expect(onRemoveFromPlaylist).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Toggle Favorite (Like)"));
    expect(onToggleLike).toHaveBeenCalledWith("t1");

    // Playlists editable mode + spoken episode
    rerender(
      <TrackActionModal
        actionTrack={makeTrack({ uri: "spotify:episode:ep1", name: "Pod Ep" })}
        activePlaylist={makePlaylist()}
        showAddToPlaylistModal={false}
        allUserPlaylists={[makePlaylist()]}
        mode="playlists"
        isEditablePlaylist={true}
        canReorderPlaylist={true}
        onClose={onClose}
        onPlayTrack={onPlayTrack}
        onAddToQueue={onAddToQueue}
        onOpenAddToPlaylist={onOpenAddToPlaylist}
        onCloseAddToPlaylist={vi.fn()}
        onAddTrackToPlaylist={vi.fn()}
        onStartRadio={onStartRadio}
        onOpenArtist={onOpenArtist}
        onOpenAlbum={onOpenAlbum}
        onRemoveFromPlaylist={onRemoveFromPlaylist}
        onToggleLike={onToggleLike}
        onMoveInPlaylist={onMoveInPlaylist}
      />,
    );

    expect(screen.getByText("Play Episode")).toBeTruthy();
    expect(screen.getByText(/Go to Show/)).toBeTruthy();
    expect(screen.queryByText("Start Song Radio")).toBeNull();
    fireEvent.click(screen.getByText("Move Track"));
    expect(onMoveInPlaylist).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Remove from Playlist"));
    expect(onRemoveFromPlaylist).toHaveBeenCalledTimes(2);

    unmount();
    document.body.removeChild(returnFocus);
  });

  it("handles playlist picker filtering, empty states, and inline create form", async () => {
    const onCreatePlaylistWithTrack = vi.fn().mockResolvedValue(undefined);
    const onCloseAddToPlaylist = vi.fn();
    const onAddTrackToPlaylist = vi.fn();
    recordPlaylistAddCount("pl2");

    render(
      <TrackActionModal
        actionTrack={makeTrack()}
        activePlaylist={null}
        showAddToPlaylistModal={true}
        allUserPlaylists={[
          makePlaylist({ id: "pl1", name: "Alpha" }),
          makePlaylist({ id: "pl2", name: "Beta" }),
          makePlaylist({ id: "pl3", name: "ReadOnly", is_editable: false }),
        ]}
        onClose={vi.fn()}
        onPlayTrack={vi.fn()}
        onAddToQueue={vi.fn()}
        onOpenAddToPlaylist={vi.fn()}
        onCloseAddToPlaylist={onCloseAddToPlaylist}
        onAddTrackToPlaylist={onAddTrackToPlaylist}
        onStartRadio={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onToggleLike={vi.fn()}
        onCreatePlaylistWithTrack={onCreatePlaylistWithTrack}
      />,
    );

    fireEvent.click(screen.getByText("Beta"));
    expect(onAddTrackToPlaylist).toHaveBeenCalledWith("pl2", "Beta");

    const search = screen.getByLabelText("Search playlists");
    fireEvent.change(search, { target: { value: "zzzz" } });
    expect(screen.getByText(/No editable playlists match "zzzz"/)).toBeTruthy();

    fireEvent.click(screen.getByText("+ New Playlist with Track"));
    fireEvent.click(screen.getByText("Create & Add"));
    expect(screen.getByText(/Playlist name cannot be empty/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Playlist Name"), { target: { value: "My Mix" } });
    fireEvent.change(screen.getByLabelText("Description (Optional)"), { target: { value: "Chill" } });
    await new Promise((resolve) => setTimeout(resolve, 90));
    fireEvent.click(screen.getByText("Create & Add"));

    await waitFor(() => {
      expect(onCreatePlaylistWithTrack).toHaveBeenCalledWith("My Mix", "Chill", "spotify:track:t1");
    });
    expect(onCloseAddToPlaylist).toHaveBeenCalledTimes(1);
  });
});

describe("TrackRowItem", () => {
  it("handles normal, reorder/remove, liked, grabbed, and active-grab states", () => {
    vi.useFakeTimers();
    const onPlayTrack = vi.fn();
    const onToggleLike = vi.fn();
    const onOpenActions = vi.fn();
    const onFocus = vi.fn();
    const onCommitGrab = vi.fn();
    const onGrabTrack = vi.fn();
    const onRemoveTrack = vi.fn();

    const track = makeTrack({ artwork_url: "data:image/png;base64,iVBORw0KGgo=", is_liked: true });
    const { container, rerender } = render(
      <TrackRowItem
        track={track}
        index={0}
        contextUri="spotify:playlist:1"
        allTracks={[track]}
        canReorder={true}
        canRemove={true}
        onPlayTrack={onPlayTrack}
        onToggleLike={onToggleLike}
        onOpenActions={onOpenActions}
        onFocus={onFocus}
        onGrabTrack={onGrabTrack}
        onRemoveTrack={onRemoveTrack}
      />,
    );

    const row = container.querySelector('[data-deckify-list-item="true"]') as HTMLElement;
    vi.advanceTimersByTime(100);
    fireEvent.click(row);
    expect(onPlayTrack).toHaveBeenCalledWith("spotify:track:t1", "spotify:playlist:1", ["spotify:track:t1"], 0);
    fireEvent.contextMenu(row);
    expect(onOpenActions).toHaveBeenCalledWith(track);
    fireEvent.focus(row);
    expect(onFocus).toHaveBeenCalledWith(track);

    vi.advanceTimersByTime(100);
    fireEvent.click(screen.getByTestId("track-row-more-actions"));
    expect(onOpenActions).toHaveBeenCalledTimes(2);

    const buttons = container.querySelectorAll('[aria-label]');
    expect(buttons.length).toBeGreaterThanOrEqual(4);
    for (const el of Array.from(buttons)) {
      vi.advanceTimersByTime(100);
      fireEvent.click(el);
    }
    expect(onToggleLike).toHaveBeenCalledWith("t1");
    expect(onGrabTrack).toHaveBeenCalledWith(track);
    expect(onRemoveTrack).toHaveBeenCalledWith(track, 0);

    // Grabbed + hasActiveGrab
    rerender(
      <TrackRowItem
        track={makeTrack({ is_liked: false, artwork_url: undefined, image_url: undefined })}
        index={1}
        isGrabbed={true}
        hasActiveGrab={true}
        onPlayTrack={onPlayTrack}
        onToggleLike={onToggleLike}
        onOpenActions={onOpenActions}
        onCommitGrab={onCommitGrab}
        onGrabTrack={onGrabTrack}
      />,
    );

    const grabbedRow = container.querySelector('[data-deckify-list-item="true"]') as HTMLElement;
    vi.advanceTimersByTime(100);
    fireEvent.click(grabbedRow);
    expect(onCommitGrab).toHaveBeenCalledTimes(1);

    // Grabbed without onCommitGrab falls back to onGrabTrack
    rerender(
      <TrackRowItem
        track={makeTrack({ is_liked: false })}
        index={1}
        isGrabbed={false}
        hasActiveGrab={true}
        onPlayTrack={onPlayTrack}
        onToggleLike={onToggleLike}
        onOpenActions={onOpenActions}
        onGrabTrack={onGrabTrack}
      />,
    );
    const otherRow = container.querySelector('[data-deckify-list-item="true"]') as HTMLElement;
    vi.advanceTimersByTime(100);
    fireEvent.click(otherRow);
    expect(onGrabTrack).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe("DeckifyImage", () => {
  beforeEach(() => {
    imgMemoryCache.clear();
    mockFetchWithQueueAndCache.mockReset();
  });

  it("computes initial image states safely", () => {
    expect(getInitialDeckifyImageState(null)).toEqual({ forSrc: null, dataUrl: null, isLoading: false });
    expect(getInitialDeckifyImageState("data:image/png;base64,abc")).toEqual({
      forSrc: "data:image/png;base64,abc",
      dataUrl: "data:image/png;base64,abc",
      isLoading: false,
    });
    expect(getInitialDeckifyImageState("javascript:alert(1)")).toEqual({
      forSrc: "javascript:alert(1)",
      dataUrl: null,
      isLoading: false,
    });
    const url = "https://i.scdn.co/image/test1";
    expect(getInitialDeckifyImageState(url)).toEqual({ forSrc: url, dataUrl: null, isLoading: true });
    imgMemoryCache.set(url, "data:image/jpeg;base64,cached");
    expect(getInitialDeckifyImageState(url)).toEqual({
      forSrc: url,
      dataUrl: "data:image/jpeg;base64,cached",
      isLoading: false,
    });
  });

  it("renders direct image, handles onError, fetches uncached, and renders fallback", async () => {
    const { container, rerender } = render(
      <DeckifyImage src="data:image/png;base64,abc" alt="cover" width={40} height={40} />,
    );
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img).toBeTruthy();
    fireEvent.error(img);
    expect(container.querySelector("img")).toBeNull();

    // Custom fallback for unsafe/empty src
    rerender(<DeckifyImage src={null} width="100%" height={40} fallback={<span>FB</span>} />);
    expect(screen.getByText("FB")).toBeTruthy();

    // Uncached fetch success
    mockFetchWithQueueAndCache.mockResolvedValueOnce("data:image/png;base64,fetched");
    rerender(<DeckifyImage src="https://i.scdn.co/image/new1" width={32} height={32} />);
    await waitFor(() => {
      expect(container.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,fetched");
    });

    // Uncached fetch error falls back to default icon
    mockFetchWithQueueAndCache.mockRejectedValueOnce(new Error("404"));
    rerender(<DeckifyImage src="https://i.scdn.co/image/new2" width={32} height={32} />);
    await waitFor(() => {
      expect(container.querySelector("svg")).toBeTruthy();
    });
  });
});

describe("EqBandFaders", () => {
  it("normalizes eq bands properly", () => {
    expect(normalizeEqBands(undefined)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const res = normalizeEqBands([15, -20, 1.3, Number.NaN, 2.7]);
    expect(res[0]).toBe(12);
    expect(res[1]).toBe(-12);
    expect(res[2]).toBe(1.5);
    expect(res[3]).toBe(0);
    expect(res[4]).toBe(2.5);
    expect(res).toHaveLength(10);
  });

  it("renders 10 bands and handles +/- and pointer slider changes", () => {
    const onBandChange = vi.fn();
    render(<EqBandFaders bands={[0, 3, -4, 0, 0, 0, 0, 0, 0, 0]} onBandChange={onBandChange} />);

    fireEvent.click(screen.getByLabelText("Increase 31 Hz"));
    expect(onBandChange).toHaveBeenCalledWith(0, 0.5);
    fireEvent.click(screen.getByLabelText("Decrease 62 Hz"));
    expect(onBandChange).toHaveBeenCalledWith(1, 2.5);

    const slider = screen.getByRole("slider", { name: "125 Hz" });
    slider.getBoundingClientRect = () => ({
      top: 0,
      bottom: 100,
      left: 0,
      right: 24,
      width: 24,
      height: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(slider, { clientY: 25, pointerId: 1 });
    expect(onBandChange).toHaveBeenCalledWith(2, 6);
    fireEvent.pointerMove(slider, { clientY: 75, buttons: 1 });
    expect(onBandChange).toHaveBeenCalledWith(2, -6);
    fireEvent.pointerMove(slider, { clientY: 10, buttons: 0 });
    expect(onBandChange).toHaveBeenCalledTimes(4);

    // Zero-height rect is ignored safely
    slider.getBoundingClientRect = () => ({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.pointerDown(slider, { clientY: 50, pointerId: 1 });
    expect(onBandChange).toHaveBeenCalledTimes(4);
  });
});
