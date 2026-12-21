"""Unit tests for OAuth add_account atomic commit, switch_active_profile, and Steam auto-switch (MULTI-01)."""

from __future__ import annotations

import asyncio
import tempfile
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.core.profiles import MAX_PROFILES, ProfileManager
from py_modules.domains.playback.fsm import PlaybackStateMachine
from py_modules.integrations.spotify import oauth_server


class _FakeWriter:
    def __init__(self):
        self.buf = bytearray()
        self.closed = False

    def write(self, data: bytes):
        self.buf.extend(data)

    async def drain(self):
        return None

    def close(self):
        self.closed = True

    async def wait_closed(self):
        self.waited = True

    def text(self) -> str:
        return self.buf.decode("utf-8", errors="replace")


class _FakePlugin:
    def __init__(self, pm: ProfileManager, storage=None):
        self._profiles_manager = pm
        self._storage = storage
        self._settings = {"spotify_client_id": "orig-client-id", "audio_backend": "librespot"}
        self._access_token = "orig-access"
        self._refresh_token = "orig-refresh"
        self._token_expires_at = 9999999999.0
        self._token_retry_at = 0.0
        self._oauth_server = None
        self._oauth_timeout_task = None
        self._oauth_state = "valid-state"
        self._pkce_verifier = "verifier"
        self._oauth_redirect_uri = "https://127.0.0.1:8888/callback"
        self._oauth_purpose = "add_account"
        self._oauth_client_id = "new-client-id"
        self._oauth_session_nonce = "session-nonce"
        self._oauth_last_activity = 0.0
        self._poll_play_state = "playing"
        self._poll_track_id = "track-1"
        self._poll_progress_ms = 5000
        self._poll_duration_ms = 180000
        self._track_meta = {"name": "Song"}
        self._context_uri = "spotify:playlist:1"
        self._active_device = {"id": "dev-1"}
        self._liked_cache = {"track-1": (1.0, True)}
        self._is_liked = True
        self._last_event = {"event": "playing"}
        self._playback_fsm = PlaybackStateMachine(audio_backend="librespot")
        self._playback_fsm.apply_event("onevent", state="playing", position_ms=5000, duration_ms=180000)
        self._librespot_process = MagicMock()
        self._librespot_process.terminate = MagicMock()
        self._librespot_process.kill = MagicMock()

    async def _send_html(self, writer, status, html):
        return await oauth_server._send_html(self, writer, status, html)

    async def _send_http_response(self, writer, status, body):
        return await oauth_server._send_http_response(self, writer, status, body)

    async def _stop_oauth_server(self):
        return await oauth_server._stop_oauth_server(self)

    def _start_api_poll(self):
        return None

    async def _stop_api_poll(self):
        return None

    async def _redirect_to_spotify(self, client_id, writer):
        return await oauth_server._redirect_to_spotify(self, client_id, writer)

    async def _send_landing_page(self, writer, nonce=""):
        return await oauth_server._send_landing_page(self, writer, nonce)


class TestMultiAccountOAuth(unittest.IsolatedAsyncioTestCase):
    def _make_pm(self, tmpdir: str) -> ProfileManager:
        pm = ProfileManager(tmpdir)
        pm.upsert_profile(
            spotify_user_id="user_orig",
            display_name="Original",
            tokens={
                "access_token": "orig-access",
                "refresh_token": "orig-refresh",
                "token_expires_at": 9999999999.0,
                "spotify_client_id": "orig-client-id",
            },
            profile_id="default",
            make_active=True,
        )
        return pm

    async def test_add_account_invalid_state_leaves_active_session_intact(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            plugin = _FakePlugin(pm)
            writer = _FakeWriter()

            with patch("py_modules.integrations.spotify.oauth_server._spotify_token_request") as mock_tok:
                await oauth_server._handle_oauth_callback(plugin, "code=abc&state=wrong-state", writer)
                mock_tok.assert_not_called()

            self.assertIn("400 Bad Request", writer.text())
            self.assertEqual(plugin._access_token, "orig-access")
            self.assertEqual(plugin._refresh_token, "orig-refresh")
            self.assertEqual(pm.get_active_profile_id(), "default")
            self.assertEqual(len(pm.list_profiles()), 1)

    async def test_add_account_me_failure_leaves_active_session_intact(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            plugin = _FakePlugin(pm)
            writer = _FakeWriter()

            async def fake_exec(fn, *args, **kwargs):
                if fn is oauth_server._spotify_token_request:
                    return {"access_token": "cand-tok", "refresh_token": "cand-ref", "expires_in": 3600}
                raise RuntimeError("Spotify 503")

            with (
                patch("py_modules.integrations.spotify.oauth_server._m", side_effect=lambda _n, d: d),
                patch("py_modules.integrations.spotify.oauth_server._exec", side_effect=fake_exec),
                patch("py_modules.integrations.spotify.oauth_server.decky.emit", new=AsyncMock()) as mock_emit,
            ):
                await oauth_server._handle_oauth_callback(plugin, "code=abc&state=valid-state", writer)

            self.assertIn("502", writer.text())
            self.assertEqual(plugin._access_token, "orig-access")
            self.assertEqual(pm.get_active_profile_id(), "default")
            self.assertEqual(len(pm.list_profiles()), 1)
            mock_emit.assert_not_awaited()

    async def test_add_account_max_profiles_cap_leaves_active_session_intact(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            for i in range(2, MAX_PROFILES + 1):
                pm.upsert_profile(
                    spotify_user_id=f"user_{i}",
                    display_name=f"User {i}",
                    tokens={"access_token": f"tok-{i}", "refresh_token": f"ref-{i}"},
                    make_active=False,
                )
            self.assertEqual(len(pm.list_profiles()), MAX_PROFILES)

            plugin = _FakePlugin(pm)
            writer = _FakeWriter()

            async def fake_exec(fn, *args, **kwargs):
                if fn is oauth_server._spotify_token_request:
                    return {"access_token": "tok-6", "refresh_token": "ref-6", "expires_in": 3600}
                return {"id": "user_6", "display_name": "Sixth User", "images": []}

            with (
                patch("py_modules.integrations.spotify.oauth_server._m", side_effect=lambda _n, d: d),
                patch("py_modules.integrations.spotify.oauth_server._exec", side_effect=fake_exec),
            ):
                await oauth_server._handle_oauth_callback(plugin, "code=abc&state=valid-state", writer)

            self.assertIn("400 Bad Request", writer.text())
            self.assertIn("Maximum of 5", writer.text())
            self.assertEqual(len(pm.list_profiles()), MAX_PROFILES)
            self.assertEqual(plugin._access_token, "orig-access")

    async def test_add_account_dedups_existing_user_in_place(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            plugin = _FakePlugin(pm)
            writer = _FakeWriter()

            async def fake_exec(fn, *args, **kwargs):
                if fn is oauth_server._spotify_token_request:
                    return {"access_token": "new-orig-tok", "refresh_token": "new-orig-ref", "expires_in": 3600}
                return {"id": "user_orig", "display_name": "Original Updated", "images": [{"url": "https://i.scdn.co/a"}]}

            with (
                patch("py_modules.integrations.spotify.oauth_server._m", side_effect=lambda _n, d: d),
                patch("py_modules.integrations.spotify.oauth_server._exec", side_effect=fake_exec),
                patch("py_modules.integrations.spotify.oauth_server.decky.emit", new=AsyncMock()) as mock_emit,
            ):
                await oauth_server._handle_oauth_callback(plugin, "code=abc&state=valid-state", writer)

            self.assertIn("200 OK", writer.text())
            self.assertEqual(len(pm.list_profiles()), 1)
            self.assertEqual(pm.list_profiles()[0]["display_name"], "Original Updated")
            self.assertEqual(pm.get_tokens("default")["access_token"], "new-orig-tok")
            mock_emit.assert_awaited_once()
            self.assertEqual(mock_emit.call_args[0][0], "profiles_changed")
            self.assertFalse(mock_emit.call_args[0][1]["created"])

    async def test_add_account_success_commits_atomically_without_clobbering_active(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            plugin = _FakePlugin(pm)
            writer = _FakeWriter()

            async def fake_exec(fn, *args, **kwargs):
                if fn is oauth_server._spotify_token_request:
                    return {"access_token": "tok-second", "refresh_token": "ref-second", "expires_in": 3600}
                return {"id": "user_two", "display_name": "Second User", "images": []}

            with (
                patch("py_modules.integrations.spotify.oauth_server._m", side_effect=lambda _n, d: d),
                patch("py_modules.integrations.spotify.oauth_server._exec", side_effect=fake_exec),
                patch("py_modules.integrations.spotify.oauth_server.decky.emit", new=AsyncMock()) as mock_emit,
            ):
                await oauth_server._handle_oauth_callback(plugin, "code=abc&state=valid-state", writer)

            self.assertIn("200 OK", writer.text())
            self.assertIn("Account Added", writer.text())
            self.assertEqual(len(pm.list_profiles()), 2)
            # Active session untouched until user switches
            self.assertEqual(pm.get_active_profile_id(), "default")
            self.assertEqual(plugin._access_token, "orig-access")
            mock_emit.assert_awaited_once()
            self.assertEqual(mock_emit.call_args[0][0], "profiles_changed")
            self.assertTrue(mock_emit.call_args[0][1]["created"])

    async def test_switch_active_profile_pauses_clears_caches_and_preserves_librespot(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            second = pm.upsert_profile(
                spotify_user_id="user_two",
                display_name="Second",
                spotify_client_id="client-two",
                tokens={
                    "access_token": "tok-two",
                    "refresh_token": "ref-two",
                    "token_expires_at": 123456.0,
                },
                make_active=False,
            )
            target_pid = second["profile_id"]
            storage = MagicMock()
            plugin = _FakePlugin(pm, storage=storage)

            with (
                patch(
                    "py_modules.domains.playback.controls.control_playback",
                    new=AsyncMock(return_value={"ok": True}),
                ) as mock_ctrl,
                patch("py_modules.integrations.spotify.oauth_server.decky.emit", new=AsyncMock()) as mock_emit,
            ):
                res = await oauth_server.switch_active_profile(plugin, target_pid)

            self.assertTrue(res["ok"])
            self.assertEqual(res["active_profile_id"], target_pid)
            mock_ctrl.assert_awaited_once_with(plugin, "pause")
            storage.flush_all_coalesced.assert_called_once_with(reason="profile_switch")
            storage.set_active_profile_id.assert_called_once_with(target_pid)
            self.assertEqual(plugin._liked_cache, {})
            self.assertIsNone(plugin._poll_play_state)
            self.assertIsNone(plugin._poll_track_id)
            self.assertIsNone(plugin._track_meta)
            self.assertEqual(plugin._context_uri, "")
            self.assertIsNone(plugin._active_device)
            self.assertEqual(plugin._access_token, "tok-two")
            self.assertEqual(plugin._refresh_token, "ref-two")
            self.assertEqual(plugin._settings["spotify_client_id"], "client-two")
            self.assertEqual(plugin._playback_fsm.state, "idle")
            plugin._librespot_process.terminate.assert_not_called()
            plugin._librespot_process.kill.assert_not_called()
            mock_emit.assert_awaited_once()
            self.assertEqual(mock_emit.call_args[0][0], "profiles_changed")

    async def test_concurrent_switch_serialized_by_lock(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            p2 = pm.upsert_profile(
                spotify_user_id="user_two",
                display_name="Two",
                tokens={"access_token": "tok-2", "refresh_token": "ref-2"},
                make_active=False,
            )["profile_id"]
            p3 = pm.upsert_profile(
                spotify_user_id="user_three",
                display_name="Three",
                tokens={"access_token": "tok-3", "refresh_token": "ref-3"},
                make_active=False,
            )["profile_id"]
            plugin = _FakePlugin(pm)

            order: list[str] = []
            orig_pause = AsyncMock()

            async def slow_pause(_plugin, action):
                order.append(f"pause:{pm.get_active_profile_id()}")
                await asyncio.sleep(0)
                return {"ok": True}

            orig_pause.side_effect = slow_pause
            with (
                patch("py_modules.domains.playback.controls.control_playback", new=orig_pause),
                patch("py_modules.integrations.spotify.oauth_server.decky.emit", new=AsyncMock()),
            ):
                r1, r2 = await asyncio.gather(
                    oauth_server.switch_active_profile(plugin, p2),
                    oauth_server.switch_active_profile(plugin, p3),
                )

            self.assertTrue(r1["ok"])
            self.assertTrue(r2["ok"])
            self.assertEqual(pm.get_active_profile_id(), p3)
            self.assertEqual(plugin._access_token, "tok-3")

    async def test_handle_active_steam_user_auto_switch_and_unlinked_noop(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            p2 = pm.upsert_profile(
                spotify_user_id="user_two",
                display_name="Two",
                tokens={"access_token": "tok-2", "refresh_token": "ref-2"},
                make_active=False,
            )["profile_id"]
            pm.link_steam_user(p2, "76561198000000002", "DeckUser2")
            plugin = _FakePlugin(pm)

            with (
                patch(
                    "py_modules.domains.playback.controls.control_playback",
                    new=AsyncMock(return_value={"ok": True}),
                ),
                patch("py_modules.integrations.spotify.oauth_server.decky.emit", new=AsyncMock()),
            ):
                # Unlinked Steam user -> no-op
                unlinked = await oauth_server.handle_active_steam_user(plugin, "76561198000000099")
                self.assertFalse(unlinked["switched"])
                self.assertEqual(pm.get_active_profile_id(), "default")

                # Linked Steam user -> auto-switch
                switched = await oauth_server.handle_active_steam_user(plugin, "76561198000000002")
                self.assertTrue(switched["switched"])
                self.assertEqual(pm.get_active_profile_id(), p2)

                # Same active Steam user -> no-op
                again = await oauth_server.handle_active_steam_user(plugin, "76561198000000002")
                self.assertFalse(again["switched"])
                self.assertEqual(again["reason"], "already_active")

    async def test_multi_account_token_refresh_persists_to_profile(self):
        import io
        import json
        import urllib.error

        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            plugin = _FakePlugin(pm)
            plugin._token_expires_at = 0.0
            plugin._token_refresh_lock = asyncio.Lock()

            async def fake_exec_ok(fn, *args, **kwargs):
                return {
                    "access_token": "rotated-access",
                    "refresh_token": "rotated-refresh",
                    "expires_in": 3600,
                }

            with (
                patch("py_modules.integrations.spotify.oauth_server._m", side_effect=lambda _n, d: d),
                patch("py_modules.integrations.spotify.oauth_server._exec", side_effect=fake_exec_ok),
                patch("py_modules.integrations.spotify.oauth_server._save_settings") as mock_save,
            ):
                tok = await oauth_server._ensure_token(plugin)

            self.assertEqual(tok, "rotated-access")
            self.assertEqual(plugin._refresh_token, "rotated-refresh")
            mock_save.assert_called_once()
            stored = pm.get_tokens("default")
            self.assertEqual(stored["access_token"], "rotated-access")
            self.assertEqual(stored["refresh_token"], "rotated-refresh")
            self.assertGreater(stored["token_expires_at"], 0)

            # Force another refresh that fails with invalid_grant
            plugin._token_expires_at = 0.0
            plugin._token_retry_at = 0.0
            err_body = io.BytesIO(json.dumps({"error": "invalid_grant"}).encode("utf-8"))
            http_err = urllib.error.HTTPError(
                url="https://accounts.spotify.com/api/token",
                code=400,
                msg="Bad Request",
                hdrs={},
                fp=err_body,
            )

            async def fake_exec_err(fn, *args, **kwargs):
                raise http_err

            with (
                patch("py_modules.integrations.spotify.oauth_server._m", side_effect=lambda _n, d: d),
                patch("py_modules.integrations.spotify.oauth_server._exec", side_effect=fake_exec_err),
                patch("py_modules.integrations.spotify.oauth_server._save_settings"),
                patch("py_modules.integrations.spotify.oauth_server.decky.emit", new=AsyncMock()) as mock_emit,
            ):
                tok2 = await oauth_server._ensure_token(plugin)

            self.assertIsNone(tok2)
            self.assertIsNone(plugin._access_token)
            self.assertIsNone(plugin._refresh_token)
            self.assertNotIn("access_token", plugin._settings)
            self.assertNotIn("refresh_token", plugin._settings)
            cleared = pm.get_tokens("default")
            self.assertEqual(cleared["access_token"], "")
            self.assertEqual(cleared["refresh_token"], "")
            self.assertEqual(cleared["token_expires_at"], 0)
            mock_emit.assert_awaited_once_with("auth_expired")

    async def test_oauth_fragmented_http_request(self):
        class _ChunkedReader:
            def __init__(self, chunks: list[bytes]):
                self._chunks = list(chunks)

            async def read(self, _n: int = 4096) -> bytes:
                if not self._chunks:
                    return b""
                return self._chunks.pop(0)

        with tempfile.TemporaryDirectory() as tmpdir:
            pm = self._make_pm(tmpdir)
            plugin = _FakePlugin(pm)
            plugin._handle_oauth_callback = AsyncMock()

            # 1. Valid request split into 8-byte chunks ending in \r\n\r\n
            raw_req = b"GET /callback?code=abc123&state=valid-state HTTP/1.1\r\nHost: 127.0.0.1:8888\r\n\r\n"
            chunks = [raw_req[i : i + 8] for i in range(0, len(raw_req), 8)]
            writer = _FakeWriter()
            await oauth_server._handle_oauth_connection(plugin, _ChunkedReader(chunks), writer)
            plugin._handle_oauth_callback.assert_awaited_once_with("code=abc123&state=valid-state", writer)

            # 2. Oversized header (> 16 KB) rejected with HTTP 431
            plugin._handle_oauth_callback.reset_mock()
            oversized = [b"GET /callback?x=" + b"a" * 4080] + [b"a" * 4096 for _ in range(4)]
            writer_431 = _FakeWriter()
            await oauth_server._handle_oauth_connection(plugin, _ChunkedReader(oversized), writer_431)
            plugin._handle_oauth_callback.assert_not_awaited()
            self.assertIn("431", writer_431.text())

            # 3. Monotonic deadline timeout closes connection safely
            class _StallingReader:
                async def read(self, _n: int = 4096) -> bytes:
                    await asyncio.Event().wait()
                    return b"GET /"

            writer_to = _FakeWriter()
            with patch.object(oauth_server, "OAUTH_READ_TIMEOUT_SECONDS", 0.05):
                await oauth_server._handle_oauth_connection(plugin, _StallingReader(), writer_to)
            self.assertTrue(writer_to.closed)


class TestOAuthLanHardening47_02(unittest.IsolatedAsyncioTestCase):
    """INT-01/02/03/10/11/29: fail-closed OAuth LAN server (47-02 task 1)."""

    def _plugin(self, tmpdir):
        pm = ProfileManager(tmpdir)
        return _FakePlugin(pm)

    async def test_callback_state_none_fails_closed_and_server_stays_alive(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            plugin._oauth_state = None
            plugin._oauth_server = MagicMock()
            writer = _FakeWriter()
            with patch("py_modules.integrations.spotify.oauth_server._spotify_token_request") as mock_tok:
                await oauth_server._handle_oauth_callback(plugin, "code=abc&state=xyz", writer)
                mock_tok.assert_not_called()
            self.assertIn("403 Forbidden", writer.text())
            plugin._oauth_server.close.assert_not_called()

    async def test_callback_missing_pkce_verifier_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            plugin._pkce_verifier = None
            writer = _FakeWriter()
            with patch("py_modules.integrations.spotify.oauth_server._spotify_token_request") as mock_tok:
                await oauth_server._handle_oauth_callback(plugin, "code=abc&state=valid-state", writer)
                mock_tok.assert_not_called()
            self.assertIn("403 Forbidden", writer.text())

    async def test_invalid_callback_keeps_server_and_state_alive(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            plugin._oauth_server = MagicMock()
            writer = _FakeWriter()
            await oauth_server._handle_oauth_callback(plugin, "code=abc&state=wrong", writer)
            self.assertIn("400 Bad Request", writer.text())
            self.assertEqual(plugin._oauth_state, "valid-state")
            plugin._oauth_server.close.assert_not_called()

    async def test_error_html_escaped_with_security_headers(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            writer = _FakeWriter()
            await oauth_server._send_http_response(plugin, writer, 400, "<script>alert(1)</script>")
            text = writer.text()
            self.assertIn("400 Bad Request", text)
            self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", text)
            self.assertNotIn("<script>alert(1)</script>", text)
            self.assertIn("Cache-Control: no-store", text)
            self.assertIn("X-Frame-Options: DENY", text)
            self.assertIn("X-Content-Type-Options: nosniff", text)
            self.assertIn("Content-Security-Policy: default-src 'none'", text)
            self.assertTrue(writer.waited)

    async def test_404_reason_phrase(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            writer = _FakeWriter()
            await oauth_server._send_http_response(plugin, writer, 404, "Not found")
            self.assertIn("404 Not Found", writer.text())

    async def test_auth_read_only_nonce_single_use(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            plugin._oauth_state = None
            plugin._settings = {"spotify_client_id": "orig-client-id"}
            writer = _FakeWriter()
            await oauth_server._handle_auth_redirect(
                plugin, "client_id=evil-client&nonce=session-nonce", writer
            )
            text = writer.text()
            self.assertIn("302 Found", text)
            self.assertIn("client_id=orig-client-id", text)
            self.assertNotIn("evil-client", text)
            self.assertEqual(plugin._settings["spotify_client_id"], "orig-client-id")
            self.assertIsNone(plugin._oauth_session_nonce)
            # Reused nonce is rejected.
            writer2 = _FakeWriter()
            await oauth_server._handle_auth_redirect(plugin, "nonce=session-nonce", writer2)
            self.assertIn("403 Forbidden", writer2.text())

    async def test_auth_missing_nonce_rejected_without_mutation(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            plugin._oauth_state = None
            writer = _FakeWriter()
            await oauth_server._handle_auth_redirect(plugin, "client_id=evil-client", writer)
            self.assertIn("403 Forbidden", writer.text())
            self.assertEqual(plugin._settings["spotify_client_id"], "orig-client-id")

    async def test_landing_page_has_nonce_and_no_client_id_input(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            writer = _FakeWriter()
            await oauth_server._send_landing_page(plugin, writer, "session-nonce")
            text = writer.text()
            self.assertIn('name="nonce"', text)
            self.assertIn("session-nonce", text)
            self.assertNotIn('name="client_id"', text)

    async def test_unified_token_lifecycle_lock(self):
        from py_modules.integrations.spotify.auth import _get_token_lifecycle_lock

        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            lock = _get_token_lifecycle_lock(plugin)
            self.assertIs(lock, _get_token_lifecycle_lock(plugin))
            self.assertIs(lock, oauth_server._get_profile_switch_lock(plugin))
            self.assertIs(lock, plugin._token_refresh_lock)
            # Logout serializes behind a held lifecycle lock.
            await lock.acquire()
            try:
                with patch(
                    "py_modules.integrations.spotify.oauth_server._save_settings"
                ):
                    task = asyncio.create_task(oauth_server.logout_spotify(plugin))
                    for _ in range(3):
                        await asyncio.sleep(0)
                    self.assertFalse(task.done())
            finally:
                lock.release()
            with patch("py_modules.integrations.spotify.oauth_server._save_settings"):
                res = await asyncio.wait_for(task, timeout=2)
            self.assertTrue(res["ok"])

    async def test_idle_timeout_is_five_minutes(self):
        self.assertEqual(oauth_server.OAUTH_IDLE_TIMEOUT_SECONDS, 300)


_VALID_CLIENT_ID = "0123456789abcdef0123456789abcdef"
_FORM_HEADERS = {"content-type": "application/x-www-form-urlencoded"}


class TestPendingClientIdGap47_02(unittest.IsolatedAsyncioTestCase):
    """Gap-fix 47-02: mobile client_id offer, Deck confirmation only."""

    def _plugin(self, tmpdir, client_id=""):
        plugin = _FakePlugin(ProfileManager(tmpdir))
        plugin._settings = {"spotify_client_id": client_id}
        plugin._oauth_state = None
        plugin._oauth_purpose = "login"
        plugin._oauth_client_id = None
        return plugin

    async def _offer(self, plugin, client_id=_VALID_CLIENT_ID, nonce="session-nonce"):
        writer = _FakeWriter()
        body = f"nonce={nonce}&client_id={client_id}".encode()
        await oauth_server._handle_pending_client_id(plugin, body, dict(_FORM_HEADERS), writer)
        return writer

    async def test_empty_nonce_offer_then_confirm_saves_and_auth_continues(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            writer = await self._offer(plugin, _VALID_CLIENT_ID.upper())
            self.assertIn("200 OK", writer.text())
            self.assertNotIn(_VALID_CLIENT_ID, writer.text())
            # Not persisted before Deck confirmation.
            self.assertEqual(plugin._settings["spotify_client_id"], "")
            with patch("py_modules.integrations.spotify.oauth_server._save_settings") as mock_save:
                res = await oauth_server.confirm_pending_client_id(plugin)
            self.assertTrue(res["ok"])
            mock_save.assert_called_once()
            self.assertEqual(plugin._settings["spotify_client_id"], _VALID_CLIENT_ID)
            self.assertIsNone(plugin._pending_client_id)
            # Same nonce now completes the read-only /auth redirect, once.
            auth_writer = _FakeWriter()
            await oauth_server._handle_auth_redirect(plugin, "nonce=session-nonce", auth_writer)
            self.assertIn("302 Found", auth_writer.text())
            self.assertIn(f"client_id={_VALID_CLIENT_ID}", auth_writer.text())
            self.assertIsNone(plugin._oauth_session_nonce)

    async def test_existing_client_id_refused_via_lan_and_confirm_race(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir, client_id="existing-client-id")
            writer = await self._offer(plugin)
            self.assertIn("409 Conflict", writer.text())
            self.assertIsNone(getattr(plugin, "_pending_client_id", None))
            self.assertEqual(plugin._settings["spotify_client_id"], "existing-client-id")
            # Race: offered while empty, configured meanwhile -> confirm refuses.
            plugin2 = self._plugin(tmpdir)
            await self._offer(plugin2)
            plugin2._settings["spotify_client_id"] = "set-via-settings"
            with patch("py_modules.integrations.spotify.oauth_server._save_settings") as mock_save:
                res = await oauth_server.confirm_pending_client_id(plugin2)
            self.assertFalse(res["ok"])
            self.assertEqual(res["error"], "client_id_already_configured")
            mock_save.assert_not_called()
            self.assertEqual(plugin2._settings["spotify_client_id"], "set-via-settings")
            self.assertIsNone(plugin2._pending_client_id)

    async def test_missing_wrong_and_used_nonce_refused(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            for nonce in ("", "wrong-nonce"):
                writer = await self._offer(plugin, nonce=nonce)
                self.assertIn("403 Forbidden", writer.text())
                self.assertIsNone(getattr(plugin, "_pending_client_id", None))
            # One offer per nonce: a second submit with the same nonce fails.
            await self._offer(plugin)
            writer = await self._offer(plugin, "fedcba9876543210fedcba9876543210")
            self.assertIn("409 Conflict", writer.text())
            self.assertEqual(plugin._pending_client_id, _VALID_CLIENT_ID)

    async def test_rejected_offer_not_saved_and_nonce_invalidated(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            await self._offer(plugin)
            with patch("py_modules.integrations.spotify.oauth_server._save_settings") as mock_save:
                res = await oauth_server.reject_pending_client_id(plugin)
            self.assertTrue(res["ok"])
            mock_save.assert_not_called()
            self.assertEqual(plugin._settings["spotify_client_id"], "")
            self.assertIsNone(plugin._pending_client_id)
            self.assertIsNone(plugin._oauth_session_nonce)
            writer = await self._offer(plugin)
            self.assertIn("403 Forbidden", writer.text())

    async def test_expired_pending_not_saved(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            await self._offer(plugin)
            plugin._pending_client_id_expires_at = 0.0
            status = await oauth_server.get_pending_client_id(plugin)
            self.assertFalse(status["pending"])
            with patch("py_modules.integrations.spotify.oauth_server._save_settings") as mock_save:
                res = await oauth_server.confirm_pending_client_id(plugin)
            self.assertFalse(res["ok"])
            mock_save.assert_not_called()
            self.assertEqual(plugin._settings["spotify_client_id"], "")
            self.assertIsNone(plugin._oauth_session_nonce)
            self.assertEqual(
                oauth_server.PENDING_CLIENT_ID_TTL_SECONDS,
                oauth_server.OAUTH_IDLE_TIMEOUT_SECONDS,
            )

    async def test_pending_does_not_leak_into_settings_logs_or_rpc(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            with patch.object(oauth_server.decky, "logger", MagicMock()) as mock_logger:
                writer = await self._offer(plugin)
                status = await oauth_server.get_pending_client_id(plugin)
            self.assertNotIn(_VALID_CLIENT_ID, str(plugin._settings))
            self.assertNotIn(_VALID_CLIENT_ID, writer.text())
            self.assertNotIn(_VALID_CLIENT_ID, str(mock_logger.method_calls))
            self.assertTrue(status["pending"])
            self.assertEqual(status["masked_client_id"], "0123…cdef")
            self.assertNotIn(_VALID_CLIENT_ID, str(status))
            self.assertGreater(status["expires_in_seconds"], 0)

    async def test_invalid_format_refused_and_attempts_lock_nonce(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            for bad in ("", "abc123", "z" * 32, _VALID_CLIENT_ID + "00", "0123456789abcdef0123456789abcdeg"):
                writer = await self._offer(plugin, bad)
                self.assertTrue(
                    "400 Bad Request" in writer.text() or "403 Forbidden" in writer.text(),
                    writer.text(),
                )
                self.assertIsNone(getattr(plugin, "_pending_client_id", None))
            # Five invalid attempts invalidate the nonce (prompt-spam rem).
            self.assertIsNone(plugin._oauth_session_nonce)
            writer = await self._offer(plugin)
            self.assertIn("403 Forbidden", writer.text())

    async def test_landing_page_offer_form_only_when_empty(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            writer = _FakeWriter()
            await oauth_server._send_landing_page(plugin, writer, "session-nonce")
            self.assertIn('action="/pending-client-id"', writer.text())
            self.assertIn('name="client_id"', writer.text())
            # Pending: waiting text + Continue, no second input.
            await self._offer(plugin)
            writer = _FakeWriter()
            await oauth_server._send_landing_page(plugin, writer, "session-nonce")
            self.assertIn("Confirm the Client ID on your", writer.text())
            self.assertNotIn('name="client_id"', writer.text())
            # Existing client_id: Continue only, never an offer form.
            plugin2 = self._plugin(tmpdir, client_id="existing-client-id")
            writer = _FakeWriter()
            await oauth_server._send_landing_page(plugin2, writer, "session-nonce")
            self.assertNotIn('name="client_id"', writer.text())
            self.assertIn('action="/auth"', writer.text())

    async def test_post_route_via_connection_handler_and_method_guards(self):
        class _Reader:
            def __init__(self, chunks):
                self._chunks = list(chunks)

            async def read(self, _n=4096):
                return self._chunks.pop(0) if self._chunks else b""

        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            body = f"nonce=session-nonce&client_id={_VALID_CLIENT_ID}".encode()
            raw = (
                b"POST /pending-client-id HTTP/1.1\r\nHost: deck\r\n"
                b"Content-Type: application/x-www-form-urlencoded\r\n"
                + f"Content-Length: {len(body)}\r\n\r\n".encode()
                + body
            )
            chunks = [raw[i : i + 16] for i in range(0, len(raw), 16)]
            writer = _FakeWriter()
            await oauth_server._handle_oauth_connection(plugin, _Reader(chunks), writer)
            self.assertIn("200 OK", writer.text())
            self.assertEqual(plugin._pending_client_id, _VALID_CLIENT_ID)
            self.assertEqual(plugin._settings["spotify_client_id"], "")
            # GET on the offer route and POST elsewhere are refused.
            for raw_req in (
                b"GET /pending-client-id?nonce=session-nonce HTTP/1.1\r\nHost: deck\r\n\r\n",
                b"POST /auth HTTP/1.1\r\nHost: deck\r\nContent-Length: 0\r\n\r\n",
            ):
                writer = _FakeWriter()
                await oauth_server._handle_oauth_connection(plugin, _Reader([raw_req]), writer)
                self.assertIn("405 Method Not Allowed", writer.text())
            # Oversized body is refused before parsing.
            raw_big = (
                b"POST /pending-client-id HTTP/1.1\r\nHost: deck\r\n"
                b"Content-Type: application/x-www-form-urlencoded\r\n"
                b"Content-Length: 2048\r\n\r\n"
            )
            writer = _FakeWriter()
            await oauth_server._handle_oauth_connection(plugin, _Reader([raw_big]), writer)
            self.assertIn("413", writer.text())

    async def test_confirm_and_reject_without_pending(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plugin = self._plugin(tmpdir)
            res = await oauth_server.confirm_pending_client_id(plugin)
            self.assertFalse(res["ok"])
            self.assertEqual(res["error"], "no_pending_client_id")
            status = await oauth_server.get_pending_client_id(plugin)
            self.assertEqual(status, {"ok": True, "pending": False, "masked_client_id": None, "expires_in_seconds": 0})


if __name__ == "__main__":
    unittest.main()
