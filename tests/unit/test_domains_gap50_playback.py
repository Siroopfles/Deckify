"""Targeted coverage-gap tests for py_modules/domains/playback/* (Phase 50)."""

import asyncio
import email.message
import io
import json
import urllib.error
from collections import OrderedDict
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.domains.playback import (
    controls,
    fsm,
    local_player,
    lyrics_offsets,
    polling,
    prefetch,
    queue,
    volume,
)
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_err(code: int, body: str = '{"error":{"message":"err"}}') -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        url="https://api.spotify.com/v1/test",
        code=code,
        msg=f"HTTP {code}",
        hdrs=email.message.Message(),
        fp=io.BytesIO(body.encode("utf-8")),
    )


async def _inline_exec(fn, *args, **kwargs):
    return fn(*args, **kwargs)


def _plugin(**overrides) -> SimpleNamespace:
    base = {
        "_settings": {"audio_backend": "librespot", "device_name": "Deckify"},
        "_poll_play_state": "paused",
        "_poll_track_id": "t1",
        "_poll_volume": 80,
        "_is_liked": False,
        "_liked_cache": OrderedDict(),
        "_track_meta": {"id": "t1", "name": "Track 1", "is_liked": False},
        "_last_event": {"position_ms": 0},
        "_shuffle_state": False,
        "_repeat_state": "off",
        "_context_uri": None,
        "_process": None,
        "_spotify_client_process": None,
        "_pa_volume_boosted": False,
        "_power_governor": None,
        "_mpris_bridge": None,
        "_storage": None,
        "_stats_tracker": None,
        "_equalizer_manager": None,
        "_dock_switcher": None,
        "_soundtrack_manager": None,
        "_paused_by_overlay": False,
        "_ensure_token": AsyncMock(return_value="tok"),
        "_auto_transfer_and_play": AsyncMock(return_value={"ok": False, "error": "no dev"}),
        "_is_engine_running": MagicMock(return_value=True),
        "start_librespot": AsyncMock(return_value={"ok": True}),
    }
    base.update(overrides)
    return SimpleNamespace(**base)


# ---------------------------------------------------------------------------
# controls.py
# ---------------------------------------------------------------------------


def test_controls_play_tracks_rate_limited(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(controls, "_exec", _inline_exec)
    monkeypatch.setattr(
        controls,
        "_spotify_api_request",
        MagicMock(side_effect=SpotifyRateLimitError("429")),
    )
    res = asyncio.run(controls.play_tracks(plugin, uris=["spotify:track:1"]))
    assert res["ok"] is False
    assert res["rate_limited"] is True


def test_controls_play_tracks_403_no_cdp(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(controls, "_exec", _inline_exec)
    monkeypatch.setattr(controls, "_spotify_api_request", MagicMock(side_effect=_http_err(403)))
    monkeypatch.setattr(controls, "_try_cdp_play_fallback", AsyncMock(return_value=None))
    res = asyncio.run(controls.play_tracks(plugin, uris=["spotify:track:1"]))
    assert res["ok"] is False


def test_controls_play_tracks_404_transfer_fails_no_cdp(monkeypatch):
    plugin = _plugin()
    monkeypatch.setattr(controls, "_exec", _inline_exec)
    monkeypatch.setattr(controls, "_spotify_api_request", MagicMock(side_effect=_http_err(404)))
    monkeypatch.setattr(controls, "get_devices", AsyncMock(return_value={"ok": True, "devices": []}))
    monkeypatch.setattr(controls, "_try_cdp_play_fallback", AsyncMock(return_value=None))
    plugin.start_librespot = AsyncMock(return_value={"ok": False})
    res = asyncio.run(controls.play_tracks(plugin, uris=["spotify:track:1"]))
    assert res["ok"] is False


# ---------------------------------------------------------------------------
# fsm.py
# ---------------------------------------------------------------------------


def test_fsm_contract_and_invalid_intent():
    m = fsm.PlaybackStateMachine()
    c = m.to_contract()
    assert c.state == "idle"
    with pytest.raises(ValueError, match="Invalid FSM state"):
        m.record_user_intent("play", target_state="not_a_real_state")


def test_fsm_get_playback_fsm_none_and_direct():
    assert fsm.get_playback_fsm(None) is None
    m = fsm.PlaybackStateMachine()
    ctx = SimpleNamespace(get_service=lambda name: m if name == "playback_fsm" else None)
    assert fsm.get_playback_fsm(ctx) is m


def test_fsm_seek_intent_masks_non_auth_position():
    m = fsm.PlaybackStateMachine()
    m.record_user_intent("seek", target_position_ms=15000, ttl_s=5.0)
    snap = m.apply_event(source="librespot_event", state=None, position_ms=500)
    assert snap.position_ms == 15000


# ---------------------------------------------------------------------------
# local_player.py
# ---------------------------------------------------------------------------


def test_local_player_rejects_bad_extension(tmp_path):
    bad = tmp_path / "notes.txt"
    bad.write_text("not audio")
    assert local_player.validate_local_audio_path(str(bad), [str(tmp_path)]) is None


def test_local_player_next_shuffle_and_prev_seek(tmp_path, monkeypatch):
    f1 = tmp_path / "a.mp3"
    f2 = tmp_path / "b.mp3"
    f1.write_bytes(b"mp3")
    f2.write_bytes(b"mp3")
    plugin = _plugin(_shuffle_state=True, _repeat_state="off")
    mgr = local_player.LocalPlayerManager(plugin=plugin)
    mgr.queue_paths = [str(f1), str(f2)]
    mgr.queue_index = 0
    mgr.can_seek = True
    mgr.position_ms = 5000
    mgr.play_file = AsyncMock(return_value={"ok": True})
    mgr.seek = AsyncMock(return_value={"ok": True, "position_ms": 0})
    monkeypatch.setattr(mgr, "get_position_ms", lambda: 5000)

    assert asyncio.run(mgr.next_track())["ok"] is True
    assert asyncio.run(mgr.previous_track())["ok"] is True
    mgr.seek.assert_awaited_once_with(0)

    monkeypatch.setattr(mgr, "get_position_ms", lambda: 500)
    mgr.queue_index = 1
    assert asyncio.run(mgr.previous_track())["ok"] is True
    assert mgr.queue_index == 0


def test_local_player_sync_without_plugin():
    mgr = local_player.LocalPlayerManager(plugin=None)
    asyncio.run(mgr._sync_plugin_and_fsm("idle"))
    assert mgr.is_playing is False


def test_local_player_pid_exception():
    mgr = local_player.LocalPlayerManager(plugin=None)
    mgr._proc = SimpleNamespace(pid=123, poll=MagicMock(side_effect=RuntimeError("bad proc")))
    assert mgr.get_active_pid() is None


def test_local_player_send_mpv_ipc_edge_lines(monkeypatch):
    mgr = local_player.LocalPlayerManager(plugin=None)
    mgr._ipc_socket_path = "/tmp/fake.sock"
    chunks = [
        b"\n[1,2,3]\n" + json.dumps({"event": "property-change"}).encode() + b"\n",
        b"",
    ]

    class _FakeUnixSock:
        def __init__(self, *_a, **_kw):
            self._chunks = list(chunks)

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return None

        def settimeout(self, _t):
            pass

        def connect(self, _p):
            pass

        def sendall(self, _d):
            pass

        def recv(self, _n):
            return self._chunks.pop(0) if self._chunks else b""

        def close(self):
            pass

    monkeypatch.setattr(local_player.socket, "socket", _FakeUnixSock)
    monkeypatch.setattr(local_player.os.path, "lexists", lambda _p: True)
    monkeypatch.setattr(local_player.os.path, "exists", lambda _p: True)
    res = mgr._send_mpv_ipc(["get_property", "time-pos"], timeout=0.5)
    assert res is None


# ---------------------------------------------------------------------------
# lyrics_offsets.py
# ---------------------------------------------------------------------------


def test_lyrics_offsets_validation_and_corrupt_file(tmp_path):
    with pytest.raises(ValueError, match="integer"):
        lyrics_offsets._clamp_offset_ms(True)
    with pytest.raises(ValueError, match="integer"):
        lyrics_offsets._clamp_offset_ms("not-a-num")

    assert lyrics_offsets.get_track_offset(None) == 0
    assert lyrics_offsets.get_track_offset("   ") == 0

    bad_json = tmp_path / "offsets.json"
    bad_json.write_text("{not valid json")
    assert lyrics_offsets._load_unlocked(str(bad_json)) == {}

    list_json = tmp_path / "list.json"
    list_json.write_text("[1, 2, 3]")
    assert lyrics_offsets._load_unlocked(str(list_json)) == {}

    mixed_json = tmp_path / "mixed.json"
    mixed_json.write_text(json.dumps({"t1": True, "t2": "abc", "t3": 250, "": 100}))
    assert lyrics_offsets._load_unlocked(str(mixed_json)) == {"t3": 250}


# ---------------------------------------------------------------------------
# polling.py
# ---------------------------------------------------------------------------


def test_polling_preferred_podcast_speed_invalid():
    plugin = _plugin(
        _settings={"audio_backend": "librespot", "preferred_podcast_speed": "invalid"},
        _playback_speed=1.0,
        _last_item_is_spoken=False,
    )
    asyncio.run(polling._sync_playback_speed(plugin, is_spoken=True))
    assert plugin._playback_speed == 1.0


# ---------------------------------------------------------------------------
# prefetch.py
# ---------------------------------------------------------------------------


def test_prefetch_seen_and_breaker_open():
    img_fn = MagicMock()
    coord = prefetch.PrefetchCoordinator(
        is_breaker_open=lambda: True,
        fetch_image=img_fn,
        fetch_lyrics=MagicMock(),
    )
    assert coord._mark_seen("k1") is False
    assert coord._mark_seen("k1") is True
    coord.prefetch_upcoming(
        [{"id": "t1", "name": "Song", "artists": [{"name": "Art"}]}],
        has_battery=False,
        on_battery=False,
    )
    img_fn.assert_not_called()


# ---------------------------------------------------------------------------
# queue.py
# ---------------------------------------------------------------------------


def test_queue_null_plugin_guards():
    assert queue._invalidate_optimistic_queue(None) is None
    assert queue._set_optimistic_queue_snapshot(None, []) is None
    assert queue._schedule_deferred_queue_override(None, []) is None


def test_queue_rate_limited_and_unauthenticated(monkeypatch):
    unauth = _plugin(_ensure_token=AsyncMock(return_value=None))
    assert asyncio.run(queue.reorder_queue_track(unauth, 0, 1))["error"] == "Not authenticated"
    assert asyncio.run(queue.remove_queue_track(unauth, 0))["error"] == "Not authenticated"
    assert asyncio.run(queue.clear_queue(unauth))["error"] == "Not authenticated"

    plugin = _plugin()
    monkeypatch.setattr(queue, "_exec", _inline_exec)
    monkeypatch.setattr(queue, "_spotify_api_request", MagicMock(side_effect=SpotifyRateLimitError("429")))
    assert asyncio.run(queue.get_queue(plugin))["rate_limited"] is True

    plugin._pending_queue_override = {"upcoming_uris": ["spotify:track:1"], "for_track_id": "t0"}
    assert asyncio.run(queue.flush_pending_queue_override(plugin, "t0"))["rate_limited"] is True


def test_queue_cdp_exceptions_fallback(monkeypatch):
    plugin = _plugin(_settings={"audio_backend": "spotify_client"}, _poll_play_state="paused", _poll_track_id=None)
    monkeypatch.setattr(queue, "_exec", _inline_exec)
    monkeypatch.setattr(queue.cdp_player, "cdp_reorder_queue", MagicMock(side_effect=RuntimeError("cdp")))
    monkeypatch.setattr(queue.cdp_player, "cdp_remove_from_queue", MagicMock(side_effect=RuntimeError("cdp")))
    monkeypatch.setattr(queue.cdp_player, "cdp_clear_queue", MagicMock(side_effect=RuntimeError("cdp")))
    monkeypatch.setattr(queue, "_mutate_queue_via_uri_slice", AsyncMock(return_value={"ok": False, "error": "fail"}))
    upcoming = [{"uri": "spotify:track:1", "uid": "u1"}, {"uri": "spotify:track:2", "uid": "u2"}]

    r1 = asyncio.run(queue.reorder_queue_track(plugin, 0, 1, upcoming_tracks=upcoming))
    assert r1["ok"] is False
    r2 = asyncio.run(queue.remove_queue_track(plugin, 0, upcoming_tracks=upcoming))
    assert r2["ok"] is False
    r3 = asyncio.run(queue.clear_queue(plugin))
    assert r3["ok"] is False


# ---------------------------------------------------------------------------
# volume.py
# ---------------------------------------------------------------------------


def test_volume_eq_apply_preset_error_and_preview_error():
    eq_mgr = SimpleNamespace(
        apply_preset=AsyncMock(return_value={"ok": False, "error": "bad preset"}),
        preview_bands=AsyncMock(side_effect=RuntimeError("eq boom")),
    )
    plugin = _plugin(_equalizer_manager=eq_mgr)
    res = asyncio.run(volume.apply_equalizer_preset(plugin, "rock"))
    assert res == {"ok": False, "error": "bad preset"}

    p_res = asyncio.run(volume.preview_eq_bands_rpc(plugin, [0.0] * 10))
    assert p_res["ok"] is False
    assert "eq boom" in p_res["error"]


def test_volume_fader_spotify_pid_and_cutscene_bad_pct():
    proc = SimpleNamespace(pid=4321)
    plugin = _plugin(
        _spotify_client_process=proc,
        _settings={"cutscene_duck_pct": "not_a_number"},
    )
    fader = volume.VolumeFader(plugin)
    fader._active_reasons = {"cutscene"}
    vol = fader._compute_target_sink_volume()
    assert 0.0 < vol <= 100.0
