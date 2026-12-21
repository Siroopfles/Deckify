"""Offline VCR integration tests for Spotify image proxy (TEST-05, TEST-08)."""

from __future__ import annotations

import base64
import http.client
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml

_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import tests.fixtures.vcr as vcr_helper  # noqa: E402
from py_modules.integrations.images import proxy as image_proxy  # noqa: E402


def _vcr_https_open(self, req):
    """Delegate to current http.client.HTTPSConnection (VCRHTTPSConnection) under VCR.

    vcrpy 9.4.2's ``VCRHTTPResponse.__exit__`` returns ``True``, which would
    silently swallow exceptions raised inside ``with opener.open(...) as resp:``;
    wrap ``__exit__`` via a thin proxy only to return ``False`` like stdlib.
    """
    kwargs = {"context": self._context}
    check_hostname = getattr(self, "_check_hostname", None)
    if check_hostname is not None:
        kwargs["check_hostname"] = check_hostname
    resp = self.do_open(http.client.HTTPSConnection, req, **kwargs)
    return _PropagatingExitProxy(resp)


class _PropagatingExitProxy:
    def __init__(self, wrapped):
        self._wrapped = wrapped

    def __getattr__(self, name):
        return getattr(self._wrapped, name)

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self._wrapped.__exit__(exc_type, exc_val, exc_tb)
        return False


class TestVcrImagesProxy(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._orig_cache_dir = image_proxy.IMAGE_CACHE_DIR
        image_proxy.IMAGE_CACHE_DIR = self._tmpdir.name

    def tearDown(self) -> None:
        image_proxy.IMAGE_CACHE_DIR = self._orig_cache_dir
        self._tmpdir.cleanup()

    def test_cassette_is_valid_yaml_and_has_no_auth_headers(self) -> None:
        cassette_path = Path(_ROOT) / "tests/fixtures/vcr/python/images_proxy_cover.yaml"
        self.assertTrue(cassette_path.exists())
        data = yaml.safe_load(cassette_path.read_text(encoding="utf-8"))
        self.assertEqual(data["version"], 1)
        self.assertEqual(len(data["interactions"]), 2)
        for interaction in data["interactions"]:
            headers = {k.lower(): v for k, v in interaction["request"].get("headers", {}).items()}
            self.assertNotIn("authorization", headers)

    @vcr_helper.deckify_vcr.use_cassette("images_proxy_cover.yaml")
    def test_get_image_returns_base64_data_uri_and_caches_to_disk(self) -> None:
        url = "https://i.scdn.co/image/ab67616d0000b273vcrfixture01"
        fake_public = [(2, 1, 6, "", ("1.1.1.1", 443))]
        with (
            patch("socket.getaddrinfo", return_value=fake_public),
            patch.object(
                image_proxy._PinnedHTTPSHandler, "https_open", _vcr_https_open
            ),  # -- vcrpy replaces http.client.HTTPSConnection breaking static super() in subclass
        ):
            data_uri = image_proxy.get_image(url)
        self.assertIsNotNone(data_uri)
        assert data_uri is not None
        self.assertTrue(data_uri.startswith("data:image/png;base64,"))
        raw_bytes = base64.b64decode(data_uri.split(",", 1)[1])
        self.assertTrue(raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"))
        cached_files = sorted(os.listdir(self._tmpdir.name))
        self.assertEqual(len(cached_files), 2)  # .bin + .meta

    @vcr_helper.deckify_vcr.use_cassette("images_proxy_cover.yaml")
    def test_get_image_rejects_unsupported_content_type(self) -> None:
        url = "https://i.scdn.co/image/badcontenttype01"
        fake_public = [(2, 1, 6, "", ("1.1.1.1", 443))]
        with (
            patch("socket.getaddrinfo", return_value=fake_public),
            patch.object(
                image_proxy._PinnedHTTPSHandler, "https_open", _vcr_https_open
            ),  # -- vcrpy replaces http.client.HTTPSConnection breaking static super() in subclass
            self.assertRaisesRegex(RuntimeError, "unsupported image format"),
        ):
            image_proxy.get_image(url)

    def test_get_image_rejects_non_allowlisted_host(self) -> None:
        with self.assertRaisesRegex(ValueError, "Only Spotify HTTPS image URLs"):
            image_proxy.get_image("https://evil.example.com/cover.png")


if __name__ == "__main__":
    unittest.main()
