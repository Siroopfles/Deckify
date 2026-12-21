"""Unit tests for pure-stdlib Home Assistant HTTP Webhook & MQTT 3.1.1 emitter (ECO-05)."""
from __future__ import annotations

import asyncio
import json
import os
import socket
import stat
import threading
from unittest.mock import patch

import pytest

from py_modules.core.logging import redact_text
from py_modules.features.backup import REDACTED_SETTING_KEYS
from py_modules.features.ha_emitter import (
    HomeAssistantEmitter,
    build_mqtt_connect_packet,
    build_mqtt_disconnect_packet,
    build_mqtt_publish_packet,
    encode_remaining_length,
    is_local_or_lan_host,
    validate_mqtt_target,
    validate_webhook_url,
)


class _FakeHttpResponse:
    def __init__(self, status: int = 200):
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def getcode(self) -> int:
        return self.status


@pytest.mark.parametrize(
    "host",
    [
        "homeassistant.local",
        "10.0.0.5",
        "172.16.0.10",
        "172.31.255.254",
        "192.168.1.100",
    ],
)
def test_is_local_or_lan_host_allows_local_and_rfc1918(host):
    assert is_local_or_lan_host(host) is True


@pytest.mark.parametrize(
    "host",
    ["8.8.8.8", "example.com", "", "localhost", "127.0.0.1", "::1", "[::1]",
     "169.254.169.254", "169.254.1.2", "fe80::1", "0.0.0.0", "172.32.0.1"],
)
def test_is_local_or_lan_host_blocks_public_targets(host):
    assert is_local_or_lan_host(host) is False


def test_validate_webhook_url_guard_and_override():
    assert validate_webhook_url("http://192.168.1.10:8123/api/webhook/deckify") == (
        "http://192.168.1.10:8123/api/webhook/deckify"
    )
    with pytest.raises(ValueError):
        validate_webhook_url("https://example.com/hook", allow_non_local=False)
    assert validate_webhook_url("https://example.com/hook", allow_non_local=True) == (
        "https://example.com/hook"
    )
    with pytest.raises(ValueError):
        validate_webhook_url("file:///etc/passwd")
    with pytest.raises(ValueError):
        validate_webhook_url("http://user:pass@192.168.1.10/hook")


def test_validate_mqtt_target_guard_and_override():
    assert validate_mqtt_target("192.168.1.10", 1883) == ("192.168.1.10", 1883)
    with pytest.raises(ValueError):
        validate_mqtt_target("127.0.0.1", 1883)  # D-05 loopback blocked
    with pytest.raises(ValueError):
        validate_mqtt_target("169.254.169.254", 1883, allow_non_local=True)
    with pytest.raises(ValueError):
        validate_mqtt_target("broker.hivemq.com", 1883, allow_non_local=False)
    assert validate_mqtt_target("broker.hivemq.com", 1883, allow_non_local=True) == (
        "broker.hivemq.com",
        1883,
    )
    with pytest.raises(ValueError):
        validate_mqtt_target("192.168.1.10", 0)
    with pytest.raises(ValueError):
        validate_mqtt_target("192.168.1.10", True)  # type: ignore[arg-type]


def test_encode_remaining_length_single_and_multibyte():
    assert encode_remaining_length(0) == b"\x00"
    assert encode_remaining_length(127) == b"\x7f"
    assert encode_remaining_length(128) == b"\x80\x01"
    assert encode_remaining_length(16383) == b"\xff\x7f"
    assert encode_remaining_length(16384) == b"\x80\x80\x01"
    with pytest.raises(ValueError):
        encode_remaining_length(-1)


def test_mqtt_packet_builders():
    connect_pkt = build_mqtt_connect_packet("deckify-1", username="ha", password="secret", keepalive=30)
    assert connect_pkt[0] == 0x10
    assert b"\x00\x04MQTT\x04\xc2\x00\x1e" in connect_pkt
    assert b"\x00\x09deckify-1" in connect_pkt
    assert b"\x00\x02ha" in connect_pkt
    assert b"\x00\x06secret" in connect_pkt

    pub_pkt = build_mqtt_publish_packet("deckify/events", b'{"event":"play"}')
    assert pub_pkt[0] == 0x30
    assert b"\x00\x0edeckify/events" in pub_pkt
    assert pub_pkt.endswith(b'{"event":"play"}')

    assert build_mqtt_disconnect_packet() == b"\xe0\x00"


def test_save_and_load_secrets_0600(tmp_path):
    secrets_file = tmp_path / "ha_secrets.json"
    emitter = HomeAssistantEmitter(secrets_path=str(secrets_file))

    emitter.save_secrets(webhook_token="tok_123", mqtt_username="deck", mqtt_password="pw")
    assert secrets_file.exists()
    if os.name != "nt":
        mode = stat.S_IMODE(os.stat(secrets_file).st_mode)
        assert mode == 0o600

    loaded = emitter.load_secrets()
    assert loaded == {"webhook_token": "tok_123", "mqtt_username": "deck", "mqtt_password": "pw"}

    # Merging updates only provided fields.
    emitter.save_secrets(webhook_token="tok_456")
    assert emitter.load_secrets()["webhook_token"] == "tok_456"
    assert emitter.load_secrets()["mqtt_password"] == "pw"

    emitter.clear_secrets()
    assert not secrets_file.exists()
    assert emitter.load_secrets() == {"webhook_token": "", "mqtt_username": "", "mqtt_password": ""}


def test_send_webhook_sync_with_and_without_bearer():
    captured_reqs = []

    def fake_urlopen(req, timeout=3.0):
        captured_reqs.append((req, timeout))
        return _FakeHttpResponse(204)

    fake_opener = type("O", (), {"open": staticmethod(fake_urlopen)})()
    with patch("py_modules.features.ha_emitter._ha_opener", return_value=fake_opener):
        r1 = HomeAssistantEmitter._send_webhook_sync(
            "http://192.168.1.10:8123/api/webhook/abc",
            {"event": "play"},
            token="my-secret-token",
        )
        r2 = HomeAssistantEmitter._send_webhook_sync(
            "http://192.168.1.10:8123/api/webhook/abc",
            {"event": "pause"},
            token="",
        )

    assert r1 == {"ok": True, "status": 204}
    assert r2 == {"ok": True, "status": 204}
    req1, _ = captured_reqs[0]
    req2, _ = captured_reqs[1]
    assert req1.get_header("Authorization") == "Bearer my-secret-token"
    assert req1.get_header("Content-type") == "application/json"
    assert json.loads(req1.data.decode("utf-8")) == {"event": "play"}
    assert req2.get_header("Authorization") is None


def test_send_mqtt_sync_against_loopback_mock_broker():
    received = bytearray()
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("127.0.0.1", 0))
    port = server.getsockname()[1]
    server.listen(1)

    def broker():
        try:
            conn, _ = server.accept()
            with conn:
                conn.settimeout(2.0)
                first = conn.recv(4096)
                received.extend(first)
                # Send MQTT 3.1.1 CONNACK (accepted)
                conn.sendall(b"\x20\x02\x00\x00")
                while True:
                    chunk = conn.recv(4096)
                    if not chunk:
                        break
                    received.extend(chunk)
        finally:
            server.close()

    thread = threading.Thread(target=broker, daemon=True)
    thread.start()

    real_create = socket.create_connection
    with patch(
        "py_modules.features.ha_emitter.socket.create_connection",
        side_effect=lambda addr, timeout=None: real_create(("127.0.0.1", port), timeout=timeout),
    ):
        res = HomeAssistantEmitter._send_mqtt_sync(
            "192.168.1.10",
            port,
            "deckify/test",
            {"event": "track_change", "data": {"title": "Song"}},
            username="u1",
            password="p1",
        )
    thread.join(timeout=3.0)

    assert res == {"ok": True, "topic": "deckify/test"}
    assert received[0] == 0x10  # CONNECT
    assert b"MQTT\x04\xc2" in received
    assert b"deckify/test" in received
    assert b'"track_change"' in received
    assert received.endswith(b"\xe0\x00")  # DISCONNECT


def test_emit_event_disabled_and_privacy_redact(tmp_path):
    emitter = HomeAssistantEmitter(secrets_path=str(tmp_path / "ha_secrets.json"))

    res = asyncio.run(emitter.emit_event("play", {"title": "Secret Song"}, {"ha_enabled": False}))
    assert res == {"ok": True, "skipped": True, "reason": "disabled"}

    redacted = emitter.build_event_payload(
        "track_change",
        {"title": "Song", "artist": "Artist", "album": "Album", "game_name": "Portal", "duration_ms": 120000},
        privacy_redact=True,
    )
    assert "title" not in redacted["data"]
    assert "artist" not in redacted["data"]
    assert "album" not in redacted["data"]
    assert "game_name" not in redacted["data"]
    assert redacted["data"]["duration_ms"] == 120000


def test_volume_change_debounce_coalesces_rapid_events(tmp_path):
    emitter = HomeAssistantEmitter(secrets_path=str(tmp_path / "ha_secrets.json"), debounce_sec=0.05)
    sent_payloads: list[dict] = []

    async def fake_dispatch(payload, settings):
        sent_payloads.append(payload)
        return {"ok": True}

    async def scenario():
        from conftest import FakeClock

        with (
            patch.object(emitter, "_dispatch_payload", side_effect=fake_dispatch),
            FakeClock(auto_advance=False) as clock,
        ):
            cfg = {"ha_enabled": True, "ha_webhook_url": "http://192.168.1.10:8123/api/webhook/x"}
            await emitter.emit_event("volume_change", {"volume": 10}, cfg)
            await emitter.emit_event("volume_change", {"volume": 25}, cfg)
            await emitter.emit_event("volume_change", {"volume": 40}, cfg)
            await asyncio.sleep(0)
            clock.advance(0.2)
            await asyncio.sleep(0)
            await asyncio.sleep(0)

    asyncio.run(scenario())
    assert len(sent_payloads) == 1
    assert sent_payloads[0]["event"] == "volume_change"
    assert sent_payloads[0]["data"]["volume"] == 40


def test_emit_test_dispatches_immediately(tmp_path):
    emitter = HomeAssistantEmitter(secrets_path=str(tmp_path / "ha_secrets.json"))
    with patch.object(
        emitter,
        "_send_webhook_sync",
        return_value={"ok": True, "status": 200},
    ) as mock_hook:
        res = asyncio.run(
            emitter.emit_test(
                {"ha_enabled": False, "ha_webhook_url": "http://192.168.1.10:8123/api/webhook/test"}
            )
        )
    assert res["ok"] is True
    assert res["webhook"] == {"ok": True, "status": 200}
    assert res["mqtt"] is None
    mock_hook.assert_called_once()


def test_ha_secrets_registered_in_dual_redaction_guards():
    for key in ("ha_webhook_token", "ha_mqtt_username", "ha_mqtt_password"):
        assert key in REDACTED_SETTING_KEYS

    sample = (
        '{"ha_webhook_token": "tok_supersecret", "ha_mqtt_username": "ha_user", '
        '"ha_mqtt_password": "pw_supersecret", "password": "other_pw"} '
        "Authorization: Bearer abc.def.ghi "
        "https://host.local/hook?ha_webhook_token=q_tok&ha_mqtt_password=q_pw"
    )
    scrubbed = redact_text(sample)
    assert "tok_supersecret" not in scrubbed
    assert "ha_user" not in scrubbed
    assert "pw_supersecret" not in scrubbed
    assert "other_pw" not in scrubbed
    assert "abc.def.ghi" not in scrubbed
    assert "q_tok" not in scrubbed
    assert "q_pw" not in scrubbed
    assert "[REDACTED]" in scrubbed


def test_ha_blocks_loopback_metadata_redirect_and_proxy():
    for url in (
        "http://127.0.0.1:8123/api/webhook/abc",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]:8123/hook",
        "http://localhost:8123/hook",
    ):
        with pytest.raises(ValueError):
            validate_webhook_url(url)
        with pytest.raises(ValueError):
            validate_webhook_url(url, allow_non_local=True)
        assert HomeAssistantEmitter._send_webhook_sync(url, {"event": "play"})["ok"] is False
    assert validate_webhook_url("http://192.168.1.10:8123/api/webhook/abc")
    assert validate_webhook_url("http://homeassistant.local:8123/api/webhook/abc")
    # Opener: no proxy env, redirects refused.
    import urllib.error
    import urllib.request as _u

    from py_modules.features.ha_emitter import _ha_opener

    opener = _ha_opener()
    # ProxyHandler({}) installs no proxy_open methods: env proxies unused.
    assert not any(hasattr(h, "proxy_open") for h in opener.handlers)
    redirect_handlers = [h for h in opener.handlers if isinstance(h, _u.HTTPRedirectHandler)]
    assert redirect_handlers
    with pytest.raises(urllib.error.HTTPError):
        redirect_handlers[0].redirect_request(None, None, 302, "Found", {}, "http://127.0.0.1/")
