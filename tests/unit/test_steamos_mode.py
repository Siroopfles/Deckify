import os
import tempfile
import unittest

from py_modules.integrations.steam.mode import (
    SteamOSModeDetector,
    SteamOSModeSnapshot,
    detect_steamos_mode,
    get_mode_adaptation,
    probe_drm_connected,
)


def _create_drm_connector(root: str, name: str, status: str) -> str:
    connector_dir = os.path.join(root, name)
    os.makedirs(connector_dir, exist_ok=True)
    status_path = os.path.join(connector_dir, "status")
    with open(status_path, "w", encoding="utf-8") as f:
        f.write(f"{status}\n")
    return status_path


class TestSteamOSMode(unittest.TestCase):
    def test_detects_gamepadui_from_xdg_desktop(self):
        with tempfile.TemporaryDirectory() as drm_root:
            _create_drm_connector(drm_root, "card0-eDP-1", "connected")
            mode = detect_steamos_mode(
                env={"XDG_CURRENT_DESKTOP": "gamescope"},
                drm_root=drm_root,
                has_battery=True,
            )
            self.assertEqual(mode, "gamepadui")

    def test_detects_gamepadui_from_gamescope_wayland_display(self):
        with tempfile.TemporaryDirectory() as drm_root:
            _create_drm_connector(drm_root, "card0-HDMI-A-1", "connected")
            mode = detect_steamos_mode(
                env={"GAMESCOPE_WAYLAND_DISPLAY": "gamescope-0"},
                drm_root=drm_root,
                has_battery=False,
            )
            self.assertEqual(mode, "gamepadui")

    def test_detects_desktop_for_kde_and_plasma(self):
        with tempfile.TemporaryDirectory() as drm_root:
            _create_drm_connector(drm_root, "card0-DP-1", "connected")
            self.assertEqual(
                detect_steamos_mode(
                    env={"XDG_CURRENT_DESKTOP": "KDE", "WAYLAND_DISPLAY": "wayland-0"},
                    drm_root=drm_root,
                    has_battery=True,
                ),
                "desktop",
            )
            self.assertEqual(
                detect_steamos_mode(
                    env={"XDG_CURRENT_DESKTOP": "plasma", "DISPLAY": ":0"},
                    drm_root=drm_root,
                    has_battery=False,
                ),
                "desktop",
            )

    def test_detects_headless_when_steam_machine_has_no_connected_drm(self):
        with tempfile.TemporaryDirectory() as drm_root:
            _create_drm_connector(drm_root, "card0-HDMI-A-1", "disconnected")
            _create_drm_connector(drm_root, "card0-DP-1", "disconnected")
            mode = detect_steamos_mode(
                env={"GAMESCOPE_WAYLAND_DISPLAY": "gamescope-0", "DISPLAY": ":0"},
                drm_root=drm_root,
                has_battery=False,
            )
            self.assertEqual(mode, "headless")

    def test_detects_headless_when_display_env_vars_missing(self):
        with tempfile.TemporaryDirectory() as drm_root:
            mode = detect_steamos_mode(env={}, drm_root=drm_root, has_battery=False)
            self.assertEqual(mode, "headless")

    def test_mode_adaptation_keeps_audio_daemon_active_in_headless(self):
        gamepad = get_mode_adaptation("gamepadui")
        self.assertTrue(gamepad["overlay_active"])
        self.assertTrue(gamepad["cdp_polling_active"])
        self.assertTrue(gamepad["chords_default_active"])
        self.assertTrue(gamepad["audio_daemon_active"])

        desktop = get_mode_adaptation("desktop")
        self.assertFalse(desktop["overlay_active"])
        self.assertFalse(desktop["cdp_polling_active"])
        self.assertFalse(desktop["chords_default_active"])
        self.assertTrue(desktop["audio_daemon_active"])

        headless = get_mode_adaptation("headless")
        self.assertEqual(headless["mode"], "headless")
        self.assertFalse(headless["overlay_active"])
        self.assertFalse(headless["cdp_polling_active"])
        self.assertFalse(headless["chords_default_active"])
        self.assertTrue(headless["audio_daemon_active"])

    def test_detector_class_and_snapshot(self):
        with tempfile.TemporaryDirectory() as drm_root:
            _create_drm_connector(drm_root, "card0-HDMI-A-1", "disconnected")
            detector = SteamOSModeDetector(drm_root=drm_root, has_battery=False)
            snap = detector.snapshot(env={"XDG_CURRENT_DESKTOP": "KDE"})
            self.assertIsInstance(snap, SteamOSModeSnapshot)
            self.assertEqual(snap.mode, "headless")
            self.assertFalse(snap.drm_connected)
            self.assertFalse(snap.has_battery)
            self.assertTrue(snap.audio_daemon_active)
            self.assertFalse(snap.overlay_active)
            self.assertEqual(detector.get_adaptation(env={})["mode"], "headless")

    def test_probe_drm_ignores_symlinked_status_file(self):
        with tempfile.TemporaryDirectory() as drm_root:
            secret = os.path.join(drm_root, "secret.txt")
            with open(secret, "w", encoding="utf-8") as f:
                f.write("connected\n")
            connector_dir = os.path.join(drm_root, "card0-HDMI-A-1")
            os.makedirs(connector_dir, exist_ok=True)
            status_link = os.path.join(connector_dir, "status")
            try:
                os.symlink(secret, status_link)
            except OSError:
                self.skipTest("symlinks not supported on this filesystem")
            self.assertIsNone(probe_drm_connected(drm_root))
