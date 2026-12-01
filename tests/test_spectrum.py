import asyncio
import math
import os
import struct
import tempfile
import time
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

with patch.dict(
    "sys.modules",
    {
        "decky": SimpleNamespace(
            DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_DIR=tempfile.gettempdir(),
            DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
            logger=MagicMock(),
            emit=AsyncMock(),
        )
    },
):
    from py_modules import common, spectrum


def _make_sine_pcm(freq_hz: float, amplitude: float = 0.8) -> bytes:
    samples = [
        int(max(-32767, min(32767, amplitude * 32767.0 * math.sin(2.0 * math.pi * freq_hz * i / spectrum.SAMPLE_RATE))))
        for i in range(spectrum.FFT_SIZE)
    ]
    return struct.pack(f"<{spectrum.FFT_SIZE}h", *samples)


def _make_plugin(
    *,
    play_state: str = "playing",
    tv_visualizer_enabled: bool = True,
    animations_suspended: bool = False,
    librespot_pid: int | None = 4242,
):
    return SimpleNamespace(
        _settings={
            "tv_visualizer_enabled": tv_visualizer_enabled,
            "tv_auto_activate_mode": "off",
            "tv_visualizer_style": "left_bars",
            "tv_burnin_guard_enabled": False,
        },
        _poll_play_state=play_state,
        _power_governor=SimpleNamespace(_animations_suspended=animations_suspended),
        _process=SimpleNamespace(pid=librespot_pid) if librespot_pid else None,
        _spotify_client_process=None,
    )


class TestCompute16Bands(unittest.TestCase):
    def test_silence_returns_zero_bands(self):
        silence = b"\x00" * (spectrum.FFT_SIZE * 2)
        bands = spectrum.compute_16_bands(silence)
        self.assertEqual(len(bands), 16)
        self.assertEqual(bands, [0.0] * 16)

    def test_short_buffer_returns_zero_bands(self):
        self.assertEqual(spectrum.compute_16_bands(b"\x00\x01" * 10), [0.0] * 16)

    def test_sine_440hz_peaks_in_low_mid_band(self):
        pcm = _make_sine_pcm(440.0)
        bands = spectrum.compute_16_bands(pcm)
        self.assertEqual(len(bands), 16)
        peak_idx = bands.index(max(bands))
        self.assertGreater(bands[peak_idx], 0.7)
        self.assertLessEqual(peak_idx, 8)
        self.assertLess(bands[15], 0.2)

    def test_sine_4000hz_peaks_in_high_band(self):
        pcm = _make_sine_pcm(4000.0)
        bands = spectrum.compute_16_bands(pcm)
        self.assertEqual(len(bands), 16)
        peak_idx = bands.index(max(bands))
        self.assertGreater(bands[peak_idx], 0.7)
        self.assertGreaterEqual(peak_idx, 11)
        self.assertLess(bands[0], 0.2)


class TestSpectrumAnalyzerLifecycle(unittest.IsolatedAsyncioTestCase):
    async def test_gating_reasons_paused_eco_closed(self):
        emitted: list[tuple[str, dict]] = []

        def _capture_emit(event: str, payload: dict):
            emitted.append((event, payload))

        plugin = _make_plugin(play_state="paused")
        analyzer = spectrum.SpectrumAnalyzer(plugin)

        with patch.object(spectrum.decky, "emit", new=MagicMock(side_effect=_capture_emit)):
            await analyzer.set_tv_open(True)
            self.assertEqual(emitted[-1][1]["reason"], "paused")
            self.assertFalse(emitted[-1][1]["active"])
            self.assertEqual(emitted[-1][1]["bands"], [0.0] * 16)

            plugin._poll_play_state = "playing"
            plugin._power_governor._animations_suspended = True
            await analyzer.evaluate_state()
            self.assertEqual(emitted[-1][1]["reason"], "eco_mode")
            self.assertFalse(emitted[-1][1]["active"])

            plugin._power_governor._animations_suspended = False
            plugin._settings["tv_visualizer_enabled"] = False
            await analyzer.evaluate_state()
            self.assertEqual(emitted[-1][1]["reason"], "closed")

            plugin._settings["tv_visualizer_enabled"] = True
            await analyzer.set_tv_open(False)
            self.assertEqual(emitted[-1][1]["reason"], "closed")

    async def test_parec_unavailable_emits_reason(self):
        emitted: list[tuple[str, dict]] = []
        plugin = _make_plugin(play_state="playing")
        analyzer = spectrum.SpectrumAnalyzer(plugin)

        with (
            patch.object(spectrum.decky, "emit", side_effect=lambda e, p: emitted.append((e, p))),
            patch.object(spectrum.shutil, "which", return_value=None),
        ):
            await analyzer.set_tv_open(True)
            await asyncio.sleep(0.02)
            await analyzer.stop(reason="closed")

        reasons = [p["reason"] for _, p in emitted]
        self.assertIn("parec_unavailable", reasons)

    async def test_remote_device_when_only_steamwebhelper_or_no_sink(self):
        emitted: list[tuple[str, dict]] = []
        plugin = _make_plugin(play_state="playing", librespot_pid=9999)
        analyzer = spectrum.SpectrumAnalyzer(plugin)

        pactl_steam_only = """
Sink Input #12
    Properties:
        application.name = "Chromium"
        application.process.binary = "steamwebhelper"
        application.process.id = "1234"
"""
        with (
            patch.object(spectrum.decky, "emit", side_effect=lambda e, p: emitted.append((e, p))),
            patch.object(spectrum.shutil, "which", return_value="/usr/bin/parec"),
            patch.object(spectrum, "_get_pactl_sink_inputs_stdout", AsyncMock(return_value=pactl_steam_only)),
        ):
            await analyzer.set_tv_open(True)
            await asyncio.sleep(0.03)
            await analyzer.stop(reason="closed")

        reasons = [p["reason"] for _, p in emitted]
        self.assertIn("remote_device", reasons)

    async def test_stream_isolation_ld_library_path_stripped_and_digit_validated(self):
        plugin = _make_plugin(play_state="playing", librespot_pid=4242)
        analyzer = spectrum.SpectrumAnalyzer(plugin)
        spawn_calls: list[tuple[tuple, dict]] = []

        pcm_frame = _make_sine_pcm(440.0)
        fake_stdout = MagicMock()
        fake_stdout.readexactly = AsyncMock(side_effect=[pcm_frame, asyncio.IncompleteReadError(b"", 2048)])

        fake_proc = MagicMock()
        fake_proc.returncode = None
        fake_proc.stdout = fake_stdout
        fake_proc.terminate = MagicMock()
        fake_proc.kill = MagicMock()
        fake_proc.wait = AsyncMock(return_value=0)

        async def _fake_exec(*cmd, **kwargs):
            spawn_calls.append((cmd, kwargs))
            return fake_proc

        pactl_mixed = """
Sink Input #10
    Properties:
        application.name = "Chromium"
        application.process.binary = "steamwebhelper"
        application.process.id = "100"
Sink Input #77
    Properties:
        application.name = "librespot"
        application.process.id = "4242"
"""
        emitted: list[tuple[str, dict]] = []
        with (
            patch.dict(os.environ, {"LD_LIBRARY_PATH": "/tmp/decky-libs"}, clear=False),
            patch.object(spectrum.decky, "emit", side_effect=lambda e, p: emitted.append((e, p))),
            patch.object(spectrum.shutil, "which", return_value="/usr/bin/parec"),
            patch.object(spectrum, "_get_pactl_sink_inputs_stdout", AsyncMock(return_value=pactl_mixed)),
            patch.object(spectrum.asyncio, "create_subprocess_exec", side_effect=_fake_exec),
        ):
            await analyzer.set_tv_open(True)
            await asyncio.sleep(0.03)
            await analyzer.stop(reason="closed")

        self.assertGreaterEqual(len(spawn_calls), 1)
        cmd, kwargs = spawn_calls[0]
        self.assertIn("parec", cmd)
        self.assertIn("--monitor-stream=77", cmd)
        self.assertNotIn("--monitor-stream=10", cmd)
        self.assertNotIn("LD_LIBRARY_PATH", kwargs.get("env", {}))
        self.assertTrue(any(p.get("active") is True and p.get("reason") == "playing" for _, p in emitted))

    async def test_rejects_non_digit_sink_input_id(self):
        plugin = _make_plugin(play_state="playing", librespot_pid=4242)
        analyzer = spectrum.SpectrumAnalyzer(plugin)
        exec_mock = AsyncMock()

        with (
            patch.object(spectrum.decky, "emit", MagicMock()),
            patch.object(spectrum.shutil, "which", return_value="/usr/bin/parec"),
            patch.object(spectrum, "_get_pactl_sink_inputs_stdout", AsyncMock(return_value="")),
            patch.object(spectrum, "resolve_spotify_sink_input_ids", return_value=["77;rm -rf /"]),
            patch.object(spectrum.asyncio, "create_subprocess_exec", exec_mock),
        ):
            await analyzer.set_tv_open(True)
            await asyncio.sleep(0.03)
            await analyzer.stop(reason="closed")

        exec_mock.assert_not_called()

    async def test_stop_terminates_parec_within_100ms_on_sigterm_hang(self):
        plugin = _make_plugin(play_state="playing")
        analyzer = spectrum.SpectrumAnalyzer(plugin)

        killed = False

        async def _hanging_wait():
            if not killed:
                await asyncio.sleep(1.0)
            return -9

        fake_proc = MagicMock()
        fake_proc.returncode = None
        fake_proc.terminate = MagicMock()

        def _mark_kill():
            nonlocal killed
            killed = True

        fake_proc.kill = MagicMock(side_effect=_mark_kill)
        fake_proc.wait = AsyncMock(side_effect=_hanging_wait)

        analyzer._proc = fake_proc
        t0 = time.monotonic()
        with patch.object(spectrum.decky, "emit", MagicMock()):
            await analyzer.stop(reason="closed")
        elapsed = time.monotonic() - t0

        fake_proc.terminate.assert_called_once()
        fake_proc.kill.assert_called_once()
        self.assertLess(elapsed, 0.10)


if __name__ == "__main__":
    unittest.main()
