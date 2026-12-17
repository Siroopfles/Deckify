import * as v from "valibot";
import type {
  FeatureStatus,
  InstalledGame,
  ListeningStatsResponse,
  ProfileBackupEntry,
  ProfileBackupRestoreResult,
  ProfileBackupSummary,
  SoundtrackProfile,
  StatsTimeRange,
} from "../../contracts/types";
import type {
  AuthStatusResult,
  FeatureStatusesResult,
  GenericOkResult,
  ImageResult,
  LocaleResult,
  PendingClientIdResult,
  ResilienceStatusResult,
  RpcResult,
  SettingMutationResult,
  SpotifyClientAuthStatusResult,
  StartOAuthResult,
  SteamosModeResult,
  TravelModeResult,
} from "../../contracts/rpc";
import {
  AuthStatusResultSchema,
  LocaleResultSchema,
  PendingClientIdResultSchema,
  ProfilesResultSchema,
  ResilienceStatusResultSchema,
  RpcResultSchema,
  SettingMutationResultSchema,
  SpotifyClientAuthStatusResultSchema,
  StartOAuthResultSchema,
  SteamosModeResultSchema,
  SteamUsersResultSchema,
  TravelModeResultSchema,
} from "../../contracts/validators";
import {
  FeatureStatusesUnionSchema,
  ImageResultUnionSchema,
  InstalledGamesSchema,
  SettingsDictSchema,
  SoundtrackProfilesSchema,
  invokeOk,
  invokeValidated,
  type RpcBackupScope,
  type RpcBackupSource,
  type RpcProfileBackupPreviewResult,
} from "./base";

export const settingsRpc = {
  startOAuth: (
    mode: "local" | "qr" = "local",
    purpose?: "login" | "add_account",
  ): Promise<StartOAuthResult> =>
    purpose !== undefined
      ? invokeValidated<[string, string], StartOAuthResult>("start_oauth", StartOAuthResultSchema, mode, purpose)
      : invokeValidated<[string], StartOAuthResult>("start_oauth", StartOAuthResultSchema, mode),

  getAuthStatus: (): Promise<AuthStatusResult> =>
    invokeValidated<[], AuthStatusResult>("get_auth_status", AuthStatusResultSchema),

  logoutSpotify: (): Promise<GenericOkResult> =>
    invokeOk("logout_spotify"),

  // Gap-fix 47-02: client_id offered via the mobile LAN page, confirmed on
  // the Deck only. get returns a masked preview, never the full value.
  getPendingClientId: (): Promise<PendingClientIdResult> =>
    invokeValidated<[], PendingClientIdResult>(
      "get_pending_client_id",
      PendingClientIdResultSchema,
    ),

  confirmPendingClientId: (): Promise<PendingClientIdResult> =>
    invokeValidated<[], PendingClientIdResult>(
      "confirm_pending_client_id",
      PendingClientIdResultSchema,
    ),

  rejectPendingClientId: (): Promise<PendingClientIdResult> =>
    invokeValidated<[], PendingClientIdResult>(
      "reject_pending_client_id",
      PendingClientIdResultSchema,
    ),

  getSpotifyClientAuthStatus: (): Promise<SpotifyClientAuthStatusResult> =>
    invokeValidated<[], SpotifyClientAuthStatusResult>(
      "get_spotify_client_auth_status",
      SpotifyClientAuthStatusResultSchema,
    ),

  getSettings: (): Promise<Record<string, unknown>> =>
    invokeValidated<[], Record<string, unknown>>(
      "get_settings",
      SettingsDictSchema as unknown as v.BaseSchema<unknown, Record<string, unknown>, v.BaseIssue<unknown>>,
    ),

  getLocale: (code: string): Promise<LocaleResult> =>
    invokeValidated<[string], LocaleResult>("get_locale", LocaleResultSchema, code),

  setSetting: (key: string, value: unknown): Promise<SettingMutationResult> =>
    invokeValidated<[string, unknown], SettingMutationResult>("set_setting", SettingMutationResultSchema, key, value),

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

  setFeatureEnabled: (
    featureId: string,
    enabled: boolean,
  ): Promise<GenericOkResult & { status?: FeatureStatus }> =>
    invokeOk("set_feature_enabled", featureId, enabled),

  getImage: (url: string): Promise<ImageResult> =>
    invokeValidated<[string], ImageResult>(
      "get_image",
      ImageResultUnionSchema as unknown as v.BaseSchema<unknown, ImageResult, v.BaseIssue<unknown>>,
      url,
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

  getResilienceStatus: (): Promise<ResilienceStatusResult> =>
    invokeValidated<[], ResilienceStatusResult>("get_resilience_status", ResilienceStatusResultSchema),

  handleAppLifetimeEvent: (appId: number, running: boolean): Promise<RpcResult> =>
    invokeValidated<[number, boolean], RpcResult>("handle_app_lifetime_event", RpcResultSchema, appId, running),

  bindCurrentMusicToGame: (...args: [number, string?]): Promise<RpcResult> =>
    invokeValidated<[number, string?], RpcResult>("bind_current_music_to_game", RpcResultSchema, ...args),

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
    allowUnverified: boolean = false,
  ): Promise<ProfileBackupRestoreResult> =>
    invokeOk("restore_profile_backup", filename, mode, source, allowUnverified),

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

  resetListeningStats: (): Promise<GenericOkResult> =>
    invokeOk("reset_listening_stats"),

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

  // ── Phase 40: Multi-Account & Steam Linking (MULTI-01, D-28) ─

  getProfiles: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated(
      "get_profiles",
      ProfilesResultSchema as unknown as v.BaseSchema<
        unknown,
        GenericOkResult & Record<string, unknown>,
        v.BaseIssue<unknown>
      >,
    ),

  switchProfile: (profileId: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("switch_profile", profileId),

  removeProfile: (profileId: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("remove_profile", profileId),

  renameProfile: (profileId: string, nickname: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("rename_profile", profileId, nickname),

  getSteamUsers: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated(
      "get_steam_users",
      SteamUsersResultSchema as unknown as v.BaseSchema<
        unknown,
        GenericOkResult & Record<string, unknown>,
        v.BaseIssue<unknown>
      >,
    ),

  linkProfileToSteamUser: (
    profileId: string,
    steamId64?: string | null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("link_profile_to_steam_user", profileId, steamId64 ?? null),

  notifyActiveSteamUser: (steamId64: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeOk("notify_active_steam_user", steamId64),
};
