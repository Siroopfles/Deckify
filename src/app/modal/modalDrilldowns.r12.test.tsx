import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type {
  PlaylistItem,
  StatusResponse,
  TrackItem,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockToast = vi.hoisted(() => vi.fn());
vi.mock("@decky/api", () => ({
  toaster: { toast: mockToast },
  callable: () => async () => ({}),
  addEventListener: () => ({}),
  removeEventListener: () => undefined,
}));

const mockRpc = vi.hoisted(() => ({
  getPlaylistFolders: vi.fn(),
  getPlaylists: vi.fn(),
  getLikedTracks: vi.fn(),
  getSavedAlbums: vi.fn(),
  getFollowedArtists: vi.fn(),
  getRecentlyPlayed: vi.fn(),
  getSavedEpisodes: vi.fn(),
  getSavedShows: vi.fn(),
  getQueue: vi.fn(),
  startRadio: vi.fn(),
  addToQueue: vi.fn(),
  addTrackToPlaylist: vi.fn(),
  removeTrackFromPlaylist: vi.fn(),
  managePlaylistFolder: vi.fn(),
  setSetting: vi.fn(),
  createPlaylist: vi.fn(),
  updatePlaylistDetails: vi.fn(),
  deletePlaylist: vi.fn(),
  reorderPlaylistTracks: vi.fn(),
  playTracks: vi.fn(),
  reorderQueueTrack: vi.fn(),
  removeQueueTrack: vi.fn(),
  clearQueue: vi.fn(),
  setRepeat: vi.fn(),
  setShuffle: vi.fn(),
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

import {
  findCollectionPlaylistTarget,
  formatLowDiskMsg,
  runPlayTrackRequest,
  useModalActionsRuntime,
  useModalDataRuntime,
} from "./modalDrilldowns";
import type { useModalCoreState } from "./modalTabRenderer";

type CoreState = ReturnType<typeof useModalCoreState>;

function makeCore(overrides?: { status?: StatusResponse | null; queue?: TrackItem[]; playlistTracks?: TrackItem[] }): CoreState {
  const status = overrides?.status ?? ({
    is_playing: false,
    repeat_state: "off",
    shuffle_state: false,
    audio_backend: "librespot",
    settings: { pinned_playlists: [], search_history: [] },
    track: { name: "Song", artist: "Artist", id: "t1", uri: "spotify:track:t1", is_liked: false },
  } as unknown as StatusResponse);

  const setStatus = vi.fn((u) => (typeof u === "function" ? u(status) : u));
  const setQueueTracks = vi.fn();
  const setPlaylistTracks = vi.fn();
  const setActivePlaylist = vi.fn();
  const setAllUserPlaylists = vi.fn();
  const setFolders = vi.fn();
  const setActionTrack = vi.fn();
  const setShowAddToPlaylistModal = vi.fn();

  return {
    mode: "home",
    setMode: vi.fn(),
    playback: {
      status,
      setStatus,
      refreshStatus: vi.fn().mockResolvedValue(undefined),
      clock: { currentPosMs: 0, seekTo: vi.fn() },
    },
    drill: {
      activePlaylist: { id: "pl1", name: "PL1", uri: "spotify:playlist:pl1" } as PlaylistItem,
      setActivePlaylist,
      playlistTracks: overrides?.playlistTracks ?? [
        { id: "t1", uri: "spotify:track:t1", name: "T1", uid: "u1", _rowKey: "rk1" } as TrackItem,
      ],
      setPlaylistTracks,
      activeAlbum: null,
      setActiveAlbum: vi.fn(),
      albumTracks: [],
      setAlbumTracks: vi.fn(),
      activeArtist: null,
      setActiveArtist: vi.fn(),
      artistTopTracks: [],
      setArtistTopTracks: vi.fn(),
      artistAlbums: [],
      setArtistAlbums: vi.fn(),
      activeShow: null,
      setActiveShow: vi.fn(),
      showEpisodes: [],
      setShowEpisodes: vi.fn(),
      actionTrack: { id: "t1", uri: "spotify:track:t1", name: "T1", _rowKey: "rk1" } as TrackItem,
      setActionTrack,
      showAddToPlaylistModal: false,
      setShowAddToPlaylistModal,
    },
    lib: {
      folders: [],
      setFolders,
      allUserPlaylists: [],
      setAllUserPlaylists,
      likedTracks: [],
      setLikedTracks: vi.fn(),
      likedTotal: 0,
      setLikedTotal: vi.fn(),
      savedAlbums: [],
      setSavedAlbums: vi.fn(),
      followedArtists: [],
      setFollowedArtists: vi.fn(),
      recentlyPlayed: [],
      setRecentlyPlayed: vi.fn(),
      savedEpisodes: [],
      setSavedEpisodes: vi.fn(),
      savedShows: [],
      setSavedShows: vi.fn(),
      queueTracks: overrides?.queue ?? [
        { id: "q1", uri: "spotify:track:q1", name: "Q1", uid: "qu1", _rowKey: "qrk1" } as TrackItem,
        { id: "q2", uri: "spotify:track:q2", name: "Q2" } as TrackItem,
      ],
      setQueueTracks,
      loadingContent: false,
      setLoadingContent: vi.fn(),
      mixingBusy: false,
      setMixingBusy: vi.fn(),
    },
    lyr: {
      lyricsOffset: 0,
      hasLyricsRef: { current: false },
      trackOffsetMsRef: { current: 0 },
      setLoadingLyrics: vi.fn(),
      setLyricsSource: vi.fn(),
      setLyricsCached: vi.fn(),
      setSyncedLyrics: vi.fn(),
      setPlainLyrics: vi.fn(),
      setPlainRomanizedLines: vi.fn(),
      setLyricsOffset: vi.fn(),
      setTrackOffsetMs: vi.fn(),
      activeLineRef: { current: null },
      currentLineIndex: 0,
    },
    ui: {
      tvModeActive: false,
      tvModeActiveRef: { current: false },
      toastTimer: { current: null },
      setToastMsg: vi.fn(),
      setPillMsg: vi.fn(),
      isGrabbingRef: { current: false },
      setSearchHistory: vi.fn(),
      setFocusedHistoryQuery: vi.fn(),
      artistAllTracksOffset: 0,
      loadingAllTracks: false,
      setArtistAllTracks: vi.fn(),
      setArtistAllTracksOffset: vi.fn(),
      setArtistAllTracksHasMore: vi.fn(),
      setLoadingAllTracks: vi.fn(),
      setLoadingShowEpisodes: vi.fn(),
      setOfflineDownloads: vi.fn(),
      setTravelModeEnabled: vi.fn(),
      setTravelModeAutoEnabled: vi.fn(),
      setJamSession: vi.fn(),
      setJamModalOpen: vi.fn(),
      setJamLoading: vi.fn(),
      pendingEngineSwitchDownloadRef: { current: null },
      setPendingEngineSwitchDownload: vi.fn(),
      setTvLayoutOverride: vi.fn(),
      setViewportWidth: vi.fn(),
      setDockAudioSwitched: vi.fn(),
      focusedIndexRef: { current: 0 },
    },
    refs: {
      searchHistoryRef: { current: [] },
      focusedHistoryQueryRef: { current: null },
      pillTimerRef: { current: null },
      seekDebounceTimerRef: { current: null },
      focusedCollectionRef: { current: null },
      activeArtistRef: { current: null },
      contentPaneRef: { current: null },
      isSpokenRef: { current: false },
      likeSeqRef: { current: 0 },
      repeatSeqRef: { current: 0 },
      shuffleSeqRef: { current: 0 },
      queueSeqRef: { current: 0 },
    },
  } as unknown as CoreState;
}

describe("modalDrilldowns helpers and runtime hooks (R12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const fn of Object.values(mockRpc)) {
      fn.mockResolvedValue({ ok: true });
    }
  });

  it("covers findCollectionPlaylistTarget, formatLowDiskMsg, and runPlayTrackRequest branches", async () => {
    const existing = [{ id: "p1", name: "Existing", uri: "spotify:playlist:p1" } as PlaylistItem];
    expect(
      findCollectionPlaylistTarget(existing, { type: "playlist", id: "p1", name: "X", uri: "spotify:playlist:p1" }),
    ).toBe(existing[0]);
    expect(
      findCollectionPlaylistTarget(existing, { type: "album", id: "a1", name: "Alb", uri: "spotify:album:a1" }),
    ).toBeNull();
    const synthesized = findCollectionPlaylistTarget([], {
      type: "playlist",
      id: "",
      name: "Synth",
      uri: "spotify:playlist:s9",
    });
    expect(synthesized?.id).toBe("s9");

    expect(formatLowDiskMsg(5)).toContain("5 GB");
    expect(formatLowDiskMsg("bad")).toContain("3 GB");

    await runPlayTrackRequest("spotify:track:1", "spotify:playlist:1", undefined, 2);
    expect(mockRpc.playTracks).toHaveBeenCalledWith("spotify:playlist:1", "spotify:track:1", null, 2);
    await runPlayTrackRequest("spotify:track:1", undefined, ["spotify:track:1"], 1);
    expect(mockRpc.playTracks).toHaveBeenCalledWith(null, "spotify:track:1", ["spotify:track:1"], 1);
    await runPlayTrackRequest("spotify:track:1", undefined, undefined, undefined);
    expect(mockRpc.playTracks).toHaveBeenCalledWith(null, "spotify:track:1", null, 0);
  });

  it("covers library loaders error/empty paths and queue key merging", async () => {
    const core = makeCore();
    mockRpc.getPlaylistFolders.mockRejectedValueOnce(new Error("boom"));
    mockRpc.getLikedTracks.mockResolvedValueOnce({ ok: true, tracks: [{ id: "l1" }], total: 10 });
    mockRpc.getSavedAlbums.mockRejectedValueOnce(new Error("boom"));
    mockRpc.getFollowedArtists.mockRejectedValueOnce(new Error("boom"));
    mockRpc.getRecentlyPlayed.mockRejectedValueOnce(new Error("boom"));
    mockRpc.getSavedEpisodes.mockRejectedValueOnce(new Error("boom"));
    mockRpc.getQueue.mockResolvedValueOnce({
      ok: true,
      queue: [
        { id: "q1", uri: "spotify:track:q1", uid: "qu1" },
        { id: "q2", uri: "spotify:track:q2" },
        { id: "q3", uri: "spotify:track:q3", _rowKey: "preset" },
      ],
    });

    const { result } = renderHook(() => useModalDataRuntime(core));
    await act(async () => {
      await result.current.loaders.loadFolders();
      await result.current.loaders.loadLikedTracks(true);
      await result.current.loaders.loadAlbums();
      await result.current.loaders.loadArtists();
      await result.current.loaders.loadRecent(true);
      await result.current.loaders.loadEpisodes();
      await result.current.loaders.loadQueue();
    });

    expect(core.lib.setLikedTotal).toHaveBeenCalledWith(10);
    expect(core.lib.setQueueTracks).toHaveBeenCalled();

    // When grabbing, loadQueue exits early
    core.ui.isGrabbingRef.current = true;
    mockRpc.getQueue.mockClear();
    await act(async () => {
      await result.current.loaders.loadQueue();
    });
    expect(mockRpc.getQueue).not.toHaveBeenCalled();
  });

  it("covers track, folder, pin, playlist, queue, and mode action error/rollback branches", async () => {
    const core = makeCore();
    const data = renderHook(() => useModalDataRuntime(core)).result.current;
    const { result } = renderHook(() => useModalActionsRuntime(core, data));

    mockRpc.startRadio.mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error("net"));
    mockRpc.addToQueue.mockResolvedValueOnce({ ok: false, error: "full" });
    mockRpc.addTrackToPlaylist.mockResolvedValueOnce({ ok: false, error: "denied" });
    mockRpc.removeTrackFromPlaylist.mockResolvedValueOnce({ ok: false, error: "err" }).mockRejectedValueOnce(new Error("net"));
    mockRpc.managePlaylistFolder.mockResolvedValueOnce({ ok: false, error: "exists" }).mockResolvedValueOnce({ ok: false });
    mockRpc.setSetting.mockResolvedValueOnce({ ok: true, settings: null });
    mockRpc.createPlaylist.mockResolvedValueOnce({ ok: false, error: "no" });
    mockRpc.updatePlaylistDetails.mockResolvedValueOnce({ ok: false, error: "no" });
    mockRpc.deletePlaylist.mockResolvedValueOnce({ ok: false, error: "no" });
    mockRpc.reorderPlaylistTracks.mockResolvedValueOnce({ ok: false, error: "no" }).mockRejectedValueOnce(new Error("net"));
    mockRpc.playTracks.mockResolvedValueOnce({ ok: false, error: "no" }).mockRejectedValueOnce(new Error("net"));
    mockRpc.reorderQueueTrack.mockResolvedValueOnce({ ok: false, error: "no" }).mockRejectedValueOnce(new Error("net"));
    mockRpc.removeQueueTrack.mockResolvedValueOnce({ ok: false, error: "no" }).mockRejectedValueOnce(new Error("net"));
    mockRpc.clearQueue.mockResolvedValueOnce({ ok: false, error: "no" }).mockRejectedValueOnce(new Error("net"));
    mockRpc.setRepeat.mockResolvedValueOnce({ ok: false, error: "no" }).mockRejectedValueOnce(new Error("net"));
    mockRpc.setShuffle.mockResolvedValueOnce({ ok: false, error: "no" }).mockRejectedValueOnce(new Error("net"));

    const track = { id: "t1", uri: "spotify:track:t1", name: "T1", _rowKey: "rk1" } as TrackItem;
    const pl = { id: "pl1", name: "PL1", uri: "spotify:playlist:pl1" } as PlaylistItem;

    await act(async () => {
      await result.current.trackActions.handleStartRadio(track);
      await result.current.trackActions.handleStartArtistRadio({ id: "a1", name: "Art" } as never);
      await result.current.trackActions.handleStartAlbumRadio({ id: "al1", name: "Alb", uri: "spotify:album:al1" } as never);
      await result.current.trackActions.handleAddToQueue(track);
      await result.current.trackActions.handleAddTrackToPlaylist("pl1", "PL1");
      await result.current.trackActions.handleRemovePlaylistTrack("pl1", track, 0);
      await result.current.trackActions.handleRemovePlaylistTrack("pl1", track, 0);
      await result.current.folderPin.handleCreateFolder("F");
      await result.current.folderPin.handleRenameFolder("f1", "F2");
      await result.current.folderPin.handleDeleteFolder("f1", "F2");
      await result.current.folderPin.handleTogglePin({ uri: "spotify:playlist:p9", name: "P9", type: "playlist" });
      await result.current.playlist.handleCreatePlaylist("NewPL");
      await result.current.playlist.handleUpdatePlaylistDetails("pl1", "N", "D");
      await result.current.playlist.handleDeletePlaylist(pl);
      await result.current.playlist.handleReorderPlaylistTrack("pl1", 0, 1, []);
      await result.current.playlist.handleReorderPlaylistTrack("pl1", 0, 1, []);
      await result.current.queue.handlePlayQueueTrack(track, 0);
      await result.current.queue.handlePlayQueueTrack(track, 0);
      await result.current.queue.handleReorderQueueTrack(0, 1, []);
      await result.current.queue.handleReorderQueueTrack(0, 1, []);
      await result.current.queue.handleRemoveQueueTrack(track, 0);
      await result.current.queue.handleRemoveQueueTrack(track, 0);
      await result.current.queue.handleClearQueue();
      await result.current.queue.handleClearQueue();
      await result.current.pbModes.handleToggleRepeat();
      await result.current.pbModes.handleToggleRepeat();
      await result.current.pbModes.handleSetShuffle(true);
      await result.current.pbModes.handleSetShuffle(false);
    });

    expect(core.playback.setStatus).toHaveBeenCalled();
    expect(core.lib.setQueueTracks).toHaveBeenCalled();
  });

  it("blocks pinning when 4 items are already pinned", async () => {
    const core = makeCore({
      status: {
        is_playing: false,
        settings: {
          pinned_playlists: [
            { uri: "u1", name: "1", type: "playlist" },
            { uri: "u2", name: "2", type: "playlist" },
            { uri: "u3", name: "3", type: "playlist" },
            { uri: "u4", name: "4", type: "playlist" },
          ],
        },
      } as unknown as StatusResponse,
    });
    const data = renderHook(() => useModalDataRuntime(core)).result.current;
    const { result } = renderHook(() => useModalActionsRuntime(core, data));
    await act(async () => {
      await result.current.folderPin.handleTogglePin({ uri: "u5", name: "5", type: "playlist" });
    });
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.stringContaining("Max 4") }),
    );
  });
});
