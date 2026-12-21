import io
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.core.circuit_breaker import get_breaker  # noqa: E402
from py_modules.domains.playback import polling as playback_polling  # noqa: E402
from py_modules.domains.playback.fsm import PlaybackStateMachine  # noqa: E402
from py_modules.integrations.spotify import client as spotify_client  # noqa: E402


class TestTokenBucketSchedulerAndBreakers(unittest.TestCase):
    def setUp(self) -> None:
        spotify_client._reset_rate_limit_breaker()

    def tearDown(self) -> None:
        spotify_client._reset_rate_limit_breaker()

    def test_priority_user_acquires_reserved_tokens_ahead_of_poll_and_background(self) -> None:
        scheduler = spotify_client.TokenBucketScheduler(
            capacity=15.0,
            refill_rate=2.5,
            reserved_user_tokens=3.0,
            max_wait_s=0.5,
        )
        # Drain tokens into the reserved-user-only zone (< 4.0, >= 1.0)
        with scheduler._cond:
            scheduler._tokens = 2.0
            scheduler._last_refill = time.monotonic()

        acquisition_order: list[str] = []
        order_lock = threading.Lock()
        bg_started = threading.Event()
        poll_started = threading.Event()

        def run_bg() -> None:
            bg_started.set()
            ok = scheduler.acquire(spotify_client.PRIORITY_BACKGROUND, timeout=2.5)
            with order_lock:
                acquisition_order.append(f"bg:{ok}")

        def run_poll() -> None:
            poll_started.set()
            ok = scheduler.acquire(spotify_client.PRIORITY_POLL, timeout=2.5)
            with order_lock:
                acquisition_order.append(f"poll:{ok}")

        t_bg = threading.Thread(target=run_bg)
        t_poll = threading.Thread(target=run_poll)
        t_bg.start()
        t_poll.start()
        bg_started.wait(timeout=1.0)
        poll_started.wait(timeout=1.0)
        # Wait until both background and poll threads are registered in the scheduler wait queue
        deadline = time.monotonic() + 1.0
        while time.monotonic() < deadline:
            with scheduler._cond:
                if len(getattr(scheduler, "_waiters", ())) >= 2:
                    break
            threading.Event().wait(timeout=0.005)

        # PRIORITY_USER must immediately acquire a reserved token ahead of queued poll/background
        user_ok = scheduler.acquire(spotify_client.PRIORITY_USER, timeout=0.5)
        self.assertTrue(user_ok)
        with order_lock:
            acquisition_order.insert(0, f"user:{user_ok}")

        t_poll.join(timeout=2.5)
        t_bg.join(timeout=2.5)
        self.assertEqual(acquisition_order[0], "user:True")
        self.assertEqual(set(acquisition_order[1:]), {"poll:True", "bg:True"})

    def test_priority_user_wakes_first_when_bucket_empty_and_refilling(self) -> None:
        scheduler = spotify_client.TokenBucketScheduler(
            capacity=15.0,
            refill_rate=50.0,
            reserved_user_tokens=3.0,
            max_wait_s=0.5,
        )
        with scheduler._cond:
            scheduler._tokens = 0.0
            scheduler._last_refill = time.monotonic()

        order: list[int] = []
        order_lock = threading.Lock()
        ready = threading.Barrier(3)

        def waiter(prio: int, timeout: float) -> None:
            ready.wait(timeout=1.0)
            if prio == spotify_client.PRIORITY_USER:
                deadline = time.monotonic() + 1.0
                while time.monotonic() < deadline:
                    with scheduler._cond:
                        if len(getattr(scheduler, "_waiters", ())) >= 2:
                            break
                    threading.Event().wait(timeout=0.002)
            ok = scheduler.acquire(prio, timeout=timeout)
            if ok:
                with order_lock:
                    order.append(prio)

        threads = [
            threading.Thread(target=waiter, args=(spotify_client.PRIORITY_BACKGROUND, 1.0)),
            threading.Thread(target=waiter, args=(spotify_client.PRIORITY_POLL, 1.0)),
            threading.Thread(target=waiter, args=(spotify_client.PRIORITY_USER, 0.5)),
        ]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=2.0)

        self.assertEqual(order[0], spotify_client.PRIORITY_USER)
        self.assertEqual(order, [
            spotify_client.PRIORITY_USER,
            spotify_client.PRIORITY_POLL,
            spotify_client.PRIORITY_BACKGROUND,
        ])

    def test_429_retry_after_opens_spotify_api_breaker_until_expiry(self) -> None:
        err = urllib.error.HTTPError(
            url="https://api.spotify.com/v1/me/player",
            code=429,
            msg="Too Many Requests",
            hdrs={"Retry-After": "0.15"},
            fp=io.BytesIO(b""),
        )
        from tests.conftest import FakeClock

        clock = FakeClock(auto_advance=False)
        with patch.object(time, "monotonic", side_effect=clock.monotonic), patch.object(
            spotify_client, "_BREAKER_BASE_SECONDS", 0.05
        ), patch(
            "py_modules.integrations.spotify.client._urlopen_no_redirect", side_effect=err
        ):
            with self.assertRaises(spotify_client.SpotifyRateLimitError) as ctx:
                spotify_client._spotify_api_request("me/player", "tok-429", "GET")
            err.close()

            self.assertGreaterEqual(ctx.exception.retry_after, 0.14)
            self.assertTrue(spotify_client.is_rate_limit_breaker_open())
            self.assertTrue(get_breaker("spotify_api").is_open())

            clock.advance(0.2)
            self.assertFalse(spotify_client.is_rate_limit_breaker_open())

    def test_lrclib_breaker_records_failures_and_short_circuits(self) -> None:
        lrclib_breaker = get_breaker("lrclib")
        lrclib_breaker.reset()

        err_503 = urllib.error.HTTPError(
            url="https://lrclib.net/api/get",
            code=503,
            msg="Service Unavailable",
            hdrs={},
            fp=io.BytesIO(b""),
        )
        try:
            with patch("py_modules.integrations.spotify.client._urlopen_no_redirect", side_effect=err_503) as mock_open:
                for _ in range(3):
                    res = spotify_client._http_lrclib_request("/api/get", {"track_name": "Test"})
                    self.assertIsNone(res)
                self.assertEqual(mock_open.call_count, 3)
                self.assertTrue(lrclib_breaker.is_open())

                # Subsequent call while open must short-circuit without calling urlopen
                res2 = spotify_client._http_lrclib_request("/api/get", {"track_name": "Test"})
                self.assertIsNone(res2)
                self.assertEqual(mock_open.call_count, 3)
        finally:
            err_503.close()


class TestPollingBreakerPauseAndDeviceName(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        spotify_client._reset_rate_limit_breaker()

    def tearDown(self) -> None:
        spotify_client._reset_rate_limit_breaker()

    async def test_poll_playback_skips_api_when_breaker_open_and_preserves_track(self) -> None:
        fsm = PlaybackStateMachine(audio_backend="librespot")
        fsm.apply_event(
            source="web_api",
            state="playing",
            track={"id": "t1", "name": "Track One"},
            device_name="Living Room Steam Machine",
            is_local_device=True,
        )
        plugin = SimpleNamespace(
            _settings={"audio_backend": "librespot"},
            _playback_fsm=fsm,
            _track_meta={"id": "t1", "name": "Track One"},
            _poll_play_state="playing",
            _is_spotify_client_running=MagicMock(return_value=False),
            _ensure_token=AsyncMock(return_value="tok-123"),
        )
        get_breaker("spotify_api").open_for(10.0)

        with patch.object(playback_polling, "_spotify_api_request") as mock_api:
            ok = await playback_polling._poll_playback(plugin)

        self.assertTrue(ok)
        mock_api.assert_not_called()
        self.assertEqual(fsm.snapshot()["state"], "reconnecting")
        self.assertEqual(plugin._track_meta["id"], "t1")

    async def test_get_status_includes_device_name_from_fsm(self) -> None:
        import main

        plugin = main.Plugin()
        fsm = PlaybackStateMachine(audio_backend="librespot")
        fsm.apply_event(
            source="web_api",
            state="playing",
            device_name="Steam Deck",
            is_local_device=True,
        )
        plugin._playback_fsm = fsm
        if getattr(plugin, "_ctx", None) is not None and hasattr(plugin._ctx, "services"):
            plugin._ctx.services["playback_fsm"] = fsm
        plugin._settings = {"audio_backend": "librespot"}
        plugin._access_token = "tok"
        plugin._is_engine_running = MagicMock(return_value=True)
        plugin._is_librespot_running = MagicMock(return_value=True)
        plugin._is_spotify_client_running = MagicMock(return_value=False)

        status = await plugin.get_status()
        self.assertEqual(status["device_name"], "Steam Deck")


if __name__ == "__main__":
    unittest.main()
