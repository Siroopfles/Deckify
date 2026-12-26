import { ComponentType, FC, useState, useEffect, useCallback, useRef } from "react";
import { ModalRoot } from "@decky/ui";
import { addEventListener, removeEventListener, toaster } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import { AlbumItem, ArtistItem, EpisodeItem, JamSessionStatus, NavHistoryEntry, OfflineDownloadItem, PinnedPlaylistItem, PlaylistItem, ShowItem, SyncedLine, TrackItem, StatusResponse, TvLayoutOverride, ViewMode } from "../../contracts/types";
import { assignStableRowKeys } from "../../shared/hooks/useGrabMoveOrder";
import { usePlaybackStatus } from "../../shared/hooks/usePlaybackStatus";
import { useTriggerNavigation } from "../../shared/hooks/useTriggerNavigation";
import { OfflineTogglePayload } from "../../shared/components/OfflineStatusUI";

import { registerThemeDocument } from "../../core/themeBus";
import { createStepAccumulator, createTrailingCoalescer } from "../../core/coalesce";

import {
  type LyricsSetters,
  applyLyricsResponse,
  findLocalDeckDevice,
  getErrorMessage,
} from "./modalDataHelpers";

// Backward-compatible re-exports

export { DeckifyImage } from "../../shared/components/DeckifyImage";

export { InteractiveRow } from "../../shared/components/InteractiveRow";

import { GamepadActionCtx, ModalCancelCtx, NavEl, StoppableEvent, TriggerListJumpCtx, TriggerSeekCtx, focusAfterTravelExit, haltCancelEvent, handleGamepadAction, handleModalCancelEvent, handleTriggerListJump, handleTriggerSeek, useModalNavRuntime } from "./modalChordHandlers";
import { formatLowDiskMsg, runPlayTrackRequest, useModalActionsRuntime, useModalDataRuntime, useModalLyricsTvRuntime } from "./modalDrilldowns";
import { renderDeckifyModalBundle, useModalCoreState } from "./modalTabRenderer";

export const ModalRootAny = ModalRoot as ComponentType<Record<string, unknown>>;

export const SEEK_ACCUMULATION_WINDOW_MS = 600;

export function resolveTvModeActive(
  tvOverride?: TvLayoutOverride | string | null,
  isTvConnected?: boolean,
  dockAudioSwitched?: boolean,
  viewportWidth?: number,
): boolean {
  if (tvOverride === "tv") return true;
  if (tvOverride === "handheld") return false;
  const width =
    typeof viewportWidth === "number" && Number.isFinite(viewportWidth) ? viewportWidth : 0;
  return Boolean(isTvConnected || dockAudioSwitched || width >= 1920);
}

export async function executeToggleLikeRequest(opts: {
  tid: string;
  seq: number;
  likeSeqRef: React.MutableRefObject<number>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
  rollback: (errText: string) => void;
}): Promise<void> {
  try {
    const res = await rpcClient.toggleLike(opts.tid, null);
    if (opts.seq !== opts.likeSeqRef.current) return;
    if (res?.ok) {
      opts.showToast(res.is_liked ? "Added to Liked Songs" : "Removed from Liked Songs");
      opts.refreshStatus();
    } else {
      opts.rollback(res?.error || "Failed to update Liked Songs");
    }
  } catch {
    opts.rollback("Failed to update Liked Songs");
  }
}

export function shouldAutoShowOnboarding(status: StatusResponse | null | undefined): boolean {
  if (!status) return false;
  const completed = Boolean(
    (status.settings as Record<string, unknown> | undefined)?.onboarding_completed,
  );
  return !completed && !status.authenticated;
}

function useModalTransportCoalescers(
  refreshStatus: () => void,
  showActionError: (message?: string | null) => void,
) {
  const refreshStatusRef = useRef(refreshStatus);
  refreshStatusRef.current = refreshStatus;
  const modalTrackStepRef = useRef(createStepAccumulator(150, async (netSteps) => {
    try {
      const res = await rpcClient.controlPlayback(netSteps > 0 ? "next" : "previous", "");
      /* v8 ignore start -- playback skip error feedback */
      if (res && res.ok === false) showActionError(res.error);
      /* v8 ignore stop -- end playback skip error feedback */
    } catch (err: unknown) { showActionError(getErrorMessage(err)); }
    void refreshStatusRef.current();
  }));
  const modalVolumeCoalescerRef = useRef(createTrailingCoalescer<number>(220, async (target) => {
    try {
      const res = await rpcClient.setVolume(target);
      if (res && res.ok === false) showActionError(res.error);
    } catch (err: unknown) { showActionError(getErrorMessage(err)); }
    void refreshStatusRef.current();
  }));
  useEffect(() => {
    const stepAcc = modalTrackStepRef.current;
    const volCoalescer = modalVolumeCoalescerRef.current;
    return () => { stepAcc.cancel(); volCoalescer.cancel(); };
  }, []);
  return { modalTrackStepRef, modalVolumeCoalescerRef };
}

export function useModalPlaybackCore(opts: {
  status: StatusResponse | null;
  setStatus: React.Dispatch<React.SetStateAction<StatusResponse | null>>;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
  clock: ReturnType<typeof usePlaybackStatus>["clock"];
}) {
  const { status, setStatus, refreshStatus, showToast, clock } = opts;
  const isPlaying = status?.is_playing;
  const [switchingToDeck, setSwitchingToDeck] = useState(false);
  const showActionError = useCallback((message?: string | null) => {
    toaster.toast({ title: "Deckify", body: `Action failed: ${message || "Request failed"}. Try again in a moment.`, duration: 3000 });
  }, []);
  const { modalTrackStepRef, modalVolumeCoalescerRef } = useModalTransportCoalescers(refreshStatus, showActionError);

  const handlePlayPause = useCallback(async () => {
    try {
      const res = await rpcClient.controlPlayback(isPlaying ? "pause" : "play", "");
      if (res && res.ok === false) showActionError(res.error);
    } catch (err: unknown) { showActionError(getErrorMessage(err)); }
    refreshStatus();
  }, [isPlaying, refreshStatus, showActionError]);
  const handleNext = useCallback(() => { modalTrackStepRef.current.step(1); }, [modalTrackStepRef]);
  const handlePrev = useCallback(() => { modalTrackStepRef.current.step(-1); }, [modalTrackStepRef]);
  const handleSwitchToDeck = useCallback(async () => {
    if (switchingToDeck) return;
    setSwitchingToDeck(true);
    try {
      const devRes = await rpcClient.getDevices();
      const targetName = (devRes as { local_device_name?: string }).local_device_name || status?.settings?.device_name || "Deckify";
      const localDevice = findLocalDeckDevice(devRes.ok && devRes.devices ? devRes.devices : [], targetName);
      if (!localDevice?.id) { showActionError("Local Deck device is not available"); return; }
      const res = await rpcClient.transferPlayback(localDevice.id);
      if (res && res.ok === false) { showActionError(res.error); return; }
      await refreshStatus();
    } catch (err: unknown) { showActionError(getErrorMessage(err)); }
    finally { setSwitchingToDeck(false); }
  }, [switchingToDeck, status?.settings?.device_name, refreshStatus, showActionError]);
  const handleTvControl = useCallback((action: "play_pause" | "next" | "previous") => {
    if (action === "play_pause") handlePlayPause();
    else if (action === "next") handleNext();
    else handlePrev();
  }, [handlePlayPause, handleNext, handlePrev]);
  const handlePlayTrack = useCallback(async (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => {
    const res = await runPlayTrackRequest(uri, contextUri, allUris, startIdx);
    if (res && res.ok === false) { showToast(res.error || "Playback failed"); return; }
    showToast("Playback started");
    refreshStatus();
  }, [showToast, refreshStatus]);
  const handleSeekDelta = useCallback((seconds: number) => {
    if (!Number.isFinite(seconds)) return;
    clock.scrubDelta(seconds * 1000);
  }, [clock]);
  const handleSeekPlayback = useCallback((timeMs: number) => {
    if (!Number.isFinite(timeMs)) return;
    clock.scrubTo(Math.max(0, timeMs));
  }, [clock]);
  const handleVolumeDelta = useCallback((delta: number) => {
    if (!Number.isFinite(delta)) return;
    const base = typeof status?.volume === "number" && Number.isFinite(status.volume) ? status.volume : 50;
    const target = Math.min(100, Math.max(0, Math.round(base + delta)));
    setStatus((prev) => (prev ? { ...prev, volume: target } : prev));
    showToast(`Volume: ${target}%`);
    modalVolumeCoalescerRef.current.trigger(target);
  }, [status, setStatus, showToast, modalVolumeCoalescerRef]);
  return { switchingToDeck, handlePlayPause, handleNext, handlePrev, handleSwitchToDeck, handleTvControl, handlePlayTrack, handleSeekDelta, handleSeekPlayback, handleVolumeDelta };
}

export function useModalOpenCollectionHandlers(opts: {
  pushNavHistory: () => void;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
  statusAudioBackend: string | undefined;
  focusedCollectionRef: React.MutableRefObject<PinnedPlaylistItem | null>;
  setActivePlaylist: React.Dispatch<React.SetStateAction<PlaylistItem | null>>;
  setPlaylistTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setActiveAlbum: React.Dispatch<React.SetStateAction<AlbumItem | null>>;
  setAlbumTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setMode: React.Dispatch<React.SetStateAction<ViewMode>>;
  setLoadingContent: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const {
    pushNavHistory, showToast, refreshStatus, statusAudioBackend, focusedCollectionRef,
    setActivePlaylist, setPlaylistTracks, setActiveAlbum, setAlbumTracks, setMode, setLoadingContent,
  } = opts;

  const playlistOpenSeqRef = useRef(0);
  const albumOpenSeqRef = useRef(0);

  const handleOpenPlaylist = useCallback(async (pl: PlaylistItem) => {
    const seq = ++playlistOpenSeqRef.current;
    pushNavHistory();
    focusedCollectionRef.current = null;
    setActivePlaylist(pl); setPlaylistTracks([]); setMode("playlists"); setLoadingContent(true);
    try {
      const res = await rpcClient.getPlaylistTracks(pl.id, 0, true);
      if (seq !== playlistOpenSeqRef.current) return;
      if (res.ok && res.tracks) {
        setPlaylistTracks(assignStableRowKeys(res.tracks, "pl"));
        setActivePlaylist((prev) =>
          prev ? {
            ...prev,
            name: res.playlist_name || prev.name,
            description: res.playlist_description ?? prev.description,
            is_mixed: res.is_mixed !== undefined ? res.is_mixed : prev.is_mixed,
          } : null,
        );
      } else showToast(res?.error || "Failed to load playlist tracks");
    } catch {
      if (seq !== playlistOpenSeqRef.current) return;
      showToast("Failed to load playlist tracks");
    } finally {
      if (seq === playlistOpenSeqRef.current) setLoadingContent(false);
    }
  }, [pushNavHistory, showToast, focusedCollectionRef, setActivePlaylist, setPlaylistTracks, setMode, setLoadingContent]);

  const handleOpenAlbum = useCallback(async (alb: AlbumItem) => {
    const seq = ++albumOpenSeqRef.current;
    pushNavHistory();
    focusedCollectionRef.current = null;
    setActiveAlbum(alb); setAlbumTracks([]); setMode("albums"); setLoadingContent(true);
    try {
      const res = await rpcClient.getAlbumTracks(alb.id, 0);
      if (seq !== albumOpenSeqRef.current) return;
      if (res.ok && res.tracks) setAlbumTracks(res.tracks);
    } catch (err: unknown) { console.debug("[Deckify Modal] handleOpenAlbum failed", err); }
    finally {
      if (seq === albumOpenSeqRef.current) setLoadingContent(false);
    }
  }, [pushNavHistory, focusedCollectionRef, setActiveAlbum, setAlbumTracks, setMode, setLoadingContent]);

  const handleSetPlaybackSpeed = useCallback(async (speed: number) => {
    try {
      const res = await rpcClient.setPlaybackSpeed(speed);
      if (res?.ok) refreshStatus();
      else if (res?.unsupported_backend) showToast("Playback speed requires the Official Spotify Client engine.");
      else showToast(res?.error || "Failed to change playback speed — please try again.");
    } catch { showToast("Failed to change playback speed — please try again."); }
  }, [refreshStatus, showToast]);

  const handlePlayAiDj = useCallback(async () => {
    if (statusAudioBackend !== "spotify_client") { showToast("Requires Official Spotify Client"); return; }
    try {
      const res = await rpcClient.playAiDj("spotify:playlist:37i9dQZF1EYkqdzj48dyYq");
      if (res?.ok) showToast("Starting AI DJ");
      else if (res?.requires_spotify_client) showToast("Requires Official Spotify Client");
      else showToast(res?.error || "Failed to start AI DJ");
    } catch { showToast("Failed to start AI DJ"); }
  }, [statusAudioBackend, showToast]);

  return { handleOpenPlaylist, handleOpenAlbum, handleSetPlaybackSpeed, handlePlayAiDj };
}

function applyArtistResponses(params: {
  topRes: Awaited<ReturnType<typeof rpcClient.getArtistTopTracks>>;
  albRes: Awaited<ReturnType<typeof rpcClient.getArtistAlbums>>;
  allRes: Awaited<ReturnType<typeof rpcClient.getArtistAllTracks>>;
  showToast: (msg: string) => void;
  setArtistTopTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setArtistAlbums: React.Dispatch<React.SetStateAction<AlbumItem[]>>;
  setArtistAllTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setArtistAllTracksOffset: React.Dispatch<React.SetStateAction<number>>;
  setArtistAllTracksHasMore: React.Dispatch<React.SetStateAction<boolean>>;
}): void {
  const { topRes, albRes, allRes, showToast, setArtistTopTracks, setArtistAlbums, setArtistAllTracks, setArtistAllTracksOffset, setArtistAllTracksHasMore } = params;
  if (topRes.ok && topRes.tracks) setArtistTopTracks(topRes.tracks);
  if (albRes.ok && albRes.albums) setArtistAlbums(albRes.albums);
  if (allRes.ok) {
    if (allRes.tracks) setArtistAllTracks(allRes.tracks);
    setArtistAllTracksOffset(allRes.next_album_offset ?? 3);
    setArtistAllTracksHasMore(Boolean(allRes.has_more));
  }
  if (!topRes.ok && !albRes.ok && !allRes.ok) {
    showToast("Failed to load artist details — check your connection and try again.");
  }
}

async function loadArtistDetails(params: {
  art: ArtistItem;
  seq: number;
  artistOpenSeqRef: React.MutableRefObject<number>;
  showToast: (msg: string) => void;
  setActiveArtist: React.Dispatch<React.SetStateAction<ArtistItem | null>>;
  setArtistTopTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setArtistAlbums: React.Dispatch<React.SetStateAction<AlbumItem[]>>;
  setArtistAllTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setArtistAllTracksOffset: React.Dispatch<React.SetStateAction<number>>;
  setArtistAllTracksHasMore: React.Dispatch<React.SetStateAction<boolean>>;
  setLoadingContent: React.Dispatch<React.SetStateAction<boolean>>;
}): Promise<void> {
  const { art, seq, artistOpenSeqRef, showToast, setActiveArtist, setLoadingContent } = params;
  try {
    const [topRes, albRes, allRes] = await Promise.all([
      rpcClient.getArtistTopTracks(art.id), rpcClient.getArtistAlbums(art.id, 0), rpcClient.getArtistAllTracks(art.id, 0, 3),
    ]);
    if (seq !== artistOpenSeqRef.current) return;
    applyArtistResponses({ ...params, topRes, albRes, allRes });
    if (!art.image_url && art.id) {
      rpcClient.getArtistInfo(art.id).then((infoRes) => {
        if (seq !== artistOpenSeqRef.current) return;
        if (infoRes?.ok && infoRes.artist) setActiveArtist((prev) => (prev && prev.id === art.id ? { ...prev, ...infoRes.artist } : prev));
      }).catch(() => {});
    }
  } catch {
    if (seq === artistOpenSeqRef.current) showToast("Failed to load artist details — check your connection and try again.");
  } finally {
    if (seq === artistOpenSeqRef.current) setLoadingContent(false);
  }
}

export function useModalOpenArtistAndShowHandlers(opts: {
  pushNavHistory: () => void;
  showToast: (msg: string) => void;
  activeArtistRef: React.MutableRefObject<ArtistItem | null>;
  focusedCollectionRef: React.MutableRefObject<PinnedPlaylistItem | null>;
  artistAllTracksOffset: number;
  loadingAllTracks: boolean;
  setActiveArtist: React.Dispatch<React.SetStateAction<ArtistItem | null>>;
  setArtistTopTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setArtistAlbums: React.Dispatch<React.SetStateAction<AlbumItem[]>>;
  setArtistAllTracks: React.Dispatch<React.SetStateAction<TrackItem[]>>;
  setArtistAllTracksOffset: React.Dispatch<React.SetStateAction<number>>;
  setArtistAllTracksHasMore: React.Dispatch<React.SetStateAction<boolean>>;
  setLoadingAllTracks: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveShow: React.Dispatch<React.SetStateAction<ShowItem | null>>;
  setShowEpisodes: React.Dispatch<React.SetStateAction<EpisodeItem[]>>;
  setLoadingShowEpisodes: React.Dispatch<React.SetStateAction<boolean>>;
  setMode: React.Dispatch<React.SetStateAction<ViewMode>>;
  setLoadingContent: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const {
    pushNavHistory, showToast, activeArtistRef, focusedCollectionRef,
    artistAllTracksOffset, loadingAllTracks, setActiveArtist, setArtistTopTracks,
    setArtistAlbums, setArtistAllTracks, setArtistAllTracksOffset, setArtistAllTracksHasMore,
    setLoadingAllTracks, setActiveShow, setShowEpisodes, setLoadingShowEpisodes, setMode, setLoadingContent,
  } = opts;

  const artistOpenSeqRef = useRef(0);
  const showOpenSeqRef = useRef(0);

  const handleOpenArtist = useCallback(async (art: ArtistItem) => {
    const seq = ++artistOpenSeqRef.current;
    pushNavHistory();
    setActiveArtist(art); setArtistTopTracks([]); setArtistAlbums([]);
    setArtistAllTracks([]); setArtistAllTracksOffset(0); setArtistAllTracksHasMore(false);
    setMode("artists"); setLoadingContent(true);
    await loadArtistDetails({ art, seq, artistOpenSeqRef, showToast, setActiveArtist, setArtistTopTracks, setArtistAlbums, setArtistAllTracks, setArtistAllTracksOffset, setArtistAllTracksHasMore, setLoadingContent });
  }, [pushNavHistory, showToast, setActiveArtist, setArtistTopTracks, setArtistAlbums, setArtistAllTracks, setArtistAllTracksOffset, setArtistAllTracksHasMore, setMode, setLoadingContent]);

  const handleLoadMoreArtistTracks = useCallback(async () => {
    const art = activeArtistRef.current;
    if (!art?.id || loadingAllTracks) return;
    const seq = artistOpenSeqRef.current;
    setLoadingAllTracks(true);
    try {
      const res = await rpcClient.getArtistAllTracks(art.id, artistAllTracksOffset, 3);
      if (seq !== artistOpenSeqRef.current) return;
      if (res?.ok) {
        if (Array.isArray(res.tracks) && res.tracks.length > 0) setArtistAllTracks((prev) => [...prev, ...res.tracks!]);
        setArtistAllTracksOffset(res.next_album_offset ?? artistAllTracksOffset + 3);
        setArtistAllTracksHasMore(Boolean(res.has_more));
      } else showToast("Failed to load artist details — check your connection and try again.");
    } catch {
      if (seq !== artistOpenSeqRef.current) return;
      showToast("Failed to load artist details — check your connection and try again.");
    } finally {
      if (seq === artistOpenSeqRef.current) setLoadingAllTracks(false);
    }
  }, [activeArtistRef, artistAllTracksOffset, loadingAllTracks, showToast, setLoadingAllTracks, setArtistAllTracks, setArtistAllTracksOffset, setArtistAllTracksHasMore]);

  const handleOpenShow = useCallback(async (show: ShowItem) => {
    const seq = ++showOpenSeqRef.current;
    pushNavHistory(); focusedCollectionRef.current = null;
    setActiveShow(show); setShowEpisodes([]); setMode("episodes"); setLoadingShowEpisodes(true);
    try {
      const res = await rpcClient.getShowEpisodes(show.id, 0);
      if (seq !== showOpenSeqRef.current) return;
      if (res.ok && res.episodes) setShowEpisodes(res.episodes);
      else showToast(res?.error || "Failed to load show episodes — check your connection and try again.");
    } catch {
      if (seq !== showOpenSeqRef.current) return;
      showToast("Failed to load show episodes — check your connection and try again.");
    } finally {
      if (seq === showOpenSeqRef.current) setLoadingShowEpisodes(false);
    }
  }, [pushNavHistory, showToast, focusedCollectionRef, setActiveShow, setShowEpisodes, setMode, setLoadingShowEpisodes]);

  return { handleOpenArtist, handleLoadMoreArtistTracks, handleOpenShow };
}

function useModalLyricsOffsetHandlers(opts: {
  activeTrackId: string;
  trackOffsetMsRef: React.MutableRefObject<number>;
  setTrackOffsetMs: React.Dispatch<React.SetStateAction<number>>;
  showToast: (msg: string) => void;
}) {
  const { activeTrackId, trackOffsetMsRef, setTrackOffsetMs, showToast } = opts;
  useEffect(() => {
    if (!activeTrackId) { setTrackOffsetMs(0); return; }
    let cancelled = false;
    rpcClient.getTrackLyricsOffset(activeTrackId)
      .then((res) => { if (!cancelled && res.ok && typeof res.offset_ms === "number") setTrackOffsetMs(Math.max(-10000, Math.min(10000, res.offset_ms))); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeTrackId, setTrackOffsetMs]);

  useEffect(() => {
    /* v8 ignore start -- non-browser event API guard */
    if (typeof addEventListener !== "function" || typeof removeEventListener !== "function") return;
    /* v8 ignore stop -- end non-browser event API guard */
    const handler = (payload: { track_id?: string; offset_ms?: number }) => {
      if (payload?.track_id && payload.track_id === activeTrackId && typeof payload.offset_ms === "number") {
        setTrackOffsetMs(Math.max(-10000, Math.min(10000, payload.offset_ms)));
      }
    };
    addEventListener("lyrics_offset_changed", handler);
    return () => { removeEventListener("lyrics_offset_changed", handler); };
  }, [activeTrackId, setTrackOffsetMs]);

  const saveTrackOffset = useCallback(async (nextOffset: number) => {
    const clamped = Math.max(-10000, Math.min(10000, nextOffset));
    setTrackOffsetMs(clamped);
    if (!activeTrackId) return;
    try {
      const res = await rpcClient.setTrackLyricsOffset(activeTrackId, clamped);
      if (!res.ok) showToast("Failed to save lyric sync offset — please try again.");
    } catch { showToast("Failed to save lyric sync offset — please try again."); }
  }, [activeTrackId, setTrackOffsetMs, showToast]);

  const handleNudgeOffset = useCallback((deltaMs: number) => { saveTrackOffset(trackOffsetMsRef.current + deltaMs); }, [saveTrackOffset, trackOffsetMsRef]);
  const handleResetOffset = useCallback(() => { saveTrackOffset(0); }, [saveTrackOffset]);
  return { handleNudgeOffset, handleResetOffset };
}

export function useModalLyricsHandlers(opts: {
  mode: ViewMode;
  tvModeActive: boolean;
  trackName: string | undefined;
  artistName: string | undefined;
  durationSec: number;
  activeTrackId: string;
  romanizeEnabled: boolean;
  lyricsOffset: number;
  hasLyricsRef: React.MutableRefObject<boolean>;
  trackOffsetMsRef: React.MutableRefObject<number>;
  setLoadingLyrics: React.Dispatch<React.SetStateAction<boolean>>;
  setLyricsSource: React.Dispatch<React.SetStateAction<string | null>>;
  setLyricsCached: React.Dispatch<React.SetStateAction<boolean>>;
  setSyncedLyrics: React.Dispatch<React.SetStateAction<SyncedLine[]>>;
  setPlainLyrics: React.Dispatch<React.SetStateAction<string | null>>;
  setPlainRomanizedLines: React.Dispatch<React.SetStateAction<(string | null)[] | null>>;
  setLyricsOffset: React.Dispatch<React.SetStateAction<number>>;
  setTrackOffsetMs: React.Dispatch<React.SetStateAction<number>>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const {
    mode, tvModeActive, trackName, artistName, durationSec, activeTrackId,
    romanizeEnabled, lyricsOffset, hasLyricsRef, trackOffsetMsRef,
    setLoadingLyrics, setLyricsSource, setLyricsCached, setSyncedLyrics,
    setPlainLyrics, setPlainRomanizedLines, setLyricsOffset, setTrackOffsetMs,
    showToast, refreshStatus,
  } = opts;

  const lyricsSeqRef = useRef(0);

  const fetchLyrics = useCallback(async (offset = 0, forceRefresh = false) => {
    if (!trackName || !artistName) return;
    const seq = ++lyricsSeqRef.current;
    setLoadingLyrics(true);
    const keep = (forceRefresh || offset > 0) && hasLyricsRef.current;
    const setters: LyricsSetters = { setLyricsSource, setLyricsCached, setSyncedLyrics, setPlainLyrics, setPlainRomanizedLines, showToast };
    try {
      const res = await rpcClient.getLyrics(trackName, artistName, durationSec, offset, activeTrackId || "", forceRefresh);
      if (seq !== lyricsSeqRef.current) return;
      applyLyricsResponse(res, keep, setters);
    } catch {
      if (seq !== lyricsSeqRef.current) return;
      applyLyricsResponse({ ok: false }, keep, setters);
    } finally {
      if (seq === lyricsSeqRef.current) setLoadingLyrics(false);
    }
  }, [trackName, artistName, durationSec, activeTrackId, hasLyricsRef, setLoadingLyrics, setLyricsSource, setLyricsCached, setSyncedLyrics, setPlainLyrics, setPlainRomanizedLines, showToast]);

  useEffect(() => {
    if (mode !== "lyrics" && !tvModeActive) return;
    setLyricsOffset(0);
    fetchLyrics(0, false);
  }, [mode, tvModeActive, trackName, artistName, durationSec, romanizeEnabled, fetchLyrics, setLyricsOffset]);

  const { handleNudgeOffset, handleResetOffset } = useModalLyricsOffsetHandlers({
    activeTrackId, trackOffsetMsRef, setTrackOffsetMs, showToast,
  });
  const handleToggleRomanize = useCallback(async () => {
    try { await rpcClient.setSetting("romanize_lyrics_enabled", !romanizeEnabled); refreshStatus(); }
    catch { showToast("Failed to update romanization setting."); }
  }, [romanizeEnabled, refreshStatus, showToast]);
  const handleNextLyricsSource = useCallback(() => {
    const nextOffset = (lyricsOffset + 1) % 5;
    setLyricsOffset(nextOffset);
    fetchLyrics(nextOffset, true);
    showToast("Trying next lyrics provider...");
  }, [lyricsOffset, setLyricsOffset, fetchLyrics, showToast]);
  const handleSelectLyricsSource = useCallback((offset: number, label: string) => {
    setLyricsOffset(offset);
    fetchLyrics(offset, true);
    showToast(`Loading lyrics from ${label}...`);
  }, [setLyricsOffset, fetchLyrics, showToast]);

  return { handleNudgeOffset, handleResetOffset, handleToggleRomanize, handleNextLyricsSource, handleSelectLyricsSource };
}

export function useModalAttachNav(
  isGrabbingRef: React.MutableRefObject<boolean>,
  grabCommitRef: React.MutableRefObject<(() => Promise<void> | void) | null>,
  cancelCtx: ModalCancelCtx,
) {
  const themeUnregisterRef = useRef<(() => void) | null>(null);
  const cancelCtxRef = useRef(cancelCtx);
  cancelCtxRef.current = cancelCtx;
  const attachedNavCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    attachedNavCleanupRef.current?.();
    attachedNavCleanupRef.current = null;
    themeUnregisterRef.current?.();
    themeUnregisterRef.current = null;
  }, []);

  return useCallback((el: HTMLDivElement | null) => {
    if (!el) {
      attachedNavCleanupRef.current?.();
      attachedNavCleanupRef.current = null;
      return;
    }
    if (!themeUnregisterRef.current && el.ownerDocument) {
      themeUnregisterRef.current = registerThemeDocument(el.ownerDocument);
    }
    const navEl = el as NavEl;
    if (navEl.__deckifyNavAttached) return;
    navEl.__deckifyNavAttached = true;

    const onOk = (e: Event) => {
      if (isGrabbingRef.current && typeof grabCommitRef.current === "function") {
        void grabCommitRef.current();
        haltCancelEvent(e as StoppableEvent);
      }
    };
    const onCancel = (e: Event) => {
      handleModalCancelEvent(e as StoppableEvent, cancelCtxRef.current);
    };

    el.addEventListener("vgp_onok", onOk, true);
    el.addEventListener("vgp_oncancel", onCancel, false);
    attachedNavCleanupRef.current = () => {
      el.removeEventListener("vgp_onok", onOk, true);
      el.removeEventListener("vgp_oncancel", onCancel, false);
      navEl.__deckifyNavAttached = false;
    };
  }, [isGrabbingRef, grabCommitRef]);
}

export function useModalTriggerWiring(opts: {
  triggerNavEnabled: boolean;
  suppressed: boolean;
  seekCtx: TriggerSeekCtx;
  jumpCtx: TriggerListJumpCtx;
  actionCtx: GamepadActionCtx;
}) {
  const { triggerNavEnabled, suppressed, seekCtx, jumpCtx, actionCtx } = opts;
  const seekRef = useRef(seekCtx);
  seekRef.current = seekCtx;
  const jumpRef = useRef(jumpCtx);
  jumpRef.current = jumpCtx;
  const actionRef = useRef(actionCtx);
  actionRef.current = actionCtx;
  const suppressedRef = useRef(suppressed);
  suppressedRef.current = suppressed;
  const onTrigger = useCallback((side: "L2" | "R2") => {
    if (!triggerNavEnabled || suppressedRef.current) return;
    if (jumpRef.current.modeRef.current === "now_playing" || jumpRef.current.modeRef.current === "lyrics") {
      handleTriggerSeek(side, seekRef.current);
      return;
    }
    handleTriggerListJump(side, jumpRef.current);
  }, [triggerNavEnabled]);
  const onAction = useCallback((action: string, e?: { preventDefault?: () => void; stopPropagation?: () => void }) => {
    if (suppressedRef.current) return;
    handleGamepadAction(action, e, actionRef.current);
  }, []);
  useTriggerNavigation({ enabled: triggerNavEnabled, suppressed, onTrigger, onAction });
}

export function useModalCoreRefs(opts: {
  currentPositionMs: number;
  mode: ViewMode;
  searchQuery: string;
  searchHistory: string[];
  focusedHistoryQuery: string | null;
}) {
  const { currentPositionMs, mode, searchQuery, searchHistory, focusedHistoryQuery } = opts;
  const pillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSeekDeltaSecRef = useRef(0);
  const seekDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekBaseMsRef = useRef(0);
  const currentPositionMsRef = useRef(currentPositionMs);
  currentPositionMsRef.current = currentPositionMs;
  const lastFocusedIndexByTab = useRef<Record<string, number>>({});
  const scrollOffsetByTab = useRef<Record<string, number>>({});
  const likeSeqRef = useRef(0);
  const repeatSeqRef = useRef(0);
  const shuffleSeqRef = useRef(0);
  const queueSeqRef = useRef(0);
  const activePlaylistRef = useRef<PlaylistItem | null>(null);
  const activeAlbumRef = useRef<AlbumItem | null>(null);
  const activeArtistRef = useRef<ArtistItem | null>(null);
  const activeShowRef = useRef<ShowItem | null>(null);
  const isSpokenRef = useRef(false);
  const actionTrackRef = useRef<TrackItem | null>(null);
  const actionCollectionRef = useRef<PinnedPlaylistItem | null>(null);
  const focusedTrackRef = useRef<TrackItem | null>(null);
  const focusedCollectionRef = useRef<PinnedPlaylistItem | null>(null);
  const contentPaneRef = useRef<HTMLDivElement | null>(null);
  const navigationHistoryRef = useRef<NavHistoryEntry[]>([]);
  const focusedHistoryQueryRef = useRef<string | null>(null);
  focusedHistoryQueryRef.current = focusedHistoryQuery;
  const searchHistoryRef = useRef<string[]>(searchHistory);
  searchHistoryRef.current = searchHistory;
  const modeRef = useRef<ViewMode>(mode);
  modeRef.current = mode;
  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;
  return {
    pillTimerRef, pendingSeekDeltaSecRef, seekDebounceTimerRef, seekBaseMsRef, currentPositionMsRef,
    lastFocusedIndexByTab, scrollOffsetByTab, likeSeqRef, repeatSeqRef, shuffleSeqRef, queueSeqRef,
    activePlaylistRef, activeAlbumRef, activeArtistRef, activeShowRef, isSpokenRef,
    actionTrackRef, actionCollectionRef, focusedTrackRef, focusedCollectionRef,
    contentPaneRef, navigationHistoryRef, focusedHistoryQueryRef, searchHistoryRef, modeRef, searchQueryRef,
  };
}

export const DeckifyExpandedModal: FC<{ closeModal?: () => void }> = ({ closeModal }) => {
  const core = useModalCoreState();
  const data = useModalDataRuntime(core);
  const lyrTv = useModalLyricsTvRuntime(core, data);
  const act = useModalActionsRuntime(core, data);
  const navRt = useModalNavRuntime(core, data, lyrTv, act);
  return renderDeckifyModalBundle({ closeModal, core, data, lyrTv, act, navRt });
};

export function useModalOfflineSync(opts: {
  status: StatusResponse | null;
  setOfflineDownloads: React.Dispatch<React.SetStateAction<Record<string, OfflineDownloadItem>>>;
  setTravelModeEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setTravelModeAutoEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setJamSession: React.Dispatch<React.SetStateAction<JamSessionStatus | null>>;
  showToast: (msg: string) => void;
}) {
  const { status, setOfflineDownloads, setTravelModeEnabled, setTravelModeAutoEnabled, setJamSession, showToast } = opts;
  const loadOfflineDownloads = useCallback(async () => {
    try {
      const res = await rpcClient.getOfflineDownloadsList();
      if (res?.ok && Array.isArray(res.items)) {
        const next: Record<string, OfflineDownloadItem> = {};
        for (const item of res.items) if (item?.uri) next[item.uri] = item;
        setOfflineDownloads(next);
      }
    } catch (err) {
      console.debug("[Deckify] loadOfflineDownloads failed:", err);
    }
  }, [setOfflineDownloads]);

  useEffect(() => { void loadOfflineDownloads(); }, [loadOfflineDownloads]);
  useEffect(() => {
    if (!status) return;
    if (typeof status.travel_mode_enabled === "boolean") setTravelModeEnabled(status.travel_mode_enabled);
    const autoVal = status.travel_mode_auto_enabled ?? status.settings?.travel_mode_auto_enabled;
    if (typeof autoVal === "boolean") setTravelModeAutoEnabled(autoVal);
    if (status.jam_session !== undefined) setJamSession(status.jam_session ?? null);
  }, [status, setTravelModeEnabled, setTravelModeAutoEnabled, setJamSession]);

  useEffect(() => {
    /* v8 ignore start -- non-browser event API guard */
    if (typeof addEventListener !== "function" || typeof removeEventListener !== "function") return;
    /* v8 ignore stop -- end non-browser event API guard */
    const onTravel = (p: { travel_mode_enabled?: boolean; travel_mode_auto_enabled?: boolean }) => {
      if (typeof p?.travel_mode_enabled === "boolean") setTravelModeEnabled(p.travel_mode_enabled);
      if (typeof p?.travel_mode_auto_enabled === "boolean") setTravelModeAutoEnabled(p.travel_mode_auto_enabled);
    };
    const onLowDisk = (p: { min_free_gb?: number }) => { showToast(formatLowDiskMsg(p?.min_free_gb)); void loadOfflineDownloads(); };
    addEventListener("travel_mode_changed", onTravel);
    addEventListener("low_disk_space", onLowDisk);
    return () => { removeEventListener("travel_mode_changed", onTravel); removeEventListener("low_disk_space", onLowDisk); };
  }, [showToast, loadOfflineDownloads, setTravelModeEnabled, setTravelModeAutoEnabled]);

  return { loadOfflineDownloads };
}

export function useModalOfflineAndTravelHandlers(opts: {
  audioBackend: string;
  contentPaneRef: React.RefObject<HTMLDivElement | null>;
  pendingEngineSwitchDownloadRef: React.MutableRefObject<{ uri: string; name: string; type: "playlist" | "album" | "episode" | "show"; image_url?: string | null } | null>;
  setTravelModeEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setTravelModeAutoEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setPendingEngineSwitchDownload: React.Dispatch<React.SetStateAction<{ uri: string; name: string; type: "playlist" | "album" | "episode" | "show"; image_url?: string | null } | null>>;
  loadOfflineDownloads: () => Promise<void>;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
}) {
  const {
    audioBackend, contentPaneRef, pendingEngineSwitchDownloadRef,
    setTravelModeEnabled, setTravelModeAutoEnabled, setPendingEngineSwitchDownload,
    loadOfflineDownloads, refreshStatus, showToast,
  } = opts;

  const handleToggleTravelMode = useCallback(async (enabled: boolean, manual = true, autoEnabled?: boolean) => {
    try {
      const res = await rpcClient.setTravelMode(enabled, manual, autoEnabled);
      if (!res?.ok) { showToast(res?.error || "Failed to update Offline Travel Mode."); return; }
      const nextEnabled = Boolean(res.travel_mode_enabled ?? enabled);
      setTravelModeEnabled(nextEnabled);
      if (typeof res.travel_mode_auto_enabled === "boolean") setTravelModeAutoEnabled(res.travel_mode_auto_enabled);
      refreshStatus();
      if (!nextEnabled) focusAfterTravelExit(contentPaneRef);
    } catch { showToast("Failed to update Offline Travel Mode."); }
  }, [contentPaneRef, setTravelModeEnabled, setTravelModeAutoEnabled, refreshStatus, showToast]);

  const handleExitTravelMode = useCallback(() => { void handleToggleTravelMode(false, true); }, [handleToggleTravelMode]);

  const runDownloadStart = useCallback(async (item: { uri: string; name: string; type: "playlist" | "album" | "episode" | "show"; image_url?: string | null }, successToast?: string) => {
    const res = await rpcClient.toggleOfflineDownload(item.uri, true, { name: item.name, type: item.type, image_url: item.image_url });
    if (res?.low_disk_space) showToast(formatLowDiskMsg(res.min_free_gb));
    else if (res?.ok) { await loadOfflineDownloads(); if (successToast) showToast(successToast); }
    else showToast(res?.error || "Failed to start offline download.");
  }, [loadOfflineDownloads, showToast]);

  const handleToggleOfflineDownload = useCallback(async (item: OfflineTogglePayload) => {
    if (item.isDownloaded) {
      try {
        const res = await rpcClient.toggleOfflineDownload(item.uri, false);
        if (res?.ok) { await loadOfflineDownloads(); showToast("Removed offline download"); }
        else showToast(res?.error || "Failed to remove offline download.");
      } catch { showToast("Failed to remove offline download."); }
      return;
    }
    if (audioBackend !== "spotify_client") {
      setPendingEngineSwitchDownload({ uri: item.uri, name: item.name, type: item.type, image_url: item.image_url });
      return;
    }
    try { await runDownloadStart(item); } catch { showToast("Failed to start offline download."); }
  }, [audioBackend, loadOfflineDownloads, setPendingEngineSwitchDownload, runDownloadStart, showToast]);

  const handleConfirmEngineSwitchDownload = useCallback(async () => {
    const pending = pendingEngineSwitchDownloadRef.current;
    if (!pending) return;
    setPendingEngineSwitchDownload(null);
    showToast("Switching to Official Spotify Client...");
    try {
      const switchRes = await rpcClient.switchAudioBackend("spotify_client");
      if (!switchRes?.ok) { showToast(switchRes?.error || "Failed to switch to Official Spotify Client."); return; }
      refreshStatus();
      await runDownloadStart(pending, `Downloading ${pending.name} for offline`);
    } catch { showToast("Failed to switch to Official Spotify Client."); }
  }, [pendingEngineSwitchDownloadRef, setPendingEngineSwitchDownload, refreshStatus, runDownloadStart, showToast]);

  return { handleToggleTravelMode, handleExitTravelMode, handleToggleOfflineDownload, handleConfirmEngineSwitchDownload };
}
