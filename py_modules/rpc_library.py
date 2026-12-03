"""Transitional forwarding proxy preserving legacy py_modules.rpc_library imports and mock.patch targets."""

import base64
import html
import json
import re
import secrets
import sys
import time
import types
import urllib.error
import urllib.parse

from py_modules.core.config import SPOTIFY_CDP_PORT, _save_settings
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.domains.audio.engine import (
    _cdp_evaluate,
    _cdp_get_liked_tracks,
    _cdp_get_playlist_tracks,
    _cdp_get_saved_episodes,
    _fetch_spotify_cdp_folder_tree,
)
from py_modules.domains.library import (
    catalog,
    discovery,
    jam,
    offline,
    playlists,
    podcasts,
)
from py_modules.domains.library.catalog import (
    get_album_tracks,
    get_artist_all_tracks,
    get_artist_albums,
    get_artist_info,
    get_artist_top_tracks,
    get_followed_artists,
    get_image,
    get_liked_tracks,
    get_recently_played,
    get_saved_albums,
)
from py_modules.domains.library.discovery import (
    _DISCOVERY_CACHE,
    _STATIC_TTL_SECONDS,
    _TOP_TTL_SECONDS,
    _VALID_DISCOVERY_RANGES,
    _clear_discovery_cache,
    _fetch_made_for_you_section,
    _fetch_new_releases_section,
    _fetch_top_artists_section,
    _fetch_top_tracks_section,
    _format_discovery_album,
    _format_discovery_artist,
    _format_discovery_playlist,
    _format_discovery_track,
    _mix_sort_key,
    _partition_discovery_mixes,
    _search_missing_core_mixes,
    _sort_algorithmic_mixes,
    _strip_html,
    get_browse_category_playlists,
    get_discovery_feed,
    get_search_browse_categories,
    get_track_recommendations,
    search_spotify,
)
from py_modules.domains.library.offline import annotate_offline_metadata
from py_modules.domains.library.playlists import (
    _cleanup_deleted_playlist_refs,
    _get_cached_mix_meta,
    _get_cached_mix_tracks,
    _get_current_user_id,
    _normalize_playlist_id,
    _refresh_cached_mix_tracks,
    add_track_to_playlist,
    create_playlist,
    delete_playlist,
    get_playlist_folders,
    get_playlist_tracks,
    get_playlists,
    manage_playlist_folder,
    remove_track_from_playlist,
    reorder_playlist_tracks,
    set_native_playlist_mix,
    sync_native_spotify_folders,
    update_playlist_details,
)
from py_modules.domains.library.podcasts import (
    get_saved_episodes,
    get_saved_shows,
    get_show_episodes,
)
from py_modules.domains.playback import lyrics
from py_modules.domains.playback.controls import annotate_tracks_liked
from py_modules.domains.playback.lyrics import get_lyrics
from py_modules.integrations import cdp as cdp_bridge
from py_modules.integrations.cdp import (
    _classify_discovery_kind,
    cdp_fetch_browse_categories,
    cdp_fetch_category_playlists,
    cdp_fetch_discovery_mixes,
    cdp_get_playlist_tracks,
    cdp_search,
    cdp_set_playlist_mix,
    is_spotify_client_running,
    load_discovery_mixes_cache,
    save_discovery_mixes_cache,
)
from py_modules.integrations.images.proxy import (
    _fetch_spotify_image,
    _image_url,
    _proxy_folder_tree_images,
)
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _fetch_lyrics_sync,
    _parse_spotify_error,
    _spotify_api_request,
)

_SUBMODULES = (playlists, catalog, podcasts, discovery, offline, jam, lyrics)


class _RpcLibraryProxy(types.ModuleType):
    """Module proxy forwarding attribute writes to decomposed library submodules."""

    def __setattr__(self, name: str, value) -> None:
        super().__setattr__(name, value)
        for sub in _SUBMODULES:
            if hasattr(sub, name):
                setattr(sub, name, value)

    def __delattr__(self, name: str) -> None:
        super().__delattr__(name)
        for sub in _SUBMODULES:
            if hasattr(sub, name):
                try:
                    delattr(sub, name)
                except AttributeError:
                    pass


_proxy = _RpcLibraryProxy(__name__, __doc__)
_proxy.__dict__.update(globals())
_proxy.__dict__.pop("_proxy", None)
sys.modules[__name__] = _proxy
