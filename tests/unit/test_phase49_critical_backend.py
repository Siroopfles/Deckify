"""Phase 49 Wave 1 regression tests for backend CRITICAL defects (INT-04..INT-09)."""

from __future__ import annotations

import ast
import asyncio
import os
import struct
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.integrations.mpris import dbus_wire
from py_modules.integrations.mpris import service as mpris_service
from py_modules.integrations.spotify import client as spotify_client


def test_cache_locks_are_distinct_and_non_blocking():
    """INT-04: Holding _LYRICS_CACHE_LOCK must not block _API_CACHE_LOCK and vice versa."""
    assert spotify_client._API_CACHE_LOCK is not spotify_client._LYRICS_CACHE_LOCK

    lyrics_held = threading.Event()
    release_lyrics = threading.Event()
    api_acquired = threading.Event()

    def hold_lyrics() -> None:
        with spotify_client._LYRICS_CACHE_LOCK:
            lyrics_held.set()
            release_lyrics.wait(timeout=2.0)

    t = threading.Thread(target=hold_lyrics, daemon=True)
    t.start()
    try:
        assert lyrics_held.wait(timeout=1.0)
        acquired = spotify_client._API_CACHE_LOCK.acquire(timeout=0.2)
        if acquired:
            api_acquired.set()
            spotify_client._API_CACHE_LOCK.release()
        assert api_acquired.is_set(), "Holding _LYRICS_CACHE_LOCK blocked _API_CACHE_LOCK"
    finally:
        release_lyrics.set()
        t.join(timeout=2.0)

    api_held = threading.Event()
    release_api = threading.Event()
    lyrics_acquired = threading.Event()

    def hold_api() -> None:
        with spotify_client._API_CACHE_LOCK:
            api_held.set()
            release_api.wait(timeout=2.0)

    t2 = threading.Thread(target=hold_api, daemon=True)
    t2.start()
    try:
        assert api_held.wait(timeout=1.0)
        acquired = spotify_client._LYRICS_CACHE_LOCK.acquire(timeout=0.2)
        if acquired:
            lyrics_acquired.set()
            spotify_client._LYRICS_CACHE_LOCK.release()
        assert lyrics_acquired.is_set(), "Holding _API_CACHE_LOCK blocked _LYRICS_CACHE_LOCK"
    finally:
        release_api.set()
        t2.join(timeout=2.0)


def test_no_duplicate_cache_lock_assignment_in_client_py():
    """INT-04: client.py must not shadow _CACHE_LOCK with multiple module-level assignments."""
    client_path = Path(spotify_client.__file__)
    tree = ast.parse(client_path.read_text(encoding="utf-8"))
    cache_lock_assigns = [
        node
        for node in tree.body
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "_CACHE_LOCK" for t in node.targets)
    ]
    assert len(cache_lock_assigns) <= 1, f"Found shadowed _CACHE_LOCK assignments: {len(cache_lock_assigns)}"

    api_lock_assigns = [
        node
        for node in tree.body
        if isinstance(node, ast.Assign)
        and any(isinstance(t, ast.Name) and t.id == "_API_CACHE_LOCK" for t in node.targets)
    ]
    lyrics_lock_assigns = [
        node
        for node in tree.body
        if isinstance(node, ast.Assign)
        and any(isinstance(t, ast.Name) and t.id == "_LYRICS_CACHE_LOCK" for t in node.targets)
    ]
    assert len(api_lock_assigns) == 1
    assert len(lyrics_lock_assigns) == 1


def test_cache_lock_api_and_lyrics_operations_independent():
    """INT-04: Lyrics disk cache and API GET cache operate cleanly under their respective locks."""
    with tempfile.TemporaryDirectory() as tmp_dir, patch.object(spotify_client, "LYRICS_CACHE_DIR", tmp_dir):
        key = "p49locktest"
        spotify_client._put_cached_lyrics(
            key,
            {"ok": True, "synced_lyrics": "[00:01.00] hello", "plain_lyrics": "hello", "source": "LRCLIB"},
            artist="Test Artist",
            title="Test Song",
        )
        # Ensure API cache reset does not stall or fail while lyrics lock is held
        with spotify_client._LYRICS_CACHE_LOCK:
            hit = (
                spotify_client._get_cached_lyrics.__wrapped__
                if hasattr(spotify_client._get_cached_lyrics, "__wrapped__")
                else None
            )
            assert hit is None
            with spotify_client._API_CACHE_LOCK:
                spotify_client._GET_CACHE[("test", "tok", ())] = (time.monotonic() + 30.0, {"ok": True})
            spotify_client._reset_rate_limit_breaker()
            assert ("test", "tok", ()) not in spotify_client._GET_CACHE

        cached = spotify_client._get_cached_lyrics(key)
        assert cached is not None
        assert cached["ok"] is True
        spotify_client._clear_lyrics_cache()
        assert os.listdir(tmp_dir) == []


# ---------------------------------------------------------------------------
# Task 2: DbusUnmarshaller hardening (INT-05, INT-06)
# ---------------------------------------------------------------------------


def test_dbus_valid_mpris_round_trip():
    """Valid MPRIS method calls and signal payloads still round-trip identically."""
    meta = {
        "mpris:trackid": ("o", "/org/mpris/MediaPlayer2/Track/abc123"),
        "xesam:title": ("s", "Test Track"),
        "xesam:artist": ("as", ["Artist A", "Artist B"]),
        "mpris:length": ("x", 180_000_000),
    }
    raw = dbus_wire.pack_dbus_message(
        dbus_wire.MSG_SIGNAL,
        42,
        {
            dbus_wire.HDR_PATH: dbus_wire.MPRIS_OBJECT_PATH,
            dbus_wire.HDR_INTERFACE: dbus_wire.DBUS_PROPERTIES_IFACE,
            dbus_wire.HDR_MEMBER: "PropertiesChanged",
        },
        signature="sa{sv}as",
        args=[dbus_wire.MPRIS_PLAYER_IFACE, {"Metadata": ("a{sv}", meta)}, []],
    )
    decoded = dbus_wire.unpack_dbus_message(raw)
    assert decoded["type"] == dbus_wire.MSG_SIGNAL
    assert decoded["serial"] == 42
    assert decoded["signature"] == "sa{sv}as"
    assert decoded["args"][0] == dbus_wire.MPRIS_PLAYER_IFACE
    assert decoded["args"][1]["Metadata"][1]["xesam:title"] == ("s", "Test Track")


def test_dbus_malformed_headers_raise_protocol_error():
    """INT-05: Malformed D-Bus headers raise DbusProtocolError."""
    # Too short
    with pytest.raises(dbus_wire.DbusProtocolError):
        dbus_wire.unpack_dbus_message(b"l\x01\x00\x01")

    # Wrong endianness
    bad_endian = struct.pack("<BBBBIII", ord("B"), 1, 0, 1, 0, 1, 0)
    with pytest.raises(dbus_wire.DbusProtocolError):
        dbus_wire.unpack_dbus_message(bad_endian)

    # Invalid message type
    bad_type = struct.pack("<BBBBIII", ord("l"), 99, 0, 1, 0, 1, 0)
    with pytest.raises(dbus_wire.DbusProtocolError):
        dbus_wire.unpack_dbus_message(bad_type)

    # Bad protocol version
    bad_ver = struct.pack("<BBBBIII", ord("l"), 1, 0, 2, 0, 1, 0)
    with pytest.raises(dbus_wire.DbusProtocolError):
        dbus_wire.unpack_dbus_message(bad_ver)

    # Oversized body length
    big_body = struct.pack("<BBBBIII", ord("l"), 1, 0, 1, dbus_wire.MAX_DBUS_BODY_BYTES + 1, 1, 0)
    with pytest.raises(dbus_wire.DbusProtocolError):
        dbus_wire.unpack_dbus_message(big_body)

    # Oversized header fields length
    big_hdr = struct.pack("<BBBBIII", ord("l"), 1, 0, 1, 0, 1, dbus_wire.MAX_DBUS_BODY_BYTES + 1)
    with pytest.raises(dbus_wire.DbusProtocolError):
        dbus_wire.unpack_dbus_message(big_hdr)


def test_dbus_stream_malformed_header_raises_protocol_error():
    """INT-05: read_dbus_message_from_stream rejects invalid headers with DbusProtocolError."""

    async def _check():
        reader = asyncio.StreamReader()
        reader.feed_data(struct.pack("<BBBBIII", ord("l"), 7, 0, 1, 0, 1, 0))
        reader.feed_eof()
        with pytest.raises(dbus_wire.DbusProtocolError):
            await dbus_wire.read_dbus_message_from_stream(reader)

    asyncio.run(_check())


def test_dbus_truncated_payloads_raise_protocol_error_not_index_or_struct_error():
    """INT-06: Truncated primitive/string/array/signature payloads raise DbusProtocolError."""
    cases = [
        ("y", b""),
        ("b", b"\x01\x00"),
        ("u", b"\x01"),
        ("x", b"\x01\x02\x03\x04"),
        ("d", b"\x00\x00\x00"),
        ("s", struct.pack("<I", 20) + b"abc"),
        ("s", struct.pack("<I", 3) + b"abcX"),  # missing trailing NUL
        ("g", b"\x05abc"),
        ("as", struct.pack("<I", 50) + b"\x00\x00\x00\x00"),
        ("v", b"\x01s\x00" + struct.pack("<I", 10) + b"hi"),
    ]
    for sig, payload in cases:
        u = dbus_wire.DbusUnmarshaller(payload)
        with pytest.raises(dbus_wire.DbusProtocolError):
            u.read(sig)


def test_dbus_deeply_nested_containers_raise_protocol_error_not_recursion_error():
    """INT-06: Nesting deeper than MAX_DBUS_DEPTH raises DbusProtocolError instead of RecursionError."""
    deep_sig = "a" * (dbus_wire.MAX_DBUS_DEPTH + 10) + "y"
    with pytest.raises(dbus_wire.DbusProtocolError):
        dbus_wire._split_types(deep_sig)

    # Construct nested variant bytes: v -> v -> ... -> y
    buf = bytearray()
    for _ in range(dbus_wire.MAX_DBUS_DEPTH + 5):
        buf.extend(b"\x01v\x00")
    buf.extend(b"\x01y\x00\x07")
    u = dbus_wire.DbusUnmarshaller(bytes(buf))
    with pytest.raises(dbus_wire.DbusProtocolError):
        u.read("v")


# ---------------------------------------------------------------------------
# Task 3: MPRIS teardown, leak-free register()/close(), restart reset (INT-07..09)
# ---------------------------------------------------------------------------


def test_mpris_session_breaks_on_protocol_error_instead_of_desyncing():
    """INT-05: MprisDbusSession.run exits cleanly on DbusProtocolError rather than looping desynced."""

    async def _check():
        reader = asyncio.StreamReader()
        writer = MagicMock()
        writer.close = MagicMock()
        writer.wait_closed = AsyncMock()
        # Feed a malformed frame with invalid message type
        reader.feed_data(struct.pack("<BBBBIII", ord("l"), 42, 0, 1, 0, 1, 0))
        reader.feed_eof()

        session = mpris_service.MprisDbusSession(reader, writer)
        session.bus_registered = True
        await session.run()
        assert session.bus_registered is False

    asyncio.run(_check())


def test_mpris_proxy_stop_runs_wait_off_event_loop():
    """INT-07: _stop_mpris_proxy uses asyncio.to_thread and escalates terminate -> kill -> wait."""

    async def _check():
        plugin = MagicMock()
        plugin._settings = {"mpris_enabled": True}
        bridge = mpris_service.MprisBridge(plugin)

        wait_calls = []

        class FakeProc:
            def __init__(self):
                self.terminated = False
                self.killed = False

            def terminate(self):
                self.terminated = True

            def kill(self):
                self.killed = True

            def wait(self, timeout=None):
                wait_calls.append((self.killed, timeout))
                if not self.killed:
                    raise subprocess.TimeoutExpired(cmd="mpris-proxy", timeout=timeout)
                return 0

        fake_proc = FakeProc()
        bridge._proxy_proc = fake_proc
        bridge._proxy_running = True
        bridge._proxy_managed = True

        to_thread_called = []
        orig_to_thread = asyncio.to_thread

        async def tracking_to_thread(func, *args, **kwargs):
            to_thread_called.append(getattr(func, "__name__", str(func)))
            return await orig_to_thread(func, *args, **kwargs)

        with patch.object(asyncio, "to_thread", side_effect=tracking_to_thread):
            await bridge._stop_mpris_proxy()

        assert fake_proc.terminated is True
        assert fake_proc.killed is True
        assert len(to_thread_called) == 2
        assert wait_calls == [(False, 2.0), (True, 2.0)]
        assert bridge._proxy_proc is None
        assert bridge._proxy_running is False

    asyncio.run(_check())


def test_mpris_session_failed_register_closes_writer_and_cancels_reader():
    """INT-08: Failed register() closes the D-Bus writer and cancels/awaits reader task."""

    async def _check():
        reader = asyncio.StreamReader()
        writer = MagicMock()
        writer.write = MagicMock()
        writer.drain = AsyncMock()
        writer.close = MagicMock()
        writer.wait_closed = AsyncMock()

        session = mpris_service.MprisDbusSession(reader, writer)
        with (
            patch.object(session, "authenticate", new_callable=AsyncMock),
            patch.object(session, "call_method", new_callable=AsyncMock, side_effect=RuntimeError("boom")),
            pytest.raises(RuntimeError, match="boom"),
        ):
            await session.register()

        assert session.bus_registered is False
        assert session._reader_task is None
        writer.close.assert_called_once()
        writer.wait_closed.assert_awaited_once()

    asyncio.run(_check())


def test_mpris_bridge_resets_state_after_worker_handshake_failure_and_can_restart():
    """INT-09: Failed worker handshake terminates subprocess and resets _running so restart succeeds."""

    async def _check():
        plugin = MagicMock()
        plugin._settings = {"mpris_enabled": True}
        bridge = mpris_service.MprisBridge(plugin)

        class FakeStreamProc:
            def __init__(self, line: bytes):
                self.stdin = MagicMock()
                self.stdin.close = MagicMock()
                self.stdout = asyncio.StreamReader()
                if line:
                    self.stdout.feed_data(line)
                self.stdout.feed_eof()
                self.terminated = False
                self.killed = False
                self.waited = False

            def terminate(self):
                self.terminated = True

            def kill(self):
                self.killed = True

            async def wait(self):
                self.waited = True
                return 0

        fail_proc = FakeStreamProc(b'{"type":"registered","ok":false,"error":"no bus"}\n')
        ok_proc = FakeStreamProc(b'{"type":"registered","ok":true}\n')
        procs = iter([fail_proc, ok_proc])

        async def fake_exec(*args, **kwargs):
            return next(procs)

        with (
            patch.object(asyncio, "create_subprocess_exec", side_effect=fake_exec),
            patch.object(
                mpris_service,
                "_build_deck_command",
                return_value=(["python3", "worker.py"], {"LD_LIBRARY_PATH": "/bad"}),
            ),
            patch.object(bridge, "_ensure_mpris_proxy", new_callable=AsyncMock),
            patch.object(bridge, "sync_from_plugin", new_callable=AsyncMock),
            patch.object(bridge, "_emit_status", new_callable=AsyncMock),
            patch.object(mpris_service.os, "geteuid", return_value=0, create=True),
        ):
            # First start fails handshake
            await bridge.start()
            assert bridge._bus_registered is False
            assert bridge._running is False
            assert bridge._worker_proc is None
            assert fail_proc.terminated is True
            assert fail_proc.waited is True

            # Second start succeeds because _running was reset cleanly
            await bridge.start()
            assert bridge._bus_registered is True
            assert bridge._running is True
            assert bridge._worker_proc is ok_proc

            await bridge.stop()
            assert bridge._running is False
            assert bridge._worker_proc is None
            assert ok_proc.terminated is True
            assert ok_proc.waited is True

    asyncio.run(_check())
