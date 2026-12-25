import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaylistItem, TrackItem } from "../contracts/types";
import { setUiLanguage } from "../i18n";
import { createDeckyUiMock } from "../test/deckyUiMock";

vi.mock("@decky/ui", () => ({
  ...createDeckyUiMock(),
  Dropdown: ({
    rgOptions,
    selectedOption,
    onChange,
  }: {
    rgOptions: Array<{ data: string; label: string }>;
    selectedOption: string;
    onChange?: (opt: { data: string; label: string }) => void;
  }) => (
    <select
      aria-label="sort-dropdown"
      value={selectedOption}
      onChange={(e) => {
        const found = rgOptions.find((o) => o.data === e.target.value);
        if (found) onChange?.(found);
      }}
    >
      {rgOptions.map((o) => (
        <option key={o.data} value={o.data}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn(() => Symbol("ev")),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
}));

import {
  MAX_CLOCK_DELTA_MS,
  PlaybackClockController,
  getScrubStepMs,
  useClockPosition,
  usePlaybackClock,
  usePlaybackClockController,
} from "./hooks/usePlaybackClock";
import {
  BPM_MAX_BOUND,
  BPM_MIN_BOUND,
  DEFAULT_AUDIO_FILTER,
  ENERGY_MAX_BOUND,
  ENERGY_MIN_BOUND,
  TrackFilterSortBar,
  extractTrackId,
  filterAndSortTracks,
  getSessionTrackSort,
  isAudioFilterActive,
  resetSessionTrackSort,
  setSessionTrackSort,
} from "./components/TrackFilterSortBar";
import {
  TrackActionModal,
  getPlaylistAddCounts,
  recordPlaylistAddCount,
} from "./components/TrackActionModal";

function makeTrack(overrides: Partial<TrackItem> = {}): TrackItem {
  return {
    id: "t1",
    uri: "spotify:track:t1",
    name: "Midnight Drive",
    artist: "Synthwave",
    artist_id: "ar1",
    album: "Neon Nights",
    album_id: "al1",
    duration_ms: 200000,
    is_liked: false,
    added_at: "2026-01-10T00:00:00Z",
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

describe("sharedR13Gap50B: usePlaybackClock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers PlaybackClockController speed normalization, duration<=0, scrub/suspend, and async seek errors", async () => {
    expect(getScrubStepMs(1000)).toBe(5000);
    expect(getScrubStepMs(5 * 60 * 1000)).toBe(10000);
    expect(getScrubStepMs(31 * 60 * 1000)).toBe(30000);

    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    const onSeekCommit = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("rejected"))
      .mockImplementationOnce(() => { throw new Error("sync throw"); });

    const ctrl = new PlaybackClockController({
      serverPositionMs: 2000,
      isPlaying: true,
      durationMs: 0,
      trackId: "t1",
      playbackSpeed: -2,
      tickIntervalMs: 100,
      debounceSeekMs: 200,
      onSeekCommit,
    });
    const listener = vi.fn();
    ctrl.subscribe(listener);

    // Scrub twice cancels previous timer
    ctrl.scrubTo(5000);
    ctrl.scrubDelta(3000);
    expect(ctrl.positionMs).toBe(8000);

    // Speed & playState changes while scrubbing do not overwrite scrub position
    ctrl.updateOptions({
      serverPositionMs: 0,
      isPlaying: false,
      durationMs: 0,
      trackId: "t1",
      playbackSpeed: Number.NaN,
      tickIntervalMs: 100,
      onSeekCommit,
    });
    expect(ctrl.positionMs).toBe(8000);

    // Tick while scrubbing does not notify
    const callsBeforeTick = listener.mock.calls.length;
    vi.advanceTimersByTime(120);
    expect(listener.mock.calls.length).toBe(callsBeforeTick);

    // Suspend jump while scrubbing resets scrub state and notifies
    vi.advanceTimersByTime(MAX_CLOCK_DELTA_MS + 500);
    expect(ctrl.getInterpolatedPosition()).toBeGreaterThanOrEqual(0);
    expect(ctrl.isCurrentlyScrubbing).toBe(false);

    // Commit seek: resolved promise
    ctrl.seekImmediate(12000);
    await Promise.resolve();
    expect(onSeekCommit).toHaveBeenCalledWith(12000);

    // Commit seek: rejected promise
    ctrl.seekImmediate(13000);
    await Promise.resolve();
    await Promise.resolve();

    // Commit seek: synchronous throw
    ctrl.seekImmediate(14000);
    expect(debugSpy).toHaveBeenCalled();

    // Change tickIntervalMs while playing restarts ticker
    ctrl.updateOptions({
      serverPositionMs: 14000,
      isPlaying: true,
      durationMs: 0,
      trackId: "t2",
      playbackSpeed: 1.5,
      tickIntervalMs: 50,
      onSeekCommit,
    });
    vi.advanceTimersByTime(60);

    // Destroy with pending seekTimer and tickTimer
    ctrl.scrubTo(15000);
    ctrl.destroy();
    debugSpy.mockRestore();
  });

  it("covers usePlaybackClockController and useClockPosition with null/valid clocks", () => {
    const onSeekCommit = vi.fn();
    const { result, rerender, unmount } = renderHook(
      ({ isPlaying, pos }) => {
        const clock = usePlaybackClockController({
          serverPositionMs: pos,
          isPlaying,
          durationMs: 100000,
          trackId: "t1",
          onSeekCommit,
        });
        const leafPos = useClockPosition(clock, 0);
        return { clock, leafPos };
      },
      { initialProps: { isPlaying: true, pos: 1000 } },
    );

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current.leafPos).toBeGreaterThanOrEqual(1000);

    rerender({ isPlaying: false, pos: 5000 });
    expect(result.current.clock.positionMs).toBe(5000);
    unmount();

    const { result: nullResult } = renderHook(() => useClockPosition(null, 321));
    expect(nullResult.current).toBe(321);
  });

  it("covers usePlaybackClock hook syncing, speed change, suspend jump, scrub, and seekImmediate", async () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    const onSeekCommit = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("fail"))
      .mockImplementationOnce(() => { throw new Error("throw"); });

    const { result, rerender, unmount } = renderHook(
      (props: { pos: number; playing: boolean; trackId: string; speed: number }) =>
        usePlaybackClock({
          serverPositionMs: props.pos,
          isPlaying: props.playing,
          durationMs: 120000,
          trackId: props.trackId,
          playbackSpeed: props.speed,
          tickIntervalMs: 100,
          debounceSeekMs: 200,
          onSeekCommit,
        }),
      { initialProps: { pos: 1000, playing: true, trackId: "a", speed: 1 } },
    );

    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(result.current.positionMs).toBeGreaterThan(1000);

    // Speed change while not scrubbing
    rerender({ pos: 1000, playing: true, trackId: "a", speed: 2 });
    // Scrub & scrubDelta while scrubbing
    act(() => {
      result.current.scrubDelta(5000);
      result.current.scrubDelta(2000);
    });
    expect(result.current.isScrubbing).toBe(true);

    // Speed change while scrubbing
    rerender({ pos: 1000, playing: true, trackId: "a", speed: 1.5 });

    // Track change while scrubbing cancels pending timer and resets scrub state
    rerender({ pos: 3000, playing: true, trackId: "b", speed: 1.5 });
    expect(result.current.isScrubbing).toBe(false);
    expect(result.current.positionMs).toBe(3000);

    // Suspend jump triggers reset in getInterpolatedPosition and sync
    act(() => {
      vi.advanceTimersByTime(MAX_CLOCK_DELTA_MS + 500);
    });
    rerender({ pos: 4000, playing: false, trackId: "b", speed: 1.5 });
    expect(result.current.positionMs).toBe(4000);

    // Debounced commit (resolved promise)
    act(() => {
      result.current.scrubTo(10000);
      vi.advanceTimersByTime(220);
    });
    await Promise.resolve();
    expect(onSeekCommit).toHaveBeenCalledWith(10000);

    // seekImmediate cancels pending scrub timer (rejected promise)
    act(() => {
      result.current.scrubTo(15000);
      result.current.seekImmediate(20000);
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(onSeekCommit).toHaveBeenCalledWith(20000);

    // seekImmediate sync throw
    act(() => {
      result.current.seekImmediate(25000);
    });
    expect(debugSpy).toHaveBeenCalled();

    // Unmount with pending scrub timer
    act(() => {
      result.current.scrubTo(30000);
    });
    unmount();
    debugSpy.mockRestore();
  });
});

describe("sharedR13Gap50B: TrackFilterSortBar", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setUiLanguage("en");
    resetSessionTrackSort();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("handles session sort helpers, isAudioFilterActive, extractTrackId, and filterAndSortTracks", () => {
    expect(getSessionTrackSort()).toEqual({ sortBy: "custom", sortDir: "asc" });
    expect(setSessionTrackSort({ sortBy: "artist" })).toEqual({ sortBy: "artist", sortDir: "asc" });
    expect(setSessionTrackSort({ sortDir: "desc" })).toEqual({ sortBy: "artist", sortDir: "desc" });
    expect(setSessionTrackSort({})).toEqual({ sortBy: "artist", sortDir: "desc" });
    resetSessionTrackSort();
    expect(getSessionTrackSort()).toEqual({ sortBy: "custom", sortDir: "asc" });

    expect(isAudioFilterActive(null)).toBe(false);
    expect(isAudioFilterActive(DEFAULT_AUDIO_FILTER)).toBe(false);
    expect(isAudioFilterActive({ ...DEFAULT_AUDIO_FILTER, bpmMin: BPM_MIN_BOUND + 1 })).toBe(true);
    expect(isAudioFilterActive({ ...DEFAULT_AUDIO_FILTER, bpmMax: BPM_MAX_BOUND - 1 })).toBe(true);
    expect(isAudioFilterActive({ ...DEFAULT_AUDIO_FILTER, energyMin: ENERGY_MIN_BOUND + 1 })).toBe(true);
    expect(isAudioFilterActive({ ...DEFAULT_AUDIO_FILTER, energyMax: ENERGY_MAX_BOUND - 1 })).toBe(true);

    expect(extractTrackId({ id: "abc", uri: "spotify:track:xyz" })).toBe("abc");
    expect(extractTrackId({ id: "  ", uri: "spotify:track:xyz" })).toBe("xyz");
    expect(extractTrackId({ id: "", uri: "spotify:episode:ep1" })).toBe("");

    const tracks: TrackItem[] = [
      makeTrack({ id: "1", name: "Beta", artist: "Zed", album: "One", duration_ms: 200000, is_liked: true, added_at: "2026-01-02T00:00:00Z" }),
      makeTrack({ id: "2", name: "Alpha", artist: "Amy", album: "Two", duration_ms: 100000, is_liked: false, added_at: "bad-date" }),
      makeTrack({ id: "3", name: "Alpha", artist: "Amy", album: "Space", duration_ms: 100000, is_liked: true, added_at: undefined }),
      makeTrack({ id: "", uri: "spotify:episode:ep1", name: "Pod", artist: "Host", album: "Show", duration_ms: 300000, is_liked: true }),
    ];

    expect(filterAndSortTracks(tracks)).toHaveLength(4);
    expect(filterAndSortTracks(tracks, { metaFilter: "liked" })).toHaveLength(3);
    expect(filterAndSortTracks(tracks, { query: "space" }).map((t) => t.id)).toEqual(["3"]);
    expect(filterAndSortTracks(tracks, { sortBy: "title", sortDir: "asc" }).map((t) => t.id)).toEqual(["2", "3", "1", ""]);
    expect(filterAndSortTracks(tracks, { sortBy: "artist", sortDir: "desc" }).map((t) => t.id)).toEqual(["1", "", "2", "3"]);
    expect(filterAndSortTracks(tracks, { sortBy: "duration", sortDir: "asc" }).map((t) => t.id)).toEqual(["2", "3", "1", ""]);
    // Track "" inherits default added_at (2026-01-10) so it sorts newest in desc order
    expect(filterAndSortTracks(tracks, { sortBy: "added_at", sortDir: "desc" }).map((t) => t.id)).toEqual(["", "1", "2", "3"]);

    // Audio filter with BPM-only, energy-only, fraction vs integer energy, NaN/missing features
    const featuresById = {
      "1": { bpm: 120, energy: 0.75 },
      "2": { bpm: 180, energy: 90 },
      "3": { bpm: Number.NaN, energy: null },
    };
    expect(
      filterAndSortTracks(tracks, {
        audioFilter: { ...DEFAULT_AUDIO_FILTER, bpmMin: 100, bpmMax: 150 },
        featuresById,
      }).map((t) => t.id),
    ).toEqual(["1"]);
    expect(
      filterAndSortTracks(tracks, {
        audioFilter: { ...DEFAULT_AUDIO_FILTER, energyMin: 80, energyMax: 100 },
        featuresById,
      }).map((t) => t.id),
    ).toEqual(["2"]);
  });

  it("renders TrackFilterSortBar controls, search clear, sort dir toggle, and audio filter dot", () => {
    const onQueryChange = vi.fn();
    const onSortByChange = vi.fn();
    const onSortDirToggle = vi.fn();
    const onOpenAudioFilter = vi.fn();

    const { rerender } = render(
      <TrackFilterSortBar
        query=""
        onQueryChange={onQueryChange}
        sortBy="custom"
        sortDir="asc"
        onSortByChange={onSortByChange}
        onSortDirToggle={onSortDirToggle}
      />,
    );

    expect(screen.queryByTestId("playlist-search-clear-btn")).toBeNull();
    expect(screen.queryByTestId("playlist-audio-filter-btn")).toBeNull();

    // Sort dir button is disabled when sortBy is "custom"
    fireEvent.click(screen.getByTestId("playlist-sort-dir-btn"));
    expect(onSortDirToggle).not.toHaveBeenCalled();

    // Change dropdown calls onSortByChange
    fireEvent.change(screen.getByLabelText("sort-dropdown"), { target: { value: "title" } });
    expect(onSortByChange).toHaveBeenCalledWith("title");

    // Change search input calls onQueryChange
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "synth" } });
    expect(onQueryChange).toHaveBeenCalledWith("synth");

    // Rerender with query, non-custom sort, desc dir, and active audio filter
    rerender(
      <TrackFilterSortBar
        query="synth"
        onQueryChange={onQueryChange}
        sortBy="title"
        sortDir="desc"
        onSortByChange={onSortByChange}
        onSortDirToggle={onSortDirToggle}
        onOpenAudioFilter={onOpenAudioFilter}
        audioFilterActive={true}
      />,
    );

    expect(screen.getByTestId("playlist-audio-filter-dot")).toBeTruthy();

    vi.advanceTimersByTime(100);
    fireEvent.click(screen.getByTestId("playlist-sort-dir-btn"));
    expect(onSortDirToggle).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(100);
    fireEvent.click(screen.getByTestId("playlist-search-clear-btn"));
    expect(onQueryChange).toHaveBeenCalledWith("");

    vi.advanceTimersByTime(100);
    fireEvent.click(screen.getByTestId("playlist-audio-filter-btn"));
    expect(onOpenAudioFilter).toHaveBeenCalledTimes(1);
  });
});

describe("sharedR13Gap50B: TrackActionModal", () => {
  beforeEach(() => {
    localStorage.clear();
    setUiLanguage("en");
  });

  it("handles non-object JSON in getPlaylistAddCounts and renders null when actionTrack is null", () => {
    localStorage.setItem("deckify_playlist_add_counts", "null");
    expect(getPlaylistAddCounts()).toEqual({});
    localStorage.setItem("deckify_playlist_add_counts", "42");
    expect(getPlaylistAddCounts()).toEqual({});
    recordPlaylistAddCount("p1");
    expect(getPlaylistAddCounts()).toEqual({ p1: 1 });

    const { container } = render(
      <TrackActionModal
        actionTrack={null}
        activePlaylist={null}
        showAddToPlaylistModal={false}
        allUserPlaylists={[]}
        onClose={vi.fn()}
        onPlayTrack={vi.fn()}
        onAddToQueue={vi.fn()}
        onOpenAddToPlaylist={vi.fn()}
        onCloseAddToPlaylist={vi.fn()}
        onAddTrackToPlaylist={vi.fn()}
        onStartRadio={vi.fn()}
        onOpenArtist={vi.fn()}
        onOpenAlbum={vi.fn()}
        onToggleLike={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("handles missing metadata, non-editable playlist, canReorderPlaylist=false, focus restore, and picker reset", async () => {
    const onPlayTrack = vi.fn();
    const onClose = vi.fn();
    const onAfterClose = vi.fn();
    const returnFocus = document.createElement("button");
    document.body.appendChild(returnFocus);
    const focusSpy = vi.spyOn(returnFocus, "focus");

    const baseProps = {
      activePlaylist: makePlaylist({ is_editable: false }),
      allUserPlaylists: [],
      onClose,
      onPlayTrack,
      onAddToQueue: vi.fn(),
      onOpenAddToPlaylist: vi.fn(),
      onCloseAddToPlaylist: vi.fn(),
      onAddTrackToPlaylist: vi.fn(),
      onStartRadio: vi.fn(),
      onOpenArtist: vi.fn(),
      onOpenAlbum: vi.fn(),
      onToggleLike: vi.fn(),
      returnFocusTarget: returnFocus,
      onAfterCloseRestoreFocus: onAfterClose,
    };

    const { rerender, unmount } = render(
      <TrackActionModal
        {...baseProps}
        actionTrack={makeTrack({
          uri: "",
          artist: "",
          artist_id: undefined,
          album_id: undefined,
          image_url: "data:image/png;base64,iVBORw0KGgo=",
        })}
        showAddToPlaylistModal={false}
        mode="playlists"
        canReorderPlaylist={false}
      />,
    );

    expect(screen.queryByText(/Go to Artist/)).toBeNull();
    expect(screen.queryByText("Go to Album")).toBeNull();
    expect(screen.queryByText("Move Track")).toBeNull();
    expect(screen.queryByText("Remove from Playlist")).toBeNull();

    // Play track with empty uri passes ""
    fireEvent.click(screen.getByText("Play Track"));
    expect(onPlayTrack).toHaveBeenCalledWith("");

    // Picker with zero editable playlists shows empty state and inline form Back button
    rerender(
      <TrackActionModal
        {...baseProps}
        actionTrack={makeTrack()}
        showAddToPlaylistModal={true}
      />,
    );
    expect(screen.getByText("No editable playlists found")).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 90));
    fireEvent.click(screen.getByText("+ New Playlist with Track"));
    expect(screen.getByTestId("picker-new-playlist-form")).toBeTruthy();

    // Trigger empty name error then type to clear it
    await new Promise((resolve) => setTimeout(resolve, 90));
    fireEvent.click(screen.getByText("Create & Add"));
    expect(screen.getByText(/Playlist name cannot be empty/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Playlist Name"), { target: { value: "New PL" } });
    expect(screen.queryByText(/Playlist name cannot be empty/)).toBeNull();

    // Submit with valid name when onCreatePlaylistWithTrack is undefined
    await new Promise((resolve) => setTimeout(resolve, 90));
    fireEvent.click(screen.getByText("Create & Add"));
    await waitFor(() => {
      expect(baseProps.onCloseAddToPlaylist).toHaveBeenCalledTimes(1);
    });

    // Reopen inline form and press Back
    await new Promise((resolve) => setTimeout(resolve, 90));
    fireEvent.click(screen.getByText("+ New Playlist with Track"));
    await new Promise((resolve) => setTimeout(resolve, 90));
    fireEvent.click(screen.getByText("Back"));
    expect(screen.queryByTestId("picker-new-playlist-form")).toBeNull();

    // Close picker resets filter/state; setting actionTrack null restores focus
    rerender(
      <TrackActionModal
        {...baseProps}
        actionTrack={null}
        showAddToPlaylistModal={false}
      />,
    );
    expect(focusSpy).toHaveBeenCalled();
    expect(onAfterClose).toHaveBeenCalled();

    unmount();
    document.body.removeChild(returnFocus);
  });
});
