import { callable } from "@decky/api";
import * as v from "valibot";
import { withAbortSignal } from "./coalesce";
import type {
  AlbumItem,
  ArtistItem,
  AudioSinkInfo,
  BrowseCategoryPlaylistsResponse,
  DiscoveryFeedResponse,
  DiscoveryTimeRange,
  EpisodeItem,
  FeatureStatus,
  FolderItem,
  InstalledGame,
  JamGuest,
  ListeningStatsResponse,
  OfflineDownloadItem,
  PinnedPlaylistItem,
  PlaylistItem,
  ProfileBackupEntry,
  ProfileBackupRestoreResult,
  ProfileBackupSummary,
  SearchBrowseCategoriesResponse,
  ShowItem,
  SleepTimerStatus,
  SoundtrackProfile,
  SpotifyDevice as LegacySpotifyDevice,
  StatsTimeRange,
  StatusResponse as LegacyStatusResponse,
  TrackItem,
} from "../contracts/types";

export type RpcBackupSource = "backups" | "downloads";
export type RpcBackupScope = "full" | "layout";

export interface RpcLayoutKeyDiff {
  key: string;
  current: unknown;
  incoming: unknown;
}

export interface RpcProfileBackupPreviewResult extends GenericOkResult {
  filename?: string;
  source?: RpcBackupSource;
  scope?: RpcBackupScope;
  source_device?: string;
  schema_version?: unknown;
  checksum_valid?: boolean;
  version_mismatch?: boolean;
  created_at?: string;
  deckify_version?: string;
  changed_layout_keys?: RpcLayoutKeyDiff[];
  protected_local_keys?: string[];
  ui_state?: Record<string, unknown>;
  summary?: {
    profiles?: number;
    pinned?: number;
    offsets?: number;
    stats_hours?: number;
    [key: string]: unknown;
  };
  diff?: {
    added_profiles?: number;
    updated_profiles?: number;
    added_pinned?: number;
    added_offsets?: number;
    [key: string]: unknown;
  };
}

export interface RpcSafeModeCheck {
  id: string;
  name: string;
  ok: boolean;
  status: "ok" | "warn" | "fail";
  detail: string;
  affected_features: string[];
  evidence: string[];
}

export interface RpcSafeModeDiagnosticsResult extends GenericOkResult {
  healthy?: boolean;
  checks?: RpcSafeModeCheck[];
  failing_features?: string[];
  safe_mode_active?: boolean;
  has_snapshot?: boolean;
  snapshot_features?: Record<string, boolean>;
}

export interface RpcSafeModeStatusResult extends GenericOkResult {
  safe_mode_active?: boolean;
  has_snapshot?: boolean;
  snapshot_features?: Record<string, boolean>;
  quarantined_features?: string[];
}
import type {
  AuthStatusResult,
  DevicesResult,
  DuckingMutationResult,
  DuckingState,
  FeatureStatusesResult,
  GenericOkResult,
  ImageResult,
  JamStatusResult,
  LyricsOffsetResult,
  LyricsResult,
  OfflineOutboxStateResult,
  PlaybackSpeedResult,
  QueueResult,
  RepeatResult,
  RpcResult,
  SeekResult,
  SettingMutationResult,
  ShuffleResult,
  SpotifyClientAuthStatusResult,
  StartEngineResult,
  StartOAuthResult,
  SteamosModeResult,
  ToggleLikeResult,
  TravelModeResult,
} from "../contracts/rpc";
import {
  AuthStatusResultSchema,
  DevicesResultSchema,
  DuckingMutationResultSchema,
  DuckingStateSchema,
  FeatureStatusSchema,
  FeatureStatusesResultSchema,
  GenericOkResultSchema,
  ImageResultSchema,
  JamStatusResultSchema,
  LyricsOffsetResultSchema,
  LyricsResultSchema,
  OfflineOutboxStateResultSchema,
  PlaybackSpeedResultSchema,
  QueueResultSchema,
  RepeatResultSchema,
  RpcResultSchema,
  SeekResultSchema,
  SettingMutationResultSchema,
  ShuffleResultSchema,
  SpotifyClientAuthStatusResultSchema,
  StartEngineResultSchema,
  StartOAuthResultSchema,
  StatusResponseSchema,
  SteamosModeResultSchema,
  ToggleLikeResultSchema,
  TravelModeResultSchema,
} from "../contracts/validators";

export class RpcValidationError extends Error {
  public readonly method: string;
  public readonly issues: v.BaseIssue<unknown>[];

  constructor(method: string, issues: v.BaseIssue<unknown>[]) {
    const summary = issues
      .slice(0, 3)
      .map((issue) => {
        const path = issue.path?.map((p) => String(p.key)).join(".") || "<root>";
        return `${path}: ${issue.message}`;
      })
      .join("; ");
    super(`RPC validation failed for "${method}": ${summary}`);
    this.name = "RpcValidationError";
    this.method = method;
    this.issues = issues;
  }
}

let strictOverride: boolean | null = null;

export const setStrictValidationOverride = (override: boolean | null): void => {
  strictOverride = override;
};

export const isStrictValidationEnv = (): boolean => {
  if (strictOverride !== null) {
    return strictOverride;
  }
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
  if (metaEnv?.MODE === "test" || metaEnv?.DEV === true) {
    return true;
  }
  if (typeof process !== "undefined" && process.env) {
    if (process.env.VITEST === "true" || process.env.NODE_ENV === "test") {
      return true;
    }
    if (process.env.NODE_ENV && process.env.NODE_ENV !== "production") {
      return true;
    }
  }
  return false;
};

export async function invokeValidated<TArgs extends unknown[], TReturn>(
  method: string,
  schema: v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
  ...args: TArgs
): Promise<TReturn> {
  const fn = callable<TArgs, unknown>(method);
  const raw = await fn(...args);
  const parsed = v.safeParse(schema, raw);
  if (parsed.success) {
    return parsed.output;
  }
  if (isStrictValidationEnv()) {
    throw new RpcValidationError(method, parsed.issues);
  }
  console.warn(`[Deckify RPC] Validation warning for ${method}:`, parsed.issues);
  return raw as TReturn;
}

export async function invokeValidatedWithSignal<TArgs extends unknown[], TReturn>(
  method: string,
  schema: v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
  signal: AbortSignal | undefined,
  ...args: TArgs
): Promise<TReturn> {
  return withAbortSignal(invokeValidated(method, schema, ...args), signal);
}

const invokeOk = <TArgs extends unknown[], TReturn = GenericOkResult>(
  method: string,
  ...args: TArgs
): Promise<TReturn> =>
  invokeValidated<TArgs, TReturn>(
    method,
    GenericOkResultSchema as unknown as v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
    ...args,
  );

const FeatureStatusesUnionSchema = v.union([
  v.array(FeatureStatusSchema),
  FeatureStatusesResultSchema,
]);

const ImageResultUnionSchema = v.union([
  ImageResultSchema,
  v.string(),
  v.null(),
]);

const InstalledGamesSchema = v.union([
  v.array(v.record(v.string(), v.unknown())),
  GenericOkResultSchema,
]);

const SoundtrackProfilesSchema = v.record(v.string(), v.unknown());

export const rpcClient = {
  getStatus: (): Promise<LegacyStatusResponse> =>
    invokeValidated<[], LegacyStatusResponse>(
      "get_status",
      StatusResponseSchema as unknown as v.BaseSchema<unknown, LegacyStatusResponse, v.BaseIssue<unknown>>,
    ),

  startLibrespot: (): Promise<StartEngineResult> =>
    invokeValidated<[], StartEngineResult>("start_librespot", StartEngineResultSchema),

  stopLibrespot: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("stop_librespot", RpcResultSchema),

  startOAuth: (
    mode: "local" | "qr" = "local",
    purpose?: "login" | "add_account",
  ): Promise<StartOAuthResult> =>
    purpose !== undefined
      ? invokeValidated<[string, string], StartOAuthResult>("start_oauth", StartOAuthResultSchema, mode, purpose)
      : invokeValidated<[string], StartOAuthResult>("start_oauth", StartOAuthResultSchema, mode),

  getAuthStatus: (): Promise<AuthStatusResult> =>
    invokeValidated<[], AuthStatusResult>("get_auth_status", AuthStatusResultSchema),

  controlPlayback: (action: string, backend: string): Promise<RpcResult> =>
    invokeValidated<[string, string], RpcResult>("control_playback", RpcResultSchema, action, backend),

  setVolume: (volume: number): Promise<RpcResult> =>
    invokeValidated<[number], RpcResult>("set_volume", RpcResultSchema, volume),

  seekPlayback: (positionMs: number, backend: string): Promise<SeekResult> =>
    invokeValidated<[number, string], SeekResult>("seek_playback", SeekResultSchema, positionMs, backend),

  setShuffle: (state: boolean, backend: string): Promise<ShuffleResult> =>
    invokeValidated<[boolean, string], ShuffleResult>("set_shuffle", ShuffleResultSchema, state, backend),

  setRepeat: (state: string, backend: string): Promise<RepeatResult> =>
    invokeValidated<[string, string], RepeatResult>("set_repeat", RepeatResultSchema, state, backend),

  toggleLikeTrack: (trackId: string, like: boolean | null): Promise<ToggleLikeResult> =>
    invokeValidated<[string, boolean | null], ToggleLikeResult>("toggle_like_track", ToggleLikeResultSchema, trackId, like),

  getDevices: (): Promise<DevicesResult> =>
    invokeValidated<[], DevicesResult>("get_devices", DevicesResultSchema),

  transferPlayback: (deviceId: string): Promise<RpcResult> =>
    invokeValidated<[string], RpcResult>("transfer_playback", RpcResultSchema, deviceId),

  setSetting: (key: string, value: unknown): Promise<SettingMutationResult> =>
    invokeValidated<[string, unknown], SettingMutationResult>("set_setting", SettingMutationResultSchema, key, value),

  triggerDucking: (...args: [boolean, string?, number?]): Promise<DuckingMutationResult> =>
    invokeValidated<[boolean, string?, number?], DuckingMutationResult>(
      "trigger_ducking",
      DuckingMutationResultSchema,
      ...args,
    ),

  getDuckingState: (): Promise<DuckingState> =>
    invokeValidated<[], DuckingState>("get_ducking_state", DuckingStateSchema),

  handleAppLifetimeEvent: (appId: number, running: boolean): Promise<RpcResult> =>
    invokeValidated<[number, boolean], RpcResult>("handle_app_lifetime_event", RpcResultSchema, appId, running),

  bindCurrentMusicToGame: (...args: [number, string?]): Promise<RpcResult> =>
    invokeValidated<[number, string?], RpcResult>("bind_current_music_to_game", RpcResultSchema, ...args),

  quickPlayPinned: (uri: string, type: string): Promise<RpcResult> =>
    invokeValidated<[string, string], RpcResult>("quick_play_pinned", RpcResultSchema, uri, type),

  getQueue: (): Promise<QueueResult> =>
    invokeValidated<[], QueueResult>("get_queue", QueueResultSchema),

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

  restoreBookmark: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("restore_bookmark", RpcResultSchema),

  dismissBookmark: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("dismiss_bookmark", RpcResultSchema),

  setPlaybackSpeed: (speed: number): Promise<PlaybackSpeedResult> =>
    invokeValidated<[number], PlaybackSpeedResult>("set_playback_speed", PlaybackSpeedResultSchema, speed),

  setTravelMode: (...args: [boolean, boolean?, boolean?]): Promise<TravelModeResult> =>
    invokeValidated<[boolean, boolean?, boolean?], TravelModeResult>(
      "set_travel_mode",
      TravelModeResultSchema,
      ...args,
    ),

  getFeatureStatuses: (): Promise<FeatureStatus[] | FeatureStatusesResult> =>
    invokeValidated<[], FeatureStatus[] | FeatureStatusesResult>(
      "get_feature_statuses",
      FeatureStatusesUnionSchema as unknown as v.BaseSchema<
        unknown,
        FeatureStatus[] | FeatureStatusesResult,
        v.BaseIssue<unknown>
      >,
    ),

  getImage: (url: string): Promise<ImageResult> =>
    invokeValidated<[string], ImageResult>(
      "get_image",
      ImageResultUnionSchema as unknown as v.BaseSchema<unknown, ImageResult, v.BaseIssue<unknown>>,
      url,
    ),

  toggleLike: (trackId: string, like: boolean | null): Promise<ToggleLikeResult> =>
    invokeValidated<[string, boolean | null], ToggleLikeResult>(
      "toggle_like_track",
      ToggleLikeResultSchema,
      trackId,
      like,
    ),

  playTracks: (
    contextUri: string | null,
    trackUri: string | null,
    uris: string[] | null,
    offset: number,
  ): Promise<GenericOkResult> =>
    invokeOk("play_tracks", contextUri, trackUri, uris, offset),

  startRadio: (
    ...args: [seedType: string, seedId: string, seedName: string, seedArtist: string, seedUri: string]
  ): Promise<GenericOkResult & { count?: number }> =>
    invokeOk("start_radio", ...args),

  getArtistAllTracks: (
    artistId: string,
    albumOffset: number,
    limit: number,
  ): Promise<GenericOkResult & { tracks?: TrackItem[]; next_album_offset?: number; has_more?: boolean }> =>
    invokeOk("get_artist_all_tracks", artistId, albumOffset, limit),

  getArtistInfo: (artistId: string): Promise<GenericOkResult & { artist?: ArtistItem }> =>
    invokeOk("get_artist_info", artistId),

  addToQueue: (uri: string, backend: string): Promise<GenericOkResult> =>
    invokeOk("add_to_queue", uri, backend),

  reorderQueueTrack: (
    fromIndex: number,
    toIndex: number,
    tracks: TrackItem[],
  ): Promise<GenericOkResult> =>
    invokeOk("reorder_queue_track", fromIndex, toIndex, tracks),

  removeQueueTrack: (
    index: number,
    uri: string,
    backend: string,
    tracks: TrackItem[],
  ): Promise<GenericOkResult> =>
    invokeOk("remove_queue_track", index, uri, backend, tracks),

  clearQueue: (): Promise<GenericOkResult> =>
    invokeOk("clear_queue"),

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

  playAiDj: (
    deviceId?: string,
  ): Promise<GenericOkResult & { requires_spotify_client?: boolean }> =>
    deviceId !== undefined ? invokeOk("play_ai_dj", deviceId) : invokeOk("play_ai_dj"),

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

  setTrackLyricsOffset: (
    trackId: string,
    offsetMs: number,
  ): Promise<GenericOkResult & { offset_ms?: number }> =>
    invokeOk("set_track_lyrics_offset", trackId, offsetMs),

  setNativeMix: (playlistId: string, enable: boolean, playNow: boolean): Promise<GenericOkResult> =>
    invokeOk("set_native_playlist_mix", playlistId, enable, playNow),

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

  startSpotifyJam: (): Promise<JamStatusResult & { guests?: JamGuest[] }> =>
    invokeValidated<[], JamStatusResult & { guests?: JamGuest[] }>(
      "start_spotify_jam",
      JamStatusResultSchema as unknown as v.BaseSchema<
        unknown,
        JamStatusResult & { guests?: JamGuest[] },
        v.BaseIssue<unknown>
      >,
    ),

  getJamStatus: (): Promise<JamStatusResult & { guests?: JamGuest[] }> =>
    invokeValidated<[], JamStatusResult & { guests?: JamGuest[] }>(
      "get_jam_status",
      JamStatusResultSchema as unknown as v.BaseSchema<
        unknown,
        JamStatusResult & { guests?: JamGuest[] },
        v.BaseIssue<unknown>
      >,
    ),

  endSpotifyJam: (): Promise<GenericOkResult> =>
    invokeOk("end_spotify_jam"),

  switchAudioBackend: (backend: string): Promise<GenericOkResult> =>
    invokeOk("switch_audio_backend", backend),

  setTvModeActive: (active: boolean): Promise<GenericOkResult> =>
    invokeOk("set_tv_mode_active", active),

  replayOfflineMutations: (): Promise<
    GenericOkResult & { replayed?: number; failed?: number; skipped?: number; remaining_pending?: number; pending?: number }
  > => invokeOk("replay_offline_mutations"),

  clearOfflineOutbox: (status?: string | null): Promise<GenericOkResult & { cleared?: number }> =>
    status !== undefined
      ? invokeOk("clear_offline_outbox", status)
      : invokeOk("clear_offline_outbox"),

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

  getSteamosMode: (): Promise<SteamosModeResult & { mode?: "gamepadui" | "desktop" | "headless" }> =>
    invokeValidated(
      "get_steamos_mode",
      SteamosModeResultSchema as unknown as v.BaseSchema<
        unknown,
        SteamosModeResult & { mode?: "gamepadui" | "desktop" | "headless" },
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

  pullPlaybackToDeck: (): Promise<GenericOkResult & { device?: LegacySpotifyDevice }> =>
    invokeOk("pull_playback_to_deck"),

  setDeviceVolume: (
    deviceId: string,
    volumePercent: number,
  ): Promise<GenericOkResult & { volume_percent?: number }> =>
    invokeOk("set_device_volume", deviceId, volumePercent),

  startSpotifyClient: (): Promise<GenericOkResult> =>
    invokeOk("start_spotify_client"),

  createProfileBackup: (
    source?: RpcBackupSource,
    scope?: RpcBackupScope,
    uiState?: Record<string, unknown> | null,
  ): Promise<
    GenericOkResult & {
      filename?: string;
      scope?: RpcBackupScope;
      created_at?: string;
      size_bytes?: number;
      summary?: ProfileBackupSummary;
    }
  > =>
    uiState !== undefined
      ? invokeOk("create_profile_backup", source ?? "backups", scope ?? "full", uiState)
      : scope !== undefined
        ? invokeOk("create_profile_backup", source ?? "backups", scope)
        : source !== undefined
          ? invokeOk("create_profile_backup", source)
          : invokeOk("create_profile_backup"),

  listProfileBackups: (
    source?: RpcBackupSource,
  ): Promise<GenericOkResult & { backups?: ProfileBackupEntry[] }> =>
    source !== undefined
      ? invokeOk("list_profile_backups", source)
      : invokeOk("list_profile_backups"),

  previewProfileBackup: (
    filename: string,
    source?: RpcBackupSource,
  ): Promise<RpcProfileBackupPreviewResult> =>
    source !== undefined
      ? invokeOk("preview_profile_backup", filename, source)
      : invokeOk("preview_profile_backup", filename),

  restoreProfileBackup: (
    filename: string,
    mode: "replace" | "merge",
    source?: RpcBackupSource,
    dryRun?: boolean,
  ): Promise<ProfileBackupRestoreResult> =>
    invokeOk("restore_profile_backup", filename, mode, source, dryRun),

  deleteProfileBackup: (filename: string, source?: RpcBackupSource): Promise<GenericOkResult> =>
    source !== undefined
      ? invokeOk("delete_profile_backup", filename, source)
      : invokeOk("delete_profile_backup", filename),

  factoryReset: (
    preserveBackups: boolean,
  ): Promise<GenericOkResult & { cleared?: string[]; preserved_backups?: boolean }> =>
    invokeOk("factory_reset", preserveBackups),

  exportDiagnosticsZip: (): Promise<
    GenericOkResult & { path?: string; size_bytes?: number; manifest?: string[] }
  > => invokeOk("export_diagnostics_zip"),

  clearLyricsCache: (): Promise<GenericOkResult & { deleted?: number }> =>
    invokeOk("clear_lyrics_cache"),

  setEqBands: (bands: number[]): Promise<GenericOkResult> =>
    invokeOk("set_eq_bands", bands),

  getAudioSinks: (): Promise<GenericOkResult & { sinks?: AudioSinkInfo[] }> =>
    invokeOk("get_audio_sinks"),

  setAudioSink: (sinkName: string): Promise<GenericOkResult> =>
    invokeOk("set_audio_sink", sinkName),

  getSpotifyClientAuthStatus: (): Promise<SpotifyClientAuthStatusResult> =>
    invokeValidated<[], SpotifyClientAuthStatusResult>(
      "get_spotify_client_auth_status",
      SpotifyClientAuthStatusResultSchema,
    ),

  setSleepTimer: (
    minutes: number | null,
    endOfTrack: boolean,
    fadeOut: boolean,
  ): Promise<GenericOkResult & { sleep_timer?: SleepTimerStatus }> =>
    invokeOk("set_sleep_timer", minutes, endOfTrack, fadeOut),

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

  setFeatureEnabled: (
    featureId: string,
    enabled: boolean,
  ): Promise<GenericOkResult & { status?: FeatureStatus }> =>
    invokeOk("set_feature_enabled", featureId, enabled),

  getDeprecationWarnings: (): Promise<
    GenericOkResult & {
      count?: number;
      warnings?: Array<{ category: string; key: string; replacement?: string; message?: string }>;
    }
  > => invokeOk("get_deprecation_warnings"),

  getCacheUsage: (): Promise<
    GenericOkResult & { used_bytes?: number; used_mb?: number; quota_mb?: number; entry_count?: number }
  > => invokeOk("get_cache_usage"),

  clearAllCache: (): Promise<
    GenericOkResult & { cleared_entries?: number; freed_bytes?: number }
  > => invokeOk("clear_all_cache"),

  getStorageUsage: (): Promise<
    GenericOkResult & {
      image_cache?: { bytes: number; files: number; path: string };
      lyrics_cache?: { bytes: number; files: number; path: string };
      spotify_cache?: { bytes: number; files: number; path: string };
      offline_summary?: { count: number; bytes: number };
      disk?: { free_bytes: number; total_bytes: number; path: string };
    }
  > => invokeOk("get_storage_usage"),

  clearImageCache: (): Promise<GenericOkResult & { deleted?: number; freed_bytes?: number }> =>
    invokeOk("clear_image_cache"),

  clearSpotifyCache: (): Promise<GenericOkResult & { deleted?: number; freed_bytes?: number }> =>
    invokeOk("clear_spotify_cache"),

  getDeckyHealth: (): Promise<
    GenericOkResult & {
      decky_version?: string;
      plugin_runtime_ok?: boolean;
      cef_cdp_reachable?: boolean;
      cef_port?: number;
    }
  > => invokeOk("get_decky_health"),

  dismissFailedOutboxItems: (): Promise<GenericOkResult & { dismissed?: number }> =>
    invokeOk("dismiss_failed_outbox_items"),

  resetListeningStats: (): Promise<GenericOkResult> =>
    invokeOk("reset_listening_stats"),

  previewEqBands: (bands: number[]): Promise<GenericOkResult> =>
    invokeOk("preview_eq_bands", bands),

  clearEqPreview: (): Promise<GenericOkResult & { restored?: boolean }> =>
    invokeOk("clear_eq_preview"),

  getInstalledGames: (includeNonSteam?: boolean): Promise<InstalledGame[]> =>
    invokeValidated<[boolean?], InstalledGame[]>(
      "get_installed_games",
      InstalledGamesSchema as unknown as v.BaseSchema<unknown, InstalledGame[], v.BaseIssue<unknown>>,
      includeNonSteam,
    ),

  getGameSoundtrackProfiles: (): Promise<Record<string, SoundtrackProfile>> =>
    invokeValidated<[], Record<string, SoundtrackProfile>>(
      "get_game_soundtrack_profiles",
      SoundtrackProfilesSchema as unknown as v.BaseSchema<
        unknown,
        Record<string, SoundtrackProfile>,
        v.BaseIssue<unknown>
      >,
    ),

  saveGameSoundtrackProfile: (
    appId: number,
    profile: SoundtrackProfile,
  ): Promise<GenericOkResult> =>
    invokeOk("save_game_soundtrack_profile", appId, profile),

  deleteGameSoundtrackProfile: (appId: number): Promise<GenericOkResult> =>
    invokeOk("delete_game_soundtrack_profile", appId),

  getListeningStats: (range: StatsTimeRange): Promise<ListeningStatsResponse> =>
    invokeOk("get_listening_stats", range),

  // ── Phase 40: Local Music Library (LOCAL-01) ───────────────

  scanLocalMusic: (force = false): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("scan_local_music", force),

  getLocalLibrary: (
    groupBy: "all" | "tracks" | "artists" | "albums" | "folders" = "all",
    query = "",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_local_library", groupBy, query),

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

  // ── Phase 40: Multi-Account & Steam Linking (MULTI-01, D-28) ─

  getProfiles: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_profiles"),

  switchProfile: (profileId: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("switch_profile", profileId),

  removeProfile: (profileId: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("remove_profile", profileId),

  renameProfile: (profileId: string, nickname: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("rename_profile", profileId, nickname),

  getSteamUsers: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_steam_users"),

  linkProfileToSteamUser: (
    profileId: string,
    steamId64?: string | null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("link_profile_to_steam_user", profileId, steamId64 ?? null),

  notifyActiveSteamUser: (steamId64: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("notify_active_steam_user", steamId64),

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

  // ── Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking ──

  getBtAudioProfiles: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_bt_audio_profiles"),

  saveBtAudioProfile: (
    sinkOrPrefix: string,
    profile: Record<string, unknown>,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("save_bt_audio_profile", sinkOrPrefix, profile),

  deleteBtAudioProfile: (prefix: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("delete_bt_audio_profile", prefix),

  saveCurrentBtDeviceProfile: (
    sinkName: string,
    displayName = "",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("save_current_bt_device_profile", sinkName, displayName),

  setEqPreamp: (
    mode: "auto" | "manual",
    preampDb: number,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("set_eq_preamp", mode, preampDb),

  setOverlayMuted: (active: boolean): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("set_overlay_muted", active),

  setSinkLatencyOffset: (
    sinkKey: string,
    offsetMs: number,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("set_sink_latency_offset", sinkKey, offsetMs),

  getEffectiveLatencyOffset: (
    sinkName: string | null = null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_effective_latency_offset", sinkName),

  // Phase 43: Offline Voice Search (VOICE-01)
  getVoiceSearchStatus: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_voice_search_status"),

  listVoiceSources: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("list_voice_sources"),

  startVoiceSearch: (
    triggerSource = "ui",
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("start_voice_search", triggerSource),

  stopVoiceSearch: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("stop_voice_search"),

  downloadVoiceModel: (
    modelId: string,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("download_voice_model", modelId),

  deleteVoiceModel: (
    modelId: string,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("delete_voice_model", modelId),

  installVoiceBinary: (
    url: string,
    sha256: string,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("install_voice_binary", url, sha256),

  // Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations (ECO-01..ECO-06)
  getTrackCanvas: (
    trackUri: string,
  ): Promise<GenericOkResult & { canvas_url?: string; fallback?: boolean; reason?: string }> =>
    invokeOk("get_track_canvas", trackUri),

  enterPocketMode: (
    autoTriggered = false,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("enter_pocket_mode", autoTriggered),

  exitPocketMode: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("exit_pocket_mode"),

  getPocketModeStatus: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_pocket_mode_status"),

  sendWolPacket: (
    mac: string,
    broadcastIp = "255.255.255.255",
    port = 9,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("send_wol_packet", mac, broadcastIp, port),

  checkWolHostStatus: (
    host: string,
    checkPort = 22,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("check_wol_host_status", host, checkPort),

  saveHaSecrets: (
    webhookToken: string | null = null,
    mqttUsername: string | null = null,
    mqttPassword: string | null = null,
  ): Promise<GenericOkResult & { has_webhook_token?: boolean; has_mqtt_credentials?: boolean }> =>
    invokeOk("save_ha_secrets", webhookToken, mqttUsername, mqttPassword),

  clearHaSecrets: (): Promise<GenericOkResult & { has_webhook_token?: boolean; has_mqtt_credentials?: boolean }> =>
    invokeOk("clear_ha_secrets"),

  getHaStatus: (): Promise<
    GenericOkResult & {
      enabled?: boolean;
      has_webhook_token?: boolean;
      has_mqtt_credentials?: boolean;
      webhook_configured?: boolean;
      mqtt_configured?: boolean;
      allow_non_local?: boolean;
      privacy_redact?: boolean;
    }
  > => invokeOk("get_ha_status"),

  testHaEmit: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("test_ha_emit"),

  getSpotifyFlatpakStatus: (
    refresh = false,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("get_spotify_flatpak_status", refresh),

  startSpotifyFlatpakInstall: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("start_spotify_flatpak_install"),

  cancelSpotifyFlatpakInstall: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("cancel_spotify_flatpak_install"),

  // Phase 45: Diagnostic-Gated Safe Mode Recovery (SAFE-01)
  runSafeModeDiagnostics: (): Promise<RpcSafeModeDiagnosticsResult> =>
    invokeOk("run_safe_mode_diagnostics"),

  activateSafeMode: (
    featureIds: string[],
    allowOverride = false,
  ): Promise<
    GenericOkResult & {
      blocked?: boolean;
      reason?: string;
      failing_features?: string[];
      safe_mode_active?: boolean;
      disabled_features?: string[];
      has_snapshot?: boolean;
      snapshot_features?: Record<string, boolean>;
    }
  > => invokeOk("activate_safe_mode", featureIds, allowOverride),

  restoreSafeModeSnapshot: (): Promise<
    GenericOkResult & {
      restored?: boolean;
      restored_features?: string[];
      safe_mode_active?: boolean;
    }
  > => invokeOk("restore_safe_mode_snapshot"),

  getSafeModeStatus: (): Promise<RpcSafeModeStatusResult> =>
    invokeOk("get_safe_mode_status"),
};
