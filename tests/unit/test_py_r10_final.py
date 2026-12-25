"""Round 10 final surgical unit tests closing remaining reachable Python lines & branches."""

from __future__ import annotations

import asyncio
import email.message
import io
import os
import tempfile
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.domains.audio import engine as audio_engine
from py_modules.domains.audio import lifecycle as audio_lifecycle
from py_modules.domains.library import (
    catalog,
    discovery_mixes,
    discovery_releases,
    playlists_cleaner,
)
from py_modules.domains.playback import controls, fsm, local_player, polling
from py_modules.features import spectrum, stats


def _http_err(code: int, body: bytes = b"{}") -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        "https://api.spotify.com/test",
        code,
        f"HTTP {code}",
        email.message.Message(),
        io.BytesIO(body),
    )


def _plugin(**kw) -> SimpleNamespace:
    base = {
        "_settings": {"audio_backend": "librespot"},
        "_ensure_token": AsyncMock(return_value="tok"),
        "_annotate_tracks_liked": AsyncMock(),
        "_spotify_client_process": None,
        "_process": None,
        "_ai_dj_active": False,
        "_ai_dj_speaking": False,
        "_poll_play_state": "paused",
        "_poll_progress_ms": 0,
        "_poll_duration_ms": 0,
        "_poll_updated_at": 0.0,
        "_context_uri": "",
        "_track_meta": None,
        "_playback_fsm": None,
        "_stable_start": 0.0,
        "_crash_timestamps": [],
        "_storage": None,
        "_bookmark_manager": None,
        "_spectrum_analyzer": None,
        "_last_event": None,
        "_is_spotify_client_running": lambda: False,
        "_auto_transfer_and_play": AsyncMock(return_value={"ok": False, "error": "no device"}),
        "start_librespot": AsyncMock(return_value={"ok": False}),
        "start_spotify_client": AsyncMock(return_value={"ok": False}),
    }
    base.update(kw)
    return SimpleNamespace(**base)


def test_engine_sink_inputs_no_valid_block_and_cdp_fragmented_ws() -> None:
    """Cover engine.py [249, 253] and [486, 441]."""
    assert audio_engine.resolve_spotify_sink_input_ids("Sink Input #abc\n  media.name = spotify") == []

    class FakeSock:
        def __init__(self) -> None:
            # Handshake followed by fragmented WS text frame:
            # fin=0 opcode=1 len=4 ("{\"id"), then fin=1 opcode=0 len=18 (":1,\"result\":{\"ok\":1}}")
            part1 = b'{"id"'
            part2 = b':1,"result":{"ok":1}}'
            frame1 = bytes([0x01, len(part1)]) + part1
            frame2 = bytes([0x80, len(part2)]) + part2
            self._buf = bytearray(b"HTTP/1.1 101 Switching Protocols\r\n\r\n" + frame1 + frame2)

        def sendall(self, data: bytes) -> None:
            return None

        def recv(self, n: int) -> bytes:
            if not self._buf:
                return b""
            chunk = bytes(self._buf[:n])
            del self._buf[:n]
            return chunk

        def close(self) -> None:
            return None

    fake_target = {"webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/page/1"}
    with (
        patch.object(audio_engine, "_cdp_get_page_target", return_value=fake_target),  # -- seam
        patch.object(audio_engine.socket, "create_connection", return_value=FakeSock()),
    ):
        res = audio_engine._cdp_call("Runtime.evaluate", {"expression": "1"})
    assert res == {"ok": 1}


def test_lifecycle_crash_reset_after_stable_threshold() -> None:
    """Cover lifecycle.py [685] and [684, 685]."""
    polls = iter([None, None, 1])

    class FakeProc:
        returncode = 1

        def poll(self) -> int | None:
            return next(polls)

    p = _plugin(
        _process=FakeProc(),
        _crash_timestamps=[1.0, 2.0],
        _pa_volume_boosted=True,
        _refresh_audio_stream_info=AsyncMock(),
    )
    # Keep per-tick elapsed <= SUSPEND_THRESHOLD (30s) while advancing past STABLE_THRESHOLD (60s).
    mono_values = iter([0.0, 0.0, 25.0, 50.0, 75.0, 75.0])
    sleep_calls = 0

    async def fake_sleep(_delay: float) -> None:
        nonlocal sleep_calls
        sleep_calls += 1
        if sleep_calls >= 3:
            raise asyncio.CancelledError()

    fake_time = SimpleNamespace(monotonic=lambda: next(mono_values))
    with (
        patch.object(audio_lifecycle, "time", fake_time),
        patch.object(audio_lifecycle, "decky") as mock_decky,
        patch.object(audio_lifecycle, "asyncio") as mock_aio,
    ):
        mock_decky.emit = AsyncMock()
        mock_aio.CancelledError = asyncio.CancelledError
        mock_aio.sleep = AsyncMock(side_effect=fake_sleep)
        asyncio.run(audio_lifecycle._monitor_process(p))
    assert p._crash_timestamps == [75.0]


def test_catalog_403_non_403_and_album_non_dict_non_exception() -> None:
    """Cover catalog.py [76, 91] and [166, 168]."""
    p = _plugin()
    with patch.object(catalog, "_exec", AsyncMock(side_effect=_http_err(500))):  # -- seam
        res = asyncio.run(catalog.get_liked_tracks(p))
    assert res["ok"] is False

    gather_returns = [None, {"items": [{"id": "t1", "name": "Song", "artists": [{"name": "A"}]}], "total": 1}]
    with patch.object(catalog.asyncio, "gather", AsyncMock(return_value=gather_returns)):
        res_album = asyncio.run(catalog.get_album_tracks(p, "4aawyAB9vmqN3uQ7FjRGTy"))
    assert res_album["ok"] is True
    assert len(res_album["tracks"]) == 1


def test_discovery_mixes_missing_uri_empty_pid_and_artist_fallback() -> None:
    """Cover discovery_mixes.py [397], [396, 397], [412, 409], and [589, 609]."""
    p = _plugin()
    cdp_items = [
        {"name": "Discover Weekly", "owner_id": "spotify", "uri": "", "id": ""},
        {"name": "Daily Mix 1", "owner_id": "spotify", "uri": "spotify:playlist:", "id": ""},
    ]
    recent_data = {
        "items": [
            {
                "track": {"name": "Track", "artists": [{"name": "Artist"}], "album": {}},
                "context": {"uri": "spotify:artist:123"},
            }
        ]
    }

    async def fake_exec(fn, *args, **kwargs):
        if fn is discovery_mixes.cdp_fetch_discovery_mixes:
            return {"ok": True, "items": cdp_items}
        if args and args[0] == "me/player/recently-played":
            return recent_data
        return {"items": [], "total": 0}

    with (
        patch.object(discovery_mixes, "is_spotify_client_running", return_value=True),
        patch.object(discovery_mixes, "_exec", AsyncMock(side_effect=fake_exec)),  # -- seam
        patch.object(discovery_mixes, "_load_profile_discovery_mixes_cache", AsyncMock(return_value={})),  # -- seam
        patch.object(discovery_mixes, "_save_profile_discovery_mixes_cache", AsyncMock()),  # -- seam
        patch.object(discovery_mixes, "_search_missing_core_mixes", AsyncMock(return_value=[])),  # -- seam
    ):
        res = asyncio.run(discovery_mixes._fetch_made_for_you_section("tok", p))
    assert res["fallback"] is False

    async def fake_exec_fallback(fn, *args, **kwargs):
        if args and args[0] == "me/player/recently-played":
            return recent_data
        return {"items": [], "total": 0}

    with (
        patch.object(discovery_mixes, "is_spotify_client_running", return_value=False),
        patch.object(discovery_mixes, "_exec", AsyncMock(side_effect=fake_exec_fallback)),  # -- seam
        patch.object(discovery_mixes, "_load_profile_discovery_mixes_cache", AsyncMock(return_value={})),  # -- seam
        patch.object(discovery_mixes, "_search_missing_core_mixes", AsyncMock(return_value=[])),  # -- seam
    ):
        fb = asyncio.run(discovery_mixes._fetch_made_for_you_section("tok", p))
    assert fb["fallback"] is True
    assert fb["made_for_you"] == []


def test_discovery_releases_following_page_cap() -> None:
    """Cover discovery_releases.py [600, 647]."""
    following_calls = 0

    async def fake_exec(fn, *args, **kwargs):
        nonlocal following_calls
        endpoint = args[0] if args else ""
        if endpoint == "me/following":
            following_calls += 1
            return {
                "artists": {
                    "items": [{"id": f"a{following_calls}", "name": f"Artist {following_calls}"}],
                    "cursors": {"after": f"cur{following_calls}"},
                }
            }
        return {"items": []}

    p = _plugin()
    with (
        patch.object(discovery_releases, "_exec", AsyncMock(side_effect=fake_exec)),  # -- seam
        patch.object(discovery_releases, "is_rate_limit_breaker_open", return_value=False),
        patch.object(discovery_releases, "_NEW_DROPS_MAX_FOLLOWING_PAGES", 2),  # -- seam
    ):
        res = asyncio.run(discovery_releases.get_new_drops(p))
    assert following_calls == 2
    assert isinstance(res, dict)


def test_playlists_cleaner_multipage_and_smart_shuffle_ok() -> None:
    """Cover playlists_cleaner.py [206, 97], [586], and [584, 586]."""
    p = _plugin()
    pages = [
        {
            "snapshot_id": "snap1",
            "total": 2,
            "items": [
                {
                    "track": {
                        "id": "t1",
                        "uri": "spotify:track:1",
                        "name": "One",
                        "artists": [{"name": "A"}],
                        "duration_ms": 1000,
                    }
                }
            ],
        },
        {
            "snapshot_id": "snap1",
            "total": 2,
            "items": [
                {
                    "track": {
                        "id": "t2",
                        "uri": "spotify:track:2",
                        "name": "Two",
                        "artists": [{"name": "B"}],
                        "duration_ms": 1000,
                    }
                }
            ],
        },
    ]

    async def fake_scan_exec(fn, *args, **kwargs):
        endpoint = args[0] if args else ""
        if endpoint.endswith("/items"):
            return pages.pop(0)
        return {"snapshot_id": "snap1"}

    with patch.object(playlists_cleaner, "_exec", AsyncMock(side_effect=fake_scan_exec)):  # -- seam
        scan_res = asyncio.run(playlists_cleaner.scan_playlist_issues(p, "37i9dQZF1DXcBWIGoYBM5M"))
    assert scan_res["ok"] is True
    assert scan_res["total_scanned"] == 2

    mock_tracks = {"ok": True, "tracks": [{"uri": "spotify:track:1"}, {"uri": "spotify:track:2"}]}
    with patch.object(playlists_cleaner, "get_playlist_tracks", AsyncMock(return_value=mock_tracks)):
        shuf_res = asyncio.run(playlists_cleaner.smart_shuffle_playlist(p, "37i9dQZF1DXcBWIGoYBM5M"))
    assert shuf_res["ok"] is True
    assert shuf_res["total_count"] == 2


def test_controls_play_tracks_404_and_403_cdp_fallback_fail() -> None:
    """Cover controls.py [754, 759] and [760, 765]."""
    p = _plugin()
    with (
        patch.object(controls, "_exec", AsyncMock(side_effect=_http_err(404))),  # -- seam
        patch.object(controls, "get_devices", AsyncMock(return_value={"devices": []})),
        patch.object(controls, "_try_cdp_play_fallback", AsyncMock(return_value={"ok": False})),  # -- seam
    ):
        res_404 = asyncio.run(controls.play_tracks(p, context_uri="spotify:playlist:abc"))
    assert res_404["ok"] is False

    with (
        patch.object(controls, "_exec", AsyncMock(side_effect=_http_err(403))),  # -- seam
        patch.object(controls, "_try_cdp_play_fallback", AsyncMock(return_value={"ok": False})),  # -- seam
    ):
        res_403 = asyncio.run(controls.play_tracks(p, context_uri="spotify:playlist:abc"))
    assert res_403["ok"] is False


def test_fsm_lower_priority_recovery_from_degraded() -> None:
    """Cover fsm.py [261, 264]."""
    now = 100.0
    machine = fsm.PlaybackStateMachine(clock=lambda: now)
    machine.apply_event(source="onevent", state="reconnecting", is_local_device=True)
    snap = machine.apply_event(source="web_api", state="playing", is_local_device=True)
    assert snap.state == "playing"


def test_local_player_ipc_read_limit_and_pause_if_active_idle() -> None:
    """Cover local_player.py [342, 369], [357, 343], and [658, 660]."""
    p = _plugin()
    mgr = local_player.LocalPlayerManager(p)
    with tempfile.TemporaryDirectory() as tmpdir:
        sock_path = os.path.join(tmpdir, "mpv.sock")
        Path(sock_path).touch()
        mgr._ipc_socket_path = sock_path

        class FakeUnixSock:
            def __init__(self, *_args) -> None:
                self._sent = False

            def settimeout(self, _t: float) -> None:
                return None

            def connect(self, _p: str) -> None:
                return None

            def sendall(self, _b: bytes) -> None:
                return None

            def recv(self, _n: int) -> bytes:
                if not self._sent:
                    self._sent = True
                    # Non-matching request_id without "event" key -> [357, 343]
                    return b'{"request_id":999,"other":1}\n' + b"x" * 10
                return b"y" * 10

            def close(self) -> None:
                return None

        with (
            patch.object(local_player.socket, "socket", FakeUnixSock),
            patch.object(local_player, "_IPC_READ_LIMIT", 5),  # -- seam
        ):
            out = mgr._send_mpv_ipc(["get_property", "time-pos"], timeout=0.2)
    assert out is None

    mgr.is_active = True
    mgr.is_playing = False
    mgr.active_source = "local"
    assert asyncio.run(mgr.pause_if_active()) is False
    assert mgr.active_source == "spotify"


def test_polling_cdp_interlude_no_is_playing_and_fsm_idle() -> None:
    """Cover polling.py [223, 227] and [464, 467]."""
    p = _plugin(_is_spotify_client_running=lambda: True)
    ctx_info = ("", "unknown", None, False, False)
    cdp_prefetched = {"ok": True, "context_uri": "spotify:playlist:dj", "is_dj_interlude": True, "is_playing": None}
    cdp, is_playing = asyncio.run(polling._read_cdp_interlude(p, cdp_prefetched, True, ctx_info))
    assert is_playing is True
    assert cdp["dj_speaking"] is True

    fake_fsm = MagicMock()
    fake_fsm.apply_event.return_value = SimpleNamespace(state="idle")
    p_fsm = _plugin(_playback_fsm=fake_fsm, _poll_play_state="paused")
    with patch.object(polling, "decky") as mock_decky:
        mock_decky.emit = AsyncMock()
        asyncio.run(polling._apply_playback_state(p_fsm, {}, "t1", 0, 1000, False, None))
    assert p_fsm._poll_play_state == "paused"


def test_spectrum_capture_loop_eq_recheck_no_direct_and_exit() -> None:
    """Cover spectrum.py [282, 323] and [289, 291]."""
    analyzer = spectrum.SpectrumAnalyzer(_plugin())
    analyzer._active = True

    class FakeStdout:
        async def readexactly(self, n: int) -> bytes:
            analyzer._active = False
            return b"\x00" * n

    fake_proc = SimpleNamespace(stdout=FakeStdout())
    resolve_calls = 0

    def fake_resolve(_stdout, pids=None, include_eq_output=False):
        nonlocal resolve_calls
        resolve_calls += 1
        if resolve_calls == 1:
            return []  # Triggers using_eq_fallback = True
        if resolve_calls == 2:
            return ["42"]  # EQ output id
        return []  # Recheck returns no direct numeric ids -> [289, 291]

    mono = iter([0.0, 2.0, 2.0, 2.0])
    fake_time = SimpleNamespace(monotonic=lambda: next(mono))
    with (
        patch.object(spectrum.shutil, "which", return_value="/usr/bin/parec"),
        patch.object(spectrum, "_get_pactl_sink_inputs_stdout", AsyncMock(return_value="")),  # -- seam
        patch.object(spectrum, "resolve_spotify_sink_input_ids", side_effect=fake_resolve),
        patch.object(spectrum.asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc)),
        patch.object(spectrum.asyncio, "to_thread", AsyncMock(return_value=[0.1] * spectrum.NUM_BANDS)),
        patch.object(spectrum, "time", fake_time),
        patch.object(analyzer, "_terminate_proc", AsyncMock()),  # -- seam
        patch.object(analyzer, "_collect_spotify_pids", return_value=set()),  # -- seam
    ):
        asyncio.run(analyzer._capture_loop())
    assert resolve_calls == 3


def test_stats_get_stats_skips_non_dict_game_entry() -> None:
    """Cover stats.py [511] and [510, 511]."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tracker = stats.StatsTracker(stats_file=os.path.join(tmpdir, "stats.json"))
        tracker._data = {
            "days": {
                "2026-01-01": {
                    "games": {"123": "not-a-dict"},
                }
            }
        }
        res = tracker.get_stats(time_range="all_time")
    assert res["game_pairings"] == []
