"""Regression tests for Phase 49 Plan 06: CORE-06/08/10, D-17, and INT-30..INT-37."""

from __future__ import annotations

import asyncio
import email.message
import os
import struct
import tempfile
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import circuit_breaker as cb_mod
from py_modules.core import db as db_mod
from py_modules.core import lifecycle_orchestrator as lo_mod
from py_modules.integrations.cdp import cache as cdp_cache
from py_modules.integrations.cdp import client as cdp_client
from py_modules.integrations.cdp import library as cdp_library
from py_modules.integrations.cdp import offline as cdp_offline
from py_modules.integrations.cdp import player as cdp_player
from py_modules.integrations.mpris import service as mpris_service
from py_modules.integrations.spotify import client as sp_client
from py_modules.integrations.steam import input_watch
from py_modules.integrations.steam import mode as steam_mode
from py_modules.integrations.steam import vdf_parser


# ---------------------------------------------------------------------------
# CORE-06, CORE-08, CORE-10, D-17
# ---------------------------------------------------------------------------


def test_core_06_circuit_breaker_no_overflow_on_sustained_failures():
    breaker = cb_mod.CircuitBreaker("test_overflow", failure_threshold=1, base_cooldown_s=5.0, max_cooldown_s=60.0)
    last = 0.0
    for _ in range(10_000):
        last = breaker.record_failure()
    assert 0.0 <= last <= 60.0
    assert breaker.failures == 10_000
    assert breaker.is_open()


def test_core_d17_lrclib_breaker_isolated_from_spotify_api():
    lrclib = cb_mod.get_lrclib_breaker()
    spotify = cb_mod.get_breaker("spotify_api")
    lrclib.reset()
    spotify.reset()
    try:
        lrclib.open_for(30.0)
        assert lrclib.is_open()
        assert not spotify.is_open()
        assert spotify.allow_request()
        lrclib.reset()
        spotify.open_for(30.0)
        assert spotify.is_open()
        assert not lrclib.is_open()
        assert lrclib.allow_request()
    finally:
        lrclib.reset()
        spotify.reset()


def test_core_08_require_conn_holds_lock_during_check_and_open():
    with tempfile.TemporaryDirectory() as tmp:
        database = db_mod.SqliteDatabase(os.path.join(tmp, "test.db"))
        try:
            lock_spy = MagicMock(wraps=database._lock)
            lock_spy.__enter__ = MagicMock(side_effect=database._lock.__enter__)
            lock_spy.__exit__ = MagicMock(side_effect=database._lock.__exit__)
            database._lock = lock_spy
            conn = database.require_conn()
            assert conn is not None
            assert lock_spy.__enter__.call_count >= 1
        finally:
            database.close()


def test_core_10_uninstall_shuts_down_supervisor_before_close_storage():
    order: list[str] = []

    class _FakeSupervisor:
        async def shutdown(self, timeout: float = 5.0):
            order.append(f"supervisor.shutdown({timeout})")

    class _FakePlugin:
        def __init__(self):
            self._supervisor = _FakeSupervisor()
            self._cache_evict_task = MagicMock(done=lambda: False)
            self._watchdog_task = MagicMock(done=lambda: False)
            self._sleep_timer_task = None

        async def _stop_monitor(self):
            order.append("_stop_monitor")

        async def _kill_librespot(self):
            order.append("_kill_librespot")

        async def _kill_spotify_client(self):
            order.append("_kill_spotify_client")

        async def _stop_oauth_server(self):
            order.append("_stop_oauth_server")

        async def _stop_api_poll(self):
            order.append("_stop_api_poll")

        def _close_storage(self):
            order.append("_close_storage")

    plugin = _FakePlugin()
    asyncio.run(
        lo_mod.teardown_plugin_subsystems(
            plugin,
            decky_mod=SimpleNamespace(logger=MagicMock()),
            include_supervisor_and_timers=False,
        )
    )
    assert "supervisor.shutdown(5.0)" in order
    assert "_close_storage" in order
    assert order.index("supervisor.shutdown(5.0)") < order.index("_close_storage")
    assert plugin._supervisor is None
    assert plugin._cache_evict_task is None
    assert plugin._watchdog_task is None


# ---------------------------------------------------------------------------
# INT-30 (LRCLIB 429 isolation, safe='', scheduler acquire False)
# ---------------------------------------------------------------------------


def test_int_30_lrclib_429_opens_only_lrclib_breaker_and_returns_none():
    lrclib = cb_mod.get_lrclib_breaker()
    spotify = cb_mod.get_breaker("spotify_api")
    lrclib.reset()
    spotify.reset()
    headers = email.message.Message()
    headers["Retry-After"] = "7"
    err = urllib.error.HTTPError("https://lrclib.net/api/get", 429, "Too Many Requests", headers, None)
    try:
        with patch.object(sp_client, "_urlopen_no_redirect", side_effect=err):
            result = sp_client._http_lrclib_request("/api/get", {"track_name": "Song", "artist_name": "Artist"})
        assert result is None
        assert lrclib.is_open()
        assert not spotify.is_open()
    finally:
        lrclib.reset()
        spotify.reset()


def test_int_30_plain_lyrics_quotes_slash_in_artist_name():
    captured_urls: list[str] = []

    def _fake_urlopen(req, timeout=3.5):
        captured_urls.append(req.full_url)
        resp = MagicMock()
        resp.__enter__ = lambda s: s
        resp.__exit__ = lambda s, *a: False
        resp.read.return_value = b'{"lyrics": "For those about to rock"}'
        return resp

    with patch.object(sp_client, "_urlopen_no_redirect", side_effect=_fake_urlopen):
        res = sp_client._fetch_plain_lyrics_fallback("Thunderstruck", "AC/DC")
    assert res == {"syncedLyrics": None, "plainLyrics": "For those about to rock"}
    assert len(captured_urls) == 1
    assert "AC%2FDC" in captured_urls[0]


def test_int_30_pace_outgoing_request_returns_false_when_scheduler_denies():
    with patch.object(sp_client._SCHEDULER, "acquire", return_value=False):
        assert sp_client._pace_outgoing_request(sp_client.PRIORITY_BACKGROUND) is False
    with patch.object(sp_client._SCHEDULER, "acquire", return_value=True):
        assert sp_client._pace_outgoing_request(sp_client.PRIORITY_BACKGROUND) is True


# ---------------------------------------------------------------------------
# INT-31 (input_watch FD leak, baseline suppression, ordering, reused path)
# ---------------------------------------------------------------------------


def test_int_31_input_watch_closes_fd_when_add_reader_fails():
    watcher = input_watch.ControllerInputWatcher(on_button_event=AsyncMock())
    dev = input_watch.DiscoveredDevice(
        path="/dev/hidraw9",
        kind="hidraw",
        vendor_id=input_watch.VALVE_VENDOR_ID,
        product_id=input_watch.DECK_PRODUCT_ID,
    )
    fake_loop = MagicMock()
    fake_loop.add_reader.side_effect = OSError("EPERM")

    with (
        patch("py_modules.integrations.steam.input_watch.asyncio.get_running_loop", return_value=fake_loop),
        patch("py_modules.integrations.steam.input_watch.os.open", return_value=42),
        patch("py_modules.integrations.steam.input_watch.os.close") as mock_close,
    ):
        watcher._apply_discovered_devices([dev])

    mock_close.assert_called_once_with(42)
    assert "/dev/hidraw9" not in watcher._open_devices


def test_int_31_input_watch_suppresses_baseline_and_reopens_reused_path():
    emitted: list[tuple[int, bool, str]] = []

    async def _run():
        watcher = input_watch.ControllerInputWatcher(
            on_button_event=lambda b, p, s: emitted.append((b, p, s))
        )
        watcher._open_devices["/dev/hidraw0"] = input_watch._OpenDevice(
            path="/dev/hidraw0",
            kind="hidraw",
            fd=10,
            vendor_id=input_watch.VALVE_VENDOR_ID,
            product_id=input_watch.DECK_PRODUCT_ID,
        )
        # First report with A pressed (bit 7) is baseline -> no phantom event
        r1 = bytearray(16)
        r1[0] = 0x09
        struct.pack_into("<II", r1, 8, 1 << 7, 0)
        # Second report releases A -> emits (1, False)
        r2 = bytearray(16)
        r2[0] = 0x09
        struct.pack_into("<II", r2, 8, 0, 0)
        reads = [bytes(r1), bytes(r2), BlockingIOError()]

        with patch("py_modules.integrations.steam.input_watch.os.read", side_effect=reads):
            watcher._on_fd_readable("/dev/hidraw0")
            for _ in range(10):
                await asyncio.sleep(0)
                if emitted:
                    break

        assert emitted == [(1, False, "hidraw")]

        # Reused path with different product_id should close old fd and reopen
        new_dev = input_watch.DiscoveredDevice(
            path="/dev/hidraw0",
            kind="hidraw",
            vendor_id=input_watch.VALVE_VENDOR_ID,
            product_id=0x1304,
        )
        loop = asyncio.get_running_loop()
        with (
            patch.object(loop, "add_reader"),
            patch.object(loop, "remove_reader"),
            patch("py_modules.integrations.steam.input_watch.os.close") as mock_close,
            patch("py_modules.integrations.steam.input_watch.os.open", return_value=20),
        ):
            watcher._apply_discovered_devices([new_dev])
        mock_close.assert_called_once_with(10)
        assert watcher._open_devices["/dev/hidraw0"].fd == 20
        assert watcher._open_devices["/dev/hidraw0"].product_id == 0x1304

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# INT-32 (SteamOS mode single DRM probe, non-KDE desktop, battery guard)
# ---------------------------------------------------------------------------


def test_int_32_mode_snapshot_probes_drm_once_and_handles_non_kde_and_battery_error():
    detector = steam_mode.SteamOSModeDetector(drm_root="/nonexistent/drm", has_battery=None)
    with (
        patch.object(steam_mode, "probe_drm_connected", return_value=True) as mock_drm,
        patch.object(steam_mode, "read_power_supply_state", side_effect=RuntimeError("boom")),
    ):
        snap = detector.snapshot(env={"XDG_CURRENT_DESKTOP": "GNOME"})
    assert mock_drm.call_count == 1
    assert snap.mode == "desktop"
    assert snap.drm_connected is True
    assert snap.has_battery is None


# ---------------------------------------------------------------------------
# INT-33 (Binary VDF types, case-insensitive keys, non-string appname, S_ISREG)
# ---------------------------------------------------------------------------


def test_int_33_binary_vdf_supports_ptr_wstring_color_uint64():
    buf = bytearray()
    buf += bytes([vdf_parser._TYPE_DICT]) + b"root\x00"
    buf += bytes([vdf_parser._TYPE_PTR]) + b"ptr\x00" + struct.pack("<I", 0x12345678)
    buf += bytes([vdf_parser._TYPE_COLOR]) + b"col\x00" + struct.pack("<I", 0xAABBCCDD)
    buf += bytes([vdf_parser._TYPE_WSTRING]) + b"ws\x00" + "Hi".encode("utf-16-le") + b"\x00\x00"
    buf += bytes([vdf_parser._TYPE_UINT64]) + b"u64\x00" + struct.pack("<Q", 2**63 + 5)
    buf += bytes([vdf_parser._TYPE_END])
    buf += bytes([vdf_parser._TYPE_END])

    parsed = vdf_parser.parse_binary_vdf(bytes(buf))
    root = parsed["root"]
    assert root["ptr"] == 0x12345678
    assert root["col"] == 0xAABBCCDD
    assert root["ws"] == "Hi"
    assert root["u64"] == 2**63 + 5


def test_int_33_case_insensitive_appmanifest_and_non_regular_file_guard():
    manifest = '"appstate" { "APPID" "420" "NAME" "Half-Life 2" "INSTALLDIR" "hl2" }'
    info = vdf_parser.parse_appmanifest(manifest)
    assert info == {"app_id": 420, "name": "Half-Life 2", "installdir": "hl2"}

    # Non-regular file (e.g. FIFO mode 0o010644) must be rejected
    fake_stat = SimpleNamespace(st_mode=0o010644, st_size=10)
    with (
        patch("py_modules.integrations.steam.vdf_parser.os.path.islink", return_value=False),
        patch("py_modules.integrations.steam.vdf_parser.os.open", return_value=99),
        patch("py_modules.integrations.steam.vdf_parser.os.fstat", return_value=fake_stat),
        patch("py_modules.integrations.steam.vdf_parser.os.close") as mock_close,
    ):
        assert vdf_parser._read_bounded_vdf("/tmp/fake.vdf") is None
    mock_close.assert_called_once_with(99)


def test_int_33_scan_non_steam_games_guards_non_string_appname():
    buf = bytearray()
    buf += bytes([vdf_parser._TYPE_DICT]) + b"Shortcuts\x00"
    buf += bytes([vdf_parser._TYPE_DICT]) + b"0\x00"
    buf += bytes([vdf_parser._TYPE_INT32]) + b"AppName\x00" + struct.pack("<i", 12345)
    buf += bytes([vdf_parser._TYPE_END])
    buf += bytes([vdf_parser._TYPE_END])
    buf += bytes([vdf_parser._TYPE_END])

    with patch.object(vdf_parser, "_read_bounded_vdf", return_value=bytes(buf)):
        games = vdf_parser._scan_non_steam_games(shortcuts_paths=["/tmp/shortcuts.vdf"])
    assert games == []


# ---------------------------------------------------------------------------
# INT-34 (CDP offline progress inf, SVG data URI block, _strip_html)
# ---------------------------------------------------------------------------


def test_int_34_normalize_offline_progress_and_safe_image_url_and_strip_html():
    assert cdp_cache._normalize_offline_progress(float("inf")) == 0
    assert cdp_cache._normalize_offline_progress(float("-inf")) == 0
    assert cdp_cache._normalize_offline_progress(float("nan")) == 0

    assert cdp_client._safe_image_url("data:image/svg+xml;base64,PHN2Zz4=") == ""
    assert cdp_client._safe_image_url("data:image/png;base64,AAAA") == "data:image/png;base64,AAAA"
    assert cdp_client._safe_image_url("https://i.scdn.co/image/abc") == "https://i.scdn.co/image/abc"

    # Single-pass unescape: &amp;lt;b&amp;gt; becomes literal &lt;b&gt; (not <b>)
    assert cdp_client._strip_html("&amp;lt;b&amp;gt;") == "&lt;b&gt;"
    # Bare '<' in linear stripper does not truncate rest of string
    assert cdp_client._strip_html_linear("A < B and C") == "A < B and C"


# ---------------------------------------------------------------------------
# INT-35 (Jam join_url validation & cleanup, set_playlist_mix real failure)
# ---------------------------------------------------------------------------


def test_int_35_jam_rejects_invalid_join_url_and_cleans_up():
    calls: list[str] = []

    def _fake_eval(expr, port=None, timeout=None):
        calls.append(expr)
        if "createSession" in expr:
            return {"ok": True, "active": True, "join_url": "javascript:alert(1)", "guest_count": 0}
        return {"ok": True, "active": False}

    res = cdp_player.cdp_start_spotify_jam(eval_fn=_fake_eval)
    assert res["ok"] is False
    assert res["join_url"] is None
    assert len(calls) == 2  # start + cleanup end call


def test_int_35_set_playlist_mix_reports_failure_when_js_fails():
    def _fake_eval(expr, port=None, timeout=None):
        assert "let applied = false" in expr
        return {"ok": False, "error": "PlaylistMixingAPI setAutoMix/setMixState unavailable or failed"}

    res = cdp_player.cdp_set_playlist_mix("pl123", enabled=True, eval_fn=_fake_eval)
    assert res["ok"] is False


# ---------------------------------------------------------------------------
# INT-36 (Pagination offset > 0, None input guard, batched getAvailability)
# ---------------------------------------------------------------------------


def test_int_36_playlist_tracks_rejects_none_and_uses_offset_in_stop_condition():
    assert cdp_library.cdp_get_playlist_tracks(None)["ok"] is False  # type: ignore[arg-type]

    captured_js: list[str] = []

    def _fake_eval(expr, port=None, timeout=None):
        captured_js.append(expr)
        return {"ok": True, "tracks": [], "total": 100, "offset": 50}

    res = cdp_library.cdp_get_playlist_tracks("abc123", offset=50, eval_fn=_fake_eval)
    assert res["ok"] is True
    assert "(startOffset + tracks.length) >= total" in captured_js[0]

    offline_js: list[str] = []

    def _fake_offline_eval(expr, port=None, timeout=None):
        offline_js.append(expr)
        return {"ok": True, "items": []}

    cdp_offline.cdp_get_offline_status(eval_fn=_fake_offline_eval)
    assert "Promise.all" in offline_js[0]


# ---------------------------------------------------------------------------
# INT-37 (MPRIS status badge, CanSeek PropertiesChanged, D-Bus error names)
# ---------------------------------------------------------------------------


def test_int_37_mpris_status_badge_distinguishes_bus_vs_proxy_unavailable():
    plugin = SimpleNamespace(_settings={"mpris_enabled": True})
    bridge = mpris_service.MprisBridge(plugin)
    assert bridge.get_status_dict()["status"] == "bus_unavailable"
    bridge._bus_registered = True
    assert bridge.get_status_dict()["status"] == "proxy_unavailable"
    bridge._proxy_running = True
    assert bridge.get_status_dict()["status"] == "active"


def test_int_37_mpris_sync_from_plugin_emits_can_seek():
    plugin = SimpleNamespace(
        _settings={"mpris_enabled": True},
        _poll_play_state="playing",
        _repeat_state="off",
        _shuffle_state=False,
        _poll_volume=80,
        _poll_progress_ms=1000,
        _poll_duration_ms=180000,
        _poll_track_id="track123",
        _track_meta={"track_id": "track123", "title": "Song", "artist": "Artist"},
        _last_event={},
    )
    bridge = mpris_service.MprisBridge(plugin)
    fake_session = MagicMock()
    fake_session.emit_properties_changed = AsyncMock()
    bridge._session = fake_session

    with patch("py_modules.integrations.mpris.service.resilience.is_local_device_active", return_value=True):
        asyncio.run(bridge.sync_from_plugin())

    assert fake_session.emit_properties_changed.await_count == 1
    changed = fake_session.emit_properties_changed.await_args.args[0]
    assert "CanSeek" in changed
    assert changed["CanSeek"] == ("b", True)
