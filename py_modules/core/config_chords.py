"""Pure gamepad chord-binding constants, normalization, sanitization, and validation."""

from __future__ import annotations

from typing import Any

CHORD_ACTION_IDS: tuple[str, ...] = (
    "previous",
    "next",
    "play_pause",
    "volume_up",
    "volume_down",
    "toggle_like",
    "cycle_pinned",
    "toggle_lyrics",
    "pocket_mode",
)
GUIDE_BUTTON_IDS: frozenset[int] = frozenset({13, 14, 27, 28})
RESERVED_VALVE_TARGET_BUTTONS: frozenset[int] = frozenset({3, 5, 6})
MAX_CHORD_BUTTONS: int = 4
MIN_BUTTON_ID: int = 0
MAX_BUTTON_ID: int = 28

DEFAULT_CHORD_BINDINGS: dict[str, list[int]] = {
    "previous": [],
    "next": [],
    "play_pause": [],
    "volume_up": [],
    "volume_down": [],
    "toggle_like": [],
    "cycle_pinned": [],
    "toggle_lyrics": [],
    "pocket_mode": [],
}


def _normalize_chord_buttons(raw_btns: Any) -> tuple[list[int] | None, str | None]:
    """Validate, normalize (28 -> 27), deduplicate, and sort a chord button list."""
    if not isinstance(raw_btns, list):
        return None, "Chord binding must be a list of button IDs"
    seen: set[int] = set()
    normalized: list[int] = []
    for btn in raw_btns:
        if isinstance(btn, bool) or not isinstance(btn, int) or not (MIN_BUTTON_ID <= btn <= MAX_BUTTON_ID):
            return None, "Invalid button ID in chord binding"
        canon = 27 if btn == 28 else btn
        if canon not in seen:
            seen.add(canon)
            normalized.append(canon)
    normalized.sort()
    if len(normalized) > MAX_CHORD_BUTTONS:
        return None, "Chords support up to 4 buttons."
    if any(b in GUIDE_BUTTON_IDS for b in normalized):
        return (
            None,
            "STEAM / QAM button combos are intercepted by SteamOS and don't work in-game. Use other buttons like L4, R4, L5, or R5.",  # noqa: E501
        )
    if (  # pragma: no cover -- unreachable after guide check above
        len(normalized) == 2
        and any(b in GUIDE_BUTTON_IDS for b in normalized)
        and any(b in RESERVED_VALVE_TARGET_BUTTONS for b in normalized)
    ):
        return None, "That combination is reserved by Steam. Choose a different one."
    return normalized, None


def _sanitize_chord_bindings(raw: Any) -> dict[str, list[int]]:
    """Recover valid chord bindings from persisted disk JSON without shared references."""
    if not isinstance(raw, dict):
        return {k: list(v) for k, v in DEFAULT_CHORD_BINDINGS.items()}
    used_chords: set[tuple[int, ...]] = set()
    result: dict[str, list[int]] = {}
    for action in CHORD_ACTION_IDS:
        if action not in raw:
            candidate = list(DEFAULT_CHORD_BINDINGS[action])
        else:
            norm, err = _normalize_chord_buttons(raw[action])
            candidate = list(DEFAULT_CHORD_BINDINGS[action]) if err is not None or norm is None else norm
        chord_key = tuple(candidate)
        if chord_key:
            if chord_key in used_chords:
                candidate = []
            else:
                used_chords.add(chord_key)
        result[action] = list(candidate)
    return result


def _validate_chord_bindings(
    raw: Any,
    base_bindings: dict[str, Any] | None = None,
) -> tuple[dict[str, list[int]] | None, str | None]:
    """Strictly validate a gamepad_chord_bindings payload for set_setting."""
    if not isinstance(raw, dict):
        return None, "gamepad_chord_bindings must be a dict"
    for action_key in raw:
        if action_key not in CHORD_ACTION_IDS:
            return None, f"Unknown chord action: {action_key}"
    if base_bindings is not None:
        merged = _sanitize_chord_bindings(base_bindings)
    else:
        merged = {k: list(v) for k, v in DEFAULT_CHORD_BINDINGS.items()}
    for action_key, raw_btns in raw.items():
        norm, err = _normalize_chord_buttons(raw_btns)
        if err is not None or norm is None:
            return None, err
        merged[action_key] = norm
    seen_chords: set[tuple[int, ...]] = set()
    result: dict[str, list[int]] = {}
    for action in CHORD_ACTION_IDS:
        btns = list(merged.get(action, []))
        chord_key = tuple(btns)
        if chord_key:
            if chord_key in seen_chords:
                return None, "Duplicate chord binding across actions"
            seen_chords.add(chord_key)
        result[action] = btns
    return result, None


__all__ = [
    "CHORD_ACTION_IDS",
    "DEFAULT_CHORD_BINDINGS",
    "GUIDE_BUTTON_IDS",
    "MAX_BUTTON_ID",
    "MAX_CHORD_BUTTONS",
    "MIN_BUTTON_ID",
    "RESERVED_VALVE_TARGET_BUTTONS",
    "_normalize_chord_buttons",
    "_sanitize_chord_bindings",
    "_validate_chord_bindings",
]
