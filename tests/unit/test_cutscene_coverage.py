"""Unit tests for py_modules.features.cutscene."""

from __future__ import annotations

import os
import struct
import subprocess
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.features import cutscene


def test_resolve_game_sink_input_ids_filters_excluded_and_pids() -> None:
    sample = """
Sink Input #10
\tProperties:
\t\tapplication.name = "MyGame"
\t\tapplication.process.id = "999"

Sink Input #11
\tProperties:
\t\tapplication.name = "librespot"
\t\tapplication.process.id = "888"

Sink Input #12
\tProperties:
\t\tapplication.name = "OtherGame"
\t\tapplication.process.id = "777"

Sink Input #0
\tProperties:
\t\tapplication.name = "InvalidZero"
"""
    assert cutscene.resolve_game_sink_input_ids("") == []
    assert cutscene.resolve_game_sink_input_ids("no headers here") == []
    assert cutscene.resolve_game_sink_input_ids(sample, exclude_pids={777}) == [10]


def test_compute_pcm_dbfs_and_hysteresis() -> None:
    assert cutscene.compute_pcm_dbfs(b"") == -120.0
    assert cutscene.compute_pcm_dbfs(b"\x00") == -120.0
    loud = struct.pack("<4h", 16000, -16000, 16000, -16000)
    assert cutscene.compute_pcm_dbfs(loud) > -10.0

    h = cutscene.CutsceneHysteresis()
    assert h.update(-10.0, 0.0, -26.0, 1000, 2000) is None
    assert h.update(-10.0, 500.0, -26.0, 1000, 2000) is None
    assert h.update(-10.0, 1000.0, -26.0, 1000, 2000) == "trigger"
    assert h.active is True
    # Bounce back above threshold resets below timer
    assert h.update(-40.0, 1500.0, -26.0, 1000, 2000) is None
    assert h.update(-10.0, 2000.0, -26.0, 1000, 2000) is None
    assert h.update(-40.0, 2500.0, -26.0, 1000, 2000) is None
    assert h.update(-40.0, 4500.0, -26.0, 1000, 2000) == "release"
    assert h.active is False
    h.reset()
    assert h.active is False


def test_cutscene_helpers_and_terminate_proc() -> None:
    env = cutscene._build_sanitized_env({"LD_LIBRARY_PATH": "/bad", "FOO": "bar"})  # noqa: SLF001
    assert "LD_LIBRARY_PATH" not in env
    assert env["FOO"] == "bar"
    assert env["PATH"] == "/usr/bin:/bin:/usr/local/bin"

    plugin = SimpleNamespace(
        _settings={"cutscene_auto_pause_enabled": True},
        _poll_play_state="playing",
        _process=SimpleNamespace(pid=123),
    )
    det = cutscene.CutsceneDetector(plugin)
    assert det._build_parec_cmd(5)[0] == cutscene.PAREC_BIN  # noqa: SLF001
    with pytest.raises(ValueError):
        det._build_parec_cmd(0)  # noqa: SLF001
    with pytest.raises(ValueError):
        det._build_parec_cmd(True)  # noqa: SLF001
    assert os.getpid() in det._collect_excluded_pids()  # noqa: SLF001
    assert 123 in det._collect_excluded_pids()  # noqa: SLF001
    assert det._is_playing() is True  # noqa: SLF001

    # Terminate handles None, already exited, timeout -> kill, ProcessLookupError
    det._terminate_proc(None)  # noqa: SLF001
    done_proc = MagicMock()
    done_proc.poll.return_value = 0
    det._terminate_proc(done_proc)  # noqa: SLF001
    done_proc.terminate.assert_not_called()

    slow_proc = MagicMock()
    slow_proc.returncode = None
    slow_proc.poll.return_value = None
    slow_proc.wait.side_effect = [subprocess.TimeoutExpired("parec", 0.05), 0]
    with patch.object(cutscene, "_send_group_signal", return_value=False):  # -- mock internal seam
        det._terminate_proc(slow_proc)  # noqa: SLF001
    slow_proc.kill.assert_called_once()

    gone_proc = MagicMock()
    gone_proc.returncode = None
    gone_proc.poll.return_value = None
    gone_proc.terminate.side_effect = ProcessLookupError()
    with patch.object(cutscene, "_send_group_signal", return_value=False):  # -- mock internal seam
        det._terminate_proc(gone_proc)  # noqa: SLF001


@pytest.mark.asyncio
async def test_cutscene_detector_start_trigger_release_duck_and_stop() -> None:
    fader = SimpleNamespace(set_ducking=AsyncMock())
    plugin = SimpleNamespace(
        _settings={"cutscene_auto_pause_enabled": False, "cutscene_action": "pause"},
        _poll_play_state="playing",
        _volume_fader=fader,
        control_playback=AsyncMock(),
    )
    det = cutscene.CutsceneDetector(plugin)

    # Disabled / no game
    assert await det.start(game_running=False) is False
    assert await det.start(game_running=True) is False

    # Enabled but parec missing
    plugin._settings["cutscene_auto_pause_enabled"] = True
    with patch.object(cutscene.os.path, "isfile", return_value=False):
        assert await det.start(game_running=True) is False

    # Trigger / release pause mode
    await det._on_trigger()  # noqa: SLF001
    plugin.control_playback.assert_awaited_once_with("pause")
    await det._on_release()  # noqa: SLF001
    plugin.control_playback.assert_awaited_with("play")

    # Manual playback change clears auto-resume ownership
    det._paused_by_cutscene = True
    det.notify_manual_playback_change(False)
    assert det._paused_by_cutscene is False

    # Trigger / release duck mode
    plugin._settings["cutscene_action"] = "duck"
    await det._on_trigger()  # noqa: SLF001
    fader.set_ducking.assert_awaited_with(True, reason="cutscene")
    await det.stop()
    fader.set_ducking.assert_awaited_with(False, reason="cutscene")

    # Alternate fader methods
    fader2 = SimpleNamespace(trigger_ducking=AsyncMock())
    plugin._volume_fader = fader2
    await det._set_duck(True)  # noqa: SLF001
    fader2.trigger_ducking.assert_awaited_once_with("cutscene", active=True)

    fader3 = SimpleNamespace(set_duck_reason=AsyncMock())
    plugin._volume_fader = fader3
    await det._set_duck(False)  # noqa: SLF001
    fader3.set_duck_reason.assert_awaited_once_with("cutscene", False)

    plugin._volume_fader = None
    await det._set_duck(True)  # noqa: SLF001


@pytest.mark.asyncio
async def test_cutscene_query_sink_input_ids_paths() -> None:
    plugin = SimpleNamespace(_settings={"cutscene_auto_pause_enabled": True})
    det = cutscene.CutsceneDetector(plugin)

    with patch.object(
        cutscene, "_build_deck_command", side_effect=RuntimeError("no drop")
    ):  # -- simulate missing privilege drop
        assert await det._query_game_sink_input_ids() == []  # noqa: SLF001

    ok_res = SimpleNamespace(returncode=0, stdout='Sink Input #42\n\tapplication.name = "HollowKnight"\n')
    with (
        patch.object(
            cutscene, "_build_deck_command", return_value=([cutscene.PACTL_BIN], {})
        ),  # -- stub host pactl command wrapper
        patch.object(cutscene.subprocess, "run", return_value=ok_res),
    ):
        assert await det._query_game_sink_input_ids() == [42]  # noqa: SLF001

    bad_res = SimpleNamespace(returncode=1, stdout="")
    with (
        patch.object(
            cutscene, "_build_deck_command", return_value=([cutscene.PACTL_BIN], {})
        ),  # -- stub host pactl command wrapper
        patch.object(cutscene.subprocess, "run", return_value=bad_res),
    ):
        assert await det._query_game_sink_input_ids() == []  # noqa: SLF001

    with (
        patch.object(
            cutscene, "_build_deck_command", return_value=([cutscene.PACTL_BIN], {})
        ),  # -- stub host pactl command wrapper
        patch.object(cutscene.subprocess, "run", side_effect=OSError("fail")),
    ):
        assert await det._query_game_sink_input_ids() == []  # noqa: SLF001
