import { FC } from "react";
import { Focusable } from "@decky/ui";
import { FaBroadcastTower, FaUser } from "react-icons/fa";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { AlbumItem, ArtistItem, TrackItem } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { EmptyStateBox } from "../../shared/components/EmptyStateBox";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { TrackRowItem } from "../../shared/components/TrackRowItem";
import { VirtualList } from "../../shared/components/VirtualList";
import { useVirtualListJump } from "../../shared/hooks/useVirtualListJump";

export interface ArtistsTabProps {
  followedArtists: ArtistItem[];
  activeArtist: ArtistItem | null;
  artistTopTracks: TrackItem[];
  artistAlbums: AlbumItem[];
  artistAllTracks?: TrackItem[];
  hasMoreAllTracks?: boolean;
  loadingAllTracks?: boolean;
  loadingContent: boolean;
  onOpenArtist: (artist: ArtistItem) => void;
  onCloseArtist: () => void;
  onOpenAlbum: (album: AlbumItem) => void;
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onToggleLike: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  onLoadMoreArtistTracks?: () => void;
  onStartArtistRadio?: (artist: ArtistItem) => void;
  initialFocusedIndex?: number;
  onFocusedIndexChange?: (idx: number) => void;
}

export const ArtistsTab: FC<ArtistsTabProps> = (props) => {
  const {
    followedArtists,
    activeArtist,
    loadingContent,
    onOpenArtist,
    onLoadMoreArtistTracks,
    onStartArtistRadio,
    initialFocusedIndex,
    onFocusedIndexChange,
  } = props;
  const { t } = useTranslation();
  const artistsJump = useVirtualListJump({
    labels: followedArtists.map((art) => art.name || ""),
    enabled: !activeArtist && !loadingContent,
    sortedAz: true,
    initialFocusedIndex,
    onFocusedIndexChange,
  });
  let activeController: AbortController | null = null;

  const safeLoadMoreArtistTracks = onLoadMoreArtistTracks
    ? () => {
        activeController?.abort();
        const controller = new AbortController();
        activeController = controller;
        void withAbortSignal(Promise.resolve(onLoadMoreArtistTracks()), controller.signal).catch((err) => {
          if (!controller.signal.aborted && !isAbortError(err)) {
            console.error("[Deckify ArtistsTab] Load more tracks error:", err);
          }
        });
      }
    : undefined;

  const safeStartArtistRadio = onStartArtistRadio
    ? (artist: ArtistItem) => {
        activeController?.abort();
        const controller = new AbortController();
        activeController = controller;
        void withAbortSignal(Promise.resolve(onStartArtistRadio(artist)), controller.signal).catch((err) => {
          if (!controller.signal.aborted && !isAbortError(err)) {
            console.error("[Deckify ArtistsTab] Artist radio error:", err);
          }
        });
      }
    : undefined;

  if (!activeArtist) {
    return (
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 16 }}>Followed Artists</h2>
        {loadingContent && followedArtists.length === 0 ? (
          <SkeletonList count={8} />
        ) : (
          <VirtualList
            ref={artistsJump.virtualListRef}
            items={followedArtists}
            estimateSize={56}
            overscan={6}
            height={420}
            getItemKey={(art, i) => art.id ?? i}
            focusedIndex={artistsJump.focusedIndex}
            onFocusedIndexChange={artistsJump.handleFocusedIndexChange}
            emptyState={<EmptyStateBox heading={t("common.nothingHereYet")} body={t("common.emptyBody")} />}
            renderItem={(art) => (
              <InteractiveRow
                data-deckify-list-item="true"
                data-deckify-label={art.name || ""}
                onClick={() => onOpenArtist(art)}
                style={{ gap: 12 }}
              >
                {art.image_url ? (
                  <DeckifyImage src={art.image_url} width={38} height={38} style={{ borderRadius: "50%" }} />
                ) : (
                  <FaUser size={20} color="#888" />
                )}
                <span style={{ fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {art.name}
                </span>
              </InteractiveRow>
            )}
          />
        )}
      </div>
    );
  }

  return renderArtistDetail({
    ...props,
    activeArtist,
    onLoadMoreArtistTracks: safeLoadMoreArtistTracks,
    onStartArtistRadio: safeStartArtistRadio,
    emptyHeading: t("common.nothingHereYet"),
    emptyBody: t("common.emptyBody"),
  });
};

function renderArtistHeader({
  activeArtist,
  onCloseArtist,
  onStartArtistRadio,
}: {
  activeArtist: ArtistItem;
  onCloseArtist: () => void;
  onStartArtistRadio?: (artist: ArtistItem) => void;
}) {
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 16, flexWrap: "wrap" }}
    >
      <InteractiveRow onClick={onCloseArtist} style={{ minHeight: 36, padding: "4px 16px", fontSize: 12 }}>
        ← Back (B)
      </InteractiveRow>
      {activeArtist.image_url && (
        <DeckifyImage src={activeArtist.image_url} width={42} height={42} style={{ borderRadius: "50%", flexShrink: 0 }} />
      )}
      <h2
        style={{
          fontSize: 20,
          fontWeight: 700,
          margin: 0,
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {activeArtist.name}
      </h2>
      {onStartArtistRadio && (
        <InteractiveRow
          onClick={() => onStartArtistRadio(activeArtist)}
          style={{
            marginLeft: "auto",
            background: "var(--deckify-accent, #1DB954)",
            color: "#000",
            fontWeight: 700,
            padding: "8px 16px",
            borderRadius: 20,
            gap: 8,
            flexShrink: 0,
          }}
        >
          <FaBroadcastTower size={12} /> Start Artist Radio
        </InteractiveRow>
      )}
    </Focusable>
  );
}

function renderArtistDetail({
  activeArtist,
  artistTopTracks,
  artistAlbums,
  artistAllTracks = [],
  hasMoreAllTracks = false,
  loadingAllTracks = false,
  loadingContent,
  onCloseArtist,
  onOpenAlbum,
  onPlayTrack,
  onToggleLike,
  onOpenActions,
  onFocusTrack,
  onLoadMoreArtistTracks,
  onStartArtistRadio,
  emptyHeading,
  emptyBody,
}: Omit<ArtistsTabProps, "activeArtist"> & {
  activeArtist: ArtistItem;
  emptyHeading: string;
  emptyBody: string;
}) {
  return (
    <div>
      {renderArtistHeader({ activeArtist, onCloseArtist, onStartArtistRadio })}

      <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 10 }}>
        Top Tracks
      </h3>
      {loadingContent && artistTopTracks.length === 0 ? (
        <SkeletonList count={4} />
      ) : artistTopTracks.length === 0 ? (
        <EmptyStateBox heading={emptyHeading} body={emptyBody} />
      ) : (
        <VirtualList
          items={artistTopTracks}
          estimateSize={56}
          overscan={6}
          height={Math.min(280, Math.max(120, artistTopTracks.length * 56))}
          getItemKey={(tr, i) => tr._rowKey ?? tr.uri ?? tr.id ?? i}
          renderItem={(tr, idx) => (
            <TrackRowItem
              track={tr}
              index={idx}
              allTracks={artistTopTracks}
              onPlayTrack={onPlayTrack}
              onToggleLike={onToggleLike}
              onOpenActions={onOpenActions}
              onFocus={onFocusTrack}
            />
          )}
        />
      )}

      <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 10 }}>
        Albums & Singles
      </h3>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {artistAlbums.map((alb) => (
          <InteractiveRow
            key={alb.id}
            data-deckify-list-item="true"
            data-deckify-label={alb.name || ""}
            onClick={() => onOpenAlbum(alb)}
            style={{ gap: 10 }}
          >
            {alb.image_url && <DeckifyImage src={alb.image_url} width={30} height={30} style={{ borderRadius: 4 }} />}
            <span style={{ fontSize: 14, fontWeight: 700 }}>{alb.name}</span>
          </InteractiveRow>
        ))}
      </Focusable>

      {renderArtistAllTracks({
        artistAllTracks,
        hasMoreAllTracks,
        loadingAllTracks,
        loadingContent,
        onPlayTrack,
        onToggleLike,
        onOpenActions,
        onFocusTrack,
        onLoadMoreArtistTracks,
        emptyHeading,
        emptyBody,
      })}
    </div>
  );
}

function renderArtistAllTracks({
  artistAllTracks,
  hasMoreAllTracks,
  loadingAllTracks,
  loadingContent,
  onPlayTrack,
  onToggleLike,
  onOpenActions,
  onFocusTrack,
  onLoadMoreArtistTracks,
  emptyHeading,
  emptyBody,
}: {
  artistAllTracks: TrackItem[];
  hasMoreAllTracks: boolean;
  loadingAllTracks: boolean;
  loadingContent: boolean;
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onToggleLike: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onFocusTrack?: (track: TrackItem) => void;
  onLoadMoreArtistTracks?: () => void;
  emptyHeading: string;
  emptyBody: string;
}) {
  return (
    <div style={{ marginTop: 24 }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 10 }}>
        All Tracks
      </h3>
      {loadingContent && artistAllTracks.length === 0 ? (
        <SkeletonList count={6} />
      ) : artistAllTracks.length === 0 && !loadingAllTracks ? (
        <EmptyStateBox heading={emptyHeading} body={emptyBody} />
      ) : (
        <div>
          <VirtualList
            items={artistAllTracks}
            estimateSize={56}
            overscan={6}
            height={360}
            getItemKey={(tr, i) => tr._rowKey ?? tr.uri ?? tr.id ?? `all-${i}`}
            renderItem={(tr, idx) => (
              <TrackRowItem
                track={tr}
                index={idx}
                allTracks={artistAllTracks}
                onPlayTrack={onPlayTrack}
                onToggleLike={onToggleLike}
                onOpenActions={onOpenActions}
                onFocus={onFocusTrack}
              />
            )}
          />
          {hasMoreAllTracks && onLoadMoreArtistTracks && (
            <InteractiveRow
              onClick={onLoadMoreArtistTracks}
              style={{ minHeight: 44, justifyContent: "center", marginTop: 8, fontWeight: 700, fontSize: 12 }}
            >
              <span>{loadingAllTracks ? "Loading more tracks..." : "Load More Tracks"}</span>
            </InteractiveRow>
          )}
        </div>
      )}
    </div>
  );
}
