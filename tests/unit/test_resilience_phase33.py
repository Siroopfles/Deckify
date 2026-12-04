"""Unit tests for Phase 33 RESIL-01 resilience foundation: CircuitBreaker, @rpc_safe, and secret redaction."""

from __future__ import annotations

import asyncio
import unittest
from unittest.mock import patch

from py_modules.core.circuit_breaker import (
    CircuitBreaker,
    all_breaker_snapshots,
    get_breaker,
    redact_secrets,
    rpc_envelope,
    rpc_safe,
)
from py_modules.integrations.cdp.client import evaluate_with_registry


class TestSecretRedaction(unittest.TestCase):
    def test_redacts_bearer_and_tokens(self) -> None:
        raw = (
            "Failed request with Authorization: Bearer BQA1234567890secret "
            "access_token=abc123xyz&refresh_token=ref987uvw"
        )
        redacted = redact_secrets(raw)
        self.assertNotIn("BQA1234567890secret", redacted)
        self.assertNotIn("abc123xyz", redacted)
        self.assertNotIn("ref987uvw", redacted)
        self.assertIn("[REDACTED]", redacted)


class TestCircuitBreaker(unittest.TestCase):
    def test_closed_open_half_open_closed_transitions_with_jitter(self) -> None:
        now = 100.0

        def fake_monotonic() -> float:
            return now

        with (
            patch("py_modules.core.circuit_breaker.time.monotonic", side_effect=fake_monotonic),
            patch("py_modules.core.circuit_breaker.random.uniform", return_value=1.0),
        ):
            breaker = CircuitBreaker(
                name="test_breaker",
                failure_threshold=3,
                base_cooldown_s=5.0,
                max_cooldown_s=60.0,
            )
            self.assertEqual(breaker.state, "closed")
            self.assertTrue(breaker.allow_request())

            # First 2 failures stay closed
            self.assertEqual(breaker.record_failure(), 0.0)
            self.assertEqual(breaker.state, "closed")
            self.assertEqual(breaker.record_failure(), 0.0)
            self.assertEqual(breaker.state, "closed")

            # 3rd failure opens with base_cooldown_s * 2**(3-1) * 1.0 = 20.0
            cooldown = breaker.record_failure()
            self.assertEqual(cooldown, 20.0)
            self.assertEqual(breaker.state, "open")
            self.assertTrue(breaker.is_open())
            self.assertFalse(breaker.allow_request())

            # Advance time past cooldown -> transitions to half_open on allow_request()
            now += 20.1
            self.assertFalse(breaker.is_open())
            self.assertTrue(breaker.allow_request())
            self.assertEqual(breaker.state, "half_open")

            # Success closes breaker
            breaker.record_success()
            self.assertEqual(breaker.state, "closed")
            self.assertEqual(breaker.failures, 0)

    def test_open_for_honors_retry_after(self) -> None:
        now = 50.0
        with patch("py_modules.core.circuit_breaker.time.monotonic", side_effect=lambda: now):
            breaker = CircuitBreaker(name="retry_after_test", failure_threshold=3)
            applied = breaker.open_for(12.5)
            self.assertEqual(applied, 12.5)
            self.assertTrue(breaker.is_open())
            self.assertFalse(breaker.allow_request())
            self.assertAlmostEqual(breaker.remaining_cooldown_s(), 12.5)

            now += 13.0
            self.assertTrue(breaker.allow_request())

    def test_three_domain_singletons_are_isolated(self) -> None:
        b_spotify = get_breaker("spotify_api")
        b_lrclib = get_breaker("lrclib")
        b_cdp = get_breaker("steam_cdp")
        try:
            self.assertIsNot(b_spotify, b_lrclib)
            self.assertIsNot(b_lrclib, b_cdp)
            self.assertIs(b_spotify, get_breaker("spotify_api"))

            b_spotify.open_for(30.0)
            self.assertTrue(b_spotify.is_open())
            self.assertFalse(b_lrclib.is_open())
            self.assertFalse(b_cdp.is_open())

            snaps = all_breaker_snapshots()
            self.assertIn("spotify_api", snaps)
            self.assertIn("lrclib", snaps)
            self.assertIn("steam_cdp", snaps)
        finally:
            b_spotify.reset()
            b_lrclib.reset()
            b_cdp.reset()


class TestRpcSafe(unittest.IsolatedAsyncioTestCase):
    async def test_rpc_safe_catches_exceptions_and_redacts_secrets(self) -> None:
        @rpc_safe
        async def failing_timeout():
            raise TimeoutError("HTTP timeout with Bearer secret_jwt_token_123 and access_token=tok_xyz")

        @rpc_safe
        async def failing_oserror():
            raise OSError("socket reset")

        @rpc_safe
        def failing_sync():
            raise RuntimeError("boom refresh_token=ref_999")

        res_timeout = await failing_timeout()
        self.assertFalse(res_timeout["ok"])
        self.assertIsNone(res_timeout["data"])
        self.assertTrue(res_timeout["error"]["retryable"])
        self.assertNotIn("secret_jwt_token_123", res_timeout["error"]["message"])
        self.assertNotIn("tok_xyz", res_timeout["error"]["message"])
        self.assertIn("[REDACTED]", res_timeout["error"]["message"])

        res_os = await failing_oserror()
        self.assertFalse(res_os["ok"])
        self.assertTrue(res_os["error"]["retryable"])

        res_sync = failing_sync()
        self.assertFalse(res_sync["ok"])
        self.assertFalse(res_sync["error"]["retryable"])
        self.assertNotIn("ref_999", res_sync["error"]["message"])

        env_ok = rpc_envelope(True, {"items": [1, 2]})
        self.assertEqual(env_ok, {"ok": True, "data": {"items": [1, 2]}, "error": None})

    async def test_rpc_safe_reraises_cancelled_error(self) -> None:
        @rpc_safe
        async def cancelled_handler():
            raise asyncio.CancelledError()

        with self.assertRaises(asyncio.CancelledError):
            await cancelled_handler()


class TestSteamCdpBreakerWiring(unittest.TestCase):
    def test_steam_cdp_opens_and_short_circuits_after_failures(self) -> None:
        breaker = get_breaker("steam_cdp")
        breaker.reset()
        now = 200.0
        calls = 0

        def failing_eval(_expr: str, **_kwargs):
            nonlocal calls
            calls += 1
            raise ConnectionRefusedError("CDP socket refused")

        def ok_eval(_expr: str, **_kwargs):
            nonlocal calls
            calls += 1
            return {"ok": True, "ready": True}

        try:
            with (
                patch("py_modules.core.circuit_breaker.time.monotonic", side_effect=lambda: now),
                patch("py_modules.core.circuit_breaker.random.uniform", return_value=1.0),
            ):
                # 3 failures open the breaker
                for _ in range(3):
                    res = evaluate_with_registry("return { ok: true };", eval_fn=failing_eval)
                    self.assertFalse(res["ok"])
                self.assertEqual(calls, 3)
                self.assertTrue(breaker.is_open())

                # Subsequent calls short-circuit without invoking eval_fn
                res_short = evaluate_with_registry("return { ok: true };", eval_fn=ok_eval)
                self.assertFalse(res_short["ok"])
                self.assertIn("circuit breaker open", res_short["error"])
                self.assertEqual(calls, 3)

                # Once cooldown expires, probe succeeds and closes breaker
                now += 65.0
                res_ok = evaluate_with_registry("return { ok: true };", eval_fn=ok_eval)
                self.assertTrue(res_ok["ok"])
                self.assertEqual(calls, 4)
                self.assertEqual(breaker.state, "closed")
        finally:
            breaker.reset()


if __name__ == "__main__":
    unittest.main()
