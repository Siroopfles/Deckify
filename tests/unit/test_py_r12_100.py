"""Round 12 surgical tests closing the final 7 missed lines & 9 partial branches across Python."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.core import privacy, supervisor
from py_modules.domains.library import discovery_mixes
from py_modules.domains.playback import local_player, polling, radio
from py_modules.features import pocket_mode, sleep_timer, spectrum
from py_modules.integrations.mpris import worker_manager


def test_discovery_mixes_returns_live_without_cdp_or_cache():
    plugin = SimpleNamespace(
        _settings={},
        _is_spotify_client_running=MagicMock(return_value=False),
        get_active_profile_id=MagicMock(return_value="default"),
    )
    core = [{"name": "Discover Weekly", "uri": "spotify:playlist:dw1", "tracks": []}]
    with (
        patch.object(discovery_mixes, "is_spotify_client_running", return_value=False),
        patch.object(discovery_mixes, "_load_profile_discovery_mixes_cache", AsyncMock(return_value={})),  # -- seam
        patch.object(discovery_mixes, "_search_missing_core_mixes", AsyncMock(return_value=[])),  # -- seam
        patch.object(discovery_mixes, "_partition_discovery_mixes", return_value=(core, [], None)),  # -- seam
        patch.object(discovery_mixes, "_exec", AsyncMock(return_value={"ok": True, "items": []})),  # -- seam
    ):
        res = asyncio.run(discovery_mixes._fetch_made_for_you_section("tok", plugin))  # -- seam
    assert res == {"made_for_you": core, "blends": [], "dj": None, "fallback": False}


def test_polling_apply_playback_state_fsm_non_play_pause_state():
    fake_fsm = MagicMock()
    fake_fsm.apply_event.return_value = SimpleNamespace(state="idle")
    plugin = SimpleNamespace(
        _settings={"audio_backend": "librespot"},
        _playback_fsm=fake_fsm,
        _track_meta={"id": "t1"},
        _poll_play_state="paused",
        _last_event=None,
        _storage=None,
    )
    with (
        patch.object(polling, "get_playback_fsm", return_value=fake_fsm),
        patch.object(polling.resilience, "is_local_device_active", return_value=False),
        patch.object(polling.decky, "emit", AsyncMock()) as mock_emit,
    ):
        asyncio.run(
            polling._apply_playback_state(  # -- seam
                plugin,
                {"device": {"name": "Speaker"}},
                "t1",
                1000,
                180000,
                False,
                None,
            )
        )
    assert plugin._poll_play_state == "paused"
    mock_emit.assert_not_awaited()


def test_privacy_collect_pactl_info_sync_nonzero_returns_empty():
    fake_proc = SimpleNamespace(returncode=1, stdout="err")
    with (
        patch.object(privacy, "_build_deck_command", return_value=(["pactl", "info"], {})),  # -- seam
        patch.object(privacy.subprocess, "run", return_value=fake_proc),
    ):
        assert privacy._collect_pactl_info_sync() == ""  # -- seam


def test_supervisor_shutdown_skips_done_task():
    sup = supervisor.TaskSupervisor()
    done_task = MagicMock()
    done_task.done.return_value = True
    sup._tasks["finished"] = done_task
    asyncio.run(sup.shutdown(timeout=0.5))
    done_task.cancel.assert_not_called()


def test_local_player_make_ipc_dir_chowns_when_root(tmp_path):
    plugin = SimpleNamespace(_settings={}, _is_spotify_client_running=MagicMock(return_value=False))
    lp = local_player.LocalPlayerManager(plugin)
    lp._runtime_dir = str(tmp_path)
    with (
        patch.object(local_player.os, "geteuid", return_value=0),
        patch.object(local_player.os, "chown") as mock_chown,
    ):
        ipc_dir = lp._make_ipc_dir()  # -- seam
    assert ipc_dir.startswith(str(tmp_path))
    mock_chown.assert_called_once()


def test_radio_tier3_top_tracks_artist_lookup_non_dict():
    st = radio._RadioState(  # -- seam
        norm_type="artist",
        clean_id="art1",
        safe_id="art1",
        norm_uri="spotify:artist:art1",
        token="tok",
        resolved_artist_id="art1",
        resolved_artist_name="",
        resolved_seed_name="",
    )
    with patch.object(
        radio,
        "_api_get",  # -- seam
        AsyncMock(side_effect=[RuntimeError("top-tracks fail"), ["not-a-dict"]]),
    ):
        asyncio.run(radio._tier3_top_tracks(st))  # -- seam
    assert st.cached_art_info is None
    assert st.resolved_artist_name == ""


def test_pocket_mode_read_sysfs_error_and_detect_skips_invalid(tmp_path):
    root = tmp_path / "backlight"
    dev = root / "amdgpu_bl0"
    dev.mkdir(parents=True)
    (dev / "brightness").write_text("not-an-int\n", encoding="utf-8")
    (dev / "max_brightness").write_text("0\n", encoding="utf-8")
    pm = pocket_mode.PocketModeService(
        snapshot_path=str(tmp_path / "snap.json"),
        backlight_root=str(root),
    )
    assert pm._read_sysfs_int(str(dev / "brightness")) is None  # -- seam
    assert pm.detect_backlight_dir() is None


def test_sleep_timer_cancel_with_unlocked_fader():
    fader = SimpleNamespace(_sleep_locked=False, release_sleep_lock=AsyncMock())
    plugin = SimpleNamespace(_volume_fader=fader)
    ctx = SimpleNamespace(plugin=plugin, feature_registry=None, settings={}, logger=MagicMock())
    st = sleep_timer.SleepTimerManager(ctx, plugin=plugin)
    res = asyncio.run(st.set_timer(0))
    assert res["ok"] is True
    fader.release_sleep_lock.assert_not_awaited()


def test_spectrum_capture_loop_exception_emits_remote_device():
    plugin = SimpleNamespace(_settings={}, _poll_play_state="playing")
    an = spectrum.SpectrumAnalyzer(plugin)
    an._active = True
    with (
        patch.object(spectrum.shutil, "which", return_value="/usr/bin/parec"),
        patch.object(spectrum, "_get_pactl_sink_inputs_stdout", AsyncMock(side_effect=RuntimeError("boom"))),  # -- seam
        patch.object(an, "_emit") as mock_emit,  # -- seam
    ):
        asyncio.run(an._capture_loop())  # -- seam
    assert an._active is False
    mock_emit.assert_called_once_with([0.0] * spectrum.NUM_BANDS, False, "remote_device")


def test_mpris_worker_empty_handshake_line_cleans_up():
    plugin = SimpleNamespace(_settings={})
    mgr = worker_manager.MprisBridge(plugin)
    fake_stdout = SimpleNamespace(readline=AsyncMock(return_value=b""))
    fake_proc = SimpleNamespace(stdout=fake_stdout, returncode=None)
    with (
        patch.object(worker_manager, "_build_deck_command", return_value=(["python3", "worker.py"], {})),  # -- seam
        patch.object(worker_manager.asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc)),
        patch.object(mgr, "_terminate_async_proc", AsyncMock()) as mock_term,  # -- seam
    ):
        asyncio.run(mgr._start_worker())  # -- seam
    assert mgr._bus_registered is False
    assert mgr._running is False
    mock_term.assert_awaited_once_with(fake_proc)
