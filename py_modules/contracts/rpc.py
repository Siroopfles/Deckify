"""Typed RPC method specifications and response contracts."""

from dataclasses import dataclass
from typing import Any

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
    repeat_state: str | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class ToggleLikeResult:
    """Result from toggle_like_track."""

    ok: bool
    is_liked: bool | None = None
    error: str | None = None


@contract(passthrough=False)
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
    error: str | None = None


@contract(passthrough=False)
@dataclass
class LyricsOffsetResult:
    """Result from get_track_lyrics_offset."""

    ok: bool
    offset_ms: int | None = None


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
    travel_mode_enabled: bool | None = None
    travel_mode_auto_enabled: bool | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class QueueResult:
    """Result from get_queue."""

    ok: bool
    currently_playing: QueueItem | None = None
    queue: list[QueueItem] | None = None
    error: str | None = None


@contract(passthrough=False)
@dataclass
class FeatureStatusesResult:
    """Result from get_feature_statuses."""

    features: list[FeatureStatus]


RPC_SPECS: dict[str, RpcMethodSpec] = {
    "get_status": RpcMethodSpec("get_status", (), "StatusResponse"),
    "control_playback": RpcMethodSpec("control_playback", ("str", "str"), "RpcResult"),
    "start_librespot": RpcMethodSpec("start_librespot", (), "StartEngineResult"),
    "stop_librespot": RpcMethodSpec("stop_librespot", (), "RpcResult"),
    "start_oauth": RpcMethodSpec("start_oauth", ("str",), "StartOAuthResult"),
    "get_auth_status": RpcMethodSpec("get_auth_status", (), "AuthStatusResult"),
    "set_volume": RpcMethodSpec("set_volume", ("int",), "RpcResult"),
    "seek_playback": RpcMethodSpec("seek_playback", ("int", "str"), "SeekResult"),
    "set_shuffle": RpcMethodSpec("set_shuffle", ("bool", "str"), "ShuffleResult"),
    "set_repeat": RpcMethodSpec("set_repeat", ("str", "str"), "RepeatResult"),
    "toggle_like_track": RpcMethodSpec("toggle_like_track", ("str", "bool | None"), "ToggleLikeResult"),
    "get_settings": RpcMethodSpec("get_settings", (), "dict[str, Any]"),
    "set_setting": RpcMethodSpec("set_setting", ("str", "Any"), "SettingMutationResult"),
    "get_devices": RpcMethodSpec("get_devices", (), "DevicesResult"),
    "transfer_playback": RpcMethodSpec("transfer_playback", ("str",), "RpcResult"),
    "trigger_ducking": RpcMethodSpec("trigger_ducking", ("bool", "str | None", "int | None"), "DuckingMutationResult"),
    "get_ducking_state": RpcMethodSpec("get_ducking_state", (), "DuckingState"),
    "handle_app_lifetime_event": RpcMethodSpec("handle_app_lifetime_event", ("int", "bool"), "RpcResult"),
    "bind_current_music_to_game": RpcMethodSpec("bind_current_music_to_game", ("int", "str | None"), "RpcResult"),
    "quick_play_pinned": RpcMethodSpec("quick_play_pinned", ("str", "str"), "RpcResult"),
    "get_queue": RpcMethodSpec("get_queue", (), "QueueResult"),
    "get_lyrics": RpcMethodSpec("get_lyrics", ("str", "str", "int", "int | None", "str | None", "bool | None"), "LyricsResult"),
    "get_track_lyrics_offset": RpcMethodSpec("get_track_lyrics_offset", ("str",), "LyricsOffsetResult"),
    "restore_bookmark": RpcMethodSpec("restore_bookmark", (), "RpcResult"),
    "dismiss_bookmark": RpcMethodSpec("dismiss_bookmark", (), "RpcResult"),
    "set_playback_speed": RpcMethodSpec("set_playback_speed", ("float",), "PlaybackSpeedResult"),
    "set_travel_mode": RpcMethodSpec("set_travel_mode", ("bool", "bool | None", "bool | None"), "TravelModeResult"),
    "get_feature_statuses": RpcMethodSpec("get_feature_statuses", (), "FeatureStatusesResult"),
}
