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
        <span style={{ fontSize: 12, opacity: 0.6 }}>
          {visibleTracks.length} of {totalLabel} tracks
        </span>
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
              onClick={() => {
                if (!smartShuffling) onSmartShuffle();
              }}
              style={{
                padding: "8px 14px",
                borderRadius: 20,
                gap: 6,
                fontSize: 12,
                fontWeight: 600,
                opacity: smartShuffling ? 0.6 : 1,
                border: smartShuffleActive
                  ? "1px solid var(--deckify-accent, #1DB954)"
                  : "1px solid rgba(255,255,255,0.1)",
                background: smartShuffleActive
                  ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
                  : "var(--deckify-surface, rgba(255,255,255,0.06))",
                color: smartShuffleActive ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
              }}
            >
              <FaMagic size={11} /> {smartShuffleLabel}
            </InteractiveRow>
          </>
        )}
        <InteractiveRow
          aria-label={isPinned ? "Unpin from QAM" : "Pin to QAM"}
          onClick={() =>
            onTogglePin?.({ uri: "spotify:collection:tracks", name: "Liked Songs", type: "liked_songs", image_url: null })
          }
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

export const LikedSongsTab: FC<LikedSongsTabProps> = (props) => {
  const {
    likedTracks, likedTotal, loadingContent, onPlayTrack, onLoadMore, onToggleLike,
    onOpenActions, onFocusTrack, isPinned, onTogglePin, travelModeEnabled,
    onExitTravelMode, offlineDownloads, initialFocusedIndex, onFocusedIndexChange,
  } = props;
  const { t } = useTranslation();
  const abortRef = useRef<AbortController | null>(null);
  const [query, setQuery] = useState("");
  const [sortBy, setSortByState] = useState<TrackSortField>(() => getSessionTrackSort().sortBy);
  const [sortDir, setSortDirState] = useState<TrackSortDir>(() => getSessionTrackSort().sortDir);
  const [audioFilter, setAudioFilter] = useState<AudioFilterState>(DEFAULT_AUDIO_FILTER);
  const [audioFilterModalOpen, setAudioFilterModalOpen] = useState(false);
  const [featuresById, setFeaturesById] = useState<Record<string, AudioFeaturesEntry>>({});
  const [featuresCachedCount, setFeaturesCachedCount] = useState(0);
  const [smartShuffling, setSmartShuffling] = useState(false);
  const [smartShuffleActive, setSmartShuffleActive] = useState(false);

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

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    return () => controller.abort();
  }, []);

  const safeLoadMore = () => {
    const signal = abortRef.current?.signal;
    if (signal?.aborted) return;
    void withAbortSignal(Promise.resolve(onLoadMore()), signal).catch((err) => {
      if (!signal?.aborted && !isAbortError(err)) {
        console.error("[Deckify LikedSongsTab] Load more error:", err);
      }
    });
  };

  const baseVisibleTracks = getVisibleLikedTracks(likedTracks, travelModeEnabled, offlineDownloads);
  const audioActive = isAudioFilterActive(audioFilter);
  const isFilterActive = query.trim() !== "" || audioActive;
  const visibleTracks = useMemo(
    () =>
      filterAndSortTracks(baseVisibleTracks, {
        query,
        sortBy,
        sortDir,
        audioFilter,
        featuresById,
      }),
    [baseVisibleTracks, query, sortBy, sortDir, audioFilter, featuresById],
  );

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
      .catch(() => {
        // Graceful degradation per D-09
      });
  };

  const handleResetFilters = () => {
    setQuery("");
    setAudioFilter(DEFAULT_AUDIO_FILTER);
  };

  const handleSmartShuffle = async () => {
    if (smartShuffling || visibleTracks.length === 0) return;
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
  };

  const canLoadMore = !travelModeEnabled && likedTotal > likedTracks.length;
  const { virtualListRef, focusedIndex, handleFocusedIndexChange } = useVirtualListJump({
    labels: visibleTracks.map((tr) => tr.name || ""),
    enabled: !loadingContent,
    initialFocusedIndex,
    onFocusedIndexChange,
    onLoadMore: canLoadMore ? safeLoadMore : undefined,
  });

  return (
    <div>
      {travelModeEnabled && <TravelModeBanner onExitTravelMode={onExitTravelMode} />}
      {renderLikedSongsHeader({
        title: t("tabs.likedSongs"),
        visibleTracks,
        totalLabel: travelModeEnabled ? baseVisibleTracks.length : likedTotal || likedTracks.length,
        isPinned,
        smartShuffleLabel: t("smartShuffle.label"),
        smartShuffleActive,
        smartShuffling,
        onPlayTrack,
        onSmartShuffle: () => void handleSmartShuffle(),
        onTogglePin,
      })}
      <TrackFilterSortBar
        query={query}
        onQueryChange={setQuery}
        sortBy={sortBy}
        sortDir={sortDir}
        onSortByChange={setSortBy}
        onSortDirToggle={toggleSortDir}
        onOpenAudioFilter={handleOpenAudioFilter}
        audioFilterActive={audioActive}
        onResetAll={handleResetFilters}
      />
      {loadingContent && likedTracks.length === 0 ? (
        <SkeletonList count={8} />
      ) : travelModeEnabled && baseVisibleTracks.length === 0 ? (
        <LikedSongsTravelEmpty />
      ) : isFilterActive && visibleTracks.length === 0 ? (
        <div
          data-testid="track-filter-empty"
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
            textAlign: "center",
            padding: "32px 16px",
            color: "var(--deckify-text-muted, #B8BCBF)",
            fontSize: 14,
          }}
        >
          <span>{t("playlistFilter.emptyFiltered")}</span>
          <InteractiveRow
            data-testid="playlist-filter-empty-reset"
            onClick={handleResetFilters}
            style={{ width: "auto", minWidth: "auto", minHeight: 36, padding: "8px 16px", borderRadius: 8, background: "rgba(255,255,255,0.08)", fontSize: 12, fontWeight: 600 }}
          >
            {t("playlistFilter.resetFilters")}
          </InteractiveRow>
        </div>
      ) : (
        <div>
          <VirtualList
            ref={virtualListRef}
            items={visibleTracks}
            estimateSize={56}
            overscan={6}
            height={420}
            getItemKey={(item, i) => item._rowKey ?? item.uri ?? item.id ?? i}
            focusedIndex={focusedIndex}
            onFocusedIndexChange={handleFocusedIndexChange}
            emptyState={<EmptyStateBox heading={t("common.nothingHereYet")} body={t("common.emptyBody")} />}
            renderItem={(tr, idx) => (
              <TrackRowItem
                track={tr} index={idx} allTracks={visibleTracks}
                onPlayTrack={onPlayTrack} onToggleLike={onToggleLike}
                onOpenActions={onOpenActions} onFocus={onFocusTrack}
              />
            )}
          />
          {canLoadMore && (
            <InteractiveRow
              onClick={safeLoadMore}
              style={{ marginTop: 12, justifyContent: "center", padding: "12px", background: "rgba(255,255,255,0.06)", fontWeight: 700 }}
            >
              Load More Songs ({likedTracks.length} / {likedTotal})
            </InteractiveRow>
          )}
        </div>
      )}
      {audioFilterModalOpen && (
        <AudioFeaturesFilterModal
          value={audioFilter}
          cachedCount={featuresCachedCount}
          totalCount={baseVisibleTracks.length}
          onApply={setAudioFilter}
          onClose={() => setAudioFilterModalOpen(false)}
        />
      )}
    </div>
  );
};
