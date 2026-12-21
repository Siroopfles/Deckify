"""Pure-stdlib Wake-on-LAN magic packet sender and host reachability probe (ECO-04)."""
from __future__ import annotations

import ipaddress
import re
import socket
import subprocess
import uuid
from collections.abc import Callable
from typing import Any

from py_modules.core.process import _build_deck_command

MAC_RE = re.compile(r"^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$")
HOST_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$")
MAX_WOL_HOSTS = 16
MAX_HOST_NAME_LEN = 64
DEFAULT_BROADCAST_IP = "255.255.255.255"
DEFAULT_WOL_PORT = 9
DEFAULT_CHECK_PORT = 22
PING_BIN = "/usr/bin/ping"
_RFC1918 = tuple(ipaddress.ip_network(c) for c in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))


def validate_mac(mac: str) -> str:
    """Validate a MAC address and return uppercase colon-separated form."""
    if not isinstance(mac, str):
        raise ValueError("MAC address must be a string")
    cleaned = mac.strip()
    if not MAC_RE.fullmatch(cleaned):
        raise ValueError(f"Invalid MAC address: {mac!r}")
    # Reject mixed separators (e.g. AA:BB-CC:DD:EE:FF) for strict hygiene.
    if ":" in cleaned and "-" in cleaned:
        raise ValueError(f"Mixed separators in MAC address: {mac!r}")
    hex_bytes = cleaned.replace("-", ":").split(":")
    return ":".join(part.upper() for part in hex_bytes)


def validate_ipv4_or_host(host: str) -> str:
    """Validate an IPv4 address or hostname, rejecting leading dashes and shell chars."""
    if not isinstance(host, str):
        raise ValueError("Host must be a string")
    cleaned = host.strip()
    if not cleaned:
        raise ValueError("Host must not be empty")
    if cleaned.startswith("-"):
        raise ValueError(f"Invalid host (leading dash disallowed): {host!r}")
    try:
        ip = ipaddress.IPv4Address(cleaned)
    except ipaddress.AddressValueError:
        pass
    else:
        # Reachability probes only ever target the LAN (FEAT-16 SSRF guard).
        if ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_reserved:
            raise ValueError(f"Blocked host address: {host!r}")
        if not any(ip in net for net in _RFC1918):
            raise ValueError(f"Host is outside RFC1918 LAN: {host!r}")
        return str(ip)
    if cleaned.lower() == "localhost" or cleaned.lower().endswith(".localhost"):
        raise ValueError(f"Blocked host: {host!r}")
    if not HOST_RE.fullmatch(cleaned):
        raise ValueError(f"Invalid IPv4 address or hostname: {host!r}")
    if ".." in cleaned:
        raise ValueError(f"Invalid hostname (empty label): {host!r}")
    return cleaned


def _validate_ipv4(ip: str) -> str:
    """Validate a strict IPv4 address string."""
    if not isinstance(ip, str):
        raise ValueError("IPv4 address must be a string")
    cleaned = ip.strip()
    try:
        addr = ipaddress.IPv4Address(cleaned)
    except ipaddress.AddressValueError as exc:
        raise ValueError(f"Invalid IPv4 broadcast address: {ip!r}") from exc
    if str(addr) == "255.255.255.255":
        return str(addr)
    if (
        addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_unspecified
        or addr.is_reserved
        or not any(addr in net for net in _RFC1918)
    ):
        raise ValueError(f"Broadcast address outside RFC1918 LAN: {ip!r}")
    return str(addr)


def _validate_port(port: Any, label: str = "port") -> int:
    """Validate a TCP/UDP port integer in range 1..65535."""
    if isinstance(port, bool) or not isinstance(port, int):
        raise ValueError(f"Invalid {label}: {port!r}")
    if not (1 <= port <= 65535):
        raise ValueError(f"{label} out of range (1..65535): {port}")
    return port


def build_magic_packet(mac: str) -> bytes:
    """Build a standard 102-byte Wake-on-LAN magic packet."""
    normalized = validate_mac(mac)
    mac_bytes = bytes.fromhex(normalized.replace(":", ""))
    packet = b"\xff" * 6 + mac_bytes * 16
    if len(packet) != 102:  # pragma: no cover -- defensive invariant
        raise ValueError("Magic packet length invariant violated")
    return packet


def normalize_wol_hosts(hosts: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Sanitize and cap a list of Wake-on-LAN host entries to MAX_WOL_HOSTS."""
    if not isinstance(hosts, list):
        return []
    result: list[dict[str, Any]] = []
    for raw in hosts:
        if len(result) >= MAX_WOL_HOSTS:
            break
        if not isinstance(raw, dict):
            continue
        try:
            mac = validate_mac(raw.get("mac", ""))
        except ValueError:
            continue

        raw_bcast = raw.get("broadcast_ip")
        broadcast_ip = DEFAULT_BROADCAST_IP
        if isinstance(raw_bcast, str) and raw_bcast.strip():
            try:
                broadcast_ip = _validate_ipv4(raw_bcast)
            except ValueError:
                continue

        raw_port = raw.get("port", DEFAULT_WOL_PORT)
        if raw_port is None:
            port = DEFAULT_WOL_PORT
        else:
            try:
                port = _validate_port(raw_port, "port")
            except ValueError:
                continue

        check_host = ""
        raw_check_host = raw.get("check_host")
        if isinstance(raw_check_host, str) and raw_check_host.strip():
            try:
                check_host = validate_ipv4_or_host(raw_check_host)
            except ValueError:
                check_host = ""

        raw_check_port = raw.get("check_port", DEFAULT_CHECK_PORT)
        try:
            check_port = _validate_port(raw_check_port, "check_port")
        except ValueError:
            check_port = DEFAULT_CHECK_PORT

        raw_id = raw.get("id")
        host_id = str(raw_id).strip()[:64] if isinstance(raw_id, str) and raw_id.strip() else uuid.uuid4().hex[:12]

        raw_name = raw.get("name")
        name = str(raw_name).strip()[:MAX_HOST_NAME_LEN] if isinstance(raw_name, str) and raw_name.strip() else mac

        result.append(
            {
                "id": host_id,
                "name": name,
                "mac": mac,
                "broadcast_ip": broadcast_ip,
                "port": port,
                "check_host": check_host,
                "check_port": check_port,
            }
        )
    return result


def send_magic_packet(
    mac: str,
    broadcast_ip: str = DEFAULT_BROADCAST_IP,
    port: int = DEFAULT_WOL_PORT,
    *,
    socket_factory: Callable[..., Any] = socket.socket,
) -> dict[str, Any]:
    """Validate target parameters and broadcast a 102-byte Wake-on-LAN UDP packet."""
    try:
        normalized_mac = validate_mac(mac)
        validated_ip = _validate_ipv4(broadcast_ip)
        validated_port = _validate_port(port, "port")
        packet = build_magic_packet(normalized_mac)
    except ValueError as exc:
        return {"ok": False, "error": str(exc)}

    try:
        with socket_factory(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            sock.settimeout(2.0)
            sock.sendto(packet, (validated_ip, validated_port))
    except OSError as exc:
        return {"ok": False, "error": str(exc)}

    return {
        "ok": True,
        "mac": normalized_mac,
        "broadcast_ip": validated_ip,
        "port": validated_port,
    }


def check_host_reachable(
    host: str,
    check_port: int = DEFAULT_CHECK_PORT,
    timeout: float = 1.0,
    *,
    use_ping_fallback: bool = True,
    run_cmd: Callable[..., Any] | None = None,
) -> dict[str, Any]:
    """Probe host reachability via TCP connect, with optional LD_LIBRARY_PATH-stripped ping fallback."""
    try:
        validated_host = validate_ipv4_or_host(host)
    except ValueError as exc:
        return {
            "ok": False,
            "host": host if isinstance(host, str) else "",
            "reachable": False,
            "method": "none",
            "error": str(exc),
        }

    port_valid = not isinstance(check_port, bool) and isinstance(check_port, int) and 1 <= check_port <= 65535
    if port_valid:
        try:
            with socket.create_connection((validated_host, check_port), timeout=timeout):
                return {
                    "ok": True,
                    "host": validated_host,
                    "reachable": True,
                    "method": "tcp",
                }
        except OSError:
            pass

    if use_ping_fallback:
        cmd, env = _build_deck_command([PING_BIN, "-c", "1", "-W", "1", "--", validated_host])
        env.pop("LD_LIBRARY_PATH", None)
        runner = run_cmd or subprocess.run
        try:
            proc = runner(
                cmd,
                env=env,
                capture_output=True,
                text=True,
                timeout=max(1.0, float(timeout) + 1.5),
                shell=False,
            )
            if getattr(proc, "returncode", 1) == 0:
                return {
                    "ok": True,
                    "host": validated_host,
                    "reachable": True,
                    "method": "ping",
                }
            return {
                "ok": True,
                "host": validated_host,
                "reachable": False,
                "method": "ping",
            }
        except (OSError, subprocess.SubprocessError):
            pass

    return {
        "ok": True,
        "host": validated_host,
        "reachable": False,
        "method": "none",
    }
