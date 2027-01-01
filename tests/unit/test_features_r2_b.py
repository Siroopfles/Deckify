"""Round 2 coverage gap closure for dock.py, cutscene.py, and romanize.py."""

from __future__ import annotations

import asyncio
import subprocess
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

from py_modules.features import cutscene as cutscene_mod
from py_modules.features import dock as dock_mod
from py_modules.features import romanize as rom_mod
from py_modules.features.cutscene import CutsceneDetector
from py_modules.features.dock import DockAudioSwitcher

# ---------------------------------------------------------------------------
# dock.py
# ---------------------------------------------------------------------------


def test_dock_get_detailed_sinks_fallback_on_failure(monkeypatch):
    def failing_run(*_args, **_kwargs):
        raise OSError("pactl unavailable")

    monkeypatch.setattr(dock_mod, "_build_deck_command", lambda args: (args, {}))
    monkeypatch.setattr(subprocess, "run", failing_run)
    monkeypatch.setattr(
        dock_mod,
        "_get_pactl_sinks",
        lambda: [
            {"name": "deckify_eq_sink", "description": "EQ"},
            {"name": "", "description": "Empty"},
            {"name": "alsa_output.usb-dac", "description": ""},
        ],
    )
    sinks, default_sink = dock_mod.get_detailed_sinks()
    assert default_sink == ""
    assert len(sinks) == 1
    assert sinks[0]["name"] == "alsa_output.usb-dac"
    assert sinks[0]["description"] == "alsa_output.usb-dac"


def test_dock_switcher_debounced_eval_and_monitor_paths(monkeypatch):
    plugin = SimpleNamespace(_settings={"dock_auto_switch_enabled": True})
    switcher = DockAudioSwitcher(plugin)

    async def fast_sleep(_s):
        return None

    async def boom_eval():
        raise RuntimeError("eval boom")

    monkeypatch.setattr(asyncio, "sleep", fast_sleep)
    monkeypatch.setattr(switcher, "evaluate_now", boom_eval)

    async def run_debounce():
        switcher._schedule_debounced_evaluate()
        task = switcher._debounce_task
        assert task is not None
        await task

    asyncio.run(run_debounce())

    # _monitor_loop when pactl is missing
    monkeypatch.setattr(dock_mod.shutil, "which", lambda _name: None)
    switcher._running = True
    asyncio.run(switcher._monitor_loop())
    assert switcher._running is False


def test_dock_switcher_tv_mode_and_settings_and_bluetooth(monkeypatch):
    plugin = SimpleNamespace(
        _settings={
            "dock_auto_switch_enabled": True,
            "dock_pause_on_undock": True,
            "dock_toast_enabled": True,
        },
        _poll_play_state="playing",
        control_playback=AsyncMock(side_effect=RuntimeError("pause failed")),
    )
    switcher = DockAudioSwitcher(plugin)
    switcher._running = True

    async def boom_eval():
        raise RuntimeError("tv eval boom")

    monkeypatch.setattr(switcher, "evaluate_now", boom_eval)
    asyncio.run(switcher.on_tv_mode_changed(True))
    assert switcher._tv_mode_active is True

    # _is_bluetooth_active via active EQ manager
    plugin._equalizer_manager = SimpleNamespace(is_active=True, _target_hardware_sink="bluez_output.AA_BB")
    assert switcher._is_bluetooth_active("alsa_output.internal") is True

    # _restore_pre_dock handles control_playback error & eq_virtual fallback
    emitted: list[tuple[str, dict]] = []

    async def fake_emit(name, payload):
        emitted.append((name, payload))

    monkeypatch.setattr(dock_mod.volume, "set_audio_sink", AsyncMock(return_value={"ok": True}))
    monkeypatch.setattr(dock_mod.volume, "configure_pipewire_clock", AsyncMock())
    monkeypatch.setattr(dock_mod.decky, "emit", fake_emit)

    switcher._docked_sink = "alsa_output.usb-dac"
    switcher._pre_dock_sink = "deckify_eq_sink"
    asyncio.run(switcher._restore_pre_dock([], "deckify_eq_sink", skip_pause=False))
    assert emitted and emitted[0][0] == "dock_audio_switched"
    assert emitted[0][1]["sink"] == "@DEFAULT_SINK@"


def test_dock_switcher_is_plugin_playing_callable(monkeypatch):
    # Callable _is_playing returning True and raising
    plugin = SimpleNamespace(_is_playing=lambda: True)
    switcher = DockAudioSwitcher(plugin)
    assert switcher._is_plugin_playing() is True

    plugin._is_playing = lambda: (_ for _ in ()).throw(RuntimeError("bad"))
    assert switcher._is_plugin_playing() is False


def test_dock_switcher_resolve_active_sink_and_evaluate_errors(monkeypatch):
    plugin = SimpleNamespace(
        _settings={
            "dock_auto_switch_enabled": True,
            "dock_target_sink": "auto",
            "dock_respect_bluetooth": False,
            "bit_perfect_clock": True,
        },
        _equalizer_manager=SimpleNamespace(is_active=True, _target_hardware_sink="alsa_output.usb-1"),
    )
    switcher = DockAudioSwitcher(plugin)
    assert switcher._resolve_current_active_sink("alsa_output.internal") == "alsa_output.usb-1"
    plugin._equalizer_manager.is_active = False
    assert switcher._resolve_current_active_sink("deckify_eq_sink") is None

    # evaluate_now handles _exec raising and non-tuple return
    async def bad_exec(_fn, *_args, **_kwargs):
        raise RuntimeError("exec failed")

    monkeypatch.setattr(dock_mod, "_exec", bad_exec)
    asyncio.run(switcher.evaluate_now())
    assert switcher._status == "idle"

    # evaluate_now handles set_audio_sink error result
    async def ok_exec(_fn, *_args, **_kwargs):
        return ([{"name": "alsa_output.usb-dac", "description": "USB DAC", "kind": "usb"}], "alsa_output.internal")

    emitted: list[tuple[str, dict]] = []

    async def fake_emit(name, payload):
        emitted.append((name, payload))

    monkeypatch.setattr(dock_mod, "_exec", ok_exec)
    monkeypatch.setattr(dock_mod.volume, "set_audio_sink", AsyncMock(return_value={"ok": False}))
    monkeypatch.setattr(dock_mod.decky, "emit", fake_emit)
    asyncio.run(switcher.evaluate_now())
    assert any(e[1].get("action") == "error" for e in emitted)

    # build_tv_hardware_context with tuple power_state and None
    ctx_tuple = dock_mod.build_tv_hardware_context([], power_state=(False,))
    assert ctx_tuple["is_steam_machine"] is True
    ctx_none = dock_mod.build_tv_hardware_context([], power_state=None)
    assert ctx_none["is_steam_machine"] is False


def test_dock_monitor_loop_reads_event_and_retries(monkeypatch):
    plugin = SimpleNamespace(_settings={"dock_auto_switch_enabled": True})
    switcher = DockAudioSwitcher(plugin)
    switcher._running = True
    scheduled = {"count": 0}

    def fake_schedule():
        scheduled["count"] += 1
        switcher._running = False

    class _FakeStdout:
        def __init__(self):
            self._lines = [b"Event 'new' on sink #1\n", b""]

        async def readline(self):
            return self._lines.pop(0) if self._lines else b""

    fake_proc = SimpleNamespace(stdout=_FakeStdout(), returncode=None, terminate=lambda: None, wait=AsyncMock())

    monkeypatch.setattr(dock_mod.shutil, "which", lambda _n: "/usr/bin/pactl")
    monkeypatch.setattr(dock_mod, "_build_deck_command", lambda args: (args, {}))
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc))
    monkeypatch.setattr(switcher, "_schedule_debounced_evaluate", fake_schedule)

    asyncio.run(switcher._monitor_loop())
    assert scheduled["count"] == 1


# ---------------------------------------------------------------------------
# cutscene.py
# ---------------------------------------------------------------------------


def test_cutscene_resolve_game_sink_input_ids_invalid_id_and_pid():
    stdout = (
        "Sink Input #abc\n"
        "    application.name = \"BadId\"\n"
        "Sink Input #0\n"
        "    application.name = \"ZeroId\"\n"
        "Sink Input #42\n"
        "    application.process.id = \"notanint\"\n"
        "    application.name = \"MyGame\"\n"
    )
    ids = cutscene_mod.resolve_game_sink_input_ids(stdout, exclude_pids={999})
    assert ids == [42]


def test_cutscene_detector_terminate_proc_errors():
    det = CutsceneDetector(SimpleNamespace(_settings={}))
    # ProcessLookupError on terminate
    p1 = MagicMock()
    p1.poll.return_value = None
    p1.terminate.side_effect = ProcessLookupError("gone")
    det._terminate_proc(p1)

    # Generic Exception on terminate
    p2 = MagicMock()
    p2.poll.return_value = None
    p2.terminate.side_effect = RuntimeError("oops")
    det._terminate_proc(p2)

    # Timeout on terminate, then kill raises
    p3 = MagicMock()
    p3.returncode = None
    p3.pid = -1
    p3.poll.return_value = None
    p3.wait.side_effect = subprocess.TimeoutExpired(cmd="parec", timeout=0.05)
    p3.kill.side_effect = RuntimeError("kill failed")
    det._terminate_proc(p3)
    assert p3.kill.called


def test_cutscene_detector_is_playing_and_query_errors(monkeypatch):
    det = CutsceneDetector(SimpleNamespace(_is_playing=True))
    assert det._is_playing() is True

    monkeypatch.setattr(
        cutscene_mod, "_build_deck_command", lambda _args: (_ for _ in ()).throw(RuntimeError("no drop"))
    )
    assert asyncio.run(det._query_game_sink_input_ids()) == []

    monkeypatch.setattr(cutscene_mod, "_build_deck_command", lambda args: (args, {}))
    monkeypatch.setattr(subprocess, "run", lambda *_a, **_k: (_ for _ in ()).throw(OSError("boom")))
    assert asyncio.run(det._query_game_sink_input_ids()) == []

    monkeypatch.setattr(
        subprocess,
        "run",
        lambda *_a, **_k: subprocess.CompletedProcess([], 1, stdout="", stderr="err"),
    )
    assert asyncio.run(det._query_game_sink_input_ids()) == []


def test_cutscene_detector_monitor_loop_disabled_and_errors(monkeypatch):
    plugin = SimpleNamespace(
        _settings={"cutscene_auto_pause_enabled": False, "cutscene_action": "duck"},
        _volume_fader=SimpleNamespace(set_ducking=AsyncMock()),
    )
    det = CutsceneDetector(plugin)
    det._running = True

    # First call returns [7], Popen returns stdout yielding one chunk, then settings disabled stops loop
    async def fake_query():
        return [7]

    class _FakeStdout:
        def __init__(self):
            self._buf = b"\x00\x40" * 64

        async def read(self, _n):
            data, self._buf = self._buf, b""
            return data

    class _FakeProc:
        def __init__(self):
            self.stdout = _FakeStdout()
            self.pid = 555
            self.returncode = 0

        def poll(self):
            return 0

        def terminate(self):
            return None

        async def wait(self):
            return 0

    async def _fake_exec(*_a, **_k):
        return _FakeProc()

    monkeypatch.setattr(det, "_query_game_sink_input_ids", fake_query)
    monkeypatch.setattr(cutscene_mod, "_build_deck_command", lambda args: (args, {}))
    monkeypatch.setattr(cutscene_mod.asyncio, "create_subprocess_exec", _fake_exec)
    det._ducked_by_cutscene = True

    asyncio.run(det._monitor_loop())
    assert det._running is False
    plugin._volume_fader.set_ducking.assert_awaited_with(False, reason="cutscene")


def test_cutscene_detector_stop_handles_duck_and_pause_resume():
    fader = SimpleNamespace(set_duck_reason=AsyncMock())
    paused = {"n": 0}
    resumed = {"n": 0}

    async def control_playback(action):
        if action == "pause":
            paused["n"] += 1
        elif action == "play":
            resumed["n"] += 1

    plugin = SimpleNamespace(
        _settings={"cutscene_action": "pause"},
        _poll_play_state="playing",
        _volume_fader=fader,
        control_playback=control_playback,
    )
    det = CutsceneDetector(plugin)

    async def run():
        await det._on_trigger()
        await det._on_release()
        det._ducked_by_cutscene = True
        await det.stop()

    asyncio.run(run())
    assert paused["n"] == 1
    assert resumed["n"] == 1
    fader.set_duck_reason.assert_awaited_with("cutscene", False)


# ---------------------------------------------------------------------------
# romanize.py
# ---------------------------------------------------------------------------


def test_romanize_peek_kana_and_japanese_edge_cases():
    assert rom_mod._peek_kana_romaji("", 0) == ""
    assert rom_mod._peek_kana_romaji("ab", 5) == ""
    assert rom_mod._peek_kana_romaji("きゃ", 0) == "kya"
    assert rom_mod._peek_kana_romaji("あ", 0) == "a"
    assert rom_mod._peek_kana_romaji("!", 0) == ""

    assert rom_mod.romanize_japanese("") == ""
    # Prolonged sound mark (ー)
    assert rom_mod.romanize_japanese("ラー") == "raa"
    # Sokuon before digraph (っちゃ -> tcha)
    assert rom_mod.romanize_japanese("っちゃ") == "tcha"
    # Syllabic ん before vowel -> n'
    assert rom_mod.romanize_japanese("れんあい") == "ren'ai"
    # Single kana with sokuon
    assert rom_mod.romanize_japanese("って") == "tte"


def test_romanize_japanese_kanji_and_passthrough():
    # Pick real entries from KANJI_READINGS dynamically to exercise compound & single branches
    two_char = next((k for k in rom_mod.KANJI_READINGS if len(k) == 2), None)
    one_char = next((k for k in rom_mod.KANJI_READINGS if len(k) == 1), None)
    if two_char:
        res2 = rom_mod.romanize_japanese(f"あ{two_char}x")
        assert rom_mod.KANJI_READINGS[two_char] in res2
        res_sokuon = rom_mod.romanize_japanese(f"っ{two_char}")
        assert res_sokuon
    if one_char:
        res1 = rom_mod.romanize_japanese(f"っ{one_char}!")
        assert res1


def test_romanize_chinese_and_line_and_romalrc():
    assert rom_mod.romanize_chinese("") == ""
    one_hanzi = next(iter(rom_mod.HANZI_PINYIN))
    res_zh = rom_mod.romanize_chinese(f"{one_hanzi}x")
    assert rom_mod.HANZI_PINYIN[one_hanzi] in res_zh

    assert rom_mod.romanize_line("hello world") is None
    assert rom_mod.romanize_line("こんにちは") == "konnichiha"
    assert rom_mod.romanize_line("안녕") is not None

    # parse_romalrc with 1-digit and 3-digit fractional seconds
    entries = rom_mod.parse_romalrc("[00:01.5]one\n[00:02.125]two\nnot a tag\n")
    assert entries == [(1500, "one"), (2125, "two")]
    assert rom_mod.parse_romalrc("") == []

    # align_romalrc_to_lines with empty input and CJK matching
    assert rom_mod.align_romalrc_to_lines([]) == []
    aligned = rom_mod.align_romalrc_to_lines(
        [{"time_ms": 1500, "text": "こんにちは"}, {"time_ms": 5000, "text": "plain"}],
        romalrc_text="[00:01.55]konnichiwa\n",
    )
    assert aligned[0]["romanized"] == "konnichiwa"
    assert aligned[1]["romanized"] is None
