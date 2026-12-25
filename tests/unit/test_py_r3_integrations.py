"""Round 3 coverage gap tests for py_modules/integrations/*."""

from __future__ import annotations

import asyncio
import io
import json
import os
import struct
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from py_modules.integrations.mpris import worker_manager as wm
from py_modules.integrations.spotify import client as sp_client
from py_modules.integrations.spotify import lyrics_client as lc
from py_modules.integrations.spotify import oauth_server as oa
from py_modules.integrations.steam import vdf_parser as vdf


class _FakeWriter:
    def __init__(self) -> None:
        self.data = bytearray()
        self.closed = False

    def write(self, chunk: bytes) -> None:
        self.data.extend(chunk)

    async def drain(self) -> None:
        return None

    def close(self) -> None:
        self.closed = True

    async def wait_closed(self) -> None:
        return None


class _FakeReader:
    def __init__(self, chunks: list[bytes]) -> None:
        self._chunks = list(chunks)

    async def read(self, _n: int = -1) -> bytes:
        if not self._chunks:
            return b""
        return self._chunks.pop(0)


# ---------------------------------------------------------------------------
# py_modules/integrations/spotify/oauth_server.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_confirm_pending_client_id_invalid_and_emit(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = SimpleNamespace(
        _settings={},
        _pending_client_id="not-valid!!!",
        _pending_client_id_expires_at=time.monotonic() + 60.0,
        _oauth_session_nonce="abc",
        _oauth_last_activity=0.0,
        _save_settings=lambda: None,
    )
    res = await oa.confirm_pending_client_id(plugin)
    assert res == {"ok": False, "pending": False, "error": "invalid_pending_client_id"}

    emitted: list[tuple[str, object]] = []

    async def _fake_emit(event: str, payload: object = None) -> None:
        emitted.append((event, payload))

    monkeypatch.setattr(oa.decky, "emit", _fake_emit)
    valid_id = "a" * 32
    plugin._pending_client_id = valid_id
    plugin._pending_client_id_expires_at = time.monotonic() + 60.0
    plugin._public_settings_payload = lambda: {"spotify_client_id": valid_id}
    res2 = await oa.confirm_pending_client_id(plugin)
    assert res2 == {"ok": True, "pending": False}
    assert emitted == [("settings_changed", {"spotify_client_id": valid_id})]


@pytest.mark.asyncio
async def test_reject_pending_client_id_when_none_pending() -> None:
    plugin = SimpleNamespace(
        _pending_client_id=None,
        _pending_client_id_expires_at=0.0,
        _oauth_session_nonce="abc",
    )
    res = await oa.reject_pending_client_id(plugin)
    assert res == {"ok": True, "pending": False}


@pytest.mark.asyncio
async def test_handle_oauth_http_unknown_path_returns_404_and_header_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sent: list[tuple[int, str]] = []

    async def _send_resp(_w, status: int, msg: str) -> None:
        sent.append((status, msg))

    plugin = SimpleNamespace(
        _send_http_response=_send_resp,
        _oauth_last_activity=0.0,
    )
    raw = b"GET /does-not-exist HTTP/1.1\r\nHost: localhost\r\nBadHeaderLine\r\n\r\n"
    await oa._handle_oauth_connection(plugin, _FakeReader([raw]), _FakeWriter())
    assert sent == [(404, "Not found")]

    # Header read deadline exceeded
    now = {"t": 10.0}

    def _advancing_monotonic() -> float:
        now["t"] += 100.0
        return now["t"]

    monkeypatch.setattr(time, "monotonic", _advancing_monotonic)
    writer2 = _FakeWriter()
    await oa._handle_oauth_connection(plugin, _FakeReader([b"GET /"]), writer2)
    assert writer2.closed is True


@pytest.mark.asyncio
async def test_read_http_body_deadline_exceeded(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = {"n": 0}

    def _mono() -> float:
        calls["n"] += 1
        return 100.0 if calls["n"] >= 2 else 0.0

    monkeypatch.setattr(time, "monotonic", _mono)
    with pytest.raises(TimeoutError, match="body read deadline"):
        await oa._read_request_body(
            SimpleNamespace(),
            _FakeReader([b"x"]),
            {"content-length": "10"},
            b"",
            deadline=1.0,
            writer=_FakeWriter(),
        )


@pytest.mark.asyncio
async def test_handle_auth_redirect_conflict_when_state_active() -> None:
    sent: list[tuple[int, str]] = []

    async def _send_resp(_w, status: int, msg: str) -> None:
        sent.append((status, msg))

    plugin = SimpleNamespace(
        _oauth_session_nonce="good-nonce",
        _oauth_session_nonce_expires_at=time.monotonic() + 60.0,
        _oauth_state="already-active",
        _oauth_last_activity=0.0,
        _send_http_response=_send_resp,
    )
    await oa._handle_auth_redirect(plugin, "nonce=good-nonce", _FakeWriter())
    assert sent == [(409, "OAuth flow already in progress")]


@pytest.mark.asyncio
async def test_send_html_unknown_status_code() -> None:
    writer = _FakeWriter()
    await oa._send_html(SimpleNamespace(), writer, 599, "<p>hi</p>")
    assert b"599 Unknown" in writer.data
    assert writer.closed is True


@pytest.mark.asyncio
async def test_handle_oauth_callback_add_account_edge_cases(monkeypatch: pytest.MonkeyPatch) -> None:
    sent: list[tuple[int, str]] = []

    async def _send_resp(_w, status: int, msg: str) -> None:
        sent.append((status, msg))

    async def _fake_exec(fn, *args, **_kw):
        return fn(*args)

    monkeypatch.setattr(oa, "_exec", _fake_exec)

    def _make_plugin(pm=None):
        return SimpleNamespace(
            _oauth_state="st1",
            _pkce_verifier="ver",
            _oauth_client_id="cid1234",
            _oauth_purpose="add_account",
            _oauth_redirect_uri="http://127.0.0.1:8888/callback",
            _oauth_last_activity=0.0,
            _send_http_response=_send_resp,
            _send_html=AsyncMock(),
            _stop_oauth_server=AsyncMock(),
            _profiles_manager=pm,
            _settings={"spotify_client_id": "cid1234"},
        )

    # 1. Missing access_token
    monkeypatch.setattr(oa, "_spotify_token_request", lambda *_a, **_kw: {"refresh_token": "r"})
    await oa._complete_oauth_callback(_make_plugin(), "c", "ver", _FakeWriter())
    assert sent[-1][0] == 500

    # 2. Invalid /v1/me profile
    monkeypatch.setattr(oa, "_spotify_token_request", lambda *_a, **_kw: {"access_token": "a", "refresh_token": "r"})
    monkeypatch.setattr(oa, "_spotify_api_request", lambda *_a, **_kw: {"display_name": "No ID"})
    await oa._complete_oauth_callback(_make_plugin(pm=SimpleNamespace()), "c", "ver", _FakeWriter())
    assert sent[-1][0] == 502

    # 3. Missing profile manager
    monkeypatch.setattr(oa, "_spotify_api_request", lambda *_a, **_kw: {"id": "u1"})
    await oa._complete_oauth_callback(_make_plugin(pm=None), "c", "ver", _FakeWriter())
    assert sent[-1][0] == 500


@pytest.mark.asyncio
async def test_refresh_token_pm_save_errors_handled(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _fake_exec(fn, *args, **_kw):
        return fn(*args)

    monkeypatch.setattr(oa, "_exec", _fake_exec)
    monkeypatch.setattr(oa.decky, "emit", AsyncMock())

    failing_pm = SimpleNamespace(
        get_active_profile_id=lambda: "p1",
        get_tokens=lambda _pid: (_ for _ in ()).throw(RuntimeError("disk full")),
        save_tokens=lambda _pid, _tok: None,
    )
    plugin = SimpleNamespace(
        _refresh_token="rtok",
        _access_token="old",
        _token_expires_at=0.0,
        _token_retry_at=0.0,
        _token_lock=asyncio.Lock(),
        _settings={"spotify_client_id": "cid1234"},
        _save_settings=lambda: None,
        _profiles_manager=failing_pm,
    )

    monkeypatch.setattr(
        oa,
        "_spotify_token_request",
        lambda *_a, **_kw: {"access_token": "new", "expires_in": 3600},
    )
    tok = await oa._ensure_token(plugin)
    assert tok == "new"

    err_body = io.BytesIO(json.dumps({"error": "invalid_grant"}).encode("utf-8"))
    http_err = urllib.error.HTTPError("https://accounts.spotify.com", 400, "Bad Request", {}, err_body)
    plugin._token_expires_at = 0.0
    plugin._token_retry_at = 0.0
    monkeypatch.setattr(oa, "_spotify_token_request", lambda *_a, **_kw: (_ for _ in ()).throw(http_err))
    tok2 = await oa._ensure_token(plugin)
    assert tok2 is None


@pytest.mark.asyncio
async def test_switch_active_profile_error_branches(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(oa.decky, "emit", AsyncMock())
    pm_bad_id = SimpleNamespace(get_tokens=lambda _pid: (_ for _ in ()).throw(ValueError("bad_id")))
    plugin = SimpleNamespace(_profiles_manager=pm_bad_id, _settings={})
    assert await oa.switch_active_profile(plugin, "bad!") == {"ok": False, "error": "bad_id"}

    pm_missing = SimpleNamespace(get_tokens=lambda _pid: {}, list_profiles=lambda: [])
    plugin._profiles_manager = pm_missing
    assert await oa.switch_active_profile(plugin, "missing") == {"ok": False, "error": "not_found"}

    pm_fail_set = SimpleNamespace(
        get_tokens=lambda _pid: {"access_token": "a"},
        list_profiles=lambda: [{"profile_id": "p1"}],
        set_active_profile=lambda _pid: {"ok": False, "error": "cannot_activate"},
    )
    plugin._profiles_manager = pm_fail_set
    plugin._poll_play_state = "playing"
    import py_modules.domains.playback.controls as playback_controls

    monkeypatch.setattr(playback_controls, "control_playback", AsyncMock(side_effect=RuntimeError("pause err")))
    res = await oa.switch_active_profile(plugin, "p1")
    assert res == {"ok": False, "error": "cannot_activate"}


# ---------------------------------------------------------------------------
# py_modules/integrations/spotify/lyrics_client.py
# ---------------------------------------------------------------------------


def test_lyrics_default_urlopen_no_redirect_builds_opener(monkeypatch: pytest.MonkeyPatch) -> None:
    class _FakeOpener:
        def open(self, req, timeout: float):
            return {"url": req.full_url, "timeout": timeout}

    monkeypatch.setattr(urllib.request, "build_opener", lambda *_a: _FakeOpener())
    req = urllib.request.Request("https://example.com/lyrics")
    res = lc._default__urlopen_no_redirect(req, timeout=2.5)
    assert res == {"url": "https://example.com/lyrics", "timeout": 2.5}


def test_lyrics_cache_eviction_and_safe_path_errors(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    lc._clear_lyrics_cache()
    monkeypatch.setattr(lc, "_lyrics_cache_dir", lambda: str(tmp_path))
    monkeypatch.setattr(lc, "_CACHE_MAX_ENTRIES", 1)

    # Seed an LRC file on disk
    lrc_path = tmp_path / "Artist - Song [abc123].lrc"
    lrc_path.write_text("[00:01.00]Hello\n", encoding="utf-8")

    # Fill memory cache to trigger eviction in _put_cached_lyrics
    lc._put_cached_lyrics("first1", {"ok": True, "synced_lyrics": "[00:01.00]One"}, artist="A", title="One")
    lc._put_cached_lyrics("second2", {"ok": True, "synced_lyrics": "[00:01.00]Two"}, artist="A", title="Two")
    assert len(lc._LYRICS_CACHE) == 1

    # Load from disk while at capacity to trigger eviction in _get_cached_lyrics
    got = lc._get_cached_lyrics("abc123")
    assert got is not None
    assert "Hello" in (got.get("synced_lyrics") or "")

    # _resolve_safe_cache_path raising ValueError in find and put
    monkeypatch.setattr(
        lc,
        "_resolve_safe_cache_path",
        lambda *_a, **_kw: (_ for _ in ()).throw(ValueError("unsafe")),
    )
    assert lc._find_lrc_by_track_id("abc123") is None
    lc._put_cached_lyrics("third3", {"ok": True, "synced_lyrics": "[00:01.00]Three"}, artist="A", title="Three")


def test_lyrics_disk_read_and_write_exceptions(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    lc._clear_lyrics_cache()
    monkeypatch.setattr(lc, "_lyrics_cache_dir", lambda: str(tmp_path))
    lrc_path = tmp_path / "Artist - Song [errkey].lrc"
    lrc_path.write_text("[00:01.00]Hi\n", encoding="utf-8")
    monkeypatch.setattr(lc, "_parse_lrc_content", lambda _s: (_ for _ in ()).throw(RuntimeError("bad lrc")))
    assert lc._get_cached_lyrics("errkey") is None

    monkeypatch.setattr(os, "replace", lambda *_a: (_ for _ in ()).throw(OSError("readonly")))
    lc._put_cached_lyrics("wrfail", {"ok": True, "synced_lyrics": "[00:01.00]Line"}, artist="A", title="T")
    assert "wrfail" in lc._LYRICS_CACHE


def test_lyrics_score_instrumental_and_netease_empty_lrc(monkeypatch: pytest.MonkeyPatch) -> None:
    score = lc._rank_candidate(
        {"instrumental": True, "trackName": "Intro", "artistName": "Band", "duration": 60},
        "Intro",
        "Band",
        60,
    )
    assert score > 200

    class _FakeResp:
        def __init__(self, payload: dict) -> None:
            self._data = json.dumps(payload).encode("utf-8")

        def read(self, _n: int = -1) -> bytes:
            return self._data

        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return False

    responses = iter([
        _FakeResp({"result": {"songs": [{"id": 123, "name": "Song", "ar": [{"name": "Artist"}]}]}}),
        _FakeResp({"lrc": {"lyric": ""}}),
    ])
    monkeypatch.setattr(lc, "_call_client", lambda _name, _default: (lambda *_a, **_kw: next(responses)))
    assert lc._impl__fetch_netease_lyrics("Song", "Artist") is None


def test_fetch_lyrics_sync_fallback_branches(monkeypatch: pytest.MonkeyPatch) -> None:
    lc._clear_lyrics_cache()
    monkeypatch.setattr(lc, "_get_cached_lyrics", lambda _k: None)
    monkeypatch.setattr(lc, "_put_cached_lyrics", lambda *_a, **_kw: None)

    def _dispatch(name: str, _default):
        if name == "_fetch_plain_lyrics_fallback":
            return lambda *_a, **_kw: {"syncedLyrics": None, "plainLyrics": "Plain line"}
        return lambda *_a, **_kw: None

    monkeypatch.setattr(lc, "_call_client", _dispatch)
    res = lc._fetch_lyrics_sync("My Song (Remastered 2020)", "Lead, Guest", 180000, provider_offset=0)
    assert res["ok"] is True
    assert res["plain_lyrics"] == "Plain line"


# ---------------------------------------------------------------------------
# py_modules/integrations/mpris/worker_manager.py
# ---------------------------------------------------------------------------


def test_parse_unix_bus_socket_without_unix_path_part() -> None:
    assert wm._parse_unix_bus_socket("tcp:host=127.0.0.1;unix:path=") == ""
    assert wm._parse_unix_bus_socket("tcp:host=127.0.0.1;other=1;unix:path=foo") == "foo"
    assert wm._parse_unix_bus_socket("tcp:host=127.0.0.1;unix:path=/tmp/bus") == "/tmp/bus"
    assert wm._parse_unix_bus_socket("foo;unix:path=bar") == "bar"
    assert wm._parse_unix_bus_socket("unix:path=/run/user/1000/bus") == "/run/user/1000/bus"
    assert wm._parse_unix_bus_socket("x=unix:path=/tmp/a") is None


@pytest.mark.asyncio
async def test_mpris_bridge_start_non_root_calls_inprocess(monkeypatch: pytest.MonkeyPatch) -> None:
    bridge = wm.MprisBridge(plugin=SimpleNamespace(_settings={"mpris_enabled": True}))
    monkeypatch.setattr(os, "geteuid", lambda: 1000)
    inproc = AsyncMock()
    monkeypatch.setattr(bridge, "_start_inprocess_session", inproc)
    monkeypatch.setattr(bridge, "_ensure_mpris_proxy", AsyncMock())
    monkeypatch.setattr(bridge, "sync_from_plugin", AsyncMock())
    await bridge.start()
    inproc.assert_awaited_once()


@pytest.mark.asyncio
async def test_mpris_bridge_start_worker_error_terminates_proc(monkeypatch: pytest.MonkeyPatch) -> None:
    bridge = wm.MprisBridge(plugin=SimpleNamespace(_settings={}))
    fake_proc = SimpleNamespace(stdout=None, stdin=None, terminate=lambda: None, wait=AsyncMock())

    async def _create_subproc(*_a, **_kw):
        return fake_proc

    monkeypatch.setattr(asyncio, "create_subprocess_exec", _create_subproc)
    monkeypatch.setattr(asyncio, "create_task", lambda _coro: (_ for _ in ()).throw(RuntimeError("task fail")))
    monkeypatch.setattr(bridge, "_terminate_async_proc", AsyncMock())

    await bridge._start_worker()
    assert bridge._running is False


@pytest.mark.asyncio
async def test_mpris_bridge_read_worker_loop_exceptions() -> None:
    bridge = wm.MprisBridge(plugin=SimpleNamespace(_settings={}))

    class _CancelStdout:
        async def readline(self) -> bytes:
            raise asyncio.CancelledError()

    bridge._worker_proc = SimpleNamespace(stdout=_CancelStdout())
    with pytest.raises(asyncio.CancelledError):
        await bridge._read_worker_loop()

    class _BoomStdout:
        async def readline(self) -> bytes:
            raise RuntimeError("broken pipe")

    bridge._worker_proc = SimpleNamespace(stdout=_BoomStdout())
    await bridge._read_worker_loop()
    assert bridge._bus_registered is False
    assert bridge._running is False


@pytest.mark.asyncio
async def test_mpris_bridge_inprocess_session_and_proxy_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sock = tmp_path / "bus"
    sock.write_text("", encoding="utf-8")
    bridge = wm.MprisBridge(plugin=SimpleNamespace(_settings={}))
    monkeypatch.setattr(wm, "DBUS_SESSION_BUS_ADDRESS", f"unix:path={sock}")
    monkeypatch.setattr(os, "path", os.path)

    async def _fake_open(_path):
        return object(), _FakeWriter()

    class _FakeSession:
        def __init__(self, *_a, **_kw) -> None:
            self.bus_registered = False

        async def register(self) -> None:
            return None

        async def close(self) -> None:
            return None

    monkeypatch.setattr(asyncio, "open_unix_connection", _fake_open)
    monkeypatch.setattr(wm, "_get_dbus_session_cls", lambda: _FakeSession)
    await bridge._start_inprocess_session()
    assert bridge._bus_registered is False
    assert bridge._running is False

    class _FailingSession(_FakeSession):
        async def register(self) -> None:
            raise RuntimeError("dbus fail")

    monkeypatch.setattr(wm, "_get_dbus_session_cls", lambda: _FailingSession)
    await bridge._start_inprocess_session()
    assert bridge._bus_registered is False

    monkeypatch.setattr(
        asyncio,
        "create_subprocess_exec",
        AsyncMock(side_effect=RuntimeError("no pgrep")),
    )
    await bridge._ensure_mpris_proxy()
    assert bridge._proxy_running is False


# ---------------------------------------------------------------------------
# py_modules/integrations/steam/vdf_parser.py
# ---------------------------------------------------------------------------


def test_vdf_discover_games_with_libraryfolders_and_icon_checks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    steam_root = tmp_path / "steam"
    extra_lib = tmp_path / "extra_lib"
    (steam_root / "steamapps").mkdir(parents=True)
    (extra_lib / "steamapps").mkdir(parents=True)
    (steam_root / "steamapps" / "libraryfolders.vdf").write_text(
        f'"libraryfolders" {{ "0" {{ "path" "{extra_lib}" }} }}',
        encoding="utf-8",
    )
    (extra_lib / "steamapps" / "appmanifest_123.acf").write_text(
        '"AppState" { "appid" "123" "name" "TestGame" }',
        encoding="utf-8",
    )
    monkeypatch.setattr(vdf, "_steam_roots", lambda: [str(steam_root)])
    games = vdf._scan_steam_games()
    assert any(g["app_id"] == 123 for g in games)

    assert vdf._icon_path_allowed(str(tmp_path / "a.png"), extra_roots=("", str(tmp_path))) is True
    assert vdf._read_image_data_uri(str(tmp_path / "bad.txt"), extra_roots=(str(tmp_path),)) == ""
    assert vdf._read_image_data_uri(str(tmp_path / "missing.png"), extra_roots=(str(tmp_path),)) == ""

    empty_img = tmp_path / "empty.png"
    empty_img.write_bytes(b"")
    assert vdf._read_image_data_uri(str(empty_img), extra_roots=(str(tmp_path),)) == ""


def test_vdf_read_bytes_and_shortcuts_error_branches(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    vdf_file = tmp_path / "shortcuts.vdf"
    vdf_file.write_bytes(b"abc")
    assert vdf._read_bounded_vdf(str(vdf_file)) == b"abc"

    monkeypatch.setattr(vdf, "_MAX_VDF_BYTES", 1)
    assert vdf._read_bounded_vdf(str(vdf_file)) is None

    monkeypatch.setattr(vdf, "_shortcuts_paths", lambda: [str(vdf_file)])
    assert str(vdf_file) in vdf._collect_shortcuts_mtimes()

    monkeypatch.setattr(vdf, "_MAX_VDF_BYTES", 1024 * 1024)
    monkeypatch.setattr(vdf, "parse_binary_vdf", lambda _d: (_ for _ in ()).throw(struct.error("corrupt")))
    assert vdf._scan_non_steam_games([str(vdf_file)]) == []

    monkeypatch.setattr(vdf, "parse_binary_vdf", lambda _d: {"shortcuts": "not-a-dict"})
    assert vdf._scan_non_steam_games([str(vdf_file)]) == []

    monkeypatch.setattr(os, "lstat", lambda _p: (_ for _ in ()).throw(OSError("gone")))
    assert vdf._collect_shortcuts_mtimes() == {}
    res = vdf.get_installed_games(force_refresh=True)
    assert isinstance(res, list)


# ---------------------------------------------------------------------------
# py_modules/integrations/spotify/client.py
# ---------------------------------------------------------------------------


def test_client_rate_limiter_zero_wait_and_cancelled_waiter(monkeypatch: pytest.MonkeyPatch) -> None:
    rl = sp_client.TokenBucketScheduler(capacity=1.0, refill_rate=10.0, reserved_user_tokens=0.0)
    assert rl.acquire(priority=1, timeout=0.0) is True
    assert rl.acquire(priority=1, timeout=0.0) is False

    # Trigger finally cleanup when wait raises RuntimeError
    def _boom_wait(timeout=None):
        raise RuntimeError("wake error")

    monkeypatch.setattr(rl._cond, "wait", _boom_wait)
    with pytest.raises(RuntimeError, match="wake error"):
        rl.acquire(priority=1, timeout=1.0)


def test_client_api_request_edge_branches(monkeypatch: pytest.MonkeyPatch) -> None:
    sp_client._GET_CACHE.clear()
    sp_client._reset_rate_limit_breaker()
    monkeypatch.setattr(sp_client, "SPOTIFY_API_BASE", "http://insecure.example.com")
    with pytest.raises(ValueError, match="Refusing non-HTTPS"):
        sp_client._spotify_api_request("me", "tok", method="GET")

    monkeypatch.setattr(sp_client, "SPOTIFY_API_BASE", "https://api.spotify.com/v1")

    # Expired cache entry cleanup + inflight waiter error propagation
    monkeypatch.setattr(sp_client, "_get_cache_ttl", lambda _ep: 60.0)
    cache_key = sp_client._make_get_cache_key("me/playlists", "tok", None)
    sp_client._GET_CACHE[cache_key] = (time.monotonic() - 10.0, {"old": True})

    ev = threading.Event()
    ev.set()
    sp_client._INFLIGHT_GETS[cache_key] = {
        "event": ev,
        "result": None,
        "error": RuntimeError("upstream fail"),
    }
    try:
        with pytest.raises(RuntimeError, match="upstream fail"):
            sp_client._spotify_api_request("me/playlists", "tok", method="GET")
    finally:
        sp_client._INFLIGHT_GETS.pop(cache_key, None)

    # 500 HTTPError records breaker failure
    err_500 = urllib.error.HTTPError("https://api.spotify.com/v1/me", 500, "ISE", {}, io.BytesIO(b""))
    monkeypatch.setattr(sp_client, "_urlopen_no_redirect", lambda *_a, **_kw: (_ for _ in ()).throw(err_500))
    with pytest.raises(urllib.error.HTTPError):
        sp_client._spotify_api_request("me", "tok", method="GET")
