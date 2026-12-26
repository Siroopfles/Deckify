import { FC, useEffect, useMemo, useRef, useState } from "react";
import { toaster } from "@decky/api";
import { Focusable } from "@decky/ui";
import { FaMagic, FaPlay, FaThumbtack } from "react-icons/fa";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { rpcClient } from "../../core/rpcClient";
import { OfflineDownloadItem, PinnedPlaylistItem, TrackItem } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { EmptyStateBox } from "../../shared/components/EmptyStateBox";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { TravelModeBanner } from "../../shared/components/OfflineStatusUI";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import {
  AudioFeaturesEntry,
  AudioFilterState,
  DEFAULT_AUDIO_FILTER,
  TrackFilterSortBar,
  TrackSortDir,
  TrackSortField,
  extractTrackId,
  filterAndSortTracks,
  getSessionTrackSort,
  isAudioFilterActive,
  setSessionTrackSort,
} from "../../shared/components/TrackFilterSortBar";
import { TrackRowItem } from "../../shared/components/TrackRowItem";
import { VirtualList } from "../../shared/components/VirtualList";
import { useVirtualListJump } from "../../shared/hooks/useVirtualListJump";
import { AudioFeaturesFilterModal } from "./AudioFeaturesFilterModal";

export interface LikedSongsTabProps {
  likedTracks: TrackItem[];
  likedTotal: number;
  loadingContent: boolean;
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onLoadMore: () => void;
  onToggleLike: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  isPinned?: boolean;
  onTogglePin?: (item: PinnedPlaylistItem) => void;
  travelModeEnabled?: boolean;
  onExitTravelMode?: () => void;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
  initialFocusedIndex?: number;
  onFocusedIndexChange?: (idx: number) => void;
}

function getVisibleLikedTracks(
  likedTracks: TrackItem[],
  travelModeEnabled: boolean | undefined,
  offlineDownloads: LikedSongsTabProps["offlineDownloads"],
): TrackItem[] {
  if (!travelModeEnabled) return likedTracks;
  if (offlineDownloads?.["spotify:collection:tracks"]?.offline_state === "downloaded") return likedTracks;
  return likedTracks.filter((t) => {
    const uri = t.uri || (t.id ? `spotify:track:${t.id}` : "");
    return uri ? offlineDownloads?.[uri]?.offline_state === "downloaded" : false;
  });
}

const SMART_SHUFFLE_BASE_STYLE = { padding: "8px 14px", borderRadius: 20, gap: 6, fontSize: 12, fontWeight: 600 } as const;

function getSmartShuffleStyle(active: boolean, shuffling: boolean) {
  return {
    ...SMART_SHUFFLE_BASE_STYLE,
    opacity: shuffling ? 0.6 : 1,
    border: active ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.1)",
    background: active
      ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
      : "var(--deckify-surface, rgba(255,255,255,0.06))",
    color: active ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
  };
}

function renderLikedSongsHeader({
  title,
  visibleTracks,
  totalLabel,
  isPinned,
  smartShuffleLabel,
  smartShuffleActive,
  smartShuffling,
  onPlayTrack,
  onSmartShuffle,
  onTogglePin,
}: {
  title: string;
  visibleTracks: TrackItem[];
  totalLabel: number;
  isPinned?: boolean;
  smartShuffleLabel: string;
  smartShuffleActive: boolean;
  smartShuffling: boolean;
  onPlayTrack: LikedSongsTabProps["onPlayTrack"];
  onSmartShuffle: () => void;
  onTogglePin?: LikedSongsTabProps["onTogglePin"];
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>{title}</h2>
        <span style={{ fontSize: 12, opacity: 0.6 }}>{visibleTracks.length} of {totalLabel} tracks</span>
      </div>
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {visibleTracks.length > 0 && (
          <>
            <InteractiveRow
              onClick={() => onPlayTrack("", undefined, visibleTracks.map((t) => t.uri).filter(Boolean) as string[], 0)}
              style={{ background: "var(--deckify-accent, #1DB954)", color: "#000", fontWeight: 700, padding: "8px 16px", borderRadius: 20, gap: 8 }}
            >
              <FaPlay size={11} /> Play All
            </InteractiveRow>
            <InteractiveRow
              data-testid="smart-shuffle-btn"
              onClick={() => { if (!smartShuffling) onSmartShuffle(); }}
              style={getSmartShuffleStyle(smartShuffleActive, smartShuffling)}
            >
              <FaMagic size={11} /> {smartShuffleLabel}
            </InteractiveRow>
          </>
        )}
        <InteractiveRow
          aria-label={isPinned ? "Unpin from QAM" : "Pin to QAM"}
          onClick={() => onTogglePin?.({ uri: "spotify:collection:tracks", name: "Liked Songs", type: "liked_songs", image_url: null })}
          style={{
            padding: "8px 12px",
            borderRadius: 20,
            gap: 6,
            background: isPinned ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255,255,255,0.08)",
            color: isPinned ? "var(--deckify-accent, #1DB954)" : "#fff",
          }}
        >
          <FaThumbtack size={12} />
        </InteractiveRow>
      </Focusable>
    </div>
  );
}

function LikedSongsTravelEmpty() {
  return (
    <div data-testid="travel-mode-empty" style={{ textAlign: "center", padding: "32px 16px", opacity: 0.7, fontSize: 13 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>No offline downloads yet</div>
      <div style={{ fontSize: 12, opacity: 0.75 }}>
        Switch to Official Spotify Client and select &quot;Download for Offline&quot; on any playlist, album, or podcast episode to listen without Wi-Fi.
      </div>
    </div>
  );
}

function useLikedSortState() {
  const [sortBy, setSortByState] = useState<TrackSortField>(() => getSessionTrackSort().sortBy);
  const [sortDir, setSortDirState] = useState<TrackSortDir>(() => getSessionTrackSort().sortDir);
  const setSortBy = (next: TrackSortField) => {
    setSessionTrackSort({ sortBy: next });
    setSortByState(next);
  };
  const toggleSortDir = () => {
    setSortDirState((prev) => {
      const next: TrackSortDir = prev === "asc" ? "desc" : "asc";
      setSessionTrackSort({ sortDir: next });
      return next;
    });
  };
  return { sortBy, sortDir, setSortBy, toggleSortDir };
}

const LikedSongsFilterEmpty: FC<{ onReset: () => void }> = ({ onReset }) => {
  const { t } = useTranslation();
  return (
    <div
      data-testid="track-filter-empty"
      style={{
        display: "flex", flexDirection: "column", alignItems: "center", gap: 12,
        textAlign: "center", padding: "32px 16px",
        color: "var(--deckify-text-muted, #B8BCBF)", fontSize: 14,
      }}
    >
      <span>{t("playlistFilter.emptyFiltered")}</span>
      <InteractiveRow
        data-testid="playlist-filter-empty-reset"
        onClick={onReset}
        style={{ width: "auto", minWidth: "auto", minHeight: 36, padding: "8px 16px", borderRadius: 8, background: "rgba(255,255,255,0.08)", fontSize: 12, fontWeight: 600 }}
      >
        {t("playlistFilter.resetFilters")}
      </InteractiveRow>
    </div>
  );
};

async function runLikedSmartShuffle(opts: {
  smartShuffling: boolean;
  visibleTracks: TrackItem[];
  setSmartShuffling: (v: boolean) => void;
  setSmartShuffleActive: (v: boolean) => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const { smartShuffling, visibleTracks, setSmartShuffling, setSmartShuffleActive, t } = opts;
  /* v8 ignore start -- defensive guard when smart shuffle already running or list empty */
  if (smartShuffling || visibleTracks.length === 0) return;
  /* v8 ignore stop -- end defensive guard when smart shuffle already running or list empty */
  setSmartShuffling(true);
  try {
    const uris = visibleTracks.map((tr) => tr.uri).filter((u): u is string => Boolean(u));
    const res = await rpcClient.smartShufflePlaylist("liked_songs", uris, 86400, true);
    if (res?.ok) {
      setSmartShuffleActive(true);
      toaster.toast({
        title: "Deckify",
        body: res.used_fallback ? t("smartShuffle.fallbackToast") : t("smartShuffle.activeToast"),
        duration: 3500,
      });
    }
  } catch (err) {
    console.debug("[Deckify LikedSongsTab] smart shuffle failed:", err);
  } finally {
    setSmartShuffling(false);
  }
}

function useLikedAudioFilterState(baseVisibleTracks: TrackItem[]) {
  const [query, setQuery] = useState("");
  const [audioFilter, setAudioFilter] = useState<AudioFilterState>(DEFAULT_AUDIO_FILTER);
  const [audioFilterModalOpen, setAudioFilterModalOpen] = useState(false);
  const [featuresById, setFeaturesById] = useState<Record<string, AudioFeaturesEntry>>({});
  const [featuresCachedCount, setFeaturesCachedCount] = useState(0);

  const handleOpenAudioFilter = () => {
    setAudioFilterModalOpen(true);
    const ids = baseVisibleTracks.map(extractTrackId).filter(Boolean);
    if (ids.length === 0) return;
    void rpcClient
      .getAudioFeatures(ids)
      .then((res) => {
        if (!res?.ok || !res.features || typeof res.features !== "object") return;
        const map = res.features as Record<string, AudioFeaturesEntry>;
        setFeaturesById(map);
        setFeaturesCachedCount(Number(res.cached_count ?? Object.keys(map).length));
      })
      .catch(() => {});
  };

  const handleResetFilters = () => {
    setQuery("");
    setAudioFilter(DEFAULT_AUDIO_FILTER);
  };

  return {
    query, setQuery, audioFilter, setAudioFilter,
    audioFilterModalOpen, setAudioFilterModalOpen,
    featuresById, featuresCachedCount, handleOpenAudioFilter, handleResetFilters,
  };
}

const LikedSongsListContent: FC<{
  loadingContent: boolean;
  likedTracksCount: number;
  travelModeEnabled?: boolean;
  baseVisibleTracksCount: number;
  isFilterActive: boolean;
  visibleTracks: TrackItem[];
  likedTotal: number;
  canLoadMore: boolean;
  virtualListRef: React.MutableRefObject<import("../../shared/components/VirtualList").VirtualListHandle | null>;
  focusedIndex: number;
  onFocusedIndexChange: (idx: number) => void;
  onResetFilters: () => void;
  onLoadMore: () => void;
  onPlayTrack: LikedSongsTabProps["onPlayTrack"];
  onToggleLike: LikedSongsTabProps["onToggleLike"];
  onOpenActions: LikedSongsTabProps["onOpenActions"];
  onFocusTrack: LikedSongsTabProps["onFocusTrack"];
}> = (p) => {
  const { t } = useTranslation();
  if (p.loadingContent && p.likedTracksCount === 0) return <SkeletonList count={8} />;
  if (p.travelModeEnabled && p.baseVisibleTracksCount === 0) return <LikedSongsTravelEmpty />;
  if (p.isFilterActive && p.visibleTracks.length === 0) return <LikedSongsFilterEmpty onReset={p.onResetFilters} />;
  return (
    <div>
      <VirtualList
        ref={p.virtualListRef}
        items={p.visibleTracks}
        estimateSize={56}
        overscan={6}
        height={420}
        getItemKey={(item, i) => item._rowKey ?? item.uri ?? item.id ?? i}
        focusedIndex={p.focusedIndex}
        onFocusedIndexChange={p.onFocusedIndexChange}
        emptyState={<EmptyStateBox heading={t("common.nothingHereYet")} body={t("common.emptyBody")} />}
        renderItem={(tr, idx) => (
          <TrackRowItem
            track={tr} index={idx} allTracks={p.visibleTracks}
            onPlayTrack={p.onPlayTrack} onToggleLike={p.onToggleLike}
            onOpenActions={p.onOpenActions} onFocus={p.onFocusTrack}
          />
        )}
      />
      {p.canLoadMore && (
        <InteractiveRow
          onClick={p.onLoadMore}
          style={{ marginTop: 12, justifyContent: "center", padding: "12px", background: "rgba(255,255,255,0.06)", fontWeight: 700 }}
        >
          Load More Songs ({p.likedTracksCount} / {p.likedTotal})
        </InteractiveRow>
      )}
    </div>
  );
};

export const LikedSongsTab: FC<LikedSongsTabProps> = (props) => {
  const {
    likedTracks, likedTotal, loadingContent, onPlayTrack, onLoadMore, onToggleLike,
    onOpenActions, onFocusTrack, isPinned, onTogglePin, travelModeEnabled,
    onExitTravelMode, offlineDownloads, initialFocusedIndex, onFocusedIndexChange,
  } = props;
  const { t } = useTranslation();
  const abortRef = useRef<AbortController | null>(null);
  const { sortBy, sortDir, setSortBy, toggleSortDir } = useLikedSortState();
  const [smartShuffling, setSmartShuffling] = useState(false);
  const [smartShuffleActive, setSmartShuffleActive] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    return () => controller.abort();
  }, []);

  const baseVisibleTracks = getVisibleLikedTracks(likedTracks, travelModeEnabled, offlineDownloads);
  const af = useLikedAudioFilterState(baseVisibleTracks);
  const audioActive = isAudioFilterActive(af.audioFilter);
  const isFilterActive = af.query.trim() !== "" || audioActive;
  const visibleTracks = useMemo(
    () => filterAndSortTracks(baseVisibleTracks, { query: af.query, sortBy, sortDir, audioFilter: af.audioFilter, featuresById: af.featuresById }),
    [baseVisibleTracks, af.query, sortBy, sortDir, af.audioFilter, af.featuresById],
  );
  const safeLoadMore = () => {
    const signal = abortRef.current?.signal;
    /* v8 ignore start -- defensive guard when aborted before loadMore fires */
    if (signal?.aborted) return;
    /* v8 ignore stop -- end defensive guard when aborted before loadMore fires */
    void withAbortSignal(Promise.resolve(onLoadMore()), signal).catch((err) => {
      if (!signal?.aborted && !isAbortError(err)) console.error("[Deckify LikedSongsTab] Load more error:", err);
    });
  };
  const canLoadMore = !travelModeEnabled && likedTotal > likedTracks.length;
  const { virtualListRef, focusedIndex, handleFocusedIndexChange } = useVirtualListJump({
    labels: visibleTracks.map((tr) => tr.name || ""), enabled: !loadingContent,
    initialFocusedIndex, onFocusedIndexChange, onLoadMore: canLoadMore ? safeLoadMore : undefined,
  });

  return (
    <div>
      {travelModeEnabled && <TravelModeBanner onExitTravelMode={onExitTravelMode} />}
      {renderLikedSongsHeader({
        title: t("tabs.likedSongs"), visibleTracks,
        totalLabel: travelModeEnabled ? baseVisibleTracks.length : likedTotal || likedTracks.length,
        isPinned, smartShuffleLabel: t("smartShuffle.label"), smartShuffleActive, smartShuffling, onPlayTrack,
        onSmartShuffle: () => void runLikedSmartShuffle({ smartShuffling, visibleTracks, setSmartShuffling, setSmartShuffleActive, t }),
        onTogglePin,
      })}
      <TrackFilterSortBar
        query={af.query} onQueryChange={af.setQuery} sortBy={sortBy} sortDir={sortDir}
        onSortByChange={setSortBy} onSortDirToggle={toggleSortDir}
        onOpenAudioFilter={af.handleOpenAudioFilter} audioFilterActive={audioActive} onResetAll={af.handleResetFilters}
      />
      <LikedSongsListContent
        loadingContent={loadingContent} likedTracksCount={likedTracks.length} travelModeEnabled={travelModeEnabled}
        baseVisibleTracksCount={baseVisibleTracks.length} isFilterActive={isFilterActive} visibleTracks={visibleTracks}
        likedTotal={likedTotal} canLoadMore={canLoadMore} virtualListRef={virtualListRef} focusedIndex={focusedIndex}
        onFocusedIndexChange={handleFocusedIndexChange} onResetFilters={af.handleResetFilters} onLoadMore={safeLoadMore}
        onPlayTrack={onPlayTrack} onToggleLike={onToggleLike} onOpenActions={onOpenActions} onFocusTrack={onFocusTrack}
      />
      {af.audioFilterModalOpen && (
        <AudioFeaturesFilterModal
          value={af.audioFilter} cachedCount={af.featuresCachedCount} totalCount={baseVisibleTracks.length}
          onApply={af.setAudioFilter} onClose={() => af.setAudioFilterModalOpen(false)}
        />
      )}
    </div>
  );
};
