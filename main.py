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


from py_modules.core import config as common  # noqa: E402
from py_modules.core import resilience, settings_rpc  # noqa: E402
from py_modules.core.app_context import AppContext  # noqa: E402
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
from py_modules.core.profiles import ProfileManager  # noqa: E402
from py_modules.core.storage import StorageService, set_active_storage  # noqa: E402
from py_modules.core.subsystems import register_all_subsystems  # noqa: E402
from py_modules.core.supervisor import TaskSupervisor  # noqa: E402
from py_modules.domains import library as rpc_library  # noqa: E402, F401
from py_modules.domains import playback as rpc_playback  # noqa: E402, F401
from py_modules.domains.audio import lifecycle  # noqa: E402, F401
from py_modules.domains.audio.device import SuspendResumeMonitor, _ensure_ssl_cert  # noqa: E402, F401
from py_modules.domains.audio.engine import (  # noqa: E402
    _cdp_set_playback_speed,  # noqa: F401
    _parse_pactl_sink_inputs,  # noqa: F401
    _update_spotify_prefs_content,  # noqa: F401
)
from py_modules.domains.library import (  # noqa: E402
    audio_features as library_audio_features,  # noqa: F401
)
from py_modules.domains.library import (  # noqa: E402
    catalog as library_catalog,  # noqa: F401
)
from py_modules.domains.library import (  # noqa: E402
    discovery as library_discovery,  # noqa: F401
)
from py_modules.domains.library import (  # noqa: E402
    jam as library_jam,  # noqa: F401
)
from py_modules.domains.library import (  # noqa: E402
    offline as library_offline,
)
from py_modules.domains.library import (  # noqa: E402
    playlists as library_playlists,  # noqa: F401
)
from py_modules.domains.library import (  # noqa: E402
    podcasts as library_podcasts,  # noqa: F401
)
from py_modules.domains.playback import (  # noqa: E402
    controls as playback_controls,  # noqa: F401
)
from py_modules.domains.playback import (  # noqa: E402
    lyrics as playback_lyrics,  # noqa: F401
)
from py_modules.domains.playback import (  # noqa: E402
    lyrics_offsets,  # noqa: F401
    volume,
)
from py_modules.domains.playback import (  # noqa: E402
    polling as playback_polling,  # noqa: F401
)
from py_modules.domains.playback import (  # noqa: E402
    queue as playback_queue,  # noqa: F401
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
from py_modules.features.local_music.scanner import LocalMusicScanner  # noqa: E402
from py_modules.features.pocket_mode import PocketModeService  # noqa: E402
from py_modules.features.sleep_timer import SleepTimerManager  # noqa: E402
from py_modules.integrations import cdp as cdp_bridge  # noqa: E402, F401
from py_modules.integrations.cdp import cdp_get_player_state as _cdp_get_player_state  # noqa: E402, F401
from py_modules.integrations.images.proxy import _image_url  # noqa: E402, F401
from py_modules.integrations.mpris import service as mpris  # noqa: E402
from py_modules.integrations.spotify import oauth_server  # noqa: E402, F401
from py_modules.integrations.spotify.client import (  # noqa: E402
    SpotifyRateLimitError,  # noqa: F401
    _parse_spotify_rootlist_folders,  # noqa: F401
    _spotify_api_request,  # noqa: F401
    is_rate_limit_breaker_open,  # noqa: F401
)
from py_modules.integrations.steam import input_watch, system, vdf_parser  # noqa: E402, F401
from py_modules.integrations.steam import mode as steamos_mode  # noqa: E402, F401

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


from py_modules.rpc import (  # noqa: E402
    AudioRpcMixin,
    EcosystemRpcMixin,
    LibraryRpcMixin,
    PlaybackRpcMixin,
    SettingsRpcMixin,
)


class Plugin(
    PlaybackRpcMixin,
    LibraryRpcMixin,
    SettingsRpcMixin,
    AudioRpcMixin,
    EcosystemRpcMixin,
):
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
        self._ctx.services["supervisor"] = self._supervisor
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

