"""Fault-injection chaos suite for resilience under 429s, network drops, corrupt storage, and sleep/wake (TEST-02, D-09)."""  # noqa: E501

from __future__ import annotations

import asyncio
import os
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

try:
    import pytest

    _chaos_mark = pytest.mark.chaos
except ImportError:  # pragma: no cover - allows `python3 -m unittest` without pytest

    def _chaos_mark(obj):
        return obj


_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from py_modules.core.circuit_breaker import CircuitBreaker, rpc_safe  # noqa: E402
from py_modules.core.config import load_settings_v2  # noqa: E402
from py_modules.core.storage import StorageService  # noqa: E402
from py_modules.core.supervisor import TaskSupervisor  # noqa: E402
from py_modules.domains.playback.fsm import PlaybackStateMachine  # noqa: E402
from py_modules.integrations.spotify.client import (  # noqa: E402
    PRIORITY_BACKGROUND,
    PRIORITY_USER,
    TokenBucketScheduler,
)
from py_modules.integrations.steam.vdf_parser import (  # noqa: E402
    parse_binary_vdf,
    parse_text_vdf,
)


class _FakeClock:
    def __init__(self, initial: float = 1000.0) -> None:
        self.now = initial

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> float:
        self.now += seconds
        return self.now


@_chaos_mark
class TestChaosResilience(unittest.IsolatedAsyncioTestCase):
    """Deterministic chaos fault-injection tests."""

    async def test_429_burst_preserves_user_priority_and_opens_breaker(self) -> None:
        clock = _FakeClock(100.0)
        scheduler = TokenBucketScheduler(
            capacity=5.0,
            refill_rate=1.0,
            reserved_user_tokens=3.0,
            max_wait_s=0.0,
        )

        # Drain non-reserved tokens with background calls
        bg_acquired = [scheduler.acquire(PRIORITY_BACKGROUND, timeout=0.0) for _ in range(5)]
        self.assertEqual(sum(1 for ok in bg_acquired if ok), 2)

        # User calls must still acquire from the 3 reserved tokens without starvation
        user_acquired = [scheduler.acquire(PRIORITY_USER, timeout=0.0) for _ in range(3)]
        self.assertTrue(all(user_acquired))

        # Simulated 429 burst drives CircuitBreaker open, then half-open -> closed after cooldown
        with (
            patch("py_modules.core.circuit_breaker.time.monotonic", side_effect=clock),
            patch("py_modules.core.circuit_breaker.random.uniform", return_value=1.0),
        ):
            breaker = CircuitBreaker(
                name="chaos_429",
                failure_threshold=3,
                base_cooldown_s=5.0,
                max_cooldown_s=30.0,
            )
            for _ in range(3):
                breaker.record_failure(retry_after_s=12.0)
            self.assertEqual(breaker.state, "open")
            self.assertFalse(breaker.allow_request())

            clock.advance(25.0)
            self.assertTrue(breaker.allow_request())
            self.assertEqual(breaker.state, "half_open")
            breaker.record_success()
            self.assertEqual(breaker.state, "closed")

    async def test_wifi_drops_recover_cleanly_without_unhandled_exceptions(self) -> None:
        clock = _FakeClock(500.0)
        breaker = CircuitBreaker(
            name="chaos_wifi",
            failure_threshold=2,
            base_cooldown_s=2.0,
            max_cooldown_s=10.0,
        )
        online = False

        @rpc_safe
        async def simulated_poll() -> dict:
            if not breaker.allow_request():
                return {"ok": False, "error": "circuit_open"}
            if not online:
                breaker.record_failure()
                raise urllib.error.URLError("Temporary failure in name resolution")
            breaker.record_success()
            return {"ok": True, "data": {"playing": True}}

        with (
            patch("py_modules.core.circuit_breaker.time.monotonic", side_effect=clock),
            patch("py_modules.core.circuit_breaker.random.uniform", return_value=1.0),
        ):
            r1 = await simulated_poll()
            r2 = await simulated_poll()
            self.assertFalse(r1["ok"])
            self.assertFalse(r2["ok"])
            self.assertEqual(breaker.state, "open")

            # While offline and open, RPC stays safe
            r3 = await simulated_poll()
            self.assertFalse(r3["ok"])

            # Wi-Fi returns and cooldown elapses
            online = True
            clock.advance(10.0)
            r4 = await simulated_poll()
            self.assertTrue(r4["ok"])
            self.assertEqual(breaker.state, "closed")

    async def test_corrupt_json_vdf_and_sqlite_cache_quarantined_cleanly(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)

            # 1. Corrupt settings.json -> quarantined & defaults returned
            settings_path = tmp / "settings.json"
            settings_path.write_text('{"schema_version": 2, "broken": ', encoding="utf-8")
            tokens_path = tmp / "tokens.json"
            loaded = load_settings_v2(str(settings_path), str(tokens_path))
            self.assertIsInstance(loaded, dict)
            self.assertEqual(loaded.get("schema_version"), 2)
            quarantined_settings = list(tmp.glob("settings.json.corrupt*"))
            self.assertTrue(quarantined_settings, "Corrupt settings.json should be quarantined")

            # 2. Corrupt binary & text VDF -> partial dict, no crash
            self.assertIsInstance(parse_binary_vdf(b"\x00bad\x01unterminated"), dict)
            self.assertIsInstance(parse_text_vdf('"shortcuts" { "0" { "AppName" "Broken'), dict)

            # 3. Corrupt SQLite DB -> quarantined & reinitialized cleanly
            db_path = tmp / "deckify.db"
            db_path.write_bytes(b"CORRUPT_SQLITE_HEADER_BYTES_1234567890")
            with StorageService(str(db_path), cache_root=str(tmp)) as storage:
                self.assertEqual(storage.execute_pragma("quick_check"), "ok")
            quarantined_dbs = list(tmp.glob("deckify.db.corrupt*"))
            self.assertTrue(quarantined_dbs, "Corrupt SQLite DB should be quarantined")

    async def test_rapid_sleep_wake_cycles_leave_zero_zombie_tasks(self) -> None:
        clock = _FakeClock(1000.0)
        fsm = PlaybackStateMachine(clock=clock)
        fsm.apply_event("onevent", state="playing", position_ms=1000, duration_ms=180000)

        supervisor = TaskSupervisor()
        await supervisor.start()

        async def sleeper_task() -> None:
            await asyncio.sleep(3600)

        for cycle in range(5):
            supervisor.spawn(f"poll_cycle_{cycle}", sleeper_task)
            clock.advance(3600.0)  # Simulate 1h suspend jump
            fsm.apply_event("web_api", state="paused", position_ms=1000 + cycle * 100)
            await supervisor.shutdown(timeout=2.0)
            self.assertEqual(supervisor.tracked_task_names, [])
            await supervisor.start()

        await supervisor.shutdown(timeout=2.0)
        self.assertEqual(supervisor.tracked_task_names, [])
        self.assertIn(fsm.state, ("playing", "paused"))


if __name__ == "__main__":
    unittest.main()
