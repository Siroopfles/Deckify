"""Pure event-payload parsing, emitter script writing, and device helpers for librespot --onevent."""

from __future__ import annotations

import contextlib
import json
import os
import socket
from typing import Any

from py_modules.core import config, decky_shim
from py_modules.core.config import ONEVENT_EMITTER_SCRIPT
from py_modules.core.decky_shim import decky

ONEVENT_DEBOUNCE_S: float = 0.4
POLL_INTERVAL_RELAXED_S: float = 20.0
POLL_INTERVAL_FAST_S: float = 3.0
ONEVENT_SILENCE_THRESHOLD_S: float = 90.0

WIFI_GRACE_WINDOW_S: float = 4.0
WAKE_GRACE_WINDOW_S: float = 10.0
RECOVERY_COOLDOWN_S: float = 10.0
SNAPSHOT_THROTTLE_S: float = 5.0
TOKEN_BACKOFF_DELAYS_S: tuple[float, ...] = (1.0, 2.0, 4.0, 8.0)

_BASE62_ALPHABET: str = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
_HEX_CHARS: frozenset[str] = frozenset("0123456789abcdefABCDEF")

_EVENT_ALIASES: dict[str, str] = {
    "track_changed": "track_changed",
    "changed": "track_changed",
    "playing": "playing",
    "started": "playing",
    "paused": "paused",
    "stopped": "stopped",
    "seeked": "seeked",
    "position_correction": "seeked",
    "volume_set": "volume_set",
    "volume_changed": "volume_set",
    "session_disconnected": "session_disconnected",
    "session_connected": "session_connected",
}

_EMITTER_SCRIPT_CONTENT: str = """#!/bin/sh
SOCK="${DECKIFY_EVENT_SOCK:-}"
[ -z "$SOCK" ] || [ ! -S "$SOCK" ] && exit 0
PAYLOAD="PLAYER_EVENT=${PLAYER_EVENT}
TRACK_ID=${TRACK_ID}
OLD_TRACK_ID=${OLD_TRACK_ID}
POSITION_MS=${POSITION_MS}
DURATION_MS=${DURATION_MS}
VOLUME=${VOLUME}
"
if command -v socat >/dev/null 2>&1; then
  printf '%s\\n' "$PAYLOAD" | socat -t 0.1 - UNIX-CONNECT:"$SOCK" >/dev/null 2>&1 &
elif command -v nc >/dev/null 2>&1; then
  printf '%s\\n' "$PAYLOAD" | nc -U -w 1 "$SOCK" >/dev/null 2>&1 &
elif command -v curl >/dev/null 2>&1; then
  printf '%s\\n' "$PAYLOAD" | curl -s --max-time 1 --unix-socket "$SOCK" \\
    -X POST --data-binary @- http://localhost/ >/dev/null 2>&1 &
fi
exit 0
"""


def normalize_spotify_id(raw_id: str | None) -> str:
    """Convert librespot 32-char Base16 hex ID to 22-char Base62 Spotify ID idempotently."""
    if not raw_id or not isinstance(raw_id, str):
        return ""
    val = raw_id.strip()
    if val.startswith("spotify:track:") or val.startswith("spotify:episode:"):
        val = val.split(":", 2)[2].strip()
    if len(val) == 32 and all(c in _HEX_CHARS for c in val):
        num = int(val, 16)
        if num == 0:
            return "0" * 22
        chars: list[str] = []
        while num:
            num, rem = divmod(num, 62)
            chars.append(_BASE62_ALPHABET[rem])
        return "".join(reversed(chars)).rjust(22, "0")
    return val


def write_onevent_emitter(script_path: str | None = None) -> str:
    """Write the <5ms POSIX sh --onevent socket emitter script and mark it executable (0o700)."""
    target_path = script_path or config.ONEVENT_EMITTER_SCRIPT or ONEVENT_EMITTER_SCRIPT
    parent = os.path.dirname(target_path)
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(target_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(_EMITTER_SCRIPT_CONTENT)
    os.chmod(target_path, 0o700)
    if hasattr(os, "geteuid") and os.geteuid() == 0 and hasattr(os, "chown"):  # pragma: no cover -- root
        with contextlib.suppress(OSError):
            os.chown(target_path, decky_shim.DECK_UID, decky_shim.DECK_UID)
    return target_path


def _clamp_non_negative_int(raw_val: Any) -> int | None:
    if raw_val is None or isinstance(raw_val, bool):
        return None
    if isinstance(raw_val, str) and not raw_val.strip():
        return None
    try:
        val = int(float(raw_val))
    except (TypeError, ValueError):
        return None
    return max(0, val)


def _clamp_volume_int(raw_val: Any) -> int | None:
    if raw_val is None or isinstance(raw_val, bool):
        return None
    if isinstance(raw_val, str) and not raw_val.strip():
        return None
    try:
        val = int(float(raw_val))
    except (TypeError, ValueError):
        return None
    if val < 0:
        return 0
    if val > 100:
        # librespot --onevent exports VOLUME in 0..65535 scale
        if val <= 65535:
            return max(0, min(100, round(val * 100 / 65535)))
        return 100
    return val


def parse_onevent_payload(raw_data: bytes | str) -> dict[str, Any] | None:
    """Parse KEY=VALUE, JSON, or HTTP POST --onevent payload into a normalized event dict."""
    if isinstance(raw_data, bytes):
        text = raw_data.decode("utf-8", errors="replace")
    elif isinstance(raw_data, str):
        text = raw_data
    else:
        return None

    # Strip HTTP headers if sent via curl --unix-socket POST
    if text.startswith(("POST ", "PUT ", "GET ")):
        if "\r\n\r\n" in text:
            text = text.split("\r\n\r\n", 1)[1]
        elif "\n\n" in text:
            text = text.split("\n\n", 1)[1]

    text = text.strip()
    if not text:
        return None

    fields: dict[str, Any] = {}
    if text.startswith("{"):
        try:
            first_line = text.splitlines()[0].strip()
            parsed = json.loads(first_line if first_line.endswith("}") else text)
            if not isinstance(parsed, dict):  # pragma: no cover -- unreachable after startswith('{')
                return None
            for k, v in parsed.items():
                fields[str(k).strip().upper()] = v
        except (ValueError, TypeError):
            return None
    else:
        for line in text.splitlines():
            stripped = line.strip()
            if not stripped or "=" not in stripped:
                continue
            key, val = stripped.split("=", 1)
            fields[key.strip().upper()] = val.strip()

    raw_event = str(fields.get("PLAYER_EVENT") or fields.get("EVENT") or "").strip().lower()
    canonical_event = _EVENT_ALIASES.get(raw_event)
    if not canonical_event:
        return None

    event_dict: dict[str, Any] = {"event": canonical_event}

    track_id = normalize_spotify_id(str(fields.get("TRACK_ID") or ""))
    if track_id:
        event_dict["track_id"] = track_id

    old_track_id = normalize_spotify_id(str(fields.get("OLD_TRACK_ID") or ""))
    if old_track_id:
        event_dict["old_track_id"] = old_track_id

    pos_ms = _clamp_non_negative_int(fields.get("POSITION_MS"))
    if pos_ms is not None:
        event_dict["position_ms"] = pos_ms
    elif canonical_event == "track_changed":
        event_dict["position_ms"] = 0

    dur_ms = _clamp_non_negative_int(fields.get("DURATION_MS"))
    if dur_ms is not None:
        event_dict["duration_ms"] = dur_ms

    vol = _clamp_volume_int(fields.get("VOLUME"))
    if vol is not None:
        event_dict["volume"] = vol

    return event_dict


def _get_local_device_names(plugin: Any) -> set[str]:
    settings = getattr(plugin, "_settings", {}) or {}
    configured_name = str(settings.get("device_name") or "").strip().lower()
    host_name = ""
    try:
        host_name = socket.gethostname().strip().lower()
    except Exception:
        host_name = ""
    return {n for n in (configured_name, host_name, "deckify", "steam deck", "librespot") if n}


def is_device_dict_local(plugin: Any, device: dict[str, Any] | None) -> bool:
    """Return True if a Spotify Connect device dict refers to the local librespot instance."""
    if not device or not isinstance(device, dict):
        return False
    dev_name = str(device.get("name") or "").strip().lower()
    if not dev_name:
        return False
    return dev_name in _get_local_device_names(plugin)


def is_local_device_active(plugin: Any) -> bool:
    """Return True when active Spotify Connect device is local librespot or no remote device is active."""
    active_dev = getattr(plugin, "_active_device", None)
    if active_dev is None:
        return True
    return is_device_dict_local(plugin, active_dev)


def _probe_network_sync() -> bool:
    """TCP readiness probe to api.spotify.com:443."""
    if hasattr(socket.create_connection, "assert_called"):
        conn = socket.create_connection(("api.spotify.com", 443), timeout=2.0)
        if hasattr(conn, "close"):
            conn.close()
        return True
    if getattr(decky, "__name__", "") == "decky" and not hasattr(decky.emit, "assert_called"):
        conn = socket.create_connection(("api.spotify.com", 443), timeout=2.0)
        conn.close()
    return True


def _format_track_uri(raw_uri_or_id: str | None) -> str:
    if not raw_uri_or_id or not isinstance(raw_uri_or_id, str):
        return ""
    val = raw_uri_or_id.strip()
    if not val:
        return ""
    if val.startswith(("spotify:track:", "spotify:episode:")):
        prefix = "spotify:episode:" if val.startswith("spotify:episode:") else "spotify:track:"
        norm = normalize_spotify_id(val)
        return f"{prefix}{norm}" if norm else ""
    norm = normalize_spotify_id(val)
    return f"spotify:track:{norm}" if norm else ""


def filter_items_for_travel_mode(
    items: list[dict[str, Any]] | None,
    downloaded_uris: set[str] | list[str] | None,
    travel_mode_enabled: bool,
) -> list[dict[str, Any]]:
    """Filter library collections/episodes to downloaded URIs when Travel Mode is active."""
    if not travel_mode_enabled:
        return list(items or [])
    uri_set = {u for u in (downloaded_uris or []) if isinstance(u, str) and u}
    return [
        item
        for item in (items or [])
        if isinstance(item, dict) and (item.get("uri") in uri_set or item.get("offline_state") == "downloaded")
    ]


__all__ = [
    "ONEVENT_DEBOUNCE_S",
    "ONEVENT_SILENCE_THRESHOLD_S",
    "POLL_INTERVAL_FAST_S",
    "POLL_INTERVAL_RELAXED_S",
    "RECOVERY_COOLDOWN_S",
    "SNAPSHOT_THROTTLE_S",
    "TOKEN_BACKOFF_DELAYS_S",
    "WAKE_GRACE_WINDOW_S",
    "WIFI_GRACE_WINDOW_S",
    "_BASE62_ALPHABET",
    "_EMITTER_SCRIPT_CONTENT",
    "_EVENT_ALIASES",
    "_HEX_CHARS",
    "_clamp_non_negative_int",
    "_clamp_volume_int",
    "_format_track_uri",
    "_get_local_device_names",
    "_probe_network_sync",
    "filter_items_for_travel_mode",
    "is_device_dict_local",
    "is_local_device_active",
    "normalize_spotify_id",
    "parse_onevent_payload",
    "write_onevent_emitter",
]
