"""Focused branch & line coverage tests for py_modules.features.equalizer."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.features.equalizer import (
    EQ_SINK_NAME,
    EqualizerManager,
    _is_valid_sink_name,
    compute_preamp_db,
    parse_eq_node_id,
)


def test_equalizer_pure_helpers() -> None:
    assert compute_preamp_db([]) == 0.0
    assert compute_preamp_db([-3.0, 0.0]) == 0.0
    assert compute_preamp_db([1.0, 4.0]) == -4.0
    assert _is_valid_sink_name(None) is False
    assert _is_valid_sink_name("@DEFAULT_SINK@") is True
    assert _is_valid_sink_name('bad";sink') is False

    assert parse_eq_node_id(json.dumps({"not": "a list"})) is None
    payload = [
        "not-a-dict",
        {"type": "Other"},
        {"type": "PipeWire:Interface:Node", "id": True, "info": {"props": {"node.name": EQ_SINK_NAME}}},
        {"type": "PipeWire:Interface:Node", "id": 0, "info": {"props": {"node.name": EQ_SINK_NAME}}},
        {"type": "PipeWire:Interface:Node", "id": 42, "info": {"props": {"node.name": EQ_SINK_NAME}}},
    ]
    assert parse_eq_node_id(json.dumps(payload)) == 42


@pytest.mark.asyncio
async def test_bt_override_and_pid_cleanup(tmp_path: Path) -> None:
    plugin = SimpleNamespace(_settings={"eq_preset": "invalid", "eq_custom_bands": [0.0] * 10})
    conf_path = tmp_path / "eq.conf"
    pid_path = tmp_path / "eq.pid"
    mgr = EqualizerManager(plugin, conf_path=str(conf_path), pid_path=str(pid_path))

    # set_bt_profile_override with bands only (no preset) -> "custom"
    with patch.object(mgr, "apply_preset", AsyncMock(return_value={"ok": True})) as mock_apply:
        assert await mgr.set_bt_profile_override(None, [1.0] * 10) is True
    mock_apply.assert_awaited_with("custom", custom_bands=[1.0] * 10)

    # set_bt_profile_override with preamp_mode only falls back to "flat" for invalid global preset
    with patch.object(mgr, "apply_preset", AsyncMock(return_value={"ok": True})) as mock_apply:
        assert await mgr.set_bt_profile_override(None, None, preamp_mode="manual", preamp_db=-2.0) is True
    mock_apply.assert_awaited_with("flat")

    # clear_bt_profile_override with no ephemeral override
    with patch.object(mgr, "apply_preset", AsyncMock(return_value={"ok": True})) as mock_apply:
        assert await mgr.clear_bt_profile_override() is True
    mock_apply.assert_awaited_with("flat")

    # clear_bt_profile_override with ephemeral override active returns False
    with patch.object(mgr, "apply_preset", AsyncMock(return_value={"ok": True})):
        await mgr.apply_ephemeral_preset("bass", app_id=440, app_name="TF2")
    assert await mgr.clear_bt_profile_override() is False

    # _write_pid ignores invalid PIDs and rejects symlink
    mgr._write_pid(0)
    mgr._write_pid(True)
    assert not pid_path.exists()
    with patch("os.path.islink", return_value=True):
        mgr._write_pid(12345)
    assert not pid_path.exists()

    # _clear_pid handles FileNotFoundError and symlink branch
    mgr._clear_pid()
    pid_path.write_text("12345", encoding="utf-8")
    with patch("os.path.islink", return_value=True), patch("os.unlink") as mock_unlink:
        mgr._clear_pid()
    mock_unlink.assert_called_once()

    # cleanup_stale_process: symlink, missing, pid<=1, unreadable cmdline, non-eq cmdline
    with patch("os.path.islink", return_value=True):
        await mgr.cleanup_stale_process()

    pid_path.write_text("1", encoding="utf-8")
    await mgr.cleanup_stale_process()
    assert not pid_path.exists()

    pid_path.write_text("999999", encoding="utf-8")
    await mgr.cleanup_stale_process()
    assert not pid_path.exists()


@pytest.mark.asyncio
async def test_equalizer_routing_start_stop_and_unload(tmp_path: Path) -> None:
    plugin = SimpleNamespace(
        _settings={"eq_preset": "bass", "eq_custom_bands": [0.0] * 10},
        _process=SimpleNamespace(pid=1111),
        _spotify_client_process=SimpleNamespace(pid=2222),
    )
    conf_path = tmp_path / "eq.conf"
    pid_path = tmp_path / "eq.pid"
    mgr = EqualizerManager(plugin, conf_path=str(conf_path), pid_path=str(pid_path))

    assert mgr._get_player_pids() == {"1111", "2222"}

    # _route_librespot_to_sink TypeError fallback
    with patch(
        "py_modules.features.equalizer._exec",
        AsyncMock(side_effect=[TypeError("old sig"), True]),
    ):
        assert await mgr._route_librespot_to_sink(EQ_SINK_NAME) is True

    # _route_eq_output_to_sink TypeError returns False
    with patch(
        "py_modules.features.equalizer._exec", AsyncMock(side_effect=TypeError("old sig"))
    ):  # -- trigger legacy signature fallback
        assert await mgr._route_eq_output_to_sink("alsa_output.pci") is False

    # _discover_node_id error returns None
    with patch(
        "py_modules.features.equalizer._exec", AsyncMock(side_effect=RuntimeError("boom"))
    ):  # -- simulate pw-dump failure
        assert await mgr._discover_node_id() is None

    # _apply_pw_cli_params when inactive
    assert await mgr._apply_pw_cli_params([0.0] * 10) is False

    # _start_process refuses symlink conf_path
    with patch("os.path.islink", return_value=True):
        res = await mgr._start_process([1.0] * 10)
    assert res["ok"] is False
    assert "symlink" in res["error"]

    # _start_process spawn error falls back cleanly
    with (
        patch("subprocess.Popen", side_effect=OSError("no pipewire")),
        patch.object(mgr, "_fallback_to_hardware_sink", AsyncMock()),  # -- isolate spawn error from pactl routing
    ):
        res = await mgr._start_process([1.0] * 10)
    assert res["ok"] is False

    # _resolve_hardware_sink returns @DEFAULT_SINK@ on error
    with patch(
        "py_modules.features.equalizer._exec", AsyncMock(side_effect=RuntimeError("boom"))
    ):  # -- simulate pactl failure
        assert await mgr._resolve_hardware_sink() == "@DEFAULT_SINK@"

    # apply_preset invalid & flat when inactive
    assert (await mgr.apply_preset("nonexistent"))["ok"] is False
    with patch.object(mgr, "_fallback_to_hardware_sink", AsyncMock()):  # -- isolate flat bypass from pactl routing
        flat_res = await mgr.apply_preset("flat")
    assert flat_res == {"ok": True, "preset": "flat", "bypassed": True}

    # apply_ephemeral_preset invalid & dedup & clear
    assert (await mgr.apply_ephemeral_preset("bogus"))["ok"] is False
    with patch.object(mgr, "apply_preset", AsyncMock(return_value={"ok": True, "preset": "bass"})):
        assert (await mgr.apply_ephemeral_preset("bass", app_id=10))["ok"] is True
        assert (await mgr.apply_ephemeral_preset("bass", app_id=10))["ok"] is True
    with patch.object(mgr, "apply_preset", AsyncMock(return_value={"ok": True, "preset": "bass"})):
        assert (await mgr.apply_ephemeral_preset("global"))["ok"] is True

    # preview_bands error clears _preview_active; clear_preview when inactive
    with patch.object(
        mgr, "_ensure_started_locked", AsyncMock(return_value={"ok": False, "error": "fail"})
    ):  # -- simulate start failure
        assert (await mgr.preview_bands([2.0] * 10))["ok"] is False
    assert await mgr.clear_preview() == {"ok": True, "restored": False}

    # on_sink_changed invalid & inactive
    assert (await mgr.on_sink_changed('bad"sink'))["ok"] is False
    with patch.object(
        mgr, "_route_librespot_to_sink", AsyncMock(return_value=True)
    ):  # -- isolate sink change from pactl routing
        res = await mgr.on_sink_changed("alsa_output.pci-internal")
    assert res == {"ok": True, "isolated": False}

    # route_librespot_to_eq & on_librespot_started
    plugin._settings["eq_preset"] = "flat"
    assert await mgr.route_librespot_to_eq() is False
    plugin._settings["eq_preset"] = "bass"
    with patch.object(mgr, "apply_preset", AsyncMock(return_value={"ok": True})):
        assert await mgr.on_librespot_started() is True

    # stop falls back to proc.terminate/kill if killpg not used, and unload cancels save task
    fake_proc = MagicMock(pid=1)
    fake_proc.poll.return_value = None
    mgr._process = fake_proc
    with patch("py_modules.features.equalizer._exec", AsyncMock(return_value=0)):  # -- avoid waiting on fake process
        await mgr.stop()
    fake_proc.terminate.assert_called_once()

    pending_task = MagicMock()
    pending_task.done.return_value = False
    mgr._save_task = pending_task
    with patch("py_modules.features.equalizer._save_settings") as mock_save:  # -- assert unload flushes pending save
        await mgr.unload()
    pending_task.cancel.assert_called_once()
    mock_save.assert_called_once()
