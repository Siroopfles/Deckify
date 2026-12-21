"""Targeted offline unit tests for py_modules/domains/library coverage (Phase 38-05).

Covers error branches, empty/malformed responses, HTTP 403/404 fallbacks,
CDP fallbacks, disk-quota guardrails, travel-mode/outbox replay, and
pagination/caching paths across playlists.py, offline.py, podcasts.py,
discovery.py, and catalog.py with zero live network calls.
"""

from __future__ import annotations

import io
import unittest
import urllib.error
from types import SimpleNamespace
from unittest import mock

from py_modules.domains.library import (
    catalog,
    discovery,
    offline,
    playlists,
    podcasts,
)
from py_modules.integrations.spotify.client import SpotifyRateLimitError


def _http_error(code: int, body: str = "{}") -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        url="https://api.spotify.com/v1/test",
        code=code,
        msg=f"HTTP {code}",
        hdrs=None,  # type: ignore[arg-type]
        fp=io.BytesIO(body.encode("utf-8")),
    )


def _make_plugin(token: str | None = "tok-fake", settings: dict | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        _settings=dict(settings or {}),
        _current_user_id="",
        _process=None,
        _spotify_client_process=None,
        _active_device=None,
        _liked_cache=None,
        _bookmark_manager=None,
        _ensure_token=mock.AsyncMock(return_value=token),
        _annotate_tracks_liked=mock.AsyncMock(return_value=None),
        play_tracks=mock.AsyncMock(return_value={"ok": True}),
    )


async def _exec_sync(fn, *args, **kwargs):
    """Run synchronous function inline for deterministic offline testing."""
    kwargs.pop("timeout", None)
    return fn(*args, **kwargs)


class TestPlaylistsCoverage(unittest.IsolatedAsyncioTestCase):
    async def test_get_current_user_id_branches(self) -> None:
        plugin = _make_plugin()
        plugin._current_user_id = "  cached_u  "
        self.assertEqual(await playlists._get_current_user_id(plugin, "tok"), "cached_u")

        plugin._current_user_id = ""
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", return_value={"id": "fetched_u"}),
        ):
            self.assertEqual(await playlists._get_current_user_id(plugin, "tok"), "fetched_u")
            self.assertEqual(plugin._current_user_id, "fetched_u")

        plugin._current_user_id = ""
        with (
            mock.patch.object(playlists, "_exec", side_effect=RuntimeError("boom")),
        ):
            self.assertEqual(await playlists._get_current_user_id(plugin, "tok"), "")

    async def test_get_playlists_ownership_and_errors(self) -> None:
        no_tok = _make_plugin(token=None)
        self.assertFalse((await playlists.get_playlists(no_tok))["ok"])

        plugin = _make_plugin()
        api_payload = {
            "items": [
                None,
                {
                    "id": "p_sp",
                    "name": "Spotify Editorial",
                    "owner": {"id": "spotify"},
                    "collaborative": False,
                    "images": [],
                    "tracks": {"total": 5},
                },
                {
                    "id": "p_me",
                    "name": "Mine",
                    "owner": {"id": "u1"},
                    "collaborative": False,
                    "images": [],
                    "items": {"total": 12},
                },
                {
                    "id": "p_collab",
                    "name": "Collab",
                    "owner": {"id": "u2"},
                    "collaborative": True,
                    "images": [],
                    "tracks": {"total": 3},
                },
            ],
            "total": 4,
        }
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                playlists,
                "_spotify_api_request",
                side_effect=[api_payload, {"id": "u1"}],
            ),
            mock.patch.object(playlists, "annotate_offline_metadata"),
        ):
            res = await playlists.get_playlists(plugin)
            self.assertTrue(res["ok"])
            by_id = {p["id"]: p for p in res["playlists"]}
            self.assertFalse(by_id["p_sp"]["is_editable"])
            self.assertTrue(by_id["p_me"]["is_editable"])
            self.assertTrue(by_id["p_collab"]["is_editable"])

        with mock.patch.object(playlists, "_exec", side_effect=RuntimeError("api fail")):
            res = await playlists.get_playlists(plugin)
            self.assertFalse(res["ok"])

    def test_cached_mix_helpers(self) -> None:
        playlists._refresh_cached_mix_tracks("", [{"uri": "u"}])
        playlists._refresh_cached_mix_tracks("p1", [])
        self.assertEqual(playlists._get_cached_mix_tracks(""), [])
        self.assertEqual(playlists._get_cached_mix_meta(""), ("", ""))

        with mock.patch.object(playlists, "load_discovery_mixes_cache", return_value={"mixes": "bad"}):
            self.assertEqual(playlists._get_cached_mix_tracks("p1"), [])
            self.assertEqual(playlists._get_cached_mix_meta("p1"), ("", ""))

        cache_state = {
            "version": 2,
            "profiles": {
                "default": {
                    "mixes": [
                        "not-a-dict",
                        {"id": "mix1", "uri": "spotify:playlist:mix1", "name": "Old", "tracks": [{"uri": "t0"}]},
                    ]
                }
            },
        }
        saved: list[dict] = []
        with (
            mock.patch.object(playlists, "load_discovery_mixes_cache", return_value=cache_state),
            mock.patch.object(playlists, "save_discovery_mixes_cache", side_effect=saved.append),
        ):
            playlists._refresh_cached_mix_tracks(
                "mix1",
                [{"uri": "spotify:track:1"}],
                total=10,
                playlist_name="<b>New Mix</b>",
                playlist_description="<i>Fresh</i>",
            )
            self.assertTrue(saved)
            prof_saved = next(iter(saved[0]["profiles"].values()))
            self.assertEqual(prof_saved["mixes"][0]["name"], "New Mix")
            self.assertEqual(prof_saved["mixes"][0]["subtitle"], "Fresh")
            self.assertEqual(prof_saved["mixes"][0]["track_count"], 10)
            with mock.patch.object(playlists, "load_discovery_mixes_cache", return_value=saved[0]):
                self.assertEqual(playlists._get_cached_mix_tracks("mix1"), [{"uri": "spotify:track:1"}])
                self.assertEqual(playlists._get_cached_mix_meta("mix1"), ("New Mix", "Fresh"))
                self.assertEqual(playlists._get_cached_mix_tracks("missing"), [])
                self.assertEqual(playlists._get_cached_mix_meta("missing"), ("", ""))

        # Insert new core mix (daylist) when mixes is non-list
        bad_cache: dict = {"mixes": None}
        saved2: list[dict] = []
        with (
            mock.patch.object(playlists, "load_discovery_mixes_cache", return_value=bad_cache),
            mock.patch.object(playlists, "save_discovery_mixes_cache", side_effect=saved2.append),
        ):
            playlists._refresh_cached_mix_tracks(
                "37i9dQZF1EP6YuccBxUcC1",
                [{"uri": "spotify:track:d1", "image_url": "https://img/1"}],
                playlist_owner="spotify",
            )
            self.assertTrue(saved2)
            prof_saved2 = next(iter(saved2[0]["profiles"].values()))
            self.assertEqual(prof_saved2["mixes"][0]["kind"], "core")

        # Exception safety
        with mock.patch.object(playlists, "load_discovery_mixes_cache", side_effect=OSError("disk")):
            playlists._refresh_cached_mix_tracks("mix1", [{"uri": "u"}])

    async def test_get_playlist_tracks_fallbacks_and_errors(self) -> None:
        plugin = _make_plugin()
        self.assertFalse((await playlists.get_playlist_tracks(plugin, ""))["ok"])
        no_tok = _make_plugin(token=None)
        self.assertFalse((await playlists.get_playlist_tracks(no_tok, "p1"))["ok"])

        # Fallback /items 403 -> /tracks fails -> /playlists/{pid} succeeds
        raw_pl = {
            "name": "Fallback PL",
            "description": "<b>Desc</b>",
            "owner": {"id": "spotify"},
            "tracks": {
                "items": [
                    {"track": None},
                    {
                        "added_at": "2025-01-01",
                        "track": {
                            "id": "t1",
                            "name": "Song 1",
                            "artists": [{"id": "a1", "name": "Art"}],
                            "album": {"id": "alb1", "name": "Alb", "images": []},
                            "uri": "spotify:track:t1",
                            "duration_ms": 1000,
                        },
                    },
                ],
                "total": 2,
            },
        }
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                playlists,
                "_spotify_api_request",
                side_effect=[_http_error(403), _http_error(403), raw_pl],
            ),
            mock.patch.object(playlists, "_refresh_cached_mix_tracks"),
        ):
            res = await playlists.get_playlist_tracks(plugin, "spotify:playlist:p1")
            self.assertTrue(res["ok"])
            self.assertEqual(res["playlist_name"], "Fallback PL")
            self.assertEqual(res["playlist_description"], "Desc")
            self.assertEqual(len(res["tracks"]), 1)

        # Empty /items response -> CDP fallback success
        cdp_res = {
            "ok": True,
            "tracks": [{"id": "c1", "uri": "spotify:track:c1", "addedAt": "2025-02-02"}],
            "total": 1,
            "playlist_name": "CDP Mix",
            "playlist_description": "<p>From CDP</p>",
        }
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", return_value={"items": []}),
            mock.patch.object(playlists, "is_spotify_client_running", return_value=True),
            mock.patch.object(playlists, "_cdp_get_playlist_tracks", return_value=cdp_res),
            mock.patch.object(playlists, "_refresh_cached_mix_tracks"),
        ):
            res = await playlists.get_playlist_tracks(plugin, "p1")
            self.assertTrue(res["ok"])
            self.assertEqual(res["tracks"][0]["added_at"], "2025-02-02")
            self.assertEqual(res["playlist_name"], "CDP Mix")

        # Empty /items -> CDP fails -> cached mix fallback (annotate raises)
        plugin._annotate_tracks_liked.side_effect = RuntimeError("annotate fail")
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", return_value=None),
            mock.patch.object(playlists, "is_spotify_client_running", return_value=True),
            mock.patch.object(playlists, "_cdp_get_playlist_tracks", side_effect=RuntimeError("cdp err")),
            mock.patch.object(
                playlists,
                "_get_cached_mix_tracks",
                return_value=[{"id": "k1", "uri": "spotify:track:k1"}],
            ),
            mock.patch.object(playlists, "_get_cached_mix_meta", return_value=("Cached Name", "<b>Cached Desc</b>")),
        ):
            res = await playlists.get_playlist_tracks(plugin, "p1")
            self.assertTrue(res["ok"])
            self.assertTrue(res["cached"])
            self.assertEqual(res["playlist_name"], "Cached Name")
        plugin._annotate_tracks_liked.side_effect = None

        # Outer HTTPError 404 -> CDP ok
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(404)),
            mock.patch.object(playlists, "is_spotify_client_running", return_value=True),
            mock.patch.object(playlists, "_cdp_get_playlist_tracks", return_value=cdp_res),
            mock.patch.object(playlists, "_refresh_cached_mix_tracks"),
        ):
            res = await playlists.get_playlist_tracks(plugin, "p1")
            self.assertTrue(res["ok"])
            self.assertEqual(res["playlist_description"], "From CDP")

        # Outer HTTPError 403 -> CDP error -> cached mix fallback
        plugin._annotate_tracks_liked.side_effect = RuntimeError("annotate fail")
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(403)),
            mock.patch.object(playlists, "is_spotify_client_running", return_value=True),
            mock.patch.object(playlists, "_cdp_get_playlist_tracks", side_effect=RuntimeError("cdp down")),
            mock.patch.object(
                playlists,
                "_get_cached_mix_tracks",
                return_value=[{"id": "k2", "uri": "spotify:track:k2"}],
            ),
            mock.patch.object(playlists, "_get_cached_mix_meta", return_value=("Mix 2", "Sub 2")),
        ):
            res = await playlists.get_playlist_tracks(plugin, "p1")
            self.assertTrue(res["ok"])
            self.assertTrue(res["cached"])
        plugin._annotate_tracks_liked.side_effect = None

        # Outer HTTPError 500 -> error dict
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(500)),
        ):
            res = await playlists.get_playlist_tracks(plugin, "p1")
            self.assertFalse(res["ok"])

        # Outer generic exception
        with mock.patch.object(playlists, "_exec", side_effect=RuntimeError("boom")):
            res = await playlists.get_playlist_tracks(plugin, "p1")
            self.assertFalse(res["ok"])

    async def test_playlist_crud_and_folder_branches(self) -> None:
        plugin = _make_plugin(settings={"audio_backend": "spotify_client", "spotify_folder_tree": "bad"})
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                playlists,
                "_fetch_spotify_cdp_folder_tree",
                return_value=[{"id": "f1", "name": "Native", "playlists": [{"id": "p1"}]}],
            ),
            mock.patch.object(playlists, "_proxy_folder_tree_images", side_effect=lambda x: x),
            mock.patch.object(playlists, "_save_settings"),
        ):
            res = await playlists.get_playlist_folders(plugin)
            self.assertTrue(res["ok"])
            self.assertEqual(res["folders"][0]["id"], "f1")

        # CDP sync exception skipped gracefully
        with (
            mock.patch.object(playlists, "_exec", side_effect=RuntimeError("cdp off")),
            mock.patch.object(playlists, "_proxy_folder_tree_images", side_effect=lambda x: x),
        ):
            folders = await playlists.sync_native_spotify_folders(plugin)
            self.assertIsInstance(folders, list)

        # Folder management actions
        with (
            mock.patch.object(playlists, "_save_settings"),
            mock.patch.object(playlists, "_proxy_folder_tree_images", return_value=[]),
        ):
            self.assertFalse((await playlists.manage_playlist_folder(plugin, "create", name="  "))["ok"])
            created = await playlists.manage_playlist_folder(plugin, "create", name="Road", playlist_id="p1")
            self.assertTrue(created["ok"])
            fid = created["folders"][0]["id"]
            self.assertFalse((await playlists.manage_playlist_folder(plugin, "rename", fid, name=""))["ok"])
            self.assertFalse((await playlists.manage_playlist_folder(plugin, "rename", "nope", name="X"))["ok"])
            self.assertTrue((await playlists.manage_playlist_folder(plugin, "rename", fid, name="Drive"))["ok"])
            self.assertFalse((await playlists.manage_playlist_folder(plugin, "add_playlist", "", playlist_id=""))["ok"])
            self.assertFalse(
                (await playlists.manage_playlist_folder(plugin, "add_playlist", "nope", playlist_id="p2"))["ok"]
            )
            self.assertTrue(
                (await playlists.manage_playlist_folder(plugin, "add_playlist", fid, playlist_id="p2"))["ok"]
            )
            self.assertTrue(
                (await playlists.manage_playlist_folder(plugin, "add_playlist", fid, playlist_id="p2"))["ok"]
            )
            self.assertFalse(
                (await playlists.manage_playlist_folder(plugin, "remove_playlist", "", playlist_id=""))["ok"]
            )
            self.assertTrue(
                (await playlists.manage_playlist_folder(plugin, "remove_playlist", fid, playlist_id="p2"))["ok"]
            )
            self.assertFalse((await playlists.manage_playlist_folder(plugin, "unknown_act"))["ok"])
            saved = await playlists.manage_playlist_folder(
                plugin,
                "save",
                folders=[{"id": "s1", "name": "Saved", "playlist_ids": ["p9"]}],
            )
            self.assertEqual(saved["folders"][0]["id"], "s1")
            deleted = await playlists.manage_playlist_folder(plugin, "delete", folder_id="s1")
            self.assertEqual(deleted["folders"], [])

        # set_native_playlist_mix branches
        self.assertFalse((await playlists.set_native_playlist_mix(plugin, ""))["ok"])
        plugin._settings["audio_backend"] = "librespot"
        plugin.play_tracks.side_effect = RuntimeError("play err")
        res = await playlists.set_native_playlist_mix(plugin, "spotify:playlist:p1", play_now=True)
        self.assertFalse(res["ok"])
        plugin._settings["audio_backend"] = "spotify_client"
        plugin._settings["spotify_folder_tree"] = [
            {"id": "root", "playlists": [], "subfolders": [{"id": "sub", "playlists": [{"id": "p1"}]}]}
        ]
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "cdp_set_playlist_mix", return_value={"ok": True}),
            mock.patch.object(playlists, "_save_settings"),
        ):
            res = await playlists.set_native_playlist_mix(plugin, "p1", enabled=True, play_now=False)
            self.assertTrue(res["ok"])
            self.assertTrue(plugin._settings["spotify_folder_tree"][0]["subfolders"][0]["playlists"][0]["is_mixed"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "cdp_set_playlist_mix", return_value=None),
        ):
            self.assertFalse((await playlists.set_native_playlist_mix(plugin, "p1"))["ok"])
        with mock.patch.object(playlists, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await playlists.set_native_playlist_mix(plugin, "p1"))["ok"])

        # _cleanup_deleted_playlist_refs with non-dict settings and mixed entries
        self.assertEqual(playlists._cleanup_deleted_playlist_refs(SimpleNamespace(_settings=None), "p1"), ([], []))
        plugin._settings = {
            "pinned_playlists": ["p1", "p2", {"id": "p1"}, {"id": "p3"}, 123],
            "playlist_folders": [
                "bad",
                {"id": "f1", "playlist_ids": ["p1", "p2"], "folders": [{"id": "f2", "playlist_ids": ["p1"]}]},
            ],
        }
        with mock.patch.object(playlists, "_save_settings"):
            pinned, folders = playlists._cleanup_deleted_playlist_refs(plugin, "p1")
            self.assertEqual(pinned, ["p2", {"id": "p3"}, 123])
            self.assertEqual(folders[1]["folders"][0]["playlist_ids"], [])

    async def test_add_create_update_delete_reorder_remove_fallbacks(self) -> None:
        plugin = _make_plugin()
        no_tok = _make_plugin(token=None)

        # add_track_to_playlist
        self.assertFalse((await playlists.add_track_to_playlist(plugin, "", ""))["ok"])
        self.assertFalse((await playlists.add_track_to_playlist(no_tok, "p1", "t1"))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=[_http_error(403), _http_error(404)]),
            mock.patch.object(playlists.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(
                playlists.cdp_library,
                "cdp_add_to_playlist",
                return_value={"ok": False, "error": "nope"},
            ),
        ):
            self.assertFalse((await playlists.add_track_to_playlist(plugin, "spotify:playlist:p1", "t1"))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(500)),
        ):
            self.assertFalse((await playlists.add_track_to_playlist(plugin, "p1", "t1"))["ok"])
        with mock.patch.object(playlists, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await playlists.add_track_to_playlist(plugin, "p1", "t1"))["ok"])

        # create_playlist
        self.assertFalse((await playlists.create_playlist(plugin, "  "))["ok"])
        self.assertFalse((await playlists.create_playlist(no_tok, "New"))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(403)),
            mock.patch.object(playlists.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(
                playlists.cdp_library,
                "cdp_create_playlist",
                return_value={"ok": True, "id": "cp1", "name": "New"},
            ),
        ):
            res = await playlists.create_playlist(plugin, "New", description="D")
            self.assertTrue(res["ok"])
            self.assertEqual(res["source"], "cdp")
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(500)),
        ):
            self.assertFalse((await playlists.create_playlist(plugin, "New"))["ok"])
        with mock.patch.object(playlists, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await playlists.create_playlist(plugin, "New"))["ok"])

        # update_playlist_details
        self.assertFalse((await playlists.update_playlist_details(plugin, "p1", ""))["ok"])
        self.assertFalse((await playlists.update_playlist_details(plugin, "", "Name"))["ok"])
        self.assertFalse((await playlists.update_playlist_details(no_tok, "p1", "Name"))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(403)),
            mock.patch.object(playlists.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(
                playlists.cdp_library, "cdp_update_playlist_details", return_value={"ok": False, "error": "err"}
            ),
        ):
            self.assertFalse((await playlists.update_playlist_details(plugin, "p1", "N"))["ok"])
        with mock.patch.object(playlists, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await playlists.update_playlist_details(plugin, "p1", "N"))["ok"])

        # delete_playlist
        self.assertFalse((await playlists.delete_playlist(plugin, ""))["ok"])
        self.assertFalse((await playlists.delete_playlist(no_tok, "p1"))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(403)),
            mock.patch.object(playlists.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(playlists.cdp_library, "cdp_delete_playlist", return_value={"ok": False, "error": "e"}),
        ):
            self.assertFalse((await playlists.delete_playlist(plugin, "p1"))["ok"])
        with mock.patch.object(playlists, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await playlists.delete_playlist(plugin, "p1"))["ok"])

        # reorder_playlist_tracks
        self.assertFalse((await playlists.reorder_playlist_tracks(plugin, "", 0, 1))["ok"])
        self.assertFalse((await playlists.reorder_playlist_tracks(plugin, "p1", "x", 1))["ok"])  # type: ignore[arg-type]
        self.assertFalse((await playlists.reorder_playlist_tracks(plugin, "p1", -1, 1))["ok"])
        self.assertFalse((await playlists.reorder_playlist_tracks(no_tok, "p1", 0, 1))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=[_http_error(403), _http_error(404)]),
            mock.patch.object(playlists.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(
                playlists.cdp_library, "cdp_reorder_playlist_track", return_value={"ok": False, "error": "fail"}
            ),
        ):
            res = await playlists.reorder_playlist_tracks(
                plugin, "p1", 0, 2, snapshot_id="snap1", uid="u1", target_uid="u2"
            )
            self.assertFalse(res["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(500)),
        ):
            self.assertFalse((await playlists.reorder_playlist_tracks(plugin, "p1", 0, 1))["ok"])
        with mock.patch.object(playlists, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await playlists.reorder_playlist_tracks(plugin, "p1", 0, 1))["ok"])

        # remove_track_from_playlist
        self.assertFalse((await playlists.remove_track_from_playlist(plugin, "", ""))["ok"])
        self.assertFalse((await playlists.remove_track_from_playlist(no_tok, "p1", "t1"))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=[_http_error(403), _http_error(404)]),
            mock.patch.object(playlists.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(
                playlists.cdp_library, "cdp_remove_from_playlist", return_value={"ok": False, "error": "fail"}
            ),
        ):
            self.assertFalse((await playlists.remove_track_from_playlist(plugin, "p1", "t1", position=1))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(500)),
        ):
            self.assertFalse((await playlists.remove_track_from_playlist(plugin, "p1", "t1"))["ok"])
        with mock.patch.object(playlists, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await playlists.remove_track_from_playlist(plugin, "p1", "t1"))["ok"])


class TestOfflineCoverage(unittest.IsolatedAsyncioTestCase):
    def test_annotate_and_helpers(self) -> None:
        self.assertEqual(offline.annotate_offline_metadata("bad"), "bad")  # type: ignore[arg-type]
        items = [
            "skip",
            {"uri": "spotify:playlist:1"},
            {"uri": "spotify:playlist:2"},
        ]
        cache = {
            "spotify:playlist:1": {"offline_state": "downloaded", "progress": "bad", "size_bytes": "oops"},
        }
        offline.annotate_offline_metadata(items, cache=cache)  # type: ignore[arg-type]
        self.assertEqual(items[1]["offline_progress"], 0)
        self.assertEqual(items[1]["offline_size_bytes"], 0)
        self.assertEqual(items[2]["offline_state"], "not_downloaded")

        self.assertTrue(offline._is_cdp_not_ready_error(None))
        self.assertFalse(offline._is_cdp_not_ready_error({"ok": True}))
        self.assertTrue(offline._is_cdp_not_ready_error({"ok": False, "error": "connection refused"}))
        self.assertFalse(offline._is_cdp_not_ready_error({"ok": False, "error": "permission denied"}))
        self.assertFalse(offline.is_offline_or_travel_mode(None))

        plugin = _make_plugin()
        plugin._bookmark_manager = SimpleNamespace(travel_mode_enabled=False, _network_lost_session=True)
        self.assertTrue(offline.is_offline_or_travel_mode(plugin))
        plugin._bookmark_manager = SimpleNamespace(travel_mode_enabled=True, _network_lost_session=False)
        self.assertTrue(offline.is_offline_or_travel_mode(plugin))

    async def test_offline_rpc_error_and_feature_disabled_paths(self) -> None:
        plugin = _make_plugin(settings={"audio_backend": "spotify_client"})
        with (
            mock.patch.object(offline, "is_feature_enabled", return_value=False),
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(offline.common, "check_disk_guardrail", return_value={"allowed": True, "free_gb": 10.0}),
        ):
            self.assertFalse((await offline.toggle_offline_download(plugin, "u"))["ok"])
            self.assertEqual((await offline.get_offline_status(plugin))["items"], {})
            self.assertEqual((await offline.get_offline_downloads_list(plugin))["items"], [])
            self.assertFalse((await offline.remove_all_offline_downloads(plugin))["ok"])

        # toggle_offline_download: low disk space + invalid non-dict + CDP retry
        with (
            mock.patch.object(offline, "is_feature_enabled", return_value=True),
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                offline.common,
                "check_disk_guardrail",
                return_value={"allowed": False, "free_gb": 0.5, "min_free_gb": 3.0},
            ),
        ):
            res = await offline.toggle_offline_download(plugin, "spotify:playlist:1", download=True)
            self.assertTrue(res["low_disk_space"])

        with (
            mock.patch.object(offline, "is_feature_enabled", return_value=True),
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(offline.common, "check_disk_guardrail", return_value={"allowed": True, "free_gb": 20.0}),
            mock.patch.object(
                offline.cdp_offline,
                "cdp_set_offline_download",
                side_effect=[{"ok": False, "error": "timeout"}, None],
            ),
            mock.patch.object(offline.cdp_client, "wait_for_cdp_ready", return_value=True),
        ):
            res = await offline.toggle_offline_download(plugin, "spotify:playlist:1", download=True)
            self.assertFalse(res["ok"])

        # get_offline_status: low disk pauses active downloads and emits event
        with (
            mock.patch.object(offline, "is_feature_enabled", return_value=True),
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                offline.cdp_offline,
                "cdp_get_offline_status",
                return_value={"ok": True, "items": {"spotify:playlist:1": {"offline_state": "downloading"}}},
            ),
            mock.patch.object(
                offline.common,
                "check_disk_guardrail",
                return_value={"allowed": False, "free_gb": 1.0, "min_free_gb": 3.0},
            ),
            mock.patch.object(offline.cdp_offline, "cdp_set_offline_download", return_value={"ok": True}),
            mock.patch.object(offline.decky, "emit", new=mock.AsyncMock()) as emit_mock,
        ):
            res = await offline.get_offline_status(plugin)
            self.assertEqual(res["items"]["spotify:playlist:1"]["offline_state"], "paused_low_space")
            emit_mock.assert_awaited()

        # remove_all_offline_downloads non-dict
        with (
            mock.patch.object(offline, "is_feature_enabled", return_value=True),
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(offline.cdp_offline, "cdp_remove_all_offline_downloads", return_value="bad"),
        ):
            self.assertFalse((await offline.remove_all_offline_downloads(plugin))["ok"])

        # set_offline_storage_path non-dict & failure & success
        with (
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(offline.engine, "configure_offline_storage_path", return_value=None),
        ):
            self.assertFalse((await offline.set_offline_storage_path(plugin, "/tmp/x"))["ok"])
        with (
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                offline.engine, "configure_offline_storage_path", return_value={"success": False, "error": "ro"}
            ),
        ):
            self.assertFalse((await offline.set_offline_storage_path(plugin, "/tmp/x"))["ok"])
        with (
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                offline.engine,
                "configure_offline_storage_path",
                return_value={"success": True, "path": "/home/deck/offline"}
            ),
            mock.patch.object(offline, "check_disk_guardrail", return_value={"allowed": True, "free_gb": 50.0}),
            mock.patch.object(offline, "_save_settings"),
        ):
            # 47-03/D-07: only canonical paths under /home/deck or
            # /run/media/deck are accepted; /tmp is refused before configure.
            res = await offline.set_offline_storage_path(plugin, "/home/deck/offline")
            self.assertTrue(res["ok"])

    async def test_travel_mode_and_outbox_errors(self) -> None:
        plugin = _make_plugin()
        bm = mock.MagicMock()
        bm.get_travel_mode_state.side_effect = [
            {"travel_mode_enabled": True, "travel_mode_manual": True, "travel_mode_auto_enabled": True},
            {"travel_mode_enabled": False, "travel_mode_manual": False, "travel_mode_auto_enabled": False},
        ]
        plugin._create_bookmark_manager = mock.MagicMock(return_value=bm)
        with (
            mock.patch.object(offline, "_save_settings"),
            mock.patch.object(offline, "notify_outbox_ready_if_pending", new=mock.AsyncMock()) as notify_mock,
            mock.patch.object(offline.decky, "emit", new=mock.AsyncMock()),
        ):
            res = await offline.set_travel_mode(plugin, enabled=False, manual=False, auto_enabled=False)
            self.assertTrue(res["ok"])
            notify_mock.assert_awaited()

        # Outbox manager with no storage
        with mock.patch.object(offline, "get_active_storage", return_value=None):
            mgr = offline.OfflineOutboxManager()
            with self.assertRaises(RuntimeError):
                mgr.enqueue("like_track", "t1")
            with self.assertRaises(RuntimeError):
                mgr.compact()
            with self.assertRaises(RuntimeError):
                mgr.clear()
            self.assertEqual(mgr.get_state()["pending_count"], 0)
            self.assertEqual(await offline.notify_outbox_ready_if_pending(), 0)
            self.assertFalse((await offline.replay_offline_mutations(plugin))["ok"])

        # notify_outbox_ready_if_pending swallows emit error
        fake_st = mock.MagicMock()
        fake_st.get_outbox_summary.return_value = {"pending_count": 2, "failed_count": 0, "failed_items": []}
        with mock.patch.object(offline.decky, "emit", new=mock.AsyncMock(side_effect=RuntimeError("emit"))):
            self.assertEqual(await offline.notify_outbox_ready_if_pending(storage=fake_st), 2)

        # replay_offline_mutations: missing token & transient/generic errors
        fake_st.list_outbox_mutations.return_value = [
            {"id": 1, "mutation_type": "like_track", "payload": {"track_id": "t1"}},
        ]
        res = await offline.replay_offline_mutations(SimpleNamespace(), storage=fake_st)
        self.assertFalse(res["ok"])
        res2 = await offline.replay_offline_mutations(_make_plugin(token=None), storage=fake_st)
        self.assertFalse(res2["ok"])

        fake_st.list_outbox_mutations.return_value = [
            {"id": 1, "mutation_type": "like_track", "payload": {"track_id": "t1"}},
            # 47-03/DOM-04: payloads are strictly validated before replay,
            # so track_uri must be a real spotify:track:<id> URI.
            {
                "id": 2,
                "mutation_type": "playlist_add",
                "payload": {"playlist_id": "p1", "track_uri": "spotify:track:abc123"},
            },
            {
                "id": 3,
                "mutation_type": "playlist_remove",
                "payload": {"playlist_id": "p1", "track_uri": "spotify:track:abc123", "position": 0},
            },
            {"id": 4, "mutation_type": "lyrics_offset", "payload": {"track_id": "t1", "offset_ms": 250}},
        ]
        with (
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                offline,
                "_spotify_api_request",
                side_effect=[_http_error(404), _http_error(500), RuntimeError("net")],
            ),
            mock.patch.object(offline.decky, "emit", new=mock.AsyncMock(side_effect=RuntimeError("emit"))),
        ):
            res = await offline.replay_offline_mutations(plugin, storage=fake_st)
            self.assertTrue(res["ok"])
            self.assertEqual(res["replayed"], 1)  # lyrics_offset succeeded
            self.assertEqual(res["transient_errors"], 2)
            fake_st.mark_outbox_failed.assert_called_once()
            fake_st.set_lyrics_offset.assert_called_once_with("t1", 250)


class TestPodcastsCoverage(unittest.IsolatedAsyncioTestCase):
    async def test_get_saved_episodes_cdp_and_backfill(self) -> None:
        self.assertFalse((await podcasts.get_saved_episodes(_make_plugin(token=None)))["ok"])

        proc = mock.MagicMock()
        proc.poll.return_value = None
        plugin = _make_plugin(settings={"audio_backend": "spotify_client"})
        plugin._spotify_client_process = proc

        # Fewer parsed episodes triggers CDP fallback
        api_data = {
            "items": [
                "bad",
                {"episode": "bad"},
                {"episode": {"id": None, "name": ""}},
                {"episode": {"id": "e1", "name": "Ep 1", "show": "bad", "duration_ms": 0}},
            ],
            "total": 4,
        }
        with (
            mock.patch.object(podcasts, "_exec", side_effect=_exec_sync),
            mock.patch.object(podcasts, "_spotify_api_request", return_value=api_data),
            mock.patch.object(
                podcasts,
                "_cdp_get_saved_episodes",
                return_value={"ok": True, "episodes": [{"id": "c1"}]},
            ),
        ):
            res = await podcasts.get_saved_episodes(plugin)
            self.assertTrue(res["ok"])
            self.assertEqual(res["episodes"][0]["id"], "c1")

        # CDP fails -> duration backfill runs (and backfills duration + show_name)
        backfill = {"episodes": [{"id": "e1", "duration_ms": 60000, "show": {"name": "Show A"}}]}
        with (
            mock.patch.object(podcasts, "_exec", side_effect=_exec_sync),
            mock.patch.object(podcasts, "_spotify_api_request", side_effect=[api_data, backfill]),
            mock.patch.object(podcasts, "_cdp_get_saved_episodes", side_effect=RuntimeError("cdp err")),
        ):
            res = await podcasts.get_saved_episodes(plugin)
            self.assertTrue(res["ok"])
            self.assertEqual(res["episodes"][0]["duration_ms"], 60000)
            self.assertEqual(res["episodes"][0]["show_name"], "Show A")

        # Backfill failure caught gracefully
        with (
            mock.patch.object(podcasts, "_exec", side_effect=_exec_sync),
            mock.patch.object(podcasts, "_spotify_api_request", side_effect=[api_data, RuntimeError("bf err")]),
            mock.patch.object(podcasts, "_cdp_get_saved_episodes", side_effect=RuntimeError("cdp err")),
        ):
            res = await podcasts.get_saved_episodes(plugin)
            self.assertTrue(res["ok"])

        with mock.patch.object(podcasts, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await podcasts.get_saved_episodes(plugin))["ok"])

    async def test_get_saved_shows_and_show_episodes(self) -> None:
        plugin = _make_plugin()
        self.assertFalse((await podcasts.get_saved_shows(_make_plugin(token=None)))["ok"])
        with (
            mock.patch.object(podcasts, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                podcasts,
                "_spotify_api_request",
                return_value={"items": [{}, {"show": {"id": "s1", "name": "S1"}}], "total": 2},
            ),
            mock.patch.object(podcasts, "annotate_offline_metadata"),
        ):
            res = await podcasts.get_saved_shows(plugin)
            self.assertTrue(res["ok"])
            self.assertEqual(len(res["shows"]), 1)
        with mock.patch.object(podcasts, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await podcasts.get_saved_shows(plugin))["ok"])

        # get_show_episodes
        self.assertFalse((await podcasts.get_show_episodes(plugin, "   "))["ok"])
        self.assertFalse((await podcasts.get_show_episodes(_make_plugin(token=None), "s1"))["ok"])
        with (
            mock.patch.object(podcasts, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                podcasts,
                "_spotify_api_request",
                side_effect=[
                    RuntimeError("show meta err"),
                    {
                        "items": [
                            "bad",
                            {"id": None, "name": ""},
                            {"id": "e1", "name": "E1", "resume_point": "bad", "show": {"name": "FB Show"}},
                        ],
                        "total": 1,
                    },
                ],
            ),
            mock.patch.object(podcasts, "annotate_offline_metadata"),
        ):
            res = await podcasts.get_show_episodes(plugin, "s1", offset="bad")  # type: ignore[arg-type]
            self.assertTrue(res["ok"])
            self.assertEqual(res["offset"], 0)
            self.assertEqual(res["episodes"][0]["show_name"], "FB Show")
        with mock.patch.object(podcasts, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await podcasts.get_show_episodes(plugin, "s1"))["ok"])


class TestDiscoveryCoverage(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        discovery._clear_discovery_cache()

    async def test_search_spotify_cdp_and_web_api_branches(self) -> None:
        plugin = _make_plugin()
        empty = await discovery.search_spotify(plugin, "   ")
        self.assertTrue(empty["ok"])

        # CDP hit annotates is_liked from dict & set _liked_cache
        plugin._liked_cache = {"t1"}
        cdp_res = {"ok": True, "tracks": [{"id": "t1"}, {"id": "t2"}]}
        with (
            mock.patch.object(discovery.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "cdp_search", return_value=cdp_res),
        ):
            res = await discovery.search_spotify(plugin, "hello")
            self.assertTrue(res["tracks"][0]["is_liked"])
            self.assertFalse(res["tracks"][1]["is_liked"])

        plugin._liked_cache = {"t1": True}
        with (
            mock.patch.object(discovery.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "cdp_search", return_value={"ok": True, "tracks": [{"id": "t1"}]}),
        ):
            res = await discovery.search_spotify(plugin, "hello")
            self.assertTrue(res["tracks"][0]["is_liked"])

        # CDP error -> Web API unauth
        no_tok = _make_plugin(token=None)
        with (
            mock.patch.object(discovery.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(discovery, "_exec", side_effect=RuntimeError("cdp err")),
        ):
            self.assertFalse((await discovery.search_spotify(no_tok, "q"))["ok"])

        # Web API 400 error returns structured error dict instead of silent empty success
        with (
            mock.patch.object(discovery.cdp_client, "is_spotify_client_running", return_value=False),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "_spotify_api_request", side_effect=[RuntimeError("400 bad"), None]),
        ):
            res = await discovery.search_spotify(plugin, "q")
            self.assertFalse(res["ok"])
            self.assertEqual(res["error"], "400 bad")

        # Web API full parse with None / malformed items
        payload = {
            "tracks": {"items": [None, {"id": "t1", "name": "T", "artists": [{"id": "a1", "name": "A"}], "album": {}}]},
            "artists": {"items": [None, {"id": "a1", "name": "A", "images": [{"url": "https://img/a"}]}]},
            "albums": {"items": [None, {"id": "alb1", "name": "Alb", "artists": [{"name": "A"}]}]},
            "playlists": {"items": [None, {"id": "p1", "name": "PL"}]},
            "shows": {"items": [None, {"id": "s1", "name": "Show"}]},
            "episodes": {"items": [None, {"id": "e1", "name": "Ep", "resume_point": "bad", "show": "bad"}]},
        }
        with (
            mock.patch.object(discovery.cdp_client, "is_spotify_client_running", return_value=False),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "_spotify_api_request", return_value=payload),
        ):
            res = await discovery.search_spotify(plugin, "q", limit=0)
            self.assertEqual(len(res["shows"]), 1)
            self.assertEqual(len(res["episodes"]), 1)

        with (
            mock.patch.object(discovery.cdp_client, "is_spotify_client_running", return_value=False),
            mock.patch.object(discovery, "_exec", side_effect=RuntimeError("boom")),
        ):
            self.assertFalse((await discovery.search_spotify(plugin, "q"))["ok"])

    async def test_recommendations_and_mix_helpers(self) -> None:
        self.assertFalse((await discovery.get_track_recommendations(_make_plugin(token=None), "t1"))["ok"])
        plugin = _make_plugin()
        with mock.patch.object(discovery, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await discovery.get_track_recommendations(plugin, "spotify:track:t1"))["ok"])

        self.assertEqual(discovery._strip_html(""), "")
        self.assertEqual(discovery._mix_sort_key({"name": "Discover Weekly"})[0], 1)
        self.assertEqual(discovery._mix_sort_key({"name": "Release Radar"})[0], 2)
        self.assertEqual(discovery._mix_sort_key({"name": "Daily Mix 2"})[:2], (3, 2))
        self.assertEqual(discovery._mix_sort_key({"name": "On Repeat"})[0], 4)
        self.assertEqual(discovery._mix_sort_key({"name": "Other"})[0], 5)

        sorted_mixes = discovery._sort_algorithmic_mixes(
            [
                "skip",  # type: ignore[list-item]
                {"name": "no id"},
                {"id": "1", "name": "Daily Mix 1", "image_url": "img1"},
                {"uri": "spotify:playlist:1", "name": "Daily Mix 1", "owner": "spotify", "tracks": [{"id": "t1"}]},
                {"id": "2", "name": "On Repeat", "artwork_url": "art2"},
            ]
        )
        self.assertEqual(len(sorted_mixes), 2)
        self.assertEqual(sorted_mixes[0]["owner_id"], "spotify")
        self.assertEqual(sorted_mixes[1]["image_url"], "art2")

        core, blends, dj = discovery._partition_discovery_mixes(
            [
                "skip",  # type: ignore[list-item]
                {"id": "ed", "kind": "editorial", "name": "Ed"},
                {"id": "dj1", "kind": "dj", "name": "DJ"},
                {"id": "dj2", "kind": "dj", "name": "DJ", "image_url": "djimg"},
                {"id": "bl", "kind": "blend", "name": "Blend"},
            ]
        )
        self.assertEqual(core, [])
        self.assertEqual(len(blends), 1)
        self.assertEqual(dj["image_url"], "djimg")  # type: ignore[index]

    async def test_search_missing_core_mixes_and_made_for_you_fallbacks(self) -> None:
        self.assertEqual(await discovery._search_missing_core_mixes("", []), [])

        # Rate limit stops loop
        with (
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "_spotify_api_request", side_effect=SpotifyRateLimitError(5)),
        ):
            self.assertEqual(await discovery._search_missing_core_mixes("tok", []), [])

        # Generic error continues, filters non-spotify / non-core
        with (
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                discovery,
                "_spotify_api_request",
                side_effect=[
                    RuntimeError("err"),
                    {
                        "playlists": {
                            "items": [
                                None,
                                {"id": "u1", "name": "Fake", "owner": {"id": "someone"}},
                                {"id": "rr", "name": "Release Radar", "owner": {"id": "spotify"}},
                            ]
                        }
                    },
                    None,
                    None,
                    None,
                ],
            ),
        ):
            found = await discovery._search_missing_core_mixes("tok", [])
            self.assertTrue(any(m["id"] == "rr" for m in found))

        # _fetch_made_for_you_section: CDP active, cache merge, prefetch error, save error
        plugin = _make_plugin(settings={"audio_backend": "spotify_client"})
        cdp_mixes = [
            {
                "id": "dw",
                "uri": "spotify:playlist:dw",
                "name": "Discover Weekly",
                "subtitle": "<b>Weekly</b>",
                "description": "<i>Desc</i>",
                "owner_id": "spotify",
                "kind": "core",
            }
        ]
        cached = {"mixes": [{"id": "dm1", "uri": "spotify:playlist:dm1", "name": "Daily Mix 1", "owner": "spotify"}]}
        with (
            mock.patch.object(discovery, "is_spotify_client_running", return_value=True),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "cdp_fetch_discovery_mixes", return_value={"ok": True, "items": cdp_mixes}),
            mock.patch.object(discovery, "_spotify_api_request", side_effect=RuntimeError("web err")),
            mock.patch.object(discovery, "load_discovery_mixes_cache", return_value=cached),
            mock.patch.object(discovery, "_search_missing_core_mixes", new=mock.AsyncMock(return_value=[])),
            mock.patch.object(
                discovery,
                "cdp_get_playlist_tracks",
                return_value={"ok": True, "tracks": [{"uri": "spotify:track:1"}], "total": 1},
            ),
            mock.patch.object(discovery, "save_discovery_mixes_cache", side_effect=OSError("disk")),
        ):
            res = await discovery._fetch_made_for_you_section("tok", plugin)
            self.assertFalse(res["fallback"])
            self.assertTrue(res["made_for_you"])

        # Recently played fallback (playlist with meta, playlist fallback to album, direct album)
        recent = {
            "items": [
                {"track": None},
                {
                    "context": {"uri": "spotify:playlist:pl1"},
                    "track": {"id": "t1", "album": {"id": "a1", "images": []}},
                },
                {
                    "context": {"uri": "spotify:playlist:pl2"},
                    "track": {"id": "t2", "name": "T2", "album": {"id": "a2", "name": "Alb2", "images": []}},
                },
                {
                    "context": {"uri": "spotify:album:a3"},
                    "track": {"id": "t3", "album": {"id": "a3", "name": "Alb3", "images": []}},
                },
            ]
        }

        def _fake_api(endpoint, *_args, **_kwargs):
            if endpoint == "me/playlists":
                return {"items": [], "total": 0}
            if endpoint == "me/player/recently-played":
                return recent
            if endpoint == "playlists/pl1":
                return {"id": "pl1", "name": "Recent PL", "images": [], "tracks": {"total": 3}}
            if endpoint == "playlists/pl2":
                raise _http_error(404)
            return {}

        with (
            mock.patch.object(discovery, "is_spotify_client_running", return_value=False),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "_spotify_api_request", side_effect=_fake_api),
            mock.patch.object(discovery, "load_discovery_mixes_cache", return_value={}),
            mock.patch.object(discovery, "_search_missing_core_mixes", new=mock.AsyncMock(return_value=[])),
        ):
            res = await discovery._fetch_made_for_you_section("tok", plugin)
            self.assertTrue(res["fallback"])
            self.assertEqual(len(res["made_for_you"]), 3)

    async def test_top_sections_new_releases_feed_and_browse_categories(self) -> None:
        plugin = _make_plugin()
        with (
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "_spotify_api_request", side_effect=_http_error(403)),
        ):
            self.assertEqual(await discovery._fetch_top_tracks_section(plugin, "tok", "short_term"), ([], True))
            self.assertEqual(await discovery._fetch_top_artists_section("tok", "short_term"), ([], True))

        # _fetch_new_releases_section falls back to search?q=tag:new on 403
        with (
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                discovery,
                "_spotify_api_request",
                side_effect=[
                    RuntimeError("no fol"),
                    RuntimeError("no top"),
                    _http_error(403),
                    {"albums": {"items": [{"id": "n1", "name": "New Alb", "artists": []}]}},
                ],
            ),
        ):
            releases = await discovery._fetch_new_releases_section("tok")
            self.assertEqual(releases[0]["id"], "n1")

        # get_discovery_feed unauth, rate limited w/o cache, outer error
        self.assertFalse((await discovery.get_discovery_feed(_make_plugin(token=None)))["ok"])
        with (
            mock.patch.object(
                discovery,
                "_fetch_made_for_you_section",
                new=mock.AsyncMock(side_effect=SpotifyRateLimitError(12)),
            ),
            mock.patch.object(discovery, "_fetch_top_tracks_section", new=mock.AsyncMock(return_value=([], False))),
            mock.patch.object(discovery, "_fetch_top_artists_section", new=mock.AsyncMock(return_value=([], False))),
            mock.patch.object(discovery, "_fetch_new_releases_section", new=mock.AsyncMock(return_value=[])),
            mock.patch.object(discovery, "is_spotify_client_running", return_value=False),
        ):
            res = await discovery.get_discovery_feed(plugin, time_range="invalid")
            self.assertTrue(res["ok"])
            self.assertTrue(res["rate_limited"])
            self.assertEqual(res["time_range"], "medium_term")

        # get_search_browse_categories: CDP fail -> Web API fallback -> empty
        with (
            mock.patch.object(discovery, "is_spotify_client_running", return_value=True),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "cdp_fetch_browse_categories", side_effect=RuntimeError("cdp err")),
            mock.patch.object(
                discovery,
                "_spotify_api_request",
                return_value={
                    "categories": {
                        "items": [
                            "bad",
                            {"id": "", "name": "Empty"},
                            {"id": "pop", "name": "<b>Pop</b>", "icons": [{"url": "https://img/p"}]},
                        ]
                    }
                },
            ),
        ):
            res = await discovery.get_search_browse_categories(plugin)
            self.assertEqual(res["categories"][0]["id"], "pop")
            self.assertFalse(res["retryable"])

        with (
            mock.patch.object(discovery, "is_spotify_client_running", return_value=False),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "_spotify_api_request", side_effect=RuntimeError("web err")),
        ):
            res = await discovery.get_search_browse_categories(plugin)
            self.assertTrue(res["retryable"])

        # get_browse_category_playlists: invalid id, CDP fail -> Web API fallback, Web API fail
        self.assertFalse((await discovery.get_browse_category_playlists(plugin, "undefined"))["ok"])
        with (
            mock.patch.object(discovery, "is_spotify_client_running", return_value=True),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "cdp_fetch_category_playlists", side_effect=RuntimeError("cdp err")),
            mock.patch.object(
                discovery,
                "_spotify_api_request",
                return_value={
                    "playlists": {
                        "items": [
                            "bad",
                            {"id": "p1", "name": "Top Pop", "description": "Top Pop", "tracks": {"total": 2}},
                        ]
                    }
                },
            ),
        ):
            res = await discovery.get_browse_category_playlists(plugin, "pop", "<b>Pop</b>")
            self.assertEqual(res["playlists"][0]["subtitle"], "")
            self.assertEqual(res["category_name"], "Pop")

        with (
            mock.patch.object(discovery, "is_spotify_client_running", return_value=False),
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "_spotify_api_request", side_effect=RuntimeError("web err")),
        ):
            res = await discovery.get_browse_category_playlists(plugin, "pop")
            self.assertEqual(res["playlists"], [])


class TestCatalogCoverage(unittest.IsolatedAsyncioTestCase):
    async def test_catalog_error_and_fallback_paths(self) -> None:
        plugin = _make_plugin()
        no_tok = _make_plugin(token=None)

        # get_liked_tracks: 403 CDP fallback success & failure
        proc = mock.MagicMock()
        proc.poll.return_value = None
        plugin._settings["audio_backend"] = "spotify_client"
        plugin._spotify_client_process = proc
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(catalog, "_spotify_api_request", side_effect=_http_error(403)),
            mock.patch.object(catalog, "_cdp_get_liked_tracks", return_value={"ok": True, "tracks": []}),
        ):
            self.assertTrue((await catalog.get_liked_tracks(plugin))["ok"])
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(catalog, "_spotify_api_request", side_effect=_http_error(403)),
            mock.patch.object(catalog, "_cdp_get_liked_tracks", side_effect=RuntimeError("cdp err")),
        ):
            self.assertFalse((await catalog.get_liked_tracks(plugin))["ok"])
        with mock.patch.object(catalog, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await catalog.get_liked_tracks(plugin))["ok"])

        # get_saved_albums, get_album_tracks, get_followed_artists, get_artist_albums errors
        self.assertFalse((await catalog.get_saved_albums(no_tok))["ok"])
        self.assertFalse((await catalog.get_album_tracks(no_tok, "a1"))["ok"])
        self.assertFalse((await catalog.get_followed_artists(no_tok))["ok"])
        self.assertFalse((await catalog.get_artist_albums(no_tok, "ar1"))["ok"])
        with mock.patch.object(catalog, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await catalog.get_saved_albums(plugin))["ok"])
            self.assertFalse((await catalog.get_album_tracks(plugin, "a1"))["ok"])
            self.assertFalse((await catalog.get_followed_artists(plugin))["ok"])
            self.assertFalse((await catalog.get_artist_albums(plugin, "ar1"))["ok"])

        # get_artist_top_tracks 403 fallback -> search
        self.assertFalse((await catalog.get_artist_top_tracks(no_tok, "ar1"))["ok"])
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                catalog,
                "_spotify_api_request",
                side_effect=[
                    _http_error(403),
                    {"name": "Queen"},
                    {"tracks": {"items": [{"id": "t1", "name": "Hit", "artists": [{"id": "ar1", "name": "Queen"}]}]}},
                ],
            ),
        ):
            res = await catalog.get_artist_top_tracks(plugin, "ar1")
            self.assertTrue(res["ok"])
            self.assertEqual(res["tracks"][0]["id"], "t1")
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(catalog, "_spotify_api_request", side_effect=_http_error(500)),
        ):
            self.assertFalse((await catalog.get_artist_top_tracks(plugin, "ar1"))["ok"])

        # get_artist_info
        self.assertFalse((await catalog.get_artist_info(plugin, ""))["ok"])
        self.assertFalse((await catalog.get_artist_info(no_tok, "ar1"))["ok"])
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(catalog, "_spotify_api_request", return_value=None),
        ):
            self.assertFalse((await catalog.get_artist_info(plugin, "ar1"))["ok"])
        with mock.patch.object(catalog, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await catalog.get_artist_info(plugin, "ar1"))["ok"])

        # get_artist_all_tracks
        self.assertFalse((await catalog.get_artist_all_tracks(plugin, ""))["ok"])
        self.assertFalse((await catalog.get_artist_all_tracks(no_tok, "ar1"))["ok"])
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                catalog,
                "_spotify_api_request",
                side_effect=[
                    {"items": ["bad", {"id": ""}, {"id": "alb1", "name": "A1"}], "total": 2},
                    {"items": ["bad", {"id": "t1", "name": "T1", "artists": [{"id": "a1", "name": "Art"}]}]},
                ],
            ),
        ):
            res = await catalog.get_artist_all_tracks(plugin, "ar1", album_offset="x", album_limit="y")  # type: ignore[arg-type]
            self.assertTrue(res["ok"])
            self.assertFalse(res["has_more"])
        with mock.patch.object(catalog, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await catalog.get_artist_all_tracks(plugin, "ar1"))["ok"])

        # get_recently_played & get_image
        self.assertFalse((await catalog.get_recently_played(no_tok))["ok"])
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                catalog,
                "_spotify_api_request",
                return_value={
                    "items": [
                        {"track": None},
                        {"track": {"id": "t1", "uri": "spotify:track:t1", "artists": []}},
                        {"track": {"id": "t1", "uri": "spotify:track:t1", "artists": []}},
                    ]
                },
            ),
        ):
            res = await catalog.get_recently_played(plugin)
            self.assertEqual(len(res["tracks"]), 1)
        with mock.patch.object(catalog, "_exec", side_effect=RuntimeError("boom")):
            self.assertFalse((await catalog.get_recently_played(plugin))["ok"])

        self.assertFalse((await catalog.get_image(""))["ok"])
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(catalog, "_fetch_spotify_image", return_value=("image/png", b"abc")),
        ):
            res = await catalog.get_image("https://i.scdn.co/image/x")
            self.assertTrue(res["ok"])
            self.assertTrue(res["data_url"].startswith("data:image/png;base64,"))
        with mock.patch.object(catalog, "_exec", side_effect=RuntimeError("fetch err")):
            self.assertFalse((await catalog.get_image("https://i.scdn.co/image/x"))["ok"])

    async def test_catalog_happy_paths(self) -> None:
        plugin = _make_plugin()
        no_tok = _make_plugin(token=None)

        # get_liked_tracks unauth + happy path (including None track skip)
        self.assertFalse((await catalog.get_liked_tracks(no_tok))["ok"])
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                catalog,
                "_spotify_api_request",
                return_value={
                    "items": [
                        {"track": None},
                        {
                            "track": {
                                "id": "t1",
                                "name": "Liked 1",
                                "artists": [{"id": "a1", "name": "Art"}],
                                "album": {"id": "alb1", "name": "Alb", "images": []},
                                "uri": "spotify:track:t1",
                                "duration_ms": 1234,
                            }
                        },
                    ],
                    "total": 1,
                },
            ),
        ):
            res = await catalog.get_liked_tracks(plugin, fetch_all=False)
            self.assertTrue(res["ok"])
            self.assertEqual(len(res["tracks"]), 1)

        # get_saved_albums happy path
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                catalog,
                "_spotify_api_request",
                return_value={
                    "items": [
                        {"album": None},
                        {"album": {"id": "alb1", "name": "Alb 1", "artists": [{"name": "A"}], "images": []}},
                    ],
                    "total": 1,
                },
            ),
            mock.patch.object(catalog, "annotate_offline_metadata"),
        ):
            res = await catalog.get_saved_albums(plugin)
            self.assertTrue(res["ok"])
            self.assertEqual(len(res["albums"]), 1)

        # get_album_tracks happy path
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                catalog,
                "_spotify_api_request",
                side_effect=[
                    {"name": "Alb 1", "images": []},
                    {
                        "items": [{"id": "t1", "name": "Track 1", "artists": [{"id": "a1", "name": "A"}]}],
                        "total": 1,
                    },
                ],
            ),
        ):
            res = await catalog.get_album_tracks(plugin, "alb1")
            self.assertTrue(res["ok"])
            self.assertEqual(res["tracks"][0]["album"], "Alb 1")

        # get_followed_artists happy path
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                catalog,
                "_spotify_api_request",
                return_value={"artists": {"items": [{"id": "ar1", "name": "Artist 1", "images": []}]}},
            ),
        ):
            res = await catalog.get_followed_artists(plugin)
            self.assertTrue(res["ok"])
            self.assertEqual(res["artists"][0]["id"], "ar1")

        # get_artist_albums happy path
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                catalog,
                "_spotify_api_request",
                return_value={
                    "items": [{"id": "alb1", "name": "Alb 1", "artists": [{"name": "A"}], "images": []}],
                    "total": 1,
                },
            ),
            mock.patch.object(catalog, "annotate_offline_metadata"),
        ):
            res = await catalog.get_artist_albums(plugin, "ar1")
            self.assertTrue(res["ok"])
            self.assertEqual(res["albums"][0]["id"], "alb1")

        # get_artist_top_tracks happy path
        with (
            mock.patch.object(catalog, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                catalog,
                "_spotify_api_request",
                return_value={"tracks": [{"id": "t1", "name": "Top 1", "artists": [{"id": "ar1", "name": "A"}]}]},
            ),
        ):
            res = await catalog.get_artist_top_tracks(plugin, "ar1")
            self.assertTrue(res["ok"])
            self.assertEqual(res["tracks"][0]["id"], "t1")

    async def test_remaining_playlists_offline_discovery_branches(self) -> None:
        plugin = _make_plugin()

        # offline.py remaining lines
        offline.annotate_offline_metadata([{"uri": "spotify:playlist:1"}], cache="bad")  # type: ignore[arg-type]
        with (
            mock.patch.object(offline, "is_feature_enabled", return_value=True),
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(offline.cdp_offline, "cdp_get_offline_status", return_value={"ok": True, "items": "bad"}),
            mock.patch.object(offline.common, "check_disk_guardrail", return_value={"allowed": True, "free_gb": 10.0}),
        ):
            self.assertEqual((await offline.get_offline_status(plugin))["items"], {})
        with (
            mock.patch.object(offline, "is_feature_enabled", return_value=True),
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(offline.cdp_offline, "cdp_get_offline_downloads_list", return_value=[{"uri": "u"}]),
            mock.patch.object(offline.common, "check_disk_guardrail", return_value={"allowed": True, "free_gb": 10.0}),
        ):
            self.assertEqual(len((await offline.get_offline_downloads_list(plugin))["items"]), 1)
        with (
            mock.patch.object(offline, "is_feature_enabled", return_value=True),
            mock.patch.object(offline, "_exec", side_effect=_exec_sync),
            mock.patch.object(offline.cdp_offline, "cdp_remove_all_offline_downloads", return_value={"ok": True}),
        ):
            self.assertTrue((await offline.remove_all_offline_downloads(plugin))["success"])

        empty_st = mock.MagicMock()
        empty_st.list_outbox_mutations.return_value = []
        empty_st.get_outbox_summary.return_value = {"failed_count": 0, "failed_items": []}
        res = await offline.replay_offline_mutations(plugin, storage=empty_st)
        self.assertTrue(res["ok"])
        self.assertEqual(res["replayed"], 0)

        # playlists.py happy paths for CRUD & CDP source branches
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                playlists,
                "_spotify_api_request",
                return_value={"id": "newp", "name": "Created", "owner": {"id": "u1"}, "tracks": {"total": 0}},
            ),
        ):
            res = await playlists.create_playlist(plugin, "Created", description="D")
            self.assertTrue(res["ok"])
            self.assertEqual(res["playlist"]["id"], "newp")
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", return_value={}),
        ):
            self.assertTrue((await playlists.add_track_to_playlist(plugin, "p1", "t1"))["ok"])
            self.assertTrue((await playlists.update_playlist_details(plugin, "p1", "N"))["ok"])
            self.assertTrue((await playlists.reorder_playlist_tracks(plugin, "p1", 0, 1))["ok"])
            self.assertTrue((await playlists.remove_track_from_playlist(plugin, "p1", "t1"))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                playlists,
                "_spotify_api_request",
                side_effect=[_http_error(403), {}, _http_error(403), {}],
            ),
        ):
            self.assertTrue((await playlists.add_track_to_playlist(plugin, "p1", "t1"))["ok"])
            self.assertTrue((await playlists.remove_track_from_playlist(plugin, "p1", "t1"))["ok"])
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=[_http_error(403), _http_error(404)]),
            mock.patch.object(playlists.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(playlists.cdp_library, "cdp_add_to_playlist", return_value={"ok": True}),
        ):
            self.assertEqual((await playlists.add_track_to_playlist(plugin, "p1", "t1"))["source"], "cdp")
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=[_http_error(403), _http_error(404)]),
            mock.patch.object(playlists.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(playlists.cdp_library, "cdp_remove_from_playlist", return_value={"ok": True}),
        ):
            self.assertEqual((await playlists.remove_track_from_playlist(plugin, "p1", "t1"))["source"], "cdp")
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "_spotify_api_request", side_effect=_http_error(403)),
            mock.patch.object(playlists.cdp_client, "is_spotify_client_running", return_value=True),
            mock.patch.object(playlists.cdp_library, "cdp_delete_playlist", return_value={"ok": True}),
            mock.patch.object(playlists, "_cleanup_deleted_playlist_refs", return_value=([], [])),
        ):
            self.assertEqual((await playlists.delete_playlist(plugin, "p1"))["source"], "cdp")
        plugin._settings["audio_backend"] = "spotify_client"
        with (
            mock.patch.object(playlists, "_exec", side_effect=_exec_sync),
            mock.patch.object(playlists, "cdp_set_playlist_mix", return_value={"ok": False, "error": "nope"}),
        ):
            self.assertFalse((await playlists.set_native_playlist_mix(plugin, "p1"))["ok"])

        # discovery.py remaining lines: get_track_recommendations happy path + error paths
        with (
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(
                discovery,
                "_spotify_api_request",
                return_value={
                    "tracks": [
                        {
                            "id": "r1",
                            "name": "Rec 1",
                            "artists": [{"name": "A"}],
                            "album": {"name": "Alb", "images": []},
                            "uri": "spotify:track:r1",
                            "duration_ms": 1000,
                        }
                    ]
                },
            ),
        ):
            rec = await discovery.get_track_recommendations(plugin, "r0")
            self.assertTrue(rec["ok"])
            self.assertEqual(rec["tracks"][0]["id"], "r1")
        with (
            mock.patch.object(discovery, "_exec", side_effect=_exec_sync),
            mock.patch.object(discovery, "_spotify_api_request", side_effect=_http_error(500)),
        ):
            with self.assertRaises(urllib.error.HTTPError):
                await discovery._fetch_top_tracks_section(plugin, "tok", "short_term")
            with self.assertRaises(urllib.error.HTTPError):
                await discovery._fetch_top_artists_section("tok", "short_term")
        with mock.patch.object(
            discovery,
            "_fetch_made_for_you_section",
            new=mock.AsyncMock(side_effect=RuntimeError("x")),
        ):
            self.assertFalse((await discovery.get_discovery_feed(plugin))["ok"])


if __name__ == "__main__":
    unittest.main()
