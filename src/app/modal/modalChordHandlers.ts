import { useState, useEffect, useCallback, useRef } from "react";
import { rpcClient } from "../../core/rpcClient";
import { AlbumItem, ArtistItem, JamSessionStatus, NavHistoryEntry, PinnedPlaylistItem, PlaylistItem, SearchResults, ShowItem, TrackItem, TrackMeta, StatusResponse, TvLayoutOverride, ViewMode } from "../../contracts/types";
import { computeListJump } from "../../shared/utils/listNavigation";

import { useAccentTheme } from "../../core/themeBus";
import { clearImageCache } from "../../shared/components/imagePipeline";
import { type ActionLegendItem } from "../../shared/components/ActionLegendBar";
import { useTranslation } from "../../i18n";

import { toJamSessionState } from "./modalDataHelpers";

import { useModalActionsRuntime, useModalDataRuntime, useModalLyricsTvRuntime } from "./modalDrilldowns";
import { useModalCoreState, useModalDrilldownState, useModalFeatureModes, useModalUiState } from "./modalTabRenderer";
import { SEEK_ACCUMULATION_WINDOW_MS, useModalAttachNav, useModalCoreRefs, useModalTriggerWiring } from "./DeckifyExpandedModal";

export type NavEl = HTMLDivElement & { __deckifyNavAttached?: boolean };

export type StoppableEvent = Event & { stopImmediatePropagation?: () => void };

export interface TriggerSeekCtx {
  status: StatusResponse | null;
  track: TrackMeta | null | undefined;
  isSpokenRef: React.RefObject<boolean>;
  pendingSeekDeltaSecRef: React.RefObject<number>;
  seekBaseMsRef: React.RefObject<number>;
  currentPositionMsRef: React.RefObject<number>;
  seekDebounceTimerRef: React.RefObject<ReturnType<typeof setTimeout> | null>;
  clock: { scrubTo?: (ms: number) => void };
  showPill: (msg: string) => void;
  handleSeekPlayback: (ms: number) => void;
}

function computeTriggerSeekStepSec(isSpoken: boolean, settings: unknown): number {
  if (isSpoken) return 15;
  const raw = Number((settings as Record<string, unknown> | undefined)?.trigger_seek_seconds ?? 10);
  return Math.min(30, Math.max(5, raw));
}

export function handleTriggerSeek(side: "L2" | "R2", ctx: TriggerSeekCtx): void {
  const durationMs = (ctx.status as { duration_ms?: number } | null)?.duration_ms || ctx.track?.duration_ms || 0;
  if (!ctx.track || durationMs <= 0) return;
  const seekStepSec = computeTriggerSeekStepSec(ctx.isSpokenRef.current, ctx.status?.settings);
  if (ctx.pendingSeekDeltaSecRef.current === 0) {
    ctx.seekBaseMsRef.current = ctx.currentPositionMsRef.current;
  }
  ctx.pendingSeekDeltaSecRef.current += side === "R2" ? seekStepSec : -seekStepSec;
  const maxSeekMs = Math.max(0, durationMs - 1000);
  const targetMs = Math.min(maxSeekMs, Math.max(0, ctx.seekBaseMsRef.current + ctx.pendingSeekDeltaSecRef.current * 1000));
  ctx.clock.scrubTo?.(targetMs);
  ctx.showPill((ctx.pendingSeekDeltaSecRef.current >= 0 ? "+" : "") + ctx.pendingSeekDeltaSecRef.current + "s");
  if (ctx.seekDebounceTimerRef.current) clearTimeout(ctx.seekDebounceTimerRef.current);
  ctx.seekDebounceTimerRef.current = setTimeout(() => {
    ctx.seekDebounceTimerRef.current = null;
    ctx.pendingSeekDeltaSecRef.current = 0;
    ctx.handleSeekPlayback(targetMs);
  }, SEEK_ACCUMULATION_WINDOW_MS);
}

const LIST_TRIGGER_MODES: ViewMode[] = [
  "playlists", "liked", "albums", "artists", "recent", "episodes", "search", "queue", "soundtracks",
];

export interface TriggerListJumpCtx {
  modeRef: React.RefObject<ViewMode>;
  contentPaneRef: React.RefObject<HTMLDivElement | null>;
  status: StatusResponse | null;
  likedTotal: number;
  likedTracksLen: number;
  loadLikedTracks: (more?: boolean) => Promise<void>;
  showPill: (msg: string) => void;
}

function getActiveListRows(paneEl: HTMLDivElement): { rows: HTMLElement[]; currentIndex: number } | null {
  const domFocusedInPane = Boolean(paneEl.contains(document.activeElement));
  const virtualFocusedEl = paneEl.querySelector('[data-deckify-focused="true"], .gpfocus') as HTMLElement | null;
  if (!domFocusedInPane && !virtualFocusedEl) return null;
  const rows = Array.from(paneEl.querySelectorAll('[data-deckify-list-item="true"]')) as HTMLElement[];
  if (rows.length === 0) return null;
  const activeEl = domFocusedInPane ? (document.activeElement as HTMLElement | null) : virtualFocusedEl;
  /* v8 ignore start -- fallback when no element is focused */
  const foundIdx = activeEl ? rows.findIndex((el) => el === activeEl || el.contains(activeEl)) : -1;
  /* v8 ignore stop -- end fallback when no element is focused */
  return { rows, currentIndex: foundIdx >= 0 ? foundIdx : 0 };
}

function applyTriggerJumpResult(
  result: { shouldLoadMore?: boolean; targetIndex: number; badge: string },
  active: { rows: HTMLElement[]; currentIndex: number },
  ctx: TriggerListJumpCtx,
): void {
  if (result.shouldLoadMore && ctx.modeRef.current === "liked" && ctx.likedTotal > ctx.likedTracksLen) {
    void ctx.loadLikedTracks(true);
  } else {
    const targetEl = active.rows[result.targetIndex];
    targetEl?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    targetEl?.focus?.();
  }
  ctx.showPill(result.badge);
}

export function handleTriggerListJump(side: "L2" | "R2", ctx: TriggerListJumpCtx): void {
  if (!LIST_TRIGGER_MODES.includes(ctx.modeRef.current)) return;
  const paneEl = ctx.contentPaneRef.current;
  if (!paneEl) return;
  const active = getActiveListRows(paneEl);
  if (!active) return;
  const labels = active.rows.map((el) => el.getAttribute("data-deckify-label") || "");
  const sortedAz = Boolean(paneEl.querySelector('[data-deckify-sorted="az"]'));
  const settingsObj = ctx.status?.settings as Record<string, unknown> | undefined;
  const pageSize = Math.min(50, Math.max(5, Number(settingsObj?.trigger_page_size ?? 15)));
  const result = computeListJump(labels, active.currentIndex, side === "R2" ? 1 : -1, pageSize, sortedAz);
  if (!result) return;
  applyTriggerJumpResult(result, active, ctx);
}

export interface GamepadActionCtx {
  modeRef: React.RefObject<ViewMode>;
  focusedHistoryQueryRef: React.RefObject<string | null>;
  focusedTrackRef: React.RefObject<TrackItem | null>;
  focusedCollectionRef: React.RefObject<PinnedPlaylistItem | null>;
  track: TrackMeta | null | undefined;
  cycleMode: (dir: 1 | -1) => void;
  handleNudgeOffset: (deltaMs: number) => void;
  handleRemoveHistoryQuery: (q: string) => void;
  setActionTrack: (t: TrackItem | null) => void;
  setActionCollection: (c: PinnedPlaylistItem | null) => void;
  handleToggleLike: (tid?: string) => Promise<void>;
}

function stopActionEvent(e?: { preventDefault?: () => void; stopPropagation?: () => void }): void {
  e?.preventDefault?.();
  e?.stopPropagation?.();
}

function handleGamepadTrackAction(
  action: "X" | "Y",
  e: { preventDefault?: () => void; stopPropagation?: () => void } | undefined,
  ctx: GamepadActionCtx,
): void {
  const candidate = ctx.focusedTrackRef.current || (ctx.modeRef.current === "now_playing" ? (ctx.track as TrackItem | undefined) : null);
  if (action === "Y") {
    if (candidate && (candidate.id || candidate.track_id || candidate.uri)) {
      stopActionEvent(e);
      ctx.setActionTrack(candidate);
    /* v8 ignore start -- no-op when neither track nor collection is focused */
    } else if (ctx.focusedCollectionRef.current) {
    /* v8 ignore stop -- end no-op when neither track nor collection is focused */
      stopActionEvent(e);
      ctx.setActionCollection(ctx.focusedCollectionRef.current);
    }
    return;
  }
  if (candidate?.id || candidate?.track_id) {
    stopActionEvent(e);
    void ctx.handleToggleLike(candidate.id || candidate.track_id);
  }
}

function dispatchXYGamepadAction(
  action: "X" | "Y",
  e: { preventDefault?: () => void; stopPropagation?: () => void } | undefined,
  ctx: GamepadActionCtx,
): void {
  if (ctx.modeRef.current === "lyrics") {
    stopActionEvent(e);
    ctx.handleNudgeOffset(action === "X" ? -500 : 500);
    return;
  }
  if (ctx.modeRef.current === "search" && ctx.focusedHistoryQueryRef.current) {
    stopActionEvent(e);
    ctx.handleRemoveHistoryQuery(ctx.focusedHistoryQueryRef.current);
    return;
  }
  if (ctx.focusedTrackRef.current || (ctx.modeRef.current !== "engine" && ctx.modeRef.current !== "devices")) {
    handleGamepadTrackAction(action, e, ctx);
  }
}

export function handleGamepadAction(
  action: string,
  e: { preventDefault?: () => void; stopPropagation?: () => void } | undefined,
  ctx: GamepadActionCtx,
): void {
  if (action === "L1") { ctx.cycleMode(-1); return; }
  if (action === "R1") { ctx.cycleMode(1); return; }
  if (action === "X" || action === "Y") {
    dispatchXYGamepadAction(action, e, ctx);
  }
}

export interface ModalCancelCtx {
  grabCancelRef: React.RefObject<(() => boolean) | null>;
  jamModalOpenRef: React.RefObject<boolean>;
  pendingEngineSwitchDownloadRef: React.RefObject<unknown>;
  isCrudModalOpenRef: React.RefObject<boolean>;
  actionTrackRef: React.RefObject<TrackItem | null>;
  actionCollectionRef: React.RefObject<PinnedPlaylistItem | null>;
  tvModeActiveRef: React.RefObject<boolean>;
  navigationHistoryRef: React.RefObject<NavHistoryEntry[]>;
  activeAlbumRef: React.RefObject<AlbumItem | null>;
  activeArtistRef: React.RefObject<ArtistItem | null>;
  activePlaylistRef: React.RefObject<PlaylistItem | null>;
  activeShowRef: React.RefObject<ShowItem | null>;
  modeRef: React.RefObject<ViewMode>;
  searchQueryRef: React.RefObject<string>;
  contentPaneRef: React.RefObject<HTMLDivElement | null>;
  setJamModalOpen: (v: boolean) => void;
  setPendingEngineSwitchDownload: (v: null) => void;
  setActionTrack: (v: null) => void;
  setActionCollection: (v: null) => void;
  setTvLayoutOverride: (v: TvLayoutOverride) => void;
  setMode: (v: ViewMode) => void;
  setActiveAlbum: (v: AlbumItem | null) => void;
  setActiveArtist: (v: ArtistItem | null) => void;
  setActivePlaylist: (v: PlaylistItem | null) => void;
  setActiveShow: (v: ShowItem | null) => void;
  setSearchQuery: (v: string) => void;
  setSearchResults: (v: SearchResults) => void;
  setTileSearchMode: (v: boolean) => void;
}

export function haltCancelEvent(e: StoppableEvent): void {
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation?.();
}

function handleDrilldownCancel(e: StoppableEvent, ctx: ModalCancelCtx): boolean {
  if (Array.isArray(ctx.navigationHistoryRef.current) && ctx.navigationHistoryRef.current.length > 0) {
    haltCancelEvent(e);
    const entry = ctx.navigationHistoryRef.current.pop()!;
    ctx.setMode(entry.mode);
    ctx.setActiveAlbum(entry.activeAlbum);
    ctx.setActiveArtist(entry.activeArtist);
    ctx.setActivePlaylist(entry.activePlaylist);
    ctx.setActiveShow(entry.activeShow);
    restoreScrollAndFocus(ctx.contentPaneRef.current, entry);
    return true;
  }
  const activeClearers: Array<[boolean, () => void]> = [
    [Boolean(ctx.activeAlbumRef.current), () => ctx.setActiveAlbum(null)],
    [Boolean(ctx.activeArtistRef.current), () => ctx.setActiveArtist(null)],
    [Boolean(ctx.activePlaylistRef.current), () => ctx.setActivePlaylist(null)],
    [Boolean(ctx.activeShowRef.current), () => ctx.setActiveShow(null)],
  ];
  for (const [isSet, clear] of activeClearers) {
    if (isSet) { haltCancelEvent(e); clear(); return true; }
  }
  if (ctx.modeRef.current === "search" && ctx.searchQueryRef.current.trim().length > 0) {
    haltCancelEvent(e);
    ctx.setSearchQuery("");
    ctx.setSearchResults({});
    ctx.setTileSearchMode(false);
    return true;
  }
  return false;
}

export function handleModalCancelEvent(e: StoppableEvent, ctx: ModalCancelCtx): void {
  if (typeof ctx.grabCancelRef.current === "function" && ctx.grabCancelRef.current()) { haltCancelEvent(e); return; }
  if (ctx.jamModalOpenRef.current) { haltCancelEvent(e); ctx.setJamModalOpen(false); return; }
  if (ctx.pendingEngineSwitchDownloadRef.current) { haltCancelEvent(e); ctx.setPendingEngineSwitchDownload(null); return; }
  if (ctx.isCrudModalOpenRef.current) { haltCancelEvent(e); return; }
  if (ctx.actionTrackRef.current) { haltCancelEvent(e); ctx.setActionTrack(null); return; }
  if (ctx.actionCollectionRef.current) { haltCancelEvent(e); ctx.setActionCollection(null); return; }
  if (ctx.tvModeActiveRef.current) {
    haltCancelEvent(e);
    ctx.setTvLayoutOverride("handheld");
    ctx.setMode("now_playing");
    return;
  }
  handleDrilldownCancel(e, ctx);
}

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

function escapeCssAttr(val: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(val);
  }
  return val.replace(/["\\]/g, "\\$&");
}

function restoreScrollAndFocus(
  container: HTMLDivElement | null,
  entry: NavHistoryEntry,
) {
  if (typeof requestAnimationFrame !== "function") return;
  requestAnimationFrame(() => {
    if (!container) return;
    container.scrollTop = entry.scrollTop;
    let target: HTMLElement | null = null;
    /* v8 ignore start -- optional focus label restore */
    if (entry.focusLabel) {
    /* v8 ignore stop -- end optional focus label restore */
      const escaped = escapeCssAttr(entry.focusLabel);
      target = container.querySelector(
        `[data-deckify-list-item="true"][data-deckify-label="${escaped}"]`,
      ) as HTMLElement | null;
    }
    if (!target) {
      target = container.querySelector(
        '[data-deckify-list-item="true"], [tabindex="0"]',
      ) as HTMLElement | null;
    }
    target?.focus?.();
  });
}

export function focusAfterTravelExit(contentPaneRef: React.RefObject<HTMLDivElement | null>): void {
  if (typeof document === "undefined" || typeof requestAnimationFrame === "undefined") return;
  requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const target =
      (contentPaneRef.current?.querySelector('[data-deckify-list-item="true"]') as HTMLElement | null) ||
      (document.querySelector('[data-testid="travel-mode-header-pill"]') as HTMLElement | null) ||
      (document.querySelector('[data-testid="sidebar-nav"] button, [data-testid="sidebar-nav"] [tabindex]') as HTMLElement | null);
    target?.focus?.();
  });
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

export function handleContentPaneFocusCapture(
  e: React.FocusEvent<HTMLDivElement>,
  contentPaneRef: React.RefObject<HTMLDivElement | null>,
  focusedIndexRef: React.MutableRefObject<number>,
): void {
  const container = contentPaneRef.current;
  if (!container) return;
  const items = Array.from(container.querySelectorAll('[data-deckify-list-item="true"], [tabindex="0"]'));
  const target = (e.target as HTMLElement | null)?.closest?.('[data-deckify-list-item="true"], [tabindex="0"]');
  const idx = target ? items.indexOf(target) : -1;
  if (idx >= 0) focusedIndexRef.current = idx;
}

export function useModalPushNavHistory(refs: ReturnType<typeof useModalCoreRefs>) {
  const { activeAlbumRef, activeArtistRef, activePlaylistRef, activeShowRef, contentPaneRef, modeRef, navigationHistoryRef } = refs;
  return useCallback(() => {
    const focusLabel =
      typeof document !== "undefined"
        ? document.activeElement?.getAttribute?.("data-deckify-label") || undefined
        /* v8 ignore start -- fallback when active element is outside container */
        : undefined;
        /* v8 ignore stop -- end fallback when active element is outside container */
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
    clearImageCache();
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
    /* v8 ignore start -- optional track index tracking */
    if (typeof idx === "number") refs.lastFocusedIndexByTab.current[refs.modeRef.current] = idx;
    /* v8 ignore stop -- end optional track index tracking */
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
    suppressed: Boolean(ui.isGrabbing || ui.isCrudModalOpen || drill.actionTrack || drill.showAddToPlaylistModal || drill.actionCollection || drill.playlistPickerOpen),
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
    grabCancelRef: ui.grabCancelRef, jamModalOpenRef: ui.jamModalOpenRef,
    pendingEngineSwitchDownloadRef: ui.pendingEngineSwitchDownloadRef, isCrudModalOpenRef: ui.isCrudModalOpenRef,
    actionTrackRef: refs.actionTrackRef, actionCollectionRef: refs.actionCollectionRef,
    tvModeActiveRef: ui.tvModeActiveRef, navigationHistoryRef: refs.navigationHistoryRef,
    activeAlbumRef: refs.activeAlbumRef, activeArtistRef: refs.activeArtistRef,
    activePlaylistRef: refs.activePlaylistRef, activeShowRef: refs.activeShowRef,
    modeRef: refs.modeRef, searchQueryRef: refs.searchQueryRef, contentPaneRef: refs.contentPaneRef,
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
