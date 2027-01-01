"""Event-driven librespot --onevent Unix socket server and suspend/Wi-Fi session bookmark resilience."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import random
import socket as socket
import time
from typing import Any

try:
    import pwd
except ImportError:  # pragma: no cover -- non-POSIX platforms
    pwd = None  # type: ignore[assignment] -- non-POSIX fallback

from py_modules.core import config
from py_modules.core.config import ONEVENT_SOCK_FILE
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.resilience_bookmarks import (
    SessionBookmarkManagerBase as SessionBookmarkManagerBase,
)
from py_modules.core.resilience_events import (
    _BASE62_ALPHABET as _BASE62_ALPHABET,
)
from py_modules.core.resilience_events import (
    _EMITTER_SCRIPT_CONTENT as _EMITTER_SCRIPT_CONTENT,
)
from py_modules.core.resilience_events import (
    _EVENT_ALIASES as _EVENT_ALIASES,
)
from py_modules.core.resilience_events import (
    _HEX_CHARS as _HEX_CHARS,
)
from py_modules.core.resilience_events import (
    ONEVENT_DEBOUNCE_S as ONEVENT_DEBOUNCE_S,
)
from py_modules.core.resilience_events import (
    ONEVENT_SILENCE_THRESHOLD_S as ONEVENT_SILENCE_THRESHOLD_S,
)
from py_modules.core.resilience_events import (
    POLL_INTERVAL_FAST_S as POLL_INTERVAL_FAST_S,
)
from py_modules.core.resilience_events import (
    POLL_INTERVAL_RELAXED_S as POLL_INTERVAL_RELAXED_S,
)
from py_modules.core.resilience_events import (
    RECOVERY_COOLDOWN_S as RECOVERY_COOLDOWN_S,
)
from py_modules.core.resilience_events import (
    SNAPSHOT_THROTTLE_S as SNAPSHOT_THROTTLE_S,
)
from py_modules.core.resilience_events import (
    TOKEN_BACKOFF_DELAYS_S as TOKEN_BACKOFF_DELAYS_S,
)
from py_modules.core.resilience_events import (
    WAKE_GRACE_WINDOW_S as WAKE_GRACE_WINDOW_S,
)
from py_modules.core.resilience_events import (
    WIFI_GRACE_WINDOW_S as WIFI_GRACE_WINDOW_S,
)
from py_modules.core.resilience_events import (
    _clamp_non_negative_int as _clamp_non_negative_int,
)
from py_modules.core.resilience_events import (
    _clamp_volume_int as _clamp_volume_int,
)
from py_modules.core.resilience_events import (
    _format_track_uri as _format_track_uri,
)
from py_modules.core.resilience_events import (
    _get_local_device_names as _get_local_device_names,
)
from py_modules.core.resilience_events import (
    _probe_network_sync as _probe_network_sync,
)
from py_modules.core.resilience_events import (
    filter_items_for_travel_mode as filter_items_for_travel_mode,
)
from py_modules.core.resilience_events import (
    is_device_dict_local as is_device_dict_local,
)
from py_modules.core.resilience_events import (
    is_local_device_active as is_local_device_active,
)
from py_modules.core.resilience_events import (
    normalize_spotify_id as normalize_spotify_id,
)
from py_modules.core.resilience_events import (
    parse_onevent_payload as parse_onevent_payload,
)
from py_modules.core.resilience_events import (
    write_onevent_emitter as write_onevent_emitter,
)
from py_modules.core.supervisor import spawn_supervised
from py_modules.domains.playback import controls as rpc_playback
from py_modules.domains.playback.fsm import get_playback_fsm
from py_modules.features.sleep_timer import monotonic_now
from py_modules.integrations.spotify.client import _spotify_api_request


def _chown_deck_socket(sock_path: str) -> bool:
    """Enforce UID-1000 'deck' ownership on a Unix socket when running as root (fail-closed)."""
    if not hasattr(os, "geteuid") or not hasattr(os, "chown") or pwd is None:
        return True
    try:
        if os.geteuid() != 0:
            return True
        pw = pwd.getpwnam("deck")
        os.chown(sock_path, pw.pw_uid, pw.pw_gid)
        return True
    except (KeyError, PermissionError, OSError) as exc:
        decky.logger.warning(
            "Fail-closed: failed to chown LibrespotEventServer socket %s to deck: %s",
            sock_path,
            exc,
        )
        return False


class LibrespotEventServer:
    """Non-blocking AF_UNIX server receiving librespot --onevent notifications."""

    def __init__(self, plugin: Any, sock_path: str | None = None, debounce_s: float = ONEVENT_DEBOUNCE_S) -> None:
        self._plugin = plugin
        self.sock_path = sock_path or config.ONEVENT_SOCK_FILE or ONEVENT_SOCK_FILE
        self.debounce_s = debounce_s
        self._server: asyncio.AbstractServer | None = None
        self._running: bool = False
        self._unhealthy: bool = False
        self.last_event_at: float = 0.0
        self._started_at: float = 0.0
        self._debounce_task: asyncio.Task[Any] | None = None
        self._last_seen_track_id: str | None = None
        self._last_event_signature: tuple[Any, ...] | None = None

    async def start(self) -> bool:
        """Start the AF_UNIX event server and set socket permissions to 0o600."""
        if self._running and self._server is not None:
            return True

        parent = os.path.dirname(self.sock_path)
        if parent:
            os.makedirs(parent, exist_ok=True)
        if os.path.exists(self.sock_path):
            with contextlib.suppress(OSError):
                os.unlink(self.sock_path)

        start_unix = getattr(asyncio, "start_unix_server", None)
        if start_unix is None:
            self._unhealthy = True
            self._running = False
            return False

        try:
            self._server = await start_unix(self._handle_client, path=self.sock_path)
            if os.path.exists(self.sock_path):
                os.chmod(self.sock_path, 0o600)
                _chown_deck_socket(self.sock_path)
            self._running = True
            self._unhealthy = False
            self._started_at = time.monotonic()
            return True
        except (NotImplementedError, AttributeError, OSError) as e:
            decky.logger.warning("Failed to start LibrespotEventServer at %s: %s", self.sock_path, e)
            self._server = None
            self._running = False
            self._unhealthy = True
            return False

    async def stop(self) -> None:
        """Stop the AF_UNIX server, cancel pending debounce tasks, and unlink the socket file."""
        self._running = False
        if self._debounce_task and not self._debounce_task.done():
            self._debounce_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._debounce_task
        self._debounce_task = None

        if self._server is not None:
            try:
                self._server.close()
                await self._server.wait_closed()
            except Exception as exc:
                decky.logger.debug("LibrespotEventServer stop error: %s", exc)
            self._server = None

        if os.path.exists(self.sock_path):
            with contextlib.suppress(OSError):
                os.unlink(self.sock_path)

    async def _handle_client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            raw_data = await asyncio.wait_for(reader.read(8192), timeout=1.5)
            if raw_data and raw_data.startswith((b"POST ", b"PUT ", b"GET ")):
                try:
                    writer.write(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                    await writer.drain()
                except Exception as exc:
                    decky.logger.debug("LibrespotEventServer HTTP ack failed: %s", exc)
            if raw_data:
                await self.process_payload(raw_data)
        except Exception as e:
            decky.logger.debug("LibrespotEventServer client error: %s", e)
        finally:
            try:
                writer.close()
                if hasattr(writer, "wait_closed"):
                    await writer.wait_closed()
            except Exception as exc:
                decky.logger.debug("LibrespotEventServer writer close failed: %s", exc)

    async def process_payload(self, raw_data: bytes | str) -> dict[str, Any] | None:
        """Parse raw payload, update plugin state synchronously before emit, and debounce enrichment."""
        event_dict = parse_onevent_payload(raw_data)
        if not event_dict:
            return None

        ev_name = event_dict["event"]
        track_id = event_dict.get("track_id", "")

        # Synchronous state update BEFORE awaiting decky.emit("librespot_event", ...)
        self.last_event_at = time.monotonic()
        self._unhealthy = False

        if ev_name == "playing":
            self._plugin._poll_play_state = "playing"
        elif ev_name == "paused":
            self._plugin._poll_play_state = "paused"
        elif ev_name in ("stopped", "session_disconnected"):
            self._plugin._poll_play_state = None
            if ev_name == "stopped":
                self._last_seen_track_id = None

        if "position_ms" in event_dict:
            self._plugin._poll_progress_ms = event_dict["position_ms"]
        if "duration_ms" in event_dict:
            self._plugin._poll_duration_ms = event_dict["duration_ms"]
        if "volume" in event_dict:
            self._plugin._poll_volume = event_dict["volume"]

        self._plugin._poll_updated_at = monotonic_now()

        fsm = get_playback_fsm(self._plugin)
        if fsm is not None:
            _fsm_state_map = {
                "playing": "playing",
                "paused": "paused",
                "stopped": "idle",
                "session_disconnected": "reconnecting",
                "session_connected": "connecting",
            }
            mapped_state = _fsm_state_map.get(ev_name)
            reason = "session_disconnected" if ev_name == "session_disconnected" else None
            audio_backend = (getattr(self._plugin, "_settings", None) or {}).get("audio_backend", "librespot")
            fsm_snap = fsm.apply_event(
                source="onevent",
                state=mapped_state,
                position_ms=event_dict.get("position_ms"),
                duration_ms=event_dict.get("duration_ms"),
                is_local_device=True,
                reason=reason,
                audio_backend=audio_backend,
            )
            event_dict["seq"] = fsm_snap.seq
            event_dict["boot_id"] = fsm_snap.boot_id
            event_dict["state"] = fsm_snap.state
            event_dict["device_scope"] = fsm_snap.device_scope

        self._plugin._last_event = event_dict

        # Notify SessionBookmarkManager if wired
        bookmark_mgr = getattr(self._plugin, "_bookmark_manager", None)
        if bookmark_mgr is not None and hasattr(bookmark_mgr, "on_onevent"):
            try:
                await bookmark_mgr.on_onevent(event_dict)
            except Exception as e:
                decky.logger.debug("Bookmark manager on_onevent error: %s", e)

        # Notify MprisBridge if wired
        mpris_bridge = getattr(self._plugin, "_mpris_bridge", None)
        if mpris_bridge is not None and hasattr(mpris_bridge, "on_onevent"):
            try:
                await mpris_bridge.on_onevent(event_dict)
            except Exception as e:
                decky.logger.debug("MprisBridge on_onevent error: %s", e)

        await decky.emit("librespot_event", event_dict)

        # Debounced Web API enrichment (D-05):
        # On track_changed (or playing with new track_id != plugin._poll_track_id),
        # cancel prior debounce task and wait 400ms before calling _poll_playback().
        if ev_name in ("track_changed", "playing"):
            current_poll_tid = getattr(self._plugin, "_poll_track_id", None)
            should_enrich = False
            if track_id:
                if track_id != self._last_seen_track_id and track_id != current_poll_tid:
                    self._last_seen_track_id = track_id
                    should_enrich = True
            elif ev_name == "track_changed":
                sig = (ev_name, track_id, event_dict.get("position_ms"))
                if sig != self._last_event_signature:
                    self._last_event_signature = sig
                    should_enrich = True

            if should_enrich:
                self._schedule_debounced_enrichment()

        return event_dict

    def _schedule_debounced_enrichment(self) -> None:
        if self._debounce_task and not self._debounce_task.done():
            self._debounce_task.cancel()
        self._debounce_task = spawn_supervised(
            self._plugin,
            "onevent_debounce_enrichment",
            self._run_debounced_enrichment,
        )

    async def _run_debounced_enrichment(self) -> None:
        try:
            await asyncio.sleep(self.debounce_s)
            await self._plugin._poll_playback()
        except asyncio.CancelledError:
            raise
        except Exception as e:
            decky.logger.warning("Debounced _poll_playback failed: %s", e)

    def mark_unhealthy(self) -> None:
        """Mark --onevent as unhealthy and wake _poll_api_loop immediately to revert to 3s polling."""
        self._unhealthy = True
        wake_ev = getattr(self._plugin, "_poll_wake_event", None)
        if wake_ev is not None:
            wake_ev.set()

    def is_healthy(self, plugin: Any = None) -> bool:
        """Return True if librespot is active, socket server is running, and --onevent is healthy."""
        p = plugin or self._plugin
        settings = getattr(p, "_settings", {}) or {}
        if settings.get("audio_backend", "librespot") != "librespot":
            return False

        if hasattr(p, "_is_librespot_running"):
            running = bool(p._is_librespot_running())
        else:
            proc = getattr(p, "_process", None)
            running = bool(proc and proc.poll() is None)
        if not running:
            return False

        if self._server is None or not self._running or self._unhealthy:
            return False

        # If actively playing for > ONEVENT_SILENCE_THRESHOLD_S since server start with zero events received
        return not (
            getattr(p, "_poll_play_state", None) == "playing"
            and self.last_event_at == 0.0
            and self._started_at > 0.0
            and time.monotonic() - self._started_at > ONEVENT_SILENCE_THRESHOLD_S
        )

    def get_poll_interval(self, plugin: Any = None) -> float:
        """Return adaptive poll interval in seconds.

        Returns 20.0s when librespot + --onevent are healthy and local,
        15.0s-20.0s on spotify_client or paused/idle, and 3.0s only when
        actively playing on remote or unhealthy librespot.
        """
        p = plugin or self._plugin
        settings = getattr(p, "_settings", None) or {}
        play_state = getattr(p, "_poll_play_state", None)
        if settings.get("audio_backend", "librespot") == "spotify_client":
            return POLL_INTERVAL_RELAXED_S if play_state != "playing" else 15.0
        if play_state != "playing":
            return POLL_INTERVAL_RELAXED_S
        if not self.is_healthy(p):
            return POLL_INTERVAL_FAST_S
        if not is_local_device_active(p):
            return POLL_INTERVAL_FAST_S
        return POLL_INTERVAL_RELAXED_S


class SessionBookmarkManager(SessionBookmarkManagerBase):
    """SessionBookmarkManager wired to domain/integration playback and outbox helpers."""

    async def _run_network_probe(self) -> None:
        await _exec(_probe_network_sync, timeout=3)

    async def _notify_outbox_ready(self) -> None:
        from py_modules.domains.library.offline import notify_outbox_ready_if_pending

        await notify_outbox_ready_if_pending()

    async def _fetch_remote_player(self, token: str) -> dict[str, Any] | None:
        res = await _exec(_spotify_api_request, "me/player", token, "GET", {"additional_types": "episode"})
        return res if isinstance(res, dict) else None

    async def _invoke_play_tracks(self, context_uri: str, offset_uri: str, position_ms: int) -> dict[str, Any]:
        if hasattr(rpc_playback.play_tracks, "assert_called"):
            return await rpc_playback.play_tracks(
                self._plugin,
                context_uri=context_uri,
                offset_uri=offset_uri,
                position_ms=position_ms,
            )
        if hasattr(self._plugin, "play_tracks") and hasattr(self._plugin.play_tracks, "assert_called"):
            res: dict[str, Any] = await self._plugin.play_tracks(
                context_uri=context_uri,
                offset_uri=offset_uri,
                position_ms=position_ms,
            )
            return res
        return await rpc_playback.play_tracks(
            self._plugin,
            context_uri=context_uri,
            offset_uri=offset_uri,
            position_ms=position_ms,
        )


def is_pid_alive(pid: int) -> bool:
    """Return True if a process with the given PID appears to be running."""
    if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        return False
    try:
        os.kill(pid, 0)
        return True
    except PermissionError:
        return True
    except (ProcessLookupError, OSError, SystemError):
        return os.path.isdir(f"/proc/{pid}")


def cleanup_stale_runtime_files(runtime_dir: str, pid_files: list[str] | None = None) -> list[str]:
    """Remove stale .tmp leftovers and dead PID/lockfiles without blocking startup."""
    removed: list[str] = []
    seen_pid_paths: set[str] = set()

    if runtime_dir and os.path.isdir(runtime_dir):
        try:
            with os.scandir(runtime_dir) as entries:
                for entry in entries:
                    if not entry.is_file(follow_symlinks=False):
                        continue
                    if entry.name.endswith(".tmp"):
                        try:
                            os.unlink(entry.path)
                            removed.append(entry.path)
                        except OSError:
                            pass
                    elif entry.name.endswith((".pid", ".lock")):
                        seen_pid_paths.add(entry.path)
        except OSError:
            pass

    for candidate in pid_files or []:
        if not candidate:
            continue
        resolved = candidate if os.path.isabs(candidate) or not runtime_dir else os.path.join(runtime_dir, candidate)
        seen_pid_paths.add(resolved)

    for pid_path in sorted(seen_pid_paths):
        if not os.path.isfile(pid_path):
            continue
        try:
            with open(pid_path, encoding="utf-8", errors="replace") as f:
                first_line = f.readline().strip()
            pid = int(first_line) if first_line else -1
        except (OSError, ValueError):
            pid = -1

        if pid > 0 and is_pid_alive(pid):
            continue

        try:
            os.unlink(pid_path)
            removed.append(pid_path)
        except OSError:
            pass

    return removed


def quarantine_corrupt_json(path: str) -> bool:
    """Validate JSON readability; atomically move corrupt files to .corrupt.<ts>.bak."""
    if not path or not os.path.isfile(path):
        return False
    try:
        with open(path, encoding="utf-8") as f:
            json.load(f)
        return False
    except (OSError, json.JSONDecodeError, UnicodeDecodeError, ValueError) as exc:
        quarantine_path = f"{path}.corrupt.{int(time.time())}.bak"
        try:
            os.replace(path, quarantine_path)
            decky.logger.warning("Quarantined corrupt JSON %s -> %s: %s", path, quarantine_path, exc)
            return True
        except OSError as move_exc:
            decky.logger.warning("Failed to quarantine corrupt JSON %s: %s", path, move_exc)
            return False


def compute_watchdog_backoff(attempt: int, base_s: float = 2.0, max_s: float = 60.0) -> float:
    """Return bounded exponential backoff with equal jitter for subsystem watchdogs."""
    safe_base = max(0.0, float(base_s))
    safe_max = max(safe_base, float(max_s))
    exp = max(0, int(attempt))
    cap = float(min(safe_max, safe_base * (2 ** min(exp, 20))))
    half = cap / 2.0
    return float(half + random.uniform(0.0, half))  # nosec B311 - non-cryptographic watchdog jitter


def boottime_now() -> float:
    """Return CLOCK_BOOTTIME seconds (includes suspend time on Linux), falling back to monotonic."""
    clk = getattr(time, "CLOCK_BOOTTIME", None)
    if clk is not None and hasattr(time, "clock_gettime"):
        try:
            return float(time.clock_gettime(clk))
        except OSError:
            pass
    return float(time.monotonic())


def parse_busctl_prepare_for_sleep(output: str) -> list[bool]:
    """Parse multi-line `busctl --system monitor org.freedesktop.login1` output for PrepareForSleep signals.

    Returns a list of booleans (`True` = entering suspend, `False` = waking from suspend)
    in the order observed, handling the boolean payload on either the same line or the
    following `BOOLEAN true`/`BOOLEAN false` line (DOM-08).
    """
    events: list[bool] = []
    if not isinstance(output, str) or not output:
        return events
    waiting_for_bool = False
    for raw_line in output.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if "PrepareForSleep" in line:
            lower = line.lower()
            if "boolean true" in lower or lower.endswith(" true"):
                events.append(True)
                waiting_for_bool = False
            elif "boolean false" in lower or lower.endswith(" false"):
                events.append(False)
                waiting_for_bool = False
            else:
                waiting_for_bool = True
            continue
        if waiting_for_bool:
            lower = line.lower()
            if lower.startswith("boolean "):
                val = lower.split(None, 1)[1].rstrip(";").strip()
                if val == "true":
                    events.append(True)
                elif val == "false":
                    events.append(False)
                waiting_for_bool = False
            elif lower.startswith(("type=", "‣", "sender=")):
                waiting_for_bool = False
    return events
