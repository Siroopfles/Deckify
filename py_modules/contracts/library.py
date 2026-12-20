"""Library, catalog, lyrics, and audio-state contracts."""

from dataclasses import dataclass
from typing import Any, Literal

from py_modules.contracts.common import contract

OfflineState = Literal[
    "not_downloaded",
    "downloading",
    "downloaded",
    "paused_low_space",
]
AccentThemeMode = Literal["spotify_green", "dynamic_album", "steamos_blue"]


@contract(passthrough=True)
@dataclass
class PlaylistItem:
    """Spotify playlist summary (passthrough enabled)."""

    id: str
    name: str
    uri: str
    image_url: str | None = None
    track_count: int | None = None
    can_mix: bool | None = None
    is_mixed: bool | None = None
    owner_id: str | None = None
    description: str | None = None
    subtitle: str | None = None
    is_editable: bool | None = None
    collaborative: bool | None = None
    offline_state: OfflineState | None = None
    offline_progress: float | None = None
    offline_size_bytes: int | None = None


@contract(passthrough=True)
@dataclass
class AlbumItem:
    """Spotify album summary (passthrough enabled)."""

    id: str
    name: str
    artist: str
    uri: str
    image_url: str | None = None
    track_count: int | None = None
    offline_state: OfflineState | None = None
    offline_progress: float | None = None
    offline_size_bytes: int | None = None


@contract(passthrough=True)
@dataclass
class ArtistItem:
    """Spotify artist summary (passthrough enabled)."""

    id: str
    name: str
    image_url: str | None = None


@contract(passthrough=True)
@dataclass
class EpisodeItem:
    """Spotify podcast episode summary (passthrough enabled)."""

    id: str
    name: str
    show_name: str
    uri: str
    image_url: str | None = None
    duration_ms: int | None = None
    release_date: str | None = None
    resume_position_ms: int | None = None
    fully_played: bool | None = None
    offline_state: OfflineState | None = None
    offline_progress: float | None = None
    offline_size_bytes: int | None = None


@contract(passthrough=True)
@dataclass
class PodcastShow:
    """Spotify podcast show summary (passthrough enabled)."""

    id: str
    name: str
    uri: str
    publisher: str | None = None
    image_url: str | None = None
    total_episodes: int | None = None
    offline_state: OfflineState | None = None
    offline_progress: float | None = None
    offline_size_bytes: int | None = None


@contract(passthrough=True)
@dataclass
class QueueItem:
    """Playback queue entry (passthrough enabled)."""

    name: str
    artist: str
    album: str
    duration_ms: int
    id: str | None = None
    track_id: str | None = None
    uri: str | None = None
    image_url: str | None = None
    artwork_url: str | None = None


@contract(passthrough=True)
@dataclass
class SyncedLine:
    """Time-synced lyric line (passthrough enabled)."""

    time_ms: int
    text: str
    romanized: str | None = None
    translation: str | None = None
    words: list[dict[str, Any]] | None = None


@contract(passthrough=True)
@dataclass
class ChordBindingsMap:
    """Mapping of controller chord action IDs to button code arrays."""

    previous: list[int] | None = None
    next: list[int] | None = None
    play_pause: list[int] | None = None
    volume_up: list[int] | None = None
    volume_down: list[int] | None = None
    toggle_like: list[int] | None = None
    cycle_pinned: list[int] | None = None
    toggle_lyrics: list[int] | None = None
    pocket_mode: list[int] | None = None
    voice_search: list[int] | None = None


@contract(passthrough=False)
@dataclass
class DuckingState:
    """Strict internal audio ducking state."""

    is_ducked: bool
    effective_volume: int
    base_volume: int
    duck_reasons: list[str]
    has_game_override: bool | None = None
