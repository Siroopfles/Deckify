import { FC, ReactNode } from "react";
import { Focusable } from "@decky/ui";
import {
  FaBolt,
  FaCompactDisc,
  FaCoffee,
  FaFire,
  FaFolder,
  FaGamepad,
  FaHeadphones,
  FaHeart,
  FaLeaf,
  FaMoon,
  FaMusic,
  FaPodcast,
  FaRocket,
  FaStar,
} from "react-icons/fa";
import {
  AlbumItem,
  ArtistItem,
  EpisodeItem,
  PlaylistItem,
  SearchFilterTab,
  SearchResults,
  ShowItem,
  TrackItem,
} from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { TrackRowItem } from "../../shared/components/TrackRowItem";
import { VirtualList } from "../../shared/components/VirtualList";
import { EpisodeRow } from "./PodcastsTab";

export const SEARCH_PAGE_LIMIT = 10;

export type SearchSectionKey = Exclude<SearchFilterTab, "all">;

type SearchApiEntityType = "track" | "playlist" | "artist" | "album" | "show" | "episode";

export const SECTION_CONFIG: Record<
  SearchSectionKey,
  { apiType: SearchApiEntityType; resultKey: keyof SearchResults; label: string }
> = {
  tracks: { apiType: "track", resultKey: "tracks", label: "Load More Tracks" },
  playlists: { apiType: "playlist", resultKey: "playlists", label: "Load More Playlists" },
  artists: { apiType: "artist", resultKey: "artists", label: "Load More Artists" },
  albums: { apiType: "album", resultKey: "albums", label: "Load More Albums" },
  podcasts: { apiType: "show", resultKey: "shows", label: "Load More Podcasts" },
  episodes: { apiType: "episode", resultKey: "episodes", label: "Load More Episodes" },
};

export const SEARCH_SECTIONS = Object.keys(SECTION_CONFIG) as SearchSectionKey[];

const FILTER_CHIPS: readonly SearchFilterTab[] = [
  "all",
  "tracks",
  "artists",
  "albums",
  "playlists",
  "podcasts",
  "episodes",
];

export interface GamingMoodTile {
  id: string;
  label: string;
  query: string;
  tint: string;
}

export const GAMING_MOOD_TILES: readonly GamingMoodTile[] = [
  { id: "epic_gaming", label: "Epic Gaming", query: "epic gaming soundtrack", tint: "rgba(29, 185, 84, 0.16)" },
  { id: "rpg_soundtracks", label: "RPG Soundtracks", query: "rpg video game soundtrack", tint: "rgba(139, 92, 246, 0.16)" },
  { id: "synthwave", label: "Synthwave", query: "synthwave", tint: "rgba(236, 72, 153, 0.16)" },
  { id: "lofi_beats", label: "Lo-Fi Beats", query: "lofi beats", tint: "rgba(59, 130, 246, 0.16)" },
  { id: "chill_vibes", label: "Chill Vibes", query: "chill vibes", tint: "rgba(20, 184, 166, 0.16)" },
  { id: "deep_focus", label: "Deep Focus", query: "deep focus instrumental", tint: "rgba(99, 102, 241, 0.16)" },
  { id: "workout", label: "Workout", query: "workout high energy", tint: "rgba(249, 115, 22, 0.16)" },
  { id: "boss_fight_metal", label: "Boss Fight Metal", query: "heavy metal gaming", tint: "rgba(239, 68, 68, 0.16)" },
  { id: "cyberpunk", label: "Cyberpunk", query: "cyberpunk electronic", tint: "rgba(234, 179, 8, 0.16)" },
  { id: "cozy_indie", label: "Cozy Indie", query: "cozy indie folk", tint: "rgba(16, 185, 129, 0.16)" },
  { id: "retro_8bit", label: "Retro 8-Bit", query: "chiptune 8-bit", tint: "rgba(168, 85, 247, 0.16)" },
  { id: "ambient", label: "Ambient", query: "ambient space", tint: "rgba(14, 165, 233, 0.16)" },
];

export function renderTileIcon(id: string) {
  switch (id) {
    case "epic_gaming":
      return <FaGamepad size={18} style={{ flexShrink: 0, color: "var(--deckify-accent, #1DB954)" }} />;
    case "rpg_soundtracks":
      return <FaStar size={16} style={{ flexShrink: 0, color: "#a78bfa" }} />;
    case "synthwave":
      return <FaCompactDisc size={16} style={{ flexShrink: 0, color: "#f472b6" }} />;
    case "lofi_beats":
      return <FaHeadphones size={16} style={{ flexShrink: 0, color: "#60a5fa" }} />;
    case "chill_vibes":
      return <FaLeaf size={16} style={{ flexShrink: 0, color: "#2dd4bf" }} />;
    case "deep_focus":
      return <FaCoffee size={16} style={{ flexShrink: 0, color: "#818cf8" }} />;
    case "workout":
      return <FaFire size={16} style={{ flexShrink: 0, color: "#fb923c" }} />;
    case "boss_fight_metal":
      return <FaBolt size={16} style={{ flexShrink: 0, color: "#f87171" }} />;
    case "cyberpunk":
      return <FaRocket size={16} style={{ flexShrink: 0, color: "#facc15" }} />;
    case "cozy_indie":
      return <FaHeart size={16} style={{ flexShrink: 0, color: "#34d399" }} />;
    case "retro_8bit":
      return <FaMusic size={16} style={{ flexShrink: 0, color: "#c084fc" }} />;
    default:
      return <FaMoon size={16} style={{ flexShrink: 0, color: "#38bdf8" }} />;
  }
}

export interface SearchHandlers {
  onPlayTrack: (uri: string, contextUri?: string, allUris?: string[], startIdx?: number) => void;
  onToggleLike: (trackId?: string) => void;
  onOpenActions: (track: TrackItem) => void;
  onOpenPlaylist: (playlist: PlaylistItem) => void;
  onOpenArtist: (artist: ArtistItem) => void;
  onOpenAlbum: (album: AlbumItem) => void;
  onOpenShow?: (show: ShowItem) => void;
}

function renderSectionLoadMore(
  section: SearchSectionKey,
  hasMore: boolean,
  isLoading: boolean,
  onLoadMore: (section: SearchSectionKey) => void,
) {
  if (!hasMore) return null;
  return (
    <InteractiveRow
      key={`load-more-${section}`}
      data-testid={`search-load-more-${section}`}
      onClick={() => {
        if (!isLoading) onLoadMore(section);
      }}
      style={{
        justifyContent: "center",
        marginTop: 6,
        padding: "8px 16px",
        background: "rgba(255,255,255,0.08)",
        fontSize: 12,
        fontWeight: 700,
        opacity: isLoading ? 0.6 : 1,
      }}
    >
      {isLoading ? "Loading..." : SECTION_CONFIG[section].label}
    </InteractiveRow>
  );
}

function renderPlaylistsSection(
  playlists: PlaylistItem[] | undefined,
  onOpenPlaylist: (playlist: PlaylistItem) => void,
  loadMoreNode?: ReactNode,
) {
  if (!playlists || playlists.length === 0) return null;
  return (
    <div key="playlists" style={{ marginTop: 10, marginBottom: 16 }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>Playlists</h3>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {playlists.map((pl) => (
          <InteractiveRow
            key={pl.id}
            data-deckify-list-item="true"
            data-deckify-label={pl.name || ""}
            onClick={() => onOpenPlaylist(pl)}
            style={{ gap: 10 }}
          >
            {pl.image_url ? (
              <DeckifyImage src={pl.image_url} width={30} height={30} style={{ borderRadius: 4, flexShrink: 0 }} />
            ) : (
              <FaFolder size={16} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} />
            )}
            <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
              <div style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {pl.name}
              </div>
              <div style={{ fontSize: 11, opacity: 0.6 }}>{pl.track_count || 0} tracks</div>
            </div>
          </InteractiveRow>
        ))}
        {loadMoreNode}
      </Focusable>
    </div>
  );
}

function renderTracksSection(
  tracks: TrackItem[] | undefined,
  handlers: Pick<SearchHandlers, "onPlayTrack" | "onToggleLike" | "onOpenActions">,
  loadMoreNode?: ReactNode,
) {
  if (!tracks || tracks.length === 0) return null;
  return (
    <div key="tracks" style={{ marginTop: 10, marginBottom: 16 }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>Tracks</h3>
      <VirtualList
        items={tracks}
        estimateSize={56}
        overscan={6}
        height={Math.min(360, Math.max(112, tracks.length * 56))}
        getItemKey={(t, i) => t.uri ?? t.id ?? i}
        renderItem={(t, idx) => (
          <TrackRowItem
            track={t}
            index={idx}
            allTracks={tracks}
            onPlayTrack={handlers.onPlayTrack}
            onToggleLike={handlers.onToggleLike}
            onOpenActions={handlers.onOpenActions}
          />
        )}
      />
      {loadMoreNode}
    </div>
  );
}

function renderArtistsSection(
  artists: ArtistItem[] | undefined,
  onOpenArtist: (artist: ArtistItem) => void,
  loadMoreNode?: ReactNode,
) {
  if (!artists || artists.length === 0) return null;
  return (
    <div key="artists" style={{ marginTop: 10, marginBottom: 16 }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>Artists</h3>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {artists.map((art) => (
          <InteractiveRow
            key={art.id}
            data-deckify-list-item="true"
            data-deckify-label={art.name || ""}
            onClick={() => onOpenArtist(art)}
            style={{ gap: 10 }}
          >
            {art.image_url && <DeckifyImage src={art.image_url} width={30} height={30} style={{ borderRadius: "50%", flexShrink: 0 }} />}
            <span style={{ fontSize: 13, fontWeight: 600, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {art.name}
            </span>
          </InteractiveRow>
        ))}
        {loadMoreNode}
      </Focusable>
    </div>
  );
}

function renderAlbumsSection(
  albums: AlbumItem[] | undefined,
  onOpenAlbum: (album: AlbumItem) => void,
  loadMoreNode?: ReactNode,
) {
  if (!albums || albums.length === 0) return null;
  return (
    <div key="albums" style={{ marginTop: 10, marginBottom: 16 }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>Albums</h3>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {albums.map((alb) => (
          <InteractiveRow
            key={alb.id}
            data-deckify-list-item="true"
            data-deckify-label={alb.name || ""}
            onClick={() => onOpenAlbum(alb)}
            style={{ gap: 10 }}
          >
            {alb.image_url && <DeckifyImage src={alb.image_url} width={30} height={30} style={{ borderRadius: 4, flexShrink: 0 }} />}
            <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
              <div style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {alb.name}
              </div>
              <div style={{ fontSize: 11, opacity: 0.6 }}>{alb.artist}</div>
            </div>
          </InteractiveRow>
        ))}
        {loadMoreNode}
      </Focusable>
    </div>
  );
}

function renderPodcastsSection(
  shows: ShowItem[] | undefined,
  onOpenShow?: (show: ShowItem) => void,
  loadMoreNode?: ReactNode,
) {
  if (!shows || shows.length === 0) return null;
  return (
    <div key="podcasts" style={{ marginTop: 10, marginBottom: 16 }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>Podcasts</h3>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {shows.map((show) => (
          <InteractiveRow
            key={show.id}
            data-deckify-list-item="true"
            data-deckify-label={show.name || ""}
            onClick={() => onOpenShow?.(show)}
            style={{ minHeight: 44, gap: 8 }}
          >
            {show.image_url ? (
              <DeckifyImage src={show.image_url} width={36} height={36} style={{ borderRadius: 4, flexShrink: 0 }} />
            ) : (
              <FaPodcast size={20} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} />
            )}
            <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
              <div style={{ fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {show.name}
              </div>
              {show.publisher && (
                <div style={{ fontSize: 11, opacity: 0.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {show.publisher}
                </div>
              )}
            </div>
          </InteractiveRow>
        ))}
        {loadMoreNode}
      </Focusable>
    </div>
  );
}

function renderEpisodesSection(
  episodes: EpisodeItem[] | undefined,
  onPlayTrack: SearchHandlers["onPlayTrack"],
  loadMoreNode?: ReactNode,
) {
  if (!episodes || episodes.length === 0) return null;
  return (
    <div key="episodes" style={{ marginTop: 10, marginBottom: 16 }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>Episodes</h3>
      <VirtualList
        items={episodes}
        estimateSize={56}
        overscan={6}
        height={Math.min(360, Math.max(112, episodes.length * 56))}
        getItemKey={(ep, i) => ep.uri ?? ep.id ?? i}
        renderItem={(ep) => (
          <EpisodeRow
            episode={ep}
            onPlayTrack={(uri) => onPlayTrack(uri)}
          />
        )}
      />
      {loadMoreNode}
    </div>
  );
}

function hasVisibleResults(searchTab: SearchFilterTab, res: SearchResults): boolean {
  const counts: Record<Exclude<SearchFilterTab, "all">, number> = {
    tracks: res.tracks?.length ?? 0,
    artists: res.artists?.length ?? 0,
    albums: res.albums?.length ?? 0,
    playlists: res.playlists?.length ?? 0,
    podcasts: res.shows?.length ?? 0,
    episodes: res.episodes?.length ?? 0,
  };
  if (searchTab !== "all") return counts[searchTab] > 0;
  return Object.values(counts).some((c) => c > 0);
}

type SectionLoadMoreControl = {
  isSectionHasMore: (section: SearchSectionKey) => boolean;
  loadingSection: SearchSectionKey | null;
  onLoadMoreSection: (section: SearchSectionKey) => void;
};

function buildOrderedSections(
  searchTab: SearchFilterTab,
  searchResults: SearchResults,
  tileSearchMode: boolean,
  context: { handlers: SearchHandlers; loadMoreControl?: SectionLoadMoreControl },
) {
  const { handlers, loadMoreControl } = context;
  const loadMoreFor = (section: SearchSectionKey) =>
    loadMoreControl
      ? renderSectionLoadMore(
          section,
          loadMoreControl.isSectionHasMore(section),
          loadMoreControl.loadingSection === section,
          loadMoreControl.onLoadMoreSection,
        )
      /* v8 ignore start -- redundant: SearchTab always passes loadMoreControl */
      : null;
      /* v8 ignore stop -- end redundant loadMoreControl null branch */

  const byKey: Record<SearchSectionKey, ReturnType<typeof renderTracksSection>> = {
    playlists: renderPlaylistsSection(searchResults.playlists, handlers.onOpenPlaylist, loadMoreFor("playlists")),
    tracks: renderTracksSection(searchResults.tracks, handlers, loadMoreFor("tracks")),
    artists: renderArtistsSection(searchResults.artists, handlers.onOpenArtist, loadMoreFor("artists")),
    albums: renderAlbumsSection(searchResults.albums, handlers.onOpenAlbum, loadMoreFor("albums")),
    podcasts: renderPodcastsSection(searchResults.shows, handlers.onOpenShow, loadMoreFor("podcasts")),
    episodes: renderEpisodesSection(searchResults.episodes, handlers.onPlayTrack, loadMoreFor("episodes")),
  };
  if (searchTab !== "all") return [byKey[searchTab]];
  const order: SearchSectionKey[] = tileSearchMode
    ? ["playlists", "tracks", "artists", "albums", "podcasts", "episodes"]
    : ["tracks", "playlists", "artists", "albums", "podcasts", "episodes"];
  return order.map((key) => byKey[key]);
}

function renderSearchFilterBar(
  searchTab: SearchFilterTab,
  onSearchTabChange: (tab: SearchFilterTab) => void,
) {
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8, marginBottom: 16 }}
    >
      {FILTER_CHIPS.map((tab) => {
        const isActive = searchTab === tab;
        return (
          <InteractiveRow
            key={tab}
            onClick={() => onSearchTabChange(tab)}
            active={isActive}
            style={{
              minHeight: 36,
              padding: "4px 16px",
              fontSize: 12,
              fontWeight: 700,
              textTransform: "capitalize",
              width: "auto",
              background: isActive ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.18)" : undefined,
              color: isActive ? "var(--deckify-accent, #1DB954)" : undefined,
              border: isActive ? "1px solid var(--deckify-accent, #1DB954)" : undefined,
            }}
          >
            {tab}
          </InteractiveRow>
        );
      })}
    </Focusable>
  );
}

export const SearchResultsView: FC<{
  searchQuery: string;
  searchTab: SearchFilterTab;
  onSearchTabChange: (tab: SearchFilterTab) => void;
  searchResults: SearchResults;
  tileSearchMode: boolean;
  loadingSearch: boolean;
  searchError?: string | null;
  sectionHasMore: Partial<Record<SearchSectionKey, boolean>>;
  loadingSection: SearchSectionKey | null;
  onLoadMoreSection: (section: SearchSectionKey) => void;
  handlers: SearchHandlers;
}> = ({
  searchQuery,
  searchTab,
  onSearchTabChange,
  searchResults,
  tileSearchMode,
  loadingSearch,
  searchError,
  sectionHasMore,
  loadingSection,
  onLoadMoreSection,
  handlers,
}) => {
  const visibleAny = hasVisibleResults(searchTab, searchResults);
  const isSectionHasMore = (section: SearchSectionKey): boolean => {
    const explicit = sectionHasMore[section];
    if (explicit !== undefined) return explicit;
    const { resultKey } = SECTION_CONFIG[section];
    return (searchResults[resultKey]?.length ?? 0) >= SEARCH_PAGE_LIMIT;
  };
  const sections = buildOrderedSections(searchTab, searchResults, tileSearchMode, {
    handlers,
    loadMoreControl: {
      isSectionHasMore,
      loadingSection,
      onLoadMoreSection,
    },
  });

  return (
    <>
      {renderSearchFilterBar(searchTab, onSearchTabChange)}

      {loadingSearch && <SkeletonList count={6} style={{ marginBottom: 12 }} />}
      {!loadingSearch && searchError && (
        <div
          style={{
            padding: "14px 16px",
            marginBottom: 12,
            borderRadius: 8,
            background: "rgba(255, 80, 80, 0.12)",
            border: "1px solid rgba(255, 80, 80, 0.35)",
          }}
        >
          <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 4, color: "#ff7b7b" }}>Search Error</h3>
          <div style={{ fontSize: 12, opacity: 0.85 }}>{searchError}</div>
        </div>
      )}
      {sections}

      {!loadingSearch && !searchError && !visibleAny && (
        <div style={{ padding: "24px 0", textAlign: "center" }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>No Results Found</h3>
          <div style={{ fontSize: 12, opacity: 0.65 }}>
            No matches found for &quot;{searchQuery}&quot;. Try another search or clear the active filter.
          </div>
        </div>
      )}
    </>
  );
};
