import { FC, ReactNode, useState, useEffect, useRef, useCallback } from "react";
import { Focusable, TextField } from "@decky/ui";
import { addEventListener, removeEventListener } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { FaBolt, FaCompactDisc, FaCoffee, FaFire, FaFolder, FaGamepad, FaHeadphones, FaHeart, FaLeaf, FaMicrophone, FaMicrophoneSlash, FaMoon, FaMusic, FaPodcast, FaRocket, FaStar, FaStop } from "react-icons/fa";
import { AlbumItem, ArtistItem, EpisodeItem, OfflineDownloadItem, PlaylistItem, SearchFilterTab, SearchResults, ShowItem, TrackItem } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { TravelModeBanner } from "../../shared/components/OfflineStatusUI";
import { SkeletonList } from "../../shared/components/SkeletonLoader";
import { TrackRowItem } from "../../shared/components/TrackRowItem";
import { VirtualList } from "../../shared/components/VirtualList";
import { useVirtualListJump } from "../../shared/hooks/useVirtualListJump";
import { useTranslation } from "../../i18n";
import { EpisodeRow } from "./PodcastsTab";

import { VoiceSearchLevelPayload, VoiceSearchStatePayload, VoiceSearchStatusSnapshot, renderIdleSearchView, useBrowseCategories, useCategoryDrillDown } from "./VoiceSearchLeaf";

const SEARCH_TYPES = "track,artist,album,playlist,show,episode";

const SEARCH_PAGE_LIMIT = 10;

type SearchSectionKey = Exclude<SearchFilterTab, "all">;

type SearchApiEntityType = "track" | "playlist" | "artist" | "album" | "show" | "episode";

const SECTION_CONFIG: Record<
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

const SEARCH_SECTIONS = Object.keys(SECTION_CONFIG) as SearchSectionKey[];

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
  handlers: Pick<SearchTabProps, "onPlayTrack" | "onToggleLike" | "onOpenActions">,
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
  onPlayTrack: SearchTabProps["onPlayTrack"],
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

export type SearchHandlers = Pick<
  SearchTabProps,
  "onPlayTrack" | "onToggleLike" | "onOpenActions" | "onOpenPlaylist" | "onOpenArtist" | "onOpenAlbum" | "onOpenShow"
>;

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
      /* v8 ignore start -- defensive null branch when loadMoreControl is absent */
      : null;
      /* v8 ignore stop -- end defensive null branch when loadMoreControl is absent */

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
      /* v8 ignore start -- defensive guard for empty search history query */
      if (trimmed) updateHistory([trimmed, ...historyRef.current.filter((item) => item !== trimmed)].slice(0, 10));
      /* v8 ignore stop -- end defensive guard for empty search history query */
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
  /* v8 ignore start -- defensive guard for blank search query */
  if (!trimmed) return null;
  /* v8 ignore stop -- end defensive guard for blank search query */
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
      /* v8 ignore start -- defensive clear when skipNextDebounceRef matches unchanged query */ if (skipNextDebounceRef.current === searchQuery) {
        skipNextDebounceRef.current = null;
      } /* v8 ignore stop -- end skipNextDebounceRef guard */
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
      /* v8 ignore start -- stale non-aborted load-more search epoch guard */ if (!controller.signal.aborted) {
        setLoadingSection((prev) => (prev === section ? null : prev));
      } /* v8 ignore stop -- end stale non-aborted load-more guard */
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
    /* v8 ignore start -- defensive prev comparison when clearing loadingSection */
    setLoadingSection((prev) => (prev === section ? null : prev));
    /* v8 ignore stop -- end defensive prev comparison when clearing loadingSection */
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
      /* v8 ignore start -- stale non-aborted search epoch guard */ if (!controller.signal.aborted) {
        setLoadingSearch(false);
      } /* v8 ignore stop -- end stale non-aborted guard */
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
    /* v8 ignore start -- defensive check for promise-like voice status RPC */
    if (statusPromise && typeof statusPromise.then === "function") {
    /* v8 ignore stop -- end defensive check for promise-like voice status RPC */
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
        /* v8 ignore start -- defensive stop when unmounting while listening */
        if (voiceStateRef.current === "listening") void rpcClient.stopVoiceSearch?.()?.catch(() => {});
        /* v8 ignore stop -- end defensive stop when unmounting while listening */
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
      flow-children="horizontal"
      data-testid="voice-search-status-bar"
      onActivate={isListening ? onStop : undefined}
      onClick={isListening ? onStop : undefined}
      style={{
        display: "flex", alignItems: "center", gap: 10, marginTop: 8, padding: "8px 12px", borderRadius: 8,
        background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.12)",
        border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)",
      }}
    >
      <span style={{ fontSize: 12, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", flexShrink: 0 }}>
        {isListening ? t("voiceSearch.listening") : t("voiceSearch.processing")}
      </span>
      <VoiceLevelMeter active={isListening} ecoActive={ecoActive} />
      {isListening && <span style={{ fontSize: 11, opacity: 0.78, flexShrink: 0 }}>{t("voiceSearch.tapToStop")}</span>}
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
