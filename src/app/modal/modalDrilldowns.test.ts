import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@decky/api", () => ({
  toaster: { toast: vi.fn() },
  callable: () => vi.fn(),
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
    tvVisualizerStyle: "bars",
  }),
  resolveModalBackend: () => "spotify_client",
  useModalJamHandlers: () => ({}),
  useModalSearchHistory: () => ({ handleRemoveHistoryQuery: vi.fn() }),
  useModalTvEnvironmentSync: () => undefined,
  useModalTvHandlers: () => ({}),
}));

vi.mock("./modalDataHelpers", async () => {
  const actual = await vi.importActual<typeof import("./modalDataHelpers")>("./modalDataHelpers");
  return {
    ...actual,
    SEEK_ACCUMULATION_WINDOW_MS: 450,
    executeToggleLikeRequest: vi.fn().mockResolvedValue(undefined),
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
  useModalFeatureModes: () => ({ featureStatuses: {}, setFeatureStatuses: vi.fn() }),
  useModalUiState: () => ({}),
}));

import { toaster } from "@decky/api";
import { dispatchNotification } from "../../core/notifications";
import { rpcClient } from "../../core/rpcClient";
import {
  findCollectionPlaylistTarget,
  formatLowDiskMsg,
  runPlayTrackRequest,
  useModalActionsRuntime,
  useModalDataRuntime,
  useModalLyricsTvRuntime,
} from "./modalDrilldowns";
import { useModalNavRuntime } from "./modalChordHandlers";

function makeCore(overrides: Record<string, any> = {}) {
  let statusVal: any = {
    is_playing: true,
    repeat_state: "off",
    shuffle_state: false,
    audio_backend: "spotify_client",
    track_meta: { id: "t1", track_id: "t1", uri: "spotify:track:t1", name: "Song", is_liked: false },
    settings: { pinned_playlists: [] },
  };
  let playlistTracksVal: any[] = [{ id: "t1", uri: "spotify:track:t1", name: "Song", _rowKey: "rk1" }];
  let queueTracksVal: any[] = [{ id: "q1", uri: "spotify:track:q1", name: "Q1", uid: "u1", _rowKey: "qrk1" }];
  return {
    mode: "playlists",
    setMode: vi.fn(),
    availableModesRef: { current: { list: ["now_playing", "playlists", "queue"] } },
    playback: {
      status: statusVal,
      setStatus: vi.fn((fnOrVal: any) => {
        statusVal = typeof fnOrVal === "function" ? fnOrVal(statusVal) : fnOrVal;
      }),
      refreshStatus: vi.fn(),
      clock: { scrubTo: vi.fn() },
    },
    drill: {
      activePlaylist: { id: "pl1", uri: "spotify:playlist:pl1", name: "My PL", is_mixed: false },
      setActivePlaylist: vi.fn(),
      playlistTracks: playlistTracksVal,
      setPlaylistTracks: vi.fn((fnOrVal: any) => {
        playlistTracksVal = typeof fnOrVal === "function" ? fnOrVal(playlistTracksVal) : fnOrVal;
      }),
      setActiveAlbum: vi.fn(),
      setAlbumTracks: vi.fn(),
      setActiveArtist: vi.fn(),
      setArtistTopTracks: vi.fn(),
      setArtistAlbums: vi.fn(),
      setActiveShow: vi.fn(),
      setShowEpisodes: vi.fn(),
      actionTrack: { id: "t1", uri: "spotify:track:t1", name: "Song", _rowKey: "rk1" },
      setActionTrack: vi.fn(),
      setActionCollection: vi.fn(),
      setShowAddToPlaylistModal: vi.fn(),
      showAddToPlaylistModal: false,
      actionCollection: null,
      playlistPickerOpen: false,
      setPlaylistPickerOpen: vi.fn(),
    },
    lib: {
      likedTracks: [{ id: "l1", uri: "spotify:track:l1", name: "L1" }],
      likedTotal: 20,
      setFolders: vi.fn(),
      setAllUserPlaylists: vi.fn(),
      setLikedTracks: vi.fn((fnOrVal: any) => (typeof fnOrVal === "function" ? fnOrVal([]) : fnOrVal)),
      setLikedTotal: vi.fn(),
      setSavedAlbums: vi.fn(),
      setFollowedArtists: vi.fn(),
      setRecentlyPlayed: vi.fn(),
      setSavedEpisodes: vi.fn(),
      setSavedShows: vi.fn(),
      queueTracks: queueTracksVal,
      setQueueTracks: vi.fn((fnOrVal: any) => {
        queueTracksVal = typeof fnOrVal === "function" ? fnOrVal(queueTracksVal) : fnOrVal;
      }),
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
      toastTimer: { current: null },
      setToastMsg: vi.fn(),
      setPillMsg: vi.fn(),
      setSearchHistory: vi.fn(),
      setFocusedHistoryQuery: vi.fn(),
      isGrabbing: false,
      isGrabbingRef: { current: false },
      setIsGrabbing: vi.fn(),
      isCrudModalOpen: false,
      isCrudModalOpenRef: { current: false },
      setIsCrudModalOpen: vi.fn(),
      setPendingEditPlaylist: vi.fn(),
      setPendingDeletePlaylist: vi.fn(),
      artistAllTracksOffset: 0,
      loadingAllTracks: false,
      setArtistAllTracks: vi.fn(),
      setArtistAllTracksOffset: vi.fn(),
      setArtistAllTracksHasMore: vi.fn(),
      setLoadingAllTracks: vi.fn(),
      setShowEpisodes: vi.fn(),
      setLoadingShowEpisodes: vi.fn(),
      setOfflineDownloads: vi.fn(),
      setTravelModeEnabled: vi.fn(),
      setTravelModeAutoEnabled: vi.fn(),
      setJamSession: vi.fn(),
      jamModalOpen: false,
      jamModalOpenRef: { current: false },
      setJamModalOpen: vi.fn(),
      setJamLoading: vi.fn(),
      pendingEngineSwitchDownloadRef: { current: null },
      setPendingEngineSwitchDownload: vi.fn(),
      tvModeActive: false,
      tvModeActiveRef: { current: false },
      setTvLayoutOverride: vi.fn(),
      setViewportWidth: vi.fn(),
      setDockAudioSwitched: vi.fn(),
      focusedIndexRef: { current: 0 },
      grabCommitRef: { current: null },
      grabCancelRef: { current: null },
      setSearchQuery: vi.fn(),
      setSearchResults: vi.fn(),
      setTileSearchMode: vi.fn(),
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
      modeRef: { current: "playlists" },
      navigationHistoryRef: { current: [] },
      focusedCollectionRef: { current: null },
      focusedTrackRef: { current: null },
      isSpokenRef: { current: false },
      likeSeqRef: { current: 0 },
      repeatSeqRef: { current: 0 },
      shuffleSeqRef: { current: 0 },
      queueSeqRef: { current: 0 },
      pendingSeekDeltaSecRef: { current: 0 },
      seekBaseMsRef: { current: 0 },
      currentPositionMsRef: { current: 0 },
      searchQueryRef: { current: "" },
      actionTrackRef: { current: null },
      actionCollectionRef: { current: null },
      scrollOffsetByTab: { current: {} },
      lastFocusedIndexByTab: { current: {} },
    },
    ...overrides,
  };
}

describe("modalDrilldowns", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(rpcClient.getPlaylistFolders).mockResolvedValue({ ok: true, folders: [] } as any);
    vi.mocked(rpcClient.getPlaylists).mockResolvedValue({ ok: true, playlists: [] } as any);
  });

  it("findCollectionPlaylistTarget matches by id/uri or synthesizes playlist fallback", () => {
    const existing = { id: "p1", name: "Existing", uri: "spotify:playlist:p1" };
    expect(
      findCollectionPlaylistTarget([existing], { id: "p1", name: "X", uri: "spotify:playlist:p1", type: "playlist" }),
    ).toBe(existing);
    expect(
      findCollectionPlaylistTarget([], { id: "a1", name: "Album", uri: "spotify:album:a1", type: "album" }),
    ).toBeNull();
    expect(
      findCollectionPlaylistTarget([], { name: "Synth", uri: "spotify:playlist:synth1", type: "playlist" }),
    ).toMatchObject({ id: "synth1", name: "Synth", uri: "spotify:playlist:synth1" });
  });

  it("formatLowDiskMsg uses numeric threshold or 3.0 GB default", () => {
    expect(formatLowDiskMsg(5)).toContain("5 GB");
    expect(formatLowDiskMsg("bad")).toContain("3 GB");
  });

  it("runPlayTrackRequest handles contextUri, allUris, and single track uri", async () => {
    vi.mocked(rpcClient.playTracks).mockResolvedValue({ ok: true } as any);
    await runPlayTrackRequest("u1", "ctx:1", undefined, 2);
    expect(rpcClient.playTracks).toHaveBeenLastCalledWith("ctx:1", "u1", null, 2);
    await runPlayTrackRequest("u2", undefined, ["u1", "u2"], 1);
    expect(rpcClient.playTracks).toHaveBeenLastCalledWith(null, "u2", ["u1", "u2"], 1);
    await runPlayTrackRequest("u3", undefined, undefined, undefined);
    expect(rpcClient.playTracks).toHaveBeenLastCalledWith(null, "u3", null, 0);
  });

  it("useModalDataRuntime loaders fetch folders, liked, albums, artists, recent, episodes, and queue", async () => {
    const core = makeCore();
    vi.mocked(rpcClient.getLikedTracks).mockResolvedValue({ ok: true, tracks: [{ id: "l2" }], total: 5 } as any);
    vi.mocked(rpcClient.getSavedAlbums).mockResolvedValue({ ok: true, albums: [{ id: "a1" }] } as any);
    vi.mocked(rpcClient.getFollowedArtists).mockResolvedValue({ ok: true, artists: [{ id: "ar1" }] } as any);
    vi.mocked(rpcClient.getRecentlyPlayed).mockResolvedValue({ ok: true, tracks: [{ id: "r1" }] } as any);
    vi.mocked(rpcClient.getSavedEpisodes).mockResolvedValue({ ok: true, episodes: [{ id: "e1" }] } as any);
    vi.mocked(rpcClient.getSavedShows).mockResolvedValue({ ok: true, shows: [{ id: "s1" }] } as any);
    vi.mocked(rpcClient.getQueue).mockResolvedValue({
      ok: true,
      queue: [
        { id: "q1", uri: "spotify:track:q1", uid: "u1", name: "Q1" },
        { id: "q2", uri: "spotify:track:q2", name: "Q2" },
      ],
    } as any);

    const { result } = renderHook(() => useModalDataRuntime(core as any));
    await act(async () => {
      await result.current.loaders.loadLikedTracks(true);
      await result.current.loaders.loadAlbums();
      await result.current.loaders.loadArtists();
      await result.current.loaders.loadRecent(false);
      await result.current.loaders.loadEpisodes();
      await result.current.loaders.loadQueue();
    });

    expect(core.lib.setLikedTracks).toHaveBeenCalled();
    expect(core.lib.setSavedAlbums).toHaveBeenCalledWith([{ id: "a1" }]);
    expect(core.lib.setFollowedArtists).toHaveBeenCalledWith([{ id: "ar1" }]);
    expect(core.lib.setRecentlyPlayed).toHaveBeenCalledWith([{ id: "r1" }]);
    expect(core.lib.setSavedEpisodes).toHaveBeenCalledWith([{ id: "e1" }]);
    expect(core.lib.setSavedShows).toHaveBeenCalledWith([{ id: "s1" }]);
    expect(core.lib.setQueueTracks).toHaveBeenCalled();
  });

  it("useModalActionsRuntime covers track actions, radio, playlist CRUD, queue ops, modes, folders, and pins", async () => {
    const core = makeCore();
    const { result } = renderHook(() => {
      const data = useModalDataRuntime(core as any);
      const lyrTv = useModalLyricsTvRuntime(core as any, data);
      const actRt = useModalActionsRuntime(core as any, data);
      const navRt = useModalNavRuntime(core as any, data, lyrTv, actRt);
      return { data, lyrTv, actRt, navRt };
    });

    // Radio handlers
    vi.mocked(rpcClient.startRadio).mockResolvedValue({ ok: true } as any);
    await act(async () => {
      await result.current.actRt.trackActions.handleStartRadio({ id: "t1", uri: "spotify:track:t1", name: "T1", artist: "A" } as any);
      await result.current.actRt.trackActions.handleStartArtistRadio({ id: "ar1", name: "Artist" } as any);
      await result.current.actRt.trackActions.handleStartAlbumRadio({ id: "al1", uri: "spotify:album:al1", name: "Album", artist: "A" } as any);
    });
    expect(rpcClient.startRadio).toHaveBeenCalledTimes(3);

    // Queue add, track add to playlist, remove from playlist
    vi.mocked(rpcClient.addToQueue).mockResolvedValueOnce({ ok: true } as any);
    vi.mocked(rpcClient.addTrackToPlaylist).mockResolvedValueOnce({ ok: true } as any);
    vi.mocked(rpcClient.removeTrackFromPlaylist).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.actRt.trackActions.handleAddToQueue({ uri: "spotify:track:t1", name: "Song" } as any);
      await result.current.actRt.trackActions.handleAddTrackToPlaylist("pl1", "My PL");
      await result.current.actRt.trackActions.handleRemoveTrackFromActivePlaylist();
    });

    // Playlist CRUD
    vi.mocked(rpcClient.createPlaylist).mockResolvedValue({ ok: true, playlist: { id: "new1", name: "New", uri: "spotify:playlist:new1" } } as any);
    vi.mocked(rpcClient.addTrackToPlaylist).mockResolvedValueOnce({ ok: true } as any);
    vi.mocked(rpcClient.updatePlaylistDetails).mockResolvedValueOnce({ ok: true } as any);
    vi.mocked(rpcClient.reorderPlaylistTracks).mockResolvedValueOnce({ ok: true } as any);
    vi.mocked(rpcClient.deletePlaylist).mockResolvedValueOnce({ ok: true, folders: [], pinned_playlists: [] } as any);
    await act(async () => {
      await result.current.actRt.playlist.handleCreatePlaylist("New", "desc");
      await result.current.actRt.playlist.handleCreatePlaylistWithTrack("New2", "desc", "spotify:track:t1");
      await result.current.actRt.playlist.handleUpdatePlaylistDetails("pl1", "Renamed", "d");
      await result.current.actRt.playlist.handleReorderPlaylistTrack("pl1", 0, 1, []);
      await result.current.actRt.playlist.handleDeletePlaylist({ id: "pl1", name: "My PL", uri: "spotify:playlist:pl1" } as any);
    });

    // Folder & pin handlers
    vi.mocked(rpcClient.managePlaylistFolder).mockResolvedValue({ ok: true } as any);
    vi.mocked(rpcClient.setSetting).mockResolvedValue({ ok: true, settings: { pinned_playlists: [{ uri: "u1", name: "P1", type: "playlist" }] } } as any);
    await act(async () => {
      await result.current.actRt.folderPin.handleCreateFolder("F1");
      await result.current.actRt.folderPin.handleRenameFolder("f1", "F2");
      await result.current.actRt.folderPin.handleDeleteFolder("f1", "F2");
      await result.current.actRt.folderPin.handleTogglePin({ uri: "u1", name: "P1", type: "playlist" });
    });
    expect(toaster.toast).toHaveBeenCalled();

    // Playback modes
    vi.mocked(rpcClient.setRepeat).mockResolvedValueOnce({ ok: false, error: "rep fail" } as any);
    vi.mocked(rpcClient.setShuffle).mockResolvedValueOnce({ ok: false, error: "shuf fail" } as any);
    await act(async () => {
      await result.current.actRt.pbModes.handleToggleLike();
      await result.current.actRt.pbModes.handleToggleRepeat();
      await result.current.actRt.pbModes.handleSetShuffle(true);
    });
    expect(dispatchNotification).toHaveBeenCalled();

    // Queue ops
    vi.mocked(rpcClient.playTracks).mockResolvedValueOnce({ ok: false, error: "nope" } as any);
    vi.mocked(rpcClient.reorderQueueTrack).mockResolvedValueOnce({ ok: false, error: "reord fail" } as any);
    vi.mocked(rpcClient.removeQueueTrack).mockResolvedValueOnce({ ok: false, error: "rem fail" } as any);
    vi.mocked(rpcClient.clearQueue).mockResolvedValueOnce({ ok: true } as any);
    await act(async () => {
      await result.current.actRt.queue.handlePlayQueueTrack({ id: "q1", uri: "spotify:track:q1", name: "Q1" } as any, 0);
      await result.current.actRt.queue.handleReorderQueueTrack(0, 1, []);
      await result.current.actRt.queue.handleRemoveQueueTrack({ id: "q1", uri: "spotify:track:q1", _rowKey: "qrk1" } as any, 0);
      await result.current.actRt.queue.handleClearQueue();
    });

    // Nav runtime
    act(() => {
      result.current.navRt.nav.handleFocusTrack({ id: "t1", name: "Song" } as any, 0);
      result.current.navRt.nav.cycleMode(1);
    });
    expect(core.setMode).toHaveBeenCalledWith("queue");
  });
});
