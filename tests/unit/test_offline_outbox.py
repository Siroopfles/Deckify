"""Unit tests for SQLite v2 offline_mutation_outbox, LWW compaction, and replay (Phase 36-01)."""

from __future__ import annotations

import io
import os
import sqlite3
import tempfile
import time
import unittest
import urllib.error
from unittest import mock

from py_modules.core import storage as storage_mod
from py_modules.core import storage_cache as storage_cache_mod
from py_modules.core.storage import (
    SCHEMA_VERSION,
    StorageService,
    set_active_storage,
)
from py_modules.domains.library import offline as offline_mod
from py_modules.domains.library import playlists as playlists_mod
from py_modules.domains.library.offline import (
    OfflineOutboxManager,
    clear_offline_outbox,
    compact_pending_mutations,
    dismiss_failed_outbox_items,
    enqueue_offline_mutation,
    get_offline_outbox_state,
    notify_outbox_ready_if_pending,
    replay_offline_mutations,
)
from py_modules.domains.playback import controls as controls_mod
from py_modules.domains.playback import lyrics as lyrics_mod


class TestOfflineOutboxSchemaAndCompaction(unittest.TestCase):
    def test_schema_v2_fresh_and_v1_migration(self) -> None:
        self.assertGreaterEqual(SCHEMA_VERSION, 3)
        with tempfile.TemporaryDirectory() as tmp:
            # 1. Fresh DB creates v3 tables and index
            fresh_path = os.path.join(tmp, "fresh.db")
            st = StorageService(fresh_path)
            try:
                self.assertIn("offline_mutation_outbox", st.list_tables())
                with st._lock:
                    row = st._require_conn().execute("SELECT MAX(version) AS v FROM schema_migrations").fetchone()
                    self.assertGreaterEqual(int(row["v"]), 3)
            finally:
                st.close()

            # 2. Existing v1 DB migrates idempotently to v3
            v1_path = os.path.join(tmp, "v1.db")
            conn = sqlite3.connect(v1_path)
            with conn:
                conn.execute("CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at REAL NOT NULL)")
                conn.execute(
                    "INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)",
                    (time.time(),),
                )
                conn.execute(
                    "CREATE TABLE lyrics_offsets (track_id TEXT PRIMARY KEY, offset_ms INTEGER NOT NULL, updated_at REAL NOT NULL)"  # noqa: E501
                )
                conn.execute(
                    "INSERT INTO lyrics_offsets (track_id, offset_ms, updated_at) VALUES ('t1', 300, ?)",
                    (time.time(),),
                )
            conn.close()

            migrated = StorageService(v1_path)
            try:
                self.assertIn("offline_mutation_outbox", migrated.list_tables())
                self.assertEqual(migrated.get_lyrics_offset("t1"), 300)
                with migrated._lock:
                    row = migrated._require_conn().execute("SELECT MAX(version) AS v FROM schema_migrations").fetchone()
                    self.assertGreaterEqual(int(row["v"]), 3)
            finally:
                migrated.close()

    def test_allowlist_and_crud(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            st = StorageService(os.path.join(tmp, "deckify.db"))
            try:
                with self.assertRaises(ValueError):
                    st.enqueue_outbox_mutation("drop_table", "track:1", {})
                with self.assertRaises(ValueError):
                    st.enqueue_outbox_mutation("like_track", "   ", {})

                mid = st.enqueue_outbox_mutation("like_track", "track:abc", {"track_id": "abc"}, created_at=100.0)
                self.assertGreater(mid, 0)
                items = st.list_outbox_mutations(status="pending")
                self.assertEqual(len(items), 1)
                self.assertEqual(items[0]["mutation_type"], "like_track")
                self.assertEqual(items[0]["payload"], {"track_id": "abc"})

                st.mark_outbox_failed(mid, 404, "Not found")
                summary = st.get_outbox_summary()
                self.assertEqual(summary["pending_count"], 0)
                self.assertEqual(summary["failed_count"], 1)
                self.assertEqual(summary["failed_items"][0]["http_status"], 404)

                self.assertTrue(st.delete_outbox_mutation(mid))
                self.assertEqual(st.get_outbox_summary()["failed_count"], 0)
            finally:
                st.close()

    def test_lww_compaction_pairs_and_lyrics_collapse(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            st = StorageService(os.path.join(tmp, "deckify.db"))
            set_active_storage(st)
            try:
                # Like then unlike cancels out
                enqueue_offline_mutation("like_track", "track:t1", {"track_id": "t1"}, created_at=1.0)
                enqueue_offline_mutation("unlike_track", "track:t1", {"track_id": "t1"}, created_at=2.0)

                # Unlike -> like -> unlike collapses to latest unlike?
                # Wait: unlike then like then unlike -> first != last -> cancels out to 0!
                # Like -> unlike -> like -> first == last -> keeps latest like!
                enqueue_offline_mutation("like_track", "track:t2", {"track_id": "t2"}, created_at=1.0)
                enqueue_offline_mutation("unlike_track", "track:t2", {"track_id": "t2"}, created_at=2.0)
                enqueue_offline_mutation("like_track", "track:t2", {"track_id": "t2"}, created_at=3.0)

                # Playlist add then remove cancels out
                enqueue_offline_mutation(
                    "playlist_add",
                    "playlist:p1:track:spotify:track:x",
                    {"playlist_id": "p1", "track_uri": "spotify:track:x"},
                    created_at=4.0,
                )
                enqueue_offline_mutation(
                    "playlist_remove",
                    "playlist:p1:track:spotify:track:x",
                    {"playlist_id": "p1", "track_uri": "spotify:track:x"},
                    created_at=5.0,
                )

                # Multiple lyrics offsets collapse to latest
                enqueue_offline_mutation(
                    "lyrics_offset",
                    "lyrics:t3",
                    {"track_id": "t3", "offset_ms": 100},
                    created_at=6.0,
                )
                enqueue_offline_mutation(
                    "lyrics_offset",
                    "lyrics:t3",
                    {"track_id": "t3", "offset_ms": -250},
                    created_at=7.0,
                )

                compact_pending_mutations()
                state = get_offline_outbox_state()
                self.assertEqual(state["pending_count"], 2)
                pending = state["pending_items"]
                self.assertEqual(pending[0]["resource_key"], "track:t2")
                self.assertEqual(pending[0]["mutation_type"], "like_track")
                self.assertEqual(pending[1]["resource_key"], "lyrics:t3")
                self.assertEqual(pending[1]["payload"]["offset_ms"], -250)

                clear_offline_outbox()
                self.assertEqual(get_offline_outbox_state()["pending_count"], 0)
            finally:
                set_active_storage(None)
                st.close()

    def test_bounded_outbox_compacts_before_rejecting(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            st = StorageService(os.path.join(tmp, "deckify.db"))
            try:
                with (
                    mock.patch.object(storage_mod, "MAX_OUTBOX_ROWS", 4),
                    mock.patch.object(storage_cache_mod, "MAX_OUTBOX_ROWS", 4),
                ):
                    mgr = OfflineOutboxManager(storage=st)
                    mgr.enqueue("lyrics_offset", "lyrics:t1", {"track_id": "t1", "offset_ms": 10}, created_at=1.0)
                    mgr.enqueue("lyrics_offset", "lyrics:t1", {"track_id": "t1", "offset_ms": 20}, created_at=2.0)
                    mgr.enqueue("lyrics_offset", "lyrics:t1", {"track_id": "t1", "offset_ms": 30}, created_at=3.0)
                    mgr.enqueue("lyrics_offset", "lyrics:t1", {"track_id": "t1", "offset_ms": 40}, created_at=4.0)
                    # 5th insert hits cap=4, triggers compaction down to 1, and succeeds
                    mgr.enqueue("like_track", "track:t2", {"track_id": "t2"}, created_at=5.0)
                    self.assertEqual(mgr.get_state()["pending_count"], 2)
            finally:
                st.close()


class _FakePlugin:
    def __init__(self, travel_mode: bool = True) -> None:
        self._settings = {"travel_mode_enabled": travel_mode}
        self._poll_track_id = "track_current"
        self._is_liked = False
        self._track_meta = {"id": "track_current", "is_liked": False}
        self._liked_cache = {}
        self._bookmark_manager = mock.MagicMock()
        self._bookmark_manager.travel_mode_enabled = travel_mode
        self._bookmark_manager._network_lost_session = False

    async def _ensure_token(self) -> str:
        return "tok_test"


class TestOfflineOutboxReplayAndWiring(unittest.IsolatedAsyncioTestCase):
    async def test_offline_queuing_across_likes_playlists_and_lyrics(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            st = StorageService(os.path.join(tmp, "deckify.db"))
            set_active_storage(st)
            plugin = _FakePlugin(travel_mode=True)
            try:
                with (
                    mock.patch.object(controls_mod.decky, "emit", new=mock.AsyncMock()),
                    mock.patch.object(lyrics_mod.decky, "emit", new=mock.AsyncMock()),
                ):
                    like_res = await controls_mod.toggle_like_track(plugin, "t_like", liked=True)
                    self.assertTrue(like_res["ok"])
                    self.assertTrue(like_res["queued"])

                    add_res = await playlists_mod.add_track_to_playlist(plugin, "pl_1", "spotify:track:t_pl")
                    self.assertTrue(add_res["ok"])
                    self.assertTrue(add_res["queued"])

                    rem_res = await playlists_mod.remove_track_from_playlist(plugin, "pl_1", "spotify:track:t_pl2")
                    self.assertTrue(rem_res["ok"])
                    self.assertTrue(rem_res["queued"])

                    off_res = await lyrics_mod.set_track_lyrics_offset("t_lyr", 350, plugin_or_ctx=plugin)
                    self.assertTrue(off_res["ok"])
                    self.assertTrue(off_res["queued"])
                    # Local SQLite lyrics_offsets is updated immediately
                    self.assertEqual(st.get_lyrics_offset("t_lyr"), 350)

                    state = get_offline_outbox_state()
                    self.assertEqual(state["pending_count"], 4)
            finally:
                set_active_storage(None)
                st.close()

    async def test_replay_isolates_403_404_410_and_retains_transient(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            st = StorageService(os.path.join(tmp, "deckify.db"))
            set_active_storage(st)
            plugin = _FakePlugin(travel_mode=False)
            try:
                # Cancelled pair should be compacted before replay
                enqueue_offline_mutation("like_track", "track:cancel", {"track_id": "cancel"}, created_at=1.0)
                enqueue_offline_mutation("unlike_track", "track:cancel", {"track_id": "cancel"}, created_at=2.0)

                # Permanent 404 playlist_add, permanent 403 like_track, transient 503 playlist_remove, and succeeding like_track  # noqa: E501
                enqueue_offline_mutation(
                    "playlist_add",
                    "playlist:deleted:track:spotify:track:1",
                    {"playlist_id": "deleted", "track_uri": "spotify:track:1"},
                    created_at=3.0,
                )
                enqueue_offline_mutation(
                    "like_track",
                    "track:forbidden",
                    {"track_id": "forbidden"},
                    created_at=4.0,
                )
                enqueue_offline_mutation(
                    "playlist_remove",
                    "playlist:ok:track:spotify:track:2",
                    {"playlist_id": "ok", "track_uri": "spotify:track:2"},
                    created_at=5.0,
                )
                enqueue_offline_mutation(
                    "like_track",
                    "track:succeeds",
                    {"track_id": "succeeds"},
                    created_at=6.0,
                )

                calls: list[tuple[str, str]] = []

                def fake_spotify_api(endpoint, token, method="GET", params=None, body=None):
                    calls.append((method, endpoint))
                    if endpoint == "playlists/deleted/items":
                        raise urllib.error.HTTPError(endpoint, 404, "Not Found", {}, io.BytesIO(b""))
                    if endpoint == "me/library" and params and "forbidden" in params.get("uris", ""):
                        raise urllib.error.HTTPError(endpoint, 403, "Forbidden", {}, io.BytesIO(b""))
                    if endpoint == "playlists/ok/items" and method == "DELETE":
                        raise urllib.error.HTTPError(endpoint, 503, "Service Unavailable", {}, io.BytesIO(b""))
                    return {}

                with (
                    mock.patch.object(offline_mod, "_spotify_api_request", side_effect=fake_spotify_api),
                    mock.patch.object(offline_mod.decky, "emit", new=mock.AsyncMock()),
                ):
                    res = await replay_offline_mutations(plugin)

                self.assertTrue(res["ok"])
                self.assertEqual(res["replayed"], 1)  # track:succeeds
                self.assertEqual(res["failed"], 2)  # 404 + 403
                self.assertEqual(res["pending"], 1)  # 503 retained as pending
                self.assertEqual(res["transient_errors"], 1)
                # Cancelled pair was never sent
                self.assertFalse(any("cancel" in str(c) for c in calls))

                state = get_offline_outbox_state()
                self.assertEqual(state["pending_items"][0]["attempts"], 1)
                self.assertEqual(state["pending_items"][0]["http_status"], 503)
                failed_codes = sorted(item["http_status"] for item in state["failed_items"])
                self.assertEqual(failed_codes, [403, 404])

                dismiss_failed_outbox_items()
                state_after = get_offline_outbox_state()
                self.assertEqual(state_after["failed_count"], 0)
                self.assertEqual(state_after["pending_count"], 1)
            finally:
                set_active_storage(None)
                st.close()

    async def test_reconnect_emits_offline_outbox_ready_without_auto_replay(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            st = StorageService(os.path.join(tmp, "deckify.db"))
            set_active_storage(st)
            try:
                enqueue_offline_mutation("like_track", "track:t1", {"track_id": "t1"}, created_at=1.0)
                emit_mock = mock.AsyncMock()
                with (
                    mock.patch.object(offline_mod.decky, "emit", new=emit_mock),
                    mock.patch.object(offline_mod, "replay_offline_mutations", new=mock.AsyncMock()) as replay_mock,
                ):
                    pending = await notify_outbox_ready_if_pending()
                    self.assertEqual(pending, 1)
                    emit_mock.assert_awaited_once_with(
                        "offline_outbox_ready",
                        {"pending_count": 1, "failed_count": 0},
                    )
                    replay_mock.assert_not_called()
            finally:
                set_active_storage(None)
                st.close()


class TestOutboxHardening4703(unittest.IsolatedAsyncioTestCase):
    """47-03 task 2 (DOM-04): unknown types preserved, IDs validated/quoted."""

    async def test_unknown_mutation_preserved_and_path_injection_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            st = StorageService(os.path.join(tmp, "deckify.db"))
            set_active_storage(st)
            plugin = _FakePlugin(travel_mode=False)
            try:
                # Unknown rows can only arrive from a newer Deckify's DB
                # (enqueue allowlist rejects them here): insert directly.
                with st._lock:
                    conn = st._require_conn()
                    pid = st._resolve_profile_id(None)
                    with conn:
                        conn.execute(
                            "INSERT INTO offline_mutation_outbox "
                            "(profile_id, mutation_type, resource_key, payload_json, "
                            "created_at, status, attempts) VALUES (?, ?, ?, ?, ?, 'pending', 0)",
                            (pid, "unknown_future_op", "future:1", '{"x": 1}', 1.0),
                        )
                enqueue_offline_mutation(
                    "playlist_add",
                    "playlist:evil",
                    {"playlist_id": "../me/player", "track_uri": "spotify:track:abc123"},
                    created_at=2.0,
                )
                enqueue_offline_mutation(
                    "like_track", "track:evil", {"track_id": "../../me"}, created_at=3.0
                )
                enqueue_offline_mutation(
                    "playlist_add",
                    "playlist:good",
                    {"playlist_id": "good123", "track_uri": "spotify:track:abc123"},
                    created_at=4.0,
                )
                calls = []

                def fake_api(endpoint, token, method="GET", params=None, body=None):
                    calls.append((method, endpoint))
                    return {}

                with (
                    mock.patch.object(offline_mod, "_spotify_api_request", side_effect=fake_api),
                    mock.patch.object(offline_mod.decky, "emit", new=mock.AsyncMock()),
                ):
                    res = await replay_offline_mutations(plugin)

                self.assertTrue(res["ok"])
                self.assertEqual(res["replayed"], 1)
                self.assertEqual(res["failed"], 3)
                self.assertEqual(res["pending"], 0)
                # Only the valid mutation reached the API, with a clean path.
                self.assertEqual(calls, [("POST", "playlists/good123/items")])
                state = get_offline_outbox_state()
                failed_types = sorted(i["mutation_type"] for i in state["failed_items"])
                self.assertEqual(
                    failed_types, ["like_track", "playlist_add", "unknown_future_op"]
                )
                unknown = [
                    i for i in state["failed_items"] if i["mutation_type"] == "unknown_future_op"
                ][0]
                self.assertIn("preserved", unknown["last_error"])
            finally:
                set_active_storage(None)
                st.close()

    def test_spotify_id_validation(self) -> None:
        self.assertEqual(offline_mod._validated_spotify_id("abc123"), "abc123")
        for bad in ("../me/player", "a/b", "a?x=1", "", "a b", "x" * 65, None):
            self.assertIsNone(offline_mod._validated_spotify_id(bad), bad)
        self.assertIsNone(offline_mod._validated_spotify_uri("spotify:track:../me"))
        self.assertEqual(
            offline_mod._validated_spotify_uri("spotify:episode:abc123"),
            "spotify:episode:abc123",
        )


if __name__ == "__main__":
    unittest.main()
