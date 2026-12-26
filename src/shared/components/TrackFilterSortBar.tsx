import { FC, useRef } from "react";
import { Dropdown, Focusable, TextField } from "@decky/ui";
import { FaSearch, FaSlidersH, FaSortAmountDown, FaSortAmountUp, FaTimes } from "react-icons/fa";
import { TrackItem } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { InteractiveRow } from "./InteractiveRow";

export type TrackSortField = "custom" | "title" | "artist" | "added_at" | "duration";
export type TrackSortDir = "asc" | "desc";

export interface AudioFeaturesEntry {
  bpm?: number | null;
  energy?: number | null;
  pitch_class?: number | null;
  mode?: number | null;
  key?: string | null;
  camelot?: string | null;
  source?: string | null;
}

export interface AudioFilterState {
  bpmMin: number;
  bpmMax: number;
  energyMin: number;
  energyMax: number;
}

export const BPM_MIN_BOUND = 40;
export const BPM_MAX_BOUND = 220;
export const ENERGY_MIN_BOUND = 0;
export const ENERGY_MAX_BOUND = 100;

export const DEFAULT_AUDIO_FILTER: AudioFilterState = {
  bpmMin: BPM_MIN_BOUND,
  bpmMax: BPM_MAX_BOUND,
  energyMin: ENERGY_MIN_BOUND,
  energyMax: ENERGY_MAX_BOUND,
};

export interface SessionTrackSort {
  sortBy: TrackSortField;
  sortDir: TrackSortDir;
}

let sessionTrackSort: SessionTrackSort = {
  sortBy: "custom",
  sortDir: "asc",
};

/**
 * In-memory session sort state (D-07): survives switching playlists within
 * a session without persisting to disk or resetting to "custom".
 */
export function getSessionTrackSort(): SessionTrackSort {
  return { ...sessionTrackSort };
}

export function setSessionTrackSort(next: Partial<SessionTrackSort>): SessionTrackSort {
  sessionTrackSort = {
    sortBy: next.sortBy ?? sessionTrackSort.sortBy,
    sortDir: next.sortDir ?? sessionTrackSort.sortDir,
  };
  return { ...sessionTrackSort };
}

export function resetSessionTrackSort(): void {
  sessionTrackSort = { sortBy: "custom", sortDir: "asc" };
}

export function isAudioFilterActive(filter?: AudioFilterState | null): boolean {
  if (!filter) return false;
  return (
    filter.bpmMin > BPM_MIN_BOUND ||
    filter.bpmMax < BPM_MAX_BOUND ||
    filter.energyMin > ENERGY_MIN_BOUND ||
    filter.energyMax < ENERGY_MAX_BOUND
  );
}

export function extractTrackId(track: Pick<TrackItem, "id" | "uri">): string {
  if (track.id && String(track.id).trim()) return String(track.id).trim();
  const uri = String(track.uri || "").trim();
  if (uri.startsWith("spotify:track:")) return uri.slice("spotify:track:".length);
  return "";
}

function normalizeEnergyPct(rawEnergy: number | null | undefined): number | null {
  if (rawEnergy == null || !Number.isFinite(rawEnergy)) return null;
  if (rawEnergy <= 1) return Math.round(rawEnergy * 100);
  return Math.round(rawEnergy);
}

function matchesTextQuery(text: string | undefined, query: string): boolean {
  /* v8 ignore start -- defensive guard when called with empty query */
  if (!query) return true;
  /* v8 ignore stop -- end defensive guard when called with empty query */
  return (text || "").toLowerCase().includes(query);
}

function isWithinRange(opts: {
  value: number | null | undefined;
  min: number;
  max: number;
  minBound: number;
  maxBound: number;
}): boolean {
  const { value, min, max, minBound, maxBound } = opts;
  if (min <= minBound && max >= maxBound) return true;
  if (value == null || !Number.isFinite(value)) return false;
  return value >= min && value <= max;
}

function matchesAudioFilter(
  track: TrackItem,
  audioFilter: AudioFilterState | undefined,
  featuresById: Record<string, AudioFeaturesEntry> | undefined,
): boolean {
  if (!isAudioFilterActive(audioFilter) || !audioFilter) return true;
  const trackId = extractTrackId(track);
  const feat = trackId && featuresById ? featuresById[trackId] : undefined;
  if (!feat) return false;

  const bpmOk = isWithinRange({
    value: feat.bpm,
    min: audioFilter.bpmMin,
    max: audioFilter.bpmMax,
    minBound: BPM_MIN_BOUND,
    maxBound: BPM_MAX_BOUND,
  });
  const energyOk = isWithinRange({
    value: normalizeEnergyPct(feat.energy),
    min: audioFilter.energyMin,
    max: audioFilter.energyMax,
    minBound: ENERGY_MIN_BOUND,
    maxBound: ENERGY_MAX_BOUND,
  });
  return bpmOk && energyOk;
}

const SORT_COMPARATORS: Record<Exclude<TrackSortField, "custom">, (a: TrackItem, b: TrackItem) => number> = {
  /* v8 ignore start -- defensive fallback for untitled tracks */
  title: (a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" }),
  /* v8 ignore stop -- end defensive fallback for untitled tracks */
  artist: (a, b) => (a.artist || "").localeCompare(b.artist || "", undefined, { sensitivity: "base" }),
  duration: (a, b) => (a.duration_ms || 0) - (b.duration_ms || 0),
  added_at: (a, b) => (a.added_at ? Date.parse(a.added_at) || 0 : 0) - (b.added_at ? Date.parse(b.added_at) || 0 : 0),
};

export interface FilterAndSortOptions {
  query?: string;
  sortBy?: TrackSortField;
  sortDir?: TrackSortDir;
  metaFilter?: "all" | "liked";
  audioFilter?: AudioFilterState;
  featuresById?: Record<string, AudioFeaturesEntry>;
}

export function filterAndSortTracks<T extends TrackItem>(
  tracks: T[],
  options: FilterAndSortOptions = {},
): T[] {
  const {
    query = "",
    sortBy = "custom",
    sortDir = "asc",
    metaFilter = "all",
    audioFilter,
    featuresById,
  } = options;
  const q = query.trim().toLowerCase();

  const indexed = tracks
    .map((track, originalIndex) => ({ track, originalIndex }))
    .filter(({ track }) => {
      if (metaFilter === "liked" && !track.is_liked) return false;
      if (q && !(matchesTextQuery(track.name, q) || matchesTextQuery(track.artist, q) || matchesTextQuery(track.album, q))) {
        return false;
      }
      return matchesAudioFilter(track, audioFilter, featuresById);
    });

  if (sortBy === "custom") {
    return indexed.map((e) => e.track);
  }

  const dirMultiplier = sortDir === "desc" ? -1 : 1;
  const comparator = SORT_COMPARATORS[sortBy];
  indexed.sort((a, b) => {
    const cmp = comparator(a.track, b.track);
    if (cmp !== 0) return cmp * dirMultiplier;
    return a.originalIndex - b.originalIndex;
  });

  return indexed.map((e) => e.track);
}

export interface TrackFilterSortBarProps {
  query: string;
  onQueryChange: (value: string) => void;
  sortBy: TrackSortField;
  sortDir: TrackSortDir;
  onSortByChange: (sortBy: TrackSortField) => void;
  onSortDirToggle: () => void;
  onOpenAudioFilter?: () => void;
  audioFilterActive?: boolean;
  onResetAll?: () => void;
}

const AudioFilterTrigger: FC<{
  onOpenAudioFilter: () => void;
  audioFilterActive: boolean;
}> = ({ onOpenAudioFilter, audioFilterActive }) => {
  const { t } = useTranslation();
  return (
    <InteractiveRow
      data-testid="playlist-audio-filter-btn"
      onClick={onOpenAudioFilter}
      style={{
        width: "auto", minWidth: "auto", minHeight: 36, padding: "8px 12px", borderRadius: 8,
        gap: 6, fontSize: 12, fontWeight: 600, flexShrink: 0,
        border: audioFilterActive ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.1)",
        background: audioFilterActive ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.14)" : "rgba(255,255,255,0.06)",
        color: audioFilterActive ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
      }}
    >
      <FaSlidersH size={12} />
      <span>{t("playlistFilter.filterBtn")}</span>
      {audioFilterActive && (
        <span
          data-testid="playlist-audio-filter-dot"
          style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--deckify-accent, #1DB954)", display: "inline-block" }}
        />
      )}
    </InteractiveRow>
  );
};

const TrackSortControls: FC<{
  sortBy: TrackSortField;
  sortDir: TrackSortDir;
  onSortByChange: (sortBy: TrackSortField) => void;
  onSortDirToggle: () => void;
}> = ({ sortBy, sortDir, onSortByChange, onSortDirToggle }) => {
  const { t } = useTranslation();
  const sortOptions: Array<{ data: TrackSortField; label: string }> = [
    { data: "custom", label: t("playlistFilter.sortDefault") },
    { data: "title", label: t("playlistFilter.sortTitle") },
    { data: "artist", label: t("playlistFilter.sortArtist") },
    { data: "added_at", label: t("playlistFilter.sortDateAdded") },
    { data: "duration", label: t("playlistFilter.sortDuration") },
  ];
  const isSortDefault = sortBy === "custom";
  const sortDirLabel = sortDir === "asc" ? t("playlistFilter.sortAsc") : t("playlistFilter.sortDesc");
  return (
    <>
      <div data-testid="playlist-sort-select" style={{ minWidth: 132, flexShrink: 0 }}>
        <Dropdown rgOptions={sortOptions} selectedOption={sortBy} onChange={(opt) => onSortByChange(opt.data as TrackSortField)} />
      </div>
      <InteractiveRow
        data-testid="playlist-sort-dir-btn"
        aria-label={sortDirLabel}
        onClick={() => { if (!isSortDefault) onSortDirToggle(); }}
        style={{
          width: "auto", minWidth: 36, minHeight: 36, padding: "8px", borderRadius: 8,
          justifyContent: "center", flexShrink: 0, opacity: isSortDefault ? 0.4 : 1,
          pointerEvents: isSortDefault ? "none" : "auto",
        }}
      >
        {sortDir === "asc" ? <FaSortAmountUp size={13} /> : <FaSortAmountDown size={13} />}
      </InteractiveRow>
    </>
  );
};

export const TrackFilterSortBar: FC<TrackFilterSortBarProps> = ({
  query,
  onQueryChange,
  sortBy,
  sortDir,
  onSortByChange,
  onSortDirToggle,
  onOpenAudioFilter,
  audioFilterActive = false,
}) => {
  const { t } = useTranslation();
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  const handleClearSearch = () => {
    onQueryChange("");
    const inputEl = searchContainerRef.current?.querySelector("input") as HTMLElement | null;
    inputEl?.focus?.();
  };

  return (
    <Focusable
      flow-children="horizontal"
      data-testid="track-filter-sort-bar"
      style={{
        display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 16,
        padding: 8, borderRadius: 10, background: "var(--deckify-surface, rgba(255,255,255,0.04))",
      }}
    >
      <div ref={searchContainerRef} style={{ flex: 1, minWidth: 180, display: "flex", alignItems: "center", gap: 8 }}>
        <FaSearch size={12} color="var(--deckify-text-muted, #B8BCBF)" style={{ flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <TextField data-testid="playlist-search-input" label={t("playlistFilter.searchPlaceholder")} value={query} onChange={(e) => onQueryChange(e.target.value)} />
        </div>
      </div>

      {query.length > 0 && (
        <InteractiveRow
          data-testid="playlist-search-clear-btn"
          aria-label={t("playlistFilter.clearSearch")}
          onClick={handleClearSearch}
          style={{ width: "auto", minWidth: 36, minHeight: 36, padding: "8px", borderRadius: 8, justifyContent: "center", flexShrink: 0 }}
        >
          <FaTimes size={12} />
        </InteractiveRow>
      )}

      <TrackSortControls sortBy={sortBy} sortDir={sortDir} onSortByChange={onSortByChange} onSortDirToggle={onSortDirToggle} />

      {onOpenAudioFilter && (
        <AudioFilterTrigger onOpenAudioFilter={onOpenAudioFilter} audioFilterActive={audioFilterActive} />
      )}
    </Focusable>
  );
};
