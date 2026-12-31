import type React from "react";
import { rpcClient } from "../../core/rpcClient";
import type {
  JamSessionStatus,
  PlaylistItem,
  StatusResponse,
  SyncedLine,
  TvLayoutOverride,
} from "../../contracts/types";
import type { CollectionActionItem } from "../../shared/components/CollectionActionModal";
import { parseLrc } from "../../utils";

export function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface JamResponseShape {
  join_url?: string | null;
  active?: boolean | null;
  guest_count?: number | null;
  is_host?: boolean | null;
  guests?: JamSessionStatus["guests"];
  error?: string | null;
}

export function toJamSessionState(res: JamResponseShape): JamSessionStatus {
  return {
    active: Boolean(res.join_url && (res.active ?? true)),
    join_url: res.join_url,
    guest_count: res.guest_count ?? undefined,
    is_host: res.is_host ?? undefined,
    guests: res.guests,
    error: res.error,
  };
}

export interface LocalDeviceCandidate {
  id: string;
  name?: string | null;
  is_active?: boolean;
}

export function findLocalDeckDevice<T extends LocalDeviceCandidate>(
  devices: T[],
  targetName: string,
): T | undefined {
  const normalized = targetName.trim().toLowerCase();
  return (
    (normalized
      ? devices.find((d) => d.name?.trim().toLowerCase() === normalized)
      : undefined) ||
    devices.find((d) => d.name?.trim().toLowerCase().includes("deck"))
  );
}

export function applyOptimisticTrackLike(
  prev: StatusResponse | null,
  liked: boolean,
): StatusResponse | null {
  if (!prev) return prev;
  return {
    ...prev,
    is_liked: liked,
    track: prev.track ? { ...prev.track, is_liked: liked } : prev.track,
    track_meta: prev.track_meta ? { ...prev.track_meta, is_liked: liked } : prev.track_meta,
  };
}

export interface LyricsResponseShape {
  ok?: boolean;
  source?: string | null;
  cached?: boolean | null;
  synced_lyrics?: string | null;
  plain_lyrics?: string | null;
  romanized_lines?: SyncedLine[] | null;
  romanized_plain?: (string | null)[] | null;
  klyric?: string | null;
  tlyric?: string | null;
}

export interface LyricsSetters {
  setLyricsSource: (s: string | null) => void;
  setLyricsCached: (c: boolean) => void;
  setSyncedLyrics: (l: SyncedLine[]) => void;
  setPlainLyrics: (p: string | null) => void;
  setPlainRomanizedLines: (r: (string | null)[] | null) => void;
  setKlyricRaw?: (k: string | null) => void;
  setTlyricRaw?: (t: string | null) => void;
  showToast: (msg: string) => void;
}

function clearLyricsSetters(s: LyricsSetters): void {
  s.setSyncedLyrics([]);
  s.setPlainLyrics(null);
  s.setPlainRomanizedLines(null);
  s.setKlyricRaw?.(null);
  s.setTlyricRaw?.(null);
}

function applyRawExtraLyrics(res: LyricsResponseShape, s: LyricsSetters): void {
  s.setKlyricRaw?.(res.klyric || null);
  s.setTlyricRaw?.(res.tlyric || null);
}

export function applyLyricsResponse(
  res: LyricsResponseShape,
  keepExistingOnFailure: boolean,
  s: LyricsSetters,
): void {
  if (!res.ok) {
    if (keepExistingOnFailure) s.showToast("Offline or source unavailable — keeping cached lyrics.");
    else {
      clearLyricsSetters(s);
      s.setLyricsCached(false);
    }
    return;
  }
  s.setLyricsSource(res.source || "Auto");
  s.setLyricsCached(Boolean(res.cached));
  if (res.synced_lyrics) {
    const lines = res.romanized_lines?.length ? res.romanized_lines : parseLrc(res.synced_lyrics);
    s.setSyncedLyrics(lines);
    s.setPlainLyrics(null);
    s.setPlainRomanizedLines(null);
    applyRawExtraLyrics(res, s);
  } else if (res.plain_lyrics) {
    s.setPlainLyrics(res.plain_lyrics);
    s.setPlainRomanizedLines(res.romanized_plain ?? null);
    s.setSyncedLyrics([]);
    applyRawExtraLyrics(res, s);
  } else if (keepExistingOnFailure) {
    s.showToast("Offline or source unavailable — keeping cached lyrics.");
  } else {
    clearLyricsSetters(s);
  }
}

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

export function findCollectionPlaylistTarget(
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

export function formatLowDiskMsg(minFreeGb: unknown): string {
  const minGb = typeof minFreeGb === "number" ? minFreeGb : 3.0;
  return `Low disk space: Free up storage above the ${minGb} GB threshold or change your offline storage path in Settings to resume downloads.`;
}

export async function runPlayTrackRequest(
  uri: string,
  contextUri: string | undefined,
  allUris: string[] | undefined,
  startIdx: number | undefined,
) {
  if (contextUri) return rpcClient.playTracks(contextUri, uri || null, null, startIdx ?? 0);
  if (allUris && allUris.length > 0) return rpcClient.playTracks(null, uri || null, allUris, startIdx ?? 0);
  return rpcClient.playTracks(null, uri || null, null, 0);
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

export function haltCancelEvent(e: Event & { stopImmediatePropagation?: () => void }): void {
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation?.();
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
