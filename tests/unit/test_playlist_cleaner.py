"""Unit tests for LIB-01 Playlist Cleaner and LIB-04 Smart Shuffle (mocked HTTP only, per D-05)."""

from __future__ import annotations

import asyncio
import io
import time
import types
import urllib.error
from pathlib import Path
from unittest.mock import patch

from py_modules.core.storage import StorageService
from py_modules.domains.library import playlists as playlists_mod


def _make_plugin(storage: StorageService | None = None, token: str = "tok_test") -> types.SimpleNamespace:
    async def _ensure_token():
        return token

    return types.SimpleNamespace(
        _ensure_token=_ensure_token,
        _storage=storage,
        _settings={},
    )


def _track_item(
    tid: str,
    name: str,
    artist: str = "Artist A",
    duration_ms: int = 180000,
    *,
    uri: str | None = None,
    is_playable: bool | None = True,
    is_local: bool = False,
    restrictions: dict | None = None,
) -> dict:
    track: dict = {
        "id": tid,
        "uri": uri if uri is not None else f"spotify:track:{tid}",
        "name": name,
        "artists": [{"name": artist}],
        "duration_ms": duration_ms,
        "is_playable": is_playable,
        "is_local": is_local,
    }
    if restrictions is not None:
        track["restrictions"] = restrictions
    return {"item": track, "is_local": is_local}


def _http_error(code: int, message: str = "error") -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        url="https://api.spotify.com/v1/test",
        code=code,
        msg=message,
        hdrs=None,  # type: ignore[arg-type]
        fp=io.BytesIO(b'{"error":{"message":"err"}}'),
    )


class TestScanPlaylistIssues:
    def test_exact_duplicates_and_keep_policy(self) -> None:
        plugin = _make_plugin()
        page = {
            "snapshot_id": "snap-0",
            "total": 4,
            "items": [
                _track_item("t1", "Song One"),
                _track_item("t2", "Song Two"),
                _track_item("t1", "Song One"),
                _track_item("t1", "Song One"),
            ],
        }

        with patch.object(playlists_mod, "_spotify_api_request", return_value=page):
            oldest_res = asyncio.run(
                playlists_mod.scan_playlist_issues(plugin, "pl_test", fuzzy=False, keep_policy="oldest")
            )
            newest_res = asyncio.run(
                playlists_mod.scan_playlist_issues(plugin, "pl_test", fuzzy=False, keep_policy="newest")
            )

        assert oldest_res["ok"] is True
        assert oldest_res["snapshot_id"] == "snap-0"
        assert [d["position"] for d in oldest_res["duplicates"]] == [2, 3]
        assert all(d["keep_position"] == 0 and d["match_type"] == "exact" for d in oldest_res["duplicates"])
        assert oldest_res["dead_tracks"] == []

        assert newest_res["ok"] is True
        assert [d["position"] for d in newest_res["duplicates"]] == [0, 2]
        assert all(d["keep_position"] == 3 for d in newest_res["duplicates"])

    def test_fuzzy_duplicates_within_2s_tolerance(self) -> None:
        plugin = _make_plugin()
        page = {
            "snapshot_id": "snap-f",
            "total": 3,
            "items": [
                _track_item("album_v", "Midnight Drive!", "Synth Wave", duration_ms=200000),
                _track_item("single_v", "midnight drive", "Synth Wave", duration_ms=201800),
                _track_item("live_v", "Midnight Drive", "Synth Wave", duration_ms=205000),
            ],
        }

        with patch.object(playlists_mod, "_spotify_api_request", return_value=page):
            strict_res = asyncio.run(playlists_mod.scan_playlist_issues(plugin, "pl_fuzzy", fuzzy=False))
            fuzzy_res = asyncio.run(
                playlists_mod.scan_playlist_issues(plugin, "pl_fuzzy", fuzzy=True, keep_policy="oldest")
            )

        assert strict_res["duplicates"] == []
        assert len(fuzzy_res["duplicates"]) == 1
        dup = fuzzy_res["duplicates"][0]
        assert dup["position"] == 1
        assert dup["keep_position"] == 0
        assert dup["match_type"] == "fuzzy"

    def test_dead_tracks_are_separate_and_unchecked_by_default(self) -> None:
        plugin = _make_plugin()
        page = {
            "snapshot_id": "snap-d",
            "total": 5,
            "items": [
                _track_item("ok1", "Playable"),
                {"item": None, "track": None},
                _track_item("unp", "Unplayable", is_playable=False),
                _track_item("reg", "Region Locked", is_playable=False, restrictions={"reason": "market"}),
                _track_item("loc", "Local File", uri="spotify:local:::Local:120", is_local=True),
            ],
        }

        with patch.object(playlists_mod, "_spotify_api_request", return_value=page):
            res = asyncio.run(playlists_mod.scan_playlist_issues(plugin, "pl_dead"))

        assert res["ok"] is True
        assert res["duplicates"] == []
        assert len(res["dead_tracks"]) == 4
        by_pos = {d["position"]: d for d in res["dead_tracks"]}
        assert by_pos[1]["reason"] == "missing"
        assert by_pos[2]["reason"] == "unplayable"
        assert by_pos[3]["reason"] == "region_locked"
        assert by_pos[4]["reason"] == "local"
        assert all(d["selected"] is False for d in res["dead_tracks"])

    def test_invalid_playlist_id_rejected(self) -> None:
        plugin = _make_plugin()
        res = asyncio.run(playlists_mod.scan_playlist_issues(plugin, "../bad/id"))
        assert res["ok"] is False


class TestCleanAndUndoPlaylistTracks:
    def test_chunked_120_item_clean_snapshot_chain_and_one_time_undo(self, tmp_path: Path) -> None:
        with StorageService(str(tmp_path / "deckify.db")) as store:
            plugin = _make_plugin(storage=store)
            items = [
                {"uri": f"spotify:track:t{i}", "position": i}
                for i in range(120)
            ] + [
                {"uri": "spotify:local:::skip:10", "position": 120, "is_local": True},
            ]

            calls: list[tuple[str, str, dict | None]] = []

            def fake_api(endpoint, token, method="GET", params=None, body=None):
                calls.append((method, endpoint, body))
                if method == "DELETE":
                    idx = sum(1 for m, _, _ in calls if m == "DELETE")
                    return {"snapshot_id": f"snap-del-{idx}"}
                if method == "POST":
                    idx = sum(1 for m, _, _ in calls if m == "POST")
                    return {"snapshot_id": f"snap-undo-{idx}"}
                return {}

            with patch.object(playlists_mod, "_spotify_api_request", side_effect=fake_api):
                clean_res = asyncio.run(
                    playlists_mod.clean_playlist_tracks(plugin, "test_playlist_1", items, snapshot_id="snap-init")
                )

            assert clean_res["ok"] is True
            assert clean_res["removed_count"] == 120
            assert clean_res["snapshot_id"] == "snap-del-2"
            assert clean_res["undo_id"]

            del_calls = [c for c in calls if c[0] == "DELETE"]
            assert len(del_calls) == 2
            assert len(del_calls[0][2]["items"]) == 100  # type: ignore[index]
            assert len(del_calls[1][2]["items"]) == 20  # type: ignore[index]
            assert del_calls[0][2]["snapshot_id"] == "snap-init"  # type: ignore[index]
            assert del_calls[1][2]["snapshot_id"] == "snap-del-1"  # type: ignore[index]

            # Undo restores all 120 URIs in 2 POST chunks <= 100
            with patch.object(playlists_mod, "_spotify_api_request", side_effect=fake_api):
                undo_res = asyncio.run(playlists_mod.undo_playlist_clean(plugin, clean_res["undo_id"]))

            assert undo_res["ok"] is True
            assert undo_res["restored_count"] == 120
            assert undo_res["playlist_id"] == "test_playlist_1"
            post_calls = [c for c in calls if c[0] == "POST"]
            assert len(post_calls) == 2
            assert len(post_calls[0][2]["uris"]) == 100  # type: ignore[index]
            assert len(post_calls[1][2]["uris"]) == 20  # type: ignore[index]

            # Double undo rejected cleanly
            with patch.object(playlists_mod, "_spotify_api_request", side_effect=fake_api):
                undo_again = asyncio.run(playlists_mod.undo_playlist_clean(plugin, clean_res["undo_id"]))
            assert undo_again["ok"] is False

    def test_clean_falls_back_to_tracks_endpoint(self, tmp_path: Path) -> None:
        with StorageService(str(tmp_path / "deckify.db")) as store:
            plugin = _make_plugin(storage=store)
            seen_endpoints: list[str] = []

            def fake_api(endpoint, token, method="GET", params=None, body=None):
                seen_endpoints.append(endpoint)
                if endpoint.endswith("/items"):
                    raise _http_error(404)
                return {"snapshot_id": "snap-legacy"}

            with patch.object(playlists_mod, "_spotify_api_request", side_effect=fake_api):
                res = asyncio.run(
                    playlists_mod.clean_playlist_tracks(
                        plugin,
                        "pl_fallback",
                        [{"uri": "spotify:track:a", "position": 1}],
                    )
                )

            assert res["ok"] is True
            assert seen_endpoints == ["playlists/pl_fallback/items", "playlists/pl_fallback/tracks"]

    def test_invalid_undo_id_rejected(self) -> None:
        plugin = _make_plugin()
        res = asyncio.run(playlists_mod.undo_playlist_clean(plugin, "not-hex!"))
        assert res["ok"] is False


class TestCleanerSafety:
    def test_invalid_positions_rejected_and_deduped(self, tmp_path: Path) -> None:
        with StorageService(str(tmp_path / "deckify.db")) as store:
            plugin = _make_plugin(storage=store)
            bodies: list[dict] = []

            def fake_api(endpoint, token, method="GET", params=None, body=None):
                bodies.append(body)
                return {"snapshot_id": "s1"}

            items = [
                {"uri": "spotify:track:a"},
                {"uri": "spotify:track:b", "position": -1},
                {"uri": "spotify:track:c", "position": True},
                {"uri": "spotify:track:d", "position": "3"},
                {"uri": "spotify:track:e", "position": 4},
                {"uri": "spotify:track:e", "position": 4},
            ]
            with patch.object(playlists_mod, "_spotify_api_request", side_effect=fake_api):
                res = asyncio.run(playlists_mod.clean_playlist_tracks(plugin, "pl_x", items))
            assert res["ok"] is True
            assert res["removed_count"] == 1
            assert len(bodies) == 1
            assert bodies[0]["items"] == [{"uri": "spotify:track:e", "positions": [4]}]

    def test_all_invalid_makes_no_delete(self) -> None:
        plugin = _make_plugin()
        with patch.object(playlists_mod, "_spotify_api_request") as api:
            res = asyncio.run(playlists_mod.clean_playlist_tracks(plugin, "pl_x", [{"uri": "spotify:track:a"}]))
        assert res["ok"] is True and res["removed_count"] == 0
        api.assert_not_called()

    def test_snapshot_saved_before_delete_and_partial_failure_returns_undo_id(self, tmp_path: Path) -> None:
        with StorageService(str(tmp_path / "deckify.db")) as store:
            plugin = _make_plugin(storage=store)
            order: list[str] = []
            real_save = store.save_cleaner_snapshot

            def spy_save(*a, **kw):
                order.append("save")
                return real_save(*a, **kw)

            calls = {"n": 0}

            def fake_api(endpoint, token, method="GET", params=None, body=None):
                order.append(method)
                calls["n"] += 1
                if calls["n"] == 2:
                    raise _http_error(500)
                return {"snapshot_id": "s"}

            items = [{"uri": f"spotify:track:{i}", "position": i} for i in range(120)]
            with (
                patch.object(store, "save_cleaner_snapshot", side_effect=spy_save),
                patch.object(playlists_mod, "_spotify_api_request", side_effect=fake_api),
            ):
                res = asyncio.run(playlists_mod.clean_playlist_tracks(plugin, "pl_x", items))
            assert order[0] == "save"
            assert res["ok"] is False
            assert res["undo_id"]
            assert res["partial"] is True

    def test_undo_ascending_and_failure_keeps_snapshot_retryable(self, tmp_path: Path) -> None:
        with StorageService(str(tmp_path / "deckify.db")) as store:
            plugin = _make_plugin(storage=store)
            undo_id = store.save_cleaner_snapshot(
                "pl_x",
                [
                    {"uri": "spotify:track:c", "position": 9},
                    {"uri": "spotify:track:b", "position": 5},
                    {"uri": "spotify:track:a", "position": 1},
                ],
                snapshot_id="s0",
            )
            with patch.object(playlists_mod, "_spotify_api_request", side_effect=_http_error(500)):
                bad = asyncio.run(playlists_mod.undo_playlist_clean(plugin, undo_id))
            assert bad["ok"] is False
            assert not store.get_cleaner_snapshot(undo_id)["restored"]

            posted: list[list[str]] = []

            def fake_api(endpoint, token, method="GET", params=None, body=None):
                posted.append(body["uris"])
                return {"snapshot_id": "s2"}

            with patch.object(playlists_mod, "_spotify_api_request", side_effect=fake_api):
                ok = asyncio.run(playlists_mod.undo_playlist_clean(plugin, undo_id))
            assert ok["ok"] is True
            assert posted == [["spotify:track:a", "spotify:track:b", "spotify:track:c"]]
            assert store.get_cleaner_snapshot(undo_id)["restored"]

    def test_scan_sends_market_and_fetches_snapshot_id(self) -> None:
        plugin = _make_plugin()
        seen: list[tuple[str, dict | None]] = []

        def fake_api(endpoint, token, method="GET", params=None, body=None):
            seen.append((endpoint, params))
            if endpoint == "playlists/pl_m":
                return {"snapshot_id": "top-snap"}
            return {"total": 1, "items": [_track_item("t1", "One")]}

        with patch.object(playlists_mod, "_spotify_api_request", side_effect=fake_api):
            res = asyncio.run(playlists_mod.scan_playlist_issues(plugin, "pl_m"))
        assert res["snapshot_id"] == "top-snap"
        page_calls = [p for e, p in seen if e != "playlists/pl_m"]
        assert page_calls and all(p.get("market") == "from_token" for p in page_calls)


class TestSmartShufflePlaylist:
    def test_excludes_recent_24h_per_profile_and_dispatches_play(self, tmp_path: Path) -> None:
        now = time.time()
        with StorageService(str(tmp_path / "deckify.db")) as store:
            store.set_active_profile_id("alice")
            store.record_track_play("t1", "spotify:track:t1", played_at=now - 600)
            store.record_track_play("t2", "spotify:track:t2", played_at=now - 3600)

            plugin = _make_plugin(storage=store)
            uris = ["spotify:track:t1", "spotify:track:t2", "spotify:track:t3", "spotify:track:t4"]
            dispatched: list[tuple[str, str, dict | None]] = []

            def fake_api(endpoint, token, method="GET", params=None, body=None):
                dispatched.append((method, endpoint, body))
                return {}

            with patch.object(playlists_mod, "_spotify_api_request", side_effect=fake_api):
                res = asyncio.run(
                    playlists_mod.smart_shuffle_playlist(plugin, "pl_s", track_uris=uris, window_s=86400, play=True)
                )

            assert res["ok"] is True
            assert res["fresh_count"] == 2
            assert res["replayed_count"] == 2
            assert res["used_fallback"] is False
            # Fresh tracks come first; recent tracks follow oldest-first (t2 before t1)
            assert set(res["uris"][:2]) == {"spotify:track:t3", "spotify:track:t4"}
            assert res["uris"][2:] == ["spotify:track:t2", "spotify:track:t1"]
            assert dispatched == [("PUT", "me/player/play", {"uris": res["uris"]})]

            # Bob has no play history, so all 4 tracks are fresh
            store.set_active_profile_id("bob")
            bob_res = asyncio.run(
                playlists_mod.smart_shuffle_playlist(plugin, "pl_s", track_uris=uris, window_s=86400)
            )
            assert bob_res["fresh_count"] == 4
            assert bob_res["replayed_count"] == 0

    def test_short_playlist_fallback_orders_oldest_first(self, tmp_path: Path) -> None:
        now = time.time()
        with StorageService(str(tmp_path / "deckify.db")) as store:
            store.record_track_play("a", "spotify:track:a", played_at=now - 100)
            store.record_track_play("b", "spotify:track:b", played_at=now - 5000)
            store.record_track_play("c", "spotify:track:c", played_at=now - 1000)
            plugin = _make_plugin(storage=store)

            res = asyncio.run(
                playlists_mod.smart_shuffle_playlist(
                    plugin,
                    "pl_short",
                    track_uris=["spotify:track:a", "spotify:track:b", "spotify:track:c"],
                    window_s=86400,
                )
            )

            assert res["ok"] is True
            assert res["used_fallback"] is True
            assert res["fresh_count"] == 0
            assert res["replayed_count"] == 3
            assert res["uris"] == ["spotify:track:b", "spotify:track:c", "spotify:track:a"]
