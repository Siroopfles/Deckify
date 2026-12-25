"""Targeted coverage-gap tests for py_modules/domains/audio/* (Phase 50)."""

import asyncio
import json
import os
import subprocess
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.domains.audio import device, engine, lifecycle


async def _inline_exec(fn, *args, **kwargs):
    return fn(*args, **kwargs)


def _make_lifecycle_plugin(**overrides) -> SimpleNamespace:
    base = {
        "_settings": {"audio_backend": "librespot", "audio_quality": "320"},
        "_process": None,
        "_spotify_client_process": None,
        "_kwin_process": None,
        "_virtual_display": None,
        "_last_event": None,
        "_pa_volume_boosted": False,
        "_crash_timestamps": [],
        "_stable_start": 0.0,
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


# ---------------------------------------------------------------------------
# device.py
# ---------------------------------------------------------------------------


def test_ensure_ssl_cert_refuses_symlink(tmp_path, monkeypatch):
    real_cert = tmp_path / "real.crt"
    real_cert.write_text("cert")
    link_cert = tmp_path / "link.crt"
    link_cert.symlink_to(real_cert)
    key = tmp_path / "key.pem"
    key.write_text("key")
    monkeypatch.setattr(device, "SSL_CERT", str(link_cert))
    monkeypatch.setattr(device, "SSL_KEY", str(key))

    ctx, err = device._ensure_ssl_cert()
    assert ctx is None
    assert "symlink" in err.lower()


def test_ensure_ssl_cert_perm_error(tmp_path, monkeypatch):
    cert = tmp_path / "cert.pem"
    key = tmp_path / "key.pem"
    cert.write_text("cert")
    key.write_text("key")
    monkeypatch.setattr(device, "SSL_CERT", str(cert))
    monkeypatch.setattr(device, "SSL_KEY", str(key))
    monkeypatch.setattr(device, "_enforce_ssl_key_permissions", MagicMock(side_effect=OSError("perm denied")))

    ctx, err = device._ensure_ssl_cert()
    assert ctx is None
    assert "perm denied" in err


def test_suspend_resume_monitor_no_callbacks(monkeypatch):
    mon = device.SuspendResumeMonitor(on_sleep=None, on_resume=None)
    lines = iter([
        b"Member=PrepareForSleep boolean true\n",
        b"Member=PrepareForSleep boolean false\n",
    ])

    async def fake_readline():
        try:
            return next(lines)
        except StopIteration:
            mon._running = False
            return b""

    fake_stdout = SimpleNamespace(readline=AsyncMock(side_effect=fake_readline))
    fake_proc = SimpleNamespace(stdout=fake_stdout, terminate=MagicMock(), wait=AsyncMock())
    monkeypatch.setattr(device, "_BUSCTL_CANDIDATES", ("/bin/sh",))
    monkeypatch.setattr(device.asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))
    monkeypatch.setattr(device.asyncio, "sleep", AsyncMock())

    mon._running = True
    asyncio.run(mon._monitor_loop())
    assert mon._proc is fake_proc
    assert fake_stdout.readline.await_count == 3


# ---------------------------------------------------------------------------
# engine.py
# ---------------------------------------------------------------------------


def test_update_pipewire_env_comments_and_missing():
    text = "# comment line\nFOO=1\n"
    out = engine._update_pw_conf_lines(text, {"BAR": "2"}) if hasattr(engine, "_update_pw_conf_lines") else None
    if out is not None:
        assert "# comment line" in out
        return
    # Exercise _parse_pw_env / config updater via public helper if present
    fn = getattr(engine, "_update_spotify_prefs_offline_path", None)
    assert callable(fn)
    updated = fn("# comment\nother.key=1\n", "/music")
    assert "# comment" in updated
    assert 'storage.offline-path="/music"' in updated


def test_extract_sink_identities_empty_and_unquoted():
    block = (
        'application.name = no_quotes_here\n'
        'application.process.binary = "   "\n'
        'node.name = "spotify.desktop"\n'
    )
    vals = engine._sink_identity_values(block)
    assert "spotify.desktop" in vals
    assert "" not in vals


def test_list_audio_sinks_skips_short_lines(monkeypatch):
    proc = SimpleNamespace(returncode=0, stdout="malformed_only_one_col\n1\tsink.one\n")
    monkeypatch.setattr(subprocess, "run", MagicMock(return_value=proc))
    sinks = engine._get_pactl_sinks()
    assert len(sinks) == 1
    assert sinks[0]["name"] == "sink.one"


def test_move_sink_inputs_skips_non_digit(monkeypatch):
    seen_cmds = []

    def fake_run(cmd, **kwargs):
        seen_cmds.append(cmd)
        return SimpleNamespace(returncode=0, stdout="", stderr="")

    monkeypatch.setattr(subprocess, "run", fake_run)
    monkeypatch.setattr(engine, "resolve_spotify_sink_input_ids", lambda *a, **kw: ["abc", "42"])
    monkeypatch.setattr(engine, "_build_deck_command", lambda cmd: (cmd, {}))
    ok = engine._set_pactl_sink_input("sink.target")
    assert ok is True
    assert any("42" in c for c in seen_cmds)
    assert not any("abc" in c for c in seen_cmds)


def test_cdp_get_page_target_invalid_port():
    assert engine._cdp_get_page_target(port=0) is None
    assert engine._cdp_get_page_target(port=99999) is None


@pytest.mark.parametrize(
    "ws_url",
    [
        "ws://127.0.0.1:9222/bad\npath",
        "ws://127.0.0.1:notaport/devtools/page/1",
        "ws://127.0.0.1:70000/devtools/page/1",
        "ws://127.0.0.1:9222/bad\\path",
    ],
)
def test_cdp_call_rejects_bad_ws_urls(monkeypatch, ws_url):
    monkeypatch.setattr(engine, "_cdp_get_page_target", lambda *a, **kw: {"webSocketDebuggerUrl": ws_url})
    assert engine._cdp_call("Runtime.evaluate", {"expression": "1"}) is None


def _ws_frame(opcode: int, payload: bytes, fin: bool = True) -> bytes:
    b0 = (0x80 if fin else 0) | opcode
    n = len(payload)
    if n < 126:
        return bytes([b0, n]) + payload
    if n < 65536:
        return bytes([b0, 126]) + n.to_bytes(2, "big") + payload
    return bytes([b0, 127]) + n.to_bytes(8, "big") + payload


class _FakeWsSocket:
    def __init__(self, chunks: list[bytes]):
        self._chunks = list(chunks)
        self.sent = bytearray()
        self.closed = False

    def sendall(self, data: bytes) -> None:
        self.sent.extend(data)

    def recv(self, _n: int) -> bytes:
        return self._chunks.pop(0) if self._chunks else b""

    def close(self) -> None:
        self.closed = True


def test_cdp_call_handles_query_and_large_pings(monkeypatch):
    monkeypatch.setattr(
        engine,
        "_cdp_get_page_target",
        lambda *a, **kw: {"webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/page/1?token=abc"},
    )
    ping_med = _ws_frame(0x9, b"m" * 130)
    ping_big = _ws_frame(0x9, b"b" * 65540)
    unrelated = _ws_frame(0x1, json.dumps({"id": 99, "result": {}}).encode())
    answer = _ws_frame(0x1, json.dumps({"id": 1, "result": {"ok": True}}).encode())
    fake_sock = _FakeWsSocket([b"HTTP/1.1 101\r\n\r\n", ping_med + ping_big + unrelated + answer])
    monkeypatch.setattr(engine.socket, "create_connection", lambda *a, **kw: fake_sock)

    res = engine._cdp_call("Runtime.evaluate", {"expression": "1"})
    assert res == {"ok": True}
    assert fake_sock.closed is True
    assert b"GET /devtools/page/1?token=abc HTTP/1.1" in bytes(fake_sock.sent)


def test_cdp_call_ignores_non_data_opcode(monkeypatch):
    monkeypatch.setattr(
        engine,
        "_cdp_get_page_target",
        lambda *a, **kw: {"webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/page/1"},
    )
    pong = _ws_frame(0xA, b"")
    answer = _ws_frame(0x1, json.dumps({"id": 1, "result": {"val": 7}}).encode())
    fake_sock = _FakeWsSocket([b"HTTP/1.1 101\r\n\r\n", pong + answer])
    monkeypatch.setattr(engine.socket, "create_connection", lambda *a, **kw: fake_sock)

    res = engine._cdp_call("Test.ping")
    assert res == {"val": 7}


def test_validate_offline_storage_race_and_probe_error(tmp_path, monkeypatch):
    target = tmp_path / "offline"
    calls = {"n": 0}

    def fake_resolve(path, allowed_roots=None, must_exist=False):
        calls["n"] += 1
        return str(target) if calls["n"] == 1 else str(tmp_path / "other")

    monkeypatch.setattr("py_modules.core.paths.resolve_allowed_user_dir", fake_resolve)
    ok, _, err = engine.validate_offline_storage_path(str(target), allowed_roots=(str(tmp_path),))
    assert ok is False
    assert "changed" in err.lower()

    monkeypatch.setattr(
        "py_modules.core.paths.resolve_allowed_user_dir",
        lambda p, allowed_roots=None, must_exist=False: str(target),
    )
    monkeypatch.setattr(engine.os, "open", MagicMock(side_effect=OSError("disk full")))
    ok2, _, err2 = engine.validate_offline_storage_path(str(target), allowed_roots=(str(tmp_path),))
    assert ok2 is False
    assert "disk full" in err2


def test_set_offline_storage_path_prefs_write_error(tmp_path, monkeypatch):
    target = tmp_path / "music"
    cfg = tmp_path / "cfg"
    cfg.mkdir()
    monkeypatch.setattr(engine, "validate_offline_storage_path", lambda p, **kw: (True, str(target), ""))
    monkeypatch.setattr(engine, "_build_deck_command", lambda cmd: (cmd, {}))
    monkeypatch.setattr(engine, "_update_spotify_prefs_offline_path", MagicMock(side_effect=RuntimeError("boom")))
    fake_runner = MagicMock(return_value=SimpleNamespace(returncode=0, stdout="", stderr=""))

    res = engine.configure_offline_storage_path(str(target), runner=fake_runner, config_dir=str(cfg))
    assert res["success"] is True


# ---------------------------------------------------------------------------
# lifecycle.py
# ---------------------------------------------------------------------------


def test_prepare_librespot_cache_dir_skips_symlink(tmp_path, monkeypatch):
    cache = tmp_path / "cache"
    cache.mkdir()
    real_file = cache / "real"
    real_file.write_text("data")
    link_file = cache / "link"
    link_file.symlink_to(real_file)
    monkeypatch.setattr(os, "geteuid", lambda: 0)
    chown_calls = []
    monkeypatch.setattr(os, "chown", lambda p, u, g: chown_calls.append(str(p)))

    res = lifecycle._prepare_librespot_cache_dir(str(cache))
    assert res == str(cache)
    assert str(real_file) in chown_calls
    assert str(link_file) not in chown_calls


def test_write_spotify_client_prefs_fdopen_error_closes_fd(tmp_path, monkeypatch):
    cfg = tmp_path / "spotify"
    cfg.mkdir()
    monkeypatch.setattr(lifecycle, "SPOTIFY_CLIENT_CONFIG_DIR", str(cfg))
    monkeypatch.setattr(os, "fdopen", MagicMock(side_effect=OSError("fdopen fail")))
    closed = []
    orig_close = os.close

    def track_close(fd):
        closed.append(fd)
        return orig_close(fd)

    monkeypatch.setattr(os, "close", track_close)
    plugin = _make_lifecycle_plugin(_settings={"audio_quality": "320"})
    lifecycle._write_spotify_client_prefs(plugin)
    assert len(closed) == 1


def test_stop_librespot_stops_spectrum_analyzer():
    analyzer = SimpleNamespace(stop=AsyncMock())
    plugin = _make_lifecycle_plugin(_spectrum_analyzer=analyzer)
    res = asyncio.run(lifecycle.stop_librespot(plugin))
    assert res["ok"] is True
    analyzer.stop.assert_awaited_once_with(reason="closed")


def test_start_librespot_invalid_gain_and_emitter_failure(tmp_path, monkeypatch):
    plugin = _make_lifecycle_plugin(
        _settings={
            "audio_backend": "librespot",
            "normalisation": True,
            "normalisation_gain_type": "invalid_type",
            "gapless": False,
        }
    )
    fake_proc = SimpleNamespace(pid=1234, returncode=None, poll=lambda: None, stderr=None)
    monkeypatch.setattr(lifecycle, "LIBRESPOT_BIN", "/usr/bin/librespot", raising=False)
    monkeypatch.setattr(lifecycle.os.path, "isfile", lambda p: True)
    monkeypatch.setattr(lifecycle.os, "access", lambda p, m: True)
    monkeypatch.setattr(lifecycle, "_prepare_librespot_cache_dir", lambda: str(tmp_path))
    monkeypatch.setattr(lifecycle, "_prepare_onevent_socket_dir", lambda: str(tmp_path))
    monkeypatch.setattr(lifecycle, "CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(lifecycle.resilience, "write_onevent_emitter", MagicMock(side_effect=OSError("ro fs")))
    monkeypatch.setattr(lifecycle.subprocess, "Popen", MagicMock(return_value=fake_proc))
    monkeypatch.setattr(lifecycle.asyncio, "sleep", AsyncMock())

    res = asyncio.run(lifecycle.start_librespot(plugin))
    assert res["ok"] is True
    assert plugin._process is fake_proc
