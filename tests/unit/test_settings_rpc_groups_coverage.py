"""Targeted unit tests covering validation, normalization, side-effects, and safe-mode RPCs."""

from __future__ import annotations

import math
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import settings_rpc_groups as srg


def _make_plugin(**overrides):
    base = {
        "_settings": {
            "audio_backend": "librespot",
            "audio_quality": "320",
            "bitrate": 320,
            "bit_perfect_clock": True,
            "gamepad_chord_bindings": {},
        },
        "_apply_equalizer_preset": AsyncMock(return_value={"ok": True}),
        "_storage": SimpleNamespace(set_cache_quota_mb=MagicMock(), evict_cache=MagicMock()),
        "_volume_fader": SimpleNamespace(set_ducking=AsyncMock()),
        "_input_watcher": SimpleNamespace(set_enabled=MagicMock(), set_desktop_opt_in=MagicMock()),
        "_bookmark_manager": SimpleNamespace(set_auto_travel_mode_enabled=MagicMock()),
        "_dock_switcher": SimpleNamespace(on_settings_changed=AsyncMock()),
        "_mpris_bridge": SimpleNamespace(on_settings_changed=AsyncMock()),
        "_power_governor": SimpleNamespace(evaluate_now=AsyncMock()),
        "_spectrum_analyzer": SimpleNamespace(evaluate_state=AsyncMock(), stop=AsyncMock()),
        "_poll_wake_event": SimpleNamespace(set=MagicMock()),
        "start_spotify_client": AsyncMock(),
        "start_librespot": AsyncMock(),
        "_write_spotify_client_prefs": MagicMock(),
        "_sync_spotify_client_quality_cdp": AsyncMock(),
        "_configure_pipewire_clock": AsyncMock(),
        "_sync_spotify_client_crossfade_cdp": AsyncMock(),
    }
    base.update(overrides)
    return SimpleNamespace(**base)


def test_validate_setting_key_and_host_helpers() -> None:
    assert srg._validate_setting_key("active_game_override_snapshot")["ok"] is False  # noqa: SLF001
    assert srg._validate_setting_key("does_not_exist")["ok"] is False  # noqa: SLF001
    assert srg._validate_setting_key("audio_backend") is None  # noqa: SLF001

    assert srg._is_valid_host_or_ip("192.168.1.10") is True  # noqa: SLF001
    assert srg._is_valid_host_or_ip("::1") is True  # noqa: SLF001
    assert srg._is_valid_host_or_ip("homeassistant.local") is True  # noqa: SLF001
    assert srg._is_valid_host_or_ip("") is False  # noqa: SLF001
    assert srg._is_valid_host_or_ip("bad host") is False  # noqa: SLF001
    assert srg._is_valid_host_or_ip("a" * 254) is False  # noqa: SLF001
    assert srg._is_valid_host_or_ip("bad\nhost") is False  # noqa: SLF001


@pytest.mark.asyncio
async def test_audio_and_engine_normalization_branches() -> None:
    plugin = _make_plugin()
    flags = srg._SettingFlags()  # noqa: SLF001

    val, err = await srg._normalize_setting(plugin, "device_name", "  Living Room  ", flags)  # noqa: SLF001
    assert err is None and val == "Living Room"
    assert plugin._settings["device_name_customized"] is True
    assert (await srg._normalize_setting(plugin, "device_name", 123, flags))[1]["ok"] is False  # noqa: SLF001

    # Backend switch & lossless downgrade
    plugin._settings["audio_quality"] = "lossless"
    val, err = await srg._normalize_setting(plugin, "audio_backend", "librespot", flags)  # noqa: SLF001
    assert err is None and val == "librespot"
    assert plugin._settings["audio_quality"] == "320"
    assert (await srg._normalize_setting(plugin, "audio_backend", "invalid", flags))[1]["ok"] is False  # noqa: SLF001

    # Quality for librespot vs spotify_client
    assert (await srg._normalize_setting(plugin, "audio_quality", "lossless", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "audio_quality", "999", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "audio_quality", "160", flags))[0] == "160"  # noqa: SLF001
    plugin._settings["audio_backend"] = "spotify_client"
    assert (await srg._normalize_setting(plugin, "audio_quality", "lossless", flags))[0] == "lossless"  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "audio_quality", "bad", flags))[1]["ok"] is False  # noqa: SLF001

    # Bitrate edge cases
    for bad in (True, "abc", math.nan, 128.5, 128):
        assert (await srg._normalize_setting(plugin, "bitrate", bad, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "bitrate", 160, flags))[0] == 160  # noqa: SLF001

    # Pregain, sink, eq_preset, auto_ducking
    assert (await srg._normalize_setting(plugin, "normalisation_pregain", True, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "normalisation_pregain", "bad", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "normalisation_pregain", math.inf, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "normalisation_pregain", 99, flags))[0] == 10.0  # noqa: SLF001

    assert (await srg._normalize_setting(plugin, "dock_target_sink", "-bad", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "dock_target_sink", 123, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "dock_target_sink", "  ", flags))[0] == "auto"  # noqa: SLF001

    assert (await srg._normalize_setting(plugin, "eq_preset", "nonexistent", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "eq_preset", "flat", flags))[0] == "flat"  # noqa: SLF001
    plugin._apply_equalizer_preset = AsyncMock(return_value={"ok": False, "error": "eq err"})
    assert (await srg._normalize_setting(plugin, "eq_preset", "flat", flags))[1]["error"] == "eq err"  # noqa: SLF001

    assert (await srg._normalize_setting(plugin, "auto_ducking", False, flags))[0] is False  # noqa: SLF001


@pytest.mark.asyncio
async def test_numeric_duration_and_collection_normalization() -> None:
    plugin = _make_plugin()
    flags = srg._SettingFlags()  # noqa: SLF001

    # Cache quota & eco timeout
    assert (await srg._normalize_setting(plugin, "cache_quota_mb", True, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "cache_quota_mb", "bad", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "cache_quota_mb", 500, flags))[0] == 500  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "eco_timeout_minutes", True, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "eco_timeout_minutes", "bad", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "eco_timeout_minutes", 12, flags))[0] == 10  # noqa: SLF001

    # MQTT port
    for bad in (True, "bad", math.nan, 0, 70000, 80.5):
        assert (await srg._normalize_setting(plugin, "ha_mqtt_port", bad, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "ha_mqtt_port", 1883, flags))[0] == 1883  # noqa: SLF001

    # Int clamp, float duration, float range, podcast speed, offline free gb
    assert (await srg._normalize_setting(plugin, "crossfade_seconds", True, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "crossfade_seconds", math.inf, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "crossfade_seconds", 20, flags))[0] == 12  # noqa: SLF001

    for bad in (True, "x", math.nan):
        assert (await srg._normalize_setting(plugin, "duck_fade_down_duration", bad, flags))[1]["ok"] is False  # noqa: SLF001
        assert (await srg._normalize_setting(plugin, "soundtrack_launch_debounce", bad, flags))[1]["ok"] is False  # noqa: SLF001
        assert (await srg._normalize_setting(plugin, "preferred_podcast_speed", bad, flags))[1]["ok"] is False  # noqa: SLF001
        assert (await srg._normalize_setting(plugin, "offline_min_free_gb", bad, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "duck_fade_down_duration", 9.0, flags))[0] == 3.0  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "soundtrack_launch_debounce", 20.0, flags))[0] == 10.0  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "preferred_podcast_speed", 1.5, flags))[0] == 1.5  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "preferred_podcast_speed", 9.9, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "offline_min_free_gb", 5.0, flags))[1] is None  # noqa: SLF001

    # Collections
    assert (await srg._normalize_setting(plugin, "search_history", "nope", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "search_history", ["a", "a", "", 1, "b\nc"], flags))[0] == ["a"]  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "playlist_folders", "nope", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "game_audio_profiles", [], flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "pinned_playlists", "nope", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "pinned_playlists", [{}] * 5, flags))[1]["ok"] is False  # noqa: SLF001

    # eq_custom_bands
    assert (await srg._normalize_setting(plugin, "eq_custom_bands", [0] * 3, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "eq_custom_bands", [True] * 10, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "eq_custom_bands", ["x"] * 10, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "eq_custom_bands", [math.nan] * 10, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "eq_custom_bands", [20] * 10, flags))[0] == [12.0] * 10  # noqa: SLF001

    # feature_kill_switches & safe_mode_snapshot & spotify_folder_tree
    assert (await srg._normalize_setting(plugin, "feature_kill_switches", [], flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "feature_kill_switches", {"bad": True}, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "safe_mode_snapshot", None, flags)) == (None, None)  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "safe_mode_snapshot", [], flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "safe_mode_snapshot", {"bad": True}, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "spotify_folder_tree", "x", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "spotify_folder_tree", ["notdict"], flags))[1]["ok"] is False  # noqa: SLF001

    # wol_hosts
    assert (await srg._normalize_setting(plugin, "wol_hosts", "x", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "wol_hosts", ["x"], flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "wol_hosts", [{"mac": "bad"}], flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "wol_hosts", [{"mac": "AA:BB:CC:DD:EE:FF", "name": 12}], flags))[1][
        "ok"
    ] is False  # noqa: SLF001
    assert (
        await srg._normalize_setting(plugin, "wol_hosts", [{"mac": "AA:BB:CC:DD:EE:FF", "host": "bad host"}], flags)
    )[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "wol_hosts", [{"mac": "AA:BB:CC:DD:EE:FF", "port": 0}], flags))[1][
        "ok"
    ] is False  # noqa: SLF001
    good_wol, err = await srg._normalize_setting(  # noqa: SLF001
        plugin,
        "wol_hosts",
        [{"mac": "AA:BB:CC:DD:EE:FF", "name": "PC", "host": "192.168.1.2", "port": 9}],
        flags,
    )
    assert err is None and good_wol[0]["port"] == 9


@pytest.mark.asyncio
async def test_strings_paths_enums_toggles_side_effects_and_safe_mode() -> None:
    plugin = _make_plugin()
    flags = srg._SettingFlags()  # noqa: SLF001

    # Strings & URLs
    assert (await srg._normalize_setting(plugin, "spotify_client_id", "bad id!", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "spotify_client_id", "abc123", flags))[0] == "abc123"  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "soundtrack_default_playlist", "bad uri!", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "voice_search_language", "invalid_lang", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "voice_search_language", "en-us", flags))[0] == "en-us"  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "voice_search_mic_source", "-bad", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "ha_webhook_url", "ftp://bad", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "ha_webhook_url", "http://a b/c", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "ha_webhook_url", "https://ha.local/hook", flags))[
        0
    ] == "https://ha.local/hook"  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "ha_mqtt_host", "bad host", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "ha_mqtt_topic", "a/+/b", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "ha_mqtt_topic", "deckify/state", flags))[0] == "deckify/state"  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "voice_search_binary_path", "", flags))[0] == ""  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "voice_search_binary_path", "whisper", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "offline_storage_path", "", flags))[0] == ""  # noqa: SLF001

    # Enums & positions
    assert (await srg._normalize_setting(plugin, "accent_theme", 123, flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "accent_theme", "neon", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "overlay_position", "center", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "toast_position", "center", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "toast_position", "top_left", flags))[0] == "top-left"  # noqa: SLF001

    # Toggles & unsupported key
    assert (await srg._normalize_setting(plugin, "ha_enabled", "yes", flags))[1]["ok"] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "ha_enabled", True, flags))[0] is True  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "gamepad_chords_enabled", False, flags))[0] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "desktop_chords_opt_in", True, flags))[0] is True  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "travel_mode_auto_enabled", True, flags))[0] is True  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "travel_mode_show_when_online", 0, flags))[0] is False  # noqa: SLF001
    assert (await srg._normalize_setting(plugin, "unknown_key", 1, flags))[1]["ok"] is False  # noqa: SLF001

    # Side effects
    await srg._apply_setting_side_effects(plugin, "dock_target_sink", "auto", srg._SettingFlags())  # noqa: SLF001
    plugin._dock_switcher.on_settings_changed.assert_awaited_once()
    await srg._apply_setting_side_effects(plugin, "mpris_enabled", True, srg._SettingFlags())  # noqa: SLF001
    plugin._mpris_bridge.on_settings_changed.assert_awaited_once()
    await srg._apply_setting_side_effects(plugin, "tv_visualizer_enabled", True, srg._SettingFlags())  # noqa: SLF001
    plugin._spectrum_analyzer.evaluate_state.assert_awaited_once()
    await srg._apply_setting_side_effects(
        plugin, "audio_backend", "spotify_client", srg._SettingFlags(backend_changed=True)
    )  # noqa: SLF001
    plugin.start_spotify_client.assert_awaited_once()
    await srg._apply_setting_side_effects(plugin, "audio_backend", "librespot", srg._SettingFlags(backend_changed=True))  # noqa: SLF001
    plugin.start_librespot.assert_awaited_once()

    plugin._settings["audio_backend"] = "spotify_client"
    plugin._settings["audio_quality"] = "lossless"
    await srg._apply_setting_side_effects(plugin, "audio_quality", "lossless", srg._SettingFlags(quality_changed=True))  # noqa: SLF001
    plugin._configure_pipewire_clock.assert_awaited_once_with(True)
    await srg._apply_setting_side_effects(plugin, "crossfade_seconds", 6, srg._SettingFlags())  # noqa: SLF001
    plugin._sync_spotify_client_crossfade_cdp.assert_awaited_once_with(6)

    # Safe mode RPC error branches
    with patch.object(srg.safe_mode, "run_diagnostics", side_effect=RuntimeError("boom")):
        assert (await srg.run_safe_mode_diagnostics(plugin))["ok"] is False
    with patch.object(srg.safe_mode, "activate_safe_mode", new=AsyncMock(side_effect=RuntimeError("boom"))):
        assert (await srg.activate_safe_mode(plugin, ["eco"]))["ok"] is False
    with patch.object(srg.safe_mode, "restore_safe_mode_snapshot", new=AsyncMock(side_effect=RuntimeError("boom"))):
        assert (await srg.restore_safe_mode_snapshot(plugin))["ok"] is False
    with patch.object(srg.safe_mode, "get_safe_mode_status", side_effect=RuntimeError("boom")):
        assert (await srg.get_safe_mode_status(plugin))["ok"] is False
