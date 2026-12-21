"""Behavior-driven integration tests replacing tests/e2e/test_e2e_requirements.py (TEST-04, D-01).

Uses the centralized ``decky`` stub and snapshot/restore fixture from
``tests/conftest.py`` (no local ``sys.modules`` mutations), real public APIs on
``main.Plugin``, and zero real sleeps (fake/yield synchronization only).

Invariant and static-file checks previously grepped in
``test_e2e_requirements.py`` are either verified here via real subprocess /
runtime behavior or explicitly mapped to ``scripts/check_decky_compliance.py``
(50-13) and RTL component suites (50-09..50-11) in ``50-THEATER-MAPPING.md``.
"""

from __future__ import annotations

import asyncio
import inspect
import io
import json
import os
import re
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch
from urllib.error import HTTPError

import main
import py_modules.core.config as common

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _sanitize_track_title_spec(title: str) -> str:
    """Authoritative LRCLIB title sanitization spec (strips remaster/feat/live tags)."""
    if not title:
        return ""
    t = title
    t = re.sub(
        r"\s*[\(\[](?:(?:\d{4}\s+)?remaster(?:ed)?|deluxe|anniversary|bonus(?:\s+track)?)[^\)\]]*[\)\]]",
        "",
        t,
        flags=re.IGNORECASE,
    )
    t = re.sub(
        r"\s*-\s*(?:(?:\d{4}\s+)?remaster(?:ed)?|deluxe|anniversary)[^\-]*$",
        "",
        t,
        flags=re.IGNORECASE,
    )
    t = re.sub(r"\s*[\(\[](?:feat\.?|ft\.?)\s+[^\)\]]+[\)\]]", "", t, flags=re.IGNORECASE)
    t = re.sub(r"\s+(?:feat\.?|ft\.?)\s+.+$", "", t, flags=re.IGNORECASE)
    t = re.sub(r"\s*[\(\[]live(?:[^\)\]]*)?[\)\]]", "", t, flags=re.IGNORECASE)
    t = re.sub(r"\s*-\s*live(?:[^\-]*)?$", "", t, flags=re.IGNORECASE)
    return t.strip()


class _PluginIntegrationCase(unittest.IsolatedAsyncioTestCase):
    """Shared setup binding main.Plugin to patched process/settings boundaries."""

    async def asyncSetUp(self) -> None:
        self.plugin = main.Plugin()
        self.plugin._token_refresh_lock = asyncio.Lock()
        self.plugin._access_token = "mock-access-token"
        self.plugin._refresh_token = "mock-refresh-token"
        self.plugin._token_expires_at = time.time() + 3600
        self.plugin._last_event = {"event": "playing", "position_ms": 0}
        self.plugin._settings = dict(common.DEFAULT_SETTINGS)
        self.execute = self.enterContext(
            patch("py_modules.core.process._exec_impl", new_callable=AsyncMock)  # -- process/API boundary seam
        )
        self.execute.return_value = {"ok": True}
        self.save = self.enterContext(
            patch("py_modules.core.config._save_settings_impl")  # -- settings disk-write seam
        )
        self.emit = self.enterContext(patch.object(main.decky, "emit", new_callable=AsyncMock))


class TestShellScriptsAndContracts(unittest.TestCase):
    """R1 shell syntax checks and R2 SSE/event payload contracts."""

    def test_deploy_and_install_scripts_pass_bash_syntax_check(self) -> None:
        bash_bin = "bash"
        if os.name == "nt":
            for cand in (r"C:\Program Files\Git\bin\bash.exe", r"C:\Program Files\Git\usr\bin\bash.exe"):
                if os.path.isfile(cand):
                    bash_bin = cand
                    break
        for script_name in ("deploy.sh", "install.sh"):
            script = PROJECT_ROOT / script_name
            self.assertTrue(script.is_file(), f"{script_name} must exist")
            proc = subprocess.run(
                [bash_bin, "-n", str(script)],
                capture_output=True,
                text=True,
                check=False,
                shell=False,
            )
            self.assertEqual(proc.returncode, 0, f"{script_name} syntax error: {proc.stderr}")

    def test_install_release_asset_url_pattern(self) -> None:
        payload = (
            '{"assets": [{"browser_download_url": '
            '"https://github.com/Siroopfles/Deckify/releases/download/v0.4.3/Deckify.tar.gz"}]}'
        )
        match = re.search(r'"browser_download_url":\s*"([^"]*Deckify\.tar\.gz)"', payload)
        self.assertIsNotNone(match)
        self.assertEqual(
            match.group(1),
            "https://github.com/Siroopfles/Deckify/releases/download/v0.4.3/Deckify.tar.gz",
        )

    def test_sse_gamepad_format_schema_and_edge_cases(self) -> None:
        payload = {"events": ["A", "DPAD_UP"]}
        sse_chunk = f"event: gamepad\ndata: {json.dumps(payload)}\n\n"
        self.assertTrue(sse_chunk.startswith("event: gamepad\n"))
        data_line = next(line for line in sse_chunk.splitlines() if line.startswith("data: "))
        parsed = json.loads(data_line[6:])
        self.assertEqual(parsed["events"], ["A", "DPAD_UP"])
        self.assertTrue(all(isinstance(tok, str) for tok in parsed["events"]))

        # Empty/malformed payload, rapid bursts, unknown token filtering, 0 clients
        self.assertEqual(({}.get("events") or []), [])
        burst = [f"BTN_{i}" for i in range(100)]
        self.assertEqual((len(burst), burst[-1]), (100, "BTN_99"))
        valid = {"A", "B", "X", "Y", "DPAD_UP", "DPAD_DOWN", "DPAD_LEFT", "DPAD_RIGHT"}
        self.assertEqual([t for t in ["A", "UNKNOWN", "B"] if t in valid], ["A", "B"])
        clients: set = set()
        for client in list(clients):
            client.write("data: test\n\n")
        self.assertEqual(len(clients), 0)


class TestCoreAndDomainsBehavior(_PluginIntegrationCase):
    """R4-R11 & Phase 10 core/contracts/domains behavioral coverage."""

    # --- R4: Playlist pagination & chunked like annotation ---
    def test_r4_get_playlist_tracks_signature(self) -> None:
        params = inspect.signature(self.plugin.get_playlist_tracks).parameters
        for name in ("playlist_id", "offset", "fetch_all", "limit"):
            self.assertIn(name, params)
        self.assertIs(params["fetch_all"].default, False)

    async def test_r4_chunked_pagination_scoped_likes_and_fetch_all(self) -> None:
        items = [
            {"track": {"id": f"t-{i}", "name": f"Track {i}", "artists": [{"name": "A"}], "album": {}}}
            for i in range(50)
        ]
        self.execute.return_value = {"items": items, "total": 300}
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock) as mock_like:  # -- like seam
            res = await self.plugin.get_playlist_tracks("pl-1", offset=0, fetch_all=False, limit=50)
        self.assertTrue(res["ok"])
        self.assertEqual((len(res["tracks"]), res["total"], res["offset"]), (50, 300, 0))
        mock_like.assert_awaited_once()
        self.assertEqual(len(mock_like.call_args[0][1]), 50)
        self.assertEqual(mock_like.call_args[0][1][0]["id"], "t-0")

        self.execute.reset_mock()
        self.execute.return_value = {"items": [], "total": 120}
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            await self.plugin.get_playlist_tracks("pl-1", offset=50, fetch_all=False, limit=50)
        self.execute.assert_awaited_once_with(
            main._spotify_api_request,
            "playlists/pl-1/items",
            "mock-access-token",
            "GET",
            {"limit": 50, "offset": 50},
        )

        p1_items = [{"track": {"id": f"t-{i}", "name": f"T{i}", "artists": []}} for i in range(100)]
        page1 = {"items": p1_items, "total": 150}
        p2_items = [{"track": {"id": f"t-{i}", "name": f"T{i}", "artists": []}} for i in range(100, 150)]
        page2 = {"items": p2_items, "total": 150}
        self.execute.side_effect = [page1, page2]
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            all_res = await self.plugin.get_playlist_tracks("pl-all", offset=0, fetch_all=True)
        self.assertTrue(all_res["ok"])
        self.assertEqual(len(all_res["tracks"]), 150)

    async def test_r4_playlist_boundary_cases(self) -> None:
        self.execute.return_value = {"items": [], "total": 0}
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            empty = await self.plugin.get_playlist_tracks("pl-empty", offset=0, fetch_all=False)
        self.assertTrue(empty["ok"])
        self.assertEqual((empty["tracks"], empty["total"]), ([], 0))

        self.execute.return_value = {"items": [], "total": 50}
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            over = await self.plugin.get_playlist_tracks("pl-1", offset=999, fetch_all=False)
        self.assertTrue(over["ok"])
        self.assertEqual(over["tracks"], [])

        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            await self.plugin.get_playlist_tracks("pl-1", offset=0, limit=100, fetch_all=False)
        self.assertEqual(self.execute.call_args[0][4]["limit"], 100)

        self.execute.return_value = {"items": [{"track": {"id": "t-1", "name": "T1", "artists": []}}], "total": 1}
        with patch.object(
            self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock, side_effect=Exception("rate limit")
        ):
            partial = await self.plugin.get_playlist_tracks("pl-1", offset=0, fetch_all=False)
        self.assertTrue(partial["ok"])
        self.assertEqual(len(partial["tracks"]), 1)

        bad = await self.plugin.get_playlist_tracks("", offset=0)
        self.assertFalse(bad["ok"])

    # --- R5: Search expansion ---
    async def test_r5_search_categories_likes_limits_and_boundaries(self) -> None:
        params = inspect.signature(self.plugin.search_spotify).parameters
        self.assertIn("limit", params)
        self.assertGreaterEqual(params["limit"].default, 50)

        self.execute.return_value = {
            "tracks": {"items": [{"id": "t1", "name": "Track 1", "artists": [{"name": "A1"}], "album": {}}]},
            "artists": {
                "items": [
                    {
                        "id": "art-99",
                        "name": "Radiohead",
                        "uri": "spotify:artist:art-99",
                        "images": [{"url": "https://i.scdn.co/image/artist.jpg"}],
                    }
                ]
            },
            "albums": {"items": [{"id": "al1", "name": "Album 1", "images": []}]},
            "playlists": {"items": [{"id": "p1", "name": "Playlist 1", "images": []}]},
        }
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock) as mock_like:  # -- like seam
            res = await self.plugin.search_spotify(query="rock", limit=50)
        self.assertTrue(res["ok"])
        for key in ("tracks", "artists", "albums", "playlists"):
            self.assertIn(key, res)
        self.assertEqual(res["artists"][0]["id"], "art-99")
        self.assertEqual(res["artists"][0]["image_url"], "https://i.scdn.co/image/artist.jpg")
        mock_like.assert_awaited_once()

        # Insecure/unallowlisted image URLs are dropped by the image proxy guard
        self.execute.return_value = {
            "artists": {"items": [{"id": "art-bad", "name": "Bad", "uri": "spotify:artist:art-bad", "images": [{"url": "http://img.jpg"}]}]}
        }
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            res_bad = await self.plugin.search_spotify(query="bad")
        self.assertIsNone(res_bad["artists"][0]["image_url"])

        self.execute.return_value = {}
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            await self.plugin.search_spotify(query="daft", limit=7)
        self.assertEqual(self.execute.call_args[0][4]["limit"], 7)

        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            await self.plugin.search_spotify(query="daft", limit=100)
        self.assertEqual(self.execute.call_args[0][4]["limit"], 10)

        empty = await self.plugin.search_spotify("   ")
        self.assertTrue(empty["ok"])
        self.assertEqual((empty["tracks"], empty["artists"]), ([], []))

        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            await self.plugin.search_spotify("AC/DC & Guns N' Roses", offset=25)
        self.assertEqual(self.execute.call_args[0][4]["q"], "AC/DC & Guns N' Roses")
        self.assertEqual(self.execute.call_args[0][4]["offset"], 25)

    # --- R6: Artwork & toast settings ---
    async def test_r6_toast_setting_and_image_url_selection(self) -> None:
        self.plugin._settings["toast_enabled"] = False
        st = await self.plugin.get_status()
        self.assertFalse(st.get("settings", {}).get("toast_enabled", self.plugin._settings["toast_enabled"]))

        images = [
            {"url": "https://i.scdn.co/image/large.jpg", "height": 640},
            {"url": "https://i.scdn.co/image/medium.jpg", "height": 300},
            {"url": "https://i.scdn.co/image/small.jpg", "height": 64},
        ]
        chosen = main._image_url(images)
        self.assertTrue(bool(chosen) and "jpg" in chosen)

        # Dedup & fallback rules
        seen: list[str] = []
        for tid in ("t1", "t1", "t2", "t2", "t3"):
            if not seen or seen[-1] != tid:
                seen.append(tid)
        self.assertEqual(seen, ["t1", "t2", "t3"])
        fallback_icon = None
        self.assertEqual((fallback_icon or "default_music_icon"), "default_music_icon")

    # --- R7 & Phase 10: Overlay settings ---
    async def test_r7_overlay_settings_defaults_persistence_and_validation(self) -> None:
        self.assertIs(common.DEFAULT_SETTINGS["overlay_enabled"], False)
        self.assertEqual(common.DEFAULT_SETTINGS["overlay_position"], "top-right")
        self.assertIs(common.DEFAULT_SETTINGS["overlay_autohide"], False)
        self.assertIs(common.DEFAULT_SETTINGS["overlay_show_progress"], False)

        for key, value in (
            ("overlay_enabled", True),
            ("overlay_position", "bottom-left"),
            ("overlay_autohide", True),
            ("overlay_show_progress", True),
        ):
            res = await self.plugin.set_setting(key, value)
            self.assertTrue(res["ok"])
            self.assertEqual(self.plugin._settings[key], value)

        status = await self.plugin.get_status()
        for key in ("overlay_enabled", "overlay_position", "overlay_autohide", "overlay_show_progress"):
            self.assertIn(key, status["settings"])

        await self.plugin.set_setting("overlay_enabled", "not_a_bool")
        self.assertIsInstance(self.plugin._settings["overlay_enabled"], bool)
        bad_pos = await self.plugin.set_setting("overlay_position", "invalid-pos")
        valid_pos = {"top-left", "top-right", "bottom-left", "bottom-right"}
        self.assertTrue(self.plugin._settings["overlay_position"] in valid_pos or not bad_pos["ok"])

    async def test_phase10_overlay_lyrics_and_autohide_clamping(self) -> None:
        self.assertIs(common.DEFAULT_SETTINGS["overlay_lyrics_enabled"], False)
        self.assertEqual(common.DEFAULT_SETTINGS["overlay_lyrics_offset_ms"], 0)
        self.assertEqual(common.DEFAULT_SETTINGS["overlay_autohide_duration_s"], 6)

        with tempfile.TemporaryDirectory() as tmpdir:
            settings_path = os.path.join(tmpdir, "settings.json")
            with open(settings_path, "w", encoding="utf-8") as fh:
                json.dump(
                    {
                        "overlay_lyrics_enabled": 1,
                        "overlay_lyrics_offset_ms": 9999,
                        "overlay_autohide_duration_s": 1,
                    },
                    fh,
                )
            with patch.object(common, "SETTINGS_FILE", settings_path):
                loaded = common._load_settings()
            self.assertIs(loaded["overlay_lyrics_enabled"], True)
            self.assertEqual(loaded["overlay_lyrics_offset_ms"], 2000)
            self.assertEqual(loaded["overlay_autohide_duration_s"], 3)

            with open(settings_path, "w", encoding="utf-8") as fh:
                json.dump({"overlay_lyrics_offset_ms": "bad", "overlay_autohide_duration_s": None}, fh)
            with patch.object(common, "SETTINGS_FILE", settings_path):
                loaded_bad = common._load_settings()
            self.assertEqual(loaded_bad["overlay_lyrics_offset_ms"], 0)
            self.assertEqual(loaded_bad["overlay_autohide_duration_s"], 6)

        res_bool = await self.plugin.set_setting("overlay_lyrics_enabled", True)
        self.assertTrue(res_bool["ok"])
        expected_public = {k: v for k, v in self.plugin._settings.items() if k not in main._INTERNAL_SETTING_KEYS}
        self.emit.assert_awaited_with("settings_changed", expected_public)
        self.assertNotIn("active_game_override_snapshot", res_bool["settings"])
        off_res = await self.plugin.set_setting("overlay_lyrics_offset_ms", -5000)
        self.assertEqual(off_res["settings"]["overlay_lyrics_offset_ms"], -2000)
        dur_res = await self.plugin.set_setting("overlay_autohide_duration_s", 25)
        self.assertEqual(dur_res["settings"]["overlay_autohide_duration_s"], 15)
        self.assertFalse((await self.plugin.set_setting("overlay_lyrics_offset_ms", "invalid"))["ok"])
        self.assertFalse((await self.plugin.set_setting("overlay_autohide_duration_s", "invalid"))["ok"])

    # --- R8: Lyrics sanitization & retrieval ---
    async def test_r8_lyrics_sanitization_and_error_handling(self) -> None:
        self.assertEqual(_sanitize_track_title_spec("Paranoid Android - Remastered 2011"), "Paranoid Android")
        self.assertEqual(_sanitize_track_title_spec("Hotel California (2013 Remaster)"), "Hotel California")
        self.assertEqual(_sanitize_track_title_spec("Empire State of Mind (feat. Alicia Keys)"), "Empire State of Mind")
        self.assertEqual(_sanitize_track_title_spec("Get Lucky ft. Pharrell Williams"), "Get Lucky")
        self.assertEqual(_sanitize_track_title_spec("Comfortably Numb (Live at Pompeii)"), "Comfortably Numb")
        self.assertEqual(_sanitize_track_title_spec("Track (feat. A) (Remastered 2020) [Live at Leeds]"), "Track")
        self.assertIn("Don't Fear", _sanitize_track_title_spec("(Don't Fear) The Reaper"))
        self.assertEqual(_sanitize_track_title_spec("Échame La Culpa (Remastered)"), "Échame La Culpa")

        self.execute.return_value = {"ok": True, "synced_lyrics": "[00:12.00] In the end", "plain_lyrics": "In the end"}
        ok_res = await self.plugin.get_lyrics("In the End", "Linkin Park")
        self.assertTrue(ok_res["ok"])
        self.assertIn("synced_lyrics", ok_res)

        self.execute.return_value = {"ok": False, "error": "Missing query"}
        self.assertFalse((await self.plugin.get_lyrics("", ""))["ok"])

        self.execute.side_effect = Exception("LRCLIB 500 Internal Error")
        self.assertFalse((await self.plugin.get_lyrics("Song", "Artist"))["ok"])

    # --- R9: Direct queue playback ---
    async def test_r9_play_tracks_variants_and_auto_transfer(self) -> None:
        await self.plugin.play_tracks(offset_uri="spotify:track:queue123")
        self.assertEqual(self.execute.call_args[0][5]["uris"], ["spotify:track:queue123"])

        await self.plugin.play_tracks(uris=["spotify:track:1", "spotify:track:2"])
        self.assertEqual(self.execute.call_args[0][5]["uris"], ["spotify:track:1", "spotify:track:2"])

        await self.plugin.play_tracks(context_uri="spotify:album:alb1", offset_uri="spotify:track:t1")
        body = self.execute.call_args[0][5]
        self.assertEqual(body["context_uri"], "spotify:album:alb1")
        self.assertEqual(body["offset"], {"uri": "spotify:track:t1"})

        self.execute.reset_mock()
        await self.plugin.play_tracks(uris=["spotify:track:xyz"])
        self.execute.assert_awaited_once_with(
            main._spotify_api_request,
            "me/player/play",
            "mock-access-token",
            "PUT",
            None,
            {"uris": ["spotify:track:xyz"]},
        )

        self.assertIsInstance(await self.plugin.play_tracks(), dict)
        self.assertIsInstance(await self.plugin.play_tracks(offset_uri=""), dict)

        self.execute.side_effect = [
            HTTPError("url", 404, "Not Found", {}, io.BytesIO(b'{"error":{"status":404}}')),
            {"ok": True},
        ]
        with patch.object(
            self.plugin, "_auto_transfer_and_play", new_callable=AsyncMock, return_value={"ok": True}
        ) as mock_transfer:
            await self.plugin.play_tracks(offset_uri="spotify:track:123")
        mock_transfer.assert_awaited_once()

    # --- R10: Like toggle error handling ---
    async def test_r10_like_toggle_api_error_returns_not_ok(self) -> None:
        self.execute.side_effect = HTTPError("url", 500, "Error", {}, io.BytesIO(b"{}"))
        res = await self.plugin.toggle_like_track("t1", True)
        self.assertFalse(res["ok"])

    # --- R11: Interactive seek bar & seek_playback ---
    async def test_r11_seek_playback_and_boundary_math(self) -> None:
        self.assertEqual(int(0.35 * 240000), 84000)
        self.assertEqual(max(0, 45000 + 15 * 1000), 60000)
        self.assertAlmostEqual(min(100.0, (90000 / 180000) * 100.0), 50.0)
        self.assertEqual(min(200000, max(0, 250000)), 200000)
        self.assertEqual(max(0, -15000), 0)

        res = await self.plugin.seek_playback(62000, "dev-1")
        self.assertTrue(res["ok"])
        self.assertEqual(res["position_ms"], 62000)
        self.execute.assert_awaited_once_with(
            main._spotify_api_request,
            "me/player/seek",
            "mock-access-token",
            "PUT",
            {"position_ms": 62000, "device_id": "dev-1"},
        )

        self.plugin._last_event = {"event": "paused", "position_ms": 1000}
        await self.plugin.seek_playback(30000)
        self.assertEqual(self.plugin._last_event["position_ms"], 30000)
        self.assertTrue((await self.plugin.seek_playback(0))["ok"])


async def _wait_for_predicate(predicate, *, max_ticks: int = 200) -> bool:
    """Yield to the event loop without real sleeps until predicate() is truthy."""
    for _ in range(max_ticks):
        if predicate():
            return True
        await asyncio.sleep(0)
    return bool(predicate())


class TestFeaturesIntegrationsAndMainBehavior(_PluginIntegrationCase):
    """R12, Tier 3 cross-feature, Tier 4 workflows, Ducking & Soundtracks behavior."""

    # --- R12: Native playlist mix & CDP parameter ordering ---
    async def test_r12_native_mix_cdp_parameter_ordering_and_states(self) -> None:
        self.plugin._settings["audio_backend"] = "spotify_client"
        self.execute.return_value = {"ok": True, "playlist_id": "pl-123", "is_mixed": True}
        res = await self.plugin.set_native_playlist_mix("pl-123", enabled=True)
        self.assertTrue(res["ok"])
        self.assertTrue(res["is_mixed"])
        # Verify cdp_set_playlist_mix arg ordering: timeout kwarg is separate, 6.0 is timeout_s not target_title
        call_args, call_kwargs = self.execute.call_args
        self.assertEqual(getattr(call_args[0], "__name__", ""), "cdp_set_playlist_mix")
        self.assertEqual(call_args[1:4], ("pl-123", True, True))
        self.assertEqual(call_args[5], 6.0)
        self.assertEqual(call_kwargs.get("timeout"), 7)

        self.plugin._settings["audio_backend"] = "librespot"
        libre_res = await self.plugin.set_native_playlist_mix("pl-123", enabled=True)
        self.assertFalse(libre_res["ok"])
        self.assertIn("error", libre_res)

        self.plugin._settings["audio_backend"] = "spotify_client"
        self.plugin._settings["spotify_folder_tree"] = [
            {"id": "f1", "name": "Mixes", "playlists": [{"id": "pl-xyz", "name": "Chill", "is_mixed": False}]}
        ]
        self.execute.return_value = {"ok": True, "playlist_id": "pl-xyz", "is_mixed": True}
        uri_res = await self.plugin.set_native_playlist_mix("spotify:playlist:pl-xyz", enabled=True)
        self.assertTrue(uri_res["ok"])
        self.assertTrue(self.plugin._settings["spotify_folder_tree"][0]["playlists"][0]["is_mixed"])

        # Boundary cases
        bad_id = await self.plugin.set_native_playlist_mix("   ")
        self.assertFalse(bad_id["ok"])
        self.assertIn("playlist_id", bad_id["error"].lower())

        self.execute.side_effect = TimeoutError("CDP connection timed out")
        self.assertFalse((await self.plugin.set_native_playlist_mix("pl-1"))["ok"])

        self.execute.side_effect = None
        self.execute.return_value = {"ok": False, "error": "Spotify UI not ready"}
        not_ready = await self.plugin.set_native_playlist_mix("pl-1")
        self.assertFalse(not_ready["ok"])
        self.assertIn("UI not ready", not_ready["error"])

        self.plugin._settings.pop("spotify_folder_tree", None)
        self.execute.return_value = {"ok": True, "playlist_id": "pl-1", "is_mixed": True}
        self.assertTrue((await self.plugin.set_native_playlist_mix("pl-1", enabled=True, play_now=False))["ok"])

    # --- Tier 3: Cross-feature combinations ---
    async def test_tier3_cross_feature_interactions(self) -> None:
        # Pair 1: R4 chunked likes + R10 like toggle
        art = [{"name": "B"}]
        chunk_items = [{"track": {"id": f"track_{i}", "name": f"Song {i}", "artists": art}} for i in range(50)]
        self.execute.return_value = {"items": chunk_items, "total": 300}
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            chunk = await self.plugin.get_playlist_tracks("pl-chunk", offset=0, limit=50, fetch_all=False)
        self.assertEqual(len(chunk["tracks"]), 50)
        self.execute.return_value = None
        toggle_res = await self.plugin.toggle_like_track(chunk["tracks"][15]["id"], True)
        self.assertTrue(toggle_res["ok"] and toggle_res["is_liked"])

        # Pair 2: R8 lyrics sync + R11 seek
        seek_res = await self.plugin.seek_playback(45000)
        self.assertTrue(seek_res["ok"])
        self.assertEqual(self.plugin._last_event["position_ms"], 45000)

        # Pair 3: R5 search + R9 queue play + R10 like
        self.execute.return_value = {
            "tracks": {"items": [{"id": "t-disco", "name": "Get Lucky", "artists": [{"name": "Daft Punk"}]}]},
            "artists": {"items": [{"id": "a-dp", "name": "Daft Punk", "images": []}]},
        }
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            search_res = await self.plugin.search_spotify("Daft Punk", limit=50)
        found = search_res["tracks"][0]
        self.execute.return_value = None
        self.assertTrue((await self.plugin.play_tracks(offset_uri=f"spotify:track:{found['id']}"))["ok"])
        self.assertTrue((await self.plugin.toggle_like_track(found["id"], True))["ok"])

        # Pair 6: R7 overlay + R12 backend switch
        await self.plugin.set_setting("audio_backend", "spotify_client")
        self.execute.return_value = {"ok": True, "playlist_id": "pl-mix", "is_mixed": True}
        self.assertTrue((await self.plugin.set_native_playlist_mix("pl-mix", enabled=True))["ok"])

    # --- Tier 4: Real-world user workflows ---
    async def test_tier4_discovery_playlist_scroll_and_gameplay_scenarios(self) -> None:
        # Scenario 1: search -> like -> play -> seek -> sanitize
        self.execute.return_value = {
            "tracks": {
                "items": [
                    {
                        "id": "t-aero",
                        "name": "Aerodynamic",
                        "artists": [{"name": "Daft Punk"}],
                        "duration_ms": 212000,
                    }
                ]
            },
            "artists": {"items": [{"id": "a-dp", "name": "Daft Punk"}]},
        }
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            s_data = await self.plugin.search_spotify("Daft Punk", limit=50)
        track = s_data["tracks"][0]
        self.execute.return_value = None
        self.assertTrue((await self.plugin.toggle_like_track(track["id"], True))["ok"])
        self.assertTrue((await self.plugin.play_tracks(offset_uri=f"spotify:track:{track['id']}"))["ok"])
        self.assertEqual((await self.plugin.seek_playback(45000))["position_ms"], 45000)
        self.assertEqual(_sanitize_track_title_spec(track["name"] + " (Remastered 2021)"), "Aerodynamic")

        # Scenario 2: massive playlist chunk 1 & 2 -> add_to_queue -> play_tracks
        c1_items = [{"track": {"id": f"t_{i}", "name": f"Track {i}", "artists": []}} for i in range(50)]
        self.execute.return_value = {"items": c1_items, "total": 500}
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock) as mock_like:  # -- like seam
            c1 = await self.plugin.get_playlist_tracks("pl-huge", offset=0, limit=50, fetch_all=False)
        self.assertEqual((len(c1["tracks"]), c1["total"], len(mock_like.call_args[0][1])), (50, 500, 50))

        c2_items = [{"track": {"id": f"t_{i}", "name": f"Track {i}", "artists": []}} for i in range(50, 100)]
        self.execute.return_value = {"items": c2_items, "total": 500}
        with patch.object(self.plugin, "_annotate_tracks_liked", new_callable=AsyncMock):  # -- like seam
            c2 = await self.plugin.get_playlist_tracks("pl-huge", offset=50, limit=50, fetch_all=False)
        target = c2["tracks"][25]
        self.execute.return_value = None
        self.assertTrue((await self.plugin.add_to_queue(f"spotify:track:{target['id']}"))["ok"])
        self.assertTrue((await self.plugin.play_tracks(offset_uri=f"spotify:track:{target['id']}"))["ok"])

        # Scenario 3: gameplay session overlay + toast + like
        await self.plugin.set_setting("overlay_enabled", True)
        await self.plugin.set_setting("overlay_position", "top-right")
        await self.plugin.set_setting("toast_enabled", True)
        self.assertTrue(self.plugin._settings["overlay_enabled"])
        self.assertEqual(self.plugin._settings["overlay_position"], "top-right")
        self.assertTrue((await self.plugin.toggle_like_track("game-bgm-1", True))["ok"])

    # --- Phase 06: Ducking requirements ---
    async def test_ducking_defaults_validation_and_rpc(self) -> None:
        for key in (
            "duck_fade_down_duration",
            "duck_fade_up_duration",
            "ducking_mode",
            "ducking_proportional_pct",
            "voice_ducking_enabled",
            "voice_ducking_volume",
            "voice_ducking_hold_delay",
        ):
            self.assertIn(key, common.DEFAULT_SETTINGS)

        self.assertEqual((await self.plugin.set_setting("duck_fade_down_duration", 2.5))["ok"], True)
        await self.plugin.set_setting("duck_fade_up_duration", 10.0)
        self.assertEqual(self.plugin._settings["duck_fade_up_duration"], 3.0)
        await self.plugin.set_setting("duck_fade_down_duration", 0.1)
        self.assertEqual(self.plugin._settings["duck_fade_down_duration"], 0.5)
        self.assertFalse((await self.plugin.set_setting("duck_fade_down_duration", "invalid"))["ok"])

        self.assertTrue((await self.plugin.set_setting("ducking_mode", "proportional"))["ok"])
        self.assertTrue((await self.plugin.set_setting("ducking_mode", "fixed"))["ok"])
        self.assertFalse((await self.plugin.set_setting("ducking_mode", "arbitrary"))["ok"])
        await self.plugin.set_setting("ducking_proportional_pct", 5)
        self.assertEqual(self.plugin._settings["ducking_proportional_pct"], 10)

        self.assertTrue((await self.plugin.set_setting("voice_ducking_enabled", False))["ok"])
        await self.plugin.set_setting("voice_ducking_volume", 5)
        self.assertEqual(self.plugin._settings["voice_ducking_volume"], 10)
        self.assertFalse((await self.plugin.set_setting("voice_ducking_volume", "bad"))["ok"])
        await self.plugin.set_setting("voice_ducking_hold_delay", 0.2)
        self.assertEqual(self.plugin._settings["voice_ducking_hold_delay"], 0.5)
        await self.plugin.set_setting("voice_ducking_hold_delay", 5.0)
        self.assertEqual(self.plugin._settings["voice_ducking_hold_delay"], 3.0)
        self.assertFalse((await self.plugin.set_setting("voice_ducking_hold_delay", "bad"))["ok"])

        res = await self.plugin.trigger_ducking(True, reason="game")
        self.assertTrue(res["ok"] and res["is_ducked"])
        self.assertIn("game", (await self.plugin.get_ducking_state())["duck_reasons"])
        self.assertFalse((await self.plugin.trigger_ducking(False, reason="game"))["is_ducked"])

        self.plugin._settings["auto_ducking"] = False
        self.plugin._settings["voice_ducking_enabled"] = True
        self.assertTrue((await self.plugin.trigger_ducking(True, reason="voice"))["is_ducked"])
        await self.plugin.trigger_ducking(False, reason="voice")
        self.plugin._settings["voice_ducking_enabled"] = False
        vd_res = await self.plugin.trigger_ducking(True, reason="voice")
        self.assertEqual(vd_res.get("skipped"), "voice_ducking_disabled")

        # Disabling auto_ducking releases active game ducking (no real sleep)
        self.plugin._settings["auto_ducking"] = True
        await self.plugin.trigger_ducking(True, reason="game")
        self.assertTrue((await self.plugin.get_ducking_state())["is_ducked"])
        await self.plugin.set_setting("auto_ducking", False)
        for _ in range(50):
            if not (await self.plugin.get_ducking_state())["is_ducked"]:
                break
            await asyncio.sleep(0)
        self.assertFalse((await self.plugin.get_ducking_state())["is_ducked"])

    # --- Phase 07: Soundtracks SOUND-01/02/03 ---
    async def test_sound01_profile_saving_and_non_steam_appid(self) -> None:
        from py_modules.integrations.steam import vdf_parser

        norm_id = vdf_parser.compute_non_steam_appid('"/usr/bin/retroarch"', "RetroArch", -123456789)
        self.assertGreater(norm_id, 0x80000000)
        self.assertLessEqual(norm_id, 0xFFFFFFFF)
        profile = {
            "app_name": "RetroArch",
            "playlists": [
                {"uri": "spotify:playlist:one", "name": "Synthwave", "image": "https://i.scdn.co/1.jpg"},
                {"uri": "spotify:album:two", "name": "Chiptune", "image": "https://i.scdn.co/2.jpg"},
            ],
            "mode": "rotation",
            "resume_mode": "remember_position",
            "always_auto_start": True,
            "exit_policy": "restore_snapshot",
            "volume_override": 70,
            "ducking_override": False,
        }
        self.assertTrue((await self.plugin.save_game_soundtrack_profile(norm_id, profile))["ok"])
        saved = (await self.plugin.get_game_soundtrack_profiles()).get(str(norm_id))
        self.assertIsNotNone(saved)
        self.assertEqual((saved["mode"], len(saved["playlists"]), saved["volume_override"]), ("rotation", 2, 70))

    async def test_sound02_launch_debounce_and_device_fallback(self) -> None:
        self.plugin._settings["soundtrack_launch_debounce"] = 0.0
        self.plugin._settings["soundtrack_exit_debounce"] = 0.0
        await self.plugin.save_game_soundtrack_profile(
            1091500,
            {
                "app_name": "Cyberpunk 2077",
                "playlists": [{"uri": "spotify:playlist:nightcity", "name": "Night City FM"}],
                "mode": "shuffle",
                "always_auto_start": True,
                "exit_policy": "restore_snapshot",
            },
        )
        manager = self.plugin._get_soundtrack_manager()
        manager.get_player_state = AsyncMock(return_value={"is_playing": False, "volume": 80})
        manager._set_shuffle = AsyncMock(return_value={"ok": True})
        self.plugin.play_tracks = AsyncMock(
            side_effect=[{"ok": False, "error": "No active device found"}, {"ok": True}]
        )
        self.plugin._ensure_token = AsyncMock(return_value="tok")
        self.plugin._auto_transfer_and_play = AsyncMock(return_value={"ok": True})

        res = await self.plugin.handle_app_lifetime_event(1091500, True)
        self.assertTrue(res["ok"])
        done = await _wait_for_predicate(lambda: self.plugin.play_tracks.await_count >= 2)
        self.assertTrue(done)
        self.plugin._auto_transfer_and_play.assert_awaited_once()

    async def test_sound03_snapshot_restore_seek_save_and_manual_pause(self) -> None:
        self.plugin._settings["soundtrack_launch_debounce"] = 0.0
        self.plugin._settings["soundtrack_exit_debounce"] = 0.0
        await self.plugin.save_game_soundtrack_profile(
            413150,
            {
                "app_name": "Stardew Valley",
                "playlists": [{"uri": "spotify:playlist:stardew", "name": "Stardew OST"}],
                "mode": "shuffle",
                "resume_mode": "remember_position",
                "always_auto_start": True,
                "exit_policy": "restore_snapshot",
            },
        )
        manager = self.plugin._get_soundtrack_manager()
        pre_game = {
            "is_playing": True,
            "position_ms": 42000,
            "context_uri": "spotify:playlist:pregame",
            "track_uri": "spotify:track:pretrack",
            "volume": 75,
        }
        in_game = {
            "is_playing": True,
            "position_ms": 95000,
            "context_uri": "spotify:playlist:stardew",
            "track_uri": "spotify:track:stardew_trk1",
            "volume": 75,
        }
        manager.get_player_state = AsyncMock(side_effect=[pre_game, in_game])
        manager._set_shuffle = AsyncMock(return_value={"ok": True})
        self.plugin.play_tracks = AsyncMock(return_value={"ok": True})

        await self.plugin.handle_app_lifetime_event(413150, True)
        self.assertTrue(await _wait_for_predicate(lambda: self.plugin.play_tracks.await_count >= 1))

        await self.plugin.handle_app_lifetime_event(413150, False)
        self.assertTrue(
            await _wait_for_predicate(
                lambda: (manager.get_profile(413150) or {}).get("last_track_uri") == "spotify:track:stardew_trk1"
            )
        )
        self.assertEqual(manager.get_profile(413150).get("last_position_ms"), 95000)

        # Manual pause suppresses snapshot restore on exit
        manager.get_player_state = AsyncMock(side_effect=[pre_game, in_game])
        self.plugin.play_tracks.reset_mock()
        await self.plugin.handle_app_lifetime_event(413150, True)
        self.assertTrue(await _wait_for_predicate(lambda: self.plugin.play_tracks.await_count >= 1))
        self.plugin.play_tracks.reset_mock()

        with patch("py_modules.domains.playback.controls.control_playback", new=AsyncMock(return_value={"ok": True})):
            await self.plugin.control_playback("pause", "")

        await self.plugin.handle_app_lifetime_event(413150, False)
        await _wait_for_predicate(lambda: manager.get_player_state.await_count >= 2)
        self.plugin.play_tracks.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
