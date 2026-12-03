"""Transitional forwarding proxy preserving legacy py_modules.cdp_bridge imports and mock.patch targets."""

import sys
import time
import types

from py_modules.core.config import (
    ALLOWED_PLAYBACK_SPEEDS,
    DECK_HOME,
    SPOTIFY_CDP_PORT,
    SPOTIFY_CLIENT_CACHE_DIR,
    check_disk_guardrail,
    decky,
)
from py_modules.integrations.cdp import cache, client, discovery, library, offline, player
from py_modules.integrations.cdp.cache import (
    DISCOVERY_MIXES_CACHE_FILE,
    OFFLINE_DOWNLOADS_CACHE_FILE,
    _OFFLINE_CACHE_LOCK,
    _VALID_OFFLINE_STATES,
    _normalize_offline_progress,
    _normalize_offline_state,
    _update_offline_cache_entry,
    _write_offline_cache_unlocked,
    load_discovery_mixes_cache,
    load_offline_downloads_cache,
    save_discovery_mixes_cache,
    save_offline_downloads_cache,
)
from py_modules.integrations.cdp.client import (
    DEFAULT_CDP_TIMEOUT,
    _REGISTRY_PREAMBLE_JS,
    _safe_image_url,
    _strip_html,
    evaluate_with_registry,
    is_spotify_client_running,
    wait_for_cdp_ready,
)
from py_modules.integrations.cdp.discovery import (
    _AI_DJ_NAME_RE,
    _AI_DJ_PLAYLIST_ID,
    _BLEND_NAME_RE,
    _BROWSE_CATEGORIES_DOM_JS,
    _BROWSE_CAT_ID_RE,
    _BROWSE_JUNK_IDS,
    _CATEGORY_PLAYLISTS_DOM_JS,
    _CORE_MIX_NAME_RE,
    _DAYLIST_PLAYLIST_ID,
    _DAYLIST_SUBTITLE_RE,
    _GENERIC_MIX_NAME_RE,
    _HOME_MIXES_DOM_JS,
    _HOME_MIX_CAP,
    _HOME_MIX_ID_RE,
    _HOME_MIX_NAME_RE,
    _cdp_scrape_browse_categories_dom,
    _cdp_scrape_home_mixes_dom,
    _classify_discovery_kind,
    cdp_fetch_browse_categories,
    cdp_fetch_category_playlists,
    cdp_fetch_discovery_mixes,
    cdp_search,
)
from py_modules.integrations.cdp.library import (
    _normalize_playlist_uri,
    cdp_add_to_playlist,
    cdp_create_playlist,
    cdp_delete_playlist,
    cdp_fetch_folder_tree,
    cdp_get_liked_tracks,
    cdp_get_playlist_tracks,
    cdp_get_saved_episodes,
    cdp_remove_from_playlist,
    cdp_reorder_playlist_track,
    cdp_toggle_like_track,
    cdp_update_playlist_details,
)
from py_modules.integrations.cdp.offline import (
    cdp_get_offline_downloads_list,
    cdp_get_offline_status,
    cdp_remove_all_offline_downloads,
    cdp_set_offline_download,
)
from py_modules.integrations.cdp.player import (
    _EXTRACT_JAM_JOIN_URL_JS,
    _normalize_jam_guests,
    _normalize_jam_response,
    cdp_clear_queue,
    cdp_end_spotify_jam,
    cdp_fetch_station_radio_uris,
    cdp_get_jam_status,
    cdp_get_player_state,
    cdp_play_context,
    cdp_remove_from_queue,
    cdp_reorder_queue,
    cdp_set_playback_speed,
    cdp_set_playlist_mix,
    cdp_start_spotify_jam,
)

_SUBMODULES = (client, cache, player, library, discovery, offline)


class _CdpBridgeProxy(types.ModuleType):
    """Forward attribute writes (e.g. unittest.mock.patch) to the owning cdp submodule."""

    def __setattr__(self, name: str, value) -> None:
        super().__setattr__(name, value)
        for mod in _SUBMODULES:
            if hasattr(mod, name):
                setattr(mod, name, value)


_mod = sys.modules[__name__]
_mod.__class__ = _CdpBridgeProxy
