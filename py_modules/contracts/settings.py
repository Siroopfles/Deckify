"""Versioned SettingsV2 schema contract, FieldMeta bounds, and v1 -> v2 key mapping."""

from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal, get_args, get_origin, get_type_hints

from py_modules.contracts.common import FieldMeta, contract
from py_modules.contracts.features import OPTIONAL_FEATURE_IDS


@contract(passthrough=False)
@dataclass
class AudioSettings:
    """Audio backend, quality, DSP ducking, equalizer, and dock-switching settings."""

    device_name: str = ""
    device_name_customized: bool = False
    audio_backend: Annotated[
        Literal["librespot", "spotify_client"],
        FieldMeta(
            options=("librespot", "spotify_client"),
            description="Active Spotify Connect playback engine",
        ),
    ] = "librespot"
    audio_quality: Annotated[
        Literal["96", "160", "320", "lossless"],
        FieldMeta(
            options=("96", "160", "320", "lossless"),
            description="Audio streaming quality",
        ),
    ] = "320"
    bitrate: Annotated[
        int,
        FieldMeta(
            min=96,
            max=320,
            step=32,
            description="Target stream bitrate (kbps); step=32 aligns 96/160/320 with (max-min)%step==0",
        ),
    ] = 320
    bit_perfect_clock: bool = True
    normalisation: bool = True
    normalisation_gain_type: Annotated[
        Literal["track", "album", "auto"],
        FieldMeta(
            options=("track", "album", "auto"),
            description="ReplayGain normalization mode",
        ),
    ] = "track"
    normalisation_pregain: Annotated[
        float,
        FieldMeta(min=-10.0, max=10.0, step=0.5, description="Volume normalisation pregain (dB)"),
    ] = 0.0
    auto_ducking: bool = True
    auto_ducking_volume: Annotated[
        int,
        FieldMeta(min=0, max=100, step=5, description="Target volume percentage when game audio ducks"),
    ] = 30
    duck_fade_down_duration: Annotated[
        float,
        FieldMeta(min=0.5, max=3.0, step=0.1, description="Duck fade-down duration in seconds"),
    ] = 1.0
    duck_fade_up_duration: Annotated[
        float,
        FieldMeta(min=0.5, max=3.0, step=0.1, description="Duck fade-up duration in seconds"),
    ] = 1.5
    ducking_mode: Annotated[
        Literal["proportional", "fixed"],
        FieldMeta(options=("proportional", "fixed"), description="Game audio ducking calculation mode"),
    ] = "proportional"
    ducking_proportional_pct: Annotated[
        int,
        FieldMeta(min=10, max=90, step=5, description="Proportional ducking target percentage"),
    ] = 50
    voice_ducking_enabled: bool = True
    voice_ducking_volume: Annotated[
        int,
        FieldMeta(min=10, max=50, step=5, description="Target volume percentage during voice chat"),
    ] = 25
    voice_ducking_hold_delay: Annotated[
        float,
        FieldMeta(min=0.5, max=3.0, step=0.1, description="Hold delay after voice activity ends (seconds)"),
    ] = 1.2
    eq_preset: Annotated[
        Literal["flat", "bass", "vocal", "gaming", "deck_speakers", "tv_soundbar", "late_night", "custom"],
        FieldMeta(
            options=("flat", "bass", "vocal", "gaming", "deck_speakers", "tv_soundbar", "late_night", "custom"),
            description="Active 10-band equalizer preset",
        ),
    ] = "flat"
    eq_custom_bands: list[float] = field(default_factory=lambda: [0.0] * 10)
    eq_preamp_mode: Annotated[
        Literal["auto", "manual"],
        FieldMeta(
            options=("auto", "manual"),
            description="Equalizer preamp mode (auto negative headroom or manual override)",
        ),
    ] = "auto"
    eq_preamp_db: Annotated[
        float,
        FieldMeta(min=-12.0, max=6.0, step=0.5, description="Manual equalizer preamp gain (dB)"),
    ] = 0.0
    bluetooth_audio_profiles: dict[str, dict[str, Any]] = field(default_factory=dict)
    audio_latency_offset_ms: Annotated[
        int,
        FieldMeta(min=-500, max=500, step=10, description="Global audio latency offset for lyrics/HUD timing (ms)"),
    ] = 0
    sink_latency_offsets: dict[str, int] = field(default_factory=dict)
    auto_mute_on_overlay: bool = False
    auto_mute_action: Annotated[
        Literal["fade_mute", "pause"],
        FieldMeta(
            options=("fade_mute", "pause"),
            description="Action when external overlay or Alt-Tab occurs",
        ),
    ] = "fade_mute"
    cutscene_auto_pause_enabled: bool = False
    cutscene_action: Annotated[
        Literal["pause", "duck"],
        FieldMeta(
            options=("pause", "duck"),
            description="Action on sustained cutscene game audio peaks",
        ),
    ] = "pause"
    cutscene_threshold_db: Annotated[
        float,
        FieldMeta(min=-48.0, max=-6.0, step=1.0, description="Game audio peak threshold for cutscene detection (dB)"),
    ] = -22.0
    cutscene_hold_ms: Annotated[
        int,
        FieldMeta(min=500, max=5000, step=100, description="Peak hold duration before triggering cutscene action (ms)"),
    ] = 1500
    cutscene_resume_ms: Annotated[
        int,
        FieldMeta(min=1000, max=10000, step=250, description="Quiet window before auto-resuming after cutscene (ms)"),
    ] = 2500
    cutscene_duck_pct: Annotated[
        int,
        FieldMeta(min=50, max=95, step=5, description="Strong duck attenuation percentage for cutscene action"),
    ] = 85
    dock_auto_switch_enabled: bool = False
    dock_target_sink: str = "auto"
    dock_respect_bluetooth: bool = True
    dock_pause_on_undock: bool = False
    dock_toast_enabled: bool = True
    auto_pause_on_sink_loss: Annotated[
        bool,
        FieldMeta(
            description="Auto-pause playback when active Bluetooth/HDMI/USB audio output disconnects",
        ),
    ] = True
    voice_search_enabled: bool = False
    voice_search_binary_path: str = ""
    voice_search_model: Annotated[
        Literal["tiny", "base", "small"],
        FieldMeta(options=("tiny", "base", "small"), description="Whisper GGML model size"),
    ] = "base"
    voice_search_language: str = "auto"
    voice_search_mic_source: str = ""


@contract(passthrough=False)
@dataclass
class OverlaySettings:
    """In-game HUD overlay, toast, silent banner, theme, and TV split-view settings."""

    overlay_enabled: bool = False
    overlay_position: Annotated[
        Literal["top-left", "top-right", "bottom-left", "bottom-right"],
        FieldMeta(
            options=("top-left", "top-right", "bottom-left", "bottom-right"),
            description="In-game overlay screen corner",
        ),
    ] = "top-right"
    overlay_autohide: bool = False
    overlay_show_progress: bool = False
    overlay_lyrics_enabled: bool = False
    overlay_lyrics_offset_ms: Annotated[
        int,
        FieldMeta(min=-2000, max=2000, step=50, description="Global synced lyrics timing offset (ms)"),
    ] = 0
    overlay_autohide_duration_s: Annotated[
        int,
        FieldMeta(min=3, max=15, step=1, description="Seconds before overlay auto-hides"),
    ] = 6
    romanize_lyrics_enabled: bool = False
    romanize_display_style: Annotated[
        Literal["dual", "romanized_only"],
        FieldMeta(options=("dual", "romanized_only"), description="Romanized lyrics display style"),
    ] = "dual"
    romanize_overlay_enabled: bool = False
    overlay_lyrics_translation_enabled: bool = False
    lyrics_karaoke_enabled: bool = True
    lyrics_translation_enabled: bool = False
    lyrics_translation_scale: Annotated[
        float,
        FieldMeta(
            min=0.75,
            max=1.4,
            step=0.05,
            description="Translation font-size multiplier for lyrics and 10-foot TV UI",
        ),
    ] = 1.0
    netease_enrichment_enabled: bool = False
    audio_features_badges_enabled: bool = True
    audio_features_key_format: Annotated[
        Literal["standard", "camelot"],
        FieldMeta(
            options=("standard", "camelot"),
            description="Musical key notation format",
        ),
    ] = "standard"
    audio_features_external_fallback: bool = False
    toast_enabled: bool = True
    toast_sound_enabled: bool = False
    toast_position: Annotated[
        Literal["top-left", "top-right", "bottom-left", "bottom-right"],
        FieldMeta(
            options=("top-left", "top-right", "bottom-left", "bottom-right"),
            description="Notification toast corner",
        ),
    ] = "top-right"
    silent_banner_enabled: bool = True
    silent_banner_position: Annotated[
        Literal["top-left", "top-right", "bottom-left", "bottom-right"],
        FieldMeta(
            options=("top-left", "top-right", "bottom-left", "bottom-right"),
            description="Silent chord banner screen corner",
        ),
    ] = "top-right"
    accent_theme: Annotated[
        Literal["spotify_green", "dynamic_album", "steamos_blue"],
        FieldMeta(
            options=("spotify_green", "dynamic_album", "steamos_blue"),
            description="UI accent theme",
        ),
    ] = "spotify_green"
    ui_language: Annotated[
        Literal["auto", "en", "nl", "de", "fr", "es", "ja", "zh-CN", "ko", "pt-BR"],
        FieldMeta(
            options=("auto", "en", "nl", "de", "fr", "es", "ja", "zh-CN", "ko", "pt-BR"),
            description="UI display language ('auto' follows SteamOS)",
        ),
    ] = "auto"
    show_controller_hints: bool = True
    tv_auto_activate_mode: Annotated[
        Literal["off", "on_open", "live_hotplug"],
        FieldMeta(
            options=("off", "on_open", "live_hotplug"),
            description="TV Split-View automatic activation mode",
        ),
    ] = "off"
    tv_visualizer_enabled: bool = True
    tv_visualizer_style: Annotated[
        Literal["left_bars", "bottom_strip", "mirrored_bars"],
        FieldMeta(
            options=("left_bars", "bottom_strip", "mirrored_bars"),
            description="TV Split-View spectrum visualizer layout",
        ),
    ] = "left_bars"
    tv_burnin_guard_enabled: bool = False
    tv_layout_override: Annotated[
        Literal["auto", "tv", "handheld"],
        FieldMeta(
            options=("auto", "tv", "handheld"),
            description="TV Split-View layout override",
        ),
    ] = "auto"
    tv_mini_hud_mode: Annotated[
        Literal["auto", "on", "off"],
        FieldMeta(
            options=("auto", "on", "off"),
            description="TV Corner Mini-HUD mode",
        ),
    ] = "auto"
    tv_mini_hud_always_visible: bool = False
    canvas_enabled: bool = False
    canvas_overlay_enabled: bool = False


@contract(passthrough=False)
@dataclass
class PlaybackSettings:
    """Playback flow, crossfade, podcast speed, sleep timer, resilience, and library lists."""

    spotify_client_id: str = ""
    gapless: bool = True
    crossfade_seconds: Annotated[
        int,
        FieldMeta(min=0, max=12, step=1, description="Crossfade duration between tracks (seconds)"),
    ] = 0
    autoplay: bool = True
    preferred_podcast_speed: Annotated[
        float,
        FieldMeta(
            min=0.5,
            max=2.0,
            step=0.25,
            options=("0.5", "0.75", "1.0", "1.25", "1.5", "1.75", "2.0"),
            description="Preferred podcast playback speed multiplier",
        ),
    ] = 1.0
    sleep_timer_fade_enabled: bool = True
    sleep_timer_fade_duration: Annotated[
        int,
        FieldMeta(min=5, max=120, step=5, description="Sleep timer fade-out duration (seconds)"),
    ] = 30
    resilience_auto_resume: bool = True
    resilience_bookmark_expiry_hours: Annotated[
        int,
        FieldMeta(min=1, max=24, step=1, description="Session bookmark expiration window (hours)"),
    ] = 12
    resilience_bookmark_never_expires: bool = False
    resilience_toast_enabled: bool = True
    resilience_prompt_held_enabled: bool = True
    playlist_folders: list[Any] = field(default_factory=list)
    spotify_folder_tree: list[Any] = field(default_factory=list)
    pinned_playlists: list[dict[str, Any]] = field(default_factory=list)
    search_history: list[str] = field(default_factory=list)


@contract(passthrough=False)
@dataclass
class FeaturesSettings:
    """Optional subsystem kill-switches, MPRIS, eco-mode, travel-mode, offline, and stats."""

    feature_kill_switches: dict[str, bool] = field(default_factory=lambda: {fid: True for fid in OPTIONAL_FEATURE_IDS})
    safe_mode_active: bool = False
    safe_mode_snapshot: dict[str, bool] | None = None
    mpris_enabled: bool = True
    mpris_auto_proxy: bool = True
    eco_mode_enabled: bool = True
    eco_timeout_minutes: Annotated[
        int,
        FieldMeta(min=5, max=30, step=5, description="Idle timeout before eco-mode sleeps engine (minutes)"),
    ] = 15
    eco_sleep_spotify_client: bool = False
    travel_mode_enabled: bool = False
    travel_mode_manual: bool = False
    travel_mode_auto_enabled: bool = True
    travel_mode_show_when_online: bool = False
    offline_min_free_gb: Annotated[
        float,
        FieldMeta(min=0.5, max=50.0, step=0.5, description="Minimum free disk space guardrail (GB)"),
    ] = 3.0
    offline_storage_path: str = ""
    local_music_dirs: list[str] = field(default_factory=list)
    cache_quota_mb: Annotated[
        int,
        FieldMeta(
            min=250,
            max=1024,
            step=2,
            description=(
                "Local cover art and cache disk quota (MB); step=2 aligns 250/500/750/1024 with Valibot multipleOf"
            ),
        ),
    ] = 500
    stats_tracking_enabled: bool = True
    onboarding_completed: bool = False
    scopes_version: int = 0
    wol_hosts: list[dict[str, Any]] = field(default_factory=list)
    ha_enabled: bool = False
    ha_webhook_url: str = ""
    ha_mqtt_host: str = ""
    ha_mqtt_port: Annotated[
        int,
        FieldMeta(min=1, max=65535, step=1, description="Home Assistant MQTT broker port"),
    ] = 1883
    ha_mqtt_topic: str = "deckify/events"
    ha_allow_non_local: bool = False
    ha_privacy_redact: bool = False


@contract(passthrough=False)
@dataclass
class ChordsSettings:
    """Global controller chord bindings and trigger navigation preferences."""

    gamepad_chords_enabled: bool = True
    desktop_chords_opt_in: bool = False
    gamepad_chord_bindings: dict[str, list[int]] = field(default_factory=dict)
    trigger_nav_enabled: bool = True
    trigger_seek_seconds: Annotated[
        int,
        FieldMeta(min=5, max=60, step=5, description="Trigger seek step in seconds"),
    ] = 10
    trigger_page_size: Annotated[
        int,
        FieldMeta(min=5, max=50, step=5, description="Trigger page jump size"),
    ] = 15


@contract(passthrough=False)
@dataclass
class SoundtracksSettings:
    """Game-specific soundtrack profiles and launch/exit debounce settings."""

    game_audio_profiles: dict[str, Any] = field(default_factory=dict)
    active_game_override_snapshot: dict[str, Any] | None = None
    soundtrack_launch_debounce: Annotated[
        float,
        FieldMeta(min=0.5, max=10.0, step=0.5, description="Debounce delay on game launch (seconds)"),
    ] = 3.5
    soundtrack_exit_debounce: Annotated[
        float,
        FieldMeta(min=0.5, max=10.0, step=0.5, description="Debounce delay on game exit (seconds)"),
    ] = 3.0
    soundtrack_unbound_policy: Annotated[
        Literal["keep_playing", "pause"],
        FieldMeta(
            options=("keep_playing", "pause"),
            description="Action when launching a game with no bound soundtrack",
        ),
    ] = "keep_playing"
    soundtrack_default_playlist: str = ""
    soundtrack_default_mode: Annotated[
        Literal["remember_position", "fresh_start"],
        FieldMeta(
            options=("remember_position", "fresh_start"),
            description="Default playback mode for game soundtracks",
        ),
    ] = "remember_position"


@contract(passthrough=False)
@dataclass
class SettingsV2:
    """Version 2 nested settings schema grouped across 6 domain sections."""

    schema_version: int = 2
    audio: AudioSettings = field(default_factory=AudioSettings)
    overlay: OverlaySettings = field(default_factory=OverlaySettings)
    playback: PlaybackSettings = field(default_factory=PlaybackSettings)
    features: FeaturesSettings = field(default_factory=FeaturesSettings)
    chords: ChordsSettings = field(default_factory=ChordsSettings)
    soundtracks: SoundtracksSettings = field(default_factory=SoundtracksSettings)


SETTINGS_DOMAIN_CLASSES: dict[str, type] = {
    "audio": AudioSettings,
    "overlay": OverlaySettings,
    "playback": PlaybackSettings,
    "features": FeaturesSettings,
    "chords": ChordsSettings,
    "soundtracks": SoundtracksSettings,
}

# Explicit flat v1 key -> (domain, field) mapping covering 100% of DEFAULT_SETTINGS.
V1_TO_V2_MAP: dict[str, tuple[str, str]] = {}
for _domain_name, _domain_cls in SETTINGS_DOMAIN_CLASSES.items():
    for _field in dataclasses.fields(_domain_cls):
        V1_TO_V2_MAP[_field.name] = (_domain_name, _field.name)

V2_TO_V1_MAP: dict[tuple[str, str], str] = {target: flat_key for flat_key, target in V1_TO_V2_MAP.items()}


def _extract_field_meta() -> dict[tuple[str, str], FieldMeta]:
    meta_map: dict[tuple[str, str], FieldMeta] = {}
    for domain_name, domain_cls in SETTINGS_DOMAIN_CLASSES.items():
        hints = get_type_hints(domain_cls, include_extras=True)
        for f in dataclasses.fields(domain_cls):
            tp = hints.get(f.name, f.type)
            while get_origin(tp) is Annotated:
                args = get_args(tp)
                tp = args[0]
                for extra in args[1:]:
                    if isinstance(extra, FieldMeta):
                        meta_map[(domain_name, f.name)] = extra
    return meta_map


SETTINGS_FIELD_META: dict[tuple[str, str], FieldMeta] = _extract_field_meta()
