import { useState, useEffect, useCallback, useRef } from "react";
import { rpcClient } from "../../core/rpcClient";
import { JamSessionStatus, NavHistoryEntry, PlaylistItem, TrackItem, StatusResponse, ViewMode } from "../../contracts/types";

import { useAccentTheme } from "../../core/themeBus";
import { type ActionLegendItem } from "../../shared/components/ActionLegendBar";
import { useTranslation } from "../../i18n";

import {
  focusAfterTravelExit,
  haltCancelEvent,
  handleContentPaneFocusCapture,
  toJamSessionState,
} from "./modalDataHelpers";
export { focusAfterTravelExit, haltCancelEvent, handleContentPaneFocusCapture };

import type { useModalActionsRuntime, useModalDataRuntime, useModalLyricsTvRuntime } from "./modalDrilldowns";
import { useModalFeatureModes } from "./modalTabRenderer";
import type { useModalCoreState, useModalDrilldownState, useModalUiState } from "./modalTabRenderer";
import { useModalAttachNav, useModalTriggerWiring } from "./modalCoreHooks";
import type { useModalCoreRefs } from "./modalCoreHooks";


import {
  handleGamepadAction,
  handleModalCancelEvent,
  handleTriggerListJump,
  handleTriggerSeek,
  type GamepadActionCtx,
  type ModalCancelCtx,
  type NavEl,
  type StoppableEvent,
  type TriggerListJumpCtx,
  type TriggerSeekCtx,
} from "./modalInputHandlers";
export {
  handleGamepadAction,
  handleModalCancelEvent,
  handleTriggerListJump,
  handleTriggerSeek,
  type GamepadActionCtx,
  type ModalCancelCtx,
  type NavEl,
  type StoppableEvent,
  type TriggerListJumpCtx,
  type TriggerSeekCtx,
};

export function computeLegendItems(
  isGrabbing: boolean,
  mode: ViewMode,
  t: ReturnType<typeof useTranslation>["t"],
): ActionLegendItem[] {
  if (isGrabbing) {
    return [{ button: "A", label: t("legends.select") }, { button: "B", label: t("common.cancel") }];
  }
  if (mode === "now_playing") {
    return [
      { button: "B", label: t("legends.back") },
      { button: "L2", label: t("legends.pageUp") },
      { button: "R2", label: t("legends.pageDown") },
      { button: "X", label: t("legends.like") },
      { button: "Y", label: t("legends.options") },
      { button: "LB", label: t("legends.prevTab") },
      { button: "RB", label: t("legends.nextTab") },
    ];
  }
  if (mode === "devices" || mode === "engine") {
    return [
      { button: "A", label: t("legends.select") },
      { button: "B", label: t("legends.back") },
      { button: "LB", label: t("legends.prevTab") },
      { button: "RB", label: t("legends.nextTab") },
    ];
  }
  return [
    { button: "A", label: t("legends.play") },
    { button: "B", label: t("legends.back") },
    { button: "X", label: t("legends.like") },
    { button: "Y", label: t("legends.options") },
    { button: "L2", label: t("legends.pageUp") },
    { button: "R2", label: t("legends.pageDown") },
    { button: "LB", label: t("legends.prevTab") },
    { button: "RB", label: t("legends.nextTab") },
  ];
}

export function clearSteamDialogChrome(el: HTMLDivElement | null): void {
  if (!el || typeof el.closest !== "function") return;
  const dialog = el.closest(".DialogContent") as HTMLElement | null;
  if (!dialog) return;
  dialog.style.background = "transparent";
  dialog.style.boxShadow = "none";
  dialog.style.border = "none";
  dialog.style.padding = "0";
  dialog.style.maxWidth = "none";
  dialog.style.width = "100%";
  const inner = dialog.querySelector(".DialogContent_InnerWidth") as HTMLElement | null;
  if (inner) {
    inner.style.maxWidth = "none";
    inner.style.width = "100%";
  }
}

export function useModalEngineSwitchFocusEffect(
  pendingEngineSwitchDownload: unknown,
  engineSwitchModalRef: React.RefObject<HTMLDivElement | null>,
  prevFocusedBeforeEngineSwitchRef: React.MutableRefObject<HTMLElement | null>,
) {
  useEffect(() => {
    /* v8 ignore start -- SSR/non-browser document guard */
    if (typeof document === "undefined") return;
    /* v8 ignore stop -- end SSR/non-browser document guard */
    if (pendingEngineSwitchDownload) {
      prevFocusedBeforeEngineSwitchRef.current = document.activeElement as HTMLElement | null;
      const raf = requestAnimationFrame(() => {
        const container = engineSwitchModalRef.current;
        if (!container) return;
        const target =
          (container.querySelector('[data-testid="engine-switch-stay-btn"]') as HTMLElement | null) ||
          (container.querySelector("button, [tabindex]") as HTMLElement | null);
        target?.focus?.();
      });
      return () => cancelAnimationFrame(raf);
    }
    const prev = prevFocusedBeforeEngineSwitchRef.current;
    if (prev && document.contains(prev)) {
      const raf = requestAnimationFrame(() => { prev.focus?.(); });
      prevFocusedBeforeEngineSwitchRef.current = null;
      return () => cancelAnimationFrame(raf);
    }
    prevFocusedBeforeEngineSwitchRef.current = null;
    return undefined;
  }, [pendingEngineSwitchDownload, engineSwitchModalRef, prevFocusedBeforeEngineSwitchRef]);
}

export function useModalPushNavHistory(refs: ReturnType<typeof useModalCoreRefs>) {
  const { activeAlbumRef, activeArtistRef, activePlaylistRef, activeShowRef, contentPaneRef, modeRef, navigationHistoryRef } = refs;
  return useCallback(() => {
    const focusLabel =
      typeof document !== "undefined"
        ? document.activeElement?.getAttribute?.("data-deckify-label") || undefined
        /* v8 ignore start -- SSR/non-browser document guard */
        : undefined;
        /* v8 ignore stop -- end SSR/non-browser document guard */
    const entry: NavHistoryEntry = {
      mode: modeRef.current,
      activeAlbum: activeAlbumRef.current,
      activeArtist: activeArtistRef.current,
      activePlaylist: activePlaylistRef.current,
      activeShow: activeShowRef.current,
      scrollTop: contentPaneRef.current?.scrollTop || 0,
      focusLabel,
    };
    const current = Array.isArray(navigationHistoryRef.current) ? navigationHistoryRef.current : [];
    navigationHistoryRef.current = [...current.slice(-9), entry];
  }, [activeAlbumRef, activeArtistRef, activePlaylistRef, activeShowRef, contentPaneRef, modeRef, navigationHistoryRef]);
}

export function useModalCleanupAndLineScroll(opts: {
  pillTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  seekDebounceTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  activeLineRef: React.RefObject<HTMLDivElement | null>;
  currentLineIndex: number;
}) {
  const { pillTimerRef, seekDebounceTimerRef, activeLineRef, currentLineIndex } = opts;
  useEffect(() => () => {
    if (pillTimerRef.current) { clearTimeout(pillTimerRef.current); pillTimerRef.current = null; }
    if (seekDebounceTimerRef.current) { clearTimeout(seekDebounceTimerRef.current); seekDebounceTimerRef.current = null; }
  }, [pillTimerRef, seekDebounceTimerRef]);
  useEffect(() => {
    activeLineRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [currentLineIndex, activeLineRef]);
}

function useModalModeSelection(opts: {
  availableModesRef: React.MutableRefObject<{ list: ViewMode[] }>;
  setMode: React.Dispatch<React.SetStateAction<ViewMode>>;
  drill: ReturnType<typeof useModalDrilldownState>;
  ui: ReturnType<typeof useModalUiState>;
  refs: ReturnType<typeof useModalCoreRefs>;
}) {
  const { availableModesRef, setMode, drill, ui, refs } = opts;
  const handleSelectMode = useCallback((id: ViewMode) => {
    if (refs.contentPaneRef.current) refs.scrollOffsetByTab.current[refs.modeRef.current] = refs.contentPaneRef.current.scrollTop || 0;
    refs.navigationHistoryRef.current = [];
    drill.setActivePlaylist(null); drill.setActiveAlbum(null); drill.setActiveArtist(null);
    drill.setActionTrack(null); drill.setActionCollection(null);
    drill.setShowAddToPlaylistModal(false); drill.setPlaylistPickerOpen(false);
    ui.setIsGrabbing(false); ui.setIsCrudModalOpen(false);
    ui.setPendingEditPlaylist(null); ui.setPendingDeletePlaylist(null);
    refs.focusedTrackRef.current = null; refs.focusedCollectionRef.current = null;
    refs.focusedHistoryQueryRef.current = null; ui.setFocusedHistoryQuery(null);
    setMode(id);
    if (refs.contentPaneRef.current) refs.contentPaneRef.current.scrollTop = refs.scrollOffsetByTab.current[id] ?? 0;
  }, [refs, drill, ui, setMode]);

  const handleFocusTrack = useCallback((t: TrackItem | null, idx?: number) => {
    refs.focusedTrackRef.current = t;
    if (typeof idx === "number") refs.lastFocusedIndexByTab.current[refs.modeRef.current] = idx;
  }, [refs]);

  const cycleMode = useCallback((direction: 1 | -1) => {
    const modes = availableModesRef.current.list;
    const curIdx = modes.indexOf(refs.modeRef.current);
    if (curIdx === -1) return;
    handleSelectMode(modes[(curIdx + direction + modes.length) % modes.length]);
  }, [availableModesRef, refs, handleSelectMode]);

  return { handleSelectMode, handleFocusTrack, cycleMode };
}

export function useModalTabLoadEffects(opts: {
  mode: ViewMode;
  tvModeActive: boolean;
  isPlaying: boolean | undefined;
  activeTrackId: string;
  loadFolders: () => Promise<void>;
  loadLikedTracks: (more?: boolean) => Promise<void>;
  loadAlbums: () => Promise<void>;
  loadArtists: () => Promise<void>;
  loadRecent: (silent?: boolean) => Promise<void>;
  loadEpisodes: () => Promise<void>;
  loadQueue: () => Promise<void>;
}) {
  const {
    mode, tvModeActive, isPlaying, activeTrackId,
    loadFolders, loadLikedTracks, loadAlbums, loadArtists, loadRecent, loadEpisodes, loadQueue,
  } = opts;
  const lastRecentTrackIdRef = useRef<string>(activeTrackId);
  useEffect(() => { loadFolders(); }, [loadFolders]);
  useEffect(() => {
    const loaders: Partial<Record<ViewMode, () => Promise<void>>> = {
      liked: () => loadLikedTracks(),
      albums: loadAlbums,
      artists: loadArtists,
      recent: () => loadRecent(),
      episodes: loadEpisodes,
    };
    const fn = loaders[mode];
    if (fn) void fn();
  }, [mode, loadLikedTracks, loadAlbums, loadArtists, loadRecent, loadEpisodes]);
  useEffect(() => {
    if (mode !== "queue" && !tvModeActive) return undefined;
    loadQueue();
    if (!isPlaying) return undefined;
    const interval = setInterval(loadQueue, 30000);
    return () => clearInterval(interval);
  }, [mode, tvModeActive, loadQueue, isPlaying]);
  useEffect(() => {
    if (mode !== "recent") { lastRecentTrackIdRef.current = activeTrackId; return undefined; }
    const interval = setInterval(() => loadRecent(true), 30000);
    if (!activeTrackId || lastRecentTrackIdRef.current === activeTrackId) return () => clearInterval(interval);
    lastRecentTrackIdRef.current = activeTrackId;
    const t1 = setTimeout(() => loadRecent(true), 5000);
    return () => { clearInterval(interval); clearTimeout(t1); };
  }, [mode, activeTrackId, loadRecent]);
}

export function useModalInitialModeEffect(
  status: StatusResponse | null,
  setMode: React.Dispatch<React.SetStateAction<ViewMode>>,
) {
  const hasResolvedInitialModeRef = useRef(false);
  useEffect(() => {
    if (hasResolvedInitialModeRef.current || !status) return;
    hasResolvedInitialModeRef.current = true;
    const activeTrack = status.track_meta || status.track;
    if (!activeTrack?.name) setMode((prev) => (prev === "now_playing" ? "discovery" : prev));
  }, [status, setMode]);
}

export function useModalNavRuntime(
  core: ReturnType<typeof useModalCoreState>,
  data: ReturnType<typeof useModalDataRuntime>,
  lyrTv: ReturnType<typeof useModalLyricsTvRuntime>,
  act: ReturnType<typeof useModalActionsRuntime>,
) {
  const { mode, setMode, playback, availableModesRef, drill, lib, ui, refs } = core;
  const nav = useModalModeSelection({ availableModesRef, setMode, drill, ui, refs });
  const triggerNavEnabled = (playback.status?.settings as Record<string, unknown> | undefined)?.trigger_nav_enabled !== false;
  useModalTriggerWiring({
    triggerNavEnabled,
    suppressed: Boolean(
      ui.isGrabbing ||
      ui.isCrudModalOpen ||
      drill.actionTrack ||
      drill.actionCollection ||
      drill.folderPickerCollection ||
      ui.showOnboarding ||
      drill.playlistPickerOpen ||
      drill.showAddToPlaylistModal ||
      ui.jamModalOpen ||
      ui.pendingEngineSwitchDownload
    ),
    seekCtx: {
      status: playback.status, track: data.track, isSpokenRef: refs.isSpokenRef,
      pendingSeekDeltaSecRef: refs.pendingSeekDeltaSecRef, seekBaseMsRef: refs.seekBaseMsRef,
      currentPositionMsRef: refs.currentPositionMsRef, seekDebounceTimerRef: refs.seekDebounceTimerRef,
      clock: playback.clock, showPill: data.toast.showPill, handleSeekPlayback: act.pb.handleSeekPlayback,
    },
    jumpCtx: {
      modeRef: refs.modeRef, contentPaneRef: refs.contentPaneRef, status: playback.status,
      likedTotal: lib.likedTotal, likedTracksLen: lib.likedTracks.length,
      loadLikedTracks: data.loaders.loadLikedTracks, showPill: data.toast.showPill,
    },
    actionCtx: {
      modeRef: refs.modeRef, focusedHistoryQueryRef: refs.focusedHistoryQueryRef,
      focusedTrackRef: refs.focusedTrackRef, focusedCollectionRef: refs.focusedCollectionRef,
      track: data.track, cycleMode: nav.cycleMode, handleNudgeOffset: lyrTv.lyrics.handleNudgeOffset,
      handleRemoveHistoryQuery: data.search.handleRemoveHistoryQuery,
      setActionTrack: drill.setActionTrack, setActionCollection: drill.setActionCollection,
      handleToggleLike: act.pbModes.handleToggleLike,
    },
  });
  const attachNav = useModalAttachNav(ui.isGrabbingRef, ui.grabCommitRef, {
    grabCancelRef: ui.grabCancelRef,
    folderPickerCollectionRef: drill.folderPickerCollectionRef,
    showOnboardingRef: ui.showOnboardingRef,
    playlistPickerOpenRef: drill.playlistPickerOpenRef,
    showAddToPlaylistModalRef: drill.showAddToPlaylistModalRef,
    jamModalOpenRef: ui.jamModalOpenRef,
    pendingEngineSwitchDownloadRef: ui.pendingEngineSwitchDownloadRef, isCrudModalOpenRef: ui.isCrudModalOpenRef,
    actionTrackRef: refs.actionTrackRef, actionCollectionRef: refs.actionCollectionRef,
    tvModeActiveRef: ui.tvModeActiveRef, navigationHistoryRef: refs.navigationHistoryRef,
    activeAlbumRef: refs.activeAlbumRef, activeArtistRef: refs.activeArtistRef,
    activePlaylistRef: refs.activePlaylistRef, activeShowRef: refs.activeShowRef,
    modeRef: refs.modeRef, searchQueryRef: refs.searchQueryRef, contentPaneRef: refs.contentPaneRef,
    setFolderPickerCollection: drill.setFolderPickerCollection,
    setShowOnboarding: ui.setShowOnboarding,
    setPlaylistPickerOpen: drill.setPlaylistPickerOpen,
    setShowAddToPlaylistModal: drill.setShowAddToPlaylistModal,
    setJamModalOpen: ui.setJamModalOpen, setPendingEngineSwitchDownload: ui.setPendingEngineSwitchDownload,
    setActionTrack: drill.setActionTrack, setActionCollection: drill.setActionCollection,
    setTvLayoutOverride: ui.setTvLayoutOverride, setMode, setActiveAlbum: drill.setActiveAlbum,
    setActiveArtist: drill.setActiveArtist, setActivePlaylist: drill.setActivePlaylist,
    setActiveShow: ui.setActiveShow, setSearchQuery: ui.setSearchQuery,
    setSearchResults: ui.setSearchResults, setTileSearchMode: ui.setTileSearchMode,
  });
  useModalJamPolling(ui.jamModalOpen, data.audioBackend, ui.setJamSession);
  const { accent, animationsSuspended } = useAccentTheme();
  const { featureStatuses, setFeatureStatuses } = useModalFeatureModes(mode, setMode, availableModesRef);
  const { t } = useTranslation();
  const [focusedModalBtn, setFocusedModalBtn] = useState<string | null>(null);
  return { nav, attachNav, accent, animationsSuspended, featureStatuses, setFeatureStatuses, t, focusedModalBtn, setFocusedModalBtn };
}

function useModalJamPolling(
  jamModalOpen: boolean,
  audioBackend: string,
  setJamSession: React.Dispatch<React.SetStateAction<JamSessionStatus | null>>,
) {
  useEffect(() => {
    if (!jamModalOpen || audioBackend !== "spotify_client") return;
    let cancelled = false;
    const pollJamStatus = async () => {
      try {
        const res = await rpcClient.getJamStatus();
        if (cancelled || !res?.ok) return;
        setJamSession(toJamSessionState(res));
      } catch { /* ignore transient polling errors while modal is open */ }
    };
    const intervalId = setInterval(pollJamStatus, 4000);
    return () => { cancelled = true; clearInterval(intervalId); };
  }, [jamModalOpen, audioBackend, setJamSession]);
}

export function useModalToggleMix(opts: {
  activePlaylist: PlaylistItem | null;
  mixingBusy: boolean;
  setMixingBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setActivePlaylist: React.Dispatch<React.SetStateAction<PlaylistItem | null>>;
  showToast: (msg: string) => void;
}) {
  const { activePlaylist, mixingBusy, setMixingBusy, setActivePlaylist, showToast } = opts;
  return useCallback(async () => {
    if (!activePlaylist || mixingBusy) return;
    setMixingBusy(true);
    const targetMix = !activePlaylist.is_mixed;
    const pid = activePlaylist.uri || activePlaylist.id || "";
    try {
      const res = await rpcClient.setNativeMix(pid, targetMix, true);
      if (res.ok) {
        setActivePlaylist((prev) => (prev ? { ...prev, is_mixed: targetMix } : null));
        showToast(targetMix ? "Native Mix activated!" : "Native Mix deactivated.");
      } else showToast(`Mix error: ${res.error || "Failed"}`);
    } catch { showToast("Error applying mix."); }
    finally { setMixingBusy(false); }
  }, [activePlaylist, mixingBusy, setMixingBusy, setActivePlaylist, showToast]);
}

export function useModalToastAndPill(opts: {
  toastTimer: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  pillTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  seekDebounceTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  setToastMsg: React.Dispatch<React.SetStateAction<string | null>>;
  setPillMsg: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  const { toastTimer, pillTimerRef, seekDebounceTimerRef, setToastMsg, setPillMsg } = opts;
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 3000);
  }, [setToastMsg, toastTimer]);

  const showPill = useCallback((msg: string) => {
    setPillMsg(msg);
    if (pillTimerRef.current) clearTimeout(pillTimerRef.current);
    pillTimerRef.current = setTimeout(() => setPillMsg(null), 1000);
  }, [setPillMsg, pillTimerRef]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    if (pillTimerRef.current) clearTimeout(pillTimerRef.current);
    if (seekDebounceTimerRef.current) clearTimeout(seekDebounceTimerRef.current);
  }, [toastTimer, pillTimerRef, seekDebounceTimerRef]);

  return { showToast, showPill };
}
