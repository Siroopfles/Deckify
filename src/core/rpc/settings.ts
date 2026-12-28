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
  GenericOkResultSchema,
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
  asSchema,
  invokeValidated,
  type RpcBackupScope,
  type RpcBackupSource,
  type RpcProfileBackupPreviewResult,
  type RpcValidationFailureEnvelope,
} from "./base";
import {
  createClientValidationError,
  validateSafeFilename,
  validateSafeUrl,
} from "./validators";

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
    invokeValidated<[], GenericOkResult>("logout_spotify", GenericOkResultSchema),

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
      asSchema<Record<string, unknown>>(SettingsDictSchema),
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
      asSchema<FeatureStatus[] | FeatureStatusesResult>(FeatureStatusesUnionSchema),
    ),

  setFeatureEnabled: (
    featureId: string,
    enabled: boolean,
  ): Promise<GenericOkResult & { status?: FeatureStatus }> =>
    invokeValidated<[string, boolean], GenericOkResult & { status?: FeatureStatus }>(
      "set_feature_enabled",
      asSchema<GenericOkResult & { status?: FeatureStatus }>(GenericOkResultSchema),
      featureId,
      enabled,
    ),

  getImage: (url: string): Promise<ImageResult | RpcValidationFailureEnvelope> => {
    const check = validateSafeUrl(url);
    if (!check.ok) {
      return Promise.resolve(createClientValidationError(check.error));
    }
    return invokeValidated<[string], ImageResult | RpcValidationFailureEnvelope>(
      "get_image",
      asSchema<ImageResult | RpcValidationFailureEnvelope>(ImageResultUnionSchema),
      check.value,
    );
  },

  getSteamosMode: (): Promise<SteamosModeResult & { mode?: "gamepadui" | "desktop" | "headless" }> =>
    invokeValidated<[], SteamosModeResult & { mode?: "gamepadui" | "desktop" | "headless" }>(
      "get_steamos_mode",
      asSchema<SteamosModeResult & { mode?: "gamepadui" | "desktop" | "headless" }>(
        SteamosModeResultSchema,
      ),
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
  > => {
    const schema = asSchema<
      GenericOkResult & {
        filename?: string;
        scope?: RpcBackupScope;
        created_at?: string;
        size_bytes?: number;
        summary?: ProfileBackupSummary;
      }
    >(GenericOkResultSchema);
    if (uiState !== undefined) {
      return invokeValidated("create_profile_backup", schema, source ?? "backups", scope ?? "full", uiState);
    }
    if (scope !== undefined) {
      return invokeValidated("create_profile_backup", schema, source ?? "backups", scope);
    }
    if (source !== undefined) {
      return invokeValidated("create_profile_backup", schema, source);
    }
    return invokeValidated("create_profile_backup", schema);
  },

  listProfileBackups: (
    source?: RpcBackupSource,
  ): Promise<GenericOkResult & { backups?: ProfileBackupEntry[] }> => {
    const schema = asSchema<GenericOkResult & { backups?: ProfileBackupEntry[] }>(GenericOkResultSchema);
    return source !== undefined
      ? invokeValidated("list_profile_backups", schema, source)
      : invokeValidated("list_profile_backups", schema);
  },

  previewProfileBackup: (
    filename: string,
    source?: RpcBackupSource,
  ): Promise<RpcProfileBackupPreviewResult> => {
    const check = validateSafeFilename(filename);
    if (!check.ok) {
      // Boundary cast: GenericOkResult vs RpcValidationFailureEnvelope error-shape mismatch; callers expect preview shape.
      return Promise.resolve(
        createClientValidationError(check.error) as unknown as RpcProfileBackupPreviewResult,
      );
    }
    const schema = asSchema<RpcProfileBackupPreviewResult>(GenericOkResultSchema);
    return source !== undefined
      ? invokeValidated("preview_profile_backup", schema, check.value, source)
      : invokeValidated("preview_profile_backup", schema, check.value);
  },

  restoreProfileBackup: (
    filename: string,
    mode: "replace" | "merge",
    source?: RpcBackupSource,
    allowUnverified: boolean = false,
  ): Promise<ProfileBackupRestoreResult> => {
    const check = validateSafeFilename(filename);
    if (!check.ok) {
      // Boundary cast: GenericOkResult vs RpcValidationFailureEnvelope error-shape mismatch; callers pass error to reportError(string).
      return Promise.resolve(
        createClientValidationError(check.error) as unknown as ProfileBackupRestoreResult,
      );
    }
    return invokeValidated(
      "restore_profile_backup",
      asSchema<ProfileBackupRestoreResult>(GenericOkResultSchema),
      check.value,
      mode,
      source,
      allowUnverified,
    );
  },

  deleteProfileBackup: (filename: string, source?: RpcBackupSource): Promise<GenericOkResult> => {
    const check = validateSafeFilename(filename);
    if (!check.ok) {
      // Boundary cast: GenericOkResult vs RpcValidationFailureEnvelope error-shape mismatch; callers pass error to reportError(string).
      return Promise.resolve(
        createClientValidationError(check.error) as unknown as GenericOkResult,
      );
    }
    return source !== undefined
      ? invokeValidated("delete_profile_backup", GenericOkResultSchema, check.value, source)
      : invokeValidated("delete_profile_backup", GenericOkResultSchema, check.value);
  },

  factoryReset: (
    preserveBackups: boolean,
  ): Promise<GenericOkResult & { cleared?: string[]; preserved_backups?: boolean }> =>
    invokeValidated<[boolean], GenericOkResult & { cleared?: string[]; preserved_backups?: boolean }>(
      "factory_reset",
      asSchema<GenericOkResult & { cleared?: string[]; preserved_backups?: boolean }>(GenericOkResultSchema),
      preserveBackups,
    ),

  exportDiagnosticsZip: (): Promise<
    GenericOkResult & { path?: string; size_bytes?: number; manifest?: string[] }
  > =>
    invokeValidated<[], GenericOkResult & { path?: string; size_bytes?: number; manifest?: string[] }>(
      "export_diagnostics_zip",
      asSchema<GenericOkResult & { path?: string; size_bytes?: number; manifest?: string[] }>(
        GenericOkResultSchema,
      ),
    ),

  getDeprecationWarnings: (): Promise<
    GenericOkResult & {
      count?: number;
      warnings?: Array<{ category: string; key: string; replacement?: string; message?: string }>;
    }
  > =>
    invokeValidated(
      "get_deprecation_warnings",
      asSchema<
        GenericOkResult & {
          count?: number;
          warnings?: Array<{ category: string; key: string; replacement?: string; message?: string }>;
        }
      >(GenericOkResultSchema),
    ),

  getCacheUsage: (): Promise<
    GenericOkResult & { used_bytes?: number; used_mb?: number; quota_mb?: number; entry_count?: number }
  > =>
    invokeValidated(
      "get_cache_usage",
      asSchema<
        GenericOkResult & { used_bytes?: number; used_mb?: number; quota_mb?: number; entry_count?: number }
      >(GenericOkResultSchema),
    ),

  clearAllCache: (): Promise<
    GenericOkResult & { cleared_entries?: number; freed_bytes?: number }
  > =>
    invokeValidated<[], GenericOkResult & { cleared_entries?: number; freed_bytes?: number }>(
      "clear_all_cache",
      asSchema<GenericOkResult & { cleared_entries?: number; freed_bytes?: number }>(GenericOkResultSchema),
    ),

  getStorageUsage: (): Promise<
    GenericOkResult & {
      image_cache?: { bytes: number; files: number; path: string };
      lyrics_cache?: { bytes: number; files: number; path: string };
      spotify_cache?: { bytes: number; files: number; path: string };
      offline_summary?: { count: number; bytes: number };
      disk?: { free_bytes: number; total_bytes: number; path: string };
    }
  > =>
    invokeValidated(
      "get_storage_usage",
      asSchema<
        GenericOkResult & {
          image_cache?: { bytes: number; files: number; path: string };
          lyrics_cache?: { bytes: number; files: number; path: string };
          spotify_cache?: { bytes: number; files: number; path: string };
          offline_summary?: { count: number; bytes: number };
          disk?: { free_bytes: number; total_bytes: number; path: string };
        }
      >(GenericOkResultSchema),
    ),

  clearImageCache: (): Promise<GenericOkResult & { deleted?: number; freed_bytes?: number }> =>
    invokeValidated<[], GenericOkResult & { deleted?: number; freed_bytes?: number }>(
      "clear_image_cache",
      asSchema<GenericOkResult & { deleted?: number; freed_bytes?: number }>(GenericOkResultSchema),
    ),

  clearSpotifyCache: (): Promise<GenericOkResult & { deleted?: number; freed_bytes?: number }> =>
    invokeValidated<[], GenericOkResult & { deleted?: number; freed_bytes?: number }>(
      "clear_spotify_cache",
      asSchema<GenericOkResult & { deleted?: number; freed_bytes?: number }>(GenericOkResultSchema),
    ),

  getDeckyHealth: (): Promise<
    GenericOkResult & {
      decky_version?: string;
      plugin_runtime_ok?: boolean;
      cef_cdp_reachable?: boolean;
      cef_port?: number;
    }
  > =>
    invokeValidated(
      "get_decky_health",
      asSchema<
        GenericOkResult & {
          decky_version?: string;
          plugin_runtime_ok?: boolean;
          cef_cdp_reachable?: boolean;
          cef_port?: number;
        }
      >(GenericOkResultSchema),
    ),

  resetListeningStats: (): Promise<GenericOkResult> =>
    invokeValidated<[], GenericOkResult>("reset_listening_stats", GenericOkResultSchema),

  getInstalledGames: (
    forceRefresh?: boolean,
  ): Promise<InstalledGame[] | RpcValidationFailureEnvelope> =>
    invokeValidated<[boolean?], InstalledGame[] | RpcValidationFailureEnvelope>(
      "get_installed_games",
      asSchema<InstalledGame[] | RpcValidationFailureEnvelope>(InstalledGamesSchema),
      forceRefresh,
    ),

  getGameSoundtrackProfiles: (): Promise<
    Record<string, SoundtrackProfile> | RpcValidationFailureEnvelope
  > =>
    invokeValidated<[], Record<string, SoundtrackProfile> | RpcValidationFailureEnvelope>(
      "get_game_soundtrack_profiles",
      asSchema<Record<string, SoundtrackProfile> | RpcValidationFailureEnvelope>(
        SoundtrackProfilesSchema,
      ),
    ),

  saveGameSoundtrackProfile: (
    appId: number,
    profile: SoundtrackProfile,
  ): Promise<GenericOkResult> =>
    invokeValidated<[number, SoundtrackProfile], GenericOkResult>(
      "save_game_soundtrack_profile",
      GenericOkResultSchema,
      appId,
      profile,
    ),

  deleteGameSoundtrackProfile: (appId: number): Promise<GenericOkResult> =>
    invokeValidated<[number], GenericOkResult>("delete_game_soundtrack_profile", GenericOkResultSchema, appId),

  getListeningStats: (timeRange: StatsTimeRange): Promise<ListeningStatsResponse> =>
    invokeValidated<[StatsTimeRange], ListeningStatsResponse>(
      "get_listening_stats",
      asSchema<ListeningStatsResponse>(GenericOkResultSchema),
      timeRange,
    ),

  // ── Phase 40: Multi-Account & Steam Linking (MULTI-01, D-28) ─

  getProfiles: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "get_profiles",
      asSchema<GenericOkResult & Record<string, unknown>>(ProfilesResultSchema),
    ),

  switchProfile: (profileId: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "switch_profile",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      profileId,
    ),

  removeProfile: (profileId: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "remove_profile",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      profileId,
    ),

  renameProfile: (profileId: string, nickname: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, string], GenericOkResult & Record<string, unknown>>(
      "rename_profile",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      profileId,
      nickname,
    ),

  getSteamUsers: (): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[], GenericOkResult & Record<string, unknown>>(
      "get_steam_users",
      asSchema<GenericOkResult & Record<string, unknown>>(SteamUsersResultSchema),
    ),

  linkProfileToSteamUser: (
    profileId: string,
    steamId64?: string | null,
  ): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string, string | null], GenericOkResult & Record<string, unknown>>(
      "link_profile_to_steam_user",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      profileId,
      steamId64 ?? null,
    ),

  notifyActiveSteamUser: (steamId64: string): Promise<GenericOkResult & Record<string, unknown>> =>
    invokeValidated<[string], GenericOkResult & Record<string, unknown>>(
      "notify_active_steam_user",
      asSchema<GenericOkResult & Record<string, unknown>>(GenericOkResultSchema),
      steamId64,
    ),
};
