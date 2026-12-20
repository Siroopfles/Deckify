"""Backend-authoritative PlaybackStateMachine (STATE-01)."""

from __future__ import annotations

import copy
import threading
import time
import uuid
from collections.abc import Callable
from typing import Any

from py_modules.contracts.playback import AudioBackend, DeviceScope, FsmState, PlaybackState

VALID_FSM_STATES: frozenset[str] = frozenset(
    {
        "idle",
        "connecting",
        "buffering",
        "playing",
        "paused",
        "reconnecting",
        "offline",
        "error",
    }
)

DEGRADED_STATES: frozenset[str] = frozenset({"reconnecting", "offline", "error"})
HEALTHY_STATES: frozenset[str] = frozenset({"idle", "connecting", "buffering", "playing", "paused"})

SOURCE_PRIORITY_LIBRESPOT: dict[str, int] = {
    "local_player": 4,
    "onevent": 3,
    "user_intent": 3,
    "web_api": 2,
    "cdp": 1,
    "system": 0,
}

SOURCE_PRIORITY_CLIENT: dict[str, int] = {
    "local_player": 4,
    "cdp": 3,
    "user_intent": 3,
    "web_api": 2,
    "onevent": 1,
    "system": 0,
}


class PlaybackStateMachine:
    """Thread-safe single source of truth for Deckify playback state."""

    def __init__(
        self,
        *,
        audio_backend: AudioBackend = "librespot",
        boot_id: str | None = None,
        source_freshness_s: float = 5.0,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self._lock = threading.RLock()
        self._clock: Callable[[], float] = clock or time.monotonic
        self._boot_id: str = boot_id or uuid.uuid4().hex[:12]
        self._audio_backend: AudioBackend = (
            audio_backend if audio_backend in ("librespot", "spotify_client") else "librespot"
        )
        self._source_freshness_s: float = max(0.0, float(source_freshness_s))

        self._state: FsmState = "idle"
        self._seq: int = 0
        self._device_scope: DeviceScope = "local"
        self._position_ms: int = 0
        self._duration_ms: int = 0
        self._error_message: str | None = None
        self._reason: str | None = None
        self._track: dict[str, Any] | None = None
        self._device_name: str | None = None

        self._last_source: str = "init"
        self._last_source_at: float = 0.0
        self._active_intent: dict[str, Any] | None = None

    @property
    def boot_id(self) -> str:
        return self._boot_id

    @property
    def seq(self) -> int:
        with self._lock:
            return self._seq

    @property
    def state(self) -> FsmState:
        with self._lock:
            return self._state

    def _priority_for(self, source: str) -> int:
        table = (
            SOURCE_PRIORITY_CLIENT
            if self._audio_backend == "spotify_client"
            else SOURCE_PRIORITY_LIBRESPOT
        )
        return table.get(source, 0)

    def _authoritative_source(self) -> str:
        return "cdp" if self._audio_backend == "spotify_client" else "onevent"

    def _to_contract_unlocked(self) -> PlaybackState:
        return PlaybackState(
            state=self._state,
            seq=self._seq,
            device_scope=self._device_scope,
            is_playing=(self._state == "playing"),
            position_ms=self._position_ms,
            duration_ms=self._duration_ms,
            boot_id=self._boot_id,
            error_message=self._error_message,
        )

    def to_contract(self) -> PlaybackState:
        """Return a strict PlaybackState contract instance."""
        with self._lock:
            return self._to_contract_unlocked()

    def snapshot(self) -> dict[str, Any]:
        """Return an authoritative snapshot dictionary including FSM metadata."""
        with self._lock:
            return {
                "state": self._state,
                "seq": self._seq,
                "boot_id": self._boot_id,
                "device_scope": self._device_scope,
                "is_playing": self._state == "playing",
                "position_ms": self._position_ms,
                "duration_ms": self._duration_ms,
                "error_message": self._error_message,
                "reason": self._reason,
                "source": self._last_source,
                "track": copy.deepcopy(self._track) if isinstance(self._track, dict) else self._track,
                "device_name": self._device_name,
                "audio_backend": self._audio_backend,
            }

    def record_user_intent(
        self,
        action: str,
        target_state: str | None = None,
        target_position_ms: int | None = None,
        ttl_s: float = 1.8,
    ) -> PlaybackState:
        """Open a short protection window for a user-initiated playback intent."""
        if target_state is not None and target_state not in VALID_FSM_STATES:
            raise ValueError(f"Invalid FSM state: {target_state!r}")

        default_targets: dict[str, FsmState] = {
            "play": "playing",
            "pause": "paused",
            "transfer": "connecting",
        }
        resolved_target: FsmState | None = (
            target_state  # type: ignore[assignment]
            if target_state is not None
            else default_targets.get(action)
        )

        with self._lock:
            now = self._clock()
            prev_intent = self._active_intent
            if prev_intent is not None and now < prev_intent["expires_at"]:
                if resolved_target is None:
                    resolved_target = prev_intent.get("target_state")
                if target_position_ms is None:
                    target_position_ms = prev_intent.get("target_position_ms")
            self._active_intent = {
                "action": action,
                "target_state": resolved_target,
                "target_position_ms": (
                    max(0, int(target_position_ms)) if target_position_ms is not None else None
                ),
                "expires_at": now + max(0.0, float(ttl_s)),
            }
            changed = False
            if resolved_target is not None and resolved_target != self._state:
                self._state = resolved_target
                self._reason = None
                self._error_message = None
                changed = True
            if target_position_ms is not None:
                new_pos = max(0, int(target_position_ms))
                if new_pos != self._position_ms:
                    self._position_ms = new_pos
                    changed = True
            if changed or action in ("next", "previous", "seek", "play", "pause", "transfer"):
                self._seq += 1
            self._last_source = "user_intent"
            self._last_source_at = now
            return self._to_contract_unlocked()

    def apply_event(
        self,
        source: str,
        *,
        state: str | None = None,
        track: dict[str, Any] | None = None,
        position_ms: int | None = None,
        duration_ms: int | None = None,
        device_name: str | None = None,
        is_local_device: bool | None = None,
        reason: str | None = None,
        audio_backend: str | None = None,
    ) -> PlaybackState:
        """Apply a state event from onevent, web_api, cdp, or system."""
        if state is not None and state not in VALID_FSM_STATES:
            raise ValueError(f"Invalid FSM state: {state!r}")

        with self._lock:
            now = self._clock()
            if audio_backend in ("librespot", "spotify_client"):
                self._audio_backend = audio_backend  # type: ignore[assignment]

            if is_local_device is True:
                incoming_scope: DeviceScope = "local"
            elif is_local_device is False:
                incoming_scope = "remote"
            elif source in ("onevent", "cdp", "local_player"):
                incoming_scope = "local"
            else:
                incoming_scope = self._device_scope

            confirm_bump = False
            intent = self._active_intent
            if intent is not None:
                if now >= intent["expires_at"]:
                    self._active_intent = None
                else:
                    auth_source = self._authoritative_source()
                    if source == auth_source:
                        t_state = intent.get("target_state")
                        if t_state is None or state is None or state == t_state:
                            self._active_intent = None
                            confirm_bump = True
                    else:
                        t_state = intent.get("target_state")
                        if t_state is not None and state is not None and state != t_state:
                            return self._to_contract_unlocked()
                        if intent.get("action") == "seek" and intent.get("target_position_ms") is not None:
                            position_ms = None

            # Engine-dependent source priority check for local playback
            # (user_intent is governed by its own ttl_s window above, not source_freshness_s)
            if (
                state is not None
                and incoming_scope == "local"
                and self._device_scope == "local"
                and self._last_source not in ("init", "user_intent")
                and source != "system"
            ):
                in_prio = self._priority_for(source)
                last_prio = self._priority_for(self._last_source)
                if in_prio < last_prio and (now - self._last_source_at) < self._source_freshness_s:
                    recovering = self._state in DEGRADED_STATES and state in HEALTHY_STATES
                    if not recovering:
                        return self._to_contract_unlocked()

            changed = False
            if state is not None and state != self._state:
                self._state = state  # type: ignore[assignment]
                changed = True

            if incoming_scope != self._device_scope:
                self._device_scope = incoming_scope
                changed = True

            if state in DEGRADED_STATES:
                new_reason = reason or state
                if new_reason != self._reason or new_reason != self._error_message:
                    self._reason = new_reason
                    self._error_message = new_reason
                    changed = True
            elif state in HEALTHY_STATES and (self._reason is not None or self._error_message is not None):
                self._reason = None
                self._error_message = None
                changed = True

            if track is not None and track != self._track:
                self._track = copy.deepcopy(track)
                changed = True

            if device_name is not None and device_name != self._device_name:
                self._device_name = device_name
                changed = True

            if position_ms is not None:
                self._position_ms = max(0, int(position_ms))
            if duration_ms is not None:
                self._duration_ms = max(0, int(duration_ms))

            if changed or confirm_bump:
                self._seq += 1

            self._last_source = source
            self._last_source_at = now
            return self._to_contract_unlocked()


def get_playback_fsm(plugin_or_ctx: Any) -> PlaybackStateMachine | None:
    """Resolve the PlaybackStateMachine from an AppContext or Plugin instance."""
    if plugin_or_ctx is None:
        return None
    if hasattr(plugin_or_ctx, "get_service") and callable(plugin_or_ctx.get_service):
        fsm = plugin_or_ctx.get_service("playback_fsm")
        if isinstance(fsm, PlaybackStateMachine):
            return fsm
    ctx = getattr(plugin_or_ctx, "_ctx", None)
    if ctx is not None and hasattr(ctx, "get_service"):
        fsm = ctx.get_service("playback_fsm")
        if isinstance(fsm, PlaybackStateMachine):
            return fsm
    fsm_attr = getattr(plugin_or_ctx, "_playback_fsm", None)
    if isinstance(fsm_attr, PlaybackStateMachine):
        return fsm_attr
    return None
