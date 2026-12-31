"""Blocking completeness contract test for DEFAULT_SETTINGS validators (AUDIO-01, D-12)."""

from __future__ import annotations

import math
from types import SimpleNamespace
from typing import Any

import pytest

from py_modules.core import settings_rpc_validators as validators
from py_modules.core.config import DEFAULT_SETTINGS

# Keys validated in py_modules/core/settings_rpc_groups.py rather than settings_rpc_validators.py.
_GROUP_HANDLER_KEYS = frozenset({
    "device_name",
    "audio_backend",
    "audio_quality",
    "bitrate",
    "auto_ducking",
    "eq_preset",
    "normalisation_pregain",
    "dock_target_sink",
    "cache_quota_mb",
})


def _fake_plugin() -> SimpleNamespace:
    return SimpleNamespace(_settings=dict(DEFAULT_SETTINGS))


def _run_validators(key: str, value: Any) -> tuple[Any, dict[str, Any] | None] | None:
    plugin = _fake_plugin()
    allow_any_dir = lambda path, must_exist=False: path  # noqa: E731
    for fn in (
        lambda: validators._normalize_numeric_and_duration_setting(plugin, key, value),
        lambda: validators._normalize_enum_and_collection_setting(plugin, key, value, resolve_dir=allow_any_dir),
        lambda: validators._normalize_string_and_path_setting(key, value, resolve_dir=allow_any_dir),
        lambda: validators._normalize_toggle_setting(plugin, key, value),
    ):
        result = fn()
        if result is not None:
            return result
    return None


def test_all_default_settings_have_validators() -> None:
    unvalidated: list[str] = []
    rejected_defaults: list[tuple[str, dict[str, Any]]] = []

    for key in sorted(DEFAULT_SETTINGS.keys()):
        default_val = DEFAULT_SETTINGS[key]
        guard = validators._validate_setting_key(key)
        if guard is not None:
            assert "internal" in str(guard.get("error", "")).lower(), (
                f"{key} rejected by _validate_setting_key with non-internal reason: {guard}"
            )
            continue

        if key in _GROUP_HANDLER_KEYS:
            continue

        result = _run_validators(key, default_val)
        if result is None:
            unvalidated.append(key)
            continue

        _normalized, err = result
        if err is not None:
            rejected_defaults.append((key, err))

    assert not unvalidated, (
        f"DEFAULT_SETTINGS keys missing validators ({len(unvalidated)}): {unvalidated}"
    )
    assert not rejected_defaults, (
        f"DEFAULT_SETTINGS keys rejected their own default values: {rejected_defaults}"
    )


@pytest.mark.parametrize(
    "lang",
    ["auto", "en", "nl", "de", "fr", "es", "ja", "zh-CN", "ko", "pt-BR"],
)
def test_ui_language_accepts_canonical_locales(lang: str) -> None:
    result = _run_validators("ui_language", lang)
    assert result is not None
    normalized, err = result
    assert err is None
    assert normalized == lang


@pytest.mark.parametrize("bad_lang", ["xx-YY", "zh", "pt", "", "zh_CN", 123, None])
def test_ui_language_rejects_invalid_locales(bad_lang: Any) -> None:
    result = _run_validators("ui_language", bad_lang)
    assert result is not None
    normalized, err = result
    assert normalized is None
    assert err is not None and err.get("ok") is False


@pytest.mark.parametrize(
    "key",
    [
        "audio_features_badges_enabled",
        "audio_features_external_fallback",
        "auto_mute_on_overlay",
        "auto_pause_on_sink_loss",
        "cutscene_auto_pause_enabled",
        "device_name_customized",
        "lyrics_karaoke_enabled",
        "lyrics_translation_enabled",
        "onboarding_completed",
    ],
)
def test_new_bool_settings_are_strict(key: str) -> None:
    assert _run_validators(key, True) == (True, None)
    assert _run_validators(key, False) == (False, None)
    for bad in (1, 0, "true", "false", None, []):
        result = _run_validators(key, bad)
        assert result is not None
        assert result[0] is None
        assert result[1] is not None and result[1].get("ok") is False


@pytest.mark.parametrize(
    ("key", "valid_values"),
    [
        ("audio_features_key_format", ("standard", "camelot")),
        ("auto_mute_action", ("fade_mute", "pause")),
        ("cutscene_action", ("pause", "duck")),
        ("eq_preamp_mode", ("auto", "manual")),
        ("normalisation_gain_type", ("track", "album", "auto")),
    ],
)
def test_new_enum_settings_validate_strictly(key: str, valid_values: tuple[str, ...]) -> None:
    for val in valid_values:
        assert _run_validators(key, val) == (val, None)
    for bad in ("invalid", "", 42, None):
        result = _run_validators(key, bad)
        assert result is not None
        assert result[0] is None
        assert result[1] is not None and result[1].get("ok") is False


@pytest.mark.parametrize(
    ("key", "lo", "hi"),
    [
        ("audio_latency_offset_ms", -500, 500),
        ("cutscene_duck_pct", 50, 95),
        ("cutscene_hold_ms", 500, 5000),
        ("cutscene_resume_ms", 1000, 10000),
        ("cutscene_threshold_db", -48.0, -6.0),
        ("eq_preamp_db", -12.0, 6.0),
        ("scopes_version", 0, 1000),
    ],
)
def test_new_numeric_settings_reject_booleans_and_clamp(
    key: str, lo: float | int, hi: float | int
) -> None:
    for bad in (True, False, math.nan, math.inf, -math.inf, "not-a-number", None):
        result = _run_validators(key, bad)
        assert result is not None, f"{key} returned None for {bad!r}"
        assert result[0] is None, f"{key} accepted {bad!r}: {result}"
        assert result[1] is not None and result[1].get("ok") is False

    low_res = _run_validators(key, lo - 9999)
    high_res = _run_validators(key, hi + 9999)
    assert low_res is not None and low_res[1] is None and low_res[0] == lo
    assert high_res is not None and high_res[1] is None and high_res[0] == hi


def test_bluetooth_audio_profiles_validation() -> None:
    valid = {"AA:BB:CC:DD:EE:FF": {"eq_preset": "bass", "latency_ms": 40}}
    assert _run_validators("bluetooth_audio_profiles", {}) == ({}, None)
    assert _run_validators("bluetooth_audio_profiles", valid) == (valid, None)

    for bad in (
        [],
        "invalid",
        None,
        {"": {}},
        {"   ": {}},
        {"bad\x00key": {}},
        {"bad\nkey": {}},
        {"AA:BB:CC:DD:EE:FF": "not-a-dict"},
        {"AA:BB:CC:DD:EE:FF": 123},
        {123: {}},
    ):
        result = _run_validators("bluetooth_audio_profiles", bad)
        assert result is not None
        assert result[0] is None, f"Accepted invalid bluetooth_audio_profiles: {bad!r}"
        assert result[1] is not None and result[1].get("ok") is False


def test_sink_latency_offsets_validation() -> None:
    assert _run_validators("sink_latency_offsets", {}) == ({}, None)
    assert _run_validators(
        "sink_latency_offsets",
        {"alsa_output.pci-0000_04_00.5": -40, "bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink": 120},
    ) == (
        {"alsa_output.pci-0000_04_00.5": -40, "bluez_output.AA_BB_CC_DD_EE_FF.a2dp-sink": 120},
        None,
    )

    clamped = _run_validators("sink_latency_offsets", {"sink_a": -999, "sink_b": 999})
    assert clamped == ({"sink_a": -500, "sink_b": 500}, None)

    for bad in (
        [],
        "invalid",
        None,
        {"": 0},
        {"   ": 0},
        {"bad\x00sink": 0},
        {"bad\nsink": 0},
        {"x" * 129: 0},
        {"sink_a": True},
        {"sink_a": False},
        {"sink_a": "40"},
        {"sink_a": 40.5},
        {"sink_a": math.nan},
        {"sink_a": math.inf},
        {123: 0},
    ):
        result = _run_validators("sink_latency_offsets", bad)
        assert result is not None
        assert result[0] is None, f"Accepted invalid sink_latency_offsets: {bad!r}"
        assert result[1] is not None and result[1].get("ok") is False
