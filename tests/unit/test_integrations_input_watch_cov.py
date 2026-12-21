"""Focused unit tests closing line and branch coverage gaps in input_watch.py."""

from __future__ import annotations

import asyncio
import struct
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.integrations.steam import input_watch as iw


class TestParsersAndHelpers:
    def test_diff_valve_button_masks_triton_0x42_skips_b1(self):
        transitions = iw.diff_valve_button_masks(0, 0, 1 << 7, 1 << 9, report_id=0x42)
        assert transitions == [(25, True)]  # R4 only, b1 ignored for 0x42

    def test_parse_evdev_event_edge_cases(self):
        hat: dict[int, int | None] = {}
        assert iw.parse_evdev_event(b"short", hat) == []
        # Auto-repeat ignored
        repeat = struct.pack("<qqHHi", 0, 0, iw.EV_KEY, 304, 2)
        assert iw.parse_evdev_event(repeat, hat) == []
        # Unknown key ignored
        unknown = struct.pack("<qqHHi", 0, 0, iw.EV_KEY, 999, 1)
        assert iw.parse_evdev_event(unknown, hat) == []
        # Hat press, repeat same direction, switch direction, release
        hat_left = struct.pack("<qqHHi", 0, 0, iw.EV_ABS, iw.ABS_HAT0X, -1)
        hat_right = struct.pack("<qqHHi", 0, 0, iw.EV_ABS, iw.ABS_HAT0X, 1)
        hat_center = struct.pack("<qqHHi", 0, 0, iw.EV_ABS, iw.ABS_HAT0X, 0)
        assert iw.parse_evdev_event(hat_left, hat) == [(11, True)]
        assert iw.parse_evdev_event(hat_left, hat) == []
        assert iw.parse_evdev_event(hat_right, hat) == [(11, False), (12, True)]
        assert iw.parse_evdev_event(hat_center, hat) == [(12, False)]
        # Unrelated event type
        assert iw.parse_evdev_event(struct.pack("<qqHHi", 0, 0, 0, 0, 0), hat) == []

    def test_read_text_and_parse_hex_bitmask_errors(self):
        assert iw._read_text("/definitely/missing/file") == ""
        assert iw._parse_hex_bitmask("not-hex") == 0


class TestControllerInputWatcher:
    def test_is_emission_allowed_modes_and_detector_error(self):
        detector = MagicMock(side_effect=RuntimeError("boom"))
        watcher = iw.ControllerInputWatcher(lambda *a: None, mode_detector=detector)
        assert watcher.is_emission_allowed() is True  # exception falls back to gamepadui
        assert watcher.is_emission_allowed() is True  # cached hit
        assert detector.call_count == 1

        watcher.set_steamos_mode("desktop")
        assert watcher.is_emission_allowed() is False
        watcher.set_desktop_opt_in(True)
        assert watcher.is_emission_allowed() is True
        watcher.set_enabled(False)
        assert watcher.is_emission_allowed() is False

    def test_discover_devices_evdev_fallbacks(self, tmp_path: Path):
        ev0 = tmp_path / "class" / "input" / "event0" / "device"
        (ev0 / "id").mkdir(parents=True)
        # Bit 304 = word 4 (4*64=256), offset 48 -> 1 << 48 followed by four zero words
        (ev0 / "uevent").write_text(f"KEY={1 << 48:x} 0 0 0 0\n", encoding="utf-8")
        (ev0 / "id" / "vendor").write_text("045e\n", encoding="utf-8")
        (ev0 / "id" / "product").write_text("02ea\n", encoding="utf-8")

        ev1 = tmp_path / "class" / "input" / "event1" / "device"
        (ev1 / "id").mkdir(parents=True)
        (ev1 / "uevent").write_text("", encoding="utf-8")
        (ev1 / "id" / "vendor").write_text("zzzz\n", encoding="utf-8")
        (ev1 / "id" / "product").write_text("zzzz\n", encoding="utf-8")

        watcher = iw.ControllerInputWatcher(lambda *a: None, sysfs_root=str(tmp_path))
        devices = watcher.discover_devices()
        assert len(devices) == 1
        assert devices[0].path == "/dev/input/event0"
        assert devices[0].vendor_id == 0x045E

    def test_apply_discovered_devices_reopen_and_open_error(self):
        logger = MagicMock()
        watcher = iw.ControllerInputWatcher(lambda *a: None, logger=logger)
        watcher._open_devices["/dev/old"] = iw._OpenDevice("/dev/old", "evdev", 10)
        watcher._open_devices["/dev/same"] = iw._OpenDevice("/dev/same", "evdev", 11, 1, 2)
        watcher._open_devices["/dev/reuse"] = iw._OpenDevice("/dev/reuse", "evdev", 12, 1, 2)

        dev_list = [
            iw.DiscoveredDevice("/dev/same", "evdev", 1, 2),
            iw.DiscoveredDevice("/dev/reuse", "evdev", 9, 9),
            iw.DiscoveredDevice("/dev/fail", "evdev", 3, 4),
        ]
        with (
            patch("os.open", side_effect=[22, PermissionError("denied")]),
            patch("os.close"),
        ):
            watcher._apply_discovered_devices(dev_list)

        assert "/dev/old" not in watcher._open_devices
        assert "/dev/same" in watcher._open_devices
        assert watcher._open_devices["/dev/reuse"].fd == 22
        assert "/dev/fail" not in watcher._open_devices
        watcher._close_device("/dev/nonexistent")

    @pytest.mark.asyncio
    async def test_apply_discovered_devices_add_reader_failure_closes_fd(self):
        logger = MagicMock()
        watcher = iw.ControllerInputWatcher(lambda *a: None, logger=logger)
        loop = asyncio.get_running_loop()
        with (
            patch("os.open", return_value=77),
            patch("os.close") as close_mock,
            patch.object(loop, "add_reader", side_effect=RuntimeError("epoll fail")),
        ):
            watcher._apply_discovered_devices([iw.DiscoveredDevice("/dev/bad", "evdev", 1, 2)])
        assert "/dev/bad" not in watcher._open_devices
        close_mock.assert_called_once_with(77)

    @pytest.mark.asyncio
    async def test_on_fd_readable_hidraw_and_evdev_flows(self):
        events: list[tuple[int, bool, str]] = []

        async def cb(btn: int, pressed: bool, src: str) -> None:
            events.append((btn, pressed, src))

        watcher = iw.ControllerInputWatcher(cb, mode_detector=lambda: "gamepadui")
        watcher._open_devices["/dev/hidraw0"] = iw._OpenDevice("/dev/hidraw0", "hidraw", 50)
        watcher._open_devices["/dev/input/event0"] = iw._OpenDevice("/dev/input/event0", "evdev", 51)

        # Unknown path is a no-op
        watcher._on_fd_readable("/dev/unknown")

        # hidraw: baseline report (suppressed), then press A (bit 7), then BlockingIOError
        base_report = b"\x09" + b"\x00" * 7 + struct.pack("<II", 0, 0)
        press_report = b"\x09" + b"\x00" * 7 + struct.pack("<II", 1 << 7, 0)
        with patch("os.read", side_effect=[base_report, press_report, BlockingIOError()]):
            watcher._on_fd_readable("/dev/hidraw0")

        # evdev: press B (code 305)
        ev_press = struct.pack("<qqHHi", 0, 0, iw.EV_KEY, 305, 1)
        with patch("os.read", return_value=ev_press):
            watcher._on_fd_readable("/dev/input/event0")

        await asyncio.sleep(0)
        assert (1, True, "hidraw") in events
        assert (2, True, "evdev") in events

        # EOF closes device
        with patch("os.read", return_value=b""), patch("os.close"):
            watcher._on_fd_readable("/dev/input/event0")
        assert "/dev/input/event0" not in watcher._open_devices

    @pytest.mark.asyncio
    async def test_emit_transition_dedup_and_error_handling(self):
        logger = MagicMock()
        cb = AsyncMock(side_effect=[RuntimeError("cb boom"), None])
        watcher = iw.ControllerInputWatcher(cb, logger=logger, mode_detector=lambda: "gamepadui")
        await watcher._emit_transition(1, True, "hidraw")
        await watcher._emit_transition(1, True, "hidraw")  # deduped
        assert cb.await_count == 1
        watcher.set_enabled(False)
        await watcher._emit_transition(2, True, "hidraw")
        assert cb.await_count == 1

    @pytest.mark.asyncio
    async def test_start_idempotent_and_stop(self):
        watcher = iw.ControllerInputWatcher(lambda *a: None)
        with patch.object(watcher, "rescan") as rescan_mock:
            await watcher.start()
            await watcher.start()  # already running -> no-op
            rescan_mock.assert_called_once()
        await watcher.stop()
        assert watcher._running is False
        assert watcher._rescan_task is None
