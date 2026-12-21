"""Branch and line coverage tests for py_modules/core/storage_cleaner.py."""

from __future__ import annotations

import contextlib
import json
import sqlite3
from pathlib import Path

import pytest

from py_modules.core.storage import StorageService


@pytest.fixture
def storage(tmp_path: Path) -> StorageService:
    svc = StorageService(str(tmp_path / "deckify.db"))
    svc.initialize()
    yield svc
    svc.close()


def test_local_tracks_edge_cases(storage: StorageService) -> None:
    assert storage.upsert_local_tracks([]) == 0
    assert storage.upsert_local_tracks(["not-a-dict", {"path": "   "}]) == 0  # type: ignore[list-item]
    assert storage.delete_local_tracks_by_paths([]) == 0
    assert storage.get_local_tracks_index() == {}

    inserted = storage.upsert_local_tracks(
        [
            {
                "path": "/music/artist/song.flac",
                "root_dir": "/music",
                "title": "Song",
                "artist": "Artist",
                "album": "Album",
                "duration_ms": 180000,
                "format": "flac",
                "size_bytes": 1024,
                "mtime": 123.0,
            }
        ]
    )
    assert inserted == 1
    assert storage.get_local_tracks_index() == {"/music/artist/song.flac": (123.0, 1024)}
    assert len(storage.list_local_tracks(query="song")) == 1
    assert len(storage.list_local_tracks(query="missing")) == 0
    assert storage.delete_local_tracks_by_paths(["/music/artist/song.flac"]) == 1


def test_cleaner_snapshots_validation_and_corrupt_json(storage: StorageService) -> None:
    with pytest.raises(ValueError, match="non-empty"):
        storage.save_cleaner_snapshot("   ", [])

    assert storage.get_cleaner_snapshot("   ") is None
    assert storage.update_cleaner_snapshot_items("  ", []) is False
    assert storage.mark_cleaner_snapshot_restored("   ") is False

    undo_id = storage.save_cleaner_snapshot("pl_1", [{"uri": "spotify:track:1"}], snapshot_id="snap_1")
    snap = storage.get_cleaner_snapshot(undo_id)
    assert snap is not None
    assert snap["playlist_id"] == "pl_1"
    assert snap["restored"] is False

    assert storage.update_cleaner_snapshot_items(undo_id, [{"uri": "spotify:track:2"}]) is True
    assert storage.update_cleaner_snapshot_items(undo_id, [], snapshot_id="snap_2") is True
    updated = storage.get_cleaner_snapshot(undo_id)
    assert updated is not None
    assert updated["snapshot_id"] == "snap_2"
    assert updated["removed_items"] == []

    # Corrupt JSON and non-list JSON fall back to empty list
    db_path = storage.db_path
    with contextlib.closing(sqlite3.connect(db_path)) as conn:
        conn.execute(
            "UPDATE playlist_cleaner_snapshots SET removed_items_json = ? WHERE undo_id = ?",
            ("{bad json", undo_id),
        )
        conn.commit()
    corrupt = storage.get_cleaner_snapshot(undo_id)
    assert corrupt is not None
    assert corrupt["removed_items"] == []

    with contextlib.closing(sqlite3.connect(db_path)) as conn:
        conn.execute(
            "UPDATE playlist_cleaner_snapshots SET removed_items_json = ? WHERE undo_id = ?",
            (json.dumps({"not": "a list"}), undo_id),
        )
        conn.commit()
    non_list = storage.get_cleaner_snapshot(undo_id)
    assert non_list is not None
    assert non_list["removed_items"] == []

    assert storage.mark_cleaner_snapshot_restored(undo_id) is True
    assert storage.mark_cleaner_snapshot_restored(undo_id) is False


def test_audio_features_empty_and_invalid_inputs(storage: StorageService) -> None:
    assert storage.get_cached_audio_features([]) == {}
    storage.upsert_audio_features([])
    storage.upsert_audio_features(["bad-row", {"track_id": "   "}])  # type: ignore[list-item]
    assert storage.get_cached_audio_features(["t1"]) == {}

    storage.upsert_audio_features(
        [
            {"track_id": "t1", "source": "spotify", "bpm": 120.5, "energy": 0.7, "pitch_class": 5, "mode": 1},
            {"track_id": "t2", "source": "miss", "found": False},
        ]
    )
    cached = storage.get_cached_audio_features(["t1", "t2"])
    assert cached["t1"]["bpm"] == 120.5
    assert cached["t1"]["found"] is True
    assert cached["t2"]["found"] is False
    assert cached["t2"]["bpm"] is None


def test_play_history_and_artist_releases_edge_cases(storage: StorageService) -> None:
    storage.record_track_play("", "")
    storage.record_track_play("track123", "")
    storage.record_track_play("spotify:episode:ep1", "")
    assert storage.get_recent_play_history([]) == {}
    hist = storage.get_recent_play_history(["spotify:track:track123", "spotify:episode:ep1"])
    assert "spotify:track:track123" in hist
    assert "spotify:episode:ep1" in hist

    assert storage.get_cached_artist_releases([]) == {}
    storage.upsert_artist_releases("   ", "Nobody", [])
    storage.upsert_artist_releases("art1", "Artist One", [{"id": "rel1"}])
    res = storage.get_cached_artist_releases(["art1"])
    assert res["art1"]["releases"] == [{"id": "rel1"}]

    with contextlib.closing(sqlite3.connect(storage.db_path)) as conn:
        conn.execute(
            "UPDATE artist_releases_cache SET releases_json = ? WHERE artist_id = ?",
            ("not-json", "art1"),
        )
        conn.commit()
    assert storage.get_cached_artist_releases(["art1"])["art1"]["releases"] == []

    with contextlib.closing(sqlite3.connect(storage.db_path)) as conn:
        conn.execute(
            "UPDATE artist_releases_cache SET releases_json = ? WHERE artist_id = ?",
            (json.dumps({"not": "a list"}), "art1"),
        )
        conn.commit()
    assert storage.get_cached_artist_releases(["art1"])["art1"]["releases"] == []
