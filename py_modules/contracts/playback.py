"""Playback and status contracts for Python <-> TypeScript RPC boundaries."""

from dataclasses import dataclass
from typing import Any, Literal

from py_modules.contracts.common import contract

FsmState = Literal[
    "idle",
    "connecting",
    "buffering",
    "playing",
    "paused",
    "reconnecting",
    "offline",
    "error",
]
DeviceScope = Literal["local", "remote"]
RepeatState = Literal["off", "context", "track"]
AudioBackend = Literal["librespot", "spotify_client"]
IntentAction = Literal["play", "pause", "next", "previous", "seek", "volume", "transfer"]


@contract(passthrough=True)
@dataclass
class TrackMeta:
    """Track metadata from Spotify Web API, librespot, or CDP (passthrough enabled)."""

    name: str
    artist: str
    album: str
    duration_ms: int
    track_id: str | None = None
    id: str | None = None
    artwork_url: str | None = None
    image_url: str | None = None
    uri: str | None = None
    is_liked: bool | None = None
    artist_id: str | None = None
    album_id: str | None = None
    media_type: str | None = None
    description: str | None = None


@contract(passthrough=True)
@dataclass
class SpotifyDevice:
    """Spotify Connect device descriptor (passthrough enabled)."""

    id: str
    name: str
    type: str
    is_active: bool
    volume_percent: int | None = None
    is_restricted: bool | None = None
    supports_volume: bool | None = None


@contract(passthrough=False)
@dataclass
class PlaybackIntent:
    """Frontend-dispatched playback intent sent to PlaybackStateMachine."""

    action: IntentAction
    source: str = "ui"
    position_ms: int | None = None
    device_id: str | None = None


@contract(passthrough=False)
@dataclass
class PlaybackState:
    """Authoritative backend PlaybackStateMachine snapshot."""

    state: FsmState
    seq: int
    device_scope: DeviceScope
    is_playing: bool
    position_ms: int
    duration_ms: int
    boot_id: str | None = None
    error_message: str | None = None


@contract(passthrough=False)
@dataclass
class StatusResponse:
    """Strict full status payload returned by get_status."""

    state: FsmState
    seq: int
    device_scope: DeviceScope
    authenticated: bool
    librespot_running: bool
    play_state: str | None
    track: TrackMeta | None
    position_ms: int
    is_playing: bool
    volume: int | None
    spotify_client_running: bool | None = None
    running: bool | None = None
    audio_backend: AudioBackend | None = None
    track_meta: TrackMeta | None = None
    duration_ms: int | None = None
    shuffle_state: bool | None = None
    repeat_state: RepeatState | None = None
    is_liked: bool | None = None
    context_uri: str | None = None
    active_device: SpotifyDevice | None = None
    device_name: str | None = None
    audio_stream_info: dict[str, Any] | None = None
    engine_settings: dict[str, Any] | None = None
    settings: dict[str, Any] | None = None
    sleep_timer: dict[str, Any] | None = None
    dock_status: dict[str, Any] | None = None
    resilience_status: dict[str, Any] | None = None
    mpris_status: dict[str, Any] | None = None
    eco_status: dict[str, Any] | None = None
    active_game_app_id: int | None = None
    active_game_override: dict[str, Any] | None = None
    playback_speed: float | None = None
    ai_dj_active: bool | None = None
    ai_dj_speaking: bool | None = None
    travel_mode_enabled: bool | None = None
    travel_mode_manual: bool | None = None
    travel_mode_auto_enabled: bool | None = None
    travel_mode_show_when_online: bool | None = None
    offline_min_free_gb: float | None = None
    offline_storage_path: str | None = None
    jam_session: dict[str, Any] | None = None
    tv_context: dict[str, Any] | None = None
    stats_tracking_enabled: bool | None = None
    boot_id: str | None = None
    error_message: str | None = None
    binary_found: bool | None = None
    last_event: dict[str, Any] | None = None
    has_acp5x: bool = True
    effective_latency_offset_ms: int = 0
