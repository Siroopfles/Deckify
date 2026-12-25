"""Round 11 surgical tests closing the final 9 missed lines & 15 partial branches across Python."""

from __future__ import annotations

import asyncio
import email.message
import io
import json
import urllib.error
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.domains.library import discovery_mixes
from py_modules.domains.playback import controls, local_player, polling, radio
from py_modules.features import pocket_mode, sleep_timer, spectrum, stats


def _http_err(code: int, body: bytes = b"{}") -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        "https://api.spotify.com/test", code, f"HTTP {code}", email.message.Message(), io.BytesIO(body)
    )


def _plugin(**kw):
    base = {
        "_settings": {"audio_backend": "librespot"},
        "_get_token": AsyncMock(return_value="tok"),
        "_ensure_token": AsyncMock(return_value="tok"),
        "_get_active_token": AsyncMock(return_value="tok"),
        "_auto_transfer_and_play": AsyncMock(return_value={"ok": False, "error": "nope"}),
        "get_active_profile_id": MagicMock(return_value="default"),
        "_exec": AsyncMock(return_value={}),
        "_spotify_client_process": None,
        "_is_spotify_client_running": MagicMock(return_value=True),
        "_ai_dj_active": False,
        "_poll_play_state": "paused",
        "_playback_fsm": None,
    }
    base.update(kw)
    return SimpleNamespace(**base)


def test_stats_skips_non_dict_game_entry(tmp_path):
    st = stats.StatsTracker(stats_file=str(tmp_path / "stats.json"))
    st._data = {"days": {"2026-12-20": {"games": {}}}}

    def _inject_bad(agg, _day):
        agg["games"]["999"] = "not-a-dict"

    with patch.object(stats, "_merge_day_buckets", side_effect=_inject_bad):  # -- seam
        out = st.get_stats(time_range="all_time")
    assert out["game_pairings"] == []


def test_controls_404_and_403_without_body():
    p = _plugin()
    with patch.object(controls, "_exec", AsyncMock(side_effect=_http_err(404))):  # -- seam
        r404 = asyncio.run(controls.play_tracks(p))
    assert r404["ok"] is False

    with patch.object(controls, "_exec", AsyncMock(side_effect=_http_err(403))):  # -- seam
        r403 = asyncio.run(controls.play_tracks(p))
    assert r403["ok"] is False


def test_local_player_ipc_limit_unrelated_reply_and_pause_inactive(tmp_path):
    lp = local_player.LocalPlayerManager(_plugin())
    lp.is_active = False
    lp.is_playing = False
    assert asyncio.run(lp.pause_if_active()) is False

    sock_path = tmp_path / "fake.sock"
    sock_path.write_text("", encoding="utf-8")
    lp._ipc_socket_path = str(sock_path)

    chunks = [
        json.dumps({"request_id": 999999, "ignored": True}).encode() + b"\n",
        b"x" * (local_player._IPC_READ_LIMIT + 16),
    ]
    fake_sock = MagicMock()
    fake_sock.recv.side_effect = chunks
    with (
        patch.object(local_player.socket, "socket", return_value=fake_sock),
        patch.object(local_player.time, "monotonic", side_effect=[0.0, 0.1, 0.2, 0.3]),
    ):
        res = lp._send_mpv_ipc(["get_property", "pause"], timeout=2.0)  # -- seam
    assert res is None


def test_discovery_mixes_skips_mix_without_uri():
    p = _plugin()
    core = [{"name": "MissingUri", "tracks": []}]
    with (
        patch.object(discovery_mixes, "is_spotify_client_running", return_value=True),
        patch.object(discovery_mixes, "_load_profile_discovery_mixes_cache", AsyncMock(return_value={})),  # -- seam
        patch.object(discovery_mixes, "_save_profile_discovery_mixes_cache", AsyncMock()),  # -- seam
        patch.object(discovery_mixes, "_search_missing_core_mixes", AsyncMock(return_value=[])),  # -- seam
        patch.object(discovery_mixes, "_partition_discovery_mixes", return_value=(core, [], None)),  # -- seam
        patch.object(discovery_mixes, "_exec", AsyncMock(return_value={"ok": True, "items": []})),  # -- seam
    ):
        res = asyncio.run(discovery_mixes._fetch_made_for_you_section("tok", p))  # -- seam
    assert res["made_for_you"] == []


def test_polling_dj_interlude_is_playing_none():
    p = _plugin()
    ctx_info = ("", "unknown", None, True, False)
    cdp, playing = asyncio.run(
        polling._read_cdp_interlude(  # -- seam
            p,
            {"ok": True, "title": "DJ X", "is_playing": None},
            True,
            ctx_info,
        )
    )
    assert playing is True and cdp["title"] == "DJ X"


def test_pocket_mode_apply_brightness_none_and_enter_failures(tmp_path):
    pm = pocket_mode.PocketModeService(snapshot_path=str(tmp_path / "snap.json"))
    with patch.object(pm, "_set_brightness_via_brightnessctl", return_value=False) as mock_ctl:  # -- seam
        assert pm._apply_brightness(None, 50) is False  # -- seam
    mock_ctl.assert_called_once_with(50)

    # enter() with previous_brightness=None raising inside _apply_brightness
    with (
        patch.object(pm, "detect_backlight_dir", return_value="/sys/class/backlight/fake"),
        patch.object(pm, "_read_sysfs_int", side_effect=[None, 100]),  # -- seam
        patch.object(pm, "_apply_brightness", side_effect=RuntimeError("boom")),  # -- seam
        pytest.raises(RuntimeError, match="boom"),
    ):
        pm.enter()

    # enter() where _apply_brightness returns False (controlled=False)
    pm2 = pocket_mode.PocketModeService(snapshot_path=str(tmp_path / "snap2.json"))
    with (
        patch.object(pm2, "detect_backlight_dir", return_value="/sys/class/backlight/fake"),
        patch.object(pm2, "_read_sysfs_int", side_effect=[50, 100]),  # -- seam
        patch.object(pm2, "_apply_brightness", return_value=False),  # -- seam
    ):
        res = pm2.enter()
    assert res["ok"] is True and res["backlight_controlled"] is False


def test_sleep_timer_exception_stale_gen_and_unlocked_fader():
    fader = SimpleNamespace(
        _sleep_locked=False,
        start_sleep_fade=AsyncMock(side_effect=RuntimeError("boom")),
        release_sleep_lock=AsyncMock(),
    )
    plugin = SimpleNamespace(_volume_fader=fader)
    ctx = SimpleNamespace(
        plugin=plugin,
        settings={"sleep_timer_fade_enabled": True, "sleep_timer_fade_duration": 5},
        logger=MagicMock(),
    )
    st = sleep_timer.SleepTimerManager(ctx, plugin=plugin)
    st._generation = 2
    st._end = 0.0
    st._fading = True

    with patch.object(st, "_sync_plugin_attrs") as mock_sync:  # -- seam
        asyncio.run(st._worker(generation=1))  # -- seam
    mock_sync.assert_called()
    assert st._fading is True

    st._generation = 2
    st._fading = True
    asyncio.run(st._worker(generation=2))  # -- seam
    assert st._fading is False
    fader.release_sleep_lock.assert_not_awaited()


def test_radio_non_seed_norm_type_returns_empty():
    st = radio._RadioState(  # -- seam
        norm_type="playlist",
        clean_id="pl1",
        safe_id="pl1",
        norm_uri="spotify:playlist:pl1",
        token="tok",
        resolved_artist_id="",
        resolved_artist_name="",
        resolved_seed_name="",
    )
    res = asyncio.run(radio._tier2_recommendations(st))  # -- seam
    assert res == []


def test_spectrum_recheck_continues_on_non_digit_and_exits_inactive():
    an = spectrum.SpectrumAnalyzer(_plugin())
    an._active = True
    an._last_emit_ts = 2.0

    async def _read_once(_n: int) -> bytes:
        an._active = False
        return b"\x00" * (spectrum.FFT_SIZE * 2)

    fake_stdout = SimpleNamespace(readexactly=_read_once)
    fake_proc = SimpleNamespace(
        stdout=fake_stdout,
        returncode=None,
        terminate=MagicMock(),
        kill=MagicMock(),
        wait=AsyncMock(return_value=0),
    )
    ticks = iter([0.0, 2.0, 2.1, 2.2])
    fake_time = SimpleNamespace(monotonic=lambda: next(ticks, 2.1))
    with (
        patch.object(spectrum.shutil, "which", return_value="/usr/bin/parec"),
        patch.object(spectrum, "_get_pactl_sink_inputs_stdout", AsyncMock(return_value="")),  # -- seam
        patch.object(
            spectrum,
            "resolve_spotify_sink_input_ids",
            side_effect=[[], ["42"], ["not-a-digit"]],
        ),
        patch.object(spectrum.asyncio, "create_subprocess_exec", AsyncMock(return_value=fake_proc)),
        patch.object(spectrum, "time", fake_time),
    ):
        asyncio.run(an._capture_loop())  # -- seam
    assert an._active is False
