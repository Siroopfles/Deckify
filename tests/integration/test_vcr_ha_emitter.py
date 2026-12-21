"""Offline VCR integration tests for Home Assistant webhook HTTP client (TEST-05, TEST-08)."""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path

import yaml

_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import tests.fixtures.vcr as vcr_helper  # noqa: E402
from py_modules.features.ha_emitter import HomeAssistantEmitter  # noqa: E402


class TestVcrHaEmitter(unittest.TestCase):
    def test_cassette_is_valid_yaml_and_scrubbed(self) -> None:
        cassette_path = Path(_ROOT) / "tests/fixtures/vcr/python/ha_webhook_events.yaml"
        self.assertTrue(cassette_path.exists())
        data = yaml.safe_load(cassette_path.read_text(encoding="utf-8"))
        self.assertEqual(data["version"], 1)
        self.assertEqual(len(data["interactions"]), 3)
        for interaction in data["interactions"]:
            auth = interaction["request"].get("headers", {}).get("Authorization")
            if auth is not None:
                self.assertEqual(auth, ["Bearer REDACTED"])

    @vcr_helper.deckify_vcr.use_cassette("ha_webhook_events.yaml")
    def test_send_webhook_200_via_real_ha_opener(self) -> None:
        payload = HomeAssistantEmitter.build_event_payload(
            "play", {"title": "Offline Track", "artist": "Deckify"}
        )
        result = HomeAssistantEmitter._send_webhook_sync(
            "http://192.168.1.50:8123/api/webhook/deckify-ok",
            payload,
            token="dummy-ha-token",
        )
        self.assertEqual(result, {"ok": True, "status": 200})

    @vcr_helper.deckify_vcr.use_cassette("ha_webhook_events.yaml")
    def test_send_webhook_401_returns_error_dict(self) -> None:
        payload = HomeAssistantEmitter.build_event_payload("pause", {"title": "Hidden"}, privacy_redact=True)
        self.assertNotIn("title", payload["data"])
        result = HomeAssistantEmitter._send_webhook_sync(
            "http://192.168.1.50:8123/api/webhook/deckify-401",
            payload,
            token="expired-ha-token",
        )
        self.assertFalse(result["ok"])
        self.assertEqual(result["status"], 401)
        self.assertEqual(result["error"], "HTTP 401")

    @vcr_helper.deckify_vcr.use_cassette("ha_webhook_events.yaml")
    def test_send_webhook_blocks_redirect_without_following(self) -> None:
        payload = HomeAssistantEmitter.build_event_payload("stop", {})
        result = HomeAssistantEmitter._send_webhook_sync(
            "http://192.168.1.50:8123/api/webhook/deckify-redirect",
            payload,
        )
        self.assertFalse(result["ok"])
        self.assertEqual(result["status"], 302)
        self.assertEqual(result["error"], "HTTP 302")

    def test_send_webhook_blocks_loopback_and_metadata_before_http(self) -> None:
        payload = HomeAssistantEmitter.build_event_payload("test", {})
        for blocked_url in (
            "http://127.0.0.1:8123/api/webhook/test",
            "http://169.254.169.254/latest/meta-data/",
        ):
            res = HomeAssistantEmitter._send_webhook_sync(blocked_url, payload, allow_non_local=True)
            self.assertFalse(res["ok"])
            self.assertIn("blocked", res["error"].lower())


if __name__ == "__main__":
    unittest.main()
