"""Unit tests for SettingsV2 schema, V1_TO_V2_MAP coverage, and v1 -> v2 migration."""

from __future__ import annotations

import dataclasses
from pathlib import Path
import re
import unittest

from py_modules.contracts.settings import (
    SETTINGS_DOMAIN_CLASSES,
    SETTINGS_FIELD_META,
    V1_TO_V2_MAP,
    SettingsV2,
)
from py_modules.core.config import DEFAULT_SETTINGS


class TestSettingsV2Contract(unittest.TestCase):
    """Verify SettingsV2 schema completeness and generated SETTINGS_META."""

    def test_every_default_setting_is_mapped_in_v1_to_v2_map(self) -> None:
        unmapped = [key for key in DEFAULT_SETTINGS if key not in V1_TO_V2_MAP]
        self.assertEqual(unmapped, [], f"Unmapped DEFAULT_SETTINGS keys: {unmapped}")

        expected_domains = {
            "audio",
            "overlay",
            "playback",
            "features",
            "chords",
            "soundtracks",
        }
        self.assertEqual(set(SETTINGS_DOMAIN_CLASSES.keys()), expected_domains)
        v2_fields = {f.name for f in dataclasses.fields(SettingsV2)}
        self.assertEqual(v2_fields, {"schema_version"} | expected_domains)

        for key, (domain, field_name) in V1_TO_V2_MAP.items():
            self.assertIn(domain, expected_domains, f"Invalid domain for {key}: {domain}")
            domain_cls = SETTINGS_DOMAIN_CLASSES[domain]
            domain_fields = {f.name for f in dataclasses.fields(domain_cls)}
            self.assertIn(field_name, domain_fields, f"{field_name} missing on {domain_cls}")

    def test_settings_meta_ts_contains_bounds_and_options(self) -> None:
        meta_path = Path(__file__).resolve().parents[2] / "src" / "contracts" / "settingsMeta.ts"
        self.assertTrue(meta_path.is_file(), "src/contracts/settingsMeta.ts was not generated")
        content = meta_path.read_text(encoding="utf-8")
        self.assertIn("export const SETTINGS_META", content)
        for key in (
            "audio.auto_ducking_volume",
            "playback.crossfade_seconds",
            "playback.sleep_timer_fade_duration",
            "playback.preferred_podcast_speed",
            "features.eco_timeout_minutes",
            "overlay.overlay_autohide_duration_s",
        ):
            self.assertIsNotNone(
                re.search(rf'"{re.escape(key)}":\s*\{{', content),
                f"Missing {key} in SETTINGS_META",
            )
        self.assertIn('"min":', content)
        self.assertIn('"max":', content)
        self.assertIn('"step":', content)
        self.assertIn('"options":', content)
        self.assertIn(("audio", "auto_ducking_volume"), SETTINGS_FIELD_META)


if __name__ == "__main__":
    unittest.main()
