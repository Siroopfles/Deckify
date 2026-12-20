import * as v from "valibot";
import type {
  AlbumItem,
  ArtistItem,
  BrowseCategoryPlaylistsResponse,
  DiscoveryFeedResponse,
  DiscoveryTimeRange,
  EpisodeItem,
  FolderItem,
  OfflineDownloadItem,
  PinnedPlaylistItem,
  PlaylistItem,
  SearchBrowseCategoriesResponse,
  ShowItem,
  TrackItem,
} from "../../contracts/types";
import type {
  GenericOkResult,
  LyricsOffsetResult,
  LyricsResult,
  OfflineOutboxStateResult,
  ToggleLikeResult,
} from "../../contracts/rpc";
import {
  GenericOkResultSchema,
  LocalLibraryResultSchema,
  LyricsOffsetResultSchema,
  LyricsResultSchema,
  OfflineOutboxStateResultSchema,
  ToggleLikeResultSchema,
} from "../../contracts/validators";
import { invokeValidated } from "./base";

const asSchema = <T>(schema: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>) =>
  schema as unknown as v.BaseSchema<unknown, T, v.BaseIssue<unknown>>;

export const libraryRpc = {
  toggleLikeTrack: (trackId: string, liked: boolean | null): Promise<ToggleLikeResult> =>
    invokeValidated<[string, boolean | null], ToggleLikeResult>("toggle_like_track", ToggleLikeResultSchema, trackId, liked),

  toggleLike: (trackId: string, liked: boolean | null): Promise<ToggleLikeResult> =>
    invokeValidated<[string, boolean | null], ToggleLikeResult>(
      "toggle_like_track",
      ToggleLikeResultSchema,
      trackId,
      liked,
    ),

  getLyrics: (
    ...args: [string, string, number, number?, string?, boolean?]
  ): Promise<LyricsResult> =>
    invokeValidated<[string, string, number, number?, string?, boolean?], LyricsResult>(
      "get_lyrics",
      LyricsResultSchema,
      ...args,
    ),

  getTrackLyricsOffset: (trackId: string): Promise<LyricsOffsetResult> =>
    invokeValidated<[string], LyricsOffsetResult>("get_track_lyrics_offset", LyricsOffsetResultSchema, trackId),

  setTrackLyricsOffset: (
    trackId: string,
    offsetMs: number,
  ): Promise<GenericOkResult & { offset_ms?: number }> =>
    invokeValidated<[string, number], GenericOkResult & { offset_ms?: number }>(
      "set_track_lyrics_offset",
      asSchema<GenericOkResult & { offset_ms?: number }>(GenericOkResultSchema),
      trackId,
      offsetMs,
    ),

  clearLyricsCache: (): Promise<GenericOkResult & { deleted?: number }> =>
    invokeValidated<[], GenericOkResult & { deleted?: number }>(
      "clear_lyrics_cache",
      asSchema<GenericOkResult & { deleted?: number }>(GenericOkResultSchema),
    ),

  getArtistAllTracks: (
    artistId: string,
    albumOffset: number,
    albumLimit: number,
  ): Promise<GenericOkResult & { tracks?: TrackItem[]; next_album_offset?: number; has_more?: boolean }> =>
    invokeValidated(
      "get_artist_all_tracks",
      asSchema<GenericOkResult & { tracks?: TrackItem[]; next_album_offset?: number; has_more?: boolean }>(
        GenericOkResultSchema,
      ),
      artistId,
      albumOffset,
      albumLimit,
    ),

  getArtistInfo: (artistId: string): Promise<GenericOkResult & { artist?: ArtistItem }> =>
    invokeValidated<[string], GenericOkResult & { artist?: ArtistItem }>(
      "get_artist_info",
      asSchema<GenericOkResult & { artist?: ArtistItem }>(GenericOkResultSchema),
      artistId,
    ),

  addTrackToPlaylist: (playlistId: string, trackUri: string): Promise<GenericOkResult> =>
    invokeValidated<[string, string], GenericOkResult>(
      "add_track_to_playlist",
      GenericOkResultSchema,
      playlistId,
      trackUri,
    ),

  removeTrackFromPlaylist: (
    playlistId: string,
    trackUri: string,
    position: number | null,
    uid: string,
  ): Promise<GenericOkResult> =>
    invokeValidated<[string, string, number | null, string], GenericOkResult>(
      "remove_track_from_playlist",
      GenericOkResultSchema,
      playlistId,
      trackUri,
      position,
      uid,
    ),

  createPlaylist: (
    name: string,
    isPublic: boolean,
    description: string,
  ): Promise<GenericOkResult & { playlist?: PlaylistItem }> =>
    invokeValidated<[string, boolean, string], GenericOkResult & { playlist?: PlaylistItem }>(
      "create_playlist",
      asSchema<GenericOkResult & { playlist?: PlaylistItem }>(GenericOkResultSchema),
      name,
      isPublic,
      description,
    ),

  updatePlaylistDetails: (
    playlistId: string,
    name: string,
    description: string,
  ): Promise<GenericOkResult> =>
    invokeValidated<[string, string, string], GenericOkResult>(
      "update_playlist_details",
      GenericOkResultSchema,
      playlistId,
      name,
      description,
    ),

  deletePlaylist: (
    playlistId: string,
  ): Promise<GenericOkResult & { playlist_id?: string; pinned_playlists?: PinnedPlaylistItem[]; folders?: FolderItem[] }> =>
    invokeValidated(
      "delete_playlist",
      asSchema<
        GenericOkResult & {
          playlist_id?: string;
          pinned_playlists?: PinnedPlaylistItem[];
          folders?: FolderItem[];
        }
      >(GenericOkResultSchema),
      playlistId,
    ),

  reorderPlaylistTracks: (
    ...args: [
      playlistId: string,
      rangeStart: number,
      insertBefore: number,
      snapshotId?: string,
      trackUri?: string,
    ]
  ): Promise<GenericOkResult> =>
    invokeValidated(
      "reorder_playlist_tracks",
      GenericOkResultSchema,
      ...args,
    ),

  managePlaylistFolder: (
    action: string,
    folderId: string,
    name: string,
    playlistId: string,
  ): Promise<GenericOkResult> =>
    invokeValidated<[string, string, string, string], GenericOkResult>(
      "manage_playlist_folder",
      GenericOkResultSchema,
      action,
      folderId,
      name,
      playlistId,
    ),

  getPlaylistFolders: (): Promise<GenericOkResult & { folders?: FolderItem[] }> =>
    invokeValidated<[], GenericOkResult & { folders?: FolderItem[] }>(
      "get_playlist_folders",
      asSchema<GenericOkResult & { folders?: FolderItem[] }>(GenericOkResultSchema),
    ),

  getPlaylists: (
    offset: number,
  ): Promise<GenericOkResult & { playlists?: PlaylistItem[]; total?: number }> =>
    invokeValidated<[number], GenericOkResult & { playlists?: PlaylistItem[]; total?: number }>(
      "get_playlists",
      asSchema<GenericOkResult & { playlists?: PlaylistItem[]; total?: number }>(GenericOkResultSchema),
      offset,
    ),

  getPlaylistTracks: (
    playlistId: string,
    offset: number,
    fetchAll: boolean,
    limit?: number,
  ): Promise<GenericOkResult & { tracks?: TrackItem[]; is_mixed?: boolean; playlist_name?: string; playlist_description?: string }> => {
    const schema = asSchema<
      GenericOkResult & {
        tracks?: TrackItem[];
        is_mixed?: boolean;
        playlist_name?: string;
        playlist_description?: string;
      }
    >(GenericOkResultSchema);
    return limit !== undefined
      ? invokeValidated("get_playlist_tracks", schema, playlistId, offset, fetchAll, limit)
      : invokeValidated("get_playlist_tracks", schema, playlistId, offset, fetchAll);
  },

  setNativeMix: (playlistId: string, enabled: boolean, playNow: boolean): Promise<GenericOkResult> =>
    invokeValidated<[string, boolean, boolean], GenericOkResult>(
      "set_native_playlist_mix",
      GenericOkResultSchema,
      playlistId,
      enabled,
      playNow,
    ),

  getSavedAlbums: (
    offset: number,
  ): Promise<GenericOkResult & { albums?: AlbumItem[]; total?: number }> =>
    invokeValidated<[number], GenericOkResult & { albums?: AlbumItem[]; total?: number }>(
      "get_saved_albums",
      asSchema<GenericOkResult & { albums?: AlbumItem[]; total?: number }>(GenericOkResultSchema),
      offset,
    ),

  getAlbumTracks: (
    albumId: string,
    offset: number,
  ): Promise<GenericOkResult & { tracks?: TrackItem[] }> =>
    invokeValidated<[string, number], GenericOkResult & { tracks?: TrackItem[] }>(
      "get_album_tracks",
      asSchema<GenericOkResult & { tracks?: TrackItem[] }>(GenericOkResultSchema),
      albumId,
      offset,
    ),

  getFollowedArtists: (): Promise<GenericOkResult & { artists?: ArtistItem[]; total?: number }> =>
    invokeValidated<[], GenericOkResult & { artists?: ArtistItem[]; total?: number }>(
      "get_followed_artists",
      asSchema<GenericOkResult & { artists?: ArtistItem[]; total?: number }>(GenericOkResultSchema),
    ),

  getArtistTopTracks: (artistId: string): Promise<GenericOkResult & { tracks?: TrackItem[] }> =>
    invokeValidated<[string], GenericOkResult & { tracks?: TrackItem[] }>(
      "get_artist_top_tracks",
      asSchema<GenericOkResult & { tracks?: TrackItem[] }>(GenericOkResultSchema),
      artistId,
    ),

  getArtistAlbums: (
    artistId: string,
    offset: number,
  ): Promise<GenericOkResult & { albums?: AlbumItem[] }> =>
    invokeValidated<[string, number], GenericOkResult & { albums?: AlbumItem[] }>(
      "get_artist_albums",
      asSchema<GenericOkResult & { albums?: AlbumItem[] }>(GenericOkResultSchema),
      artistId,
      offset,
    ),

  getLikedTracks: (
    offset: number,
    fetchAll: boolean,
  ): Promise<GenericOkResult & { tracks?: TrackItem[]; total?: number }> =>
    invokeValidated<[number, boolean], GenericOkResult & { tracks?: TrackItem[]; total?: number }>(
      "get_liked_tracks",
      asSchema<GenericOkResult & { tracks?: TrackItem[]; total?: number }>(GenericOkResultSchema),
      offset,
      fetchAll,
    ),

  getRecentlyPlayed: (limit: number): Promise<GenericOkResult & { tracks?: TrackItem[] }> =>
    invokeValidated<[number], GenericOkResult & { tracks?: TrackItem[] }>(
      "get_recently_played",
      asSchema<GenericOkResult & { tracks?: TrackItem[] }>(GenericOkResultSchema),
      limit,
    ),

  getSavedEpisodes: (
    offset: number,
  ): Promise<GenericOkResult & { episodes?: EpisodeItem[]; total?: number }> =>
    invokeValidated<[number], GenericOkResult & { episodes?: EpisodeItem[]; total?: number }>(
      "get_saved_episodes",
      asSchema<GenericOkResult & { episodes?: EpisodeItem[]; total?: number }>(GenericOkResultSchema),
      offset,
    ),

  getSavedShows: (
    offset: number,
  ): Promise<GenericOkResult & { shows?: ShowItem[]; total?: number }> =>
    invokeValidated<[number], GenericOkResult & { shows?: ShowItem[]; total?: number }>(
      "get_saved_shows",
      asSchema<GenericOkResult & { shows?: ShowItem[]; total?: number }>(GenericOkResultSchema),
      offset,
    ),

  getShowEpisodes: (
    showId: string,
    offset: number,
  ): Promise<GenericOkResult & { episodes?: EpisodeItem[]; total?: number }> =>
    invokeValidated<[string, number], GenericOkResult & { episodes?: EpisodeItem[]; total?: number }>(
      "get_show_episodes",
      asSchema<GenericOkResult & { episodes?: EpisodeItem[]; total?: number }>(GenericOkResultSchema),
      showId,
      offset,
    ),

  getOfflineDownloadsList: (): Promise<
    GenericOkResult & {
      items?: OfflineDownloadItem[];
      disk?: { free_gb?: number; min_free_gb?: number; allowed?: boolean; path?: string };
    }
  > =>
    invokeValidated(
      "get_offline_downloads_list",
      asSchema<
        GenericOkResult & {
          items?: OfflineDownloadItem[];
          disk?: { free_gb?: number; min_free_gb?: number; allowed?: boolean; path?: string };
        }
      >(GenericOkResultSchema),
    ),

  toggleOfflineDownload: (
    uri: string,
    download: boolean,
    itemMeta?: { name?: string; type?: string; image_url?: string | null },
  ): Promise<GenericOkResult & { success?: boolean; low_disk_space?: boolean; min_free_gb?: number }> => {
    const schema = asSchema<
      GenericOkResult & { success?: boolean; low_disk_space?: boolean; min_free_gb?: number }
    >(GenericOkResultSchema);
    return itemMeta !== undefined
      ? invokeValidated("toggle_offline_download", schema, uri, download, itemMeta)
      : invokeValidated("toggle_offline_download", schema, uri, download);
  },

  removeAllOfflineDownloads: (): Promise<GenericOkResult & { success?: boolean; removed?: number }> =>
    invokeValidated<[], GenericOkResult & { success?: boolean; removed?: number }>(
      "remove_all_offline_downloads",
      asSchema<GenericOkResult & { success?: boolean; removed?: number }>(GenericOkResultSchema),
    ),

  setOfflineStoragePath: (
    path: string,
  ): Promise<
    GenericOkResult & {
      success?: boolean;
      path?: string;
      disk?: { free_gb?: number; min_free_gb?: number; allowed?: boolean; path?: string };
    }
  > =>
    invokeValidated(
      "set_offline_storage_path",
      asSchema<
        GenericOkResult & {
          success?: boolean;
          path?: string;
          disk?: { free_gb?: number; min_free_gb?: number; allowed?: boolean; path?: string };
        }
      >(GenericOkResultSchema),
      path,
    ),

  replayOfflineMutations: (): Promise<
    GenericOkResult & { replayed?: number; failed?: number; skipped?: number; remaining_pending?: number; pending?: number }
  > =>
    invokeValidated(
      "replay_offline_mutations",
      asSchema<
        GenericOkResult & {
          replayed?: number;
          failed?: number;
          skipped?: number;
          remaining_pending?: number;
          pending?: number;
        }
      >(GenericOkResultSchema),
    ),

  clearOfflineOutbox: (status?: string | null): Promise<GenericOkResult & { cleared?: number }> => {
    const schema = asSchema<GenericOkResult & { cleared?: number }>(GenericOkResultSchema);
    return status !== undefined
      ? invokeValidated("clear_offline_outbox", schema, status)
      : invokeValidated("clear_offline_outbox", schema);
  },

  dismissFailedOutboxItems: (): Promise<GenericOkResult & { dismissed?: number }> =>
    invokeValidated<[], GenericOkResult & { dismissed?: number }>(
      "dismiss_failed_outbox_items",
      asSchema<GenericOkResult & { dismissed?: number }>(GenericOkResultSchema),
    ),

  getOfflineOutboxState: (): Promise<
    OfflineOutboxStateResult & {
      pending?: Array<{ id: number; mutation_type: string; target_uri: string; created_at: number }>;
      failed?: Array<{ id: number; mutation_type: string; target_uri: string; last_error?: string; http_status?: number }>;
    }
  > =>
    invokeValidated(
      "get_offline_outbox_state",
      asSchema<
        OfflineOutboxStateResult & {
          pending?: Array<{ id: number; mutation_type: string; target_uri: string; created_at: number }>;
          failed?: Array<{ id: number; mutation_type: string; target_uri: string; last_error?: string; http_status?: number }>;
        }
      >(OfflineOutboxStateResultSchema),
    ),

  getDiscoveryFeed: (
    timeRange: DiscoveryTimeRange,
    forceRefresh?: boolean,
  ): Promise<DiscoveryFeedResponse> => {
    const schema = asSchema<DiscoveryFeedResponse>(GenericOkResultSchema);
    return forceRefresh !== undefined
      ? invokeValidated("get_discovery_feed", schema, timeRange, forceRefresh)
      : invokeValidated("get_discovery_feed", schema, timeRange);
  },

  getTrackRecommendations: (
    seedTrackId: string,
    limit = 25,
  ): Promise<GenericOkResult & { tracks?: TrackItem[] }> =>
    invokeValidated<[string, number], GenericOkResult & { tracks?: TrackItem[] }>(
      "get_track_recommendations",
      asSchema<GenericOkResult & { tracks?: TrackItem[] }>(GenericOkResultSchema),
      seedTrackId,
      limit,
    ),

  searchSpotify: (
    query: string,
    types: string,
    limit: number,
    offset?: number,
  ): Promise<
    GenericOkResult & {
      tracks?: TrackItem[];
      artists?: ArtistItem[];
      albums?: AlbumItem[];
      playlists?: PlaylistItem[];
      shows?: ShowItem[];
      episodes?: EpisodeItem[];
    }
  > => {
    const schema = asSchema<
      GenericOkResult & {
        tracks?: TrackItem[];
        artists?: ArtistItem[];
        albums?: AlbumItem[];
        playlists?: PlaylistItem[];
        shows?: ShowItem[];
        episodes?: EpisodeItem[];
      }
    >(GenericOkResultSchema);
    return offset !== undefined
      ? invokeValidated("search_spotify", schema, query, types, limit, offset)
      : invokeValidated("search_spotify", schema, query, types, limit);
  },

  getSearchBrowseCategories: (): Promise<SearchBrowseCategoriesResponse> =>
    invokeValidated<[], SearchBrowseCategoriesResponse>(
      "get_search_browse_categories",
      asSchema<SearchBrowseCategoriesResponse>(GenericOkResultSchema),
    ),

  getBrowseCategoryPlaylists: (
    categoryId: string,
    categoryName?: string,
  ): Promise<BrowseCategoryPlaylistsResponse> => {
    const schema = asSchema<BrowseCategoryPlaylistsResponse>(GenericOkResultSchema);
    return categoryName !== undefined
      ? invokeValidated("get_browse_category_playlists", schema, categoryId, categoryName)
      : invokeValidated("get_browse_category_playlists", schema, categoryId);
  },

  // ── Phase 40: Local Music Library (LOCAL-01) ───────────────

  scanLocalMusic: (force = false): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[boolean], GenericOkResult & Record<string, unknown>>(
      "scan_local_music",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      force,
    ),

  getLocalLibrary: (
    groupBy: "all" | "tracks" | "artists" | "albums" | "folders" = "all",
    query = "",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, string], GenericOkResult & Record<string, unknown>>(
      "get_local_library",
      asSchema<GenericOkResult & Record<string, unknown>>(LocalLibraryResultSchema),
      groupBy,
      query,
    ),

  playLocalTrack: (
    path: string,
    queuePaths?: string[] | null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, string[] | null], GenericOkResult & Record<string, unknown>>(
      "play_local_track",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      path,
      queuePaths ?? null,
    ),

  controlLocalPlayback: (
    action: "pause" | "resume" | "stop" | "next" | "previous" | "seek",
    positionMs?: number | null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, number | null], GenericOkResult & Record<string, unknown>>(
      "control_local_playback",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      action,
      positionMs ?? null,
    ),

  queueLocalTrackNext: (path: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "queue_local_track_next",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      path,
    ),

  refreshLocalTrackMetadata: (path: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "refresh_local_track_metadata",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      path,
    ),

  addLocalMusicFolder: (path: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "add_local_music_folder",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      path,
    ),

  removeLocalMusicFolder: (path: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "remove_local_music_folder",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      path,
    ),

  // ── Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts ─

  scanPlaylistIssues: (
    playlistId: string,
    fuzzy = false,
    keepPolicy: "oldest" | "newest" = "oldest",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, boolean, string], GenericOkResult & Record<string, unknown>>(
      "scan_playlist_issues",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      playlistId,
      fuzzy,
      keepPolicy,
    ),

  cleanPlaylistTracks: (
    playlistId: string,
    itemsToRemove: Array<Record<string, unknown>>,
    snapshotId = "",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<
      [string, Array<Record<string, unknown>>, string],
      GenericOkResult & Record<string, unknown>
    >(
      "clean_playlist_tracks",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      playlistId,
      itemsToRemove,
      snapshotId,
    ),

  undoPlaylistClean: (undoId: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "undo_playlist_clean",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      undoId,
    ),

  getAudioFeatures: (
    trackIds: string[],
    allowExternalFallback: boolean | null = null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string[], boolean | null], GenericOkResult & Record<string, unknown>>(
      "get_audio_features",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      trackIds,
      allowExternalFallback,
    ),

  smartShufflePlaylist: (
    playlistId: string,
    trackUris: string[] | null = null,
    windowS = 86400,
    play = false,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, string[] | null, number, boolean], GenericOkResult & Record<string, unknown>>(
      "smart_shuffle_playlist",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      playlistId,
      trackUris,
      windowS,
      play,
    ),

  getNewDrops: (
    forceRefresh = false,
    maxAgeS = 21600,
    windowDays = 30,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[boolean, number, number], GenericOkResult & Record<string, unknown>>(
      "get_new_drops",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      forceRefresh,
      maxAgeS,
      windowDays,
    ),

  refreshNewDrops: (windowDays = 30): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[number], GenericOkResult & Record<string, unknown>>(
      "refresh_new_drops",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      windowDays,
    ),
};
