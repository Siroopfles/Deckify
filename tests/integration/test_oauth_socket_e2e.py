"""Socket-level OAuth integration test (phase 47 test deepening).

Existing OAuth tests call handlers with a fake writer. This test binds the
real connection handler to an ephemeral loopback socket and drives the full
mobile flow over HTTP: landing page -> pending client_id offer -> Deck-side
confirmation -> Spotify redirect -> callback with a fake token endpoint.
Only the Spotify token HTTP call is stubbed; everything else is real wiring.
"""

from __future__ import annotations

import asyncio
import unittest
import urllib.parse
from unittest.mock import patch

from py_modules.integrations.spotify import oauth_server

CLIENT_ID = "0123456789abcdef0123456789abcdef"


class _Plugin:
    """Minimal plugin surface the OAuth handlers touch, bound to real code."""

    def __init__(self):
        self._settings = {"spotify_client_id": ""}
        self._access_token = ""
        self._refresh_token = ""
        self._token_expires_at = 0.0
        self._token_retry_at = 0.0
        self._oauth_server = None
        self._oauth_timeout_task = None
        self._oauth_state = None
        self._pkce_verifier = None
        self._oauth_redirect_uri = "https://127.0.0.1:8888/callback"
        self._oauth_purpose = "login"
        self._oauth_client_id = None
        self._oauth_session_nonce = "socket-nonce"
        self._oauth_last_activity = 0.0
        self._pending_client_id = None
        self._pending_client_id_expires_at = 0.0
        self._pending_client_id_attempts = 0
        self._profiles_manager = None

    async def _send_html(self, writer, status, page_html):
        return await oauth_server._send_html(self, writer, status, page_html)

    async def _send_http_response(self, writer, status, body):
        return await oauth_server._send_http_response(self, writer, status, body)

    async def _send_landing_page(self, writer, nonce=""):
        return await oauth_server._send_landing_page(self, writer, nonce)

    async def _handle_oauth_connection(self, reader, writer):
        return await oauth_server._handle_oauth_connection(self, reader, writer)

    async def _handle_oauth_callback(self, query, writer):
        return await oauth_server._handle_oauth_callback(self, query, writer)

    async def _handle_auth_redirect(self, query, writer):
        return await oauth_server._handle_auth_redirect(self, query, writer)

    async def _redirect_to_spotify(self, client_id, writer):
        return await oauth_server._redirect_to_spotify(self, client_id, writer)

    async def _stop_oauth_server(self):
        return await oauth_server._stop_oauth_server(self)


async def _request(port: int, raw: bytes) -> str:
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    writer.write(raw)
    await writer.drain()
    data = await asyncio.wait_for(reader.read(-1), timeout=5)
    writer.close()
    return data.decode("utf-8", errors="replace")


def _get(port_path: str) -> bytes:
    return f"GET {port_path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n".encode()


class TestOAuthSocketE2E(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.plugin = _Plugin()
        self.server = await asyncio.start_server(self.plugin._handle_oauth_connection, "127.0.0.1", 0)
        self.plugin._oauth_server = self.server
        self.port = self.server.sockets[0].getsockname()[1]

    async def asyncTearDown(self):
        self.server.close()
        await self.server.wait_closed()

    async def test_full_mobile_login_flow_over_real_socket(self):
        # 1. Landing page requires the nonce and offers the client_id form
        #    only because none is configured yet.
        denied = await _request(self.port, _get("/?nonce=wrong"))
        self.assertIn("403", denied.splitlines()[0])
        landing = await _request(self.port, _get("/?nonce=socket-nonce"))
        self.assertIn("200", landing.splitlines()[0])
        self.assertIn("pending-client-id", landing)
        self.assertIn("Cache-Control: no-store", landing)

        # 2. Continue before confirmation is refused, nonce stays usable.
        early = await _request(self.port, _get("/auth?nonce=socket-nonce"))
        self.assertIn("400", early.splitlines()[0])

        # 3. Offer the client_id from "mobile"; it must not persist yet.
        form = urllib.parse.urlencode({"nonce": "socket-nonce", "client_id": CLIENT_ID}).encode()
        offer = await _request(
            self.port,
            b"POST /pending-client-id HTTP/1.1\r\nHost: 127.0.0.1\r\n"
            b"Content-Type: application/x-www-form-urlencoded\r\n"
            b"Content-Length: " + str(len(form)).encode() + b"\r\n"
            b"Connection: close\r\n\r\n" + form,
        )
        self.assertIn("200", offer.splitlines()[0])
        self.assertNotIn(CLIENT_ID, offer)  # never echoed back
        self.assertEqual(self.plugin._settings["spotify_client_id"], "")

        # 4. Deck-side confirmation persists it; Continue now redirects to
        #    Spotify with PKCE + state, and the nonce is consumed.
        confirm = await oauth_server.confirm_pending_client_id(self.plugin)
        self.assertTrue(confirm["ok"])
        self.assertEqual(self.plugin._settings["spotify_client_id"], CLIENT_ID)
        redirect = await _request(self.port, _get("/auth?nonce=socket-nonce"))
        self.assertIn("302", redirect.splitlines()[0])
        location = next(
            line.split(": ", 1)[1] for line in redirect.splitlines() if line.lower().startswith("location:")
        )
        params = urllib.parse.parse_qs(urllib.parse.urlparse(location).query)
        self.assertEqual(params["client_id"], [CLIENT_ID])
        self.assertEqual(params["code_challenge_method"], ["S256"])
        state = params["state"][0]
        replay = await _request(self.port, _get("/auth?nonce=socket-nonce"))
        self.assertIn("403", replay.splitlines()[0])

        # 5. Invalid callback does not kill the server (LAN DoS guard);
        #    the real callback exchanges the code via the fake endpoint.
        bad = await _request(self.port, _get("/callback?code=x&state=wrong"))
        self.assertIn("400", bad.splitlines()[0])
        fake_tokens = {
            "access_token": "socket-access",
            "refresh_token": "socket-refresh",
            "expires_in": 3600,
        }
        with (
            patch.object(oauth_server, "_spotify_token_request", return_value=fake_tokens) as mock_tok,
            patch.object(oauth_server, "_save_settings") as mock_save,
        ):
            done = await _request(self.port, _get(f"/callback?code=authcode&state={state}"))
        self.assertIn("200", done.splitlines()[0])
        self.assertEqual(self.plugin._access_token, "socket-access")
        sent = mock_tok.call_args[0][0]
        self.assertEqual(sent["client_id"], CLIENT_ID)
        self.assertTrue(sent["code_verifier"])
        mock_save.assert_called()

    async def test_oversized_and_malformed_requests_rejected(self):
        form = b"x" * 5000
        resp = await _request(
            self.port,
            b"POST /pending-client-id HTTP/1.1\r\nHost: 127.0.0.1\r\n"
            b"Content-Type: application/x-www-form-urlencoded\r\n"
            b"Content-Length: " + str(len(form)).encode() + b"\r\n"
            b"Connection: close\r\n\r\n" + form,
        )
        self.assertIn("413", resp.splitlines()[0])
        resp = await _request(self.port, b"DELETE / HTTP/1.1\r\nHost: x\r\n\r\n")
        self.assertIn("405", resp.splitlines()[0])


if __name__ == "__main__":
    unittest.main()
