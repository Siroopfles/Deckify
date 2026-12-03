"""Transitional forwarding proxy preserving legacy py_modules.rpc_playback imports and mock.patch targets."""

import asyncio
import json
import os
import socket
import sys
import threading
import time
import types
import urllib.error
import urllib.parse

from py_modules.domains.playback import controls, lyrics, queue, radio
from py_modules.domains.playback.controls import (
    _build_uris_body,
    _match_local_device,
    _read_dmi_attr,
    _resolve_cached_mix_uris,
    _try_cdp_play_fallback,
    annotate_tracks_liked,
    auto_transfer_and_play,
    check_tracks_liked,
    control_playback,
    detect_host_hardware_label,
    get_devices,
    play_ai_dj,
    play_tracks,
    pull_playback_to_deck,
    quick_play_pinned,
    seek_playback,
    set_playback_speed,
    set_repeat,
    set_shuffle,
    toggle_like_track,
    transfer_playback,
)
from py_modules.domains.playback.queue import (
    _get_valid_optimistic_queue,
    _invalidate_optimistic_queue,
    _mutate_queue_via_uri_slice,
    _schedule_deferred_queue_override,
    _set_optimistic_queue_snapshot,
    add_to_queue,
    clear_queue,
    flush_pending_queue_override,
    get_queue,
    remove_queue_track,
    reorder_queue_track,
)
from py_modules.domains.playback.radio import (
    _RADIO_CACHE,
    _RADIO_CACHE_LOCK,
    _RADIO_CACHE_MAX_SIZE,
    _RADIO_CACHE_TTL_S,
    _dedupe_uris,
    _extract_seed_id,
    _extract_track_pairs,
    _interleave_radio_mix,
    _reset_radio_cache,
    _track_artist_key,
    _try_cdp_station_radio,
    start_radio,
)
from py_modules.core.config import ALLOWED_PLAYBACK_SPEEDS, _save_settings
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.domains.audio.engine import _cdp_set_playback_speed, _cdp_toggle_like_track
from py_modules.features.eco import read_power_supply_state
from py_modules.integrations import cdp as cdp_bridge
from py_modules.integrations.cdp import (
    cdp_fetch_station_radio_uris,
    cdp_play_context,
    is_spotify_client_running,
    load_discovery_mixes_cache,
)
from py_modules.integrations.images.proxy import _image_url
from py_modules.integrations.spotify.client import (
    SpotifyRateLimitError,
    _parse_spotify_error,
    _spotify_api_request,
)

_SUBMODULES = (controls, queue, lyrics, radio)


class _RpcPlaybackProxy(types.ModuleType):
    """Module proxy forwarding attribute writes to decomposed playback submodules."""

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


_proxy = _RpcPlaybackProxy(__name__, __doc__)
_proxy.__dict__.update(globals())
_proxy.__dict__.pop("_proxy", None)
sys.modules[__name__] = _proxy
