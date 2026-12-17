import socket
import unittest
from email.message import Message
from unittest.mock import Mock, patch
from urllib.request import Request

from test_token_refresh import main

from py_modules.integrations.images.proxy import (
    _fetch_spotify_image,
    _ImageRedirectHandler,
    _proxy_spotify_image_url,
    _validate_image_url,
)

IMAGE = "https://i.scdn.co/image/album-cover"
_PUBLIC_DNS = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))]


class ImageTests(unittest.TestCase):
    def test_image_url_direct_https(self):
        source = IMAGE + "?size=300&format=jpeg"
        self.assertEqual(main._image_url([{"url": source}]), source)
        self.assertIsNone(main._image_url([]))

    def test_proxy_spotify_image_url_direct(self):
        uri = "spotify:image:ab67616d0000b273e970b8a4f15d9b626f6ebefc"
        direct = _proxy_spotify_image_url(uri)
        self.assertTrue(direct.startswith("https://i.scdn.co/image/"))
        self.assertNotIn("39282", direct)

        mosaic = "spotify:mosaic:ab67616d0000b273"
        direct_mosaic = _proxy_spotify_image_url(mosaic)
        self.assertTrue(direct_mosaic.startswith("https://mosaic.scdn.co/300/"))

    def test_spotify_cdn_domains(self):
        from py_modules.integrations.images import proxy as images
        if not hasattr(images, "ALLOWED_SPOTIFY_DOMAINS"):
            self.skipTest("Waiting for ALLOWED_SPOTIFY_DOMAINS in Task 2")
        valid_urls = [
            "https://i.scdn.co/image/abc",
            "https://mosaic.scdn.co/300/1234",
            "https://image-cdn-ak.spotifycdn.com/image/xyz",
            "https://image-cdn-fa.spotifycdn.com/image/xyz",
            "https://pickasso.spotifycdn.com/image/xyz",
            "https://seeded-session-images.scdn.co/v1/img/track/123",
            "https://image-cdn-ak.spotifycdn.net/image/xyz",
            "https://wrapped-images.spotifycdn.com/image/xyz",
            "https://charts-images.scdn.co/image/xyz",
            "https://t.scdn.co/image/xyz",
        ]
        for url in valid_urls:
            with self.subTest(url=url):
                _validate_image_url(url)

    def test_mosaic_and_spotify_uri_variations(self):
        from py_modules.integrations.images import proxy as images
        if not hasattr(images, "ALLOWED_SPOTIFY_DOMAINS"):
            self.skipTest("Waiting for mosaic normalization in Task 2")
        self.assertEqual(
            _proxy_spotify_image_url("spotify:image:mosaic:abc:def:ghi:jkl"),
            "https://mosaic.scdn.co/300/abcdefghijkl",
        )
        self.assertEqual(
            _proxy_spotify_image_url("spotify:mosaic:abc:def"),
            "https://mosaic.scdn.co/300/abcdef",
        )

    def test_non_spotify_urls_are_rejected_before_fetch(self):
        urls = [
            "http://i.scdn.co/image/a",
            "https://127.0.0.1/a",
            "https://i.scdn.co.example.com/a",
            "https://fake-scdn.co/a",
            "https://scdn.co.attacker.com/a",
            "https://spotifycdn.com.evil.org/a",
            "file:///etc/passwd",
            "https://user:password@i.scdn.co/a",
            "https://i.scdn.co:1337/a",
            "",
        ]
        with patch.object(main.urllib.request, "build_opener") as opener:
            for url in urls:
                with self.subTest(url=url), self.assertRaises(ValueError):
                    _fetch_spotify_image(url)
            opener.assert_not_called()

    def test_redirects_stay_on_spotify_image_hosts(self):
        handler = _ImageRedirectHandler()
        request = Request(IMAGE)
        with patch("py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=_PUBLIC_DNS):
            redirected = handler.redirect_request(
                request, None, 302, "Found", {}, "https://image-cdn-ak.spotifycdn.com/image/a",
            )
        self.assertEqual(redirected.host, "image-cdn-ak.spotifycdn.com")
        with self.assertRaises(ValueError):
            handler.redirect_request(request, None, 302, "Found", {}, "https://localhost/a")

    def test_image_bytes_and_type_are_preserved(self):
        msg = Message()
        msg.set_type("image/jpeg")
        resp = Mock(headers=msg)
        resp.read.return_value = b"\xff\xd8cover\xff\xd9"
        resp.__enter__ = Mock(return_value=resp)
        resp.__exit__ = Mock(return_value=None)
        opener = Mock()
        opener.open.return_value = resp

        with patch("urllib.request.build_opener", return_value=opener), patch(
            "py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=_PUBLIC_DNS
        ), patch("os.path.isfile", return_value=False):
            content_type, body = _fetch_spotify_image(IMAGE)
            self.assertEqual(content_type, "image/jpeg")
            self.assertEqual(body, b"\xff\xd8cover\xff\xd9")

    def test_html_is_not_forwarded_as_an_image(self):
        msg = Message()
        msg.set_type("text/html")
        resp = Mock(headers=msg)
        resp.read.return_value = b"<html>upstream error</html>"
        resp.__enter__ = Mock(return_value=resp)
        resp.__exit__ = Mock(return_value=None)
        opener = Mock()
        opener.open.return_value = resp

        with patch("urllib.request.build_opener", return_value=opener), patch(
            "py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=_PUBLIC_DNS
        ), patch("os.path.isfile", return_value=False), self.assertRaises(RuntimeError):
            _fetch_spotify_image(IMAGE + "/html")

    def test_oversized_images_are_rejected(self):
        msg = Message()
        msg.set_type("image/jpeg")
        resp = Mock(headers=msg)
        resp.read.return_value = b"12345"
        resp.__enter__ = Mock(return_value=resp)
        resp.__exit__ = Mock(return_value=None)
        opener = Mock()
        opener.open.return_value = resp

        with (
            patch("urllib.request.build_opener", return_value=opener),
            patch("py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=_PUBLIC_DNS),
            patch("os.path.isfile", return_value=False),
            patch("py_modules.integrations.images.proxy._get_max_image_bytes", return_value=4),
            self.assertRaises(RuntimeError),
        ):
            _fetch_spotify_image(IMAGE + "/oversized")

    def test_steam_cdn_domains_are_allowed(self):
        valid_steam_urls = [
            "https://cdn.cloudflare.steamstatic.com/steam/apps/440/library_600x900.jpg",
            "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1091500/library_600x900.jpg",
            "https://steamcdn-a.akamaihd.net/steam/apps/440/header.jpg",
            "https://store.steampowered.com/public/shared/images/header/logo_steam.png",
        ]
        for url in valid_steam_urls:
            with self.subTest(url=url):
                _validate_image_url(url)

    def test_fetch_spotify_image_sends_user_agent(self):
        msg = Message()
        msg.set_type("image/jpeg")
        resp = Mock(headers=msg)
        resp.read.return_value = b"\xff\xd8steam\xff\xd9"
        resp.__enter__ = Mock(return_value=resp)
        resp.__exit__ = Mock(return_value=None)
        opener = Mock()
        opener.open.return_value = resp

        steam_url = "https://cdn.cloudflare.steamstatic.com/steam/apps/440/library_600x900.jpg"
        with patch("urllib.request.build_opener", return_value=opener), \
             patch("py_modules.integrations.images.proxy.socket.getaddrinfo", return_value=_PUBLIC_DNS), \
             patch("os.path.isfile", return_value=False):
            content_type, body = _fetch_spotify_image(steam_url)
            self.assertEqual(content_type, "image/jpeg")
            self.assertEqual(body, b"\xff\xd8steam\xff\xd9")
            opener.open.assert_called_once()
            req_arg = opener.open.call_args[0][0]
            self.assertIsInstance(req_arg, Request)
            self.assertEqual(req_arg.get_header("User-agent"), "Deckify/1.0")


class TestImageSsrfHardening47_02(unittest.TestCase):
    """INT-14..18/21: SSRF, raw-fallback removal, atomic cache, HTTP bounds."""

    def test_bare_and_lookalike_hosts_rejected(self):
        for url in (
            "https://spotify.com/image/xyz",
            "https://scdn.co/image/xyz",
            "https://spotifycdn.com/image/xyz",
            "https://evil.i.scdn.co/image/xyz",
            "https://i.scdn.co\\@evil.example.com/image/xyz",
        ):
            with self.subTest(url=url), self.assertRaises(ValueError):
                _validate_image_url(url)

    def test_dns_rebinding_to_metadata_ip_rejected(self):
        from py_modules.integrations.images import proxy

        rebinding = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", 443))]
        with patch.object(proxy.socket, "getaddrinfo", return_value=rebinding):
            with self.assertRaises(ValueError):
                proxy._assert_public_host("i.scdn.co")
            with patch("urllib.request.build_opener") as opener:
                with self.assertRaises(ValueError):
                    _fetch_spotify_image(IMAGE + "/rebind")
                opener.assert_not_called()

    def test_no_raw_url_fallback(self):
        from py_modules.integrations.images import proxy

        self.assertIsNone(proxy._image_url([{"url": "https://evil.example.com/x.jpg"}]))
        self.assertEqual(proxy.get_cached_image_file_uri("https://evil.example.com/x.jpg"), "")
        self.assertIsNone(_proxy_spotify_image_url("spotify:image:../../etc/passwd"))

    def test_atomic_cache_write_and_validated_read(self):
        import hashlib
        import os
        import tempfile

        from py_modules.integrations.images import proxy

        msg = Message()
        msg.set_type("image/png")
        resp = Mock(headers=msg)
        resp.read.return_value = b"\x89PNGdata"
        resp.__enter__ = Mock(return_value=resp)
        resp.__exit__ = Mock(return_value=None)
        opener = Mock()
        opener.open.return_value = resp
        with tempfile.TemporaryDirectory() as tmp:
            with (
                patch.object(proxy, "IMAGE_CACHE_DIR", tmp),
                patch("urllib.request.build_opener", return_value=opener),
                patch.object(proxy.socket, "getaddrinfo", return_value=_PUBLIC_DNS),
            ):
                content_type, body = _fetch_spotify_image(IMAGE + "/atomic")
                self.assertEqual((content_type, body), ("image/png", b"\x89PNGdata"))
                digest = hashlib.sha256((IMAGE + "/atomic").encode()).hexdigest()
                cache_file = os.path.join(tmp, f"{digest}.bin")
                self.assertTrue(os.path.isfile(cache_file))
                self.assertEqual(oct(os.stat(cache_file).st_mode & 0o777), "0o600")
                # Second fetch is served from validated cache, no new request.
                opener.open.reset_mock()
                self.assertEqual(_fetch_spotify_image(IMAGE + "/atomic"), ("image/png", b"\x89PNGdata"))
                opener.open.assert_not_called()
                # Corrupt meta content type must not be served from cache.
                with open(os.path.join(tmp, f"{digest}.meta"), "w") as f:
                    f.write("text/html")
                opener.open.return_value = resp
                resp.read.return_value = b"\x89PNGdata2"
                self.assertEqual(_fetch_spotify_image(IMAGE + "/atomic")[1], b"\x89PNGdata2")

    def test_http_client_no_redirect_bounded_and_netease_ssl_ctx(self):
        import inspect

        from py_modules.integrations.spotify import client

        handler = client._NoRedirectHandler()
        self.assertIsNone(
            handler.redirect_request(Request("https://api.spotify.com/v1/me"), None, 302, "Found", {}, "https://evil.example.com/")
        )
        resp = Mock()
        resp.read.return_value = b"x" * 11
        with self.assertRaises(ValueError):
            client._read_bounded(resp, 10)
        resp.read.assert_called_once_with(11)
        self.assertIn("context=_API_SSL_CTX", inspect.getsource(client._urlopen_no_redirect))
        self.assertIn("_urlopen_no_redirect", inspect.getsource(client._fetch_netease_lyrics))
        self.assertNotIn("resp.read()", inspect.getsource(client))
        self.assertNotIn("urlopen(req", inspect.getsource(client._fetch_netease_lyrics))

    def test_systemctl_absolute_path_and_failure_not_ok(self):
        import asyncio
        import inspect
        from types import SimpleNamespace

        from py_modules.integrations.steam import system

        self.assertEqual(system.SYSTEMCTL_PATH, "/usr/bin/systemctl")
        self.assertNotIn('["systemctl"', inspect.getsource(system))

        async def fake_exec(fn, timeout=None):
            return SimpleNamespace(returncode=1, stderr="boom", stdout="")

        with patch.object(system, "_exec", side_effect=fake_exec):
            res = asyncio.run(system.shutdown_system())
        self.assertFalse(res["ok"])
        self.assertEqual(res["error"], "boom")


class TestImageDnsPinning47Gap(unittest.TestCase):
    """Gap closure #4: connection pinning closes the is_global TOCTOU.

    The socket must go to an IP literal from the single validated
    resolution performed inside connect(); TLS SNI/cert validation and
    the Host header stay on the allowlisted hostname.
    """

    _PRIVATE_DNS = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", 443))]

    def _connection(self, host="i.scdn.co"):
        from py_modules.integrations.images import proxy

        ctx = Mock()
        ctx.wrap_socket.return_value = Mock(name="tls_sock")
        return proxy, proxy._PinnedHTTPSConnection(host, timeout=5, context=ctx), ctx

    def test_connect_pins_validated_ip_and_tls_hostname(self):
        proxy, conn, ctx = self._connection()
        raw_sock = Mock(name="raw_sock")
        with (
            patch.object(proxy.socket, "getaddrinfo", return_value=_PUBLIC_DNS) as resolve,
            patch.object(proxy.socket, "create_connection", return_value=raw_sock) as connect,
        ):
            conn.connect()
        resolve.assert_called_once_with("i.scdn.co", 443, proto=socket.IPPROTO_TCP)
        connect.assert_called_once_with(("93.184.216.34", 443), 5, None)
        ctx.wrap_socket.assert_called_once_with(raw_sock, server_hostname="i.scdn.co")
        self.assertIs(conn.sock, ctx.wrap_socket.return_value)
        # Host header is derived from conn.host by http.client: unchanged.
        self.assertEqual(conn.host, "i.scdn.co")

    def test_rebinding_second_resolution_to_private_ip_is_not_used(self):
        # First resolution (pre-fetch _assert_public_host) is public; the
        # attacker rebinds before connect. The connect-time resolution is
        # the one that matters and it must refuse the private answer
        # without ever opening a socket to it.
        proxy, conn, _ctx = self._connection()
        with (
            patch.object(
                proxy.socket, "getaddrinfo", side_effect=[_PUBLIC_DNS, self._PRIVATE_DNS],
            ),
            patch.object(proxy.socket, "create_connection") as connect,
        ):
            proxy._assert_public_host("i.scdn.co")  # public: passes
            with self.assertRaises(ValueError):
                conn.connect()
            connect.assert_not_called()

    def test_mixed_public_and_private_answer_rejected_whole(self):
        proxy, conn, _ctx = self._connection()
        mixed = _PUBLIC_DNS + [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.5", 443))]
        with (
            patch.object(proxy.socket, "getaddrinfo", return_value=mixed),
            patch.object(proxy.socket, "create_connection") as connect,
            self.assertRaises(ValueError),
        ):
            conn.connect()
        connect.assert_not_called()

    def test_connect_falls_back_to_next_validated_ip(self):
        proxy, conn, ctx = self._connection()
        two_public = _PUBLIC_DNS + [
            (socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("2606:2800:21f:cb07:6820:80da:af6b:8b2c", 443, 0, 0)),
        ]
        raw_sock = Mock(name="raw_sock")
        with (
            patch.object(proxy.socket, "getaddrinfo", return_value=two_public),
            patch.object(
                proxy.socket, "create_connection",
                side_effect=[OSError("unreachable"), raw_sock],
            ) as connect,
        ):
            conn.connect()
        self.assertEqual(connect.call_count, 2)
        self.assertEqual(connect.call_args_list[1][0][0], ("2606:2800:21f:cb07:6820:80da:af6b:8b2c", 443))
        ctx.wrap_socket.assert_called_once_with(raw_sock, server_hostname="i.scdn.co")

    def test_non_allowlisted_host_and_tunnel_refused_before_resolve(self):
        proxy, conn, _ctx = self._connection(host="evil.example.com")
        with (
            patch.object(proxy.socket, "getaddrinfo") as resolve,
            patch.object(proxy.socket, "create_connection") as connect,
            self.assertRaises(ValueError),
        ):
            conn.connect()
        resolve.assert_not_called()
        connect.assert_not_called()

        proxy, conn, _ctx = self._connection()
        conn.set_tunnel("proxy.example.com", 8080)
        with (
            patch.object(proxy.socket, "getaddrinfo") as resolve,
            self.assertRaises(ValueError),
        ):
            conn.connect()
        resolve.assert_not_called()

    def test_handler_opens_pinned_connections_and_opener_ignores_proxy_env(self):
        import inspect

        from py_modules.integrations.images import proxy

        handler = proxy._PinnedHTTPSHandler(context=Mock())
        handler.do_open = Mock(return_value="response")
        self.assertEqual(handler.https_open(Request(IMAGE)), "response")
        self.assertIs(handler.do_open.call_args[0][0], proxy._PinnedHTTPSConnection)
        self.assertIn("context", handler.do_open.call_args[1])
        source = inspect.getsource(proxy._fetch_spotify_image)
        self.assertIn("_PinnedHTTPSHandler(context=_API_SSL_CTX)", source)
        self.assertIn("ProxyHandler({})", source)


if __name__ == "__main__":
    unittest.main()
