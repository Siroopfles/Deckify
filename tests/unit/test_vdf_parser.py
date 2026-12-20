import os
import struct
import sys
import tempfile
import unittest
import zlib
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

sys.modules.setdefault(
    "decky",
    SimpleNamespace(
        DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
        logger=MagicMock(),
        emit=AsyncMock(),
    ),
)
from py_modules.integrations.steam import vdf_parser  # noqa: E402


def _s(key, val):
    return b"\x01" + key.encode() + b"\x00" + val.encode() + b"\x00"


def _i(key, val):
    return b"\x02" + key.encode() + b"\x00" + struct.pack("<i", val)


def _d(key, body):
    return b"\x00" + key.encode() + b"\x00" + body + b"\x08"


def _shortcuts(entries):
    body = b""
    for idx, e in enumerate(entries):
        inner = _i("appid", e["appid"]) if "appid" in e else b""
        inner += _s("AppName", e["name"]) + _s("Exe", e["exe"]) + _s("StartDir", "/tmp")
        inner += _d("tags", _s("0", "fav"))
        body += _d(str(idx), inner)
    return _d("shortcuts", body) + b"\x08"


class TestBinaryVdf(unittest.TestCase):
    def test_parses_shortcuts(self):
        data = _shortcuts([{"appid": -1234567, "name": "Game A", "exe": "/bin/a"}])
        parsed = vdf_parser.parse_binary_vdf(data)
        entry = parsed["shortcuts"]["0"]
        self.assertEqual(entry["AppName"], "Game A")
        self.assertEqual(entry["appid"], -1234567)
        self.assertEqual(entry["tags"], {"0": "fav"})

    def test_types(self):
        data = (
            _i("a", 5)
            + b"\x03f\x00"
            + struct.pack("<f", 1.5)
            + b"\x07q\x00"
            + struct.pack("<q", 2**40)
            + _s("s", "x")
            + b"\x08"
        )
        parsed = vdf_parser.parse_binary_vdf(data)
        self.assertEqual(parsed["a"], 5)
        self.assertAlmostEqual(parsed["f"], 1.5)
        self.assertEqual(parsed["q"], 2**40)
        self.assertEqual(parsed["s"], "x")

    def test_truncated_returns_partial(self):
        data = _s("ok", "yes") + b"\x02broken\x00\x01"
        parsed = vdf_parser.parse_binary_vdf(data)
        self.assertEqual(parsed, {"ok": "yes"})

    def test_garbage_does_not_raise(self):
        self.assertEqual(vdf_parser.parse_binary_vdf(b"\xff\x00\x01"), {})
        self.assertEqual(vdf_parser.parse_binary_vdf(b""), {})


class TestNonSteamAppId(unittest.TestCase):
    def test_crc_top_bit_unsigned(self):
        app_id = vdf_parser.compute_non_steam_appid("/bin/a", "Game A")
        expected = (zlib.crc32(b"/bin/aGame A") | 0x80000000) & 0xFFFFFFFF
        self.assertEqual(app_id, expected)
        self.assertGreater(app_id, 0)
        self.assertTrue(app_id & 0x80000000)

    def test_raw_signed_becomes_unsigned(self):
        app_id = vdf_parser.compute_non_steam_appid("x", "y", -1)
        self.assertEqual(app_id, 0xFFFFFFFF)
        self.assertEqual(
            vdf_parser.compute_non_steam_appid("x", "y", struct.unpack("<i", struct.pack("<I", 0x80001234))[0]),
            0x80001234,
        )


LIB_VDF = """"libraryfolders"
{
	"0"
	{
		"path"		"/home/deck/.local/share/Steam"
		"apps" { "620" "123" }
	}
	"1"
	{
		"path"		"/run/media/mmcblk0p1"
	}
}
"""

ACF = """"AppState"
{
	"appid"		"620"
	"name"		"Portal 2"
	"installdir"		"Portal 2"
}
"""


class TestTextVdf(unittest.TestCase):
    def test_libraryfolders(self):
        paths = vdf_parser.parse_libraryfolders_vdf(LIB_VDF)
        self.assertEqual(paths, ["/home/deck/.local/share/Steam", "/run/media/mmcblk0p1"])

    def test_appmanifest(self):
        info = vdf_parser.parse_appmanifest(ACF)
        self.assertEqual(info["app_id"], 620)
        self.assertEqual(info["name"], "Portal 2")
        self.assertIsNone(vdf_parser.parse_appmanifest("garbage"))


class TestInstalledGames(unittest.TestCase):
    def setUp(self):
        vdf_parser._games_cache.update({"ts": 0.0, "games": None})

    def test_discovery_and_cache(self):
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, "steamapps"))
            with open(os.path.join(root, "steamapps", "appmanifest_620.acf"), "w") as f:
                f.write(ACF)
            cfg = os.path.join(root, "userdata", "1", "config")
            os.makedirs(cfg)
            with open(os.path.join(cfg, "shortcuts.vdf"), "wb") as f:
                f.write(_shortcuts([{"name": "Alpha", "exe": "/bin/alpha"}]))
            with patch.object(vdf_parser, "_steam_roots", return_value=[root]):
                games = vdf_parser.get_installed_games(force_refresh=True)
                self.assertEqual([g["name"] for g in games], ["Alpha", "Portal 2"])
                self.assertTrue(games[0]["is_non_steam"])
                self.assertTrue(games[0]["app_id"] & 0x80000000)
                self.assertTrue(games[1]["is_steam"])
                # Cached: removing the manifest has no effect inside the TTL
                os.remove(os.path.join(root, "steamapps", "appmanifest_620.acf"))
                self.assertEqual(len(vdf_parser.get_installed_games()), 2)
                self.assertEqual(len(vdf_parser.get_installed_games(force_refresh=True)), 1)

    def test_ttl_expiry(self):
        with (
            patch.object(vdf_parser, "_scan_steam_games", return_value=[]) as scan,
            patch.object(vdf_parser, "_scan_non_steam_games", return_value=[]),
        ):
            vdf_parser.get_installed_games(force_refresh=True)
            vdf_parser.get_installed_games()
            self.assertEqual(scan.call_count, 1)
            vdf_parser._games_cache["ts"] -= 31
            vdf_parser.get_installed_games()
            self.assertEqual(scan.call_count, 2)

    def test_non_steam_grid_cover_base64(self):
        with tempfile.TemporaryDirectory() as root:
            cfg = os.path.join(root, "userdata", "123", "config")
            grid = os.path.join(cfg, "grid")
            os.makedirs(grid)
            with open(os.path.join(cfg, "shortcuts.vdf"), "wb") as f:
                f.write(_shortcuts([{"name": "Heroic Game", "exe": "/bin/heroic"}]))
            app_id = vdf_parser.compute_non_steam_appid("/bin/heroic", "Heroic Game")
            png_bytes = b"\x89PNG\r\n\x1a\nFAKEPNG"
            with open(os.path.join(grid, f"{app_id}p.png"), "wb") as f:
                f.write(png_bytes)
            with patch.object(vdf_parser, "_steam_roots", return_value=[root]):
                games = vdf_parser._scan_non_steam_games()
                self.assertEqual(len(games), 1)
                self.assertTrue(games[0]["icon_url"].startswith("data:image/png;base64,"))

            # Oversized file (> MAX_IMAGE_BYTES) should return ""
            with (
                patch.object(vdf_parser, "MAX_IMAGE_BYTES", 4),
                patch.object(vdf_parser, "_steam_roots", return_value=[root]),
            ):
                games_oversize = vdf_parser._scan_non_steam_games()
                self.assertEqual(games_oversize[0]["icon_url"], "")


class TestNonSteamHardening(unittest.TestCase):
    def setUp(self):
        vdf_parser._games_cache.update({"ts": 0.0, "games": None, "shortcuts_mtimes": {}})

    def test_shortcuts_mtime_change_invalidates_cache_immediately(self):
        with tempfile.TemporaryDirectory() as root:
            cfg = os.path.join(root, "userdata", "1", "config")
            os.makedirs(cfg)
            vdf_path = os.path.join(cfg, "shortcuts.vdf")
            with open(vdf_path, "wb") as f:
                f.write(_shortcuts([{"name": "Alpha", "exe": "/bin/alpha"}]))
            os.utime(vdf_path, (1_700_000_000, 1_700_000_000))

            with patch.object(vdf_parser, "_steam_roots", return_value=[root]):
                first = vdf_parser.get_installed_games(force_refresh=True)
                self.assertEqual([g["name"] for g in first], ["Alpha"])

                # Update shortcuts.vdf with a new mtime inside the 30s TTL window
                with open(vdf_path, "wb") as f:
                    f.write(
                        _shortcuts(
                            [
                                {"name": "Alpha", "exe": "/bin/alpha"},
                                {"name": "Beta", "exe": "/bin/beta"},
                            ]
                        )
                    )
                os.utime(vdf_path, (1_700_000_005, 1_700_000_005))

                second = vdf_parser.get_installed_games()
                self.assertEqual([g["name"] for g in second], ["Alpha", "Beta"])

    def test_normalize_appid_signed_int32_to_unsigned(self):
        signed = struct.unpack("<i", struct.pack("<I", 0x80ABCDEF))[0]
        self.assertLess(signed, 0)
        self.assertEqual(vdf_parser.normalize_appid(signed), 0x80ABCDEF)
        self.assertEqual(vdf_parser.normalize_appid(-1), 0xFFFFFFFF)
        self.assertIsNone(vdf_parser.normalize_appid(True))
        self.assertIsNone(vdf_parser.normalize_appid("bad"))

    def test_match_non_steam_game_appid_and_title_exe_fallback(self):
        signed = struct.unpack("<i", struct.pack("<I", 0x80005555))[0]
        games = [
            {
                "app_id": 0x80005555,
                "name": "Hollow Knight: Silksong",
                "exe": '"/home/deck/Games/Silksong/HollowKnight.exe"',
                "is_steam": False,
                "is_non_steam": True,
            }
        ]
        # 1. Signed int32 AppID matches unsigned entry
        self.assertEqual(vdf_parser.match_non_steam_game(signed, games=games)["name"], "Hollow Knight: Silksong")
        # 2. Title fallback when AppID misses
        self.assertEqual(
            vdf_parser.match_non_steam_game(0x80009999, title="hollow knight silksong", games=games)["app_id"],
            0x80005555,
        )
        # 3. Exe basename fallback when AppID and title miss
        self.assertEqual(
            vdf_parser.match_non_steam_game(0x80009999, title="Other", exe="/opt/games/hollowknight.exe", games=games)[
                "app_id"
            ],
            0x80005555,
        )
        self.assertIsNone(vdf_parser.match_non_steam_game(0x80009999, title="Unknown", exe="/bin/nope", games=games))


class TestVdfHardening47_02(unittest.TestCase):
    """INT-22: symlink/system icon_path rejection and bounded text reads."""

    def test_icon_path_system_and_symlink_rejected(self):
        self.assertEqual(vdf_parser._read_image_data_uri("/etc/passwd.png"), "")
        self.assertEqual(vdf_parser._read_image_data_uri("/root/icon.png"), "")
        with tempfile.TemporaryDirectory() as root:
            target = os.path.join(root, "real.png")
            with open(target, "wb") as f:
                f.write(b"\x89PNG")
            link = os.path.join(root, "link.png")
            os.symlink(target, link)
            self.assertEqual(vdf_parser._read_image_data_uri(link, extra_roots=(root,)), "")
            # Symlinked parent directory escaping the allowed root.
            outside = tempfile.mkdtemp()
            try:
                with open(os.path.join(outside, "icon.png"), "wb") as f:
                    f.write(b"\x89PNG")
                dir_link = os.path.join(root, "escape")
                os.symlink(outside, dir_link)
                self.assertEqual(
                    vdf_parser._read_image_data_uri(
                        os.path.join(dir_link, "icon.png"), extra_roots=(root,)
                    ),
                    "",
                )
            finally:
                import shutil

                shutil.rmtree(outside, ignore_errors=True)
            # Positive: icon inside the allowed root is read.
            uri = vdf_parser._read_image_data_uri(target, extra_roots=(root,))
            self.assertTrue(uri.startswith("data:image/png;base64,"))

    def test_read_text_bounded_and_symlink_refusing(self):
        with tempfile.TemporaryDirectory() as root:
            path = os.path.join(root, "libraryfolders.vdf")
            with open(path, "w") as f:
                f.write(LIB_VDF)
            self.assertIn("libraryfolders", vdf_parser._read_text(path))
            link = os.path.join(root, "link.vdf")
            os.symlink(path, link)
            self.assertEqual(vdf_parser._read_text(link), "")
            with patch.object(vdf_parser, "_MAX_VDF_BYTES", 4):
                self.assertEqual(vdf_parser._read_text(path), "")


if __name__ == "__main__":
    unittest.main()
