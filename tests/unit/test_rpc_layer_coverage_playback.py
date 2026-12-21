"""Playback and Library RPC mixin coverage tests (split from test_rpc_layer_coverage.py)."""

from __future__ import annotations

import asyncio
import contextlib
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from py_modules.rpc import (
    library_mixin,
    playback_mixin,
)
from tests.unit.test_rpc_layer_coverage import _DummyPlugin, _inline_exec


class TestPlaybackRpcMixin(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.p = _DummyPlugin()

    async def test_all_playback_rpcs(self) -> None:
        sm = MagicMock()
        sa = MagicMock()
        sa.evaluate_state = AsyncMock()
        self.p._soundtrack_manager = sm
        self.p._spectrum_analyzer = sa
        self.p._poll_play_state = "playing"

        pg = MagicMock()
        pg.get_status_dict.return_value = {"eco": False}
        self.p._power_governor = pg

        with contextlib.ExitStack() as stack:
            for fn in (
                "control_playback",
                "set_playback_speed",
                "auto_transfer_and_play",
                "seek_playback",
                "set_shuffle",
                "set_repeat",
                "toggle_like_track",
                "play_tracks",
                "get_devices",
                "transfer_playback",
                "pull_playback_to_deck",
                "quick_play_pinned",
                "play_ai_dj",
            ):
                stack.enter_context(
                    patch.object(
                        playback_mixin.playback_controls, fn, new_callable=AsyncMock, return_value={"ok": True}
                    )
                )
            stack.enter_context(
                patch.object(
                    playback_mixin.playback_controls,
                    "check_tracks_liked",
                    new_callable=AsyncMock,
                    return_value={"t1": True},
                )
            )
            m_ann = stack.enter_context(
                patch.object(playback_mixin.playback_controls, "annotate_tracks_liked", new_callable=AsyncMock)
            )
            for fn in ("get_queue", "add_to_queue", "reorder_queue_track", "remove_queue_track", "clear_queue"):
                stack.enter_context(
                    patch.object(playback_mixin.playback_queue, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            stack.enter_context(
                patch.object(
                    playback_mixin.volume, "set_overlay_muted_rpc", new_callable=AsyncMock, return_value={"ok": True}
                )
            )
            stack.enter_context(
                patch(
                    "py_modules.integrations.cdp.canvas.get_track_canvas_url",
                    return_value={"ok": True, "canvas_url": ""},
                )
            )
            stack.enter_context(patch.object(playback_mixin, "_exec", side_effect=_inline_exec))  # -- rpc seam
            stack.enter_context(
                patch.object(
                    playback_mixin.library_discovery,
                    "get_track_recommendations",
                    new_callable=AsyncMock,
                    return_value={"ok": True},
                )
            )
            stack.enter_context(
                patch.object(
                    playback_mixin.rpc_playback, "start_radio", new_callable=AsyncMock, return_value={"ok": True}
                )
            )
            for fn in ("get_lyrics", "get_track_lyrics_offset", "set_track_lyrics_offset", "clear_lyrics_cache"):
                stack.enter_context(
                    patch.object(playback_mixin.playback_lyrics, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            stack.enter_context(
                patch.object(
                    playback_mixin.system, "shutdown_system", new_callable=AsyncMock, return_value={"ok": True}
                )
            )
            for fn in ("start_spotify_jam", "get_jam_status", "end_spotify_jam"):
                stack.enter_context(
                    patch.object(playback_mixin.library_jam, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            stack.enter_context(
                patch.object(playback_mixin.library_audio_features, "get_audio_features", return_value={"ok": True})
            )
            stack.enter_context(
                patch.object(
                    playback_mixin.library_playlists,
                    "smart_shuffle_playlist",
                    new_callable=AsyncMock,
                    return_value={"ok": True},
                )
            )
            _pp = playback_mixin.playback_polling
            _ec = stack.enter_context
            m_cf = _ec(patch.object(_pp, "_maybe_trigger_local_crossfade", new_callable=AsyncMock))  # -- rpc seam
            stack.enter_context(
                patch.object(
                    playback_mixin.playback_polling, "_poll_playback", new_callable=AsyncMock, return_value=True
                )
            )  # -- rpc seam
            m_mon = stack.enter_context(
                patch.object(playback_mixin.lifecycle, "_monitor_process", new_callable=AsyncMock)  # -- rpc seam
            )  # -- rpc seam
            m_poll = stack.enter_context(
                patch.object(playback_mixin.playback_polling, "_poll_api_loop", new_callable=AsyncMock)  # -- rpc seam
            )  # -- rpc seam
            self.assertTrue((await self.p.control_playback("play_pause"))["ok"])
            sm.record_manual_pause.assert_called_once()
            sa.evaluate_state.assert_awaited_once()
            self.p._soundtrack_manager = None
            self.p._spectrum_analyzer = None
            self.assertTrue((await self.p.control_playback("next"))["ok"])
            self.assertTrue((await self.p.set_playback_speed(1.25))["ok"])
            self.assertTrue((await self.p._auto_transfer_and_play("tok"))["ok"])
            self.assertTrue((await self.p.seek_playback(1000))["ok"])
            self.assertTrue((await self.p.set_shuffle(True))["ok"])
            self.assertTrue((await self.p.set_repeat("track"))["ok"])
            self.assertEqual(await self.p._check_tracks_liked("tok", ["t1"]), {"t1": True})
            await self.p._annotate_tracks_liked("tok", [])
            m_ann.assert_awaited_once()
            self.assertTrue((await self.p.toggle_like_track("t1"))["ok"])
            self.assertTrue((await self.p.get_queue())["ok"])
            self.assertTrue((await self.p.add_to_queue("spotify:track:1"))["ok"])
            self.assertTrue((await self.p.reorder_queue_track(0, 1))["ok"])
            self.assertTrue((await self.p.remove_queue_track(0))["ok"])
            self.assertTrue((await self.p.clear_queue())["ok"])
            self.assertFalse(self.p.get_sleep_timer_status()["active"])
            self.assertTrue((await self.p.set_sleep_timer(5))["ok"])
            await self.p._sleep_timer_worker()
            self.assertTrue((await self.p.set_overlay_muted(True))["ok"])
            self.assertTrue((await self.p.get_track_canvas("spotify:track:1"))["ok"])
            self.p._power_governor = None
            self.assertTrue((await self.p.get_track_canvas("spotify:track:1"))["ok"])
            self.assertTrue((await self.p.get_track_recommendations("t1"))["ok"])
            self.assertTrue((await self.p.start_radio("track", "t1"))["ok"])
            self.assertTrue((await self.p.get_lyrics("t", "a"))["ok"])
            self.assertTrue((await self.p.get_track_lyrics_offset("t1"))["ok"])
            self.assertTrue((await self.p.set_track_lyrics_offset("t1", 100))["ok"])
            self.assertTrue((await self.p.clear_lyrics_cache())["ok"])
            self.assertTrue((await self.p._shutdown_system())["ok"])
            self.assertTrue((await self.p.play_tracks())["ok"])
            self.assertTrue((await self.p.get_devices())["ok"])
            self.assertTrue((await self.p.transfer_playback("d1"))["ok"])
            self.assertTrue((await self.p.pull_playback_to_deck())["ok"])
            self.assertTrue((await self.p.quick_play_pinned("uri"))["ok"])
            self.assertTrue((await self.p.play_ai_dj())["ok"])
            self.assertTrue((await self.p.start_spotify_jam())["ok"])
            self.assertTrue((await self.p.get_jam_status())["ok"])
            self.assertTrue((await self.p.end_spotify_jam())["ok"])
            self.assertTrue((await self.p.get_audio_features(["t1"]))["ok"])
            self.assertTrue((await self.p.smart_shuffle_playlist("pl1"))["ok"])
            await self.p._maybe_trigger_local_crossfade("t1", True, 1, 2)
            m_cf.assert_awaited_once()
            self.assertTrue(await self.p._poll_playback())
            await self.p._monitor_process()
            m_mon.assert_awaited_once()
            await self.p._poll_api_loop()
            m_poll.assert_awaited_once()

        # Error branches
        with (
            patch.object(playback_mixin, "_exec", side_effect=RuntimeError("boom")),  # -- rpc seam
            patch.object(
                playback_mixin.library_playlists,
                "smart_shuffle_playlist",
                new_callable=AsyncMock,
                side_effect=RuntimeError("boom"),
            ),
        ):
            self.assertTrue((await self.p.get_track_canvas("u"))["fallback"])
            self.assertFalse((await self.p.get_audio_features(["t1"]))["ok"])
            self.assertFalse((await self.p.smart_shuffle_playlist("pl1"))["ok"])

    async def test_monitor_and_poll_task_lifecycle(self) -> None:
        async def _hang() -> None:
            await asyncio.Event().wait()

        with patch.object(
            playback_mixin, "spawn_supervised", side_effect=lambda _s, _n, _fn: asyncio.create_task(_hang())
        ):
            self.p._start_monitor()
            self.p._start_api_poll()
            mon = self.p._monitor_task
            poll = self.p._api_poll_task
            # Already running -> no-op
            self.p._start_monitor()
            self.p._start_api_poll()
            self.assertIs(self.p._monitor_task, mon)
            self.assertIs(self.p._api_poll_task, poll)
            await self.p._stop_api_poll()
            await self.p._stop_monitor()
            # Already stopped -> no-op
            await self.p._stop_api_poll()
            await self.p._stop_monitor()


class TestLibraryRpcMixin(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.p = _DummyPlugin()

    async def test_delegated_library_rpcs(self) -> None:
        with contextlib.ExitStack() as stack:
            m_save = stack.enter_context(patch.object(library_mixin.common, "_save_settings"))  # -- rpc seam
            for fn in (
                "get_playlists",
                "add_track_to_playlist",
                "get_playlist_folders",
                "manage_playlist_folder",
                "set_native_playlist_mix",
                "create_playlist",
                "update_playlist_details",
                "delete_playlist",
                "reorder_playlist_tracks",
                "remove_track_from_playlist",
                "scan_playlist_issues",
                "clean_playlist_tracks",
                "undo_playlist_clean",
            ):
                stack.enter_context(
                    patch.object(library_mixin.library_playlists, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            stack.enter_context(
                patch.object(
                    library_mixin.library_playlists,
                    "sync_native_spotify_folders",
                    new_callable=AsyncMock,
                    return_value=[],
                )
            )
            for fn in ("get_playlist_tracks", "get_artist_info", "get_artist_all_tracks"):
                stack.enter_context(
                    patch.object(library_mixin.rpc_library, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            for fn in (
                "get_liked_tracks",
                "get_saved_albums",
                "get_album_tracks",
                "get_followed_artists",
                "get_artist_albums",
                "get_artist_top_tracks",
                "get_recently_played",
                "get_image",
            ):
                stack.enter_context(
                    patch.object(library_mixin.library_catalog, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            for fn in ("get_saved_episodes", "get_saved_shows", "get_show_episodes"):
                stack.enter_context(
                    patch.object(library_mixin.library_podcasts, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            for fn in (
                "get_discovery_feed",
                "get_search_browse_categories",
                "get_browse_category_playlists",
                "search_spotify",
                "get_new_drops",
                "refresh_new_drops",
            ):
                stack.enter_context(
                    patch.object(library_mixin.library_discovery, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            for fn in ("get_offline_outbox_state", "clear_offline_outbox", "dismiss_failed_outbox_items"):
                stack.enter_context(patch.object(library_mixin.library_offline, fn, return_value={"ok": True}))
            for fn in (
                "replay_offline_mutations",
                "toggle_offline_download",
                "get_offline_status",
                "get_offline_downloads_list",
                "remove_all_offline_downloads",
                "set_offline_storage_path",
                "set_travel_mode",
            ):
                stack.enter_context(
                    patch.object(library_mixin.library_offline, fn, new_callable=AsyncMock, return_value={"ok": True})
                )
            _lo = library_mixin.library_offline
            stack.enter_context(patch.object(_lo, "_get_offline_storage_path", return_value="/tmp"))  # -- rpc seam
            stack.enter_context(
                patch.object(library_mixin.library_offline, "_get_offline_min_free_gb", return_value=2.0)  # -- rpc seam
            )  # -- rpc seam
            stack.enter_context(
                patch.object(library_mixin.library_offline, "_is_cdp_not_ready_error", return_value=True)  # -- rpc seam
            )  # -- rpc seam
            library_mixin._save_settings({"x": 1})
            m_save.assert_called_once()
            self.assertTrue((await self.p.get_playlists())["ok"])
            self.assertTrue((await self.p.get_playlist_tracks("p1"))["ok"])
            self.assertTrue((await self.p.add_track_to_playlist("p1", "u"))["ok"])
            self.assertEqual(await self.p._sync_native_spotify_folders(), [])
            self.assertTrue((await self.p.get_playlist_folders())["ok"])
            self.assertTrue((await self.p.manage_playlist_folder("add"))["ok"])
            self.assertTrue((await self.p.set_native_playlist_mix("p1"))["ok"])
            self.assertTrue((await self.p.create_playlist("n"))["ok"])
            self.assertTrue((await self.p.update_playlist_details("p1", "n"))["ok"])
            self.assertTrue((await self.p.delete_playlist("p1"))["ok"])
            self.assertTrue((await self.p.reorder_playlist_tracks("p1", 0, 1))["ok"])
            self.assertTrue((await self.p.remove_track_from_playlist("p1", "u"))["ok"])
            self.assertTrue((await self.p.get_liked_tracks())["ok"])
            self.assertTrue((await self.p.get_saved_episodes())["ok"])
            self.assertTrue((await self.p.get_saved_shows())["ok"])
            self.assertTrue((await self.p.get_show_episodes("s1"))["ok"])
            self.assertTrue((await self.p.get_saved_albums())["ok"])
            self.assertTrue((await self.p.get_album_tracks("a1"))["ok"])
            self.assertTrue((await self.p.get_followed_artists())["ok"])
            self.assertTrue((await self.p.get_artist_albums("a1"))["ok"])
            self.assertTrue((await self.p.get_artist_top_tracks("a1"))["ok"])
            self.assertTrue((await self.p.get_artist_info("a1"))["ok"])
            self.assertTrue((await self.p.get_artist_all_tracks("a1"))["ok"])
            self.assertTrue((await self.p.get_recently_played())["ok"])
            self.assertTrue((await self.p.get_discovery_feed())["ok"])
            self.assertTrue((await self.p.get_search_browse_categories())["ok"])
            self.assertTrue((await self.p.get_browse_category_playlists("c1"))["ok"])
            self.assertTrue((await self.p.search_spotify("q"))["ok"])
            self.assertTrue((await self.p.get_offline_outbox_state())["ok"])
            self.assertTrue((await self.p.replay_offline_mutations())["ok"])
            self.assertTrue((await self.p.clear_offline_outbox())["ok"])
            self.assertTrue((await self.p.dismiss_failed_outbox_items())["ok"])
            self.assertTrue((await self.p.get_image("https://i.scdn.co/a"))["ok"])
            self.assertEqual(self.p._get_offline_storage_path(), "/tmp")
            self.assertEqual(self.p._get_offline_min_free_gb(), 2.0)
            self.assertTrue(self.p._is_cdp_not_ready_error({}))
            self.assertTrue((await self.p.toggle_offline_download("u"))["ok"])
            self.assertTrue((await self.p._get_offline_status())["ok"])
            self.assertTrue((await self.p.get_offline_downloads_list())["ok"])
            self.assertTrue((await self.p.remove_all_offline_downloads())["ok"])
            self.assertTrue((await self.p.set_offline_storage_path("/tmp"))["ok"])
            self.assertTrue((await self.p.set_travel_mode(True))["ok"])
            self.assertTrue((await self.p.scan_playlist_issues("p1"))["ok"])
            self.assertTrue((await self.p.clean_playlist_tracks("p1", []))["ok"])
            self.assertTrue((await self.p.undo_playlist_clean("u1"))["ok"])
            self.assertTrue((await self.p.get_new_drops())["ok"])
            self.assertTrue((await self.p.refresh_new_drops())["ok"])

        with (
            patch.object(
                library_mixin.library_playlists,
                "scan_playlist_issues",
                new_callable=AsyncMock,
                side_effect=RuntimeError("e"),
            ),
            patch.object(
                library_mixin.library_playlists,
                "clean_playlist_tracks",
                new_callable=AsyncMock,
                side_effect=RuntimeError("e"),
            ),
            patch.object(
                library_mixin.library_playlists,
                "undo_playlist_clean",
                new_callable=AsyncMock,
                side_effect=RuntimeError("e"),
            ),
            patch.object(
                library_mixin.library_discovery, "get_new_drops", new_callable=AsyncMock, side_effect=RuntimeError("e")
            ),
            patch.object(
                library_mixin.library_discovery,
                "refresh_new_drops",
                new_callable=AsyncMock,
                side_effect=RuntimeError("e"),
            ),
        ):
            self.assertFalse((await self.p.scan_playlist_issues("p1"))["ok"])
            self.assertFalse((await self.p.clean_playlist_tracks("p1", []))["ok"])
            self.assertFalse((await self.p.undo_playlist_clean("u1"))["ok"])
            self.assertFalse((await self.p.get_new_drops())["ok"])
            self.assertFalse((await self.p.refresh_new_drops())["ok"])

    async def test_local_music_rpcs_full_branches(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            song = Path(td) / "track.flac"
            song.write_bytes(b"fake")

            fake_scanner = MagicMock()
            fake_scanner.scan.return_value = {"added": 1}
            fake_scanner.get_configured_roots.return_value = [{"path": td}]

            fake_storage = MagicMock()
            fake_storage.list_local_tracks.return_value = [
                {"path": str(song), "artist": "Art", "album": "Alb", "year": 2024, "cover_key": "abc"},
                {"path": str(Path(td) / "other.mp3"), "artist": "Art", "album": "Alb", "cover_key": ""},
            ]
            self.p._storage = fake_storage
            self.p._ctx = SimpleNamespace(services={})

            fake_player = MagicMock()
            fake_player.play_file = AsyncMock(return_value={"ok": True})
            fake_player.pause = AsyncMock(return_value={"ok": True})
            fake_player.resume = AsyncMock(return_value={"ok": True})
            fake_player.stop = AsyncMock(return_value={"ok": True})
            fake_player.next_track = AsyncMock(return_value={"ok": True})
            fake_player.previous_track = AsyncMock(return_value={"ok": True})
            fake_player.seek = AsyncMock(return_value={"ok": True})
            fake_player.play_next.return_value = {"ok": True}

            with (
                patch.object(library_mixin, "LocalMusicScanner", return_value=fake_scanner),
                patch.object(library_mixin, "LocalPlayerManager", return_value=fake_player),
                patch.object(library_mixin, "_exec", side_effect=_inline_exec),  # -- rpc seam
                patch.object(library_mixin, "resolve_allowed_user_dir", return_value=Path(td)),
                patch.object(library_mixin, "_save_settings"),  # -- rpc seam
            ):
                self.assertTrue((await self.p.scan_local_music(True))["ok"])
                # Second call reuses existing scanner
                lib = await self.p.get_local_library("invalid_mode", "a")
                self.assertEqual(lib["group_by"], "all")
                self.assertEqual(len(lib["artists"]), 1)

                # Non-list raw_tracks branch and storage=None branch
                fake_storage.list_local_tracks.return_value = None
                self.assertEqual((await self.p.get_local_library("tracks"))["tracks"], [])
                self.p._storage = None
                self.assertEqual((await self.p.get_local_library("tracks"))["tracks"], [])
                self.p._storage = fake_storage

                # First _get_local_player with ctx=None
                self.p._local_player = None
                self.p._ctx = None
                self.assertTrue((await self.p.play_local_track(str(song)))["ok"])
                self.p._ctx = SimpleNamespace(services={})
                self.p._local_player = None

                # play_local_track validation & happy path
                self.assertFalse((await self.p.play_local_track(""))["ok"])
                self.assertFalse((await self.p.play_local_track("bad\x00path"))["ok"])
                self.assertTrue((await self.p.play_local_track(str(song), [str(song), ""]))["ok"])

                # control_local_playback all actions
                for act in ("pause", "resume", "stop", "next", "previous"):
                    self.assertTrue((await self.p.control_local_playback(act))["ok"])
                self.assertFalse((await self.p.control_local_playback("seek", None))["ok"])
                self.assertFalse((await self.p.control_local_playback("seek", True))["ok"])
                self.assertTrue((await self.p.control_local_playback("seek", 5000))["ok"])
                self.assertFalse((await self.p.control_local_playback("bogus"))["ok"])

                # queue_local_track_next
                self.assertFalse((await self.p.queue_local_track_next(""))["ok"])
                self.assertTrue((await self.p.queue_local_track_next(str(song)))["ok"])

                # add/remove local music folder
                self.assertFalse((await self.p.add_local_music_folder(""))["ok"])
                self.assertFalse((await self.p.add_local_music_folder("a\x07b"))["ok"])
                self.assertTrue((await self.p.add_local_music_folder(td))["ok"])
                # Duplicate folder branch
                self.assertTrue((await self.p.add_local_music_folder(td))["ok"])
                self.assertFalse((await self.p.remove_local_music_folder(""))["ok"])
                self.assertTrue((await self.p.remove_local_music_folder(td))["ok"])

                # add_local_music_folder ValueError branch
                with patch.object(library_mixin, "resolve_allowed_user_dir", side_effect=ValueError("denied")):
                    self.assertFalse((await self.p.add_local_music_folder("/etc"))["ok"])

                # refresh_local_track_metadata branches
                self.assertFalse((await self.p.refresh_local_track_metadata(""))["ok"])
                self.assertFalse((await self.p.refresh_local_track_metadata("/outside/file.mp3"))["ok"])
                self.assertFalse((await self.p.refresh_local_track_metadata(str(Path(td) / "missing.mp3")))["ok"])

                meta = SimpleNamespace(
                    title="T",
                    artist="A",
                    album="Al",
                    album_artist="AA",
                    track_number=1,
                    year=2024,
                    duration_ms=1000,
                    format="flac",
                    cover_bytes=None,
                    cover_mime=None,
                )
                fake_storage.list_local_tracks.return_value = [
                    {"path": str(Path(td) / "other.mp3"), "cover_key": "skip"},
                    {"path": str(song), "cover_key": ""},
                ]
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch("py_modules.features.local_music.metadata.find_folder_cover", return_value=None),
                ):
                    res_empty = await self.p.refresh_local_track_metadata(str(song))
                self.assertTrue(res_empty["ok"])
                fake_storage.list_local_tracks.return_value = [
                    {"path": str(Path(td) / "other.mp3"), "cover_key": "skip"},
                ]
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch(
                        "py_modules.features.local_music.metadata.find_folder_cover",
                        return_value=(b"img", "image/jpeg"),
                    ),
                    patch("py_modules.integrations.images.proxy.store_local_cover", return_value=""),
                ):
                    res_none_digest = await self.p.refresh_local_track_metadata(str(song))
                self.assertTrue(res_none_digest["ok"])
                fake_storage.list_local_tracks.return_value = [{"path": str(song), "cover_key": "existing_k"}]
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch(
                        "py_modules.features.local_music.metadata.find_folder_cover",
                        return_value=(b"img", "image/jpeg"),
                    ),
                    patch("py_modules.integrations.images.proxy.store_local_cover", return_value="new_digest"),
                ):
                    res = await self.p.refresh_local_track_metadata(str(song))
                self.assertTrue(res["ok"])
                self.assertEqual(res["track"]["cover_key"], "new_digest")

                # Error paths: parse_audio_metadata, storage, folder cover, store_local_cover
                fake_storage.list_local_tracks.side_effect = RuntimeError("db err")
                with patch.object(library_mixin, "parse_audio_metadata", side_effect=RuntimeError("parse")):
                    self.assertFalse((await self.p.refresh_local_track_metadata(str(song)))["ok"])
                with patch.object(library_mixin, "parse_audio_metadata", return_value=None):
                    self.assertFalse((await self.p.refresh_local_track_metadata(str(song)))["ok"])
                self.p._storage = None
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch("py_modules.features.local_music.metadata.find_folder_cover", side_effect=OSError("no")),
                ):
                    self.assertTrue((await self.p.refresh_local_track_metadata(str(song)))["ok"])
                meta.cover_bytes = b"img"
                meta.cover_mime = "image/png"
                with (
                    patch.object(library_mixin, "parse_audio_metadata", return_value=meta),
                    patch("py_modules.integrations.images.proxy.store_local_cover", side_effect=ValueError("bad")),
                ):
                    self.assertTrue((await self.p.refresh_local_track_metadata(str(song)))["ok"])
