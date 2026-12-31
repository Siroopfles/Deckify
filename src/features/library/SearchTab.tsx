import { FC, useState, useEffect, useRef, useCallback } from "react";
import { Focusable, TextField } from "@decky/ui";
import { addEventListener, removeEventListener } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { FaMicrophone, FaMicrophoneSlash, FaStop } from "react-icons/fa";
import { AlbumItem, ArtistItem, EpisodeItem, OfflineDownloadItem, PlaylistItem, SearchFilterTab, SearchResults, ShowItem, TrackItem } from "../../contracts/types";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { TravelModeBanner } from "../../shared/components/OfflineStatusUI";
import { useVirtualListJump } from "../../shared/hooks/useVirtualListJump";
import { useTranslation } from "../../i18n";

import { VoiceSearchLevelPayload, VoiceSearchStatePayload, VoiceSearchStatusSnapshot, renderIdleSearchView, useBrowseCategories, useCategoryDrillDown } from "./VoiceSearchLeaf";
import {
  GamingMoodTile,
  SEARCH_PAGE_LIMIT,
  SEARCH_SECTIONS,
  SECTION_CONFIG,
  SearchHandlers,
  SearchResultsView,
  SearchSectionKey,
} from "./SearchResultsView";

export { GAMING_MOOD_TILES, renderTileIcon, SearchResultsView } from "./SearchResultsView";
export type { GamingMoodTile, SearchHandlers } from "./SearchResultsView";

const SEARCH_TYPES = "track,artist,album,playlist,show,episode";

export interface SearchTabProps {
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onToggleLike: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onOpenPlaylist: (playlist: PlaylistItem) => void;
  onOpenArtist: (artist: ArtistItem) => void;
  onOpenAlbum: (album: AlbumItem) => void;
  onOpenShow?: (show: ShowItem) => void;
  showToast?: (msg: string) => void;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  searchTab?: SearchFilterTab;
  onSearchTabChange?: (tab: SearchFilterTab) => void;
  searchResults?: SearchResults;
  onSearchResultsChange?: (results: SearchResults) => void;
  tileSearchMode?: boolean;
  onTileSearchModeChange?: (val: boolean) => void;
  searchHistory?: string[];
  onUpdateSearchHistory?: (next: string[]) => void;
  onFocusHistoryPill?: (query: string | null) => void;
  travelModeEnabled?: boolean;
  onExitTravelMode?: () => void;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
  audioBackend?: string;
  initialFocusedIndex?: number;
  onFocusedIndexChange?: (idx: number) => void;
  ecoActive?: boolean;
}

function useSearchHistory(
  controlledHistory: string[] | undefined,
  onUpdateSearchHistory: ((next: string[]) => void) | undefined,
) {
  const [localHistory, setLocalHistory] = useState<string[]>([]);
  const searchHistory = controlledHistory !== undefined ? controlledHistory : localHistory;
  const historyRef = useRef(searchHistory);
  historyRef.current = searchHistory;

  const updateHistory = useCallback(
    (next: string[]) => (onUpdateSearchHistory ? onUpdateSearchHistory(next) : setLocalHistory(next)),
    [onUpdateSearchHistory],
  );
  const recordHistory = useCallback(
    (q: string) => {
      const trimmed = q.trim();
      /* v8 ignore start -- redundant: callers already trim and reject empty queries */
      if (trimmed) updateHistory([trimmed, ...historyRef.current.filter((item) => item !== trimmed)].slice(0, 10));
      /* v8 ignore stop -- end redundant empty history query guard */
    },
    [updateHistory],
  );
  const removeHistoryItem = useCallback((q: string) => updateHistory(historyRef.current.filter((i) => i !== q)), [updateHistory]);
  const clearHistory = useCallback(() => updateHistory([]), [updateHistory]);

  return { searchHistory, recordHistory, removeHistoryItem, clearHistory };
}

function useControlledState<T>(controlled: T | undefined, onChange: ((v: T) => void) | undefined, initial: T) {
  const [local, setLocal] = useState<T>(initial);
  return [controlled !== undefined ? controlled : local, onChange ?? setLocal] as const;
}

function dedupeByKey<T extends { id?: string; uri?: string }>(prev: T[] = [], next: T[] = []): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of [...prev, ...next]) {
    const key = item.id || item.uri;
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    merged.push(item);
  }
  return merged;
}

async function executeSearchQuery(
  query: string,
  types: string,
  offset: number,
  signal?: AbortSignal,
) {
  const trimmed = query.trim();
  /* v8 ignore start -- redundant: callers already check trimmed query */
  if (!trimmed) return null;
  /* v8 ignore stop -- end redundant blank search query guard */
  try {
    const res = await withAbortSignal(
      rpcClient.searchSpotify(trimmed, types, SEARCH_PAGE_LIMIT, offset),
      signal,
    );
    if (res.ok) return { ok: true as const, res, trimmed };
    return { ok: false as const, error: res.error || "Search failed — check your connection and try again." };
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) {
      return { ok: false as const, aborted: true as const };
    }
    return {
      ok: false as const,
      error: err instanceof Error && err.message ? err.message : "Search failed — check your connection and try again.",
    };
  }
}

function buildInitialHasMore(res: SearchResults): Partial<Record<SearchSectionKey, boolean>> {
  const next: Partial<Record<SearchSectionKey, boolean>> = {};
  for (const section of SEARCH_SECTIONS) {
    const { resultKey } = SECTION_CONFIG[section];
    next[section] = (res[resultKey]?.length ?? 0) >= SEARCH_PAGE_LIMIT;
  }
  return next;
}

export function buildOfflineSearchResults(
  query: string,
  offlineDownloads?: Record<string, OfflineDownloadItem>,
): SearchResults {
  const needle = query.trim().toLowerCase();
  const playlists: PlaylistItem[] = [];
  const albums: AlbumItem[] = [];
  const shows: ShowItem[] = [];
  const episodes: EpisodeItem[] = [];

  for (const item of Object.values(offlineDownloads ?? {})) {
    if (item.offline_state !== "downloaded") continue;
    if (needle && !item.name.toLowerCase().includes(needle)) continue;
    const baseId = item.id || item.uri;
    if (item.type === "playlist") {
      playlists.push({ id: baseId, name: item.name, uri: item.uri, image_url: item.image_url ?? undefined, offline_state: item.offline_state });
    } else if (item.type === "album") {
      albums.push({ id: baseId, name: item.name, artist: "Offline", uri: item.uri, image_url: item.image_url ?? undefined, offline_state: item.offline_state });
    } else if (item.type === "show") {
      shows.push({ id: baseId, name: item.name, uri: item.uri, image_url: item.image_url ?? undefined, offline_state: item.offline_state });
    } else if (item.type === "episode") {
      episodes.push({ id: baseId, name: item.name, show_name: "Offline", uri: item.uri, image_url: item.image_url ?? undefined, offline_state: item.offline_state });
    }
  }
  return { playlists, albums, shows, episodes };
}

function useSearchDebounceEffect(params: {
  searchQuery: string;
  runSearch: (query: string) => Promise<void>;
  resetPaging: () => void;
  setResultsRef: { current: (next: SearchResults) => void };
  setSearchError: (err: string | null) => void;
  setLoadingSearch: (loading: boolean) => void;
  prevQueryRef: { current: string };
  skipNextDebounceRef: { current: string | null };
}) {
  const {
    searchQuery,
    runSearch,
    resetPaging,
    setResultsRef,
    setSearchError,
    setLoadingSearch,
    prevQueryRef,
    skipNextDebounceRef,
  } = params;
  useEffect(() => {
    const queryChanged = searchQuery !== prevQueryRef.current;
    prevQueryRef.current = searchQuery;
    if (!queryChanged) {
      /* v8 ignore start -- unreachable: handleSelectHistory/Tile only skip when query prop actually changes */
      if (skipNextDebounceRef.current === searchQuery) {
        skipNextDebounceRef.current = null;
      }
      /* v8 ignore stop -- end unreachable skipNextDebounce guard */
      return;
    }
    if (!searchQuery.trim()) {
      resetPaging();
      setResultsRef.current({});
      setSearchError(null);
      setLoadingSearch(false);
      if (skipNextDebounceRef.current === searchQuery) {
        skipNextDebounceRef.current = null;
      }
      return;
    }
    if (skipNextDebounceRef.current === searchQuery) {
      skipNextDebounceRef.current = null;
      return;
    }
    resetPaging();
    const timer = setTimeout(() => void runSearch(searchQuery), 350);
    return () => clearTimeout(timer);
  }, [searchQuery, runSearch, resetPaging, setResultsRef, setSearchError, setLoadingSearch, prevQueryRef, skipNextDebounceRef]);
}

function useSearchPaging(params: {
  searchQuery: string;
  searchEpochRef: { current: number };
  searchAbortRef: { current: AbortController | null };
  resultsRef: { current: SearchResults };
  setResultsRef: { current: (next: SearchResults) => void };
  showToastRef: { current: ((msg: string) => void) | undefined };
  setSearchError: (err: string | null) => void;
}) {
  const { searchQuery, searchEpochRef, searchAbortRef, resultsRef, setResultsRef, showToastRef, setSearchError } = params;
  const [sectionOffsets, setSectionOffsets] = useState<Partial<Record<SearchSectionKey, number>>>({});
  const [sectionHasMore, setSectionHasMore] = useState<Partial<Record<SearchSectionKey, boolean>>>({});
  const [loadingSection, setLoadingSection] = useState<SearchSectionKey | null>(null);
  const pagingAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => pagingAbortRef.current?.abort(), []);

  const resetPaging = useCallback(() => {
    searchEpochRef.current += 1;
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    pagingAbortRef.current?.abort();
    pagingAbortRef.current = null;
    setSectionOffsets({});
    setSectionHasMore({});
    setLoadingSection(null);
  }, [searchEpochRef, searchAbortRef]);

  const handleLoadMoreSection = useCallback(async (section: SearchSectionKey) => {
    const trimmed = searchQuery.trim();
    if (!trimmed || loadingSection === section) return;
    pagingAbortRef.current?.abort();
    const controller = new AbortController();
    pagingAbortRef.current = controller;
    const epoch = searchEpochRef.current;
    const { apiType, resultKey } = SECTION_CONFIG[section];
    const nextOffset = (sectionOffsets[section] ?? 0) + SEARCH_PAGE_LIMIT;
    setLoadingSection(section);
    setSearchError(null);
    const outcome = await executeSearchQuery(trimmed, apiType, nextOffset, controller.signal);
    if (controller.signal.aborted || searchEpochRef.current !== epoch || !outcome) {
      /* v8 ignore start -- unreachable: resetPaging always aborts paging controller alongside epoch bump */
      if (!controller.signal.aborted) {
        setLoadingSection((prev) => (prev === section ? null : prev));
      }
      /* v8 ignore stop -- end unreachable non-aborted load-more guard */
      return;
    }
    if ("aborted" in outcome && outcome.aborted) {
      return;
    }
    if (outcome.ok) {
      const prevItems = (resultsRef.current[resultKey] ?? []) as Array<{ id?: string; uri?: string }>;
      const nextItems = (outcome.res[resultKey] ?? []) as Array<{ id?: string; uri?: string }>;
      const nextResults: SearchResults = {
        ...resultsRef.current,
        [resultKey]: dedupeByKey(prevItems, nextItems),
      };
      resultsRef.current = nextResults;
      setResultsRef.current(nextResults);
      setSectionOffsets((prev) => ({ ...prev, [section]: nextOffset }));
      setSectionHasMore((prev) => ({
        ...prev,
        [section]: (outcome.res[resultKey]?.length ?? 0) >= SEARCH_PAGE_LIMIT,
      }));
    } else {
      setSearchError(outcome.error);
      showToastRef.current?.(outcome.error);
    }
    /* v8 ignore start -- defensive prev comparison when another section replaced loadingSection */
    setLoadingSection((prev) => (prev === section ? null : prev));
    /* v8 ignore stop -- end defensive prev comparison */
  }, [searchQuery, loadingSection, sectionOffsets, searchEpochRef, resultsRef, setResultsRef, showToastRef, setSearchError]);

  return {
    sectionHasMore,
    loadingSection,
    setSectionOffsets,
    setSectionHasMore,
    resetPaging,
    handleLoadMoreSection,
  };
}

function useRunSearchCallback(params: {
  searchEpochRef: { current: number };
  searchAbortRef: { current: AbortController | null };
  travelModeRef: { current: boolean | undefined };
  offlineDownloadsRef: { current: Record<string, OfflineDownloadItem> | undefined };
  resultsRef: { current: SearchResults };
  setResultsRef: { current: (next: SearchResults) => void };
  recordHistoryRef: { current: (q: string) => void };
  showToastRef: { current: ((msg: string) => void) | undefined };
  setSectionOffsets: (next: Partial<Record<SearchSectionKey, number>>) => void;
  setSectionHasMore: (next: Partial<Record<SearchSectionKey, boolean>>) => void;
  setSearchError: (err: string | null) => void;
  setLoadingSearch: (loading: boolean) => void;
}) {
  const {
    searchEpochRef, searchAbortRef, travelModeRef, offlineDownloadsRef, resultsRef, setResultsRef,
    recordHistoryRef, showToastRef, setSectionOffsets, setSectionHasMore,
    setSearchError, setLoadingSearch,
  } = params;
  return useCallback(async (query: string) => {
    if (!query.trim()) return;
    if (travelModeRef.current) {
      const localRes = buildOfflineSearchResults(query, offlineDownloadsRef.current);
      resultsRef.current = localRes;
      setResultsRef.current(localRes);
      setSectionOffsets({});
      setSectionHasMore({});
      setSearchError(null);
      setLoadingSearch(false);
      return;
    }
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const epoch = searchEpochRef.current;
    setLoadingSearch(true);
    setSearchError(null);
    const outcome = await executeSearchQuery(query, SEARCH_TYPES, 0, controller.signal);
    if (controller.signal.aborted || searchEpochRef.current !== epoch || !outcome) {
      /* v8 ignore start -- unreachable: resetPaging always aborts search controller alongside epoch bump */
      if (!controller.signal.aborted) {
        setLoadingSearch(false);
      }
      /* v8 ignore stop -- end unreachable non-aborted search guard */
      return;
    }
    if ("aborted" in outcome && outcome.aborted) {
      return;
    }
    if (outcome.ok) {
      resultsRef.current = outcome.res;
      setResultsRef.current(outcome.res);
      setSectionOffsets({});
      setSectionHasMore(buildInitialHasMore(outcome.res));
      recordHistoryRef.current(outcome.trimmed);
    } else {
      setSearchError(outcome.error);
      showToastRef.current?.(outcome.error);
    }
    setLoadingSearch(false);
  }, [
    searchEpochRef, searchAbortRef, travelModeRef, offlineDownloadsRef, resultsRef, setResultsRef,
    recordHistoryRef, showToastRef, setSectionOffsets, setSectionHasMore,
    setSearchError, setLoadingSearch,
  ]);
}

export function useSearchController(props: SearchTabProps) {
  const [searchQuery, setSearchQuery] = useControlledState(props.searchQuery, props.onSearchQueryChange, "");
  const [searchTab, setSearchTab] = useControlledState<SearchFilterTab>(props.searchTab, props.onSearchTabChange, "all");
  const [searchResults, setSearchResults] = useControlledState<SearchResults>(props.searchResults, props.onSearchResultsChange, {});
  const [tileSearchMode, setTileSearchMode] = useControlledState(props.tileSearchMode, props.onTileSearchModeChange, false);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const { searchHistory, recordHistory, removeHistoryItem, clearHistory } = useSearchHistory(
    props.searchHistory,
    props.onUpdateSearchHistory,
  );

  const showToastRef = useRef(props.showToast);
  showToastRef.current = props.showToast;
  const setResultsRef = useRef(setSearchResults);
  setResultsRef.current = setSearchResults;
  const resultsRef = useRef(searchResults);
  resultsRef.current = searchResults;
  const recordHistoryRef = useRef(recordHistory);
  recordHistoryRef.current = recordHistory;
  const searchEpochRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => searchAbortRef.current?.abort(), []);
  const travelModeRef = useRef(props.travelModeEnabled);
  travelModeRef.current = props.travelModeEnabled;
  const offlineDownloadsRef = useRef(props.offlineDownloads);
  offlineDownloadsRef.current = props.offlineDownloads;

  const {
    sectionHasMore, loadingSection, setSectionOffsets,
    setSectionHasMore, resetPaging, handleLoadMoreSection,
  } = useSearchPaging({ searchQuery, searchEpochRef, searchAbortRef, resultsRef, setResultsRef, showToastRef, setSearchError });

  const runSearch = useRunSearchCallback({
    searchEpochRef, searchAbortRef, travelModeRef, offlineDownloadsRef, resultsRef, setResultsRef,
    recordHistoryRef, showToastRef, setSectionOffsets, setSectionHasMore,
    setSearchError, setLoadingSearch,
  });

  const prevQueryRef = useRef(searchQuery);
  const skipNextDebounceRef = useRef<string | null>(null);
  useSearchDebounceEffect({
    searchQuery, runSearch, resetPaging, setResultsRef,
    setSearchError, setLoadingSearch, prevQueryRef, skipNextDebounceRef,
  });

  return {
    searchQuery, setSearchQuery,
    searchTab, setSearchTab, searchResults, tileSearchMode, setTileSearchMode,
    searchHistory, loadingSearch, searchError, sectionHasMore, loadingSection,
    removeHistoryItem, clearHistory, handleLoadMoreSection,
    handleSelectHistory: (q: string) => {
      skipNextDebounceRef.current = q;
      setTileSearchMode(false);
      resetPaging();
      setSearchQuery(q);
      void runSearch(q);
    },
    handleSelectTile: (tile: GamingMoodTile) => {
      skipNextDebounceRef.current = tile.query;
      setTileSearchMode(true);
      setSearchTab("all");
      resetPaging();
      setSearchQuery(tile.query);
      void runSearch(tile.query);
    },
  };
}

function buildSearchHandlers(props: SearchTabProps): SearchHandlers {
  return {
    onPlayTrack: props.onPlayTrack,
    onToggleLike: props.onToggleLike,
    onOpenActions: props.onOpenActions,
    onOpenPlaylist: props.onOpenPlaylist,
    onOpenArtist: props.onOpenArtist,
    onOpenAlbum: props.onOpenAlbum,
    onOpenShow: props.onOpenShow,
  };
}

const VOICE_LEVEL_ACTIVE_THROTTLE_MS = 33;

const VOICE_LEVEL_ECO_THROTTLE_MS = 100;

/**
 * Isolated leaf meter for voice_search_level so 15–60 Hz audio meter events
 * never re-render SearchTab or its result lists (FE-FEAT-13, D-06).
 */

const VoiceLevelMeter: FC<{ active: boolean; ecoActive?: boolean }> = ({ active, ecoActive = false }) => {
  const [level, setLevel] = useState(0);
  const lastUpdateRef = useRef(0);

  useEffect(() => {
    if (!active) {
      setLevel(0);
      return;
    }
    if (typeof document !== "undefined" && document.hidden) return;
    if (typeof addEventListener !== "function" || typeof removeEventListener !== "function") return;

    const minIntervalMs = ecoActive ? VOICE_LEVEL_ECO_THROTTLE_MS : VOICE_LEVEL_ACTIVE_THROTTLE_MS;
    const levelSub = addEventListener<[VoiceSearchLevelPayload]>("voice_search_level", (payload) => {
      if (!payload || typeof payload !== "object") return;
      if (typeof document !== "undefined" && document.hidden) return;
      const now = Date.now();
      if (now - lastUpdateRef.current < minIntervalMs) return;
      lastUpdateRef.current = now;
      const raw = typeof payload.level === "number" && Number.isFinite(payload.level) ? payload.level : 0;
      setLevel(Math.max(0, Math.min(1, raw)));
    });

    return () => {
      removeEventListener("voice_search_level", levelSub);
      setLevel(0);
    };
  }, [active, ecoActive]);

  return (
    <div
      data-testid="voice-search-level-meter"
      style={{
        flex: 1,
        height: 6,
        borderRadius: 3,
        overflow: "hidden",
        background: "rgba(255, 255, 255, 0.12)",
      }}
    >
      <div
        style={{
          width: `${Math.round(level * 100)}%`,
          height: "100%",
          background: "var(--deckify-accent, #1DB954)",
          transition: "width 80ms linear",
        }}
      />
    </div>
  );
};

function startVoiceUiSearch(
  inFlightRef: React.MutableRefObject<boolean>,
  showToastRef: React.MutableRefObject<((msg: string) => void) | undefined>,
  tRef: React.MutableRefObject<ReturnType<typeof useTranslation>["t"]>,
) {
  if (inFlightRef.current) return;
  inFlightRef.current = true;
  void Promise.resolve(rpcClient.startVoiceSearch?.("ui"))
    .catch(() => {
      showToastRef.current?.(tRef.current("voiceSearch.unavailableHint"));
    })
    .finally(() => {
      inFlightRef.current = false;
    });
}

function handleVoiceStatePayload(
  payload: VoiceSearchStatePayload,
  opts: {
    setVoiceState: (s: string) => void;
    setVoiceStatus: React.Dispatch<React.SetStateAction<VoiceSearchStatusSnapshot>>;
    setIsLocalFallback: (b: boolean) => void;
    onSearchQueryRef: React.MutableRefObject<(q: string) => void>;
    showToastRef: React.MutableRefObject<((msg: string) => void) | undefined>;
    tRef: React.MutableRefObject<ReturnType<typeof useTranslation>["t"]>;
  },
) {
  const nextState = typeof payload.state === "string" ? payload.state : "idle";
  opts.setVoiceState(nextState);
  opts.setVoiceStatus((prev) => ({ ...prev, state: nextState }));
  if (payload.fallback === true || payload.source === "local") opts.setIsLocalFallback(true);
  else if (payload.action === "search" && payload.source === "spotify") opts.setIsLocalFallback(false);
  if (payload.action === "search" && typeof payload.query === "string" && payload.query.trim()) {
    opts.onSearchQueryRef.current(payload.query.trim());
  } else if (payload.action === "empty") {
    opts.showToastRef.current?.(opts.tRef.current("voiceSearch.noSpeech"));
  } else if (payload.reason === "unavailable") {
    opts.showToastRef.current?.(`${opts.tRef.current("voiceSearch.unavailable")} — ${opts.tRef.current("voiceSearch.unavailableHint")}`);
  }
}

function useVoiceSearch(params: {
  onSearchQuery: (query: string) => void;
  showToast?: (msg: string) => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { onSearchQuery, showToast, t } = params;
  const [voiceStatus, setVoiceStatus] = useState<VoiceSearchStatusSnapshot>({ enabled: false, available: false, state: "idle" });
  const [voiceState, setVoiceState] = useState<string>("idle");
  const [isLocalFallback, setIsLocalFallback] = useState<boolean>(false);
  const onSearchQueryRef = useRef(onSearchQuery);
  onSearchQueryRef.current = onSearchQuery;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const tRef = useRef(t);
  tRef.current = t;
  const startInFlightRef = useRef(false);
  const voiceStateRef = useRef("idle");
  voiceStateRef.current = voiceState;

  useEffect(() => {
    let cancelled = false;
    const statusPromise = rpcClient.getVoiceSearchStatus?.();
    if (statusPromise && typeof statusPromise.then === "function") {
      void statusPromise.then((res) => {
        if (cancelled || !res || typeof res !== "object") return;
        setVoiceStatus({
          enabled: Boolean(res.enabled), available: Boolean(res.available),
          state: typeof res.state === "string" ? res.state : "idle",
          reason: typeof res.reason === "string" ? res.reason : null,
          engine: typeof res.engine === "string" ? res.engine : null,
        });
        if (typeof res.state === "string") setVoiceState(res.state);
      }).catch(() => {});
    }
    if (typeof addEventListener !== "function" || typeof removeEventListener !== "function") {
      return () => {
        cancelled = true;
        if (voiceStateRef.current === "listening") void rpcClient.stopVoiceSearch?.()?.catch(() => {});
      };
    }
    const stateSub = addEventListener<[VoiceSearchStatePayload]>("voice_search_state", (payload) => {
      if (cancelled || !payload || typeof payload !== "object") return;
      handleVoiceStatePayload(payload, { setVoiceState, setVoiceStatus, setIsLocalFallback, onSearchQueryRef, showToastRef, tRef });
    });
    return () => {
      cancelled = true;
      removeEventListener("voice_search_state", stateSub);
      if (voiceStateRef.current === "listening") void rpcClient.stopVoiceSearch?.()?.catch(() => {});
    };
  }, []);

  const isUnavailable = !voiceStatus.available || !voiceStatus.enabled;
  const isListening = voiceState === "listening";
  const isProcessing = voiceState === "transcribing" || voiceState === "routing";

  const handleVoiceButtonClick = useCallback(() => {
    if (isUnavailable) {
      showToastRef.current?.(`${tRef.current("voiceSearch.unavailable")} — ${tRef.current("voiceSearch.unavailableHint")}`);
      return;
    }
    if (isListening) {
      void rpcClient.stopVoiceSearch?.()?.catch(() => {});
      return;
    }
    startVoiceUiSearch(startInFlightRef, showToastRef, tRef);
  }, [isListening, isUnavailable]);

  return { voiceStatus, voiceState, isUnavailable, isListening, isProcessing, isLocalFallback, handleVoiceButtonClick };
}

const SearchVoiceMicButton: FC<{
  isUnavailable: boolean;
  isListening: boolean;
  onClick: () => void;
}> = ({ isUnavailable, isListening, onClick }) => {
  const { t } = useTranslation();
  return (
    <InteractiveRow
      data-testid="voice-search-mic-btn"
      aria-label={isUnavailable ? t("voiceSearch.unavailable") : isListening ? t("voiceSearch.tapToStop") : t("voiceSearch.title")}
      onClick={onClick}
      style={{
        width: 44, minWidth: 44, minHeight: 40, justifyContent: "center", borderRadius: 8, marginBottom: 4,
        opacity: isUnavailable ? 0.45 : 1,
        background: isListening ? "rgba(229, 72, 77, 0.24)" : "rgba(255, 255, 255, 0.08)",
        border: isListening ? "1px solid rgba(229, 72, 77, 0.65)" : "1px solid rgba(255, 255, 255, 0.14)",
        color: isListening ? "#ff7b7b" : "var(--deckify-accent, #1DB954)",
        flexShrink: 0,
      }}
    >
      {isListening ? <FaStop size={14} /> : isUnavailable ? <FaMicrophoneSlash size={15} /> : <FaMicrophone size={15} />}
    </InteractiveRow>
  );
};

const SearchVoiceStatusBar: FC<{
  isListening: boolean;
  ecoActive: boolean;
  onStop: () => void;
}> = ({ isListening, ecoActive, onStop }) => {
  const { t } = useTranslation();
  return (
    <Focusable
      className="deckify-flex-row"
      flow-children="horizontal"
      data-testid="voice-search-status-bar"
      onActivate={isListening ? onStop : undefined}
      onClick={isListening ? onStop : undefined}
      style={{
        gap: 10, marginTop: 8, padding: "8px 12px", borderRadius: 8,
        background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.12)",
        border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)",
      }}
    >
      <span style={{ fontSize: 12, fontWeight: 700, color: "var(--deckify-accent-text, #1DB954)", flexShrink: 0 }}>
        {isListening ? t("voiceSearch.listening") : t("voiceSearch.processing")}
      </span>
      <VoiceLevelMeter active={isListening} ecoActive={ecoActive} />
      {isListening && <span className="deckify-muted" style={{ fontSize: 11, flexShrink: 0 }}>{t("voiceSearch.tapToStop")}</span>}
    </Focusable>
  );
};

const SearchInputHeader: FC<{
  travelModeEnabled?: boolean;
  searchQuery: string;
  onQueryChange: (q: string) => void;
  voiceUnavailable: boolean;
  voiceListening: boolean;
  onVoiceClick: () => void;
  onExitTravelMode?: () => void;
}> = ({ travelModeEnabled, searchQuery, onQueryChange, voiceUnavailable, voiceListening, onVoiceClick, onExitTravelMode }) => {
  const { t } = useTranslation();
  return (
    <>
      {travelModeEnabled && (
        <TravelModeBanner
          message="Offline Travel Mode — searching downloaded items"
          onExitTravelMode={onExitTravelMode}
        />
      )}
      <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 14 }}>{t("tabs.search")}</h2>
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <TextField
            label={travelModeEnabled ? "Filter downloaded items..." : "Search tracks, artists, albums, playlists..."}
            value={searchQuery}
            onChange={(e) => onQueryChange(e.target.value)}
          />
        </div>
        <SearchVoiceMicButton isUnavailable={voiceUnavailable} isListening={voiceListening} onClick={onVoiceClick} />
      </Focusable>
    </>
  );
};

export const SearchTab: FC<SearchTabProps> = (props) => {
  const ctrl = useSearchController(props);
  const { onFocusHistoryPill } = props;
  const hasQuery = Boolean(ctrl.searchQuery.trim());
  const browseCategories = useBrowseCategories(hasQuery, props.travelModeEnabled, props.audioBackend);
  const categoryDrillDown = useCategoryDrillDown(hasQuery);
  const { t } = useTranslation();
  const voice = useVoiceSearch({
    onSearchQuery: (query) => { ctrl.setTileSearchMode(false); ctrl.setSearchQuery(query); },
    showToast: props.showToast, t,
  });

  useVirtualListJump({
    labels: (ctrl.searchResults.tracks || []).map((tr) => tr.name || ""),
    enabled: hasQuery && !ctrl.loadingSearch && (ctrl.searchResults.tracks?.length ?? 0) > 0,
    initialFocusedIndex: props.initialFocusedIndex,
    onFocusedIndexChange: props.onFocusedIndexChange,
  });
  useEffect(() => {
    if (hasQuery) onFocusHistoryPill?.(null);
    return () => { onFocusHistoryPill?.(null); };
  }, [hasQuery, onFocusHistoryPill]);

  const handlers = buildSearchHandlers(props);
  return (
    <div>
      <SearchInputHeader
        travelModeEnabled={props.travelModeEnabled}
        searchQuery={ctrl.searchQuery}
        onQueryChange={(q) => { ctrl.setTileSearchMode(false); ctrl.setSearchQuery(q); }}
        voiceUnavailable={voice.isUnavailable}
        voiceListening={voice.isListening}
        onVoiceClick={voice.handleVoiceButtonClick}
        onExitTravelMode={props.onExitTravelMode}
      />
      {(voice.isListening || voice.isProcessing) && (
        <SearchVoiceStatusBar isListening={voice.isListening} ecoActive={Boolean(props.ecoActive)} onStop={voice.handleVoiceButtonClick} />
      )}
      {voice.isLocalFallback && (
        <div data-testid="voice-search-local-badge" style={{ marginTop: 8, fontSize: 11, fontWeight: 600, color: "#FFD54F" }}>
          {t("voiceSearch.offlineFallback")}
        </div>
      )}
      {!ctrl.searchQuery.trim()
        ? renderIdleSearchView({ ctrl, props, browseCategories, categoryDrillDown, handlers })
        : (
          <SearchResultsView
            searchQuery={ctrl.searchQuery} searchTab={ctrl.searchTab} onSearchTabChange={ctrl.setSearchTab}
            searchResults={ctrl.searchResults} tileSearchMode={ctrl.tileSearchMode}
            loadingSearch={ctrl.loadingSearch} searchError={ctrl.searchError}
            sectionHasMore={ctrl.sectionHasMore} loadingSection={ctrl.loadingSection}
            onLoadMoreSection={ctrl.handleLoadMoreSection} handlers={handlers}
          />
        )}
    </div>
  );
};
