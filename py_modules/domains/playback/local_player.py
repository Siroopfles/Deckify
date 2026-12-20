"""Local MP3/FLAC subprocess audio player with PipeWire isolation and FSM integration (LOCAL-01)."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import random
import re
import signal
import socket
import subprocess
import tempfile
import time
from collections import OrderedDict
from collections.abc import Callable
from pathlib import Path
from typing import Any

from py_modules.core.config import _build_deck_command
from py_modules.core.decky_shim import DECK_HOME, decky
from py_modules.core.paths import resolve_allowed_user_dir
from py_modules.core.storage import get_active_storage
from py_modules.domains.playback.fsm import get_playback_fsm
from py_modules.features.sleep_timer import monotonic_now

DECODER_PRIORITY: tuple[str, ...] = ("mpv", "ffplay", "gst-launch-1.0", "pw-play", "paplay")
# Absolute decoder paths only (D-02/D-03): never resolved through PATH.
_DECODER_BIN_DIRS: tuple[str, ...] = ("/usr/bin", "/usr/local/bin")
AUDIO_EXTENSIONS: frozenset[str] = frozenset(
    {".mp3", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".wav", ".wma", ".aiff", ".aif"}
)
_SCHEME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*:")
_DECK_UID = 1000
LOCAL_APP_NAME = "deckify_local_player"
LOCAL_PULSE_PROP = f"media.role=music application.name={LOCAL_APP_NAME}"
_IPC_READ_LIMIT = 65536


def _decoder_binary(decoder: str, which_fn: Callable[[str], str | None] | None = None) -> str | None:
    """Return the absolute binary path for ``decoder`` or None (no PATH lookup)."""
    if decoder not in DECODER_PRIORITY:
        return None
    if which_fn is not None:
        resolved = which_fn(decoder)
        if resolved in tuple(os.path.join(d, decoder) for d in _DECODER_BIN_DIRS):
            return resolved
        return None
    for bin_dir in _DECODER_BIN_DIRS:
        candidate = os.path.join(bin_dir, decoder)
        if os.path.isfile(candidate) and not os.path.islink(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def detect_decoder(which_fn: Callable[[str], str | None] | None = None) -> str | None:
    """Detect the first available local audio decoder in priority order."""
    for candidate in DECODER_PRIORITY:
        if _decoder_binary(candidate, which_fn):
            return candidate
    return None


def default_music_roots() -> list[str]:
    """Default allowed music folders under the deck home (never /root)."""
    return [
        os.path.join(DECK_HOME, "Music"),
        os.path.join(DECK_HOME, ".local", "share", "Steam", "steamapps", "music"),
    ]


def validate_local_audio_path(file_path: object, allowed_roots: list[str]) -> str | None:
    """Return the canonical path iff it is a real audio file in an allowed folder.

    Rejects any URI scheme (``ytdl://``, ``https://``, ``file://``, ...),
    non-audio extensions, missing/non-regular files, and symlink escapes
    outside ``allowed_roots`` (D-02).
    """
    if not isinstance(file_path, str) or not file_path.strip():
        return None
    cleaned = file_path.strip()
    if "\x00" in cleaned or any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        return None
    if _SCHEME_RE.match(cleaned):
        return None
    if not os.path.isabs(cleaned):
        return None
    if Path(cleaned).suffix.lower() not in AUDIO_EXTENSIONS:
        return None
    canonical = os.path.realpath(cleaned)
    if Path(canonical).suffix.lower() not in AUDIO_EXTENSIONS:
        return None
    roots = [os.path.realpath(r) for r in allowed_roots if isinstance(r, str) and r]
    if not any(
        canonical == root or canonical.startswith(root.rstrip(os.sep) + os.sep) for root in roots
    ):
        return None
    try:
        st = os.stat(canonical)
    except OSError:
        return None
    import stat as _stat

    if not _stat.S_ISREG(st.st_mode):
        return None
    return canonical


def _file_format_label(file_path: str) -> str:
    suffix = Path(file_path).suffix.lstrip(".").upper()
    return suffix or "audio"


def _missing_decoder_error(file_path: str) -> str:
    fmt = _file_format_label(file_path)
    return f"No audio decoder available for {fmt} files. Install mpv, ffplay, or gstreamer."


def get_local_player(plugin: Any) -> LocalPlayerManager | None:
    """Resolve the LocalPlayerManager from a Plugin or AppContext instance."""
    if plugin is None:
        return None
    if hasattr(plugin, "get_service") and callable(plugin.get_service):
        svc = plugin.get_service("local_player")
        if isinstance(svc, LocalPlayerManager):
            return svc
    ctx = getattr(plugin, "_ctx", None)
    if ctx is not None and hasattr(ctx, "get_service"):
        svc = ctx.get_service("local_player")
        if isinstance(svc, LocalPlayerManager):
            return svc
    attr = getattr(plugin, "_local_player", None)
    if isinstance(attr, LocalPlayerManager):
        return attr
    return None


class LocalPlayerManager:
    """Manages local MP3/FLAC playback via an isolated host audio subprocess."""

    def __init__(
        self,
        plugin: Any = None,
        *,
        runtime_dir: str | None = None,
        which_fn: Callable[[str], str | None] | None = None,
        popen_fn: Callable[..., Any] | None = None,
        clock_fn: Callable[[], float] | None = None,
        allowed_roots: list[str] | None = None,
    ) -> None:
        self._plugin = plugin
        self._runtime_dir = runtime_dir or os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir()
        self._which = which_fn
        # Test seam only; production roots come from defaults + settings.
        self._allowed_roots_override = list(allowed_roots) if allowed_roots is not None else None
        self._play_lock = asyncio.Lock()
        self._ipc_dir: str | None = None
        self._popen = popen_fn or subprocess.Popen
        self._clock = clock_fn or time.monotonic

        self.decoder: str | None = None
        self.queue_paths: list[str] = []
        self.queue_index: int = 0
        self.active_source: str = "spotify"
        self.is_active: bool = False
        self.is_playing: bool = False
        self.can_seek: bool = False
        self.current_track: dict[str, Any] | None = None
        self.position_ms: int = 0
        self.duration_ms: int = 0

        self._proc: Any = None
        self._ipc_socket_path: str | None = None
        self._started_mono: float | None = None
        self._accumulated_ms: int = 0
        self._last_error: str | None = None
        self._metadata_lookup: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._max_metadata_lookup: int = 512

    def _allowed_roots(self) -> list[str]:
        if self._allowed_roots_override is not None:
            return list(self._allowed_roots_override)
        roots = default_music_roots()
        settings = getattr(self._plugin, "_settings", None)
        extra = settings.get("local_music_dirs") if isinstance(settings, dict) else None
        if isinstance(extra, list):
            for raw in extra:
                if not isinstance(raw, str):
                    continue
                try:
                    # D-07: configured folders only inside /home/deck or SD.
                    roots.append(str(resolve_allowed_user_dir(raw, must_exist=False)))
                except ValueError:
                    continue
        return roots

    def _build_env(self, base_env: dict[str, str] | None = None) -> dict[str, str]:
        env = dict(base_env if base_env is not None else os.environ)
        for var in ("LD_LIBRARY_PATH", "LD_PRELOAD", "LD_AUDIT", "GCONV_PATH", "LOCPATH"):
            env.pop(var, None)
        env["PATH"] = "/usr/bin:/bin:/usr/local/bin"
        env["PULSE_PROP"] = LOCAL_PULSE_PROP
        return env

    def _make_ipc_dir(self) -> str:
        """Create the private 0o700 mpv IPC dir (deck-owned when root)."""
        base = os.path.realpath(self._runtime_dir)
        os.makedirs(base, mode=0o700, exist_ok=True)
        ipc_dir = os.path.realpath(tempfile.mkdtemp(prefix="deckify-mpv-", dir=base))
        if not ipc_dir.startswith(base.rstrip(os.sep) + os.sep):
            raise ValueError("Refusing mpv IPC dir outside runtime_dir")
        os.chmod(ipc_dir, 0o700)
        if hasattr(os, "geteuid") and os.geteuid() == 0 and hasattr(os, "chown"):
            with contextlib.suppress(OSError):
                os.chown(ipc_dir, _DECK_UID, _DECK_UID)
        self._ipc_dir = ipc_dir
        return ipc_dir

    def _build_argv(self, decoder: str, file_path: str, start_s: float = 0.0) -> list[str]:
        safe_start = f"{max(0.0, float(start_s)):.3f}"
        binary = _decoder_binary(decoder, self._which) or os.path.join("/usr/bin", decoder)
        if decoder == "mpv":
            sock_path = os.path.join(self._make_ipc_dir(), "mpv.sock")
            self._ipc_socket_path = sock_path
            return [
                binary,
                "--no-config",
                "--no-ytdl",
                "--no-video",
                "--no-terminal",
                "--audio-display=no",
                f"--input-ipc-server={sock_path}",
                f"--audio-client-name={LOCAL_APP_NAME}",
                "--volume=100",
                f"--start={safe_start}",
                "--",
                file_path,
            ]
        if decoder == "ffplay":
            return [
                binary,
                "-nodisp",
                "-autoexit",
                "-loglevel",
                "quiet",
                "-ss",
                safe_start,
                "--",
                file_path,
            ]
        if decoder == "gst-launch-1.0":
            file_uri = Path(file_path).resolve().as_uri()
            return [binary, "-q", "playbin", f"uri={file_uri}"]
        return [binary, "--", file_path]

    def _build_track_meta(self, file_path: str, raw_meta: dict[str, Any] | None = None) -> dict[str, Any]:
        meta = dict(raw_meta) if isinstance(raw_meta, dict) else dict(self._metadata_lookup.get(file_path) or {})
        p = Path(file_path)
        title = str(meta.get("title") or meta.get("name") or p.stem or "Local Track").strip()
        artist = str(meta.get("artist") or "Local Artist").strip()
        album = str(meta.get("album") or p.parent.name or "Local Music").strip()
        duration_ms = max(0, int(meta.get("duration_ms") or 0))
        track_id = str(meta.get("track_id") or meta.get("id") or f"local:{file_path}")
        if not track_id.startswith("local:"):
            track_id = f"local:{track_id}"
        cover_key = str(meta.get("cover_key") or "").strip()
        artwork_url = str(meta.get("artwork_url") or meta.get("image_url") or "").strip()
        if cover_key and not artwork_url:
            artwork_url = f"local-cover://{cover_key}"
        return {
            "track_id": track_id,
            "id": track_id,
            "name": title,
            "title": title,
            "artist": artist,
            "album": album,
            "artwork_url": artwork_url,
            "image_url": artwork_url,
            "cover_key": cover_key,
            "duration_ms": duration_ms,
            "uri": f"local:track:{file_path}",
            "path": file_path,
            "file_path": file_path,
            "is_liked": False,
            "is_local": True,
            "media_type": "local",
            "can_seek": self.can_seek,
        }

    def _remove_ipc_socket(self) -> None:
        base = os.path.realpath(self._runtime_dir).rstrip(os.sep) + os.sep
        if self._ipc_socket_path:
            sock_real = os.path.realpath(self._ipc_socket_path)
            if sock_real.startswith(base):
                with contextlib.suppress(OSError):
                    if os.path.lexists(sock_real):
                        os.unlink(sock_real)
            self._ipc_socket_path = None
        if self._ipc_dir:
            dir_real = os.path.realpath(self._ipc_dir)
            if dir_real.startswith(base):
                with contextlib.suppress(OSError):
                    os.rmdir(dir_real)
            self._ipc_dir = None

    def _terminate_proc(self) -> None:
        proc = self._proc
        self._proc = None
        if proc is not None:
            try:
                if proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=1.5)
                    except Exception:
                        with contextlib.suppress(Exception):
                            proc.kill()
                        with contextlib.suppress(Exception):
                            proc.wait(timeout=1.0)
            except Exception as exc:
                decky.logger.debug("LocalPlayerManager terminate error: %s", exc)
        self._remove_ipc_socket()
        self._started_mono = None

    def _send_mpv_ipc(self, command: list[Any], timeout: float = 0.5) -> dict[str, Any] | None:
        """Send a single JSON IPC command to mpv and match the reply by request_id (DOM-28)."""
        sock_path = self._ipc_socket_path
        if not sock_path or not hasattr(socket, "AF_UNIX") or not os.path.exists(sock_path):
            return None
        sock: socket.socket | None = None
        req_id = getattr(self, "_mpv_req_seq", 0) + 1
        self._mpv_req_seq = req_id
        try:
            sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            sock.settimeout(timeout)
            sock.connect(sock_path)
            payload = (json.dumps({"command": command, "request_id": req_id}) + "\n").encode("utf-8")
            sock.sendall(payload)
            buf = b""
            deadline = time.monotonic() + max(0.05, float(timeout))
            while len(buf) < _IPC_READ_LIMIT:
                while b"\n" in buf:
                    raw_line, buf = buf.split(b"\n", 1)
                    line = raw_line.decode("utf-8", errors="replace").strip()
                    if not line:
                        continue
                    try:
                        data = json.loads(line)
                    except ValueError:
                        continue
                    if not isinstance(data, dict):
                        continue
                    # Ignore interleaved asynchronous mpv events until our matching reply arrives.
                    if "event" in data and data.get("request_id") != req_id:
                        continue
                    if data.get("request_id") == req_id or (
                        "request_id" not in data and ("error" in data or "data" in data)
                    ):
                        return data
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                sock.settimeout(remaining)
                chunk = sock.recv(4096)
                if not chunk:
                    break
                buf += chunk
            return None
        except OSError as exc:
            decky.logger.debug("mpv IPC failed for %s: %s", command[0] if command else "?", exc)
            return None
        finally:
            if sock is not None:
                with contextlib.suppress(OSError):
                    sock.close()

    def _parse_mpv_eof_line(self, line: str) -> bool:
        """Return True if an mpv JSON IPC line indicates EOF end-file."""
        try:
            data = json.loads(line)
        except ValueError:
            return False
        return isinstance(data, dict) and data.get("event") == "end-file" and data.get("reason") == "eof"

    def _update_elapsed_snapshot(self) -> int:
        if self.is_playing and self._started_mono is not None:
            delta_ms = max(0, int((self._clock() - self._started_mono) * 1000))
            self.position_ms = self._accumulated_ms + delta_ms
        if self.duration_ms > 0:
            self.position_ms = min(self.position_ms, self.duration_ms)
        return self.position_ms

    def get_position_ms(self) -> int:
        """Return current playback position in ms, querying mpv IPC when available."""
        if self.decoder == "mpv" and self._ipc_socket_path and self.is_active:
            resp = self._send_mpv_ipc(["get_property", "time-pos"])
            if isinstance(resp, dict) and isinstance(resp.get("data"), (int, float)):
                self.position_ms = max(0, int(resp["data"] * 1000))
            dur_resp = self._send_mpv_ipc(["get_property", "duration"])
            if isinstance(dur_resp, dict) and isinstance(dur_resp.get("data"), (int, float)):
                self.duration_ms = max(0, int(dur_resp["data"] * 1000))
                if self.current_track is not None:
                    self.current_track["duration_ms"] = self.duration_ms
            return self.position_ms
        return self._update_elapsed_snapshot()

    def get_active_pid(self) -> int | None:
        """Return the active decoder subprocess PID if running, else None (D-06)."""
        proc = self._proc
        if proc is None:
            return None
        try:
            if proc.poll() is None:
                return int(proc.pid)
        except Exception:
            return None
        return None

    async def _pause_spotify_if_playing(self) -> None:
        """Best-effort mutual auto-pause of Spotify before starting local audio (D-01)."""
        plugin = self._plugin
        if plugin is None:
            return
        if getattr(plugin, "_poll_play_state", None) == "playing":
            try:
                from py_modules.domains.playback import controls as playback_controls

                await playback_controls.control_playback(plugin, "pause")
            except Exception as exc:
                decky.logger.debug("Mutual auto-pause of Spotify failed: %s", exc)

    async def _sync_plugin_and_fsm(self, state: str, *, emit_track: bool = False) -> None:
        plugin = self._plugin
        if plugin is None:
            return
        meta = self.current_track
        plugin._poll_play_state = state if state in ("playing", "paused") else None
        plugin._poll_progress_ms = self.position_ms
        plugin._poll_duration_ms = self.duration_ms
        plugin._poll_updated_at = monotonic_now()
        if meta is not None:
            plugin._poll_track_id = meta.get("track_id")
            plugin._track_meta = dict(meta)
            plugin._is_liked = False
            if emit_track:
                with contextlib.suppress(Exception):
                    await decky.emit("track_metadata", dict(meta))

        fsm = get_playback_fsm(plugin)
        if fsm is not None:
            audio_backend = (getattr(plugin, "_settings", None) or {}).get("audio_backend", "librespot")
            fsm.apply_event(
                source="local_player",
                state=state,
                track=meta,
                position_ms=self.position_ms,
                duration_ms=self.duration_ms,
                device_name=LOCAL_APP_NAME,
                is_local_device=True,
                audio_backend=audio_backend,
            )

        event_name = "playing" if state == "playing" else ("paused" if state == "paused" else "stopped")
        event = {
            "event": event_name,
            "track_id": meta.get("track_id") if meta else "",
            "position_ms": self.position_ms,
            "duration_ms": self.duration_ms,
            "source": "local",
        }
        plugin._last_event = event
        with contextlib.suppress(Exception):
            await decky.emit("librespot_event", event)

        mpris = getattr(plugin, "_mpris_bridge", None)
        if mpris is not None and hasattr(mpris, "sync_from_plugin"):
            with contextlib.suppress(Exception):
                await mpris.sync_from_plugin()

    async def play_file(
        self,
        file_path: str,
        *,
        track_meta: dict[str, Any] | None = None,
        queue_paths: list[str] | None = None,
        start_ms: int = 0,
    ) -> dict[str, Any]:
        """Start local playback, serialized so concurrent plays cannot race."""
        async with self._play_lock:
            return await self._play_file_locked(
                file_path, track_meta=track_meta, queue_paths=queue_paths, start_ms=start_ms
            )

    async def _play_file_locked(
        self,
        file_path: str,
        *,
        track_meta: dict[str, Any] | None = None,
        queue_paths: list[str] | None = None,
        start_ms: int = 0,
    ) -> dict[str, Any]:
        roots = self._allowed_roots()
        validated = validate_local_audio_path(file_path, roots)
        if validated is None:
            return {"ok": False, "error": "Invalid local file path"}
        file_path = validated
        if queue_paths is not None:
            queue_paths = [
                v for v in (validate_local_audio_path(p, roots) for p in queue_paths) if v
            ]

        decoder = detect_decoder(self._which)
        if not decoder:
            err = _missing_decoder_error(file_path)
            self._last_error = err
            return {"ok": False, "error": err}

        await self._pause_spotify_if_playing()
        self._terminate_proc()

        self.decoder = decoder
        self.can_seek = decoder == "mpv"
        if isinstance(track_meta, dict):
            self._metadata_lookup[file_path] = dict(track_meta)
            self._metadata_lookup.move_to_end(file_path)
            while len(self._metadata_lookup) > self._max_metadata_lookup:
                self._metadata_lookup.popitem(last=False)

        if queue_paths is not None:
            self.queue_paths = [str(p) for p in queue_paths if p]
            if 0 <= self.queue_index < len(self.queue_paths) and self.queue_paths[self.queue_index] == file_path:
                pass
            elif file_path in self.queue_paths:
                self.queue_index = self.queue_paths.index(file_path)
            else:
                self.queue_paths.insert(0, file_path)
                self.queue_index = 0
        elif 0 <= self.queue_index < len(self.queue_paths) and self.queue_paths[self.queue_index] == file_path:
            pass
        elif file_path in self.queue_paths:
            self.queue_index = self.queue_paths.index(file_path)
        else:
            self.queue_paths = [file_path]
            self.queue_index = 0

        start_ms_clamped = max(0, int(start_ms))
        argv = self._build_argv(decoder, file_path, start_s=start_ms_clamped / 1000.0)
        try:
            cmd, deck_env = _build_deck_command(argv)
        except (RuntimeError, ValueError):
            self._remove_ipc_socket()
            return {"ok": False, "error": "Privilege drop unavailable"}
        env = self._build_env(deck_env)

        try:
            proc = self._popen(
                cmd,
                env=env,
                shell=False,
                start_new_session=True,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except Exception as exc:
            self._remove_ipc_socket()
            err = f"Failed to start {decoder} for {_file_format_label(file_path)}: {exc}"
            self._last_error = err
            decky.logger.error("LocalPlayerManager spawn failed: %s", exc)
            return {"ok": False, "error": err}

        self._proc = proc
        rc = proc.poll() if hasattr(proc, "poll") else None
        if rc is not None and rc != 0:
            self._terminate_proc()
            err = _missing_decoder_error(file_path)
            self._last_error = err
            return {"ok": False, "error": err}

        self.active_source = "local"
        self.is_active = True
        self.is_playing = True
        self._accumulated_ms = start_ms_clamped
        self.position_ms = start_ms_clamped
        self._started_mono = self._clock()
        meta = self._build_track_meta(file_path, track_meta)
        self.duration_ms = int(meta.get("duration_ms") or 0)
        self.current_track = meta
        self._last_error = None

        await self._sync_plugin_and_fsm("playing", emit_track=True)
        return {
            "ok": True,
            "decoder": self.decoder,
            "can_seek": self.can_seek,
            "track": dict(meta),
            "position_ms": self.position_ms,
        }

    async def pause(self) -> dict[str, Any]:
        """Pause active local playback."""
        if not self.is_active:
            return {"ok": True, "is_playing": False}

        self._update_elapsed_snapshot()
        self._accumulated_ms = self.position_ms
        self._started_mono = None

        if self.decoder == "mpv":
            self._send_mpv_ipc(["set_property", "pause", True])
        elif self.decoder == "ffplay" and self._proc is not None and hasattr(signal, "SIGSTOP"):
            with contextlib.suppress(OSError, ProcessLookupError):
                os.kill(self._proc.pid, signal.SIGSTOP)
        else:
            self._terminate_proc()

        self.is_playing = False
        await self._sync_plugin_and_fsm("paused")
        return {"ok": True, "is_playing": False, "position_ms": self.position_ms}

    async def resume(self) -> dict[str, Any]:
        """Resume paused local playback."""
        if not self.current_track:
            return {"ok": False, "error": "No local track loaded"}

        if self.active_source != "local":
            await self._pause_spotify_if_playing()

        proc_alive = self._proc is not None and self._proc.poll() is None
        if not proc_alive:
            return await self.play_file(
                self.current_track["path"],
                track_meta=self.current_track,
                queue_paths=self.queue_paths,
                start_ms=self.position_ms,
            )

        if self.decoder == "mpv":
            self._send_mpv_ipc(["set_property", "pause", False])
        elif self.decoder == "ffplay" and hasattr(signal, "SIGCONT"):
            with contextlib.suppress(OSError, ProcessLookupError):
                os.kill(self._proc.pid, signal.SIGCONT)

        self.active_source = "local"
        self.is_active = True
        self.is_playing = True
        self._started_mono = self._clock()
        await self._sync_plugin_and_fsm("playing")
        return {"ok": True, "is_playing": True, "position_ms": self.position_ms}

    async def pause_if_active(self) -> bool:
        """Pause local player if currently active and playing (mutual auto-pause from Spotify, D-01)."""
        if self.is_active and self.is_playing:
            await self.pause()
            self.active_source = "spotify"
            return True
        if self.is_active:
            self.active_source = "spotify"
        return False

    async def stop(self, *, clear_active: bool = True) -> dict[str, Any]:
        """Terminate local decoder subprocess cleanly."""
        self._terminate_proc()
        self.is_playing = False
        if clear_active:
            self.is_active = False
            self.active_source = "spotify"
        await self._sync_plugin_and_fsm("idle")
        return {"ok": True}

    async def seek(self, position_ms: int) -> dict[str, Any]:
        """Seek to an absolute position in ms when supported by the active decoder."""
        if not self.is_active or not self.current_track:
            return {"ok": False, "error": "No active local track"}
        if not self.can_seek:
            return {
                "ok": False,
                "error": "Seeking is not supported by the current audio decoder",
                "can_seek": False,
            }
        target_ms = max(0, int(position_ms))
        if self.duration_ms > 0:
            target_ms = min(target_ms, self.duration_ms)
        self._send_mpv_ipc(["seek", target_ms / 1000.0, "absolute"])
        self.position_ms = target_ms
        self._accumulated_ms = target_ms
        if self.is_playing:
            self._started_mono = self._clock()
        await self._sync_plugin_and_fsm("playing" if self.is_playing else "paused")
        mpris = getattr(self._plugin, "_mpris_bridge", None)
        if mpris is not None and hasattr(mpris, "notify_seeked"):
            with contextlib.suppress(Exception):
                await mpris.notify_seeked(target_ms)
        return {"ok": True, "position_ms": target_ms, "can_seek": True}

    def play_next(self, file_path: str) -> dict[str, Any]:
        """Insert file_path immediately after the currently playing queue index (D-14)."""
        validated = validate_local_audio_path(file_path, self._allowed_roots())
        if validated is None:
            return {"ok": False, "error": "Invalid local file path"}
        file_path = validated
        if not self.queue_paths:
            self.queue_paths = [file_path]
            self.queue_index = 0
            return {"ok": True, "queue_paths": list(self.queue_paths), "inserted_index": 0}
        insert_idx = min(len(self.queue_paths), self.queue_index + 1)
        self.queue_paths.insert(insert_idx, file_path)
        return {"ok": True, "queue_paths": list(self.queue_paths), "inserted_index": insert_idx}

    def _pick_shuffle_index(self) -> int:
        candidates = [i for i in range(len(self.queue_paths)) if i != self.queue_index]
        return random.choice(candidates) if candidates else self.queue_index  # nosec B311 - non-crypto shuffle

    async def handle_eof(self) -> dict[str, Any]:
        """Handle end-of-track respecting shuffle and repeat (off/context/track) without resuming Spotify (D-05)."""
        self._terminate_proc()
        if not self.queue_paths:
            self.is_playing = False
            self.is_active = False
            await self._sync_plugin_and_fsm("paused")
            return {"ok": True, "action": "stopped"}

        shuffle = bool(getattr(self._plugin, "_shuffle_state", False)) if self._plugin is not None else False
        repeat = str(getattr(self._plugin, "_repeat_state", "off") or "off") if self._plugin is not None else "off"

        if repeat == "track":
            next_path = self.queue_paths[self.queue_index]
            return await self.play_file(next_path, queue_paths=self.queue_paths, start_ms=0)

        if shuffle and len(self.queue_paths) > 1:
            self.queue_index = self._pick_shuffle_index()
            return await self.play_file(self.queue_paths[self.queue_index], queue_paths=self.queue_paths, start_ms=0)

        if self.queue_index + 1 < len(self.queue_paths):
            self.queue_index += 1
            return await self.play_file(self.queue_paths[self.queue_index], queue_paths=self.queue_paths, start_ms=0)

        if repeat == "context":
            self.queue_index = 0
            return await self.play_file(self.queue_paths[0], queue_paths=self.queue_paths, start_ms=0)

        # repeat == "off" at end of queue: stay paused/idle without resuming Spotify
        self.is_playing = False
        self.is_active = False
        self.position_ms = 0
        self._accumulated_ms = 0
        await self._sync_plugin_and_fsm("paused")
        return {"ok": True, "action": "ended"}

    async def next_track(self) -> dict[str, Any]:
        """Advance to the next track in the local queue."""
        if not self.queue_paths:
            return {"ok": False, "error": "Local queue is empty"}
        shuffle = bool(getattr(self._plugin, "_shuffle_state", False)) if self._plugin is not None else False
        if shuffle and len(self.queue_paths) > 1:
            self.queue_index = self._pick_shuffle_index()
        elif self.queue_index + 1 < len(self.queue_paths):
            self.queue_index += 1
        else:
            repeat = str(getattr(self._plugin, "_repeat_state", "off") or "off") if self._plugin is not None else "off"
            if repeat == "context":
                self.queue_index = 0
            else:
                return {"ok": False, "error": "End of local queue"}
        return await self.play_file(self.queue_paths[self.queue_index], queue_paths=self.queue_paths, start_ms=0)

    async def previous_track(self) -> dict[str, Any]:
        """Restart current track if >3s in, else go to the previous track in the local queue."""
        if not self.queue_paths:
            return {"ok": False, "error": "Local queue is empty"}
        if self.get_position_ms() > 3000:
            if self.can_seek:
                return await self.seek(0)
            return await self.play_file(self.queue_paths[self.queue_index], queue_paths=self.queue_paths, start_ms=0)
        if self.queue_index > 0:
            self.queue_index -= 1
        else:
            repeat = str(getattr(self._plugin, "_repeat_state", "off") or "off") if self._plugin is not None else "off"
            if repeat == "context":
                self.queue_index = len(self.queue_paths) - 1
        return await self.play_file(self.queue_paths[self.queue_index], queue_paths=self.queue_paths, start_ms=0)

    async def save_suspend_bookmark(self) -> dict[str, Any]:
        """Save local playback position to suspend-bookmark and pause cleanly without auto-resume (D-07)."""
        if not self.is_active or not self.current_track:
            return {"ok": True, "saved": False}

        pos_ms = self.get_position_ms()
        was_playing = bool(self.is_playing)
        bookmark = {
            "source": "local",
            "path": self.current_track["path"],
            "position_ms": pos_ms,
            "was_playing": was_playing,
            "timestamp": time.time(),
            "title": self.current_track.get("title") or self.current_track.get("name") or "",
            "artist": self.current_track.get("artist") or "",
        }
        storage = getattr(self._plugin, "_storage", None) if self._plugin is not None else None
        if storage is None:
            storage = get_active_storage()
        if storage is not None and hasattr(storage, "save_session_bookmark"):
            try:
                storage.save_session_bookmark(bookmark)
            except Exception as exc:
                decky.logger.warning("Failed to save local suspend bookmark: %s", exc)

        self._terminate_proc()
        self._accumulated_ms = pos_ms
        self.position_ms = pos_ms
        self.is_playing = False
        await self._sync_plugin_and_fsm("paused")
        return {"ok": True, "saved": True, "bookmark": bookmark}

    def get_state(self) -> dict[str, Any]:
        """Return a serializable snapshot of the local player state."""
        return {
            "is_active": self.is_active,
            "is_playing": self.is_playing,
            "active_source": self.active_source,
            "decoder": self.decoder,
            "can_seek": self.can_seek,
            "position_ms": self.position_ms,
            "duration_ms": self.duration_ms,
            "current_track": dict(self.current_track) if isinstance(self.current_track, dict) else None,
            "queue_paths": list(self.queue_paths),
            "queue_index": self.queue_index,
            "pid": self.get_active_pid(),
            "last_error": self._last_error,
        }
