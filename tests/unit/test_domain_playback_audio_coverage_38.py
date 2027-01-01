"""Targeted offline unit tests for playback and audio domain coverage (Phase 38-06).

Covers uncovered branches in:
- py_modules/domains/playback/controls.py
- py_modules/domains/playback/polling.py
- py_modules/domains/playback/queue.py
- py_modules/domains/playback/radio.py
- py_modules/domains/audio/engine.py
- py_modules/domains/playback/volume.py
- py_modules/domains/playback/prefetch.py
- py_modules/domains/playback/lyrics.py

All subprocess, PipeWire, pactl, librespot, CDP, and HTTP interactions are mocked.
"""

import asyncio
import io
import json
import os
import tempfile
import time
import unittest
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.domains.audio import engine
from py_modules.domains.playback import (
    controls,
    lyrics,
    polling,
    prefetch,
    queue,
    radio,
    volume,
)
from py_modules.integrations.spotify.client import SpotifyRateLimitError  # noqa: E402


def _http_err(code: int, body: str = "") -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        url="https://api.spotify.com/v1/test",
        code=code,
        msg=f"HTTP {code}",
        hdrs=None,  # type: ignore[arg-type]
        fp=io.BytesIO(body.encode("utf-8")),
    )


async def _run_exec(fn, *args, timeout=None, **kwargs):
    return fn(*args, **kwargs)


def _make_plugin(**overrides):
    defaults = {
        "_settings": {"audio_backend": "librespot", "device_name": "Deckify"},
        "_poll_play_state": "paused",
        "_poll_track_id": "t1",
        "_poll_track_uri": "spotify:track:t1",
        "_poll_progress_ms": 0,
        "_poll_duration_ms": 180000,
        "_poll_updated_at": 0.0,
        "_poll_volume": 80,
        "_context_uri": "",
        "_shuffle_state": False,
        "_repeat_state": "off",
        "_is_liked": False,
        "_liked_cache": {},
        "_track_meta": {"name": "Song", "artist": "Artist"},
        "_last_event": None,
        "_active_device": None,
        "_ai_dj_active": False,
        "_ai_dj_speaking": False,
        "_playback_speed": 1.0,
        "_last_media_is_spoken": False,
        "_pa_volume_boosted": False,
        "_process": None,
        "_spotify_client_process": None,
        "_optimistic_queue_snapshot": None,
        "_queue_cleared_for_track_id": None,
        "_pending_queue_override": None,
        "_last_queue_items": [],
        "_last_queue_currently_playing": None,
        "_token_expires_at": 9999999999.0,
        "_ensure_token": AsyncMock(return_value="tok"),
        "_auto_transfer_and_play": AsyncMock(return_value={"ok": True, "device_id": "d1"}),
        "_check_tracks_liked": AsyncMock(return_value={"t1": False}),
        "_annotate_tracks_liked": AsyncMock(),
        "_is_engine_running": MagicMock(return_value=True),
        "_is_spotify_client_running": MagicMock(return_value=False),
        "_maybe_trigger_local_crossfade": AsyncMock(),
        "_get_offline_status": AsyncMock(),
        "_set_pa_volume_percent": AsyncMock(return_value=True),
        "start_librespot": AsyncMock(return_value={"ok": True}),
        "start_spotify_client": AsyncMock(return_value={"ok": True}),
    }
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


# ---------------------------------------------------------------------------
# 1. controls.py
# ---------------------------------------------------------------------------


class TestControlsCoverage38(unittest.IsolatedAsyncioTestCase):
    async def test_auto_transfer_picks_active_or_first_and_handles_errors(self):
        plugin = _make_plugin(get_device_name=MagicMock(side_effect=RuntimeError("boom")))
        devices = [{"id": "d1", "name": "Other", "is_active": True}]
        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", side_effect=[{"devices": devices}, None]),
        ):
            res = await controls.auto_transfer_and_play(plugin, "tok", play=True)
        self.assertTrue(res["ok"])
        self.assertEqual(res["device_id"], "d1")
        self.assertEqual(plugin._poll_play_state, "playing")

        plugin2 = _make_plugin()
        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(
                controls, "_spotify_api_request", side_effect=[{"devices": [{"id": "d2", "name": "Phone"}]}, None]
            ),
        ):
            res2 = await controls.auto_transfer_and_play(plugin2, "tok", play=False)
        self.assertTrue(res2["ok"])
        self.assertEqual(res2["device_id"], "d2")

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", side_effect=RuntimeError("net")),
        ):
            res3 = await controls.auto_transfer_and_play(plugin2, "tok")
        self.assertFalse(res3["ok"])

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", side_effect=RuntimeError("put fail")),
        ):
            res4 = await controls.auto_transfer_and_play(plugin2, "tok", device_id="d1")
        self.assertFalse(res4["ok"])

    async def test_control_playback_branches(self):
        unauth = _make_plugin(_ensure_token=AsyncMock(return_value=None))
        self.assertFalse((await controls.control_playback(unauth, "play"))["ok"])

        storage = SimpleNamespace(flush_all_coalesced=MagicMock(side_effect=RuntimeError("fs")))
        stats = SimpleNamespace(flush=MagicMock(side_effect=RuntimeError("stats")))
        mpris = SimpleNamespace(sync_from_plugin=AsyncMock())
        gov = SimpleNamespace(engine_sleeping=True, wake_for_playback=AsyncMock())
        plugin = _make_plugin(
            _poll_play_state="playing",
            _storage=storage,
            _stats_tracker=stats,
            _mpris_bridge=mpris,
            _power_governor=gov,
        )
        self.assertFalse((await controls.control_playback(plugin, "bogus"))["ok"])

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=None),
        ):
            r_pause = await controls.control_playback(plugin, "play_pause", device_id="d1")
        self.assertTrue(r_pause["ok"])
        self.assertEqual(plugin._poll_play_state, "paused")
        mpris.sync_from_plugin.assert_awaited()

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=None),
        ):
            r_play = await controls.control_playback(plugin, "play_pause")
        self.assertTrue(r_play["ok"])
        gov.wake_for_playback.assert_awaited()

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=None),
        ):
            self.assertTrue((await controls.control_playback(plugin, "next"))["ok"])

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", side_effect=_http_err(404)),
        ):
            self.assertTrue((await controls.control_playback(plugin, "play"))["ok"])
            self.assertFalse((await controls.control_playback(plugin, "pause"))["ok"])

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", side_effect=_http_err(500)),
        ):
            self.assertFalse((await controls.control_playback(plugin, "next"))["ok"])

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", side_effect=RuntimeError("boom")),
        ):
            self.assertFalse((await controls.control_playback(plugin, "next"))["ok"])

    async def test_seek_shuffle_repeat_branches(self):
        unauth = _make_plugin(_ensure_token=AsyncMock(return_value=None))
        self.assertFalse((await controls.seek_playback(unauth, 100))["ok"])
        self.assertFalse((await controls.set_shuffle(unauth, True))["ok"])
        self.assertFalse((await controls.set_repeat(unauth, "off"))["ok"])

        mpris = SimpleNamespace(notify_seeked=AsyncMock(), sync_from_plugin=AsyncMock())
        plugin = _make_plugin(_last_event={"position_ms": 0}, _mpris_bridge=mpris)
        self.assertFalse((await controls.set_repeat(plugin, "invalid"))["ok"])

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=None),
        ):
            self.assertEqual((await controls.seek_playback(plugin, -50, "d1"))["position_ms"], 0)
            self.assertTrue((await controls.set_shuffle(plugin, True, "d1"))["ok"])
            self.assertTrue((await controls.set_repeat(plugin, "context", "d1"))["ok"])

        for err in (_http_err(404), _http_err(500), RuntimeError("err")):
            with (
                patch.object(controls, "_exec", new=_run_exec),
                patch.object(controls, "_spotify_api_request", side_effect=err),
            ):
                self.assertFalse((await controls.seek_playback(plugin, 500))["ok"])
                self.assertFalse((await controls.set_shuffle(plugin, False))["ok"])
                self.assertFalse((await controls.set_repeat(plugin, "track"))["ok"])

    async def test_check_and_annotate_tracks_liked(self):
        plugin = _make_plugin(_liked_cache={"cached": (time.time(), True)})
        self.assertEqual(await controls.check_tracks_liked(plugin, "tok", ["", "   "]), {})
        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=[True]),
        ):
            res = await controls.check_tracks_liked(plugin, "tok", ["cached", "spotify:track:new1"])
        self.assertEqual(res, {"cached": True, "new1": True})

        plugin_hooks = _make_plugin(
            _get_cached_liked=MagicMock(side_effect=lambda tid, now: True if tid == "h1" else None),
            _set_cached_liked=MagicMock(),
        )
        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=[False]),
        ):
            res_h = await controls.check_tracks_liked(plugin_hooks, "tok", ["h1", "h2"])
        self.assertEqual(res_h, {"h1": True, "h2": False})
        self.assertEqual(await controls.check_tracks_liked(plugin_hooks, "tok", ["h1"]), {"h1": True})

        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", side_effect=RuntimeError("api fail")),
        ):
            self.assertEqual(await controls.check_tracks_liked(plugin, "tok", ["miss1"]), {})

        tracks = [{"id": "t1"}, {"name": "no id"}]
        await controls.annotate_tracks_liked(plugin, "tok", tracks)
        self.assertFalse(tracks[0]["is_liked"])
        self.assertFalse(tracks[1]["is_liked"])

    async def test_toggle_like_track_branches(self):
        empty = _make_plugin(_poll_track_id="")
        self.assertFalse((await controls.toggle_like_track(empty))["ok"])

        unauth = _make_plugin(_ensure_token=AsyncMock(return_value=None))
        with patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False):
            self.assertFalse((await controls.toggle_like_track(unauth, "spotify:track:t1"))["ok"])

        # Offline queued with _set_cached_liked hook
        p_off = _make_plugin(
            _poll_track_id="t1",
            _get_cached_liked=MagicMock(return_value=False),
            _set_cached_liked=MagicMock(),
        )
        with (
            patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=True),
            patch.object(controls, "get_active_storage", return_value=object()),
            patch("py_modules.domains.library.offline.enqueue_offline_mutation") as mock_enq,
        ):
            res_off = await controls.toggle_like_track(p_off, "t1")
        self.assertTrue(res_off["queued"])
        mock_enq.assert_called_once()

        # Offline queued without hook on non-active track
        p_off2 = _make_plugin(_poll_track_id="other")
        with (
            patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=True),
            patch.object(controls, "get_active_storage", return_value=object()),
            patch("py_modules.domains.library.offline.enqueue_offline_mutation"),
        ):
            res_off2 = await controls.toggle_like_track(p_off2, "t2")
        self.assertTrue(res_off2["ok"])

        # Online auto-toggle via _check_tracks_liked
        p_on = _make_plugin(_poll_track_id="t1", _check_tracks_liked=AsyncMock(return_value={"t2": True}))
        with (
            patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False),
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=None),
        ):
            self.assertFalse((await controls.toggle_like_track(p_on, "t2"))["is_liked"])
            self.assertTrue((await controls.toggle_like_track(p_on, "t1"))["is_liked"])

        # 403 CDP fallback success & failure
        proc = SimpleNamespace(poll=MagicMock(return_value=None))
        p_cdp = _make_plugin(
            _settings={"audio_backend": "spotify_client"},
            _spotify_client_process=proc,
            _set_cached_liked=MagicMock(),
        )
        with (
            patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=[_http_err(403), {"ok": True}])),
        ):
            self.assertTrue((await controls.toggle_like_track(p_cdp, "t1", liked=True))["ok"])

        p_cdp_no_hook = _make_plugin(
            _settings={"audio_backend": "spotify_client"},
            _spotify_client_process=proc,
        )
        with (
            patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=[_http_err(403), RuntimeError("cdp")])),
        ):
            self.assertFalse((await controls.toggle_like_track(p_cdp_no_hook, "t1", liked=True))["ok"])

        with (
            patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=_http_err(500))),
        ):
            self.assertFalse((await controls.toggle_like_track(p_on, "t1", liked=True))["ok"])

        with (
            patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=RuntimeError("boom"))),
        ):
            self.assertFalse((await controls.toggle_like_track(p_on, "t1", liked=True))["ok"])

    async def test_mix_helpers_and_cdp_fallback(self):
        self.assertEqual(controls._resolve_cached_mix_uris(""), [])
        self.assertEqual(controls._resolve_cached_mix_uris("   "), [])
        with patch.object(controls, "load_discovery_mixes_cache", return_value=None):
            self.assertEqual(controls._resolve_cached_mix_uris("spotify:playlist:abc"), [])
        with patch.object(
            controls,
            "load_discovery_mixes_cache",
            return_value={
                "mixes": [
                    "bad",
                    {"id": "mix1", "tracks": [{"uri": "spotify:track:1"}]},
                ]
            },
        ):
            self.assertEqual(controls._resolve_cached_mix_uris("spotify:playlist:mix1"), ["spotify:track:1"])

        self.assertEqual(
            controls._build_uris_body(["u1", "u2"], offset_uri="u2", position_ms=500),
            {"uris": ["u2"], "offset": {"position": 0}, "position_ms": 500},
        )
        self.assertEqual(
            controls._build_uris_body(["u1", "u2"], position=1),
            {"uris": ["u1", "u2"], "offset": {"position": 1}},
        )

        plugin = _make_plugin()
        with patch.object(controls, "is_spotify_client_running", return_value=False):
            self.assertIsNone(await controls._try_cdp_play_fallback(plugin, {"context_uri": "spotify:album:a"}))

        with (
            patch.object(controls, "is_spotify_client_running", return_value=True),
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "cdp_play_context", return_value={"ok": True}),
            patch.object(controls.cdp_client, "evaluate_with_registry", return_value={"ok": True}),
        ):
            self.assertEqual(
                await controls._try_cdp_play_fallback(plugin, {"context_uri": "spotify:playlist:p1"}), {"ok": True}
            )
            self.assertEqual(
                await controls._try_cdp_play_fallback(plugin, {"context_uri": "spotify:album:a1"}), {"ok": True}
            )
            self.assertEqual(await controls._try_cdp_play_fallback(plugin, {"uris": ["spotify:track:1"]}), {"ok": True})

        with (
            patch.object(controls, "is_spotify_client_running", return_value=True),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=RuntimeError("cdp err"))),
        ):
            self.assertIsNone(await controls._try_cdp_play_fallback(plugin, {"context_uri": "spotify:album:a1"}))

    async def test_play_tracks_fallbacks_and_errors(self):
        unauth = _make_plugin(_ensure_token=AsyncMock(return_value=None))
        self.assertFalse((await controls.play_tracks(unauth))["ok"])

        gov = SimpleNamespace(engine_sleeping=True, wake_for_playback=AsyncMock())
        plugin = _make_plugin(_power_governor=gov)
        with (
            patch.object(controls, "_resolve_cached_mix_uris", return_value=["spotify:track:m1"]),
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=None),
        ):
            res = await controls.play_tracks(plugin, context_uri="spotify:playlist:mix1", position_ms=1000)
        self.assertTrue(res["ok"])
        gov.wake_for_playback.assert_awaited()

        # Flexible offset_uri as list
        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=None),
        ):
            self.assertTrue((await controls.play_tracks(plugin, offset_uri=["spotify:track:1"]))["ok"])  # type: ignore[arg-type]
            self.assertTrue((await controls.play_tracks(plugin, offset_uri="spotify:track:1"))["ok"])

        # 403 context fallback to live playlist tracks -> ok
        with (
            patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),
            patch(
                "py_modules.domains.library.playlists.get_playlist_tracks",
                new=AsyncMock(return_value={"tracks": [{"uri": "spotify:track:live"}]}),
            ),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=[_http_err(403), None])),
        ):
            self.assertTrue((await controls.play_tracks(plugin, context_uri="spotify:playlist:pl1"))["ok"])

        # 404 transfer fails -> starts librespot -> polls get_devices -> retries -> ok
        p_stopped = _make_plugin(
            _is_engine_running=MagicMock(return_value=False),
            _auto_transfer_and_play=AsyncMock(side_effect=[{"ok": False}, {"ok": True, "device_id": "d1"}]),
        )
        with (
            patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),
            patch.object(controls, "get_devices", new=AsyncMock(return_value={"devices": [{"id": "d1"}]})),
            patch.object(controls, "asyncio") as mock_aio,
            patch.object(controls, "_exec", new=AsyncMock(side_effect=[_http_err(404), None])),
        ):
            mock_aio.sleep = AsyncMock()
            self.assertTrue((await controls.play_tracks(p_stopped, uris=["spotify:track:1"]))["ok"])
        p_stopped.start_librespot.assert_awaited()

        # 404 transfer succeeds, retry fails 403 -> CDP fallback ok
        p_ok_tr = _make_plugin(_auto_transfer_and_play=AsyncMock(return_value={"ok": True, "device_id": "d1"}))
        with (
            patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),
            patch.object(controls, "asyncio") as mock_aio,
            patch.object(controls, "_try_cdp_play_fallback", new=AsyncMock(return_value={"ok": True})),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=[_http_err(404), _http_err(403)])),
        ):
            mock_aio.sleep = AsyncMock()
            self.assertTrue((await controls.play_tracks(p_ok_tr, uris=["spotify:track:1"]))["ok"])

        # 404 transfer succeeds, retry fails generic exception
        with (
            patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),
            patch.object(controls, "asyncio") as mock_aio,
            patch.object(controls, "_exec", new=AsyncMock(side_effect=[_http_err(404), RuntimeError("retry boom")])),
        ):
            mock_aio.sleep = AsyncMock()
            self.assertFalse((await controls.play_tracks(p_ok_tr, uris=["spotify:track:1"]))["ok"])

        # 403 without context -> CDP fallback ok & fail
        with (
            patch.object(controls, "_try_cdp_play_fallback", new=AsyncMock(return_value={"ok": True})),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=_http_err(403))),
        ):
            self.assertTrue((await controls.play_tracks(plugin, uris=["spotify:track:1"]))["ok"])

        with patch.object(controls, "_exec", new=AsyncMock(side_effect=RuntimeError("boom"))):
            self.assertFalse((await controls.play_tracks(plugin, uris=["spotify:track:1"]))["ok"])

    async def test_hardware_label_devices_pull_transfer_quick_speed_dj(self):
        with tempfile.TemporaryDirectory() as td:
            with open(os.path.join(td, "product_name"), "w", encoding="utf-8") as f:
                f.write("Jupiter")
            self.assertEqual(controls.detect_host_hardware_label(td, td), "Steam Deck")
            with open(os.path.join(td, "product_name"), "w", encoding="utf-8") as f:
                f.write("Fremont")
            self.assertEqual(controls.detect_host_hardware_label(td, td), "Steam Machine")
            with open(os.path.join(td, "product_name"), "w", encoding="utf-8") as f:
                f.write("Generic")
            with patch.object(controls, "read_power_supply_state", side_effect=OSError("no sysfs")):
                self.assertEqual(controls.detect_host_hardware_label(td, td), "Local Device")
            with patch.object(controls, "read_power_supply_state", return_value=(False, False)):
                self.assertEqual(controls.detect_host_hardware_label(td, td), "Steam Machine")

        unauth = _make_plugin(_ensure_token=AsyncMock(return_value=None))
        self.assertFalse((await controls.get_devices(unauth))["ok"])
        self.assertFalse((await controls.pull_playback_to_deck(unauth))["ok"])
        self.assertFalse((await controls.transfer_playback(unauth, "d1"))["ok"])
        self.assertFalse((await controls.quick_play_pinned(unauth, "spotify:playlist:1"))["ok"])

        plugin = _make_plugin()
        with patch.object(controls, "_exec", new=AsyncMock(side_effect=RuntimeError("dev fail"))):
            self.assertFalse((await controls.get_devices(plugin))["ok"])

        self.assertIsNone(controls._match_local_device(["bad", {"name": "Other", "id": "1"}], "Deckify"))

        # pull_playback_to_deck starts spotify_client and succeeds
        p_pull = _make_plugin(
            _settings={"audio_backend": "spotify_client", "device_name": "Deckify"},
            _is_engine_running=MagicMock(return_value=False),
        )
        with (
            patch.object(
                controls,
                "get_devices",
                new=AsyncMock(return_value={"ok": True, "devices": [{"name": "Deckify", "id": "dev1"}]}),
            ),
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value=None),
        ):
            self.assertTrue((await controls.pull_playback_to_deck(p_pull))["ok"])
        p_pull.start_spotify_client.assert_awaited()

        # pull_playback_to_deck never registers
        with (
            patch.object(controls, "get_devices", new=AsyncMock(return_value={"ok": False})),
            patch.object(controls, "asyncio") as mock_aio,
        ):
            mock_aio.sleep = AsyncMock()
            self.assertFalse((await controls.pull_playback_to_deck(plugin))["ok"])

        # transfer_playback error paths
        with patch.object(controls, "_exec", new=AsyncMock(side_effect=_http_err(500))):
            self.assertFalse((await controls.transfer_playback(plugin, "d1"))["ok"])
        with patch.object(controls, "_exec", new=AsyncMock(side_effect=RuntimeError("boom"))):
            self.assertFalse((await controls.transfer_playback(plugin, "d1"))["ok"])

        # quick_play_pinned branches
        self.assertFalse((await controls.quick_play_pinned(plugin, "   "))["ok"])
        with (
            patch.object(controls, "_exec", new=_run_exec),
            patch.object(controls, "_spotify_api_request", return_value={"items": []}),
        ):
            self.assertFalse((await controls.quick_play_pinned(plugin, "deckify:liked_songs", "liked_songs"))["ok"])
        with patch.object(controls, "_exec", new=AsyncMock(side_effect=_http_err(500))):
            self.assertFalse((await controls.quick_play_pinned(plugin, "deckify:liked_songs", "liked_songs"))["ok"])
        with patch.object(controls, "_exec", new=AsyncMock(side_effect=RuntimeError("boom"))):
            self.assertFalse((await controls.quick_play_pinned(plugin, "deckify:liked_songs", "liked_songs"))["ok"])

        # set_playback_speed branches
        self.assertFalse((await controls.set_playback_speed(plugin, True))["ok"])
        self.assertFalse((await controls.set_playback_speed(plugin, "bad"))["ok"])  # type: ignore[arg-type]
        self.assertFalse((await controls.set_playback_speed(plugin, 99.0))["ok"])
        self.assertTrue((await controls.set_playback_speed(plugin, 1.5))["unsupported_backend"])
        p_sc = _make_plugin(_settings={"audio_backend": "spotify_client"})
        with patch.object(controls, "_exec", new=AsyncMock(side_effect=RuntimeError("cdp"))):
            self.assertFalse((await controls.set_playback_speed(p_sc, 1.5))["ok"])
        with patch.object(controls, "_exec", new=AsyncMock(return_value="bad")):
            self.assertFalse((await controls.set_playback_speed(p_sc, 1.5))["ok"])
        with (
            patch.object(controls, "_exec", new=AsyncMock(return_value={"ok": True})),
            patch.object(controls, "_save_settings"),
        ):
            self.assertTrue((await controls.set_playback_speed(p_sc, 1.5))["ok"])

        # play_ai_dj branches
        with patch.object(controls, "is_spotify_client_running", return_value=False):
            self.assertTrue((await controls.play_ai_dj(plugin))["requires_spotify_client"])
        with patch.object(controls, "is_spotify_client_running", return_value=True):
            self.assertFalse((await controls.play_ai_dj(plugin, "spotify:album:1"))["ok"])
            with patch.object(controls, "_exec", new=AsyncMock(side_effect=RuntimeError("cdp"))):
                self.assertFalse((await controls.play_ai_dj(plugin))["ok"])
            with patch.object(controls, "_exec", new=AsyncMock(return_value={"ok": True})):
                self.assertTrue((await controls.play_ai_dj(plugin))["ok"])
            with patch.object(controls, "_exec", new=AsyncMock(return_value="bad")):
                self.assertFalse((await controls.play_ai_dj(plugin))["ok"])


# ---------------------------------------------------------------------------
# 2. polling.py
# ---------------------------------------------------------------------------


class TestPollingCoverage38(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        patcher = patch.object(polling, "_m", side_effect=lambda _name, default: default)
        patcher.start()
        self.addCleanup(patcher.stop)

    async def test_maybe_trigger_local_crossfade(self):
        plugin = _make_plugin()
        await polling._maybe_trigger_local_crossfade(plugin, "t1", True, 1000, 2000)
        fader = SimpleNamespace(_crossfade_active=True, trigger_crossfade_in=AsyncMock())
        plugin._volume_fader = fader
        await polling._maybe_trigger_local_crossfade(plugin, "t1", True, 1000, 2000)
        fader.trigger_crossfade_in.assert_awaited_once_with(1.0)

    async def test_poll_playback_breaker_idle_cdp_and_errors(self):
        plugin = _make_plugin(_breaker_pause_logged=False)
        with patch.object(polling, "is_rate_limit_breaker_open", return_value=True):
            self.assertTrue(await polling._poll_playback(plugin))
            self.assertTrue(plugin._breaker_pause_logged)

        # Idle CDP reports paused
        stats = SimpleNamespace(on_playback_stopped=MagicMock())
        p_idle = _make_plugin(
            _is_spotify_client_running=MagicMock(return_value=True),
            _poll_play_state="paused",
            _stats_tracker=stats,
        )
        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(polling, "_exec", new=AsyncMock(side_effect=[{"ok": True, "is_playing": False}, None])),
        ):
            self.assertTrue(await polling._poll_playback(p_idle))

        # Unauthenticated
        p_noauth = _make_plugin(_ensure_token=AsyncMock(return_value=None))
        with patch.object(polling, "is_rate_limit_breaker_open", return_value=False):
            self.assertTrue(await polling._poll_playback(p_noauth))

        # Rate limit, 401, 500, generic network error
        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(polling, "_exec", new=AsyncMock(side_effect=SpotifyRateLimitError("429", retry_after=5.0))),
        ):
            self.assertTrue(await polling._poll_playback(plugin))

        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(polling, "_exec", new=AsyncMock(side_effect=_http_err(401))),
        ):
            self.assertTrue(await polling._poll_playback(plugin))
            self.assertEqual(plugin._token_expires_at, 0)

        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(polling, "_exec", new=AsyncMock(side_effect=_http_err(500))),
        ):
            self.assertTrue(await polling._poll_playback(plugin))

        bm = SimpleNamespace(on_poll_network_result=AsyncMock(), snapshot_from_state=MagicMock())
        plugin._bookmark_manager = bm
        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(polling, "_exec", new=AsyncMock(side_effect=RuntimeError("offline"))),
        ):
            self.assertFalse(await polling._poll_playback(plugin))
        bm.on_poll_network_result.assert_awaited_with(False)

    async def test_poll_playback_204_and_ai_dj_interlude(self):
        fader = SimpleNamespace(_crossfade_active=True, trigger_crossfade_in=AsyncMock())
        mpris = SimpleNamespace(sync_from_plugin=AsyncMock())
        stats = SimpleNamespace(
            on_playback_stopped=MagicMock(),
            flush=MagicMock(),
            record_tick=MagicMock(),
        )
        plugin = _make_plugin(
            _poll_play_state="playing",
            _volume_fader=fader,
            _mpris_bridge=mpris,
            _stats_tracker=stats,
        )
        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(
                polling,
                "_exec",
                new=AsyncMock(side_effect=[None, {"dl1": {"offline_state": "downloading"}}, None]),
            ),
        ):
            self.assertTrue(await polling._poll_playback(plugin))
        self.assertIsNone(plugin._poll_play_state)
        fader.trigger_crossfade_in.assert_awaited_once_with(0.3)
        mpris.sync_from_plugin.assert_awaited()

        # AI DJ interlude active
        spec = SimpleNamespace(evaluate_state=AsyncMock())
        p_dj = _make_plugin(
            _is_spotify_client_running=MagicMock(return_value=True),
            _poll_play_state="paused",
            _spectrum_analyzer=spec,
        )
        dj_data = {
            "context": {"uri": "spotify:playlist:37i9dQZF1EYkqdzj48dyYq"},
            "currently_playing_type": "unknown",
            "is_playing": True,
            "item": None,
        }
        cdp_dj = {
            "ok": True,
            "is_playing": True,
            "is_dj_interlude": True,
            "title": "DJ X",
            "subtitle": "Host",
            "duration_ms": 15000,
            "position_ms": 2000,
        }
        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(polling, "_exec", new=AsyncMock(side_effect=[cdp_dj, dj_data, {}])),
        ):
            self.assertTrue(await polling._poll_playback(p_dj))
        self.assertTrue(p_dj._ai_dj_speaking)
        spec.evaluate_state.assert_awaited()

        # item is None with DJ previously active -> clears flags
        p_dj._ai_dj_active = True
        p_dj._is_spotify_client_running = MagicMock(return_value=False)
        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(polling, "_exec", new=AsyncMock(side_effect=[{"context": {}, "item": None}, {}])),
        ):
            self.assertTrue(await polling._poll_playback(p_dj))
        self.assertFalse(p_dj._ai_dj_active)

    async def test_poll_playback_track_change_episode_and_loop(self):
        storage = SimpleNamespace(
            flush_all_coalesced=MagicMock(side_effect=RuntimeError("fs")),
            maybe_flush_coalesced=MagicMock(side_effect=RuntimeError("fs")),
        )
        stats = SimpleNamespace(flush=MagicMock(side_effect=RuntimeError("s")), record_tick=MagicMock())
        spec = SimpleNamespace(evaluate_state=AsyncMock())
        mpris = SimpleNamespace(sync_from_plugin=AsyncMock())
        sm = SimpleNamespace(_active_game_app_id=400, _resolve_known_app_name=MagicMock(side_effect=RuntimeError("g")))
        bm = SimpleNamespace(on_poll_network_result=AsyncMock(), snapshot_from_state=MagicMock())
        plugin = _make_plugin(
            _settings={"audio_backend": "spotify_client", "preferred_podcast_speed": 1.5},
            _poll_track_id="old",
            _poll_play_state="playing",
            _last_queue_items=[{"id": "ep1", "name": "Next"}],
            _pending_queue_override={"for_track_id": "old", "upcoming_uris": [], "cleared": True},
            _storage=storage,
            _stats_tracker=stats,
            _spectrum_analyzer=spec,
            _mpris_bridge=mpris,
            _soundtrack_manager=sm,
            _bookmark_manager=bm,
            _poll_wake_event=asyncio.Event(),
        )
        ep_data = {
            "is_playing": False,
            "progress_ms": 5000,
            "shuffle_state": True,
            "repeat_state": "track",
            "context": {"uri": "spotify:show:s1"},
            "device": {"id": "dev1", "name": "Deck", "type": "Computer", "volume_percent": 65},
            "item": {
                "id": "ep1",
                "type": "episode",
                "name": "Episode 1",
                "uri": "spotify:episode:ep1",
                "duration_ms": 600000,
                "show": {"name": "Pod", "images": [{"url": "https://img"}]},
            },
        }
        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(polling, "_exec", new=_run_exec),
            patch.object(polling, "_spotify_api_request", return_value=ep_data),
            patch.object(polling._cdp_cache, "load_offline_downloads_cache", return_value={}),
            patch.object(polling, "_schedule_prefetch"),
            patch.object(
                polling.rpc_playback,
                "flush_pending_queue_override",
                new=AsyncMock(side_effect=RuntimeError("q")),
                create=True,
            ),
            patch.object(polling, "_cdp_set_playback_speed", side_effect=RuntimeError("spd")),
        ):
            self.assertTrue(await polling._poll_playback(plugin))
        self.assertEqual(plugin._playback_speed, 1.5)
        self.assertEqual(plugin._poll_volume, 65)
        self.assertTrue(plugin._poll_wake_event.is_set())

        # _poll_api_loop runs once then cancels
        loop_plugin = _make_plugin(_poll_playback=AsyncMock(), _poll_wake_event=asyncio.Event())

        async def _cancel_wait_for(coro, timeout=None):
            coro.close()
            raise asyncio.CancelledError

        with (
            patch.object(polling, "is_rate_limit_breaker_open", return_value=True),
            patch.object(polling, "get_breaker", return_value=SimpleNamespace(remaining_cooldown_s=lambda: 0.01)),
            patch.object(polling.asyncio, "wait_for", new=_cancel_wait_for),
        ):
            await polling._poll_api_loop(loop_plugin)
        loop_plugin._poll_playback.assert_awaited_once()


# ---------------------------------------------------------------------------
# 3. queue.py
# ---------------------------------------------------------------------------


class TestQueueCoverage38(unittest.IsolatedAsyncioTestCase):
    async def test_schedule_prefetch_and_optimistic_snapshot(self):
        queue._schedule_prefetch(None, [])
        plugin = _make_plugin()
        queue._schedule_prefetch(plugin, [{"id": "t1", "name": "S", "artist": "A"}])
        await asyncio.sleep(0)

        self.assertIsNone(queue._get_valid_optimistic_queue(None))
        plugin._optimistic_queue_snapshot = {
            "queue": [{"id": "1"}],
            "expires_at": 0.0,
            "track_id": "t1",
            "shuffle": False,
        }
        self.assertIsNone(queue._get_valid_optimistic_queue(plugin))

        # Active deferred override bypasses TTL
        plugin._optimistic_queue_snapshot = {
            "queue": [{"id": "1"}],
            "expires_at": 0.0,
            "track_id": "t1",
            "shuffle": False,
        }
        plugin._pending_queue_override = {"for_track_id": "t1"}
        self.assertEqual(len(queue._get_valid_optimistic_queue(plugin) or []), 1)

        # Track / shuffle mismatch invalidates
        plugin._optimistic_queue_snapshot["track_id"] = "other"
        self.assertIsNone(queue._get_valid_optimistic_queue(plugin))
        plugin._optimistic_queue_snapshot = {
            "queue": [],
            "expires_at": time.monotonic() + 10,
            "track_id": "t1",
            "shuffle": True,
        }
        self.assertIsNone(queue._get_valid_optimistic_queue(plugin))

    async def test_get_queue_and_add_to_queue(self):
        unauth = _make_plugin(_ensure_token=AsyncMock(return_value=None))
        self.assertFalse((await queue.get_queue(unauth))["ok"])
        self.assertFalse((await queue.add_to_queue(unauth, "spotify:track:1"))["ok"])

        plugin = _make_plugin()
        queue._set_optimistic_queue_snapshot(plugin, [{"id": "q1"}])
        self.assertTrue((await queue.get_queue(plugin))["optimistic"])

        queue._invalidate_optimistic_queue(plugin)
        plugin._queue_cleared_for_track_id = "t1"
        self.assertTrue((await queue.get_queue(plugin))["cleared"])

        plugin._queue_cleared_for_track_id = "old"
        with patch.object(queue, "_exec", new=AsyncMock(return_value=None)):
            self.assertEqual((await queue.get_queue(plugin))["queue"], [])

        api_data = {
            "currently_playing": {"id": "e1", "type": "episode", "name": "Ep", "show": {"name": "Show"}},
            "queue": [
                None,
                {"id": "t2", "name": "Track", "artists": [{"id": "a1", "name": "Art"}], "album": {"name": "Alb"}},
            ],
        }
        with (
            patch.object(queue, "_exec", new=AsyncMock(return_value=api_data)),
            patch.object(queue, "_schedule_prefetch"),
        ):
            res = await queue.get_queue(plugin)
        self.assertTrue(res["ok"])
        self.assertEqual(len(res["queue"]), 1)

        with patch.object(queue, "_exec", new=AsyncMock(side_effect=_http_err(500))):
            self.assertFalse((await queue.get_queue(plugin))["ok"])
        with patch.object(queue, "_exec", new=AsyncMock(side_effect=RuntimeError("boom"))):
            self.assertFalse((await queue.get_queue(plugin))["ok"])

        self.assertFalse((await queue.add_to_queue(plugin, ""))["ok"])
        with patch.object(queue, "_exec", new=AsyncMock(return_value=None)):
            self.assertTrue((await queue.add_to_queue(plugin, "spotify:track:1", "d1"))["ok"])
        for err in (_http_err(404), _http_err(500), RuntimeError("boom")):
            with patch.object(queue, "_exec", new=AsyncMock(side_effect=err)):
                self.assertFalse((await queue.add_to_queue(plugin, "spotify:track:1"))["ok"])

    async def test_uri_slice_flush_reorder_remove_clear(self):
        plugin = _make_plugin(_poll_track_id="", _poll_track_uri="spotify:track:cur")
        with patch.object(queue, "_exec", new=AsyncMock(side_effect=_http_err(500))):
            self.assertFalse((await queue._mutate_queue_via_uri_slice(plugin, "tok", []))["ok"])

        # Fallback when GET fails with generic error & paused state
        with patch.object(queue, "_exec", new=AsyncMock(side_effect=[RuntimeError("get"), None, None])):
            self.assertTrue(
                (await queue._mutate_queue_via_uri_slice(plugin, "tok", [{"uri": "spotify:track:2"}]))["ok"]
            )

        # No active track
        p_empty = _make_plugin(_poll_track_uri="")
        with patch.object(queue, "_exec", new=AsyncMock(return_value=None)):
            self.assertFalse((await queue._mutate_queue_via_uri_slice(p_empty, "tok", []))["ok"])

        # flush_pending_queue_override
        self.assertFalse((await queue.flush_pending_queue_override(None, "t1"))["ok"])
        self.assertTrue((await queue.flush_pending_queue_override(plugin, "t1"))["skipped"])
        plugin._pending_queue_override = {"for_track_id": "t1", "cleared": True}
        self.assertTrue((await queue.flush_pending_queue_override(plugin, "other"))["skipped"])
        with patch.object(queue, "_exec", new=AsyncMock(return_value=None)):
            self.assertEqual((await queue.flush_pending_queue_override(plugin, "t1"))["action"], "paused")

        plugin._pending_queue_override = {"for_track_id": "t1", "cleared": False, "upcoming_uris": ["spotify:track:a"]}
        with patch.object(queue, "_exec", new=AsyncMock(return_value=None)):
            self.assertEqual((await queue.flush_pending_queue_override(plugin, "t1"))["action"], "play_uris")

        plugin._pending_queue_override = {"for_track_id": "t1", "cleared": False, "upcoming_uris": []}
        self.assertTrue((await queue.flush_pending_queue_override(plugin, "t1"))["skipped"])

        for err in (_http_err(500), RuntimeError("err")):
            plugin._pending_queue_override = {"for_track_id": "t1", "cleared": True}
            with patch.object(queue, "_exec", new=AsyncMock(side_effect=err)):
                self.assertFalse((await queue.flush_pending_queue_override(plugin, "t1"))["ok"])

        # reorder / remove / clear
        items = [{"uri": "spotify:track:1", "uid": "u1"}, {"uri": "spotify:track:2", "uid": "u2"}]
        self.assertFalse((await queue.reorder_queue_track(plugin, "x", 0, items))["ok"])  # type: ignore[arg-type]
        self.assertFalse((await queue.reorder_queue_track(plugin, 0, 5, items))["ok"])
        self.assertTrue((await queue.reorder_queue_track(plugin, 0, 0, items))["ok"])
        with (
            patch.object(queue.cdp_client, "is_spotify_client_running", return_value=True),
            patch.object(queue, "_exec", new=AsyncMock(return_value={"ok": True})),
        ):
            self.assertTrue((await queue.reorder_queue_track(plugin, 0, 1, items))["ok"])
            self.assertTrue((await queue.remove_queue_track(plugin, 0, upcoming_tracks=items))["ok"])

        self.assertFalse((await queue.remove_queue_track(plugin, "x", upcoming_tracks=items))["ok"])  # type: ignore[arg-type]
        self.assertFalse((await queue.remove_queue_track(plugin, 9, upcoming_tracks=items))["ok"])

        # clear_queue with CDP no context checks me/player & ignores "No active track"
        with (
            patch.object(queue.cdp_client, "is_spotify_client_running", return_value=True),
            patch.object(
                queue,
                "_exec",
                new=AsyncMock(
                    side_effect=[{"ok": True, "has_context_tracks": False}, {"context": {"uri": "spotify:playlist:1"}}]
                ),
            ),
            patch.object(
                queue,
                "_mutate_queue_via_uri_slice",
                new=AsyncMock(return_value={"ok": False, "error": "No active track"}),
            ),
        ):
            self.assertTrue((await queue.clear_queue(plugin))["ok"])

        # clear_queue non-CDP empty short-circuit
        with (
            patch.object(queue.cdp_client, "is_spotify_client_running", return_value=False),
            patch.object(queue, "get_queue", new=AsyncMock(return_value={"ok": True, "queue": []})),
        ):
            self.assertTrue((await queue.clear_queue(plugin))["ok"])


# ---------------------------------------------------------------------------
# 4. radio.py
# ---------------------------------------------------------------------------


class TestRadioCoverage38(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        radio._reset_radio_cache()

    async def test_radio_helpers_and_tiers(self):
        plugin = _make_plugin()
        self.assertEqual(await radio._try_cdp_station_radio(plugin, "podcast", "1"), [])
        with patch.object(radio, "is_spotify_client_running", return_value=False):
            self.assertEqual(await radio._try_cdp_station_radio(plugin, "track", "1"), [])
        with (
            patch.object(radio, "is_spotify_client_running", return_value=True),
            patch.object(radio, "_exec", new=AsyncMock(side_effect=RuntimeError("cdp"))),
        ):
            self.assertEqual(await radio._try_cdp_station_radio(plugin, "track", "1"), [])
        with (
            patch.object(radio, "is_spotify_client_running", return_value=True),
            patch.object(radio, "_exec", new=AsyncMock(return_value=["bad", "spotify:track:1", "spotify:track:1"])),
        ):
            self.assertEqual(await radio._try_cdp_station_radio(plugin, "track", "1"), ["spotify:track:1"])

        self.assertEqual(radio._extract_seed_id("", "spotify:track:xyz"), "xyz")
        self.assertEqual(radio._track_artist_key("bad"), "")  # type: ignore[arg-type]
        self.assertEqual(radio._track_artist_key({"artists": [{"name": "Artist"}]}), "artist")
        self.assertEqual(
            radio._extract_track_pairs(["bad", {"track": {"uri": "spotify:track:1", "artists": []}}]),
            [("spotify:track:1", "")],
        )

        # Cap single artist at 4 and fill overflow when < 15
        mix = [(f"spotify:track:o{i}", "same_art") for i in range(6)]
        out = radio._interleave_radio_mix(mix, ["spotify:track:s1"], {"seed"}, [], "track")
        self.assertEqual(len(out), 7)

        # Validation guards
        self.assertFalse((await radio.start_radio(plugin, "show", "1"))["ok"])
        self.assertFalse((await radio.start_radio(plugin, "track", ""))["ok"])
        unauth = _make_plugin(_ensure_token=AsyncMock(return_value=None))
        self.assertFalse((await radio.start_radio(unauth, "track", "1"))["ok"])

        # Cache hit & play_tracks failure
        radio._RADIO_CACHE[("track", "t1")] = (time.monotonic() + 60, ["spotify:track:c1"], "cdp")
        with patch.object(radio, "play_tracks", new=AsyncMock(return_value={"ok": False, "error": "no dev"})):
            res_fail = await radio.start_radio(plugin, "track", "t1")
        self.assertFalse(res_fail["ok"])

        # Tier 3 full synthesis waterfall for album
        radio._reset_radio_cache()

        def _fake_api(endpoint, token, method="GET", params=None):
            if endpoint.startswith("albums/") and endpoint.endswith("/tracks"):
                return {"items": [{"id": "at1", "uri": "spotify:track:at1", "artists": [{"id": "a1", "name": "Art"}]}]}
            if endpoint == "recommendations":
                raise RuntimeError("deprecated")
            if endpoint == "search":
                q = (params or {}).get("q", "")
                if (params or {}).get("type") == "playlist":
                    return {"playlists": {"items": [{"id": "pl1", "name": "Art Radio"}]}}
                if "genre:" in q:
                    return {"tracks": {"items": [{"uri": "spotify:track:g1", "artists": [{"name": "Other"}]}]}}
                return {"tracks": {"items": [{"uri": "spotify:track:b1", "artists": [{"name": "Other2"}]}]}}
            if endpoint == "playlists/pl1/tracks":
                offset = (params or {}).get("offset", 0)
                if offset == 0:
                    return {"total": 20, "items": [{"track": {"uri": "spotify:track:p1", "artists": [{"id": "o1"}]}}]}
                return {"total": 20, "items": [{"track": {"uri": "spotify:track:p2", "artists": [{"id": "o2"}]}}]}
            if endpoint == "artists/a1":
                return {"name": "Art", "genres": ["indie"]}
            if endpoint == "artists/a1/top-tracks":
                return {"tracks": [{"uri": "spotify:track:top1"}]}
            if endpoint == "artists/a1/albums":
                return {"items": [{"id": "alb2"}]}
            return {}

        with (
            patch.object(radio, "_try_cdp_station_radio", new=AsyncMock(return_value=[])),
            patch.object(radio, "_exec", new=_run_exec),
            patch.object(radio, "_spotify_api_request", side_effect=_fake_api),
            patch.object(radio, "play_tracks", new=AsyncMock(return_value={"ok": True})),
        ):
            res_alb = await radio.start_radio(plugin, "album", "alb1")
        self.assertTrue(res_alb["ok"])
        self.assertEqual(res_alb["tier"], "synthesis")

        # Empty candidates
        radio._reset_radio_cache()
        with (
            patch.object(radio, "_try_cdp_station_radio", new=AsyncMock(return_value=[])),
            patch.object(radio, "_exec", new=AsyncMock(return_value={})),
        ):
            self.assertFalse((await radio.start_radio(plugin, "artist", "none"))["ok"])


# ---------------------------------------------------------------------------
# 5. engine.py
# ---------------------------------------------------------------------------


class TestEngineCoverage38(unittest.TestCase):
    def test_sink_parsing_and_pactl_helpers(self):
        self.assertFalse(engine._is_valid_sink_name(123))  # type: ignore[arg-type]
        self.assertFalse(engine._is_valid_sink_name("-bad"))
        self.assertTrue(engine._is_valid_sink_name("alsa_output.pci-0000:00:1f.3.analog-stereo"))

        stdout = (
            "Sink Input #1\n"
            '  application.name = "librespot"\n'
            "  Sample Specification: s16le 2ch badHz\n"
            "  Corked: yes\n"
            "Sink Input #2\n"
            '  application.name = "steamwebhelper"\n'
            "Sink Input #3\n"
            '  node.name = "effect_output.deckify_eq"\n'
            '  application.process.id = "999"\n'
        )
        parsed = engine._parse_pactl_sink_inputs(stdout)
        self.assertIsNotNone(parsed)
        self.assertFalse(parsed["active"])

        self.assertEqual(engine.resolve_spotify_sink_input_ids(""), [])
        self.assertEqual(engine.resolve_spotify_sink_input_ids(stdout, include_eq_output=False), ["1"])
        self.assertEqual(engine.resolve_spotify_sink_input_ids(stdout, eq_output_only=True), ["3"])

        with patch(
            "subprocess.run",
            return_value=SimpleNamespace(returncode=0, stdout="1\talsa_sink\tpipewire\ts32le\tRUNNING\n"),
        ):
            sinks = engine._get_pactl_sinks()
        self.assertEqual(len(sinks), 1)
        with patch("subprocess.run", return_value=SimpleNamespace(returncode=1, stdout="")):
            self.assertEqual(engine._get_pactl_sinks(), [])
        with patch("subprocess.run", side_effect=OSError("no pactl")):
            self.assertEqual(engine._get_pactl_sinks(), [])

        self.assertFalse(engine._set_pactl_sink_input("-bad"))
        with patch("subprocess.run", return_value=SimpleNamespace(returncode=1, stdout="")):
            self.assertFalse(engine._set_pactl_sink_input("sink1"))
        with patch(
            "subprocess.run",
            return_value=SimpleNamespace(returncode=0, stdout='Sink Input #9\n  application.name = "game"\n'),
        ):
            self.assertFalse(engine._set_pactl_sink_input("sink1"))
        with patch(
            "subprocess.run",
            side_effect=[
                SimpleNamespace(returncode=0, stdout=stdout),
                SimpleNamespace(returncode=1),
                SimpleNamespace(returncode=0),
            ],
        ):
            self.assertFalse(engine._set_pactl_sink_input("sink1"))
        with patch("subprocess.run", side_effect=OSError("err")):
            self.assertFalse(engine._set_pactl_sink_input("sink1"))

    def test_cdp_helpers_and_auth_status(self):
        mock_resp = MagicMock()
        mock_resp.read.return_value = json.dumps(
            [{"type": "other", "title": "Main", "webSocketDebuggerUrl": "ws://127.0.0.1:9229/1"}]
        ).encode("utf-8")
        mock_resp.__enter__.return_value = mock_resp
        with patch("urllib.request.urlopen", return_value=mock_resp):
            self.assertEqual(engine._cdp_get_page_target(target_title="Main")["title"], "Main")
            self.assertEqual(engine._cdp_get_page_target()["title"], "Main")
        with patch("urllib.request.urlopen", side_effect=OSError("refused")):
            self.assertIsNone(engine._cdp_get_page_target())

        # _cdp_call with Ping frame (0x9) followed by Text frame (0x1)
        ping_frame = bytes([0x89, 0x02]) + b"hi"
        msg = json.dumps({"id": 1, "result": {"result": {"value": 42}}}).encode("utf-8")
        text_frame = bytes([0x81, len(msg)]) + msg
        fake_sock = MagicMock()
        fake_sock.recv.side_effect = [b"HTTP/1.1 101 Switching Protocols\r\n\r\n" + ping_frame + text_frame]
        with (
            patch.object(
                engine, "_cdp_get_page_target", return_value={"webSocketDebuggerUrl": "ws://127.0.0.1:9229/t"}
            ),
            patch("socket.create_connection", return_value=fake_sock),
        ):
            res = engine._cdp_call("Runtime.evaluate", {"expression": "1+1"})
        self.assertEqual(res, {"result": {"value": 42}})
        self.assertEqual(fake_sock.sendall.call_count, 3)  # handshake + request + pong

        with patch.object(engine, "_cdp_call", return_value={"result": {"value": "ok"}}):
            self.assertEqual(engine._cdp_evaluate("1", target_title=2.0), "ok")
        with patch.object(engine, "_cdp_call", return_value=None):
            self.assertIsNone(engine._cdp_evaluate("1"))

        with patch.object(engine, "_cdp_evaluate", return_value={"logged_in": True, "auth_url": None}):
            self.assertTrue(engine.get_spotify_client_auth_status()["logged_in"])
        with patch.object(engine, "_cdp_evaluate", return_value=None):
            self.assertFalse(engine.get_spotify_client_auth_status()["ok"])
        with patch.object(engine, "_cdp_evaluate", side_effect=RuntimeError("cdp")):
            self.assertFalse(engine.get_spotify_client_auth_status()["ok"])

    def test_offline_storage_path_helpers(self):
        self.assertFalse(engine.validate_offline_storage_path("")[0])
        self.assertFalse(engine.validate_offline_storage_path("/tmp/a\x00b")[0])
        self.assertFalse(engine.validate_offline_storage_path("relative/path")[0])

        with patch("os.makedirs", side_effect=OSError("ro")):
            self.assertFalse(engine.validate_offline_storage_path(tempfile.gettempdir())[0])

        updated = engine._update_spotify_prefs_offline_path('foo=bar\nstorage.offline-path="/old"\n', "/new")
        self.assertIn('storage.offline-path="/new"', updated)
        appended = engine._update_spotify_prefs_offline_path("foo=bar\n", "/new")
        self.assertIn('storage.offline-path="/new"', appended)

        with tempfile.TemporaryDirectory() as td:
            res_bad = engine.configure_offline_storage_path("", config_dir=td)
            self.assertFalse(res_bad["success"])
            from pathlib import Path as _Path

            roots = (_Path(td),)
            res_fail = engine.configure_offline_storage_path(
                td,
                runner=lambda *a, **k: SimpleNamespace(returncode=1, stderr="denied", stdout=""),
                config_dir=td,
                allowed_roots=roots,
            )
            self.assertFalse(res_fail["success"])
            res_exc = engine.configure_offline_storage_path(
                td, runner=MagicMock(side_effect=OSError("no flatpak")), config_dir=td, allowed_roots=roots
            )
            self.assertFalse(res_exc["success"])
            res_ok = engine.configure_offline_storage_path(
                td,
                runner=lambda *a, **k: SimpleNamespace(returncode=0, stderr="", stdout=""),
                config_dir=td,
                allowed_roots=roots,
            )
            self.assertTrue(res_ok["success"])
            self.assertTrue(os.path.isfile(os.path.join(td, "prefs")))


# ---------------------------------------------------------------------------
# 6. volume.py
# ---------------------------------------------------------------------------


class TestVolumeCoverage38(unittest.IsolatedAsyncioTestCase):
    async def test_volume_and_audio_rpc_branches(self):
        unauth = _make_plugin(_ensure_token=AsyncMock(return_value=None))
        self.assertFalse((await volume.set_volume(unauth, 50))["ok"])
        self.assertFalse((await volume.set_device_volume(unauth, "d1", 50))["ok"])

        plugin = _make_plugin()
        self.assertFalse((await volume.set_device_volume(plugin, "d1", True))["ok"])  # type: ignore[arg-type]
        for err in (_http_err(404), _http_err(500), RuntimeError("err")):
            with patch.object(volume, "_exec", new=AsyncMock(side_effect=err)):
                self.assertFalse((await volume.set_volume(plugin, 50))["ok"])
                self.assertFalse((await volume.set_device_volume(plugin, "d1", 50))["ok"])

        # set_pa_volume_percent
        self.assertFalse(await volume.set_pa_volume_percent(plugin, 100))
        plugin._process = SimpleNamespace(pid=42)
        with patch.object(
            volume,
            "_exec",
            new=AsyncMock(
                return_value=SimpleNamespace(returncode=0, stdout='Sink Input #7\napplication.process.id = "42"\n')
            ),
        ):
            self.assertTrue(await volume.set_pa_volume_percent(plugin, 120))
        with patch.object(volume, "_exec", new=AsyncMock(side_effect=RuntimeError("pa"))):
            self.assertFalse(await volume.set_pa_volume_percent(plugin, 120))

        # _compute_boost_target & boost_pa_volume (capped at 100% by 49-03)
        self.assertEqual(volume._compute_boost_target(None), 100.0)
        self.assertEqual(volume._compute_boost_target(SimpleNamespace(_sleep_locked=True)), 0.0)
        self.assertEqual(volume._compute_boost_target(SimpleNamespace(_sleep_locked=False)), 100.0)
        plugin._set_pa_volume_percent = AsyncMock(return_value=False)
        await volume.boost_pa_volume(plugin)
        self.assertFalse(plugin._pa_volume_boosted)
        plugin._set_pa_volume_percent = AsyncMock(side_effect=RuntimeError("boom"))
        with self.assertRaises(RuntimeError):
            await volume.boost_pa_volume(plugin)

        # configure_pipewire_clock & refresh_audio_stream_info
        with patch.object(volume, "_exec", new=AsyncMock(side_effect=RuntimeError("pw"))):
            await volume.configure_pipewire_clock(True)
            await volume.refresh_audio_stream_info(plugin)
        with patch.object(volume, "_exec", new=AsyncMock(return_value=SimpleNamespace(stdout=""))):
            await volume.configure_pipewire_clock(False)
            await volume.refresh_audio_stream_info(plugin)

        # get_audio_sinks & set_audio_sink
        with patch.object(volume, "_exec", new=AsyncMock(return_value=([{"name": "s1"}], None))):
            self.assertTrue((await volume.get_audio_sinks(plugin))["ok"])
        with patch.object(volume, "_exec", new=AsyncMock(side_effect=RuntimeError("sink"))):
            self.assertFalse((await volume.get_audio_sinks(plugin))["ok"])
        self.assertFalse((await volume.set_audio_sink("-bad", plugin))["ok"])
        eq_mgr = SimpleNamespace(
            is_active=True, _target_hardware_sink=None, on_sink_changed=AsyncMock(return_value={"ok": True})
        )
        dock_sw = SimpleNamespace(on_manual_sink_selected=MagicMock())
        p_eq = _make_plugin(_equalizer_manager=eq_mgr, _dock_switcher=dock_sw)
        self.assertTrue((await volume.set_audio_sink("hw_sink", p_eq))["ok"])
        dock_sw.on_manual_sink_selected.assert_called_once_with("hw_sink")
        with patch.object(volume, "_exec", new=AsyncMock(side_effect=RuntimeError("set err"))):
            self.assertFalse((await volume.set_audio_sink("hw_sink", None))["ok"])

        # validate_eq_bands & RPCs
        self.assertIsNotNone(volume.validate_eq_bands([0.0] * 3)[1])
        self.assertIsNotNone(volume.validate_eq_bands([True] + [0.0] * 9)[1])
        self.assertIsNotNone(volume.validate_eq_bands([float("nan")] + [0.0] * 9)[1])
        self.assertIsNone(volume.validate_eq_bands([20.0] + [-20.0] + [0.0] * 8)[1])

        p_no_eq = _make_plugin(_equalizer_manager=None)
        self.assertFalse((await volume.set_eq_bands_rpc(p_no_eq, [0.0] * 10))["ok"])
        self.assertFalse((await volume.preview_eq_bands_rpc(p_no_eq, [0.0] * 10))["ok"])
        self.assertFalse((await volume.clear_eq_preview_rpc(p_no_eq))["ok"])

        # trigger_ducking_rpc & get_ducking_state_rpc
        p_duck = _make_plugin(_settings={"auto_ducking": False, "voice_ducking_enabled": False})
        self.assertEqual((await volume.trigger_ducking_rpc(p_duck, True, "game"))["skipped"], "auto_ducking_disabled")
        self.assertEqual((await volume.trigger_ducking_rpc(p_duck, True, "voice"))["skipped"], "voice_ducking_disabled")
        p_duck._soundtrack_manager = SimpleNamespace(_pending=lambda t: True, _exit_task=object())
        self.assertEqual((await volume.trigger_ducking_rpc(p_duck, False, "game"))["skipped"], "exit_debounce_pending")
        self.assertIn("is_ducked", await volume.get_ducking_state_rpc(p_duck))

    async def test_fader_and_vad_branches(self):
        plugin = _make_plugin(_process=SimpleNamespace(pid=11), _spotify_client_process=SimpleNamespace(pid=22))
        fader = volume.VolumeFader(plugin)
        self.assertIsNone(volume.VolumeFader._sanitize_opt_int(True, 0, 100))
        self.assertIsNone(volume.VolumeFader._sanitize_opt_int("bad", 0, 100))  # type: ignore[arg-type]
        self.assertFalse(await fader._apply_sink_volume("abc", 50.0))
        with patch.object(volume, "_exec", new=AsyncMock(side_effect=RuntimeError("pa"))):
            self.assertIsNone(await fader.resolve_sink_input_id())
            self.assertFalse(await fader._apply_sink_volume("5", 50.0))

        # trigger_crossfade_out/in when sleep locked
        fader._sleep_locked = True
        await fader.trigger_crossfade_out(0.2)
        await fader.trigger_crossfade_in(0.2)
        fader._sleep_locked = False

        # _execute_fade re-discovers sink input ID on apply failure
        fader._cached_sink_input_id = "5"
        with (
            patch.object(fader, "_apply_sink_volume", new=AsyncMock(return_value=False)),
            patch.object(fader, "resolve_sink_input_id", new=AsyncMock(return_value=None)),
            patch.object(fader, "_emit_state", new=AsyncMock()),
        ):
            await fader._execute_fade(50.0, 0.01)

        # VoiceActivityDetector
        vad = volume.VoiceActivityDetector(plugin, fader)
        with patch.object(volume, "_exec", new=AsyncMock(return_value=SimpleNamespace(returncode=1, stdout=""))):
            self.assertFalse(await vad.check_recording_streams())
        with patch.object(volume, "_exec", new=AsyncMock(side_effect=RuntimeError("pactl"))):
            self.assertFalse(await vad.check_recording_streams())
        plugin._settings = {"voice_ducking_enabled": False}
        vad._voice_active = True
        self.assertEqual(await vad._poll_step(), 2.0)
        plugin._settings = {"voice_ducking_enabled": True}
        plugin._poll_play_state = "paused"
        vad._voice_active = True
        self.assertEqual(await vad._poll_step(), 1.0)


# ---------------------------------------------------------------------------
# 7. prefetch.py
# ---------------------------------------------------------------------------


class TestPrefetchCoverage38(unittest.TestCase):
    def test_compute_depth_extract_and_coordinator(self):
        self.assertEqual(
            prefetch.compute_prefetch_depth(
                has_battery=True, on_battery=False, capacity_pct=100, eco_active=False, is_offline=True
            ),
            0,
        )
        self.assertEqual(
            prefetch.compute_prefetch_depth(
                has_battery=False, on_battery=False, capacity_pct=None, eco_active=False, is_offline=False
            ),
            2,
        )
        self.assertEqual(
            prefetch.compute_prefetch_depth(
                has_battery=True, on_battery=True, capacity_pct=80, eco_active=True, is_offline=False
            ),
            0,
        )
        self.assertEqual(
            prefetch.compute_prefetch_depth(
                has_battery=True, on_battery=True, capacity_pct=10, eco_active=False, is_offline=False
            ),
            0,
        )
        self.assertEqual(
            prefetch.compute_prefetch_depth(
                has_battery=True, on_battery=True, capacity_pct=50, eco_active=False, is_offline=False
            ),
            1,
        )

        # _extract_track_fields edge cases
        _, _, artist, dur, img = prefetch._extract_track_fields(
            {
                "id": "1",
                "name": "Song",
                "artists": ["Plain Artist"],
                "duration_sec": "bad",
                "album": {"images": [{"url": "https://img"}]},
            }
        )
        self.assertEqual(artist, "Plain Artist")
        self.assertEqual(dur, 0)
        self.assertEqual(img, "https://img")

        _, _, artist2, dur2, _ = prefetch._extract_track_fields(
            {"id": "2", "name": "S2", "artists": [{"name": "Dict Artist"}], "duration_ms": "bad"}
        )
        self.assertEqual(artist2, "Dict Artist")
        self.assertEqual(dur2, 0)

        # PrefetchCoordinator eviction, breaker open, and error handling
        sched = SimpleNamespace(acquire=MagicMock(return_value=True))
        coord = prefetch.PrefetchCoordinator(
            scheduler=sched,
            fetch_image=MagicMock(side_effect=RuntimeError("img fail")),
            fetch_lyrics=MagicMock(side_effect=RuntimeError("lyr fail")),
            is_breaker_open=MagicMock(return_value=True),
        )
        self.assertEqual(coord.prefetch_upcoming([{"id": "1"}])["skipped_reason"], "rate_limit_breaker_open")

        for i in range(prefetch._MAX_PREFETCHED_CACHE + 5):
            coord._mark_seen(f"k:{i}")
        self.assertLessEqual(len(coord._seen), prefetch._MAX_PREFETCHED_CACHE)
        coord.clear_seen()
        self.assertEqual(len(coord._seen), 0)

        coord._is_breaker_open = MagicMock(return_value=False)
        with (
            patch.object(prefetch, "read_power_supply_state", return_value=(True, False)),
            patch.object(prefetch, "read_battery_capacity_pct", return_value=90),
        ):
            res = coord.prefetch_upcoming(
                ["not-a-dict", {"id": "1", "name": "S", "artist": "A", "image_url": "https://img"}]  # type: ignore[list-item]
            )
        self.assertEqual(res["depth"], 2)
        self.assertEqual(res["prefetched"], 0)


# ---------------------------------------------------------------------------
# 8. lyrics.py
# ---------------------------------------------------------------------------


class TestLyricsCoverage38(unittest.IsolatedAsyncioTestCase):
    async def test_lyrics_rpc_branches(self):
        with (
            patch.object(
                lyrics,
                "_exec",
                new=AsyncMock(return_value={"ok": True, "romanized_lines": ["a"], "romanized_plain": "a"}),
            ),
            patch.object(lyrics, "is_feature_enabled", return_value=False),
        ):
            res = await lyrics.get_lyrics(_make_plugin(), "Song", "Artist", 180, 0, "t1", True)
        self.assertNotIn("romanized_lines", res)
        self.assertNotIn("romanized_plain", res)

        with patch.object(lyrics, "_exec", new=AsyncMock(side_effect=RuntimeError("lyr boom"))):
            self.assertFalse((await lyrics.get_lyrics(_make_plugin(), "S", "A"))["ok"])

        # get_track_lyrics_offset
        self.assertFalse((await lyrics.get_track_lyrics_offset(""))["ok"])
        with patch.object(lyrics, "_exec", new=AsyncMock(return_value=150)):
            self.assertEqual((await lyrics.get_track_lyrics_offset(" t1 "))["offset_ms"], 150)
        with patch.object(lyrics, "_exec", new=AsyncMock(side_effect=RuntimeError("err"))):
            self.assertFalse((await lyrics.get_track_lyrics_offset("t1"))["ok"])

        # set_track_lyrics_offset
        self.assertFalse((await lyrics.set_track_lyrics_offset("", 10))["ok"])
        self.assertFalse((await lyrics.set_track_lyrics_offset("t1", True))["ok"])
        with (
            patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=True),
            patch.object(lyrics, "_exec", new=_run_exec),
            patch.object(lyrics.lyrics_offsets, "set_track_offset", return_value=200),
            patch.object(lyrics.decky, "emit", new=AsyncMock(side_effect=RuntimeError("emit"))),
        ):
            res_set = await lyrics.set_track_lyrics_offset("t1", 200, _make_plugin())
        self.assertTrue(res_set["queued"])
        self.assertEqual(res_set["offset_ms"], 200)

        with (
            patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=False),
            patch.object(lyrics, "_exec", new=AsyncMock(side_effect=RuntimeError("err"))),
        ):
            self.assertFalse((await lyrics.set_track_lyrics_offset("t1", 10))["ok"])

        # clear_lyrics_cache
        with patch.object(lyrics, "_exec", new=AsyncMock(return_value=None)):
            self.assertTrue((await lyrics.clear_lyrics_cache())["ok"])
        with patch.object(lyrics, "_exec", new=AsyncMock(side_effect=RuntimeError("err"))):
            self.assertFalse((await lyrics.clear_lyrics_cache())["ok"])


class TestExtraCoverage38(unittest.IsolatedAsyncioTestCase):
    async def test_controls_extra_branches(self):
        # _try_transfer TypeError fallback, get_devices ok, pull_playback_to_deck errors, quick_play_pinned ok
        gov = SimpleNamespace(engine_sleeping=True, wake_for_playback=AsyncMock())
        plugin = _make_plugin(
            _power_governor=gov,
            _auto_transfer_and_play=AsyncMock(
                side_effect=[TypeError("no play"), {"ok": False}, {"ok": True, "device_id": "d1"}]
            ),
        )
        with (
            patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),
            patch.object(controls, "asyncio") as mock_aio,
            patch.object(controls, "_exec", new=AsyncMock(side_effect=[_http_err(404), None])),
        ):
            mock_aio.sleep = AsyncMock()
            # First call raises TypeError inside _try_transfer -> retries without play kwarg -> returns {"ok": False}
            # Wait: governor is sleeping so it wakes and calls _try_transfer again -> {"ok": True} -> retries play -> ok
            res = await controls.play_tracks(plugin, uris=["spotify:track:1"])
        self.assertTrue(res["ok"])

        # 404 transfer fails -> CDP fallback succeeds
        p_fail_tr = _make_plugin(_auto_transfer_and_play=AsyncMock(return_value={"ok": False}))
        with (
            patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),
            patch.object(controls, "_try_cdp_play_fallback", new=AsyncMock(return_value={"ok": True})),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=_http_err(404))),
        ):
            self.assertTrue((await controls.play_tracks(p_fail_tr, uris=["spotify:track:1"]))["ok"])

        # 403 cached mix retry raises generic exception
        with (
            patch.object(controls, "_resolve_cached_mix_uris", return_value=[]),
            patch(
                "py_modules.domains.library.playlists.get_playlist_tracks",
                new=AsyncMock(return_value={"tracks": [{"uri": "spotify:track:x"}]}),
            ),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=[_http_err(403), RuntimeError("retry fail")])),
        ):
            self.assertFalse((await controls.play_tracks(plugin, context_uri="spotify:playlist:p1"))["ok"])

        # get_devices success
        with patch.object(
            controls, "_exec", new=AsyncMock(return_value={"devices": [{"id": "d1", "name": "Deckify"}]})
        ):
            dev_res = await controls.get_devices(plugin)
        self.assertTrue(dev_res["ok"])
        self.assertEqual(len(dev_res["devices"]), 1)

        # pull_playback_to_deck wakes governor and handles transfer HTTPError / generic error
        with (
            patch.object(
                controls,
                "get_devices",
                new=AsyncMock(return_value={"ok": True, "devices": [{"id": "d1", "name": "Deckify"}]}),
            ),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=_http_err(500))),
        ):
            self.assertFalse((await controls.pull_playback_to_deck(plugin))["ok"])
        p_stopped = _make_plugin(_is_engine_running=MagicMock(return_value=False))
        with (
            patch.object(
                controls,
                "get_devices",
                new=AsyncMock(return_value={"ok": True, "devices": [{"id": "d1", "name": "Deckify"}]}),
            ),
            patch.object(controls, "_exec", new=AsyncMock(side_effect=RuntimeError("put err"))),
        ):
            self.assertFalse((await controls.pull_playback_to_deck(p_stopped))["ok"])
        p_stopped.start_librespot.assert_awaited()

        # quick_play_pinned liked_songs success & context success & wakes governor
        with (
            patch.object(
                controls, "_exec", new=AsyncMock(return_value={"items": [{"track": {"uri": "spotify:track:1"}}]})
            ),
            patch.object(controls, "play_tracks", new=AsyncMock(return_value={"ok": True})),
        ):
            self.assertTrue((await controls.quick_play_pinned(plugin, "deckify:liked_songs", "liked_songs"))["ok"])
        with (
            patch.object(controls, "get_devices", new=AsyncMock(return_value={"devices": [{"id": "d1"}]})),
            patch.object(controls, "play_tracks", new=AsyncMock(return_value={"ok": True})),
            patch.object(controls, "asyncio") as mock_aio,
        ):
            mock_aio.sleep = AsyncMock()
            self.assertTrue((await controls.quick_play_pinned(p_stopped, "spotify:playlist:1"))["ok"])

    async def test_polling_music_track_and_errors(self):
        plugin = _make_plugin(
            _settings={"audio_backend": "spotify_client", "preferred_podcast_speed": 99.0},
            _is_spotify_client_running=MagicMock(return_value=True),
            _poll_play_state="paused",
            _poll_track_id="old",
            _last_media_is_spoken=True,
            _playback_speed=1.5,
        )
        music_data = {
            "is_playing": True,
            "progress_ms": 1000,
            "context": {"uri": "spotify:playlist:p1"},
            "device": {"id": "d1", "name": "Deck", "type": "Computer"},
            "item": {
                "id": "m1",
                "type": "track",
                "name": "Song",
                "uri": "spotify:track:m1",
                "duration_ms": 200000,
                "artists": [{"id": "a1", "name": "Artist"}],
                "album": {"id": "alb1", "name": "Album", "images": []},
            },
        }
        with (
            patch.object(polling, "_m", side_effect=lambda _name, default: default),
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(
                polling,
                "_exec",
                new=AsyncMock(side_effect=[RuntimeError("cdp idle"), music_data, {}, RuntimeError("spd reset")]),
            ),
        ):
            self.assertTrue(await polling._poll_playback(plugin))
        self.assertEqual(plugin._playback_speed, 1.0)
        self.assertEqual(plugin._poll_play_state, "playing")

        # Interlude CDP exception branch
        p_dj = _make_plugin(
            _is_spotify_client_running=MagicMock(return_value=True),
            _poll_play_state="playing",
            _ai_dj_active=True,
        )
        dj_data = {"context": {}, "currently_playing_type": "unknown", "is_playing": True, "item": None}
        with (
            patch.object(polling, "_m", side_effect=lambda _name, default: default),
            patch.object(polling, "is_rate_limit_breaker_open", return_value=False),
            patch.object(polling, "_exec", new=AsyncMock(side_effect=[dj_data, {}, RuntimeError("cdp")])),
        ):
            self.assertTrue(await polling._poll_playback(p_dj))

    async def test_queue_extra_branches(self):
        plugin = _make_plugin(_poll_track_id="", _poll_track_uri="spotify:track:cur")
        # _mutate_queue_via_uri_slice with dict player_data + bad progress_ms + PUT errors
        player_ok = {"item": {"uri": "spotify:track:live"}, "progress_ms": "bad", "is_playing": True}
        for err in (_http_err(404), _http_err(500), RuntimeError("put")):
            with patch.object(queue, "_exec", new=AsyncMock(side_effect=[player_ok, err])):
                self.assertFalse((await queue._mutate_queue_via_uri_slice(plugin, "tok", []))["ok"])

        # reorder_queue_track / remove_queue_track with upcoming_tracks=None & non-CDP
        items = [{"uri": "spotify:track:1"}, {"uri": "spotify:track:2"}]
        with (
            patch.object(queue, "get_queue", new=AsyncMock(return_value={"ok": True, "queue": items})),
            patch.object(queue.cdp_client, "is_spotify_client_running", return_value=False),
            patch.object(queue, "_mutate_queue_via_uri_slice", new=AsyncMock(return_value={"ok": True})),
        ):
            self.assertTrue((await queue.reorder_queue_track(plugin, 0, 1))["ok"])
            self.assertTrue((await queue.remove_queue_track(plugin, 0))["ok"])

        plugin._poll_track_id = "t1"
        with (
            patch.object(queue.cdp_client, "is_spotify_client_running", return_value=False),
        ):
            self.assertTrue((await queue.reorder_queue_track(plugin, 0, 1, items))["ok"])
            self.assertTrue((await queue.remove_queue_track(plugin, 0, upcoming_tracks=items))["ok"])

        # clear_queue CDP context check error & deferred override
        with (
            patch.object(queue.cdp_client, "is_spotify_client_running", return_value=True),
            patch.object(
                queue,
                "_exec",
                new=AsyncMock(side_effect=[{"ok": True, "has_context_tracks": False}, RuntimeError("ctx")]),
            ),
        ):
            self.assertTrue((await queue.clear_queue(plugin))["ok"])

    async def test_radio_extra_branches(self):
        radio._reset_radio_cache()
        plugin = _make_plugin()
        # Expired cache entry evicted & Tier 1 CDP hit
        radio._RADIO_CACHE[("track", "t1")] = (0.0, ["spotify:track:old"], "cdp")
        with (
            patch.object(radio, "_try_cdp_station_radio", new=AsyncMock(return_value=["spotify:track:cdp1"])),
            patch.object(radio, "play_tracks", new=AsyncMock(return_value={"ok": True})),
        ):
            res = await radio.start_radio(plugin, "track", "t1")
        self.assertEqual(res["tier"], "cdp")

        # Tier 2 recommendations hit & SpotifyRateLimitError re-raise
        radio._reset_radio_cache()
        with (
            patch.object(radio, "_try_cdp_station_radio", new=AsyncMock(return_value=[])),
            patch.object(radio, "_exec", new=AsyncMock(return_value={"tracks": [{"uri": "spotify:track:rec1"}]})),
            patch.object(radio, "play_tracks", new=AsyncMock(return_value={"ok": True})),
        ):
            res2 = await radio.start_radio(plugin, "track", "t2")
        self.assertEqual(res2["tier"], "recommendations")

        radio._reset_radio_cache()
        with (
            patch.object(radio, "_try_cdp_station_radio", new=AsyncMock(return_value=[])),
            patch.object(radio, "_exec", new=AsyncMock(side_effect=SpotifyRateLimitError("429", retry_after=1.0))),
        ):
            rl_res = await radio.start_radio(plugin, "artist", "a1")
        self.assertFalse(rl_res["ok"])
        self.assertTrue(rl_res.get("rate_limited"))

        # Tier 3 track lookup + LRU eviction
        radio._reset_radio_cache()
        for i in range(radio._RADIO_CACHE_MAX_SIZE + 2):
            radio._RADIO_CACHE[("track", f"old{i}")] = (time.monotonic() + 60, ["spotify:track:x"], "cdp")
        with (
            patch.object(radio, "_try_cdp_station_radio", new=AsyncMock(return_value=[])),
            patch.object(
                radio,
                "_exec",
                new=AsyncMock(
                    side_effect=[
                        RuntimeError("rec"),
                        {"name": "Track", "artists": [{"id": "a1", "name": "Art"}]},
                        RuntimeError("pl"),
                        RuntimeError("broad"),
                        RuntimeError("genre"),
                        RuntimeError("top"),
                        RuntimeError("search"),
                        RuntimeError("albums"),
                    ]
                ),
            ),
        ):
            self.assertFalse((await radio.start_radio(plugin, "track", "t3"))["ok"])

        # _try_cdp_station_radio non-list
        with (
            patch.object(radio, "is_spotify_client_running", return_value=True),
            patch.object(radio, "_exec", new=AsyncMock(return_value="not-a-list")),
        ):
            self.assertEqual(await radio._try_cdp_station_radio(plugin, "track", "t1"), [])

    async def test_engine_and_volume_extra_branches(self):
        # engine._update_spotify_prefs_content & CDP wrappers
        prefs = engine._update_spotify_prefs_content(
            "audio.gapless_v2=false\nother=1\n", "lossless", crossfade_seconds=5
        )
        self.assertIn("audio.hifi_upgraded=true", prefs)
        self.assertIn("audio.crossfade.time_v2=5000", prefs)

        with patch.object(engine, "_cdp_get_page_target", return_value=None):
            self.assertIsNone(engine._cdp_call("Runtime.evaluate"))
        with (
            patch.object(
                engine, "_cdp_get_page_target", return_value={"webSocketDebuggerUrl": "ws://127.0.0.1:9229/1"}
            ),
            patch("socket.create_connection") as mock_conn,
        ):
            s = MagicMock()
            s.recv.return_value = b""
            mock_conn.return_value = s
            self.assertIsNone(engine._cdp_call("Runtime.evaluate"))

        with (
            patch.object(engine._cdp_library, "cdp_fetch_folder_tree", return_value=[]),
            patch.object(engine._cdp_library, "cdp_toggle_like_track", return_value={"ok": True}),
            patch.object(engine._cdp_library, "cdp_get_liked_tracks", return_value={"ok": True}),
            patch.object(engine._cdp_library, "cdp_get_playlist_tracks", return_value={"ok": True}),
            patch.object(engine._cdp_library, "cdp_get_saved_episodes", return_value={"ok": True}),
            patch.object(engine._cdp_player, "cdp_set_playback_speed", return_value={"ok": True}),
        ):
            self.assertEqual(engine._fetch_spotify_cdp_folder_tree(), [])
            self.assertTrue(engine._cdp_toggle_like_track("u", True)["ok"])
            self.assertTrue(engine._cdp_get_liked_tracks()["ok"])
            self.assertTrue(engine._cdp_get_playlist_tracks("p")["ok"])
            self.assertTrue(engine._cdp_get_saved_episodes()["ok"])
            self.assertTrue(engine._cdp_set_playback_speed(1.5)["ok"])

        # boost_pa_volume success with fader (capped at 100% by 49-03)
        fader_obj = SimpleNamespace(_sleep_locked=False, _fade_task=None, _compute_target_sink_volume=lambda: 120.0)
        p_b = _make_plugin(_volume_fader=fader_obj, _set_pa_volume_percent=AsyncMock(return_value=True))
        await volume.boost_pa_volume(p_b)
        self.assertEqual(fader_obj._current_sink_volume, 100.0)

        # apply_equalizer_preset
        eq = SimpleNamespace(
            has_ephemeral_override=False,
            apply_preset=AsyncMock(return_value={"ok": True}),
            set_bands=AsyncMock(side_effect=RuntimeError("eq")),
            preview_bands=AsyncMock(return_value={"ok": True}),
            clear_preview=AsyncMock(return_value={"ok": True}),
        )
        p_eq = _make_plugin(_equalizer_manager=eq)
        with patch.object(volume, "_save_settings"):
            self.assertTrue((await volume.apply_equalizer_preset(p_eq, "rock"))["ok"])
            eq.has_ephemeral_override = True
            self.assertTrue((await volume.apply_equalizer_preset(p_eq, "pop"))["deferred_by_game_override"])
        self.assertFalse((await volume.set_eq_bands_rpc(p_eq, [0.0] * 10))["ok"])
        self.assertTrue((await volume.preview_eq_bands_rpc(p_eq, [0.0] * 10))["ok"])
        self.assertTrue((await volume.clear_eq_preview_rpc(p_eq))["ok"])

        # VolumeFader game override, ducking, sleep lock, crossfade
        p_f = _make_plugin(_settings={"ducking_mode": "fixed", "auto_ducking_volume": 20, "voice_ducking_volume": 15})
        fader = volume.VolumeFader(p_f)
        with patch.object(fader, "fade_to", new=AsyncMock()):
            await fader.apply_game_override(True, volume_override=80, ducking_level_override=50)
            self.assertTrue(fader.has_game_override)
            await fader.set_ducking(True, reason="voice")
            self.assertLess(fader._compute_target_sink_volume(), 100.0)
            await fader.clear_game_override()
            await fader.start_sleep_fade(0.1)
            self.assertTrue(fader._sleep_locked)
            await fader.release_sleep_lock(0.0, wait=True)
            self.assertFalse(fader._sleep_locked)
            await fader.trigger_crossfade_out(0.2)
            await fader.trigger_crossfade_in(0.2)

        # VoiceActivityDetector recording stream check & poll step
        vad = volume.VoiceActivityDetector(p_f, fader)
        p_f._settings = {"voice_ducking_enabled": True, "voice_ducking_hold_delay": 0.0}
        p_f._poll_play_state = "playing"
        out = 'Source Output #1\n  Corked: no\n  Mute: no\n  application.name = "Discord"\n'
        with patch.object(volume, "_exec", new=AsyncMock(return_value=SimpleNamespace(returncode=0, stdout=out))):
            self.assertTrue(await vad.check_recording_streams())
        with (
            patch.object(vad, "check_recording_streams", new=AsyncMock(side_effect=[True, False])),
            patch.object(fader, "set_ducking", new=AsyncMock()),
        ):
            self.assertEqual(await vad._poll_step(), 0.35)
            self.assertTrue(vad.is_voice_active)
            self.assertEqual(await vad._poll_step(), 0.35)
            self.assertFalse(vad.is_voice_active)


# ---------------------------------------------------------------------------
# 47-03 Task 1: audio domain hardening (DOM-01/02/10/11, D-06)
# ---------------------------------------------------------------------------


class TestAudioHardening4703(unittest.IsolatedAsyncioTestCase):
    @unittest.skipIf(os.name == "nt", "POSIX-only: requires os.killpg")
    def test_kill_stale_refuses_invalid_and_foreign_pids(self):
        from py_modules.domains.audio import lifecycle

        for bad_pid in (-1, 0, 1):
            with tempfile.TemporaryDirectory() as td:
                pid_file = os.path.join(td, "librespot.pid")
                with open(pid_file, "w") as fh:
                    fh.write(str(bad_pid))
                plugin = SimpleNamespace(_clear_pid=MagicMock())
                with (
                    patch.object(lifecycle, "LIBRESPOT_PID_FILE", pid_file),
                    patch("os.kill") as mock_kill,
                ):
                    lifecycle._kill_stale_librespot(plugin)
                mock_kill.assert_not_called()
                plugin._clear_pid.assert_called_once()

        # PID reuse: a live foreign process (this test runner) is refused.
        with tempfile.TemporaryDirectory() as td:
            pid_file = os.path.join(td, "librespot.pid")
            with open(pid_file, "w") as fh:
                fh.write(str(os.getpid()))
            plugin = SimpleNamespace(_clear_pid=MagicMock())
            with (
                patch.object(lifecycle, "LIBRESPOT_PID_FILE", pid_file),
                patch("os.kill") as mock_kill,
            ):
                lifecycle._kill_stale_librespot(plugin)
            mock_kill.assert_not_called()

        # Verified librespot PID is SIGTERMed (only that PID, never killpg).
        with tempfile.TemporaryDirectory() as td:
            pid_file = os.path.join(td, "librespot.pid")
            with open(pid_file, "w") as fh:
                fh.write("4321")
            plugin = SimpleNamespace(_clear_pid=MagicMock())
            with (
                patch.object(lifecycle, "LIBRESPOT_PID_FILE", pid_file),
                patch.object(lifecycle, "_is_verified_librespot_pid", return_value=True),
                patch("os.kill") as mock_kill,
                patch("os.killpg") as mock_killpg,
            ):
                lifecycle._kill_stale_librespot(plugin)
            mock_kill.assert_called_once_with(4321, 15)
            mock_killpg.assert_not_called()

    def test_verified_librespot_cmdline_matching(self):
        from py_modules.domains.audio import lifecycle

        with tempfile.TemporaryDirectory() as td:
            proc = os.path.join(td, "4321")
            os.makedirs(proc)
            bin_path = lifecycle.LIBRESPOT_BIN
            cases = [
                (bin_path + "\x00--name\x00Deckify\x00", True),
                (
                    "/usr/sbin/runuser\x00-u\x00deck\x00--\x00/usr/bin/env\x00"
                    "HOME=/home/deck\x00" + bin_path + "\x00",
                    True,
                ),
                ("/usr/bin/evil\x00" + bin_path + "\x00", False),
                ("/usr/bin/python3\x00-m\x00librespot\x00", False),
                ("", False),
            ]
            for cmdline, expected in cases:
                with open(os.path.join(proc, "cmdline"), "wb") as fh:
                    fh.write(cmdline.encode())
                self.assertEqual(
                    lifecycle._is_verified_librespot_pid(4321, proc_root=td), expected, cmdline
                )
            for bad in (-1, 0, 1, True, "4321"):
                self.assertFalse(lifecycle._is_verified_librespot_pid(bad, proc_root=td))

    @unittest.skipIf(os.name == "nt", "POSIX-only: checks 0o700 mode and symlinks")
    def test_onevent_socket_dir_mode_0700_and_symlink_refusal(self):
        from py_modules.domains.audio import lifecycle

        with tempfile.TemporaryDirectory() as td:
            sock = os.path.join(td, "onevent", "onevent.sock")
            parent = lifecycle._prepare_onevent_socket_dir(sock)
            self.assertEqual(oct(os.stat(parent).st_mode & 0o777), oct(0o700))
            link = os.path.join(td, "linkdir")
            os.symlink(td, link)
            with self.assertRaises(RuntimeError):
                lifecycle._prepare_private_deck_dir(link)

    async def test_start_librespot_fails_closed_without_privilege_drop(self):
        from py_modules.domains.audio import lifecycle

        with tempfile.TemporaryDirectory() as td:
            bin_path = os.path.join(td, "librespot")
            with open(bin_path, "w") as fh:
                fh.write("#!/bin/sh\n")
            plugin = SimpleNamespace(
                _settings={"audio_backend": "librespot", "device_name": "Deckify"},
                _process=None,
                _kill_spotify_client=AsyncMock(),
                _configure_pipewire_clock=AsyncMock(),
                _kill_stale_librespot=MagicMock(),
                _write_pid=MagicMock(),
                _start_monitor=MagicMock(),
                _equalizer_manager=None,
                _last_event=None,
                _pa_volume_boosted=False,
            )
            with (
                patch.object(lifecycle, "LIBRESPOT_BIN", bin_path),
                patch.object(lifecycle, "CACHE_DIR", os.path.join(td, "cache")),
                patch.object(lifecycle, "ONEVENT_SOCK_FILE", os.path.join(td, "onevent", "onevent.sock")),
                patch.object(lifecycle.resilience, "write_onevent_emitter", return_value=os.path.join(td, "emit.sh")),
                patch.object(
                    lifecycle, "_build_deck_command", side_effect=RuntimeError("runuser binary not found")
                ),
                patch.object(lifecycle.decky, "emit", new=AsyncMock()),
                patch("subprocess.Popen") as mock_popen,
            ):
                res = await lifecycle.start_librespot(plugin)
            self.assertFalse(res["ok"])
            self.assertIn("privilege drop", res["error"])
            mock_popen.assert_not_called()

    @unittest.skipIf(os.name == "nt", "POSIX-only: requires runuser and 0o700 mode")
    async def test_start_librespot_uses_runuser_deck_command(self):
        from py_modules.domains.audio import lifecycle

        with tempfile.TemporaryDirectory() as td:
            bin_path = os.path.join(td, "librespot")
            with open(bin_path, "w") as fh:
                fh.write("#!/bin/sh\n")
            plugin = SimpleNamespace(
                _settings={"audio_backend": "librespot", "device_name": "Deckify"},
                _process=None,
                _kill_spotify_client=AsyncMock(),
                _configure_pipewire_clock=AsyncMock(),
                _kill_stale_librespot=MagicMock(),
                _write_pid=MagicMock(),
                _start_monitor=MagicMock(),
                _equalizer_manager=None,
                _last_event=None,
                _pa_volume_boosted=False,
            )
            deck_cmd = ["/usr/sbin/runuser", "-u", "deck", "--", "/usr/bin/env", "HOME=/home/deck", bin_path]
            fake_proc = SimpleNamespace(pid=4321, poll=lambda: None)
            with (
                patch.object(lifecycle, "LIBRESPOT_BIN", bin_path),
                patch.object(lifecycle, "CACHE_DIR", os.path.join(td, "cache")),
                patch.object(lifecycle, "ONEVENT_SOCK_FILE", os.path.join(td, "onevent", "onevent.sock")),
                patch.object(lifecycle.resilience, "write_onevent_emitter", return_value=os.path.join(td, "emit.sh")),
                patch.object(
                    lifecycle, "_build_deck_command", return_value=(deck_cmd, {"PATH": "/usr/bin"})
                ) as mock_build,
                patch.object(lifecycle.decky, "emit", new=AsyncMock()),
                patch("subprocess.Popen", return_value=fake_proc) as mock_popen,
            ):
                res = await lifecycle.start_librespot(plugin)
            self.assertTrue(res["ok"])
            self.assertEqual(mock_build.call_args[0][0][0], bin_path)
            sock_env = mock_build.call_args[1]["extra_env"]["DECKIFY_EVENT_SOCK"]
            self.assertEqual(sock_env, os.path.join(td, "onevent", "onevent.sock"))
            self.assertEqual(mock_popen.call_args[0][0], deck_cmd)
            self.assertFalse(mock_popen.call_args[1]["shell"])
            self.assertNotIn("LD_LIBRARY_PATH", mock_popen.call_args[1]["env"])
            self.assertEqual(oct(os.stat(os.path.join(td, "onevent")).st_mode & 0o777), oct(0o700))
            self.assertEqual(oct(os.stat(os.path.join(td, "cache")).st_mode & 0o777), oct(0o700))

    def test_sink_matching_narrow_and_ui_excluded(self):
        stdout = (
            "Sink Input #1\n"
            '  application.name = "steamwebhelper"\n'
            '  application.process.id = "4321"\n'
            "Sink Input #2\n"
            '  application.name = "Chromium"\n'
            '  application.process.binary = "chromium"\n'
            "Sink Input #3\n"
            '  application.name = "game"\n'
            '  media.name = "spotify librespot mix"\n'
            '  application.process.id = "9999"\n'
            "Sink Input #4\n"
            '  application.name = "librespot"\n'
            '  application.process.id = "4321"\n'
            "Sink Input #5\n"
            '  application.name = "other"\n'
            '  media.name = "4321"\n'
        )
        self.assertEqual(engine.resolve_spotify_sink_input_ids(stdout, pids={"4321"}), ["4"])
        self.assertEqual(engine.resolve_spotify_sink_input_ids(stdout, pids={"1", "-1"}), ["4"])
        parsed = engine._parse_pactl_sink_inputs(stdout)
        self.assertEqual(parsed["application"], "librespot")

    def test_cdp_call_loopback_only(self):
        for url in (
            "ws://192.168.1.10:9229/devtools/page/1",
            "ws://evil.example.com:9229/devtools/page/1",
            "wss://127.0.0.1:9229/devtools/page/1",
            "ws://user:pass@127.0.0.1:9229/devtools/page/1",
            "ws://127.0.0.1.evil.com:9229/devtools/page/1",
            "ws://[::1]:9229/devtools/page/1",
        ):
            with (
                patch.object(engine, "_cdp_get_page_target", return_value={"webSocketDebuggerUrl": url}),
                patch("socket.create_connection") as mock_conn,
            ):
                self.assertIsNone(engine._cdp_call("Runtime.evaluate"), url)
            mock_conn.assert_not_called()

    @unittest.skipIf(os.name == "nt", "POSIX-only: checks 0o600 mode")
    def test_absolute_binaries_and_ssl_key_permissions(self):
        from py_modules.domains.audio import device, lifecycle

        self.assertTrue(engine._PACTL_BIN.startswith("/"))
        self.assertTrue(engine._FLATPAK_BIN.startswith("/"))
        self.assertTrue(lifecycle._KWIN_BIN.startswith("/"))
        self.assertTrue(device._OPENSSL_BIN.startswith("/"))
        self.assertTrue(device._SYSTEMCTL_BIN.startswith("/"))
        with tempfile.TemporaryDirectory() as td:
            cert = os.path.join(td, "cert.pem")
            key = os.path.join(td, "key.pem")
            for path in (cert, key):
                with open(path, "w") as fh:
                    fh.write("not-a-real-pem")
                os.chmod(path, 0o644)
            with (
                patch.object(device, "SSL_CERT", cert),
                patch.object(device, "SSL_KEY", key),
            ):
                ctx, err = device._ensure_ssl_cert()
            self.assertIsNone(ctx)
            self.assertTrue(err)
            self.assertEqual(oct(os.stat(key).st_mode & 0o777), oct(0o600))


if __name__ == "__main__":
    unittest.main()
