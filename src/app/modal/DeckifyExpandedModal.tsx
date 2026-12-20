import { ComponentType, FC, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { DialogButton, Focusable, ModalRoot, NavEntryPositionPreferences } from "@decky/ui";
import { addEventListener, removeEventListener, toaster } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import { FaPlane } from "react-icons/fa";
// Note: Child views render heart icons: FaHeart, FaRegHeart
import {
  AlbumItem,
  ArtistItem,
  EpisodeItem,
  FolderItem,
  JamSessionStatus,
  NavHistoryEntry,
  OfflineDownloadItem,
  PinnedPlaylistItem,
  PlaylistItem,
  SearchFilterTab,
  SearchResults,
  ShowItem,
  SyncedLine,
  TrackItem,
  TrackMeta,
  StatusResponse,
  TvLayoutOverride,
  TvVisualizerStyle,
  ViewMode,
  ALL_MODES,
  isFeatureActive,
} from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";
import { computeListJump } from "../../shared/utils/listNavigation";
import { isSpokenContent } from "../../shared/utils/playback";
import { assignStableRowKeys } from "../../shared/hooks/useGrabMoveOrder";
import { usePlaybackStatus } from "../../shared/hooks/usePlaybackStatus";
import { useTriggerNavigation } from "../../shared/hooks/useTriggerNavigation";
import { Sidebar } from "../../shared/components/Sidebar";
import { focusHalo } from "../../shared/components/InteractiveRow";
import { TrackActionModal, recordPlaylistAddCount } from "../../shared/components/TrackActionModal";
import { CollectionActionItem, CollectionActionModal } from "../../shared/components/CollectionActionModal";
import { FolderPickerModal, movePlaylistToFolder } from "../../shared/components/FolderPickerModal";
import { JamQrModal } from "../../shared/components/JamQrModal";
import { OnboardingWizardModal, type OnboardingAudioQuality, type OnboardingEngine } from "../../features/onboarding/OnboardingWizardModal";
import { OfflineTogglePayload } from "../../shared/components/OfflineStatusUI";
import { PlaybackStatusPill, isDegradedFsmState } from "../../shared/components/PlaybackStatusPill";
import { TvSplitView } from "../tv/TvSplitView";

// Modular tab components
import { NowPlayingTab } from "../../features/playback/NowPlayingTab";
import { LyricsTab } from "../../features/playback/LyricsTab";
import { DiscoveryTab } from "../../features/library/DiscoveryTab";
import { PlaylistsTab } from "../../features/library/PlaylistsTab";
import { LikedSongsTab } from "../../features/library/LikedSongsTab";
import { AlbumsTab } from "../../features/library/AlbumsTab";
import { ArtistsTab } from "../../features/library/ArtistsTab";
import { RecentTab } from "../../features/library/RecentTab";
import { PodcastsTab } from "../../features/library/PodcastsTab";
import { LocalMusicTab } from "../../features/local/LocalMusicTab";
import { StatsTab } from "../../features/stats/StatsTab";
import { setLastSettingsCategory } from "../../features/settings/settingsRegistry";
import { SearchTab } from "../../features/library/SearchTab";
import { QueueTab } from "../../features/playback/QueueTab";
import { DevicesTab } from "../../features/playback/DevicesTab";
import { SoundtracksTab } from "../../features/soundtracks/SoundtracksTab";
import { SettingsTab } from "../../features/settings/SettingsTab";
import { getThemeCssVars, registerThemeDocument, useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
import { emitBanner, notifyToast } from "../../core/bannerBus";
import {
  clearImageCache,
  imgMemoryCache,
  safeCssBackgroundImage,
} from "../../shared/components/imagePipeline";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { ActionLegendBar, type ActionLegendItem } from "../../shared/components/ActionLegendBar";
import { useTranslation } from "../../i18n";
import { createStepAccumulator, createTrailingCoalescer } from "../../core/coalesce";

// Backward-compatible re-exports
export { DeckifyImage } from "../../shared/components/DeckifyImage";
export { InteractiveRow } from "../../shared/components/InteractiveRow";

const ModalRootAny = ModalRoot as ComponentType<Record<string, unknown>>;

type NavEl = HTMLDivElement & { __deckifyNavAttached?: boolean };
type StoppableEvent = Event & { stopImmediatePropagation?: () => void };

import {
  type LyricsSetters,
  applyLyricsResponse,
  applyOptimisticTrackLike,
  findLocalDeckDevice,
  getErrorMessage,
  toJamSessionState,
} from "./modalDataHelpers";

function findCollectionPlaylistTarget(
  allUserPlaylists: PlaylistItem[],
  collection: CollectionActionItem,
): PlaylistItem | null {
  const matched = allUserPlaylists.find(
    (p) => (collection.id && p.id === collection.id) || (collection.uri && p.uri === collection.uri),
  );
  if (matched) return matched;
  if (collection.type !== "playlist") return null;
  return {
    id: collection.id || collection.uri.split(":").pop() || "",
    name: collection.name,
    uri: collection.uri,
    description: collection.description,
    is_editable: collection.is_editable,
  };
}

interface TriggerSeekCtx {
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

function handleTriggerSeek(side: "L2" | "R2", ctx: TriggerSeekCtx): void {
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

interface TriggerListJumpCtx {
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
  const foundIdx = activeEl ? rows.findIndex((el) => el === activeEl || el.contains(activeEl)) : -1;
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

function handleTriggerListJump(side: "L2" | "R2", ctx: TriggerListJumpCtx): void {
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

interface GamepadActionCtx {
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

function handleGamepadAction(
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

interface ModalCancelCtx {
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

function haltCancelEvent(e: StoppableEvent): void {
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

function handleModalCancelEvent(e: StoppableEvent, ctx: ModalCancelCtx): void {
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

function computeLegendItems(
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

export const SEEK_ACCUMULATION_WINDOW_MS = 600;

const FULL_BLEED = {
  width: "96vw",
  minWidth: "96vw",
  maxWidth: "96vw",
  marginLeft: "calc((100% - 96vw) / 2)",
  boxSizing: "border-box" as const,
};

function clearSteamDialogChrome(el: HTMLDivElement | null): void {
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

async function executeToggleLikeRequest(opts: {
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

interface StatusBarProps {
  fsmState: ReturnType<typeof usePlaybackStatus>["fsmState"];
  fsmReason: ReturnType<typeof usePlaybackStatus>["reason"];
  refreshStatus: () => void;
  travelModeEnabled: boolean;
  travelPillFocused: boolean;
  setTravelPillFocused: React.Dispatch<React.SetStateAction<boolean>>;
  showTravelPill: boolean;
  onToggleTravel: () => void;
}

function renderModalContentStatusBar(props: StatusBarProps) {
  const {
    fsmState, fsmReason, refreshStatus, travelModeEnabled,
    travelPillFocused, setTravelPillFocused, showTravelPill, onToggleTravel,
  } = props;
  if (!isDegradedFsmState(fsmState) && !showTravelPill) return null;
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, marginBottom: 8, flexShrink: 0 }}
    >
      <PlaybackStatusPill state={fsmState} reason={fsmReason} onRetry={refreshStatus} />
      {showTravelPill && (
        <DialogButton
          data-testid="travel-mode-header-pill"
          data-deckify-focused={travelPillFocused ? "true" : undefined}
          onGamepadFocus={() => setTravelPillFocused(true)}
          onGamepadBlur={() => setTravelPillFocused(false)}
          {...({ onFocus: () => setTravelPillFocused(true), onBlur: () => setTravelPillFocused(false) } as Record<string, unknown>)}
          onClick={onToggleTravel}
          style={{
            width: "auto",
            minWidth: "auto",
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "4px 12px",
            borderRadius: 999,
            fontSize: 12,
            fontWeight: 700,
            background: travelModeEnabled ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.22)" : "rgba(255,255,255,0.08)",
            color: travelModeEnabled ? "var(--deckify-accent, #1DB954)" : "#ffffff",
            border: travelModeEnabled ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.14)",
            ...(travelPillFocused
              ? { outline: "2px solid var(--deckify-accent, #1DB954)", outlineOffset: "2px", boxShadow: "0 0 0 3px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)" }
              : {}),
          }}
        >
          <FaPlane size={11} />
          <span>{travelModeEnabled ? "Offline Travel Mode: ON" : "Offline Travel Mode"}</span>
        </DialogButton>
      )}
    </Focusable>
  );
}

function shouldShowTravelPill(
  travelModeEnabled: boolean,
  status: StatusResponse | null | undefined,
): boolean {
  const netOnline = (status?.resilience_status as { network_online?: boolean } | undefined)?.network_online;
  return Boolean(
    travelModeEnabled ||
      (typeof navigator !== "undefined" && navigator.onLine === false) ||
      netOnline === false ||
      (status?.travel_mode_show_when_online ?? status?.settings?.travel_mode_show_when_online),
  );
}

function renderTvSplitSection(props: React.ComponentProps<typeof TvSplitView> & {
  blocked: boolean;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { blocked, t, ...tvProps } = props;
  return (
    <div
      tabIndex={blocked ? -1 : undefined}
      inert={blocked}
      style={{ flex: 1, minHeight: 0, position: "relative", zIndex: 1, display: "flex", pointerEvents: blocked ? "none" : "auto" }}
    >
      <DeckifyErrorBoundary
        mode="card"
        resetKey="tv"
        label={t("qam.tvSplitView")}
        tryAgainLabel={t("common.tryAgain")}
        errorMessage={t("common.errorLoadSection")}
      >
        <TvSplitView {...tvProps} />
      </DeckifyErrorBoundary>
    </div>
  );
}

function renderJamQrOverlay(props: React.ComponentProps<typeof JamQrModal> & { open: boolean }) {
  const { open, ...jamProps } = props;
  if (!open) return null;
  return <JamQrModal {...jamProps} />;
}

export function shouldAutoShowOnboarding(status: StatusResponse | null | undefined): boolean {
  if (!status) return false;
  const completed = Boolean(
    (status.settings as Record<string, unknown> | undefined)?.onboarding_completed,
  );
  return !completed && !status.authenticated;
}

function renderCollectionActionOverlay(opts: {
  actionCollection: PinnedPlaylistItem | null;
  pinnedUris: Set<string>;
  pinnedCount: number;
  offlineDownloads: Record<string, OfflineDownloadItem>;
  allUserPlaylists: PlaylistItem[];
  setActionCollection: (v: PinnedPlaylistItem | null) => void;
  setFolderPickerCollection: (v: CollectionActionItem | null) => void;
  setMode: (v: ViewMode) => void;
  setPendingEditPlaylist: (v: PlaylistItem | null) => void;
  setPendingDeletePlaylist: (v: PlaylistItem | null) => void;
  onPlayTrack: (uri: string, contextUri?: string) => void;
  onTogglePin: (item: PinnedPlaylistItem) => void;
  onToggleOfflineDownload: (args: {
    uri: string;
    name: string;
    type: "playlist" | "album";
    image_url?: string | null;
    isDownloaded: boolean;
  }) => Promise<void> | void;
}) {
  const c = opts.actionCollection;
  if (!c) return null;
  const openPlaylistCrud = (collection: CollectionActionItem, setter: (v: PlaylistItem | null) => void) => {
    const target = findCollectionPlaylistTarget(opts.allUserPlaylists, collection);
    opts.setActionCollection(null);
    opts.setMode("playlists");
    if (target) setter(target);
  };
  return (
    <CollectionActionModal
      collection={c}
      isPinned={opts.pinnedUris.has(c.uri)}
      atLimit={opts.pinnedCount >= 4}
      offlineState={opts.offlineDownloads[c.uri]?.offline_state}
      offlineProgress={opts.offlineDownloads[c.uri]?.offline_progress}
      onClose={() => opts.setActionCollection(null)}
      onPlay={(col) => opts.onPlayTrack("", col.uri)}
      onTogglePin={opts.onTogglePin}
      onToggleOfflineDownload={(col: CollectionActionItem) => {
        const isDownloaded = opts.offlineDownloads[col.uri]?.offline_state === "downloaded";
        void opts.onToggleOfflineDownload({
          uri: col.uri,
          name: col.name,
          type: col.type === "album" ? "album" : "playlist",
          image_url: col.image_url,
          isDownloaded,
        });
      }}
      onMoveToFolder={(col: CollectionActionItem) => {
        opts.setActionCollection(null);
        opts.setFolderPickerCollection(col);
      }}
      onEditPlaylist={(col: CollectionActionItem) => openPlaylistCrud(col, opts.setPendingEditPlaylist)}
      onDeletePlaylist={(col: CollectionActionItem) => openPlaylistCrud(col, opts.setPendingDeletePlaylist)}
    />
  );
}

function useModalFeatureUiState(status: StatusResponse | null | undefined) {
  const [travelModeEnabled, setTravelModeEnabled] = useState(false);
  const [travelModeAutoEnabled, setTravelModeAutoEnabled] = useState(true);
  const [offlineDownloads, setOfflineDownloads] = useState<Record<string, OfflineDownloadItem>>({});
  const [jamSession, setJamSession] = useState<JamSessionStatus | null>(null);
  const [jamModalOpen, setJamModalOpen] = useState(false);
  const [jamLoading, setJamLoading] = useState(false);
  const [pendingEngineSwitchDownload, setPendingEngineSwitchDownload] = useState<{
    uri: string;
    name: string;
    type: "playlist" | "album" | "episode" | "show";
    image_url?: string | null;
  } | null>(null);
  const [travelPillFocused, setTravelPillFocused] = useState<boolean>(false);
  const [tvLayoutOverride, setTvLayoutOverride] = useState<TvLayoutOverride>("auto");
  const [dockAudioSwitched, setDockAudioSwitched] = useState<boolean>(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280,
  );
  const tvModeActive = resolveTvModeActive(
    tvLayoutOverride,
    Boolean(status?.tv_context?.is_tv_connected),
    dockAudioSwitched,
    viewportWidth,
  );
  const tvModeActiveRef = useRef(tvModeActive);
  tvModeActiveRef.current = tvModeActive;
  const jamModalOpenRef = useRef(jamModalOpen);
  jamModalOpenRef.current = jamModalOpen;
  const pendingEngineSwitchDownloadRef = useRef(pendingEngineSwitchDownload);
  pendingEngineSwitchDownloadRef.current = pendingEngineSwitchDownload;
  const engineSwitchModalRef = useRef<HTMLDivElement>(null);
  const prevFocusedBeforeEngineSwitchRef = useRef<HTMLElement | null>(null);
  return {
    travelModeEnabled, setTravelModeEnabled, travelModeAutoEnabled, setTravelModeAutoEnabled,
    offlineDownloads, setOfflineDownloads,
    jamSession, setJamSession, jamModalOpen, setJamModalOpen, jamModalOpenRef, jamLoading, setJamLoading,
    pendingEngineSwitchDownload, setPendingEngineSwitchDownload, pendingEngineSwitchDownloadRef,
    travelPillFocused, setTravelPillFocused, tvLayoutOverride, setTvLayoutOverride,
    dockAudioSwitched, setDockAudioSwitched, viewportWidth, setViewportWidth,
    tvModeActive, tvModeActiveRef, engineSwitchModalRef, prevFocusedBeforeEngineSwitchRef,
  };
}

function useModalUiState(status: StatusResponse | null | undefined) {
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pillMsg, setPillMsg] = useState<string | null>(null);
  const [activeShow, setActiveShow] = useState<ShowItem | null>(null);
  const [showEpisodes, setShowEpisodes] = useState<EpisodeItem[]>([]);
  const [loadingShowEpisodes, setLoadingShowEpisodes] = useState(false);
  const [artistAllTracks, setArtistAllTracks] = useState<TrackItem[]>([]);
  const [artistAllTracksOffset, setArtistAllTracksOffset] = useState(0);
  const [artistAllTracksHasMore, setArtistAllTracksHasMore] = useState(false);
  const [loadingAllTracks, setLoadingAllTracks] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFilter, setSearchFilter] = useState<SearchFilterTab>("all");
  const [searchResults, setSearchResults] = useState<SearchResults>({});
  const [tileSearchMode, setTileSearchMode] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [focusedHistoryQuery, setFocusedHistoryQuery] = useState<string | null>(null);
  const [isGrabbing, setIsGrabbing] = useState(false);
  const isGrabbingRef = useRef(isGrabbing);
  isGrabbingRef.current = isGrabbing;
  const [isCrudModalOpen, setIsCrudModalOpen] = useState(false);
  const isCrudModalOpenRef = useRef(isCrudModalOpen);
  isCrudModalOpenRef.current = isCrudModalOpen;
  const [pendingEditPlaylist, setPendingEditPlaylist] = useState<PlaylistItem | null>(null);
  const [pendingDeletePlaylist, setPendingDeletePlaylist] = useState<PlaylistItem | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const onboardingCheckedRef = useRef(false);
  useEffect(() => {
    if (!status || onboardingCheckedRef.current) return;
    onboardingCheckedRef.current = true;
    if (shouldAutoShowOnboarding(status)) {
      setShowOnboarding(true);
    }
  }, [status]);
  const focusedIndexRef = useRef<number>(0);
  const grabCancelRef = useRef<(() => boolean) | null>(null);
  const grabCommitRef = useRef<(() => Promise<void> | void) | null>(null);
  const queueGrabTriggerRef = useRef<((track: TrackItem) => void) | null>(null);
  const playlistGrabTriggerRef = useRef<((track: TrackItem) => void) | null>(null);
  const featureUi = useModalFeatureUiState(status);
  return {
    toastMsg, setToastMsg, toastTimer, pillMsg, setPillMsg,
    activeShow, setActiveShow, showEpisodes, setShowEpisodes, loadingShowEpisodes, setLoadingShowEpisodes,
    artistAllTracks, setArtistAllTracks, artistAllTracksOffset, setArtistAllTracksOffset,
    artistAllTracksHasMore, setArtistAllTracksHasMore, loadingAllTracks, setLoadingAllTracks,
    searchQuery, setSearchQuery, searchFilter, setSearchFilter, searchResults, setSearchResults,
    tileSearchMode, setTileSearchMode, searchHistory, setSearchHistory,
    focusedHistoryQuery, setFocusedHistoryQuery,
    isGrabbing, setIsGrabbing, isGrabbingRef, isCrudModalOpen, setIsCrudModalOpen, isCrudModalOpenRef,
    showOnboarding, setShowOnboarding,
    pendingEditPlaylist, setPendingEditPlaylist, pendingDeletePlaylist, setPendingDeletePlaylist,
    focusedIndexRef, grabCancelRef, grabCommitRef, queueGrabTriggerRef, playlistGrabTriggerRef,
    ...featureUi,
  };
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
    setActionTrack, setShowAddToPlaylistModal, setPlaylistTracks, showToast, refreshStatus,
  } = ctx;
  const radio = useModalRadioHandlers(showToast, refreshStatus, setActionTrack);

  const handleAddToQueue = useCallback(async (t: TrackItem) => {
    if (!t.uri) return;
    const res = await rpcClient.addToQueue(t.uri, "");
    showToast(res.ok ? `Added to queue: ${t.name}` : `Queue error: ${res.error || "Failed"}`);
    setActionTrack(null);
  }, [showToast, setActionTrack]);

  const handleAddTrackToPlaylist = useCallback(async (playlistId: string, playlistName: string) => {
    if (!actionTrack?.uri) return;
    const res = await rpcClient.addTrackToPlaylist(playlistId, actionTrack.uri);
    if (res.ok) { recordPlaylistAddCount(playlistId); showToast(`Added to ${playlistName}`); }
    else showToast(`Error adding: ${res.error || "Failed"}`);
    setShowAddToPlaylistModal(false);
    setActionTrack(null);
  }, [actionTrack, showToast, setShowAddToPlaylistModal, setActionTrack]);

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

function useModalFolderAndPinHandlers(opts: {
  showToast: (msg: string) => void;
  loadFolders: () => void;
  pinnedPlaylists: PinnedPlaylistItem[];
  setStatus: React.Dispatch<React.SetStateAction<StatusResponse | null>>;
}) {
  const { showToast, loadFolders, pinnedPlaylists, setStatus } = opts;
  const handleCreateFolder = useCallback(async (name: string) => {
    const res = await rpcClient.managePlaylistFolder("create", "", name, "");
    if (res.ok) { showToast(`Folder '${name}' created`); loadFolders(); }
    else showToast(`Error: ${res.error || "Failed"}`);
  }, [showToast, loadFolders]);

  const handleRenameFolder = useCallback(async (folderId: string, newName: string) => {
    const res = await rpcClient.managePlaylistFolder("rename", folderId, newName, "");
    if (res.ok) { showToast("Folder renamed"); loadFolders(); }
    else showToast(`Error: ${res.error || "Failed"}`);
  }, [showToast, loadFolders]);

  const handleDeleteFolder = useCallback(async (folderId: string, folderName: string) => {
    const res = await rpcClient.managePlaylistFolder("delete", folderId, "", "");
    if (res.ok) { showToast(`Folder '${folderName}' deleted`); loadFolders(); }
  }, [showToast, loadFolders]);

  const handleTogglePin = useCallback(async (item: PinnedPlaylistItem) => {
    const exists = pinnedPlaylists.some((p) => p.uri === item.uri);
    if (!exists && pinnedPlaylists.length >= 4) {
      toaster.toast({ title: "Deckify", body: "Max 4 pinned items — unpin one first", duration: 3000 });
      return;
    }
    const next = exists ? pinnedPlaylists.filter((p) => p.uri !== item.uri) : [...pinnedPlaylists, item];
    const res = await rpcClient.setSetting("pinned_playlists", next);
    if (!res?.ok) return;
    setStatus((prev) => applyPinnedSettingUpdate(prev, res.settings, next));
    toaster.toast({ title: "Deckify", body: exists ? "Unpinned from QAM" : "Pinned to QAM", duration: 2500 });
  }, [pinnedPlaylists, setStatus]);

  return { handleCreateFolder, handleRenameFolder, handleDeleteFolder, handleTogglePin };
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
}) {
  const {
    activePlaylist, playlistTracks, setAllUserPlaylists, setActivePlaylist,
    setPlaylistTracks, setFolders, setStatus, showToast,
  } = opts;

  const handleCreatePlaylist = useCallback(async (name: string, description?: string) => {
    const res = await rpcClient.createPlaylist(name, false, description || "");
    if (res?.ok) {
      if (res.playlist) setAllUserPlaylists((prev) => [res.playlist!, ...prev]);
      showToast(`Playlist '${name}' created!`);
    } else showToast(`Error: ${res?.error || "Failed"}`);
  }, [setAllUserPlaylists, showToast]);

  const handleCreatePlaylistWithTrack = useCallback(async (name: string, description: string, trackUri: string): Promise<void> => {
    const res = await rpcClient.createPlaylist(name, false, description || "");
    if (!res?.ok || !res.playlist) { showToast(`Error: ${res?.error || "Failed to create playlist"}`); return; }
    setAllUserPlaylists((prev) => [res.playlist!, ...prev]);
    const addRes = await rpcClient.addTrackToPlaylist(res.playlist.id, trackUri);
    if (addRes?.ok) { recordPlaylistAddCount(res.playlist.id); showToast(`Created '${name}' and added track`); }
    else showToast(`Created '${name}', but failed to add track: ${addRes?.error || "Failed"}`);
  }, [setAllUserPlaylists, showToast]);

  const handleUpdatePlaylistDetails = useCallback(async (playlistId: string, name: string, description: string): Promise<boolean> => {
    const res = await rpcClient.updatePlaylistDetails(playlistId, name, description);
    if (!res?.ok) { showToast(res?.error || "Failed to update playlist"); return false; }
    setAllUserPlaylists((prev) => prev.map((p) => (p.id === playlistId ? { ...p, name, description } : p)));
    setActivePlaylist((prev) => (prev && prev.id === playlistId ? { ...prev, name, description } : prev));
    showToast("Playlist updated");
    return true;
  }, [setAllUserPlaylists, setActivePlaylist, showToast]);

  const handleDeletePlaylist = useCallback(async (playlist: PlaylistItem): Promise<boolean> => {
    const res = await rpcClient.deletePlaylist(playlist.id);
    if (!res?.ok) { showToast(res?.error || "Failed to delete playlist"); return false; }
    setAllUserPlaylists((prev) => prev.filter((p) => p.id !== playlist.id));
    if (res.folders) setFolders(res.folders);
    if (res.pinned_playlists) {
      setStatus((prev) => (prev?.settings ? { ...prev, settings: { ...prev.settings, pinned_playlists: res.pinned_playlists } } : prev));
    }
    if (activePlaylist?.id === playlist.id) { setActivePlaylist(null); setPlaylistTracks([]); }
    showToast(`Deleted '${playlist.name}'`);
    return true;
  }, [activePlaylist, setAllUserPlaylists, setFolders, setActivePlaylist, setPlaylistTracks, setStatus, showToast]);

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

function useModalTvHandlers(opts: {
  tvModeActive: boolean;
  tvModeActiveRef: React.MutableRefObject<boolean>;
  tvVisualizerEnabled: boolean;
  tvVisualizerStyle: TvVisualizerStyle;
  contentPaneRef: React.RefObject<HTMLDivElement | null>;
  focusedIndexRef: React.MutableRefObject<number>;
  setTvLayoutOverride: React.Dispatch<React.SetStateAction<TvLayoutOverride>>;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
}) {
  const {
    tvModeActive, tvModeActiveRef, tvVisualizerEnabled, tvVisualizerStyle,
    contentPaneRef, focusedIndexRef, setTvLayoutOverride, refreshStatus, showToast,
  } = opts;
  const prevTvModeRef = useRef<boolean>(tvModeActive);
  useEffect(() => {
    const wasTv = prevTvModeRef.current;
    prevTvModeRef.current = tvModeActive;
    if (wasTv && !tvModeActive && typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        const container = contentPaneRef.current;
        if (!container) return;
        const items = container.querySelectorAll('[data-deckify-list-item="true"], [tabindex="0"]');
        const target = (items[focusedIndexRef.current] ?? items[0]) as HTMLElement | undefined;
        target?.focus?.();
      });
    }
  }, [tvModeActive, contentPaneRef, focusedIndexRef]);

  useEffect(() => { rpcClient.setTvModeActive(tvModeActive).catch(() => {}); }, [tvModeActive]);
  useEffect(() => () => { rpcClient.setTvModeActive(false).catch(() => {}); }, []);

  const handleEnterTvMode = useCallback(() => {
    setTvLayoutOverride("tv");
    void rpcClient.setSetting("overlay.tv_layout_override", "tv").catch(() => {});
  }, [setTvLayoutOverride]);

  const handleExitTvMode = useCallback(() => {
    setTvLayoutOverride("handheld");
    void rpcClient.setSetting("overlay.tv_layout_override", "handheld").catch(() => {});
  }, [setTvLayoutOverride]);

  const handleToggleTvMode = useCallback(() => {
    if (tvModeActiveRef.current) handleExitTvMode();
    else handleEnterTvMode();
  }, [tvModeActiveRef, handleEnterTvMode, handleExitTvMode]);

  const handleToggleTvVisualizer = useCallback(async () => {
    try { await rpcClient.setSetting("tv_visualizer_enabled", !tvVisualizerEnabled); refreshStatus(); }
    catch { showToast("Failed to toggle visualizer"); }
  }, [tvVisualizerEnabled, refreshStatus, showToast]);

  const handleCycleTvVisualizerStyle = useCallback(async () => {
    const order: TvVisualizerStyle[] = ["left_bars", "bottom_strip", "mirrored_bars"];
    const next = order[(order.indexOf(tvVisualizerStyle) + 1) % order.length];
    try { await rpcClient.setSetting("tv_visualizer_style", next); refreshStatus(); }
    catch { showToast("Failed to update visualizer style"); }
  }, [tvVisualizerStyle, refreshStatus, showToast]);

  return { handleEnterTvMode, handleExitTvMode, handleToggleTvMode, handleToggleTvVisualizer, handleCycleTvVisualizerStyle };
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

  const handlePlayQueueTrack = useCallback(async (clickedTrack: TrackItem, idx: number) => {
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
    try {
      const res = await rpcClient.playTracks(null, null, uris, 0);
      if (res && !res.ok) {
        if (seq === queueSeqRef.current) {
          setQueueTracks(prevTracks);
          setStatus(prevStatus);
        }
        showToast(res.error || "Failed to start playback");
        return;
      }
      showToast("Playback started");
    } catch {
      if (seq === queueSeqRef.current) {
        setQueueTracks(prevTracks);
        setStatus(prevStatus);
      }
      showToast("Failed to start playback");
      return;
    }
    refreshStatus();
    setTimeout(async () => { await loadQueue(); await refreshStatus(); }, 600);
  }, [queueTracks, queueSeqRef, setQueueTracks, setStatus, showToast, refreshStatus, loadQueue]);

  const handleReorderQueueTrack = useCallback(
    async (fromIndex: number, toIndex: number, nextTracks: TrackItem[], preGrabTracks?: TrackItem[]): Promise<boolean> => {
      const seq = ++queueSeqRef.current;
      const prevTracks = preGrabTracks ?? queueTracks;
      setQueueTracks(nextTracks);
      const rollback = (errText: string) => {
        if (seq !== queueSeqRef.current) return;
        setQueueTracks(prevTracks);
        notifyToast("queue-reorder-error", () => showToast(errText), "critical");
        emitBanner({ tone: "error", priority: "critical", key: "queue-reorder-error", text: errText });
      };
      try {
        const res = await rpcClient.reorderQueueTrack(fromIndex, toIndex, (preGrabTracks ?? queueTracks)[fromIndex]?.uid || "", preGrabTracks ?? nextTracks);
        if (!res?.ok) { rollback(res?.error || "Failed to reorder queue"); return false; }
        return true;
      } catch { rollback("Failed to reorder queue"); return false; }
    },
    [queueTracks, queueSeqRef, setQueueTracks, showToast],
  );

  const handleRemoveQueueTrack = useCallback(async (track: TrackItem, index: number): Promise<void> => {
    const seq = ++queueSeqRef.current;
    const prevTracks = queueTracks;
    setQueueTracks(prevTracks.filter((q, i) => (track._rowKey && q._rowKey ? q._rowKey !== track._rowKey : i !== index)));
    const rollback = (errText: string) => {
      if (seq !== queueSeqRef.current) return;
      setQueueTracks(prevTracks);
      notifyToast("queue-remove-error", () => showToast(errText), "critical");
      emitBanner({ tone: "error", priority: "critical", key: "queue-remove-error", text: errText });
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

function useModalToggleMix(opts: {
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
      notifyToast("like-error", () => showToast(errText), "critical");
      emitBanner({ tone: "error", priority: "critical", key: "like-error", text: errText });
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
      notifyToast("repeat-error", () => showToast(errText), "critical");
      emitBanner({ tone: "error", priority: "critical", key: "repeat-error", text: errText });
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
      notifyToast("shuffle-error", () => showToast(errText), "critical");
      emitBanner({ tone: "error", priority: "critical", key: "shuffle-error", text: errText });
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

async function runPlayTrackRequest(
  uri: string,
  contextUri: string | undefined,
  allUris: string[] | undefined,
  startIdx: number | undefined,
) {
  if (contextUri) return rpcClient.playTracks(contextUri, uri || null, null, startIdx ?? 0);
  if (allUris && allUris.length > 0) return rpcClient.playTracks(null, uri || null, allUris, startIdx ?? 0);
  return rpcClient.playTracks(null, uri || null, null, 0);
}

function useModalPlaybackCore(opts: {
  status: StatusResponse | null;
  setStatus: React.Dispatch<React.SetStateAction<StatusResponse | null>>;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
  clock: ReturnType<typeof usePlaybackStatus>["clock"];
}) {
  const { status, setStatus, refreshStatus, showToast, clock } = opts;
  const isPlaying = status?.is_playing;
  const [switchingToDeck, setSwitchingToDeck] = useState(false);
  const refreshStatusRef = useRef(refreshStatus);
  refreshStatusRef.current = refreshStatus;
  const showActionError = useCallback((message?: string | null) => {
    toaster.toast({ title: "Deckify", body: `Action failed: ${message || "Request failed"}. Try again in a moment.`, duration: 3000 });
  }, []);
  const modalTrackStepRef = useRef(createStepAccumulator(150, async (netSteps) => {
    try {
      const res = await rpcClient.controlPlayback(netSteps > 0 ? "next" : "previous", "");
      if (res && res.ok === false) showActionError(res.error);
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

  const handlePlayPause = useCallback(async () => {
    try {
      const res = await rpcClient.controlPlayback(isPlaying ? "pause" : "play", "");
      if (res && res.ok === false) showActionError(res.error);
    } catch (err: unknown) { showActionError(getErrorMessage(err)); }
    refreshStatus();
  }, [isPlaying, refreshStatus, showActionError]);
  const handleNext = useCallback(() => { modalTrackStepRef.current.step(1); }, []);
  const handlePrev = useCallback(() => { modalTrackStepRef.current.step(-1); }, []);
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
  }, [status, setStatus, showToast]);
  return { switchingToDeck, handlePlayPause, handleNext, handlePrev, handleSwitchToDeck, handleTvControl, handlePlayTrack, handleSeekDelta, handleSeekPlayback, handleVolumeDelta };
}

function useModalOpenCollectionHandlers(opts: {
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

function useModalOpenArtistAndShowHandlers(opts: {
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
    try {
      const [topRes, albRes, allRes] = await Promise.all([
        rpcClient.getArtistTopTracks(art.id), rpcClient.getArtistAlbums(art.id, 0), rpcClient.getArtistAllTracks(art.id, 0, 3),
      ]);
      if (seq !== artistOpenSeqRef.current) return;
      if (topRes.ok && topRes.tracks) setArtistTopTracks(topRes.tracks);
      if (albRes.ok && albRes.albums) setArtistAlbums(albRes.albums);
      if (allRes.ok) {
        if (allRes.tracks) setArtistAllTracks(allRes.tracks);
        setArtistAllTracksOffset(allRes.next_album_offset ?? 3);
        setArtistAllTracksHasMore(Boolean(allRes.has_more));
      }
      if (!topRes.ok && !albRes.ok && !allRes.ok) showToast("Failed to load artist details — check your connection and try again.");
      if (!art.image_url && art.id) {
        rpcClient.getArtistInfo(art.id).then((infoRes) => {
          if (seq !== artistOpenSeqRef.current) return;
          if (infoRes?.ok && infoRes.artist) setActiveArtist((prev) => (prev && prev.id === art.id ? { ...prev, ...infoRes.artist } : prev));
        }).catch(() => {});
      }
    } catch {
      if (seq !== artistOpenSeqRef.current) return;
      showToast("Failed to load artist details — check your connection and try again.");
    } finally {
      if (seq === artistOpenSeqRef.current) setLoadingContent(false);
    }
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

function useModalTvEnvironmentSync(opts: {
  tvLayoutOverrideSetting: string | undefined;
  setTvLayoutOverride: React.Dispatch<React.SetStateAction<TvLayoutOverride>>;
  setViewportWidth: React.Dispatch<React.SetStateAction<number>>;
  setDockAudioSwitched: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const { tvLayoutOverrideSetting, setTvLayoutOverride, setViewportWidth, setDockAudioSwitched } = opts;
  useEffect(() => {
    if (tvLayoutOverrideSetting === "auto" || tvLayoutOverrideSetting === "tv" || tvLayoutOverrideSetting === "handheld") {
      setTvLayoutOverride(tvLayoutOverrideSetting);
    }
  }, [tvLayoutOverrideSetting, setTvLayoutOverride]);

  useEffect(() => {
    const onSettingsChanged = (st: { tv_layout_override?: string } | undefined) => {
      const raw = st?.tv_layout_override;
      if (raw === "auto" || raw === "tv" || raw === "handheld") setTvLayoutOverride(raw);
    };
    const listener = addEventListener<[{ tv_layout_override?: string }]>("settings_changed", onSettingsChanged);
    return () => { removeEventListener("settings_changed", listener); };
  }, [setTvLayoutOverride]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const updateWidth = () => setViewportWidth(window.innerWidth);
    updateWidth();
    window.addEventListener("resize", updateWidth);
    const mql = typeof window.matchMedia === "function" ? window.matchMedia("(min-width: 1920px)") : null;
    mql?.addEventListener?.("change", updateWidth);
    return () => {
      window.removeEventListener("resize", updateWidth);
      mql?.removeEventListener?.("change", updateWidth);
    };
  }, [setViewportWidth]);

  useEffect(() => {
    const handler = (payload: { action?: string }) => {
      if (payload?.action === "docked") setDockAudioSwitched(true);
      else if (payload?.action === "undocked") setDockAudioSwitched(false);
    };
    const listener = addEventListener<[{ action?: string }]>("dock_audio_switched", handler);
    return () => { removeEventListener("dock_audio_switched", listener); };
  }, [setDockAudioSwitched]);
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
    if (typeof addEventListener !== "function" || typeof removeEventListener !== "function") return;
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

function useModalLyricsHandlers(opts: {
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

function formatLowDiskMsg(minFreeGb: unknown): string {
  const minGb = typeof minFreeGb === "number" ? minFreeGb : 3.0;
  return `Low disk space: Free up storage above the ${minGb} GB threshold or change your offline storage path in Settings to resume downloads.`;
}

function focusAfterTravelExit(contentPaneRef: React.RefObject<HTMLDivElement | null>): void {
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

function useModalJamHandlers(opts: {
  audioBackend: string;
  setJamSession: React.Dispatch<React.SetStateAction<JamSessionStatus | null>>;
  setJamModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setJamLoading: React.Dispatch<React.SetStateAction<boolean>>;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
}) {
  const { audioBackend, setJamSession, setJamModalOpen, setJamLoading, refreshStatus, showToast } = opts;
  const handleOpenJamModal = useCallback(async () => {
    setJamModalOpen(true);
    if (audioBackend !== "spotify_client") return;
    setJamLoading(true);
    try {
      const res = await rpcClient.startSpotifyJam();
      if (res?.ok) setJamSession(toJamSessionState(res));
      else if (res?.error) setJamSession({ active: false, error: res.error });
    } catch { setJamSession({ active: false, error: "Failed to start Spotify Jam." }); }
    finally { setJamLoading(false); }
  }, [audioBackend, setJamModalOpen, setJamLoading, setJamSession]);

  const handleEndJam = useCallback(async () => {
    try {
      const res = await rpcClient.endSpotifyJam();
      if (res?.ok) { setJamSession({ active: false }); setJamModalOpen(false); showToast("Ended Spotify Jam"); }
      else showToast(res?.error || "Failed to end Spotify Jam.");
    } catch { showToast("Failed to end Spotify Jam."); }
  }, [setJamSession, setJamModalOpen, showToast]);

  const handleSwitchToSpotifyClientAndStartJam = useCallback(async () => {
    setJamLoading(true);
    try {
      const switchRes = await rpcClient.switchAudioBackend("spotify_client");
      if (!switchRes?.ok) { showToast(switchRes?.error || "Failed to switch to Official Spotify Client."); return; }
      refreshStatus();
      const jamRes = await rpcClient.startSpotifyJam();
      if (jamRes?.ok) setJamSession(toJamSessionState(jamRes));
      else if (jamRes?.error) showToast(jamRes.error);
    } catch { showToast("Failed to start Spotify Jam."); }
    finally { setJamLoading(false); }
  }, [setJamLoading, setJamSession, refreshStatus, showToast]);

  return { handleOpenJamModal, handleEndJam, handleSwitchToSpotifyClientAndStartJam };
}

function useModalOfflineSync(opts: {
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
    if (typeof addEventListener !== "function" || typeof removeEventListener !== "function") return;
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

function useModalOfflineAndTravelHandlers(opts: {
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

function useModalAttachNav(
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

function useModalEngineSwitchFocusEffect(
  pendingEngineSwitchDownload: unknown,
  engineSwitchModalRef: React.RefObject<HTMLDivElement | null>,
  prevFocusedBeforeEngineSwitchRef: React.MutableRefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (typeof document === "undefined") return;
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

function useModalSearchHistory(opts: {
  persistedHistory: unknown;
  searchHistoryRef: React.MutableRefObject<string[]>;
  focusedHistoryQueryRef: React.MutableRefObject<string | null>;
  setSearchHistory: React.Dispatch<React.SetStateAction<string[]>>;
  setFocusedHistoryQuery: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  const { persistedHistory, searchHistoryRef, focusedHistoryQueryRef, setSearchHistory, setFocusedHistoryQuery } = opts;
  useEffect(() => {
    if (Array.isArray(persistedHistory)) setSearchHistory(persistedHistory as string[]);
  }, [persistedHistory, setSearchHistory]);

  const handleUpdateSearchHistory = useCallback(async (next: string[]) => {
    setSearchHistory(next);
    try { await rpcClient.setSetting("search_history", next); }
    catch (err) { console.error("Failed to persist search_history:", err); }
  }, [setSearchHistory]);

  const handleFocusHistoryPill = useCallback((q: string | null) => {
    focusedHistoryQueryRef.current = q;
    setFocusedHistoryQuery(q);
  }, [focusedHistoryQueryRef, setFocusedHistoryQuery]);

  const handleRemoveHistoryQuery = useCallback((q: string) => {
    const next = searchHistoryRef.current.filter((item) => item !== q);
    focusedHistoryQueryRef.current = null;
    setFocusedHistoryQuery(null);
    void handleUpdateSearchHistory(next);
  }, [searchHistoryRef, focusedHistoryQueryRef, setFocusedHistoryQuery, handleUpdateSearchHistory]);

  return { handleUpdateSearchHistory, handleFocusHistoryPill, handleRemoveHistoryQuery };
}

function useModalToastAndPill(opts: {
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

function handleContentPaneFocusCapture(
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

function useModalTriggerWiring(opts: {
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

function useModalCoreRefs(opts: {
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

function useModalFeatureModes(
  mode: ViewMode,
  setMode: React.Dispatch<React.SetStateAction<ViewMode>>,
  availableModesRef: React.MutableRefObject<{ list: ViewMode[] }>,
) {
  const { featureStatuses, setFeatureStatuses } = useFeatureStatuses();
  const availableModes = useMemo(
    () =>
      ALL_MODES.filter((m) => {
        if (m === "soundtracks" && !isFeatureActive(featureStatuses, "soundtrack")) return false;
        if (m === "stats" && !isFeatureActive(featureStatuses, "stats")) return false;
        return true;
      }),
    [featureStatuses],
  );
  availableModesRef.current.list = availableModes;
  useEffect(() => {
    if (
      (mode === "soundtracks" && !isFeatureActive(featureStatuses, "soundtrack")) ||
      (mode === "stats" && !isFeatureActive(featureStatuses, "stats"))
    ) {
      setMode("now_playing");
    }
  }, [featureStatuses, mode, setMode]);
  return { featureStatuses, setFeatureStatuses, availableModes };
}

function useModalInitialModeEffect(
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

function renderModalMediaTabs(
  mode: ViewMode,
  props: {
    nowPlaying: React.ComponentProps<typeof NowPlayingTab>;
    lyrics: React.ComponentProps<typeof LyricsTab>;
    discovery: React.ComponentProps<typeof DiscoveryTab>;
  },
): React.ReactNode {
  if (mode === "now_playing") return <NowPlayingTab {...props.nowPlaying} />;
  if (mode === "lyrics") return <LyricsTab {...props.lyrics} />;
  if (mode === "discovery") return <DiscoveryTab {...props.discovery} />;
  return null;
}

function renderModalPlaylistLikedTabs(
  mode: ViewMode,
  props: {
    playlists: React.ComponentProps<typeof PlaylistsTab>;
    liked: React.ComponentProps<typeof LikedSongsTab>;
  },
): React.ReactNode {
  if (mode === "playlists") return <PlaylistsTab {...props.playlists} />;
  if (mode === "liked") return <LikedSongsTab {...props.liked} />;
  return null;
}

function renderModalCatalogTabs(
  mode: ViewMode,
  statsActive: boolean,
  props: {
    albums: React.ComponentProps<typeof AlbumsTab>;
    artists: React.ComponentProps<typeof ArtistsTab>;
    recent: React.ComponentProps<typeof RecentTab>;
    episodes: React.ComponentProps<typeof PodcastsTab>;
    local: React.ComponentProps<typeof LocalMusicTab>;
    stats: React.ComponentProps<typeof StatsTab>;
  },
): React.ReactNode {
  if (mode === "albums") return <AlbumsTab {...props.albums} />;
  if (mode === "artists") return <ArtistsTab {...props.artists} />;
  if (mode === "recent") return <RecentTab {...props.recent} />;
  if (mode === "episodes") return <PodcastsTab {...props.episodes} />;
  if (mode === "local") return <LocalMusicTab {...props.local} />;
  if (mode === "stats" && statsActive) return <StatsTab {...props.stats} />;
  return null;
}

function renderModalToolTabs(
  mode: ViewMode,
  soundtracksActive: boolean,
  props: {
    search: React.ComponentProps<typeof SearchTab>;
    queue: React.ComponentProps<typeof QueueTab>;
    devices: React.ComponentProps<typeof DevicesTab>;
    soundtracks: React.ComponentProps<typeof SoundtracksTab>;
    engine: React.ComponentProps<typeof SettingsTab>;
  },
): React.ReactNode {
  if (mode === "search") return <SearchTab {...props.search} />;
  if (mode === "queue") return <QueueTab {...props.queue} />;
  if (mode === "devices") return <DevicesTab {...props.devices} />;
  if (mode === "soundtracks" && soundtracksActive) return <SoundtracksTab {...props.soundtracks} />;
  if (mode === "engine") return <SettingsTab {...props.engine} />;
  return null;
}

function useModalCoreState() {
  const [mode, setMode] = useState<ViewMode>("now_playing");
  const playback = usePlaybackStatus();
  const availableModesRef = useRef<{ list: ViewMode[] }>({ list: [...ALL_MODES] });
  useModalInitialModeEffect(playback.status, setMode);
  const drill = useModalDrilldownState();
  const lib = useModalLibraryState();
  const lyr = useModalLyricsState();
  const ui = useModalUiState(playback.status);
  useModalEngineSwitchFocusEffect(
    ui.pendingEngineSwitchDownload,
    ui.engineSwitchModalRef,
    ui.prevFocusedBeforeEngineSwitchRef,
  );
  const refs = useModalCoreRefs({
    currentPositionMs: playback.currentPositionMs,
    mode,
    searchQuery: ui.searchQuery,
    searchHistory: ui.searchHistory,
    focusedHistoryQuery: ui.focusedHistoryQuery,
  });
  refs.activePlaylistRef.current = drill.activePlaylist;
  refs.activeAlbumRef.current = drill.activeAlbum;
  refs.activeArtistRef.current = drill.activeArtist;
  refs.activeShowRef.current = ui.activeShow;
  refs.actionTrackRef.current = drill.actionTrack;
  refs.actionCollectionRef.current = drill.actionCollection;
  return { mode, setMode, playback, availableModesRef, drill, lib, lyr, ui, refs };
}

function useModalTabLoadEffects(opts: {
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

function useModalPushNavHistory(refs: ReturnType<typeof useModalCoreRefs>) {
  const { activeAlbumRef, activeArtistRef, activePlaylistRef, activeShowRef, contentPaneRef, modeRef, navigationHistoryRef } = refs;
  return useCallback(() => {
    const focusLabel =
      typeof document !== "undefined"
        ? document.activeElement?.getAttribute?.("data-deckify-label") || undefined
        : undefined;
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

function useModalCleanupAndLineScroll(opts: {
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

function renderModalMainLayout(opts: {
  blocked: boolean;
  mode: ViewMode;
  status: StatusResponse | null;
  onSelectMode: (id: ViewMode) => void;
  closeModal?: () => void;
  onFocusTrack: (t: TrackItem | null, idx?: number) => void;
  onOpenActions: (t: TrackItem | null) => void;
  featureStatuses: ReturnType<typeof useFeatureStatuses>["featureStatuses"];
  contentPaneRef: React.RefObject<HTMLDivElement | null>;
  focusedIndexRef: React.MutableRefObject<number>;
  statusBar: StatusBarProps;
  t: ReturnType<typeof useTranslation>["t"];
  tabs: React.ReactNode[];
}) {
  const { blocked, mode, status, onSelectMode, closeModal, onFocusTrack, onOpenActions, featureStatuses, contentPaneRef, focusedIndexRef, statusBar, t, tabs } = opts;
  return (
    <Focusable
      flow-children="horizontal"
      tabIndex={blocked ? -1 : undefined}
      style={{ display: "flex", flex: 1, minHeight: 0, overflow: "hidden", position: "relative", zIndex: 1, pointerEvents: blocked ? "none" : "auto" }}
    >
      <Sidebar mode={mode} status={status} onSelectMode={onSelectMode} closeModal={closeModal} onFocusTrack={onFocusTrack} onOpenActions={onOpenActions} featureStatuses={featureStatuses} />
      <div
        ref={contentPaneRef}
        data-testid="content-pane"
        onFocusCapture={(e) => handleContentPaneFocusCapture(e, contentPaneRef, focusedIndexRef)}
        style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", overflowX: "hidden", maxWidth: "100%", boxSizing: "border-box" }}
      >
        <Focusable
          data-testid="content-pane-focusable"
          flow-children="column"
          navEntryPreferPosition={NavEntryPositionPreferences.FIRST}
          style={{ flex: 1, minWidth: 0, maxWidth: "100%", boxSizing: "border-box", padding: "20px 28px", display: "flex", flexDirection: "column", overflowX: "hidden", overflowY: "auto" }}
        >
          {renderModalContentStatusBar(statusBar)}
          <DeckifyErrorBoundary mode="card" resetKey={mode} label={mode} tryAgainLabel={t("common.tryAgain")} errorMessage={t("common.errorLoadSection")}>
            {tabs}
          </DeckifyErrorBoundary>
        </Focusable>
      </div>
    </Focusable>
  );
}

function renderTrackActionOverlay(props: React.ComponentProps<typeof TrackActionModal>) {
  return <TrackActionModal {...props} />;
}

function renderModalShellRoot(opts: {
  closeModal?: () => void;
  attachNav: (el: HTMLDivElement | null) => void;
  mode: ViewMode;
  tvModeActive: boolean;
  accent: ReturnType<typeof useAccentTheme>["accent"];
  animationsSuspended: boolean;
  artwork?: string | null;
  children: React.ReactNode[];
}) {
  const { closeModal, attachNav, mode, tvModeActive, accent, animationsSuspended, artwork, children } = opts;
  return (
    <ModalRootAny closeModal={closeModal} onCancel={closeModal} bAllowFullSize>
      <div
        ref={(el: HTMLDivElement | null) => {
          clearSteamDialogChrome(el);
          attachNav(el);
        }}
        data-testid="deckify-modal-shell"
        data-active-tab={mode}
        data-tv-mode={tvModeActive ? "true" : "false"}
        style={{
          ...getSemanticThemeVars(),
          ...getThemeCssVars(accent, animationsSuspended),
          ...FULL_BLEED,
          height: "84vh",
          display: "flex",
          flexDirection: "column",
          borderRadius: 14,
          background: "var(--deckify-bg, #121212)",
          color: "var(--deckify-text, #fff)",
          overflow: "hidden",
          boxShadow: "0 24px 64px rgba(0,0,0,0.85)",
          border: "1px solid rgba(255,255,255,0.08)",
          position: "relative",
          zIndex: "var(--deckify-z-modal, 250)" as unknown as number,
        }}
      >
        {renderModalAmbientGlow(artwork)}
        {children}
      </div>
    </ModalRootAny>
  );
}

function resolveModalBackend(status: StatusResponse | null | undefined): NonNullable<StatusResponse["audio_backend"]> {
  return status?.audio_backend || status?.settings?.audio_backend || "librespot";
}

function resolveLyricsMeta(
  track: TrackMeta | null | undefined,
  settings: StatusResponse["settings"] | undefined,
) {
  return {
    trackName: track?.name,
    artistName: track?.artist,
    durationSec: Math.round((track?.duration_ms || 0) / 1000),
    romanizeEnabled: Boolean(settings?.romanize_lyrics_enabled),
    romanizeDisplayStyle: (settings?.romanize_display_style === "romanized_only" ? "romanized_only" : "dual") as "dual" | "romanized_only",
  };
}

function resolveTvMeta(settings: StatusResponse["settings"] | undefined) {
  return {
    tvVisualizerEnabled: settings?.tv_visualizer_enabled ?? true,
    tvVisualizerStyle: ((settings?.tv_visualizer_style as TvVisualizerStyle | undefined) ?? "left_bars"),
    tvBurnInGuardEnabled: Boolean(settings?.tv_burnin_guard_enabled ?? false),
  };
}

function resolveLyricsAndTvMeta(
  track: TrackMeta | null | undefined,
  status: StatusResponse | null | undefined,
) {
  return { ...resolveLyricsMeta(track, status?.settings), ...resolveTvMeta(status?.settings) };
}

function useModalDataRuntime(core: ReturnType<typeof useModalCoreState>) {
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

function useModalLyricsTvRuntime(
  core: ReturnType<typeof useModalCoreState>,
  data: ReturnType<typeof useModalDataRuntime>,
) {
  const { mode, playback, lyr, ui, refs } = core;
  const { status, refreshStatus } = playback;
  const meta = resolveLyricsAndTvMeta(data.track, status);
  const lyrics = useModalLyricsHandlers({
    mode, tvModeActive: ui.tvModeActive, trackName: meta.trackName, artistName: meta.artistName,
    durationSec: meta.durationSec, activeTrackId: data.activeTrackId, romanizeEnabled: meta.romanizeEnabled,
    lyricsOffset: lyr.lyricsOffset, hasLyricsRef: lyr.hasLyricsRef, trackOffsetMsRef: lyr.trackOffsetMsRef,
    setLoadingLyrics: lyr.setLoadingLyrics, setLyricsSource: lyr.setLyricsSource,
    setLyricsCached: lyr.setLyricsCached, setSyncedLyrics: lyr.setSyncedLyrics,
    setPlainLyrics: lyr.setPlainLyrics, setPlainRomanizedLines: lyr.setPlainRomanizedLines,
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

function useModalActionsRuntime(
  core: ReturnType<typeof useModalCoreState>,
  data: ReturnType<typeof useModalDataRuntime>,
) {
  const { playback, drill, lib, refs } = core;
  const { status, setStatus, refreshStatus, clock } = playback;
  const showToast = data.toast.showToast;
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
    setPlaylistTracks: drill.setPlaylistTracks, showToast, refreshStatus,
  });
  const playlist = useModalPlaylistHandlers({
    activePlaylist: drill.activePlaylist, playlistTracks: drill.playlistTracks,
    setAllUserPlaylists: lib.setAllUserPlaylists, setActivePlaylist: drill.setActivePlaylist,
    setPlaylistTracks: drill.setPlaylistTracks, setFolders: lib.setFolders, setStatus, showToast,
  });
  const pinnedPlaylists: PinnedPlaylistItem[] = useMemo(() => status?.settings?.pinned_playlists ?? [], [status?.settings?.pinned_playlists]);
  const pinnedUris = useMemo(() => new Set(pinnedPlaylists.map((p) => p.uri)), [pinnedPlaylists]);
  const folderPin = useModalFolderAndPinHandlers({ showToast, loadFolders: data.loaders.loadFolders, pinnedPlaylists, setStatus });
  return { handleToggleMix, pb, pbModes, queue, trackActions, playlist, pinnedPlaylists, pinnedUris, folderPin };
}

function useModalNavRuntime(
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

interface ModalBundle {
  closeModal?: () => void;
  core: ReturnType<typeof useModalCoreState>;
  data: ReturnType<typeof useModalDataRuntime>;
  lyrTv: ReturnType<typeof useModalLyricsTvRuntime>;
  act: ReturnType<typeof useModalActionsRuntime>;
  navRt: ReturnType<typeof useModalNavRuntime>;
}

function renderBundleTvSection(b: ModalBundle) {
  const { core, data, lyrTv, act, navRt } = b;
  const blocked = Boolean(
    core.drill.actionTrack ||
    core.drill.actionCollection ||
    core.drill.folderPickerCollection ||
    core.ui.jamModalOpen ||
    core.ui.pendingEngineSwitchDownload ||
    core.ui.showOnboarding,
  );
  return renderTvSplitSection({
    blocked, t: navRt.t, status: core.playback.status, currentPositionMs: core.playback.currentPositionMs,
    clockController: core.playback.clock, trackOffsetMs: core.lyr.trackOffsetMs, queueTracks: core.lib.queueTracks,
    syncedLyrics: core.lyr.syncedLyrics, plainLyrics: core.lyr.plainLyrics, plainRomanizedLines: core.lyr.plainRomanizedLines,
    loadingLyrics: core.lyr.loadingLyrics, currentLineIndex: core.lyr.currentLineIndex,
    romanizeEnabled: lyrTv.romanizeEnabled, romanizeDisplayStyle: lyrTv.romanizeDisplayStyle,
    visualizerEnabled: lyrTv.tvVisualizerEnabled, visualizerStyle: lyrTv.tvVisualizerStyle,
    burnInGuardEnabled: lyrTv.tvBurnInGuardEnabled, jamSession: core.ui.jamSession,
    onControl: act.pb.handleTvControl, onToggleLike: act.pbModes.handleToggleLike,
    onSeek: act.pb.handleSeekPlayback, onSeekDelta: act.pb.handleSeekDelta,
    onPlayQueueItem: act.queue.handlePlayQueueTrack, onToggleRomanize: lyrTv.lyrics.handleToggleRomanize,
    onToggleVisualizer: lyrTv.tv.handleToggleTvVisualizer, onCycleVisualizerStyle: lyrTv.tv.handleCycleTvVisualizerStyle,
    onOpenJamModal: data.jam.handleOpenJamModal, onExitTvMode: lyrTv.tv.handleExitTvMode,
    activeTab: core.mode, featureStatuses: navRt.featureStatuses,
  });
}

function renderBundleMediaTabs(b: ModalBundle) {
  const { core, data, lyrTv, act, navRt } = b;
  return renderModalMediaTabs(core.mode, {
    nowPlaying: {
      status: core.playback.status, currentPositionMs: core.playback.currentPositionMs, clockController: core.playback.clock,
      handlePlayPause: act.pb.handlePlayPause, handleNext: act.pb.handleNext, handlePrev: act.pb.handlePrev,
      handleToggleRepeat: act.pbModes.handleToggleRepeat, handleToggleLike: act.pbModes.handleToggleLike,
      handleSeekDelta: act.pb.handleSeekDelta, handleVolumeDelta: act.pb.handleVolumeDelta,
      onSetShuffle: act.pbModes.handleSetShuffle, onSeekPlayback: act.pb.handleSeekPlayback,
      onOpenActions: core.drill.setActionTrack, playbackSpeed: core.playback.status?.playback_speed ?? 1.0,
      onSetPlaybackSpeed: data.colOpen.handleSetPlaybackSpeed, onPlayAiDj: data.colOpen.handlePlayAiDj,
      jamSession: core.ui.jamSession, onOpenJamModal: data.jam.handleOpenJamModal,
      onEndJam: data.jam.handleEndJam, onEnterTvMode: lyrTv.tv.handleEnterTvMode,
      onSwitchToDeck: act.pb.handleSwitchToDeck, switchingToDeck: act.pb.switchingToDeck,
    },
    lyrics: {
      trackName: lyrTv.trackName, artistName: lyrTv.artistName, lyricsSource: core.lyr.lyricsSource || undefined,
      lyricsCached: core.lyr.lyricsCached, handleNextLyricsSource: lyrTv.lyrics.handleNextLyricsSource,
      onSelectLyricsSource: lyrTv.lyrics.handleSelectLyricsSource, loadingLyrics: core.lyr.loadingLyrics,
      syncedLyrics: core.lyr.syncedLyrics, plainLyrics: core.lyr.plainLyrics, plainRomanizedLines: core.lyr.plainRomanizedLines,
      currentLineIndex: core.lyr.currentLineIndex, activeLineRef: core.lyr.activeLineRef,
      onSeekPlayback: act.pb.handleSeekPlayback, trackOffsetMs: core.lyr.trackOffsetMs,
      onNudgeOffset: lyrTv.lyrics.handleNudgeOffset, onResetOffset: lyrTv.lyrics.handleResetOffset,
      romanizeEnabled: lyrTv.romanizeEnabled, romanizeDisplayStyle: lyrTv.romanizeDisplayStyle,
      onToggleRomanize: lyrTv.lyrics.handleToggleRomanize, travelModeEnabled: core.ui.travelModeEnabled,
      featureStatuses: navRt.featureStatuses, clockController: core.playback.clock,
    },
    discovery: {
      onPlayTrack: act.pb.handlePlayTrack, onOpenPlaylist: data.colOpen.handleOpenPlaylist,
      onOpenAlbum: data.colOpen.handleOpenAlbum, onOpenArtist: data.artOpen.handleOpenArtist,
      onOpenActions: (t) => core.drill.setActionTrack(t),
      onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; if (t) core.refs.focusedCollectionRef.current = null; },
      onFocusCollection: (c) => { core.refs.focusedCollectionRef.current = c; if (c) core.refs.focusedTrackRef.current = null; },
      onReauthenticate: () => data.toast.showToast("Open Quick Access Menu to re-authenticate Spotify"),
      travelModeEnabled: core.ui.travelModeEnabled, onExitTravelMode: data.offline.handleExitTravelMode,
      audioBackend: data.audioBackend,
    },
  });
}

function renderBundlePlaylistLikedTabs(b: ModalBundle) {
  const { core, data, act } = b;
  return renderModalPlaylistLikedTabs(core.mode, {
    playlists: {
      folders: core.lib.folders, allUserPlaylists: core.lib.allUserPlaylists, activePlaylist: core.drill.activePlaylist,
      playlistTracks: core.drill.playlistTracks, loadingContent: core.lib.loadingContent, audioBackend: data.audioBackend,
      mixingBusy: core.lib.mixingBusy, onOpenPlaylist: data.colOpen.handleOpenPlaylist,
      onClosePlaylist: () => core.drill.setActivePlaylist(null), onPlayTrack: act.pb.handlePlayTrack,
      onToggleMix: act.handleToggleMix, onToggleLike: act.pbModes.handleToggleLike,
      onOpenActions: (t) => core.drill.setActionTrack(t), onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      pinnedUris: act.pinnedUris, onTogglePin: act.folderPin.handleTogglePin,
      onFocusCollection: (c) => { core.refs.focusedCollectionRef.current = c; if (c) core.refs.focusedTrackRef.current = null; },
      onCreatePlaylist: act.playlist.handleCreatePlaylist, onCreateFolder: act.folderPin.handleCreateFolder,
      onRenameFolder: act.folderPin.handleRenameFolder, onDeleteFolder: act.folderPin.handleDeleteFolder,
      onUpdatePlaylistDetails: act.playlist.handleUpdatePlaylistDetails, onDeletePlaylist: act.playlist.handleDeletePlaylist,
      onReorderPlaylistTrack: act.playlist.handleReorderPlaylistTrack, onRemovePlaylistTrack: act.trackActions.handleRemovePlaylistTrack,
      setPlaylistTracks: core.drill.setPlaylistTracks, onGrabStateChange: core.ui.setIsGrabbing,
      grabTriggerRef: core.ui.playlistGrabTriggerRef, grabCancelRef: core.ui.grabCancelRef, grabCommitRef: core.ui.grabCommitRef,
      onModalStateChange: core.ui.setIsCrudModalOpen, pendingEditPlaylist: core.ui.pendingEditPlaylist,
      pendingDeletePlaylist: core.ui.pendingDeletePlaylist,
      onClearPendingPlaylistAction: () => { core.ui.setPendingEditPlaylist(null); core.ui.setPendingDeletePlaylist(null); },
      travelModeEnabled: core.ui.travelModeEnabled, onExitTravelMode: data.offline.handleExitTravelMode,
      offlineDownloads: core.ui.offlineDownloads, onToggleOfflineDownload: data.offline.handleToggleOfflineDownload,
    },
    liked: {
      likedTracks: core.lib.likedTracks, likedTotal: core.lib.likedTotal, loadingContent: core.lib.loadingContent,
      onPlayTrack: act.pb.handlePlayTrack, onLoadMore: () => data.loaders.loadLikedTracks(true),
      onToggleLike: act.pbModes.handleToggleLike, onOpenActions: (t) => core.drill.setActionTrack(t),
      onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      isPinned: act.pinnedUris.has("spotify:collection:tracks"), onTogglePin: act.folderPin.handleTogglePin,
      travelModeEnabled: core.ui.travelModeEnabled, onExitTravelMode: data.offline.handleExitTravelMode,
      offlineDownloads: core.ui.offlineDownloads,
    },
  });
}

function renderBundleCatalogTabs(b: ModalBundle) {
  const { core, data, act, navRt } = b;
  return renderModalCatalogTabs(core.mode, isFeatureActive(navRt.featureStatuses, "stats"), {
    local: {
      showToast: data.toast.showToast,
      onOpenSettingsFolders: () => {
        setLastSettingsCategory("general");
        core.setMode("engine");
      },
    },
    albums: {
      savedAlbums: core.lib.savedAlbums, activeAlbum: core.drill.activeAlbum, albumTracks: core.drill.albumTracks,
      loadingContent: core.lib.loadingContent, onOpenAlbum: data.colOpen.handleOpenAlbum,
      onCloseAlbum: () => core.drill.setActiveAlbum(null), onPlayTrack: act.pb.handlePlayTrack,
      onToggleLike: act.pbModes.handleToggleLike, onOpenActions: (t) => core.drill.setActionTrack(t),
      onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; }, pinnedUris: act.pinnedUris, onTogglePin: act.folderPin.handleTogglePin,
      onFocusCollection: (c) => { core.refs.focusedCollectionRef.current = c; if (c) core.refs.focusedTrackRef.current = null; },
      onStartAlbumRadio: act.trackActions.handleStartAlbumRadio, travelModeEnabled: core.ui.travelModeEnabled,
      onExitTravelMode: data.offline.handleExitTravelMode, offlineDownloads: core.ui.offlineDownloads,
      onToggleOfflineDownload: data.offline.handleToggleOfflineDownload,
    },
    artists: {
      followedArtists: core.lib.followedArtists, activeArtist: core.drill.activeArtist,
      artistTopTracks: core.drill.artistTopTracks, artistAlbums: core.drill.artistAlbums,
      artistAllTracks: core.ui.artistAllTracks, hasMoreAllTracks: core.ui.artistAllTracksHasMore,
      loadingAllTracks: core.ui.loadingAllTracks, loadingContent: core.lib.loadingContent,
      onOpenArtist: data.artOpen.handleOpenArtist, onCloseArtist: () => core.drill.setActiveArtist(null),
      onOpenAlbum: data.colOpen.handleOpenAlbum, onPlayTrack: act.pb.handlePlayTrack,
      onToggleLike: act.pbModes.handleToggleLike, onOpenActions: (t) => core.drill.setActionTrack(t),
      onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      onLoadMoreArtistTracks: data.artOpen.handleLoadMoreArtistTracks, onStartArtistRadio: act.trackActions.handleStartArtistRadio,
    },
    recent: {
      recentlyPlayed: core.lib.recentlyPlayed, loadingContent: core.lib.loadingContent,
      onPlayTrack: act.pb.handlePlayTrack, onToggleLike: act.pbModes.handleToggleLike,
      onOpenActions: (t) => core.drill.setActionTrack(t), onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
    },
    episodes: {
      savedShows: core.lib.savedShows, savedEpisodes: core.lib.savedEpisodes, activeShow: core.ui.activeShow,
      showEpisodes: core.ui.showEpisodes, loadingShowEpisodes: core.ui.loadingShowEpisodes,
      onOpenShow: data.artOpen.handleOpenShow, onCloseShow: () => core.ui.setActiveShow(null),
      onPlayTrack: act.pb.handlePlayTrack, travelModeEnabled: core.ui.travelModeEnabled,
      onExitTravelMode: data.offline.handleExitTravelMode, offlineDownloads: core.ui.offlineDownloads,
      onToggleOfflineDownload: data.offline.handleToggleOfflineDownload,
    },
    stats: {
      statsTrackingEnabled: core.playback.status?.stats_tracking_enabled !== false,
      onPlayTrack: act.pb.handlePlayTrack, onToggleLike: act.pbModes.handleToggleLike,
      onOpenActions: (t) => core.drill.setActionTrack(t), onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      onOpenArtist: data.artOpen.handleOpenArtist, onOpenShow: data.artOpen.handleOpenShow, showToast: data.toast.showToast,
    },
  });
}

function buildEngineTabProps(b: ModalBundle): React.ComponentProps<typeof SettingsTab> {
  const { core, data, navRt } = b;
  const st = core.playback.status;
  return {
    status: st, refreshStatus: core.playback.refreshStatus, showToast: data.toast.showToast,
    travelModeEnabled: core.ui.travelModeEnabled, travelModeAutoEnabled: core.ui.travelModeAutoEnabled,
    onToggleTravelMode: data.offline.handleToggleTravelMode,
    offlineMinFreeGb: st?.offline_min_free_gb ?? st?.settings?.offline_min_free_gb,
    offlineStoragePath: st?.offline_storage_path ?? st?.settings?.offline_storage_path,
    onReloadOfflineDownloads: data.offlineSync.loadOfflineDownloads,
    featureStatuses: navRt.featureStatuses, onFeatureToggled: navRt.setFeatureStatuses,
    onLaunchOnboarding: () => core.ui.setShowOnboarding(true),
  };
}

function renderBundleToolTabs(b: ModalBundle) {
  const { core, data, act, navRt } = b;
  const st = core.playback.status;
  return renderModalToolTabs(core.mode, isFeatureActive(navRt.featureStatuses, "soundtrack"), {
    search: {
      onPlayTrack: act.pb.handlePlayTrack, onToggleLike: act.pbModes.handleToggleLike,
      onOpenActions: (t) => core.drill.setActionTrack(t), onOpenPlaylist: data.colOpen.handleOpenPlaylist,
      onOpenArtist: data.artOpen.handleOpenArtist, onOpenAlbum: data.colOpen.handleOpenAlbum,
      onOpenShow: data.artOpen.handleOpenShow, showToast: data.toast.showToast,
      searchQuery: core.ui.searchQuery, onSearchQueryChange: core.ui.setSearchQuery,
      searchTab: core.ui.searchFilter, onSearchTabChange: core.ui.setSearchFilter,
      searchResults: core.ui.searchResults, onSearchResultsChange: core.ui.setSearchResults,
      tileSearchMode: core.ui.tileSearchMode, onTileSearchModeChange: core.ui.setTileSearchMode,
      searchHistory: core.ui.searchHistory, onUpdateSearchHistory: data.search.handleUpdateSearchHistory,
      onFocusHistoryPill: data.search.handleFocusHistoryPill, travelModeEnabled: core.ui.travelModeEnabled,
      onExitTravelMode: data.offline.handleExitTravelMode, offlineDownloads: core.ui.offlineDownloads,
      audioBackend: data.audioBackend,
    },
    queue: {
      queueTracks: core.lib.queueTracks, currentlyPlaying: data.track, isPlaying: Boolean(st?.is_playing),
      handlePlayQueueTrack: act.queue.handlePlayQueueTrack, handlePlayTrack: act.pb.handlePlayTrack,
      handleToggleLike: act.pbModes.handleToggleLike, onFocusTrack: (t) => { core.refs.focusedTrackRef.current = t; },
      onOpenActions: (t) => core.drill.setActionTrack(t), onReorderQueueTrack: act.queue.handleReorderQueueTrack,
      onRemoveQueueTrack: act.queue.handleRemoveQueueTrack, onClearQueue: act.queue.handleClearQueue,
      onGrabStateChange: core.ui.setIsGrabbing, grabTriggerRef: core.ui.queueGrabTriggerRef,
      grabCancelRef: core.ui.grabCancelRef, grabCommitRef: core.ui.grabCommitRef, setQueueTracks: core.lib.setQueueTracks,
    },
    devices: { showToast: data.toast.showToast, jamSession: core.ui.jamSession, onOpenJamModal: data.jam.handleOpenJamModal, onEndJam: data.jam.handleEndJam },
    soundtracks: {
      runningAppId: st?.active_game_app_id ?? null, globalEqPreset: st?.settings?.eq_preset ?? "flat",
      globalEqCustomBands: st?.settings?.eq_custom_bands, globalDuckingPct: st?.settings?.ducking_proportional_pct ?? 50,
      showToast: data.toast.showToast, onPickerOpenChange: core.drill.setPlaylistPickerOpen,
    },
    engine: buildEngineTabProps(b),
  });
}

function renderBundleOverlays(b: ModalBundle) {
  const { core, data, act, navRt } = b;
  const showHints = (core.playback.status?.settings as Record<string, unknown> | undefined)?.show_controller_hints !== false;
  const t = data.track;
  return [
    renderModalActionLegend({
      showHints, legendItems: computeLegendItems(core.ui.isGrabbing, core.mode, navRt.t),
      tvModeActive: core.ui.tvModeActive, focusedModalBtn: navRt.focusedModalBtn,
      setFocusedModalBtn: navRt.setFocusedModalBtn, onToggleTvMode: b.lyrTv.tv.handleToggleTvMode, t: navRt.t,
    }),
    renderTrackActionOverlay({
      actionTrack: core.drill.actionTrack, activePlaylist: core.drill.activePlaylist,
      showAddToPlaylistModal: core.drill.showAddToPlaylistModal, allUserPlaylists: core.lib.allUserPlaylists,
      onClose: () => core.drill.setActionTrack(null), onPlayTrack: act.pb.handlePlayTrack,
      onAddToQueue: act.trackActions.handleAddToQueue, onOpenAddToPlaylist: () => core.drill.setShowAddToPlaylistModal(true),
      onCloseAddToPlaylist: () => core.drill.setShowAddToPlaylistModal(false),
      onAddTrackToPlaylist: act.trackActions.handleAddTrackToPlaylist, onStartRadio: act.trackActions.handleStartRadio,
      onOpenArtist: data.artOpen.handleOpenArtist, onOpenAlbum: data.colOpen.handleOpenAlbum,
      onRemoveFromPlaylist: act.trackActions.handleRemoveTrackFromActivePlaylist, onToggleLike: act.pbModes.handleToggleLike,
      mode: core.mode, setMode: navRt.nav.handleSelectMode,
      onMoveInQueue: (tr) => core.ui.queueGrabTriggerRef.current?.(tr),
      onRemoveFromQueue: (tr) => {
        const idx = core.lib.queueTracks.findIndex((q) => (tr._rowKey && q._rowKey === tr._rowKey) || q.uri === tr.uri);
        if (idx >= 0) void act.queue.handleRemoveQueueTrack(tr, idx);
      },
      onMoveInPlaylist: (tr) => core.ui.playlistGrabTriggerRef.current?.(tr),
      onCreatePlaylistWithTrack: act.playlist.handleCreatePlaylistWithTrack,
      isEditablePlaylist: core.drill.activePlaylist ? core.drill.activePlaylist.is_editable !== false : undefined,
      canReorderPlaylist: core.drill.activePlaylist ? core.drill.activePlaylist.is_editable !== false : undefined,
    }),
    renderCollectionActionOverlay({
      actionCollection: core.drill.actionCollection, pinnedUris: act.pinnedUris, pinnedCount: act.pinnedPlaylists.length,
      offlineDownloads: core.ui.offlineDownloads, allUserPlaylists: core.lib.allUserPlaylists,
      setActionCollection: core.drill.setActionCollection, setFolderPickerCollection: core.drill.setFolderPickerCollection,
      setMode: core.setMode,
      setPendingEditPlaylist: core.ui.setPendingEditPlaylist, setPendingDeletePlaylist: core.ui.setPendingDeletePlaylist,
      onPlayTrack: act.pb.handlePlayTrack, onTogglePin: act.folderPin.handleTogglePin,
      onToggleOfflineDownload: data.offline.handleToggleOfflineDownload,
    }),
    core.drill.folderPickerCollection && (() => {
      const col = core.drill.folderPickerCollection;
      const playlistId = col.id || col.uri.split(":").pop() || "";
      const currentFolder = core.lib.folders.find((f) => (f.playlist_ids ?? []).includes(playlistId));
      return (
        <FolderPickerModal
          key="folder-picker-overlay"
          playlistId={playlistId}
          playlistName={col.name}
          folders={core.lib.folders}
          currentFolderId={currentFolder?.id ?? null}
          onClose={() => core.drill.setFolderPickerCollection(null)}
          onSelectMove={async (targetFolderId) => {
            const res = await movePlaylistToFolder({
              playlistId,
              currentFolderId: currentFolder?.id ?? null,
              targetFolderId,
              folders: core.lib.folders,
            });
            if (res?.ok) {
              const targetName = targetFolderId
                ? (core.lib.folders.find((f) => f.id === targetFolderId)?.name ?? targetFolderId)
                : navRt.t("folderPicker.rootNoFolder");
              data.toast.showToast(navRt.t("folderPicker.movedToast", { folder: targetName }));
              await data.loaders.loadFolders();
              core.drill.setFolderPickerCollection(null);
            } else {
              data.toast.showToast(res?.error || navRt.t("folderPicker.moveFailedToast"));
            }
          }}
          onCreateAndMove={async (folderName) => {
            const res = await movePlaylistToFolder({
              playlistId,
              currentFolderId: currentFolder?.id ?? null,
              newFolderName: folderName,
              folders: core.lib.folders,
            });
            if (res?.ok) {
              data.toast.showToast(navRt.t("folderPicker.movedToast", { folder: folderName }));
              await data.loaders.loadFolders();
              core.drill.setFolderPickerCollection(null);
            } else {
              data.toast.showToast(res?.error || navRt.t("folderPicker.moveFailedToast"));
            }
          }}
        />
      );
    })(),
    core.ui.showOnboarding && (
      <OnboardingWizardModal
        key="onboarding-wizard-overlay"
        isAuthenticated={Boolean(core.playback.status?.authenticated)}
        initialEngine={(data.audioBackend === "spotify_client" ? "spotify_client" : "librespot") as OnboardingEngine}
        initialDynamicGlow={(core.playback.status?.settings as Record<string, unknown> | undefined)?.accent_theme !== "spotify"}
        initialVolume={typeof core.playback.status?.volume === "number" ? core.playback.status.volume : 70}
        initialAudioQuality={((core.playback.status?.settings as Record<string, unknown> | undefined)?.audio_quality as OnboardingAudioQuality | undefined) ?? "320"}
        initialAutoDucking={(core.playback.status?.settings as Record<string, unknown> | undefined)?.auto_ducking !== false}
        onClose={() => core.ui.setShowOnboarding(false)}
        onCompleted={() => core.playback.refreshStatus()}
        showToast={data.toast.showToast}
      />
    ),
    renderJamQrOverlay({
      open: core.ui.jamModalOpen, audioBackend: data.audioBackend, jamSession: core.ui.jamSession,
      shareUri: t?.uri || (t?.id ? `spotify:track:${t.id}` : null),
      shareLabel: t?.name ? `${t.name}${t.artist ? ` — ${t.artist}` : ""}` : null,
      loading: core.ui.jamLoading, onClose: () => core.ui.setJamModalOpen(false),
      onEndJam: data.jam.handleEndJam, onLeaveJam: data.jam.handleEndJam,
      onSwitchAndStartJam: data.jam.handleSwitchToSpotifyClientAndStartJam, onRetryJam: data.jam.handleOpenJamModal,
    }),
    core.ui.pendingEngineSwitchDownload && renderModalEngineSwitchDialog({
      modalRef: core.ui.engineSwitchModalRef, focusedModalBtn: navRt.focusedModalBtn,
      setFocusedModalBtn: navRt.setFocusedModalBtn, onStay: () => core.ui.setPendingEngineSwitchDownload(null),
      onConfirm: () => void data.offline.handleConfirmEngineSwitchDownload(),
    }),
    renderModalPillsOverlay({ pillMsg: core.ui.pillMsg, toastMsg: core.ui.toastMsg, showHints }),
  ];
}

function renderDeckifyModalBundle(b: ModalBundle) {
  const { core, data, navRt } = b;
  const blocked = Boolean(
    core.drill.actionTrack ||
    core.drill.actionCollection ||
    core.drill.folderPickerCollection ||
    core.ui.jamModalOpen ||
    core.ui.pendingEngineSwitchDownload ||
    core.ui.showOnboarding,
  );
  return renderModalShellRoot({
    closeModal: b.closeModal, attachNav: navRt.attachNav, mode: core.mode, tvModeActive: core.ui.tvModeActive,
    accent: navRt.accent, animationsSuspended: navRt.animationsSuspended,
    artwork: data.track?.artwork_url || data.track?.image_url,
    children: [
      core.ui.tvModeActive ? renderBundleTvSection(b) : renderModalMainLayout({
        blocked, mode: core.mode, status: core.playback.status, onSelectMode: navRt.nav.handleSelectMode,
        closeModal: b.closeModal, onFocusTrack: navRt.nav.handleFocusTrack, onOpenActions: core.drill.setActionTrack,
        featureStatuses: navRt.featureStatuses, contentPaneRef: core.refs.contentPaneRef,
        focusedIndexRef: core.ui.focusedIndexRef, t: navRt.t,
        statusBar: {
          fsmState: core.playback.fsmState, fsmReason: core.playback.reason, refreshStatus: core.playback.refreshStatus,
          travelModeEnabled: core.ui.travelModeEnabled, travelPillFocused: core.ui.travelPillFocused,
          setTravelPillFocused: core.ui.setTravelPillFocused,
          showTravelPill: shouldShowTravelPill(core.ui.travelModeEnabled, core.playback.status),
          onToggleTravel: () => data.offline.handleToggleTravelMode(!core.ui.travelModeEnabled, true),
        },
        tabs: [renderBundleMediaTabs(b), renderBundlePlaylistLikedTabs(b), renderBundleCatalogTabs(b), renderBundleToolTabs(b)],
      }),
      ...renderBundleOverlays(b),
    ],
  });
}

function renderModalAmbientGlow(artwork?: string | null) {
  // APP-03: validate + quote before CSS url(...); remote artwork only via
  // its cached Base64 proxy data URI, never a raw external URL (CEF CSP).
  const backgroundImage = safeCssBackgroundImage(
    artwork,
    artwork ? imgMemoryCache.get(artwork) : null,
  );
  return [
    <div
      key="ambient-base"
      style={{
        position: "absolute",
        inset: 0,
        background:
          "radial-gradient(circle at top right, rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.18), transparent 65%)",
        transition: "var(--deckify-accent-transition, background 350ms ease)",
        pointerEvents: "none",
        zIndex: 0,
      }}
    />,
    backgroundImage ? (
      <div
        key="ambient-art"
        style={{
          position: "absolute",
          top: -80,
          right: -80,
          width: 480,
          height: 480,
          borderRadius: "50%",
          backgroundImage,
          backgroundSize: "cover",
          filter: "blur(90px) saturate(200%)",
          opacity: 0.22,
          pointerEvents: "none",
          zIndex: 0,
        }}
      />
    ) : null,
  ];
}

function renderModalPillsOverlay({
  pillMsg,
  toastMsg,
  showHints,
}: {
  pillMsg: string | null;
  toastMsg: string | null;
  showHints: boolean;
}) {
  return [
    pillMsg ? (
      <div
        key="trigger-pill"
        data-testid="trigger-indicator-pill"
        style={{
          position: "absolute",
          bottom: showHints ? 48 : 24,
          left: "50%",
          transform: "translateX(-50%)",
          background: "rgba(0,0,0,0.88)",
          border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.6)",
          borderRadius: 20,
          padding: "8px 16px",
          fontSize: 12,
          fontWeight: 700,
          color: "var(--deckify-accent, #1DB954)",
          pointerEvents: "none",
          boxShadow: "0 8px 24px rgba(0,0,0,0.7)",
          zIndex: 201,
        }}
      >
        {pillMsg}
      </div>
    ) : null,
    toastMsg ? (
      <div
        key="toast-msg"
        style={{
          position: "absolute",
          bottom: 24,
          left: "50%",
          transform: "translateX(-50%)",
          background: "rgba(0, 0, 0, 0.88)",
          border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.6)",
          borderRadius: 20,
          padding: "8px 20px",
          fontSize: 13,
          fontWeight: 700,
          color: "var(--deckify-accent, #1DB954)",
          boxShadow: "0 8px 24px rgba(0,0,0,0.7)",
          zIndex: 200,
        }}
      >
        {toastMsg}
      </div>
    ) : null,
  ];
}

const ENGINE_SWITCH_OVERLAY_STYLE: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  background: "rgba(0,0,0,0.82)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 250,
  padding: 24,
};

const ENGINE_SWITCH_CARD_STYLE: React.CSSProperties = {
  background: "#1C1C1C",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 12,
  padding: 24,
  maxWidth: 460,
  width: "100%",
  display: "flex",
  flexDirection: "column",
  gap: 16,
};

const ENGINE_SWITCH_BTN_BASE: React.CSSProperties = {
  width: "auto",
  minWidth: "auto",
  maxWidth: "100%",
  whiteSpace: "normal",
  textAlign: "center",
  padding: "8px 14px",
};

function renderModalEngineSwitchDialog({
  modalRef,
  focusedModalBtn,
  setFocusedModalBtn,
  onStay,
  onConfirm,
}: {
  modalRef: React.RefObject<HTMLDivElement | null>;
  focusedModalBtn: string | null;
  setFocusedModalBtn: React.Dispatch<React.SetStateAction<string | null>>;
  onStay: () => void;
  onConfirm: () => void;
}) {
  return (
    <div ref={modalRef} data-testid="engine-switch-download-modal" style={ENGINE_SWITCH_OVERLAY_STYLE}>
      <Focusable
        flow-children="column"
        {...({ retainFocus: true } as Record<string, unknown>)}
        onCancelButton={onStay}
        style={ENGINE_SWITCH_CARD_STYLE}
      >
        <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>
          Switch to Official Spotify Client?
        </div>
        <div style={{ fontSize: 14, color: "rgba(255,255,255,0.8)", lineHeight: 1.5 }}>
          Offline downloads require the Official Spotify Client.
        </div>
        <Focusable
          flow-children="horizontal"
          style={{ display: "flex", flexWrap: "wrap", width: "100%", gap: 8, justifyContent: "flex-end" }}
        >
          <DialogButton
            data-testid="engine-switch-stay-btn"
            onClick={onStay}
            onGamepadFocus={() => setFocusedModalBtn("stay")}
            onGamepadBlur={() => setFocusedModalBtn((k) => (k === "stay" ? null : k))}
            style={{ ...ENGINE_SWITCH_BTN_BASE, ...focusHalo(focusedModalBtn === "stay") }}
          >
            Stay on librespot
          </DialogButton>
          <DialogButton
            data-testid="engine-switch-download-btn"
            onClick={onConfirm}
            onGamepadFocus={() => setFocusedModalBtn("download")}
            onGamepadBlur={() => setFocusedModalBtn((k) => (k === "download" ? null : k))}
            style={{
              ...ENGINE_SWITCH_BTN_BASE,
              background: "var(--deckify-accent, #1DB954)",
              color: "#000",
              fontWeight: 700,
              ...focusHalo(focusedModalBtn === "download"),
            }}
          >
            Switch to Spotify Client & Download
          </DialogButton>
        </Focusable>
      </Focusable>
    </div>
  );
}

function renderModalActionLegend({
  showHints,
  legendItems,
  tvModeActive,
  focusedModalBtn,
  setFocusedModalBtn,
  onToggleTvMode,
  t,
}: {
  showHints: boolean;
  legendItems: ReturnType<typeof computeLegendItems>;
  tvModeActive: boolean;
  focusedModalBtn: string | null;
  setFocusedModalBtn: React.Dispatch<React.SetStateAction<string | null>>;
  onToggleTvMode: () => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  if (!showHints) return null;
  return (
    <div style={{ flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <ActionLegendBar items={legendItems} data-testid="deckify-action-legend-bar" />
      </div>
      <DialogButton
        data-testid="modal-tv-toggle-btn"
        onClick={onToggleTvMode}
        onGamepadFocus={() => setFocusedModalBtn("tv")}
        onGamepadBlur={() => setFocusedModalBtn((k) => (k === "tv" ? null : k))}
        style={{
          width: "auto",
          minWidth: "auto",
          minHeight: 32,
          padding: "4px 10px",
          marginRight: 12,
          fontSize: 11,
          fontWeight: 700,
          flexShrink: 0,
          ...focusHalo(focusedModalBtn === "tv"),
        }}
      >
        {tvModeActive ? t("qam.tvLayoutHandheld") : t("legends.tvMode")}
      </DialogButton>
    </div>
  );
}

function useModalDrilldownState() {
  const [activePlaylist, setActivePlaylist] = useState<PlaylistItem | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<TrackItem[]>([]);
  const [activeAlbum, setActiveAlbum] = useState<AlbumItem | null>(null);
  const [albumTracks, setAlbumTracks] = useState<TrackItem[]>([]);
  const [activeArtist, setActiveArtist] = useState<ArtistItem | null>(null);
  const [artistTopTracks, setArtistTopTracks] = useState<TrackItem[]>([]);
  const [artistAlbums, setArtistAlbums] = useState<AlbumItem[]>([]);
  const [actionTrack, setActionTrack] = useState<TrackItem | null>(null);
  const [actionCollection, setActionCollection] = useState<PinnedPlaylistItem | null>(null);
  const [folderPickerCollection, setFolderPickerCollection] = useState<CollectionActionItem | null>(null);
  const [showAddToPlaylistModal, setShowAddToPlaylistModal] = useState(false);
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  return {
    activePlaylist, setActivePlaylist,
    playlistTracks, setPlaylistTracks,
    activeAlbum, setActiveAlbum,
    albumTracks, setAlbumTracks,
    activeArtist, setActiveArtist,
    artistTopTracks, setArtistTopTracks,
    artistAlbums, setArtistAlbums,
    actionTrack, setActionTrack,
    actionCollection, setActionCollection,
    folderPickerCollection, setFolderPickerCollection,
    showAddToPlaylistModal, setShowAddToPlaylistModal,
    playlistPickerOpen, setPlaylistPickerOpen,
  };
}

function useModalLibraryState() {
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [allUserPlaylists, setAllUserPlaylists] = useState<PlaylistItem[]>([]);
  const [likedTracks, setLikedTracks] = useState<TrackItem[]>([]);
  const [likedTotal, setLikedTotal] = useState(0);
  const [savedAlbums, setSavedAlbums] = useState<AlbumItem[]>([]);
  const [followedArtists, setFollowedArtists] = useState<ArtistItem[]>([]);
  const [recentlyPlayed, setRecentlyPlayed] = useState<TrackItem[]>([]);
  const [savedEpisodes, setSavedEpisodes] = useState<EpisodeItem[]>([]);
  const [savedShows, setSavedShows] = useState<ShowItem[]>([]);
  const [queueTracks, setQueueTracks] = useState<TrackItem[]>([]);
  const [loadingContent, setLoadingContent] = useState(false);
  const [mixingBusy, setMixingBusy] = useState(false);
  return {
    folders, setFolders,
    allUserPlaylists, setAllUserPlaylists,
    likedTracks, setLikedTracks,
    likedTotal, setLikedTotal,
    savedAlbums, setSavedAlbums,
    followedArtists, setFollowedArtists,
    recentlyPlayed, setRecentlyPlayed,
    savedEpisodes, setSavedEpisodes,
    savedShows, setSavedShows,
    queueTracks, setQueueTracks,
    loadingContent, setLoadingContent,
    mixingBusy, setMixingBusy,
  };
}

function useModalLyricsState() {
  const [syncedLyrics, setSyncedLyrics] = useState<SyncedLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string | null>(null);
  const [plainRomanizedLines, setPlainRomanizedLines] = useState<(string | null)[] | null>(null);
  const [lyricsSource, setLyricsSource] = useState<string | null>(null);
  const [lyricsCached, setLyricsCached] = useState(false);
  const [lyricsOffset, setLyricsOffset] = useState(0);
  const [trackOffsetMs, setTrackOffsetMs] = useState(0);
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [currentLineIndex, _setCurrentLineIndex] = useState(-1);
  const activeLineRef = useRef<HTMLDivElement | null>(null);
  const hasLyricsRef = useRef(false);
  hasLyricsRef.current = syncedLyrics.length > 0 || Boolean(plainLyrics);
  const trackOffsetMsRef = useRef(trackOffsetMs);
  trackOffsetMsRef.current = trackOffsetMs;
  return {
    syncedLyrics, setSyncedLyrics,
    plainLyrics, setPlainLyrics,
    plainRomanizedLines, setPlainRomanizedLines,
    lyricsSource, setLyricsSource,
    lyricsCached, setLyricsCached,
    lyricsOffset, setLyricsOffset,
    trackOffsetMs, setTrackOffsetMs,
    loadingLyrics, setLoadingLyrics,
    currentLineIndex,
    activeLineRef, hasLyricsRef, trackOffsetMsRef,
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
