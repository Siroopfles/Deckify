export type {
  DuckingState,
  FeatureStatusesResult,
  PlaybackIntent,
  PlaybackState,
  PodcastShow,
  QueueItem,
  RpcEnvelope,
  RpcError,
  RpcResult,
  SpotifyDevice,
  SyncedLine,
} from "./rpc";

import type {
  ArtistItem as GeneratedArtistItem,
  PlaybackState,
} from "./rpc";

export type ArtistItem = GeneratedArtistItem;
export type FsmState = PlaybackState["state"];
export type DeviceScope = PlaybackState["device_scope"];

export type AudioBackend = "librespot" | "spotify_client";
export type AudioQuality = "96" | "160" | "320" | "lossless";

export type ViewMode =
  | "now_playing"
  | "lyrics"
  | "discovery"
  | "playlists"
  | "liked"
  | "albums"
  | "artists"
  | "recent"
  | "episodes"
  | "local"
  | "stats"
  | "search"
  | "queue"
  | "devices"
  | "soundtracks"
  | "engine";

export const ALL_MODES: ViewMode[] = [
  "now_playing",
  "lyrics",
  "discovery",
  "playlists",
  "liked",
  "albums",
  "artists",
  "recent",
  "episodes",
  "local",
  "stats",
  "search",
  "queue",
  "devices",
  "soundtracks",
  "engine",
];

export type LyricsSource = "Spotify" | "LRCLIB" | "NetEase" | "Musixmatch" | "Lyrics.ovh";
export type EqualizerPreset =
  | "flat"
  | "bass"
  | "vocal"
  | "gaming"
  | "deck_speakers"
  | "tv_soundbar"
  | "late_night"
  | "custom";

export interface TrackMeta {
  track_id?: string;
  id?: string;
  name: string;
  artist: string;
  album: string;
  artwork_url?: string | null;
  image_url?: string | null;
  duration_ms: number;
  uri?: string;
  is_liked?: boolean;
  artist_id?: string;
  album_id?: string;
  media_type?: string;
}

export interface TrackItem {
  id?: string;
  track_id?: string;
  uri?: string;
  _rowKey?: string;
  uid?: string;
  name?: string;
  artist?: string;
  album?: string;
  image_url?: string | null;
  artwork_url?: string | null;
  duration_ms?: number;
  is_liked?: boolean;
  artist_id?: string;
  album_id?: string;
  media_type?: string;
  added_at?: string;
}

export type OfflineState = "not_downloaded" | "downloading" | "downloaded" | "paused_low_space";

export interface OfflineDownloadItem {
  uri: string;
  id?: string;
  name: string;
  type: "playlist" | "album" | "episode" | "show";
  image_url?: string | null;
  offline_state: OfflineState;
  offline_progress: number;
  size_bytes?: number;
  updated_at?: number;
}

export interface JamGuest {
  id?: string;
  name?: string;
  displayName?: string;
  username?: string;
  image_url?: string | null;
  is_host?: boolean;
}

export interface JamSessionStatus {
  active: boolean;
  join_url?: string | null;
  guest_count?: number;
  is_host?: boolean;
  guests?: JamGuest[];
  error?: string | null;
}

export interface PlaylistItem {
  id: string;
  name: string;
  uri: string;
  image_url?: string;
  track_count?: number;
  can_mix?: boolean;
  is_mixed?: boolean;
  owner_id?: string;
  description?: string;
  subtitle?: string;
  is_editable?: boolean;
  collaborative?: boolean;
  offline_state?: OfflineState;
  offline_progress?: number;
  offline_size_bytes?: number;
}

export interface AlbumItem {
  id: string;
  name: string;
  artist: string;
  image_url?: string;
  track_count?: number;
  uri: string;
  offline_state?: OfflineState;
  offline_progress?: number;
  offline_size_bytes?: number;
}

export interface EpisodeItem {
  id: string;
  name: string;
  show_name: string;
  image_url?: string;
  duration_ms?: number;
  uri: string;
  release_date?: string;
  resume_position_ms?: number;
  fully_played?: boolean;
  offline_state?: OfflineState;
  offline_progress?: number;
  offline_size_bytes?: number;
}

export interface ShowItem {
  id: string;
  name: string;
  publisher?: string;
  image_url?: string;
  total_episodes?: number;
  uri: string;
  offline_state?: OfflineState;
  offline_progress?: number;
  offline_size_bytes?: number;
}

export type EpisodeFilter = "all" | "unplayed" | "in_progress";

export interface FolderItem {
  id: string;
  name: string;
  uri?: string;
  source?: string;
  playlist_ids: string[];
  playlists: PlaylistItem[];
  subfolders?: FolderItem[];
}

export interface LyricsLine {
  time_ms: number;
  text: string;
}

export interface AudioStreamInfo {
  application?: string;
  sample_spec?: string;
  sample_rate_hz?: number;
  bit_depth?: number;
  is_lossless_rate?: boolean;
  format_label?: string;
  resample_method?: string;
  active?: boolean;
}

export interface AudioSinkInfo {
  name: string;
  description: string;
  is_default: boolean;
  is_active?: boolean;
}

export type DockStatusState =
  | "disabled"
  | "monitoring"
  | "docked"
  | "bluetooth_held"
  | "manual_override";

export interface DockStatusInfo {
  status: DockStatusState;
  active_sink: string | null;
  active_sink_label: string;
  pre_dock_sink: string | null;
  manual_override: boolean;
}

export interface HeldBookmarkInfo {
  track_uri: string;
  context_uri?: string;
  position_ms: number;
  was_playing: boolean;
  track_name?: string;
  artist?: string;
  saved_at: number;
}

export interface ResilienceStatusInfo {
  onevent_healthy: boolean;
  poll_interval_s: number;
  polling_mode: "onevent" | "fallback";
  last_event_at: number | null;
  held_bookmark: HeldBookmarkInfo | null;
  held_reason: "expired" | "remote_active" | null;
  recovering: boolean;
}

export type MprisBadgeState = "active" | "proxy_unavailable" | "disabled";

export type AccentThemeMode = "spotify_green" | "dynamic_album" | "steamos_blue";
export type EcoStatusState = "on_battery_active" | "bypassed" | "engine_sleeping";

export interface EcoStatusInfo {
  enabled: boolean;
  has_battery: boolean;
  on_battery: boolean;
  is_docked: boolean;
  is_game_running: boolean;
  animations_suspended: boolean;
  engine_sleeping: boolean;
  sleep_spotify_client: boolean;
  timeout_minutes: number;
  paused_seconds: number;
  status: EcoStatusState;
}

export interface MprisStatusInfo {
  enabled: boolean;
  bus_registered: boolean;
  proxy_running: boolean;
  proxy_managed: boolean;
  proxy_available: boolean;
  status: MprisBadgeState;
  bus_name: string;
}

export type PinnedItemType = "playlist" | "album" | "liked_songs";

export interface PinnedPlaylistItem {
  uri: string;
  name: string;
  type: PinnedItemType;
  image_url?: string | null;
}

export type ChordActionId =
  | "previous"
  | "next"
  | "play_pause"
  | "volume_up"
  | "volume_down"
  | "toggle_like"
  | "cycle_pinned"
  | "toggle_lyrics"
  | "voice_search"
  | "pocket_mode";

export type ChordBindingsMap = Partial<Record<ChordActionId, number[]>>;

export interface EngineSettings {
  device_name?: string;
  device_name_customized?: boolean;
  audio_backend: AudioBackend;
  audio_quality: AudioQuality;
  bitrate: number;
  bit_perfect_clock?: boolean;
  normalisation: boolean;
  normalisation_gain_type?: "track" | "album" | "auto";
  normalisation_pregain?: number;
  auto_ducking?: boolean;
  auto_ducking_volume?: number;
  duck_fade_down_duration?: number;
  duck_fade_up_duration?: number;
  ducking_mode?: DuckingMode;
  ducking_proportional_pct?: number;
  voice_ducking_enabled?: boolean;
  voice_ducking_volume?: number;
  voice_ducking_hold_delay?: number;
  eq_preset?: EqualizerPreset;
  eq_custom_bands?: number[];
  eq_preamp_mode?: "auto" | "manual";
  eq_preamp_db?: number;
  bluetooth_audio_profiles?: Record<string, BluetoothAudioProfile>;
  audio_latency_offset_ms?: number;
  sink_latency_offsets?: Record<string, number>;
  auto_mute_on_overlay?: boolean;
  auto_mute_action?: "fade_mute" | "pause";
  cutscene_auto_pause_enabled?: boolean;
  cutscene_action?: "pause" | "duck";
  cutscene_threshold_db?: number;
  cutscene_hold_ms?: number;
  cutscene_resume_ms?: number;
  cutscene_duck_pct?: number;
  dock_auto_switch_enabled?: boolean;
  dock_target_sink?: string;
  dock_respect_bluetooth?: boolean;
  dock_pause_on_undock?: boolean;
  dock_toast_enabled?: boolean;
  auto_pause_on_sink_loss?: boolean;
  voice_search_enabled?: boolean;
  voice_search_binary_path?: string;
  voice_search_model?: "tiny" | "base" | "small";
  voice_search_language?: string;
  voice_search_mic_source?: string;
  overlay_enabled?: boolean;
  overlay_position?: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  overlay_autohide?: boolean;
  overlay_show_progress?: boolean;
  overlay_lyrics_enabled?: boolean;
  overlay_lyrics_offset_ms?: number;
  overlay_autohide_duration_s?: number;
  romanize_lyrics_enabled?: boolean;
  romanize_display_style?: "dual" | "romanized_only";
  romanize_overlay_enabled?: boolean;
  overlay_lyrics_translation_enabled?: boolean;
  lyrics_karaoke_enabled?: boolean;
  lyrics_translation_enabled?: boolean;
  lyrics_translation_scale?: number;
  netease_enrichment_enabled?: boolean;
  audio_features_badges_enabled?: boolean;
  audio_features_key_format?: "standard" | "camelot";
  audio_features_external_fallback?: boolean;
  toast_enabled?: boolean;
  toast_sound_enabled?: boolean;
  toast_position?: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  silent_banner_enabled?: boolean;
  silent_banner_position?: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  accent_theme?: AccentThemeMode;
  ui_language?: "auto" | "en" | "nl" | "de" | "fr" | "es" | "ja" | "zh-CN" | "ko" | "pt-BR";
  show_controller_hints?: boolean;
  tv_auto_activate_mode?: TvAutoActivateMode;
  tv_visualizer_enabled?: boolean;
  tv_visualizer_style?: TvVisualizerStyle;
  tv_burnin_guard_enabled?: boolean;
  tv_layout_override?: TvLayoutOverride;
  tv_mini_hud_mode?: "auto" | "on" | "off";
  tv_mini_hud_always_visible?: boolean;
  canvas_enabled?: boolean;
  canvas_overlay_enabled?: boolean;
  spotify_client_id?: string;
  gapless: boolean;
  crossfade_seconds?: number;
  autoplay: boolean;
  preferred_podcast_speed?: number;
  sleep_timer_fade_enabled?: boolean;
  sleep_timer_fade_duration?: number;
  resilience_auto_resume?: boolean;
  resilience_bookmark_expiry_hours?: number;
  resilience_bookmark_never_expires?: boolean;
  resilience_toast_enabled?: boolean;
  resilience_prompt_held_enabled?: boolean;
  playlist_folders?: FolderItem[];
  spotify_folder_tree?: FolderItem[];
  pinned_playlists?: PinnedPlaylistItem[];
  search_history?: string[];
  feature_kill_switches?: Record<string, boolean>;
  safe_mode_active?: boolean;
  safe_mode_snapshot?: Record<string, boolean> | null;
  mpris_enabled?: boolean;
  mpris_auto_proxy?: boolean;
  eco_mode_enabled?: boolean;
  eco_timeout_minutes?: number;
  eco_sleep_spotify_client?: boolean;
  travel_mode_enabled?: boolean;
  travel_mode_manual?: boolean;
  travel_mode_auto_enabled?: boolean;
  travel_mode_show_when_online?: boolean;
  offline_min_free_gb?: number;
  offline_storage_path?: string;
  local_music_dirs?: string[];
  cache_quota_mb?: number;
  stats_tracking_enabled?: boolean;
  onboarding_completed?: boolean;
  scopes_version?: number;
  wol_hosts?: Record<string, unknown>[];
  ha_enabled?: boolean;
  ha_webhook_url?: string;
  ha_mqtt_host?: string;
  ha_mqtt_port?: number;
  ha_mqtt_topic?: string;
  ha_allow_non_local?: boolean;
  ha_privacy_redact?: boolean;
  gamepad_chords_enabled?: boolean;
  desktop_chords_opt_in?: boolean;
  gamepad_chord_bindings?: ChordBindingsMap;
  trigger_nav_enabled?: boolean;
  trigger_seek_seconds?: number;
  trigger_page_size?: number;
  game_audio_profiles?: Record<string, GameAudioProfile>;
  active_game_override_snapshot?: Record<string, unknown> | null;
  soundtrack_launch_debounce?: number;
  soundtrack_exit_debounce?: number;
  soundtrack_unbound_policy?: "keep_playing" | "pause";
  soundtrack_default_playlist?: string;
  soundtrack_default_mode?: "remember_position" | "fresh_start";
  spotify_client_installed?: boolean;
}

export type TvAutoActivateMode = "off" | "on_open" | "live_hotplug";
export type TvLayoutOverride = "auto" | "tv" | "handheld";
export type TvVisualizerStyle = "left_bars" | "bottom_strip" | "mirrored_bars";

export interface SpectrumBandsEvent {
  bands: number[];
  active: boolean;
  reason?: "playing" | "paused" | "remote_device" | "eco_mode" | "parec_unavailable" | "closed";
}

export interface TvContextInfo {
  is_steam_machine: boolean;
  is_tv_connected: boolean;
  has_external_tv_sink?: boolean;
  hardware_label: string;
}

export type DuckingMode = "proportional" | "fixed";

export interface ActiveGameOverrideInfo {
  app_id: number | null;
  app_name: string;
  eq_preset: EqualizerPreset;
}

export interface DevicesResponse {
  ok: boolean;
  devices?: import("./rpc").SpotifyDevice[];
  local_device_name?: string;
  local_hostname?: string;
  local_hardware_label?: string;
  audio_backend?: string;
  engine_running?: boolean;
  engine_sleeping?: boolean;
  error?: string;
}

export interface SleepTimerStatus {
  active: boolean;
  remaining_seconds: number;
  shutdown_on_finish: boolean;
  end_of_track?: boolean;
  fading?: boolean;
}

export interface StatusResponse {
  state?: FsmState;
  seq?: number;
  device_scope?: DeviceScope;
  device_name?: string | null;
  boot_id?: string | null;
  error_message?: string | null;
  authenticated: boolean;
  librespot_running: boolean;
  spotify_client_running?: boolean;
  running?: boolean;
  audio_backend?: AudioBackend;
  play_state: string | null;
  track: TrackMeta | null;
  track_meta?: TrackMeta | null;
  position_ms: number;
  duration_ms?: number;
  is_playing: boolean;
  volume: number | null;
  shuffle_state?: boolean;
  repeat_state?: "off" | "context" | "track";
  is_liked?: boolean;
  context_uri?: string | null;
  active_device?: { id: string; name: string; type: string } | null;
  audio_stream_info?: AudioStreamInfo | null;
  engine_settings?: EngineSettings;
  settings?: EngineSettings;
  sleep_timer?: SleepTimerStatus;
  dock_status?: DockStatusInfo;
  resilience_status?: ResilienceStatusInfo;
  mpris_status?: MprisStatusInfo;
  eco_status?: EcoStatusInfo;
  active_game_app_id?: number | null;
  active_game_override?: ActiveGameOverrideInfo | null;
  playback_speed?: number;
  ai_dj_active?: boolean;
  ai_dj_speaking?: boolean;
  travel_mode_enabled?: boolean;
  travel_mode_manual?: boolean;
  travel_mode_auto_enabled?: boolean;
  travel_mode_show_when_online?: boolean;
  offline_min_free_gb?: number;
  offline_storage_path?: string;
  jam_session?: JamSessionStatus | null;
  tv_context?: TvContextInfo | null;
  stats_tracking_enabled?: boolean;
  has_acp5x?: boolean;
  effective_latency_offset_ms?: number;
}

export interface BluetoothAudioProfile {
  prefix: string;
  display_name?: string;
  eq_preset?: EqualizerPreset | null;
  eq_custom_bands?: number[] | null;
  eq_preamp_mode?: "auto" | "manual" | null;
  eq_preamp_db?: number | null;
  target_volume?: number | null;
  latency_offset_ms?: number | null;
}

export interface GameAudioProfile {
  volume: number;
  ducking: boolean;
  ducking_level?: number;
}

export interface GameAudioSettings {
  enabled: boolean;
  profiles: Record<string, GameAudioProfile>;
  global_ducking: boolean;
}

export interface InstalledGame {
  app_id: number;
  name: string;
  is_steam?: boolean;
  is_non_steam?: boolean;
  icon_url?: string;
  exe?: string;
  is_running?: boolean;
}

export interface SoundtrackPlaylist {
  uri: string;
  name: string;
  image?: string;
}

export type SoundtrackMode = "shuffle" | "random" | "rotation";

export interface SoundtrackProfile {
  app_id: number;
  app_name: string;
  playlists: SoundtrackPlaylist[];
  mode: SoundtrackMode;
  rotation_index: number;
  resume_mode: "remember_position" | "fresh_start";
  always_auto_start: boolean;
  exit_policy: "restore_snapshot" | "pause" | "keep_playing";
  volume_override: number | null;
  ducking_override: boolean | null;
  eq_preset?: EqualizerPreset | null;
  eq_custom_bands?: number[] | null;
  ducking_level_override?: number | null;
  auto_mute_overlay_override?: boolean | null;
  last_track_uri?: string;
  last_position_ms?: number;
}


export type DiscoveryTimeRange = "short_term" | "medium_term" | "long_term";

export interface DiscoveryMixItem extends PlaylistItem {
  subtitle?: string;
  is_album?: boolean;
  kind?: "core" | "blend" | "dj" | "editorial";
}

export type SearchFilterTab =
  | "all"
  | "tracks"
  | "artists"
  | "albums"
  | "playlists"
  | "podcasts"
  | "episodes";

export interface SearchResults {
  tracks?: TrackItem[];
  artists?: ArtistItem[];
  albums?: AlbumItem[];
  playlists?: PlaylistItem[];
  shows?: ShowItem[];
  episodes?: EpisodeItem[];
}

export interface NavHistoryEntry {
  mode: ViewMode;
  activeAlbum: AlbumItem | null;
  activeArtist: ArtistItem | null;
  activePlaylist: PlaylistItem | null;
  activeShow: ShowItem | null;
  scrollTop: number;
  focusLabel?: string;
  focusTrackId?: string;
}

export interface DiscoveryFeedResponse {
  ok: boolean;
  time_range?: DiscoveryTimeRange;
  made_for_you?: DiscoveryMixItem[];
  made_for_you_fallback?: boolean;
  blends?: DiscoveryMixItem[];
  dj?: DiscoveryMixItem | null;
  cdp_active?: boolean;
  top_tracks?: TrackItem[];
  top_artists?: ArtistItem[];
  new_releases?: AlbumItem[];
  needs_reauth?: boolean;
  rate_limited?: boolean;
  stale?: boolean;
  retry_after?: number;
  error?: string;
}

export interface SearchBrowseCategory {
  id: string;
  name: string;
  image_url?: string | null;
  uri?: string;
}

export interface SearchBrowseCategoriesResponse {
  ok: boolean;
  categories?: SearchBrowseCategory[];
  retryable?: boolean;
  error?: string;
}

export interface BrowseCategoryPlaylistsResponse {
  ok: boolean;
  category_id?: string;
  category_name?: string;
  playlists?: PlaylistItem[];
  error?: string;
}

export type StatsTimeRange = "week" | "month" | "all_time";

export interface StatsTrackEntry {
  id: string;
  name: string;
  artist?: string;
  artist_id?: string;
  album?: string;
  show_name?: string;
  show_id?: string;
  image_url?: string | null;
  uri?: string;
  ms: number;
  play_count: number;
  last_played_at?: string;
  is_spoken?: boolean;
}

export interface StatsArtistEntry {
  id: string;
  name: string;
  image_url?: string | null;
  ms: number;
  play_count: number;
  last_played_at?: string;
}

export interface StatsPodcastShowEntry {
  id: string;
  name: string;
  image_url?: string | null;
  ms: number;
  play_count: number;
  last_played_at?: string;
}

export interface StatsGamePairingEntry {
  app_id: number;
  name: string;
  icon_url?: string | null;
  total_ms: number;
  top_tracks: StatsTrackEntry[];
}

export interface ListeningStatsResponse {
  ok: boolean;
  time_range?: StatsTimeRange;
  total_ms?: number;
  music_ms?: number;
  podcast_ms?: number;
  top_tracks?: StatsTrackEntry[];
  top_artists?: StatsArtistEntry[];
  top_episodes?: StatsTrackEntry[];
  top_shows?: StatsPodcastShowEntry[];
  game_pairings?: StatsGamePairingEntry[];
  days_tracked?: number;
  error?: string;
}

export interface ProfileBackupSummary {
  game_profiles?: number;
  pinned_playlists?: number;
  lyric_offsets?: number;
  listening_hours?: number;
}

export interface ProfileBackupEntry {
  filename: string;
  created_at: string;
  size_bytes: number;
  deckify_version?: string;
  summary: ProfileBackupSummary;
}

export interface ProfileBackupRestoreResult {
  ok: boolean;
  mode?: "replace" | "merge";
  settings?: EngineSettings;
  lyrics_offsets?: Record<string, number>;
  warnings?: string[];
  error?: string;
}
export const OPTIONAL_FEATURE_IDS = [
  "cdp_bridge",
  "spectrum",
  "eco",
  "soundtrack",
  "mpris",
  "equalizer",
  "dock",
  "romanize",
  "stats",
  "backup",
  "input_chords",
  "sleep_timer",
] as const;

export type OptionalFeatureId = (typeof OPTIONAL_FEATURE_IDS)[number];

export interface FeatureStatus {
  feature_id: OptionalFeatureId;
  label: string;
  enabled: boolean;
  running: boolean;
  quarantined: boolean;
  last_error?: string | null;
}

export const OPTIONAL_FEATURE_LABELS: Record<OptionalFeatureId, string> = {
  cdp_bridge: "Steam CEF CDP Bridge",
  spectrum: "PipeWire Spectrum Visualizer",
  eco: "Handheld Battery Eco-Mode",
  soundtrack: "Game-Specific Soundtracks",
  mpris: "MPRIS2 D-Bus Bridge",
  equalizer: "PipeWire 10-Band Equalizer",
  dock: "Docked Audio-Switching",
  romanize: "CJK Lyrics Romanization",
  stats: "Deck Wrapped Listening Stats",
  backup: "Profile Backup & Restore",
  input_chords: "Global Controller Chords",
  sleep_timer: "Gentle Sleep Timer",
};

export function normalizeFeatureStatuses(res: unknown): FeatureStatus[] {
  const list = Array.isArray(res)
    ? res
    : res && typeof res === "object" && Array.isArray((res as { features?: unknown }).features)
      ? (res as { features: unknown[] }).features
      : [];
  return list.filter((s): s is FeatureStatus => Boolean(s) && typeof s === "object" && "feature_id" in s);
}

export function isFeatureActive(
  statuses: FeatureStatus[] | undefined | null,
  featureId: OptionalFeatureId
): boolean {
  if (!Array.isArray(statuses) || statuses.length === 0) return true;
  const entry = statuses.find((s) => Boolean(s) && s.feature_id === featureId);
  if (!entry) return true;
  return entry.enabled !== false && entry.quarantined !== true;
}
