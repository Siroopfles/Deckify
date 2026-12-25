"""Targeted Phase 50-19 coverage tests for py_modules/integrations/images/proxy.py."""

from __future__ import annotations

import os
import socket
import ssl
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from py_modules.integrations.images import proxy


def test_resolve_public_addresses_edge_cases(monkeypatch):
    # Empty sockaddr skipped, scoped IPv6 rejected, invalid IP rejected, empty result raises OSError
    monkeypatch.setattr(
        proxy.socket,
        "getaddrinfo",
        lambda *_a, **_kw: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ())],
    )
    with pytest.raises(OSError, match="resolved to no addresses"):
        proxy._resolve_public_addresses("i.scdn.co")

    monkeypatch.setattr(
        proxy.socket,
        "getaddrinfo",
        lambda *_a, **_kw: [(socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("fe80::1%eth0", 443))],
    )
    with pytest.raises(ValueError, match="invalid address"):
        proxy._resolve_public_addresses("i.scdn.co")

    monkeypatch.setattr(
        proxy.socket,
        "getaddrinfo",
        lambda *_a, **_kw: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("not-an-ip", 443))],
    )
    with pytest.raises(ValueError, match="invalid address"):
        proxy._resolve_public_addresses("i.scdn.co")

    # Duplicate global IP deduplicated
    monkeypatch.setattr(
        proxy.socket,
        "getaddrinfo",
        lambda *_a, **_kw: [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443)),
        ],
    )
    assert proxy._resolve_public_addresses("i.scdn.co") == ["8.8.8.8"]


def test_assert_public_host_dns_oserror_passes(monkeypatch):
    def fail_resolve(_host):
        raise OSError("dns down")

    monkeypatch.setattr(proxy, "_resolve_public_addresses", fail_resolve)
    assert proxy._assert_public_host("i.scdn.co") is None


def test_pinned_https_connection_connect_errors(monkeypatch):
    conn = proxy._PinnedHTTPSConnection("i.scdn.co", port=443, context=ssl.create_default_context())
    monkeypatch.setattr(proxy, "_resolve_public_addresses", lambda _h, _p=443: ["8.8.8.8"])

    def fail_connect(*_a, **_kw):
        raise OSError("conn refused")

    monkeypatch.setattr(proxy.socket, "create_connection", fail_connect)
    with pytest.raises(OSError, match="conn refused"):
        conn.connect()

    # wrap_socket failure closes socket and re-raises
    fake_sock = MagicMock()
    monkeypatch.setattr(proxy.socket, "create_connection", lambda *_a, **_kw: fake_sock)

    def fail_wrap(*_a, **_kw):
        raise ssl.SSLError("bad cert")

    monkeypatch.setattr(conn._context, "wrap_socket", fail_wrap)
    with pytest.raises(ssl.SSLError, match="bad cert"):
        conn.connect()
    fake_sock.close.assert_called_once()


def test_pinned_https_handler_passes_check_hostname(monkeypatch):
    handler = proxy._PinnedHTTPSHandler()
    handler._check_hostname = True
    captured = {}

    def fake_do_open(_cls, _req, **kwargs):
        captured.update(kwargs)
        return "ok"

    monkeypatch.setattr(handler, "do_open", fake_do_open)
    assert handler.https_open(MagicMock()) == "ok"
    assert captured["check_hostname"] is True


def test_clean_image_cache_lru_branches(tmp_path, monkeypatch):
    cache_dir = tmp_path / "imgcache"
    monkeypatch.setattr(proxy, "IMAGE_CACHE_DIR", str(cache_dir))

    # Storage error falls through to dir check; missing dir returns cleanly
    bad_storage = SimpleNamespace(
        evict_cache=MagicMock(side_effect=RuntimeError("db fail")),
        touch_cache_entry=MagicMock(side_effect=RuntimeError("db fail")),
    )
    assert proxy._clean_image_cache_lru(storage=bad_storage) is None

    # Create files exceeding MAX_IMAGE_CACHE_BYTES
    cache_dir.mkdir()
    monkeypatch.setattr(proxy, "MAX_IMAGE_CACHE_BYTES", 10)
    f1 = cache_dir / "old.bin"
    f2 = cache_dir / "new.bin"
    f1.write_bytes(b"a" * 8)
    f2.write_bytes(b"b" * 8)
    os.utime(f1, (100, 100))
    os.utime(f2, (200, 200))

    proxy._clean_image_cache_lru(storage=None)
    assert not f1.exists()
    assert f2.exists()

    # Scandir raising exception is suppressed
    monkeypatch.setattr(proxy.os, "scandir", MagicMock(side_effect=OSError("perm denied")))
    assert proxy._clean_image_cache_lru(storage=None) is None


def test_store_and_read_local_cover_validation(tmp_path, monkeypatch):
    cache_dir = tmp_path / "local_covers"
    cache_dir.mkdir()
    monkeypatch.setattr(proxy, "IMAGE_CACHE_DIR", str(cache_dir))
    monkeypatch.setattr(proxy, "get_active_storage", lambda: None)

    with pytest.raises(ValueError, match="Unsupported local cover"):
        proxy.store_local_cover("seed", "image/bmp", b"x")
    with pytest.raises(ValueError, match="non-empty bytes"):
        proxy.store_local_cover("seed", "image/jpeg", b"")

    digest = proxy.store_local_cover("seed", "image/jpeg", b"jpegdata", storage=None)
    assert len(digest) == 64

    # Invalid cached meta type
    meta_path = Path(cache_dir) / f"{digest}.meta"
    cache_path = Path(cache_dir) / f"{digest}.bin"
    meta_path.write_text("image/bmp", encoding="utf-8")
    with pytest.raises(ValueError, match="Unsupported cached local cover"):
        proxy._read_local_cover(f"local-cover://{digest}", storage=None)

    # Empty cached file
    meta_path.write_text("image/jpeg", encoding="utf-8")
    cache_path.write_bytes(b"")
    with pytest.raises(ValueError, match="exceeds size limit"):
        proxy._read_local_cover(f"local-cover://{digest}", storage=None)

    # Oversized read (> MAX_LOCAL_COVER_BYTES)
    monkeypatch.setattr(proxy, "MAX_LOCAL_COVER_BYTES", 4)
    cache_path.write_bytes(b"123456")
    with pytest.raises(ValueError, match="exceeds size limit"):
        proxy._read_local_cover(f"local-cover://{digest}", storage=None)


def test_get_image_and_fetch_spotify_image_edges(tmp_path, monkeypatch):
    assert proxy.get_image("") is None
    assert proxy.get_image(None) is None  # type: ignore[arg-type]

    cache_dir = tmp_path / "sp_cache"
    cache_dir.mkdir()
    monkeypatch.setattr(proxy, "IMAGE_CACHE_DIR", str(cache_dir))
    monkeypatch.setattr(proxy, "get_active_storage", lambda: None)
    monkeypatch.setattr(
        proxy, "_read_local_cover", lambda url, storage=None: ("image/png", b"png")
    )
    assert proxy._fetch_spotify_image("local-cover://" + "a" * 64) == ("image/png", b"png")

    # Corrupted cached file triggers fallback fetch
    url = "https://i.scdn.co/image/ab67616d0000b273test"
    url_hash = proxy.hashlib.sha256(url.encode("utf-8")).hexdigest()
    (cache_dir / f"{url_hash}.meta").write_text("image/jpeg", encoding="utf-8")
    (cache_dir / f"{url_hash}.bin").write_bytes(b"")

    monkeypatch.setattr(proxy, "_assert_public_host", lambda _h: None)
    fake_resp = MagicMock()
    fake_headers = MagicMock()
    fake_headers.get_content_type.return_value = "image/jpeg"
    fake_resp.headers = fake_headers
    fake_resp.read = MagicMock(side_effect=[b"imgbytes", b""])
    fake_resp.__enter__ = lambda self: self
    fake_resp.__exit__ = lambda *_a: False
    monkeypatch.setattr(
        proxy.urllib.request,
        "build_opener",
        lambda *_a: SimpleNamespace(open=lambda *_oa, **_ok: fake_resp),
    )

    storage = SimpleNamespace(
        touch_cache_entry=MagicMock(side_effect=RuntimeError("db err")),
        evict_cache=MagicMock(return_value=None),
    )
    ctype, body = proxy._fetch_spotify_image(url, storage=storage)
    assert ctype == "image/jpeg"
    assert body == b"imgbytes"


def test_proxy_url_helpers_edges(monkeypatch):
    assert proxy._proxy_spotify_image_url("spotify:mosaic:bad-chars!") is None
    assert proxy._image_url([{"url": ""}]) is None

    monkeypatch.setattr(proxy, "IMAGE_CACHE_DIR", "/nonexistent/\x00bad")
    assert proxy.get_cached_image_file_uri("https://i.scdn.co/image/abc") == "https://i.scdn.co/image/abc"

    tree = [
        {"name": "Folder", "playlists": "not-a-list", "subfolders": []},
    ]
    assert proxy._proxy_folder_tree_images(tree) == [
        {"name": "Folder", "playlists": "not-a-list", "subfolders": []}
    ]
