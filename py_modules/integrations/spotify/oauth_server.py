"""Spotify OAuth 2.0 PKCE local HTTPS server and token lifecycle handlers."""

import asyncio
from html import escape
import json
import re
import secrets
import ssl
import sys
import time
import urllib.parse

from py_modules.core.config import (
    CURRENT_SCOPES_VERSION,
    OAUTH_SERVER_PORT,
    SPOTIFY_AUTH_URL,
    SPOTIFY_SCOPES,
    _save_settings,
)
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.domains.audio.device import _ensure_ssl_cert, _get_mdns_host
from py_modules.integrations.spotify.auth import (
    _generate_pkce_pair,
    _spotify_token_request,
)
from py_modules.integrations.spotify.client import _spotify_api_request


OAUTH_TIMEOUT_SECONDS = 240


def _m(name: str, default):
    mod = sys.modules.get("main")
    return getattr(mod, name, default) if mod is not None else default


async def start_oauth(self, mode: str = "local") -> dict:
    if mode not in ("local", "qr"):
        return {"ok": False, "error": f"Invalid OAuth mode: {mode}"}

    await self._stop_oauth_server()

    ssl_ctx, ssl_err = _m("_ensure_ssl_cert", _ensure_ssl_cert)()
    if not ssl_ctx:
        return {"ok": False, "error": f"Failed to create SSL certificate: {ssl_err}"}

    if mode == "local":
        host = "127.0.0.1"
        base_url = f"https://127.0.0.1:{OAUTH_SERVER_PORT}"
    else:
        host = "0.0.0.0"  # nosec B104 - intentional LAN bind only during time-bounded mobile QR OAuth session
        mdns_host = _get_mdns_host()
        base_url = f"https://{mdns_host}:{OAUTH_SERVER_PORT}"

    self._oauth_redirect_uri = f"{base_url}/callback"

    try:
        self._oauth_server = await asyncio.start_server(
            self._handle_oauth_connection, host, OAUTH_SERVER_PORT,
            ssl=ssl_ctx,
        )
    except OSError as e:
        return {"ok": False, "error": f"Cannot start OAuth server: {e}"}

    self._oauth_timeout_task = asyncio.create_task(self._auto_shutdown_after_timeout())
    decky.logger.info("OAuth started (mode=%s), landing URL: %s", mode, base_url)
    return {"ok": True, "landing_url": base_url}

async def get_auth_status(self) -> dict:
    if self._access_token and self._refresh_token:
        saved_version = self._settings.get("scopes_version", 0)
        needs_reauth = saved_version < CURRENT_SCOPES_VERSION
        return {"authenticated": True, "needs_reauth": needs_reauth}
    return {"authenticated": False, "needs_reauth": False}

async def logout_spotify(self) -> dict:
    await self._stop_api_poll()
    self._access_token = None
    self._refresh_token = None
    self._token_expires_at = 0
    self._poll_play_state = None
    self._poll_track_id = None
    self._poll_volume = None
    self._active_device = None
    self._settings["spotify_client_id"] = ""
    for key in ("access_token", "refresh_token", "token_expires_at"):
        self._settings.pop(key, None)
    _m("_save_settings", _save_settings)(self._settings)
    decky.logger.info("Spotify logged out, tokens and client_id cleared")
    return {"ok": True}


# ── Internal helpers ───────────────────────────────────────


async def _handle_oauth_connection(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
    try:
        data = await asyncio.wait_for(reader.read(4096), timeout=10)
        if not data:
            writer.close()
            return

        request_line = data.decode("utf-8", errors="replace").split("\r\n")[0]
        parts = request_line.split(" ")
        if len(parts) < 2:
            await self._send_http_response(writer, 400, "Bad request")
            return

        path = parts[1]
        parsed = urllib.parse.urlparse(path)

        # Ignore favicon and other irrelevant requests
        if parsed.path == "/favicon.ico":
            await self._send_http_response(writer, 404, "Not found")
            return

        if parsed.path == "/callback":
            await self._handle_oauth_callback(parsed.query, writer)
        elif parsed.path == "/auth":
            await self._handle_auth_redirect(parsed.query, writer)
        else:
            await self._send_landing_page(writer)
    except asyncio.TimeoutError:
        decky.logger.debug("OAuth connection timed out (no data received)")
        try:
            writer.close()
        except Exception:
            pass
    except Exception as e:
        decky.logger.error("OAuth connection error [%s]: %s", type(e).__name__, e)
        try:
            await self._send_http_response(writer, 500, f"Error: {e}")
        except Exception:
            pass

async def _handle_oauth_callback(self, query: str, writer: asyncio.StreamWriter):
    try:
        qs = urllib.parse.parse_qs(query)
        code = qs.get("code", [None])[0]
        if not code:
            await self._send_http_response(writer, 400, "Missing code parameter.")
            return
        if self._oauth_state is not None:
            req_state = qs.get("state", [""])[0]
            if not req_state or not secrets.compare_digest(req_state, self._oauth_state):
                await self._send_http_response(writer, 400, "Invalid OAuth state parameter.")
                return
            self._oauth_state = None

        client_id = self._settings.get("spotify_client_id", "").strip()
        token_data = await _m("_exec", _exec)(_spotify_token_request, {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": self._oauth_redirect_uri,
            "client_id": client_id,
            "code_verifier": self._pkce_verifier,
        })

        self._access_token = token_data["access_token"]
        self._refresh_token = token_data.get("refresh_token")
        self._token_expires_at = _m("time", time).time() + token_data.get("expires_in", 3600) - 60
        self._token_retry_at = 0
        self._settings["access_token"] = self._access_token
        self._settings["refresh_token"] = self._refresh_token
        self._settings["token_expires_at"] = self._token_expires_at
        self._settings["scopes_version"] = CURRENT_SCOPES_VERSION
        _m("_save_settings", _save_settings)(self._settings)

        html = (
            '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<title>Deckify</title></head>'
            '<body style="background:#121212;color:#fff;display:flex;justify-content:center;'
            'align-items:center;min-height:100vh;margin:0;font-family:-apple-system,sans-serif">'
            '<div style="text-align:center">'
            '<h2 style="color:#1DB954">Authorization Successful</h2>'
            '<p style="color:#b3b3b3">You can close this page and return to your Steam Deck.</p>'
            '</div></body></html>'
        )
        await self._send_html(writer, 200, html)
        self._start_api_poll()
        await decky.emit("oauth_complete", {"authenticated": True})
        decky.logger.info("OAuth complete, tokens saved")
    except Exception as e:
        decky.logger.error("OAuth callback error: %s", e)
        await self._send_http_response(writer, 500, f"Error: {e}")
    finally:
        await self._stop_oauth_server()

async def _send_landing_page(self, writer: asyncio.StreamWriter):
    client_id = self._settings.get("spotify_client_id", "").strip()
    redirect_uri = self._oauth_redirect_uri or ""
    html = (
        '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>Deckify - Spotify Login</title></head>'
        '<body style="background:#121212;color:#fff;display:flex;justify-content:center;'
        'align-items:center;min-height:100vh;margin:0;font-family:-apple-system,sans-serif">'
        '<div style="text-align:center;padding:24px;max-width:400px">'
        '<h1 style="font-size:28px;margin-bottom:8px">Deckify</h1>'
        '<p style="color:#b3b3b3;margin-bottom:24px">Connect your Spotify account to your Steam Deck</p>'
        '<form action="/auth" method="get" style="text-align:left">'
        '<label style="display:block;color:#b3b3b3;font-size:14px;margin-bottom:6px">Spotify Client ID</label>'
        f'<input name="client_id" type="text" required value="{escape(client_id, quote=True)}"'
        ' placeholder="e.g. a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4"'
        ' style="width:100%;padding:12px;border:1px solid #333;border-radius:8px;'
        'background:#1a1a1a;color:#fff;font-size:14px;box-sizing:border-box;margin-bottom:16px">'
        '<p style="color:#666;font-size:12px;margin:0 0 16px">'
        'Redirect URI for your Spotify App settings:<br>'
        f'<code style="color:#999;word-break:break-all">{escape(redirect_uri)}</code></p>'
        '<button type="submit" style="width:100%;padding:14px;border:none;border-radius:24px;'
        'background:#1DB954;color:#fff;font-size:16px;font-weight:600;cursor:pointer">Continue</button>'
        '</form>'
        '<p style="color:#666;font-size:11px;margin-top:24px">'
        'Create an app at <span style="color:#999">developer.spotify.com</span></p>'
        '</div></body></html>'
    )
    await self._send_html(writer, 200, html)

async def _handle_auth_redirect(self, query: str, writer: asyncio.StreamWriter):
    qs = urllib.parse.parse_qs(query)
    client_id = (qs.get("client_id", [""])[0]).strip()
    if not client_id or not re.fullmatch(r"[A-Za-z0-9_-]{4,64}", client_id):
        await self._send_http_response(writer, 400, "Missing client_id")
        return
    if self._oauth_state is not None:
        await self._send_http_response(writer, 409, "OAuth flow already in progress")
        return
    self._settings["spotify_client_id"] = client_id
    _m("_save_settings", _save_settings)(self._settings)
    decky.logger.info("Client ID saved from web form")
    await self._redirect_to_spotify(client_id, writer)

async def _redirect_to_spotify(self, client_id: str, writer: asyncio.StreamWriter):
    verifier, challenge = _generate_pkce_pair()
    state = secrets.token_urlsafe(24)
    self._pkce_verifier = verifier
    self._oauth_state = state
    params = urllib.parse.urlencode({
        "client_id": client_id,
        "response_type": "code",
        "redirect_uri": self._oauth_redirect_uri,
        "scope": SPOTIFY_SCOPES,
        "code_challenge_method": "S256",
        "code_challenge": challenge,
        "state": state,
    })
    auth_url = f"{SPOTIFY_AUTH_URL}?{params}"
    header = f"HTTP/1.1 302 Found\r\nLocation: {auth_url}\r\nConnection: close\r\n\r\n"
    writer.write(header.encode("utf-8"))
    await writer.drain()
    writer.close()

async def _send_html(self, writer: asyncio.StreamWriter, status: int, html: str):
    reason = {200: "OK", 400: "Bad Request", 500: "Internal Server Error"}.get(status, "OK")
    encoded = html.encode("utf-8")
    header = (
        f"HTTP/1.1 {status} {reason}\r\n"
        f"Content-Type: text/html; charset=utf-8\r\n"
        f"Content-Length: {len(encoded)}\r\n"
        f"Connection: close\r\n\r\n"
    )
    writer.write(header.encode("utf-8") + encoded)
    await writer.drain()
    writer.close()

async def _send_http_response(self, writer: asyncio.StreamWriter, status: int, body: str):
    html = f"<html><body><h2>{body}</h2></body></html>"
    await self._send_html(writer, status, html)

async def _auto_shutdown_after_timeout(self):
    try:
        await asyncio.sleep(OAUTH_TIMEOUT_SECONDS)
        decky.logger.info("OAuth session timed out after %ds; stopping server", OAUTH_TIMEOUT_SECONDS)
        await self._stop_oauth_server()
    except asyncio.CancelledError:
        pass


async def _stop_oauth_server(self):
    timeout_task = getattr(self, "_oauth_timeout_task", None)
    if timeout_task is not None:
        if timeout_task is not asyncio.current_task() and not timeout_task.done():
            timeout_task.cancel()
            try:
                await timeout_task
            except asyncio.CancelledError:
                pass
        self._oauth_timeout_task = None
    if self._oauth_server:
        self._oauth_server.close()
        await self._oauth_server.wait_closed()
        self._oauth_server = None
        decky.logger.info("OAuth callback server stopped")
    self._oauth_state = None
    self._pkce_verifier = None

async def _ensure_token(self) -> str | None:
    if not self._access_token:
        return None
    if _m("time", time).time() < self._token_expires_at:
        return self._access_token
    if not self._refresh_token:
        return None
    async with self._token_refresh_lock:
        # Double-check after acquiring lock — another coroutine may have refreshed
        if _m("time", time).time() < self._token_expires_at:
            return self._access_token
        if not self._refresh_token or _m("time", time).monotonic() < self._token_retry_at:
            return None
        try:
            client_id = self._settings.get("spotify_client_id", "").strip()
            token_data = await _m("_exec", _exec)(_spotify_token_request, {
                "grant_type": "refresh_token",
                "refresh_token": self._refresh_token,
                "client_id": client_id,
            })
            self._access_token = token_data["access_token"]
            if "refresh_token" in token_data:
                self._refresh_token = token_data["refresh_token"]
            self._token_expires_at = _m("time", time).time() + token_data.get("expires_in", 3600) - 60
            self._settings["access_token"] = self._access_token
            self._settings["refresh_token"] = self._refresh_token
            self._settings["token_expires_at"] = self._token_expires_at
            _m("_save_settings", _save_settings)(self._settings)
            decky.logger.info("Token refreshed successfully")
            return self._access_token
        except urllib.error.HTTPError as e:
            self._token_retry_at = _m("time", time).monotonic() + 30
            try:
                error = json.loads(e.read()).get("error")
            except (ValueError, AttributeError, OSError):
                error = None
            if e.code in (400, 401) and error in ("invalid_grant", "invalid_client"):
                self._access_token = None
                self._refresh_token = None
                self._token_expires_at = 0
                for key in ("access_token", "refresh_token", "token_expires_at"):
                    self._settings.pop(key, None)
                _m("_save_settings", _save_settings)(self._settings)
                decky.logger.warning("Spotify authorization expired (%s); reconnect required", error)
                await decky.emit("auth_expired")
            else:
                decky.logger.error("Token refresh failed: HTTP %s; retrying in 30s", e.code)
            return None
        except Exception as e:
            self._token_retry_at = _m("time", time).monotonic() + 30
            decky.logger.error("Token refresh failed: %s", e)
            return None

