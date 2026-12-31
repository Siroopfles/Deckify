"""MPRIS UID 1000 bridge worker subprocess lifecycle and restart management."""

import asyncio
import contextlib
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path
from typing import Any

from py_modules.core import resilience as _default_resilience
from py_modules.core.config import (
    DBUS_SESSION_BUS_ADDRESS,
    DECK_USER,
)
from py_modules.core.config import _build_deck_command as _default_build_deck_command
from py_modules.core.config import _exec as _default_exec
from py_modules.core.decky_shim import decky
from py_modules.core.supervisor import (
    register_supervised_process,
    spawn_supervised,
    unregister_supervised_process,
)
from py_modules.integrations.mpris.dbus_wire import (
    MPRIS_BUS_NAME,
    NO_TRACK_PATH,
    build_mpris_metadata,
    format_mpris_track_id,
)


def _parent_mpris_attr(name: str, default: Any) -> Any:
    mod = sys.modules.get("py_modules.integrations.mpris.service")
    return getattr(mod, name, default) if mod is not None else default


def _build_deck_command(*args: Any, **kwargs: Any) -> Any:
    return _parent_mpris_attr("_build_deck_command", _default_build_deck_command)(*args, **kwargs)


def _exec(*args: Any, **kwargs: Any) -> Any:
    return _parent_mpris_attr("_exec", _default_exec)(*args, **kwargs)


class _ResilienceProxy:
    def __getattr__(self, name: str) -> Any:
        mod = sys.modules.get("py_modules.integrations.mpris.service")
        target = getattr(mod, "resilience", _default_resilience) if mod is not None else _default_resilience
        return getattr(target, name)


resilience = _ResilienceProxy()


def _get_dbus_session_cls():
    from py_modules.integrations.mpris.service import MprisDbusSession

    return MprisDbusSession


_VALID_SPOTIFY_URI_TYPES = ("track", "album", "playlist", "artist", "episode", "show")


def _parse_spotify_open_uri(raw_uri: str) -> str | None:
    """Validate and normalize an OpenUri string to a canonical spotify:<type>:<id> URI."""
    if not raw_uri or not isinstance(raw_uri, str):
        return None
    uri = raw_uri.strip()
    if uri.startswith("https://open.spotify.com/"):
        parsed = urllib.parse.urlsplit(uri)
        parts = [p for p in parsed.path.split("/") if p]
        if len(parts) >= 2 and parts[0] in _VALID_SPOTIFY_URI_TYPES:
            item_id = parts[1].strip()
            if re.fullmatch(r"[A-Za-z0-9]+", item_id):
                return f"spotify:{parts[0]}:{item_id}"
        return None
    if uri.startswith("spotify:"):
        parts = uri.split(":")
        if len(parts) == 3 and parts[1] in _VALID_SPOTIFY_URI_TYPES:
            item_id = parts[2].strip()
            if re.fullmatch(r"[A-Za-z0-9]+", item_id):
                return uri
    return None


def _parse_unix_bus_socket(address: str) -> str | None:
    """Extract unix:path=/run/user/1000/bus socket path from DBUS_SESSION_BUS_ADDRESS."""
    if not address or "unix:path=" not in address:
        return None
    for part in address.split(";"):
        if part.startswith("unix:path="):
            return part.split("unix:path=", 1)[1].split(",", 1)[0].strip()
    return None


class MprisBridge:
    """High-level MPRIS2 bridge coordinating D-Bus session, mpris-proxy, and Plugin playback."""

    def __init__(self, plugin: Any) -> None:
        self._plugin = plugin
        self._running: bool = False
        self._bus_registered: bool = False
        self._proxy_running: bool = False
        self._proxy_managed: bool = False
        self._proxy_available: bool = False
        self._worker_proc: asyncio.subprocess.Process | None = None
        self._worker_reader_task: asyncio.Task | None = None
        self._worker_stdin_lock = asyncio.Lock()
        self._proxy_proc: subprocess.Popen | None = None
        self._session: Any | None = None
        self._last_emitted_snapshot: dict[str, tuple[str, Any]] | None = None
        self._last_emitted_metadata: dict[str, tuple[str, Any]] = {"mpris:trackid": ("o", NO_TRACK_PATH)}
        self._pos_ms: int = 0
        self._pos_anchor_mono: float = time.monotonic()

    def get_status_dict(self) -> dict[str, Any]:
        enabled = bool(getattr(self._plugin, "_settings", {}).get("mpris_enabled", True))
        if not enabled:
            status_badge = "disabled"
        elif self._bus_registered and self._proxy_running:
            status_badge = "active"
        elif not self._bus_registered:
            status_badge = "bus_unavailable"
        else:
            status_badge = "proxy_unavailable"
        return {
            "enabled": enabled,
            "bus_registered": self._bus_registered,
            "proxy_running": self._proxy_running,
            "proxy_managed": self._proxy_managed,
            "proxy_available": self._proxy_available,
            "status": status_badge,
            "bus_name": MPRIS_BUS_NAME,
        }

    async def _emit_status(self) -> None:
        try:
            await decky.emit("mpris_status", self.get_status_dict())
        except Exception as e:
            decky.logger.debug("MprisBridge._emit_status error: %s", e)

    def get_current_position_ms(self) -> int:
        if getattr(self._plugin, "_poll_play_state", None) == "playing":
            elapsed_ms = max(0, int((time.monotonic() - self._pos_anchor_mono) * 1000))
            return self._pos_ms + elapsed_ms
        return self._pos_ms

    async def start(self) -> None:
        if not getattr(self._plugin, "_settings", {}).get("mpris_enabled", True):
            self._running = False
            self._bus_registered = False
            self._proxy_running = False
            self._proxy_managed = False
            await self._emit_status()
            return

        if self._running:
            await self._emit_status()
            return

        self._running = True
        self._last_emitted_snapshot = None

        if hasattr(os, "geteuid") and os.geteuid() == 0:
            await self._start_worker()
        else:
            await self._start_inprocess_session()

        await self._ensure_mpris_proxy()
        await self.sync_from_plugin()
        await self._emit_status()

    async def _terminate_async_proc(self, proc: asyncio.subprocess.Process, timeout: float = 2.0) -> None:
        """Terminate and reap an asyncio subprocess without leaking zombies."""
        with contextlib.suppress(Exception):
            if proc.stdin:
                proc.stdin.close()
        with contextlib.suppress(ProcessLookupError, Exception):
            proc.terminate()
        try:
            await asyncio.wait_for(proc.wait(), timeout=timeout)
        except Exception:
            with contextlib.suppress(ProcessLookupError, Exception):
                proc.kill()
            with contextlib.suppress(TimeoutError, Exception):
                await asyncio.wait_for(proc.wait(), timeout=timeout)

    async def _terminate_popen_async(self, proc: subprocess.Popen, timeout: float = 2.0) -> None:
        """Terminate and reap a blocking subprocess.Popen off the asyncio event loop."""
        with contextlib.suppress(ProcessLookupError, Exception):
            proc.terminate()
        try:
            await asyncio.to_thread(proc.wait, timeout=timeout)
        except (subprocess.TimeoutExpired, Exception):
            with contextlib.suppress(ProcessLookupError, Exception):
                proc.kill()
            with contextlib.suppress(subprocess.TimeoutExpired, Exception):
                await asyncio.to_thread(proc.wait, timeout=timeout)

    async def _start_worker(self) -> None:
        proc: asyncio.subprocess.Process | None = None
        try:
            worker_script = str(Path(__file__).resolve().with_name("worker.py"))
            cmd, env = _build_deck_command(["python3", worker_script, "--worker"])
            env.pop("LD_LIBRARY_PATH", None)
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
                env=env,
            )
            self._worker_proc = proc
            registered_ok = False
            if proc.stdout is not None:
                try:
                    raw_line = await asyncio.wait_for(proc.stdout.readline(), timeout=5.0)
                    if raw_line:
                        info = json.loads(raw_line.decode("utf-8").strip())
                        registered_ok = bool(info.get("ok"))
                except Exception as e:
                    decky.logger.warning("MPRIS worker handshake failed: %s", e)
                    registered_ok = False

            if not registered_ok:
                self._bus_registered = False
                self._running = False
                self._worker_proc = None
                await self._terminate_async_proc(proc)
                return

            self._bus_registered = True
            self._worker_reader_task = spawn_supervised(
                self,
                "mpris_worker_reader",
                self._read_worker_loop,
            )
        except Exception as e:
            decky.logger.warning("Failed to spawn MPRIS UID 1000 worker: %s", e)
            self._bus_registered = False
            self._running = False
            if proc is not None:
                self._worker_proc = None
                await self._terminate_async_proc(proc)

    async def _read_worker_loop(self) -> None:
        if self._worker_proc is None or self._worker_proc.stdout is None:
            return
        try:
            while True:
                line = await self._worker_proc.stdout.readline()
                if not line:
                    break
                try:
                    msg = json.loads(line.decode("utf-8").strip())
                except Exception:
                    continue
                if msg.get("type") in ("method", "set_property"):
                    await self.handle_dbus_command(msg)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            decky.logger.debug("MPRIS worker reader exited: %s", e)
        finally:
            self._bus_registered = False
            self._running = False

    async def _start_inprocess_session(self) -> None:
        sock_path = _parse_unix_bus_socket(DBUS_SESSION_BUS_ADDRESS)
        if (
            not sock_path
            or not os.path.isabs(sock_path)
            or "\x00" in sock_path
            or os.path.islink(sock_path)
            or not os.path.exists(sock_path)
            or not hasattr(asyncio, "open_unix_connection")
        ):
            self._bus_registered = False
            self._running = False
            return
        session: Any | None = None
        writer: asyncio.StreamWriter | None = None
        try:
            reader, writer = await asyncio.open_unix_connection(sock_path)
            session = _get_dbus_session_cls()(reader, writer, on_command=self.handle_dbus_command)
            await session.register()
            self._session = session
            self._bus_registered = session.bus_registered
            if not self._bus_registered:
                self._running = False
        except Exception as e:
            decky.logger.warning("In-process MPRIS D-Bus session failed: %s", e)
            self._bus_registered = False
            self._running = False
            if session is not None:
                await session.close()
            elif writer is not None:
                with contextlib.suppress(Exception):
                    writer.close()

    async def stop(self) -> None:
        self._running = False
        self._bus_registered = False
        if self._worker_reader_task and not self._worker_reader_task.done():
            self._worker_reader_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._worker_reader_task
            self._worker_reader_task = None
        if self._worker_proc is not None:
            proc = self._worker_proc
            self._worker_proc = None
            await self._terminate_async_proc(proc)
        if self._session is not None:
            session = self._session
            self._session = None
            await session.close()
        await self._stop_mpris_proxy()
        await self._emit_status()

    async def _ensure_mpris_proxy(self) -> None:
        mpris_proxy_bin = shutil.which("mpris-proxy") or (
            "/usr/bin/mpris-proxy" if os.path.isfile("/usr/bin/mpris-proxy") else None
        )
        self._proxy_available = bool(mpris_proxy_bin)
        try:
            pgrep_cmd, pgrep_env = _build_deck_command(["pgrep", "-u", DECK_USER, "-x", "mpris-proxy"])
            pgrep_env.pop("LD_LIBRARY_PATH", None)
            res = await _exec(
                lambda: subprocess.run(pgrep_cmd, capture_output=True, text=True, env=pgrep_env),
                timeout=3,
            )
            if res is not None and res.returncode == 0:
                self._proxy_running = True
                self._proxy_managed = False
                return
        except Exception as _exc:
            decky.logger.debug(f'[service:763] suppressed error: {_exc}')

        auto_proxy = bool(getattr(self._plugin, "_settings", {}).get("mpris_auto_proxy", True))
        if (
            auto_proxy
            and isinstance(mpris_proxy_bin, str)
            and (os.path.isabs(mpris_proxy_bin) or posixpath.isabs(mpris_proxy_bin))
            and "\x00" not in mpris_proxy_bin
        ):
            try:
                cmd, env = _build_deck_command([mpris_proxy_bin])
                env.pop("LD_LIBRARY_PATH", None)
                proc = subprocess.Popen(
                    cmd,
                    env=env,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    start_new_session=True,
                )
                register_supervised_process(self._plugin, proc)
                self._proxy_proc = proc
                self._proxy_running = True
                self._proxy_managed = True
                return
            except Exception as e:
                decky.logger.warning("Failed to spawn mpris-proxy: %s", e)

        self._proxy_running = False
        self._proxy_managed = False

    async def _stop_mpris_proxy(self) -> None:
        if self._proxy_proc is not None:
            proc = self._proxy_proc
            self._proxy_proc = None
            unregister_supervised_process(self._plugin, proc)
            await self._terminate_popen_async(proc)
        self._proxy_running = False
        self._proxy_managed = False

    async def on_settings_changed(self, key: str, value: Any) -> None:
        if key == "mpris_enabled":
            if bool(value):
                await self.start()
            else:
                await self.stop()
        elif key == "mpris_auto_proxy":
            if getattr(self._plugin, "_settings", {}).get("mpris_enabled", True):
                if bool(value):
                    await self._ensure_mpris_proxy()
                else:
                    await self._stop_mpris_proxy()
            await self._emit_status()

    async def handle_dbus_command(self, cmd: dict[str, Any]) -> None:
        ctype = cmd.get("type")
        if ctype == "method":
            method = cmd.get("method")
            if method == "Play":
                await self._plugin.control_playback("play")
            elif method == "Pause":
                if not resilience.is_local_device_active(self._plugin):
                    return
                await self._plugin.control_playback("pause")
            elif method == "PlayPause":
                await self._plugin.control_playback("play_pause")
            elif method == "Stop":
                if not resilience.is_local_device_active(self._plugin):
                    return
                await self._plugin.control_playback("pause")
            elif method == "Next":
                await self._plugin.control_playback("next")
            elif method == "Previous":
                await self._plugin.control_playback("previous")
            elif method == "Seek":
                offset_us = int(cmd.get("offset_us", 0))
                current_ms = self.get_current_position_ms()
                target_ms = max(0, current_ms + int(offset_us // 1000))
                duration_ms = int(getattr(self._plugin, "_poll_duration_ms", 0) or 0)
                if duration_ms > 0 and target_ms > duration_ms:
                    await self._plugin.control_playback("next")
                else:
                    await self._plugin.seek_playback(target_ms)
                    await self.notify_seeked(target_ms)
            elif method == "SetPosition":
                track_id_path = str(cmd.get("track_id", ""))
                pos_us = int(cmd.get("position_us", 0))
                cur_tid = getattr(self._plugin, "_poll_track_id", None) or (
                    getattr(self._plugin, "_track_meta", None) or {}
                ).get("track_id")
                expected_path = format_mpris_track_id(cur_tid)
                duration_ms = int(getattr(self._plugin, "_poll_duration_ms", 0) or 0)
                if track_id_path == expected_path and 0 <= pos_us <= max(0, duration_ms * 1000):
                    pos_ms = int(pos_us // 1000)
                    await self._plugin.seek_playback(pos_ms)
                    await self.notify_seeked(pos_ms)
            elif method == "OpenUri":
                spotify_uri = _parse_spotify_open_uri(str(cmd.get("uri", "")))
                if not spotify_uri:
                    return
                if spotify_uri.startswith(("spotify:track:", "spotify:episode:")):
                    await self._plugin.play_tracks(uris=[spotify_uri])
                else:
                    await self._plugin.play_tracks(context_uri=spotify_uri)
        elif ctype == "set_property":
            prop = cmd.get("property")
            val = cmd.get("value")
            if prop == "Volume":
                clamped = max(0.0, min(1.0, float(val)))
                target_pct = max(0, min(100, int(round(clamped * 100))))
                fader = getattr(self._plugin, "_volume_fader", None)
                if fader is not None and getattr(fader, "_sleep_locked", False):
                    return
                self._plugin._poll_volume = target_pct
                await self._plugin.set_volume(target_pct)
                if fader is not None and fader.is_ducked:
                    target_sink_vol = fader._compute_target_sink_volume()
                    await fader.fade_to(target_sink_vol, 0.15)
            elif prop == "Shuffle":
                shuf = bool(val)
                if shuf == bool(getattr(self._plugin, "_shuffle_state", False)):
                    return
                self._plugin._shuffle_state = shuf
                await self._plugin.set_shuffle(shuf)
                await self.sync_from_plugin()
            elif prop == "LoopStatus":
                loop_s = str(val)
                if loop_s in ("None", "Track", "Playlist"):
                    mapped = {"None": "off", "Track": "track", "Playlist": "context"}[loop_s]
                    if mapped == str(getattr(self._plugin, "_repeat_state", "off")):
                        return
                    self._plugin._repeat_state = mapped
                    await self._plugin.set_repeat(mapped)
                    await self.sync_from_plugin()

    async def on_onevent(self, event_dict: dict[str, Any]) -> None:
        if "position_ms" in event_dict:
            self._pos_ms = max(0, int(event_dict["position_ms"] or 0))
            self._pos_anchor_mono = time.monotonic()
        elif event_dict.get("event") in ("playing", "paused"):
            self._pos_ms = max(0, int(getattr(self._plugin, "_poll_progress_ms", 0) or 0))
            self._pos_anchor_mono = time.monotonic()
        if event_dict.get("event") == "seeked" and "position_ms" in event_dict:
            await self.notify_seeked(int(event_dict["position_ms"] or 0))
        await self.sync_from_plugin()

    async def notify_seeked(self, position_ms: int) -> None:
        pos_ms = max(0, int(position_ms))
        self._pos_ms = pos_ms
        self._pos_anchor_mono = time.monotonic()
        pos_us = pos_ms * 1000
        if self._session is not None:
            await self._session.emit_seeked(pos_us)
        elif self._worker_proc is not None and self._worker_proc.stdin is not None:
            try:
                payload = json.dumps({"type": "seeked", "position_us": pos_us}) + "\n"
                async with self._worker_stdin_lock:
                    proc = self._worker_proc
                    if proc is not None and proc.stdin is not None:
                        proc.stdin.write(payload.encode("utf-8"))
                        await proc.stdin.drain()
            except Exception as _exc:
                decky.logger.debug(f'[service:917] suppressed error: {_exc}')

    async def sync_from_plugin(self) -> None:
        if not resilience.is_local_device_active(self._plugin):
            playback_status = "Stopped"
        else:
            play_state = getattr(self._plugin, "_poll_play_state", None)
            if play_state == "playing":
                playback_status = "Playing"
            elif play_state == "paused":
                playback_status = "Paused"
            else:
                playback_status = "Stopped"

        repeat_state = getattr(self._plugin, "_repeat_state", "off")
        loop_status = {"off": "None", "track": "Track", "context": "Playlist"}.get(repeat_state, "None")
        shuffle = bool(getattr(self._plugin, "_shuffle_state", False))
        raw_vol = getattr(self._plugin, "_poll_volume", None)
        vol_pct = 100.0 if raw_vol is None else float(raw_vol)
        volume = max(0.0, min(1.0, vol_pct / 100.0))

        self._pos_ms = max(0, int(getattr(self._plugin, "_poll_progress_ms", 0) or 0))
        self._pos_anchor_mono = time.monotonic()

        track_meta = getattr(self._plugin, "_track_meta", None)
        poll_tid = resilience.normalize_spotify_id(getattr(self._plugin, "_poll_track_id", None))
        meta_tid = resilience.normalize_spotify_id((track_meta or {}).get("track_id") or (track_meta or {}).get("id"))
        last_ev = getattr(self._plugin, "_last_event", None) or {}
        last_ev_tid = resilience.normalize_spotify_id(last_ev.get("track_id"))

        if playback_status == "Stopped":
            metadata: dict[str, tuple[str, Any]] = {"mpris:trackid": ("o", NO_TRACK_PATH)}
        elif (
            track_meta
            and meta_tid
            and (not last_ev_tid or meta_tid == last_ev_tid)
            and (not poll_tid or meta_tid == poll_tid)
        ):
            metadata = build_mpris_metadata(track_meta, getattr(self._plugin, "_poll_duration_ms", 0) or 0)
        else:
            metadata = dict(self._last_emitted_metadata)

        self._last_emitted_metadata = metadata

        has_track = metadata.get("mpris:trackid", ("o", NO_TRACK_PATH))[1] != NO_TRACK_PATH
        snapshot: dict[str, tuple[str, Any]] = {
            "PlaybackStatus": ("s", playback_status),
            "LoopStatus": ("s", loop_status),
            "Shuffle": ("b", shuffle),
            "Volume": ("d", volume),
            "Metadata": ("a{sv}", metadata),
            "CanSeek": ("b", has_track),
        }

        if self._last_emitted_snapshot is None:
            changed = dict(snapshot)
        else:
            changed = {k: v for k, v in snapshot.items() if self._last_emitted_snapshot.get(k) != v}
        self._last_emitted_snapshot = dict(snapshot)

        if self._session is not None:
            self._session._playback_status = playback_status
            self._session._loop_status = loop_status
            self._session._shuffle = shuffle
            self._session._volume = volume
            self._session._metadata = metadata
            self._session.update_position_anchor(self._pos_ms * 1000)
            if changed:
                await self._session.emit_properties_changed(changed)
        elif self._worker_proc is not None and self._worker_proc.stdin is not None and changed:
            try:
                payload = (
                    json.dumps(
                        {
                            "type": "state",
                            "snapshot": snapshot,
                            "changed": changed,
                            "position_us": self._pos_ms * 1000,
                        }
                    )
                    + "\n"
                )
                async with self._worker_stdin_lock:
                    proc = self._worker_proc
                    if proc is not None and proc.stdin is not None:
                        proc.stdin.write(payload.encode("utf-8"))
                        await proc.stdin.drain()
            except Exception as _exc:
                decky.logger.debug(f'[service:1000] suppressed error: {_exc}')
