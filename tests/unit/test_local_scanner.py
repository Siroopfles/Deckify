"""Unit tests for multi-root symlink-safe local music scanner and local-cover:// image proxy."""

from __future__ import annotations

import base64
import os
import struct
from pathlib import Path
from typing import Any

import pytest

from py_modules.features.local_music.scanner import (
    LocalMusicScanner,
    get_default_music_dirs,
    is_path_within_roots,
)
from py_modules.integrations.images import proxy

JPEG_MAGIC = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"


class FakeStorage:
    """Minimal duck-typed storage matching Plan 40-02's local tracks & cache interface."""

    def __init__(self) -> None:
        self.tracks: dict[str, dict[str, Any]] = {}
        self.cache_touches: list[tuple[str, str, str, int]] = []

    def get_local_tracks_index(self) -> dict[str, dict[str, Any]]:
        return {
            path: {"size_bytes": row["size_bytes"], "mtime": row["mtime"]}
            for path, row in self.tracks.items()
        }

    def upsert_local_tracks(self, rows: list[dict[str, Any]]) -> None:
        for row in rows:
            self.tracks[row["path"]] = dict(row)

    def delete_local_tracks_by_paths(self, paths: list[str]) -> None:
        for p in paths:
            self.tracks.pop(p, None)

    def touch_cache_entry(
        self,
        key: str,
        category: str,
        file_path: str,
        size_bytes: int,
        ttl_seconds: int | None = None,
    ) -> None:
        self.cache_touches.append((key, category, file_path, size_bytes))

    def evict_cache(self, max_bytes: int, category: str, ttl_seconds: int | None = None) -> None:
        return None


def _make_minimal_mp3(title: str = "Test") -> bytes:
    payload = b"\x03" + title.encode("utf-8")
    frame = b"TIT2" + struct.pack(">I", len(payload)) + b"\x00\x00" + payload
    size = len(frame)
    synch = bytes([(size >> 21) & 0x7F, (size >> 14) & 0x7F, (size >> 7) & 0x7F, size & 0x7F])
    return b"ID3\x03\x00\x00" + synch + frame + b"\xff\xfb\x90\x00" + (b"\x00" * 2048)


def test_default_and_extra_roots(tmp_path: Path) -> None:
    defaults = get_default_music_dirs()
    assert len(defaults) == 2
    assert defaults[0].endswith("Music")
    assert "steamapps" in defaults[1]

    extra = tmp_path / "sd_music"
    extra.mkdir()
    scanner = LocalMusicScanner(storage=FakeStorage(), extra_dirs=[str(extra), str(extra)])
    roots = scanner.get_configured_roots()
    paths = [r["path"] for r in roots]
    assert paths.count(os.path.normpath(str(extra))) == 1
    extra_entry = next(r for r in roots if r["path"] == os.path.normpath(str(extra)))
    assert extra_entry["exists"] is True
    assert extra_entry["is_default"] is False


def test_incremental_scan_update_force_and_delete(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cache_dir = tmp_path / "img_cache"
    cache_dir.mkdir()
    monkeypatch.setattr(proxy, "IMAGE_CACHE_DIR", str(cache_dir))

    music_root = tmp_path / "music"
    album_dir = music_root / "Artist" / "Album"
    album_dir.mkdir(parents=True)
    track = album_dir / "song.mp3"
    track.write_bytes(_make_minimal_mp3("First Title"))
    (album_dir / "folder.jpg").write_bytes(JPEG_MAGIC)

    storage = FakeStorage()
    scanner = LocalMusicScanner(storage=storage)

    # First scan adds the track and caches folder cover.
    res1 = scanner.scan(extra_dirs=[str(music_root)], include_defaults=False)
    assert res1["scanned"] == 1
    assert res1["added"] == 1
    assert res1["updated"] == 0
    assert res1["removed"] == 0
    assert len(storage.tracks) == 1
    row = next(iter(storage.tracks.values()))
    assert row["title"] == "First Title"
    assert row["cover_uri"] and row["cover_uri"].startswith(proxy.LOCAL_COVER_PREFIX)
    assert len(storage.cache_touches) == 1

    # Proxy roundtrip serves cached local cover as Base64 data URI.
    data_uri = proxy.get_image(row["cover_uri"], storage=storage)
    assert data_uri is not None
    assert data_uri.startswith("data:image/jpeg;base64,")
    decoded = base64.b64decode(data_uri.split(",", 1)[1])
    assert decoded == JPEG_MAGIC

    # Second scan with unchanged size/mtime skips re-parsing.
    res2 = scanner.scan(extra_dirs=[str(music_root)], include_defaults=False)
    assert res2["scanned"] == 1
    assert res2["added"] == 0
    assert res2["updated"] == 0

    # Forced scan re-parses even without mtime change.
    res_force = scanner.scan(extra_dirs=[str(music_root)], force=True, include_defaults=False)
    assert res_force["updated"] == 1

    # Changing mtime and content triggers incremental update.
    track.write_bytes(_make_minimal_mp3("Updated Title"))
    future = track.stat().st_mtime + 10.0
    os.utime(track, (future, future))
    res3 = scanner.scan(extra_dirs=[str(music_root)], include_defaults=False)
    assert res3["updated"] == 1
    assert next(iter(storage.tracks.values()))["title"] == "Updated Title"

    # Deleting file removes row from storage.
    track.unlink()
    res4 = scanner.scan(extra_dirs=[str(music_root)], include_defaults=False)
    assert res4["removed"] == 1
    assert storage.tracks == {}


def test_symlink_escape_rejected(tmp_path: Path) -> None:
    root = tmp_path / "root"
    root.mkdir()
    outside_dir = tmp_path / "outside"
    outside_dir.mkdir()
    outside_file = outside_dir / "secret.mp3"
    outside_file.write_bytes(_make_minimal_mp3("Secret"))

    internal_file = root / "ok.mp3"
    internal_file.write_bytes(_make_minimal_mp3("Allowed"))

    assert is_path_within_roots(internal_file, [root.resolve()]) == root.resolve()
    assert is_path_within_roots(outside_file, [root.resolve()]) is None

    try:
        os.symlink(outside_file, root / "escape.mp3")
        os.symlink(outside_dir, root / "escape_dir")
    except OSError:
        pytest.skip("Symlinks require elevated privileges on this Windows host")

    storage = FakeStorage()
    scanner = LocalMusicScanner(storage=storage)
    res = scanner.scan(extra_dirs=[str(root)], include_defaults=False)
    assert res["added"] == 1
    assert len(storage.tracks) == 1
    assert next(iter(storage.tracks.values()))["title"] == "Allowed"


def test_local_cover_proxy_rejects_traversal_and_keeps_ssrf_guards(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    cache_dir = tmp_path / "img_cache"
    cache_dir.mkdir()
    monkeypatch.setattr(proxy, "IMAGE_CACHE_DIR", str(cache_dir))

    # Malformed / traversal / uppercase digests are rejected.
    assert proxy.get_image("local-cover://../../etc/passwd") is None
    assert proxy.get_image("local-cover://not-a-hex-digest") is None
    assert proxy.get_image("local-cover://" + ("A" * 64)) is None
    assert proxy.get_image("local-cover://" + ("0" * 64)) is None

    # Non-HTTPS or non-Spotify URLs remain strictly rejected.
    with pytest.raises(ValueError, match="HTTPS"):
        proxy._validate_image_url("http://i.scdn.co/image/abc")
    with pytest.raises(ValueError, match="HTTPS"):
        proxy._fetch_spotify_image("http://127.0.0.1/secret.jpg")

    # Oversized local covers are rejected on store.
    with pytest.raises(ValueError, match="2 MB"):
        proxy.store_local_cover("big", "image/jpeg", b"x" * (proxy.MAX_LOCAL_COVER_BYTES + 1))
