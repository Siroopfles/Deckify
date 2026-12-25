"""Unit tests closing Phase 50 coverage gaps in romanize, dock, spectrum, flatpak_installer, and bluetooth_profiles."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from py_modules.features import bluetooth_profiles as bt_mod
from py_modules.features import dock as dock_mod
from py_modules.features import flatpak_installer as fp_mod
from py_modules.features import romanize as rom_mod
from py_modules.features import spectrum as sp_mod

# ── romanize.py ──────────────────────────────────────────────────────────────


class TestRomanizeGaps:
    def test_detect_song_script_and_korean_edges(self):
        assert rom_mod.detect_song_script(["", "hello"]) is None
        assert rom_mod.detect_song_script(["", "안녕"]) == "ko"
        assert rom_mod.detect_song_script(["世界"]) == "zh"
        assert rom_mod.romanize_korean("") == ""
        # Korean with non-Hangul separator resets carry_onset
        assert rom_mod.romanize_korean("가!나") == "ga!na"

    def test_peek_kana_and_japanese_branches(self):
        assert rom_mod._peek_kana_romaji("", 0) == ""
        assert rom_mod._peek_kana_romaji("きゃ", 0) == "kya"
        assert rom_mod._peek_kana_romaji("あ", 0) == "a"
        assert rom_mod._peek_kana_romaji("A", 0) == ""

        # Prolonged sound mark, syllabic n before vowel vs consonant, digraph with sokuon, kanji compound
        assert rom_mod.romanize_japanese("") == ""
        assert "a" in rom_mod.romanize_japanese("かー")
        assert rom_mod.romanize_japanese("んあ") == "n'a"
        assert rom_mod.romanize_japanese("んか") == "nka"
        assert rom_mod.romanize_japanese("っきゃ") == "kkya"
        # Kanji compound / single kanji / passthrough punctuation
        res_kanji = rom_mod.romanize_japanese("東京、テスト!")
        assert isinstance(res_kanji, str) and len(res_kanji) > 0
        # Sokuon before multi-char kanji or single kanji
        res_sokuon = rom_mod.romanize_japanese("っ私")
        assert isinstance(res_sokuon, str) and len(res_sokuon) > 0

    def test_chinese_romanize_line_and_romalrc(self):
        assert rom_mod.romanize_chinese("") == ""
        assert rom_mod.romanize_chinese("你好!") != ""
        assert rom_mod.romanize_line("hello") is None
        assert rom_mod.romanize_line("안녕", song_script="zh") is not None
        assert rom_mod.romanize_line("你好", song_script="zh") is not None
        assert rom_mod.romanize_line("あいう", song_script="zh") == "aiu"

        assert rom_mod.parse_romalrc("") == []
        parsed = rom_mod.parse_romalrc("no tag\n[01:02.5]line1\n[01:03.25]line2\n[01:04.125]line3\n")
        assert parsed[0][0] == 62500
        assert parsed[1][0] == 63250
        assert parsed[2][0] == 64125

        assert rom_mod.align_romalrc_to_lines([]) == []
        aligned = rom_mod.align_romalrc_to_lines(
            [{"time_ms": 1000, "text": "hello"}, {"time_ms": 2000, "text": "안녕"}],
            romalrc_text="[00:02.100]annyeong\n[00:05.000]later",
        )
        assert aligned[0]["romanized"] is None
        assert aligned[1]["romanized"] == "annyeong"


# ── dock.py ──────────────────────────────────────────────────────────────────


class TestDockGaps:
    def test_classify_parse_and_select_edges(self):
        assert dock_mod.classify_sink("") == "internal"
        assert dock_mod.classify_sink("deckify_eq_sink") == "eq_virtual"
        assert dock_mod.classify_sink("bluez_output.AA_BB_CC_DD_EE_FF") == "bluetooth"
        assert dock_mod.classify_sink("alsa_output.usb-DAC") == "usb"
        assert dock_mod.classify_sink("alsa_output.pci-0000_04_00.1.hdmi-stereo") == "hdmi"
        assert dock_mod.parse_pactl_sinks_detailed("") == []
        assert dock_mod.select_dock_target([], "auto") is None
        eq_sinks = [{"name": "deckify_eq_sink", "kind": "eq_virtual"}]
        assert dock_mod.select_dock_target(eq_sinks, "deckify_eq_sink") is None

    def test_switcher_terminate_tv_mode_and_settings_edges(self, monkeypatch):
        plugin = SimpleNamespace(_settings={"dock_auto_switch_enabled": False}, control_playback=AsyncMock())
        sw = dock_mod.DockAudioSwitcher(plugin)

        class _Proc:
            returncode = None

            def terminate(self):
                pass

            async def wait(self):
                raise TimeoutError("stuck")

            def kill(self):
                pass

        asyncio.run(sw._terminate_proc(_Proc()))
        sw._running = True
        sw.evaluate_now = AsyncMock(side_effect=RuntimeError("eval fail"))
        asyncio.run(sw.on_tv_mode_changed(True))
        assert sw._tv_mode_active is True

        # on_settings_changed disable when docked restores
        sw._docked_sink = "alsa_output.usb-DAC"
        sw._restore_pre_dock = AsyncMock()
        monkeypatch.setattr(dock_mod, "_exec", AsyncMock(return_value=([], "")))
        asyncio.run(sw.on_settings_changed("dock_auto_switch_enabled", False))
        assert sw._status == "disabled"

    def test_restore_pre_dock_and_plugin_playing_edges(self, monkeypatch):
        plugin = SimpleNamespace(
            _settings={"dock_pause_on_undock": True, "audio_quality": "lossless", "bit_perfect_clock": True},
            _poll_play_state="playing",
            control_playback=AsyncMock(side_effect=RuntimeError("pause fail")),
            _is_playing=lambda: (_ for _ in ()).throw(RuntimeError("boom")),
        )
        sw = dock_mod.DockAudioSwitcher(plugin)
        sw._pre_dock_sink = "alsa_output.pci-0000_04_00.6.analog-stereo"
        monkeypatch.setattr(dock_mod.volume, "set_audio_sink", AsyncMock(return_value={"ok": True}))
        monkeypatch.setattr(dock_mod.volume, "configure_pipewire_clock", AsyncMock())
        monkeypatch.setattr(dock_mod.decky, "emit", AsyncMock())

        asyncio.run(sw._restore_pre_dock([], "deckify_eq_sink"))
        assert sw._status == "idle"
        assert sw._is_plugin_playing() is True  # _poll_play_state == "playing"

    def test_evaluate_now_and_tv_hardware_context_edges(self, monkeypatch):
        plugin = SimpleNamespace(
            _settings={"dock_auto_switch_enabled": True, "dock_target_sink": "auto"},
            _equalizer_manager=SimpleNamespace(is_active=True, _target_hardware_sink="other_sink"),
        )
        sw = dock_mod.DockAudioSwitcher(plugin)
        monkeypatch.setattr(dock_mod, "_exec", AsyncMock(return_value="bad-shape"))
        asyncio.run(sw.evaluate_now())
        assert sw._status == "idle"

        monkeypatch.setattr(dock_mod, "_exec", AsyncMock(side_effect=RuntimeError("boom")))
        asyncio.run(sw.evaluate_now())
        assert sw._status == "idle"

        ctx_tuple = dock_mod.build_tv_hardware_context([], power_state=(False, False))
        assert ctx_tuple["is_steam_machine"] is True
        ctx_none = dock_mod.build_tv_hardware_context([], power_state=None)
        assert ctx_none["is_steam_machine"] is False

    def test_get_tv_hardware_context_oserror(self, monkeypatch):
        from py_modules.domains.playback import controls as ctrl_mod
        from py_modules.features import eco as eco_mod

        plugin = SimpleNamespace(_dock_switcher=SimpleNamespace(_status="idle", _last_sinks=[]))
        monkeypatch.setattr(dock_mod, "_exec", AsyncMock(return_value=([{"name": "s1", "kind": "hdmi"}], "s1")))
        monkeypatch.setattr(ctrl_mod, "detect_host_hardware_label", lambda: "Steam Deck")
        monkeypatch.setattr(eco_mod, "read_power_supply_state", lambda: (_ for _ in ()).throw(OSError("no ps")))
        ctx = asyncio.run(dock_mod.get_tv_hardware_context(plugin))
        assert ctx["is_tv_connected"] is True


# ── spectrum.py ──────────────────────────────────────────────────────────────


class TestSpectrumGaps:
    def test_get_pactl_sink_inputs_stdout_failure(self, monkeypatch):
        monkeypatch.setattr(sp_mod, "_build_deck_command", lambda args: (_ for _ in ()).throw(RuntimeError("fail")))
        assert asyncio.run(sp_mod._get_pactl_sink_inputs_stdout()) == ""

        async def _fake_exec(*args, **kwargs):
            return SimpleNamespace(returncode=1, communicate=AsyncMock(return_value=(b"", b"")))

        monkeypatch.setattr(sp_mod, "_build_deck_command", lambda args: (args, {}))
        monkeypatch.setattr(sp_mod.asyncio, "create_subprocess_exec", _fake_exec)
        assert asyncio.run(sp_mod._get_pactl_sink_inputs_stdout()) == ""

    def test_emit_on_done_and_terminate_proc_edges(self, monkeypatch):
        plugin = SimpleNamespace(_settings={})
        sa = sp_mod.SpectrumAnalyzer(plugin)

        async def _run():
            # _emit catches exception and closes unawaited coroutine
            monkeypatch.setattr(sp_mod.decky, "emit", lambda *a: (_ for _ in ()).throw(RuntimeError("emit fail")))
            sa._emit([0.0] * 16, False, "closed")

            # _on_emit_done handles cancelled and failed tasks
            async def _fail():
                raise RuntimeError("boom")

            t_fail = asyncio.create_task(_fail())
            with pytest.raises(RuntimeError):
                await t_fail
            sa._on_emit_done(t_fail)

            t_cancel = asyncio.create_task(asyncio.sleep(0))
            t_cancel.cancel()
            import contextlib

            with contextlib.suppress(asyncio.CancelledError):
                await t_cancel
            sa._on_emit_done(t_cancel)

            # _terminate_proc timeout -> kill
            class _Proc:
                returncode = None

                def terminate(self):
                    pass

                async def wait(self):
                    raise TimeoutError("stuck")

                def kill(self):
                    pass

            sa._proc = _Proc()
            await sa._terminate_proc()
            assert sa._proc is None

            # _stop_locked swallows unexpected task exception
            async def _boom():
                raise RuntimeError("loop boom")

            sa._task = asyncio.create_task(_boom())
            await asyncio.sleep(0)
            await sa._stop_locked(reason="closed")

        asyncio.run(_run())
        assert sa._active is False

    def test_capture_loop_timeout_and_error(self, monkeypatch):
        plugin = SimpleNamespace(_settings={})
        sa = sp_mod.SpectrumAnalyzer(plugin)
        emitted = []
        monkeypatch.setattr(sa, "_emit", lambda b, a, r: emitted.append((a, r)))
        monkeypatch.setattr(sp_mod.shutil, "which", lambda cmd: "/usr/bin/parec")
        monkeypatch.setattr(sp_mod, "_get_pactl_sink_inputs_stdout", AsyncMock(return_value=""))
        monkeypatch.setattr(sp_mod, "resolve_spotify_sink_input_ids", lambda *a, **kw: ["42"])
        monkeypatch.setattr(sp_mod, "_build_deck_command", lambda args: (args, {}))

        class _FakeStdout:
            def __init__(self):
                self.calls = 0

            async def readexactly(self, n):
                self.calls += 1
                if self.calls == 1:
                    raise TimeoutError()
                sa._active = False
                raise EOFError()

        class _FakeProc:
            returncode = 0
            stdout = _FakeStdout()

            def terminate(self):
                pass

            async def wait(self):
                return 0

        async def _fake_exec(*args, **kwargs):
            return _FakeProc()

        monkeypatch.setattr(sp_mod.asyncio, "create_subprocess_exec", _fake_exec)

        async def _run():
            sa._active = True
            sa._last_bands = [0.8] * 16
            await sa._capture_loop()

        asyncio.run(_run())
        assert (True, "playing") in emitted


# ── flatpak_installer.py ─────────────────────────────────────────────────────


class TestFlatpakInstallerGaps:
    def test_default_run_cmd_and_detect_timeout(self, monkeypatch):
        monkeypatch.setattr(
            fp_mod.subprocess,
            "run",
            lambda *a, **kw: SimpleNamespace(returncode=0, stdout=""),
        )
        res = fp_mod._default_run_cmd(["true"], env={}, timeout=1)
        assert res.returncode == 0

        def _timeout(*a, **kw):
            raise fp_mod.subprocess.TimeoutExpired("flatpak", 5)

        det = fp_mod.detect_spotify_flatpak(run_cmd=_timeout)
        assert det["installed"] is False
        assert det["flatpak_available"] is True

        assert fp_mod.check_flathub_remote(run_cmd=_timeout) is False

    def test_service_emit_and_cancel_edges(self):
        async def _boom_emit(evt, payload):
            raise RuntimeError("emit fail")

        svc = fp_mod.FlatpakInstallerService(emit_fn=_boom_emit, min_emit_interval_sec=0.0)

        async def _run():
            await svc._emit(force=True)
            # _emit_terminal is idempotent
            await svc._emit_terminal("completed")
            await svc._emit_terminal("error", error="ignored")
            assert svc.get_status()["state"] == "completed"

            # start_install when already running fails
            svc._task = asyncio.create_task(asyncio.sleep(0))
            res = await svc.start_install()
            assert res["ok"] is False
            await svc._task

            # _terminate_proc_group with pid=1
            class _P:
                pid = 1
                returncode = None

                def terminate(self):
                    pass

                async def wait(self):
                    return 0

            await svc._terminate_proc_group(_P())

        asyncio.run(_run())

    def test_run_install_error_paths(self, monkeypatch):
        svc = fp_mod.FlatpakInstallerService(
            emit_fn=AsyncMock(),
            run_cmd=lambda *a, **kw: SimpleNamespace(returncode=1, stdout=""),
        )
        monkeypatch.setattr(svc, "_spawn_and_drain", AsyncMock(return_value=(1, "add remote failed")))
        asyncio.run(svc._run_install())
        assert svc.get_status()["state"] == "error"
        assert "add remote failed" in (svc.get_status()["error"] or "")

        svc2 = fp_mod.FlatpakInstallerService(
            emit_fn=AsyncMock(),
            run_cmd=lambda *a, **kw: SimpleNamespace(returncode=0, stdout="flathub\n"),
        )
        monkeypatch.setattr(svc2, "_spawn_and_drain", AsyncMock(side_effect=OSError("missing flatpak")))
        asyncio.run(svc2._run_install())
        assert svc2.get_status()["flatpak_available"] is False

        svc3 = fp_mod.FlatpakInstallerService(
            emit_fn=AsyncMock(),
            run_cmd=lambda *a, **kw: SimpleNamespace(returncode=0, stdout="flathub\n"),
        )
        monkeypatch.setattr(svc3, "_spawn_and_drain", AsyncMock(side_effect=RuntimeError("unexpected")))
        asyncio.run(svc3._run_install())
        assert svc3.get_status()["state"] == "error"

    def test_cancel_install_waiting_task(self):
        svc = fp_mod.FlatpakInstallerService(emit_fn=AsyncMock())

        async def _run():
            ev = asyncio.Event()

            async def _hang():
                await ev.wait()

            svc._task = asyncio.create_task(_hang())
            res = await svc.cancel_install()
            assert res["ok"] is True
            assert res["state"] == "cancelled"

        asyncio.run(_run())


# ── bluetooth_profiles.py ────────────────────────────────────────────────────


class TestBluetoothProfilesGaps:
    def test_sanitize_opt_int_and_prefix_validation(self):
        assert bt_mod._sanitize_opt_int("bad", 0, 100) is None
        assert bt_mod._sanitize_opt_int(float("inf"), 0, 100) is None
        assert bt_mod.normalize_bt_sink_prefix("") is None
        with pytest.raises(ValueError, match="Invalid"):
            bt_mod.sanitize_bt_profile({}, "invalid")

    def test_manager_settings_persist_and_validation(self, monkeypatch):
        saved = []
        monkeypatch.setattr(bt_mod, "_save_settings", lambda s: saved.append(s))
        plugin = SimpleNamespace(_settings="bad")
        mgr = bt_mod.BluetoothProfileManager(plugin)
        assert mgr.get_profiles() == {}
        assert mgr.save_profile("bad", {})["ok"] is False
        assert mgr.save_profile("bluez_output.AA_BB_CC_DD_EE_FF", "not-dict")["ok"] is False
        assert mgr.delete_profile("bad")["ok"] is False
        assert mgr.save_current_device_as_profile("bad")["ok"] is False

        res = mgr.save_profile("bluez_output.AA_BB_CC_DD_EE_FF", {"name": "Pods", "eq_preset": "invalid"})
        assert res["ok"] is True
        assert saved

    def test_resolve_active_prefix_apply_volume_and_latency(self):
        plugin = SimpleNamespace(
            _settings={"sink_latency_offsets": {"bluez_output.AA_BB_CC_DD_EE_FF": 120, "hdmi_1": 80}},
            _active_audio_sink="bluez_output.AA_BB_CC_DD_EE_FF",
            _poll_volume=50,
        )
        mgr = bt_mod.BluetoothProfileManager(plugin)
        assert mgr._resolve_active_bt_prefix([], "deckify_eq_sink") == "bluez_output.AA_BB_CC_DD_EE_FF"
        assert mgr.resolve_effective_latency_offset_ms("bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink") == 120
        assert mgr.resolve_effective_latency_offset_ms("hdmi_1") == 80

        # _apply_volume without set_volume mutates _poll_volume directly
        asyncio.run(mgr._apply_volume(77))
        assert plugin._poll_volume == 77

        # _restore_baseline when no active prefix is a no-op
        asyncio.run(mgr._restore_baseline())
        assert mgr._active_prefix is None
