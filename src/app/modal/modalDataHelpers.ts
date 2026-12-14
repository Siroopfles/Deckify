import type {
  JamSessionStatus,
  StatusResponse,
  SyncedLine,
} from "../../contracts/types";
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
    devices.find((d) => d.name?.trim().toLowerCase() === normalized) ||
    devices.find((d) => d.name?.trim().toLowerCase().includes("deck")) ||
    devices.find((d) => !d.is_active)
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
}

export interface LyricsSetters {
  setLyricsSource: (s: string | null) => void;
  setLyricsCached: (c: boolean) => void;
  setSyncedLyrics: (l: SyncedLine[]) => void;
  setPlainLyrics: (p: string | null) => void;
  setPlainRomanizedLines: (r: (string | null)[] | null) => void;
  showToast: (msg: string) => void;
}

export function applyLyricsResponse(
  res: LyricsResponseShape,
  keepExistingOnFailure: boolean,
  s: LyricsSetters,
): void {
  if (!res.ok) {
    if (keepExistingOnFailure) {
      s.showToast("Offline or source unavailable — keeping cached lyrics.");
    } else {
      s.setSyncedLyrics([]);
      s.setPlainLyrics(null);
      s.setPlainRomanizedLines(null);
      s.setLyricsCached(false);
    }
    return;
  }
  s.setLyricsSource(res.source || "Auto");
  s.setLyricsCached(Boolean(res.cached));
  if (res.synced_lyrics) {
    const lines =
      res.romanized_lines && res.romanized_lines.length > 0
        ? res.romanized_lines
        : parseLrc(res.synced_lyrics);
    s.setSyncedLyrics(lines);
    s.setPlainLyrics(null);
    s.setPlainRomanizedLines(null);
  } else if (res.plain_lyrics) {
    s.setPlainLyrics(res.plain_lyrics);
    s.setPlainRomanizedLines(res.romanized_plain ?? null);
    s.setSyncedLyrics([]);
  } else if (keepExistingOnFailure) {
    s.showToast("Offline or source unavailable — keeping cached lyrics.");
  } else {
    s.setSyncedLyrics([]);
    s.setPlainLyrics(null);
    s.setPlainRomanizedLines(null);
  }
}
