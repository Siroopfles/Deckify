import { FC, RefObject, useEffect, useRef } from "react";
import { Focusable } from "@decky/ui";
import { FaBroadcastTower, FaCompactDisc, FaPlay, FaThumbtack } from "react-icons/fa";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { AlbumItem, OfflineDownloadItem, PinnedPlaylistItem, TrackItem } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { EmptyStateBox } from "../../shared/components/EmptyStateBox";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import {
  OfflineBadge,
  OfflineDownloadButton,
  OfflineProgressBar,
  OfflineTogglePayload,
  TravelModeBanner,
  getItemOfflineInfo,
} from "../../shared/components/OfflineStatusUI";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { TrackRowItem } from "../../shared/components/TrackRowItem";
import { VirtualList, VirtualListHandle } from "../../shared/components/VirtualList";
import { useVirtualListJump } from "../../shared/hooks/useVirtualListJump";

export interface AlbumsTabProps {
  savedAlbums: AlbumItem[];
  activeAlbum: AlbumItem | null;
  albumTracks: TrackItem[];
  loadingContent: boolean;
  onOpenAlbum: (album: AlbumItem) => void;
  onCloseAlbum: () => void;
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onToggleLike: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  pinnedUris?: Set<string>;
  onTogglePin?: (item: PinnedPlaylistItem) => void;
  onFocusCollection?: (item: PinnedPlaylistItem | null) => void;
  onStartAlbumRadio?: (album: AlbumItem) => void;
  travelModeEnabled?: boolean;
  onExitTravelMode?: () => void;
  offlineDownloads?: Record<string, OfflineDownloadItem>;
  onToggleOfflineDownload?: (item: OfflineTogglePayload) => void;
  initialFocusedIndex?: number;
  onFocusedIndexChange?: (idx: number) => void;
}

function TravelModeEmptyNotice() {
  return (
    <div data-testid="travel-mode-empty" style={{ textAlign: "center", padding: "32px 16px", opacity: 0.7, fontSize: 13 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>No offline downloads yet</div>
      <div style={{ fontSize: 12, opacity: 0.75 }}>
        Switch to Official Spotify Client and select &quot;Download for Offline&quot; on any playlist, album, or podcast episode to listen without Wi-Fi.
      </div>
    </div>
  );
}

function renderAlbumListRow({
  alb,
  offlineDownloads,
  pinnedUris,
  onOpenAlbum,
  onFocusCollection,
}: {
  alb: AlbumItem;
  offlineDownloads?: AlbumsTabProps["offlineDownloads"];
  pinnedUris?: AlbumsTabProps["pinnedUris"];
  onOpenAlbum: AlbumsTabProps["onOpenAlbum"];
  onFocusCollection?: AlbumsTabProps["onFocusCollection"];
}) {
  const offlineInfo = getItemOfflineInfo(alb, offlineDownloads);
  return (
    <InteractiveRow
      data-deckify-list-item="true"
      /* v8 ignore start -- defensive fallback for missing album name */
      data-deckify-label={alb.name || ""}
      /* v8 ignore stop -- end defensive fallback for missing album name */
      onClick={() => onOpenAlbum(alb)}
      onFocus={() =>
        onFocusCollection?.({ uri: alb.uri, name: alb.name, type: "album", image_url: alb.image_url })
      }
      style={{ gap: 12 }}
    >
      {alb.image_url ? (
        <DeckifyImage src={alb.image_url} width={38} height={38} style={{ borderRadius: 4, flexShrink: 0 }} />
      ) : (
        <FaCompactDisc size={20} color="#888" style={{ flexShrink: 0 }} />
      )}
      <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
        <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {alb.name}
        </div>
        <div style={{ fontSize: 11, opacity: 0.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {alb.artist} · {alb.track_count || 0} tracks
        </div>
      </div>
      <OfflineBadge state={offlineInfo.state} progress={offlineInfo.progress} />
      {pinnedUris?.has(alb.uri) && (
        <FaThumbtack size={12} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} title="Pinned to QAM" />
      )}
    </InteractiveRow>
  );
}

function makeSafeAlbumRadio(
  controllerRef: RefObject<AbortController | null>,
  onStartAlbumRadio?: (album: AlbumItem) => unknown,
) {
  if (!onStartAlbumRadio) return undefined;
  return (album: AlbumItem) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    void withAbortSignal(Promise.resolve(onStartAlbumRadio(album)), controller.signal).catch((err) => {
      if (!controller.signal.aborted && !isAbortError(err)) {
        console.error("[Deckify AlbumsTab] Album radio error:", err);
      }
    });
  };
}

export const AlbumsTab: FC<AlbumsTabProps> = (props) => {
  const {
    savedAlbums, activeAlbum, albumTracks, loadingContent, onOpenAlbum, onCloseAlbum,
    onPlayTrack, onToggleLike, onOpenActions, onFocusTrack, pinnedUris, onTogglePin,
    onFocusCollection, onStartAlbumRadio, travelModeEnabled, onExitTravelMode,
    offlineDownloads, onToggleOfflineDownload, initialFocusedIndex, onFocusedIndexChange,
  } = props;
  const { t } = useTranslation();
  const albumRadioControllerRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      albumRadioControllerRef.current?.abort();
      albumRadioControllerRef.current = null;
    };
  }, []);
  const visibleAlbums = travelModeEnabled
    ? savedAlbums.filter((alb) => getItemOfflineInfo(alb, offlineDownloads).state === "downloaded")
    : savedAlbums;
  const albumsJump = useVirtualListJump({
    /* v8 ignore start -- defensive fallback for missing album name */
    labels: visibleAlbums.map((alb) => alb.name || ""),
    /* v8 ignore stop -- end defensive fallback for missing album name */
    enabled: !activeAlbum && !loadingContent,
    initialFocusedIndex,
    onFocusedIndexChange,
  });
  const tracksJump = useVirtualListJump({
    /* v8 ignore start -- defensive fallback for missing track name */
    labels: albumTracks.map((tr) => tr.name || ""),
    /* v8 ignore stop -- end defensive fallback for missing track name */
    enabled: Boolean(activeAlbum) && !loadingContent,
  });

  if (activeAlbum) {
    return (
      <div>
        {travelModeEnabled && <TravelModeBanner onExitTravelMode={onExitTravelMode} />}
        {renderAlbumDetail({
          activeAlbum, albumTracks, loadingContent, onCloseAlbum, onPlayTrack, onToggleLike,
          onOpenActions, onFocusTrack, pinnedUris, onTogglePin,
          onStartAlbumRadio: makeSafeAlbumRadio(albumRadioControllerRef, onStartAlbumRadio),
          offlineDownloads, onToggleOfflineDownload,
          tracksListRef: tracksJump.virtualListRef,
          tracksFocusedIndex: tracksJump.focusedIndex,
          onTracksFocusedIndexChange: tracksJump.handleFocusedIndexChange,
          emptyHeading: t("common.nothingHereYet"),
          emptyBody: t("common.emptyBody"),
        })}
      </div>
    );
  }

  return (
    <div>
      {travelModeEnabled && <TravelModeBanner onExitTravelMode={onExitTravelMode} />}
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 16 }}>{t("tabs.albums")}</h2>
        {loadingContent && savedAlbums.length === 0 ? (
          <SkeletonList count={8} />
        ) : travelModeEnabled && visibleAlbums.length === 0 ? (
          <TravelModeEmptyNotice />
        ) : (
          <VirtualList
            ref={albumsJump.virtualListRef}
            items={visibleAlbums}
            estimateSize={56}
            overscan={6}
            height={420}
            /* v8 ignore start -- defensive key fallback when uri and id are absent */
            getItemKey={(alb, i) => alb.uri ?? alb.id ?? i}
            /* v8 ignore stop -- end defensive key fallback when uri and id are absent */
            focusedIndex={albumsJump.focusedIndex}
            onFocusedIndexChange={albumsJump.handleFocusedIndexChange}
            emptyState={<EmptyStateBox heading={t("common.nothingHereYet")} body={t("common.emptyBody")} />}
            renderItem={(alb) => renderAlbumListRow({
              alb,
              offlineDownloads,
              pinnedUris,
              onOpenAlbum,
              onFocusCollection,
            })}
          />
        )}
      </div>
    </div>
  );
};

function renderAlbumHeader({
  activeAlbum,
  onCloseAlbum,
  onPlayTrack,
  pinnedUris,
  onTogglePin,
  onStartAlbumRadio,
  offlineDownloads,
  onToggleOfflineDownload,
}: Pick<
  AlbumsTabProps,
  "onCloseAlbum" | "onPlayTrack" | "pinnedUris" | "onTogglePin" | "onStartAlbumRadio" | "offlineDownloads" | "onToggleOfflineDownload"
> & { activeAlbum: AlbumItem }) {
  const isPinned = Boolean(pinnedUris?.has(activeAlbum.uri));
  const offlineInfo = getItemOfflineInfo(activeAlbum, offlineDownloads);
  return (
    <div>
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16, flexWrap: "wrap" }}>
        <InteractiveRow onClick={onCloseAlbum} style={{ minHeight: 36, padding: "4px 16px", fontSize: 12, flexShrink: 0 }}>
          ← Back (B)
        </InteractiveRow>
        <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
              {activeAlbum.name}
            </h2>
            <OfflineBadge state={offlineInfo.state} progress={offlineInfo.progress} />
          </div>
          <span style={{ fontSize: 12, opacity: 0.6, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {activeAlbum.artist}
          </span>
        </div>
        <InteractiveRow
          onClick={() => onPlayTrack("", activeAlbum.uri)}
          style={{ marginLeft: "auto", background: "var(--deckify-accent, #1DB954)", color: "#000", fontWeight: 700, padding: "8px 16px", borderRadius: 20, gap: 8, flexShrink: 0 }}
        >
          <FaPlay size={11} /> Play Album
        </InteractiveRow>
        {onToggleOfflineDownload && (
          <OfflineDownloadButton
            state={offlineInfo.state}
            progress={offlineInfo.progress}
            onClick={() =>
              onToggleOfflineDownload({
                uri: activeAlbum.uri,
                name: activeAlbum.name,
                type: "album",
                image_url: activeAlbum.image_url,
                isDownloaded: offlineInfo.state === "downloaded",
              })
            }
          />
        )}
        {onStartAlbumRadio && (
          <InteractiveRow
            onClick={() => onStartAlbumRadio(activeAlbum)}
            style={{ background: "rgba(255,255,255,0.08)", color: "#fff", fontWeight: 700, padding: "8px 16px", borderRadius: 20, gap: 6, flexShrink: 0 }}
          >
            <FaBroadcastTower size={12} /> Album Radio
          </InteractiveRow>
        )}
        <InteractiveRow
          aria-label={isPinned ? "Unpin from QAM" : "Pin to QAM"}
          onClick={() => onTogglePin?.({ uri: activeAlbum.uri, name: activeAlbum.name, type: "album", image_url: activeAlbum.image_url })}
          style={{
            padding: "8px 12px", borderRadius: 20, gap: 6, flexShrink: 0,
            background: isPinned ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255,255,255,0.08)",
            color: isPinned ? "var(--deckify-accent, #1DB954)" : "#fff",
          }}
        >
          <FaThumbtack size={12} />
        </InteractiveRow>
      </Focusable>
      {offlineInfo.state === "downloading" && <OfflineProgressBar progress={offlineInfo.progress} />}
    </div>
  );
}

function renderAlbumDetail({
  activeAlbum,
  albumTracks,
  loadingContent,
  onCloseAlbum,
  onPlayTrack,
  onToggleLike,
  onOpenActions,
  onFocusTrack,
  pinnedUris,
  onTogglePin,
  onStartAlbumRadio,
  offlineDownloads,
  onToggleOfflineDownload,
  tracksListRef,
  tracksFocusedIndex,
  onTracksFocusedIndexChange,
  emptyHeading,
  emptyBody,
}: Omit<AlbumsTabProps, "savedAlbums" | "onOpenAlbum" | "onFocusCollection" | "activeAlbum"> & {
  activeAlbum: AlbumItem;
  tracksListRef: RefObject<VirtualListHandle | null>;
  tracksFocusedIndex: number;
  onTracksFocusedIndexChange: (idx: number) => void;
  emptyHeading: string;
  emptyBody: string;
}) {
  return (
    <div>
      {renderAlbumHeader({
        activeAlbum,
        onCloseAlbum,
        onPlayTrack,
        pinnedUris,
        onTogglePin,
        onStartAlbumRadio,
        offlineDownloads,
        onToggleOfflineDownload,
      })}
      {loadingContent && albumTracks.length === 0 ? (
        <SkeletonList count={8} />
      ) : albumTracks.length === 0 ? (
        <EmptyStateBox heading={emptyHeading} body={emptyBody} />
      ) : (
        <VirtualList
          ref={tracksListRef}
          items={albumTracks}
          estimateSize={56}
          overscan={6}
          height={400}
          getItemKey={(tr, i) => tr._rowKey ?? tr.uri ?? tr.id ?? i}
          focusedIndex={tracksFocusedIndex}
          onFocusedIndexChange={onTracksFocusedIndexChange}
          renderItem={(tr, idx) => (
            <TrackRowItem
              track={tr}
              index={idx}
              contextUri={activeAlbum.uri}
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
}
