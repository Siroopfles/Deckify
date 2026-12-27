"""Pure sanitizer, default profile, and validation helpers for SoundtrackManager."""

import urllib.parse

VALID_MODES = ("shuffle", "random", "rotation")
VALID_RESUME_MODES = ("remember_position", "fresh_start")
VALID_EXIT_POLICIES = ("restore_snapshot", "pause", "keep_playing")
MAX_APP_ID = 0xFFFFFFFF
MAX_PLAYLISTS = 50
MAX_STR = 200

_PROFILE_DEFAULTS = {
    "app_id": 0,
    "app_name": "",
    "playlists": [],
    "mode": "shuffle",
    "rotation_index": 0,
    "resume_mode": "remember_position",
    "always_auto_start": False,
    "exit_policy": "restore_snapshot",
    "volume_override": None,
    "ducking_override": None,
    "auto_mute_overlay_override": None,
    "eq_preset": None,
    "eq_custom_bands": None,
    "ducking_level_override": None,
    "last_track_uri": None,
    "last_context_uri": None,
    "last_position_ms": None,
}


def _sanitize_cover_url(raw: object) -> str:
    """Allow safe HTTPS cover URLs (e.g. Spotify CDN); reject javascript:, data:, http: (FEAT-23, T-49-18)."""
    if not isinstance(raw, str):
        return ""
    cleaned = raw.strip()
    if not cleaned or len(cleaned) > MAX_STR or any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        return ""
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme.lower() != "https" or not parsed.netloc:
        return ""
    return cleaned


def _clean_str(value, default="") -> str:
    if not isinstance(value, str):
        return default
    return value[:MAX_STR]


def _clean_uri(value) -> str | None:
    if isinstance(value, str) and value.startswith("spotify:") and len(value) <= MAX_STR:
        return value
    return None


def validate_app_id(app_id) -> int:
    """Cast and validate a positive unsigned 32-bit app id (T-07-02)."""
    if isinstance(app_id, bool):
        raise ValueError("Invalid app_id")
    try:
        value = int(app_id)
    except (TypeError, ValueError) as exc:
        raise ValueError("Invalid app_id") from exc
    if value <= 0 or value > MAX_APP_ID:
        raise ValueError("Invalid app_id")
    return value
