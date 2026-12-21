import asyncio  # noqa: F401
import glob  # noqa: F401
import math  # noqa: F401
import os
import socket  # noqa: F401
import subprocess  # nosec B404 - subprocess used only for fixed-argv SteamOS helpers with shell=False  # noqa: F401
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
        sys.path.insert(0, _dir)  # pragma: no cover -- Decky Loader sys.path bootstrap


from py_modules.core import config as common  # noqa: E402
from py_modules.core import (  # noqa: E402
    lifecycle_orchestrator,  # noqa: E402
    resilience,
    settings_rpc,
)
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
from py_modules.core.decky_shim import DECK_HOME  # noqa: E402, F401
from py_modules.core.deprecation import DeprecationRegistry  # noqa: E402
from py_modules.core.feature_registry import FeatureRegistry  # noqa: E402
from py_modules.core.logging import setup_logging  # noqa: E402, F401
from py_modules.core.plugin_state import PluginState, apply_default_state  # noqa: E402
from py_modules.core.process import _build_deck_command, _exec  # noqa: E402, F401
from py_modules.core.storage import StorageService, set_active_storage  # noqa: E402, F401
from py_modules.core.subsystems import register_all_subsystems  # noqa: E402
from py_modules.core.supervisor import TaskSupervisor  # noqa: E402, F401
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
from py_modules.domains.playback.local_player import LocalPlayerManager  # noqa: E402, F401
from py_modules.features import backup, dock, eco, equalizer, soundtrack, spectrum, stats  # noqa: E402, F401
from py_modules.features.bluetooth_profiles import BluetoothProfileManager  # noqa: E402
from py_modules.features.cutscene import CutsceneDetector  # noqa: E402
from py_modules.features.flatpak_installer import FlatpakInstallerService  # noqa: E402
from py_modules.features.ha_emitter import HomeAssistantEmitter  # noqa: E402
from py_modules.features.local_music.scanner import LocalMusicScanner  # noqa: E402, F401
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
        apply_default_state(self, PluginState())
        self._volume_fader = volume.VolumeFader(self)
        self._voice_detector = volume.VoiceActivityDetector(self, self._volume_fader)
        self._soundtrack_manager = soundtrack.SoundtrackManager(self)
        self._bt_profile_manager = BluetoothProfileManager(self)
        self._cutscene_detector = CutsceneDetector(self)
        self._event_server = resilience.LibrespotEventServer(self)
        self._bookmark_manager = self._create_bookmark_manager()
        self._mpris_bridge = mpris.MprisBridge(self)
        self._pocket_mode = PocketModeService()
        self._ha_emitter = HomeAssistantEmitter()
        self._flatpak_installer = FlatpakInstallerService(emit_fn=lambda ev, data: decky.emit(ev, data))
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
        await lifecycle_orchestrator.run_plugin_main(
            self,
            decky_mod=decky,
            load_settings_fn=_load_settings,
            save_settings_fn=_save_settings,
            exec_fn=_exec,
            settings_file=SETTINGS_FILE,
            pid_file=LIBRESPOT_PID_FILE,
            suspend_monitor_cls=SuspendResumeMonitor,
        )

    async def _periodic_cache_eviction(self) -> None:
        await lifecycle_orchestrator.run_periodic_cache_eviction(self, decky_mod=decky)

    async def _periodic_watchdog(self) -> None:
        await lifecycle_orchestrator.run_periodic_watchdog(self, decky_mod=decky)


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
        await lifecycle_orchestrator.teardown_plugin_subsystems(
            self, decky_mod=decky, include_supervisor_and_timers=True
        )

    async def _on_controller_input_event(self, button: int, pressed: bool, source: str) -> None:
        try:
            await decky.emit(
                "controller_input",
                {"button": int(button), "pressed": bool(pressed), "source": source},
            )
        except Exception as e:
            decky.logger.debug("controller_input emit failed: %s", e)

    async def _on_deck_sleep(self):
        await lifecycle_orchestrator.handle_deck_sleep(self, decky_mod=decky)

    async def _on_deck_resume(self):
        await lifecycle_orchestrator.handle_deck_resume(self, decky_mod=decky)

    async def _uninstall(self):
        decky.logger.info("Deckify uninstalling")
        await lifecycle_orchestrator.teardown_plugin_subsystems(
            self, decky_mod=decky, include_supervisor_and_timers=False
        )

    async def _migration(self):
        await lifecycle_orchestrator.run_plugin_migration(self, decky_mod=decky, settings_file=SETTINGS_FILE)
