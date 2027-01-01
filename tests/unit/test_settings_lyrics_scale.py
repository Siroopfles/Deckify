"""Unit tests for Phase 60 LYR-FUT-01 lyrics_translation_scale setting validation."""

from __future__ import annotations

import math

from py_modules.core.config import DEFAULT_SETTINGS
from py_modules.core.settings_rpc_validators import _normalize_numeric_and_duration_setting


def test_lyrics_translation_scale_default() -> None:
    assert "lyrics_translation_scale" in DEFAULT_SETTINGS
    assert DEFAULT_SETTINGS["lyrics_translation_scale"] == 1.0


def test_lyrics_translation_scale_clamping_and_validation() -> None:
    val_ok, err_ok = _normalize_numeric_and_duration_setting(None, "lyrics_translation_scale", 1.2)
    assert err_ok is None
    assert val_ok == 1.2

    val_lo, err_lo = _normalize_numeric_and_duration_setting(None, "lyrics_translation_scale", 0.3)
    assert err_lo is None
    assert val_lo == 0.75

    val_hi, err_hi = _normalize_numeric_and_duration_setting(None, "lyrics_translation_scale", 2.5)
    assert err_hi is None
    assert val_hi == 1.4

    val_bool, err_bool = _normalize_numeric_and_duration_setting(None, "lyrics_translation_scale", True)
    assert val_bool is None
    assert err_bool is not None and err_bool["ok"] is False

    val_nan, err_nan = _normalize_numeric_and_duration_setting(None, "lyrics_translation_scale", math.nan)
    assert val_nan is None
    assert err_nan is not None and err_nan["ok"] is False
