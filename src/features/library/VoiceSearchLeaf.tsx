import { FC, useState, useEffect, useRef, useCallback } from "react";
import { Focusable } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { FaArrowLeft, FaFolder } from "react-icons/fa";
import { PlaylistItem, SearchBrowseCategory } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { VirtualList } from "../../shared/components/VirtualList";

import { GAMING_MOOD_TILES, GamingMoodTile, SearchHandlers, SearchResultsView, SearchTabProps, buildOfflineSearchResults, renderTileIcon, useSearchController } from "./SearchTab";

const RecentSearchPill: FC<{
  query: string;
  onSelectHistory: (q: string) => void;
  onRemoveHistory: (q: string) => void;
  onFocusHistoryPill?: (query: string | null) => void;
}> = ({ query: q, onSelectHistory, onRemoveHistory, onFocusHistoryPill }) => (
  <Focusable
    flow-children="horizontal"
    style={{
      display: "flex",
      alignItems: "center",
      minHeight: 36,
      borderRadius: 18,
      background: "rgba(255,255,255,0.08)",
      maxWidth: 240,
    }}
  >
    <InteractiveRow
      data-deckify-list-item="true"
      data-deckify-label={q}
      onFocus={() => onFocusHistoryPill?.(q)}
      onBlur={() => onFocusHistoryPill?.(null)}
      onClick={() => onSelectHistory(q)}
      onKeyDown={(e) => {
        if (
          e?.key === "Delete" ||
          e?.key === "Backspace" ||
          e?.key === "y" ||
          e?.key === "Y" ||
          e?.key === "x" ||
          e?.key === "X"
        ) {
          e.preventDefault?.();
          onFocusHistoryPill?.(null);
          onRemoveHistory(q);
        }
      }}
      style={{
        minHeight: 36,
        padding: "4px 6px 4px 14px",
        borderRadius: "18px 0 0 18px",
        background: "transparent",
        width: "auto",
        minWidth: 0,
        flex: 1,
      }}
    >
      <span
        style={{
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontSize: 12,
          fontWeight: 600,
        }}
      >
        {q}
      </span>
    </InteractiveRow>
    <InteractiveRow
      aria-label={`Remove ${q}`}
      onClick={(e) => {
        e?.stopPropagation?.();
        onFocusHistoryPill?.(null);
        onRemoveHistory(q);
      }}
      style={{
        minHeight: 36,
        padding: "4px 12px 4px 4px",
        borderRadius: "0 18px 18px 0",
        background: "transparent",
        width: "auto",
        minWidth: "auto",
        opacity: 0.7,
        fontWeight: 700,
        flexShrink: 0,
        fontSize: 13,
      }}
    >
      ×
    </InteractiveRow>
  </Focusable>
);

const RecentSearchesSection: FC<{
  searchHistory: string[];
  onSelectHistory: (q: string) => void;
  onRemoveHistory: (q: string) => void;
  onClearHistory: () => void;
  onFocusHistoryPill?: (query: string | null) => void;
}> = ({ searchHistory, onSelectHistory, onRemoveHistory, onClearHistory, onFocusHistoryPill }) => {
  const visibleHistory = searchHistory.slice(0, 10);
  if (visibleHistory.length === 0) return null;

  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Recent Searches</h3>
        <InteractiveRow
          onClick={() => {
            onFocusHistoryPill?.(null);
            onClearHistory();
          }}
          style={{ minHeight: 36, padding: "4px 16px", fontSize: 12, fontWeight: 700, width: "auto" }}
        >
          Clear All
        </InteractiveRow>
      </div>
      <Focusable flow-children="horizontal" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {visibleHistory.map((q) => (
          <RecentSearchPill
            key={q}
            query={q}
            onSelectHistory={onSelectHistory}
            onRemoveHistory={onRemoveHistory}
            onFocusHistoryPill={onFocusHistoryPill}
          />
        ))}
      </Focusable>
    </div>
  );
};

const GamingMoodGrid: FC<{ onSelectTile: (tile: GamingMoodTile) => void }> = ({ onSelectTile }) => {
  const tileRows = [
    GAMING_MOOD_TILES.slice(0, 4),
    GAMING_MOOD_TILES.slice(4, 8),
    GAMING_MOOD_TILES.slice(8, 12),
  ];

  return (
    <div>
      <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 8, marginTop: 0 }}>Browse Gaming &amp; Mood</h3>
      {tileRows.map((row, rowIdx) => (
        <Focusable key={rowIdx} flow-children="horizontal" style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          {row.map((tile) => (
            <InteractiveRow
              key={tile.id}
              data-deckify-list-item="true"
              data-deckify-label={tile.label}
              onClick={() => onSelectTile(tile)}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: 64,
                padding: "8px 16px",
                borderRadius: 10,
                background: tile.tint,
                gap: 10,
              }}
            >
              {renderTileIcon(tile.id)}
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {tile.label}
              </span>
            </InteractiveRow>
          ))}
        </Focusable>
      ))}
    </div>
  );
};

const BROWSE_CATEGORY_PALETTE = [
  "#1e3264",
  "#8d67ab",
  "#e8115b",
  "#148a08",
  "#bc5900",
  "#e13300",
  "#006450",
  "#477d95",
  "#af2896",
  "#503750",
] as const;

function getCategoryAccent(cat: SearchBrowseCategory, index: number): string {
  const key = cat.id || cat.name || "";
  let hash = index;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return BROWSE_CATEGORY_PALETTE[hash % BROWSE_CATEGORY_PALETTE.length];
}

const BrowseCategoriesSection: FC<{
  categories: SearchBrowseCategory[];
  onSelectCategory: (cat: SearchBrowseCategory) => void;
}> = ({ categories, onSelectCategory }) => {
  if (categories.length === 0) return null;
  const rows: SearchBrowseCategory[][] = [];
  for (let i = 0; i < categories.length; i += 3) {
    rows.push(categories.slice(i, i + 3));
  }
  return (
    <div style={{ marginTop: 24 }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 10, marginTop: 0 }}>
        Browse Categories
      </h3>
      {rows.map((row, rowIdx) => (
        <Focusable
          key={rowIdx}
          flow-children="horizontal"
          style={{ display: "flex", gap: 10, marginBottom: 10 }}
        >
          {row.map((cat, colIdx) => {
            const accent = getCategoryAccent(cat, rowIdx * 3 + colIdx);
            return (
              <InteractiveRow
                key={cat.id || cat.name}
                data-deckify-list-item="true"
                data-deckify-label={cat.name}
                onClick={() => onSelectCategory(cat)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 76,
                  padding: "10px 14px",
                  borderRadius: 10,
                  overflow: "hidden",
                  background: `linear-gradient(135deg, ${accent}dd 0%, ${accent}88 65%, rgba(18,18,18,0.92) 100%)`,
                  gap: 10,
                  justifyContent: "space-between",
                }}
              >
                <span
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: 14,
                    fontWeight: 700,
                    color: "#ffffff",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {cat.name}
                </span>
                {cat.image_url && (
                  <DeckifyImage
                    src={cat.image_url}
                    width={52}
                    height={52}
                    style={{
                      borderRadius: 6,
                      flexShrink: 0,
                      transform: "rotate(12deg) translateY(4px)",
                      boxShadow: "0 4px 12px rgba(0,0,0,0.45)",
                    }}
                  />
                )}
              </InteractiveRow>
            );
          })}
        </Focusable>
      ))}
    </div>
  );
};

export function useCategoryDrillDown(hasQuery: boolean) {
  const [selectedCategory, setSelectedCategory] = useState<SearchBrowseCategory | null>(null);
  const [categoryPlaylists, setCategoryPlaylists] = useState<PlaylistItem[]>([]);
  const [loadingCategory, setLoadingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const categoryAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => categoryAbortRef.current?.abort(), []);

  useEffect(() => {
    if (hasQuery && selectedCategory) {
      reqIdRef.current += 1;
      categoryAbortRef.current?.abort();
      categoryAbortRef.current = null;
      setSelectedCategory(null);
      setCategoryPlaylists([]);
      setLoadingCategory(false);
      setCategoryError(null);
    }
  }, [hasQuery, selectedCategory]);

  const handleOpenCategory = useCallback(async (cat: SearchBrowseCategory) => {
    const reqId = ++reqIdRef.current;
    categoryAbortRef.current?.abort();
    const controller = new AbortController();
    categoryAbortRef.current = controller;
    setSelectedCategory(cat);
    setCategoryPlaylists([]);
    setLoadingCategory(true);
    setCategoryError(null);
    const isCurrent = () => !controller.signal.aborted && reqId === reqIdRef.current;
    try {
      const res = await withAbortSignal(rpcClient.getBrowseCategoryPlaylists(cat.id, cat.name), controller.signal);
      /* v8 ignore start -- defensive guard when category request becomes stale */
      if (!isCurrent()) return;
      /* v8 ignore stop -- end defensive guard when category request becomes stale */
      const valid = res?.ok && Array.isArray(res.playlists);
      setCategoryPlaylists(valid ? res.playlists! : []);
      if (!valid) setCategoryError(res?.error || "No playlists found for this category.");
    } catch (err) {
      if (!isCurrent() || isAbortError(err)) return;
      setCategoryPlaylists([]);
      setCategoryError(err instanceof Error ? err.message : "Failed to load category playlists.");
    } finally {
      if (isCurrent()) setLoadingCategory(false);
    }
  }, []);

  const handleCloseCategory = useCallback(() => {
    reqIdRef.current += 1;
    categoryAbortRef.current?.abort();
    categoryAbortRef.current = null;
    setSelectedCategory(null);
    setCategoryPlaylists([]);
    setLoadingCategory(false);
    setCategoryError(null);
  }, []);

  return {
    selectedCategory,
    categoryPlaylists,
    loadingCategory,
    categoryError,
    handleOpenCategory,
    handleCloseCategory,
  };
}

const CategoryDrillDownPlaylistRow: FC<{
  pl: PlaylistItem;
  onOpenPlaylist: (playlist: PlaylistItem) => void;
}> = ({ pl, onOpenPlaylist }) => (
  <InteractiveRow
    data-deckify-list-item="true"
    data-deckify-label={pl.name || ""}
    onClick={() => onOpenPlaylist(pl)}
    style={{ gap: 12, padding: "8px 12px", borderRadius: 8 }}
  >
    {pl.image_url ? (
      <DeckifyImage src={pl.image_url} width={42} height={42} style={{ borderRadius: 6, flexShrink: 0 }} />
    ) : (
      <FaFolder size={18} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} />
    )}
    <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
      <div style={{ fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {pl.name}
      </div>
      <div style={{ fontSize: 11, opacity: 0.65, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {pl.subtitle || `${pl.track_count || 0} tracks`}
      </div>
    </div>
  </InteractiveRow>
);

const CategoryDrillDownView: FC<{
  category: SearchBrowseCategory;
  playlists: PlaylistItem[];
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onOpenPlaylist: (playlist: PlaylistItem) => void;
  onSearchFallback: (category: SearchBrowseCategory) => void;
}> = ({ category, playlists, loading, error, onBack, onOpenPlaylist, onSearchFallback }) => (
  <div style={{ marginTop: 16 }}>
    <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
      <InteractiveRow
        data-deckify-list-item="true"
        data-deckify-label="Back to Browse"
        onClick={onBack}
        style={{ width: "auto", minHeight: 38, padding: "6px 14px", borderRadius: 8, background: "rgba(255,255,255,0.1)", gap: 8 }}
      >
        <FaArrowLeft size={13} />
        <span style={{ fontSize: 13, fontWeight: 700 }}>Back to Browse</span>
      </InteractiveRow>
      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
        {category.image_url && (
          <DeckifyImage src={category.image_url} width={34} height={34} style={{ borderRadius: 6, flexShrink: 0 }} />
        )}
        <h3 style={{ fontSize: 18, fontWeight: 800, margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {category.name}
        </h3>
      </div>
    </Focusable>
    {loading && <SkeletonList count={6} style={{ marginTop: 8 }} />}
    {!loading && playlists.length > 0 && (
      <VirtualList
        items={playlists}
        estimateSize={56}
        overscan={6}
        height={380}
        getItemKey={(pl, i) => pl.uri ?? pl.id ?? i}
        renderItem={(pl) => <CategoryDrillDownPlaylistRow pl={pl} onOpenPlaylist={onOpenPlaylist} />}
      />
    )}
    {!loading && playlists.length === 0 && (
      <div style={{ padding: "12px 4px" }}>
        <div style={{ fontSize: 13, opacity: 0.75, marginBottom: 12 }}>
          {error || `No playlists found for ${category.name}.`}
        </div>
        <InteractiveRow
          data-deckify-list-item="true"
          data-deckify-label={`Search ${category.name} instead`}
          onClick={() => onSearchFallback(category)}
          style={{ width: "auto", minHeight: 40, padding: "8px 16px", borderRadius: 8, background: "rgba(255,255,255,0.1)", fontSize: 13, fontWeight: 700 }}
        >
          {`Search "${category.name}" instead`}
        </InteractiveRow>
      </div>
    )}
  </div>
);

const BROWSE_RETRY_DELAYS_MS = [5000, 15000, 30000];

function clearBrowseRetryTimer(timerRef: { current: ReturnType<typeof setTimeout> | null }) {
  if (timerRef.current !== null) {
    clearTimeout(timerRef.current);
    timerRef.current = null;
  }
}

async function fetchBrowseCategoriesOnce(opts: {
  signal: AbortSignal;
  fetchedBrowseRef: { current: boolean };
  retryAttemptRef: { current: number };
  retryTimerRef: { current: ReturnType<typeof setTimeout> | null };
  setBrowseCategories: (cats: SearchBrowseCategory[]) => void;
  scheduleRetry: () => void;
}): Promise<boolean> {
  const { signal, fetchedBrowseRef, retryAttemptRef, retryTimerRef, setBrowseCategories, scheduleRetry } = opts;
  try {
    const promise = rpcClient.getSearchBrowseCategories();
    if (!promise) return false;
    const res = await withAbortSignal(promise, signal);
    /* v8 ignore start -- defensive guard when browse categories fetch is aborted */
    if (signal.aborted) return false;
    /* v8 ignore stop -- end defensive guard when browse categories fetch is aborted */
    const hasCategories = Boolean(res?.ok) && Array.isArray(res?.categories) && res.categories.length > 0;
    if (hasCategories && !res?.retryable) {
      fetchedBrowseRef.current = true;
      retryAttemptRef.current = 0;
      clearBrowseRetryTimer(retryTimerRef);
      setBrowseCategories(res!.categories!);
      return true;
    }
    fetchedBrowseRef.current = false;
    setBrowseCategories(hasCategories ? res!.categories! : []);
    scheduleRetry();
  } catch (err) {
    if (signal.aborted || isAbortError(err)) return false;
    fetchedBrowseRef.current = false;
    setBrowseCategories([]);
    scheduleRetry();
  }
  return false;
}

export function useBrowseCategories(
  hasQuery: boolean,
  travelModeEnabled: boolean | undefined,
  audioBackend?: string,
) {
  const [browseCategories, setBrowseCategories] = useState<SearchBrowseCategory[]>([]);
  const [retryTick, setRetryTick] = useState(0);
  const fetchedBrowseRef = useRef(false);
  const retryAttemptRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevBackendRef = useRef(audioBackend);

  if (prevBackendRef.current !== audioBackend) {
    prevBackendRef.current = audioBackend;
    fetchedBrowseRef.current = false;
    retryAttemptRef.current = 0;
    clearBrowseRetryTimer(retryTimerRef);
  }

  useEffect(() => {
    if (hasQuery || travelModeEnabled) {
      clearBrowseRetryTimer(retryTimerRef);
      return;
    }
    if (fetchedBrowseRef.current) return;
    fetchedBrowseRef.current = true;
    const controller = new AbortController();
    let populated = false;

    const scheduleRetry = () => {
      if (
        controller.signal.aborted ||
        travelModeEnabled ||
        audioBackend !== "spotify_client" ||
        retryAttemptRef.current >= BROWSE_RETRY_DELAYS_MS.length
      ) {
        return;
      }
      clearBrowseRetryTimer(retryTimerRef);
      const delay = BROWSE_RETRY_DELAYS_MS[retryAttemptRef.current];
      retryAttemptRef.current += 1;
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        fetchedBrowseRef.current = false;
        setRetryTick((t) => t + 1);
      }, delay);
    };

    void fetchBrowseCategoriesOnce({
      signal: controller.signal,
      fetchedBrowseRef,
      retryAttemptRef,
      retryTimerRef,
      setBrowseCategories,
      scheduleRetry,
    }).then((ok) => { populated = ok; });

    return () => {
      controller.abort();
      clearBrowseRetryTimer(retryTimerRef);
      if (!populated) fetchedBrowseRef.current = false;
    };
  }, [hasQuery, travelModeEnabled, audioBackend, retryTick]);

  return browseCategories;
}

export function renderIdleSearchView(params: {
  ctrl: ReturnType<typeof useSearchController>;
  props: SearchTabProps;
  browseCategories: SearchBrowseCategory[];
  categoryDrillDown: ReturnType<typeof useCategoryDrillDown>;
  handlers: SearchHandlers;
}) {
  const { ctrl, props, browseCategories, categoryDrillDown, handlers } = params;
  if (props.travelModeEnabled) {
    return (
      <div style={{ marginTop: 16 }}>
        <SearchResultsView
          searchQuery=""
          searchTab={ctrl.searchTab}
          onSearchTabChange={ctrl.setSearchTab}
          searchResults={buildOfflineSearchResults("", props.offlineDownloads)}
          tileSearchMode={false}
          loadingSearch={false}
          searchError={null}
          sectionHasMore={{}}
          loadingSection={null}
          onLoadMoreSection={ctrl.handleLoadMoreSection}
          handlers={handlers}
        />
      </div>
    );
  }
  if (categoryDrillDown.selectedCategory) {
    return (
      <CategoryDrillDownView
        category={categoryDrillDown.selectedCategory}
        playlists={categoryDrillDown.categoryPlaylists}
        loading={categoryDrillDown.loadingCategory}
        error={categoryDrillDown.categoryError}
        onBack={categoryDrillDown.handleCloseCategory}
        onOpenPlaylist={props.onOpenPlaylist}
        onSearchFallback={(cat) => {
          categoryDrillDown.handleCloseCategory();
          ctrl.handleSelectTile({
            id: cat.id,
            label: cat.name,
            query: cat.name,
            tint: "rgba(255,255,255,0.08)",
          });
        }}
      />
    );
  }
  return (
    <div style={{ marginTop: 16 }}>
      <RecentSearchesSection
        searchHistory={ctrl.searchHistory}
        onSelectHistory={ctrl.handleSelectHistory}
        onRemoveHistory={ctrl.removeHistoryItem}
        onClearHistory={ctrl.clearHistory}
        onFocusHistoryPill={props.onFocusHistoryPill}
      />
      <GamingMoodGrid onSelectTile={ctrl.handleSelectTile} />
      <BrowseCategoriesSection
        categories={browseCategories}
        onSelectCategory={categoryDrillDown.handleOpenCategory}
      />
    </div>
  );
}

export interface VoiceSearchStatusSnapshot {
  enabled: boolean;
  available: boolean;
  state: string;
  reason?: string | null;
  engine?: string | null;
}

export interface VoiceSearchStatePayload {
  state?: string;
  source?: string;
  action?: string;
  query?: string;
  fallback?: boolean;
  reason?: string;
  error?: string;
}

export interface VoiceSearchLevelPayload {
  level?: number;
}
