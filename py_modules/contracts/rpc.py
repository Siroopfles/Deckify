"""Typed RPC method specifications and response contracts."""

from dataclasses import dataclass
from typing import Any, Literal

from py_modules.contracts.common import contract
from py_modules.contracts.features import FeatureStatus
from py_modules.contracts.library import QueueItem, SyncedLine
from py_modules.contracts.playback import SpotifyDevice


@dataclass(frozen=True)
class RpcMethodSpec:
    """Declarative specification for a Deckify backend RPC endpoint."""

    name: str
    args: tuple[str, ...]
    return_type: str


@contract(passthrough=False)
@dataclass
class StartEngineResult:
    """Result from start_librespot."""

    ok: bool
    error: str | None = None
    pid: int | None = None
    audio_backend: str | None = None
    message: str | None = None


@contract(passthrough=False)
@dataclass
class AuthStatusResult:
    """Result from get_auth_status."""

    authenticated: bool
    needs_reauth: bool


@contract(passthrough=False)
@dataclass
class StartOAuthResult:
    """Result from start_oauth."""

    ok: bool
    landing_url: str | None = None
    redirect_uri: str | None = None
    purpose: str | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class PendingClientIdResult:
    """Result from get/confirm/reject_pending_client_id (gap-fix 47-02).

    ``masked_client_id`` is a preview only; the full offered value never
    leaves the backend before Deck confirmation.
    """

    ok: bool
    pending: bool | None = None
    masked_client_id: str | None = None
    expires_in_seconds: int | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class SeekResult:
    """Result from seek_playback."""

    ok: bool
    position_ms: int | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class ShuffleResult:
    """Result from set_shuffle."""

    ok: bool
    shuffle_state: bool | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class RepeatResult:
    """Result from set_repeat."""

    ok: bool
    repeat_state: Literal["off", "context", "track"] | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class GenericOkResult:
    """Flexible { ok, error } response allowing endpoint-specific extra fields."""

    ok: bool
    error: str | None = None


@contract(passthrough=True)
@dataclass
class ImageResult:
    """Result from get_image."""

    ok: bool
    data_url: str | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class SteamosModeResult:
    """Result from get_steamos_mode."""

    ok: bool | None = None
    mode: str | None = None


@contract(passthrough=True)
@dataclass
class OfflineOutboxStateResult:
    """Result from get_offline_outbox_state."""

    ok: bool | None = None
    pending_count: int | None = None
    failed_count: int | None = None


@contract(passthrough=True)
@dataclass
class SpotifyClientAuthStatusResult:
    """Result from get_spotify_client_auth_status."""

    ok: bool
    running: bool | None = None
    logged_in: bool | None = None
    auth_url: str | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class JamStatusResult:
    """Result from start_spotify_jam and get_jam_status."""

    ok: bool
    active: bool | None = None
    join_url: str | None = None
    guest_count: int | None = None
    is_host: bool | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class ToggleLikeResult:
    """Result from toggle_like_track and toggle_like."""

    ok: bool
    is_liked: bool | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class DevicesResult:
    """Result from get_devices."""

    ok: bool
    devices: list[SpotifyDevice] | None = None
    error: str | None = None
    local_device_name: str | None = None


@contract(passthrough=False)
@dataclass
class SettingMutationResult:
    """Result from set_setting."""

    ok: bool
    settings: dict[str, Any] | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class DuckingMutationResult:
    """Result from trigger_ducking."""

    ok: bool
    is_ducked: bool | None = None
    ducked: bool | None = None
    skipped: str | None = None
    effective_volume: int | None = None
    has_game_override: bool | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class LyricsResult:
    """Result from get_lyrics."""

    ok: bool
    synced_lyrics: str | None = None
    plain_lyrics: str | None = None
    source: str | None = None
    cached: bool | None = None
    romanized_lines: list[SyncedLine] | None = None
    romanized_plain: list[str | None] | None = None
    romalrc: str | None = None
    klyric: str | None = None
    tlyric: str | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class LyricsOffsetResult:
    """Result from get_track_lyrics_offset."""

    ok: bool
    offset_ms: int | None = None
    track_id: str | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class PlaybackSpeedResult:
    """Result from set_playback_speed."""

    ok: bool
    speed: float | None = None
    unsupported_backend: bool | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class TravelModeResult:
    """Result from set_travel_mode."""

    ok: bool
    success: bool | None = None
    travel_mode_enabled: bool | None = None
    travel_mode_auto_enabled: bool | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class QueueResult:
    """Result from get_queue."""

    ok: bool
    currently_playing: QueueItem | None = None
    queue: list[QueueItem] | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class FeatureStatusesResult:
    """Result from get_feature_statuses."""

    ok: bool | None = None
    features: list[FeatureStatus] | None = None


@contract(passthrough=True)
@dataclass
class LocalLibraryResult:
    """Result from get_local_library."""

    ok: bool
    tracks: list[dict[str, Any]] | None = None
    artists: list[dict[str, Any]] | None = None
    albums: list[dict[str, Any]] | None = None
    folders: list[dict[str, Any]] | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class ProfilesResult:
    """Result from get_profiles (never includes OAuth tokens)."""

    ok: bool
    active_profile_id: str | None = None
    profiles: list[dict[str, Any]] | None = None
    max_profiles: int | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class SteamUsersResult:
    """Result from get_steam_users."""

    ok: bool
    users: list[dict[str, Any]] | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class LatencyOffsetResult:
    """Result from get_effective_latency_offset."""

    ok: bool
    offset_ms: int | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class VoiceSearchStatusResult:
    """Result from get_voice_search_status."""

    ok: bool
    enabled: bool | None = None
    available: bool | None = None
    reason: str | None = None
    state: str | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class TrackCanvasResult:
    """Result from get_track_canvas."""

    ok: bool
    canvas_url: str | None = None
    fallback: bool | None = None
    reason: str | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class PocketModeStatusResult:
    """Result from get_pocket_mode_status."""

    ok: bool
    active: bool | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class HaSecretsResult:
    """Result from save_ha_secrets and clear_ha_secrets."""

    ok: bool
    has_webhook_token: bool | None = None
    has_mqtt_credentials: bool | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class HaStatusResult:
    """Result from get_ha_status."""

    ok: bool
    enabled: bool | None = None
    has_webhook_token: bool | None = None
    has_mqtt_credentials: bool | None = None
    webhook_configured: bool | None = None
    mqtt_configured: bool | None = None
    allow_non_local: bool | None = None
    privacy_redact: bool | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class SafeModeCheck:
    """Single check entry inside SafeModeDiagnosticsResult."""

    id: str
    name: str
    ok: bool
    status: str
    detail: str
    affected_features: list[str] | None = None
    evidence: list[str] | None = None


@contract(passthrough=True)
@dataclass
class SafeModeDiagnosticsResult:
    """Result from run_safe_mode_diagnostics."""

    ok: bool
    healthy: bool | None = None
    checks: list[SafeModeCheck] | None = None
    failing_features: list[str] | None = None
    safe_mode_active: bool | None = None
    has_snapshot: bool | None = None
    snapshot_features: dict[str, bool] | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class SafeModeStatusResult:
    """Result from get_safe_mode_status."""

    ok: bool
    safe_mode_active: bool | None = None
    has_snapshot: bool | None = None
    snapshot_features: dict[str, bool] | None = None
    quarantined_features: list[str] | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class MprisStatusResult:
    """Result from get_mpris_status."""

    ok: bool | None = None
    enabled: bool | None = None
    running: bool | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class ResilienceStatusResult:
    """Result from get_resilience_status."""

    ok: bool | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class TvContextResult:
    """Result from get_tv_context."""

    ok: bool | None = None
    error: str | None = None


@contract(passthrough=True)
@dataclass
class LocaleResult:
    """Result from get_locale."""

    ok: bool
    code: str | None = None
    dictionary: dict[str, Any] | None = None
    error: str | None = None


RPC_SPECS: dict[str, RpcMethodSpec] = {
    "get_status": RpcMethodSpec("get_status", (), "StatusResponse"),
    "control_playback": RpcMethodSpec("control_playback", ("str", "str"), "RpcResult"),
    "start_librespot": RpcMethodSpec("start_librespot", (), "StartEngineResult"),
    "stop_librespot": RpcMethodSpec("stop_librespot", (), "RpcResult"),
    "start_oauth": RpcMethodSpec("start_oauth", ("str", "str"), "StartOAuthResult"),
    "get_auth_status": RpcMethodSpec("get_auth_status", (), "AuthStatusResult"),
    "get_pending_client_id": RpcMethodSpec("get_pending_client_id", (), "PendingClientIdResult"),
    "confirm_pending_client_id": RpcMethodSpec("confirm_pending_client_id", (), "PendingClientIdResult"),
    "reject_pending_client_id": RpcMethodSpec("reject_pending_client_id", (), "PendingClientIdResult"),
    "set_volume": RpcMethodSpec("set_volume", ("int",), "RpcResult"),
    "seek_playback": RpcMethodSpec("seek_playback", ("int", "str"), "SeekResult"),
    "set_shuffle": RpcMethodSpec("set_shuffle", ("bool", "str"), "ShuffleResult"),
    "set_repeat": RpcMethodSpec("set_repeat", ("str", "str"), "RepeatResult"),
    "toggle_like_track": RpcMethodSpec("toggle_like_track", ("str", "bool | None"), "ToggleLikeResult"),
    "toggle_like": RpcMethodSpec("toggle_like", ("str", "bool | None"), "ToggleLikeResult"),
    "get_settings": RpcMethodSpec("get_settings", (), "dict[str, Any]"),
    "set_setting": RpcMethodSpec("set_setting", ("str", "Any"), "SettingMutationResult"),
    "get_devices": RpcMethodSpec("get_devices", (), "DevicesResult"),
    "transfer_playback": RpcMethodSpec("transfer_playback", ("str",), "RpcResult"),
    "trigger_ducking": RpcMethodSpec("trigger_ducking", ("bool", "str", "int | None"), "DuckingMutationResult"),
    "get_ducking_state": RpcMethodSpec("get_ducking_state", (), "DuckingState"),
    "handle_app_lifetime_event": RpcMethodSpec("handle_app_lifetime_event", ("int", "bool"), "RpcResult"),
    "bind_current_music_to_game": RpcMethodSpec("bind_current_music_to_game", ("int", "str"), "RpcResult"),
    "quick_play_pinned": RpcMethodSpec("quick_play_pinned", ("str", "str"), "RpcResult"),
    "get_queue": RpcMethodSpec("get_queue", (), "QueueResult"),
    "get_lyrics": RpcMethodSpec("get_lyrics", ("str", "str", "int", "int", "str", "bool"), "LyricsResult"),
    "get_track_lyrics_offset": RpcMethodSpec("get_track_lyrics_offset", ("str",), "LyricsOffsetResult"),
    "restore_bookmark": RpcMethodSpec("restore_bookmark", (), "RpcResult"),
    "dismiss_bookmark": RpcMethodSpec("dismiss_bookmark", (), "RpcResult"),
    "set_playback_speed": RpcMethodSpec("set_playback_speed", ("float",), "PlaybackSpeedResult"),
    "set_travel_mode": RpcMethodSpec("set_travel_mode", ("bool", "bool", "bool | None"), "TravelModeResult"),
    "get_feature_statuses": RpcMethodSpec("get_feature_statuses", (), "FeatureStatusesResult"),
    "get_image": RpcMethodSpec("get_image", ("str",), "ImageResult"),
    "play_track": RpcMethodSpec(
        "play_track", ("str | None", "str | None", "list[str] | None", "int", "int | None"), "GenericOkResult"
    ),
    "play_tracks": RpcMethodSpec(
        "play_tracks", ("str | None", "str | None", "list[str] | None", "int", "int | None"), "GenericOkResult"
    ),
    "start_radio": RpcMethodSpec("start_radio", ("str", "str", "str", "str", "str"), "GenericOkResult"),
    "get_artist_all_tracks": RpcMethodSpec("get_artist_all_tracks", ("str", "int", "int"), "GenericOkResult"),
    "get_artist_info": RpcMethodSpec("get_artist_info", ("str",), "GenericOkResult"),
    "add_to_queue": RpcMethodSpec("add_to_queue", ("str", "str"), "GenericOkResult"),
    "reorder_queue_track": RpcMethodSpec(
        "reorder_queue_track", ("int", "int", "str", "list[dict[str, Any]] | None"), "GenericOkResult"
    ),
    "remove_queue_track": RpcMethodSpec(
        "remove_queue_track", ("int", "str", "str", "list[dict[str, Any]] | None"), "GenericOkResult"
    ),
    "clear_queue": RpcMethodSpec("clear_queue", (), "GenericOkResult"),
    "add_track_to_playlist": RpcMethodSpec("add_track_to_playlist", ("str", "str"), "GenericOkResult"),
    "remove_track_from_playlist": RpcMethodSpec(
        "remove_track_from_playlist", ("str", "str", "int | None", "str"), "GenericOkResult"
    ),
    "create_playlist": RpcMethodSpec("create_playlist", ("str", "bool", "str"), "GenericOkResult"),
    "update_playlist_details": RpcMethodSpec("update_playlist_details", ("str", "str", "str"), "GenericOkResult"),
    "delete_playlist": RpcMethodSpec("delete_playlist", ("str",), "GenericOkResult"),
    "reorder_playlist_tracks": RpcMethodSpec(
        "reorder_playlist_tracks", ("str", "int", "int", "str", "str"), "GenericOkResult"
    ),
    "manage_playlist_folder": RpcMethodSpec(
        "manage_playlist_folder", ("str", "str", "str", "str", "list[dict[str, Any]] | None"), "GenericOkResult"
    ),
    "get_playlist_folders": RpcMethodSpec("get_playlist_folders", (), "GenericOkResult"),
    "get_playlists": RpcMethodSpec("get_playlists", ("int",), "GenericOkResult"),
    "get_playlist_tracks": RpcMethodSpec("get_playlist_tracks", ("str", "int", "bool", "int"), "GenericOkResult"),
    "play_ai_dj": RpcMethodSpec("play_ai_dj", ("str",), "GenericOkResult"),
    "get_saved_albums": RpcMethodSpec("get_saved_albums", ("int",), "GenericOkResult"),
    "get_album_tracks": RpcMethodSpec("get_album_tracks", ("str", "int"), "GenericOkResult"),
    "get_followed_artists": RpcMethodSpec("get_followed_artists", (), "GenericOkResult"),
    "get_artist_top_tracks": RpcMethodSpec("get_artist_top_tracks", ("str",), "GenericOkResult"),
    "get_artist_albums": RpcMethodSpec("get_artist_albums", ("str", "int"), "GenericOkResult"),
    "get_liked_tracks": RpcMethodSpec("get_liked_tracks", ("int", "bool"), "GenericOkResult"),
    "get_recently_played": RpcMethodSpec("get_recently_played", ("int",), "GenericOkResult"),
    "get_saved_episodes": RpcMethodSpec("get_saved_episodes", ("int",), "GenericOkResult"),
    "get_saved_shows": RpcMethodSpec("get_saved_shows", ("int",), "GenericOkResult"),
    "set_track_lyrics_offset": RpcMethodSpec("set_track_lyrics_offset", ("str", "int"), "GenericOkResult"),
    "set_native_playlist_mix": RpcMethodSpec("set_native_playlist_mix", ("str", "bool", "bool"), "GenericOkResult"),
    "set_native_mix": RpcMethodSpec("set_native_mix", ("str", "bool", "bool"), "GenericOkResult"),
    "get_show_episodes": RpcMethodSpec("get_show_episodes", ("str", "int"), "GenericOkResult"),
    "get_offline_downloads_list": RpcMethodSpec("get_offline_downloads_list", (), "GenericOkResult"),
    "toggle_offline_download": RpcMethodSpec(
        "toggle_offline_download", ("str", "bool", "dict[str, Any] | None"), "GenericOkResult"
    ),
    "start_spotify_jam": RpcMethodSpec("start_spotify_jam", (), "JamStatusResult"),
    "get_jam_status": RpcMethodSpec("get_jam_status", (), "JamStatusResult"),
    "end_spotify_jam": RpcMethodSpec("end_spotify_jam", (), "GenericOkResult"),
    "switch_audio_backend": RpcMethodSpec("switch_audio_backend", ("str",), "GenericOkResult"),
    "set_tv_mode_active": RpcMethodSpec("set_tv_mode_active", ("bool",), "GenericOkResult"),
    "replay_offline_mutations": RpcMethodSpec("replay_offline_mutations", (), "GenericOkResult"),
    "clear_offline_outbox": RpcMethodSpec("clear_offline_outbox", ("str | None",), "GenericOkResult"),
    "get_offline_outbox_state": RpcMethodSpec("get_offline_outbox_state", (), "OfflineOutboxStateResult"),
    "get_steamos_mode": RpcMethodSpec("get_steamos_mode", (), "SteamosModeResult"),
    "get_discovery_feed": RpcMethodSpec("get_discovery_feed", ("str", "bool"), "GenericOkResult"),
    "search_spotify": RpcMethodSpec("search_spotify", ("str", "str", "int", "int"), "GenericOkResult"),
    "get_search_browse_categories": RpcMethodSpec("get_search_browse_categories", (), "GenericOkResult"),
    "get_browse_category_playlists": RpcMethodSpec("get_browse_category_playlists", ("str", "str"), "GenericOkResult"),
    "pull_playback_to_deck": RpcMethodSpec("pull_playback_to_deck", (), "GenericOkResult"),
    "set_device_volume": RpcMethodSpec("set_device_volume", ("str", "int"), "GenericOkResult"),
    "start_spotify_client": RpcMethodSpec("start_spotify_client", (), "GenericOkResult"),
    "create_profile_backup": RpcMethodSpec(
        "create_profile_backup", ("str", "str", "dict[str, Any] | None"), "GenericOkResult"
    ),
    "list_profile_backups": RpcMethodSpec("list_profile_backups", ("str",), "GenericOkResult"),
    "preview_profile_backup": RpcMethodSpec("preview_profile_backup", ("str", "str"), "GenericOkResult"),
    "restore_profile_backup": RpcMethodSpec("restore_profile_backup", ("str", "str", "str", "bool"), "GenericOkResult"),
    "delete_profile_backup": RpcMethodSpec("delete_profile_backup", ("str", "str"), "GenericOkResult"),
    "factory_reset": RpcMethodSpec("factory_reset", ("bool",), "GenericOkResult"),
    "export_diagnostics_zip": RpcMethodSpec("export_diagnostics_zip", (), "GenericOkResult"),
    "clear_lyrics_cache": RpcMethodSpec("clear_lyrics_cache", (), "GenericOkResult"),
    "set_eq_bands": RpcMethodSpec("set_eq_bands", ("list[float]",), "GenericOkResult"),
    "get_audio_sinks": RpcMethodSpec("get_audio_sinks", (), "GenericOkResult"),
    "set_audio_sink": RpcMethodSpec("set_audio_sink", ("str",), "GenericOkResult"),
    "get_spotify_client_auth_status": RpcMethodSpec(
        "get_spotify_client_auth_status", (), "SpotifyClientAuthStatusResult"
    ),
    "set_sleep_timer": RpcMethodSpec("set_sleep_timer", ("int | None", "bool", "bool"), "GenericOkResult"),
    "get_sleep_timer_status": RpcMethodSpec("get_sleep_timer_status", (), "GenericOkResult"),
    "remove_all_offline_downloads": RpcMethodSpec("remove_all_offline_downloads", (), "GenericOkResult"),
    "set_offline_storage_path": RpcMethodSpec("set_offline_storage_path", ("str",), "GenericOkResult"),
    "set_feature_enabled": RpcMethodSpec("set_feature_enabled", ("str", "bool"), "GenericOkResult"),
    "get_deprecation_warnings": RpcMethodSpec("get_deprecation_warnings", (), "GenericOkResult"),
    "get_cache_usage": RpcMethodSpec("get_cache_usage", (), "GenericOkResult"),
    "clear_all_cache": RpcMethodSpec("clear_all_cache", (), "GenericOkResult"),
    "get_storage_usage": RpcMethodSpec("get_storage_usage", (), "GenericOkResult"),
    "clear_image_cache": RpcMethodSpec("clear_image_cache", (), "GenericOkResult"),
    "clear_spotify_cache": RpcMethodSpec("clear_spotify_cache", (), "GenericOkResult"),
    "get_decky_health": RpcMethodSpec("get_decky_health", (), "GenericOkResult"),
    "dismiss_failed_outbox_items": RpcMethodSpec("dismiss_failed_outbox_items", (), "GenericOkResult"),
    "reset_listening_stats": RpcMethodSpec("reset_listening_stats", (), "GenericOkResult"),
    "preview_eq_bands": RpcMethodSpec("preview_eq_bands", ("list[float]",), "GenericOkResult"),
    "clear_eq_preview": RpcMethodSpec("clear_eq_preview", (), "GenericOkResult"),
    "get_installed_games": RpcMethodSpec("get_installed_games", ("bool",), "list[dict[str, Any]]"),
    "get_game_soundtrack_profiles": RpcMethodSpec("get_game_soundtrack_profiles", (), "dict[str, Any]"),
    "save_game_soundtrack_profile": RpcMethodSpec(
        "save_game_soundtrack_profile", ("int", "dict[str, Any]"), "GenericOkResult"
    ),
    "delete_game_soundtrack_profile": RpcMethodSpec("delete_game_soundtrack_profile", ("int",), "GenericOkResult"),
    "get_listening_stats": RpcMethodSpec("get_listening_stats", ("str",), "GenericOkResult"),
    # Phase 40: Local Music Library (LOCAL-01)
    "scan_local_music": RpcMethodSpec("scan_local_music", ("bool",), "GenericOkResult"),
    "get_local_library": RpcMethodSpec("get_local_library", ("str", "str"), "LocalLibraryResult"),
    "play_local_track": RpcMethodSpec("play_local_track", ("str", "list[str] | None"), "GenericOkResult"),
    "control_local_playback": RpcMethodSpec("control_local_playback", ("str", "int | None"), "GenericOkResult"),
    "queue_local_track_next": RpcMethodSpec("queue_local_track_next", ("str",), "GenericOkResult"),
    "refresh_local_track_metadata": RpcMethodSpec("refresh_local_track_metadata", ("str",), "GenericOkResult"),
    "add_local_music_folder": RpcMethodSpec("add_local_music_folder", ("str",), "GenericOkResult"),
    "remove_local_music_folder": RpcMethodSpec("remove_local_music_folder", ("str",), "GenericOkResult"),
    # Phase 40: Multi-Account Switcher & Steam User Linking (MULTI-01, D-28)
    "get_profiles": RpcMethodSpec("get_profiles", (), "ProfilesResult"),
    "switch_profile": RpcMethodSpec("switch_profile", ("str",), "GenericOkResult"),
    "remove_profile": RpcMethodSpec("remove_profile", ("str",), "GenericOkResult"),
    "rename_profile": RpcMethodSpec("rename_profile", ("str", "str"), "GenericOkResult"),
    "get_steam_users": RpcMethodSpec("get_steam_users", (), "SteamUsersResult"),
    "link_profile_to_steam_user": RpcMethodSpec("link_profile_to_steam_user", ("str", "str | None"), "GenericOkResult"),
    "notify_active_steam_user": RpcMethodSpec("notify_active_steam_user", ("str",), "GenericOkResult"),
    # Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts (LIB-01..LIB-05)
    "scan_playlist_issues": RpcMethodSpec("scan_playlist_issues", ("str", "bool", "str"), "GenericOkResult"),
    "clean_playlist_tracks": RpcMethodSpec(
        "clean_playlist_tracks", ("str", "list[dict[str, Any]]", "str"), "GenericOkResult"
    ),
    "undo_playlist_clean": RpcMethodSpec("undo_playlist_clean", ("str",), "GenericOkResult"),
    "get_audio_features": RpcMethodSpec("get_audio_features", ("list[str]", "bool | None"), "GenericOkResult"),
    "smart_shuffle_playlist": RpcMethodSpec(
        "smart_shuffle_playlist", ("str", "list[str] | None", "int", "bool"), "GenericOkResult"
    ),
    "get_new_drops": RpcMethodSpec("get_new_drops", ("bool", "int", "int"), "GenericOkResult"),
    "refresh_new_drops": RpcMethodSpec("refresh_new_drops", ("int",), "GenericOkResult"),
    # Phase 42: Audio DSP 2.0, Bluetooth Profiles & Smart Ducking (DSP-01..DSP-05)
    "get_bt_audio_profiles": RpcMethodSpec("get_bt_audio_profiles", (), "GenericOkResult"),
    "save_bt_audio_profile": RpcMethodSpec("save_bt_audio_profile", ("str", "dict[str, Any]"), "GenericOkResult"),
    "delete_bt_audio_profile": RpcMethodSpec("delete_bt_audio_profile", ("str",), "GenericOkResult"),
    "save_current_bt_device_profile": RpcMethodSpec(
        "save_current_bt_device_profile", ("str", "str"), "GenericOkResult"
    ),
    "set_eq_preamp": RpcMethodSpec("set_eq_preamp", ("str", "float"), "GenericOkResult"),
    "set_overlay_muted": RpcMethodSpec("set_overlay_muted", ("bool",), "GenericOkResult"),
    "set_sink_latency_offset": RpcMethodSpec("set_sink_latency_offset", ("str", "int"), "GenericOkResult"),
    "get_effective_latency_offset": RpcMethodSpec(
        "get_effective_latency_offset", ("str | None",), "LatencyOffsetResult"
    ),
    # Phase 43: Offline Voice Search (VOICE-01)
    "get_voice_search_status": RpcMethodSpec("get_voice_search_status", (), "VoiceSearchStatusResult"),
    "list_voice_sources": RpcMethodSpec("list_voice_sources", (), "GenericOkResult"),
    "start_voice_search": RpcMethodSpec("start_voice_search", ("str",), "GenericOkResult"),
    "stop_voice_search": RpcMethodSpec("stop_voice_search", (), "GenericOkResult"),
    "download_voice_model": RpcMethodSpec("download_voice_model", ("str",), "GenericOkResult"),
    "delete_voice_model": RpcMethodSpec("delete_voice_model", ("str",), "GenericOkResult"),
    "install_voice_binary": RpcMethodSpec("install_voice_binary", (), "GenericOkResult"),
    # Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations (ECO-01..ECO-06)
    "get_track_canvas": RpcMethodSpec("get_track_canvas", ("str",), "TrackCanvasResult"),
    "enter_pocket_mode": RpcMethodSpec("enter_pocket_mode", ("bool",), "GenericOkResult"),
    "exit_pocket_mode": RpcMethodSpec("exit_pocket_mode", (), "GenericOkResult"),
    "get_pocket_mode_status": RpcMethodSpec("get_pocket_mode_status", (), "PocketModeStatusResult"),
    "send_wol_packet": RpcMethodSpec("send_wol_packet", ("str", "str", "int"), "GenericOkResult"),
    "check_wol_host_status": RpcMethodSpec("check_wol_host_status", ("str", "int"), "GenericOkResult"),
    "save_ha_secrets": RpcMethodSpec("save_ha_secrets", ("str | None", "str | None", "str | None"), "HaSecretsResult"),
    "clear_ha_secrets": RpcMethodSpec("clear_ha_secrets", (), "HaSecretsResult"),
    "get_ha_status": RpcMethodSpec("get_ha_status", (), "HaStatusResult"),
    "test_ha_emit": RpcMethodSpec("test_ha_emit", (), "GenericOkResult"),
    "get_spotify_flatpak_status": RpcMethodSpec("get_spotify_flatpak_status", ("bool",), "GenericOkResult"),
    "start_spotify_flatpak_install": RpcMethodSpec("start_spotify_flatpak_install", (), "GenericOkResult"),
    "cancel_spotify_flatpak_install": RpcMethodSpec("cancel_spotify_flatpak_install", (), "GenericOkResult"),
    # Phase 45: Diagnostic-Gated Safe Mode Recovery (SAFE-01)
    "run_safe_mode_diagnostics": RpcMethodSpec("run_safe_mode_diagnostics", (), "SafeModeDiagnosticsResult"),
    "activate_safe_mode": RpcMethodSpec("activate_safe_mode", ("list[str]", "bool"), "GenericOkResult"),
    "restore_safe_mode_snapshot": RpcMethodSpec("restore_safe_mode_snapshot", (), "GenericOkResult"),
    "get_safe_mode_status": RpcMethodSpec("get_safe_mode_status", (), "SafeModeStatusResult"),
    # AUDIT-04 reconciled active backend RPCs
    "get_mpris_status": RpcMethodSpec("get_mpris_status", (), "MprisStatusResult"),
    "get_resilience_status": RpcMethodSpec("get_resilience_status", (), "ResilienceStatusResult"),
    "get_track_recommendations": RpcMethodSpec("get_track_recommendations", ("str", "int"), "GenericOkResult"),
    "get_tv_context": RpcMethodSpec("get_tv_context", (), "TvContextResult"),
    "logout_spotify": RpcMethodSpec("logout_spotify", (), "GenericOkResult"),
    "stop_spotify_client": RpcMethodSpec("stop_spotify_client", (), "GenericOkResult"),
    "get_locale": RpcMethodSpec("get_locale", ("str",), "LocaleResult"),
}
