"""Round 12 surgical tests closing local coverage gaps and pairing with CI term-missing."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.domains.library import discovery_mixes
from py_modules.domains.playback import polling


def test_discovery_mixes_returns_live_without_cdp_or_cache():
    plugin = SimpleNamespace(
        _settings={},
        _is_spotify_client_running=MagicMock(return_value=False),
        get_active_profile_id=MagicMock(return_value="default"),
    )
    core = [{"name": "Discover Weekly", "uri": "spotify:playlist:dw1", "tracks": []}]
    with (
        patch.object(discovery_mixes, "is_spotify_client_running", return_value=False),
        patch.object(discovery_mixes, "_load_profile_discovery_mixes_cache", AsyncMock(return_value={})),  # -- seam
        patch.object(discovery_mixes, "_search_missing_core_mixes", AsyncMock(return_value=[])),  # -- seam
        patch.object(discovery_mixes, "_partition_discovery_mixes", return_value=(core, [], None)),  # -- seam
        patch.object(discovery_mixes, "_exec", AsyncMock(return_value={"ok": True, "items": []})),  # -- seam
    ):
        res = asyncio.run(discovery_mixes._fetch_made_for_you_section("tok", plugin))  # -- seam
    assert res == {"made_for_you": core, "blends": [], "dj": None, "fallback": False}


def test_polling_apply_playback_state_fsm_non_play_pause_state():
    fake_fsm = MagicMock()
    fake_fsm.apply_event.return_value = SimpleNamespace(state="idle")
    plugin = SimpleNamespace(
        _settings={"audio_backend": "librespot"},
        _playback_fsm=fake_fsm,
        _track_meta={"id": "t1"},
        _poll_play_state="paused",
        _last_event=None,
        _storage=None,
    )
    with (
        patch.object(polling, "get_playback_fsm", return_value=fake_fsm),
        patch.object(polling.resilience, "is_local_device_active", return_value=False),
        patch.object(polling.decky, "emit", AsyncMock()) as mock_emit,
    ):
        asyncio.run(
            polling._apply_playback_state(  # -- seam
                plugin,
                {"device": {"name": "Speaker"}},
                "t1",
                1000,
                180000,
                False,
                None,
            )
        )
    assert plugin._poll_play_state == "paused"
    mock_emit.assert_not_awaited()
