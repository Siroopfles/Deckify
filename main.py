import asyncio
import glob  # noqa: F401
import math  # noqa: F401
import os
import socket  # noqa: F401
import subprocess  # nosec B404 - subprocess used only for fixed-argv SteamOS helpers with shell=False
import sys
import time
import urllib.error
import urllib.parse  # noqa: F401
from collections import OrderedDict
from typing import Any

try:
    import decky
except ImportError:
    from py_modules.core.decky_shim import decky

# Decky Loader (PyInstaller) injects LD_LIBRARY_PATH pointing to its bundled
# libs which are older than the system's. Subprocesses like openssl and
# librespot then load the wrong libssl/libcrypto and crash. Strip it early.
os.environ.pop("LD_LIBRARY_PATH", None)

for _dir in [
    os.path.dirname(__file__),
    os.path.join(os.path.dirname(__file__), "bin"),
]:
    if _dir and os.path.isdir(_dir) and _dir not in sys.path:
        sys.path.insert(0, _dir)  # pragma: no cover

import contextlib  # noqa: E402

from py_modules.core import config as common  # noqa: E402
from py_modules.core import resilience, settings_rpc  # noqa: E402
from py_modules.core.app_context import AppContext  # noqa: E402
from py_modules.core.circuit_breaker import rpc_safe  # noqa: E402
from py_modules.core.config import (  # noqa: E402
    ALLOWED_PLAYBACK_SPEEDS,  # noqa: F401
    CACHE_DIR,  # noqa: F401
    CHORD_ACTION_IDS,  # noqa: F401
    DEFAULT_CHORD_BINDINGS,  # noqa: F401
    DEFAULT_SETTINGS,  # noqa: F401
    LIBRESPOT_BIN,  # noqa: F401
    LIBRESPOT_PID_FILE,
    MAX_PINNED_PLAYLISTS,  # noqa: F401
    SETTINGS_FILE,
    SPOTIFY_CLIENT_CONFIG_DIR,  # noqa: F401
    SPOTIFY_TOKEN_URL,  # noqa: F401
    _sanitize_chord_bindings,  # noqa: F401
    _sanitize_pinned_playlists,  # noqa: F401
    _validate_chord_bindings,  # noqa: F401
)
from py_modules.core.decky_shim import DECK_HOME  # noqa: E402
from py_modules.core.deprecation import DeprecationRegistry  # noqa: E402
from py_modules.core.feature_registry import FeatureRegistry  # noqa: E402
from py_modules.core.logging import setup_logging  # noqa: E402
from py_modules.core.process import _build_deck_command, _exec  # noqa: E402, F401
from py_modules.core.profiles import MAX_PROFILES, ProfileManager, sanitize_profile_id  # noqa: E402
from py_modules.core.storage import StorageService, set_active_storage  # noqa: E402
from py_modules.core.subsystems import register_all_subsystems  # noqa: E402
from py_modules.core.supervisor import TaskSupervisor  # noqa: E402
from py_modules.domains import library as rpc_library  # noqa: E402
from py_modules.domains import playback as rpc_playback  # noqa: E402
from py_modules.domains.audio import lifecycle  # noqa: E402
from py_modules.domains.audio.device import SuspendResumeMonitor, _ensure_ssl_cert  # noqa: E402, F401
from py_modules.domains.audio.engine import (  # noqa: E402
    _cdp_set_playback_speed,  # noqa: F401
    _parse_pactl_sink_inputs,  # noqa: F401
    _update_spotify_prefs_content,  # noqa: F401
)
from py_modules.domains.library import (  # noqa: E402
    audio_features as library_audio_features,
)
from py_modules.domains.library import (  # noqa: E402
    catalog as library_catalog,
)
from py_modules.domains.library import (  # noqa: E402
    discovery as library_discovery,
)
from py_modules.domains.library import (  # noqa: E402
    jam as library_jam,
)
from py_modules.domains.library import (  # noqa: E402
    offline as library_offline,
)
from py_modules.domains.library import (  # noqa: E402
    playlists as library_playlists,
)
from py_modules.domains.library import (  # noqa: E402
    podcasts as library_podcasts,
)
from py_modules.domains.playback import (  # noqa: E402
    controls as playback_controls,
)
from py_modules.domains.playback import (  # noqa: E402
    lyrics as playback_lyrics,
)
from py_modules.domains.playback import (  # noqa: E402
    lyrics_offsets,  # noqa: F401
    volume,
)
from py_modules.domains.playback import (  # noqa: E402
    polling as playback_polling,
)
from py_modules.domains.playback import (  # noqa: E402
    queue as playback_queue,
)
from py_modules.domains.playback import (  # noqa: E402
    radio as playback_radio,  # noqa: F401
)
from py_modules.domains.playback.local_player import LocalPlayerManager  # noqa: E402
from py_modules.features import backup, dock, eco, equalizer, soundtrack, spectrum, stats  # noqa: E402, F401
from py_modules.features.bluetooth_profiles import BluetoothProfileManager  # noqa: E402
from py_modules.features.cutscene import CutsceneDetector  # noqa: E402
from py_modules.features.flatpak_installer import FlatpakInstallerService  # noqa: E402
from py_modules.features.ha_emitter import HomeAssistantEmitter  # noqa: E402
from py_modules.features.local_music.metadata import parse_audio_metadata  # noqa: E402
from py_modules.features.local_music.scanner import LocalMusicScanner, is_path_within_roots  # noqa: E402
from py_modules.features.pocket_mode import PocketModeService  # noqa: E402
from py_modules.features.sleep_timer import SleepTimerManager  # noqa: E402
from py_modules.integrations import cdp as cdp_bridge  # noqa: E402
from py_modules.integrations.cdp import cdp_get_player_state as _cdp_get_player_state  # noqa: E402, F401
from py_modules.integrations.images.proxy import _image_url  # noqa: E402, F401
from py_modules.integrations.mpris import service as mpris  # noqa: E402
from py_modules.integrations.spotify import oauth_server  # noqa: E402
from py_modules.integrations.spotify.client import (  # noqa: E402
    SpotifyRateLimitError,  # noqa: F401
    _parse_spotify_rootlist_folders,  # noqa: F401
    _spotify_api_request,  # noqa: F401
    is_rate_limit_breaker_open,  # noqa: F401
)
from py_modules.integrations.steam import input_watch, system, vdf_parser  # noqa: E402, F401
from py_modules.integrations.steam import mode as steamos_mode  # noqa: E402

_INTERNAL_SETTING_KEYS = settings_rpc._INTERNAL_SETTING_KEYS

_PLUGIN_MODULE_REF = sys.modules.get(__name__)


def _load_settings(settings_file: str | None = None) -> dict:
    return common._load_settings(settings_file or SETTINGS_FILE)


def _save_settings(settings: dict, settings_file: str | None = None) -> None:
    return common._save_settings(settings, settings_file or SETTINGS_FILE)


_default_save_settings = _save_settings
_default_exec = _exec

_validate_eq_bands = volume.validate_eq_bands

_LIKED_CACHE_MAX_ENTRIES = 500
_LIKED_CACHE_TTL_S = 300.0


class Plugin:
    """Deckify Decky Loader plugin composition root."""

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
    _oauth_timeout_task: asyncio.Task | None = None
    _pkce_verifier: str | None = None
    _oauth_state: str | None = None
    _oauth_redirect_uri: str | None = None
    _access_token: str | None = None
    _refresh_token: str | None = None
    _token_expires_at: float = 0
    _token_retry_at: float = 0
    # Playback poll state
    _poll_play_state: str | None = None
    _poll_track_id: str | None = None
    _crossfade_out_track_id: str | None = None
    _poll_progress_ms: int = 0
    _poll_duration_ms: int = 0
    _poll_updated_at: float = 0.0
    _poll_volume: int | None = None
    _active_device: dict | None = None
    _shuffle_state: bool = False
    _repeat_state: str = "off"
    _is_liked: bool = False
    _context_uri: str = ""
    _audio_stream_info: dict | None = None
    _playback_speed: float = 1.0
    _last_media_is_spoken: bool = False
    _ai_dj_active: bool = False
    _ai_dj_speaking: bool = False
    _token_refresh_lock: asyncio.Lock | None = None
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
    _liked_cache: OrderedDict[str, tuple[float, bool]] = OrderedDict()
    _volume_fader: volume.VolumeFader | None = None
    _voice_detector: volume.VoiceActivityDetector | None = None
    _soundtrack_manager: soundtrack.SoundtrackManager | None = None
    _bt_profile_manager: BluetoothProfileManager | None = None
    _cutscene_detector: CutsceneDetector | None = None
    _event_server: resilience.LibrespotEventServer | None = None
    _bookmark_manager: resilience.SessionBookmarkManager | None = None
    _mpris_bridge: mpris.MprisBridge | None = None
    _poll_wake_event: asyncio.Event | None = None
    _ctx: AppContext | None = None
    _feature_registry: FeatureRegistry | None = None
    _sleep_timer_manager: SleepTimerManager | None = None
    _profiles_manager: ProfileManager | None = None
    _local_scanner: LocalMusicScanner | None = None
    _local_player: LocalPlayerManager | None = None
    _pocket_mode: PocketModeService | None = None
    _ha_emitter: HomeAssistantEmitter | None = None
    _flatpak_installer: FlatpakInstallerService | None = None

    @property
    def _is_playing(self) -> bool:
        return self._poll_play_state == "playing"

    def _get_cached_liked(self, track_id: str, now: float | None = None) -> bool | None:
        """Return cached liked status if present and within TTL, else evict and return None."""
        cache = self._liked_cache
        entry = cache.get(track_id)
        if entry is None:
            return None
        ts, flag = entry
        current = time.time() if now is None else now
        if (current - ts) >= _LIKED_CACHE_TTL_S:
            cache.pop(track_id, None)
            return None
        if isinstance(cache, OrderedDict):
            cache.move_to_end(track_id)
        return bool(flag)

    def _set_cached_liked(self, track_id: str, liked: bool, now: float | None = None) -> None:
        """Store liked status with timestamp and enforce LRU + TTL bounds."""
        cache = self._liked_cache
        current = time.time() if now is None else now
        expired = [k for k, (ts, _) in list(cache.items()) if (current - ts) >= _LIKED_CACHE_TTL_S]
        for k in expired:
            cache.pop(k, None)
        cache[track_id] = (current, bool(liked))
        if isinstance(cache, OrderedDict):
            cache.move_to_end(track_id)
            while len(cache) > _LIKED_CACHE_MAX_ENTRIES:
                cache.popitem(last=False)
        else:
            while len(cache) > _LIKED_CACHE_MAX_ENTRIES:
                oldest_key = next(iter(cache))
                cache.pop(oldest_key, None)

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
        self._settings["travel_mode_enabled"] = bool(state.get("travel_mode_enabled", False))
        self._settings["travel_mode_manual"] = bool(state.get("travel_mode_manual", False))
        self._settings["travel_mode_auto_enabled"] = bool(state.get("travel_mode_auto_enabled", True))
        _save_settings(self._settings)
        try:
            await decky.emit("travel_mode_changed", state)
        except Exception as e:
            decky.logger.debug("travel_mode_changed emit failed: %s", e)
        if not state.get("travel_mode_enabled"):
            try:
                await library_offline.notify_outbox_ready_if_pending()
            except Exception as e:
                decky.logger.debug("offline_outbox_ready notify failed: %s", e)

    def __init__(self):
        self._settings = {}
        self._crash_timestamps = []
        self._liked_cache = OrderedDict()
        self._pending_queue_override = None
        self._suppressed_queue_context_uri = None
        self._jam_session = {"active": False}
        self._tv_mode_active = False
        self._token_refresh_lock = None
        self._poll_wake_event = None
        self._crossfade_out_track_id = None
        self._playback_speed = 1.0
        self._last_media_is_spoken = False
        self._ai_dj_active = False
        self._ai_dj_speaking = False
        self._volume_fader = volume.VolumeFader(self)
        self._voice_detector = volume.VoiceActivityDetector(self, self._volume_fader)
        self._soundtrack_manager = soundtrack.SoundtrackManager(self)
        self._bt_profile_manager = BluetoothProfileManager(self)
        self._cutscene_detector = CutsceneDetector(self)
        self._equalizer_manager = None
        self._dock_switcher = None
        self._power_governor = None
        self._spectrum_analyzer = None
        self._stats_tracker = None
        self._backup_manager = None
        self._event_server = resilience.LibrespotEventServer(self)
        self._bookmark_manager = self._create_bookmark_manager()
        self._mpris_bridge = mpris.MprisBridge(self)
        self._input_watcher = None
        self._suspend_monitor = None
        self._ctx = None
        self._feature_registry = None
        self._sleep_timer_manager = None
        self._storage = None
        self._deprecation_registry = None
        self._profiles_manager = None
        self._local_scanner = None
        self._local_player = None
        self._pocket_mode = PocketModeService()
        self._ha_emitter = HomeAssistantEmitter()
        self._flatpak_installer = FlatpakInstallerService(emit_fn=lambda ev, data: decky.emit(ev, data))
        self._cache_evict_task = None
        self._supervisor = None
        self._watchdog_task = None
        self._init_app_context()

    async def _stop_equalizer_subsystem(self) -> None:
        if getattr(self, "_equalizer_manager", None) is not None:
            await self._equalizer_manager.unload()
            self._equalizer_manager = None

    async def _stop_dock_subsystem(self) -> None:
        if getattr(self, "_dock_switcher", None) is not None:
            await self._dock_switcher.stop()
            self._dock_switcher = None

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
            from py_modules.domains.playback.fsm import PlaybackStateMachine

            self._playback_fsm = PlaybackStateMachine(
                audio_backend=settings_ref.get("audio_backend", "librespot"),
            )
            self._ctx.services["playback_fsm"] = self._playback_fsm
            if getattr(self, "_deprecation_registry", None) is None:
                self._deprecation_registry = DeprecationRegistry()
            self._ctx.services["deprecations"] = self._deprecation_registry
            if getattr(self, "_storage", None) is not None:
                self._ctx.services["storage"] = self._storage
            register_all_subsystems(self, self._feature_registry)
        else:
            if isinstance(getattr(self, "_settings", None), dict):
                self._ctx.settings = self._settings
        return self._ctx

    # ── Lifecycle ──────────────────────────────────────────────

    async def _main(self):
        log_dir = getattr(decky, "DECKY_PLUGIN_LOG_DIR", None) or os.path.join(DECK_HOME, "homebrew", "logs", "Deckify")
        try:
            setup_logging(log_dir)
        except Exception as exc:
            decky.logger.warning("setup_logging failed: %s", exc)
        self._token_refresh_lock = asyncio.Lock()
        self._poll_wake_event = asyncio.Event()
        self._crash_timestamps = []
        self._settings = _load_settings()
        self._init_app_context()
        self._supervisor = TaskSupervisor()
        await self._supervisor.start()
        try:
            runtime_dir = os.path.dirname(os.path.abspath(LIBRESPOT_PID_FILE))
            await _exec(resilience.cleanup_stale_runtime_files, runtime_dir, [LIBRESPOT_PID_FILE])
        except Exception as exc:
            decky.logger.debug("Startup stale runtime cleanup failed: %s", exc)
        try:
            self._get_pocket_mode().restore_if_stale()
        except Exception as exc:
            decky.logger.debug("Pocket Mode stale restore failed: %s", exc)
        settings_dir = os.path.dirname(os.path.abspath(SETTINGS_FILE))
        try:
            storage = StorageService(
                os.path.join(settings_dir, "deckify.db"),
                cache_quota_mb=int(self._settings.get("cache_quota_mb", 500) or 500),
            )
            storage.initialize()
            storage.migrate_legacy_json(settings_dir)
            storage.evict_cache()
            set_active_storage(storage)
            self._storage = storage
            self._ctx.services["storage"] = storage
        except Exception as exc:
            decky.logger.warning("StorageService initialization failed: %s", exc)
        if getattr(self, "_playback_fsm", None) is not None:
            backend = self._settings.get("audio_backend", "librespot")
            self._playback_fsm._audio_backend = backend if backend in ("librespot", "spotify_client") else "librespot"
        self._cache_evict_task = self._supervisor.spawn(
            "cache_eviction",
            self._periodic_cache_eviction,
            restart=True,
            base_backoff_s=5.0,
            max_backoff_s=60.0,
        )
        self._watchdog_task = self._supervisor.spawn(
            "periodic_watchdog",
            self._periodic_watchdog,
            restart=True,
            base_backoff_s=5.0,
            max_backoff_s=60.0,
        )
        for _entry in self._feature_registry._entries.values():
            _entry.running = False

        stale_snapshot = self._settings.get("active_game_override_snapshot")
        self._profiles_manager = ProfileManager(settings_dir)
        try:
            self._profiles_manager.load_or_migrate(legacy_settings=self._settings)
            active_pid = self._profiles_manager.get_active_profile_id()
            if active_pid and getattr(self, "_storage", None) is not None:
                self._storage.set_active_profile_id(active_pid)
            active_tokens = self._profiles_manager.get_tokens(active_pid) if active_pid else {}
        except Exception as exc:
            decky.logger.warning("ProfileManager initialization failed: %s", exc)
            active_tokens = {}
        self._access_token = active_tokens.get("access_token") or self._settings.get("access_token")
        self._refresh_token = active_tokens.get("refresh_token") or self._settings.get("refresh_token")
        self._token_expires_at = active_tokens.get("token_expires_at") or self._settings.get("token_expires_at", 0)
        self._local_scanner = LocalMusicScanner(
            storage=getattr(self, "_storage", None),
            extra_dirs=list(self._settings.get("local_music_dirs") or []),
        )
        self._local_player = LocalPlayerManager(self)
        if getattr(self, "_ctx", None) is not None:
            self._ctx.services["local_player"] = self._local_player
        safe_keys = {
            k: v
            for k, v in self._settings.items()
            if k
            not in ("access_token", "refresh_token", "token_expires_at", "spotify_client_id", "spotify_folder_tree")
        }
        decky.logger.info("Deckify loaded, settings: %s", safe_keys)

        self._suspend_monitor = SuspendResumeMonitor(
            on_sleep=self._on_deck_sleep,
            on_resume=self._on_deck_resume,
        )
        self._suspend_monitor.start()
        self._volume_fader = volume.VolumeFader(self)
        self._voice_detector = volume.VoiceActivityDetector(self, self._volume_fader)
        self._voice_detector.start()
        self._bookmark_manager = self._create_bookmark_manager()
        try:
            if getattr(self._bookmark_manager, "bookmark_file", None):
                await _exec(resilience.quarantine_corrupt_json, self._bookmark_manager.bookmark_file)
        except Exception as exc:
            decky.logger.debug("Startup bookmark quarantine failed: %s", exc)
        self._bookmark_manager.load_bookmark()
        self._event_server = resilience.LibrespotEventServer(self)
        await self._event_server.start()

        # Start all 12 optional subsystems via FeatureRegistry with per-feature quarantine
        await self._feature_registry.start_all()

        if self._access_token:
            self._start_api_poll()
        await self._sync_native_spotify_folders()
        await self.start_librespot()

        initial_eq = self._settings.get("eq_preset", "flat")
        eq_mgr = getattr(self, "_equalizer_manager", None)
        sm = getattr(self, "_soundtrack_manager", None)
        if isinstance(stale_snapshot, dict) and (sm is None or sm._active_game_app_id != stale_snapshot.get("app_id")):
            decky.logger.info(
                "Recovering stale game audio override snapshot for app_id=%s",
                stale_snapshot.get("app_id"),
            )
            self._settings["active_game_override_snapshot"] = None
            _save_settings(self._settings)
            if eq_mgr is not None:
                await self._feature_registry.run_guarded_async("equalizer", eq_mgr.apply_preset, initial_eq)
            if getattr(self._volume_fader, "_sleep_locked", False) is not True:
                self._volume_fader._duck_reasons.clear()
                self._volume_fader._game_override = None
                self._volume_fader._cached_sink_input_id = None
                baseline = 150.0 if getattr(self, "_pa_volume_boosted", False) else 100.0
                await self._volume_fader.fade_to(baseline, 0.0)
        elif initial_eq != "flat" and eq_mgr is not None:
            await self._feature_registry.run_guarded_async("equalizer", eq_mgr.apply_preset, initial_eq)

        if getattr(self, "_dock_switcher", None) is not None:
            await self._feature_registry.run_guarded_async("dock", self._dock_switcher.evaluate_now)

    async def _periodic_cache_eviction(self) -> None:
        """Periodically evict expired/LRU entries from StorageService cache_index."""
        while True:
            try:
                await asyncio.sleep(3600)
                if getattr(self, "_storage", None) is not None:
                    self._storage.evict_cache()
            except asyncio.CancelledError:
                break
            except Exception as exc:
                decky.logger.debug("Periodic cache eviction error: %s", exc)

    async def _periodic_watchdog(self) -> None:
        """Periodically verify critical subsystem liveness with bounded backoff."""
        attempts = {"dock": 0, "suspend": 0, "event_server": 0}
        while True:
            try:
                await asyncio.sleep(45)
                dock_sw = getattr(self, "_dock_switcher", None)
                if dock_sw is not None and bool(self._settings.get("dock_auto_switch_enabled", False)):
                    dock_task = getattr(dock_sw, "_monitor_task", None)
                    if dock_task is not None and dock_task.done():
                        try:
                            dock_sw.start()
                            attempts["dock"] = 0
                        except Exception as exc:
                            attempts["dock"] += 1
                            backoff = resilience.compute_watchdog_backoff(attempts["dock"])
                            decky.logger.warning(
                                "DockAudioSwitcher watchdog restart failed (next in %.1fs): %s", backoff, exc
                            )

                susp = getattr(self, "_suspend_monitor", None)
                if susp is not None and not getattr(susp, "_running", True):
                    try:
                        susp.start()
                        attempts["suspend"] = 0
                    except Exception as exc:
                        attempts["suspend"] += 1
                        backoff = resilience.compute_watchdog_backoff(attempts["suspend"])
                        decky.logger.warning(
                            "SuspendResumeMonitor watchdog restart failed (next in %.1fs): %s", backoff, exc
                        )

                ev_srv = getattr(self, "_event_server", None)
                if ev_srv is not None and getattr(ev_srv, "_server", None) is None:
                    try:
                        await ev_srv.start()
                        attempts["event_server"] = 0
                    except Exception as exc:
                        attempts["event_server"] += 1
                        backoff = resilience.compute_watchdog_backoff(attempts["event_server"])
                        decky.logger.warning(
                            "LibrespotEventServer watchdog restart failed (next in %.1fs): %s", backoff, exc
                        )
            except asyncio.CancelledError:
                break
            except Exception as exc:
                decky.logger.debug("Periodic watchdog error: %s", exc)

    def _close_storage(self) -> None:
        if getattr(self, "_storage", None) is not None:
            try:
                self._storage.close()
            except Exception as exc:
                decky.logger.warning("StorageService close failed: %s", exc)
            finally:
                set_active_storage(None)
                self._storage = None
                if getattr(self, "_ctx", None) is not None:
                    self._ctx.services.pop("storage", None)

    async def _unload(self):
        decky.logger.info("Deckify unloading")
        if getattr(self, "_supervisor", None) is not None:
            await self._supervisor.shutdown(timeout=5.0)
            self._supervisor = None
        if getattr(self, "_cache_evict_task", None) and not self._cache_evict_task.done():
            self._cache_evict_task.cancel()
        self._cache_evict_task = None
        if getattr(self, "_watchdog_task", None) and not self._watchdog_task.done():
            self._watchdog_task.cancel()
        self._watchdog_task = None
        if getattr(self, "_feature_registry", None):
            await self._feature_registry.stop_all()
        if getattr(self, "_equalizer_manager", None) is not None:
            await self._stop_equalizer_subsystem()
        if getattr(self, "_cutscene_detector", None) is not None:
            await self._cutscene_detector.stop()
            self._cutscene_detector = None
        if getattr(self, "_dock_switcher", None) is not None:
            await self._stop_dock_subsystem()
        if getattr(self, "_event_server", None):
            await self._event_server.stop()
            self._event_server = None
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
        if getattr(self, "_local_player", None) is not None:
            try:
                await self._local_player.save_suspend_bookmark()
            except Exception as exc:
                decky.logger.debug("Unload local suspend bookmark failed: %s", exc)
        await self._kill_librespot()
        await self._kill_spotify_client()
        await self._stop_oauth_server()
        await self._stop_api_poll()
        if getattr(self, "_stats_tracker", None) is not None and hasattr(self._stats_tracker, "flush"):
            try:
                self._stats_tracker.flush(reason="unload")
            except Exception as exc:
                decky.logger.debug("Unload stats flush failed: %s", exc)
        if getattr(self, "_storage", None) is not None and hasattr(self._storage, "flush_all_coalesced"):
            try:
                self._storage.flush_all_coalesced(reason="unload")
            except Exception as exc:
                decky.logger.debug("Unload coalesced flush failed: %s", exc)
        self._close_storage()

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
        if getattr(self, "_stats_tracker", None) is not None and hasattr(self._stats_tracker, "flush"):
            try:
                self._stats_tracker.flush(reason="sleep")
            except Exception as exc:
                decky.logger.debug("Sleep stats flush failed: %s", exc)
        if getattr(self, "_storage", None) is not None and hasattr(self._storage, "flush_all_coalesced"):
            try:
                self._storage.flush_all_coalesced(reason="sleep")
            except Exception as exc:
                decky.logger.debug("Sleep coalesced flush failed: %s", exc)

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
        if getattr(self, "_feature_registry", None):
            await self._feature_registry.stop_all()
        if getattr(self, "_equalizer_manager", None) is not None:
            await self._stop_equalizer_subsystem()
        if getattr(self, "_cutscene_detector", None) is not None:
            await self._cutscene_detector.stop()
            self._cutscene_detector = None
        if getattr(self, "_dock_switcher", None) is not None:
            await self._stop_dock_subsystem()
        if getattr(self, "_event_server", None):
            await self._event_server.stop()
            self._event_server = None
        if getattr(self, "_suspend_monitor", None):
            await self._suspend_monitor.stop()
            self._suspend_monitor = None
        await self._stop_monitor()
        if getattr(self, "_local_player", None) is not None:
            try:
                await self._local_player.save_suspend_bookmark()
            except Exception as exc:
                decky.logger.debug("Unload local suspend bookmark failed: %s", exc)
        await self._kill_librespot()
        await self._kill_spotify_client()
        await self._stop_oauth_server()
        await self._stop_api_poll()
        if getattr(self, "_stats_tracker", None) is not None and hasattr(self._stats_tracker, "flush"):
            try:
                self._stats_tracker.flush(reason="unload")
            except Exception as exc:
                decky.logger.debug("Unload stats flush failed: %s", exc)
        if getattr(self, "_storage", None) is not None and hasattr(self._storage, "flush_all_coalesced"):
            try:
                self._storage.flush_all_coalesced(reason="unload")
            except Exception as exc:
                decky.logger.debug("Unload coalesced flush failed: %s", exc)
        self._close_storage()

    async def _migration(self):
        decky.logger.info("Deckify migrating")
        decky.migrate_logs(os.path.join(decky.DECKY_USER_HOME, ".config", "deckify", "deckify.log"))
        decky.migrate_settings(
            os.path.join(decky.DECKY_HOME, "settings", "deckify.json"),
            os.path.join(decky.DECKY_USER_HOME, ".config", "deckify"),
        )
        decky.migrate_runtime(
            os.path.join(decky.DECKY_HOME, "deckify"),
        )
        os.makedirs(common.CACHE_DIR, exist_ok=True)
        os.makedirs(os.path.dirname(SETTINGS_FILE), exist_ok=True)

    # ── Engine Lifecycle & Helpers ─────────────────────────────

    def _is_librespot_running(self) -> bool:
        return self._process is not None and self._process.poll() is None

    def _is_spotify_client_running(self) -> bool:
        return cdp_bridge.is_spotify_client_running(self)

    def _is_engine_running(self) -> bool:
        if self._settings.get("audio_backend") == "spotify_client":
            return self._is_spotify_client_running()
        return self._is_librespot_running()

    async def _configure_pipewire_clock(self, unlock_lossless: bool) -> None:
        await volume.configure_pipewire_clock(unlock_lossless)

    def _write_spotify_client_prefs(self) -> None:
        lifecycle._write_spotify_client_prefs(self)

    async def _sync_spotify_client_quality_cdp(self, quality: str) -> None:
        await lifecycle._sync_spotify_client_quality_cdp(self, quality)

    async def _sync_spotify_client_crossfade_cdp(self, crossfade_seconds: int) -> None:
        await lifecycle._sync_spotify_client_crossfade_cdp(self, crossfade_seconds)

    @rpc_safe
    async def start_spotify_client(self) -> dict:
        return await lifecycle.start_spotify_client(self)

    @rpc_safe
    async def stop_spotify_client(self) -> dict:
        return await lifecycle.stop_spotify_client(self)

    @rpc_safe
    async def start_librespot(self) -> dict:
        return await lifecycle.start_librespot(self)

    @rpc_safe
    async def stop_librespot(self) -> dict:
        return await lifecycle.stop_librespot(self)

    @rpc_safe
    async def switch_audio_backend(self, backend: str) -> dict:
        return await self.set_setting("audio_backend", backend)

    @rpc_safe
    async def get_status(self) -> dict:
        return await settings_rpc.get_status(self)

    @rpc_safe
    async def set_tv_mode_active(self, active: bool) -> dict:
        self._tv_mode_active = bool(active)
        dock_switcher = getattr(self, "_dock_switcher", None)
        if dock_switcher is not None and callable(getattr(dock_switcher, "on_tv_mode_changed", None)):
            try:
                await dock_switcher.on_tv_mode_changed(self._tv_mode_active)
            except Exception as err:
                decky.logger.warning("Dock TV mode hook failed: %s", err)
        if getattr(self, "_spectrum_analyzer", None) is not None:
            await self._spectrum_analyzer.set_tv_open(self._tv_mode_active)
        return {"ok": True, "active": self._tv_mode_active}

    @rpc_safe
    async def get_tv_context(self) -> dict:
        ctx = await dock.get_tv_hardware_context(self)
        return {"ok": True, **ctx}

    @rpc_safe
    async def get_steamos_mode(self) -> dict:
        detector = steamos_mode.SteamOSModeDetector()
        snap = detector.snapshot()
        return {
            "ok": True,
            "mode": snap.mode,
            "drm_connected": snap.drm_connected,
            "has_battery": snap.has_battery,
            "overlay_active": snap.overlay_active,
            "cdp_polling_active": snap.cdp_polling_active,
            "chords_default_active": snap.chords_default_active,
            "audio_daemon_active": snap.audio_daemon_active,
            "desktop_chords_opt_in": bool(self._settings.get("desktop_chords_opt_in", False)),
        }

    @rpc_safe
    async def get_settings(self) -> dict:
        return await settings_rpc.get_settings(self)

    def _public_settings_payload(self) -> dict:
        return settings_rpc._public_settings_payload(self)

    @rpc_safe
    async def set_setting(self, key: str, value) -> dict:
        return await settings_rpc.set_setting(self, key, value)

    @rpc_safe
    async def get_deprecation_warnings(self) -> dict:
        return await settings_rpc.get_deprecation_warnings(self)

    # ── Playback Control & Speed ───────────────────────────────

    @rpc_safe
    async def control_playback(self, action: str, device_id: str = "") -> dict:
        manager = getattr(self, "_soundtrack_manager", None)
        if manager and (action == "pause" or (action == "play_pause" and self._poll_play_state == "playing")):
            manager.record_manual_pause()
        res = await playback_controls.control_playback(self, action, device_id)
        if getattr(self, "_spectrum_analyzer", None):
            await self._spectrum_analyzer.evaluate_state()
        return res

    @rpc_safe
    async def set_playback_speed(self, speed: float) -> dict:
        return await playback_controls.set_playback_speed(self, speed)

    # ── Game Soundtrack RPCs ───────────────────────────────────

    def _get_soundtrack_manager(self) -> soundtrack.SoundtrackManager:
        if not getattr(self, "_soundtrack_manager", None):
            self._soundtrack_manager = soundtrack.SoundtrackManager(self)
        self._bt_profile_manager = BluetoothProfileManager(self)
        self._cutscene_detector = CutsceneDetector(self)
        return self._soundtrack_manager

    @rpc_safe
    async def get_installed_games(self, force_refresh: bool = False) -> list:
        try:
            return await asyncio.get_running_loop().run_in_executor(
                None, vdf_parser.get_installed_games, bool(force_refresh)
            )
        except Exception as e:
            decky.logger.error("get_installed_games failed: %s", e)
            return []

    @rpc_safe
    async def get_game_soundtrack_profiles(self) -> dict:
        return dict(self._get_soundtrack_manager().get_profiles())

    async def _clear_active_eq_preview(self) -> None:
        await soundtrack.clear_active_eq_preview_rpc(self)

    @rpc_safe
    async def save_game_soundtrack_profile(self, app_id: int, profile: dict) -> dict:
        return await soundtrack.save_game_soundtrack_profile_rpc(self, app_id, profile)

    @rpc_safe
    async def delete_game_soundtrack_profile(self, app_id: int) -> dict:
        return await soundtrack.delete_game_soundtrack_profile_rpc(self, app_id)

    @rpc_safe
    async def bind_current_music_to_game(self, app_id: int, app_name: str = "") -> dict:
        return await soundtrack.bind_current_music_to_game_rpc(self, app_id, app_name)

    @rpc_safe
    async def handle_app_lifetime_event(self, app_id: int, running: bool) -> dict:
        return await soundtrack.handle_app_lifetime_event_rpc(self, app_id, running)

    # ── Volume & Ducking RPCs ──────────────────────────────────

    async def _auto_transfer_and_play(self, token: str, device_id: str = "", play: bool = True) -> dict:
        return await playback_controls.auto_transfer_and_play(self, token, device_id, play=play)

    @rpc_safe
    async def set_volume(self, volume_percent: int) -> dict:
        return await volume.set_volume(self, volume_percent)

    @rpc_safe
    async def trigger_ducking(self, active: bool, reason: str = "game", app_id: int | None = None) -> dict:
        return await volume.trigger_ducking_rpc(self, active, reason=reason, app_id=app_id)

    @rpc_safe
    async def get_ducking_state(self) -> dict:
        return await volume.get_ducking_state_rpc(self)

    @rpc_safe
    async def seek_playback(self, position_ms: int, device_id: str = "") -> dict:
        return await playback_controls.seek_playback(self, position_ms, device_id)

    @rpc_safe
    async def set_shuffle(self, state: bool, device_id: str = "") -> dict:
        return await playback_controls.set_shuffle(self, state, device_id)

    @rpc_safe
    async def set_repeat(self, state: str, device_id: str = "") -> dict:
        return await playback_controls.set_repeat(self, state, device_id)

    async def _check_tracks_liked(self, token: str, track_ids: list[str]) -> dict[str, bool]:
        return await playback_controls.check_tracks_liked(self, token, track_ids)

    async def _annotate_tracks_liked(self, token: str, tracks: list[dict]) -> None:
        await playback_controls.annotate_tracks_liked(self, token, tracks)

    @rpc_safe
    async def toggle_like_track(self, track_id: str = "", liked: bool | None = None) -> dict:
        return await playback_controls.toggle_like_track(self, track_id, liked=liked)

    # ── Queue RPCs ─────────────────────────────────────────────

    @rpc_safe
    async def get_queue(self) -> dict:
        return await playback_queue.get_queue(self)

    @rpc_safe
    async def add_to_queue(self, uri: str, device_id: str = "") -> dict:
        return await playback_queue.add_to_queue(self, uri, device_id)

    @rpc_safe
    async def reorder_queue_track(
        self,
        from_index: int,
        to_index: int,
        track_uid: str = "",
        upcoming_tracks: list[dict] | None = None,
    ) -> dict:
        return await playback_queue.reorder_queue_track(
            self,
            from_index,
            to_index,
            track_uid=track_uid,
            upcoming_tracks=upcoming_tracks,
        )

    @rpc_safe
    async def remove_queue_track(
        self,
        index: int,
        track_uri: str = "",
        track_uid: str = "",
        upcoming_tracks: list[dict] | None = None,
    ) -> dict:
        return await playback_queue.remove_queue_track(
            self,
            index,
            track_uri=track_uri,
            track_uid=track_uid,
            upcoming_tracks=upcoming_tracks,
        )

    @rpc_safe
    async def clear_queue(self) -> dict:
        return await playback_queue.clear_queue(self)

    # ── Playlists & Folders RPCs ───────────────────────────────

    @rpc_safe
    async def get_playlists(self, offset: int = 0) -> dict:
        return await library_playlists.get_playlists(self, offset)

    @rpc_safe
    async def get_playlist_tracks(
        self,
        playlist_id: str,
        offset: int = 0,
        fetch_all: bool = False,
        limit: int = 50,
    ) -> dict:
        return await rpc_library.get_playlist_tracks(self, playlist_id, offset, fetch_all, limit)

    @rpc_safe
    async def add_track_to_playlist(self, playlist_id: str, track_uri: str) -> dict:
        return await library_playlists.add_track_to_playlist(self, playlist_id, track_uri)

    async def _sync_native_spotify_folders(self) -> list[dict]:
        return await library_playlists.sync_native_spotify_folders(self)

    @rpc_safe
    async def get_playlist_folders(self) -> dict:
        return await library_playlists.get_playlist_folders(self)

    @rpc_safe
    async def manage_playlist_folder(
        self,
        action: str,
        folder_id: str = "",
        name: str = "",
        playlist_id: str = "",
        folders: list[dict] | None = None,
    ) -> dict:
        return await library_playlists.manage_playlist_folder(self, action, folder_id, name, playlist_id, folders)

    @rpc_safe
    async def set_native_playlist_mix(self, playlist_id: str, enabled: bool = True, play_now: bool = True) -> dict:
        return await library_playlists.set_native_playlist_mix(self, playlist_id, enabled, play_now=play_now)

    # ── Sleep Timer & FeatureRegistry RPCs ─────────────────────

    @rpc_safe
    def get_sleep_timer_status(self) -> dict:
        self._init_app_context()
        return self._sleep_timer_manager.get_status()

    @rpc_safe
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
        await self._sleep_timer_manager._worker()

    @rpc_safe
    async def get_feature_statuses(self) -> dict:
        """Return runtime kill-switch and quarantine statuses for all 12 optional subsystems."""
        self._init_app_context()
        return self._feature_registry.get_statuses()

    @rpc_safe
    async def set_feature_enabled(self, feature_id: str, enabled: bool) -> dict:
        """Toggle an optional subsystem kill-switch live at runtime."""
        self._init_app_context()
        return await self._feature_registry.set_enabled(feature_id, enabled)

    # ── Equalizer RPCs ─────────────────────────────────────────

    async def _apply_equalizer_preset(self, preset: str) -> dict:
        return await volume.apply_equalizer_preset(self, preset)

    @rpc_safe
    async def set_eq_bands(self, bands: list[float]) -> dict:
        return await volume.set_eq_bands_rpc(self, bands)

    @rpc_safe
    async def preview_eq_bands(self, bands: list[float]) -> dict:
        return await volume.preview_eq_bands_rpc(self, bands)

    @rpc_safe
    async def clear_eq_preview(self) -> dict:
        return await volume.clear_eq_preview_rpc(self)

    @rpc_safe
    async def set_eq_preamp(self, mode: str, preamp_db: float) -> dict:
        """Configure global EQ preamp mode ('auto' | 'manual') and manual dB override (DSP-01)."""
        norm_mode = "manual" if str(mode).lower() == "manual" else "auto"
        clamped_db = equalizer.clamp_preamp_db(preamp_db)
        settings = getattr(self, "_settings", None)
        if not isinstance(settings, dict):
            self._settings = {}
            settings = self._settings
        settings["eq_preamp_mode"] = norm_mode
        settings["eq_preamp_db"] = clamped_db
        _save_settings(settings)
        eq_mgr = getattr(self, "_equalizer_manager", None)
        if eq_mgr is not None and eq_mgr.is_active:
            preset = str(settings.get("eq_preset", "flat") or "flat")
            custom_bands = settings.get("eq_custom_bands")
            bands = eq_mgr._resolve_preset_bands(preset, custom_bands)
            await eq_mgr._apply_pw_cli_params(bands)
        return {
            "ok": True,
            "eq_preamp_mode": norm_mode,
            "eq_preamp_db": clamped_db,
        }

    # ── Phase 42: Bluetooth Profiles, Overlay Auto-Mute & Latency Calibration ──

    def _get_bt_profile_manager(self) -> BluetoothProfileManager:
        mgr = getattr(self, "_bt_profile_manager", None)
        if mgr is None:
            mgr = BluetoothProfileManager(self)
            self._bt_profile_manager = mgr
        return mgr

    @rpc_safe
    async def get_bt_audio_profiles(self) -> dict:
        mgr = self._get_bt_profile_manager()
        profiles = mgr.get_profiles()
        return {
            "ok": True,
            "profiles": profiles,
            "active_bt_prefix": getattr(mgr, "_active_bt_prefix", None),
        }

    @rpc_safe
    async def save_bt_audio_profile(self, sink_or_prefix: str, profile: dict) -> dict:
        mgr = self._get_bt_profile_manager()
        try:
            saved = mgr.save_profile(sink_or_prefix, profile if isinstance(profile, dict) else {})
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        return {"ok": True, "profile": saved, "profiles": mgr.get_profiles()}

    @rpc_safe
    async def delete_bt_audio_profile(self, prefix: str) -> dict:
        mgr = self._get_bt_profile_manager()
        return mgr.delete_profile(prefix)

    @rpc_safe
    async def save_current_bt_device_profile(self, sink_name: str, display_name: str = "") -> dict:
        mgr = self._get_bt_profile_manager()
        try:
            saved = mgr.save_current_device_as_profile(sink_name, display_name=display_name)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        return {"ok": True, "profile": saved, "profiles": mgr.get_profiles()}

    @rpc_safe
    async def set_overlay_muted(self, active: bool) -> dict:
        return await volume.set_overlay_muted_rpc(self, bool(active))

    @rpc_safe
    async def set_sink_latency_offset(self, sink_key: str, offset_ms: int) -> dict:
        """Persist clamped AV latency offset (-500..+500 ms) for a sink key or global fallback (DSP-05)."""
        key = str(sink_key or "").strip()
        try:
            raw_int = int(round(float(offset_ms)))
        except (TypeError, ValueError):
            raw_int = 0
        clamped = max(-500, min(500, raw_int))
        settings = getattr(self, "_settings", None)
        if not isinstance(settings, dict):
            self._settings = {}
            settings = self._settings
        if not key or key.lower() == "global":
            settings["audio_latency_offset_ms"] = clamped
        else:
            sink_map = settings.get("sink_latency_offsets")
            if not isinstance(sink_map, dict):
                sink_map = {}
            sink_map[key] = clamped
            settings["sink_latency_offsets"] = sink_map
        _save_settings(settings)
        mgr = self._get_bt_profile_manager()
        return {
            "ok": True,
            "sink_key": key or "global",
            "offset_ms": clamped,
            "effective_latency_offset_ms": mgr.resolve_effective_latency_offset_ms(
                None if (not key or key.lower() == "global") else key
            ),
        }

    @rpc_safe
    async def get_effective_latency_offset(self, sink_name: str | None = None) -> dict:
        mgr = self._get_bt_profile_manager()
        offset_ms = mgr.resolve_effective_latency_offset_ms(sink_name)
        return {
            "ok": True,
            "sink_name": sink_name,
            "offset_ms": offset_ms,
        }

    # ── Offline Voice Search RPCs (Phase 43) ───────────────────

    def _get_voice_search_service(self):
        svc = getattr(self, "_voice_search_service", None)
        if svc is None:
            from py_modules.features.voice.service import VoiceSearchService

            svc = VoiceSearchService(self)
            self._voice_search_service = svc
        return svc

    @rpc_safe
    async def get_voice_search_status(self) -> dict:
        """Return offline voice search capability and current state snapshot."""
        try:
            status = await self._get_voice_search_service().get_status()
            return {"ok": True, **status}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def list_voice_sources(self) -> dict:
        """Enumerate available PipeWire microphone sources (excluding .monitor sinks)."""
        try:
            from py_modules.features.voice.engine import list_mic_sources

            sources = await list_mic_sources()
            return {"ok": True, "sources": sources}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def start_voice_search(self, trigger_source: str = "ui") -> dict:
        """Start offline voice capture or toggle-stop if already listening."""
        try:
            return await self._get_voice_search_service().start(source=str(trigger_source or "ui"))
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def stop_voice_search(self) -> dict:
        """Request immediate stop of any active offline voice capture."""
        try:
            return self._get_voice_search_service().stop()
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def download_voice_model(self, model_id: str) -> dict:
        """Validate model_id and download a SHA256-verified Whisper GGML model."""
        try:
            from py_modules.features.voice.models import download_model, validate_model_id

            valid_id = validate_model_id(model_id)
            return await _exec(download_model, valid_id)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def delete_voice_model(self, model_id: str) -> dict:
        """Validate model_id and safely remove an installed Whisper GGML model."""
        try:
            from py_modules.features.voice.models import delete_voice_model, validate_model_id

            valid_id = validate_model_id(model_id)
            return await _exec(delete_voice_model, valid_id)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def install_voice_binary(self, url: str, sha256: str) -> dict:
        """Download and SHA256-verify an external STT binary into CACHE_DIR/voice_bin."""
        try:
            from py_modules.features.voice.models import install_binary

            dest_path = os.path.join(str(CACHE_DIR), "voice_bin", "whisper-cli")
            return await _exec(install_binary, url, sha256, dest_path)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ── Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations ──

    def _get_pocket_mode(self) -> PocketModeService:
        svc = getattr(self, "_pocket_mode", None)
        if svc is None:
            svc = PocketModeService()
            self._pocket_mode = svc
        return svc

    def _get_ha_emitter(self) -> HomeAssistantEmitter:
        svc = getattr(self, "_ha_emitter", None)
        if svc is None:
            svc = HomeAssistantEmitter()
            self._ha_emitter = svc
        return svc

    def _get_flatpak_installer(self) -> FlatpakInstallerService:
        svc = getattr(self, "_flatpak_installer", None)
        if svc is None:
            svc = FlatpakInstallerService(emit_fn=lambda ev, data: decky.emit(ev, data))
            self._flatpak_installer = svc
        return svc

    @rpc_safe
    async def get_track_canvas(self, track_uri: str) -> dict:
        """Resolve a validated Spotify Canvas looping video URL via CDP, or fall back."""
        try:
            from py_modules.integrations.cdp.canvas import get_track_canvas_url

            settings = getattr(self, "_settings", {}) or {}
            enabled = bool(settings.get("canvas_enabled", False))
            pg = getattr(self, "_power_governor", None)
            eco_status = None
            if pg is not None and hasattr(pg, "get_status"):
                with contextlib.suppress(Exception):
                    eco_status = pg.get_status()
            return await _exec(
                get_track_canvas_url,
                str(track_uri or ""),
                enabled=enabled,
                eco_status=eco_status,
            )
        except Exception as e:
            return {"ok": True, "canvas_url": "", "fallback": True, "reason": str(e)}

    @rpc_safe
    async def enter_pocket_mode(self, auto_triggered: bool = False) -> dict:
        """Activate OLED Pocket Mode and dim system backlight with crash-safe snapshot."""
        try:
            sm = getattr(self, "_soundtrack_manager", None)
            is_game_running = bool(getattr(sm, "_active_app_id", None))
            ds = getattr(self, "_dock_switcher", None)
            is_docked = bool(getattr(self, "_tv_mode_active", False) or getattr(ds, "is_docked", False))
            res = await _exec(
                self._get_pocket_mode().enter,
                is_game_running=is_game_running,
                is_docked=is_docked,
                auto_triggered=bool(auto_triggered),
            )
            if res.get("ok"):
                with contextlib.suppress(Exception):
                    await decky.emit("pocket_mode_changed", res)
            return res
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def exit_pocket_mode(self) -> dict:
        """Deactivate Pocket Mode and restore previous backlight brightness."""
        try:
            res = await _exec(self._get_pocket_mode().exit)
            if res.get("ok"):
                with contextlib.suppress(Exception):
                    await decky.emit("pocket_mode_changed", res)
            return res
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def get_pocket_mode_status(self) -> dict:
        """Return current Pocket Mode backlight state."""
        try:
            return await _exec(self._get_pocket_mode().get_status)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def send_wol_packet(
        self,
        mac: str,
        broadcast_ip: str = "255.255.255.255",
        port: int = 9,
    ) -> dict:
        """Send a pure-stdlib 102-byte Wake-on-LAN UDP magic packet."""
        try:
            from py_modules.features.wol import send_magic_packet

            return await _exec(send_magic_packet, mac, broadcast_ip, int(port))
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def check_wol_host_status(self, host: str, check_port: int = 22) -> dict:
        """Check whether a Wake-on-LAN host is reachable via TCP or ping."""
        try:
            from py_modules.features.wol import check_host_reachable

            return await _exec(check_host_reachable, host, int(check_port))
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def save_ha_secrets(
        self,
        webhook_token: str | None = None,
        mqtt_username: str | None = None,
        mqtt_password: str | None = None,
    ) -> dict:
        """Persist Home Assistant credentials into 0o600 ha_secrets.json (never logged)."""
        try:
            saved = await _exec(
                self._get_ha_emitter().save_secrets,
                webhook_token=webhook_token,
                mqtt_username=mqtt_username,
                mqtt_password=mqtt_password,
            )
            return {
                "ok": True,
                "has_webhook_token": bool(saved.get("webhook_token")),
                "has_mqtt_credentials": bool(saved.get("mqtt_username") or saved.get("mqtt_password")),
            }
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def clear_ha_secrets(self) -> dict:
        """Remove persisted Home Assistant credentials file."""
        try:
            await _exec(self._get_ha_emitter().clear_secrets)
            return {"ok": True, "has_webhook_token": False, "has_mqtt_credentials": False}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def get_ha_status(self) -> dict:
        """Return Home Assistant emitter configuration flags without exposing secret values."""
        try:
            secrets = await _exec(self._get_ha_emitter().load_secrets)
            settings = getattr(self, "_settings", {}) or {}
            return {
                "ok": True,
                "enabled": bool(settings.get("ha_enabled", False)),
                "has_webhook_token": bool(secrets.get("webhook_token")),
                "has_mqtt_credentials": bool(secrets.get("mqtt_username") or secrets.get("mqtt_password")),
                "webhook_configured": bool(str(settings.get("ha_webhook_url") or "").strip()),
                "mqtt_configured": bool(str(settings.get("ha_mqtt_host") or "").strip()),
                "allow_non_local": bool(settings.get("ha_allow_non_local", False)),
                "privacy_redact": bool(settings.get("ha_privacy_redact", False)),
            }
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def test_ha_emit(self) -> dict:
        """Send an immediate test event through configured HA Webhook/MQTT channels."""
        try:
            settings = getattr(self, "_settings", {}) or {}
            return await self._get_ha_emitter().emit_test(settings)
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def get_spotify_flatpak_status(self, refresh: bool = False) -> dict:
        """Return Spotify Flatpak detection and installer state."""
        try:
            status = await _exec(self._get_flatpak_installer().get_status, refresh=bool(refresh))
            return {"ok": True, **status}
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def start_spotify_flatpak_install(self) -> dict:
        """Start a UID 1000 user-scope Spotify Flatpak installation."""
        try:
            return await self._get_flatpak_installer().start_install()
        except Exception as e:
            return {"ok": False, "error": str(e)}

    @rpc_safe
    async def cancel_spotify_flatpak_install(self) -> dict:
        """Cancel an in-progress Spotify Flatpak installation."""
        try:
            return await self._get_flatpak_installer().cancel_install()
        except Exception as e:
            return {"ok": False, "error": str(e)}

    # ── Client Window, Audio Sinks, Resilience, MPRIS ──────────

    @rpc_safe
    async def get_spotify_client_auth_status(self) -> dict:
        return await system.get_client_auth_status()

    @rpc_safe
    async def create_playlist(self, name: str, public: bool = False, description: str = "") -> dict:
        return await library_playlists.create_playlist(self, name, public, description)

    @rpc_safe
    async def update_playlist_details(self, playlist_id: str, name: str, description: str = "") -> dict:
        return await library_playlists.update_playlist_details(self, playlist_id, name, description)

    @rpc_safe
    async def delete_playlist(self, playlist_id: str) -> dict:
        return await library_playlists.delete_playlist(self, playlist_id)

    @rpc_safe
    async def reorder_playlist_tracks(
        self,
        playlist_id: str,
        range_start: int,
        insert_before: int,
        snapshot_id: str = "",
        track_uri: str = "",
    ) -> dict:
        return await library_playlists.reorder_playlist_tracks(
            self,
            playlist_id,
            range_start,
            insert_before,
            snapshot_id=snapshot_id,
            track_uri=track_uri,
        )

    @rpc_safe
    async def remove_track_from_playlist(
        self,
        playlist_id: str,
        track_uri: str,
        position: int | None = None,
        uid: str = "",
    ) -> dict:
        return await library_playlists.remove_track_from_playlist(self, playlist_id, track_uri, position, uid)

    @rpc_safe
    async def get_audio_sinks(self) -> dict:
        return await volume.get_audio_sinks(self)

    @rpc_safe
    async def set_audio_sink(self, sink_name: str) -> dict:
        return await volume.set_audio_sink(sink_name, plugin=self)

    @rpc_safe
    async def get_resilience_status(self) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        return self._bookmark_manager.get_status_dict(self)

    @rpc_safe
    async def restore_bookmark(self) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        return await self._bookmark_manager.restore_held_bookmark()

    @rpc_safe
    async def dismiss_bookmark(self) -> dict:
        if not getattr(self, "_bookmark_manager", None):
            self._bookmark_manager = self._create_bookmark_manager()
        return await self._bookmark_manager.dismiss_held_bookmark()

    @rpc_safe
    async def get_mpris_status(self) -> dict:
        if not getattr(self, "_mpris_bridge", None):
            self._mpris_bridge = mpris.MprisBridge(self)
        return self._mpris_bridge.get_status_dict()

    # ── Library, Podcasts & Discovery RPCs ─────────────────────

    @rpc_safe
    async def get_liked_tracks(self, offset: int = 0, fetch_all: bool = True) -> dict:
        return await library_catalog.get_liked_tracks(self, offset, fetch_all=fetch_all)

    @rpc_safe
    async def get_saved_episodes(self, offset: int = 0) -> dict:
        return await library_podcasts.get_saved_episodes(self, offset)

    @rpc_safe
    async def get_saved_shows(self, offset: int = 0) -> dict:
        return await library_podcasts.get_saved_shows(self, offset)

    @rpc_safe
    async def get_show_episodes(self, show_id: str, offset: int = 0) -> dict:
        return await library_podcasts.get_show_episodes(self, show_id, offset)

    @rpc_safe
    async def get_saved_albums(self, offset: int = 0) -> dict:
        return await library_catalog.get_saved_albums(self, offset)

    @rpc_safe
    async def get_album_tracks(self, album_id: str, offset: int = 0) -> dict:
        return await library_catalog.get_album_tracks(self, album_id, offset)

    @rpc_safe
    async def get_followed_artists(self) -> dict:
        return await library_catalog.get_followed_artists(self)

    @rpc_safe
    async def get_artist_albums(self, artist_id: str, offset: int = 0) -> dict:
        return await library_catalog.get_artist_albums(self, artist_id, offset)

    @rpc_safe
    async def get_artist_top_tracks(self, artist_id: str) -> dict:
        return await library_catalog.get_artist_top_tracks(self, artist_id)

    @rpc_safe
    async def get_artist_info(self, artist_id: str) -> dict:
        return await rpc_library.get_artist_info(self, artist_id)

    @rpc_safe
    async def get_artist_all_tracks(
        self,
        artist_id: str,
        album_offset: int = 0,
        album_limit: int = 10,
    ) -> dict:
        return await rpc_library.get_artist_all_tracks(self, artist_id, album_offset, album_limit)

    @rpc_safe
    async def get_recently_played(self, limit: int = 30) -> dict:
        return await library_catalog.get_recently_played(self, limit)

    @rpc_safe
    async def get_discovery_feed(self, time_range: str = "medium_term", force_refresh: bool = False) -> dict:
        return await library_discovery.get_discovery_feed(
            self,
            time_range=time_range,
            force_refresh=force_refresh,
        )

    @rpc_safe
    async def get_search_browse_categories(self) -> dict:
        return await library_discovery.get_search_browse_categories(self)

    @rpc_safe
    async def get_browse_category_playlists(self, category_id: str, category_name: str = "") -> dict:
        return await library_discovery.get_browse_category_playlists(self, category_id, category_name)

    # ── Stats & Backup RPCs ────────────────────────────────────

    @rpc_safe
    async def get_listening_stats(self, time_range: str = "all_time") -> dict:
        return await settings_rpc.get_listening_stats(self, time_range=time_range)

    @rpc_safe
    async def reset_listening_stats(self) -> dict:
        return await settings_rpc.reset_listening_stats(self)

    @rpc_safe
    async def create_profile_backup(
        self,
        source: str = "backups",
        scope: str = "full",
        ui_state: dict[str, Any] | None = None,
    ) -> dict:
        return await settings_rpc.create_profile_backup(
            self, source=source, scope=scope, ui_state=ui_state
        )

    @rpc_safe
    async def run_safe_mode_diagnostics(self) -> dict:
        return await settings_rpc.run_safe_mode_diagnostics(self)

    @rpc_safe
    async def activate_safe_mode(
        self,
        feature_ids: list[str],
        allow_override: bool = False,
    ) -> dict:
        return await settings_rpc.activate_safe_mode(
            self, feature_ids, allow_override=allow_override
        )

    @rpc_safe
    async def restore_safe_mode_snapshot(self) -> dict:
        return await settings_rpc.restore_safe_mode_snapshot(self)

    @rpc_safe
    async def get_safe_mode_status(self) -> dict:
        return await settings_rpc.get_safe_mode_status(self)

    @rpc_safe
    async def list_profile_backups(self, source: str = "backups") -> dict:
        return await settings_rpc.list_profile_backups(self, source=source)

    @rpc_safe
    async def preview_profile_backup(self, filename: str, source: str = "backups") -> dict:
        return await settings_rpc.preview_profile_backup(self, filename, source=source)

    @rpc_safe
    async def restore_profile_backup(
        self,
        filename: str,
        mode: str = "merge",
        source: str = "backups",
        allow_unverified: bool = False,
    ) -> dict:
        return await settings_rpc.restore_profile_backup(
            self, filename, mode=mode, source=source, allow_unverified=allow_unverified
        )

    @rpc_safe
    async def delete_profile_backup(self, filename: str, source: str = "backups") -> dict:
        return await settings_rpc.delete_profile_backup(self, filename, source=source)

    @rpc_safe
    async def get_cache_usage(self) -> dict:
        quota_mb = int(self._settings.get("cache_quota_mb", 500) or 500)
        storage = getattr(self, "_storage", None)
        if storage is None:
            return {
                "ok": False,
                "error": "Storage not initialized",
                "used_bytes": 0,
                "used_mb": 0.0,
                "quota_mb": quota_mb,
                "entry_count": 0,
            }
        usage = storage.get_cache_usage(quota_mb=quota_mb)
        return {"ok": True, **usage}

    @rpc_safe
    async def clear_all_cache(self) -> dict:
        storage = getattr(self, "_storage", None)
        if storage is None:
            return {"ok": False, "error": "Storage not initialized", "cleared_entries": 0, "freed_bytes": 0}
        res = storage.clear_all_cache()
        return {"ok": True, **res}

    @rpc_safe
    async def get_storage_usage(self) -> dict:
        return await settings_rpc.get_storage_usage(self)

    @rpc_safe
    async def clear_image_cache(self) -> dict:
        return await settings_rpc.clear_image_cache(self)

    @rpc_safe
    async def clear_spotify_cache(self) -> dict:
        return await settings_rpc.clear_spotify_cache(self)

    @rpc_safe
    async def get_decky_health(self) -> dict:
        return await settings_rpc.get_decky_health(self)

    @rpc_safe
    async def factory_reset(self, preserve_backups: bool = True) -> dict:
        return await settings_rpc.factory_reset(self, preserve_backups=preserve_backups)

    @rpc_safe
    async def export_diagnostics_zip(self) -> dict:
        return await settings_rpc.export_diagnostics_zip(self)

    # ── Search, Radio, Lyrics, Images, Devices ─────────────────

    @rpc_safe
    async def search_spotify(
        self,
        query: str,
        types: str = "track,artist,album,playlist",
        limit: int = 50,
        offset: int = 0,
    ) -> dict:
        return await library_discovery.search_spotify(self, query, types, limit, offset)

    @rpc_safe
    async def get_track_recommendations(self, seed_track_id: str, limit: int = 25) -> dict:
        return await library_discovery.get_track_recommendations(self, seed_track_id, limit)

    @rpc_safe
    async def start_radio(
        self,
        seed_type: str,
        seed_id: str,
        seed_uri: str = "",
        seed_name: str = "",
        artist_name: str = "",
    ) -> dict:
        return await rpc_playback.start_radio(self, seed_type, seed_id, seed_uri, seed_name, artist_name)

    @rpc_safe
    async def get_lyrics(
        self,
        track_name: str,
        artist_name: str,
        duration_sec: int = 0,
        provider_offset: int = 0,
        track_id: str = "",
        force_refresh: bool = False,
    ) -> dict:
        return await playback_lyrics.get_lyrics(
            self,
            track_name,
            artist_name,
            duration_sec,
            provider_offset,
            track_id,
            force_refresh,
        )

    @rpc_safe
    async def get_track_lyrics_offset(self, track_id: str) -> dict:
        return await playback_lyrics.get_track_lyrics_offset(track_id)

    @rpc_safe
    async def set_track_lyrics_offset(self, track_id: str, offset_ms: int) -> dict:
        return await playback_lyrics.set_track_lyrics_offset(track_id, offset_ms, plugin_or_ctx=self)

    @rpc_safe
    async def get_offline_outbox_state(self) -> dict:
        return library_offline.get_offline_outbox_state()

    @rpc_safe
    async def replay_offline_mutations(self) -> dict:
        return await library_offline.replay_offline_mutations(self)

    @rpc_safe
    async def clear_offline_outbox(self, status: str | None = None) -> dict:
        return library_offline.clear_offline_outbox(status=status)

    @rpc_safe
    async def dismiss_failed_outbox_items(self) -> dict:
        return library_offline.dismiss_failed_outbox_items()

    @rpc_safe
    async def clear_lyrics_cache(self) -> dict:
        return await playback_lyrics.clear_lyrics_cache()

    @rpc_safe
    async def get_image(self, url: str) -> dict:
        return await library_catalog.get_image(url)

    async def _shutdown_system(self) -> dict:
        return await system.shutdown_system()

    @rpc_safe
    async def play_tracks(
        self,
        context_uri: str | None = None,
        offset_uri: str | None = None,
        uris: list | None = None,
        position: int = 0,
        position_ms: int | None = None,
    ) -> dict:
        return await playback_controls.play_tracks(self, context_uri, offset_uri, uris, position, position_ms)

    play_track = play_tracks
    toggle_like = toggle_like_track
    set_native_mix = set_native_playlist_mix

    @rpc_safe
    async def get_devices(self) -> dict:
        return await playback_controls.get_devices(self)

    @rpc_safe
    async def transfer_playback(self, device_id: str) -> dict:
        return await playback_controls.transfer_playback(self, device_id)

    @rpc_safe
    async def pull_playback_to_deck(self) -> dict:
        return await playback_controls.pull_playback_to_deck(self)

    @rpc_safe
    async def set_device_volume(self, device_id: str, volume_percent: int) -> dict:
        return await volume.set_device_volume(self, device_id, volume_percent)

    @rpc_safe
    async def quick_play_pinned(self, uri: str, item_type: str = "playlist") -> dict:
        return await playback_controls.quick_play_pinned(self, uri, item_type)

    @rpc_safe
    async def play_ai_dj(self, uri: str = "spotify:playlist:37i9dQZF1EYkqdzj48dyYq") -> dict:
        return await playback_controls.play_ai_dj(self, uri)

    # ── Offline Downloads, Travel Mode & Spotify Jam ───────────

    def _get_offline_storage_path(self) -> str:
        return library_offline._get_offline_storage_path(self)

    def _get_offline_min_free_gb(self) -> float:
        return library_offline._get_offline_min_free_gb(self)

    @staticmethod
    def _is_cdp_not_ready_error(res: dict | None) -> bool:
        return library_offline._is_cdp_not_ready_error(res)

    @rpc_safe
    async def toggle_offline_download(self, uri: str, download: bool = True, item_meta: dict | None = None) -> dict:
        return await library_offline.toggle_offline_download(self, uri, download, item_meta)

    async def _get_offline_status(self, uris: list[str] | None = None) -> dict:
        return await library_offline.get_offline_status(self, uris)

    @rpc_safe
    async def get_offline_downloads_list(self) -> dict:
        return await library_offline.get_offline_downloads_list(self)

    @rpc_safe
    async def remove_all_offline_downloads(self) -> dict:
        return await library_offline.remove_all_offline_downloads(self)

    @rpc_safe
    async def set_offline_storage_path(self, path: str) -> dict:
        return await library_offline.set_offline_storage_path(self, path)

    @rpc_safe
    async def set_travel_mode(self, enabled: bool, manual: bool = True, auto_enabled: bool | None = None) -> dict:
        return await library_offline.set_travel_mode(self, enabled, manual=manual, auto_enabled=auto_enabled)

    @rpc_safe
    async def start_spotify_jam(self) -> dict:
        return await library_jam.start_spotify_jam(self)

    @rpc_safe
    async def get_jam_status(self) -> dict:
        return await library_jam.get_jam_status(self)

    @rpc_safe
    async def end_spotify_jam(self) -> dict:
        return await library_jam.end_spotify_jam(self)

    # ── Phase 40: Local Music Library & Multi-Account ─────────

    def _get_local_scanner(self) -> LocalMusicScanner:
        scanner = getattr(self, "_local_scanner", None)
        if scanner is None:
            scanner = LocalMusicScanner(
                storage=getattr(self, "_storage", None),
                extra_dirs=list(self._settings.get("local_music_dirs") or []),
            )
            self._local_scanner = scanner
        else:
            scanner._storage = getattr(self, "_storage", None)
            scanner._extra_dirs = list(self._settings.get("local_music_dirs") or [])
        return scanner

    def _get_local_player(self) -> LocalPlayerManager:
        player = getattr(self, "_local_player", None)
        if player is None:
            player = LocalPlayerManager(self)
            self._local_player = player
            if getattr(self, "_ctx", None) is not None:
                self._ctx.services["local_player"] = player
        return player

    def _get_profiles_manager(self) -> ProfileManager:
        pm = getattr(self, "_profiles_manager", None)
        if pm is None:
            settings_dir = os.path.dirname(os.path.abspath(SETTINGS_FILE))
            pm = ProfileManager(settings_dir)
            pm.load_or_migrate(legacy_settings=self._settings)
            self._profiles_manager = pm
        return pm

    @staticmethod
    def _strip_profile_secrets(profiles: list[dict]) -> list[dict]:
        sanitized: list[dict] = []
        for entry in profiles:
            if not isinstance(entry, dict):
                continue
            sanitized.append(
                {k: v for k, v in entry.items() if k not in ("access_token", "refresh_token", "token_expires_at")}
            )
        return sanitized

    @rpc_safe
    async def scan_local_music(self, force: bool = False) -> dict:
        scanner = self._get_local_scanner()
        extra_dirs = list(self._settings.get("local_music_dirs") or [])
        summary = await _exec(scanner.scan, extra_dirs, bool(force))
        return {"ok": True, **summary}

    @rpc_safe
    async def get_local_library(self, group_by: str = "all", query: str = "") -> dict:
        mode = str(group_by or "all").strip().lower()
        if mode not in ("all", "tracks", "artists", "albums", "folders"):
            mode = "all"
        q = str(query or "").strip().lower()
        scanner = self._get_local_scanner()
        folders = await _exec(scanner.get_configured_roots)
        storage = getattr(self, "_storage", None)
        tracks: list[dict] = []
        if storage is not None and hasattr(storage, "list_local_tracks"):
            raw_tracks = await _exec(storage.list_local_tracks, q)
            if isinstance(raw_tracks, list):
                tracks = raw_tracks

        artists_map: dict[str, dict] = {}
        albums_map: dict[str, dict] = {}
        for t in tracks:
            artist = str(t.get("artist") or "Unknown Artist")
            album = str(t.get("album") or "Unknown Album")
            cover_key = t.get("cover_key")
            artwork_url = f"local-cover://{cover_key}" if cover_key else None
            a_entry = artists_map.setdefault(
                artist,
                {"name": artist, "track_count": 0, "album_count": 0, "albums": set(), "artwork_url": artwork_url},
            )
            a_entry["track_count"] += 1
            a_entry["albums"].add(album)
            alb_key = f"{album}\x00{artist}"
            alb_entry = albums_map.setdefault(
                alb_key,
                {
                    "name": album,
                    "artist": artist,
                    "year": t.get("year"),
                    "track_count": 0,
                    "artwork_url": artwork_url,
                },
            )
            alb_entry["track_count"] += 1

        artists = sorted(
            (
                {
                    "name": v["name"],
                    "track_count": v["track_count"],
                    "album_count": len(v["albums"]),
                    "artwork_url": v["artwork_url"],
                }
                for v in artists_map.values()
            ),
            key=lambda x: x["name"].lower(),
        )
        albums = sorted(albums_map.values(), key=lambda x: x["name"].lower())
        return {
            "ok": True,
            "group_by": mode,
            "tracks": tracks,
            "artists": artists,
            "albums": albums,
            "folders": folders,
        }

    @rpc_safe
    async def play_local_track(self, path: str, queue_paths: list[str] | None = None) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Invalid local file path"}
        clean_path = path.strip()
        if any(ord(ch) < 32 or ord(ch) == 127 for ch in clean_path):
            return {"ok": False, "error": "Invalid characters in local file path"}
        player = self._get_local_player()
        safe_queue = (
            [str(p).strip() for p in queue_paths if isinstance(p, str) and p.strip()]
            if isinstance(queue_paths, list)
            else None
        )
        return await player.play_file(clean_path, queue_paths=safe_queue)

    @rpc_safe
    async def control_local_playback(self, action: str, position_ms: int | None = None) -> dict:
        act = str(action or "").strip().lower()
        player = self._get_local_player()
        if act == "pause":
            return await player.pause()
        if act == "resume":
            return await player.resume()
        if act == "stop":
            return await player.stop()
        if act == "next":
            return await player.next_track()
        if act == "previous":
            return await player.previous_track()
        if act == "seek":
            if position_ms is None or isinstance(position_ms, bool):
                return {"ok": False, "error": "position_ms is required for seek"}
            return await player.seek(int(position_ms))
        return {"ok": False, "error": f"Unknown local playback action: {act}"}

    @rpc_safe
    async def queue_local_track_next(self, path: str) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Invalid local file path"}
        player = self._get_local_player()
        return player.play_next(path.strip())

    @rpc_safe
    async def refresh_local_track_metadata(self, path: str) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Invalid local file path"}
        clean_path = os.path.normpath(os.path.expanduser(path.strip()))
        scanner = self._get_local_scanner()
        from pathlib import Path

        roots = [Path(r["path"]).resolve(strict=False) for r in scanner.get_configured_roots()]
        containing_root = is_path_within_roots(Path(clean_path), roots)
        if containing_root is None:
            return {"ok": False, "error": "Path is outside configured music folders"}

        def _refresh() -> dict:
            if not os.path.isfile(clean_path):
                return {"ok": False, "error": "File not found"}
            st = os.stat(clean_path)
            meta = parse_audio_metadata(clean_path, allowed_roots=roots)
            row = {
                "path": clean_path,
                "root_dir": str(containing_root),
                "size_bytes": st.st_size,
                "mtime": st.st_mtime,
                "title": meta.title,
                "artist": meta.artist,
                "album": meta.album,
                "album_artist": meta.album_artist,
                "track_no": meta.track_no,
                "year": meta.year,
                "duration_ms": meta.duration_ms,
                "format": meta.format,
                "cover_key": None,
                "updated_at": time.time(),
            }
            storage = getattr(self, "_storage", None)
            if storage is not None and hasattr(storage, "upsert_local_tracks"):
                storage.upsert_local_tracks([row])
            return {"ok": True, "track": row}

        return await _exec(_refresh)

    @rpc_safe
    async def add_local_music_folder(self, path: str) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Folder path is required"}
        if any(ord(ch) < 32 or ord(ch) == 127 for ch in path):
            return {"ok": False, "error": "Folder path contains invalid control characters"}
        normalized = os.path.normpath(os.path.expanduser(path.strip()))
        current = list(self._settings.get("local_music_dirs") or [])
        existing_keys = {os.path.normcase(os.path.normpath(p)) for p in current if isinstance(p, str)}
        if os.path.normcase(normalized) not in existing_keys:
            current.append(normalized)
            self._settings["local_music_dirs"] = current
            _save_settings(self._settings)
        scanner = self._get_local_scanner()
        folders = await _exec(scanner.get_configured_roots, current)
        return {"ok": True, "local_music_dirs": current, "folders": folders}

    @rpc_safe
    async def remove_local_music_folder(self, path: str) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Folder path is required"}
        target_key = os.path.normcase(os.path.normpath(os.path.expanduser(path.strip())))
        current = list(self._settings.get("local_music_dirs") or [])
        updated = [
            p
            for p in current
            if isinstance(p, str) and os.path.normcase(os.path.normpath(os.path.expanduser(p.strip()))) != target_key
        ]
        self._settings["local_music_dirs"] = updated
        _save_settings(self._settings)
        scanner = self._get_local_scanner()
        folders = await _exec(scanner.get_configured_roots, updated)
        return {"ok": True, "local_music_dirs": updated, "folders": folders}

    @rpc_safe
    async def get_profiles(self) -> dict:
        pm = self._get_profiles_manager()
        profiles = self._strip_profile_secrets(pm.list_profiles())
        return {
            "ok": True,
            "active_profile_id": pm.get_active_profile_id(),
            "profiles": profiles,
            "max_profiles": MAX_PROFILES,
        }

    @rpc_safe
    async def switch_profile(self, profile_id: str) -> dict:
        try:
            pid = sanitize_profile_id(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        return await oauth_server.switch_active_profile(self, pid)

    @rpc_safe
    async def remove_profile(self, profile_id: str) -> dict:
        try:
            pid = sanitize_profile_id(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        pm = self._get_profiles_manager()
        prev_active = pm.get_active_profile_id()
        res = pm.remove_profile(pid)
        if not res.get("ok"):
            return res
        storage = getattr(self, "_storage", None)
        if storage is not None and hasattr(storage, "delete_profile_data"):
            with contextlib.suppress(Exception):
                storage.delete_profile_data(pid)
        new_active = res.get("active_profile_id")
        if prev_active == pid:
            if new_active:
                await oauth_server.switch_active_profile(self, new_active)
            else:
                self._access_token = None
                self._refresh_token = None
                self._token_expires_at = 0
                if storage is not None and hasattr(storage, "set_active_profile_id"):
                    with contextlib.suppress(Exception):
                        storage.set_active_profile_id("default")
        profiles = self._strip_profile_secrets(pm.list_profiles())
        with contextlib.suppress(Exception):
            await decky.emit(
                "profiles_changed",
                {
                    "active_profile_id": new_active,
                    "profiles": profiles,
                    "removed_profile_id": pid,
                },
            )
        return {**res, "profiles": profiles}

    @rpc_safe
    async def rename_profile(self, profile_id: str, nickname: str) -> dict:
        try:
            pid = sanitize_profile_id(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        pm = self._get_profiles_manager()
        res = pm.rename_profile(pid, str(nickname or ""))
        if res.get("ok"):
            profiles = self._strip_profile_secrets(pm.list_profiles())
            with contextlib.suppress(Exception):
                await decky.emit(
                    "profiles_changed",
                    {
                        "active_profile_id": pm.get_active_profile_id(),
                        "profiles": profiles,
                    },
                )
        return res

    @rpc_safe
    async def get_steam_users(self) -> dict:
        pm = self._get_profiles_manager()
        users = await _exec(pm.discover_steam_users)
        return {"ok": True, "users": users}

    @rpc_safe
    async def link_profile_to_steam_user(self, profile_id: str, steam_id64: str | None = None) -> dict:
        try:
            pid = sanitize_profile_id(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}
        pm = self._get_profiles_manager()
        steam_name = None
        if isinstance(steam_id64, str) and steam_id64.strip():
            clean_id = steam_id64.strip()
            users = await _exec(pm.discover_steam_users)
            match = next((u for u in users if u.get("steam_id64") == clean_id), None)
            if isinstance(match, dict):
                steam_name = match.get("display_name") or match.get("persona_name") or match.get("account_name")
        res = pm.link_steam_user(pid, steam_id64, steam_name=steam_name)
        if res.get("ok"):
            profiles = self._strip_profile_secrets(pm.list_profiles())
            with contextlib.suppress(Exception):
                await decky.emit(
                    "profiles_changed",
                    {
                        "active_profile_id": pm.get_active_profile_id(),
                        "profiles": profiles,
                    },
                )
        return res

    @rpc_safe
    async def notify_active_steam_user(self, steam_id64: str) -> dict:
        if not isinstance(steam_id64, str) or not steam_id64.strip():
            return {"ok": False, "error": "Invalid steam_id64"}
        self._get_profiles_manager()
        return await oauth_server.handle_active_steam_user(self, steam_id64.strip())

    # ── Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts ──

    @rpc_safe
    async def scan_playlist_issues(
        self,
        playlist_id: str,
        fuzzy: bool = False,
        keep_policy: str = "oldest",
    ) -> dict:
        try:
            return await library_playlists.scan_playlist_issues(
                self,
                playlist_id,
                fuzzy=bool(fuzzy),
                keep_policy=str(keep_policy or "oldest"),
            )
        except Exception as exc:
            decky.logger.error("scan_playlist_issues failed: %s", exc)
            return {"ok": False, "error": str(exc)}

    @rpc_safe
    async def clean_playlist_tracks(
        self,
        playlist_id: str,
        items_to_remove: list,
        snapshot_id: str = "",
    ) -> dict:
        try:
            return await library_playlists.clean_playlist_tracks(
                self,
                playlist_id,
                items_to_remove,
                snapshot_id=str(snapshot_id or ""),
            )
        except Exception as exc:
            decky.logger.error("clean_playlist_tracks failed: %s", exc)
            return {"ok": False, "error": str(exc)}

    @rpc_safe
    async def undo_playlist_clean(self, undo_id: str) -> dict:
        try:
            return await library_playlists.undo_playlist_clean(self, undo_id)
        except Exception as exc:
            decky.logger.error("undo_playlist_clean failed: %s", exc)
            return {"ok": False, "error": str(exc)}

    @rpc_safe
    async def get_audio_features(
        self,
        track_ids: list,
        allow_external_fallback: bool | None = None,
    ) -> dict:
        try:
            token = await self._ensure_token()
            storage = getattr(self, "_storage", None)
            return await _exec(
                lambda: library_audio_features.get_audio_features(
                    track_ids,
                    allow_external_fallback=allow_external_fallback,
                    token=token,
                    plugin=self,
                    storage=storage,
                )
            )
        except Exception as exc:
            decky.logger.error("get_audio_features failed: %s", exc)
            return {"ok": False, "error": str(exc)}

    @rpc_safe
    async def smart_shuffle_playlist(
        self,
        playlist_id: str,
        track_uris: list | None = None,
        window_s: int = 86400,
        play: bool = False,
    ) -> dict:
        try:
            return await library_playlists.smart_shuffle_playlist(
                self,
                playlist_id,
                track_uris=track_uris,
                window_s=int(window_s),
                play=bool(play),
            )
        except Exception as exc:
            decky.logger.error("smart_shuffle_playlist failed: %s", exc)
            return {"ok": False, "error": str(exc)}

    @rpc_safe
    async def get_new_drops(
        self,
        force_refresh: bool = False,
        max_age_s: int = 21600,
        window_days: int = 30,
    ) -> dict:
        try:
            return await library_discovery.get_new_drops(
                self,
                force_refresh=bool(force_refresh),
                max_age_s=int(max_age_s),
                window_days=int(window_days),
            )
        except Exception as exc:
            decky.logger.error("get_new_drops failed: %s", exc)
            return {"ok": False, "error": str(exc)}

    @rpc_safe
    async def refresh_new_drops(self, window_days: int = 30) -> dict:
        try:
            return await library_discovery.refresh_new_drops(
                self,
                window_days=int(window_days),
            )
        except Exception as exc:
            decky.logger.error("refresh_new_drops failed: %s", exc)
            return {"ok": False, "error": str(exc)}

    # ── OAuth & Token Lifecycle ────────────────────────────────

    @rpc_safe
    async def start_oauth(self, mode: str = "local", purpose: str = "login") -> dict:
        if purpose == "login":
            return await oauth_server.start_oauth(self, mode=mode)
        return await oauth_server.start_oauth(self, mode=mode, purpose=purpose)

    @rpc_safe
    async def get_auth_status(self) -> dict:
        return await oauth_server.get_auth_status(self)

    @rpc_safe
    async def logout_spotify(self) -> dict:
        return await oauth_server.logout_spotify(self)

    async def _handle_oauth_connection(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        await oauth_server._handle_oauth_connection(self, reader, writer)

    async def _handle_oauth_callback(self, query: str, writer: asyncio.StreamWriter):
        await oauth_server._handle_oauth_callback(self, query, writer)

    async def _send_landing_page(self, writer: asyncio.StreamWriter):
        await oauth_server._send_landing_page(self, writer)

    async def _handle_auth_redirect(self, query: str, writer: asyncio.StreamWriter):
        await oauth_server._handle_auth_redirect(self, query, writer)

    async def _redirect_to_spotify(self, client_id: str, writer: asyncio.StreamWriter):
        await oauth_server._redirect_to_spotify(self, client_id, writer)

    async def _send_html(self, writer: asyncio.StreamWriter, status: int, html: str):
        await oauth_server._send_html(self, writer, status, html)

    async def _send_http_response(self, writer: asyncio.StreamWriter, status: int, body: str):
        await oauth_server._send_http_response(self, writer, status, body)

    async def _auto_shutdown_after_timeout(self):
        await oauth_server._auto_shutdown_after_timeout(self)

    async def _stop_oauth_server(self):
        await oauth_server._stop_oauth_server(self)

    async def _ensure_token(self) -> str | None:
        return await oauth_server._ensure_token(self)

    # ── Process Supervision & Polling ──────────────────────────

    async def _kill_spotify_client(self):
        await lifecycle._kill_spotify_client(self)

    async def _kill_librespot(self):
        await lifecycle._kill_librespot(self)

    def _kill_stale_librespot(self):
        lifecycle._kill_stale_librespot(self)

    @staticmethod
    def _write_pid(pid: int):
        lifecycle._write_pid(pid)

    @staticmethod
    def _clear_pid():
        lifecycle._clear_pid()

    def _start_monitor(self):
        if self._monitor_task is None or self._monitor_task.done():
            sup = getattr(self, "_supervisor", None)
            if sup is not None and sup.is_running:
                self._monitor_task = sup.spawn("process_monitor", self._monitor_process)
            else:
                self._monitor_task = asyncio.create_task(self._monitor_process())

    def _start_api_poll(self):
        if self._api_poll_task is None or self._api_poll_task.done():
            sup = getattr(self, "_supervisor", None)
            if sup is not None and sup.is_running:
                self._api_poll_task = sup.spawn("api_poll", self._poll_api_loop)
            else:
                self._api_poll_task = asyncio.create_task(self._poll_api_loop())

    async def _stop_api_poll(self):
        if self._api_poll_task and not self._api_poll_task.done():
            self._api_poll_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._api_poll_task
            self._api_poll_task = None

    async def _stop_monitor(self):
        if self._monitor_task and not self._monitor_task.done():
            self._monitor_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._monitor_task
            self._monitor_task = None

    async def _maybe_trigger_local_crossfade(
        self,
        track_id: str | None,
        is_playing: bool,
        progress_ms: int,
        duration_ms: int,
    ) -> None:
        await playback_polling._maybe_trigger_local_crossfade(self, track_id, is_playing, progress_ms, duration_ms)

    async def _poll_playback(self) -> bool:
        return await playback_polling._poll_playback(self)

    async def _refresh_audio_stream_info(self) -> None:
        await volume.refresh_audio_stream_info(self)

    async def _set_pa_volume_percent(self, percent: int) -> bool:
        return await volume.set_pa_volume_percent(self, percent)

    async def _boost_pa_volume(self):
        await volume.boost_pa_volume(self)

    async def _monitor_process(self):
        await lifecycle._monitor_process(self)

    async def _poll_api_loop(self):
        await playback_polling._poll_api_loop(self)
