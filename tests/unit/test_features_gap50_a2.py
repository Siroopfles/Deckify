"""Unit tests closing Phase 50 coverage gaps in cutscene, equalizer, safe_mode, and ha_emitter."""

from __future__ import annotations

import asyncio
import subprocess
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from py_modules.features import cutscene as cs_mod
from py_modules.features import equalizer as eq_mod
from py_modules.features import ha_emitter as ha_mod
from py_modules.features import safe_mode as sm_mod

# ── cutscene.py ──────────────────────────────────────────────────────────────


class TestCutsceneGaps:
    def test_resolve_game_sink_input_ids_edges(self):
        # Empty / no match / zero id / excluded pid
        assert cs_mod.resolve_game_sink_input_ids("") == []
        assert cs_mod.resolve_game_sink_input_ids("no headers") == []
        stdout = (
            "Sink Input #0\n"
            '  application.name = "Zero"\n'
            "Sink Input #42\n"
            '  application.process.id = "999"\n'
            '  application.name = "Game"\n'
            "Sink Input #43\n"
            '  application.name = "MyGame"\n'
        )
        assert cs_mod.resolve_game_sink_input_ids(stdout, exclude_pids={999}) == [43]

    def test_terminate_proc_timeout_and_errors(self):
        plugin = SimpleNamespace(_settings={})
        det = cs_mod.CutsceneDetector(plugin)

        class _StubbornProc:
            def __init__(self):
                self.killed = False
                self.waits = 0

            def poll(self):
                return None

            def terminate(self):
                pass

            def wait(self, timeout=None):
                self.waits += 1
                if self.waits == 1:
                    raise subprocess.TimeoutExpired("parec", timeout or 0.05)

            def kill(self):
                self.killed = True

        proc = _StubbornProc()
        det._terminate_proc(proc)
        assert proc.killed is True

        class _GoneProc:
            def poll(self):
                raise RuntimeError("poll fail")

            def terminate(self):
                raise ProcessLookupError()

        det._terminate_proc(_GoneProc())
        assert det._process is None

    def test_collect_excluded_pids_and_query_fail(self, monkeypatch):
        plugin = SimpleNamespace(
            _settings={},
            _process=SimpleNamespace(pid=111),
            _librespot_proc=SimpleNamespace(pid=222),
        )
        det = cs_mod.CutsceneDetector(plugin)
        pids = det._collect_excluded_pids()
        assert 111 in pids and 222 in pids

        monkeypatch.setattr(cs_mod, "_build_deck_command", lambda args: (_ for _ in ()).throw(RuntimeError("no drop")))
        assert asyncio.run(det._query_game_sink_input_ids()) == []

    def test_monitor_loop_trigger_release_and_stop(self, monkeypatch):
        settings = {
            "cutscene_auto_pause_enabled": True,
            "cutscene_threshold_db": -30.0,
            "cutscene_hold_ms": 0,
            "cutscene_resume_ms": 0,
            "cutscene_action": "duck",
        }
        fader = SimpleNamespace(set_ducking=AsyncMock())
        plugin = SimpleNamespace(_settings=settings, _volume_fader=fader)
        det = cs_mod.CutsceneDetector(plugin)

        monkeypatch.setattr(cs_mod, "_build_deck_command", lambda args: (args, {}))
        monkeypatch.setattr(det, "_query_game_sink_input_ids", AsyncMock(return_value=[7]))

        # Two chunks: loud -> trigger, then quiet -> release, then EOF -> stop loop
        loud = b"\x00\x40" * 1600
        quiet = b"\x00\x00" * 1600
        chunks = [loud, quiet, b""]

        class _FakeStdout:
            async def read(self, n):
                if not chunks:
                    return b""
                data = chunks.pop(0)
                if data == b"":
                    det._running = False
                return data

        class _FakeProc:
            def __init__(self, *args, **kwargs):
                self.stdout = _FakeStdout()
                self.pid = 555
                self.returncode = 0

            def poll(self):
                return 0

            def terminate(self):
                pass

            async def wait(self):
                return 0

        async def _fake_exec(*args, **kwargs):
            return _FakeProc()

        monkeypatch.setattr(cs_mod.asyncio, "create_subprocess_exec", _fake_exec)

        async def _run():
            det._running = True
            await det._monitor_loop()

        asyncio.run(_run())
        assert fader.set_ducking.await_count == 2

    def test_monitor_loop_spawn_error_and_disabled_mid_stream(self, monkeypatch):
        settings = {"cutscene_auto_pause_enabled": True}
        plugin = SimpleNamespace(_settings=settings)
        det = cs_mod.CutsceneDetector(plugin)
        monkeypatch.setattr(cs_mod, "_build_deck_command", lambda args: (args, {}))
        monkeypatch.setattr(det, "_query_game_sink_input_ids", AsyncMock(return_value=[7]))

        async def _stop_sleep(_secs):
            det._running = False

        monkeypatch.setattr(cs_mod.asyncio, "sleep", _stop_sleep)
        async def _fail_exec(*a, **kw):
            raise OSError("no parec")

        monkeypatch.setattr(cs_mod.asyncio, "create_subprocess_exec", _fail_exec)

        async def _run():
            det._running = True
            await det._monitor_loop()

        asyncio.run(_run())
        assert det._running is False

    def test_stop_swallows_unexpected_task_exception(self):
        plugin = SimpleNamespace(_settings={})
        det = cs_mod.CutsceneDetector(plugin)

        async def _run():
            async def _boom():
                raise RuntimeError("task boom")

            det._task = asyncio.create_task(_boom())
            await asyncio.sleep(0)
            await det.stop()

        asyncio.run(_run())
        assert det._running is False


# ── equalizer.py ─────────────────────────────────────────────────────────────


class TestEqualizerGaps:
    def test_parse_eq_node_id_non_list_and_bt_override_branches(self):
        assert eq_mod.parse_eq_node_id('{"not": "list"}') is None

        plugin = SimpleNamespace(_settings={"eq_preset": "invalid-preset"})
        mgr = eq_mod.EqualizerManager(plugin, conf_path="/tmp/fake_eq.conf", pid_path="/tmp/fake_eq.pid")
        mgr.apply_preset = AsyncMock(return_value={"ok": True})

        # set_bt_profile_override with bands only -> sets custom
        assert asyncio.run(mgr.set_bt_profile_override(None, [1.0] * 10)) is True
        assert mgr._bt_profile_preset == "custom"

        # set_bt_profile_override with preamp_mode only -> falls back to flat
        assert asyncio.run(mgr.set_bt_profile_override(None, None, preamp_mode="manual", preamp_db=-2.0)) is True
        mgr.apply_preset.assert_awaited_with("flat")

        # set_bt_profile_override with nothing -> returns True
        assert asyncio.run(mgr.set_bt_profile_override(None, None, preamp_mode=None)) is True

    def test_pid_write_symlink_and_clear_symlink(self, tmp_path):
        plugin = SimpleNamespace(_settings={})
        pid_link = tmp_path / "eq.pid"
        target = tmp_path / "target"
        target.write_text("x", encoding="utf-8")
        pid_link.symlink_to(target)

        mgr = eq_mod.EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"), pid_path=str(pid_link))
        mgr._write_pid(12345)
        assert pid_link.is_symlink()
        mgr._clear_pid()
        assert not pid_link.exists()

    def test_cleanup_stale_process_edges(self, tmp_path):
        plugin = SimpleNamespace(_settings={})
        pid_file = tmp_path / "eq.pid"
        mgr = eq_mod.EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"), pid_path=str(pid_file))

        # PID <= 1 clears pid file
        pid_file.write_text("1", encoding="utf-8")
        asyncio.run(mgr.cleanup_stale_process())
        assert not pid_file.exists()

        # Non-existent PID clears pid file (OSError reading /proc/<pid>/cmdline)
        pid_file.write_text("99999999", encoding="utf-8")
        asyncio.run(mgr.cleanup_stale_process())
        assert not pid_file.exists()

    def test_route_type_error_and_pw_cli_errors(self, monkeypatch, tmp_path):
        plugin = SimpleNamespace(_settings={"eq_preset": "flat"})
        mgr = eq_mod.EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"), pid_path=str(tmp_path / "eq.pid"))
        mgr._process = SimpleNamespace(poll=lambda: None)

        monkeypatch.setattr(eq_mod, "_exec", AsyncMock(side_effect=TypeError("bad sig")))
        assert asyncio.run(mgr._route_eq_output_to_sink("sink")) is False

        monkeypatch.setattr(eq_mod, "_exec", AsyncMock(side_effect=RuntimeError("dump fail")))
        assert asyncio.run(mgr._discover_node_id()) is None

        mgr._node_id = 42
        assert asyncio.run(mgr._apply_pw_cli_params([0.0] * 10)) is False

    def test_resolve_hardware_sink_and_ephemeral_guards(self, monkeypatch, tmp_path):
        plugin = SimpleNamespace(_settings={"eq_preset": "rock"})
        mgr = eq_mod.EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"), pid_path=str(tmp_path / "eq.pid"))
        monkeypatch.setattr(eq_mod, "_exec", AsyncMock(side_effect=RuntimeError("pactl fail")))
        assert asyncio.run(mgr._resolve_hardware_sink()) == "@DEFAULT_SINK@"

        # apply_ephemeral_preset invalid
        assert asyncio.run(mgr.apply_ephemeral_preset("nope"))["ok"] is False

        # apply_ephemeral_preset idempotent repeat
        valid_preset = next(k for k in eq_mod.EQ_PRESETS if k not in ("flat", "custom"))
        mgr._ephemeral_preset = valid_preset
        mgr._ephemeral_bands = None
        mgr._ephemeral_app_id = 5
        mgr._preview_active = False
        assert asyncio.run(mgr.apply_ephemeral_preset(valid_preset, app_id=5)) == {"ok": True, "preset": valid_preset}

        # clear_preview when active restores ephemeral
        mgr._preview_active = True
        mgr.apply_preset = AsyncMock(return_value={"ok": True})
        assert asyncio.run(mgr.clear_preview())["ok"] is True

        # set_bands while ephemeral override active defers
        res = asyncio.run(mgr.set_bands([1.0] * 10))
        assert res["deferred_by_game_override"] is True

    def test_on_sink_changed_restart_failure_and_stop_fallback(self, monkeypatch, tmp_path):
        plugin = SimpleNamespace(_settings={"eq_preset": "rock"})
        mgr = eq_mod.EqualizerManager(plugin, conf_path=str(tmp_path / "eq.conf"), pid_path=str(tmp_path / "eq.pid"))
        mgr._process = SimpleNamespace(
            poll=lambda: None, pid=1, terminate=lambda: None, kill=lambda: None, wait=lambda: 0
        )
        mgr._config_target_sink = "old_sink"
        mgr._active_bands = [0.0] * 10
        mgr._route_librespot_to_sink = AsyncMock(return_value=True)
        mgr._start_process = AsyncMock(return_value={"ok": False, "error": "boom"})
        mgr.stop = AsyncMock()

        res = asyncio.run(mgr.on_sink_changed("new_sink"))
        assert res["ok"] is False
        assert res["isolated"] is False

        # Invalid sink name
        assert asyncio.run(mgr.on_sink_changed("bad sink; rm -rf"))["ok"] is False

        # Real stop with pid=1 uses terminate/wait path
        real_mgr = eq_mod.EqualizerManager(
            plugin, conf_path=str(tmp_path / "eq2.conf"), pid_path=str(tmp_path / "eq2.pid")
        )
        terminated = []
        killed = []

        class _P:
            pid = 1

            def poll(self):
                return None

            def terminate(self):
                terminated.append(True)

            def kill(self):
                killed.append(True)

            def wait(self):
                return 0

        real_mgr._process = _P()
        monkeypatch.setattr(eq_mod, "_exec", AsyncMock(side_effect=TimeoutError("wait timeout")))
        asyncio.run(real_mgr.stop())
        assert terminated == [True]
        assert killed == [True]


# ── safe_mode.py ─────────────────────────────────────────────────────────────


class TestSafeModeGaps:
    def test_settings_persist_and_read_enabled_edges(self):
        saved = []
        ctx = SimpleNamespace(settings={"a": 1}, persist_settings=lambda: saved.append(True))
        plugin = SimpleNamespace(_ctx=ctx)
        assert sm_mod._get_settings(None) == {}
        assert sm_mod._get_settings(plugin) == {"a": 1}
        assert sm_mod._get_settings(SimpleNamespace()) == {}
        sm_mod._persist_settings(None)
        sm_mod._persist_settings(plugin)
        assert saved == [True]

        assert sm_mod._read_enabled_map(None) == {}
        bad_reg = SimpleNamespace(get_statuses=lambda: (_ for _ in ()).throw(RuntimeError("x")))
        assert sm_mod._read_enabled_map(bad_reg) == {}
        assert sm_mod._read_enabled_map(SimpleNamespace(get_statuses=lambda: "not-list")) == {}
        assert sm_mod._read_enabled_map(SimpleNamespace(get_statuses=lambda: ["skip", {"feature_id": "unknown"}])) == {}

    def test_resolve_paths_and_log_tail(self, tmp_path):
        assert sm_mod._resolve_settings_path(SimpleNamespace(_settings_path="/a/b.json"), None) == "/a/b.json"
        assert sm_mod._resolve_log_path(None, str(tmp_path)).endswith("deckify.log")
        assert sm_mod._read_log_tail(str(tmp_path / "missing.log"), 0) == []

        log_file = tmp_path / "d.log"
        log_file.write_text("line1\n", encoding="utf-8")
        log_link = tmp_path / "link.log"
        log_link.symlink_to(log_file)
        assert sm_mod._read_log_tail(str(log_link), 10) == []

    def test_checks_failure_branches(self, tmp_path):
        # feature registry exception
        reg = SimpleNamespace(get_statuses=lambda: (_ for _ in ()).throw(RuntimeError("reg fail")))
        chk, failing = sm_mod._check_feature_registry(reg)
        assert chk["ok"] is False and failing == []

        # cdp probe exception
        chk_cdp, aff = sm_mod._check_cdp(
            9229, {"cdp_bridge": True}, lambda p: (_ for _ in ()).throw(RuntimeError("cdp"))
        )
        assert chk_cdp["ok"] is False and aff == ["cdp_bridge"]

        # pipewire collector exception
        chk_pw, aff_pw = sm_mod._check_pipewire({"equalizer": True}, lambda: (_ for _ in ()).throw(RuntimeError("pw")))
        assert chk_pw["ok"] is False and aff_pw == ["equalizer"]

        # storage integrity with failing quick_check and non-dict settings.json
        class _Conn:
            def execute(self, sql):
                return SimpleNamespace(fetchone=lambda: ("corrupt",))

        plugin = SimpleNamespace(_storage=SimpleNamespace(_conn=_Conn(), _lock=None))
        bad_settings = tmp_path / "settings.json"
        bad_settings.write_text("[]", encoding="utf-8")
        chk_st = sm_mod._check_storage_integrity(plugin, str(bad_settings))
        assert chk_st["ok"] is False
        assert len(chk_st["evidence"]) >= 2

        # symlink settings.json
        link_settings = tmp_path / "link_settings.json"
        link_settings.symlink_to(bad_settings)
        chk_link = sm_mod._check_storage_integrity(SimpleNamespace(), str(link_settings))
        assert chk_link["ok"] is False

        # sqlite None conn
        chk_none = sm_mod._check_storage_integrity(
            SimpleNamespace(_storage=SimpleNamespace(_conn=None)), str(tmp_path / "none.json")
        )
        assert chk_none["ok"] is False

    def test_get_status_and_restore_error_branch(self):
        reg = SimpleNamespace(get_statuses=lambda: (_ for _ in ()).throw(RuntimeError("boom")))
        plugin = SimpleNamespace(_settings={"safe_mode_active": True}, _feature_registry=reg)
        status = sm_mod.get_safe_mode_status(plugin)
        assert status["quarantined_features"] == []

        # restore_safe_mode_snapshot reports failed feature and still exits safe mode
        reg_fail = SimpleNamespace(set_enabled=AsyncMock(side_effect=RuntimeError("cannot enable")))
        plugin2 = SimpleNamespace(
            _settings={"safe_mode_active": True, "safe_mode_snapshot": {"spectrum": True}},
            _feature_registry=reg_fail,
        )
        res = asyncio.run(sm_mod.restore_safe_mode_snapshot(plugin2))
        assert res["ok"] is False
        assert res["failed_features"] == ["spectrum"]
        assert plugin2._settings["safe_mode_active"] is False


# ── ha_emitter.py ────────────────────────────────────────────────────────────


class TestHaEmitterGaps:
    def test_host_validation_and_resolved_host_edges(self, monkeypatch):
        assert ha_mod.is_local_or_lan_host(123) is False  # type: ignore[arg-type]
        assert ha_mod.is_local_or_lan_host("example.com") is False

        with pytest.raises(ValueError, match="blocked"):
            ha_mod._validate_host_scope("127.0.0.1", allow_non_local=True)
        with pytest.raises(ValueError, match="RFC1918"):
            ha_mod._validate_host_scope("example.com", allow_non_local=False)

        # _check_resolved_host OSError returns quietly; bad addr raises
        monkeypatch.setattr(ha_mod.socket, "getaddrinfo", lambda *a, **kw: (_ for _ in ()).throw(OSError("dns")))
        ha_mod._check_resolved_host("home.local", 8123, False)

        monkeypatch.setattr(ha_mod.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", ("not-an-ip", 80))])
        with pytest.raises(ValueError, match="invalid"):
            ha_mod._check_resolved_host("bad.example", 80, True)

        monkeypatch.setattr(ha_mod.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", ("127.0.0.1", 80))])
        with pytest.raises(ValueError, match="loopback"):
            ha_mod._check_resolved_host("rebind.example", 80, True)

        monkeypatch.setattr(ha_mod.socket, "getaddrinfo", lambda *a, **kw: [(0, 0, 0, "", ("93.184.216.34", 80))])
        with pytest.raises(ValueError, match="outside RFC1918"):
            ha_mod._check_resolved_host("pub.example", 80, False)

    def test_url_mqtt_packet_validation_errors(self):
        with pytest.raises(ValueError, match="string"):
            ha_mod.validate_webhook_url(123)  # type: ignore[arg-type]
        with pytest.raises(ValueError, match="empty"):
            ha_mod.validate_webhook_url("   ")
        with pytest.raises(ValueError, match="control"):
            ha_mod.validate_webhook_url("http://192.168.1.1/a\nb")
        with pytest.raises(ValueError, match="http"):
            ha_mod.validate_webhook_url("ftp://192.168.1.1/hook")
        with pytest.raises(ValueError, match="credentials"):
            ha_mod.validate_webhook_url("http://user:pw@192.168.1.1/hook")
        with pytest.raises(ValueError, match="hostname"):
            ha_mod.validate_webhook_url("http:///hook")
        with pytest.raises(ValueError, match="port"):
            ha_mod.validate_webhook_url("http://192.168.1.1:99999/hook")
        with pytest.raises(ValueError, match="fragment"):
            ha_mod.validate_webhook_url("http://192.168.1.1/hook#frag")

        with pytest.raises(ValueError, match="string"):
            ha_mod.validate_mqtt_target(123)  # type: ignore[arg-type]
        with pytest.raises(ValueError, match="empty"):
            ha_mod.validate_mqtt_target(" ")
        with pytest.raises(ValueError, match="port"):
            ha_mod.validate_mqtt_target("192.168.1.1", port=0)

        with pytest.raises(ValueError, match="integer"):
            ha_mod.encode_remaining_length(True)  # type: ignore[arg-type]
        with pytest.raises(ValueError, match="range"):
            ha_mod.encode_remaining_length(-1)
        with pytest.raises(ValueError, match="65535"):
            ha_mod._encode_mqtt_utf8("x" * 70000)
        with pytest.raises(ValueError, match="keepalive"):
            ha_mod.build_mqtt_connect_packet("cid", keepalive=-1)
        with pytest.raises(ValueError, match="topic"):
            ha_mod.build_mqtt_publish_packet("", b"x")
        with pytest.raises(ValueError, match="wildcards"):
            ha_mod.build_mqtt_publish_packet("a/+/b", b"x")
        with pytest.raises(ValueError, match="bytes"):
            ha_mod.build_mqtt_publish_packet("a/b", "str")  # type: ignore[arg-type]

    def test_secrets_and_send_webhook_mqtt_edges(self, tmp_path, monkeypatch):
        secrets_file = tmp_path / "ha_secrets.json"
        secrets_file.write_text("[]", encoding="utf-8")
        emitter = ha_mod.HomeAssistantEmitter(secrets_path=str(secrets_file))
        assert emitter.load_secrets()["webhook_token"] == ""

        secrets_file.write_text("{bad", encoding="utf-8")
        assert emitter.load_secrets()["webhook_token"] == ""

        link = tmp_path / "ha_link.json"
        link.symlink_to(secrets_file)
        emitter_link = ha_mod.HomeAssistantEmitter(secrets_path=str(link))
        with pytest.raises(ValueError, match="symlink"):
            emitter_link.save_secrets(webhook_token="tok")

        with pytest.raises(ValueError, match="Unsupported"):
            emitter.build_event_payload("unknown_evt")

        # Redirect handler raises HTTPError
        handler = ha_mod._NoRedirectHandler()
        with pytest.raises(ha_mod.urllib.error.HTTPError):
            handler.redirect_request(None, None, 302, "Found", {}, "http://example.com")

        # _send_webhook_sync blocked host and dns rebind
        assert emitter._send_webhook_sync("http://127.0.0.1/hook", {"event": "test"})["ok"] is False
        monkeypatch.setattr(ha_mod, "_check_resolved_host", lambda *a: (_ for _ in ()).throw(ValueError("rebind")))
        assert emitter._send_webhook_sync("http://home.local/hook", {"event": "test"})["ok"] is False
        assert emitter._send_mqtt_sync("home.local", 1883, "deckify/events", {"event": "test"})["ok"] is False

        # _send_mqtt_sync invalid topic
        assert emitter._send_mqtt_sync("192.168.1.1", 1883, "bad/#", {"event": "test"})["ok"] is False

        # _dispatch_payload with no channels configured
        res = asyncio.run(emitter._dispatch_payload({"event": "test"}, {}))
        assert res["ok"] is False

        # emit_event disabled skips
        skipped = asyncio.run(emitter.emit_event("play", settings={"ha_enabled": False}))
        assert skipped["skipped"] is True

        # emit_test calls dispatch
        test_res = asyncio.run(emitter.emit_test(settings={}))
        assert test_res["ok"] is False
