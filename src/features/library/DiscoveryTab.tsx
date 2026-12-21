import { FC, useCallback, useEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { FaCompactDisc, FaCompass, FaExclamationTriangle, FaLock, FaSync } from "react-icons/fa";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import {
  AlbumItem,
  ArtistItem,
  DiscoveryFeedResponse,
  DiscoveryMixItem,
  DiscoveryTimeRange,
  PinnedPlaylistItem,
  PlaylistItem,
  TrackItem,
} from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyPillButton, focusHalo } from "../../shared/components/InteractiveRow";
import { TravelModeBanner } from "../../shared/components/OfflineStatusUI";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { useTranslation } from "../../i18n";

const TIME_RANGES: { id: DiscoveryTimeRange; label: string }[] = [
  { id: "short_term", label: "4 Weeks" },
  { id: "medium_term", label: "6 Months" },
  { id: "long_term", label: "All Time" },
];

export function getGreetingForHour(hour: number): string {
  if (hour >= 5 && hour <= 11) return "Good morning";
  if (hour >= 12 && hour <= 17) return "Good afternoon";
  return "Good evening";
}

const HTML_ENTITY_MAP: Record<string, string> = {
  "&amp;": "&",
  "&#39;": "'",
  "&quot;": '"',
  "&lt;": "<",
  "&gt;": ">",
};

export function stripHtmlTags(text: string): string {
  if (!text) return "";
  let stripped = text;
  let prev: string;
  do {
    prev = stripped;
    stripped = stripped.replace(/<[^>]*>/g, "");
  } while (stripped !== prev);
  return stripped
    .replace(/&(amp|#39|quot|lt|gt);/g, (entity) => HTML_ENTITY_MAP[entity] ?? entity)
    .replace(/\s+/g, " ")
    .trim();
}

function scrollCardIntoView(e: { currentTarget?: EventTarget | null }): void {
  const target = e?.currentTarget as HTMLElement | null | undefined;
  target?.scrollIntoView?.({
    behavior: "smooth",
    inline: "nearest",
    block: "nearest",
  });
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string") {
    return (err as { message: string }).message || fallback;
  }
  return fallback;
}

interface DiscoveryCardProps {
  testId: string;
  imageUrl?: string | null;
  title: string;
  subtitle?: string;
  roundArtwork?: boolean;
  onActivate: () => void;
  onCardFocus: () => void;
}

const DiscoveryCard: FC<DiscoveryCardProps> = ({
  testId,
  imageUrl,
  title,
  subtitle,
  roundArtwork = false,
  onActivate,
  onCardFocus,
}) => {
  const [focused, setFocused] = useState(false);

  const handleFocus = (e: { currentTarget?: EventTarget | null }) => {
    setFocused(true);
    scrollCardIntoView(e);
    onCardFocus();
  };

  return (
    <Focusable
      noFocusRing
      data-testid={testId}
      onClick={onActivate}
      onActivate={onActivate}
      onFocus={handleFocus}
      onBlur={() => setFocused(false)}
      onGamepadFocus={handleFocus}
      onGamepadBlur={() => setFocused(false)}
      style={{
        width: 144, flexShrink: 0, padding: 8, borderRadius: 10, background: "#1C1C1C",
        cursor: "pointer", display: "flex", flexDirection: "column", gap: 8, ...focusHalo(focused),
      }}
    >
      <DeckifyImage
        src={imageUrl}
        width={128}
        height={128}
        style={{ borderRadius: roundArtwork ? "50%" : 8, objectFit: "cover", flexShrink: 0 }}
      />
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <div
          style={{
            fontSize: 13, fontWeight: 400, lineHeight: 1.5, color: "#fff",
            display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
            overflow: "hidden", textOverflow: "ellipsis", minHeight: 39,
          }}
        >
          {title}
        </div>
        {subtitle ? (
          <div
            style={{
              fontSize: 11, fontWeight: 600, lineHeight: 1.3, color: "#fff", opacity: 0.65,
              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
            }}
          >
            {subtitle}
          </div>
        ) : null}
      </div>
    </Focusable>
  );
};

interface AiDjCardProps {
  dj: DiscoveryMixItem;
  cdpActive: boolean;
  onCardFocus: () => void;
}

const AiDjCard: FC<AiDjCardProps> = ({ dj, cdpActive, onCardFocus }) => {
  const [focused, setFocused] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const djAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => djAbortRef.current?.abort(), []);

  const handleFocus = (e: { currentTarget?: EventTarget | null }) => {
    setFocused(true);
    scrollCardIntoView(e);
    onCardFocus();
  };

  const handleActivate = async () => {
    if (!cdpActive) {
      setStatusMsg("Requires Official Spotify Client");
      return;
    }
    djAbortRef.current?.abort();
    const controller = new AbortController();
    djAbortRef.current = controller;
    try {
      const res = await withAbortSignal(rpcClient.playAiDj(dj.uri), controller.signal);
      if (controller.signal.aborted) return;
      setStatusMsg(!res?.ok ? res?.error || "Failed to start AI DJ" : "Playing AI DJ");
    } catch (e: unknown) {
      if (controller.signal.aborted || isAbortError(e)) return;
      setStatusMsg(getErrorMessage(e, "Failed to start AI DJ"));
    }
  };

  const subtitle = !cdpActive
    ? "Requires Official Spotify Client"
    : statusMsg || dj.subtitle || "Play personalized AI DJ";

  return (
    <Focusable
      noFocusRing
      data-testid="discovery-card-ai-dj"
      onClick={handleActivate}
      onActivate={handleActivate}
      onFocus={handleFocus}
      onBlur={() => setFocused(false)}
      onGamepadFocus={handleFocus}
      onGamepadBlur={() => setFocused(false)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: 12,
        borderRadius: 10,
        background: "#1C1C1C",
        opacity: cdpActive ? 1 : 0.6,
        cursor: cdpActive ? "pointer" : "default",
        ...focusHalo(focused),
      }}
    >
      <DeckifyImage
        src={dj.image_url}
        width={64}
        height={64}
        style={{ borderRadius: 8, objectFit: "cover", flexShrink: 0 }}
      />
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 600, color: "#fff" }}>
          {dj.name || "Spotify AI DJ"}
        </div>
        <div style={{ fontSize: 12, fontWeight: 500, color: "#fff", opacity: 0.75 }}>
          {subtitle}
        </div>
      </div>
    </Focusable>
  );
};

const TimeRangePill: FC<{
  id: DiscoveryTimeRange;
  label: string;
  active: boolean;
  onSelect: (id: DiscoveryTimeRange) => void;
}> = ({ id, label, active, onSelect }) => {
  const [focused, setFocused] = useState(false);

  return (
    <Focusable
      noFocusRing
      data-testid={`discovery-pill-${id}`}
      onClick={() => onSelect(id)}
      onActivate={() => onSelect(id)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onGamepadFocus={() => setFocused(true)}
      onGamepadBlur={() => setFocused(false)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: 32,
        padding: "8px 16px",
        borderRadius: 16,
        background: active ? "var(--deckify-accent, #1DB954)" : "#1C1C1C",
        color: active ? "#000" : "#fff",
        fontSize: 11,
        fontWeight: 600,
        lineHeight: 1.3,
        cursor: "pointer",
        ...focusHalo(focused),
      }}
    >
      {label}
    </Focusable>
  );
};

const ReauthCard: FC<{ onReauthenticate?: () => void }> = ({ onReauthenticate }) => {
  const [focused, setFocused] = useState(false);

  return (
    <div
      data-testid="discovery-reauth-card"
      style={{
        background: "#1C1C1C",
        borderRadius: 10,
        padding: 32,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        flexWrap: "wrap",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <FaLock size={16} style={{ color: "var(--deckify-accent, #1DB954)", flexShrink: 0 }} />
        <div style={{ fontSize: 13, fontWeight: 400, lineHeight: 1.5, color: "#fff" }}>
          Re-authenticate to unlock Top Tracks &amp; Top Artists
        </div>
      </div>
      <Focusable
        noFocusRing
        data-testid="discovery-reauth-btn"
        onClick={() => onReauthenticate?.()}
        onActivate={() => onReauthenticate?.()}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onGamepadFocus={() => setFocused(true)}
        onGamepadBlur={() => setFocused(false)}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 32,
          padding: "8px 16px",
          borderRadius: 16,
          background: "var(--deckify-accent, #1DB954)",
          color: "#000",
          fontSize: 11,
          fontWeight: 600,
          lineHeight: 1.3,
          cursor: "pointer",
          flexShrink: 0,
          ...focusHalo(focused),
        }}
      >
        Re-authenticate Spotify
      </Focusable>
    </div>
  );
};

export interface DiscoveryTabProps {
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onOpenPlaylist: (pl: PlaylistItem) => void;
  onOpenAlbum: (alb: AlbumItem) => void;
  onOpenArtist: (art: ArtistItem) => void;
  onOpenActions: (track: TrackItem) => void;
  onFocusTrack: (track: TrackItem | null) => void;
  onFocusCollection: (item: PinnedPlaylistItem | null) => void;
  onReauthenticate?: () => void;
  travelModeEnabled?: boolean;
  onExitTravelMode?: () => void;
  audioBackend?: string;
}

function renderDiscoveryEmptyState({ rateLimited }: { rateLimited?: boolean }) {
  return (
    <div
      data-testid="discovery-empty-state"
      style={{
        background: "var(--deckify-surface, #1C1C1C)",
        color: "var(--deckify-text, #FFFFFF)",
        borderRadius: 10,
        padding: 32,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 600, lineHeight: 1.2 }}>
        <FaCompass size={16} style={{ color: "var(--deckify-accent, #1DB954)" }} />
        <span>{rateLimited ? "Rate limited" : "No personalized recommendations yet"}</span>
      </div>
      <div style={{ fontSize: 13, fontWeight: 400, lineHeight: 1.5, opacity: 0.8 }}>
        {rateLimited
          ? "Spotify rate limit cooldown active. Wait a moment and select Refresh Feed to try again."
          : "Play a few tracks or follow playlists on Spotify, then select Refresh Feed to populate your Discovery hub."}
      </div>
    </div>
  );
}

function renderDiscoveryMadeForYouSection({
  madeForYou,
  isFallback,
  onOpenAlbum,
  onOpenPlaylist,
  onFocusCollection,
}: {
  madeForYou: DiscoveryMixItem[];
  isFallback?: boolean;
  onOpenAlbum: DiscoveryTabProps["onOpenAlbum"];
  onOpenPlaylist: DiscoveryTabProps["onOpenPlaylist"];
  onFocusCollection: DiscoveryTabProps["onFocusCollection"];
}) {
  if (madeForYou.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div data-testid="discovery-heading-made-for-you" style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
        {isFallback ? "Jump Back In" : "Made For You"}
      </div>
      <Focusable
        flow-children="horizontal"
        data-testid="discovery-carousel-made-for-you"
        style={{ display: "flex", gap: 16, overflowX: "auto", padding: "6px 4px 10px" }}
      >
        {madeForYou.map((mix, idx) => {
          const cleanSubtitle = mix.subtitle ? stripHtmlTags(mix.subtitle) : "";
          return (
            <DiscoveryCard
              key={mix.id || mix.uri || idx}
              testId={`discovery-card-mix-${idx}`}
              imageUrl={mix.image_url}
              title={mix.name}
              subtitle={cleanSubtitle || (mix.is_album ? "Album" : "Playlist")}
              onActivate={() => {
                if (mix.is_album) {
                  onOpenAlbum({ id: mix.id, name: mix.name, artist: cleanSubtitle, image_url: mix.image_url, uri: mix.uri });
                } else {
                  onOpenPlaylist(mix);
                }
              }}
              onCardFocus={() =>
                onFocusCollection({ uri: mix.uri, name: mix.name, image_url: mix.image_url, type: mix.is_album ? "album" : "playlist" })
              }
            />
          );
        })}
      </Focusable>
    </div>
  );
}

function renderDiscoveryBlendsSection({
  blends,
  onOpenPlaylist,
  onFocusCollection,
}: {
  blends: DiscoveryMixItem[];
  onOpenPlaylist: DiscoveryTabProps["onOpenPlaylist"];
  onFocusCollection: DiscoveryTabProps["onFocusCollection"];
}) {
  if (blends.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div data-testid="discovery-heading-blends" style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
        Your Blends
      </div>
      <Focusable
        flow-children="horizontal"
        data-testid="discovery-carousel-blends"
        style={{ display: "flex", gap: 16, overflowX: "auto", padding: "6px 4px 10px" }}
      >
        {blends.map((blend, idx) => (
          <DiscoveryCard
            key={blend.id || blend.uri || idx}
            testId={`discovery-card-blend-${idx}`}
            imageUrl={blend.image_url}
            title={blend.name}
            subtitle={(blend.subtitle ? stripHtmlTags(blend.subtitle) : "") || "Blend"}
            onActivate={() => onOpenPlaylist(blend)}
            onCardFocus={() => onFocusCollection({ uri: blend.uri, name: blend.name, image_url: blend.image_url, type: "playlist" })}
          />
        ))}
      </Focusable>
    </div>
  );
}

function renderDiscoveryTopTracksSection({
  topTracks,
  needsReauth,
  onReauthenticate,
  onPlayTrack,
  onFocusTrack,
}: {
  topTracks: TrackItem[];
  needsReauth?: boolean;
  onReauthenticate: DiscoveryTabProps["onReauthenticate"];
  onPlayTrack: DiscoveryTabProps["onPlayTrack"];
  onFocusTrack: DiscoveryTabProps["onFocusTrack"];
}) {
  if (!needsReauth && topTracks.length === 0) return null;
  const allTopTrackUris = topTracks.map((t) => t.uri || "").filter(Boolean);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div data-testid="discovery-heading-top-tracks" style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
        Top Tracks
      </div>
      {needsReauth ? (
        <ReauthCard onReauthenticate={onReauthenticate} />
      ) : (
        <Focusable
          flow-children="horizontal"
          data-testid="discovery-carousel-top-tracks"
          style={{ display: "flex", gap: 16, overflowX: "auto", padding: "6px 4px 10px" }}
        >
          {topTracks.map((trk, idx) => (
            <DiscoveryCard
              key={trk.id || trk.uri || idx}
              testId={`discovery-card-track-${idx}`}
              imageUrl={trk.image_url || trk.artwork_url}
              title={trk.name || "Unknown Track"}
              subtitle={trk.artist || ""}
              onActivate={() => onPlayTrack(trk.uri || "", undefined, allTopTrackUris, idx)}
              onCardFocus={() => onFocusTrack(trk)}
            />
          ))}
        </Focusable>
      )}
    </div>
  );
}

function renderDiscoveryTopArtistsSection({
  topArtists,
  needsReauth,
  onReauthenticate,
  onOpenArtist,
  onFocusTrack,
  onFocusCollection,
}: {
  topArtists: ArtistItem[];
  needsReauth?: boolean;
  onReauthenticate: DiscoveryTabProps["onReauthenticate"];
  onOpenArtist: DiscoveryTabProps["onOpenArtist"];
  onFocusTrack: DiscoveryTabProps["onFocusTrack"];
  onFocusCollection: DiscoveryTabProps["onFocusCollection"];
}) {
  if (!needsReauth && topArtists.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div data-testid="discovery-heading-top-artists" style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
        Top Artists
      </div>
      {needsReauth ? (
        <ReauthCard onReauthenticate={onReauthenticate} />
      ) : (
        <Focusable
          flow-children="horizontal"
          data-testid="discovery-carousel-top-artists"
          style={{ display: "flex", gap: 16, overflowX: "auto", padding: "6px 4px 10px" }}
        >
          {topArtists.map((art, idx) => (
            <DiscoveryCard
              key={art.id || idx}
              testId={`discovery-card-artist-${idx}`}
              imageUrl={art.image_url}
              title={art.name}
              subtitle="Artist"
              roundArtwork
              onActivate={() => onOpenArtist(art)}
              onCardFocus={() => {
                onFocusTrack(null);
                onFocusCollection(null);
              }}
            />
          ))}
        </Focusable>
      )}
    </div>
  );
}

function renderDiscoveryNewReleasesSection({
  newReleases,
  onOpenAlbum,
  onFocusCollection,
}: {
  newReleases: AlbumItem[];
  onOpenAlbum: DiscoveryTabProps["onOpenAlbum"];
  onFocusCollection: DiscoveryTabProps["onFocusCollection"];
}) {
  if (newReleases.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div data-testid="discovery-heading-new-releases" style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
        New Releases
      </div>
      <Focusable
        flow-children="horizontal"
        data-testid="discovery-carousel-new-releases"
        style={{ display: "flex", gap: 16, overflowX: "auto", padding: "6px 4px 10px" }}
      >
        {newReleases.map((alb, idx) => (
          <DiscoveryCard
            key={alb.id || alb.uri || idx}
            testId={`discovery-card-album-${idx}`}
            imageUrl={alb.image_url}
            title={alb.name}
            subtitle={alb.artist}
            onActivate={() => onOpenAlbum(alb)}
            onCardFocus={() => onFocusCollection({ uri: alb.uri, name: alb.name, image_url: alb.image_url, type: "album" })}
          />
        ))}
      </Focusable>
    </div>
  );
}

function renderDiscoveryHeaderBar({
  greeting,
  loading,
  refreshFocused,
  onSetRefreshFocused,
  onRefresh,
  timeRange,
  onSelectRange,
}: {
  greeting: string;
  loading: boolean;
  refreshFocused: boolean;
  onSetRefreshFocused: (v: boolean) => void;
  onRefresh: () => void;
  timeRange: DiscoveryTimeRange;
  onSelectRange: (r: DiscoveryTimeRange) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <div data-testid="discovery-greeting" style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
          {greeting}
        </div>
        <Focusable
          noFocusRing
          data-testid="discovery-refresh-btn"
          onClick={() => { if (!loading) onRefresh(); }}
          onActivate={() => { if (!loading) onRefresh(); }}
          onFocus={() => onSetRefreshFocused(true)}
          onBlur={() => onSetRefreshFocused(false)}
          onGamepadFocus={() => onSetRefreshFocused(true)}
          onGamepadBlur={() => onSetRefreshFocused(false)}
          style={{
            display: "inline-flex", alignItems: "center", gap: 8, minHeight: 32, padding: "8px 16px",
            borderRadius: 16, background: "#1C1C1C", color: "#fff", fontSize: 11, fontWeight: 600,
            lineHeight: 1.3, opacity: loading ? 0.5 : 1, cursor: loading ? "default" : "pointer",
            ...focusHalo(refreshFocused),
          }}
        >
          <FaSync size={10} />
          <span>{loading ? "Refreshing..." : "Refresh Feed"}</span>
        </Focusable>
      </div>
      <Focusable flow-children="horizontal" data-testid="discovery-time-range-bar" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {TIME_RANGES.map((r) => (
          <TimeRangePill key={r.id} id={r.id} label={r.label} active={timeRange === r.id} onSelect={onSelectRange} />
        ))}
      </Focusable>
    </div>
  );
}

function useDiscoveryFeed(opts: {
  timeRange: DiscoveryTimeRange;
  travelModeEnabled: boolean | undefined;
  audioBackend: DiscoveryTabProps["audioBackend"];
  onFocusTrack: DiscoveryTabProps["onFocusTrack"];
  onFocusCollection: DiscoveryTabProps["onFocusCollection"];
}) {
  const { timeRange, travelModeEnabled, audioBackend, onFocusTrack, onFocusCollection } = opts;
  const [feed, setFeed] = useState<DiscoveryFeedResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const onFocusTrackRef = useRef(onFocusTrack);
  const onFocusCollectionRef = useRef(onFocusCollection);
  const feedAbortRef = useRef<AbortController | null>(null);
  onFocusTrackRef.current = onFocusTrack;
  onFocusCollectionRef.current = onFocusCollection;

  const loadFeed = useCallback(async (range: DiscoveryTimeRange, forceRefresh = false) => {
    feedAbortRef.current?.abort();
    const controller = new AbortController();
    feedAbortRef.current = controller;
    setLoading(true);
    try {
      const res = await withAbortSignal(rpcClient.getDiscoveryFeed(range, forceRefresh), controller.signal);
      if (!controller.signal.aborted) setFeed(res);
    } catch (e: unknown) {
      if (controller.signal.aborted || isAbortError(e)) return;
      setFeed({ ok: false, error: getErrorMessage(e, "Failed to load Discovery feed") });
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    feedAbortRef.current?.abort();
    const controller = new AbortController();
    feedAbortRef.current = controller;
    setLoading(true);
    rpcClient.getDiscoveryFeed(timeRange, false)
      .then((res) => { if (!controller.signal.aborted) setFeed(res); })
      .catch((e: unknown) => {
        if (controller.signal.aborted || isAbortError(e)) return;
        setFeed({ ok: false, error: getErrorMessage(e, "Failed to load Discovery feed") });
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => {
      controller.abort();
      onFocusTrackRef.current(null);
      onFocusCollectionRef.current(null);
    };
  }, [timeRange, travelModeEnabled, audioBackend]);

  return { feed, loading, loadFeed };
}

function feedHasItems(feed: DiscoveryFeedResponse | null): boolean {
  if (!feed) return false;
  if (feed.dj) return true;
  const lists = [feed.made_for_you, feed.blends, feed.top_tracks, feed.top_artists, feed.new_releases];
  return lists.some((list) => Array.isArray(list) && list.length > 0);
}

function renderDiscoveryAiDjSection({
  dj,
  cdpActive,
  onFocusTrack,
  onFocusCollection,
}: {
  dj: DiscoveryMixItem | null | undefined;
  cdpActive: boolean;
  onFocusTrack: DiscoveryTabProps["onFocusTrack"];
  onFocusCollection: DiscoveryTabProps["onFocusCollection"];
}) {
  if (!dj) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div data-testid="discovery-heading-ai-dj" style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
        Spotify AI DJ
      </div>
      <AiDjCard
        dj={dj}
        cdpActive={cdpActive}
        onCardFocus={() => {
          onFocusTrack(null);
          onFocusCollection(null);
        }}
      />
    </div>
  );
}

function renderDiscoveryFeedSections(feed: DiscoveryFeedResponse | null, props: DiscoveryTabProps) {
  const { onPlayTrack, onOpenPlaylist, onOpenAlbum, onOpenArtist, onFocusTrack, onFocusCollection, onReauthenticate } = props;
  const f = feed ?? ({} as DiscoveryFeedResponse);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {renderDiscoveryAiDjSection({ dj: f.dj, cdpActive: f.cdp_active !== false, onFocusTrack, onFocusCollection })}
      {renderDiscoveryMadeForYouSection({ madeForYou: f.made_for_you || [], isFallback: f.made_for_you_fallback, onOpenAlbum, onOpenPlaylist, onFocusCollection })}
      {renderDiscoveryBlendsSection({ blends: f.blends || [], onOpenPlaylist, onFocusCollection })}
      {renderDiscoveryTopTracksSection({ topTracks: f.top_tracks || [], needsReauth: f.needs_reauth, onReauthenticate, onPlayTrack, onFocusTrack })}
      {renderDiscoveryTopArtistsSection({ topArtists: f.top_artists || [], needsReauth: f.needs_reauth, onReauthenticate, onOpenArtist, onFocusTrack, onFocusCollection })}
      {renderDiscoveryNewReleasesSection({ newReleases: f.new_releases || [], onOpenAlbum, onFocusCollection })}
    </div>
  );
}

interface NewDropRelease {
  id?: string;
  uri?: string;
  name?: string;
  artist?: string;
  album_type?: string;
  release_date?: string;
  image_url?: string | null;
}

interface NewDropsScanStatus {
  scanning?: boolean;
  checked?: number;
  total?: number;
  rate_limited?: boolean;
}

function useNewDrops() {
  const [releases, setReleases] = useState<NewDropRelease[]>([]);
  const [status, setStatus] = useState<NewDropsScanStatus>({ scanning: false, checked: 0, total: 0, rate_limited: false });
  const [loading, setLoading] = useState(true);
  const [errorCached, setErrorCached] = useState(false);

  const fetchDrops = useCallback(async (force: boolean) => {
    setLoading(true);
    setErrorCached(false);
    try {
      const res = force ? await rpcClient.refreshNewDrops(30) : await rpcClient.getNewDrops(false, 21600, 30);
      const list = Array.isArray(res?.releases) ? (res.releases as NewDropRelease[]) : [];
      const st = (res?.status && typeof res.status === "object" ? res.status : {}) as NewDropsScanStatus;
      setReleases(list);
      setStatus(st);
      if (st.rate_limited || res?.ok === false) {
        setErrorCached(true);
      }
    } catch {
      setErrorCached(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const call = rpcClient.getNewDrops;
    if (typeof call !== "function") {
      setLoading(false);
      return;
    }
    call(false, 21600, 30)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res?.releases) ? (res.releases as NewDropRelease[]) : [];
        const st = (res?.status && typeof res.status === "object" ? res.status : {}) as NewDropsScanStatus;
        setReleases(list);
        setStatus(st);
        if (st.rate_limited || res?.ok === false) setErrorCached(true);
      })
      .catch(() => {
        if (!cancelled) setErrorCached(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { releases, status, loading, errorCached, refresh: () => void fetchDrops(true) };
}

const NewDropsHeader: FC<{
  isScanning: boolean;
  checked: number;
  total: number;
  onRefresh: () => void;
}> = ({ isScanning, checked, total, onRefresh }) => {
  const { t } = useTranslation();
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.2, color: "#fff" }}>
          {t("newDrops.sectionTitle")}
        </div>
        {isScanning && total > 0 && (
          <span
            data-testid="new-drops-progress"
            style={{
              fontSize: 12,
              fontVariantNumeric: "tabular-nums",
              color: "var(--deckify-text-muted, #B8BCBF)",
              padding: "2px 8px",
              borderRadius: 12,
              background: "var(--deckify-surface, rgba(255,255,255,0.06))",
            }}
          >
            {t("newDrops.progress", { checked, total })}
          </span>
        )}
      </div>
      <DeckifyPillButton
        data-testid="new-drops-refresh-btn"
        disabled={isScanning}
        onClick={onRefresh}
        style={{
          minHeight: 36,
          width: "auto",
          padding: "6px 14px",
          fontSize: 12,
          fontWeight: 600,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          opacity: isScanning ? 0.6 : 1,
        }}
      >
        <FaSync size={10} />
        <span>{t("newDrops.refreshBtn")}</span>
      </DeckifyPillButton>
    </Focusable>
  );
};

const NewDropsSection: FC<{
  onOpenAlbum: DiscoveryTabProps["onOpenAlbum"];
  onFocusCollection: DiscoveryTabProps["onFocusCollection"];
}> = ({ onOpenAlbum, onFocusCollection }) => {
  const { t } = useTranslation();
  const { releases, status, loading, errorCached, refresh } = useNewDrops();
  const isScanning = Boolean(status.scanning) || loading;
  const checked = typeof status.checked === "number" ? status.checked : 0;
  const total = typeof status.total === "number" ? status.total : 0;

  return (
    <div data-testid="discovery-new-drops-section" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <NewDropsHeader isScanning={isScanning} checked={checked} total={total} onRefresh={refresh} />
      {errorCached && (
        <div
          style={{
            fontSize: 12,
            color: "var(--deckify-text-muted, #B8BCBF)",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <FaExclamationTriangle size={11} style={{ color: "#f59e0b", flexShrink: 0 }} />
          <span>{t("newDrops.errorCached")}</span>
        </div>
      )}
      {!isScanning && releases.length === 0 ? (
        <div
          style={{
            background: "var(--deckify-surface, #1C1C1C)",
            color: "var(--deckify-text-muted, #B8BCBF)",
            borderRadius: 10,
            padding: 16,
            fontSize: 13,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <FaCompactDisc size={16} style={{ flexShrink: 0, opacity: 0.7 }} />
          <span>{t("newDrops.empty")}</span>
        </div>
      ) : releases.length > 0 ? (
        <Focusable
          flow-children="horizontal"
          data-testid="discovery-carousel-new-drops"
          style={{ display: "flex", gap: 16, overflowX: "auto", padding: "6px 4px 10px" }}
        >
          {releases.map((rel, idx) => {
            const subParts = [rel.artist, rel.album_type, rel.release_date].filter(Boolean);
            return (
              <DiscoveryCard
                key={rel.id || rel.uri || idx}
                testId={`discovery-card-new-drop-${idx}`}
                imageUrl={rel.image_url}
                title={rel.name || "Untitled"}
                subtitle={subParts.join(" · ")}
                onActivate={() =>
                  onOpenAlbum({
                    id: rel.id || "",
                    name: rel.name || "",
                    artist: rel.artist || "",
                    image_url: rel.image_url ?? undefined,
                    uri: rel.uri || "",
                  })
                }
                onCardFocus={() =>
                  onFocusCollection({
                    uri: rel.uri || "",
                    name: rel.name || "",
                    image_url: rel.image_url ?? undefined,
                    type: "album",
                  })
                }
              />
            );
          })}
        </Focusable>
      ) : null}
    </div>
  );
};

export const DiscoveryTab: FC<DiscoveryTabProps> = (props) => {
  const { t } = useTranslation();
  const { onFocusTrack, onFocusCollection } = props;
  const [timeRange, setTimeRange] = useState<DiscoveryTimeRange>("medium_term");
  const { feed, loading, loadFeed } = useDiscoveryFeed({
    timeRange, travelModeEnabled: props.travelModeEnabled, audioBackend: props.audioBackend, onFocusTrack, onFocusCollection,
  });
  const [refreshFocused, setRefreshFocused] = useState(false);

  const handleSelectRange = useCallback(
    (range: DiscoveryTimeRange) => {
      if (range === timeRange) return;
      onFocusTrack(null);
      onFocusCollection(null);
      setTimeRange(range);
    },
    [timeRange, onFocusTrack, onFocusCollection],
  );

  const greeting = getGreetingForHour(new Date().getHours());
  return (
    <div aria-label={t("tabs.discovery")} style={{ display: "flex", flexDirection: "column", gap: 24, paddingBottom: 64 }}>
      {props.travelModeEnabled && (
        <TravelModeBanner message="Offline Travel Mode — showing cached Discovery mixes" onExitTravelMode={props.onExitTravelMode} />
      )}
      {renderDiscoveryHeaderBar({
        greeting, loading, refreshFocused,
        onSetRefreshFocused: setRefreshFocused, onRefresh: () => void loadFeed(timeRange, true),
        timeRange, onSelectRange: handleSelectRange,
      })}
      {feed?.rate_limited && feed?.stale && (
        <div
          data-testid="discovery-stale-banner"
          style={{ display: "flex", alignItems: "center", gap: 8, background: "#1C1C1C", borderRadius: 8, padding: "8px 16px", fontSize: 11, fontWeight: 600, lineHeight: 1.3, color: "#fff" }}
        >
          <FaExclamationTriangle size={12} style={{ color: "#f59e0b", flexShrink: 0 }} />
          <span>Rate limited — showing cached feed</span>
        </div>
      )}
      {loading && !feed && (
        <div data-testid="discovery-loading">
          <SkeletonList count={4} />
        </div>
      )}
      {!loading && feed && !feedHasItems(feed) && !feed.needs_reauth && renderDiscoveryEmptyState({ rateLimited: feed.rate_limited })}
      <NewDropsSection onOpenAlbum={props.onOpenAlbum} onFocusCollection={props.onFocusCollection} />
      {renderDiscoveryFeedSections(feed, props)}
    </div>
  );
};
