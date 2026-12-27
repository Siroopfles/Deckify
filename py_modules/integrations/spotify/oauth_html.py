"""Pure HTML template and HTTP parse/response helpers for the OAuth loopback server."""

import asyncio
import contextlib
import html
import http
import re
import secrets
import time
import urllib.parse

OAUTH_MAX_HEADER_BYTES = 16384
OAUTH_READ_TIMEOUT_SECONDS = 10.0
PENDING_CLIENT_ID_MAX_BODY_BYTES = 1024
# Spotify client ids are 32 hex chars. Stricter than the Decky-RPC settings
# validation ([A-Za-z0-9]{1,64}) on purpose: the LAN offer path is the
# untrusted one, so it only accepts the exact issued format.
_CLIENT_ID_HEX_RE = re.compile(r"[0-9a-fA-F]{32}")


def _mask_client_id(value: str) -> str:
    return f"{value[:4]}…{value[-4:]}" if len(value) >= 8 else "…"


def _valid_session_nonce(self, nonce: str) -> bool:
    expected = getattr(self, "_oauth_session_nonce", None)
    return bool(
        isinstance(expected, str)
        and expected
        and isinstance(nonce, str)
        and nonce
        and secrets.compare_digest(nonce, expected)
    )


def _parse_request_head(header_blob: bytes) -> tuple[str, urllib.parse.ParseResult, dict[str, str]] | None:
    """Parse HTTP request line and headers into (method, parsed_url, headers) or None."""
    header_lines = header_blob.decode("utf-8", errors="replace").split("\r\n")
    parts = header_lines[0].split(" ")
    if len(parts) < 2:
        return None
    method = parts[0].upper()
    parsed = urllib.parse.urlparse(parts[1])
    headers: dict[str, str] = {}
    for line in header_lines[1:]:
        name, sep, value = line.partition(":")
        if sep:
            headers[name.strip().lower()] = value.strip()
    return method, parsed, headers


async def _read_request_body(self, reader, headers: dict, body_prefix: bytes, deadline: float, writer) -> bytes | None:
    """Read a bounded form body; sends the error response itself on failure."""
    raw_length = headers.get("content-length", "")
    try:
        content_length = int(raw_length)
    except (TypeError, ValueError):
        await self._send_http_response(writer, 411, "Length required")
        return None
    if content_length < 0 or content_length > PENDING_CLIENT_ID_MAX_BODY_BYTES:
        await self._send_http_response(writer, 413, "Request body too large")
        return None
    body = bytearray(body_prefix[:content_length])
    while len(body) < content_length:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("OAuth HTTP body read deadline exceeded")
        chunk = await asyncio.wait_for(reader.read(content_length - len(body)), timeout=remaining)
        if not chunk:
            break
        body.extend(chunk)
    if len(body) < content_length:
        await self._send_http_response(writer, 400, "Incomplete request body")
        return None
    return bytes(body)


def _continue_form_html(nonce: str, label: str = "Continue") -> str:
    return (
        '<form action="/auth" method="get" style="text-align:left">'
        f'<input name="nonce" type="hidden" value="{html.escape(nonce, quote=True)}">'
        '<button type="submit" style="width:100%;padding:14px;border:none;border-radius:24px;'
        'background:#1DB954;color:#fff;font-size:16px;font-weight:600;cursor:pointer">'
        f"{html.escape(label)}</button>"
        "</form>"
    )


def _pending_submitted_page_html(nonce: str) -> str:
    # Static text only: the offered value is never echoed back (XSS/leak).
    return (
        '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
        "<title>Deckify - Confirm on your Steam Deck</title></head>"
        '<body style="background:#121212;color:#fff;display:flex;justify-content:center;'
        'align-items:center;min-height:100vh;margin:0;font-family:-apple-system,sans-serif">'
        '<div style="text-align:center;padding:24px;max-width:400px">'
        '<h1 style="font-size:28px;margin-bottom:8px">Deckify</h1>'
        '<p style="color:#b3b3b3;margin-bottom:24px">Now confirm the Client ID on your '
        "Steam Deck. After confirming, tap Continue here to log in with Spotify.</p>"
        + _continue_form_html(nonce, "I confirmed on my Steam Deck - Continue")
        + "</div></body></html>"
    )


def _completion_page_html(heading: str) -> str:
    return (
        '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
        "<title>Deckify</title></head>"
        '<body style="background:#121212;color:#fff;display:flex;justify-content:center;'
        'align-items:center;min-height:100vh;margin:0;font-family:-apple-system,sans-serif">'
        '<div style="text-align:center">'
        f'<h2 style="color:#1DB954">{html.escape(heading)}</h2>'
        '<p style="color:#b3b3b3">You can close this page and return to your Steam Deck.</p>'
        "</div></body></html>"
    )


def _landing_page_html(client_id: str, has_pending: bool, nonce: str, redirect_uri: str) -> str:
    if client_id:
        action = _continue_form_html(nonce)
    elif has_pending:
        action = (
            '<p style="color:#e8b93e;font-size:14px">Confirm the Client ID on your '
            "Steam Deck first, then tap Continue.</p>"
            + _continue_form_html(nonce)
        )
    else:
        action = (
            '<form action="/pending-client-id" method="post" style="text-align:left">'
            f'<input name="nonce" type="hidden" value="{html.escape(nonce, quote=True)}">'
            '<label for="client_id" style="display:block;font-size:14px;color:#b3b3b3;'
            'margin-bottom:8px">Spotify Client ID</label>'
            '<input id="client_id" name="client_id" type="text" required maxlength="32" '
            'autocomplete="off" autocapitalize="none" spellcheck="false" '
            'placeholder="32-character Client ID" '
            'style="width:100%;box-sizing:border-box;padding:12px;border-radius:8px;'
            'border:1px solid #444;background:#1c1c1c;color:#fff;font-size:15px;margin-bottom:12px">'
            '<button type="submit" style="width:100%;padding:14px;border:none;border-radius:24px;'
            'background:#1DB954;color:#fff;font-size:16px;font-weight:600;cursor:pointer">'
            "Send to Steam Deck</button>"
            '<p style="color:#888;font-size:12px;margin:12px 0 0">Nothing is saved yet: '
            "you confirm this Client ID on your Steam Deck first.</p>"
            "</form>"
        )
    return (
        '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
        "<title>Deckify - Spotify Login</title></head>"
        '<body style="background:#121212;color:#fff;display:flex;justify-content:center;'
        'align-items:center;min-height:100vh;margin:0;font-family:-apple-system,sans-serif">'
        '<div style="text-align:center;padding:24px;max-width:400px">'
        '<h1 style="font-size:28px;margin-bottom:8px">Deckify</h1>'
        '<p style="color:#b3b3b3;margin-bottom:24px">Connect your Spotify account to your Steam Deck</p>'
        + action
        + '<p style="color:#666;font-size:12px;margin:16px 0 0">'
        "Redirect URI for your Spotify App settings:<br>"
        f'<code style="color:#999;word-break:break-all">{html.escape(redirect_uri)}</code></p>'
        '<p style="color:#666;font-size:11px;margin-top:24px">'
        'Create an app at <span style="color:#999">developer.spotify.com</span></p>'
        "</div></body></html>"
    )


def _build_redirect_header(auth_url: str) -> bytes:
    return (
        "HTTP/1.1 302 Found\r\n"
        f"Location: {auth_url}\r\n"
        "Cache-Control: no-store\r\n"
        "X-Frame-Options: DENY\r\n"
        "X-Content-Type-Options: nosniff\r\n"
        "Connection: close\r\n\r\n"
    ).encode("utf-8")


async def _read_http_head(reader, deadline: float, max_bytes: int = OAUTH_MAX_HEADER_BYTES) -> bytes | None:
    """Read HTTP request headers until CRLFCRLF; returns None if oversized."""
    buf = bytearray()
    while b"\r\n\r\n" not in buf:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("OAuth HTTP header read deadline exceeded")
        chunk = await asyncio.wait_for(reader.read(4096), timeout=remaining)
        if not chunk:
            break
        buf.extend(chunk)
        if len(buf) > max_bytes:
            return None
    return bytes(buf)


def _build_spotify_auth_url(
    base_url: str,
    *,
    client_id: str,
    redirect_uri: str,
    scope: str,
    challenge: str,
    state: str,
) -> str:
    params = urllib.parse.urlencode({
        "client_id": client_id,
        "response_type": "code",
        "redirect_uri": redirect_uri,
        "scope": scope,
        "code_challenge_method": "S256",
        "code_challenge": challenge,
        "state": state,
    })
    return f"{base_url}?{params}"


async def _close_writer(writer: asyncio.StreamWriter) -> None:
    writer.close()
    wait_closed = getattr(writer, "wait_closed", None)
    if callable(wait_closed):
        with contextlib.suppress(Exception):
            await wait_closed()


async def _send_html(self, writer: asyncio.StreamWriter, status: int, page_html: str):
    try:
        reason = http.HTTPStatus(status).phrase
    except ValueError:
        reason = "Unknown"
    encoded = page_html.encode("utf-8")
    header = (
        f"HTTP/1.1 {status} {reason}\r\n"
        "Content-Type: text/html; charset=utf-8\r\n"
        f"Content-Length: {len(encoded)}\r\n"
        "Cache-Control: no-store\r\n"
        "X-Frame-Options: DENY\r\n"
        "X-Content-Type-Options: nosniff\r\n"
        "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n"
        "Connection: close\r\n\r\n"
    )
    writer.write(header.encode("utf-8") + encoded)
    await writer.drain()
    await _close_writer(writer)


async def _send_http_response(self, writer: asyncio.StreamWriter, status: int, body: str):
    page_html = f"<html><body><h2>{html.escape(str(body), quote=True)}</h2></body></html>"
    await self._send_html(writer, status, page_html)
