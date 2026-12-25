"""Round 4 unit tests closing remaining coverage gaps in core/ and integrations/."""

from __future__ import annotations

import asyncio
import io
import os
import shutil
import socket
import struct
import threading
import time
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.core import privacy, settings_rpc, supervisor
from py_modules.core.circuit_breaker import get_breaker
from py_modules.features.voice import models as voice_models
from py_modules.integrations.mpris import worker_manager
from py_modules.integrations.spotify import client as spotify_client
from py_modules.integrations.steam import vdf_parser


@pytest.fixture(autouse=True)
def _reset_spotify_client_state():
    spotify_client._reset_rate_limit_breaker()
    yield
    spotify_client._reset_rate_limit_breaker()


# ── core/privacy.py ─────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_privacy_factory_reset_none_plugin_and_storage_failure(tmp_path: Path, monkeypatch):
    cfg = tmp_path / "cfg"
    cache = tmp_path / "cache"
    backups = tmp_path / "backups"
    cfg.mkdir()
    cache.mkdir()
    backups.mkdir()
    (cfg / "tokens.json").write_text("{}", encoding="utf-8")

    # plugin=None covers [180, 216] and [268, 292]
    res = await privacy.factory_reset(
        None,
        preserve_backups=False,
        paths={
            "config_dir": str(cfg),
            "cache_dir": str(cache),
            "db_path": str(cfg / "deckify.db"),
            "backups_dir": "",
        },
    )
    assert res["ok"] is True

    # profiles_dir symlink branch [243, 244] & sync stop_librespot [185, 190] & done task [195, 199]
    link_target = tmp_path / "target_dir"
    link_target.mkdir()
    profiles_link = cfg / "profiles"
    os.symlink(str(link_target), str(profiles_link))

    done_task = MagicMock()
    done_task.done.return_value = True
    called = []
    plugin = SimpleNamespace(
        _storage=MagicMock(),
        _settings={},
        _access_token="tok",
        _refresh_token="ref",
        _token_expires=10,
        _poll_task=done_task,
        _api_poll_task=None,
        _profiles_manager=SimpleNamespace(),
        _ctx=None,
        stop_librespot=lambda: called.append("stop"),
    )

    def _boom_storage(*_a, **_kw):
        raise RuntimeError("db init boom")

    monkeypatch.setattr(privacy.decky, "DECKY_PLUGIN_SETTINGS_DIR", str(cfg))
    monkeypatch.setattr(privacy, "StorageService", _boom_storage)
    res2 = await privacy.factory_reset(plugin, preserve_backups=True)
    assert res2["ok"] is True
    assert called == ["stop"]
    assert not os.path.lexists(str(profiles_link))
    done_task.cancel.assert_not_called()


def test_privacy_read_plugin_version_missing_key_and_pactl_error(tmp_path: Path, monkeypatch):
    fake_pkg = tmp_path / "package.json"
    fake_pkg.write_text('{"name": "deckify"}', encoding="utf-8")
    real_isfile = os.path.isfile
    real_open = open

    def _fake_isfile(path: str) -> bool:
        if path.endswith(("package.json", "plugin.json")):
            return True
        return real_isfile(path)

    def _fake_open(path, *args, **kwargs):
        if isinstance(path, str) and path.endswith(("package.json", "plugin.json")):
            return io.StringIO('{"name": "deckify"}')
        return real_open(path, *args, **kwargs)

    monkeypatch.setattr(os.path, "isfile", _fake_isfile)
    monkeypatch.setattr("builtins.open", _fake_open)
    assert isinstance(privacy._read_plugin_version(), str)

    monkeypatch.setattr(
        privacy.subprocess,
        "run",
        lambda *_a, **_kw: (_ for _ in ()).throw(OSError("no pactl")),
    )
    assert privacy._collect_pactl_info_sync() == ""


def test_privacy_factory_reset_root_profiles_dir_skipped():
    cleared: list[str] = []
    privacy._safe_unlink(os.sep, cleared)
    privacy._clear_directory_contents(os.sep, cleared)
    assert cleared == []


@pytest.mark.asyncio
async def test_privacy_factory_reset_empty_backups_and_profiles_root(tmp_path: Path, monkeypatch):
    cfg = tmp_path / "cfg"
    cfg.mkdir()
    real_abspath = os.path.abspath

    def _fake_abspath(path: str) -> str:
        if path.endswith("profiles") or path.endswith("backups"):
            return os.sep
        return real_abspath(path)

    monkeypatch.setattr(os.path, "abspath", _fake_abspath)
    res = await privacy.factory_reset(
        None,
        preserve_backups=False,
        paths={
            "config_dir": str(cfg),
            "cache_dir": str(tmp_path / "cache"),
            "db_path": str(cfg / "db"),
            "backups_dir": str(tmp_path / "backups"),
        },
    )
    assert res["ok"] is True


# ── core/supervisor.py ──────────────────────────────────────────────


def test_supervisor_send_group_signal_non_posix(monkeypatch):
    monkeypatch.setattr(supervisor.os, "name", "nt")
    proc = SimpleNamespace(pid=1234)
    assert supervisor._send_group_signal(proc, 15) is False


@pytest.mark.asyncio
async def test_supervisor_terminate_process_tree_edges(monkeypatch):
    # non-callable terminate/kill, sent_kill_group True
    proc = SimpleNamespace(pid=5555, returncode=None, poll=lambda: None, terminate=None, kill=None)
    calls: list[int] = []

    def _fake_group_sig(_p, sig):
        calls.append(sig)
        return sig != 15

    async def _fake_wait(_p, _timeout):
        if len(calls) == 1:
            raise TimeoutError("wait timed out")

    monkeypatch.setattr(supervisor, "_send_group_signal", _fake_group_sig)
    monkeypatch.setattr(supervisor, "_wait_process", _fake_wait)
    await supervisor.terminate_process_tree(proc, timeout=0.05)
    assert len(calls) == 2

    # non-callable kill when sent_kill_group is False
    monkeypatch.setattr(supervisor, "_send_group_signal", lambda _p, _s: False)
    calls.clear()
    await supervisor.terminate_process_tree(proc, timeout=0.05)
    assert proc.kill is None


@pytest.mark.asyncio
async def test_supervisor_shutdown_edges_and_resolve():
    sup = supervisor.TaskSupervisor()
    sup.register_process(None)
    sup.unregister_process(None)
    assert sup.tracked_process_count == 0
    # shutdown with no _stop_event and no _runner_task
    await sup.shutdown(timeout=0.1)

    sup._shutting_down = True
    assert sup.spawn("ignored", lambda: asyncio.sleep(0)) is None

    # resolve_supervisor(None) and _ctx.supervisor
    assert supervisor._resolve_supervisor(None) is None
    inner = supervisor.TaskSupervisor()
    target = SimpleNamespace(_ctx=SimpleNamespace(supervisor=inner))
    assert supervisor._resolve_supervisor(target) is inner


@pytest.mark.asyncio
async def test_supervisor_quarantined_runner_exits_when_shutting_down():
    sup = supervisor.TaskSupervisor()
    await sup.start()
    sup._shutting_down = True

    async def _noop():
        return "nope"

    task = sup._schedule_in_group("late", _noop, False, 0.01, 0.02)
    result = await task
    assert result is None
    await sup.shutdown(timeout=0.5)


# ── core/settings_rpc.py ────────────────────────────────────────────


def test_settings_rpc_scan_cache_dir_special_and_oserror(tmp_path: Path, monkeypatch):
    # Non-symlink, non-dir, non-file entry (e.g. FIFO) and OSError entry
    class _FakeEntry:
        def __init__(self, name: str, err: bool = False):
            self.name = name
            self.path = str(tmp_path / name)
            self._err = err

        def is_symlink(self) -> bool:
            if self._err:
                raise OSError("stat failed")
            return False

        def is_dir(self, follow_symlinks: bool = False) -> bool:
            return False

        def is_file(self, follow_symlinks: bool = False) -> bool:
            return False

    class _FakeCM:
        def __enter__(self):
            return iter([_FakeEntry("fifo"), _FakeEntry("bad", err=True)])

        def __exit__(self, *_a):
            return False

    monkeypatch.setattr(settings_rpc.os, "scandir", lambda _p: _FakeCM())
    assert settings_rpc._scan_cache_dir(str(tmp_path)) == {"bytes": 0, "files": 0}


@pytest.mark.asyncio
async def test_settings_rpc_storage_usage_errors_and_health(tmp_path: Path, monkeypatch):
    async def _inline_exec(fn):
        return fn()

    monkeypatch.setattr(settings_rpc, "_exec", _inline_exec)
    monkeypatch.setattr(
        shutil,
        "disk_usage",
        lambda _p: (_ for _ in ()).throw(OSError("no disk")),
    )
    monkeypatch.setattr(
        voice_models,
        "get_voice_models_usage",
        lambda _p: (_ for _ in ()).throw(RuntimeError("voice boom")),
    )
    plugin = SimpleNamespace(_settings={"offline_storage_path": str(tmp_path)})
    res = await settings_rpc.get_storage_usage(plugin)
    assert res["ok"] is True
    assert res["disk"]["total_bytes"] == 0
    assert res["voice_models"]["bytes"] == 0

    class _FakeSock:
        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return False

    monkeypatch.setattr(socket, "create_connection", lambda *_a, **_kw: _FakeSock())
    health = await settings_rpc.get_decky_health(plugin)
    assert health["ok"] is True
    assert health["cef_cdp_reachable"] is True


@pytest.mark.asyncio
async def test_settings_rpc_preview_and_restore_backup_branches(monkeypatch):
    async def _inline_exec(fn):
        return fn()

    monkeypatch.setattr(settings_rpc, "_exec", _inline_exec)
    monkeypatch.setattr(settings_rpc, "_save_settings", lambda _s: None)
    monkeypatch.setattr(settings_rpc.lyrics_offsets, "load_track_offsets", lambda: {})
    monkeypatch.setattr(settings_rpc.backup, "_write_json_0600", lambda *_a, **_kw: None)

    mgr = SimpleNamespace(
        preview_profile_backup=lambda fn, **_kw: {"ok": True, "filename": fn},
        restore_backup=lambda *_a, **_kw: {
            "ok": True,
            "settings": {"gamepad_chords_enabled": True},
            "lyrics_offsets": {},
            "mode": "merge",
        },
    )
    watcher = SimpleNamespace(set_enabled=lambda _v: None)
    plugin = SimpleNamespace(
        _settings={},
        _backup_manager=mgr,
        _soundtrack_manager=None,
        _equalizer_manager=None,
        _input_watcher=watcher,
        _bookmark_manager=None,
        _dock_switcher=None,
        _mpris_bridge=None,
        _power_governor=None,
        _spectrum_analyzer=None,
        _public_settings_payload=lambda: {},
    )
    prev = await settings_rpc.preview_profile_backup(plugin, "b.zip")
    assert prev == {"ok": True, "filename": "b.zip"}

    rest = await settings_rpc.restore_profile_backup(plugin, "b.zip")
    assert rest["ok"] is True


# ── integrations/spotify/client.py ──────────────────────────────────


def test_spotify_token_bucket_zero_wait_immediate_acquire():
    sched = spotify_client.TokenBucketScheduler(capacity=5.0, refill_rate=1.0, reserved_user_tokens=1.0)
    assert sched.acquire(priority=spotify_client.PRIORITY_USER, timeout=0.0) is True
    assert sched.acquire(priority=spotify_client.PRIORITY_BACKGROUND, timeout=0.0) is True


def test_spotify_api_request_inflight_error_and_cache_eviction(monkeypatch):
    # 1. Inflight GET waiter receives cloned error [305, 306]
    monkeypatch.setattr(spotify_client, "_pace_outgoing_request", lambda priority=0: True)
    entered = threading.Event()
    release = threading.Event()

    def _slow_fail(_req, timeout=10):
        entered.set()
        release.wait(timeout=2)
        raise TimeoutError("upstream timeout")

    monkeypatch.setattr(spotify_client, "_urlopen_no_redirect", _slow_fail)
    errors: list[BaseException] = []

    def _call():
        try:
            spotify_client._spotify_api_request("me/player", "tok-err", method="GET")
        except BaseException as exc:
            errors.append(exc)

    t1 = threading.Thread(target=_call)
    t2 = threading.Thread(target=_call)
    t1.start()
    assert entered.wait(timeout=2)
    t2.start()
    time.sleep(0)
    release.set()
    t1.join(timeout=2)
    t2.join(timeout=2)
    assert len(errors) == 2
    assert all(isinstance(e, TimeoutError) for e in errors)

    # 2. prev_failures > 0 log [339, 340] and cache eviction [361, 362]
    class _FakeResp:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return False

        def read(self, _n=-1):
            return b'{"ok": true}'

    spotify_client._reset_rate_limit_breaker()
    spotify_client._BREAKER_FAILURES = 2
    monkeypatch.setattr(spotify_client, "_urlopen_no_redirect", lambda *_a, **_kw: _FakeResp())
    monkeypatch.setattr(spotify_client, "_GET_CACHE_MAX_SIZE", 1)
    assert spotify_client._spotify_api_request("tracks/1", "tok-ok") == {"ok": True}
    assert spotify_client._spotify_api_request("tracks/2", "tok-ok") == {"ok": True}
    assert spotify_client._BREAKER_FAILURES == 0

    # 3. ttl <= 0.0 branch [356, 363] and breaker open inside lock [334, 339]
    monkeypatch.setattr(spotify_client, "_get_cache_ttl", lambda _ep: 0.0)
    assert spotify_client._spotify_api_request("tracks/3", "tok-ok") == {"ok": True}

    def _open_breaker_resp(*_a, **_kw):
        get_breaker("spotify_api").open_for(5.0)
        return _FakeResp()

    monkeypatch.setattr(spotify_client, "_urlopen_no_redirect", _open_breaker_resp)
    assert spotify_client._spotify_api_request("tracks/4", "tok-ok") == {"ok": True}
    spotify_client._reset_rate_limit_breaker()

    # 4. non-429 non-5xx HTTP error when breaker is open [403, 407]
    def _raise_404_open(*_a, **_kw):
        get_breaker("spotify_api").open_for(5.0)
        raise urllib.error.HTTPError("https://api.spotify.com/v1/tracks/x", 404, "Not Found", {}, None)

    monkeypatch.setattr(spotify_client, "_urlopen_no_redirect", _raise_404_open)
    with pytest.raises(urllib.error.HTTPError):
        spotify_client._spotify_api_request("tracks/x", "tok-ok")


def test_spotify_rootlist_folders_edges():
    raw = (
        b"spotify:end-group:orphan "
        b"spotify:start-group:abc123:Rock+Mix "
        b"spotify:playlist:1234567890123456789012 "
        b"spotify:playlist:1234567890123456789012 "
        b"spotify:end-group:abc123"
    )
    folders = spotify_client._parse_spotify_rootlist_folders(raw)
    assert len(folders) == 1
    assert folders[0]["playlist_ids"] == ["1234567890123456789012"]


# ── integrations/steam/vdf_parser.py ────────────────────────────────


def test_vdf_parser_normalization_and_text_edges(tmp_path: Path, monkeypatch):
    # compute_non_steam_appid with truthy invalid raw_appid [131, 133]
    app_id = vdf_parser.compute_non_steam_appid("/bin/game", "Game", raw_appid="not-a-number")
    assert app_id >= 0x80000000

    # Extra closing brace in parse_text_vdf [210, 212]
    assert vdf_parser.parse_text_vdf('"a" "b" } }') == {"a": "b"}

    # parse_libraryfolders_vdf: non-dict folders, dict missing path, str without os.sep
    assert vdf_parser.parse_libraryfolders_vdf('"libraryfolders" "flat"') == []
    assert vdf_parser.parse_libraryfolders_vdf('"libraryfolders" { "0" { "label" "x" } "1" "relname" }') == []

    # _scan_steam_games duplicate app_id [277, 275]
    root1 = tmp_path / "s1"
    root2 = tmp_path / "s2"
    for r in (root1, root2):
        apps = r / "steamapps"
        apps.mkdir(parents=True)
        (apps / "appmanifest_42.acf").write_text(
            '"AppState" { "appid" "42" "name" "DupGame" }', encoding="utf-8"
        )
    monkeypatch.setattr(vdf_parser, "_steam_roots", lambda: [str(root1), str(root2)])
    games = vdf_parser._scan_steam_games()
    assert len(games) == 1

    # _shortcuts_paths skips symlinks [379, 378]
    cfg_dir = root1 / "userdata" / "1" / "config"
    cfg_dir.mkdir(parents=True)
    real_sc = cfg_dir / "real.vdf"
    real_sc.write_bytes(b"")
    os.symlink(str(real_sc), str(cfg_dir / "shortcuts.vdf"))
    assert vdf_parser._shortcuts_paths() == []


def test_vdf_parser_image_and_bounded_vdf_errors(tmp_path: Path, monkeypatch):
    img = tmp_path / "cover.png"
    img.write_bytes(b"\x89PNG\r\n\x1a\n")
    monkeypatch.setattr(vdf_parser, "_icon_path_allowed", lambda *_a, **_kw: True)

    # os.open OSError in _read_image_data_uri [333, 334]
    real_open = os.open
    real_fstat = os.fstat
    real_fdopen = os.fdopen

    monkeypatch.setattr(os, "open", lambda *_a, **_kw: (_ for _ in ()).throw(OSError("denied")))
    assert vdf_parser._read_image_data_uri(str(img), extra_roots=(str(tmp_path),)) == ""

    # st_size > MAX_IMAGE_BYTES with finally os.close(fd) [338, 339, 347, 348]
    monkeypatch.setattr(os, "open", real_open)
    monkeypatch.setattr(
        os,
        "fstat",
        lambda _fd: SimpleNamespace(st_size=vdf_parser.MAX_IMAGE_BYTES + 1, st_mode=0o100644),
    )
    assert vdf_parser._read_image_data_uri(str(img), extra_roots=(str(tmp_path),)) == ""

    # _read_bounded_vdf OSError and finally close [410, 411, 416, 417]
    sc = tmp_path / "shortcuts.vdf"
    sc.write_bytes(struct.pack("<B", 8))
    monkeypatch.setattr(os, "fstat", real_fstat)
    monkeypatch.setattr(os, "fdopen", lambda *_a, **_kw: (_ for _ in ()).throw(OSError("fdopen fail")))
    assert vdf_parser._read_bounded_vdf(str(sc)) is None
    monkeypatch.setattr(os, "fdopen", real_fdopen)

    # _resolve_non_steam_grid_cover icon_path fallback returning "" [370, 372]
    assert vdf_parser._resolve_non_steam_grid_cover(str(tmp_path), 1, str(tmp_path / "missing.png")) == ""

    # match_non_steam_game target_exe no match [516, 524]
    assert vdf_parser.match_non_steam_game(None, exe="/bin/nope.exe", games=[]) is None


# ── integrations/mpris/worker_manager.py ────────────────────────────


@pytest.mark.asyncio
async def test_mpris_worker_manager_lifecycle_and_errors(monkeypatch):
    plugin = SimpleNamespace(
        _settings={"mpris_enabled": True, "mpris_auto_proxy": False},
        _poll_play_state="paused",
        _poll_progress_ms=0,
        _poll_duration_ms=10000,
        _poll_volume=50,
        _shuffle_state=False,
        _repeat_state="off",
        _active_device={"is_active": True},
        _volume_fader=SimpleNamespace(_sleep_locked=True),
        control_playback=AsyncMock(),
        seek_playback=AsyncMock(),
        set_volume=AsyncMock(),
        set_shuffle=AsyncMock(),
        set_repeat=AsyncMock(),
    )
    bridge = worker_manager.MprisBridge(plugin)

    # _terminate_async_proc with stdin=None [178, 180]
    fake_proc = SimpleNamespace(stdin=None, terminate=lambda: None, wait=AsyncMock(return_value=0), kill=lambda: None)
    await bridge._terminate_async_proc(fake_proc, timeout=0.1)

    # _start_worker exception with proc already created [244, 245, 246]
    monkeypatch.setattr(worker_manager, "_build_deck_command", lambda cmd: (cmd, {}))
    bad_proc = SimpleNamespace(
        stdin=None,
        stdout=SimpleNamespace(readline=AsyncMock(side_effect=RuntimeError("boom"))),
        terminate=lambda: None,
        wait=AsyncMock(return_value=0),
        kill=lambda: None,
    )
    monkeypatch.setattr(worker_manager.asyncio, "create_subprocess_exec", AsyncMock(return_value=bad_proc))
    monkeypatch.setattr(worker_manager, "spawn_supervised", lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("x")))
    bad_proc.stdout = SimpleNamespace(readline=AsyncMock(return_value=b'{"ok": true}\n'))
    await bridge._start_worker()
    assert bridge._bus_registered is False

    # _read_worker_loop ignores unknown message type [260, 252]
    lines = [b'{"type": "noop"}\n', b""]
    bridge._worker_proc = SimpleNamespace(stdout=SimpleNamespace(readline=AsyncMock(side_effect=lines)))
    await bridge._read_worker_loop()

    # _start_inprocess_session success keeps _running True [291]
    monkeypatch.setattr(worker_manager, "DBUS_SESSION_BUS_ADDRESS", "unix:path=/tmp/fake_bus")
    monkeypatch.setattr(os.path, "islink", lambda _p: False)
    monkeypatch.setattr(os.path, "exists", lambda _p: True)
    fake_session = SimpleNamespace(bus_registered=True, register=AsyncMock(), close=AsyncMock())
    monkeypatch.setattr(worker_manager, "_get_dbus_session_cls", lambda: lambda *_a, **_kw: fake_session)
    monkeypatch.setattr(worker_manager.asyncio, "open_unix_connection", AsyncMock(return_value=(object(), object())))
    bridge._running = True
    await bridge._start_inprocess_session()
    assert bridge._running is True
    bridge._session = None

    # _start_inprocess_session failure with session=None and writer=None [299]
    monkeypatch.setattr(
        worker_manager.asyncio,
        "open_unix_connection",
        AsyncMock(side_effect=OSError("no bus")),
    )
    await bridge._start_inprocess_session()
    assert bridge._bus_registered is False

    # _ensure_mpris_proxy pgrep exception [338, 339]
    monkeypatch.setattr(worker_manager, "_exec", AsyncMock(side_effect=RuntimeError("pgrep err")))
    await bridge._ensure_mpris_proxy()
    assert bridge._proxy_running is False


@pytest.mark.asyncio
async def test_mpris_worker_manager_settings_and_commands(monkeypatch):
    plugin = SimpleNamespace(
        _settings={"mpris_enabled": False, "mpris_auto_proxy": True},
        _poll_play_state="paused",
        _poll_progress_ms=0,
        _poll_duration_ms=10000,
        _poll_volume=50,
        _shuffle_state=True,
        _repeat_state="track",
        _volume_fader=SimpleNamespace(_sleep_locked=True),
        set_volume=AsyncMock(),
        set_shuffle=AsyncMock(),
        set_repeat=AsyncMock(),
    )
    bridge = worker_manager.MprisBridge(plugin)

    # mpris_auto_proxy when mpris_enabled is False [376]
    await bridge.on_settings_changed("mpris_auto_proxy", True)

    # mpris_auto_proxy False when mpris_enabled is True [377, 382]
    plugin._settings["mpris_enabled"] = True
    await bridge.on_settings_changed("mpris_auto_proxy", False)

    # handle_dbus_command early returns
    await bridge.handle_dbus_command({"type": "method", "method": "OpenUri", "uri": ""})
    await bridge.handle_dbus_command({"type": "set_property", "property": "Volume", "value": 0.5})
    await bridge.handle_dbus_command({"type": "set_property", "property": "Shuffle", "value": True})
    await bridge.handle_dbus_command({"type": "set_property", "property": "LoopStatus", "value": "Invalid"})
    await bridge.handle_dbus_command({"type": "set_property", "property": "LoopStatus", "value": "Track"})
    plugin.set_volume.assert_not_called()
    plugin.set_shuffle.assert_not_called()
    plugin.set_repeat.assert_not_called()

    # on_onevent without position_ms or playing/paused [469, 472]
    bridge.sync_from_plugin = AsyncMock()
    await bridge.on_onevent({"event": "volume_changed"})
    bridge.sync_from_plugin.assert_awaited_once()

    # notify_seeked / sync_from_plugin when worker stdin is cleared before lock
    bridge._worker_proc = SimpleNamespace(stdin=None)
    await bridge.notify_seeked(500)
    monkeypatch.setattr(worker_manager.resilience, "is_local_device_active", lambda _p: False)
    await worker_manager.MprisBridge.sync_from_plugin(bridge)
    assert bridge._last_emitted_snapshot is not None
