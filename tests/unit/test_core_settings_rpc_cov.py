"""Branch and line coverage tests for py_modules/core/settings_rpc.py."""

from __future__ import annotations

import os
import socket
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from py_modules.core import settings_rpc as sr


def _make_plugin(settings: dict | None = None) -> SimpleNamespace:
    base = {
        "audio_backend": "librespot",
        "eq_preset": "flat",
        "mpris_enabled": True,
        "eco_mode_enabled": True,
        "eco_timeout_minutes": 15,
        "eco_sleep_spotify_client": False,
        "dock_auto_switch_enabled": False,
        "gamepad_chords_enabled": True,
        "desktop_chords_opt_in": False,
        "travel_mode_auto_enabled": True,
    }
    if settings:
        base.update(settings)
    plugin = SimpleNamespace(
        _settings=base,
        _access_token="tok",
        _poll_play_state="paused",
        _last_event=None,
        _track_meta=None,
        _poll_volume=50,
        _active_device={"name": "Deck"},
        _shuffle_state=False,
        _repeat_state="off",
        _is_liked=False,
        _context_uri="",
        _audio_stream_info=None,
        _is_engine_running=lambda: True,
        _is_librespot_running=lambda: True,
        _is_spotify_client_running=lambda: False,
        _get_offline_min_free_gb=lambda: 2,
        _get_offline_storage_path=lambda: "/tmp/offline",
        get_sleep_timer_status=lambda: {"active": False},
    )
    plugin._public_settings_payload = lambda: sr._public_settings_payload(plugin)
    return plugin


async def test_get_status_without_fsm_and_settings_helpers(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = _make_plugin()
    monkeypatch.setattr(sr, "get_playback_fsm", lambda _p: None)
    status = await sr.get_status(plugin)
    assert status["state"] == "paused"
    assert status["is_playing"] is False
    assert status["device_name"] == "Deck"

    v2 = await sr.get_settings_v2(plugin)
    assert isinstance(v2, dict)

    warnings = await sr.get_deprecation_warnings(plugin)
    assert warnings["ok"] is True
    assert "warnings" in warnings


def test_scan_cache_dir_and_clear_dir_safely(tmp_path: Path) -> None:
    sub = tmp_path / "sub"
    sub.mkdir()
    f1 = tmp_path / "a.bin"
    f1.write_bytes(b"1234")
    f2 = sub / "b.bin"
    f2.write_bytes(b"56789")

    scanned = sr._scan_cache_dir(str(tmp_path))
    assert scanned == {"bytes": 9, "files": 2}

    assert sr._scan_cache_dir(str(tmp_path / "does-not-exist")) == {"bytes": 0, "files": 0}

    deleted, freed, removed = sr._clear_dir_safely(str(tmp_path))
    assert deleted == 1
    assert freed == 4
    assert removed == [str(f1)]
    assert sr._clear_dir_safely(str(tmp_path / "missing")) == (0, 0, [])


async def test_storage_usage_and_cache_clear_rpcs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    img_dir = tmp_path / "images"
    lyr_dir = tmp_path / "lyrics"
    sp_dir = tmp_path / "spotify"
    ls_dir = tmp_path / "cache" / "librespot"
    for d in (img_dir, lyr_dir, sp_dir, ls_dir):
        d.mkdir(parents=True, exist_ok=True)
    (img_dir / "cover.jpg").write_bytes(b"abc")
    (sp_dir / "track.ogg").write_bytes(b"12345")
    (ls_dir / "chunk.bin").write_bytes(b"67")

    monkeypatch.setattr(sr.common, "CACHE_DIR", str(tmp_path / "cache"))
    monkeypatch.setattr(sr.common, "SPOTIFY_CLIENT_CACHE_DIR", str(sp_dir))
    monkeypatch.setattr(sr, "_image_cache_dir", lambda: str(img_dir))
    monkeypatch.setattr(sr, "_lyrics_cache_dir", lambda: str(lyr_dir))

    async def fake_exec(fn, *args, **kwargs):
        return fn(*args, **kwargs)

    monkeypatch.setattr(sr, "_exec", fake_exec)

    plugin = _make_plugin({"offline_storage_path": str(sp_dir)})
    plugin._profiles_manager = SimpleNamespace(
        get_profile_storage_breakdown=lambda: [{"id": "a", "bytes": 1}, {"id": "b", "bytes": 2}]
    )
    usage = await sr.get_storage_usage(plugin)
    assert usage["ok"] is True
    assert usage["image_cache"]["bytes"] == 3
    assert usage["spotify_cache"]["bytes"] == 7
    assert len(usage["profiles_breakdown"]) == 2

    # Failing profiles_breakdown is swallowed
    plugin._profiles_manager = SimpleNamespace(
        get_profile_storage_breakdown=MagicMock(side_effect=RuntimeError("boom"))
    )
    usage2 = await sr.get_storage_usage(plugin)
    assert usage2["ok"] is True
    assert "profiles_breakdown" not in usage2

    # clear_image_cache with storage index cleanup
    storage_exec = MagicMock()
    plugin._storage = SimpleNamespace(
        _lock=MagicMock(__enter__=lambda s: None, __exit__=lambda s, *a: None),
        _require_conn=lambda: MagicMock(__enter__=lambda s: s, __exit__=lambda s, *a: None, execute=storage_exec),
    )
    cleared_img = await sr.clear_image_cache(plugin)
    assert cleared_img == {"ok": True, "deleted": 1, "freed_bytes": 3}
    storage_exec.assert_called_once()

    cleared_sp = await sr.clear_spotify_cache(plugin)
    assert cleared_sp == {"ok": True, "deleted": 2, "freed_bytes": 7}

    # _exec errors return structured ok=False
    monkeypatch.setattr(sr, "_exec", AsyncMock(side_effect=RuntimeError("exec fail")))
    assert (await sr.get_storage_usage(plugin))["ok"] is False
    assert (await sr.clear_image_cache(plugin))["ok"] is False
    assert (await sr.clear_spotify_cache(plugin))["ok"] is False


async def test_get_decky_health_branches(monkeypatch: pytest.MonkeyPatch) -> None:
    plugin = _make_plugin()

    async def fake_exec(fn, *args, **kwargs):
        return fn(*args, **kwargs)

    monkeypatch.setattr(sr, "_exec", fake_exec)
    monkeypatch.setattr(socket, "create_connection", MagicMock(side_effect=OSError("refused")))
    health = await sr.get_decky_health(plugin)
    assert health["ok"] is True
    assert health["cef_cdp_reachable"] is False

    monkeypatch.setattr(sr, "_exec", AsyncMock(side_effect=RuntimeError("boom")))
    health2 = await sr.get_decky_health(plugin)
    assert health2["ok"] is True
    assert health2["cef_cdp_reachable"] is False


async def test_restore_profile_backup_and_privacy_delegates(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_exec(fn, *args, **kwargs):
        return fn(*args, **kwargs)

    monkeypatch.setattr(sr, "_exec", fake_exec)
    monkeypatch.setattr(sr, "_save_settings", MagicMock())
    monkeypatch.setattr(sr.lyrics_offsets, "load_track_offsets", lambda: {})
    monkeypatch.setattr(sr.lyrics_offsets, "LYRICS_OFFSETS_FILE", str(tmp_path / "offsets.json"))
    monkeypatch.setattr(sr.backup, "_write_json_0600", MagicMock())
    monkeypatch.setattr(sr.decky, "emit", AsyncMock())

    plugin = _make_plugin()
    plugin._backup_manager = SimpleNamespace(
        restore_backup=lambda *_a, **_kw: {
            "ok": True,
            "mode": "replace",
            "settings": dict(plugin._settings, eq_preset="rock"),
            "lyrics_offsets": {"t1": 100},
            "warnings": [],
        }
    )
    plugin._equalizer_manager = SimpleNamespace(apply_preset=AsyncMock(side_effect=RuntimeError("eq boom")))
    plugin._input_watcher = SimpleNamespace(set_enabled=MagicMock(), set_desktop_opt_in=MagicMock())
    plugin._bookmark_manager = SimpleNamespace(set_auto_travel_mode_enabled=MagicMock())
    plugin._dock_switcher = SimpleNamespace(on_settings_changed=AsyncMock())
    plugin._mpris_bridge = SimpleNamespace(on_settings_changed=AsyncMock())
    plugin._power_governor = SimpleNamespace(evaluate_now=AsyncMock())
    plugin._spectrum_analyzer = SimpleNamespace(evaluate_state=AsyncMock(side_effect=RuntimeError("spec boom")))
    spawn_mock = MagicMock()
    monkeypatch.setattr(sr, "spawn_supervised", spawn_mock)

    res = await sr.restore_profile_backup(plugin, "b.json", mode="overwrite")
    assert res["ok"] is True
    assert res["mode"] == "replace"
    plugin._equalizer_manager.apply_preset.assert_awaited_once_with("rock")
    plugin._input_watcher.set_enabled.assert_called_once()
    plugin._input_watcher.set_desktop_opt_in.assert_called_once()
    plugin._bookmark_manager.set_auto_travel_mode_enabled.assert_called_once()
    plugin._dock_switcher.on_settings_changed.assert_awaited_once()
    plugin._mpris_bridge.on_settings_changed.assert_awaited_once()
    spawn_mock.assert_called_once()

    # Non-ok restore result passes through
    plugin._backup_manager.restore_backup = lambda *_a, **_kw: {"ok": False, "error": "bad checksum"}
    assert await sr.restore_profile_backup(plugin, "b.json") == {"ok": False, "error": "bad checksum"}

    # _exec exception path
    monkeypatch.setattr(sr, "_exec", AsyncMock(side_effect=RuntimeError("io boom")))
    assert (await sr.restore_profile_backup(plugin, "b.json"))["ok"] is False

    # privacy delegates
    monkeypatch.setattr(sr.privacy, "factory_reset", AsyncMock(return_value={"ok": True}))
    monkeypatch.setattr(
        sr.privacy, "export_diagnostics_zip", AsyncMock(return_value={"ok": True, "path": "/tmp/d.zip"})
    )
    assert (await sr.factory_reset(plugin))["ok"] is True
    assert (await sr.export_diagnostics_zip(plugin))["path"] == "/tmp/d.zip"
    assert os.path.basename(str(tmp_path / "offsets.json")) == "offsets.json"


async def test_settings_rpc_dir_helpers_and_missing_managers() -> None:
    assert sr._image_cache_dir()
    assert sr._lyrics_cache_dir()

    bare = _make_plugin()
    assert (await sr.get_listening_stats(bare))["ok"] is False
    assert (await sr.reset_listening_stats(bare))["ok"] is False
    assert (await sr.create_profile_backup(bare))["ok"] is False
    assert (await sr.list_profile_backups(bare))["ok"] is False
    assert (await sr.preview_profile_backup(bare, "a.json"))["ok"] is False
    assert (await sr.delete_profile_backup(bare, "a.json"))["ok"] is False
    assert (await sr.restore_profile_backup(bare, "a.json"))["ok"] is False


async def test_get_status_audio_flags_and_deck_speakers_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sr, "get_playback_fsm", lambda _p: None)

    # Empty sink list defaults has_acp5x=True and uses global audio_latency_offset_ms
    plugin_default = _make_plugin({"eq_preset": "deck_speakers", "audio_latency_offset_ms": 120})
    status_default = await sr.get_status(plugin_default)
    assert status_default["has_acp5x"] is True
    assert status_default["effective_latency_offset_ms"] == 120
    assert status_default["settings"]["eq_preset"] == "deck_speakers"

    # Steam Machine sinks (no acp5x) hide deck_speakers via silent fallback to flat without mutating saved setting
    plugin_sm = _make_plugin({"eq_preset": "deck_speakers", "audio_latency_offset_ms": 50})
    plugin_sm._dock_switcher = SimpleNamespace(
        _last_sinks=[{"name": "alsa_output.pci-0000_0c_00.1.hdmi-stereo", "description": "HDMI"}],
        _active_sink="bluez_output.AA_BB_CC_DD_EE_FF.1",
        _status="idle",
        get_status_dict=lambda: {
            "status": "idle",
            "active_sink": "bluez_output.AA_BB_CC_DD_EE_FF.1",
            "active_sink_label": "Headphones",
            "pre_dock_sink": None,
            "manual_override": False,
        },
    )
    bt_resolver = MagicMock(return_value=185)
    plugin_sm._bt_profile_manager = SimpleNamespace(resolve_effective_latency_offset_ms=bt_resolver)

    status_sm = await sr.get_status(plugin_sm)
    assert status_sm["has_acp5x"] is False
    assert status_sm["effective_latency_offset_ms"] == 185
    assert status_sm["settings"]["eq_preset"] == "flat"
    assert plugin_sm._settings["eq_preset"] == "deck_speakers"
    bt_resolver.assert_called_once_with("bluez_output.AA_BB_CC_DD_EE_FF.1")

    # Steam Deck sink containing acp5x keeps deck_speakers preset
    plugin_deck = _make_plugin({"eq_preset": "deck_speakers"})
    plugin_deck._dock_switcher = SimpleNamespace(
        _last_sinks=[{"name": "alsa_output.pci-0000_04_00.5-platform-acp5x_mach.0.HiFi__hw_acp5x_1__sink"}],
        _active_sink=None,
        _status="idle",
        get_status_dict=lambda: {
            "status": "idle",
            "active_sink": None,
            "active_sink_label": "",
            "pre_dock_sink": None,
            "manual_override": False,
        },
    )
    status_deck = await sr.get_status(plugin_deck)
    assert status_deck["has_acp5x"] is True
    assert status_deck["settings"]["eq_preset"] == "deck_speakers"
    assert status_deck["effective_latency_offset_ms"] == 0
