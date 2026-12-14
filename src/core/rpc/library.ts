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
  LocalLibraryResultSchema,
  LyricsOffsetResultSchema,
  LyricsResultSchema,
  OfflineOutboxStateResultSchema,
  ToggleLikeResultSchema,
} from "../../contracts/validators";
import { invokeOk, invokeValidated } from "./base";

export const libraryRpc = {
  toggleLikeTrack: (trackId: string, like: boolean | null): Promise<ToggleLikeResult> =>
    invokeValidated<[string, boolean | null], ToggleLikeResult>("toggle_like_track", ToggleLikeResultSchema, trackId, like),

  toggleLike: (trackId: string, like: boolean | null): Promise<ToggleLikeResult> =>
    invokeValidated<[string, boolean | null], ToggleLikeResult>(
      "toggle_like_track",
      ToggleLikeResultSchema,
      trackId,
      like,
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
    invokeOk("set_track_lyrics_offset", trackId, offsetMs),

  clearLyricsCache: (): Promise<GenericOkResult & { deleted?: number }> =>
    invokeOk("clear_lyrics_cache"),

  getArtistAllTracks: (
    artistId: string,
    albumOffset: number,
    limit: number,
  ): Promise<GenericOkResult & { tracks?: TrackItem[]; next_album_offset?: number; has_more?: boolean }> =>
    invokeOk("get_artist_all_tracks", artistId, albumOffset, limit),

  getArtistInfo: (artistId: string): Promise<GenericOkResult & { artist?: ArtistItem }> =>
    invokeOk("get_artist_info", artistId),

  addTrackToPlaylist: (playlistId: string, trackUri: string): Promise<GenericOkResult> =>
    invokeOk("add_track_to_playlist", playlistId, trackUri),

  removeTrackFromPlaylist: (
    playlistId: string,
    trackUri: string,
    position: number | null,
    snapshotId: string,
  ): Promise<GenericOkResult> =>
    invokeOk("remove_track_from_playlist", playlistId, trackUri, position, snapshotId),

  createPlaylist: (
    name: string,
    isPublic: boolean,
    description: string,
  ): Promise<GenericOkResult & { playlist?: PlaylistItem }> =>
    invokeOk("create_playlist", name, isPublic, description),

  updatePlaylistDetails: (
    playlistId: string,
    name: string,
    description: string,
  ): Promise<GenericOkResult> =>
    invokeOk("update_playlist_details", playlistId, name, description),

  deletePlaylist: (
    playlistId: string,
  ): Promise<GenericOkResult & { playlist_id?: string; pinned_playlists?: PinnedPlaylistItem[]; folders?: FolderItem[] }> =>
    invokeOk("delete_playlist", playlistId),

  reorderPlaylistTracks: (
    ...args: [
      playlistId: string,
      rangeStart: number,
      insertBefore: number,
      rangeLength: number,
      snapshotId: string,
      trackUri: string,
      direction: string,
    ]
  ): Promise<GenericOkResult> =>
    invokeOk("reorder_playlist_tracks", ...args),

  managePlaylistFolder: (
    action: string,
    folderId: string,
    name: string,
    playlistId: string,
  ): Promise<GenericOkResult> =>
    invokeOk("manage_playlist_folder", action, folderId, name, playlistId),

  getPlaylistFolders: (): Promise<GenericOkResult & { folders?: FolderItem[] }> =>
    invokeOk("get_playlist_folders"),

  getPlaylists: (
    offset: number,
  ): Promise<GenericOkResult & { playlists?: PlaylistItem[]; total?: number }> =>
    invokeOk("get_playlists", offset),

  getPlaylistTracks: (
    playlistId: string,
    offset: number,
    includeMix: boolean,
  ): Promise<GenericOkResult & { tracks?: TrackItem[]; is_mixed?: boolean; playlist_name?: string; playlist_description?: string }> =>
    invokeOk("get_playlist_tracks", playlistId, offset, includeMix),

  setNativeMix: (playlistId: string, enable: boolean, playNow: boolean): Promise<GenericOkResult> =>
    invokeOk("set_native_playlist_mix", playlistId, enable, playNow),

  getSavedAlbums: (
    offset: number,
  ): Promise<GenericOkResult & { albums?: AlbumItem[]; total?: number }> =>
    invokeOk("get_saved_albums", offset),

  getAlbumTracks: (
    albumId: string,
    offset: number,
  ): Promise<GenericOkResult & { tracks?: TrackItem[] }> =>
    invokeOk("get_album_tracks", albumId, offset),

  getFollowedArtists: (): Promise<GenericOkResult & { artists?: ArtistItem[]; total?: number }> =>
    invokeOk("get_followed_artists"),

  getArtistTopTracks: (artistId: string): Promise<GenericOkResult & { tracks?: TrackItem[] }> =>
    invokeOk("get_artist_top_tracks", artistId),

  getArtistAlbums: (
    artistId: string,
    offset: number,
  ): Promise<GenericOkResult & { albums?: AlbumItem[] }> =>
    invokeOk("get_artist_albums", artistId, offset),

  getLikedTracks: (
    offset: number,
    forceRefresh: boolean,
  ): Promise<GenericOkResult & { tracks?: TrackItem[]; total?: number }> =>
    invokeOk("get_liked_tracks", offset, forceRefresh),

  getRecentlyPlayed: (limit: number): Promise<GenericOkResult & { tracks?: TrackItem[] }> =>
    invokeOk("get_recently_played", limit),

  getSavedEpisodes: (
    offset: number,
  ): Promise<GenericOkResult & { episodes?: EpisodeItem[]; total?: number }> =>
    invokeOk("get_saved_episodes", offset),

  getSavedShows: (
    offset: number,
  ): Promise<GenericOkResult & { shows?: ShowItem[]; total?: number }> =>
    invokeOk("get_saved_shows", offset),

  getShowEpisodes: (
    showId: string,
    offset: number,
  ): Promise<GenericOkResult & { episodes?: EpisodeItem[]; total?: number }> =>
    invokeOk("get_show_episodes", showId, offset),

  getOfflineDownloadsList: (): Promise<
    GenericOkResult & {
      items?: OfflineDownloadItem[];
      disk?: { free_gb?: number; min_free_gb?: number; allowed?: boolean; path?: string };
    }
  > => invokeOk("get_offline_downloads_list"),

  toggleOfflineDownload: (
    uri: string,
    download: boolean,
    meta?: { name?: string; type?: string; image_url?: string | null },
  ): Promise<GenericOkResult & { success?: boolean; low_disk_space?: boolean; min_free_gb?: number }> =>
    meta !== undefined
      ? invokeOk("toggle_offline_download", uri, download, meta)
      : invokeOk("toggle_offline_download", uri, download),

  removeAllOfflineDownloads: (): Promise<GenericOkResult & { success?: boolean; removed?: number }> =>
    invokeOk("remove_all_offline_downloads"),

  setOfflineStoragePath: (
    path: string,
  ): Promise<
    GenericOkResult & {
      success?: boolean;
      path?: string;
      disk?: { free_gb?: number; min_free_gb?: number; allowed?: boolean; path?: string };
    }
  > => invokeOk("set_offline_storage_path", path),

  replayOfflineMutations: (): Promise<
    GenericOkResult & { replayed?: number; failed?: number; skipped?: number; remaining_pending?: number; pending?: number }
  > => invokeOk("replay_offline_mutations"),

  clearOfflineOutbox: (status?: string | null): Promise<GenericOkResult & { cleared?: number }> =>
    status !== undefined
      ? invokeOk("clear_offline_outbox", status)
      : invokeOk("clear_offline_outbox"),

  dismissFailedOutboxItems: (): Promise<GenericOkResult & { dismissed?: number }> =>
    invokeOk("dismiss_failed_outbox_items"),

  getOfflineOutboxState: (): Promise<
    OfflineOutboxStateResult & {
      pending?: Array<{ id: number; mutation_type: string; target_uri: string; created_at: number }>;
      failed?: Array<{ id: number; mutation_type: string; target_uri: string; last_error?: string; http_status?: number }>;
    }
  > =>
    invokeValidated(
      "get_offline_outbox_state",
      OfflineOutboxStateResultSchema as unknown as v.BaseSchema<
        unknown,
        OfflineOutboxStateResult & {
          pending?: Array<{ id: number; mutation_type: string; target_uri: string; created_at: number }>;
          failed?: Array<{ id: number; mutation_type: string; target_uri: string; last_error?: string; http_status?: number }>;
        },
        v.BaseIssue<unknown>
      >,
    ),

  getDiscoveryFeed: (
    timeRange: DiscoveryTimeRange,
    forceRefresh?: boolean,
  ): Promise<DiscoveryFeedResponse> =>
    forceRefresh !== undefined
      ? invokeOk("get_discovery_feed", timeRange, forceRefresh)
      : invokeOk("get_discovery_feed", timeRange),

  getTrackRecommendations: (
    seedTrackId: string,
    limit = 25,
  ): Promise<GenericOkResult & { tracks?: TrackItem[] }> =>
    invokeOk("get_track_recommendations", seedTrackId, limit),

  searchSpotify: (
    query: string,
    type: string,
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
  > =>
    offset !== undefined
      ? invokeOk("search_spotify", query, type, limit, offset)
      : invokeOk("search_spotify", query, type, limit),

  getSearchBrowseCategories: (): Promise<SearchBrowseCategoriesResponse> =>
    invokeOk("get_search_browse_categories"),

  getBrowseCategoryPlaylists: (
    categoryId: string,
    categoryName?: string,
  ): Promise<BrowseCategoryPlaylistsResponse> =>
    categoryName !== undefined
      ? invokeOk("get_browse_category_playlists", categoryId, categoryName)
      : invokeOk("get_browse_category_playlists", categoryId),

  // ── Phase 40: Local Music Library (LOCAL-01) ───────────────

  scanLocalMusic: (force = false): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("scan_local_music", force),

  getLocalLibrary: (
    groupBy: "all" | "tracks" | "artists" | "albums" | "folders" = "all",
    query = "",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated(
      "get_local_library",
      LocalLibraryResultSchema as unknown as v.BaseSchema<
        unknown,
        GenericOkResult & Record<string, unknown>,
        v.BaseIssue<unknown>
      >,
      groupBy,
      query,
    ),

  playLocalTrack: (
    path: string,
    queuePaths?: string[] | null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("play_local_track", path, queuePaths ?? null),

  controlLocalPlayback: (
    action: "pause" | "resume" | "stop" | "next" | "previous" | "seek",
    positionMs?: number | null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("control_local_playback", action, positionMs ?? null),

  queueLocalTrackNext: (path: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("queue_local_track_next", path),

  refreshLocalTrackMetadata: (path: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("refresh_local_track_metadata", path),

  addLocalMusicFolder: (path: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("add_local_music_folder", path),

  removeLocalMusicFolder: (path: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("remove_local_music_folder", path),

  // ── Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts ─

  scanPlaylistIssues: (
    playlistId: string,
    fuzzy = false,
    keepPolicy: "oldest" | "newest" = "oldest",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("scan_playlist_issues", playlistId, fuzzy, keepPolicy),

  cleanPlaylistTracks: (
    playlistId: string,
    itemsToRemove: Array<Record<string, unknown>>,
    snapshotId = "",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("clean_playlist_tracks", playlistId, itemsToRemove, snapshotId),

  undoPlaylistClean: (undoId: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("undo_playlist_clean", undoId),

  getAudioFeatures: (
    trackIds: string[],
    allowExternalFallback: boolean | null = null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_audio_features", trackIds, allowExternalFallback),

  smartShufflePlaylist: (
    playlistId: string,
    trackUris: string[] | null = null,
    windowS = 86400,
    play = false,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("smart_shuffle_playlist", playlistId, trackUris, windowS, play),

  getNewDrops: (
    forceRefresh = false,
    maxAgeS = 21600,
    windowDays = 30,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_new_drops", forceRefresh, maxAgeS, windowDays),

  refreshNewDrops: (windowDays = 30): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("refresh_new_drops", windowDays),
};
