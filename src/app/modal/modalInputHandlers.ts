import type { AlbumItem, ArtistItem, NavHistoryEntry, PinnedPlaylistItem, PlaylistItem, SearchResults, ShowItem, StatusResponse, TrackItem, TrackMeta, TvLayoutOverride, ViewMode } from "../../contracts/types";
import { computeListJump } from "../../shared/utils/listNavigation";
import { SEEK_ACCUMULATION_WINDOW_MS, haltCancelEvent } from "./modalDataHelpers";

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
    if (entry.focusLabel) {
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
  const foundIdx = activeEl ? rows.findIndex((el) => el === activeEl || el.contains(activeEl)) : /* v8 ignore start -- unreachable: line 96 guarantees activeEl is non-null */ -1 /* v8 ignore stop -- end unreachable: line 96 guarantees activeEl is non-null */;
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
    } else if (ctx.focusedCollectionRef.current) {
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
  folderPickerCollectionRef?: React.RefObject<unknown>;
  showOnboardingRef?: React.RefObject<boolean>;
  playlistPickerOpenRef?: React.RefObject<boolean>;
  showAddToPlaylistModalRef?: React.RefObject<boolean>;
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
  setFolderPickerCollection?: (v: null) => void;
  setShowOnboarding?: (v: boolean) => void;
  setPlaylistPickerOpen?: (v: boolean) => void;
  setShowAddToPlaylistModal?: (v: boolean) => void;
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
  const overlayHandlers: Array<[boolean, (() => void) | undefined]> = [
    [Boolean(ctx.folderPickerCollectionRef?.current), () => ctx.setFolderPickerCollection?.(null)],
    [Boolean(ctx.showOnboardingRef?.current), () => ctx.setShowOnboarding?.(false)],
    [Boolean(ctx.playlistPickerOpenRef?.current), () => ctx.setPlaylistPickerOpen?.(false)],
    [Boolean(ctx.showAddToPlaylistModalRef?.current), () => ctx.setShowAddToPlaylistModal?.(false)],
    [Boolean(ctx.jamModalOpenRef.current), () => ctx.setJamModalOpen(false)],
    [Boolean(ctx.pendingEngineSwitchDownloadRef.current), () => ctx.setPendingEngineSwitchDownload(null)],
    [Boolean(ctx.isCrudModalOpenRef.current), undefined],
    [Boolean(ctx.actionTrackRef.current), () => ctx.setActionTrack(null)],
    [Boolean(ctx.actionCollectionRef.current), () => ctx.setActionCollection(null)],
    [Boolean(ctx.tvModeActiveRef.current), () => { ctx.setTvLayoutOverride("handheld"); ctx.setMode("now_playing"); }],
  ];
  for (const [isActive, close] of overlayHandlers) {
    if (isActive) { haltCancelEvent(e); close?.(); return; }
  }
  handleDrilldownCancel(e, ctx);
}

