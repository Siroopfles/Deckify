"""Targeted Phase 50-19 coverage tests for py_modules/integrations/steam/*."""

from __future__ import annotations

import asyncio
import os
import struct
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from py_modules.integrations.steam import input_watch, mode, system, vdf_parser


# ---------------------------------------------------------------------------
# steam/input_watch.py
# ---------------------------------------------------------------------------


def test_diff_valve_button_masks_b0_zero_b1_changed():
    tr = input_watch.diff_valve_button_masks(0, 0, 0, 1)
    assert isinstance(tr, list)


def test_input_watcher_discover_and_on_fd_readable(tmp_path, monkeypatch):
    sysfs = tmp_path / "sys"
    uevent_dir = sysfs / "class" / "hidraw" / "hidraw0" / "device"
    uevent_dir.mkdir(parents=True)
    (uevent_dir / "uevent").write_text("OTHER=1\n", encoding="utf-8")

    # Virtual input device missing KEY= in uevent and missing id/vendor
    input_dir = sysfs / "class" / "input" / "event0" / "device"
    input_dir.mkdir(parents=True)
    (input_dir / "uevent").write_text("NAME=test\n", encoding="utf-8")

    watcher = input_watch.ControllerInputWatcher(
        on_button_event=lambda *_a: None,
        sysfs_root=str(sysfs),
        logger=MagicMock(),
    )
    assert watcher.discover_devices() == []

    # hidraw EOF closes device
    dev = input_watch._OpenDevice(path="/dev/hidraw0", fd=99, kind="hidraw")
    watcher._open_devices["/dev/hidraw0"] = dev
    monkeypatch.setattr(input_watch.os, "read", lambda *_a: b"")
    monkeypatch.setattr(input_watch.os, "close", lambda *_a: None)
    watcher._on_fd_readable("/dev/hidraw0")
    assert "/dev/hidraw0" not in watcher._open_devices

    # evdev BlockingIOError returns cleanly
    dev_ev = input_watch._OpenDevice(path="/dev/input/event0", fd=98, kind="evdev")
    watcher._open_devices["/dev/input/event0"] = dev_ev
    monkeypatch.setattr(input_watch.os, "read", MagicMock(side_effect=BlockingIOError))
    watcher._on_fd_readable("/dev/input/event0")
    assert "/dev/input/event0" in watcher._open_devices

    # OSError closes device
    monkeypatch.setattr(input_watch.os, "read", MagicMock(side_effect=OSError("bad fd")))
    watcher._on_fd_readable("/dev/input/event0")
    assert "/dev/input/event0" not in watcher._open_devices

    # No running loop returns early
    dev_h2 = input_watch._OpenDevice(path="/dev/hidraw1", fd=97, kind="hidraw")
    watcher._open_devices["/dev/hidraw1"] = dev_h2
    watcher._on_fd_readable("/dev/hidraw1")
    assert "/dev/hidraw1" not in watcher._open_devices


def test_input_watcher_add_reader_not_implemented_and_rescan_loop(tmp_path, monkeypatch):
    watcher = input_watch.ControllerInputWatcher(
        on_button_event=lambda *_a: None,
        sysfs_root=str(tmp_path / "sys"),
        logger=None,
    )
    fake_loop = MagicMock()
    fake_loop.add_reader.side_effect = NotImplementedError
    dev_info = input_watch.DiscoveredDevice(
        path="/dev/hidraw9",
        kind="hidraw",
        vendor_id=input_watch.VALVE_VENDOR_ID,
        product_id=input_watch.DECK_PRODUCT_ID,
    )
    monkeypatch.setattr(input_watch.os, "open", lambda *_a, **_kw: 55)
    monkeypatch.setattr(input_watch.os, "close", lambda *_a: None)
    monkeypatch.setattr(asyncio, "get_running_loop", lambda: fake_loop)
    watcher._apply_discovered_devices([dev_info])
    assert "/dev/hidraw9" in watcher._open_devices

    # _rescan_loop performs one iteration when running
    async def run_rescan():
        calls = {"n": 0}

        async def fake_sleep(_s):
            calls["n"] += 1
            if calls["n"] > 1:
                watcher._running = False

        monkeypatch.setattr(input_watch.asyncio, "sleep", fake_sleep)
        monkeypatch.setattr(watcher, "discover_devices", lambda: [])
        watcher._running = True
        await watcher._rescan_loop()
        assert calls["n"] >= 1

    asyncio.run(run_rescan())


# ---------------------------------------------------------------------------
# steam/mode.py
# ---------------------------------------------------------------------------


def test_mode_read_sysfs_oserror_and_headless(monkeypatch):
    monkeypatch.setattr(mode.os, "open", lambda *_a, **_kw: 10)
    monkeypatch.setattr(mode.os, "close", lambda *_a: None)
    monkeypatch.setattr(mode.os, "fdopen", MagicMock(side_effect=OSError("read err")))
    assert mode._read_sysfs_status("/sys/class/drm/card0/status") == ""

    assert mode.detect_steamos_mode(env={}, has_battery=False, drm_connected=None) == "headless"


# ---------------------------------------------------------------------------
# steam/system.py
# ---------------------------------------------------------------------------


def test_get_sleep_timer_manager_with_existing_ctx():
    class DummyPlugin:
        def __init__(self):
            self._ctx = object()

    plugin = DummyPlugin()
    mgr = system._get_sleep_timer_manager(plugin)
    assert mgr is plugin._sleep_timer_manager


# ---------------------------------------------------------------------------
# steam/vdf_parser.py
# ---------------------------------------------------------------------------


def test_vdf_parser_low_level_edge_cases():
    with pytest.raises(ValueError, match="Unterminated UTF-16LE"):
        vdf_parser._read_wstring(b"a\x00b", 0)

    assert vdf_parser._lookup_ci("not-a-dict", "a", "default") == "default"
    assert vdf_parser.normalize_game_token(None) == ""
    assert vdf_parser._normalize_exe_basename(None) == ""

    # Binary VDF with int64 field
    payload = b"\x0a" + b"big\x00" + struct.pack("<q", -42) + b"\x08"
    parsed = vdf_parser.parse_binary_vdf(payload)
    assert parsed["big"] == -42

    # Binary VDF exceeding _MAX_DEPTH stops safely
    deep = b""
    for i in range(vdf_parser._MAX_DEPTH + 2):
        deep += b"\x00" + f"d{i}".encode() + b"\x00"
    deep += b"\x08"
    assert isinstance(vdf_parser.parse_binary_vdf(deep), dict)

    # Text VDF trailing backslash and deep nesting
    txt = '"a" "trail\\'
    assert isinstance(vdf_parser.parse_text_vdf(txt), dict)
    deep_txt = "{" * (vdf_parser._MAX_DEPTH + 3) + "}" * (vdf_parser._MAX_DEPTH + 3)
    assert isinstance(vdf_parser.parse_text_vdf(deep_txt), dict)

    # libraryfolders.vdf with string path entries
    lf = f'"libraryfolders" {{ "0" "{os.sep}mnt{os.sep}sd" }}'
    assert vdf_parser.parse_libraryfolders_vdf(lf) == [f"{os.sep}mnt{os.sep}sd"]

    # appmanifest invalid appid and empty name
    assert vdf_parser.parse_appmanifest('"AppState" { "appid" "notnum" "name" "Game" }') is None
    assert vdf_parser.parse_appmanifest('"AppState" { "appid" "0" "name" "" }') is None


def test_vdf_image_and_shortcuts_helpers(tmp_path, monkeypatch):
    # Path validation edge cases
    assert vdf_parser._icon_path_allowed("/etc/passwd") is False
    monkeypatch.setattr(vdf_parser.os.path, "realpath", MagicMock(side_effect=OSError("bad")))
    assert vdf_parser._icon_path_allowed("/tmp/x.png") is False
    monkeypatch.undo()

    # _read_image_data_uri unsupported extension, missing file, oversized
    assert vdf_parser._read_image_data_uri(str(tmp_path / "x.bmp"), extra_roots=(str(tmp_path),)) == ""
    assert vdf_parser._read_image_data_uri(str(tmp_path / "missing.png"), extra_roots=(str(tmp_path),)) == ""
    big = tmp_path / "big.png"
    big.write_bytes(b"0" * (vdf_parser.MAX_IMAGE_BYTES + 1))
    assert vdf_parser._read_image_data_uri(str(big), extra_roots=(str(tmp_path),)) == ""

    # _resolve_non_steam_grid_cover falls back to icon_path
    icon = tmp_path / "icon.png"
    icon.write_bytes(b"pngbytes")
    uri = vdf_parser._resolve_non_steam_grid_cover(str(tmp_path), 123, str(icon))
    assert uri.startswith("data:image/png;base64,")

    # _collect_shortcuts_mtimes handles OSError
    bad_path = str(tmp_path / "missing.vdf")
    monkeypatch.setattr(vdf_parser, "_shortcuts_paths", lambda: [bad_path])
    assert vdf_parser._collect_shortcuts_mtimes() == {}

    # _read_bounded_vdf missing & oversized
    assert vdf_parser._read_bounded_vdf(bad_path) is None
    huge = tmp_path / "huge.vdf"
    huge.write_bytes(b"x" * (vdf_parser._MAX_VDF_BYTES + 1))
    assert vdf_parser._read_bounded_vdf(str(huge)) is None

    # _scan_non_steam_games skips bad entries
    good_vdf = tmp_path / "shortcuts.vdf"
    good_vdf.write_bytes(b"\x00shortcuts\x00\x01x\x00y\x00\x08\x08")
    assert vdf_parser._scan_non_steam_games(shortcuts_paths=[bad_path, str(good_vdf)]) == []


def test_match_non_steam_game_filtering(monkeypatch):
    games = [
        {"app_id": 100, "name": "Steam Game", "exe": "/bin/steamgame", "is_non_steam": False},
        {"app_id": 200, "name": "Heroic App", "exe": "/opt/heroic.sh", "is_non_steam": True},
    ]
    matched = vdf_parser.match_non_steam_game(None, title="Heroic App", games=games)
    assert matched is not None and matched["app_id"] == 200

    matched_exe = vdf_parser.match_non_steam_game(None, exe="/other/heroic.sh", games=games)
    assert matched_exe is not None and matched_exe["app_id"] == 200

    matched_name_exe = vdf_parser.match_non_steam_game(None, exe="/other/heroicapp", games=games)
    assert matched_name_exe is not None and matched_name_exe["app_id"] == 200
    assert Path(matched_name_exe["exe"]).name == "heroic.sh"

    # get_installed_games handles scanner exception cleanly
    monkeypatch.setattr(vdf_parser, "_scan_steam_games", MagicMock(side_effect=RuntimeError("boom")))
    monkeypatch.setattr(vdf_parser, "_shortcuts_paths", lambda: [])
    res = vdf_parser.get_installed_games(force_refresh=True)
    assert res == []
