"""Unit tests for OLED Pocket Mode backlight controller (ECO-03)."""

import json
import os
import stat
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
    from py_modules.features import pocket_mode


def _make_backlight(root: str, name: str = "amdgpu_bl0", brightness: int = 400, max_brightness: int = 1000) -> str:
    bdir = os.path.join(root, name)
    os.makedirs(bdir, exist_ok=True)
    with open(os.path.join(bdir, "brightness"), "w", encoding="utf-8") as f:
        f.write(f"{brightness}\n")
    with open(os.path.join(bdir, "max_brightness"), "w", encoding="utf-8") as f:
        f.write(f"{max_brightness}\n")
    return bdir


def _read_int(path: str) -> int:
    with open(path, encoding="utf-8") as f:
        return int(f.read().strip())


class TestPocketModeService(unittest.TestCase):
    def test_detect_backlight_dir_finds_valid_entry(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "invalid_empty"))
            expected = _make_backlight(tmp, "amdgpu_bl0", brightness=500, max_brightness=1000)
            svc = pocket_mode.PocketModeService(
                snapshot_path=os.path.join(tmp, "snap.json"),
                backlight_root=tmp,
            )
            self.assertEqual(svc.detect_backlight_dir(), expected)

    def test_enter_writes_snapshot_before_dimming_and_exit_restores(self):
        with tempfile.TemporaryDirectory() as tmp:
            bl_root = os.path.join(tmp, "backlight")
            bdir = _make_backlight(bl_root, "amdgpu_bl0", brightness=650, max_brightness=1000)
            snap_path = os.path.join(tmp, pocket_mode.SNAPSHOT_FILENAME)

            svc = pocket_mode.PocketModeService(snapshot_path=snap_path, backlight_root=bl_root)

            observed_during_dim: dict[str, int | bool | None] = {}
            orig_apply = svc._apply_brightness

            def spy_apply(target_dir, value):
                with open(snap_path, encoding="utf-8") as f:
                    snap_now = json.load(f)
                observed_during_dim["active"] = snap_now.get("active")
                observed_during_dim["previous_brightness"] = snap_now.get("previous_brightness")
                return orig_apply(target_dir, value)

            svc._apply_brightness = spy_apply

            enter_res = svc.enter(dim_percent=2.0)
            self.assertTrue(enter_res["ok"])
            self.assertTrue(enter_res["active"])
            self.assertTrue(enter_res["backlight_controlled"])
            self.assertEqual(enter_res["previous_brightness"], 650)
            self.assertEqual(enter_res["target_brightness"], 20)
            self.assertEqual(observed_during_dim, {"active": True, "previous_brightness": 650})
            self.assertEqual(_read_int(os.path.join(bdir, "brightness")), 20)

            if os.name != "nt":
                mode = stat.S_IMODE(os.stat(snap_path).st_mode)
                self.assertEqual(mode, 0o600)

            exit_res = svc.exit()
            self.assertTrue(exit_res["ok"])
            self.assertFalse(exit_res["active"])
            self.assertTrue(exit_res["restored"])
            self.assertEqual(exit_res["previous_brightness"], 650)
            self.assertEqual(_read_int(os.path.join(bdir, "brightness")), 650)

            status = svc.get_status()
            self.assertFalse(status["active"])

    def test_double_enter_is_idempotent_and_preserves_original_brightness(self):
        with tempfile.TemporaryDirectory() as tmp:
            bl_root = os.path.join(tmp, "backlight")
            bdir = _make_backlight(bl_root, "amdgpu_bl0", brightness=777, max_brightness=1000)
            snap_path = os.path.join(tmp, pocket_mode.SNAPSHOT_FILENAME)

            svc = pocket_mode.PocketModeService(snapshot_path=snap_path, backlight_root=bl_root)
            first = svc.enter(dim_percent=2.0)
            self.assertEqual(first["previous_brightness"], 777)
            self.assertEqual(_read_int(os.path.join(bdir, "brightness")), 20)

            second = svc.enter(dim_percent=5.0)
            self.assertEqual(second["previous_brightness"], 777)
            self.assertEqual(_read_int(os.path.join(bdir, "brightness")), 20)

            svc.exit()
            self.assertEqual(_read_int(os.path.join(bdir, "brightness")), 777)

    def test_restore_if_stale_recovers_after_simulated_crash(self):
        with tempfile.TemporaryDirectory() as tmp:
            bl_root = os.path.join(tmp, "backlight")
            bdir = _make_backlight(bl_root, "amdgpu_bl0", brightness=20, max_brightness=1000)
            snap_path = os.path.join(tmp, pocket_mode.SNAPSHOT_FILENAME)

            with open(snap_path, "w", encoding="utf-8") as f:
                json.dump(
                    {
                        "active": True,
                        "backlight_dir": bdir,
                        "previous_brightness": 820,
                        "max_brightness": 1000,
                        "target_brightness": 20,
                        "backlight_controlled": True,
                    },
                    f,
                )

            svc = pocket_mode.PocketModeService(snapshot_path=snap_path, backlight_root=bl_root)
            res = svc.restore_if_stale()
            self.assertTrue(res["ok"])
            self.assertTrue(res["restored"])
            self.assertEqual(res["previous_brightness"], 820)
            self.assertEqual(_read_int(os.path.join(bdir, "brightness")), 820)
            self.assertFalse(svc.get_status()["active"])

    def test_auto_triggered_blocked_when_game_running_or_docked(self):
        with tempfile.TemporaryDirectory() as tmp:
            bl_root = os.path.join(tmp, "backlight")
            bdir = _make_backlight(bl_root, "amdgpu_bl0", brightness=500, max_brightness=1000)
            snap_path = os.path.join(tmp, pocket_mode.SNAPSHOT_FILENAME)
            svc = pocket_mode.PocketModeService(snapshot_path=snap_path, backlight_root=bl_root)

            res_game = svc.enter(is_game_running=True, is_docked=False, auto_triggered=True)
            self.assertFalse(res_game["ok"])
            self.assertEqual(res_game["reason"], "blocked_game_or_docked")

            res_dock = svc.enter(is_game_running=False, is_docked=True, auto_triggered=True)
            self.assertFalse(res_dock["ok"])
            self.assertEqual(res_dock["reason"], "blocked_game_or_docked")

            self.assertEqual(_read_int(os.path.join(bdir, "brightness")), 500)
            self.assertFalse(os.path.exists(snap_path))

    def test_symlink_and_path_traversal_snapshot_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            bl_root = os.path.join(tmp, "backlight")
            os.makedirs(bl_root, exist_ok=True)
            outside_dir = os.path.join(tmp, "outside")
            os.makedirs(outside_dir, exist_ok=True)
            victim_file = os.path.join(outside_dir, "brightness")
            with open(victim_file, "w", encoding="utf-8") as f:
                f.write("123\n")

            snap_path = os.path.join(tmp, pocket_mode.SNAPSHOT_FILENAME)
            with open(snap_path, "w", encoding="utf-8") as f:
                json.dump(
                    {
                        "active": True,
                        "backlight_dir": outside_dir,
                        "previous_brightness": 999,
                        "max_brightness": 1000,
                        "backlight_controlled": True,
                    },
                    f,
                )

            svc = pocket_mode.PocketModeService(snapshot_path=snap_path, backlight_root=bl_root)
            res = svc.exit()
            self.assertTrue(res["ok"])
            self.assertFalse(res["restored"])
            self.assertEqual(_read_int(victim_file), 123)

    def test_brightnessctl_fallback_uses_build_deck_command_without_ld_library_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            bl_root = os.path.join(tmp, "backlight")
            bdir = _make_backlight(bl_root, "amdgpu_bl0", brightness=500, max_brightness=1000)
            snap_path = os.path.join(tmp, pocket_mode.SNAPSHOT_FILENAME)

            run_cmd = MagicMock(return_value=SimpleNamespace(returncode=0))
            svc = pocket_mode.PocketModeService(
                snapshot_path=snap_path,
                backlight_root=bl_root,
                run_cmd=run_cmd,
            )

            with (
                patch.dict(os.environ, {"LD_LIBRARY_PATH": "/tmp/evil_lib"}, clear=False),
                patch.object(svc, "_write_sysfs_int", return_value=False),
                patch.object(
                    pocket_mode,
                    "_build_deck_command",
                    wraps=pocket_mode._build_deck_command,
                ) as spy_build,
            ):
                res = svc.enter(dim_percent=2.0)

            self.assertTrue(res["ok"])
            self.assertTrue(res["backlight_controlled"])
            spy_build.assert_called_once_with(["/usr/bin/brightnessctl", "set", "20"])
            run_cmd.assert_called_once()
            _, kwargs = run_cmd.call_args
            self.assertFalse(kwargs.get("shell", False))
            self.assertNotIn("LD_LIBRARY_PATH", kwargs["env"])
            self.assertEqual(_read_int(os.path.join(bdir, "brightness")), 500)

    def test_software_only_fallback_when_no_backlight_hardware(self):
        with tempfile.TemporaryDirectory() as tmp:
            missing_root = os.path.join(tmp, "no_backlight")
            snap_path = os.path.join(tmp, pocket_mode.SNAPSHOT_FILENAME)
            svc = pocket_mode.PocketModeService(
                snapshot_path=snap_path,
                backlight_root=missing_root,
                run_cmd=MagicMock(side_effect=FileNotFoundError("brightnessctl")),
            )

            res = svc.enter()
            self.assertTrue(res["ok"])
            self.assertTrue(res["active"])
            self.assertFalse(res["backlight_controlled"])
            self.assertIsNone(res["previous_brightness"])

            exit_res = svc.exit()
            self.assertTrue(exit_res["ok"])
            self.assertFalse(exit_res["active"])
            self.assertFalse(exit_res["restored"])


    def test_kernel_symlink_backlight_dir_allowed_but_escape_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            # Simulate /sys/class/backlight/amdgpu_bl0 -> devices/.../amdgpu_bl0
            devices = os.path.join(tmp, "devices", "pci", "backlight")
            real_dir = _make_backlight(devices, "amdgpu_bl0", brightness=500, max_brightness=1000)
            class_root = os.path.join(tmp, "class", "backlight")
            os.makedirs(class_root)
            os.symlink(real_dir, os.path.join(class_root, "amdgpu_bl0"))
            svc = pocket_mode.PocketModeService(
                snapshot_path=os.path.join(tmp, "snap.json"), backlight_root=class_root
            )
            # tmp root is not the sysfs default, so devices target is only
            # allowed when it resolves inside the class root realpath tree;
            # here realpath(class_root) is tmp/class/backlight, so use the
            # default-root allowance by pointing root at the sysfs layout:
            svc_default = pocket_mode.PocketModeService(
                snapshot_path=os.path.join(tmp, "snap2.json"),
                backlight_root=pocket_mode.DEFAULT_BACKLIGHT_ROOT,
            )
            real_realpath = os.path.realpath

            def fake_realpath(path):
                if path == "/sys/class/backlight/amdgpu_bl0":
                    return "/sys/devices/pci0000:00/backlight/amdgpu_bl0"
                return real_realpath(path)

            with patch("py_modules.features.pocket_mode.os.path.realpath", side_effect=fake_realpath):
                self.assertTrue(
                    svc_default._is_within_backlight_root("/sys/class/backlight/amdgpu_bl0")
                )
            # Symlink escaping a custom root to outside is refused.
            outside = _make_backlight(os.path.join(tmp, "outside"), "evil", brightness=1, max_brightness=10)
            os.symlink(outside, os.path.join(class_root, "evil"))
            self.assertFalse(svc._is_within_backlight_root(os.path.join(class_root, "evil")))
            self.assertFalse(svc._write_sysfs_int(os.path.join(class_root, "evil", "brightness"), 5))
            self.assertEqual(_read_int(os.path.join(outside, "brightness")), 1)

if __name__ == "__main__":
    unittest.main()
