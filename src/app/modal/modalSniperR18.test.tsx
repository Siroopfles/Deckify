import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import type { AlbumItem, ArtistItem, PinnedPlaylistItem, PlaylistItem, ShowItem, StatusResponse, TrackItem, ViewMode } from "../../contracts/types";
import type { usePlaybackStatus } from "../../shared/hooks/usePlaybackStatus";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockToast = vi.hoisted(() => vi.fn());
const mockListeners = vi.hoisted(() => new Map<string, Set<(...args: unknown[]) => void>>());

vi.mock("@decky/api", () => ({
  toaster: { toast: mockToast },
  callable: () => async () => ({}),
  addEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    const set = mockListeners.get(event) ?? new Set();
    set.add(fn);
    mockListeners.set(event, set);
  }),
  removeEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    mockListeners.get(event)?.delete(fn);
  }),
}));

const mockRpc = vi.hoisted(() => ({
  getQueue: vi.fn(), startRadio: vi.fn(), addToQueue: vi.fn(), addTrackToPlaylist: vi.fn(),
  removeTrackFromPlaylist: vi.fn(), managePlaylistFolder: vi.fn(), setSetting: vi.fn(),
  createPlaylist: vi.fn(), updatePlaylistDetails: vi.fn(), deletePlaylist: vi.fn(),
  reorderPlaylistTracks: vi.fn(), playTracks: vi.fn(), reorderQueueTrack: vi.fn(),
  removeQueueTrack: vi.fn(), clearQueue: vi.fn(), toggleLike: vi.fn(), setRepeat: vi.fn(),
  setShuffle: vi.fn(), getDevices: vi.fn(), transferPlayback: vi.fn(), getPlaylistTracks: vi.fn(),
  getAlbumTracks: vi.fn(), getArtistTopTracks: vi.fn(), getArtistAlbums: vi.fn(),
  getArtistAllTracks: vi.fn(), getArtistInfo: vi.fn(), getShowEpisodes: vi.fn(),
  getLyrics: vi.fn(), getOfflineDownloadsList: vi.fn(), setTravelMode: vi.fn(),
  toggleOfflineDownload: vi.fn(), switchAudioBackend: vi.fn(), getJamStatus: vi.fn(),
  setNativeMix: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) => (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

const mockPlaybackState = vi.hoisted(() => ({
  initialStatus: null as StatusResponse | null,
  refreshStatus: vi.fn(),
  scrubTo: vi.fn(),
  scrubDelta: vi.fn(),
}));

vi.mock("../../shared/hooks/usePlaybackStatus", () => ({
  usePlaybackStatus: () => {
    const [status, setStatus] = useState<StatusResponse | null>(mockPlaybackState.initialStatus);
    return {
      status, setStatus, currentPositionMs: 0, refreshStatus: mockPlaybackState.refreshStatus,
      clock: { positionMs: 0, durationMs: 180000, isPlaying: Boolean(status?.is_playing), scrubTo: mockPlaybackState.scrubTo, scrubDelta: mockPlaybackState.scrubDelta },
      fsmState: "idle", deviceScope: "local", reason: null, beginOptimisticIntent: vi.fn(),
    };
  },
}));

import * as listNavigation from "../../shared/utils/listNavigation";
import { findCollectionPlaylistTarget, formatLowDiskMsg, runPlayTrackRequest, useModalActionsRuntime, useModalDataRuntime, useModalLyricsTvRuntime } from "./modalDrilldowns";
import { useModalLyricsHandlers, useModalOfflineAndTravelHandlers, useModalOfflineSync, useModalOpenArtistAndShowHandlers, useModalOpenCollectionHandlers, useModalPlaybackCore } from "./DeckifyExpandedModal";
import { focusAfterTravelExit, handleModalCancelEvent, handleTriggerListJump, useModalEngineSwitchFocusEffect, useModalNavRuntime, useModalTabLoadEffects, useModalToastAndPill, useModalToggleMix, type ModalCancelCtx, type StoppableEvent } from "./modalChordHandlers";
import { useModalCoreState } from "./modalTabRenderer";

function deferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeClock() {
  return { positionMs: 0, durationMs: 180000, isPlaying: false, scrubTo: vi.fn(), scrubDelta: vi.fn() } as unknown as ReturnType<typeof usePlaybackStatus>["clock"];
}

function useFullModalRuntime() {
  const core = useModalCoreState();
  const data = useModalDataRuntime(core);
  const lyrTv = useModalLyricsTvRuntime(core, data);
  const actRt = useModalActionsRuntime(core, data);
  const navRt = useModalNavRuntime(core, data, lyrTv, actRt);
  return { core, data, lyrTv, actRt, navRt };
}

function emitDeckyEvent(name: string, payload: unknown) {
  for (const fn of mockListeners.get(name) ?? []) fn(payload);
}

describe("modalDrilldowns sniper R18", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListeners.clear();
    mockPlaybackState.initialStatus = null;
    for (const fn of Object.values(mockRpc)) fn.mockResolvedValue({ ok: true });
  });
  afterEach(() => { vi.useRealTimers(); });

  it("covers helper fallbacks in modalDrilldowns", async () => {
    expect(findCollectionPlaylistTarget([], { type: "playlist", name: "Empty", uri: "spotify:playlist:" })?.id).toBe("");
    expect(formatLowDiskMsg("bad")).toContain("3 GB");
    expect(formatLowDiskMsg(2.5)).toContain("2.5 GB");
    await runPlayTrackRequest("", "spotify:playlist:1", undefined, undefined);
    expect(mockRpc.playTracks).toHaveBeenLastCalledWith("spotify:playlist:1", null, null, 0);
    await runPlayTrackRequest("", undefined, ["spotify:track:1"], undefined);
    expect(mockRpc.playTracks).toHaveBeenLastCalledWith(null, null, ["spotify:track:1"], 0);
    await runPlayTrackRequest("", undefined, [], 2);
    expect(mockRpc.playTracks).toHaveBeenLastCalledWith(null, null, null, 0);
  });

  it("covers loadQueue mid-flight grab guard, mergeQueueRowKeys, and track/folder/pin guards", async () => {
    const { result } = renderHook(() => useFullModalRuntime());
    mockRpc.getQueue
      .mockResolvedValueOnce({ ok: true, queue: [{ name: "A" } as TrackItem, { name: "B", uid: "u2" } as TrackItem] })
      .mockResolvedValueOnce({ ok: true, queue: [{ name: "A2" } as TrackItem, { name: "B2", uid: "u2" } as TrackItem] });
    await act(async () => { await result.current.data.loaders.loadQueue(); });
    await act(async () => { await result.current.data.loaders.loadQueue(); });

    const qDef = deferred<{ ok: boolean; queue: TrackItem[] }>();
    mockRpc.getQueue.mockReturnValueOnce(qDef.promise);
    let qPromise!: Promise<void>;
    act(() => { qPromise = result.current.data.loaders.loadQueue(); });
    result.current.core.ui.isGrabbingRef.current = true;
    await act(async () => { qDef.resolve({ ok: true, queue: [{ name: "Stale" } as TrackItem] }); await qPromise; });
    result.current.core.ui.isGrabbingRef.current = false;

    await act(async () => {
      await result.current.actRt.trackActions.handleAddTrackToPlaylist("p1", "PL");
      await result.current.actRt.trackActions.handleRemoveTrackFromActivePlaylist();
    });
    expect(mockRpc.addTrackToPlaylist).not.toHaveBeenCalled();

    mockRpc.addToQueue.mockResolvedValueOnce({ ok: false });
    mockRpc.addTrackToPlaylist.mockResolvedValueOnce({ ok: false });
    mockRpc.removeTrackFromPlaylist.mockResolvedValueOnce({ ok: false });
    mockRpc.managePlaylistFolder.mockResolvedValueOnce({ ok: false });
    mockRpc.createPlaylist
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, playlist: { id: "p9", name: "N", uri: "spotify:playlist:9" } });
    mockRpc.addTrackToPlaylist.mockResolvedValueOnce({ ok: false });
    mockRpc.updatePlaylistDetails.mockResolvedValueOnce({ ok: false });
    mockRpc.deletePlaylist.mockResolvedValueOnce({ ok: false });
    mockRpc.reorderPlaylistTracks.mockResolvedValueOnce({ ok: false });

    await act(async () => {
      await result.current.actRt.trackActions.handleStartRadio({} as TrackItem);
      await result.current.actRt.trackActions.handleStartArtistRadio({ id: "" } as ArtistItem);
      await result.current.actRt.trackActions.handleStartAlbumRadio({ id: "" } as AlbumItem);
      await result.current.actRt.trackActions.handleAddToQueue({ uri: "spotify:track:1", name: "T" } as TrackItem);
      await result.current.actRt.trackActions.handleRemovePlaylistTrack("p1", {} as TrackItem, 0);
      await result.current.actRt.folderPin.handleCreateFolder("F");
      await result.current.actRt.playlist.handleCreatePlaylist("P");
      await result.current.actRt.playlist.handleCreatePlaylistWithTrack("P", "", "spotify:track:1");
      await result.current.actRt.playlist.handleCreatePlaylistWithTrack("P2", "", "spotify:track:2");
      await result.current.actRt.playlist.handleUpdatePlaylistDetails("p1", "N", "D");
      await result.current.actRt.playlist.handleDeletePlaylist({ id: "p1", name: "P", uri: "spotify:playlist:1" });
      await result.current.actRt.playlist.handleReorderPlaylistTrack("p1", 0, 1, []);
    });

    act(() => {
      result.current.core.drill.setActivePlaylist({ id: "p1", name: "P", uri: "spotify:playlist:1" });
      result.current.core.drill.setPlaylistTracks([{ name: "T", uri: "spotify:track:1", _rowKey: "rk-a" } as TrackItem]);
      result.current.core.drill.setActionTrack({ name: "T", uri: "spotify:track:1", _rowKey: "rk-b" } as TrackItem);
    });
    mockRpc.removeTrackFromPlaylist.mockResolvedValueOnce({ ok: true });
    await act(async () => { await result.current.actRt.trackActions.handleRemoveTrackFromActivePlaylist(); });

    mockRpc.setSetting.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await result.current.actRt.folderPin.handleTogglePin({ type: "playlist", name: "Pin", uri: "spotify:playlist:pin" });
      await result.current.actRt.folderPin.handleTogglePin({ type: "playlist", name: "Pin", uri: "spotify:playlist:pin" });
    });
    act(() => { result.current.core.playback.setStatus({} as unknown as StatusResponse); });
    mockRpc.setSetting.mockResolvedValueOnce({ ok: true, settings: { device_name: "D" } }).mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await result.current.actRt.folderPin.handleTogglePin({ type: "playlist", name: "Pin2", uri: "spotify:playlist:pin2" });
      await result.current.actRt.folderPin.handleTogglePin({ type: "playlist", name: "Pin3", uri: "spotify:playlist:pin3" });
    });
    act(() => { result.current.core.playback.setStatus({} as unknown as StatusResponse); });
    mockRpc.deletePlaylist.mockResolvedValueOnce({ ok: true, pinned_playlists: [] });
    await act(async () => { await result.current.actRt.playlist.handleDeletePlaylist({ id: "p9", name: "P", uri: "spotify:playlist:9" }); });
  });

  it("covers queue rollback stale-seq and like/repeat/shuffle stale-seq + rollbacks", async () => {
    const { result } = renderHook(() => useFullModalRuntime());
    mockRpc.playTracks.mockResolvedValueOnce({ ok: false });
    mockRpc.clearQueue.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.actRt.queue.handlePlayQueueTrack({ name: "Q", uri: "spotify:track:q" } as TrackItem, 0);
      await result.current.actRt.queue.handleClearQueue();
    });

    const reord1 = deferred<{ ok: boolean }>(); const reord2 = deferred<{ ok: boolean }>();
    mockRpc.reorderQueueTrack.mockReturnValueOnce(reord1.promise).mockReturnValueOnce(reord2.promise);
    let r1!: Promise<boolean>; let r2!: Promise<boolean>;
    act(() => { r1 = result.current.actRt.queue.handleReorderQueueTrack(0, 1, []); r2 = result.current.actRt.queue.handleReorderQueueTrack(0, 1, []); });
    await act(async () => { reord1.resolve({ ok: false }); reord2.resolve({ ok: false }); await Promise.all([r1, r2]); });

    const rem1 = deferred<{ ok: boolean }>(); const rem2 = deferred<{ ok: boolean }>();
    mockRpc.removeQueueTrack.mockReturnValueOnce(rem1.promise).mockReturnValueOnce(rem2.promise);
    let rm1!: Promise<void>; let rm2!: Promise<void>;
    act(() => { rm1 = result.current.actRt.queue.handleRemoveQueueTrack({} as TrackItem, 0); rm2 = result.current.actRt.queue.handleRemoveQueueTrack({} as TrackItem, 0); });
    await act(async () => { rem1.resolve({ ok: false }); rem2.resolve({ ok: false }); await Promise.all([rm1, rm2]); });

    await act(async () => { await result.current.actRt.pbModes.handleToggleLike(); });
    expect(mockRpc.toggleLike).not.toHaveBeenCalled();

    act(() => {
      result.current.core.playback.setStatus({ track: { id: "t1", name: "Song", is_liked: false }, repeat_state: "context", shuffle_state: false } as unknown as StatusResponse);
    });

    const lk1 = deferred<{ ok: boolean }>(); const lk2 = deferred<{ ok: boolean }>();
    mockRpc.toggleLike.mockReturnValueOnce(lk1.promise).mockReturnValueOnce(lk2.promise);
    let pLk1!: Promise<void>; let pLk2!: Promise<void>;
    act(() => { pLk1 = result.current.actRt.pbModes.handleToggleLike("t1"); pLk2 = result.current.actRt.pbModes.handleToggleLike("t1"); });
    await act(async () => { lk1.reject(new Error("stale")); lk2.resolve({ ok: false }); await Promise.all([pLk1, pLk2]); });

    const rp1 = deferred<{ ok: boolean }>(); const rp2 = deferred<{ ok: boolean }>();
    const rp3 = deferred<{ ok: boolean }>(); const rp4 = deferred<{ ok: boolean }>();
    mockRpc.setRepeat.mockReturnValueOnce(rp1.promise).mockReturnValueOnce(rp2.promise).mockReturnValueOnce(rp3.promise).mockReturnValueOnce(rp4.promise);
    let pRp1!: Promise<void>; let pRp2!: Promise<void>; let pRp3!: Promise<void>; let pRp4!: Promise<void>;
    act(() => { pRp1 = result.current.actRt.pbModes.handleToggleRepeat(); pRp2 = result.current.actRt.pbModes.handleToggleRepeat(); });
    await act(async () => { rp1.resolve({ ok: true }); rp2.resolve({ ok: false }); await Promise.all([pRp1, pRp2]); });
    act(() => { pRp3 = result.current.actRt.pbModes.handleToggleRepeat(); pRp4 = result.current.actRt.pbModes.handleToggleRepeat(); });
    await act(async () => { rp3.reject(new Error("stale-rep")); rp4.resolve({ ok: true }); await Promise.all([pRp3, pRp4]); });

    const sh1 = deferred<{ ok: boolean }>(); const sh2 = deferred<{ ok: boolean }>();
    const sh3 = deferred<{ ok: boolean }>(); const sh4 = deferred<{ ok: boolean }>();
    mockRpc.setShuffle.mockReturnValueOnce(sh1.promise).mockReturnValueOnce(sh2.promise).mockReturnValueOnce(sh3.promise).mockReturnValueOnce(sh4.promise);
    let pSh1!: Promise<void>; let pSh2!: Promise<void>; let pSh3!: Promise<void>; let pSh4!: Promise<void>;
    act(() => { pSh1 = result.current.actRt.pbModes.handleSetShuffle(true); pSh2 = result.current.actRt.pbModes.handleSetShuffle(false); });
    await act(async () => { sh1.resolve({ ok: true }); sh2.resolve({ ok: false }); await Promise.all([pSh1, pSh2]); });
    act(() => { pSh3 = result.current.actRt.pbModes.handleSetShuffle(true); pSh4 = result.current.actRt.pbModes.handleSetShuffle(false); });
    await act(async () => { sh3.reject(new Error("stale-shuf")); sh4.resolve({ ok: true }); await Promise.all([pSh3, pSh4]); });

    act(() => { result.current.core.playback.setStatus(null); });
    mockRpc.setRepeat.mockResolvedValueOnce({ ok: true });
    mockRpc.setShuffle.mockResolvedValueOnce({ ok: true });
    await act(async () => { await result.current.actRt.pbModes.handleToggleRepeat(); await result.current.actRt.pbModes.handleSetShuffle(true); });
  });
});

describe("DeckifyExpandedModal sniper R18", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListeners.clear();
    for (const fn of Object.values(mockRpc)) fn.mockResolvedValue({ ok: true });
  });

  it("covers handleSwitchToDeck concurrent guard and fallback name", async () => {
    const devDef = deferred<{ ok: boolean; devices: Array<{ id: string; name: string }> }>();
    mockRpc.getDevices.mockReturnValueOnce(devDef.promise);
    const { result } = renderHook(() =>
      useModalPlaybackCore({ status: null, setStatus: vi.fn(), refreshStatus: vi.fn(), showToast: vi.fn(), clock: makeClock() }),
    );
    let first!: Promise<void>;
    act(() => { first = result.current.handleSwitchToDeck(); });
    await act(async () => { await result.current.handleSwitchToDeck(); });
    expect(mockRpc.getDevices).toHaveBeenCalledTimes(1);
    await act(async () => { devDef.resolve({ ok: true, devices: [{ id: "d1", name: "Deckify" }] }); await first; });
  });

  it("covers stale collection/artist/show guards and artist info updater", async () => {
    const focusedCollectionRef = { current: null as PinnedPlaylistItem | null };
    const colHook = renderHook(() =>
      useModalOpenCollectionHandlers({
        pushNavHistory: vi.fn(), showToast: vi.fn(), refreshStatus: vi.fn(), statusAudioBackend: "spotify_client",
        focusedCollectionRef, setActivePlaylist: vi.fn(), setPlaylistTracks: vi.fn(),
        setActiveAlbum: vi.fn(), setAlbumTracks: vi.fn(), setMode: vi.fn(), setLoadingContent: vi.fn(),
      }),
    );

    const pl1 = deferred<{ ok: boolean }>(); const pl2 = deferred<{ ok: boolean; tracks: TrackItem[] }>();
    mockRpc.getPlaylistTracks.mockReturnValueOnce(pl1.promise).mockReturnValueOnce(pl2.promise);
    let p1!: Promise<void>; let p2!: Promise<void>;
    act(() => {
      p1 = colHook.result.current.handleOpenPlaylist({ id: "1", name: "P1", uri: "spotify:playlist:1" });
      p2 = colHook.result.current.handleOpenPlaylist({ id: "2", name: "P2", uri: "spotify:playlist:2" });
    });
    await act(async () => { pl1.reject(new Error("stale-pl")); pl2.resolve({ ok: true, tracks: [] }); await Promise.all([p1, p2]); });

    const al1 = deferred<{ ok: boolean; tracks: TrackItem[] }>(); const al2 = deferred<{ ok: boolean; tracks: TrackItem[] }>();
    mockRpc.getAlbumTracks.mockReturnValueOnce(al1.promise).mockReturnValueOnce(al2.promise);
    let a1!: Promise<void>; let a2!: Promise<void>;
    act(() => {
      a1 = colHook.result.current.handleOpenAlbum({ id: "1", name: "A1", uri: "spotify:album:1" } as AlbumItem);
      a2 = colHook.result.current.handleOpenAlbum({ id: "2", name: "A2", uri: "spotify:album:2" } as AlbumItem);
    });
    await act(async () => { al1.resolve({ ok: true, tracks: [] }); al2.resolve({ ok: true, tracks: [] }); await Promise.all([a1, a2]); });

    let activeArtist: ArtistItem | null = null;
    const setActiveArtist = vi.fn((u: ArtistItem | null | ((prev: ArtistItem | null) => ArtistItem | null)) => {
      activeArtist = typeof u === "function" ? u(activeArtist) : u;
    });
    const artHook = renderHook(() =>
      useModalOpenArtistAndShowHandlers({
        pushNavHistory: vi.fn(), showToast: vi.fn(), activeArtistRef: { current: { id: "art1", name: "Art 1" } },
        focusedCollectionRef, artistAllTracksOffset: 0, loadingAllTracks: false, setActiveArtist,
        setArtistTopTracks: vi.fn(), setArtistAlbums: vi.fn(), setArtistAllTracks: vi.fn(),
        setArtistAllTracksOffset: vi.fn(), setArtistAllTracksHasMore: vi.fn(), setLoadingAllTracks: vi.fn(),
        setActiveShow: vi.fn(), setShowEpisodes: vi.fn(), setLoadingShowEpisodes: vi.fn(), setMode: vi.fn(), setLoadingContent: vi.fn(),
      }),
    );

    const top1 = deferred<{ ok: boolean; tracks: TrackItem[] }>(); const top2 = deferred<{ ok: boolean; tracks: TrackItem[] }>();
    const info2 = deferred<{ ok: boolean; artist: Partial<ArtistItem> }>(); const info3 = deferred<{ ok: boolean; artist: Partial<ArtistItem> }>();
    mockRpc.getArtistTopTracks.mockReturnValueOnce(top1.promise).mockReturnValueOnce(top2.promise);
    mockRpc.getArtistAlbums.mockResolvedValue({ ok: true, albums: [] });
    mockRpc.getArtistAllTracks.mockResolvedValue({ ok: true, tracks: [], next_album_offset: undefined, has_more: false });
    mockRpc.getArtistInfo.mockReturnValueOnce(info2.promise).mockReturnValueOnce(info3.promise);

    let ar1!: Promise<void>; let ar2!: Promise<void>;
    act(() => { ar1 = artHook.result.current.handleOpenArtist({ id: "art1", name: "A1" }); ar2 = artHook.result.current.handleOpenArtist({ id: "art2", name: "A2" }); });
    await act(async () => {
      top1.resolve({ ok: true, tracks: [] }); top2.resolve({ ok: true, tracks: [] }); await Promise.all([ar1, ar2]);
      info2.resolve({ ok: true, artist: { id: "art2", image_url: "img2" } }); await Promise.resolve();
    });
    expect(activeArtist).toEqual(expect.objectContaining({ id: "art2", image_url: "img2" }));

    await act(async () => {
      await artHook.result.current.handleOpenArtist({ id: "art3", name: "A3" });
      await artHook.result.current.handleOpenArtist({ id: "art4", name: "A4", image_url: "has" });
      info3.resolve({ ok: true, artist: { id: "art3", image_url: "stale" } });
      await Promise.resolve();
    });

    const lm1 = deferred<{ ok: boolean; tracks: TrackItem[] }>(); const lm2 = deferred<{ ok: boolean; tracks: TrackItem[] }>();
    mockRpc.getArtistAllTracks.mockReturnValueOnce(lm1.promise).mockReturnValueOnce(lm2.promise);
    let pLm1!: Promise<void>; let pLm2!: Promise<void>;
    act(() => { pLm1 = artHook.result.current.handleLoadMoreArtistTracks(); pLm2 = artHook.result.current.handleLoadMoreArtistTracks(); });
    await act(async () => {
      await artHook.result.current.handleOpenArtist({ id: "art5", name: "A5", image_url: "x" });
      lm1.resolve({ ok: true, tracks: [] }); lm2.reject(new Error("stale-lm")); await Promise.all([pLm1, pLm2]);
    });

    const sh1 = deferred<{ ok: boolean; episodes: unknown[] }>(); const sh2 = deferred<{ ok: boolean; episodes: unknown[] }>(); const sh3 = deferred<{ ok: boolean; episodes: unknown[] }>();
    mockRpc.getShowEpisodes.mockReturnValueOnce(sh1.promise).mockReturnValueOnce(sh2.promise).mockReturnValueOnce(sh3.promise);
    let s1!: Promise<void>; let s2!: Promise<void>; let s3!: Promise<void>;
    act(() => {
      s1 = artHook.result.current.handleOpenShow({ id: "s1", name: "S1" } as ShowItem);
      s2 = artHook.result.current.handleOpenShow({ id: "s2", name: "S2" } as ShowItem);
      s3 = artHook.result.current.handleOpenShow({ id: "s3", name: "S3" } as ShowItem);
    });
    await act(async () => { sh1.resolve({ ok: true, episodes: [] }); sh2.reject(new Error("stale-show")); sh3.resolve({ ok: true, episodes: [] }); await Promise.all([s1, s2, s3]); });
  });

  it("covers lyrics_offset_changed listener, stale fetchLyrics, and offline sync/travel fallbacks", async () => {
    const setTrackOffsetMs = vi.fn();
    const lyr1 = deferred<{ ok: boolean }>(); const lyr2 = deferred<{ ok: boolean }>();
    mockRpc.getLyrics.mockReturnValueOnce(lyr1.promise).mockReturnValueOnce(lyr2.promise);

    const lyrHook = renderHook(() =>
      useModalLyricsHandlers({
        mode: "lyrics", tvModeActive: false, trackName: "Song", artistName: "Artist", durationSec: 180,
        activeTrackId: "trk1", romanizeEnabled: false, lyricsOffset: 0, hasLyricsRef: { current: false },
        trackOffsetMsRef: { current: 0 }, setLoadingLyrics: vi.fn(), setLyricsSource: vi.fn(),
        setLyricsCached: vi.fn(), setSyncedLyrics: vi.fn(), setPlainLyrics: vi.fn(),
        setPlainRomanizedLines: vi.fn(), setLyricsOffset: vi.fn(), setTrackOffsetMs, showToast: vi.fn(), refreshStatus: vi.fn(),
      }),
    );
    act(() => {
      emitDeckyEvent("lyrics_offset_changed", { track_id: "other", offset_ms: 500 });
      emitDeckyEvent("lyrics_offset_changed", { track_id: "trk1", offset_ms: 15000 });
    });
    expect(setTrackOffsetMs).toHaveBeenCalledWith(10000);
    act(() => { lyrHook.result.current.handleNextLyricsSource(); });
    await act(async () => { lyr1.resolve({ ok: true }); lyr2.resolve({ ok: true }); await Promise.resolve(); });

    mockRpc.getOfflineDownloadsList.mockRejectedValueOnce(new Error("offline-fail"));
    const setTravelModeEnabled = vi.fn(); const setTravelModeAutoEnabled = vi.fn(); const setJamSession = vi.fn();
    renderHook(() =>
      useModalOfflineSync({
        status: { travel_mode_enabled: true, travel_mode_auto_enabled: false, jam_session: null } as unknown as StatusResponse,
        setOfflineDownloads: vi.fn(), setTravelModeEnabled, setTravelModeAutoEnabled, setJamSession, showToast: vi.fn(),
      }),
    );
    await act(async () => { await Promise.resolve(); });
    expect(setTravelModeEnabled).toHaveBeenCalledWith(true);
    expect(setTravelModeAutoEnabled).toHaveBeenCalledWith(false);
    expect(setJamSession).toHaveBeenCalledWith(null);

    const offHook = renderHook(() =>
      useModalOfflineAndTravelHandlers({
        audioBackend: "spotify_client", contentPaneRef: { current: null },
        pendingEngineSwitchDownloadRef: { current: { uri: "spotify:album:1", name: "Alb", type: "album" } },
        setTravelModeEnabled, setTravelModeAutoEnabled, setPendingEngineSwitchDownload: vi.fn(),
        loadOfflineDownloads: vi.fn().mockResolvedValue(undefined), refreshStatus: vi.fn(), showToast: vi.fn(),
      }),
    );
    mockRpc.setTravelMode.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    mockRpc.toggleOfflineDownload.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: false });
    mockRpc.switchAudioBackend.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await offHook.result.current.handleToggleTravelMode(true);
      await offHook.result.current.handleToggleTravelMode(true);
      await offHook.result.current.handleToggleOfflineDownload({ uri: "spotify:album:1", name: "Alb", type: "album", isDownloaded: true });
      await offHook.result.current.handleToggleOfflineDownload({ uri: "spotify:album:1", name: "Alb", type: "album", isDownloaded: false });
      await offHook.result.current.handleConfirmEngineSwitchDownload();
    });
  });
});

describe("modalChordHandlers sniper R18", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListeners.clear();
    mockPlaybackState.initialStatus = null;
    for (const fn of Object.values(mockRpc)) fn.mockResolvedValue({ ok: true });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("covers handleTriggerListJump null result, escapeCssAttr fallback, and rAF guards", () => {
    const pane = document.createElement("div");
    const row = document.createElement("div");
    row.setAttribute("data-deckify-list-item", "true");
    row.setAttribute("data-deckify-focused", "true");
    row.setAttribute("data-deckify-label", "Alpha");
    pane.appendChild(row);
    vi.spyOn(listNavigation, "computeListJump").mockReturnValueOnce(null);
    const showPill = vi.fn();
    handleTriggerListJump("R2", {
      modeRef: { current: "liked" }, contentPaneRef: { current: pane }, status: null,
      likedTotal: 1, likedTracksLen: 1, loadLikedTracks: vi.fn().mockResolvedValue(undefined), showPill,
    });
    expect(showPill).not.toHaveBeenCalled();

    const origCss = (globalThis as { CSS?: unknown }).CSS;
    const origRaf = globalThis.requestAnimationFrame;
    const navEntry = { mode: "liked" as const, activeAlbum: null, activeArtist: null, activePlaylist: null, activeShow: null, scrollTop: 10, focusLabel: 'A"B\\C' };
    const cancelCtx = {
      grabCancelRef: { current: null }, jamModalOpenRef: { current: false }, pendingEngineSwitchDownloadRef: { current: null },
      isCrudModalOpenRef: { current: false }, actionTrackRef: { current: null }, actionCollectionRef: { current: null },
      tvModeActiveRef: { current: false }, navigationHistoryRef: { current: [navEntry] },
      activeAlbumRef: { current: null }, activeArtistRef: { current: null }, activePlaylistRef: { current: null },
      activeShowRef: { current: null }, modeRef: { current: "playlists" }, searchQueryRef: { current: "" },
      contentPaneRef: { current: pane }, setJamModalOpen: vi.fn(), setPendingEngineSwitchDownload: vi.fn(),
      setActionTrack: vi.fn(), setActionCollection: vi.fn(), setTvLayoutOverride: vi.fn(), setMode: vi.fn(),
      setActiveAlbum: vi.fn(), setActiveArtist: vi.fn(), setActivePlaylist: vi.fn(), setActiveShow: vi.fn(),
      setSearchQuery: vi.fn(), setSearchResults: vi.fn(), setTileSearchMode: vi.fn(),
    } as unknown as ModalCancelCtx;
    const fakeEvent = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as StoppableEvent;

    try {
      (globalThis as { CSS?: unknown }).CSS = undefined;
      globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => { cb(0); return 1; }) as typeof requestAnimationFrame;
      handleModalCancelEvent(fakeEvent, cancelCtx);
      cancelCtx.navigationHistoryRef.current.push(navEntry);
      cancelCtx.contentPaneRef.current = null;
      handleModalCancelEvent(fakeEvent, cancelCtx);
      (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = undefined;
      cancelCtx.navigationHistoryRef.current.push(navEntry);
      handleModalCancelEvent(fakeEvent, cancelCtx);
      focusAfterTravelExit({ current: null });
    } finally {
      (globalThis as { CSS?: unknown }).CSS = origCss;
      globalThis.requestAnimationFrame = origRaf;
    }
  });

  it("covers engine switch focus null container, tab load effects, toggleMix guards, and toast cleanup", () => {
    vi.useFakeTimers();
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => { cb(0); return 1; }) as typeof requestAnimationFrame;
    try {
      renderHook(() => useModalEngineSwitchFocusEffect({ uri: "spotify:album:1" }, { current: null }, { current: null }));
    } finally {
      globalThis.requestAnimationFrame = origRaf;
    }

    const loadRecent = vi.fn().mockResolvedValue(undefined);
    const baseOpts = {
      tvModeActive: false, isPlaying: false, activeTrackId: "t1",
      loadFolders: vi.fn().mockResolvedValue(undefined), loadLikedTracks: vi.fn().mockResolvedValue(undefined),
      loadAlbums: vi.fn().mockResolvedValue(undefined), loadArtists: vi.fn().mockResolvedValue(undefined),
      loadRecent, loadEpisodes: vi.fn().mockResolvedValue(undefined), loadQueue: vi.fn().mockResolvedValue(undefined),
    };
    const { rerender } = renderHook(({ mode }: { mode: ViewMode }) => useModalTabLoadEffects({ ...baseOpts, mode }), { initialProps: { mode: "queue" as ViewMode } });
    rerender({ mode: "recent" });
    act(() => { vi.advanceTimersByTime(30000); });
    expect(loadRecent).toHaveBeenCalledWith(true);

    const setActivePlaylist = vi.fn(); const showToast = vi.fn();
    const mixNull = renderHook(() => useModalToggleMix({ activePlaylist: null, mixingBusy: false, setMixingBusy: vi.fn(), setActivePlaylist, showToast }));
    act(() => { void mixNull.result.current(); });
    expect(mockRpc.setNativeMix).not.toHaveBeenCalled();

    const mixActive = renderHook(() =>
      useModalToggleMix({ activePlaylist: { id: "pl1", name: "Mix", uri: "", is_mixed: true } as PlaylistItem, mixingBusy: false, setMixingBusy: vi.fn(), setActivePlaylist, showToast }),
    );
    mockRpc.setNativeMix.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    act(() => { void mixActive.result.current(); void mixActive.result.current(); });

    const seekTimer = { current: setTimeout(() => {}, 1000) as ReturnType<typeof setTimeout> | null };
    const toastHook = renderHook(() =>
      useModalToastAndPill({ toastTimer: { current: null }, pillTimerRef: { current: null }, seekDebounceTimerRef: seekTimer, setToastMsg: vi.fn(), setPillMsg: vi.fn() }),
    );
    toastHook.unmount();
  });

  it("covers cycleMode curIdx===-1 and jam polling !res.ok", async () => {
    vi.useFakeTimers();
    mockPlaybackState.initialStatus = { audio_backend: "spotify_client" } as unknown as StatusResponse;
    const { result } = renderHook(() => useFullModalRuntime());

    act(() => {
      result.current.core.availableModesRef.current.list = ["liked"];
      result.current.core.refs.modeRef.current = "now_playing";
      result.current.navRt.nav.cycleMode(1);
    });

    mockRpc.getJamStatus.mockResolvedValueOnce({ ok: false });
    act(() => { result.current.core.ui.setJamModalOpen(true); });
    await act(async () => { vi.advanceTimersByTime(4000); await Promise.resolve(); });
    expect(mockRpc.getJamStatus).toHaveBeenCalledTimes(1);
  });
});
