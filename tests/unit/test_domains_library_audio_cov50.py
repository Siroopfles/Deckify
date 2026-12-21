"""Targeted behavioral coverage tests for library catalog and audio lifecycle."""

import asyncio
import email.message
import io
import subprocess
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.domains.audio import lifecycle
from py_modules.domains.library import catalog
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_err(code: int, body: str = '{"error":{"message":"err"}}') -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        url="https://api.spotify.com/v1/test",
        code=code,
        msg=f"HTTP {code}",
        hdrs=email.message.Message(),
        fp=io.BytesIO(body.encode("utf-8")),
    )


def _make_plugin(**overrides) -> SimpleNamespace:
    base = {
        "_settings": {"audio_backend": "librespot", "audio_quality": "320"},
        "_ensure_token": AsyncMock(return_value="tok"),
        "_annotate_tracks_liked": AsyncMock(),
        "_process": None,
        "_spotify_client_process": None,
        "_kwin_process": None,
        "_virtual_display": None,
        "_last_event": None,
        "_pa_volume_boosted": False,
        "_crash_timestamps": [],
        "_stop_monitor": AsyncMock(),
        "_kill_librespot": AsyncMock(),
        "_kill_spotify_client": AsyncMock(),
        "_kill_stale_librespot": MagicMock(),
        "_write_spotify_client_prefs": MagicMock(),
        "_configure_pipewire_clock": AsyncMock(),
        "_start_monitor": MagicMock(),
        "_write_pid": MagicMock(),
        "_clear_pid": MagicMock(),
        "_boost_pa_volume": AsyncMock(),
        "_refresh_audio_stream_info": AsyncMock(),
        "_sync_native_spotify_folders": AsyncMock(),
        "_sync_spotify_client_quality_cdp": AsyncMock(),
        "start_spotify_client": AsyncMock(return_value={"ok": True}),
        "start_librespot": AsyncMock(return_value={"ok": True}),
    }
    base.update(overrides)
    return SimpleNamespace(**base)


async def _inline_exec(fn, *args, **kwargs):
    return fn(*args, **kwargs)


# ---------------------------------------------------------------------------
# catalog.py
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_catalog_get_liked_tracks_rate_limit_and_403_cdp_failure():
    plugin = _make_plugin(
        _settings={"audio_backend": "spotify_client"},
        _spotify_client_process=SimpleNamespace(poll=MagicMock(return_value=None)),
    )

    async def _exec_403_then_cdp_fail(fn, *args, **kwargs):
        if fn is catalog._spotify_api_request:
            raise _http_err(403)
        raise RuntimeError("cdp fail")

    with patch.object(catalog, "_exec", side_effect=_exec_403_then_cdp_fail):  # -- 403 then CDP error
        res = await catalog.get_liked_tracks(plugin)
        assert res["ok"] is False

    with patch.object(catalog, "_exec", side_effect=SpotifyRateLimitError(5)):  # -- simulate 429
        res_rl = await catalog.get_liked_tracks(plugin)
        assert res_rl["rate_limited"] is True


@pytest.mark.asyncio
async def test_catalog_saved_albums_and_album_tracks_branches():
    plugin = _make_plugin()
    with patch.object(catalog, "_exec", side_effect=SpotifyRateLimitError(5)):  # -- simulate 429
        res = await catalog.get_saved_albums(plugin)
        assert res["rate_limited"] is True

    async def _exec_alb(fn, *args, **kwargs):
        path = args[0] if args else ""
        if path == "albums/alb1":
            raise RuntimeError("album meta fail")
        return {
            "total": 1,
            "items": [
                "not-a-dict",
                {"id": "t1", "name": "Song", "artists": [{"id": "a1", "name": "Art"}], "uri": "spotify:track:t1"},
            ],
        }

    with patch.object(catalog, "_exec", side_effect=_exec_alb):  # -- meta fails, tracks succeed
        res_alb = await catalog.get_album_tracks(plugin, "alb1")
        assert res_alb["ok"] is True
        assert len(res_alb["tracks"]) == 1
        plugin._annotate_tracks_liked.assert_awaited_once()


@pytest.mark.asyncio
async def test_catalog_followed_artists_dedup_and_errors():
    plugin = _make_plugin()
    data = {
        "artists": {
            "items": [
                "not-a-dict",
                {"id": "a1", "name": "One", "images": []},
                {"id": "a1", "name": "Dup", "images": []},
            ],
            "cursors": {"after": "a1"},
        }
    }
    with patch.object(catalog, "_exec", new_callable=AsyncMock, return_value=data):  # -- stub API
        res = await catalog.get_followed_artists(plugin)
        assert res["ok"] is True
        assert len(res["artists"]) == 1

    with patch.object(catalog, "_exec", side_effect=SpotifyRateLimitError(5)):  # -- simulate 429
        assert (await catalog.get_followed_artists(plugin))["rate_limited"] is True

    with patch.object(catalog, "_exec", side_effect=RuntimeError("boom")):  # -- simulate error
        assert (await catalog.get_followed_artists(plugin))["ok"] is False


@pytest.mark.asyncio
async def test_catalog_artist_albums_top_tracks_and_info_branches():
    plugin = _make_plugin()
    with patch.object(
        catalog,
        "_exec",  # -- skip non-dict album item
        new_callable=AsyncMock,
        return_value={"items": ["bad", {"id": "al1", "name": "Alb", "artists": []}], "total": 1},
    ):
        res = await catalog.get_artist_albums(plugin, "art1")
        assert res["ok"] is True
        assert len(res["albums"]) == 1

    with patch.object(catalog, "_exec", side_effect=_http_err(500)):  # -- non-403 error re-raised
        res_err = await catalog.get_artist_top_tracks(plugin, "art1")
        assert res_err["ok"] is False

    with patch.object(catalog, "_exec", side_effect=SpotifyRateLimitError(5)):  # -- simulate 429
        assert (await catalog.get_artist_top_tracks(plugin, "art1"))["rate_limited"] is True
        assert (await catalog.get_artist_info(plugin, "art1"))["rate_limited"] is True

    with patch.object(catalog, "_exec", side_effect=RuntimeError("info err")):  # -- simulate error
        assert (await catalog.get_artist_info(plugin, "art1"))["ok"] is False

    with patch.object(catalog, "_exec", new_callable=AsyncMock, return_value="not-a-dict"):  # -- invalid payload
        assert (await catalog.get_artist_info(plugin, "art1")) == {"ok": False, "error": "Artist not found"}


@pytest.mark.asyncio
async def test_catalog_artist_all_tracks_rate_limits_and_invalid_args():
    plugin = _make_plugin()
    with patch.object(catalog, "_exec", new_callable=AsyncMock) as mock_exec:  # -- stub albums + tracks
        mock_exec.side_effect = [
            {"total": 2, "items": [{"id": "alb1", "name": "A1"}, {"id": "alb2", "name": "A2"}]},
            SpotifyRateLimitError(4),
            RuntimeError("alb2 fail"),
        ]
        res = await catalog.get_artist_all_tracks(plugin, "art1", album_offset="bad", album_limit="bad")
        assert res["ok"] is True
        assert res["rate_limited"] is True
        assert res["tracks"] == []

    with patch.object(catalog, "_exec", side_effect=SpotifyRateLimitError(4)):  # -- top-level 429
        assert (await catalog.get_artist_all_tracks(plugin, "art1"))["rate_limited"] is True

    with patch.object(catalog, "_exec", side_effect=RuntimeError("boom")):  # -- top-level error
        assert (await catalog.get_artist_all_tracks(plugin, "art1"))["ok"] is False


@pytest.mark.asyncio
async def test_catalog_recently_played_error():
    plugin = _make_plugin()
    with patch.object(catalog, "_exec", side_effect=RuntimeError("recent err")):  # -- simulate error
        res = await catalog.get_recently_played(plugin)
        assert res == {"ok": False, "error": "recent err"}


# ---------------------------------------------------------------------------
# lifecycle.py
# ---------------------------------------------------------------------------


def test_lifecycle_private_dir_and_onevent_and_cache_dir(tmp_path):
    target = str(tmp_path / "priv")
    with (
        patch.object(lifecycle.os, "geteuid", return_value=0, create=True),
        patch.object(lifecycle.os, "chown", create=True) as mock_chown,
    ):
        assert lifecycle._prepare_private_deck_dir(target) == target
        mock_chown.assert_called_once()

    with (
        patch.object(lifecycle.os.path, "islink", side_effect=[False, True]),
        patch.object(lifecycle.os, "makedirs"),
        pytest.raises(RuntimeError, match="not a real directory"),
    ):
        lifecycle._prepare_private_deck_dir(target)

    sock_file = tmp_path / "sockdir" / "onevent.sock"
    sock_file.parent.mkdir()
    sock_file.write_text("")
    with (
        patch.object(lifecycle.os, "geteuid", return_value=0, create=True),
        patch.object(lifecycle.os, "chown", create=True) as mock_chown,
    ):
        lifecycle._prepare_onevent_socket_dir(str(sock_file))
        assert mock_chown.call_count >= 2

    cache_dir = tmp_path / "cache"
    sub = cache_dir / "sub"
    sub.mkdir(parents=True)
    f1 = sub / "cred.json"
    f1.write_text("{}")
    with (
        patch.object(lifecycle.os, "geteuid", return_value=0, create=True),
        patch.object(lifecycle.os, "chown", create=True) as mock_chown,
    ):
        assert lifecycle._prepare_librespot_cache_dir(str(cache_dir)) == str(cache_dir)
        assert mock_chown.call_count >= 3


def _cfg_resolver(cfg_dir: str):
    return lambda name, default, *_: cfg_dir if name == "SPOTIFY_CLIENT_CONFIG_DIR" else default


def test_lifecycle_write_spotify_client_prefs_symlinks_and_read_error(tmp_path):
    plugin = _make_plugin(_settings={"audio_quality": "320"})
    cfg_dir = tmp_path / "spotify"
    cfg_dir.mkdir()
    prefs = cfg_dir / "prefs"
    prefs.write_text("existing=1\n")
    resolve_cfg = _cfg_resolver(str(cfg_dir))

    with (
        patch.object(lifecycle, "_m", side_effect=resolve_cfg),  # -- redirect config dir
        patch.object(lifecycle.os.path, "islink", return_value=True),
        patch.object(lifecycle.decky.logger, "warning") as mock_warn,
    ):
        lifecycle._write_spotify_client_prefs(plugin)
        mock_warn.assert_called_once()

    def _islink_only_prefs(path):
        return str(path).endswith("prefs")

    with (
        patch.object(lifecycle, "_m", side_effect=resolve_cfg),  # -- redirect config dir
        patch.object(lifecycle.os.path, "islink", side_effect=_islink_only_prefs),
        patch.object(lifecycle.decky.logger, "warning") as mock_warn,
    ):
        lifecycle._write_spotify_client_prefs(plugin)
        mock_warn.assert_called_once()

    with (
        patch.object(lifecycle, "_m", side_effect=resolve_cfg),  # -- redirect config dir
        patch.object(lifecycle.os, "open", side_effect=[OSError("read err"), 10]),
        patch.object(lifecycle.os, "fdopen", return_value=io.StringIO()),
        patch.object(lifecycle.os, "close"),
    ):
        lifecycle._write_spotify_client_prefs(plugin)


@pytest.mark.asyncio
async def test_lifecycle_start_librespot_dir_failure_and_kill_paths():
    plugin = _make_plugin()
    def bin_resolver(name, default, *_):
        return "/usr/bin/librespot" if name == "LIBRESPOT_BIN" else default
    with (
        patch.object(lifecycle, "_m", side_effect=bin_resolver),  # -- stub bin path
        patch.object(lifecycle.os.path, "isabs", return_value=True),
        patch.object(lifecycle.os.path, "isfile", return_value=True),
        patch.object(lifecycle, "_prepare_librespot_cache_dir", side_effect=RuntimeError("perm")),  # -- fail dir prep
        patch.object(lifecycle.decky, "emit", new_callable=AsyncMock),
    ):
        res = await lifecycle.start_librespot(plugin)
        assert res["ok"] is False
        assert "private librespot directories" in res["error"]

    # _kill_librespot when terminate raises ProcessLookupError
    term = MagicMock(side_effect=ProcessLookupError())
    proc = SimpleNamespace(pid=9999, poll=MagicMock(return_value=None), terminate=term)
    plugin._process = proc
    await lifecycle._kill_librespot(plugin)
    plugin._clear_pid.assert_called()

    # _kill_librespot when wait times out and sends SIGKILL
    proc2 = SimpleNamespace(
        pid=8888,
        poll=MagicMock(return_value=None),
        terminate=MagicMock(),
        kill=MagicMock(),
        wait=MagicMock(side_effect=subprocess.TimeoutExpired(cmd="librespot", timeout=5)),
    )
    plugin._process = proc2
    with patch.object(lifecycle, "_wait_proc_nonblocking", new_callable=AsyncMock, side_effect=TimeoutError()):  # -- to
        await lifecycle._kill_librespot(plugin)
    proc2.kill.assert_called_once()


@pytest.mark.asyncio
async def test_lifecycle_start_spotify_client_invalid_display_candidate():
    plugin = _make_plugin()
    fake_proc = SimpleNamespace(pid=1234, poll=MagicMock(return_value=None))
    fake_glob = SimpleNamespace(glob=MagicMock(side_effect=[set(), {"/tmp/.X11-unix/Xabc"}]))
    with (
        patch.object(
            lifecycle,
            "_m",  # -- stub glob, asyncio, subprocess, _exec
            side_effect=lambda name, default, *_: (
                fake_glob
                if name == "glob"
                else SimpleNamespace(sleep=AsyncMock())
                if name == "asyncio"
                else SimpleNamespace(Popen=MagicMock(return_value=fake_proc))
                if name == "subprocess"
                else AsyncMock(return_value={"ok": True})
                if name == "_exec"
                else default
            ),
        ),
        patch.object(lifecycle.decky, "emit", new_callable=AsyncMock),
    ):
        res = await lifecycle.start_spotify_client(plugin)
        assert res["ok"] is True
        assert plugin._virtual_display == ":2"


@pytest.mark.asyncio
async def test_lifecycle_monitor_process_wake_and_restart_failure():
    proc = SimpleNamespace(poll=MagicMock(return_value=None), returncode=0)
    bm = SimpleNamespace(handle_wake_recovery=AsyncMock())
    plugin = _make_plugin(
        _process=proc,
        _create_bookmark_manager=MagicMock(return_value=bm),
        _crash_timestamps=[1.0],
    )
    with (
        patch.object(lifecycle.time, "monotonic", side_effect=[0.0, 0.0, 100.0, 100.0, 100.0, 101.0]),
        patch.object(
            lifecycle,
            "_m",  # -- stop loop after wake branch
            side_effect=lambda name, default, *_: (
                SimpleNamespace(sleep=AsyncMock(side_effect=asyncio.CancelledError()))
                if name == "asyncio"
                else default
            ),
        ),
    ):
        await lifecycle._monitor_process(plugin)
    bm.handle_wake_recovery.assert_awaited_once_with(source="watchdog")

    dead_proc = SimpleNamespace(poll=MagicMock(return_value=1), returncode=1)
    plugin2 = _make_plugin(
        _process=dead_proc,
        start_librespot=AsyncMock(return_value={"ok": False, "error": "nope"}),
    )
    with (
        patch.object(lifecycle.time, "monotonic", side_effect=[0.0, 0.0, 1.0, 1.0]),
        patch.object(
            lifecycle,
            "_m",  # -- stub asyncio.sleep
            side_effect=lambda name, default, *_: SimpleNamespace(sleep=AsyncMock()) if name == "asyncio" else default,
        ),
        patch.object(lifecycle.decky, "emit", new_callable=AsyncMock) as mock_emit,
    ):
        await lifecycle._monitor_process(plugin2)
    assert any("Auto-restart failed" in str(call) for call in mock_emit.await_args_list)


@pytest.mark.asyncio
async def test_lifecycle_kill_spotify_client_exec_error():
    sp = SimpleNamespace(pid=111, poll=MagicMock(return_value=None), terminate=MagicMock())
    plugin = _make_plugin(_spotify_client_process=sp)
    fail_exec = AsyncMock(side_effect=RuntimeError("fk fail"))
    with (
        patch.object(lifecycle, "_wait_proc_nonblocking", new_callable=AsyncMock),  # -- skip real wait
        patch.object(
            lifecycle,
            "_m",  # -- make flatpak kill _exec fail
            side_effect=lambda name, default, *_: fail_exec if name == "_exec" else default,
        ),
    ):
        await lifecycle._kill_spotify_client(plugin)
    assert plugin._spotify_client_process is None


def test_lifecycle_write_pid_ignores_invalid():
    with patch.object(lifecycle.os, "open") as mock_open:
        lifecycle._write_pid(True)
        lifecycle._write_pid(0)
        lifecycle._write_pid(1)
        mock_open.assert_not_called()
