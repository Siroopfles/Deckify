"""Unit tests for backend-authoritative PlaybackStateMachine (STATE-01)."""

import asyncio
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from py_modules.domains.playback.fsm import (  # noqa: E402
    SOURCE_PRIORITY_CLIENT,
    SOURCE_PRIORITY_LIBRESPOT,
    VALID_FSM_STATES,
    PlaybackStateMachine,
)


class _FakeClock:
    def __init__(self, initial: float = 1000.0) -> None:
        self.now = initial

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> float:
        self.now += seconds
        return self.now


class TestPlaybackStateMachine(unittest.TestCase):
    def test_initial_state_boot_id_and_monotonic_seq(self):
        clock = _FakeClock()
        fsm1 = PlaybackStateMachine(clock=clock)
        fsm2 = PlaybackStateMachine(clock=clock)

        snap = fsm1.snapshot()
        self.assertEqual(snap["state"], "idle")
        self.assertEqual(snap["seq"], 0)
        self.assertEqual(snap["device_scope"], "local")
        self.assertFalse(snap["is_playing"])
        self.assertTrue(snap["boot_id"])
        self.assertNotEqual(fsm1.boot_id, fsm2.boot_id)

        seqs = [snap["seq"]]
        for st in ("connecting", "buffering", "playing", "paused", "reconnecting", "offline", "error", "idle"):
            self.assertIn(st, VALID_FSM_STATES)
            res = fsm1.apply_event(source="onevent", state=st, reason=f"test-{st}")
            seqs.append(res.seq)
            self.assertEqual(res.state, st)

        self.assertEqual(seqs, list(range(len(seqs))))

    def test_invalid_state_rejected(self):
        fsm = PlaybackStateMachine()
        with self.assertRaises(ValueError):
            fsm.apply_event(source="onevent", state="bogus_state")  # type: ignore[arg-type]

    def test_source_priority_librespot_and_spotify_client(self):
        self.assertGreater(SOURCE_PRIORITY_LIBRESPOT["onevent"], SOURCE_PRIORITY_LIBRESPOT["web_api"])
        self.assertGreater(SOURCE_PRIORITY_LIBRESPOT["web_api"], SOURCE_PRIORITY_LIBRESPOT["cdp"])
        self.assertGreater(SOURCE_PRIORITY_CLIENT["cdp"], SOURCE_PRIORITY_CLIENT["web_api"])

        clock = _FakeClock()
        fsm = PlaybackStateMachine(audio_backend="librespot", clock=clock)

        # onevent sets paused; stale web_api & cdp playing within freshness window are blocked
        s1 = fsm.apply_event(source="onevent", state="paused", audio_backend="librespot")
        self.assertEqual(s1.state, "paused")
        seq_after_onevent = s1.seq

        clock.advance(0.2)
        s_web = fsm.apply_event(source="web_api", state="playing", audio_backend="librespot")
        self.assertEqual(s_web.state, "paused")
        self.assertEqual(s_web.seq, seq_after_onevent)

        s_cdp = fsm.apply_event(source="cdp", state="playing", audio_backend="librespot")
        self.assertEqual(s_cdp.state, "paused")
        self.assertEqual(s_cdp.seq, seq_after_onevent)

        # After freshness window expires, web_api can update; then cdp is still blocked by web_api
        clock.advance(6.0)
        s_web2 = fsm.apply_event(source="web_api", state="playing", audio_backend="librespot")
        self.assertEqual(s_web2.state, "playing")
        self.assertGreater(s_web2.seq, seq_after_onevent)

        clock.advance(0.2)
        s_cdp2 = fsm.apply_event(source="cdp", state="paused", audio_backend="librespot")
        self.assertEqual(s_cdp2.state, "playing")
        self.assertEqual(s_cdp2.seq, s_web2.seq)

        # Under spotify_client, cdp overrides web_api
        fsm_client = PlaybackStateMachine(audio_backend="spotify_client", clock=clock)
        s_c_web = fsm_client.apply_event(source="web_api", state="paused", audio_backend="spotify_client")
        self.assertEqual(s_c_web.state, "paused")

        clock.advance(0.1)
        s_c_cdp = fsm_client.apply_event(source="cdp", state="playing", audio_backend="spotify_client")
        self.assertEqual(s_c_cdp.state, "playing")
        self.assertGreater(s_c_cdp.seq, s_c_web.seq)

        clock.advance(0.1)
        s_c_web_stale = fsm_client.apply_event(source="web_api", state="paused", audio_backend="spotify_client")
        self.assertEqual(s_c_web_stale.state, "playing")
        self.assertEqual(s_c_web_stale.seq, s_c_cdp.seq)

    def test_user_intent_protection_window_and_onevent_confirmation(self):
        clock = _FakeClock()
        fsm = PlaybackStateMachine(audio_backend="librespot", clock=clock)
        fsm.apply_event(source="onevent", state="playing", position_ms=12000, duration_ms=180000)

        # User clicks pause -> 1.8s protection window opens
        intent_state = fsm.record_user_intent("pause", ttl_s=1.8)
        self.assertEqual(intent_state.state, "paused")
        self.assertFalse(intent_state.is_playing)
        seq_intent = intent_state.seq

        # Stale web_api poll at +0.5s still reports playing -> blocked
        clock.advance(0.5)
        stale_poll = fsm.apply_event(source="web_api", state="playing", position_ms=12500)
        self.assertEqual(stale_poll.state, "paused")
        self.assertEqual(stale_poll.seq, seq_intent)

        # Explicit onevent confirmation clears the window and increments seq
        clock.advance(0.2)
        confirmed = fsm.apply_event(source="onevent", state="paused", position_ms=12600)
        self.assertEqual(confirmed.state, "paused")
        self.assertGreater(confirmed.seq, seq_intent)
        self.assertIsNone(fsm._active_intent)

        # Window expiration test: if not confirmed, after 1.8s web_api is accepted again
        fsm.record_user_intent("play", ttl_s=1.8)
        clock.advance(1.9)
        after_ttl = fsm.apply_event(source="web_api", state="paused")
        self.assertEqual(after_ttl.state, "paused")

    def test_device_scope_local_vs_remote(self):
        clock = _FakeClock()
        fsm = PlaybackStateMachine(audio_backend="librespot", clock=clock)

        # Local playback
        local_st = fsm.apply_event(
            source="onevent",
            state="playing",
            device_name="Steam Deck",
            is_local_device=True,
        )
        self.assertEqual(local_st.device_scope, "local")
        self.assertEqual(local_st.state, "playing")

        # Remote Spotify Connect playback remains playing/paused with device_scope="remote"
        clock.advance(0.5)
        remote_st = fsm.apply_event(
            source="web_api",
            state="playing",
            device_name="Living Room Speaker",
            is_local_device=False,
        )
        self.assertEqual(remote_st.device_scope, "remote")
        self.assertEqual(remote_st.state, "playing")

        clock.advance(0.5)
        remote_paused = fsm.apply_event(
            source="web_api",
            state="paused",
            device_name="Living Room Speaker",
            is_local_device=False,
        )
        self.assertEqual(remote_paused.device_scope, "remote")
        self.assertEqual(remote_paused.state, "paused")

    def test_degraded_states_and_recovery(self):
        clock = _FakeClock()
        fsm = PlaybackStateMachine(clock=clock)
        fsm.apply_event(source="onevent", state="playing")

        reconn = fsm.apply_event(source="onevent", state="reconnecting", reason="session_disconnected")
        self.assertEqual(reconn.state, "reconnecting")
        self.assertEqual(reconn.error_message, "session_disconnected")
        self.assertEqual(fsm.snapshot()["reason"], "session_disconnected")

        off = fsm.apply_event(source="system", state="offline", reason="network_unreachable")
        self.assertEqual(off.state, "offline")
        self.assertEqual(off.error_message, "network_unreachable")

        err = fsm.apply_event(source="system", state="error", reason="auth_expired")
        self.assertEqual(err.state, "error")
        self.assertEqual(err.error_message, "auth_expired")

        recovered = fsm.apply_event(source="onevent", state="playing")
        self.assertEqual(recovered.state, "playing")
        self.assertIsNone(recovered.error_message)
        self.assertIsNone(fsm.snapshot()["reason"])


class TestPlaybackFsmIntegration(unittest.TestCase):
    def test_onevent_server_enriches_event_with_fsm_seq_and_scope(self):
        from py_modules.core.app_context import AppContext
        from py_modules.core.resilience import LibrespotEventServer

        fsm = PlaybackStateMachine(audio_backend="librespot")
        ctx = AppContext(services={"playback_fsm": fsm})
        plugin = SimpleNamespace(
            _ctx=ctx,
            _settings={"audio_backend": "librespot"},
            _poll_play_state=None,
            _poll_progress_ms=0,
            _poll_duration_ms=0,
            _poll_volume=None,
            _poll_updated_at=0.0,
            _last_event=None,
            _poll_track_id=None,
        )
        server = LibrespotEventServer(plugin, sock_path="/tmp/test_fsm_onevent.sock")

        with patch("py_modules.core.resilience.decky.emit", new=AsyncMock()) as emit_mock:
            ev = asyncio.run(
                server.process_payload("PLAYER_EVENT=playing\nTRACK_ID=abc123\nPOSITION_MS=4200\nDURATION_MS=180000\n")
            )

        self.assertIsNotNone(ev)
        self.assertEqual(ev["state"], "playing")
        self.assertEqual(ev["device_scope"], "local")
        self.assertEqual(ev["boot_id"], fsm.boot_id)
        self.assertGreaterEqual(ev["seq"], 1)
        emit_mock.assert_awaited()

    def test_control_playback_and_seek_record_intent_and_get_status_merges_snapshot(self):
        from py_modules.core import settings_rpc
        from py_modules.core.app_context import AppContext
        from py_modules.domains.playback import controls

        clock = _FakeClock()
        fsm = PlaybackStateMachine(audio_backend="librespot", clock=clock)
        fsm.apply_event(source="onevent", state="playing", position_ms=1000, duration_ms=120000)

        ctx = AppContext(services={"playback_fsm": fsm})
        plugin = SimpleNamespace(
            _ctx=ctx,
            _settings={"audio_backend": "librespot", "device_name": "Deckify"},
            _access_token="tok",
            _ensure_token=AsyncMock(return_value="tok"),
            _poll_play_state="playing",
            _last_event={"position_ms": 1000, "duration_ms": 120000},
            _is_engine_running=MagicMock(return_value=True),
            _is_librespot_running=MagicMock(return_value=True),
            _is_spotify_client_running=MagicMock(return_value=False),
            _get_offline_min_free_gb=MagicMock(return_value=2.0),
            _get_offline_storage_path=MagicMock(return_value="/tmp"),
            get_sleep_timer_status=MagicMock(return_value={"active": False}),
            _track_meta=None,
            _poll_volume=50,
            _active_device=None,
            _shuffle_state=False,
            _repeat_state="off",
            _is_liked=False,
            _context_uri="",
            _audio_stream_info=None,
            _equalizer_manager=None,
            _soundtrack_manager=None,
            _bookmark_manager=None,
            _dock_switcher=None,
            _mpris_bridge=None,
            _power_governor=None,
            _backup_manager=None,
            _spectrum_analyzer=None,
            _stats_tracker=None,
            _feature_registry=None,
            _volume_fader=None,
            _input_watcher=None,
            _jam_session=None,
            get_tv_context=MagicMock(return_value={}),
        )

        with patch("py_modules.domains.playback.controls._exec", new=AsyncMock(return_value=None)):
            res = asyncio.run(controls.control_playback(plugin, "pause"))
            self.assertTrue(res["ok"])
            seek_res = asyncio.run(controls.seek_playback(plugin, 55000))
            self.assertTrue(seek_res["ok"])

        # Stale web_api poll during 1.8s window must not rubberband back to playing
        clock.advance(0.4)
        stale = fsm.apply_event(source="web_api", state="playing", position_ms=1500)
        self.assertEqual(stale.state, "paused")
        self.assertEqual(stale.position_ms, 55000)

        status = asyncio.run(settings_rpc.get_status(plugin))
        self.assertEqual(status["state"], "paused")
        self.assertEqual(status["boot_id"], fsm.boot_id)
        self.assertEqual(status["device_scope"], "local")
        self.assertEqual(status["seq"], fsm.seq)
        self.assertFalse(status["is_playing"])


if __name__ == "__main__":
    unittest.main()
