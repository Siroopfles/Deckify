import asyncio
import tempfile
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
    from py_modules.core import config as common
from py_modules.domains.playback import volume
from py_modules.features import dock

PACTL_SINKS_SAMPLE = """Sink #42
\tState: RUNNING
\tName: alsa_output.pci-0000_04_00.6.acp5x.HiFi__hw_acp5x_1__sink
\tDescription: Steam Deck Speakers
Sink #43
\tState: IDLE
\tName: deckify_eq_sink
\tDescription: Deckify Equalizer
Sink #44
\tState: IDLE
\tName: alsa_output.usb-FiiO_K7-00.analog-stereo
\tDescription: FiiO K7 USB DAC
Sink #45
\tState: SUSPENDED
\tName: alsa_output.pci-0000_04_00.1.hdmi-stereo
\tDescription: HDMI / DisplayPort
"""


class TestDockDefaultsAndParsing(unittest.TestCase):
    def test_default_settings_include_dock_keys(self):
        self.assertIs(common.DEFAULT_SETTINGS["dock_auto_switch_enabled"], False)
        self.assertEqual(common.DEFAULT_SETTINGS["dock_target_sink"], "auto")
        self.assertIs(common.DEFAULT_SETTINGS["dock_respect_bluetooth"], True)
        self.assertIs(common.DEFAULT_SETTINGS["dock_pause_on_undock"], False)
        self.assertIs(common.DEFAULT_SETTINGS["dock_toast_enabled"], True)

    def test_parse_pactl_sinks_detailed_excludes_eq_sink(self):
        sinks = dock.parse_pactl_sinks_detailed(
            PACTL_SINKS_SAMPLE,
            default_sink="alsa_output.pci-0000_04_00.6.acp5x.HiFi__hw_acp5x_1__sink",
        )
        names = [s["name"] for s in sinks]
        self.assertNotIn("deckify_eq_sink", names)
        self.assertEqual(len(sinks), 3)
        self.assertEqual(sinks[0]["description"], "Steam Deck Speakers")
        self.assertTrue(sinks[0]["is_default"])
        self.assertEqual(sinks[0]["kind"], "internal")
        self.assertEqual(sinks[1]["kind"], "usb")
        self.assertEqual(sinks[2]["kind"], "hdmi")


class TestDockTracerSlice(unittest.IsolatedAsyncioTestCase):
    async def test_volume_get_audio_sinks_returns_enriched_sinks(self):
        sample_sinks = dock.parse_pactl_sinks_detailed(
            PACTL_SINKS_SAMPLE,
            default_sink="alsa_output.pci-0000_04_00.6.acp5x.HiFi__hw_acp5x_1__sink",
        )
        with patch.object(
            volume,
            "_exec",
            new=AsyncMock(
                return_value=(
                    sample_sinks,
                    "alsa_output.pci-0000_04_00.6.acp5x.HiFi__hw_acp5x_1__sink",
                )
            ),
        ):
            res = await volume.get_audio_sinks()

        self.assertTrue(res["ok"])
        self.assertEqual(len(res["sinks"]), 3)
        self.assertEqual(
            res["sinks"][1],
            {
                "name": "alsa_output.usb-FiiO_K7-00.analog-stereo",
                "description": "FiiO K7 USB DAC",
                "is_default": False,
                "is_active": False,
            },
        )
        self.assertNotIn("deckify_eq_sink", [s["name"] for s in res["sinks"]])

    async def test_dock_usb_and_undock_restores_pre_dock_and_clock(self):
        plugin = SimpleNamespace(
            _settings={
                "dock_auto_switch_enabled": True,
                "dock_target_sink": "auto",
                "dock_respect_bluetooth": True,
                "dock_pause_on_undock": False,
                "dock_toast_enabled": True,
                "bit_perfect_clock": True,
            },
            _equalizer_manager=None,
            _poll_play_state="paused",
            control_playback=AsyncMock(),
        )
        switcher = dock.DockAudioSwitcher(plugin)

        internal_sink = {
            "name": "alsa_output.pci-0000_04_00.6.acp5x.HiFi__hw_acp5x_1__sink",
            "description": "Steam Deck Speakers",
            "is_default": True,
            "kind": "internal",
        }
        usb_sink = {
            "name": "alsa_output.usb-FiiO_K7-00.analog-stereo",
            "description": "FiiO K7 USB DAC",
            "is_default": False,
            "kind": "usb",
        }

        with (
            patch.object(
                dock,
                "_exec",
                new=AsyncMock(return_value=([internal_sink, usb_sink], internal_sink["name"])),
            ),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set_sink,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()) as m_clock,
            patch.object(dock.decky, "emit", new=AsyncMock()) as m_emit,
        ):
            await switcher.evaluate_now()

        m_set_sink.assert_awaited_once_with(usb_sink["name"], plugin=plugin, is_auto_dock=True)
        m_clock.assert_awaited_once_with(True)
        m_emit.assert_awaited_once_with(
            "dock_audio_switched",
            {
                "action": "docked",
                "sink": usb_sink["name"],
                "sink_label": "FiiO K7 USB DAC",
                "toast_enabled": True,
            },
        )
        self.assertEqual(switcher.get_status_dict()["status"], "docked")

        # Now undock (only internal sink remains)
        with (
            patch.object(
                dock,
                "_exec",
                new=AsyncMock(return_value=([internal_sink], internal_sink["name"])),
            ),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set_sink2,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()) as m_clock2,
            patch.object(dock.decky, "emit", new=AsyncMock()) as m_emit2,
        ):
            await switcher.evaluate_now()

        m_set_sink2.assert_awaited_once_with(internal_sink["name"], plugin=plugin, is_auto_dock=True)
        m_clock2.assert_awaited_once_with(False)
        m_emit2.assert_awaited_once_with(
            "dock_audio_switched",
            {
                "action": "undocked",
                "sink": internal_sink["name"],
                "sink_label": "Steam Deck Speakers",
                "toast_enabled": True,
            },
        )
        self.assertEqual(switcher.get_status_dict()["status"], "idle")

    async def test_undock_falls_back_to_default_sink_token_when_pre_dock_missing(self):
        plugin = SimpleNamespace(
            _settings={
                "dock_auto_switch_enabled": True,
                "dock_target_sink": "auto",
                "dock_toast_enabled": False,
                "bit_perfect_clock": True,
            },
            _equalizer_manager=None,
        )
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._docked_sink = "alsa_output.usb-FiiO_K7-00.analog-stereo"
        switcher._pre_dock_sink = "alsa_output.removed-device"

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([], ""))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set_sink,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()) as m_clock,
            patch.object(dock.decky, "emit", new=AsyncMock()) as m_emit,
        ):
            await switcher.evaluate_now()

        m_set_sink.assert_awaited_once_with("@DEFAULT_SINK@", plugin=plugin, is_auto_dock=True)
        m_clock.assert_awaited_once_with(False)
        m_emit.assert_awaited_once_with(
            "dock_audio_switched",
            {
                "action": "undocked",
                "sink": "@DEFAULT_SINK@",
                "sink_label": "@DEFAULT_SINK@",
                "toast_enabled": False,
            },
        )


class TestDockSwitcherBehavior(unittest.IsolatedAsyncioTestCase):
    def _make_plugin(self, **settings_overrides):
        settings = {
            "dock_auto_switch_enabled": True,
            "dock_target_sink": "auto",
            "dock_respect_bluetooth": True,
            "dock_pause_on_undock": False,
            "dock_toast_enabled": True,
            "bit_perfect_clock": True,
        }
        settings.update(settings_overrides)
        return SimpleNamespace(
            _settings=settings,
            _equalizer_manager=None,
            _poll_play_state="paused",
            control_playback=AsyncMock(),
        )

    @staticmethod
    def _sinks():
        return {
            "internal": {
                "name": "alsa_output.pci-0000_04_00.6.acp5x",
                "description": "Steam Deck Speakers",
                "is_default": True,
                "kind": "internal",
            },
            "hdmi": {
                "name": "alsa_output.pci-0000_04_00.1.hdmi-stereo",
                "description": "HDMI Audio",
                "is_default": False,
                "kind": "hdmi",
            },
            "usb": {
                "name": "alsa_output.usb-FiiO_K7-00.analog-stereo",
                "description": "FiiO K7",
                "is_default": False,
                "kind": "usb",
            },
            "bt": {
                "name": "bluez_output.AA_BB_CC.1",
                "description": "Sony WH-1000XM5",
                "is_default": True,
                "kind": "bluetooth",
            },
        }

    async def test_1_usb_dac_priority_over_hdmi_in_auto_mode(self):
        s = self._sinks()
        plugin = self._make_plugin(dock_target_sink="auto")
        switcher = dock.DockAudioSwitcher(plugin)

        with (
            patch.object(
                dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["hdmi"], s["usb"]], s["internal"]["name"]))
            ),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        m_set.assert_awaited_once_with(s["usb"]["name"], plugin=plugin, is_auto_dock=True)

    async def test_2_specific_target_sink_overrides_auto_priority(self):
        s = self._sinks()
        plugin = self._make_plugin(dock_target_sink=s["hdmi"]["name"])
        switcher = dock.DockAudioSwitcher(plugin)

        with (
            patch.object(
                dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["hdmi"], s["usb"]], s["internal"]["name"]))
            ),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        m_set.assert_awaited_once_with(s["hdmi"]["name"], plugin=plugin, is_auto_dock=True)

    async def test_3_bluetooth_precedence_and_disconnect_reeval(self):
        s = self._sinks()
        plugin = self._make_plugin(dock_respect_bluetooth=True)
        switcher = dock.DockAudioSwitcher(plugin)

        with (
            patch.object(
                dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["bt"], s["usb"]], s["bt"]["name"]))
            ),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        m_set.assert_not_awaited()
        self.assertEqual(switcher.get_status_dict()["status"], "bluetooth_held")

        # Bluetooth disconnects while USB dock remains connected
        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["usb"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set2,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        m_set2.assert_awaited_once_with(s["usb"]["name"], plugin=plugin, is_auto_dock=True)
        self.assertEqual(switcher.get_status_dict()["status"], "docked")

        # When dock_respect_bluetooth=False, docking overrides Bluetooth
        plugin2 = self._make_plugin(dock_respect_bluetooth=False)
        switcher2 = dock.DockAudioSwitcher(plugin2)
        with (
            patch.object(
                dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["bt"], s["usb"]], s["bt"]["name"]))
            ),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set3,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher2.evaluate_now()

        m_set3.assert_awaited_once_with(s["usb"]["name"], plugin=plugin2, is_auto_dock=True)

    async def test_4_manual_override_persists_until_undock_reconnect(self):
        s = self._sinks()
        plugin = self._make_plugin()
        switcher = dock.DockAudioSwitcher(plugin)

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["usb"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})),
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        switcher.on_manual_sink_selected(s["internal"]["name"])
        self.assertEqual(switcher.get_status_dict()["status"], "manual_override")
        self.assertTrue(switcher.get_status_dict()["manual_override"])

        # Re-evaluating while USB dock is still present must NOT snap back
        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["usb"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        m_set.assert_not_awaited()
        self.assertEqual(switcher.get_status_dict()["status"], "manual_override")

        # Undock clears manual override
        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})),
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        self.assertFalse(switcher.get_status_dict()["manual_override"])

        # Re-docking resumes auto-switching
        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["usb"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set2,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        m_set2.assert_awaited_once_with(s["usb"]["name"], plugin=plugin, is_auto_dock=True)

    async def test_5_pause_on_undock_respects_setting_and_play_state(self):
        s = self._sinks()
        plugin = self._make_plugin(dock_pause_on_undock=True)
        plugin._poll_play_state = "playing"
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._docked_sink = s["usb"]["name"]
        switcher._dock_session_sink = s["usb"]["name"]
        switcher._pre_dock_sink = s["internal"]["name"]

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})),
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        plugin.control_playback.assert_awaited_once_with("pause")

        # When dock_pause_on_undock is False, do not pause
        plugin2 = self._make_plugin(dock_pause_on_undock=False)
        plugin2._poll_play_state = "playing"
        switcher2 = dock.DockAudioSwitcher(plugin2)
        switcher2._docked_sink = s["usb"]["name"]
        switcher2._dock_session_sink = s["usb"]["name"]
        switcher2._pre_dock_sink = s["internal"]["name"]

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})),
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher2.evaluate_now()

        plugin2.control_playback.assert_not_awaited()

    async def test_6_eq_isolation_routes_via_eq_manager(self):
        s = self._sinks()
        eq_mgr = SimpleNamespace(
            is_active=True,
            _target_hardware_sink=s["internal"]["name"],
            on_sink_changed=AsyncMock(return_value={"ok": True}),
        )
        plugin = self._make_plugin()
        plugin._equalizer_manager = eq_mgr
        switcher = dock.DockAudioSwitcher(plugin)

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["usb"]], s["internal"]["name"]))),
            patch.object(volume, "_exec", new=AsyncMock()) as m_vol_exec,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        eq_mgr.on_sink_changed.assert_awaited_once_with(s["usb"]["name"])
        m_vol_exec.assert_not_awaited()
        self.assertEqual(switcher.get_status_dict()["pre_dock_sink"], s["internal"]["name"])

    async def test_7_disable_while_docked_restores_sink_and_clock(self):
        s = self._sinks()
        plugin = self._make_plugin()
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._docked_sink = s["usb"]["name"]
        switcher._dock_session_sink = s["usb"]["name"]
        switcher._pre_dock_sink = s["internal"]["name"]
        switcher._status = "docked"

        plugin._settings["dock_auto_switch_enabled"] = False
        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["usb"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()) as m_clock,
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.on_settings_changed("dock_auto_switch_enabled", False)

        m_set.assert_awaited_once_with(s["internal"]["name"], plugin=plugin, is_auto_dock=True)
        m_clock.assert_awaited_once_with(False)
        self.assertEqual(switcher.get_status_dict()["status"], "disabled")

    async def test_8_hotplug_debounce_coalesces_rapid_events(self):
        plugin = self._make_plugin()
        switcher = dock.DockAudioSwitcher(plugin)
        switcher.evaluate_now = AsyncMock()

        from conftest import FakeClock

        with patch.object(dock, "DOCK_HOTPLUG_DEBOUNCE_S", 0.05), FakeClock(auto_advance=False) as clock:
            switcher._schedule_debounced_evaluate()
            switcher._schedule_debounced_evaluate()
            switcher._schedule_debounced_evaluate()
            await asyncio.sleep(0)
            clock.advance(0.12)
            await asyncio.sleep(0)
            await asyncio.sleep(0)

        switcher.evaluate_now.assert_awaited_once()
        await switcher.stop()

    async def test_9_undock_preserves_clock_when_lossless_and_bit_perfect_enabled(self):
        s = self._sinks()
        plugin = self._make_plugin(audio_quality="lossless", bit_perfect_clock=True)
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._docked_sink = s["usb"]["name"]
        switcher._dock_session_sink = s["usb"]["name"]
        switcher._pre_dock_sink = s["internal"]["name"]
        switcher._status = "docked"

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()) as m_clock,
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        m_set.assert_awaited_once_with(s["internal"]["name"], plugin=plugin, is_auto_dock=True)
        m_clock.assert_not_awaited()
        self.assertEqual(switcher.get_status_dict()["status"], "idle")

    async def test_10_undock_resets_clock_when_lossless_and_bit_perfect_disabled(self):
        s = self._sinks()
        plugin = self._make_plugin(audio_quality="lossless", bit_perfect_clock=False)
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._docked_sink = s["usb"]["name"]
        switcher._dock_session_sink = s["usb"]["name"]
        switcher._pre_dock_sink = s["internal"]["name"]
        switcher._status = "docked"

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()) as m_clock,
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        m_set.assert_awaited_once_with(s["internal"]["name"], plugin=plugin, is_auto_dock=True)
        m_clock.assert_awaited_once_with(False)

    async def test_11_undock_resets_clock_when_not_lossless(self):
        s = self._sinks()
        plugin = self._make_plugin(audio_quality="very_high", bit_perfect_clock=True)
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._docked_sink = s["usb"]["name"]
        switcher._dock_session_sink = s["usb"]["name"]
        switcher._pre_dock_sink = s["internal"]["name"]
        switcher._status = "docked"

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()) as m_clock,
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        m_set.assert_awaited_once_with(s["internal"]["name"], plugin=plugin, is_auto_dock=True)
        m_clock.assert_awaited_once_with(False)

    async def test_12_disable_while_docked_preserves_clock_when_lossless_and_bit_perfect_enabled(self):
        s = self._sinks()
        plugin = self._make_plugin(audio_quality="lossless", bit_perfect_clock=True)
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._docked_sink = s["usb"]["name"]
        switcher._dock_session_sink = s["usb"]["name"]
        switcher._pre_dock_sink = s["internal"]["name"]
        switcher._status = "docked"

        plugin._settings["dock_auto_switch_enabled"] = False
        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([s["internal"], s["usb"]], s["internal"]["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set,
            patch.object(volume, "configure_pipewire_clock", new=AsyncMock()) as m_clock,
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.on_settings_changed("dock_auto_switch_enabled", False)

        m_set.assert_awaited_once_with(s["internal"]["name"], plugin=plugin, is_auto_dock=True)
        m_clock.assert_not_awaited()
        self.assertEqual(switcher.get_status_dict()["status"], "disabled")


import main  # noqa: E402  (decky stub: tests/conftest.py)


class TestMainDockIntegration(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.plugin = main.Plugin()
        self.plugin._token_refresh_lock = asyncio.Lock()
        self.plugin._settings = dict(common.DEFAULT_SETTINGS)
        self.plugin._dock_switcher = MagicMock()
        self.plugin._dock_switcher.get_status_dict = MagicMock(
            return_value={
                "status": "idle",
                "active_sink": None,
                "active_sink_label": "",
                "pre_dock_sink": None,
                "manual_override": False,
            }
        )
        self.plugin._dock_switcher.on_settings_changed = AsyncMock()
        self.plugin._dock_switcher.stop = AsyncMock()

    async def test_get_status_exposes_dock_status_and_public_keys(self):
        with (
            patch.object(self.plugin, "_is_librespot_running", return_value=False),
            patch.object(self.plugin, "_is_spotify_client_running", return_value=False),
        ):
            status = await self.plugin.get_status()

        self.assertIn("dock_status", status)
        self.assertEqual(status["dock_status"]["status"], "idle")
        for key in (
            "dock_auto_switch_enabled",
            "dock_target_sink",
            "dock_respect_bluetooth",
            "dock_pause_on_undock",
            "dock_toast_enabled",
        ):
            self.assertIn(key, status["settings"])

    async def test_set_setting_validates_dock_target_sink_and_booleans(self):
        with (
            patch.object(main, "_save_settings"),
            patch.object(main.decky, "emit", new_callable=AsyncMock),
        ):
            bad_dash = await self.plugin.set_setting("dock_target_sink", "-bad-flag")
            self.assertFalse(bad_dash["ok"])

            bad_ctrl = await self.plugin.set_setting("dock_target_sink", "sink\nname")
            self.assertFalse(bad_ctrl["ok"])

            bad_type = await self.plugin.set_setting("dock_target_sink", 123)
            self.assertFalse(bad_type["ok"])

            empty_res = await self.plugin.set_setting("dock_target_sink", "   ")
            self.assertTrue(empty_res["ok"])
            self.assertEqual(self.plugin._settings["dock_target_sink"], "auto")
            self.plugin._dock_switcher.on_settings_changed.assert_awaited_with("dock_target_sink", "auto")

            bool_res = await self.plugin.set_setting("dock_auto_switch_enabled", 1)
            self.assertTrue(bool_res["ok"])
            self.assertIs(self.plugin._settings["dock_auto_switch_enabled"], True)
            self.plugin._dock_switcher.on_settings_changed.assert_awaited_with("dock_auto_switch_enabled", True)

    async def test_unload_stops_dock_switcher(self):
        self.plugin._sleep_timer_task = None
        self.plugin._suspend_monitor = None
        self.plugin._voice_detector = None
        self.plugin._volume_fader = None
        self.plugin._soundtrack_manager = None
        self.plugin._equalizer_manager = None
        with (
            patch.object(self.plugin, "_stop_monitor", new=AsyncMock()),
            patch.object(self.plugin, "_kill_librespot", new=AsyncMock()),
            patch.object(self.plugin, "_kill_spotify_client", new=AsyncMock()),
            patch.object(self.plugin, "_stop_oauth_server", new=AsyncMock()),
            patch.object(self.plugin, "_stop_api_poll", new=AsyncMock()),
        ):
            dock_mock = self.plugin._dock_switcher
            await self.plugin._unload()

        dock_mock.stop.assert_awaited_once()
        self.assertIsNone(self.plugin._dock_switcher)


class TestSinkLossAndWatchdog(unittest.IsolatedAsyncioTestCase):
    def _make_plugin(self, **settings_overrides):
        settings = {
            "dock_auto_switch_enabled": False,
            "dock_target_sink": "auto",
            "dock_respect_bluetooth": True,
            "dock_pause_on_undock": False,
            "dock_toast_enabled": True,
            "auto_pause_on_sink_loss": True,
            "bit_perfect_clock": False,
        }
        settings.update(settings_overrides)
        return SimpleNamespace(
            _settings=settings,
            _equalizer_manager=None,
            _poll_play_state="playing",
            control_playback=AsyncMock(),
        )

    async def test_1_sink_loss_auto_pauses_and_emits_event(self):
        plugin = self._make_plugin(auto_pause_on_sink_loss=True)
        switcher = dock.DockAudioSwitcher(plugin)
        bt_sink = {
            "name": "bluez_output.AA_BB_CC.1",
            "description": "Sony WH-1000XM5",
            "is_default": True,
            "kind": "bluetooth",
        }
        internal_sink = {
            "name": "alsa_output.pci-0000_04_00.6.acp5x",
            "description": "Steam Deck Speakers",
            "is_default": False,
            "kind": "internal",
        }

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([internal_sink, bt_sink], bt_sink["name"]))),
            patch.object(dock.decky, "emit", new=AsyncMock()) as m_emit,
        ):
            await switcher.evaluate_now()
        m_emit.assert_not_awaited()

        # Bluetooth sink disappears mid-track while playing
        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([internal_sink], internal_sink["name"]))),
            patch.object(dock.decky, "emit", new=AsyncMock()) as m_emit2,
        ):
            await switcher.evaluate_now()

        plugin.control_playback.assert_awaited_once_with("pause")
        m_emit2.assert_awaited_once_with(
            "audio_sink_event",
            {
                "type": "disconnected",
                "sink": bt_sink["name"],
                "message": "Audio output disconnected — paused",
            },
        )

    async def test_2_sink_loss_does_not_pause_when_disabled(self):
        plugin = self._make_plugin(auto_pause_on_sink_loss=False)
        switcher = dock.DockAudioSwitcher(plugin)
        usb_sink = {
            "name": "alsa_output.usb-FiiO_K7-00.analog-stereo",
            "description": "FiiO K7 USB DAC",
            "is_default": True,
            "kind": "usb",
        }
        internal_sink = {
            "name": "alsa_output.pci-0000_04_00.6.acp5x",
            "description": "Steam Deck Speakers",
            "is_default": False,
            "kind": "internal",
        }

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([internal_sink, usb_sink], usb_sink["name"]))),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([internal_sink], internal_sink["name"]))),
            patch.object(dock.decky, "emit", new=AsyncMock()) as m_emit2,
        ):
            await switcher.evaluate_now()

        plugin.control_playback.assert_not_awaited()
        m_emit2.assert_not_awaited()

    async def test_3_reconnect_binds_in_paused_state_without_auto_resume(self):
        plugin = self._make_plugin()
        plugin._poll_play_state = "paused"
        switcher = dock.DockAudioSwitcher(plugin)
        internal_sink = {
            "name": "alsa_output.pci-0000_04_00.6.acp5x",
            "description": "Steam Deck Speakers",
            "is_default": True,
            "kind": "internal",
        }
        bt_sink = {
            "name": "bluez_output.AA_BB_CC.1",
            "description": "Sony WH-1000XM5",
            "is_default": False,
            "kind": "bluetooth",
        }

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([internal_sink], internal_sink["name"]))),
            patch.object(dock.decky, "emit", new=AsyncMock()),
        ):
            await switcher.evaluate_now()

        with (
            patch.object(dock, "_exec", new=AsyncMock(return_value=([internal_sink, bt_sink], internal_sink["name"]))),
            patch.object(volume, "set_audio_sink", new=AsyncMock(return_value={"ok": True})) as m_set_sink,
            patch.object(dock.decky, "emit", new=AsyncMock()) as m_emit2,
        ):
            await switcher.evaluate_now()

        m_set_sink.assert_awaited_once_with(bt_sink["name"], plugin=plugin, is_auto_dock=True)
        plugin.control_playback.assert_not_awaited()
        m_emit2.assert_awaited_once_with(
            "audio_sink_event",
            {
                "type": "connected",
                "sink": bt_sink["name"],
                "sink_name": "Sony WH-1000XM5",
                "message": "Audio output connected (Sony WH-1000XM5) — press Play to resume",
            },
        )

    async def test_4_pactl_subscribe_watchdog_restarts_with_backoff_and_strips_ld_library_path(self):
        plugin = self._make_plugin()
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._running = True

        captured_envs: list[dict] = []
        sleep_calls: list[float] = []
        spawn_count = 0

        class _FakeStdout:
            async def readline(self):
                return b""

        class _FakeProc:
            def __init__(self):
                self.stdout = _FakeStdout()

            async def wait(self):
                return 1

            def terminate(self):
                pass

        async def _fake_exec(*cmd, **kwargs):
            nonlocal spawn_count
            spawn_count += 1
            captured_envs.append(dict(kwargs.get("env", {})))
            if spawn_count >= 3:
                switcher._running = False
            return _FakeProc()

        async def _fake_sleep(delay):
            sleep_calls.append(delay)

        with (
            patch.object(dock.shutil, "which", return_value="/usr/bin/pactl"),
            patch.object(
                dock,
                "_build_deck_command",
                return_value=(["pactl", "subscribe"], {"LD_LIBRARY_PATH": "/bad", "PATH": "/usr/bin"}),
            ),
            patch.object(dock.asyncio, "create_subprocess_exec", side_effect=_fake_exec),
            patch.object(dock.asyncio, "sleep", side_effect=_fake_sleep),
        ):
            await switcher._monitor_loop()

        self.assertEqual(spawn_count, 3)
        for env in captured_envs:
            self.assertNotIn("LD_LIBRARY_PATH", env)
        self.assertEqual(len(sleep_calls), 2)
        self.assertGreater(sleep_calls[1], sleep_calls[0])


class TestDockTvModeHook(unittest.IsolatedAsyncioTestCase):
    async def test_on_tv_mode_changed_records_state_and_evaluates_only_when_running(self):
        plugin = SimpleNamespace(_settings={}, _equalizer_manager=None)
        switcher = dock.DockAudioSwitcher(plugin)
        self.assertFalse(switcher._tv_mode_active)

        with patch.object(switcher, "evaluate_now", new=AsyncMock()) as m_eval:
            await switcher.on_tv_mode_changed(True)
            self.assertTrue(switcher._tv_mode_active)
            m_eval.assert_not_awaited()

            switcher._running = True
            await switcher.on_tv_mode_changed(False)
            self.assertFalse(switcher._tv_mode_active)
            m_eval.assert_awaited_once()

    async def test_on_tv_mode_changed_swallows_evaluate_now_exception(self):
        plugin = SimpleNamespace(_settings={}, _equalizer_manager=None)
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._running = True

        with patch.object(switcher, "evaluate_now", new=AsyncMock(side_effect=RuntimeError("pactl failed"))):
            await switcher.on_tv_mode_changed(True)

        self.assertTrue(switcher._tv_mode_active)


class TestDockWatchdogRecovery(unittest.IsolatedAsyncioTestCase):
    async def test_monitor_loop_resets_running_on_early_exit(self):
        plugin = SimpleNamespace(_settings={}, _equalizer_manager=None)
        switcher = dock.DockAudioSwitcher(plugin)
        switcher._running = True

        with patch.object(dock.shutil, "which", return_value=None):
            await switcher._monitor_loop()

        self.assertFalse(switcher._running)

    async def test_start_restarts_when_monitor_task_done(self):
        plugin = SimpleNamespace(_settings={}, _equalizer_manager=None)
        switcher = dock.DockAudioSwitcher(plugin)
        done_task = asyncio.create_task(asyncio.sleep(0))
        await done_task
        switcher._running = True
        switcher._monitor_task = done_task

        with patch.object(switcher, "_monitor_loop", new=AsyncMock()):
            switcher.start()
            new_task = switcher._monitor_task
            self.assertIsNotNone(new_task)
            self.assertIsNot(new_task, done_task)
            await new_task

    async def test_watchdog_restarts_dock_switcher_synchronously(self):
        plugin = main.Plugin()
        plugin._settings = {"dock_auto_switch_enabled": True}
        done_task = MagicMock()
        done_task.done.return_value = True
        dock_sw = MagicMock()
        dock_sw._monitor_task = done_task
        dock_sw.start = MagicMock(return_value=None)
        plugin._dock_switcher = dock_sw
        plugin._suspend_monitor = None
        plugin._event_server = None

        sleep_calls = 0

        async def _fake_sleep(_secs):
            nonlocal sleep_calls
            sleep_calls += 1
            if sleep_calls == 1:
                return None
            raise asyncio.CancelledError()

        with (
            patch.object(main.asyncio, "sleep", side_effect=_fake_sleep),
            patch.object(main.decky.logger, "warning") as m_warn,
        ):
            await plugin._periodic_watchdog()

        dock_sw.start.assert_called_once_with()
        m_warn.assert_not_called()
