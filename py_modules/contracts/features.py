"""Feature registry contracts for optional Deckify subsystems."""

from dataclasses import dataclass
from typing import Any

OPTIONAL_FEATURE_IDS: tuple[str, ...] = (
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
)

FEATURE_LABELS: dict[str, str] = {
    "cdp_bridge": "Steam CEF CDP Bridge",
    "spectrum": "PipeWire Spectrum Visualizer",
    "eco": "Handheld Battery Eco-Mode",
    "soundtrack": "Game-Specific Soundtracks",
    "mpris": "MPRIS2 D-Bus Bridge",
    "equalizer": "PipeWire 10-Band Equalizer",
    "dock": "Docked Audio-Switching",
    "romanize": "CJK Lyrics Romanization",
    "stats": "Deck Wrapped Listening Stats",
    "backup": "Profile Backup & Restore",
    "input_chords": "Global Controller Chords",
    "sleep_timer": "Gentle Sleep Timer",
}


@dataclass
class FeatureStatus:
    """Serializable runtime status of an optional Deckify subsystem."""

    feature_id: str
    label: str
    enabled: bool
    running: bool
    quarantined: bool = False
    last_error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        """Convert status to a JSON-serializable RPC dictionary."""
        return {
            "feature_id": self.feature_id,
            "label": self.label,
            "enabled": self.enabled,
            "running": self.running,
            "quarantined": self.quarantined,
            "last_error": self.last_error,
        }
