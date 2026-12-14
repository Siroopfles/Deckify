"""Pure-stdlib Home Assistant HTTP Webhook & MQTT 3.1.1 QoS 0 event emitter (ECO-05)."""
from __future__ import annotations

import asyncio
import contextlib
import ipaddress
import json
import os
import socket
import struct
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from py_modules.core.atomic_io import atomic_write_json
from py_modules.core.config import decky
from py_modules.core.supervisor import spawn_supervised

ALLOWED_EVENT_TYPES = frozenset(
    {
        "play",
        "pause",
        "stop",
        "track_change",
        "volume_change",
        "game_start",
        "game_stop",
        "test",
    }
)
HA_SECRETS_FILENAME = "ha_secrets.json"
DEFAULT_VOLUME_DEBOUNCE_SEC = 0.4
DEFAULT_MQTT_TOPIC = "deckify/events"
DEFAULT_MQTT_PORT = 1883
_REDACTED_DATA_KEYS = frozenset({"title", "artist", "album", "game_name"})
_MAX_MQTT_REMAINING_LENGTH = 268_435_455


def is_local_or_lan_host(host: str) -> bool:
    """Return True if host is localhost, .local mDNS, loopback, RFC1918 private, or link-local."""
    if not isinstance(host, str):
        return False
    h = host.strip().lower().strip("[]")
    if not h:
        return False
    if h in ("localhost", "127.0.0.1", "::1") or h.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(h)
        return bool(ip.is_loopback or ip.is_private or ip.is_link_local)
    except ValueError:
        return False


def validate_webhook_url(url: str, allow_non_local: bool = False) -> str:
    """Validate an HTTP(S) webhook URL, enforcing localhost/LAN scope by default."""
    if not isinstance(url, str):
        raise ValueError("Webhook URL must be a string")
    cleaned = url.strip()
    if not cleaned:
        raise ValueError("Webhook URL must not be empty")
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Webhook URL must use http:// or https://")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("Webhook URL must not contain embedded credentials")
    if not parsed.hostname:
        raise ValueError("Webhook URL must include a valid hostname")
    if not allow_non_local and not is_local_or_lan_host(parsed.hostname):
        raise ValueError(
            "Webhook target host is not local/RFC1918 (enable Allow Non-Local to override)"
        )
    return cleaned


def validate_mqtt_target(
    host: str,
    port: int = DEFAULT_MQTT_PORT,
    allow_non_local: bool = False,
) -> tuple[str, int]:
    """Validate an MQTT broker host and TCP port, enforcing localhost/LAN scope by default."""
    if not isinstance(host, str):
        raise ValueError("MQTT host must be a string")
    cleaned_host = host.strip()
    if not cleaned_host:
        raise ValueError("MQTT host must not be empty")
    if isinstance(port, bool) or not isinstance(port, int) or not (1 <= port <= 65535):
        raise ValueError(f"MQTT port out of range (1..65535): {port!r}")
    if not allow_non_local and not is_local_or_lan_host(cleaned_host):
        raise ValueError(
            "MQTT broker host is not local/RFC1918 (enable Allow Non-Local to override)"
        )
    return cleaned_host, port


def encode_remaining_length(length: int) -> bytes:
    """Encode an MQTT 3.1.1 variable-byte Remaining Length integer."""
    if isinstance(length, bool) or not isinstance(length, int):
        raise ValueError("Remaining length must be an integer")
    if length < 0 or length > _MAX_MQTT_REMAINING_LENGTH:
        raise ValueError(f"Remaining length out of range: {length}")
    encoded = bytearray()
    x = length
    while True:
        byte = x % 128
        x //= 128
        if x > 0:
            byte |= 0x80
        encoded.append(byte)
        if x == 0:
            break
    return bytes(encoded)


def _encode_mqtt_utf8(text: str) -> bytes:
    """Encode an MQTT UTF-8 string with a 2-byte big-endian length prefix."""
    raw = text.encode("utf-8")
    if len(raw) > 65535:
        raise ValueError("MQTT UTF-8 string exceeds 65535 bytes")
    return struct.pack("!H", len(raw)) + raw


def build_mqtt_connect_packet(
    client_id: str,
    username: str = "",
    password: str = "",
    keepalive: int = 30,
) -> bytes:
    """Build an MQTT 3.1.1 CONNECT packet (protocol level 4, clean session)."""
    if isinstance(keepalive, bool) or not isinstance(keepalive, int) or not (0 <= keepalive <= 65535):
        raise ValueError(f"Invalid MQTT keepalive: {keepalive!r}")
    connect_flags = 0x02  # Clean Session
    payload = bytearray(_encode_mqtt_utf8(client_id))
    if username:
        connect_flags |= 0x80
        payload.extend(_encode_mqtt_utf8(username))
        if password:
            connect_flags |= 0x40
            payload.extend(_encode_mqtt_utf8(password))
    variable_header = _encode_mqtt_utf8("MQTT") + bytes([0x04, connect_flags]) + struct.pack("!H", keepalive)
    body = variable_header + bytes(payload)
    return bytes([0x10]) + encode_remaining_length(len(body)) + body


def build_mqtt_publish_packet(topic: str, payload: bytes) -> bytes:
    """Build an MQTT 3.1.1 QoS 0 PUBLISH packet."""
    if not isinstance(topic, str) or not topic:
        raise ValueError("MQTT topic must be a non-empty string")
    if not isinstance(payload, (bytes, bytearray)):
        raise ValueError("MQTT payload must be bytes")
    body = _encode_mqtt_utf8(topic) + bytes(payload)
    return bytes([0x30]) + encode_remaining_length(len(body)) + body


def build_mqtt_disconnect_packet() -> bytes:
    """Build an MQTT 3.1.1 DISCONNECT packet."""
    return b"\xe0\x00"


def _recv_exact(sock: socket.socket, n: int) -> bytes:
    """Read exactly n bytes from a socket or raise ConnectionError on EOF."""
    chunks = bytearray()
    while len(chunks) < n:
        chunk = sock.recv(n - len(chunks))
        if not chunk:
            raise ConnectionError("MQTT broker closed connection before CONNACK")
        chunks.extend(chunk)
    return bytes(chunks)


class HomeAssistantEmitter:
    """Pure-stdlib Home Assistant event dispatcher with RFC1918 guard, debounce, and 0o600 secrets."""

    def __init__(
        self,
        secrets_path: str | None = None,
        debounce_sec: float = DEFAULT_VOLUME_DEBOUNCE_SEC,
    ) -> None:
        self._secrets_path = secrets_path or os.path.join(
            decky.DECKY_PLUGIN_SETTINGS_DIR, HA_SECRETS_FILENAME
        )
        self._debounce_sec = max(0.0, float(debounce_sec))
        self._volume_debounce_task: asyncio.Task[Any] | None = None
        self._pending_volume_payload: tuple[dict[str, Any], dict[str, Any]] | None = None

    @property
    def secrets_path(self) -> str:
        return self._secrets_path

    def load_secrets(self) -> dict[str, str]:
        """Load HA credentials from ha_secrets.json, returning empty strings when absent."""
        defaults = {"webhook_token": "", "mqtt_username": "", "mqtt_password": ""}
        if not os.path.isfile(self._secrets_path):
            return defaults
        try:
            with open(self._secrets_path, encoding="utf-8") as f:
                raw = json.load(f)
            if not isinstance(raw, dict):
                return defaults
            return {
                "webhook_token": str(raw.get("webhook_token") or ""),
                "mqtt_username": str(raw.get("mqtt_username") or ""),
                "mqtt_password": str(raw.get("mqtt_password") or ""),
            }
        except (OSError, ValueError):
            return defaults

    def save_secrets(
        self,
        webhook_token: str | None = None,
        mqtt_username: str | None = None,
        mqtt_password: str | None = None,
    ) -> dict[str, str]:
        """Merge and atomically persist HA credentials with strict 0o600 permissions."""
        current = self.load_secrets()
        if webhook_token is not None:
            current["webhook_token"] = str(webhook_token).strip()
        if mqtt_username is not None:
            current["mqtt_username"] = str(mqtt_username).strip()
        if mqtt_password is not None:
            current["mqtt_password"] = str(mqtt_password)
        atomic_write_json(self._secrets_path, current, mode=0o600)
        return current

    def clear_secrets(self) -> None:
        """Delete ha_secrets.json if it exists."""
        with contextlib.suppress(FileNotFoundError):
            os.remove(self._secrets_path)

    @staticmethod
    def build_event_payload(
        event_type: str,
        data: dict[str, Any] | None = None,
        privacy_redact: bool = False,
    ) -> dict[str, Any]:
        """Construct a normalized Home Assistant event payload with optional privacy redaction."""
        if event_type not in ALLOWED_EVENT_TYPES:
            raise ValueError(f"Unsupported event type: {event_type!r}")
        clean_data: dict[str, Any] = dict(data) if isinstance(data, dict) else {}
        if privacy_redact:
            for key in _REDACTED_DATA_KEYS:
                clean_data.pop(key, None)
        return {
            "event": event_type,
            "timestamp": round(time.time(), 3),
            "source": "deckify",
            "data": clean_data,
        }

    @staticmethod
    def _send_webhook_sync(
        url: str,
        payload: dict[str, Any],
        token: str = "",
        allow_non_local: bool = False,
        timeout: float = 3.0,
    ) -> dict[str, Any]:
        """Send a JSON HTTP POST webhook. Never logs authorization headers or tokens."""
        try:
            validated_url = validate_webhook_url(url, allow_non_local=allow_non_local)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}

        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"

        req = urllib.request.Request(validated_url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:  # nosec B310 - scheme/host validated by validate_webhook_url
                status = int(getattr(resp, "status", resp.getcode()))
                return {"ok": 200 <= status < 300, "status": status}
        except urllib.error.HTTPError as exc:
            return {"ok": False, "status": int(exc.code), "error": f"HTTP {exc.code}"}
        except (urllib.error.URLError, OSError, TimeoutError) as exc:
            return {"ok": False, "error": str(exc)}

    @staticmethod
    def _send_mqtt_sync(
        host: str,
        port: int,
        topic: str,
        payload: dict[str, Any],
        username: str = "",
        password: str = "",
        allow_non_local: bool = False,
        timeout: float = 3.0,
    ) -> dict[str, Any]:
        """Publish a single QoS 0 JSON message over MQTT 3.1.1 TCP. Never logs credentials or raw packets."""
        try:
            validated_host, validated_port = validate_mqtt_target(
                host, port, allow_non_local=allow_non_local
            )
            body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
            connect_pkt = build_mqtt_connect_packet(
                client_id=f"deckify-{os.getpid()}",
                username=username,
                password=password,
                keepalive=30,
            )
            publish_pkt = build_mqtt_publish_packet(topic or DEFAULT_MQTT_TOPIC, body)
            disconnect_pkt = build_mqtt_disconnect_packet()
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}

        try:
            with socket.create_connection((validated_host, validated_port), timeout=timeout) as sock:
                sock.settimeout(timeout)
                sock.sendall(connect_pkt)
                connack = _recv_exact(sock, 4)
                if connack[0] != 0x20 or connack[1] != 0x02:
                    return {"ok": False, "error": "Invalid MQTT CONNACK header"}
                if connack[3] != 0x00:
                    return {"ok": False, "error": f"MQTT connection refused (code {connack[3]})"}
                sock.sendall(publish_pkt)
                sock.sendall(disconnect_pkt)
            return {"ok": True, "topic": topic or DEFAULT_MQTT_TOPIC}
        except (OSError, TimeoutError, ConnectionError) as exc:
            return {"ok": False, "error": str(exc)}

    async def _dispatch_payload(
        self, payload: dict[str, Any], settings: dict[str, Any]
    ) -> dict[str, Any]:
        """Dispatch a prepared event payload to configured Webhook and/or MQTT channels."""
        secrets = self.load_secrets()
        allow_non_local = bool(settings.get("ha_allow_non_local", False))
        webhook_url = str(settings.get("ha_webhook_url") or "").strip()
        mqtt_host = str(settings.get("ha_mqtt_host") or "").strip()
        raw_mqtt_port = settings.get("ha_mqtt_port", DEFAULT_MQTT_PORT)
        mqtt_port = raw_mqtt_port if isinstance(raw_mqtt_port, int) and not isinstance(raw_mqtt_port, bool) else DEFAULT_MQTT_PORT
        mqtt_topic = str(settings.get("ha_mqtt_topic") or DEFAULT_MQTT_TOPIC).strip() or DEFAULT_MQTT_TOPIC

        results: dict[str, Any] = {"webhook": None, "mqtt": None}
        tasks: list[tuple[str, asyncio.Future[dict[str, Any]]]] = []
        if webhook_url:
            tasks.append(
                (
                    "webhook",
                    asyncio.ensure_future(
                        asyncio.to_thread(
                            self._send_webhook_sync,
                            webhook_url,
                            payload,
                            secrets["webhook_token"],
                            allow_non_local,
                        )
                    ),
                )
            )
        if mqtt_host:
            tasks.append(
                (
                    "mqtt",
                    asyncio.ensure_future(
                        asyncio.to_thread(
                            self._send_mqtt_sync,
                            mqtt_host,
                            mqtt_port,
                            mqtt_topic,
                            payload,
                            secrets["mqtt_username"],
                            secrets["mqtt_password"],
                            allow_non_local,
                        )
                    ),
                )
            )

        if not tasks:
            return {"ok": False, "error": "No Webhook URL or MQTT host configured", **results}

        for name, fut in tasks:
            results[name] = await fut

        channel_results = [results[name] for name, _ in tasks if isinstance(results[name], dict)]
        results["ok"] = bool(channel_results) and all(bool(r.get("ok")) for r in channel_results)
        return results

    async def emit_event(
        self,
        event_type: str,
        data: dict[str, Any] | None = None,
        settings: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Emit an event when ha_enabled is True, debouncing rapid volume_change events."""
        cfg = settings if isinstance(settings, dict) else {}
        if not bool(cfg.get("ha_enabled", False)):
            return {"ok": True, "skipped": True, "reason": "disabled"}

        privacy_redact = bool(cfg.get("ha_privacy_redact", False))
        payload = self.build_event_payload(event_type, data, privacy_redact=privacy_redact)

        if event_type == "volume_change" and self._debounce_sec > 0:
            self._pending_volume_payload = (payload, dict(cfg))
            if self._volume_debounce_task is not None and not self._volume_debounce_task.done():
                self._volume_debounce_task.cancel()

            async def _delayed_emit() -> dict[str, Any]:
                try:
                    await asyncio.sleep(self._debounce_sec)
                    pending = self._pending_volume_payload
                    self._pending_volume_payload = None
                    if pending is None:
                        return {"ok": True, "skipped": True}
                    return await self._dispatch_payload(pending[0], pending[1])
                except asyncio.CancelledError:
                    return {"ok": True, "skipped": True, "reason": "debounced"}

            self._volume_debounce_task = spawn_supervised(self, "ha_volume_debounce", _delayed_emit)
            return {"ok": True, "debounced": True}

        return await self._dispatch_payload(payload, cfg)

    async def emit_test(self, settings: dict[str, Any] | None = None) -> dict[str, Any]:
        """Send a test event immediately and return per-channel delivery results."""
        cfg = settings if isinstance(settings, dict) else {}
        privacy_redact = bool(cfg.get("ha_privacy_redact", False))
        payload = self.build_event_payload("test", {"message": "Deckify test event"}, privacy_redact=privacy_redact)
        return await self._dispatch_payload(payload, cfg)
