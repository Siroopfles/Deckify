import { useCallback, useEffect, useRef, useMemo } from "react";
import { toaster } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import { AlbumItem, ArtistItem, EpisodeItem, FolderItem, PinnedPlaylistItem, PlaylistItem, ShowItem, TrackItem, TrackMeta, StatusResponse } from "../../contracts/types";
import { isSpokenContent } from "../../shared/utils/playback";
import { assignStableRowKeys } from "../../shared/hooks/useGrabMoveOrder";
import { recordPlaylistAddCount } from "../../shared/components/TrackActionModal";

import { dispatchNotification } from "../../core/notifications";

import {
  applyOptimisticTrackLike,
  executeToggleLikeRequest,
  findCollectionPlaylistTarget,
  formatLowDiskMsg,
  runPlayTrackRequest,
} from "./modalDataHelpers";
export { findCollectionPlaylistTarget, formatLowDiskMsg, runPlayTrackRequest };

import { useModalCleanupAndLineScroll, useModalPushNavHistory, useModalTabLoadEffects, useModalToastAndPill, useModalToggleMix } from "./modalChordHandlers";
import { resolveLyricsAndTvMeta, resolveModalBackend, useModalJamHandlers, useModalSearchHistory, useModalTvEnvironmentSync, useModalTvHandlers } from "./modalOverlays";
import type { useModalCoreState } from "./modalTabRenderer";
import { useModalLyricsHandlers, useModalOfflineAndTravelHandlers, useModalOfflineSync, useModalOpenArtistAndShowHandlers, useModalOpenCollectionHandlers, useModalPlaybackCore } from "./modalCoreHooks";

export function formatActionError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const msg = raw.trim();
  return msg && msg !== "[object Object]" ? msg : fallback;
}

function mergeQueueRowKeys(prev: TrackItem[], incoming: TrackItem[]): TrackItem[] {
  const used = new Set<number>();
  return incoming.map((item) => {
    if (item._rowKey) return item;
    if (item.uid) {
      const uidIdx = prev.findIndex((p, idx) => !used.has(idx) && p.uid === item.uid && Boolean(p._rowKey));
      if (uidIdx >= 0) {
        used.add(uidIdx);
        return { ...item, _rowKey: prev[uidIdx]._rowKey };
      }
    }
    const ident = item.uri || item.id || "";
    if (ident) {
      const identIdx = prev.findIndex(
        (p, idx) => !used.has(idx) && (p.uri || p.id || "") === ident && Boolean(p._rowKey),
      );
      if (identIdx >= 0) {
        used.add(identIdx);
        return { ...item, _rowKey: prev[identIdx]._rowKey };
      }
    }
    return item;
  });
}

function buildPromotedTrackMeta(clickedTrack: TrackItem): TrackMeta {
  return {
    name: clickedTrack.name || "",
    artist: clickedTrack.artist || "",
    album: clickedTrack.album || "",
    artwork_url: clickedTrack.artwork_url || clickedTrack.image_url || null,
    image_url: clickedTrack.image_url || clickedTrack.artwork_url || null,
    duration_ms: clickedTrack.duration_ms || 0,
    uri: clickedTrack.uri,
    id: clickedTrack.id,
    track_id: clickedTrack.id,
    is_liked: clickedTrack.is_liked,
  };
}

function applyPinnedSettingUpdate(
  prev: StatusResponse | null,
  resSettings: unknown,
  next: PinnedPlaylistItem[],
): StatusResponse | null {
  if (!prev) return prev;
  const merged = resSettings
    ? { ...(prev.settings || {}), ...(resSettings as Partial<StatusResponse["settings"]>) }
    : { ...(prev.settings || {}), pinned_playlists: next };
  return { ...prev, settings: merged as StatusResponse["settings"] };
}

interface ModalLibraryLoadersCtx {
  likedTracksLengthRef: React.MutableRefObject<number>;
  isGrabbingRef: React.MutableRefObject<boolean>;
  setFolders: React.Dispatch<React.SetStateAction<FolderItem[]>>;
  setAllUserPlaylists: React.Dispatch<React.SetStateAction<PlaylistItem[]>>;
  setLikedTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setLikedTotal: React.Dispatch<React.SetStateAction<number>>;
  setSavedAlbums: React.Dispatch<React.SetStateAction<AlbumItem[]>>;
  setFollowedArtists: React.Dispatch<React.SetStateAction<ArtistItem[]>>;
  setRecentlyPlayed: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setSavedEpisodes: React.Dispatch<React.SetStateAction<EpisodeItem[]>>;
  setSavedShows: React.Dispatch<React.SetStateAction<ShowItem[]>>;
  setQueueTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setLoadingContent: React.Dispatch<React.SetStateAction<boolean>>;
}

function useModalLibraryLoaders(ctx: ModalLibraryLoadersCtx) {
  const {
    likedTracksLengthRef, isGrabbingRef, setFolders, setAllUserPlaylists,
    setLikedTracks, setLikedTotal, setSavedAlbums, setFollowedArtists,
    setRecentlyPlayed, setSavedEpisodes, setSavedShows, setQueueTracks, setLoadingContent,
  } = ctx;

  const loadFolders = useCallback(async () => {
    try {
      const res = await rpcClient.getPlaylistFolders();
      if (res.ok && res.folders) setFolders(res.folders);
      const plRes = await rpcClient.getPlaylists(0);
      if (plRes.ok && plRes.playlists) setAllUserPlaylists(plRes.playlists);
    } catch (err: unknown) { console.debug("[Deckify Modal] loadFolders failed", err); }
  }, [setFolders, setAllUserPlaylists]);

  const loadLikedTracks = useCallback(async (more = false) => {
    setLoadingContent(true);
    try {
      const res = await rpcClient.getLikedTracks(more ? likedTracksLengthRef.current : 0, false);
      if (res.ok && res.tracks) {
        setLikedTracks((prev) => (more ? [...prev, ...res.tracks!] : res.tracks!));
        if (res.total) setLikedTotal(res.total);
      }
    } catch (err: unknown) { console.debug("[Deckify Modal] loadLikedTracks failed", err); }
    setLoadingContent(false);
  }, [likedTracksLengthRef, setLikedTracks, setLikedTotal, setLoadingContent]);

  const loadAlbums = useCallback(async () => {
    setLoadingContent(true);
    try {
      const res = await rpcClient.getSavedAlbums(0);
      if (res.ok && res.albums) setSavedAlbums(res.albums);
    } catch (err: unknown) { console.debug("[Deckify Modal] loadAlbums failed", err); }
    setLoadingContent(false);
  }, [setSavedAlbums, setLoadingContent]);

  const loadArtists = useCallback(async () => {
    setLoadingContent(true);
    try {
      const res = await rpcClient.getFollowedArtists();
      if (res.ok && res.artists) setFollowedArtists(res.artists);
    } catch (err: unknown) { console.debug("[Deckify Modal] loadArtists failed", err); }
    setLoadingContent(false);
  }, [setFollowedArtists, setLoadingContent]);

  const loadRecent = useCallback(async (silent = false) => {
    if (!silent) setLoadingContent(true);
    try {
      const res = await rpcClient.getRecentlyPlayed(40);
      if (res.ok && res.tracks) setRecentlyPlayed(res.tracks);
    } catch (err: unknown) { console.debug("[Deckify Modal] loadRecent failed", err); }
    if (!silent) setLoadingContent(false);
  }, [setRecentlyPlayed, setLoadingContent]);

  const loadEpisodes = useCallback(async () => {
    setLoadingContent(true);
    try {
      const [epRes, showRes] = await Promise.all([rpcClient.getSavedEpisodes(0), rpcClient.getSavedShows(0)]);
      if (epRes.ok && epRes.episodes) setSavedEpisodes(epRes.episodes);
      if (showRes.ok && showRes.shows) setSavedShows(showRes.shows);
    } catch (err: unknown) { console.debug("[Deckify Modal] loadEpisodes failed", err); }
    setLoadingContent(false);
  }, [setSavedEpisodes, setSavedShows, setLoadingContent]);

  const loadQueue = useCallback(async () => {
    if (isGrabbingRef.current) return;
    try {
      const res = await rpcClient.getQueue();
      if (isGrabbingRef.current) return;
      if (res.ok && res.queue) {
        setQueueTracks((prev) => assignStableRowKeys(mergeQueueRowKeys(prev, res.queue as TrackItem[]), "q"));
      }
    } catch (err: unknown) { console.debug("[Deckify Modal] loadQueue failed", err); }
  }, [isGrabbingRef, setQueueTracks]);

  return { loadFolders, loadLikedTracks, loadAlbums, loadArtists, loadRecent, loadEpisodes, loadQueue };
}

interface ModalTrackActionsCtx {
  actionTrack: TrackItem | null;
  activePlaylist: PlaylistItem | null;
  playlistTracks: TrackItem[];
  setActionTrack: React.Dispatch<React.SetStateAction<TrackItem | null>>;
  setShowAddToPlaylistModal: React.Dispatch<React.SetStateAction<boolean>>;
  setPlaylistTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
  mountedRef: React.MutableRefObject<boolean>;
}

function useModalRadioHandlers(
  showToast: (msg: string) => void,
  refreshStatus: () => void,
  setActionTrack: React.Dispatch<React.SetStateAction<TrackItem | null>>,
) {
  const runStartRadio = useCallback(async (opts: {
    seedType: "track" | "artist" | "album";
    seedId: string;
    seedUri: string;
    seedName: string;
    seedArtist: string;
    successMsg: string;
  }) => {
    if (!opts.seedId && !opts.seedUri) return;
    try {
      const res = await rpcClient.startRadio(opts.seedType, opts.seedId, opts.seedUri, opts.seedName, opts.seedArtist);
      if (res?.ok) { showToast(opts.successMsg); refreshStatus(); }
      else showToast("Could not start radio — please try again.");
    } catch { showToast("Could not start radio — please try again."); }
  }, [showToast, refreshStatus]);

  const handleStartRadio = useCallback(async (t: TrackItem) => {
    setActionTrack(null);
    await runStartRadio({
      seedType: "track",
      seedId: t.id || t.uri?.replace("spotify:track:", "") || "",
      seedUri: t.uri || "", seedName: t.name || "", seedArtist: t.artist || "",
      successMsg: "Song Radio started",
    });
  }, [runStartRadio, setActionTrack]);

  const handleStartArtistRadio = useCallback(async (art: ArtistItem) => {
    await runStartRadio({
      seedType: "artist",
      seedId: art.id || "", seedUri: `spotify:artist:${art.id}`,
      seedName: art.name || "", seedArtist: art.name || "",
      successMsg: "Artist Radio started",
    });
  }, [runStartRadio]);

  const handleStartAlbumRadio = useCallback(async (alb: AlbumItem) => {
    await runStartRadio({
      seedType: "album",
      seedId: alb.id || "", seedUri: alb.uri || `spotify:album:${alb.id}`,
      seedName: alb.name || "", seedArtist: alb.artist || "",
      successMsg: "Album Radio started",
    });
  }, [runStartRadio]);

  return { runStartRadio, handleStartRadio, handleStartArtistRadio, handleStartAlbumRadio };
}

function useModalTrackActions(ctx: ModalTrackActionsCtx) {
  const {
    actionTrack, activePlaylist, playlistTracks,
    setActionTrack, setShowAddToPlaylistModal, setPlaylistTracks, showToast, refreshStatus, mountedRef,
  } = ctx;
  const radio = useModalRadioHandlers(showToast, refreshStatus, setActionTrack);

  const handleAddToQueue = useCallback(async (t: TrackItem) => {
    if (!t.uri) return;
    try {
      const res = await rpcClient.addToQueue(t.uri, "");
      if (!mountedRef.current) return;
      showToast(res.ok ? `Added to queue: ${t.name}` : `Queue error: ${formatActionError(res.error, "Failed")}`);
      setActionTrack(null);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      showToast(`Queue error: ${formatActionError(err, "Failed")}`);
      setActionTrack(null);
    }
  }, [showToast, setActionTrack, mountedRef]);

  const handleAddTrackToPlaylist = useCallback(async (playlistId: string, playlistName: string) => {
    if (!actionTrack?.uri) return;
    try {
      const res = await rpcClient.addTrackToPlaylist(playlistId, actionTrack.uri);
      if (!mountedRef.current) return;
      if (res.ok) { recordPlaylistAddCount(playlistId); showToast(`Added to ${playlistName}`); }
      else showToast(`Error adding: ${formatActionError(res.error, "Failed")}`);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      showToast(`Error adding: ${formatActionError(err, "Failed")}`);
    }
    setShowAddToPlaylistModal(false);
    setActionTrack(null);
  }, [actionTrack, showToast, setShowAddToPlaylistModal, setActionTrack, mountedRef]);

  const handleRemovePlaylistTrack = useCallback(
    async (playlistId: string, track: TrackItem, originalIndex: number): Promise<void> => {
      const prevTracks = playlistTracks;
      setPlaylistTracks((prev) =>
        prev.filter((t, idx) => (track._rowKey && t._rowKey ? t._rowKey !== track._rowKey : idx !== originalIndex)),
      );
      try {
        const res = await rpcClient.removeTrackFromPlaylist(playlistId, track.uri || "", originalIndex, track.uid || "");
        if (!res?.ok) { setPlaylistTracks(prevTracks); showToast(`Error: ${res?.error || "Failed"}`); return; }
        showToast("Removed from playlist");
      } catch { setPlaylistTracks(prevTracks); showToast("Error: Failed to remove track"); }
    },
    [playlistTracks, setPlaylistTracks, showToast],
  );

  const handleRemoveTrackFromActivePlaylist = useCallback(async () => {
    if (!activePlaylist?.id || !actionTrack?.uri) return;
    const idx = playlistTracks.findIndex(
      (t) => (actionTrack._rowKey && t._rowKey === actionTrack._rowKey) || t.uri === actionTrack.uri,
    );
    if (idx >= 0) await handleRemovePlaylistTrack(activePlaylist.id, actionTrack, idx);
    setActionTrack(null);
  }, [activePlaylist, actionTrack, playlistTracks, handleRemovePlaylistTrack, setActionTrack]);

  return { ...radio, handleAddToQueue, handleAddTrackToPlaylist, handleRemovePlaylistTrack, handleRemoveTrackFromActivePlaylist };
}

function useModalFolderAndPinHandlers(opts: {
  showToast: (msg: string) => void;
  loadFolders: () => void;
  pinnedPlaylists: PinnedPlaylistItem[];
  setStatus: React.Dispatch<React.SetStateAction<StatusResponse | null>>;
  mountedRef: React.MutableRefObject<boolean>;
}) {
  const { showToast, loadFolders, pinnedPlaylists, setStatus, mountedRef } = opts;
  const handleCreateFolder = useCallback(async (name: string) => {
    try {
      const res = await rpcClient.managePlaylistFolder("create", "", name, "");
      if (!mountedRef.current) return;
      if (res.ok) { showToast(`Folder '${name}' created`); loadFolders(); }
      else showToast(`Error: ${formatActionError(res.error, "Failed")}`);
    } catch (err: unknown) {
      if (mountedRef.current) showToast(`Error: ${formatActionError(err, "Failed")}`);
    }
  }, [showToast, loadFolders, mountedRef]);

  const handleRenameFolder = useCallback(async (folderId: string, newName: string) => {
    try {
      const res = await rpcClient.managePlaylistFolder("rename", folderId, newName, "");
      if (!mountedRef.current) return;
      if (res.ok) { showToast("Folder renamed"); loadFolders(); }
      else showToast(`Error: ${formatActionError(res.error, "Failed")}`);
    } catch (err: unknown) {
      if (mountedRef.current) showToast(`Error: ${formatActionError(err, "Failed")}`);
    }
  }, [showToast, loadFolders, mountedRef]);

  const handleDeleteFolder = useCallback(async (folderId: string, folderName: string) => {
    try {
      const res = await rpcClient.managePlaylistFolder("delete", folderId, "", "");
      if (!mountedRef.current) return;
      if (res.ok) { showToast(`Folder '${folderName}' deleted`); loadFolders(); }
      else showToast(`Error: ${formatActionError(res.error, "Failed")}`);
    } catch (err: unknown) {
      if (mountedRef.current) showToast(`Error: ${formatActionError(err, "Failed")}`);
    }
  }, [showToast, loadFolders, mountedRef]);

  const handleTogglePin = useCallback(async (item: PinnedPlaylistItem) => {
    const exists = pinnedPlaylists.some((p) => p.uri === item.uri);
    if (!exists && pinnedPlaylists.length >= 4) {
      toaster.toast({ title: "Deckify", body: "Max 4 pinned items — unpin one first", duration: 3000 });
      return;
    }
    const next = exists ? pinnedPlaylists.filter((p) => p.uri !== item.uri) : [...pinnedPlaylists, item];
    try {
      const res = await rpcClient.setSetting("pinned_playlists", next);
      if (!mountedRef.current || !res?.ok) return;
      setStatus((prev) => applyPinnedSettingUpdate(prev, res.settings, next));
      toaster.toast({ title: "Deckify", body: exists ? "Unpinned from QAM" : "Pinned to QAM", duration: 2500 });
    } catch (err: unknown) {
      if (mountedRef.current) showToast(`Error: ${formatActionError(err, "Failed to update pin")}`);
    }
  }, [pinnedPlaylists, setStatus, showToast, mountedRef]);

  return { handleCreateFolder, handleRenameFolder, handleDeleteFolder, handleTogglePin };
}

function useModalPlaylistCreateHandlers(opts: {
  setAllUserPlaylists: React.Dispatch<React.SetStateAction<PlaylistItem[]>>;
  showToast: (msg: string) => void;
  mountedRef: React.MutableRefObject<boolean>;
}) {
  const { setAllUserPlaylists, showToast, mountedRef } = opts;
  const handleCreatePlaylist = useCallback(async (name: string, description?: string) => {
    try {
      const res = await rpcClient.createPlaylist(name, false, description || "");
      if (!mountedRef.current) return;
      if (res?.ok) { if (res.playlist) setAllUserPlaylists((p) => [res.playlist!, ...p]); showToast(`Playlist '${name}' created!`); }
      else showToast(`Error: ${formatActionError(res?.error, "Failed")}`);
    } catch (err: unknown) { if (mountedRef.current) showToast(`Error: ${formatActionError(err, "Failed")}`); }
  }, [setAllUserPlaylists, showToast, mountedRef]);
  const handleCreatePlaylistWithTrack = useCallback(async (name: string, description: string, trackUri: string): Promise<void> => {
    try {
      const res = await rpcClient.createPlaylist(name, false, description || "");
      if (!mountedRef.current) return;
      if (!res?.ok || !res.playlist) { showToast(`Error: ${formatActionError(res?.error, "Failed to create playlist")}`); return; }
      setAllUserPlaylists((p) => [res.playlist!, ...p]);
      const addRes = await rpcClient.addTrackToPlaylist(res.playlist.id, trackUri);
      if (!mountedRef.current) return;
      if (addRes?.ok) { recordPlaylistAddCount(res.playlist.id); showToast(`Created '${name}' and added track`); }
      else showToast(`Created '${name}', but failed to add track: ${formatActionError(addRes?.error, "Failed")}`);
    } catch (err: unknown) { if (mountedRef.current) showToast(`Error: ${formatActionError(err, "Failed to create playlist")}`); }
  }, [setAllUserPlaylists, showToast, mountedRef]);
  return { handleCreatePlaylist, handleCreatePlaylistWithTrack };
}

function useModalPlaylistHandlers(opts: {
  activePlaylist: PlaylistItem | null;
  playlistTracks: TrackItem[];
  setAllUserPlaylists: React.Dispatch<React.SetStateAction<PlaylistItem[]>>;
  setActivePlaylist: React.Dispatch<React.SetStateAction<PlaylistItem | null>>;
  setPlaylistTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setFolders: React.Dispatch<React.SetStateAction<FolderItem[]>>;
  setStatus: React.Dispatch<React.SetStateAction<StatusResponse | null>>;
  showToast: (msg: string) => void;
  mountedRef: React.MutableRefObject<boolean>;
}) {
  const {
    activePlaylist, playlistTracks, setAllUserPlaylists, setActivePlaylist,
    setPlaylistTracks, setFolders, setStatus, showToast, mountedRef,
  } = opts;
  const { handleCreatePlaylist, handleCreatePlaylistWithTrack } = useModalPlaylistCreateHandlers({
    setAllUserPlaylists, showToast, mountedRef,
  });

  const handleUpdatePlaylistDetails = useCallback(async (playlistId: string, name: string, description: string): Promise<boolean> => {
    try {
      const res = await rpcClient.updatePlaylistDetails(playlistId, name, description);
      if (!mountedRef.current) return false;
      if (!res?.ok) { showToast(formatActionError(res?.error, "Failed to update playlist")); return false; }
      setAllUserPlaylists((prev) => prev.map((p) => (p.id === playlistId ? { ...p, name, description } : p)));
      setActivePlaylist((prev) => (prev && prev.id === playlistId ? { ...prev, name, description } : prev));
      showToast("Playlist updated");
      return true;
    } catch (err: unknown) {
      if (mountedRef.current) showToast(formatActionError(err, "Failed to update playlist"));
      return false;
    }
  }, [setAllUserPlaylists, setActivePlaylist, showToast, mountedRef]);

  const handleDeletePlaylist = useCallback(async (playlist: PlaylistItem): Promise<boolean> => {
    try {
      const res = await rpcClient.deletePlaylist(playlist.id);
      if (!mountedRef.current) return false;
      if (!res?.ok) { showToast(formatActionError(res?.error, "Failed to delete playlist")); return false; }
      setAllUserPlaylists((prev) => prev.filter((p) => p.id !== playlist.id));
      if (res.folders) setFolders(res.folders);
      if (res.pinned_playlists) {
        setStatus((prev) => (prev?.settings ? { ...prev, settings: { ...prev.settings, pinned_playlists: res.pinned_playlists } } : prev));
      }
      if (activePlaylist?.id === playlist.id) { setActivePlaylist(null); setPlaylistTracks([]); }
      showToast(`Deleted '${playlist.name}'`);
      return true;
    } catch (err: unknown) {
      if (mountedRef.current) showToast(formatActionError(err, "Failed to delete playlist"));
      return false;
    }
  }, [activePlaylist, setAllUserPlaylists, setFolders, setActivePlaylist, setPlaylistTracks, setStatus, showToast, mountedRef]);

  const handleReorderPlaylistTrack = useCallback(
    async (...args: [string, number, number, TrackItem[], TrackItem[]?]): Promise<boolean> => {
      const [playlistId, fromIndex, toIndex, nextTracks, preGrabTracks] = args;
      const prevTracks = preGrabTracks && preGrabTracks.length > 0 ? preGrabTracks : playlistTracks;
      setPlaylistTracks(nextTracks);
      try {
        const res = await rpcClient.reorderPlaylistTracks(
          playlistId, fromIndex, toIndex, "", prevTracks[fromIndex]?.uri || "",
        );
        if (!res?.ok) { setPlaylistTracks(prevTracks); showToast(res?.error || "Failed to reorder playlist"); return false; }
        return true;
      } catch { setPlaylistTracks(prevTracks); showToast("Failed to reorder playlist"); return false; }
    },
    [playlistTracks, setPlaylistTracks, showToast],
  );

  return { handleCreatePlaylist, handleCreatePlaylistWithTrack, handleUpdatePlaylistDetails, handleDeletePlaylist, handleReorderPlaylistTrack };
}

async function runOptimisticQueuePlay(params: {
  clickedTrack: TrackItem;
  idx: number;
  queueTracks: TrackItem[];
  queueSeqRef: React.MutableRefObject<number>;
  setQueueTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setStatus: React.Dispatch<React.SetStateAction<StatusResponse | null>>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
  loadQueue: () => Promise<void>;
}): Promise<void> {
  const { clickedTrack, idx, queueTracks, queueSeqRef, setQueueTracks, setStatus, showToast, refreshStatus, loadQueue } = params;
  const seq = ++queueSeqRef.current;
  const prevTracks = queueTracks;
  let prevStatus: StatusResponse | null = null;
  setQueueTracks(queueTracks.slice(idx + 1));
  const promotedMeta = buildPromotedTrackMeta(clickedTrack);
  setStatus((prev) => {
    prevStatus = prev;
    return prev
      ? { ...prev, is_playing: true, position_ms: 0, track: promotedMeta, track_meta: promotedMeta }
      : ({ is_playing: true, position_ms: 0, track: promotedMeta, track_meta: promotedMeta } as StatusResponse);
  });
  const uris = queueTracks.slice(idx).map((x) => x.uri).filter(Boolean) as string[];
  const rollback = (msg: string) => {
    if (seq === queueSeqRef.current) {
      setQueueTracks(prevTracks);
      setStatus(prevStatus);
    }
    showToast(msg);
  };
  try {
    const res = await rpcClient.playTracks(null, null, uris, 0);
    if (res && !res.ok) {
      rollback(res.error || "Failed to start playback");
      return;
    }
    showToast("Playback started");
  } catch {
    rollback("Failed to start playback");
    return;
  }
  refreshStatus();
  setTimeout(async () => { await loadQueue(); await refreshStatus(); }, 600);
}

function useModalQueueHandlers(opts: {
  queueTracks: TrackItem[];
  queueSeqRef: React.MutableRefObject<number>;
  setQueueTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setStatus: React.Dispatch<React.SetStateAction<StatusResponse | null>>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
  loadQueue: () => Promise<void>;
}) {
  const { queueTracks, queueSeqRef, setQueueTracks, setStatus, showToast, refreshStatus, loadQueue } = opts;

  const handlePlayQueueTrack = useCallback(
    (clickedTrack: TrackItem, idx: number) =>
      runOptimisticQueuePlay({ clickedTrack, idx, queueTracks, queueSeqRef, setQueueTracks, setStatus, showToast, refreshStatus, loadQueue }),
    [queueTracks, queueSeqRef, setQueueTracks, setStatus, showToast, refreshStatus, loadQueue],
  );

  const handleReorderQueueTrack = useCallback(
    async (fromIndex: number, toIndex: number, nextTracks: TrackItem[], preGrabTracks?: TrackItem[]): Promise<boolean> => {
      const seq = ++queueSeqRef.current;
      const prevTracks = preGrabTracks ?? queueTracks;
      setQueueTracks(nextTracks);
      const rollback = (errText: string) => {
        if (seq !== queueSeqRef.current) return;
        setQueueTracks(prevTracks);
        dispatchNotification({ type: "playback_error", tone: "error", priority: "critical", key: "queue-reorder-error", text: errText });
      };
      try {
        const res = await rpcClient.reorderQueueTrack(fromIndex, toIndex, (preGrabTracks ?? queueTracks)[fromIndex]?.uid || "", preGrabTracks ?? nextTracks);
        if (!res?.ok) { rollback(res?.error || "Failed to reorder queue"); return false; }
        return true;
      } catch { rollback("Failed to reorder queue"); return false; }
    },
    [queueTracks, queueSeqRef, setQueueTracks],
  );

  const handleRemoveQueueTrack = useCallback(async (track: TrackItem, index: number): Promise<void> => {
    const seq = ++queueSeqRef.current;
    const prevTracks = queueTracks;
    setQueueTracks(prevTracks.filter((q, i) => (track._rowKey && q._rowKey ? q._rowKey !== track._rowKey : i !== index)));
    const rollback = (errText: string) => {
      if (seq !== queueSeqRef.current) return;
      setQueueTracks(prevTracks);
      dispatchNotification({ type: "playback_error", tone: "error", priority: "critical", key: "queue-remove-error", text: errText });
    };
    try {
      const res = await rpcClient.removeQueueTrack(index, track.uri || "", track.uid || "", prevTracks);
      if (!res?.ok) { rollback(res?.error || "Failed to remove from queue"); return; }
      showToast("Removed from queue");
    } catch { rollback("Failed to remove from queue"); }
  }, [queueTracks, queueSeqRef, setQueueTracks, showToast]);

  const handleClearQueue = useCallback(async (): Promise<void> => {
    const prevTracks = queueTracks;
    setQueueTracks([]);
    try {
      const res = await rpcClient.clearQueue();
      if (!res?.ok) { setQueueTracks(prevTracks); showToast(res?.error || "Failed to clear queue"); return; }
      showToast("Queue cleared");
    } catch { setQueueTracks(prevTracks); showToast("Failed to clear queue"); }
  }, [queueTracks, setQueueTracks, showToast]);

  return { handlePlayQueueTrack, handleReorderQueueTrack, handleRemoveQueueTrack, handleClearQueue };
}

function useModalPlaybackModes(opts: {
  status: StatusResponse | null;
  setStatus: React.Dispatch<React.SetStateAction<StatusResponse | null>>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
  likeSeqRef: React.MutableRefObject<number>;
  repeatSeqRef: React.MutableRefObject<number>;
  shuffleSeqRef: React.MutableRefObject<number>;
}) {
  const { status, setStatus, showToast, refreshStatus, likeSeqRef, repeatSeqRef, shuffleSeqRef } = opts;
  const handleToggleLike = useCallback(async (trackId?: string) => {
    const activeTrack = status?.track_meta || status?.track;
    const activeTid = activeTrack?.track_id || activeTrack?.id;
    const tid = trackId || activeTid;
    if (!tid) return;
    const seq = ++likeSeqRef.current;
    const isCurrentTrack = tid === activeTid;
    const prevLiked = Boolean(status?.is_liked ?? activeTrack?.is_liked);
    if (isCurrentTrack) setStatus((prev) => applyOptimisticTrackLike(prev, !prevLiked));
    const rollback = (errText: string) => {
      if (seq !== likeSeqRef.current) return;
      if (isCurrentTrack) setStatus((prev) => applyOptimisticTrackLike(prev, prevLiked));
      dispatchNotification({ type: "playback_error", tone: "error", priority: "critical", key: "like-error", text: errText });
    };
    await executeToggleLikeRequest({ tid, seq, likeSeqRef, showToast, refreshStatus, rollback });
  }, [status, setStatus, showToast, refreshStatus, likeSeqRef]);

  const handleToggleRepeat = useCallback(async () => {
    const seq = ++repeatSeqRef.current;
    const current = status?.repeat_state || "off";
    const next = current === "off" ? "context" : current === "context" ? "track" : "off";
    setStatus((prev) => (prev ? { ...prev, repeat_state: next } : prev));
    const rollback = (errText: string) => {
      if (seq !== repeatSeqRef.current) return;
      setStatus((prev) => (prev ? { ...prev, repeat_state: current } : prev));
      dispatchNotification({ type: "playback_error", tone: "error", priority: "critical", key: "repeat-error", text: errText });
    };
    try {
      const res = await rpcClient.setRepeat(next, "");
      if (seq !== repeatSeqRef.current) return;
      if (res && res.ok === false) { rollback(res.error || "Failed to update Repeat"); return; }
      showToast(next === "track" ? "Repeat: Track" : next === "context" ? "Repeat: Context" : "Repeat: Off");
      refreshStatus();
    } catch { rollback("Failed to update Repeat"); }
  }, [status, setStatus, showToast, refreshStatus, repeatSeqRef]);

  const handleSetShuffle = useCallback(async (state: boolean) => {
    const seq = ++shuffleSeqRef.current;
    const prevShuffle = Boolean(status?.shuffle_state);
    setStatus((prev) => (prev ? { ...prev, shuffle_state: state } : prev));
    const rollback = (errText: string) => {
      if (seq !== shuffleSeqRef.current) return;
      setStatus((prev) => (prev ? { ...prev, shuffle_state: prevShuffle } : prev));
      dispatchNotification({ type: "playback_error", tone: "error", priority: "critical", key: "shuffle-error", text: errText });
    };
    try {
      const res = await rpcClient.setShuffle(state, "");
      if (seq !== shuffleSeqRef.current) return;
      if (res && res.ok === false) { rollback(res.error || "Failed to update Shuffle"); return; }
      showToast(state ? "Shuffle: On" : "Shuffle: Off");
      refreshStatus();
    } catch { rollback("Failed to update Shuffle"); }
  }, [status, setStatus, showToast, refreshStatus, shuffleSeqRef]);

  return { handleToggleLike, handleToggleRepeat, handleSetShuffle };
}

export function useModalDataRuntime(core: ReturnType<typeof useModalCoreState>) {
  const { mode, setMode, playback, drill, lib, ui, refs } = core;
  const { status, refreshStatus } = playback;
  const search = useModalSearchHistory({
    persistedHistory: status?.settings?.search_history,
    searchHistoryRef: refs.searchHistoryRef,
    focusedHistoryQueryRef: refs.focusedHistoryQueryRef,
    setSearchHistory: ui.setSearchHistory,
    setFocusedHistoryQuery: ui.setFocusedHistoryQuery,
  });
  const toast = useModalToastAndPill({
    toastTimer: ui.toastTimer,
    pillTimerRef: refs.pillTimerRef,
    seekDebounceTimerRef: refs.seekDebounceTimerRef,
    setToastMsg: ui.setToastMsg,
    setPillMsg: ui.setPillMsg,
  });
  const pushNavHistory = useModalPushNavHistory(refs);
  const likedTracksLengthRef = useRef(lib.likedTracks.length);
  likedTracksLengthRef.current = lib.likedTracks.length;
  const loaders = useModalLibraryLoaders({
    likedTracksLengthRef,
    isGrabbingRef: ui.isGrabbingRef,
    setFolders: lib.setFolders,
    setAllUserPlaylists: lib.setAllUserPlaylists,
    setLikedTracks: lib.setLikedTracks,
    setLikedTotal: lib.setLikedTotal,
    setSavedAlbums: lib.setSavedAlbums,
    setFollowedArtists: lib.setFollowedArtists,
    setRecentlyPlayed: lib.setRecentlyPlayed,
    setSavedEpisodes: lib.setSavedEpisodes,
    setSavedShows: lib.setSavedShows,
    setQueueTracks: lib.setQueueTracks,
    setLoadingContent: lib.setLoadingContent,
  });
  const colOpen = useModalOpenCollectionHandlers({
    pushNavHistory, showToast: toast.showToast, refreshStatus, statusAudioBackend: status?.audio_backend,
    focusedCollectionRef: refs.focusedCollectionRef, setActivePlaylist: drill.setActivePlaylist,
    setPlaylistTracks: drill.setPlaylistTracks, setActiveAlbum: drill.setActiveAlbum,
    setAlbumTracks: drill.setAlbumTracks, setMode, setLoadingContent: lib.setLoadingContent,
  });
  const artOpen = useModalOpenArtistAndShowHandlers({
    pushNavHistory, showToast: toast.showToast, activeArtistRef: refs.activeArtistRef,
    focusedCollectionRef: refs.focusedCollectionRef, artistAllTracksOffset: ui.artistAllTracksOffset,
    loadingAllTracks: ui.loadingAllTracks, setActiveArtist: drill.setActiveArtist,
    setArtistTopTracks: drill.setArtistTopTracks, setArtistAlbums: drill.setArtistAlbums,
    setArtistAllTracks: ui.setArtistAllTracks, setArtistAllTracksOffset: ui.setArtistAllTracksOffset,
    setArtistAllTracksHasMore: ui.setArtistAllTracksHasMore, setLoadingAllTracks: ui.setLoadingAllTracks,
    setActiveShow: ui.setActiveShow, setShowEpisodes: ui.setShowEpisodes,
    setLoadingShowEpisodes: ui.setLoadingShowEpisodes, setMode, setLoadingContent: lib.setLoadingContent,
  });
  const audioBackend = resolveModalBackend(status);
  const offlineSync = useModalOfflineSync({
    status, setOfflineDownloads: ui.setOfflineDownloads, setTravelModeEnabled: ui.setTravelModeEnabled,
    setTravelModeAutoEnabled: ui.setTravelModeAutoEnabled, setJamSession: ui.setJamSession, showToast: toast.showToast,
  });
  const offline = useModalOfflineAndTravelHandlers({
    audioBackend, contentPaneRef: refs.contentPaneRef,
    pendingEngineSwitchDownloadRef: ui.pendingEngineSwitchDownloadRef,
    setTravelModeEnabled: ui.setTravelModeEnabled, setTravelModeAutoEnabled: ui.setTravelModeAutoEnabled,
    setPendingEngineSwitchDownload: ui.setPendingEngineSwitchDownload,
    loadOfflineDownloads: offlineSync.loadOfflineDownloads, refreshStatus, showToast: toast.showToast,
  });
  const jam = useModalJamHandlers({
    audioBackend, setJamSession: ui.setJamSession, setJamModalOpen: ui.setJamModalOpen,
    setJamLoading: ui.setJamLoading, refreshStatus, showToast: toast.showToast,
  });
  const track = status?.track_meta || status?.track;
  refs.isSpokenRef.current = isSpokenContent(track);
  const activeTrackId = track?.track_id || track?.id || "";
  useModalTabLoadEffects({
    mode, tvModeActive: ui.tvModeActive, isPlaying: status?.is_playing, activeTrackId, ...loaders,
  });
  return { search, toast, pushNavHistory, loaders, colOpen, artOpen, audioBackend, offlineSync, offline, jam, track, activeTrackId };
}

export function useModalLyricsTvRuntime(
  core: ReturnType<typeof useModalCoreState>,
  data: ReturnType<typeof useModalDataRuntime>,
) {
  const { mode, playback, lyr, ui, refs } = core;
  const { status, refreshStatus } = playback;
  const meta = resolveLyricsAndTvMeta(data.track, status);
  const lyrics = useModalLyricsHandlers({
    mode, tvModeActive: ui.tvModeActive, trackName: meta.trackName, artistName: meta.artistName,
    durationSec: meta.durationSec, activeTrackId: data.activeTrackId, romanizeEnabled: meta.romanizeEnabled,
    karaokeEnabled: status?.settings?.lyrics_karaoke_enabled !== false,
    translationEnabled: Boolean(status?.settings?.lyrics_translation_enabled),
    lyricsOffset: lyr.lyricsOffset, hasLyricsRef: lyr.hasLyricsRef, trackOffsetMsRef: lyr.trackOffsetMsRef,
    setLoadingLyrics: lyr.setLoadingLyrics, setLyricsSource: lyr.setLyricsSource,
    setLyricsCached: lyr.setLyricsCached, setSyncedLyrics: lyr.setSyncedLyrics,
    setPlainLyrics: lyr.setPlainLyrics, setPlainRomanizedLines: lyr.setPlainRomanizedLines,
    setKlyricRaw: lyr.setKlyricRaw, setTlyricRaw: lyr.setTlyricRaw,
    setLyricsOffset: lyr.setLyricsOffset, setTrackOffsetMs: lyr.setTrackOffsetMs,
    showToast: data.toast.showToast, refreshStatus,
  });
  useModalTvEnvironmentSync({
    tvLayoutOverrideSetting: status?.settings?.tv_layout_override,
    setTvLayoutOverride: ui.setTvLayoutOverride,
    setViewportWidth: ui.setViewportWidth,
    setDockAudioSwitched: ui.setDockAudioSwitched,
  });
  const tv = useModalTvHandlers({
    tvModeActive: ui.tvModeActive, tvModeActiveRef: ui.tvModeActiveRef,
    tvVisualizerEnabled: meta.tvVisualizerEnabled, tvVisualizerStyle: meta.tvVisualizerStyle,
    contentPaneRef: refs.contentPaneRef, focusedIndexRef: ui.focusedIndexRef,
    setTvLayoutOverride: ui.setTvLayoutOverride, refreshStatus, showToast: data.toast.showToast,
  });
  useModalCleanupAndLineScroll({
    pillTimerRef: refs.pillTimerRef, seekDebounceTimerRef: refs.seekDebounceTimerRef,
    activeLineRef: lyr.activeLineRef, currentLineIndex: lyr.currentLineIndex,
  });
  return { ...meta, lyrics, tv };
}

export function useModalActionsRuntime(
  core: ReturnType<typeof useModalCoreState>,
  data: ReturnType<typeof useModalDataRuntime>,
) {
  const { playback, drill, lib, refs } = core;
  const { status, setStatus, refreshStatus, clock } = playback;
  const showToast = data.toast.showToast;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const handleToggleMix = useModalToggleMix({
    activePlaylist: drill.activePlaylist, mixingBusy: lib.mixingBusy,
    setMixingBusy: lib.setMixingBusy, setActivePlaylist: drill.setActivePlaylist, showToast,
  });
  const pb = useModalPlaybackCore({ status, setStatus, refreshStatus, showToast, clock });
  const pbModes = useModalPlaybackModes({
    status, setStatus, showToast, refreshStatus,
    likeSeqRef: refs.likeSeqRef, repeatSeqRef: refs.repeatSeqRef, shuffleSeqRef: refs.shuffleSeqRef,
  });
  const queue = useModalQueueHandlers({
    queueTracks: lib.queueTracks, queueSeqRef: refs.queueSeqRef,
    setQueueTracks: lib.setQueueTracks, setStatus, showToast, refreshStatus, loadQueue: data.loaders.loadQueue,
  });
  const trackActions = useModalTrackActions({
    actionTrack: drill.actionTrack, activePlaylist: drill.activePlaylist, playlistTracks: drill.playlistTracks,
    setActionTrack: drill.setActionTrack, setShowAddToPlaylistModal: drill.setShowAddToPlaylistModal,
    setPlaylistTracks: drill.setPlaylistTracks, showToast, refreshStatus, mountedRef,
  });
  const playlist = useModalPlaylistHandlers({
    activePlaylist: drill.activePlaylist, playlistTracks: drill.playlistTracks,
    setAllUserPlaylists: lib.setAllUserPlaylists, setActivePlaylist: drill.setActivePlaylist,
    setPlaylistTracks: drill.setPlaylistTracks, setFolders: lib.setFolders, setStatus, showToast, mountedRef,
  });
  const pinnedPlaylists: PinnedPlaylistItem[] = useMemo(() => status?.settings?.pinned_playlists ?? [], [status?.settings?.pinned_playlists]);
  const pinnedUris = useMemo(() => new Set(pinnedPlaylists.map((p) => p.uri)), [pinnedPlaylists]);
  const folderPin = useModalFolderAndPinHandlers({ showToast, loadFolders: data.loaders.loadFolders, pinnedPlaylists, setStatus, mountedRef });
  return { handleToggleMix, pb, pbModes, queue, trackActions, playlist, pinnedPlaylists, pinnedUris, folderPin };
}
