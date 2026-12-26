import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AlbumItem,
  ArtistItem,
  PinnedPlaylistItem,
  PlaylistItem,
  QueueItem,
  StatusResponse,
  TrackItem,
} from "../../contracts/types";

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => vi.fn(),
  addEventListener: vi.fn(() => vi.fn()),
  removeEventListener: vi.fn(),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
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
    setNativeMix: vi.fn(),
    getJamStatus: vi.fn(),
  },
}));

vi.mock("../../core/notifications", () => ({
  dispatchNotification: vi.fn(),
}));

vi.mock("../../shared/components/TrackActionModal", () => ({
  recordPlaylistAddCount: vi.fn(),
}));

vi.mock("../../core/themeBus", () => ({
  useAccentTheme: () => ({ accent: "#1DB954", animationsSuspended: false }),
}));

vi.mock("./modalOverlays", () => ({
  resolveLyricsAndTvMeta: () => ({
    trackName: "Song",
    artistName: "Artist",
    durationSec: 180,
    romanizeEnabled: false,
    tvVisualizerEnabled: false,
    tvVisualizerStyle: "left_bars",
  }),
  resolveModalBackend: () => "spotify_client",
  useModalJamHandlers: () => ({ handleOpenJamModal: vi.fn() }),
  useModalSearchHistory: () => ({ handleRemoveHistoryQuery: vi.fn() }),
  useModalTvEnvironmentSync: () => undefined,
  useModalTvHandlers: () => ({ handleToggleTvMode: vi.fn() }),
}));

vi.mock("./modalDataHelpers", async () => {
  const actual = await vi.importActual<typeof import("./modalDataHelpers")>("./modalDataHelpers");
  return {
    ...actual,
    SEEK_ACCUMULATION_WINDOW_MS: 600,
    executeToggleLikeRequest: vi.fn().mockImplementation(async (opts: { rollback: (msg: string) => void; showToast: (m: string) => void }) => {
      opts.showToast("Added to Liked Songs");
    }),
  };
});

vi.mock("./modalCoreHooks", () => ({
  useModalAttachNav: () => vi.fn(),
  useModalCoreRefs: () => ({}),
  useModalLyricsHandlers: () => ({ handleNudgeOffset: vi.fn() }),
  useModalOfflineAndTravelHandlers: () => ({}),
  useModalOfflineSync: () => ({ loadOfflineDownloads: vi.fn() }),
  useModalOpenArtistAndShowHandlers: () => ({}),
  useModalOpenCollectionHandlers: () => ({}),
  useModalPlaybackCore: () => ({ handleSeekPlayback: vi.fn() }),
  useModalTriggerWiring: () => undefined,
}));

vi.mock("./modalTabRenderer", () => ({
  useModalCoreState: () => ({}),
  useModalDrilldownState: () => ({}),
  useModalFeatureModes: () => ({ featureStatuses: [], setFeatureStatuses: vi.fn() }),
  useModalUiState: () => ({}),
}));

import { toaster } from "@decky/api";
import { dispatchNotification } from "../../core/notifications";
import { rpcClient } from "../../core/rpcClient";
import { recordPlaylistAddCount } from "../../shared/components/TrackActionModal";
import { executeToggleLikeRequest } from "./modalDataHelpers";
import {
  findCollectionPlaylistTarget,
  formatLowDiskMsg,
  runPlayTrackRequest,
  useModalActionsRuntime,
  useModalDataRuntime,
  useModalLyricsTvRuntime,
} from "./modalDrilldowns";

const mockedRpc = vi.mocked(rpcClient);

function makeCore(overrides: {
  status?: StatusResponse | null;
  playlistTracks?: TrackItem[];
  queueTracks?: TrackItem[];
  activePlaylist?: PlaylistItem | null;
  actionTrack?: TrackItem | null;
  mode?: string;
  isGrabbing?: boolean;
  likedTracks?: TrackItem[];
} = {}) {
  let statusVal: StatusResponse | null =
    overrides.status !== undefined
      ? overrides.status
      : ({
          is_playing: true,
          repeat_state: "off",
          shuffle_state: false,
          audio_backend: "spotify_client",
          track_meta: {
            id: "t1",
            track_id: "t1",
            uri: "spotify:track:t1",
            name: "Song",
            artist: "Artist",
            album: "Album",
            duration_ms: 180000,
            is_liked: false,
          },
          settings: { pinned_playlists: [] },
        } as unknown as StatusResponse);

  let playlistTracksVal: TrackItem[] =
    overrides.playlistTracks ?? [{ id: "t1", uri: "spotify:track:t1", name: "Song", _rowKey: "rk1" }];
  let queueTracksVal: TrackItem[] =
    overrides.queueTracks ?? [{ id: "q1", uri: "spotify:track:q1", name: "Q1", uid: "u1", _rowKey: "qrk1" }];

  const setStatus = vi.fn((updater: unknown) => {
    statusVal = typeof updater === "function" ? (updater as (p: StatusResponse | null) => StatusResponse | null)(statusVal) : (updater as StatusResponse | null);
  });
  const setPlaylistTracks = vi.fn((updater: unknown) => {
    playlistTracksVal = typeof updater === "function" ? (updater as (p: TrackItem[]) => TrackItem[])(playlistTracksVal) : (updater as TrackItem[]);
  });
  const setQueueTracks = vi.fn((updater: unknown) => {
    queueTracksVal = typeof updater === "function" ? (updater as (p: TrackItem[]) => TrackItem[])(queueTracksVal) : (updater as TrackItem[]);
  });
  const setAllUserPlaylists = vi.fn((updater: unknown) => {
    if (typeof updater === "function") (updater as (p: PlaylistItem[]) => PlaylistItem[])([{ id: "pl1", name: "Old", uri: "spotify:playlist:pl1" }]);
  });
  const setActivePlaylist = vi.fn((updater: unknown) => {
    if (typeof updater === "function") (updater as (p: PlaylistItem | null) => PlaylistItem | null)(overrides.activePlaylist ?? { id: "pl1", name: "Old", uri: "spotify:playlist:pl1" });
  });
  const setLikedTracks = vi.fn((updater: unknown) => {
    if (typeof updater === "function") (updater as (p: TrackItem[]) => TrackItem[])(overrides.likedTracks ?? []);
  });

  const core = {
    mode: overrides.mode ?? "playlists",
    setMode: vi.fn(),
    playback: {
      status: statusVal,
      setStatus,
      refreshStatus: vi.fn(),
      clock: { scrubTo: vi.fn(), scrubDelta: vi.fn() },
    },
    drill: {
      activePlaylist: overrides.activePlaylist ?? { id: "pl1", name: "Old", uri: "spotify:playlist:pl1" },
      playlistTracks: playlistTracksVal,
      actionTrack: overrides.actionTrack ?? { id: "t1", uri: "spotify:track:t1", name: "Song", artist: "Artist", _rowKey: "rk1" },
      setActionTrack: vi.fn(),
      setShowAddToPlaylistModal: vi.fn(),
      setPlaylistTracks,
      setActivePlaylist,
      setActiveAlbum: vi.fn(),
      setAlbumTracks: vi.fn(),
      setActiveArtist: vi.fn(),
      setArtistTopTracks: vi.fn(),
      setArtistAlbums: vi.fn(),
    },
    lib: {
      folders: [],
      setFolders: vi.fn(),
      allUserPlaylists: [],
      setAllUserPlaylists,
      likedTracks: overrides.likedTracks ?? [{ id: "l1", uri: "spotify:track:l1", name: "L1" }],
      setLikedTracks,
      likedTotal: 0,
      setLikedTotal: vi.fn(),
      setSavedAlbums: vi.fn(),
      setFollowedArtists: vi.fn(),
      setRecentlyPlayed: vi.fn(),
      setSavedEpisodes: vi.fn(),
      setSavedShows: vi.fn(),
      queueTracks: queueTracksVal,
      setQueueTracks,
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
      currentLineIndex: -1,
    },
    ui: {
      searchHistory: [],
      setSearchHistory: vi.fn(),
      setFocusedHistoryQuery: vi.fn(),
      toastTimer: { current: null },
      setToastMsg: vi.fn(),
      setPillMsg: vi.fn(),
      isGrabbingRef: { current: Boolean(overrides.isGrabbing) },
      artistAllTracksOffset: 0,
      loadingAllTracks: false,
      setArtistAllTracks: vi.fn(),
      setArtistAllTracksOffset: vi.fn(),
      setArtistAllTracksHasMore: vi.fn(),
      setLoadingAllTracks: vi.fn(),
      setActiveShow: vi.fn(),
      setShowEpisodes: vi.fn(),
      setLoadingShowEpisodes: vi.fn(),
      setOfflineDownloads: vi.fn(),
      setTravelModeEnabled: vi.fn(),
      setTravelModeAutoEnabled: vi.fn(),
      setJamSession: vi.fn(),
      setJamModalOpen: vi.fn(),
      setJamLoading: vi.fn(),
      pendingEngineSwitchDownloadRef: { current: null },
      setPendingEngineSwitchDownload: vi.fn(),
      tvModeActive: false,
      tvModeActiveRef: { current: false },
      focusedIndexRef: { current: 0 },
      setTvLayoutOverride: vi.fn(),
      setViewportWidth: vi.fn(),
      setDockAudioSwitched: vi.fn(),
    },
    refs: {
      searchHistoryRef: { current: [] },
      focusedHistoryQueryRef: { current: null },
      pillTimerRef: { current: null },
      seekDebounceTimerRef: { current: null },
      activeAlbumRef: { current: null },
      activeArtistRef: { current: null },
      activePlaylistRef: { current: null },
      activeShowRef: { current: null },
      contentPaneRef: { current: null },
      modeRef: { current: overrides.mode ?? "playlists" },
      navigationHistoryRef: { current: [] },
      focusedCollectionRef: { current: null },
      isSpokenRef: { current: false },
      likeSeqRef: { current: 0 },
      repeatSeqRef: { current: 0 },
      shuffleSeqRef: { current: 0 },
      queueSeqRef: { current: 0 },
    },
  };

  return {
    core: core as unknown as Parameters<typeof useModalDataRuntime>[0],
    getStatus: () => statusVal,
    getPlaylistTracks: () => playlistTracksVal,
    getQueueTracks: () => queueTracksVal,
    raw: core,
  };
}

describe("modalDrilldownsGap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedRpc.getPlaylistFolders.mockResolvedValue({ ok: true, folders: [] });
    mockedRpc.getPlaylists.mockResolvedValue({ ok: true, playlists: [] });
  });

  it("helpers: findCollectionPlaylistTarget, formatLowDiskMsg, runPlayTrackRequest", async () => {
    const existing: PlaylistItem = { id: "p1", name: "Existing", uri: "spotify:playlist:p1" };
    expect(findCollectionPlaylistTarget([existing], { id: "p1", uri: "spotify:playlist:p1", name: "X", type: "playlist" })).toBe(existing);
    expect(findCollectionPlaylistTarget([existing], { id: "", uri: "spotify:playlist:p1", name: "X", type: "playlist" })).toBe(existing);
    expect(findCollectionPlaylistTarget([], { id: "a1", uri: "spotify:album:a1", name: "Alb", type: "album" })).toBeNull();
    expect(findCollectionPlaylistTarget([], { id: "", uri: "spotify:playlist:derived", name: "PL", type: "playlist", description: "d", is_editable: false })).toEqual({
      id: "derived",
      name: "PL",
      uri: "spotify:playlist:derived",
      description: "d",
      is_editable: false,
    });

    expect(formatLowDiskMsg(5)).toContain("5 GB");
    expect(formatLowDiskMsg("bad")).toContain("3 GB");

    mockedRpc.playTracks.mockResolvedValue({ ok: true });
    await runPlayTrackRequest("u1", "ctx", ["u1"], 2);
    expect(mockedRpc.playTracks).toHaveBeenLastCalledWith("ctx", "u1", null, 2);
    await runPlayTrackRequest("u1", undefined, ["u1", "u2"], 1);
    expect(mockedRpc.playTracks).toHaveBeenLastCalledWith(null, "u1", ["u1", "u2"], 1);
    await runPlayTrackRequest("u1", undefined, undefined, undefined);
    expect(mockedRpc.playTracks).toHaveBeenLastCalledWith(null, "u1", null, 0);
  });

  it("library loaders handle success, more=true, grabbing guard, queue key merging, and errors", async () => {
    const { core, raw } = makeCore({
      likedTracks: [{ id: "l0", uri: "spotify:track:l0", name: "L0" }],
      queueTracks: [
        { id: "q1", uri: "spotify:track:q1", name: "Q1", uid: "uid-1", _rowKey: "rk-uid" },
        { id: "q2", uri: "spotify:track:q2", name: "Q2", _rowKey: "rk-uri" },
      ],
    });
    const { result } = renderHook(() => useModalDataRuntime(core));

    mockedRpc.getLikedTracks.mockResolvedValueOnce({ ok: true, tracks: [{ id: "l2", uri: "spotify:track:l2", name: "L2" }], total: 20 });
    await act(async () => {
      await result.current.loaders.loadLikedTracks(true);
    });
    expect(mockedRpc.getLikedTracks).toHaveBeenCalledWith(1, false);
    expect(raw.lib.setLikedTotal).toHaveBeenCalledWith(20);

    mockedRpc.getPlaylistFolders.mockRejectedValueOnce(new Error("boom"));
    mockedRpc.getLikedTracks.mockRejectedValueOnce(new Error("boom"));
    mockedRpc.getSavedAlbums.mockRejectedValueOnce(new Error("boom"));
    mockedRpc.getFollowedArtists.mockRejectedValueOnce(new Error("boom"));
    mockedRpc.getRecentlyPlayed.mockRejectedValueOnce(new Error("boom"));
    mockedRpc.getSavedEpisodes.mockRejectedValueOnce(new Error("boom"));
    mockedRpc.getSavedShows.mockResolvedValueOnce({ ok: true, shows: [] });
    mockedRpc.getQueue.mockResolvedValueOnce({
      ok: true,
      queue: [
        { id: "q1", uri: "spotify:track:q1", name: "Q1", artist: "A", album: "Al", duration_ms: 1000, uid: "uid-1" } as unknown as QueueItem,
        { id: "q2", uri: "spotify:track:q2", name: "Q2", artist: "A", album: "Al", duration_ms: 1000 },
        { id: "q3", uri: "spotify:track:q3", name: "Q3", artist: "A", album: "Al", duration_ms: 1000, _rowKey: "pre-key" } as unknown as QueueItem,
        { id: "q4", uri: "spotify:track:q4", name: "Q4", artist: "A", album: "Al", duration_ms: 1000 },
      ],
    });

    await act(async () => {
      await result.current.loaders.loadFolders();
      await result.current.loaders.loadLikedTracks(false);
      await result.current.loaders.loadAlbums();
      await result.current.loaders.loadArtists();
      await result.current.loaders.loadRecent(true);
      await result.current.loaders.loadRecent(false);
      await result.current.loaders.loadEpisodes();
      await result.current.loaders.loadQueue();
    });

    const qUpdater = raw.lib.setQueueTracks.mock.calls.at(-1)?.[0] as (prev: TrackItem[]) => TrackItem[];
    const merged = qUpdater(raw.lib.queueTracks);
    expect(merged[0]._rowKey).toBe("rk-uid");
    expect(merged[1]._rowKey).toBe("rk-uri");
    expect(merged[2]._rowKey).toBe("pre-key");
    expect(merged[3]._rowKey).toBeTruthy();

    raw.ui.isGrabbingRef.current = true;
    mockedRpc.getQueue.mockClear();
    await act(async () => {
      await result.current.loaders.loadQueue();
    });
    expect(mockedRpc.getQueue).not.toHaveBeenCalled();

    raw.ui.isGrabbingRef.current = false;
    mockedRpc.getQueue.mockRejectedValueOnce(new Error("qfail"));
    await act(async () => {
      await result.current.loaders.loadQueue();
    });
  });

  it("radio, track actions, and folder/pin handlers cover success and failure paths", async () => {
    const { core, raw, getStatus } = makeCore({
      status: {
        is_playing: true,
        settings: {
          pinned_playlists: [
            { uri: "spotify:playlist:1", name: "P1", type: "playlist" },
          ],
        },
      } as unknown as StatusResponse,
    });
    const { result } = renderHook(() => {
      const data = useModalDataRuntime(core);
      const actRt = useModalActionsRuntime(core, data);
      return { data, actRt };
    });

    mockedRpc.startRadio.mockResolvedValueOnce({ ok: true });
    mockedRpc.startRadio.mockResolvedValueOnce({ ok: false });
    mockedRpc.startRadio.mockRejectedValueOnce(new Error("net"));

    await act(async () => {
      await result.current.actRt.trackActions.handleStartRadio({ id: "t1", uri: "spotify:track:t1", name: "Song", artist: "A" });
      await result.current.actRt.trackActions.handleStartArtistRadio({ id: "ar1", name: "Art" } as ArtistItem);
      await result.current.actRt.trackActions.handleStartAlbumRadio({ id: "al1", name: "Alb", artist: "Art" } as AlbumItem);
      await result.current.actRt.trackActions.handleStartRadio({ name: "Empty" } as TrackItem);
    });
    expect(mockedRpc.startRadio).toHaveBeenCalledTimes(3);

    mockedRpc.addToQueue.mockResolvedValueOnce({ ok: true });
    mockedRpc.addToQueue.mockResolvedValueOnce({ ok: false, error: "bad" });
    await act(async () => {
      await result.current.actRt.trackActions.handleAddToQueue({ uri: "spotify:track:t1", name: "S" });
      await result.current.actRt.trackActions.handleAddToQueue({ uri: "spotify:track:t2", name: "S2" });
      await result.current.actRt.trackActions.handleAddToQueue({ name: "NoUri" });
    });

    mockedRpc.addTrackToPlaylist.mockResolvedValueOnce({ ok: true });
    mockedRpc.addTrackToPlaylist.mockResolvedValueOnce({ ok: false, error: "nope" });
    await act(async () => {
      await result.current.actRt.trackActions.handleAddTrackToPlaylist("pl1", "MyPL");
      await result.current.actRt.trackActions.handleAddTrackToPlaylist("pl1", "MyPL");
    });
    expect(recordPlaylistAddCount).toHaveBeenCalledWith("pl1");

    mockedRpc.removeTrackFromPlaylist.mockResolvedValueOnce({ ok: true });
    mockedRpc.removeTrackFromPlaylist.mockResolvedValueOnce({ ok: false, error: "err" });
    mockedRpc.removeTrackFromPlaylist.mockRejectedValueOnce(new Error("throw"));
    await act(async () => {
      await result.current.actRt.trackActions.handleRemoveTrackFromActivePlaylist();
      await result.current.actRt.trackActions.handleRemovePlaylistTrack("pl1", { uri: "spotify:track:t1", name: "S", _rowKey: "rk1" }, 0);
      await result.current.actRt.trackActions.handleRemovePlaylistTrack("pl1", { uri: "spotify:track:t1", name: "S" }, 0);
    });

    mockedRpc.managePlaylistFolder.mockResolvedValueOnce({ ok: true });
    mockedRpc.managePlaylistFolder.mockResolvedValueOnce({ ok: false, error: "bad" });
    mockedRpc.managePlaylistFolder.mockResolvedValueOnce({ ok: true });
    mockedRpc.managePlaylistFolder.mockResolvedValueOnce({ ok: false, error: "bad" });
    mockedRpc.managePlaylistFolder.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await result.current.actRt.folderPin.handleCreateFolder("F");
      await result.current.actRt.folderPin.handleCreateFolder("F2");
      await result.current.actRt.folderPin.handleRenameFolder("f1", "New");
      await result.current.actRt.folderPin.handleRenameFolder("f1", "New2");
      await result.current.actRt.folderPin.handleDeleteFolder("f1", "New");
    });

    // Unpin existing + pin new
    mockedRpc.setSetting.mockResolvedValueOnce({ ok: true, settings: { pinned_playlists: [] } });
    mockedRpc.setSetting.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await result.current.actRt.folderPin.handleTogglePin({ uri: "spotify:playlist:1", name: "P1", type: "playlist" } as PinnedPlaylistItem);
      await result.current.actRt.folderPin.handleTogglePin({ uri: "spotify:playlist:2", name: "P2", type: "playlist" } as PinnedPlaylistItem);
    });
    expect(getStatus()?.settings?.pinned_playlists).toBeDefined();
    expect(raw.playback.setStatus).toHaveBeenCalled();

    // Limit reached (>= 4)
    const { core: fullCore } = makeCore({
      status: {
        settings: {
          pinned_playlists: [1, 2, 3, 4].map((i) => ({ uri: `spotify:playlist:${i}`, name: `P${i}`, type: "playlist" })),
        },
      } as unknown as StatusResponse,
    });
    const fullHook = renderHook(() => {
      const data = useModalDataRuntime(fullCore);
      return useModalActionsRuntime(fullCore, data);
    });
    await act(async () => {
      await fullHook.result.current.folderPin.handleTogglePin({ uri: "spotify:playlist:5", name: "P5", type: "playlist" } as PinnedPlaylistItem);
    });
    expect(toaster.toast).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("Max 4") }));
  });

  it("playlist CRUD, queue handlers, playback modes, and lyrics/tv runtime", async () => {
    vi.useFakeTimers();
    const { core, raw } = makeCore({
      queueTracks: [
        { id: "q1", uri: "spotify:track:q1", name: "Q1", uid: "u1", _rowKey: "rk1" },
        { id: "q2", uri: "spotify:track:q2", name: "Q2", uid: "u2", _rowKey: "rk2" },
      ],
    });
    const { result } = renderHook(() => {
      const data = useModalDataRuntime(core);
      const lyrTv = useModalLyricsTvRuntime(core, data);
      const actRt = useModalActionsRuntime(core, data);
      return { data, lyrTv, actRt };
    });

    mockedRpc.createPlaylist.mockResolvedValueOnce({ ok: true, playlist: { id: "new1", name: "N", uri: "spotify:playlist:new1" } });
    mockedRpc.createPlaylist.mockResolvedValueOnce({ ok: false, error: "fail" });
    mockedRpc.createPlaylist.mockResolvedValueOnce({ ok: true, playlist: { id: "new2", name: "N2", uri: "spotify:playlist:new2" } });
    mockedRpc.addTrackToPlaylist.mockResolvedValueOnce({ ok: true });
    mockedRpc.createPlaylist.mockResolvedValueOnce({ ok: true, playlist: { id: "new3", name: "N3", uri: "spotify:playlist:new3" } });
    mockedRpc.addTrackToPlaylist.mockResolvedValueOnce({ ok: false, error: "addfail" });
    mockedRpc.createPlaylist.mockResolvedValueOnce({ ok: false, error: "c" });

    await act(async () => {
      await result.current.actRt.playlist.handleCreatePlaylist("N", "desc");
      await result.current.actRt.playlist.handleCreatePlaylist("F");
      await result.current.actRt.playlist.handleCreatePlaylistWithTrack("N2", "d", "spotify:track:1");
      await result.current.actRt.playlist.handleCreatePlaylistWithTrack("N3", "d", "spotify:track:2");
      await result.current.actRt.playlist.handleCreatePlaylistWithTrack("Bad", "d", "spotify:track:3");
    });

    mockedRpc.updatePlaylistDetails.mockResolvedValueOnce({ ok: true });
    mockedRpc.updatePlaylistDetails.mockResolvedValueOnce({ ok: false, error: "u" });
    await act(async () => {
      expect(await result.current.actRt.playlist.handleUpdatePlaylistDetails("pl1", "New", "D")).toBe(true);
      expect(await result.current.actRt.playlist.handleUpdatePlaylistDetails("pl1", "Bad", "D")).toBe(false);
    });

    mockedRpc.deletePlaylist.mockResolvedValueOnce({ ok: true, folders: [], pinned_playlists: [] });
    mockedRpc.deletePlaylist.mockResolvedValueOnce({ ok: false, error: "d" });
    await act(async () => {
      expect(await result.current.actRt.playlist.handleDeletePlaylist({ id: "pl1", name: "Old", uri: "spotify:playlist:pl1" })).toBe(true);
      expect(await result.current.actRt.playlist.handleDeletePlaylist({ id: "pl2", name: "X", uri: "spotify:playlist:pl2" })).toBe(false);
    });

    mockedRpc.reorderPlaylistTracks.mockResolvedValueOnce({ ok: true });
    mockedRpc.reorderPlaylistTracks.mockResolvedValueOnce({ ok: false, error: "r" });
    mockedRpc.reorderPlaylistTracks.mockRejectedValueOnce(new Error("r2"));
    await act(async () => {
      expect(await result.current.actRt.playlist.handleReorderPlaylistTrack("pl1", 0, 1, [], raw.drill.playlistTracks)).toBe(true);
      expect(await result.current.actRt.playlist.handleReorderPlaylistTrack("pl1", 0, 1, [])).toBe(false);
      expect(await result.current.actRt.playlist.handleReorderPlaylistTrack("pl1", 0, 1, [])).toBe(false);
    });

    // Queue play success (with 600ms refresh) & failure rollback
    mockedRpc.playTracks.mockResolvedValueOnce({ ok: true });
    mockedRpc.getQueue.mockResolvedValue({ ok: true, queue: [] });
    await act(async () => {
      await result.current.actRt.queue.handlePlayQueueTrack(raw.lib.queueTracks[0], 0);
      vi.advanceTimersByTime(650);
    });
    mockedRpc.playTracks.mockResolvedValueOnce({ ok: false, error: "playfail" });
    mockedRpc.playTracks.mockRejectedValueOnce(new Error("playthrow"));
    await act(async () => {
      await result.current.actRt.queue.handlePlayQueueTrack(raw.lib.queueTracks[0], 0);
      await result.current.actRt.queue.handlePlayQueueTrack(raw.lib.queueTracks[0], 0);
    });

    // Queue reorder, remove, clear
    mockedRpc.reorderQueueTrack.mockResolvedValueOnce({ ok: true });
    mockedRpc.reorderQueueTrack.mockResolvedValueOnce({ ok: false, error: "rq" });
    mockedRpc.reorderQueueTrack.mockRejectedValueOnce(new Error("rq2"));
    mockedRpc.removeQueueTrack.mockResolvedValueOnce({ ok: true });
    mockedRpc.removeQueueTrack.mockResolvedValueOnce({ ok: false, error: "rm" });
    mockedRpc.removeQueueTrack.mockRejectedValueOnce(new Error("rm2"));
    mockedRpc.clearQueue.mockResolvedValueOnce({ ok: true });
    mockedRpc.clearQueue.mockResolvedValueOnce({ ok: false, error: "cl" });
    mockedRpc.clearQueue.mockRejectedValueOnce(new Error("cl2"));
    await act(async () => {
      expect(await result.current.actRt.queue.handleReorderQueueTrack(0, 1, [])).toBe(true);
      expect(await result.current.actRt.queue.handleReorderQueueTrack(0, 1, [])).toBe(false);
      expect(await result.current.actRt.queue.handleReorderQueueTrack(0, 1, [])).toBe(false);
      await result.current.actRt.queue.handleRemoveQueueTrack(raw.lib.queueTracks[0], 0);
      await result.current.actRt.queue.handleRemoveQueueTrack(raw.lib.queueTracks[0], 0);
      await result.current.actRt.queue.handleRemoveQueueTrack({ uri: "spotify:track:q2", name: "Q2" }, 1);
      await result.current.actRt.queue.handleClearQueue();
      await result.current.actRt.queue.handleClearQueue();
      await result.current.actRt.queue.handleClearQueue();
    });

    // Playback modes: like, repeat, shuffle
    mockedRpc.setRepeat.mockResolvedValueOnce({ ok: true });
    mockedRpc.setRepeat.mockResolvedValueOnce({ ok: false, error: "rep" });
    mockedRpc.setRepeat.mockRejectedValueOnce(new Error("rep2"));
    mockedRpc.setShuffle.mockResolvedValueOnce({ ok: true });
    mockedRpc.setShuffle.mockResolvedValueOnce({ ok: false, error: "sh" });
    mockedRpc.setShuffle.mockRejectedValueOnce(new Error("sh2"));
    await act(async () => {
      await result.current.actRt.pbModes.handleToggleLike();
      await result.current.actRt.pbModes.handleToggleRepeat();
      await result.current.actRt.pbModes.handleToggleRepeat();
      await result.current.actRt.pbModes.handleToggleRepeat();
      await result.current.actRt.pbModes.handleSetShuffle(true);
      await result.current.actRt.pbModes.handleSetShuffle(false);
      await result.current.actRt.pbModes.handleSetShuffle(true);
    });
    expect(executeToggleLikeRequest).toHaveBeenCalled();
    expect(dispatchNotification).toHaveBeenCalled();
    expect(result.current.lyrTv.trackName).toBe("Song");
    vi.useRealTimers();
  });
});
