"""Regression tests for Phase 48 backend RPC bugfixes (RPC-03, RPC-04, RPC-05)."""

from __future__ import annotations

import asyncio
import os
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from py_modules.features.local_music.metadata import LocalTrackMetadata
from py_modules.rpc.ecosystem_mixin import EcosystemRpcMixin
from py_modules.rpc.library_mixin import LibraryRpcMixin
from py_modules.rpc.playback_mixin import PlaybackRpcMixin


def _run(coro):
    return asyncio.run(coro)


class _DummyLibrary(LibraryRpcMixin):
    def __init__(self, root: Path, storage: object) -> None:
        self._root = root
        self._storage = storage

    def _get_local_scanner(self):
        return SimpleNamespace(get_configured_roots=lambda: [{"path": str(self._root)}])


class _DummyEcosystem(EcosystemRpcMixin):
    def __init__(self, soundtrack_manager: object, pocket_mode: object) -> None:
        self._soundtrack_manager = soundtrack_manager
        self._dock_switcher = SimpleNamespace(is_docked=False)
        self._tv_mode_active = False
        self._pocket_mode = pocket_mode

    def _get_pocket_mode(self):
        return self._pocket_mode


class _DummyPlayback(PlaybackRpcMixin):
    def __init__(self, power_governor: object) -> None:
        self._settings = {"canvas_enabled": True}
        self._power_governor = power_governor


class TestRpc03RefreshLocalTrackMetadata:
    def test_calls_parse_audio_metadata_with_root_dir_and_preserves_cover_key(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            track_file = root / "song.mp3"
            track_file.write_bytes(b"ID3" + b"\x00" * 64)
            clean_path = os.path.normpath(str(track_file))

            storage = MagicMock()
            storage.list_local_tracks.return_value = [{"path": clean_path, "cover_key": "existing-digest-123"}]
            plugin = _DummyLibrary(root, storage)

            fake_meta = LocalTrackMetadata(
                path=clean_path,
                root_dir=str(root),
                title="Song",
                artist="Artist",
                album="Album",
                album_artist="Artist",
                track_number=3,
                year=2025,
                duration_ms=180000,
                format="mp3",
                size_bytes=67,
                mtime=1.0,
                cover_bytes=None,
                cover_mime=None,
            )

            with (
                patch("py_modules.rpc.library_mixin.parse_audio_metadata", return_value=fake_meta) as mock_parse,
                patch("py_modules.features.local_music.metadata.find_folder_cover", return_value=None),
            ):
                res = _run(plugin.refresh_local_track_metadata(str(track_file)))

            assert res["ok"] is True
            assert res["track"]["cover_key"] == "existing-digest-123"
            assert res["track"]["track_number"] == 3
            assert mock_parse.call_count == 1
            args, kwargs = mock_parse.call_args
            assert args == (clean_path, root)
            assert "allowed_roots" not in kwargs
            storage.upsert_local_tracks.assert_called_once()
            upserted = storage.upsert_local_tracks.call_args[0][0][0]
            assert upserted["cover_key"] == "existing-digest-123"

    def test_preserves_storage_when_parse_returns_none(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            track_file = root / "corrupt.mp3"
            track_file.write_bytes(b"BAD")

            storage = MagicMock()
            storage.list_local_tracks.return_value = [{"path": str(track_file), "cover_key": "keep-me"}]
            plugin = _DummyLibrary(root, storage)

            with patch("py_modules.rpc.library_mixin.parse_audio_metadata", return_value=None):
                res = _run(plugin.refresh_local_track_metadata(str(track_file)))

            assert res["ok"] is False
            storage.upsert_local_tracks.assert_not_called()

    def test_preserves_storage_when_parse_raises(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            track_file = root / "broken.mp3"
            track_file.write_bytes(b"BAD")

            storage = MagicMock()
            storage.list_local_tracks.return_value = [{"path": str(track_file), "cover_key": "keep-me"}]
            plugin = _DummyLibrary(root, storage)

            with patch("py_modules.rpc.library_mixin.parse_audio_metadata", side_effect=ValueError("boom")):
                res = _run(plugin.refresh_local_track_metadata(str(track_file)))

            assert res["ok"] is False
            storage.upsert_local_tracks.assert_not_called()


class TestRpc04EnterPocketMode:
    def test_reads_active_game_app_id(self) -> None:
        pocket = MagicMock()
        pocket.enter.return_value = {"ok": True, "active": True}
        sm = SimpleNamespace(_active_game_app_id=12345)
        plugin = _DummyEcosystem(sm, pocket)

        res = _run(plugin.enter_pocket_mode(auto_triggered=True))

        assert res["ok"] is True
        pocket.enter.assert_called_once_with(is_game_running=True, is_docked=False, auto_triggered=True)

    def test_ignores_stale_active_app_id_attribute(self) -> None:
        pocket = MagicMock()
        pocket.enter.return_value = {"ok": True, "active": True}
        sm = SimpleNamespace(_active_game_app_id=None, _active_app_id=99999)
        plugin = _DummyEcosystem(sm, pocket)

        res = _run(plugin.enter_pocket_mode(auto_triggered=False))

        assert res["ok"] is True
        pocket.enter.assert_called_once_with(is_game_running=False, is_docked=False, auto_triggered=False)


class TestRpc05GetTrackCanvas:
    def test_calls_power_governor_get_status_dict(self) -> None:
        pg = MagicMock()
        pg.get_status_dict.return_value = {"eco_active": True, "reason": "battery"}
        plugin = _DummyPlayback(pg)

        with patch(
            "py_modules.integrations.cdp.canvas.get_track_canvas_url",
            return_value={"ok": True, "canvas_url": "", "fallback": True, "reason": "eco_mode"},
        ) as mock_canvas:
            res = _run(plugin.get_track_canvas("spotify:track:abc123"))

        assert res["ok"] is True
        pg.get_status_dict.assert_called_once_with()
        pg.get_status.assert_not_called()
        assert mock_canvas.call_args.kwargs["eco_status"] == {"eco_active": True, "reason": "battery"}
