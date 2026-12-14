"""Unit tests for DSP-04 CutsceneDetector helpers and hysteresis state machine."""

from __future__ import annotations

import math
import struct
import unittest

from py_modules.features.cutscene import (
    CutsceneHysteresis,
    compute_pcm_dbfs,
    resolve_game_sink_input_ids,
)

SAMPLE_PACTL_OUTPUT = """\
Sink Input #10
\tProperties:
\t\tapplication.name = "Chromium"
\t\tapplication.process.binary = "steamwebhelper"
\t\tmedia.name = "Steam Big Picture"
\t\tnode.name = "Chromium"
\t\tapplication.process.id = "1200"

Sink Input #11
\tProperties:
\t\tapplication.name = "librespot"
\t\tapplication.process.binary = "librespot"
\t\tmedia.name = "Spotify"
\t\tnode.name = "librespot"
\t\tapplication.process.id = "1300"

Sink Input #12
\tProperties:
\t\tapplication.name = "Spotify"
\t\tapplication.process.binary = "spotify_client"
\t\tmedia.name = "Playback"
\t\tnode.name = "spotify"
\t\tapplication.process.id = "1301"

Sink Input #13
\tProperties:
\t\tapplication.name = "PipeWire Filter Chain"
\t\tmedia.name = "effect_output.deckify_eq"
\t\tnode.name = "deckify_eq_out"
\t\tapplication.process.id = "1400"

Sink Input #14
\tProperties:
\t\tapplication.name = "PulseAudio"
\t\tapplication.process.binary = "parec"
\t\tmedia.name = "Monitor"
\t\tnode.name = "parec"
\t\tapplication.process.id = "1500"

Sink Input #15
\tProperties:
\t\tapplication.name = "Deckify EQ"
\t\tnode.name = "deckify_eq_sink"
\t\tapplication.process.id = "1600"

Sink Input #16
\tProperties:
\t\tapplication.name = "Excluded By PID"
\t\tapplication.process.binary = "custom_helper"
\t\tmedia.name = "Helper Audio"
\t\tnode.name = "helper"
\t\tapplication.process.id = "9999"

Sink Input #42
\tProperties:
\t\tapplication.name = "Elden Ring"
\t\tapplication.process.binary = "eldenring.exe"
\t\tmedia.name = "Game Audio"
\t\tnode.name = "eldenring.exe"
\t\tapplication.process.id = "4200"

Sink Input #57
\tProperties:
\t\tapplication.name = "Baldur's Gate 3"
\t\tapplication.process.binary = "bg3.exe"
\t\tmedia.name = "BG3"
\t\tnode.name = "bg3.exe"
\t\tapplication.process.id = "5700"
"""


def _make_pcm(samples: list[int]) -> bytes:
    return struct.pack(f"<{len(samples)}h", *samples)


class TestResolveGameSinkInputIds(unittest.TestCase):
    def test_excludes_system_spotify_eq_parec_and_pids(self) -> None:
        ids = resolve_game_sink_input_ids(SAMPLE_PACTL_OUTPUT, exclude_pids={9999})
        self.assertEqual(ids, [42, 57])

    def test_empty_and_non_matching_output(self) -> None:
        self.assertEqual(resolve_game_sink_input_ids(""), [])
        self.assertEqual(resolve_game_sink_input_ids("No sink inputs"), [])

    def test_case_insensitive_exclusion(self) -> None:
        stdout = """\
Sink Input #21
\tProperties:
\t\tapplication.name = "STEAMWEBHELPER"
\t\tapplication.process.id = "210"

Sink Input #22
\tProperties:
\t\tapplication.name = "cHrOmIuM"
\t\tapplication.process.id = "220"

Sink Input #23
\tProperties:
\t\tapplication.name = "LIBRESPOT"
\t\tapplication.process.id = "230"

Sink Input #24
\tProperties:
\t\tapplication.name = "Hades II"
\t\tapplication.process.binary = "Hades2.exe"
\t\tapplication.process.id = "240"
"""
        self.assertEqual(resolve_game_sink_input_ids(stdout), [24])


class TestComputePcmDbfs(unittest.TestCase):
    def test_empty_and_single_byte_return_floor(self) -> None:
        self.assertEqual(compute_pcm_dbfs(b""), -120.0)
        self.assertEqual(compute_pcm_dbfs(b"\x01"), -120.0)

    def test_silence_returns_floor(self) -> None:
        silence = _make_pcm([0] * 1600)
        self.assertAlmostEqual(compute_pcm_dbfs(silence), -120.0, places=3)

    def test_full_scale_square_near_zero_dbfs(self) -> None:
        full_scale = _make_pcm([32767, -32767] * 800)
        dbfs = compute_pcm_dbfs(full_scale)
        self.assertAlmostEqual(dbfs, 0.0, delta=0.01)

    def test_half_scale_sine_expected_dbfs(self) -> None:
        amp = 16384  # 0.5 of full scale -> RMS = 0.5 / sqrt(2) -> ~ -9.03 dBFS
        samples = [int(amp * math.sin(2.0 * math.pi * i / 32.0)) for i in range(1600)]
        dbfs = compute_pcm_dbfs(_make_pcm(samples))
        expected = 20.0 * math.log10((amp / 32768.0) / math.sqrt(2.0))
        self.assertAlmostEqual(dbfs, expected, delta=0.05)

    def test_trailing_odd_byte_is_ignored(self) -> None:
        pcm = _make_pcm([16384, -16384] * 10) + b"\x7f"
        self.assertAlmostEqual(compute_pcm_dbfs(pcm), -6.02, delta=0.05)


class TestCutsceneHysteresis(unittest.TestCase):
    def test_ignores_brief_spike_below_hold_ms(self) -> None:
        h = CutsceneHysteresis()
        self.assertIsNone(h.update(-20.0, 0.0, -26.0, 1000, 1500))
        self.assertIsNone(h.update(-20.0, 900.0, -26.0, 1000, 1500))
        # Drops back below threshold before hold_ms elapses
        self.assertIsNone(h.update(-35.0, 950.0, -26.0, 1000, 1500))
        self.assertFalse(h.active)
        # Rising again must start a fresh hold timer
        self.assertIsNone(h.update(-20.0, 1100.0, -26.0, 1000, 1500))
        self.assertIsNone(h.update(-20.0, 2000.0, -26.0, 1000, 1500))
        self.assertEqual(h.update(-20.0, 2100.0, -26.0, 1000, 1500), "trigger")
        self.assertTrue(h.active)

    def test_ignores_brief_quiet_dip_below_resume_ms(self) -> None:
        h = CutsceneHysteresis()
        self.assertIsNone(h.update(-18.0, 0.0, -26.0, 500, 1500))
        self.assertEqual(h.update(-18.0, 500.0, -26.0, 500, 1500), "trigger")
        # Brief quiet dip shorter than resume_ms
        self.assertIsNone(h.update(-40.0, 600.0, -26.0, 500, 1500))
        self.assertIsNone(h.update(-40.0, 1900.0, -26.0, 500, 1500))
        self.assertIsNone(h.update(-18.0, 2000.0, -26.0, 500, 1500))
        self.assertTrue(h.active)
        # Sustained quiet window triggers release
        self.assertIsNone(h.update(-40.0, 2100.0, -26.0, 500, 1500))
        self.assertEqual(h.update(-40.0, 3600.0, -26.0, 500, 1500), "release")
        self.assertFalse(h.active)

    def test_reset_clears_active_and_timers(self) -> None:
        h = CutsceneHysteresis()
        h.update(-18.0, 0.0, -26.0, 500, 1500)
        h.update(-18.0, 500.0, -26.0, 500, 1500)
        self.assertTrue(h.active)
        h.reset()
        self.assertFalse(h.active)
        self.assertIsNone(h.update(-40.0, 1000.0, -26.0, 500, 1500))


if __name__ == "__main__":
    unittest.main()
