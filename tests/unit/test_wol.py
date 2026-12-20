"""Unit tests for pure-stdlib Wake-on-LAN sender and reachability probe (ECO-04)."""
from __future__ import annotations

import socket
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from py_modules.features.wol import (
    MAX_WOL_HOSTS,
    build_magic_packet,
    check_host_reachable,
    normalize_wol_hosts,
    send_magic_packet,
    validate_ipv4_or_host,
    validate_mac,
)


class _FakeSocket:
    def __init__(self, family, type_):
        self.family = family
        self.type = type_
        self.sockopts: list[tuple[int, int, int]] = []
        self.timeout: float | None = None
        self.sent: list[tuple[bytes, tuple[str, int]]] = []

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def setsockopt(self, level, optname, value):
        self.sockopts.append((level, optname, value))

    def settimeout(self, timeout):
        self.timeout = timeout

    def sendto(self, data, addr):
        self.sent.append((data, addr))
        return len(data)


def test_build_magic_packet_colon_and_hyphen():
    expected = b"\xff" * 6 + bytes.fromhex("AABBCCDDEEFF") * 16
    assert len(expected) == 102

    pkt_colon = build_magic_packet("AA:BB:CC:DD:EE:FF")
    pkt_hyphen = build_magic_packet("aa-bb-cc-dd-ee-ff")

    assert pkt_colon == expected
    assert pkt_hyphen == expected
    assert len(pkt_colon) == 102


@pytest.mark.parametrize(
    "bad_mac",
    [
        "",
        "AA:BB:CC:DD:EE",
        "AA:BB:CC:DD:EE:FF:00",
        "GG:BB:CC:DD:EE:FF",
        "AA:BB-CC:DD:EE:FF",
        "AA:BB:CC:DD:EE:FF; rm -rf /",
        "AABBCCDDEEFF",
        12345,
    ],
)
def test_validate_mac_rejects_invalid(bad_mac):
    with pytest.raises(ValueError):
        validate_mac(bad_mac)


@pytest.mark.parametrize(
    "bad_host",
    [
        "",
        "-c 99",
        "-h",
        "192.168.1.1; id",
        "steam machine",
        "bad..host",
        "host\nname",
        None,
    ],
)
def test_validate_ipv4_or_host_rejects_injection(bad_host):
    with pytest.raises(ValueError):
        validate_ipv4_or_host(bad_host)


def test_validate_ipv4_or_host_accepts_valid():
    assert validate_ipv4_or_host("192.168.1.50") == "192.168.1.50"
    assert validate_ipv4_or_host("steam-machine.local") == "steam-machine.local"


def test_send_magic_packet_uses_udp_broadcast():
    created: list[_FakeSocket] = []

    def factory(family, type_):
        sock = _FakeSocket(family, type_)
        created.append(sock)
        return sock

    res = send_magic_packet("aa-bb-cc-dd-ee-ff", "192.168.1.255", 9, socket_factory=factory)

    assert res == {
        "ok": True,
        "mac": "AA:BB:CC:DD:EE:FF",
        "broadcast_ip": "192.168.1.255",
        "port": 9,
    }
    assert len(created) == 1
    sock = created[0]
    assert sock.family == socket.AF_INET
    assert sock.type == socket.SOCK_DGRAM
    assert (socket.SOL_SOCKET, socket.SO_BROADCAST, 1) in sock.sockopts
    assert sock.timeout == 2.0
    assert len(sock.sent) == 1
    payload, addr = sock.sent[0]
    assert len(payload) == 102
    assert addr == ("192.168.1.255", 9)


def test_send_magic_packet_rejects_bad_inputs():
    assert send_magic_packet("invalid")["ok"] is False
    assert send_magic_packet("AA:BB:CC:DD:EE:FF", "not-an-ip")["ok"] is False
    assert send_magic_packet("AA:BB:CC:DD:EE:FF", "255.255.255.255", 0)["ok"] is False
    assert send_magic_packet("AA:BB:CC:DD:EE:FF", "255.255.255.255", 70000)["ok"] is False
    assert send_magic_packet("AA:BB:CC:DD:EE:FF", "255.255.255.255", True)["ok"] is False  # type: ignore[arg-type]


def test_normalize_wol_hosts_sanitizes_and_caps():
    raw = [
        {"name": "Bad MAC", "mac": "nope"},
        {"name": "Bad IP", "mac": "AA:BB:CC:DD:EE:01", "broadcast_ip": "example.com"},
        {"name": "Bad Port", "mac": "AA:BB:CC:DD:EE:02", "port": 99999},
        "not-a-dict",
    ]
    for i in range(MAX_WOL_HOSTS + 4):
        raw.append(
            {
                "id": f"h-{i}",
                "name": "X" * 100,
                "mac": f"00:11:22:33:44:{i:02x}",
                "check_host": "-c 1" if i == 0 else f"192.168.1.{10 + i}",
            }
        )

    cleaned = normalize_wol_hosts(raw)
    assert len(cleaned) == MAX_WOL_HOSTS
    assert len(cleaned[0]["name"]) == 64
    assert cleaned[0]["broadcast_ip"] == "255.255.255.255"
    assert cleaned[0]["port"] == 9
    assert cleaned[0]["check_port"] == 22
    assert cleaned[0]["check_host"] == ""
    assert cleaned[1]["check_host"] == "192.168.1.11"


def test_check_host_reachable_tcp_success():
    class _DummyConn:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    with patch("py_modules.features.wol.socket.create_connection", return_value=_DummyConn()) as mock_conn:
        res = check_host_reachable("192.168.1.42", check_port=22, timeout=0.5)

    assert res == {"ok": True, "host": "192.168.1.42", "reachable": True, "method": "tcp"}
    mock_conn.assert_called_once_with(("192.168.1.42", 22), timeout=0.5)


def test_check_host_reachable_ping_fallback_strips_ld_library_path():
    captured: dict = {}

    def fake_run(cmd, env=None, shell=None, **kwargs):
        captured["cmd"] = cmd
        captured["env"] = env
        captured["shell"] = shell
        return SimpleNamespace(returncode=0)

    with (
        patch("py_modules.features.wol.socket.create_connection", side_effect=OSError("refused")),
        patch("py_modules.features.wol._build_deck_command") as mock_build,
    ):
        mock_build.return_value = (
            ["/usr/bin/ping", "-c", "1", "-W", "1", "--", "192.168.1.42"],
            {"LD_LIBRARY_PATH": "/tmp/dirty", "HOME": "/home/deck"},
        )
        res = check_host_reachable("192.168.1.42", check_port=22, run_cmd=fake_run)

    assert res == {"ok": True, "host": "192.168.1.42", "reachable": True, "method": "ping"}
    mock_build.assert_called_once_with(["/usr/bin/ping", "-c", "1", "-W", "1", "--", "192.168.1.42"])
    assert "--" in captured["cmd"]
    assert captured["cmd"][-2:] == ["--", "192.168.1.42"]
    assert "LD_LIBRARY_PATH" not in captured["env"]
    assert captured["shell"] is False


def test_check_host_reachable_rejects_option_injection():
    res = check_host_reachable("-c 99")
    assert res["ok"] is False
    assert res["reachable"] is False
    assert res["method"] == "none"


@pytest.mark.parametrize(
    "bad_host", ["127.0.0.1", "169.254.169.254", "8.8.8.8", "localhost", "0.0.0.0"]
)
def test_wol_blocks_non_lan_targets(bad_host):
    with pytest.raises(ValueError):
        validate_ipv4_or_host(bad_host)
    assert check_host_reachable(bad_host)["ok"] is False
    assert send_magic_packet("AA:BB:CC:DD:EE:FF", bad_host)["ok"] is False
