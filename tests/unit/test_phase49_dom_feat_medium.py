"""Phase 49 Plan 07 regression tests: P46-FU-01, DOM-21..30, FEAT-20..27."""

from __future__ import annotations

import asyncio
import json
import math
import os
import tempfile
import urllib.error
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core.circuit_breaker import get_breaker, get_lrclib_breaker
from py_modules.core.storage import StorageService
from py_modules.domains.library import catalog, discovery, jam, offline, playlists
from py_modules.domains.playback import controls, local_player, polling, radio, volume
from py_modules.features import cutscene, dock, eco, ha_emitter, romanize, soundtrack


def _run(coro):
    return asyncio.run(coro)


# ---------------------------------------------------------------------------
# P46-FU-01 (D-02): Undo snapshot trimming on mid-batch DELETE failure
# ---------------------------------------------------------------------------


def test_p46_fu_01_update_cleaner_snapshot_items_and_mid_batch_trim(tmp_path):
    db_path = str(tmp_path / "test_p46.db")
    with StorageService(db_path) as store:
        removed_items = [
            {"uri": f"spotify:track:t{i}", "position": i}
            for i in range(150)
        ]
        undo_id = store.save_cleaner_snapshot("pl123", removed_items, snapshot_id="snap0")
        assert store.get_cleaner_snapshot(undo_id)["removed_items"] == removed_items

        trimmed = removed_items[:100]
        assert store.update_cleaner_snapshot_items(undo_id, trimmed, snapshot_id="snap1") is True
        snap = store.get_cleaner_snapshot(undo_id)
        assert len(snap["removed_items"]) == 100
        assert snap["snapshot_id"] == "snap1"

        # Already-restored snapshots cannot be overwritten
        assert store.mark_cleaner_snapshot_restored(undo_id) is True
        assert store.update_cleaner_snapshot_items(undo_id, []) is False


def test_p46_fu_01_clean_playlist_tracks_trims_on_batch2_failure(tmp_path):
    db_path = str(tmp_path / "test_clean.db")
    with StorageService(db_path) as store:
        plugin = SimpleNamespace(
            _ensure_token=AsyncMock(return_value="tok"),
            _storage=store,
        )
        items = [{"uri": f"spotify:track:t{i}", "position": i} for i in range(120)]
        calls = {"n": 0}

        def fake_api(path, token, method, params=None, body=None):
            calls["n"] += 1
            if calls["n"] == 1:
                return {"snapshot_id": "snap_after_b1"}
            raise RuntimeError("boom on batch 2")

        async def fake_exec(fn, *a, **kw):
            return fn(*a, **kw)

        with patch.object(playlists, "_spotify_api_request", side_effect=fake_api):
            with patch.object(playlists, "_exec", side_effect=fake_exec):
                res = _run(playlists.clean_playlist_tracks(plugin, "plABC", items, snapshot_id="snap0"))

        assert res["ok"] is False
        assert res["partial"] is True
        assert res["removed_count"] == 100
        snap = store.get_cleaner_snapshot(res["undo_id"])
        assert snap is not None
        assert len(snap["removed_items"]) == 100
        assert snap["snapshot_id"] == "snap_after_b1"


# ---------------------------------------------------------------------------
# DOM-22, DOM-24, DOM-25, DOM-26
# ---------------------------------------------------------------------------


def test_dom_22_offline_status_low_space_continues_on_pause_error():
    plugin = SimpleNamespace(_settings={})
    items = {
        "k1": {"uri": "spotify:track:a", "offline_state": "downloading"},
        "k2": {"uri": "spotify:track:b", "offline_state": "downloading"},
    }
    emitted = []

    async def fake_emit(name, payload):
        emitted.append((name, payload))

    async def fake_exec(fn, *args, **kwargs):
        if fn is offline.cdp_offline.cdp_get_offline_status:
            return {"ok": True, "items": items}
        if fn is offline.common.check_disk_guardrail:
            return {"allowed": False, "free_gb": 0.1}
        if fn is offline.cdp_offline.cdp_set_offline_download:
            if args[0] == "spotify:track:a":
                raise RuntimeError("transient error")
            return {"ok": True}
        return fn(*args, **kwargs)

    with patch.object(offline, "is_feature_enabled", return_value=True), \
         patch.object(offline, "_exec", side_effect=fake_exec), \
         patch.object(offline.decky, "emit", side_effect=fake_emit):
        res = _run(offline.get_offline_status(plugin))

    assert res["low_disk_space"] is True
    assert items["k2"]["offline_state"] == "paused_low_space"
    assert any(name == "low_disk_space" for name, _ in emitted)


def test_dom_24_get_followed_artists_paginates():
    plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
    page1 = {
        "artists": {
            "items": [{"id": f"a{i}", "name": f"A{i}", "images": []} for i in range(50)],
            "cursors": {"after": "cursor_1"},
        }
    }
    page2 = {
        "artists": {
            "items": [{"id": f"a{i}", "name": f"A{i}", "images": []} for i in range(50, 65)],
            "cursors": {"after": None},
        }
    }
    pages = [page1, page2]

    async def fake_exec(fn, *args, **kwargs):
        return pages.pop(0)

    with patch.object(catalog, "_exec", side_effect=fake_exec):
        res = _run(catalog.get_followed_artists(plugin))

    assert res["ok"] is True
    assert len(res["artists"]) == 65


def test_dom_24_jam_consistent_ok_and_retry():
    plugin = SimpleNamespace(_settings={"audio_backend": "spotify_client"})
    calls = {"n": 0}

    async def fake_exec(fn, *args, **kwargs):
        if fn is jam.cdp_client.wait_for_cdp_ready:
            return True
        calls["n"] += 1
        if calls["n"] == 1:
            return {"ok": False, "error": "CDP not ready"}
        return {"ok": True, "active": True}

    with patch.object(jam, "is_feature_enabled", return_value=True), \
         patch.object(jam, "_exec", side_effect=fake_exec):
        res = _run(jam.get_jam_status(plugin))

    assert res["ok"] is True
    assert res["success"] is True
    assert calls["n"] == 2


def test_dom_25_cleanup_deleted_playlist_refs_subfolders():
    plugin = SimpleNamespace(
        _settings={
            "pinned_playlists": ["pid1", "keep"],
            "playlist_folders": [
                {
                    "id": "f1",
                    "playlist_ids": ["keep"],
                    "subfolders": [{"id": "f2", "playlist_ids": ["pid1", "keep2"]}],
                }
            ],
        }
    )
    with patch.object(playlists, "_save_settings"):
        pinned, folders = playlists._cleanup_deleted_playlist_refs(plugin, "pid1")

    assert pinned == ["keep"]
    assert folders[0]["subfolders"][0]["playlist_ids"] == ["keep2"]


def test_dom_25_remove_track_from_playlist_guards_position_and_cdp_dict():
    plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
    res_bad_pos = _run(playlists.remove_track_from_playlist(plugin, "pl1", "spotify:track:t1", position="abc"))
    assert res_bad_pos["ok"] is False

    res_bool_pos = _run(playlists.remove_track_from_playlist(plugin, "pl1", "spotify:track:t1", position=True))
    assert res_bool_pos["ok"] is False


def test_dom_26_is_within_last_n_days_year_precision():
    today = date(2025, 12, 15)
    assert discovery._is_within_last_n_days("2025", precision="year", days=30, today=today) is False
    assert discovery._is_within_last_n_days("2025", precision="year", days=365, today=today) is True
    assert discovery._is_within_last_n_days("2025-12-01", precision="day", days=30, today=today) is True


# ---------------------------------------------------------------------------
# DOM-27..30: Controls, Local Player, LRCLIB Breaker, Radio/Volume
# ---------------------------------------------------------------------------


def test_dom_27_toggle_like_track_skips_api_when_offline_without_storage():
    plugin = SimpleNamespace(
        _poll_track_id="t1",
        _track_meta={},
        _is_liked=False,
        _ensure_token=AsyncMock(return_value="tok"),
    )
    api_mock = MagicMock()
    with patch("py_modules.domains.library.offline.is_offline_or_travel_mode", return_value=True), \
         patch.object(controls, "get_active_storage", return_value=None), \
         patch.object(controls, "_spotify_api_request", api_mock):
        res = _run(controls.toggle_like_track(plugin, track_id="t1", liked=True))

    assert res["ok"] is False
    assert res["offline"] is True
    api_mock.assert_not_called()


def test_dom_27_seek_playback_rejects_bad_position():
    plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
    assert _run(controls.seek_playback(plugin, True))["ok"] is False
    assert _run(controls.seek_playback(plugin, "notanint"))["ok"] is False


def test_dom_28_mpv_ipc_skips_interleaved_async_events():
    mgr = local_player.LocalPlayerManager()
    with tempfile.NamedTemporaryFile(delete=False) as tf:
        mgr._ipc_socket_path = tf.name
    try:
        fake_sock = MagicMock()
        # First line is an async event, second line is our matching request_id=1 response
        reply_bytes = (
            json.dumps({"event": "property-change", "name": "pause"}) + "\n"
            + json.dumps({"request_id": 1, "error": "success", "data": 42.5}) + "\n"
        ).encode("utf-8")
        fake_sock.recv.side_effect = [reply_bytes, b""]

        with patch.object(local_player.socket, "AF_UNIX", 1, create=True), \
             patch.object(local_player.socket, "socket", return_value=fake_sock):
            res = mgr._send_mpv_ipc(["get_property", "time-pos"])

        assert res is not None
        assert res["data"] == 42.5
        assert res["request_id"] == 1
    finally:
        os.unlink(mgr._ipc_socket_path)


def test_dom_29_lrclib_breaker_isolated_from_spotify_api():
    sp = get_breaker("spotify_api")
    lr = get_lrclib_breaker()
    assert sp is not lr
    sp.reset()
    lr.reset()
    # Opening Spotify breaker must not open LRCLIB breaker
    sp.open_for(30.0)
    assert polling.is_lrclib_breaker_open() is False
    sp.reset()


def test_dom_30_get_ducking_state_preserves_zero_volume():
    plugin = SimpleNamespace(
        _poll_volume=0,
        _volume_fader=SimpleNamespace(
            is_ducked=False,
            effective_volume=0,
            _duck_reasons=set(),
            has_game_override=False,
        ),
    )
    res = _run(volume.get_ducking_state_rpc(plugin))
    assert res["base_volume"] == 0


def test_dom_30_start_radio_rejects_invalid_seed_uri():
    plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
    res = _run(radio.start_radio(plugin, "track", "abc123", seed_uri="javascript:alert(1)"))
    assert res["ok"] is False


# ---------------------------------------------------------------------------
# FEAT-21..26: Cutscene, Eco, Soundtrack (D-17), HA/MQTT, Romanize
# ---------------------------------------------------------------------------


def test_feat_21_cutscene_excludes_real_process_pid():
    plugin = SimpleNamespace(_process=SimpleNamespace(pid=4242))
    det = cutscene.CutsceneDetector(plugin)
    assert 4242 in det._collect_excluded_pids()


def test_feat_22_eco_monitor_loop_resets_running_in_finally():
    gov = eco.PowerGovernor(SimpleNamespace(_settings={}), poll_interval=0.01)
    gov._running = True

    async def boom():
        raise asyncio.CancelledError()

    gov.evaluate_now = boom
    with pytest.raises(asyncio.CancelledError):
        _run(gov._monitor_loop())
    assert gov._running is False


def test_feat_23_soundtrack_sanitize_cover_url_and_eq_only_keep_playing():
    mgr = soundtrack.SoundtrackManager(SimpleNamespace(_settings={}))
    sanitized = mgr._sanitize_profile(
        123,
        {
            "playlists": [
                {"uri": "spotify:playlist:ok", "name": "OK", "image": "https://i.scdn.co/image/abc"},
                {"uri": "spotify:playlist:bad", "name": "Bad", "image": "javascript:alert(1)"},
                {"uri": "spotify:playlist:bad2", "name": "Bad2", "image": "data:text/html,<script>"},
            ]
        },
    )
    assert sanitized["playlists"][0]["image"] == "https://i.scdn.co/image/abc"
    assert sanitized["playlists"][1]["image"] == ""
    assert sanitized["playlists"][2]["image"] == ""

    # EQ-only persisted game profile without playlists ignores dead unbound_policy == "pause"
    pause_mock = AsyncMock()
    plugin = SimpleNamespace(
        _settings={
            "soundtrack_unbound_policy": "pause",
            "game_audio_profiles": {
                "999": {"app_id": 999, "playlists": [], "eq_preset": "bass_boost"},
            },
        }
    )
    mgr2 = soundtrack.SoundtrackManager(plugin)
    mgr2._pause = pause_mock
    mgr2.apply_active_audio_profile = AsyncMock()
    _run(mgr2._run_launch(999))
    pause_mock.assert_not_called()


def test_feat_24_mqtt_publish_rejects_wildcards_and_nul():
    with pytest.raises(ValueError):
        ha_emitter.build_mqtt_publish_packet("deckify/+/events", b"{}")
    with pytest.raises(ValueError):
        ha_emitter.build_mqtt_publish_packet("deckify/#", b"{}")
    with pytest.raises(ValueError):
        ha_emitter.build_mqtt_publish_packet("deckify/\x00events", b"{}")
    pkt = ha_emitter.build_mqtt_publish_packet("deckify/events", b"{}")
    assert pkt[0] == 0x30


def test_feat_26_romanize_nfd_hangul_and_two_pointer_align():
    import unicodedata

    nfd = unicodedata.normalize("NFD", "안녕")
    assert romanize.romanize_korean(nfd) == romanize.romanize_korean("안녕")

    synced = [
        {"time_ms": 1000, "text": "안녕"},
        {"time_ms": 5000, "text": "世界"},
    ]
    roma = "[00:01.05]annyeong\n[00:05.10]sekai"
    aligned = romanize.align_romalrc_to_lines(synced, romalrc_text=roma)
    assert aligned[0]["romanized"] == "annyeong"
    assert aligned[1]["romanized"] == "sekai"
