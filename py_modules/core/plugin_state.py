"""Per-instance mutable state for the ``main.Plugin`` composition root.

All mutable defaults use ``field(default_factory=...)`` so no state is ever shared
between ``Plugin`` instances (or leaked across tests) through class attributes.
Field ``foo`` is exposed on the plugin as ``plugin._foo``.
"""

import asyncio
import subprocess  # nosec B404 - type annotations only
from collections import OrderedDict
from dataclasses import dataclass, field, fields
from typing import Any


@dataclass
class PluginState:
    """Plain-data runtime state previously stored as ``Plugin`` class attributes."""

    # Processes / tasks
    process: subprocess.Popen[bytes] | None = None
    kwin_process: subprocess.Popen[bytes] | None = None
    spotify_client_process: subprocess.Popen[bytes] | None = None
    virtual_display: str | None = None
    monitor_task: asyncio.Task[Any] | None = None
    api_poll_task: asyncio.Task[Any] | None = None
    settings: dict[str, Any] = field(default_factory=dict)
    last_event: dict[str, Any] | None = None
    track_meta: dict[str, Any] | None = None
    # OAuth / Spotify API state
    oauth_server: Any = None
    oauth_timeout_task: asyncio.Task[Any] | None = None
    pkce_verifier: str | None = None
    oauth_state: str | None = None
    oauth_redirect_uri: str | None = None
    oauth_session_nonce: str | None = None
    oauth_purpose: str = "login"
    oauth_client_id: str | None = None
    oauth_last_activity: float = 0.0
    # Gap-fix 47-02: client_id offered via mobile LAN page, in-memory only
    # until confirmed on the Deck (never persisted before confirmation).
    pending_client_id: str | None = None
    pending_client_id_expires_at: float = 0.0
    pending_client_id_attempts: int = 0
    access_token: str | None = None
    refresh_token: str | None = None
    token_expires_at: float = 0
    token_retry_at: float = 0
    # Playback poll state
    poll_play_state: str | None = None
    poll_track_id: str | None = None
    crossfade_out_track_id: str | None = None
    poll_progress_ms: int = 0
    poll_duration_ms: int = 0
    poll_updated_at: float = 0.0
    poll_volume: int | None = None
    active_device: dict[str, Any] | None = None
    shuffle_state: bool = False
    repeat_state: str = "off"
    is_liked: bool = False
    context_uri: str = ""
    audio_stream_info: dict[str, Any] | None = None
    playback_speed: float = 1.0
    last_media_is_spoken: bool = False
    ai_dj_active: bool = False
    ai_dj_speaking: bool = False
    token_refresh_lock: asyncio.Lock | None = None
    crash_timestamps: list[float] = field(default_factory=list)
    pa_volume_boosted: bool = False
    stable_start: float = 0
    # Sleep timer state
    sleep_timer_task: asyncio.Task[Any] | None = None
    sleep_timer_end: float = 0
    sleep_timer_shutdown: bool = False
    sleep_timer_end_of_track: bool = False
    sleep_timer_initial_track_id: str | None = None
    sleep_timer_fading: bool = False
    liked_cache: OrderedDict[str, tuple[float, bool]] = field(default_factory=OrderedDict)
    # Subsystem handles (constructed by Plugin.__init__ / lifecycle orchestrator)
    volume_fader: Any = None
    voice_detector: Any = None
    soundtrack_manager: Any = None
    bt_profile_manager: Any = None
    cutscene_detector: Any = None
    event_server: Any = None
    bookmark_manager: Any = None
    mpris_bridge: Any = None
    poll_wake_event: asyncio.Event | None = None
    ctx: Any = None
    feature_registry: Any = None
    sleep_timer_manager: Any = None
    profiles_manager: Any = None
    local_scanner: Any = None
    local_player: Any = None
    pocket_mode: Any = None
    ha_emitter: Any = None
    flatpak_installer: Any = None
    # Lazily created feature managers
    pending_queue_override: Any = None
    suppressed_queue_context_uri: str | None = None
    jam_session: dict[str, Any] = field(default_factory=lambda: {"active": False})
    tv_mode_active: bool = False
    equalizer_manager: Any = None
    dock_switcher: Any = None
    power_governor: Any = None
    spectrum_analyzer: Any = None
    stats_tracker: Any = None
    backup_manager: Any = None
    input_watcher: Any = None
    suspend_monitor: Any = None
    storage: Any = None
    deprecation_registry: Any = None
    cache_evict_task: Any = None
    supervisor: Any = None
    watchdog_task: Any = None


def apply_default_state(plugin: Any, state: PluginState) -> None:
    """Attach ``state`` to ``plugin`` and expose every field as a ``_<name>`` instance attribute."""
    plugin._state = state
    for spec in fields(state):
        setattr(plugin, f"_{spec.name}", getattr(state, spec.name))
