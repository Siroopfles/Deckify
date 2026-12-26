import { FC } from "react";
import { TrackItem } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { EmptyStateBox } from "../../shared/components/EmptyStateBox";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { TrackRowItem } from "../../shared/components/TrackRowItem";
import { VirtualList } from "../../shared/components/VirtualList";
import { useVirtualListJump } from "../../shared/hooks/useVirtualListJump";

export interface RecentTabProps {
  recentlyPlayed: TrackItem[];
  loadingContent: boolean;
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onToggleLike: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  initialFocusedIndex?: number;
  onFocusedIndexChange?: (idx: number) => void;
}

export const RecentTab: FC<RecentTabProps> = ({
  recentlyPlayed,
  loadingContent,
  onPlayTrack,
  onToggleLike,
  onOpenActions,
  onFocusTrack,
  initialFocusedIndex,
  onFocusedIndexChange,
}) => {
  const { t } = useTranslation();
  const { virtualListRef, focusedIndex, handleFocusedIndexChange } = useVirtualListJump({
    /* v8 ignore start -- defensive fallback for missing track name */
    labels: recentlyPlayed.map((tr) => tr.name || ""),
    /* v8 ignore stop -- end defensive fallback for missing track name */
    enabled: !loadingContent,
    initialFocusedIndex,
    onFocusedIndexChange,
  });

  return (
    <div>
      <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 16 }}>{t("tabs.recent")}</h2>
      {loadingContent && recentlyPlayed.length === 0 ? (
        <SkeletonList count={6} />
      ) : (
        <VirtualList
          ref={virtualListRef}
          items={recentlyPlayed}
          estimateSize={56}
          overscan={6}
          height={420}
          getItemKey={(item, i) => item._rowKey ?? item.uri ?? item.id ?? i}
          focusedIndex={focusedIndex}
          onFocusedIndexChange={handleFocusedIndexChange}
          emptyState={<EmptyStateBox heading={t("common.nothingHereYet")} body={t("common.emptyBody")} />}
          renderItem={(tr, idx) => (
            <TrackRowItem
              track={tr}
              index={idx}
              allTracks={recentlyPlayed}
              onPlayTrack={onPlayTrack}
              onToggleLike={onToggleLike}
              onOpenActions={onOpenActions}
              onFocus={onFocusTrack}
            />
          )}
        />
      )}
    </div>
  );
};
