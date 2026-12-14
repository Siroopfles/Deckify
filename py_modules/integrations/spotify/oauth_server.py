"""Spotify OAuth 2.0 PKCE local HTTPS server and token lifecycle handlers."""

import asyncio
import contextlib
import json
import re
import secrets
import sys
import time
import urllib.parse
from collections import OrderedDict
from html import escape
from typing import Any

from py_modules.core.config import (
    CURRENT_SCOPES_VERSION,
    OAUTH_SERVER_PORT,
    SPOTIFY_AUTH_URL,
    SPOTIFY_SCOPES,
    _save_settings,
)
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.storage import get_active_storage
from py_modules.core.supervisor import spawn_supervised
from py_modules.domains.audio.device import _ensure_ssl_cert, _get_mdns_host
from py_modules.domains.playback.fsm import get_playback_fsm
from py_modules.integrations.spotify.auth import (
    _generate_pkce_pair,
    _spotify_token_request,
)
from py_modules.integrations.spotify.client import _spotify_api_request

OAUTH_TIMEOUT_SECONDS = 240
OAUTH_MAX_HEADER_BYTES = 16384
OAUTH_READ_TIMEOUT_SECONDS = 10.0


def _m(name: str, default, plugin_or_ctx=None):
    from py_modules.core.app_context import resolve_dep

    return resolve_dep(name, default, plugin_or_ctx)


async def start_oauth(self, mode: str = "local", purpose: str = "login") -> dict:
    if mode not in ("local", "qr"):
        return {"ok": False, "error": f"Invalid OAuth mode: {mode}"}
    if purpose not in ("login", "add_account"):
        return {"ok": False, "error": f"Invalid OAuth purpose: {purpose}"}

    await self._stop_oauth_server()
    self._oauth_purpose = purpose
    self._oauth_client_id = None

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

    self._oauth_timeout_task = spawn_supervised(
        self,
        "oauth_auto_shutdown",
        self._auto_shutdown_after_timeout,
    )
    decky.logger.info("OAuth started (mode=%s, purpose=%s), landing URL: %s", mode, purpose, base_url)
    return {"ok": True, "landing_url": base_url, "purpose": purpose}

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
        deadline = time.monotonic() + OAUTH_READ_TIMEOUT_SECONDS
        buf = bytearray()
        while b"\r\n\r\n" not in buf:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("OAuth HTTP header read deadline exceeded")
            chunk = await asyncio.wait_for(reader.read(4096), timeout=remaining)
            if not chunk:
                break
            buf.extend(chunk)
            if len(buf) > OAUTH_MAX_HEADER_BYTES:
                await self._send_http_response(writer, 431, "Request Header Fields Too Large")
                return
        data = bytes(buf)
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
    except TimeoutError:
        decky.logger.debug("OAuth connection timed out (no data received)")
        with contextlib.suppress(Exception):
            writer.close()
    except Exception as e:
        decky.logger.error("OAuth connection error [%s]: %s", type(e).__name__, e)
        with contextlib.suppress(Exception):
            await self._send_http_response(writer, 500, f"Error: {e}")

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

        purpose = getattr(self, "_oauth_purpose", "login")
        client_id = (
            (getattr(self, "_oauth_client_id", None) if purpose == "add_account" else None)
            or self._settings.get("spotify_client_id", "")
        ).strip()
        token_data = await _m("_exec", _exec)(_spotify_token_request, {
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": self._oauth_redirect_uri,
            "client_id": client_id,
            "code_verifier": self._pkce_verifier,
        })

        if purpose == "add_account":
            candidate_access = str(token_data.get("access_token") or "").strip()
            if not candidate_access:
                await self._send_http_response(writer, 500, "Spotify did not return an access token.")
                return
            try:
                me = await _m("_exec", _exec)(
                    _m("_spotify_api_request", _spotify_api_request),
                    "me",
                    candidate_access,
                    "GET",
                )
            except Exception as me_err:
                decky.logger.warning("add_account /v1/me lookup failed: %s", me_err)
                await self._send_http_response(writer, 502, "Failed to verify Spotify account profile.")
                return
            if not isinstance(me, dict) or not str(me.get("id") or "").strip():
                await self._send_http_response(writer, 502, "Spotify returned an invalid account profile.")
                return

            pm = getattr(self, "_profiles_manager", None)
            if pm is None:
                await self._send_http_response(writer, 500, "Profile manager is unavailable.")
                return

            spotify_user_id = str(me["id"]).strip()
            display_name = str(me.get("display_name") or "").strip()
            images = me.get("images") or []
            avatar_url = (
                str(images[0].get("url") or "").strip()
                if isinstance(images, list) and images and isinstance(images[0], dict)
                else ""
            )
            now_ts = _m("time", time).time()
            candidate_tokens = {
                "access_token": candidate_access,
                "refresh_token": token_data.get("refresh_token"),
                "token_expires_at": now_ts + token_data.get("expires_in", 3600) - 60,
                "spotify_client_id": client_id,
                "scopes_version": CURRENT_SCOPES_VERSION,
            }
            upsert_res = pm.upsert_profile(
                spotify_user_id=spotify_user_id,
                tokens=candidate_tokens,
                display_name=display_name,
                avatar_url=avatar_url,
                spotify_client_id=client_id,
                scopes_version=CURRENT_SCOPES_VERSION,
                make_active=False,
            )
            if not upsert_res.get("ok"):
                err_code = upsert_res.get("error") or "upsert_failed"
                msg = (
                    "Maximum of 5 Spotify profiles reached. Remove an existing profile first."
                    if err_code == "max_profiles_reached"
                    else f"Could not save Spotify profile: {err_code}"
                )
                await self._send_http_response(writer, 400, msg)
                return

            html = (
                '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
                '<title>Deckify</title></head>'
                '<body style="background:#121212;color:#fff;display:flex;justify-content:center;'
                'align-items:center;min-height:100vh;margin:0;font-family:-apple-system,sans-serif">'
                '<div style="text-align:center">'
                '<h2 style="color:#1DB954">Account Added</h2>'
                '<p style="color:#b3b3b3">You can close this page and return to your Steam Deck.</p>'
                '</div></body></html>'
            )
            await self._send_html(writer, 200, html)
            await decky.emit(
                "profiles_changed",
                {
                    "active_profile_id": pm.get_active_profile_id(),
                    "profiles": pm.list_profiles(),
                    "added_profile_id": upsert_res.get("profile_id"),
                    "created": bool(upsert_res.get("created")),
                },
            )
            decky.logger.info(
                "OAuth add_account complete (profile_id=%s, created=%s)",
                upsert_res.get("profile_id"),
                bool(upsert_res.get("created")),
            )
            return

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
    if getattr(self, "_oauth_purpose", "login") == "add_account":
        self._oauth_client_id = client_id
    else:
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
            with contextlib.suppress(asyncio.CancelledError):
                await timeout_task
        self._oauth_timeout_task = None
    if self._oauth_server:
        self._oauth_server.close()
        await self._oauth_server.wait_closed()
        self._oauth_server = None
        decky.logger.info("OAuth callback server stopped")
    self._oauth_state = None
    self._pkce_verifier = None
    self._oauth_purpose = "login"
    self._oauth_client_id = None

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
            pm = getattr(self, "_profiles_manager", None)
            if pm is not None:
                active_id = pm.get_active_profile_id()
                if active_id:
                    try:
                        existing = pm.get_tokens(active_id)
                        updated = dict(existing) if isinstance(existing, dict) else {}
                        updated.update({
                            "access_token": self._access_token,
                            "refresh_token": self._refresh_token,
                            "token_expires_at": self._token_expires_at,
                        })
                        pm.save_tokens(active_id, updated)
                    except Exception as pm_err:
                        decky.logger.warning(
                            "Failed to persist refreshed tokens to profile %s: %s",
                            active_id,
                            pm_err,
                        )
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
                pm = getattr(self, "_profiles_manager", None)
                if pm is not None:
                    active_id = pm.get_active_profile_id()
                    if active_id:
                        try:
                            existing = pm.get_tokens(active_id)
                            cleared = dict(existing) if isinstance(existing, dict) else {}
                            cleared.update({
                                "access_token": "",
                                "refresh_token": "",
                                "token_expires_at": 0,
                            })
                            pm.save_tokens(active_id, cleared)
                        except Exception as pm_err:
                            decky.logger.warning(
                                "Failed to clear expired tokens on profile %s: %s",
                                active_id,
                                pm_err,
                            )
                decky.logger.warning("Spotify authorization expired (%s); reconnect required", error)
                await decky.emit("auth_expired")
            else:
                decky.logger.error("Token refresh failed: HTTP %s; retrying in 30s", e.code)
            return None
        except Exception as e:
            self._token_retry_at = _m("time", time).monotonic() + 30
            decky.logger.error("Token refresh failed: %s", e)
            return None


def _get_profile_switch_lock(plugin: Any) -> asyncio.Lock:
    lock = getattr(plugin, "_profile_switch_lock", None)
    if not isinstance(lock, asyncio.Lock):
        lock = asyncio.Lock()
        plugin._profile_switch_lock = lock
    return lock


async def switch_active_profile(plugin: Any, profile_id: str) -> dict[str, Any]:
    """Safely switch active Spotify profile under an asyncio.Lock without killing librespot (D-23, D-25)."""
    lock = _get_profile_switch_lock(plugin)
    async with lock:
        pm = getattr(plugin, "_profiles_manager", None)
        if pm is None:
            return {"ok": False, "error": "Profile manager unavailable"}

        try:
            target_tokens = pm.get_tokens(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}

        # Verify profile exists before mutating playback or caches
        profiles = pm.list_profiles()
        target_public = next((p for p in profiles if p.get("profile_id") == profile_id), None)
        if target_public is None:
            return {"ok": False, "error": "not_found"}

        # 1. Pause active Spotify playback best-effort
        if getattr(plugin, "_poll_play_state", None) == "playing":
            try:
                from py_modules.domains.playback import controls as playback_controls

                await playback_controls.control_playback(plugin, "pause")
            except Exception as exc:
                decky.logger.debug("switch_active_profile pause failed: %s", exc)

        # 2. Flush coalesced SQLite writes before changing profile namespace
        storage = getattr(plugin, "_storage", None) or get_active_storage()
        if storage is not None and hasattr(storage, "flush_all_coalesced"):
            with contextlib.suppress(Exception):
                storage.flush_all_coalesced(reason="profile_switch")

        # 3. Clear per-profile in-memory caches
        plugin._liked_cache = OrderedDict()
        plugin._is_liked = False
        plugin._poll_play_state = None
        plugin._poll_track_id = None
        plugin._poll_progress_ms = 0
        plugin._poll_duration_ms = 0
        plugin._track_meta = None
        plugin._context_uri = ""
        plugin._active_device = None
        plugin._last_event = None

        # 4. Activate profile in ProfileManager and swap active token state
        set_res = pm.set_active_profile(profile_id)
        if not set_res.get("ok"):
            return set_res

        plugin._access_token = target_tokens.get("access_token")
        plugin._refresh_token = target_tokens.get("refresh_token")
        plugin._token_expires_at = float(target_tokens.get("token_expires_at") or 0)
        plugin._token_retry_at = 0
        settings = getattr(plugin, "_settings", None)
        if isinstance(settings, dict):
            profile_client_id = str(
                target_tokens.get("spotify_client_id") or target_public.get("spotify_client_id") or ""
            ).strip()
            if profile_client_id:
                settings["spotify_client_id"] = profile_client_id

        # 5. Update SQLite active profile namespace
        if storage is not None and hasattr(storage, "set_active_profile_id"):
            with contextlib.suppress(Exception):
                storage.set_active_profile_id(profile_id)

        # 6. Reset PlaybackStateMachine to idle WITHOUT hard-killing librespot/spotify_client
        fsm = get_playback_fsm(plugin)
        if fsm is not None:
            audio_backend = (
                (settings or {}).get("audio_backend", "librespot")
                if isinstance(settings, dict)
                else "librespot"
            )
            fsm.apply_event(
                source="system",
                state="idle",
                position_ms=0,
                duration_ms=0,
                audio_backend=audio_backend,
            )

        updated_profiles = pm.list_profiles()
        public_profile = next((p for p in updated_profiles if p.get("profile_id") == profile_id), target_public)
        await decky.emit(
            "profiles_changed",
            {
                "active_profile_id": profile_id,
                "profiles": updated_profiles,
                "switched": True,
            },
        )
        decky.logger.info("Switched active Spotify profile to %s", profile_id)
        return {
            "ok": True,
            "active_profile_id": profile_id,
            "profile": public_profile,
        }


async def handle_active_steam_user(plugin: Any, steam_id64: str) -> dict[str, Any]:
    """Auto-switch to the Spotify profile linked to steam_id64 if different from active (D-28)."""
    pm = getattr(plugin, "_profiles_manager", None)
    if pm is None or not isinstance(steam_id64, str) or not steam_id64.strip():
        return {"ok": True, "switched": False, "reason": "unlinked"}
    clean_id = steam_id64.strip()
    target = pm.find_profile_by_steam_id(clean_id)
    if target is None:
        return {"ok": True, "switched": False, "reason": "unlinked"}
    target_pid = target["profile_id"]
    if target_pid == pm.get_active_profile_id():
        return {"ok": True, "switched": False, "reason": "already_active", "profile_id": target_pid}
    res = await switch_active_profile(plugin, target_pid)
    return {
        **res,
        "switched": bool(res.get("ok")),
        "steam_id64": clean_id,
    }

