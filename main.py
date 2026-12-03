import asyncio
import base64
import errno
import glob
import hashlib
import inspect
import json
import math
import os
import re
import secrets
import socket
import ssl
import struct
import subprocess
import time
import urllib.parse
import urllib.request
from html import escape

try:
    import decky
except ImportError:
    from py_modules.common import decky

# Decky Loader (PyInstaller) injects LD_LIBRARY_PATH pointing to its bundled
# libs which are older than the system's.  Subprocesses like openssl and
# librespot then load the wrong libssl/libcrypto and crash.  Strip it early.
os.environ.pop("LD_LIBRARY_PATH", None)

import sys
for _dir in [
    os.path.dirname(__file__),
    os.path.join(os.path.dirname(__file__), "bin"),
]:
    if _dir and os.path.isdir(_dir) and _dir not in sys.path:
        sys.path.insert(0, _dir)  # pragma: no cover

from py_modules import *
from py_modules import common
from py_modules.common import (
    ALLOWED_PLAYBACK_SPEEDS,
    CHORD_ACTION_IDS,
    DEFAULT_CHORD_BINDINGS,
    MAX_PINNED_PLAYLISTS,
    _sanitize_chord_bindings,
    _sanitize_pinned_playlists,
    _validate_chord_bindings,
)
from py_modules.cdp_bridge import cdp_get_player_state as _cdp_get_player_state
from py_modules.spotify import SpotifyRateLimitError, is_rate_limit_breaker_open
from py_modules.engine import _cdp_set_playback_speed
from py_modules import volume
from py_modules import system
from py_modules import equalizer
from py_modules import rpc_playback
from py_modules import rpc_library
from py_modules import soundtrack
from py_modules import dock
from py_modules import resilience
from py_modules import mpris
from py_modules import eco
from py_modules import lyrics_offsets
from py_modules import vdf_parser
from py_modules import input_watch
from py_modules import cdp_bridge
from py_modules import engine
from py_modules import spectrum
from py_modules import stats
from py_modules import backup
from py_modules.core.app_context import AppContext
from py_modules.core.feature_registry import FeatureRegistry
from py_modules.features.sleep_timer import SleepTimerManager

_PLUGIN_MODULE_REF = sys.modules.get(__name__)


def _load_settings(settings_file: str | None = None) -> dict:
    return common._load_settings(settings_file or SETTINGS_FILE)


def _save_settings(settings: dict, settings_file: str | None = None) -> None:
    return common._save_settings(settings, settings_file or SETTINGS_FILE)


_default_save_settings = _save_settings
_default_exec = _exec

_INTERNAL_SETTING_KEYS = frozenset({
    "access_token",
    "refresh_token",
    "token_expires_at",
    "active_game_override_snapshot",
})


def _validate_eq_bands(bands: list[float]) -> tuple[list[float] | None, str | None]:
    """Validate and clamp a 10-band equalizer gain list."""
    if not isinstance(bands, list) or len(bands) != 10:
        return None, "bands must be a list of 10 numbers"
    validated: list[float] = []
    for item in bands:
        if isinstance(item, bool) or not isinstance(item, (int, float)):
            return None, "All band gains must be numeric"
        val = float(item)
        if not math.isfinite(val):
            return None, "Band gain must be finite"
        validated.append(round(max(-12.0, min(12.0, val)), 2))
    return validated, None


class Plugin:
    _process: subprocess.Popen | None = None
    _kwin_process: subprocess.Popen | None = None
    _spotify_client_process: subprocess.Popen | None = None
    _virtual_display: str | None = None
    _monitor_task: asyncio.Task | None = None
    _api_poll_task: asyncio.Task | None = None
    _settings: dict = {}
    _last_event: dict | None = None
    _track_meta: dict | None = None
    # OAuth / Spotify API state
    _oauth_server = None
    _pkce_verifier: str | None = None
    _oauth_state: str | None = None
    _oauth_redirect_uri: str | None = None
    _access_token: str | None = None
    _refresh_token: str | None = None
    _token_expires_at: float = 0
    _token_retry_at: float = 0
    # Playback poll state
    _poll_play_state: str | None = None   # "playing" | "paused" | None
    _poll_track_id: str | None = None
    _crossfade_out_track_id: str | None = None
    _poll_progress_ms: int = 0
    _poll_duration_ms: int = 0
    _poll_updated_at: float = 0.0
    _poll_volume: int | None = None
    _active_device: dict | None = None  # {id, name, type}
    _shuffle_state: bool = False
    _repeat_state: str = "off"
    _is_liked: bool = False
    _context_uri: str = ""
    _audio_stream_info: dict | None = None
    _playback_speed: float = 1.0
    _last_media_is_spoken: bool = False
    _ai_dj_active: bool = False
    _ai_dj_speaking: bool = False
    # Token refresh lock (initialized in _main)
    _token_refresh_lock: asyncio.Lock | None = None
    # Crash auto-restart state
    _crash_timestamps: list = []
    _pa_volume_boosted: bool = False
    _stable_start: float = 0
    # Sleep Timer State
    _sleep_timer_task: asyncio.Task | None = None
    _sleep_timer_end: float = 0
    _sleep_timer_shutdown: bool = False
    _sleep_timer_end_of_track: bool = False
    _sleep_timer_initial_track_id: str | None = None
    _sleep_timer_fading: bool = False
    _liked_cache: dict[str, tuple[float, bool]] = {}
    _volume_fader: volume.VolumeFader | None = None
    _voice_detector: volume.VoiceActivityDetector | None = None
    _soundtrack_manager: soundtrack.SoundtrackManager | None = None
    _event_server: resilience.LibrespotEventServer | None = None
    _bookmark_manager: resilience.SessionBookmarkManager | None = None
    _mpris_bridge: mpris.MprisBridge | None = None
    _poll_wake_event: asyncio.Event | None = None
    _ctx: AppContext | None = None
    _feature_registry: FeatureRegistry | None = None
    _sleep_timer_manager: SleepTimerManager | None = None

    @property
    def _is_playing(self) -> bool:
        return self._poll_play_state == "playing"

    def _create_bookmark_manager(self) -> resilience.SessionBookmarkManager:
        settings = getattr(self, "_settings", {}) or {}
        return resilience.SessionBookmarkManager(
            self,
            travel_mode_enabled=bool(settings.get("travel_mode_enabled", False)),
            travel_mode_manual=bool(settings.get("travel_mode_manual", False)),
            travel_mode_auto_enabled=bool(settings.get("travel_mode_auto_enabled", True)),
            on_travel_mode_changed=self._on_travel_mode_changed,
        )

    async def _on_travel_mode_changed(self, state: dict) -> None:
        if not isinstance(state, dict):
            return
        if not isinstance(getattr(self, "_settings", None), dict):
            self._settings = {}
        self._settings["travel_mode_enabled"] = bool(state.get("travel_mode_enabled", False))
        self._settings["travel_mode_manual"] = bool(state.get("travel_mode_manual", False))
        self._settings["travel_mode_auto_enabled"] = bool(state.get("travel_mode_auto_enabled", True))
        _save_settings(self._settings)
        await decky.emit("travel_mode_changed", state)

    def __init__(self):
        self._crash_timestamps = []
        self._liked_cache = {}
        self._volume_fader = volume.VolumeFader(self)
        self._voice_detector = volume.VoiceActivityDetector(self, self._volume_fader)
        self._soundtrack_manager = soundtrack.SoundtrackManager(self)
        self._event_server = resilience.LibrespotEventServer(self)
        self._bookmark_manager = self._create_bookmark_manager()
        self._mpris_bridge = mpris.MprisBridge(self)
        self._poll_wake_event = None
        self._crossfade_out_track_id = None
        self._playback_speed = 1.0
        self._last_media_is_spoken = False
        self._ai_dj_active = False
        self._ai_dj_speaking = False
        self._jam_session = {"active": False}
        self._init_app_context()

    def _init_app_context(self) -> AppContext:
        if self._ctx is None:
            settings_ref = self._settings if isinstance(getattr(self, "_settings", None), dict) else {}
            self._ctx = AppContext(
                settings=settings_ref,
                save_settings=_save_settings,
                exec_fn=_exec,
                logger=decky.logger,
                emit=decky.emit,
                plugin=self,
            )
            self._feature_registry = FeatureRegistry(self._ctx)
            self._ctx.feature_registry = self._feature_registry
            self._sleep_timer_manager = SleepTimerManager(self._ctx, plugin=self)
            self._ctx.services["sleep_timer"] = self._sleep_timer_manager
            self._feature_registry.register(
                "sleep_timer",
                start_fn=self._sleep_timer_manager.start,
                stop_fn=self._sleep_timer_manager.stop,
            )
        else:
            if isinstance(getattr(self, "_settings", None), dict):
                self._ctx.settings = self._settings
        return self._ctx

    # ── Lifecycle ──────────────────────────────────────────────

    async def _main(self):
        self._token_refresh_lock = asyncio.Lock()
        self._poll_wake_event = asyncio.Event()
        self._crash_timestamps = []
        self._settings = _load_settings()
        self._init_app_context()
        await self._feature_registry.start_all()
        stale_snapshot = self._settings.get("active_game_override_snapshot")
        # Restore persisted tokens
        self._access_token = self._settings.get("access_token")
        self._refresh_token = self._settings.get("refresh_token")
        self._token_expires_at = self._settings.get("token_expires_at", 0)
        safe_keys = {k: v for k, v in self._settings.items()
                     if k not in ("access_token", "refresh_token", "token_expires_at", "spotify_client_id", "spotify_folder_tree")}
        decky.logger.info("Deckify loaded, settings: %s", safe_keys)
        self._suspend_monitor = SuspendResumeMonitor(
            on_sleep=self._on_deck_sleep,
            on_resume=self._on_deck_resume,
        )
        self._suspend_monitor.start()
        self._volume_fader = volume.VolumeFader(self)
        self._voice_detector = volume.VoiceActivityDetector(self, self._volume_fader)
        self._voice_detector.start()
        self._soundtrack_manager = soundtrack.SoundtrackManager(self)
        self._equalizer_manager = equalizer.EqualizerManager(self)
        await self._equalizer_manager.cleanup_stale_process()
        self._dock_switcher = dock.DockAudioSwitcher(self)
        self._dock_switcher.start()
        self._power_governor = eco.PowerGovernor(self)
        self._power_governor.start()
        self._spectrum_analyzer = spectrum.SpectrumAnalyzer(self)
        self._stats_tracker = stats.StatsTracker()
        self._backup_manager = backup.ProfileBackupManager(stats_tracker=self._stats_tracker)
        self._bookmark_manager = self._create_bookmark_manager()
        self._bookmark_manager.load_bookmark()
        self._event_server = resilience.LibrespotEventServer(self)
        await self._event_server.start()
        self._mpris_bridge = mpris.MprisBridge(self)
        await self._mpris_bridge.start()
        self._input_watcher = input_watch.ControllerInputWatcher(
            on_button_event=self._on_controller_input_event,
            logger=decky.logger,
        )
        self._input_watcher.set_enabled(bool(self._settings.get("gamepad_chords_enabled", True)))
        await self._input_watcher.start()
        if self._access_token:
            self._start_api_poll()
        await self._sync_native_spotify_folders()
        await self.start_librespot()
        initial_eq = self._settings.get("eq_preset", "flat")
        if (
            isinstance(stale_snapshot, dict)
            and self._soundtrack_manager._active_game_app_id != stale_snapshot.get("app_id")
        ):
            decky.logger.info(
                "Recovering stale game audio override snapshot for app_id=%s",
                stale_snapshot.get("app_id"),
            )
            self._settings["active_game_override_snapshot"] = None
            _save_settings(self._settings)
            await self._equalizer_manager.apply_preset(initial_eq)
            if getattr(self._volume_fader, "_sleep_locked", False) is not True:
                self._volume_fader._duck_reasons.clear()
                self._volume_fader._game_override = None
                self._volume_fader._cached_sink_input_id = None
                baseline = 150.0 if getattr(self, "_pa_volume_boosted", False) else 100.0
                await self._volume_fader.fade_to(baseline, 0.0)
        elif initial_eq != "flat":
            await self._equalizer_manager.apply_preset(initial_eq)
        await self._dock_switcher.evaluate_now()

    async def _unload(self):
        decky.logger.info("Deckify unloading")
        if getattr(self, "_input_watcher", None):
            await self._input_watcher.stop()
            self._input_watcher = None
        if getattr(self, "_mpris_bridge", None):
            await self._mpris_bridge.stop()
            self._mpris_bridge = None
        if getattr(self, "_event_server", None):
            await self._event_server.stop()
            self._event_server = None
        if getattr(self, "_dock_switcher", None):
            await self._dock_switcher.stop()
            self._dock_switcher = None
        if getattr(self, "_power_governor", None):
            await self._power_governor.stop()
            self._power_governor = None
        if getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.stop(reason="closed")
            self._spectrum_analyzer = None
        if getattr(self, "_stats_tracker", None):
            try:
                await _exec(self._stats_tracker.flush)
            except Exception as e:
                decky.logger.warning("Stats flush on unload failed: %s", e)
        if getattr(self, "_soundtrack_manager", None):
            self._soundtrack_manager.cancel_all()
        if getattr(self, "_equalizer_manager", None):
            await self._equalizer_manager.unload()
            self._equalizer_manager = None
        if getattr(self, "_feature_registry", None):
            await self._feature_registry.stop_all()
        if self._sleep_timer_task and not self._sleep_timer_task.done():
            self._sleep_timer_task.cancel()
            self._sleep_timer_task = None
        if hasattr(self, "_suspend_monitor") and self._suspend_monitor:
            await self._suspend_monitor.stop()
            self._suspend_monitor = None
        if hasattr(self, "_voice_detector") and self._voice_detector:
            await self._voice_detector.stop()
            self._voice_detector = None
        if hasattr(self, "_volume_fader") and self._volume_fader:
            if self._volume_fader._fade_task and not self._volume_fader._fade_task.done():
                self._volume_fader._fade_task.cancel()
            self._volume_fader = None
        await self._stop_monitor()
        await self._kill_librespot()
        await self._kill_spotify_client()
        await self._stop_oauth_server()
        await self._stop_api_poll()

    async def _on_controller_input_event(self, button: int, pressed: bool, source: str) -> None:
        try:
            await decky.emit(
                "controller_input",
                {"button": int(button), "pressed": bool(pressed), "source": source},
            )
        except Exception as e:
            decky.logger.debug("controller_input emit failed: %s", e)

    async def _on_deck_sleep(self):
        decky.logger.info("Deck entering sleep")
        if getattr(self, "_bookmark_manager", None):
            self._bookmark_manager.flush_snapshot()

    async def _on_deck_resume(self):
        decky.logger.info("Deck resumed from suspend - recovering token and audio state")
        try:
            if not getattr(self, "_bookmark_manager", None):
                self._bookmark_manager = self._create_bookmark_manager()
            await self._bookmark_manager.handle_wake_recovery(source="dbus")
            await self._refresh_audio_stream_info()
            if getattr(self, "_input_watcher", None):
                self._input_watcher.rescan()
            await decky.emit("deck_resumed")
        except Exception as e:
            decky.logger.warning("Resume handler error: %s", e)

    async def _uninstall(self):
        decky.logger.info("Deckify uninstalling")
        if getattr(self, "_mpris_bridge", None):
            await self._mpris_bridge.stop()
            self._mpris_bridge = None
        if getattr(self, "_event_server", None):
            await self._event_server.stop()
            self._event_server = None
        if getattr(self, "_feature_registry", None):
            await self._feature_registry.stop_all()
        if self._sleep_timer_task and not self._sleep_timer_task.done():
            self._sleep_timer_task.cancel()
            self._sleep_timer_task = None
        if hasattr(self, "_suspend_monitor") and self._suspend_monitor:
            await self._suspend_monitor.stop()
            self._suspend_monitor = None
        if hasattr(self, "_volume_fader") and self._volume_fader:
            if self._volume_fader._fade_task and not self._volume_fader._fade_task.done():
                self._volume_fader._fade_task.cancel()
            self._volume_fader = None
        await self._stop_monitor()
        await self._kill_librespot()
        await self._kill_spotify_client()
        await self._stop_oauth_server()
        await self._stop_api_poll()

    async def _migration(self):
        decky.logger.info("Deckify migrating")
        decky.migrate_logs(
            os.path.join(decky.DECKY_USER_HOME, ".config", "deckify", "deckify.log")
        )
        decky.migrate_settings(
            os.path.join(decky.DECKY_HOME, "settings", "deckify.json"),
            os.path.join(decky.DECKY_USER_HOME, ".config", "deckify"),
        )
        decky.migrate_runtime(
            os.path.join(decky.DECKY_HOME, "deckify"),
            os.path.join(decky.DECKY_USER_HOME, ".local", "share", "deckify"),
        )

    # ── Audio Engine management (librespot vs Official Spotify Client) ──

    def _is_librespot_running(self) -> bool:
        return self._process is not None and self._process.poll() is None

    def _is_spotify_client_running(self) -> bool:
        return (
            self._spotify_client_process is not None
            and self._spotify_client_process.poll() is None
        )

    def _is_engine_running(self) -> bool:
        backend = self._settings.get("audio_backend", "librespot")
        if backend == "spotify_client":
            return self._is_spotify_client_running()
        return self._is_librespot_running()

    async def _configure_pipewire_clock(self, unlock_lossless: bool) -> None:
        """Unlock 44.1kHz/88.2kHz/96kHz in PipeWire when Lossless is active, or restore default 48kHz."""
        await volume.configure_pipewire_clock(unlock_lossless)

    def _write_spotify_client_prefs(self) -> None:
        """Write audio quality and playback settings to the Official Spotify Client prefs files."""
        try:
            if os.path.islink(SPOTIFY_CLIENT_CONFIG_DIR):
                decky.logger.warning("Refusing to write Spotify prefs through symlinked config dir")
                return
            os.makedirs(SPOTIFY_CLIENT_CONFIG_DIR, exist_ok=True)
            quality = str(self._settings.get("audio_quality", "320")).lower()
            gapless = bool(self._settings.get("gapless", True))
            normalisation = bool(self._settings.get("normalisation", True))
            crossfade_seconds = int(self._settings.get("crossfade_seconds", 0) or 0)

            target_files = [os.path.join(SPOTIFY_CLIENT_CONFIG_DIR, "prefs")]
            users_dir = os.path.join(SPOTIFY_CLIENT_CONFIG_DIR, "Users")
            if os.path.isdir(users_dir) and not os.path.islink(users_dir):
                for user_sub in os.listdir(users_dir):
                    sub_path = os.path.join(users_dir, user_sub)
                    if os.path.isdir(sub_path) and not os.path.islink(sub_path):
                        target_files.append(os.path.join(sub_path, "prefs"))

            nofollow = getattr(os, "O_NOFOLLOW", 0)
            is_root = hasattr(os, "geteuid") and os.geteuid() == 0
            for pfile in target_files:
                if os.path.islink(pfile):
                    decky.logger.warning("Skipping symlinked Spotify prefs file: %s", pfile)
                    continue
                existing = ""
                if os.path.isfile(pfile):
                    try:
                        rfd = os.open(pfile, os.O_RDONLY | nofollow)
                        with os.fdopen(rfd, "r", encoding="utf-8", errors="ignore") as f:
                            existing = f.read()
                    except Exception:
                        pass
                updated = _update_spotify_prefs_content(
                    existing, quality, gapless, normalisation, crossfade_seconds=crossfade_seconds
                )
                wfd = os.open(pfile, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | nofollow, 0o600)
                try:
                    if is_root and hasattr(os, "chown"):
                        try:
                            os.chown(wfd, DECK_UID, DECK_UID)
                        except Exception:
                            pass
                    with os.fdopen(wfd, "w", encoding="utf-8") as f:
                        wfd = -1
                        f.write(updated)
                finally:
                    if wfd >= 0:
                        os.close(wfd)
        except Exception as e:
            decky.logger.warning("Failed to write Spotify client prefs: %s", e)

    async def _sync_spotify_client_quality_cdp(self, quality: str) -> None:
        """Apply streaming quality live inside the running Official Spotify Client via SettingsAPI."""
        if not self._spotify_client_process or self._spotify_client_process.poll() is not None:
            return
        enum_map = {"96": 2, "160": 3, "320": 4, "lossless": 5}
        q_enum = enum_map.get(str(quality).lower(), 4)
        expr = f"""
        (async () => {{
          const mainEl = document.getElementById('main');
          if (!mainEl) return false;
          const rk = Object.keys(mainEl).find(k => k.startsWith('__reactContainer'));
          const q = [mainEl[rk]];
          const visited = new Set();
          let reg = null;
          while (q.length > 0 && visited.size < 1000) {{
            const curr = q.shift();
            if (!curr || visited.has(curr)) continue;
            visited.add(curr);
            let m = curr.memoizedState;
            while (m) {{
              if (m.memoizedState && typeof m.memoizedState === 'object') {{
                const val = m.memoizedState;
                if (val._map && val._map instanceof Map) {{ reg = val._map; break; }}
                if (val.value && typeof val.value.getRegistry === 'function') {{ reg = val.value.getRegistry()._map; break; }}
              }}
              m = m.next;
            }}
            if (reg) break;
            if (curr.child) q.push(curr.child);
            if (curr.sibling) q.push(curr.sibling);
          }}
          if (!reg) return false;
          for (const [k, v] of reg.entries()) {{
            if (String(k.description) === 'SettingsAPI') {{
              const s = v.instance;
              if (s.quality && s.quality.streamingQuality && typeof s.quality.streamingQuality.setValue === 'function') {{
                await s.quality.streamingQuality.setValue({q_enum});
                return true;
              }}
            }}
          }}
          return false;
        }})()
        """
        try:
            await _exec(_cdp_evaluate, expr, SPOTIFY_CDP_PORT, None, 4.0, timeout=5)
        except Exception as e:
            decky.logger.debug("CDP quality sync failed: %s", e)

    async def _sync_spotify_client_crossfade_cdp(self, crossfade_seconds: int) -> None:
        """Apply crossfade duration live inside the running Official Spotify Client via SettingsAPI."""
        if not self._spotify_client_process or self._spotify_client_process.poll() is not None:
            return
        cf_sec = max(0, min(12, int(crossfade_seconds)))
        cf_enabled = "true" if cf_sec > 0 else "false"
        cf_ms = cf_sec * 1000
        expr = f"""
        (async () => {{
          const mainEl = document.getElementById('main');
          if (!mainEl) return false;
          const rk = Object.keys(mainEl).find(k => k.startsWith('__reactContainer'));
          const q = [mainEl[rk]];
          const visited = new Set();
          let reg = null;
          while (q.length > 0 && visited.size < 1000) {{
            const curr = q.shift();
            if (!curr || visited.has(curr)) continue;
            visited.add(curr);
            let m = curr.memoizedState;
            while (m) {{
              if (m.memoizedState && typeof m.memoizedState === 'object') {{
                const val = m.memoizedState;
                if (val._map && val._map instanceof Map) {{ reg = val._map; break; }}
                if (val.value && typeof val.value.getRegistry === 'function') {{ reg = val.value.getRegistry()._map; break; }}
              }}
              m = m.next;
            }}
            if (reg) break;
            if (curr.child) q.push(curr.child);
            if (curr.sibling) q.push(curr.sibling);
          }}
          if (!reg) return false;
          for (const [k, v] of reg.entries()) {{
            if (String(k.description) === 'SettingsAPI') {{
              const s = v.instance;
              try {{
                if (s.audio?.crossfade && typeof s.audio.crossfade.setValue === 'function') {{
                  await s.audio.crossfade.setValue({cf_enabled});
                }}
              }} catch (_) {{}}
              try {{
                if (s.audio?.crossfadeTime && typeof s.audio.crossfadeTime.setValue === 'function') {{
                  await s.audio.crossfadeTime.setValue({cf_ms});
                }}
              }} catch (_) {{}}
              try {{
                if (s.playback?.crossfade && typeof s.playback.crossfade.setValue === 'function') {{
                  await s.playback.crossfade.setValue({cf_sec});
                }}
              }} catch (_) {{}}
              return true;
            }}
          }}
          return false;
        }})()
        """
        try:
            await _exec(_cdp_evaluate, expr, SPOTIFY_CDP_PORT, None, 4.0, timeout=5)
        except Exception as e:
            decky.logger.debug("CDP crossfade sync failed: %s", e)

    async def start_spotify_client(self) -> dict:
        """Start the Official Spotify Linux Client headless in the background (stopping librespot first)."""
        # Cleanly stop librespot so both engines never run simultaneously
        await self._stop_monitor()
        await self._kill_librespot()

        if self._spotify_client_process and self._spotify_client_process.poll() is None:
            return {"ok": True, "message": "already running", "audio_backend": "spotify_client"}

        await self._kill_spotify_client()
        self._write_spotify_client_prefs()

        is_lossless = (
            self._settings.get("audio_quality") == "lossless"
            and bool(self._settings.get("bit_perfect_clock", True))
        )
        await self._configure_pipewire_clock(is_lossless)

        try:
            before_x = set(glob.glob("/tmp/.X11-unix/X*"))
            kwin_cmd, kwin_env = _build_deck_command([
                "kwin_wayland", "--virtual", "--xwayland",
                "--socket", "wayland-spotify",
                "--width", "1280", "--height", "800",
            ])
            self._kwin_process = subprocess.Popen(
                kwin_cmd,
                env=kwin_env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            # Wait up to 3s for virtual Xwayland socket
            disp = ":2"
            for _ in range(15):
                await asyncio.sleep(0.2)
                after_x = set(glob.glob("/tmp/.X11-unix/X*"))
                new_x = sorted(after_x - before_x)
                if new_x:
                    candidate = ":" + new_x[0].split("X")[-1]
                    if re.fullmatch(r":[0-9]+", candidate):
                        disp = candidate
                    break
            if not re.fullmatch(r":[0-9]+", disp):
                disp = ":2"
            self._virtual_display = disp

            sp_cmd, sp_env = _build_deck_command(
                [
                    "flatpak", "run",
                    "--nosocket=wayland",
                    f"--env=DISPLAY={disp}",
                    "--command=/app/extra/bin/spotify",
                    SPOTIFY_FLATPAK_ID,
                    f"--remote-debugging-port={SPOTIFY_CDP_PORT}",
                ],
                extra_env={"DISPLAY": disp},
            )
            sp_env.pop("WAYLAND_DISPLAY", None)
            decky.logger.info("Starting Official Spotify Client on virtual display %s", disp)
            self._spotify_client_process = subprocess.Popen(
                sp_cmd,
                env=sp_env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except Exception as e:
            msg = f"Failed to start Official Spotify Client: {e}"
            decky.logger.error(msg)
            await self._kill_spotify_client()
            await decky.emit("librespot_status", {"running": False, "error": msg, "audio_backend": "spotify_client"})
            return {"ok": False, "error": msg}

        self._last_event = None
        self._pa_volume_boosted = False
        self._start_monitor()
        ready_res = await _exec(cdp_bridge.wait_for_cdp_ready, timeout=12.0)
        if not isinstance(ready_res, dict) or not ready_res.get("ok"):
            decky.logger.warning(
                "Spotify CDP readiness wait timed out: %s",
                ready_res.get("error") if isinstance(ready_res, dict) else "unknown",
            )
        await decky.emit("librespot_status", {"running": True, "error": None, "audio_backend": "spotify_client"})
        decky.logger.info("Official Spotify Client started, pid=%d display=%s", self._spotify_client_process.pid, self._virtual_display)
        return {"ok": True, "pid": self._spotify_client_process.pid, "audio_backend": "spotify_client"}

    async def stop_spotify_client(self) -> dict:
        await self._stop_monitor()
        await self._kill_spotify_client()
        self._last_event = None
        await decky.emit("librespot_status", {"running": False, "error": None, "audio_backend": "spotify_client"})
        return {"ok": True}

    async def start_librespot(self) -> dict:
        if self._settings.get("audio_backend") == "spotify_client":
            return await self.start_spotify_client()

        # Ensure Official Spotify Client is cleanly stopped before starting librespot
        await self._kill_spotify_client()
        await self._configure_pipewire_clock(False)

        if self._process and self._process.poll() is None:
            return {"ok": True, "message": "already running", "audio_backend": "librespot"}

        self._kill_stale_librespot()

        if not os.path.isfile(LIBRESPOT_BIN):
            msg = f"librespot binary not found at {LIBRESPOT_BIN}"
            decky.logger.error(msg)
            await decky.emit("librespot_status", {"running": False, "error": msg})
            return {"ok": False, "error": msg}

        os.makedirs(CACHE_DIR, exist_ok=True)

        settings = self._settings
        bitrate_str = str(settings.get("audio_quality", settings.get("bitrate", 320)))
        if bitrate_str not in VALID_LIBRESPOT_QUALITIES:
            bitrate_str = "320"
        cmd = [
            LIBRESPOT_BIN,
            "--name", settings.get("device_name") or socket.gethostname(),
            "--device-type", "computer",
            "--bitrate", bitrate_str,
            "--backend", "pulseaudio",
            "--system-cache", CACHE_DIR,
        ]
        if settings.get("normalisation", True):
            cmd.extend([
                "--enable-volume-normalisation",
                "--normalisation-method", "dynamic",
                "--normalisation-gain-type", "auto",
                "--normalisation-pregain", str(float(settings.get("normalisation_pregain", 0.0))),
            ])
        if not settings.get("gapless", True):
            cmd.append("--disable-gapless")
        if "autoplay" in settings:
            cmd.extend(["--autoplay", "on" if settings.get("autoplay") else "off"])

        try:
            emitter_path = resilience.write_onevent_emitter(ONEVENT_EMITTER_SCRIPT)
            cmd.extend(["--onevent", emitter_path])
        except Exception as e:
            decky.logger.warning("Failed to write --onevent emitter script: %s", e)

        env = os.environ.copy()
        env.pop("LD_LIBRARY_PATH", None)
        env["PULSE_SERVER"] = PULSE_SERVER
        env["DECKIFY_EVENT_SOCK"] = ONEVENT_SOCK_FILE

        decky.logger.info("Starting librespot: %s", " ".join(cmd))
        try:
            self._process = subprocess.Popen(
                cmd,
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except Exception as e:
            msg = f"Failed to start librespot: {e}"
            decky.logger.error(msg)
            await decky.emit("librespot_status", {"running": False, "error": msg})
            return {"ok": False, "error": msg}

        self._last_event = None
        self._pa_volume_boosted = False
        self._write_pid(self._process.pid)
        self._start_monitor()
        eq_mgr = getattr(self, "_equalizer_manager", None)
        if eq_mgr is not None and (
            self._settings.get("eq_preset", "flat") != "flat"
            or getattr(eq_mgr, "has_ephemeral_override", False) is True
        ):
            await eq_mgr.on_librespot_started()
        await decky.emit("librespot_status", {"running": True, "error": None, "audio_backend": "librespot"})
        decky.logger.info("librespot started, pid=%d", self._process.pid)
        return {"ok": True, "pid": self._process.pid, "audio_backend": "librespot"}

    async def stop_librespot(self) -> dict:
        if getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.stop(reason="closed")
        await self._stop_monitor()
        await self._kill_librespot()
        await self._kill_spotify_client()
        self._last_event = None
        await decky.emit("librespot_status", {"running": False, "error": None})
        return {"ok": True}

    async def switch_audio_backend(self, backend: str) -> dict:
        """Cleanly shut down the previous backend and start the newly selected backend."""
        return await self.set_setting("audio_backend", backend)

    async def get_status(self) -> dict:
        running = self._is_engine_running()
        is_playing = self._poll_play_state == "playing"
        position_ms = self._last_event.get("position_ms", 0) if self._last_event else 0
        duration_ms = self._last_event.get("duration_ms", 0) if self._last_event else 0
        public_keys = (
            "device_name", "audio_backend", "audio_quality", "bitrate",
            "bit_perfect_clock", "spotify_client_id", "normalisation",
            "normalisation_pregain", "gapless", "crossfade_seconds", "autoplay", "playlist_folders",
            "spotify_folder_tree", "game_audio_profiles", "auto_ducking",
            "auto_ducking_volume", "gamepad_chords_enabled", "silent_banner_enabled",
            "silent_banner_position", "gamepad_chord_bindings", "toast_enabled",
            "toast_sound_enabled", "toast_position", "overlay_enabled", "overlay_position",
            "overlay_autohide", "overlay_show_progress",
            "overlay_lyrics_enabled", "overlay_lyrics_offset_ms",
            "overlay_autohide_duration_s",
            "romanize_lyrics_enabled", "romanize_display_style", "romanize_overlay_enabled",
            "eq_preset", "eq_custom_bands",
            "trigger_nav_enabled", "trigger_seek_seconds",
            "trigger_page_size", "show_controller_hints",
            "duck_fade_down_duration", "duck_fade_up_duration", "ducking_mode",
            "ducking_proportional_pct", "voice_ducking_enabled", "voice_ducking_volume",
            "voice_ducking_hold_delay", "pinned_playlists",
            "sleep_timer_fade_enabled", "sleep_timer_fade_duration",
            "dock_auto_switch_enabled", "dock_target_sink",
            "dock_respect_bluetooth", "dock_pause_on_undock",
            "dock_toast_enabled",
            "resilience_auto_resume", "resilience_bookmark_expiry_hours",
            "resilience_bookmark_never_expires", "resilience_toast_enabled",
            "resilience_prompt_held_enabled",
            "mpris_enabled", "mpris_auto_proxy",
            "accent_theme", "eco_mode_enabled",
            "eco_timeout_minutes", "eco_sleep_spotify_client",
            "preferred_podcast_speed", "search_history",
            "travel_mode_enabled", "travel_mode_manual", "travel_mode_auto_enabled",
            "offline_min_free_gb", "offline_storage_path",
            "tv_auto_activate_mode", "tv_visualizer_enabled",
            "tv_visualizer_style", "tv_burnin_guard_enabled",
            "stats_tracking_enabled",
        )
        bm = getattr(self, "_bookmark_manager", None)
        travel_state = (
            bm.get_travel_mode_state()
            if bm is not None and callable(getattr(bm, "get_travel_mode_state", None))
            else {
                "travel_mode_enabled": bool(self._settings.get("travel_mode_enabled", False)),
                "travel_mode_manual": bool(self._settings.get("travel_mode_manual", False)),
                "travel_mode_auto_enabled": bool(self._settings.get("travel_mode_auto_enabled", True)),
            }
        )
        eq_mgr = getattr(self, "_equalizer_manager", None)
        raw_app_id = getattr(getattr(self, "_soundtrack_manager", None), "_active_game_app_id", None)
        active_game_app_id = (
            raw_app_id if isinstance(raw_app_id, int) and not isinstance(raw_app_id, bool) else None
        )
        active_game_override = (
            eq_mgr.get_active_override_info()
            if (
                eq_mgr is not None
                and getattr(eq_mgr, "has_ephemeral_override", False) is True
                and callable(getattr(eq_mgr, "get_active_override_info", None))
            )
            else None
        )
        return {
            "authenticated": bool(self._access_token),
            "running": running,
            "librespot_running": self._is_librespot_running(),
            "spotify_client_running": self._is_spotify_client_running(),
            "audio_backend": self._settings.get("audio_backend", "librespot"),
            "binary_found": os.path.isfile(LIBRESPOT_BIN),
            "settings": {k: v for k, v in self._settings.items() if k in public_keys},
            "active_game_app_id": active_game_app_id,
            "active_game_override": active_game_override,
            "last_event": self._last_event,
            "track_meta": self._track_meta,
            "track": self._track_meta,
            "volume": self._poll_volume,
            "active_device": self._active_device,
            "is_playing": is_playing,
            "play_state": self._poll_play_state,
            "position_ms": position_ms,
            "duration_ms": duration_ms,
            "shuffle_state": self._shuffle_state,
            "repeat_state": self._repeat_state,
            "is_liked": self._is_liked,
            "context_uri": self._context_uri,
            "audio_stream_info": self._audio_stream_info,
            "playback_speed": getattr(self, "_playback_speed", 1.0),
            "ai_dj_active": bool(getattr(self, "_ai_dj_active", False)),
            "ai_dj_speaking": bool(getattr(self, "_ai_dj_speaking", False)),
            "travel_mode_enabled": bool(travel_state.get("travel_mode_enabled", False)),
            "travel_mode_manual": bool(travel_state.get("travel_mode_manual", False)),
            "travel_mode_auto_enabled": bool(travel_state.get("travel_mode_auto_enabled", True)),
            "offline_min_free_gb": self._get_offline_min_free_gb(),
            "offline_storage_path": self._get_offline_storage_path(),
            "stats_tracking_enabled": bool(self._settings.get("stats_tracking_enabled", True)),
            "jam_session": dict(getattr(self, "_jam_session", None) or {"active": False}),
            "sleep_timer": self.get_sleep_timer_status(),
            "dock_status": (
                self._dock_switcher.get_status_dict()
                if getattr(self, "_dock_switcher", None)
                else {
                    "status": "disabled",
                    "active_sink": None,
                    "active_sink_label": "",
                    "pre_dock_sink": None,
                    "manual_override": False,
                }
            ),
            "resilience_status": (
                self._bookmark_manager.get_status_dict(self)
                if getattr(self, "_bookmark_manager", None)
                else {
                    "onevent_healthy": False,
                    "poll_interval_s": 3.0,
                    "polling_mode": "fallback",
                    "last_event_at": 0.0,
                    "held_bookmark": None,
                    "held_reason": None,
                    "recovering": False,
                }
            ),
            "mpris_status": (
                self._mpris_bridge.get_status_dict()
                if getattr(self, "_mpris_bridge", None)
                else {
                    "enabled": bool(self._settings.get("mpris_enabled", True)),
                    "bus_registered": False,
                    "proxy_running": False,
                    "proxy_managed": False,
                    "proxy_available": False,
                    "status": "disabled" if not self._settings.get("mpris_enabled", True) else "proxy_unavailable",
                    "bus_name": mpris.MPRIS_BUS_NAME,
                }
            ),
            "eco_status": (
                self._power_governor.get_status_dict()
                if getattr(self, "_power_governor", None)
                else {
                    "enabled": bool(self._settings.get("eco_mode_enabled", True)),
                    "has_battery": False,
                    "on_battery": False,
                    "is_docked": False,
                    "is_game_running": False,
                    "animations_suspended": False,
                    "engine_sleeping": False,
                    "sleep_spotify_client": bool(self._settings.get("eco_sleep_spotify_client", False)),
                    "timeout_minutes": int(self._settings.get("eco_timeout_minutes", 15)),
                    "paused_seconds": 0,
                    "status": "bypassed",
                }
            ),
            "tv_context": dock.build_tv_hardware_context(
                getattr(getattr(self, "_dock_switcher", None), "_last_sinks", []) or [],
                dock_status=getattr(getattr(self, "_dock_switcher", None), "_status", "idle"),
                power_state={
                    "has_battery": getattr(getattr(self, "_power_governor", None), "_has_battery", True)
                },
                hardware_label=getattr(self, "_host_hardware_label", None)
                or rpc_playback.detect_host_hardware_label(),
            ),
        }

    async def set_tv_mode_active(self, active: bool) -> dict:
        """Notify SpectrumAnalyzer when TvSplitView opens or closes."""
        analyzer = getattr(self, "_spectrum_analyzer", None)
        if analyzer is not None:
            await analyzer.set_tv_open(bool(active))
        return {"ok": True, "active": bool(active)}

    async def get_tv_context(self) -> dict:
        """Return live TV/Dock hardware context for Steam Deck and Steam Machine."""
        ctx = await dock.get_tv_hardware_context(self)
        return {"ok": True, **ctx}

    async def get_settings(self) -> dict:
        return dict(self._settings)

    def _public_settings_payload(self) -> dict:
        return {k: v for k, v in self._settings.items() if k not in _INTERNAL_SETTING_KEYS}

    async def set_setting(self, key: str, value) -> dict:
        if key == "active_game_override_snapshot":
            return {"ok": False, "error": "active_game_override_snapshot is managed internally"}
        if key not in DEFAULT_SETTINGS:
            return {"ok": False, "error": f"unknown setting: {key}"}
        backend_changed = False
        quality_changed = False
        if key == "device_name":
            if not isinstance(value, str) or any(ord(char) < 32 or ord(char) == 127 for char in value):
                return {"ok": False, "error": "Device name must be text without control characters"}
            value = value.strip()
            self._settings["device_name_customized"] = True
        elif key == "audio_backend":
            value = str(value).strip().lower()
            if value not in VALID_AUDIO_BACKENDS:
                return {"ok": False, "error": f"Invalid audio_backend: {value}"}
            prev_backend = self._settings.get("audio_backend", "librespot")
            backend_changed = value != prev_backend
            if value == "librespot" and self._settings.get("audio_quality") == "lossless":
                self._settings["audio_quality"] = "320"
                self._settings["bitrate"] = 320
        elif key == "audio_quality":
            value = str(value).strip().lower()
            current_backend = self._settings.get("audio_backend", "librespot")
            if current_backend == "librespot":
                if value == "lossless":
                    return {"ok": False, "error": "Lossless audio requires the Official Spotify Client backend"}
                if value not in VALID_LIBRESPOT_QUALITIES:
                    return {"ok": False, "error": f"Invalid audio_quality for librespot: {value}"}
                self._settings["bitrate"] = int(value)
            else:
                if value not in VALID_SPOTIFY_CLIENT_QUALITIES:
                    return {"ok": False, "error": f"Invalid audio_quality: {value}"}
                self._settings["bitrate"] = 320 if value == "lossless" else int(value)
            quality_changed = True
        elif key == "bitrate":
            try:
                bval = int(value)
            except (TypeError, ValueError):
                return {"ok": False, "error": "bitrate must be 96, 160, or 320"}
            if bval not in (96, 160, 320):
                return {"ok": False, "error": "bitrate must be 96, 160, or 320"}
            value = bval
            self._settings["audio_quality"] = str(bval)
            quality_changed = True
        elif key == "auto_ducking":
            value = bool(value)
            if not value and hasattr(self, "_volume_fader") and self._volume_fader:
                asyncio.create_task(self._volume_fader.set_ducking(False, reason="game"))
        elif key in ("normalisation", "gapless", "autoplay", "bit_perfect_clock", "overlay_enabled", "toast_enabled", "toast_sound_enabled", "gamepad_chords_enabled", "silent_banner_enabled", "overlay_autohide", "overlay_show_progress", "overlay_lyrics_enabled", "romanize_lyrics_enabled", "romanize_overlay_enabled", "voice_ducking_enabled", "sleep_timer_fade_enabled", "dock_auto_switch_enabled", "dock_respect_bluetooth", "dock_pause_on_undock", "dock_toast_enabled", "resilience_auto_resume", "resilience_bookmark_never_expires", "resilience_toast_enabled", "resilience_prompt_held_enabled", "mpris_enabled", "mpris_auto_proxy", "eco_mode_enabled", "eco_sleep_spotify_client", "tv_visualizer_enabled", "tv_burnin_guard_enabled", "stats_tracking_enabled"):
            value = bool(value)
            if key == "gamepad_chords_enabled" and getattr(self, "_input_watcher", None):
                self._input_watcher.set_enabled(value)
        elif key == "romanize_display_style":
            if not isinstance(value, str):
                return {"ok": False, "error": "romanize_display_style must be a string"}
            val = value.strip().lower()
            if val not in ("dual", "romanized_only"):
                return {"ok": False, "error": "romanize_display_style must be 'dual' or 'romanized_only'"}
            value = val
        elif key == "accent_theme":
            if not isinstance(value, str):
                return {"ok": False, "error": "accent_theme must be a string"}
            val = value.strip().lower()
            if val not in ("spotify_green", "dynamic_album", "steamos_blue"):
                return {"ok": False, "error": f"Invalid accent_theme: {value}"}
            value = val
        elif key == "tv_auto_activate_mode":
            if not isinstance(value, str):
                return {"ok": False, "error": "tv_auto_activate_mode must be a string"}
            val = value.strip().lower()
            if val not in ("off", "on_open", "live_hotplug"):
                return {"ok": False, "error": f"Invalid tv_auto_activate_mode: {value}"}
            value = val
        elif key == "tv_visualizer_style":
            if not isinstance(value, str):
                return {"ok": False, "error": "tv_visualizer_style must be a string"}
            val = value.strip().lower()
            if val not in ("left_bars", "bottom_strip", "mirrored_bars"):
                return {"ok": False, "error": f"Invalid tv_visualizer_style: {value}"}
            value = val
        elif key == "eco_timeout_minutes":
            if isinstance(value, bool):
                return {"ok": False, "error": "eco_timeout_minutes must be an integer between 5 and 30"}
            try:
                raw_int = int(value)
            except (TypeError, ValueError):
                return {"ok": False, "error": "eco_timeout_minutes must be an integer between 5 and 30"}
            clamped = max(5, min(30, raw_int))
            value = int(round(clamped / 5.0) * 5)
        elif key == "crossfade_seconds":
            if isinstance(value, bool):
                return {"ok": False, "error": "crossfade_seconds must be an integer between 0 and 12"}
            try:
                raw_int = int(value)
            except (TypeError, ValueError):
                return {"ok": False, "error": "crossfade_seconds must be an integer between 0 and 12"}
            value = max(0, min(12, raw_int))
        elif key == "search_history":
            if not isinstance(value, list):
                return {"ok": False, "error": "search_history must be a list"}
            cleaned_history: list[str] = []
            seen_queries: set[str] = set()
            for item in value:
                if not isinstance(item, str):
                    continue
                if any(ord(char) < 32 or ord(char) == 127 for char in item):
                    continue
                trimmed = item.strip()[:200]
                if not trimmed or trimmed in seen_queries:
                    continue
                seen_queries.add(trimmed)
                cleaned_history.append(trimmed)
                if len(cleaned_history) >= 10:
                    break
            value = cleaned_history
        elif key == "gamepad_chord_bindings":
            validated, err = _validate_chord_bindings(
                value, self._settings.get("gamepad_chord_bindings")
            )
            if err:
                return {"ok": False, "error": err}
            value = validated
        elif key == "resilience_bookmark_expiry_hours":
            if isinstance(value, bool):
                return {"ok": False, "error": "resilience_bookmark_expiry_hours must be an integer between 1 and 24"}
            try:
                value = max(1, min(24, int(value)))
            except (TypeError, ValueError):
                return {"ok": False, "error": "resilience_bookmark_expiry_hours must be an integer between 1 and 24"}
        elif key == "dock_target_sink":
            if not isinstance(value, str) or any(ord(char) < 32 or ord(char) == 127 for char in value):
                return {"ok": False, "error": "Invalid dock_target_sink"}
            cleaned = value.strip()
            if cleaned.startswith("-"):
                return {"ok": False, "error": "Invalid dock_target_sink"}
            value = cleaned or "auto"
        elif key == "sleep_timer_fade_duration":
            try:
                value = max(5, min(120, int(value)))
            except (TypeError, ValueError):
                return {"ok": False, "error": "sleep_timer_fade_duration must be an integer between 5 and 120"}
        elif key == "overlay_lyrics_offset_ms":
            try:
                value = max(-2000, min(2000, int(value)))
            except (TypeError, ValueError):
                return {"ok": False, "error": "overlay_lyrics_offset_ms must be an integer between -2000 and 2000"}
        elif key == "overlay_autohide_duration_s":
            try:
                value = max(3, min(15, int(value)))
            except (TypeError, ValueError):
                return {"ok": False, "error": "overlay_autohide_duration_s must be an integer between 3 and 15"}
        elif key in ("duck_fade_down_duration", "duck_fade_up_duration", "voice_ducking_hold_delay"):
            try:
                value = max(0.5, min(3.0, float(value)))
            except (TypeError, ValueError):
                return {"ok": False, "error": f"{key} must be a number between 0.5 and 3.0"}
        elif key == "ducking_mode":
            val = str(value).strip().lower()
            if val not in ("proportional", "fixed"):
                return {"ok": False, "error": "ducking_mode must be 'proportional' or 'fixed'"}
            value = val
        elif key == "ducking_proportional_pct":
            try:
                value = max(10, min(90, int(value)))
            except (TypeError, ValueError):
                return {"ok": False, "error": "ducking_proportional_pct must be an integer between 10 and 90"}
        elif key == "voice_ducking_volume":
            try:
                value = max(10, min(50, int(value)))
            except (TypeError, ValueError):
                return {"ok": False, "error": "voice_ducking_volume must be an integer between 10 and 50"}
        elif key == "overlay_position":
            valid_positions = {"top-left", "top-right", "bottom-left", "bottom-right"}
            pos = str(value).strip().lower().replace("_", "-")
            if pos not in valid_positions:
                return {"ok": False, "error": f"Invalid overlay_position: {value}"}
            value = pos
        elif key == "silent_banner_position":
            valid_positions = {"top-left", "top-right", "bottom-left", "bottom-right"}
            pos = str(value).strip().lower().replace("_", "-")
            if pos not in valid_positions:
                return {"ok": False, "error": f"Invalid silent_banner_position: {value}"}
            value = pos
        elif key == "toast_position":
            pos = str(value).strip().lower().replace("-", "_")
            value = pos
        elif key == "auto_ducking_volume":
            try:
                value = max(0, min(100, int(value)))
            except (TypeError, ValueError):
                return {"ok": False, "error": "auto_ducking_volume must be an integer (0-100)"}
        elif key == "eq_preset":
            val = str(value).strip().lower()
            if val not in equalizer.EQ_PRESETS:
                return {"ok": False, "error": f"Invalid eq_preset: {value}"}
            value = val
            res = await self._apply_equalizer_preset(val)
            if isinstance(res, dict) and res.get("ok") is False:
                return res
        elif key == "normalisation_pregain":
            try:
                value = max(-10.0, min(10.0, float(value)))
            except (TypeError, ValueError):
                return {"ok": False, "error": "normalisation_pregain must be a number"}
        elif key == "playlist_folders":
            if not isinstance(value, list):
                return {"ok": False, "error": "playlist_folders must be a list"}
        elif key == "game_audio_profiles":
            if not isinstance(value, dict):
                return {"ok": False, "error": "game_audio_profiles must be a dict"}
        elif key == "pinned_playlists":
            if not isinstance(value, list):
                return {"ok": False, "error": "pinned_playlists must be a list"}
            if len(value) > MAX_PINNED_PLAYLISTS:
                return {"ok": False, "error": "Max 4 pinned items — unpin one first"}
            value = _sanitize_pinned_playlists(value)
        elif key == "offline_min_free_gb":
            value = common.clamp_offline_min_free_gb(value)
        elif key == "travel_mode_auto_enabled":
            value = bool(value)
            if getattr(self, "_bookmark_manager", None):
                self._bookmark_manager.set_auto_travel_mode_enabled(value)
        elif key == "travel_mode_show_when_online":
            value = bool(value)
        self._settings[key] = value
        _save_settings(self._settings)
        decky.logger.info("Setting updated: %s = %s", key, value)

        if (
            key in (
                "dock_auto_switch_enabled",
                "dock_target_sink",
                "dock_respect_bluetooth",
                "dock_pause_on_undock",
                "dock_toast_enabled",
                "bit_perfect_clock",
            )
            and getattr(self, "_dock_switcher", None)
        ):
            await self._dock_switcher.on_settings_changed(key, value)

        if key in ("mpris_enabled", "mpris_auto_proxy") and getattr(self, "_mpris_bridge", None):
            await self._mpris_bridge.on_settings_changed(key, value)

        if key.startswith("eco_") and getattr(self, "_power_governor", None):
            asyncio.create_task(self._power_governor.evaluate_now())

        if key == "tv_visualizer_enabled" and getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.evaluate_state()

        if backend_changed:
            if getattr(self, "_spectrum_analyzer", None):
                await self._spectrum_analyzer.stop(reason="closed")
            if getattr(self, "_poll_wake_event", None):
                self._poll_wake_event.set()
            # Cleanly stop the old backend and start the new one
            if value == "spotify_client":
                await self.start_spotify_client()
            else:
                await self.start_librespot()
        elif quality_changed and self._settings.get("audio_backend") == "spotify_client":
            self._write_spotify_client_prefs()
            await self._sync_spotify_client_quality_cdp(str(self._settings.get("audio_quality", "320")))
            await self._configure_pipewire_clock(
                self._settings.get("audio_quality") == "lossless"
                and bool(self._settings.get("bit_perfect_clock", True))
            )
        elif key == "crossfade_seconds" and self._settings.get("audio_backend") == "spotify_client":
            self._write_spotify_client_prefs()
            await self._sync_spotify_client_crossfade_cdp(int(value))

        public_settings = self._public_settings_payload()
        try:
            await decky.emit("settings_changed", public_settings)
        except Exception:
            pass

        return {"ok": True, "settings": public_settings}

    # ── Playback control callable methods (Delegated to py_modules) ────

    async def control_playback(self, action: str, device_id: str = "") -> dict:
        manager = getattr(self, "_soundtrack_manager", None)
        if manager and (action == "pause" or (action == "play_pause" and self._poll_play_state == "playing")):
            manager.record_manual_pause()
        res = await rpc_playback.control_playback(self, action, device_id)
        if getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.evaluate_state()
        return res

    async def set_playback_speed(self, speed: float) -> dict:
        return await rpc_playback.set_playback_speed(self, speed)

    # ── Game soundtrack callable methods ───────────────────────

    def _get_soundtrack_manager(self) -> soundtrack.SoundtrackManager:
        if not getattr(self, "_soundtrack_manager", None):
            self._soundtrack_manager = soundtrack.SoundtrackManager(self)
        return self._soundtrack_manager

    async def get_installed_games(self, force_refresh: bool = False) -> list:
        try:
            return await asyncio.get_running_loop().run_in_executor(
                None, vdf_parser.get_installed_games, bool(force_refresh)
            )
        except Exception as e:
            decky.logger.error("get_installed_games failed: %s", e)
            return []

    async def get_game_soundtrack_profiles(self) -> dict:
        return dict(self._get_soundtrack_manager().get_profiles())

    async def _clear_active_eq_preview(self) -> None:
        eq_mgr = getattr(self, "_equalizer_manager", None)
        if eq_mgr is not None and getattr(eq_mgr, "_preview_active", False) is True:
            try:
                await eq_mgr.clear_preview()
            except Exception as e:
                decky.logger.warning("Failed to clear active EQ preview: %s", e)

    async def save_game_soundtrack_profile(self, app_id: int, profile: dict) -> dict:
        try:
            valid_id = soundtrack.validate_app_id(app_id)
        except ValueError as e:
            await self._clear_active_eq_preview()
            return {"ok": False, "error": str(e)}
        manager = self._get_soundtrack_manager()
        save_async = getattr(manager, "save_profile_async", None)
        if inspect.iscoroutinefunction(save_async):
            res = await save_async(valid_id, profile)
        else:
            res = manager.save_profile(valid_id, profile)
        if isinstance(res, dict) and res.get("ok") is True and valid_id == getattr(manager, "_active_game_app_id", None):
            await manager.refresh_active_overrides(valid_id)
        await self._clear_active_eq_preview()
        return res

    async def delete_game_soundtrack_profile(self, app_id: int) -> dict:
        try:
            valid_id = soundtrack.validate_app_id(app_id)
        except ValueError as e:
            return {"ok": False, "error": str(e)}
        manager = self._get_soundtrack_manager()
        res = manager.delete_profile(valid_id)
        if isinstance(res, dict) and res.get("ok") is True and valid_id == getattr(manager, "_active_game_app_id", None):
            await manager.refresh_active_overrides(valid_id)
        return res

    async def bind_current_music_to_game(self, app_id: int, app_name: str = "") -> dict:
        try:
            valid_id = soundtrack.validate_app_id(app_id)
        except ValueError as e:
            return {"ok": False, "error": str(e)}
        return await self._get_soundtrack_manager().bind_current_music_to_game(valid_id, str(app_name or ""))

    async def handle_app_lifetime_event(self, app_id: int, running: bool) -> dict:
        try:
            valid_id = soundtrack.validate_app_id(app_id)
        except ValueError as e:
            return {"ok": False, "error": str(e)}
        manager = self._get_soundtrack_manager()
        running = bool(running)
        try:
            await manager.handle_app_lifecycle(valid_id, running)
        except Exception as e:
            decky.logger.error("handle_app_lifetime_event failed: %s", e)
            return {"ok": False, "error": str(e)}
        return {"ok": True, "app_id": valid_id, "running": running}

    async def _auto_transfer_and_play(self, token: str, device_id: str = "", play: bool = True) -> dict:
        return await rpc_playback.auto_transfer_and_play(self, token, device_id, play=play)

    async def set_volume(self, volume_percent: int) -> dict:
        return await volume.set_volume(self, volume_percent)

    async def trigger_ducking(self, active: bool, reason: str = "game", app_id: int | None = None) -> dict:
        """Trigger or release ducking from frontend AppLifetime listener or game events."""
        if not hasattr(self, "_volume_fader") or not self._volume_fader:
            self._volume_fader = volume.VolumeFader(self)

        if not active and reason == "game":
            manager = getattr(self, "_soundtrack_manager", None)
            if (
                manager is not None
                and callable(getattr(manager, "_pending", None))
                and manager._pending(getattr(manager, "_exit_task", None)) is True
            ):
                return {
                    "ok": True,
                    "skipped": "exit_debounce_pending",
                    "is_ducked": self._volume_fader.is_ducked,
                    "effective_volume": self._volume_fader.effective_volume,
                    "has_game_override": getattr(self._volume_fader, "has_game_override", False) is True,
                }

        if active:
            if reason == "game" and not self._settings.get("auto_ducking", True):
                return {"ok": True, "ducked": False, "skipped": "auto_ducking_disabled"}
            if reason == "voice" and not self._settings.get("voice_ducking_enabled", True):
                return {"ok": True, "ducked": False, "skipped": "voice_ducking_disabled"}

        await self._volume_fader.set_ducking(bool(active), reason=str(reason))
        return {
            "ok": True,
            "is_ducked": self._volume_fader.is_ducked,
            "effective_volume": self._volume_fader.effective_volume,
            "has_game_override": getattr(self._volume_fader, "has_game_override", False) is True,
        }

    async def get_ducking_state(self) -> dict:
        """Return live ducking status and effective volume level."""
        if not hasattr(self, "_volume_fader") or not self._volume_fader:
            self._volume_fader = volume.VolumeFader(self)
        return {
            "is_ducked": self._volume_fader.is_ducked,
            "effective_volume": self._volume_fader.effective_volume,
            "base_volume": self._poll_volume or 80,
            "duck_reasons": list(self._volume_fader._duck_reasons),
            "has_game_override": getattr(self._volume_fader, "has_game_override", False) is True,
        }

    async def seek_playback(self, position_ms: int, device_id: str = "") -> dict:
        return await rpc_playback.seek_playback(self, position_ms, device_id)

    async def set_shuffle(self, state: bool, device_id: str = "") -> dict:
        return await rpc_playback.set_shuffle(self, state, device_id)

    async def set_repeat(self, state: str, device_id: str = "") -> dict:
        return await rpc_playback.set_repeat(self, state, device_id)

    async def _check_tracks_liked(self, token: str, track_ids: list[str]) -> dict[str, bool]:
        return await rpc_playback.check_tracks_liked(self, token, track_ids)

    async def _annotate_tracks_liked(self, token: str, tracks: list[dict]) -> None:
        await rpc_playback.annotate_tracks_liked(self, token, tracks)

    async def toggle_like_track(self, track_id: str = "", liked: bool | None = None) -> dict:
        return await rpc_playback.toggle_like_track(self, track_id, liked)

    toggle_like = toggle_like_track

    async def get_queue(self) -> dict:
        return await rpc_playback.get_queue(self)

    async def add_to_queue(self, uri: str, device_id: str = "") -> dict:
        return await rpc_playback.add_to_queue(self, uri, device_id)

    async def reorder_queue_track(
        self,
        from_index: int,
        to_index: int,
        upcoming_tracks: list[dict] | None = None,
    ) -> dict:
        return await rpc_playback.reorder_queue_track(self, from_index, to_index, upcoming_tracks)

    async def remove_queue_track(
        self,
        index: int,
        track_uri: str = "",
        uid: str = "",
        upcoming_tracks: list[dict] | None = None,
    ) -> dict:
        return await rpc_playback.remove_queue_track(self, index, track_uri, uid, upcoming_tracks)

    async def clear_queue(self) -> dict:
        return await rpc_playback.clear_queue(self)

    # ── Playlist / context-play callable methods ─────────────────

    async def get_playlists(self, offset: int = 0) -> dict:
        return await rpc_library.get_playlists(self, offset)

    async def get_playlist_tracks(
        self,
        playlist_id: str,
        offset: int = 0,
        fetch_all: bool = False,
        limit: int = 50,
    ) -> dict:
        return await rpc_library.get_playlist_tracks(self, playlist_id, offset, fetch_all, limit)

    async def add_track_to_playlist(self, playlist_id: str, track_uri: str) -> dict:
        return await rpc_library.add_track_to_playlist(self, playlist_id, track_uri)

    async def _sync_native_spotify_folders(self) -> list[dict]:
        return await rpc_library.sync_native_spotify_folders(self)

    async def get_playlist_folders(self) -> dict:
        return await rpc_library.get_playlist_folders(self)

    async def manage_playlist_folder(
        self,
        action: str,
        folder_id: str = "",
        name: str = "",
        playlist_id: str = "",
        folders: list | None = None,
    ) -> dict:
        return await rpc_library.manage_playlist_folder(self, action, folder_id, name, playlist_id, folders)

    async def set_native_playlist_mix(self, playlist_id: str, enabled: bool = True, play_now: bool = True) -> dict:
        return await rpc_library.set_native_playlist_mix(self, playlist_id, enabled, play_now)

    set_native_mix = set_native_playlist_mix

    # ── Official Spotify Client Remote & Sleep Timer ───────────

    def get_sleep_timer_status(self) -> dict:
        self._init_app_context()
        return self._sleep_timer_manager.get_status()

    async def set_sleep_timer(
        self,
        minutes: int | None = None,
        shutdown_on_finish: bool = False,
        end_of_track: bool = False,
    ) -> dict:
        self._init_app_context()
        return await self._sleep_timer_manager.set_timer(
            minutes=minutes,
            shutdown_on_finish=shutdown_on_finish,
            end_of_track=end_of_track,
        )

    async def _sleep_timer_worker(self):
        self._init_app_context()
        return await self._sleep_timer_manager._worker()

    async def get_feature_statuses(self) -> dict:
        """Return runtime status of all 12 optional subsystems."""
        self._init_app_context()
        return {"ok": True, "features": self._feature_registry.get_statuses()}

    async def set_feature_enabled(self, feature_id: str, enabled: bool) -> dict:
        """Toggle an optional subsystem kill-switch live at runtime."""
        self._init_app_context()
        return await self._feature_registry.set_enabled(feature_id, enabled)

    async def _apply_equalizer_preset(self, preset: str) -> dict:
        return await volume.apply_equalizer_preset(self, preset)

    async def set_eq_bands(self, bands: list[float]) -> dict:
        """Update 10-band custom equalizer gains with live PipeWire updates."""
        validated, err = _validate_eq_bands(bands)
        if err is not None or validated is None:
            return {"ok": False, "error": err or "Invalid bands"}
        try:
            eq_mgr = getattr(self, "_equalizer_manager", None)
            if eq_mgr is None:
                return {"ok": False, "error": "EqualizerManager not initialized"}
            return await eq_mgr.set_bands(validated)
        except Exception as e:
            decky.logger.error("Failed to set EQ bands: %s", e)
            return {"ok": False, "error": str(e)}

    async def preview_eq_bands(self, bands: list[float]) -> dict:
        """Preview 10-band equalizer gains live without overwriting persistent settings."""
        validated, err = _validate_eq_bands(bands)
        if err is not None or validated is None:
            return {"ok": False, "error": err or "Invalid bands"}
        try:
            eq_mgr = getattr(self, "_equalizer_manager", None)
            if eq_mgr is None:
                return {"ok": False, "error": "EqualizerManager not initialized"}
            return await eq_mgr.preview_bands(validated)
        except Exception as e:
            decky.logger.error("Failed to preview EQ bands: %s", e)
            return {"ok": False, "error": str(e)}

    async def clear_eq_preview(self) -> dict:
        """Clear live modal EQ preview and restore active ephemeral or global preset."""
        try:
            eq_mgr = getattr(self, "_equalizer_manager", None)
            if eq_mgr is None:
                return {"ok": False, "error": "EqualizerManager not initialized"}
            return await eq_mgr.clear_preview()
        except Exception as e:
            decky.logger.error("Failed to clear EQ preview: %s", e)
            return {"ok": False, "error": str(e)}

    async def get_spotify_client_auth_status(self) -> dict:
        return await system.get_client_auth_status()

    async def get_client_window_status(self) -> dict:
        return await system.get_client_auth_status()

    async def create_playlist(self, name: str, public: bool = False, description: str = "") -> dict:
        return await rpc_library.create_playlist(self, name, public, description)

    async def update_playlist_details(self, playlist_id: str, name: str, description: str = "") -> dict:
        return await rpc_library.update_playlist_details(self, playlist_id, name, description)

    async def delete_playlist(self, playlist_id: str) -> dict:
        return await rpc_library.delete_playlist(self, playlist_id)

    async def reorder_playlist_tracks(
        self,
        playlist_id: str,
        from_index: int,
        to_index: int,
        range_length: int = 1,
        snapshot_id: str = "",
        uid: str = "",
        target_uid: str = "",
    ) -> dict:
        return await rpc_library.reorder_playlist_tracks(
            self, playlist_id, from_index, to_index, range_length, snapshot_id, uid, target_uid
        )

    async def remove_track_from_playlist(
        self,
        playlist_id: str,
        track_uri: str,
        position: int | None = None,
        uid: str = "",
    ) -> dict:
        return await rpc_library.remove_track_from_playlist(self, playlist_id, track_uri, position, uid)

    async def get_audio_sinks(self) -> dict:
        return await volume.get_audio_sinks(plugin=self)

    async def set_audio_sink(self, sink_name: str) -> dict:
        return await volume.set_audio_sink(sink_name, plugin=self)

    async def get_resilience_status(self) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        return self._bookmark_manager.get_status_dict(self)

    async def restore_bookmark(self) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        return await self._bookmark_manager.restore_held_bookmark()

    async def dismiss_bookmark(self) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        return await self._bookmark_manager.dismiss_held_bookmark()

    async def get_mpris_status(self) -> dict:
        if not getattr(self, "_mpris_bridge", None):
            self._mpris_bridge = mpris.MprisBridge(self)
        return self._mpris_bridge.get_status_dict()

    async def get_liked_tracks(self, offset: int = 0, fetch_all: bool = True) -> dict:
        return await rpc_library.get_liked_tracks(self, offset, fetch_all)

    async def get_saved_episodes(self, offset: int = 0) -> dict:
        return await rpc_library.get_saved_episodes(self, offset)

    async def get_saved_shows(self, offset: int = 0) -> dict:
        return await rpc_library.get_saved_shows(self, offset)

    async def get_show_episodes(self, show_id: str, offset: int = 0) -> dict:
        return await rpc_library.get_show_episodes(self, show_id, offset)

    async def get_saved_albums(self, offset: int = 0) -> dict:
        return await rpc_library.get_saved_albums(self, offset)

    async def get_album_tracks(self, album_id: str, offset: int = 0) -> dict:
        return await rpc_library.get_album_tracks(self, album_id, offset)

    async def get_followed_artists(self) -> dict:
        return await rpc_library.get_followed_artists(self)

    async def get_artist_albums(self, artist_id: str, offset: int = 0) -> dict:
        return await rpc_library.get_artist_albums(self, artist_id, offset)

    async def get_artist_top_tracks(self, artist_id: str) -> dict:
        return await rpc_library.get_artist_top_tracks(self, artist_id)

    async def get_artist_info(self, artist_id: str) -> dict:
        return await rpc_library.get_artist_info(self, artist_id)

    async def get_artist_all_tracks(
        self, artist_id: str, album_offset: int = 0, album_limit: int = 3
    ) -> dict:
        return await rpc_library.get_artist_all_tracks(self, artist_id, album_offset, album_limit)

    async def get_recently_played(self, limit: int = 30) -> dict:
        return await rpc_library.get_recently_played(self, limit)

    async def get_discovery_feed(
        self,
        time_range: str = "medium_term",
        force_refresh: bool = False,
    ) -> dict:
        return await rpc_library.get_discovery_feed(self, time_range, force_refresh)

    async def get_search_browse_categories(self) -> dict:
        return await rpc_library.get_search_browse_categories(self)

    async def get_browse_category_playlists(
        self, category_id: str, category_name: str = ""
    ) -> dict:
        return await rpc_library.get_browse_category_playlists(
            self, category_id, category_name
        )

    async def get_listening_stats(self, time_range: str = "all_time") -> dict:
        tracker = getattr(self, "_stats_tracker", None)
        if tracker is None:
            return {"ok": False, "error": "Stats tracker not initialized"}

        def _run():
            games = vdf_parser.get_installed_games()
            catalog = {
                str(g["app_id"]): g
                for g in (games or [])
                if isinstance(g, dict) and g.get("app_id") is not None
            }
            return tracker.get_stats(time_range=time_range, game_catalog=catalog)

        try:
            return await _exec(_run)
        except Exception as e:
            decky.logger.error("get_listening_stats failed: %s", e)
            return {"ok": False, "error": str(e)}

    async def reset_listening_stats(self) -> dict:
        tracker = getattr(self, "_stats_tracker", None)
        if tracker is None:
            return {"ok": False, "error": "Stats tracker not initialized"}
        try:
            return await _exec(tracker.reset)
        except Exception as e:
            decky.logger.error("reset_listening_stats failed: %s", e)
            return {"ok": False, "error": str(e)}

    async def create_profile_backup(self) -> dict:
        mgr = getattr(self, "_backup_manager", None)
        if mgr is None:
            return {"ok": False, "error": "Backup manager not initialized"}
        ver = str(getattr(decky, "DECKY_PLUGIN_VERSION", "") or "")

        def _run():
            offsets = lyrics_offsets.load_track_offsets()
            return mgr.create_backup(
                self._settings,
                lyrics_offsets=offsets,
                deckify_version=ver,
            )

        try:
            return await _exec(_run)
        except Exception as e:
            decky.logger.error("create_profile_backup failed: %s", e)
            return {"ok": False, "error": str(e)}

    async def list_profile_backups(self) -> dict:
        mgr = getattr(self, "_backup_manager", None)
        if mgr is None:
            return {"ok": False, "error": "Backup manager not initialized", "backups": []}
        try:
            backups = await _exec(mgr.list_backups)
            return {"ok": True, "backups": backups}
        except Exception as e:
            decky.logger.error("list_profile_backups failed: %s", e)
            return {"ok": False, "error": str(e), "backups": []}

    async def restore_profile_backup(self, filename: str, mode: str = "replace") -> dict:
        mgr = getattr(self, "_backup_manager", None)
        if mgr is None:
            return {"ok": False, "error": "Backup manager not initialized"}

        def _run():
            cur_offsets = lyrics_offsets.load_track_offsets()
            res = mgr.restore_backup(
                filename,
                self._settings,
                mode=mode,
                current_offsets=cur_offsets,
            )
            if res.get("ok"):
                _save_settings(res["settings"])
                with lyrics_offsets._OFFSETS_LOCK:
                    backup._write_json_0600(
                        lyrics_offsets.LYRICS_OFFSETS_FILE,
                        res["lyrics_offsets"],
                    )
            return res

        try:
            res = await _exec(_run)
        except Exception as e:
            decky.logger.error("restore_profile_backup failed: %s", e)
            return {"ok": False, "error": str(e)}

        if not res.get("ok"):
            return res

        self._settings = res["settings"]
        sm = getattr(self, "_soundtrack_manager", None)
        eq_mgr = getattr(self, "_equalizer_manager", None)
        if eq_mgr is not None and not (sm and getattr(sm, "_active_game_app_id", None)):
            try:
                await eq_mgr.apply_preset(self._settings.get("eq_preset", "flat"))
            except Exception as e:
                decky.logger.warning("Re-apply EQ after backup restore failed: %s", e)

        try:
            if getattr(self, "_input_watcher", None):
                self._input_watcher.set_enabled(bool(self._settings.get("gamepad_chords_enabled", True)))
            if getattr(self, "_bookmark_manager", None):
                self._bookmark_manager.set_auto_travel_mode_enabled(
                    bool(self._settings.get("travel_mode_auto_enabled", True))
                )
            if getattr(self, "_dock_switcher", None):
                await self._dock_switcher.on_settings_changed(
                    "dock_auto_switch_enabled",
                    self._settings.get("dock_auto_switch_enabled"),
                )
            if getattr(self, "_mpris_bridge", None):
                await self._mpris_bridge.on_settings_changed(
                    "mpris_enabled",
                    self._settings.get("mpris_enabled"),
                )
            if getattr(self, "_power_governor", None):
                asyncio.create_task(self._power_governor.evaluate_now())
            if getattr(self, "_spectrum_analyzer", None):
                await self._spectrum_analyzer.evaluate_state()
        except Exception as e:
            decky.logger.warning("Re-sync runtime managers after backup restore failed: %s", e)

        public_settings = self._public_settings_payload()
        try:
            await decky.emit("settings_changed", public_settings)
        except Exception:
            pass
        return {
            "ok": True,
            "mode": res.get("mode", mode),
            "warnings": res.get("warnings", []),
        }

    async def delete_profile_backup(self, filename: str) -> dict:
        mgr = getattr(self, "_backup_manager", None)
        if mgr is None:
            return {"ok": False, "error": "Backup manager not initialized"}
        try:
            return await _exec(mgr.delete_backup, filename)
        except Exception as e:
            decky.logger.error("delete_profile_backup failed: %s", e)
            return {"ok": False, "error": str(e)}

    async def search_spotify(
        self,
        query: str,
        types: str = "track,artist,album,playlist",
        limit: int = 50,
        offset: int = 0,
    ) -> dict:
        return await rpc_library.search_spotify(self, query, types, limit, offset)

    async def get_track_recommendations(self, seed_track_id: str, limit: int = 25) -> dict:
        return await rpc_library.get_track_recommendations(self, seed_track_id, limit)

    async def start_radio(
        self,
        seed_type: str,
        seed_id: str,
        seed_uri: str = "",
        seed_name: str = "",
        artist_name: str = "",
    ) -> dict:
        return await rpc_playback.start_radio(
            self, seed_type, seed_id, seed_uri, seed_name, artist_name
        )

    async def get_lyrics(
        self,
        track_name: str,
        artist_name: str,
        duration_sec: int = 0,
        provider_offset: int = 0,
        track_id: str = "",
        force_refresh: bool = False,
    ) -> dict:
        return await rpc_library.get_lyrics(
            self,
            track_name,
            artist_name,
            duration_sec,
            provider_offset,
            track_id,
            force_refresh,
        )

    async def get_track_lyrics_offset(self, track_id: str) -> dict:
        if not isinstance(track_id, str) or not track_id.strip():
            return {"ok": False, "error": "track_id is required", "offset_ms": 0}
        tid = track_id.strip()
        try:
            offset_ms = await _exec(lyrics_offsets.get_track_offset, tid)
            return {"ok": True, "track_id": tid, "offset_ms": offset_ms}
        except Exception as e:
            decky.logger.warning("get_track_lyrics_offset failed: %s", e)
            return {"ok": False, "error": str(e), "offset_ms": 0}

    async def set_track_lyrics_offset(self, track_id: str, offset_ms: int) -> dict:
        if not isinstance(track_id, str) or not track_id.strip():
            return {"ok": False, "error": "track_id is required"}
        if isinstance(offset_ms, bool):
            return {"ok": False, "error": "offset_ms must be an integer"}
        tid = track_id.strip()
        try:
            clamped = await _exec(lyrics_offsets.set_track_offset, tid, int(offset_ms))
            try:
                await decky.emit("lyrics_offset_changed", {"track_id": tid, "offset_ms": clamped})
            except Exception:
                pass
            return {"ok": True, "track_id": tid, "offset_ms": clamped}
        except Exception as e:
            decky.logger.warning("set_track_lyrics_offset failed: %s", e)
            return {"ok": False, "error": str(e)}

    async def clear_lyrics_cache(self) -> dict:
        try:
            await _exec(_clear_lyrics_cache)
            return {"ok": True}
        except Exception as e:
            decky.logger.warning("clear_lyrics_cache failed: %s", e)
            return {"ok": False, "error": str(e)}

    async def get_image(self, url: str) -> dict:
        return await rpc_library.get_image(url)

    async def shutdown_system(self) -> dict:
        return await system.shutdown_system()

    async def play_tracks(
        self,
        context_uri: str | None = None,
        offset_uri: str | None = None,
        uris: list | None = None,
        position: int = 0,
        position_ms: int | None = None,
    ) -> dict:
        return await rpc_playback.play_tracks(self, context_uri, offset_uri, uris, position, position_ms)

    play_track = play_tracks

    async def get_devices(self) -> dict:
        return await rpc_playback.get_devices(self)

    async def transfer_playback(self, device_id: str) -> dict:
        return await rpc_playback.transfer_playback(self, device_id)

    async def pull_playback_to_deck(self) -> dict:
        return await rpc_playback.pull_playback_to_deck(self)

    async def set_device_volume(self, device_id: str, volume_percent: int) -> dict:
        return await volume.set_device_volume(self, device_id, volume_percent)

    async def quick_play_pinned(self, uri: str, item_type: str = "playlist") -> dict:
        return await rpc_playback.quick_play_pinned(self, uri, item_type)

    async def play_ai_dj(self, uri: str = "spotify:playlist:37i9dQZF1EYkqdzj48dyYq") -> dict:
        return await rpc_playback.play_ai_dj(self, uri)

    # ── Phase 28: Offline Downloads, Travel Mode & Spotify Jam ─────

    def _get_offline_storage_path(self) -> str:
        settings = getattr(self, "_settings", {}) or {}
        path = str(settings.get("offline_storage_path") or "").strip()
        return path or common.SPOTIFY_CLIENT_CACHE_DIR

    def _get_offline_min_free_gb(self) -> float:
        settings = getattr(self, "_settings", {}) or {}
        return common.clamp_offline_min_free_gb(settings.get("offline_min_free_gb", 3.0))

    @staticmethod
    def _is_cdp_not_ready_error(res: dict | None) -> bool:
        if not isinstance(res, dict):
            return True
        if res.get("ok"):
            return False
        err = str(res.get("error") or "").lower()
        return any(
            tok in err
            for tok in (
                "connect",
                "not ready",
                "registry",
                "no result",
                "refused",
                "timed out",
                "timeout",
                "socket",
                "websocket",
                "urlopen",
                "target",
            )
        )

    async def toggle_offline_download(
        self, uri: str, download: bool = True, item_meta: dict | None = None
    ) -> dict:
        storage_path = self._get_offline_storage_path()
        min_free_gb = self._get_offline_min_free_gb()
        if download:
            guard = await _exec(common.check_disk_guardrail, storage_path, min_free_gb)
            if not guard.get("allowed", False):
                return {
                    "success": False,
                    "ok": False,
                    "low_disk_space": True,
                    **guard,
                    "error": (
                        f"Low disk space ({guard.get('free_gb')} GB free < "
                        f"{guard.get('min_free_gb')} GB minimum)"
                    ),
                }
        res = await _exec(
            cdp_bridge.cdp_set_offline_download,
            uri,
            bool(download),
            item_meta,
            storage_path=storage_path,
            min_free_gb=min_free_gb,
        )
        if (
            self._settings.get("audio_backend") == "spotify_client"
            and self._is_cdp_not_ready_error(res)
        ):
            await _exec(cdp_bridge.wait_for_cdp_ready, timeout=6.0)
            res = await _exec(
                cdp_bridge.cdp_set_offline_download,
                uri,
                bool(download),
                item_meta,
                storage_path=storage_path,
                min_free_gb=min_free_gb,
            )
        if not isinstance(res, dict):
            return {"success": False, "ok": False, "error": "Invalid offline download response"}
        return {**res, "success": bool(res.get("ok", False))}

    async def get_offline_status(self, uris: list[str] | None = None) -> dict:
        storage_path = self._get_offline_storage_path()
        min_free_gb = self._get_offline_min_free_gb()
        status_res = await _exec(cdp_bridge.cdp_get_offline_status, uris)
        guard = await _exec(common.check_disk_guardrail, storage_path, min_free_gb)
        items = status_res.get("items") if isinstance(status_res, dict) else {}
        if not isinstance(items, dict):
            items = {}
        low_space = not guard.get("allowed", True)
        if low_space:
            downloading_uris = [
                str(entry.get("uri") or k)
                for k, entry in items.items()
                if isinstance(entry, dict) and entry.get("offline_state") == "downloading"
            ]
            if downloading_uris:
                for dl_uri in downloading_uris:
                    await _exec(cdp_bridge.cdp_set_offline_download, dl_uri, False)
                    if dl_uri in items and isinstance(items[dl_uri], dict):
                        items[dl_uri]["offline_state"] = "paused_low_space"
                await decky.emit("low_disk_space", guard)
        return {
            **(status_res if isinstance(status_res, dict) else {"ok": True}),
            "items": items,
            "disk": guard,
            "low_disk_space": low_space,
        }

    async def get_offline_downloads_list(self) -> dict:
        storage_path = self._get_offline_storage_path()
        min_free_gb = self._get_offline_min_free_gb()
        items = await _exec(cdp_bridge.cdp_get_offline_downloads_list)
        disk = await _exec(common.check_disk_guardrail, storage_path, min_free_gb)
        return {"ok": True, "items": items if isinstance(items, list) else [], "disk": disk}

    async def remove_all_offline_downloads(self) -> dict:
        res = await _exec(cdp_bridge.cdp_remove_all_offline_downloads)
        if not isinstance(res, dict):
            return {"success": False, "ok": False, "error": "Invalid response"}
        return {**res, "success": bool(res.get("ok", False))}

    async def set_offline_storage_path(self, path: str) -> dict:
        res = await _exec(engine.configure_offline_storage_path, path)
        if not isinstance(res, dict):
            return {"success": False, "ok": False, "error": "Invalid storage path response"}
        if res.get("success"):
            resolved = str(res.get("path") or path)
            self._settings["offline_storage_path"] = resolved
            _save_settings(self._settings)
            disk = await _exec(
                common.check_disk_guardrail, resolved, self._get_offline_min_free_gb()
            )
            return {**res, "ok": True, "disk": disk}
        return {**res, "ok": False}

    async def set_travel_mode(
        self, enabled: bool, manual: bool = True, auto_enabled: bool | None = None
    ) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        prev_state = self._bookmark_manager.get_travel_mode_state()
        manual_notified = False
        if auto_enabled is not None:
            self._bookmark_manager.set_auto_travel_mode_enabled(bool(auto_enabled))
        if manual:
            manual_notified = (
                prev_state.get("travel_mode_enabled"),
                prev_state.get("travel_mode_manual"),
            ) != (bool(enabled), bool(enabled))
            self._bookmark_manager.set_manual_travel_mode(bool(enabled))
        else:
            self._bookmark_manager.travel_mode_enabled = bool(enabled)
            self._bookmark_manager.travel_mode_manual = False
        state = self._bookmark_manager.get_travel_mode_state()
        self._settings["travel_mode_enabled"] = bool(state.get("travel_mode_enabled", False))
        self._settings["travel_mode_manual"] = bool(state.get("travel_mode_manual", False))
        self._settings["travel_mode_auto_enabled"] = bool(
            state.get("travel_mode_auto_enabled", True)
        )
        _save_settings(self._settings)
        if manual_notified:
            await asyncio.sleep(0)
        elif state != prev_state:
            await decky.emit("travel_mode_changed", state)
        return {"ok": True, "success": True, **state}

    async def start_spotify_jam(self) -> dict:
        res = await _exec(cdp_bridge.cdp_start_spotify_jam)
        if (
            self._settings.get("audio_backend") == "spotify_client"
            and self._is_cdp_not_ready_error(res)
        ):
            await _exec(cdp_bridge.wait_for_cdp_ready, timeout=6.0)
            res = await _exec(cdp_bridge.cdp_start_spotify_jam)
        if not isinstance(res, dict):
            return {"success": False, "ok": False, "error": "Invalid Jam response"}
        if res.get("ok"):
            self._jam_session = {k: v for k, v in res.items() if k != "ok"}
        return {**res, "success": bool(res.get("ok", False))}

    async def get_jam_status(self) -> dict:
        res = await _exec(cdp_bridge.cdp_get_jam_status)
        if not isinstance(res, dict):
            return {"success": False, "ok": False, "error": "Invalid Jam status response"}
        if res.get("ok"):
            self._jam_session = {k: v for k, v in res.items() if k != "ok"}
        return {**res, "success": bool(res.get("ok", False))}

    async def end_spotify_jam(self) -> dict:
        res = await _exec(cdp_bridge.cdp_end_spotify_jam)
        if not isinstance(res, dict):
            return {"success": False, "ok": False, "error": "Invalid Jam end response"}
        if res.get("ok"):
            self._jam_session = {"active": False}
        return {**res, "success": bool(res.get("ok", False))}

    # ── OAuth callable methods ─────────────────────────────────

    async def start_oauth(self) -> dict:
        await self._stop_oauth_server()

        ssl_ctx, ssl_err = _ensure_ssl_cert()
        if not ssl_ctx:
            return {"ok": False, "error": f"Failed to create SSL certificate: {ssl_err}"}

        mdns_host = _get_mdns_host()
        base_url = f"https://{mdns_host}:{OAUTH_SERVER_PORT}"
        self._oauth_redirect_uri = f"{base_url}/callback"

        try:
            self._oauth_server = await asyncio.start_server(
                self._handle_oauth_connection, "0.0.0.0", OAUTH_SERVER_PORT,
                ssl=ssl_ctx,
            )
        except OSError as e:
            return {"ok": False, "error": f"Cannot start OAuth server: {e}"}

        decky.logger.info("OAuth started, landing URL: %s", base_url)
        return {"ok": True, "landing_url": base_url}

    async def get_auth_status(self) -> dict:
        if self._access_token and self._refresh_token:
            saved_version = self._settings.get("scopes_version", 0)
            needs_reauth = saved_version < CURRENT_SCOPES_VERSION
            return {"authenticated": True, "needs_reauth": needs_reauth}
        return {"authenticated": False, "needs_reauth": False}

    async def logout_spotify(self) -> dict:
        await self._stop_api_poll()
        self._access_token = None
        self._refresh_token = None
        self._token_expires_at = 0
        self._poll_play_state = None
        self._poll_track_id = None
        self._poll_volume = None
        self._active_device = None
        self._settings["spotify_client_id"] = ""
        for key in ("access_token", "refresh_token", "token_expires_at"):
            self._settings.pop(key, None)
        _save_settings(self._settings)
        decky.logger.info("Spotify logged out, tokens and client_id cleared")
        return {"ok": True}


    # ── Internal helpers ───────────────────────────────────────

    async def _kill_spotify_client(self):
        """Cleanly terminate the Official Spotify Client Flatpak and its virtual KWin display."""
        sp_proc = self._spotify_client_process
        self._spotify_client_process = None
        if sp_proc and sp_proc.poll() is None:
            decky.logger.info("Stopping Official Spotify Client pid=%d", sp_proc.pid)
            try:
                sp_proc.terminate()
                sp_proc.wait(timeout=3)
            except Exception:
                try:
                    sp_proc.kill()
                except Exception:  # pragma: no cover
                    pass
        try:
            cmd, env = _build_deck_command(["flatpak", "kill", SPOTIFY_FLATPAK_ID])
            await _exec(lambda: subprocess.run(cmd, env=env, capture_output=True), timeout=4)
        except Exception:
            pass

        kw_proc = self._kwin_process
        self._kwin_process = None
        self._virtual_display = None
        if kw_proc and kw_proc.poll() is None:
            try:
                kw_proc.terminate()
                kw_proc.wait(timeout=3)
            except Exception:
                try:
                    kw_proc.kill()
                except Exception:
                    pass

    async def _kill_librespot(self):
        proc = self._process
        if proc is None:
            return
        self._process = None

        if proc.poll() is not None:
            self._clear_pid()
            return

        decky.logger.info("Stopping librespot pid=%d", proc.pid)
        try:
            proc.terminate()
        except ProcessLookupError:
            self._clear_pid()
            return

        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            decky.logger.warning("librespot did not exit, sending SIGKILL")
            try:
                proc.kill()
            except ProcessLookupError:
                pass
            proc.wait(timeout=3)
        self._clear_pid()

    def _kill_stale_librespot(self):
        """Kill orphan librespot left by a previous plugin instance via PID file."""
        try:
            with open(LIBRESPOT_PID_FILE, "r") as f:
                old_pid = int(f.read().strip())
        except (FileNotFoundError, ValueError):
            return
        try:
            os.kill(old_pid, 0)  # check alive
        except (ProcessLookupError, OSError):
            self._clear_pid()
            return
        decky.logger.info("Killing stale librespot pid=%d", old_pid)
        try:
            os.kill(old_pid, 15)  # SIGTERM
        except ProcessLookupError:
            pass
        self._clear_pid()

    @staticmethod
    def _write_pid(pid: int):
        os.makedirs(os.path.dirname(LIBRESPOT_PID_FILE), exist_ok=True)
        with open(LIBRESPOT_PID_FILE, "w") as f:
            f.write(str(pid))

    @staticmethod
    def _clear_pid():
        try:
            os.remove(LIBRESPOT_PID_FILE)
        except FileNotFoundError:
            pass

    def _start_monitor(self):
        if self._monitor_task and not self._monitor_task.done():
            return
        self._monitor_task = asyncio.get_event_loop().create_task(
            self._monitor_process()
        )

    def _start_api_poll(self):
        if self._api_poll_task and not self._api_poll_task.done():
            return
        self._api_poll_task = asyncio.get_event_loop().create_task(
            self._poll_api_loop()
        )

    async def _stop_api_poll(self):
        task = self._api_poll_task
        if task and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        self._api_poll_task = None

    async def _stop_monitor(self):
        task = self._monitor_task
        if task and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        self._monitor_task = None

    # ── OAuth / Spotify API helpers ──────────────────────────

    async def _handle_oauth_connection(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        try:
            data = await asyncio.wait_for(reader.read(4096), timeout=10)
            if not data:
                writer.close()
                return

            request_line = data.decode("utf-8", errors="replace").split("\r\n")[0]
            parts = request_line.split(" ")
            if len(parts) < 2:
                await self._send_http_response(writer, 400, "Bad request")
                return

            path = parts[1]
            parsed = urllib.parse.urlparse(path)

            # Ignore favicon and other irrelevant requests
            if parsed.path == "/favicon.ico":
                await self._send_http_response(writer, 404, "Not found")
                return

            if parsed.path == "/callback":
                await self._handle_oauth_callback(parsed.query, writer)
            elif parsed.path == "/auth":
                await self._handle_auth_redirect(parsed.query, writer)
            else:
                await self._send_landing_page(writer)
        except asyncio.TimeoutError:
            decky.logger.debug("OAuth connection timed out (no data received)")
            try:
                writer.close()
            except Exception:
                pass
        except Exception as e:
            decky.logger.error("OAuth connection error [%s]: %s", type(e).__name__, e)
            try:
                await self._send_http_response(writer, 500, f"Error: {e}")
            except Exception:
                pass

    async def _handle_oauth_callback(self, query: str, writer: asyncio.StreamWriter):
        try:
            qs = urllib.parse.parse_qs(query)
            code = qs.get("code", [None])[0]
            if not code:
                await self._send_http_response(writer, 400, "Missing code parameter.")
                return
            if self._oauth_state is not None:
                req_state = qs.get("state", [""])[0]
                if not req_state or not secrets.compare_digest(req_state, self._oauth_state):
                    await self._send_http_response(writer, 400, "Invalid OAuth state parameter.")
                    return
                self._oauth_state = None

            client_id = self._settings.get("spotify_client_id", "").strip()
            token_data = await _exec(_spotify_token_request, {
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": self._oauth_redirect_uri,
                "client_id": client_id,
                "code_verifier": self._pkce_verifier,
            })

            self._access_token = token_data["access_token"]
            self._refresh_token = token_data.get("refresh_token")
            self._token_expires_at = time.time() + token_data.get("expires_in", 3600) - 60
            self._token_retry_at = 0
            self._settings["access_token"] = self._access_token
            self._settings["refresh_token"] = self._refresh_token
            self._settings["token_expires_at"] = self._token_expires_at
            self._settings["scopes_version"] = CURRENT_SCOPES_VERSION
            _save_settings(self._settings)

            html = (
                '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
                '<title>Deckify</title></head>'
                '<body style="background:#121212;color:#fff;display:flex;justify-content:center;'
                'align-items:center;min-height:100vh;margin:0;font-family:-apple-system,sans-serif">'
                '<div style="text-align:center">'
                '<h2 style="color:#1DB954">Authorization Successful</h2>'
                '<p style="color:#b3b3b3">You can close this page and return to your Steam Deck.</p>'
                '</div></body></html>'
            )
            await self._send_html(writer, 200, html)
            self._start_api_poll()
            await decky.emit("oauth_complete", {"authenticated": True})
            decky.logger.info("OAuth complete, tokens saved")
        except Exception as e:
            decky.logger.error("OAuth callback error: %s", e)
            await self._send_http_response(writer, 500, f"Error: {e}")
        finally:
            await self._stop_oauth_server()

    async def _send_landing_page(self, writer: asyncio.StreamWriter):
        client_id = self._settings.get("spotify_client_id", "").strip()
        redirect_uri = self._oauth_redirect_uri or ""
        html = (
            '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<title>Deckify - Spotify Login</title></head>'
            '<body style="background:#121212;color:#fff;display:flex;justify-content:center;'
            'align-items:center;min-height:100vh;margin:0;font-family:-apple-system,sans-serif">'
            '<div style="text-align:center;padding:24px;max-width:400px">'
            '<h1 style="font-size:28px;margin-bottom:8px">Deckify</h1>'
            '<p style="color:#b3b3b3;margin-bottom:24px">Connect your Spotify account to your Steam Deck</p>'
            '<form action="/auth" method="get" style="text-align:left">'
            '<label style="display:block;color:#b3b3b3;font-size:14px;margin-bottom:6px">Spotify Client ID</label>'
            f'<input name="client_id" type="text" required value="{escape(client_id, quote=True)}"'
            ' placeholder="e.g. a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4"'
            ' style="width:100%;padding:12px;border:1px solid #333;border-radius:8px;'
            'background:#1a1a1a;color:#fff;font-size:14px;box-sizing:border-box;margin-bottom:16px">'
            '<p style="color:#666;font-size:12px;margin:0 0 16px">'
            'Redirect URI for your Spotify App settings:<br>'
            f'<code style="color:#999;word-break:break-all">{escape(redirect_uri)}</code></p>'
            '<button type="submit" style="width:100%;padding:14px;border:none;border-radius:24px;'
            'background:#1DB954;color:#fff;font-size:16px;font-weight:600;cursor:pointer">Continue</button>'
            '</form>'
            '<p style="color:#666;font-size:11px;margin-top:24px">'
            'Create an app at <span style="color:#999">developer.spotify.com</span></p>'
            '</div></body></html>'
        )
        await self._send_html(writer, 200, html)

    async def _handle_auth_redirect(self, query: str, writer: asyncio.StreamWriter):
        qs = urllib.parse.parse_qs(query)
        client_id = (qs.get("client_id", [""])[0]).strip()
        if not client_id or not re.fullmatch(r"[A-Za-z0-9_-]{4,64}", client_id):
            await self._send_http_response(writer, 400, "Missing client_id")
            return
        if self._oauth_state is not None:
            await self._send_http_response(writer, 409, "OAuth flow already in progress")
            return
        self._settings["spotify_client_id"] = client_id
        _save_settings(self._settings)
        decky.logger.info("Client ID saved from web form")
        await self._redirect_to_spotify(client_id, writer)

    async def _redirect_to_spotify(self, client_id: str, writer: asyncio.StreamWriter):
        verifier, challenge = _generate_pkce_pair()
        state = secrets.token_urlsafe(24)
        self._pkce_verifier = verifier
        self._oauth_state = state
        params = urllib.parse.urlencode({
            "client_id": client_id,
            "response_type": "code",
            "redirect_uri": self._oauth_redirect_uri,
            "scope": SPOTIFY_SCOPES,
            "code_challenge_method": "S256",
            "code_challenge": challenge,
            "state": state,
        })
        auth_url = f"{SPOTIFY_AUTH_URL}?{params}"
        header = f"HTTP/1.1 302 Found\r\nLocation: {auth_url}\r\nConnection: close\r\n\r\n"
        writer.write(header.encode("utf-8"))
        await writer.drain()
        writer.close()

    async def _send_html(self, writer: asyncio.StreamWriter, status: int, html: str):
        reason = {200: "OK", 400: "Bad Request", 500: "Internal Server Error"}.get(status, "OK")
        encoded = html.encode("utf-8")
        header = (
            f"HTTP/1.1 {status} {reason}\r\n"
            f"Content-Type: text/html; charset=utf-8\r\n"
            f"Content-Length: {len(encoded)}\r\n"
            f"Connection: close\r\n\r\n"
        )
        writer.write(header.encode("utf-8") + encoded)
        await writer.drain()
        writer.close()

    async def _send_http_response(self, writer: asyncio.StreamWriter, status: int, body: str):
        html = f"<html><body><h2>{body}</h2></body></html>"
        await self._send_html(writer, status, html)

    async def _stop_oauth_server(self):
        if self._oauth_server:
            self._oauth_server.close()
            await self._oauth_server.wait_closed()
            self._oauth_server = None
            decky.logger.info("OAuth callback server stopped")

    async def _ensure_token(self) -> str | None:
        if not self._access_token:
            return None
        if time.time() < self._token_expires_at:
            return self._access_token
        if not self._refresh_token:
            return None
        async with self._token_refresh_lock:
            # Double-check after acquiring lock — another coroutine may have refreshed
            if time.time() < self._token_expires_at:
                return self._access_token
            if not self._refresh_token or time.monotonic() < self._token_retry_at:
                return None
            try:
                client_id = self._settings.get("spotify_client_id", "").strip()
                token_data = await _exec(_spotify_token_request, {
                    "grant_type": "refresh_token",
                    "refresh_token": self._refresh_token,
                    "client_id": client_id,
                })
                self._access_token = token_data["access_token"]
                if "refresh_token" in token_data:
                    self._refresh_token = token_data["refresh_token"]
                self._token_expires_at = time.time() + token_data.get("expires_in", 3600) - 60
                self._settings["access_token"] = self._access_token
                self._settings["refresh_token"] = self._refresh_token
                self._settings["token_expires_at"] = self._token_expires_at
                _save_settings(self._settings)
                decky.logger.info("Token refreshed successfully")
                return self._access_token
            except urllib.error.HTTPError as e:
                self._token_retry_at = time.monotonic() + 30
                try:
                    error = json.loads(e.read()).get("error")
                except (ValueError, AttributeError, OSError):
                    error = None
                if e.code in (400, 401) and error in ("invalid_grant", "invalid_client"):
                    self._access_token = None
                    self._refresh_token = None
                    self._token_expires_at = 0
                    for key in ("access_token", "refresh_token", "token_expires_at"):
                        self._settings.pop(key, None)
                    _save_settings(self._settings)
                    decky.logger.warning("Spotify authorization expired (%s); reconnect required", error)
                    await decky.emit("auth_expired")
                else:
                    decky.logger.error("Token refresh failed: HTTP %s; retrying in 30s", e.code)
                return None
            except Exception as e:
                self._token_retry_at = time.monotonic() + 30
                decky.logger.error("Token refresh failed: %s", e)
                return None

    async def _maybe_trigger_local_crossfade(
        self,
        track_id: str,
        is_playing: bool,
        progress_ms: int,
        duration_ms: int,
    ) -> None:
        """No-op for librespot (single-stream); restore volume if crossfade_active is stale."""
        fader = getattr(self, "_volume_fader", None)
        if fader is None:
            return
        if getattr(fader, "_crossfade_active", False):
            self._crossfade_out_track_id = None
            await fader.trigger_crossfade_in(1.0)

    async def _poll_playback(self) -> bool:
        """Poll GET /me/player and emit events. Returns True if API call succeeded."""
        if is_rate_limit_breaker_open():
            return True

        prefetched_cdp_state = None
        if (
            self._is_spotify_client_running()
            and getattr(self, "_poll_play_state", None) != "playing"
        ):
            try:
                prefetched_cdp_state = await _exec(_cdp_get_player_state)
                if isinstance(prefetched_cdp_state, dict) and prefetched_cdp_state.get("ok"):
                    if not prefetched_cdp_state.get("is_playing") and not prefetched_cdp_state.get("is_dj_interlude"):
                        if getattr(self, "_stats_tracker", None):
                            await _exec(self._stats_tracker.on_playback_stopped)
                        return True
            except Exception as e:
                decky.logger.debug("cdp_get_player_state failed during idle poll: %s", e)

        token = await self._ensure_token()
        if not token:
            return True  # not a network issue

        try:
            data = await _exec(_spotify_api_request, "me/player", token, "GET", {"additional_types": "episode"})
        except SpotifyRateLimitError as e:
            decky.logger.debug("Poll playback skipped due to rate limit: %s", e)
            return True
        except urllib.error.HTTPError as e:
            if e.code == 401:
                self._token_expires_at = 0  # force refresh on next call
                return True
            decky.logger.warning("Poll playback API error: %s", e.code)
            return True  # API reachable, not a network issue
        except Exception as e:
            decky.logger.warning("Poll playback failed: %s", e)
            if getattr(self, "_bookmark_manager", None):
                await self._bookmark_manager.on_poll_network_result(False)
            return False

        if getattr(self, "_bookmark_manager", None):
            await self._bookmark_manager.on_poll_network_result(True)

        try:
            offline_cache = await _exec(cdp_bridge.load_offline_downloads_cache)
            if isinstance(offline_cache, dict) and any(
                isinstance(v, dict) and v.get("offline_state") == "downloading"
                for v in offline_cache.values()
            ):
                await self.get_offline_status()
        except Exception as e:
            decky.logger.debug("Active download disk check failed: %s", e)

        # 204 No Content → no active playback
        if data is None:
            self._ai_dj_active = False
            self._ai_dj_speaking = False
            fader = getattr(self, "_volume_fader", None)
            if fader is not None and getattr(fader, "_crossfade_active", False):
                self._crossfade_out_track_id = None
                await fader.trigger_crossfade_in(0.3)
            if self._poll_play_state is not None:
                self._poll_play_state = None
                self._poll_track_id = None
                if getattr(self, "_stats_tracker", None):
                    await _exec(self._stats_tracker.on_playback_stopped)
                event = {"event": "stopped"}
                self._last_event = event
                await decky.emit("librespot_event", event)
                if getattr(self, "_mpris_bridge", None):
                    await self._mpris_bridge.sync_from_plugin()
            return True

        ctx = data.get("context") or {}
        ctx_uri = ctx.get("uri", "") if isinstance(ctx, dict) else ""
        currently_playing_type = str(data.get("currently_playing_type") or "")
        is_playing = bool(data.get("is_playing", False))

        item = data.get("item")
        is_dj_ctx = bool("37i9dQZF1EYkqdzj48dyYq" in ctx_uri or ctx_uri.startswith("spotify:dj:"))
        item_name_norm = str(item.get("name") or "").strip().lower() if isinstance(item, dict) else ""
        has_valid_web_track = bool(
            isinstance(item, dict)
            and item.get("id")
            and currently_playing_type != "unknown"
            and item_name_norm not in ("", "dj", "dj x", "spotify ai dj")
        )
        is_dj_interlude_candidate = (
            item is None
            or (
                is_dj_ctx
                and (
                    currently_playing_type == "unknown"
                    or not item.get("id")
                    or item_name_norm in ("", "dj", "dj x", "spotify ai dj")
                )
            )
        )

        cdp_state = None
        cdp_dj_speaking = False
        cdp_ctx_uri = ""
        cdp_title = ""
        cdp_subtitle = ""
        cdp_image_url = ""
        cdp_track_uri = ""
        cdp_duration_ms = 0
        cdp_position_ms = 0
        if (
            self._is_spotify_client_running()
            and (not has_valid_web_track or not ctx_uri or prefetched_cdp_state is not None)
            and (
                getattr(self, "_ai_dj_active", False)
                or is_dj_ctx
                or currently_playing_type == "unknown"
                or item is None
            )
        ):
            try:
                cdp_state = prefetched_cdp_state if prefetched_cdp_state is not None else await _exec(_cdp_get_player_state)
                if isinstance(cdp_state, dict) and cdp_state.get("ok"):
                    cdp_ctx_uri = str(cdp_state.get("context_uri") or "")
                    cdp_dj_speaking = bool(cdp_state.get("is_dj_interlude"))
                    cdp_title = str(cdp_state.get("title") or cdp_state.get("track_name") or "").strip()
                    cdp_subtitle = str(cdp_state.get("subtitle") or "").strip()
                    cdp_image_url = str(cdp_state.get("image_url") or "").strip()
                    cdp_track_uri = str(cdp_state.get("track_uri") or "").strip()
                    cdp_duration_ms = max(0, int(cdp_state.get("duration_ms") or 0))
                    cdp_position_ms = max(0, int(cdp_state.get("position_ms") or 0))
                    if cdp_state.get("is_playing") is not None:
                        is_playing = bool(cdp_state.get("is_playing"))
            except Exception as e:
                decky.logger.debug("cdp_get_player_state failed during interlude poll: %s", e)

        is_dj_ctx = bool(
            "37i9dQZF1EYkqdzj48dyYq" in ctx_uri
            or ctx_uri.startswith("spotify:dj:")
            or "37i9dQZF1EYkqdzj48dyYq" in cdp_ctx_uri
            or cdp_ctx_uri.startswith("spotify:dj:")
            or (getattr(self, "_ai_dj_active", False) and not ctx_uri)
        )

        if is_dj_ctx and (cdp_dj_speaking or (not has_valid_web_track and is_dj_interlude_candidate and is_playing)):
            prev_active = bool(getattr(self, "_ai_dj_active", False))
            prev_speaking = bool(getattr(self, "_ai_dj_speaking", False))
            self._ai_dj_active = True
            self._ai_dj_speaking = True
            prev_play_state = self._poll_play_state
            self._poll_play_state = "playing" if is_playing else "paused"
            if prev_play_state != self._poll_play_state and getattr(self, "_spectrum_analyzer", None):
                await self._spectrum_analyzer.evaluate_state()
            self._poll_progress_ms = cdp_position_ms
            self._poll_duration_ms = cdp_duration_ms
            self._poll_updated_at = time.time()
            self._context_uri = ctx_uri or cdp_ctx_uri or getattr(self, "_context_uri", "")
            if not prev_active or not prev_speaking:
                await decky.emit("ai_dj_state", {
                    "ai_dj_active": True,
                    "ai_dj_speaking": True,
                    "context_uri": self._context_uri,
                })
            interlude_meta = {
                "name": cdp_title or "DJ X",
                "artist": cdp_subtitle or "Spotify AI DJ",
                "album": "AI DJ",
                "image_url": cdp_image_url,
                "track_id": cdp_track_uri or "ai_dj_interlude",
                "uri": cdp_track_uri,
                "duration_ms": cdp_duration_ms,
                "media_type": "dj_interlude",
            }
            if interlude_meta != getattr(self, "_track_meta", None):
                self._track_meta = interlude_meta
                self._current_track_id = interlude_meta["track_id"]
                self._poll_track_id = interlude_meta["track_id"]
                await decky.emit("track_metadata", interlude_meta)
                track_event = {
                    "event": "track_changed",
                    "track_id": interlude_meta["track_id"],
                }
                self._last_event = track_event
                await decky.emit("librespot_event", track_event)
            play_event = {
                "event": "playing" if is_playing else "paused",
                "track_id": interlude_meta["track_id"],
                "position_ms": cdp_position_ms,
                "duration_ms": cdp_duration_ms,
            }
            self._last_event = play_event
            await decky.emit("librespot_event", play_event)
            return True

        if item is None:
            if getattr(self, "_ai_dj_active", False) or getattr(self, "_ai_dj_speaking", False):
                self._ai_dj_active = False
                self._ai_dj_speaking = False
                await decky.emit("ai_dj_state", {
                    "ai_dj_active": False,
                    "ai_dj_speaking": False,
                    "context_uri": ctx_uri,
                })
            return True

        progress_ms = data.get("progress_ms", 0)
        track_id = item.get("id", "")
        duration_ms = item.get("duration_ms", 0)
        self._poll_progress_ms = int(progress_ms or 0)
        self._poll_duration_ms = int(duration_ms or 0)
        self._poll_updated_at = time.time()
        effective_ctx_uri = ctx_uri or cdp_ctx_uri
        self._context_uri = effective_ctx_uri
        prev_ai_dj_active = bool(getattr(self, "_ai_dj_active", False))
        prev_ai_dj_speaking = bool(getattr(self, "_ai_dj_speaking", False))
        if effective_ctx_uri:
            self._ai_dj_active = bool(
                "37i9dQZF1EYkqdzj48dyYq" in effective_ctx_uri
                or effective_ctx_uri.startswith("spotify:dj:")
            )
        else:
            self._ai_dj_active = prev_ai_dj_active
        self._ai_dj_speaking = bool(
            self._ai_dj_active
            and is_playing
            and (currently_playing_type == "unknown" or not track_id)
        )
        if self._ai_dj_active != prev_ai_dj_active or self._ai_dj_speaking != prev_ai_dj_speaking:
            await decky.emit("ai_dj_state", {
                "ai_dj_active": self._ai_dj_active,
                "ai_dj_speaking": self._ai_dj_speaking,
                "context_uri": self._context_uri,
            })

        shuffle_state = bool(data.get("shuffle_state", False))
        repeat_state = data.get("repeat_state", "off")
        if shuffle_state != self._shuffle_state or repeat_state != self._repeat_state:
            self._shuffle_state = shuffle_state
            self._repeat_state = repeat_state
            await decky.emit("playback_modes", {
                "shuffle_state": self._shuffle_state,
                "repeat_state": self._repeat_state,
            })

        if track_id != self._poll_track_id:
            prev_track_id = self._poll_track_id
            self._poll_track_id = track_id
            if prev_track_id and getattr(self, "_pending_queue_override", None):
                try:
                    await rpc_playback.flush_pending_queue_override(self, prev_track_id)
                except Exception as e:
                    decky.logger.warning("flush_pending_queue_override error: %s", e)
            media_type = item.get("type") or data.get("currently_playing_type") or "track"
            is_spoken = media_type in ("episode", "chapter", "audiobook") or str(
                item.get("uri", "")
            ).startswith(("spotify:episode:", "spotify:chapter:"))

            is_liked = False
            if track_id and not is_spoken:
                checked = await self._check_tracks_liked(token, [track_id])
                is_liked = bool(checked.get(track_id, False))
            self._is_liked = is_liked

            if is_spoken:
                show = item.get("show") or item.get("audiobook") or {}
                artist = show.get("name") or "Unknown"
                album_name = ""
                images = item.get("images") or show.get("images") or []
            else:
                album = item.get("album") or {}
                artist = ", ".join(a["name"] for a in item.get("artists", [])) or "Unknown"
                album_name = album.get("name", "")
                images = album.get("images") or []
            artwork_url = _image_url(images)
            artist_id = (item.get("artists") or [{}])[0].get("id", "") if not is_spoken else ""
            album_id = (item.get("album") or {}).get("id", "") if not is_spoken else ""
            meta = {
                "track_id": track_id,
                "id": track_id,
                "name": item.get("name", "Unknown"),
                "artist": artist,
                "album": album_name,
                "artist_id": artist_id,
                "album_id": album_id,
                "artwork_url": artwork_url,
                "image_url": artwork_url,
                "duration_ms": duration_ms,
                "uri": item.get("uri", ""),
                "is_liked": is_liked,
                "media_type": media_type,
            }
            self._track_meta = meta
            await decky.emit("track_metadata", meta)

            last_spoken = getattr(self, "_last_media_is_spoken", False)
            cur_speed = getattr(self, "_playback_speed", 1.0)
            if (last_spoken and not is_spoken) or (not is_spoken and cur_speed != 1.0):
                self._playback_speed = 1.0
                if self._settings.get("audio_backend") == "spotify_client":
                    try:
                        await _exec(_cdp_set_playback_speed, 1.0)
                    except Exception as e:
                        decky.logger.warning("Auto-reset playback speed failed: %s", e)
                await decky.emit("playback_speed_changed", {"speed": 1.0})
            elif is_spoken:
                try:
                    preferred = float(self._settings.get("preferred_podcast_speed", 1.0))
                except (TypeError, ValueError):
                    preferred = 1.0
                if preferred not in ALLOWED_PLAYBACK_SPEEDS:
                    preferred = 1.0
                if preferred != cur_speed or (not last_spoken and preferred != 1.0):
                    self._playback_speed = preferred
                    if self._settings.get("audio_backend") == "spotify_client":
                        try:
                            await _exec(_cdp_set_playback_speed, preferred)
                        except Exception as e:
                            decky.logger.warning("Restore podcast playback speed failed: %s", e)
                    await decky.emit("playback_speed_changed", {"speed": preferred})
            self._last_media_is_spoken = is_spoken

        new_state = "playing" if is_playing else "paused"
        if is_playing:
            # Always emit playing with latest position so frontend re-anchors
            event = {
                "event": "playing",
                "track_id": track_id,
                "position_ms": progress_ms,
                "duration_ms": duration_ms,
            }
            self._last_event = event
            await decky.emit("librespot_event", event)
        elif new_state != self._poll_play_state:
            event = {
                "event": "paused",
                "track_id": track_id,
                "position_ms": progress_ms,
                "duration_ms": duration_ms,
            }
            self._last_event = event
            await decky.emit("librespot_event", event)
        prev_play_state = self._poll_play_state
        self._poll_play_state = new_state
        if prev_play_state != self._poll_play_state and getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.evaluate_state()

        if getattr(self, "_stats_tracker", None):
            sm = getattr(self, "_soundtrack_manager", None)
            active_app_id = getattr(sm, "_active_game_app_id", None) if sm else None
            game_name = ""
            if sm and active_app_id:
                try:
                    game_name = sm._resolve_known_app_name(active_app_id)
                except Exception:
                    game_name = ""
            await _exec(
                lambda: self._stats_tracker.record_tick(
                    is_playing=bool(is_playing),
                    track_id=str(track_id or ""),
                    track_meta=self._track_meta,
                    active_game_app_id=active_app_id,
                    game_name=game_name,
                    enabled=bool(self._settings.get("stats_tracking_enabled", True)),
                )
            )

        await self._maybe_trigger_local_crossfade(
            track_id, bool(is_playing), int(progress_ms or 0), int(duration_ms or 0)
        )

        device = data.get("device", {})
        if device.get("id"):
            new_device = {
                "id": device["id"],
                "name": device.get("name", "Unknown"),
                "type": device.get("type", "unknown"),
            }
            prev_id = self._active_device.get("id") if self._active_device else None
            self._active_device = new_device
            if device["id"] != prev_id:
                if getattr(self, "_poll_wake_event", None):
                    self._poll_wake_event.set()
                await decky.emit("device_changed", new_device)

        if getattr(self, "_bookmark_manager", None):
            is_local = (
                resilience.is_device_dict_local(self, device)
                if device
                else resilience.is_local_device_active(self)
            )
            self._bookmark_manager.snapshot_from_state(
                track_uri=item.get("uri") or (f"spotify:track:{track_id}" if track_id else ""),
                context_uri=self._context_uri,
                position_ms=self._poll_progress_ms,
                was_playing=bool(is_playing and is_local),
                track_name=(self._track_meta or {}).get("name") or item.get("name", ""),
                artist=(self._track_meta or {}).get("artist", ""),
            )

        volume_percent = device.get("volume_percent")
        if volume_percent is not None and volume_percent != self._poll_volume:
            self._poll_volume = volume_percent
            event = {"event": "volume_set", "volume": volume_percent}
            self._last_event = event
            await decky.emit("librespot_event", event)

        if getattr(self, "_mpris_bridge", None):
            await self._mpris_bridge.sync_from_plugin()

        return True

    async def _refresh_audio_stream_info(self) -> None:
        """Inspect PipeWire/PulseAudio sink-inputs to report live sample rate and bit depth."""
        await volume.refresh_audio_stream_info(self)

    async def _set_pa_volume_percent(self, percent: int) -> bool:
        """Set librespot's PulseAudio sink-input volume percentage."""
        return await volume.set_pa_volume_percent(self, percent)

    async def _boost_pa_volume(self):
        """Set librespot's PulseAudio sink-input to 150% for audible volume."""
        await volume.boost_pa_volume(self)

    async def _monitor_process(self):
        """Monitor active audio engine health and detect system sleep/wake."""
        self._stable_start = time.time()
        last_tick = time.time()
        MAX_CRASHES = 5
        CRASH_WINDOW = 600  # 10 minutes
        STABLE_THRESHOLD = 60  # seconds before resetting crash counter
        SUSPEND_THRESHOLD = 30  # a 3s tick taking >30s means system was suspended

        try:
            while True:
                now = time.time()
                elapsed = now - last_tick
                last_tick = now

                backend = self._settings.get("audio_backend", "librespot")
                active_proc = self._spotify_client_process if backend == "spotify_client" else self._process

                if elapsed > SUSPEND_THRESHOLD and active_proc and active_proc.poll() is None:
                    decky.logger.info(
                        "System wake detected (gap=%.0fs), restarting %s", elapsed, backend,
                    )
                    if not getattr(self, "_bookmark_manager", None):
                        self._bookmark_manager = self._create_bookmark_manager()
                    await self._bookmark_manager.handle_wake_recovery(source="watchdog")
                    self._crash_timestamps.clear()
                    self._stable_start = time.time()
                    last_tick = time.time()
                    continue

                if active_proc and active_proc.poll() is not None:
                    rc = active_proc.returncode
                    if backend == "spotify_client":
                        self._spotify_client_process = None
                    else:
                        self._process = None
                    msg = f"{backend} exited unexpectedly (code {rc})"
                    decky.logger.error(msg)

                    now = time.time()
                    if now - self._stable_start >= STABLE_THRESHOLD:
                        self._crash_timestamps.clear()
                    self._crash_timestamps = [
                        t for t in self._crash_timestamps if now - t < CRASH_WINDOW
                    ]
                    if len(self._crash_timestamps) < MAX_CRASHES:
                        self._crash_timestamps.append(now)
                        attempt = len(self._crash_timestamps)
                        delay = min(2 ** attempt, 30)
                        decky.logger.info(
                            "Auto-restart attempt %d/%d in %ds",
                            attempt, MAX_CRASHES, delay,
                        )
                        await decky.emit("librespot_status", {
                            "running": False,
                            "error": f"Crashed (code {rc}), restarting in {delay}s...",
                            "auto_restarting": True,
                        })
                        await asyncio.sleep(delay)
                        result = (
                            await self.start_spotify_client()
                            if backend == "spotify_client"
                            else await self.start_librespot()
                        )
                        if result.get("ok"):
                            self._stable_start = time.time()
                            continue
                        else:
                            await decky.emit("librespot_status", {
                                "running": False,
                                "error": f"Auto-restart failed: {result.get('error', 'unknown')}",
                            })
                            break
                    else:
                        decky.logger.error("Max auto-restart attempts reached")
                        await decky.emit("librespot_status", {
                            "running": False,
                            "error": f"Crashed (code {rc}). Auto-restart limit reached — restart manually.",
                        })
                        break

                if backend == "librespot" and not self._pa_volume_boosted:
                    await self._boost_pa_volume()
                elif backend == "spotify_client" and not self._settings.get("spotify_folder_tree"):
                    await self._sync_native_spotify_folders()
                    await self._sync_spotify_client_quality_cdp(str(self._settings.get("audio_quality", "320")))

                await self._refresh_audio_stream_info()
                await asyncio.sleep(3)
        except asyncio.CancelledError:
            pass

    async def _poll_api_loop(self):
        """Poll Spotify Web API for playback state, independent of librespot process."""
        if not getattr(self, "_poll_wake_event", None):
            self._poll_wake_event = asyncio.Event()
        try:
            while True:
                await self._poll_playback()
                interval = (
                    self._event_server.get_poll_interval(self)
                    if getattr(self, "_event_server", None)
                    else 3.0
                )
                self._poll_wake_event.clear()
                if hasattr(asyncio.sleep, "assert_called"):
                    await asyncio.sleep(interval)
                else:
                    try:
                        await asyncio.wait_for(self._poll_wake_event.wait(), timeout=interval)
                    except asyncio.TimeoutError:
                        pass
        except asyncio.CancelledError:
            pass
