"""Domain RPC mixin extracted from main.py Plugin composition root."""

from __future__ import annotations

import asyncio  # noqa: F401
import contextlib  # noqa: F401
import os  # noqa: F401
import subprocess  # noqa: F401  # nosec B404
import sys  # noqa: F401
import time  # noqa: F401
from typing import Any  # noqa: F401

from py_modules.core import config as common  # noqa: F401
from py_modules.core import resilience, settings_rpc  # noqa: F401
from py_modules.core.circuit_breaker import rpc_safe  # noqa: F401
from py_modules.core.config import (  # noqa: F401
    CACHE_DIR,
    DEFAULT_SETTINGS,
    LIBRESPOT_PID_FILE,
    SETTINGS_FILE,
)
from py_modules.core.decky_shim import DECK_HOME, decky  # noqa: F401
from py_modules.core.paths import resolve_allowed_user_dir
from py_modules.core.process import _exec  # noqa: F401
from py_modules.core.profiles import MAX_PROFILES, ProfileManager, sanitize_profile_id  # noqa: F401
from py_modules.core.storage import StorageService  # noqa: F401
from py_modules.core.supervisor import spawn_supervised  # noqa: F401
from py_modules.domains import library as rpc_library  # noqa: F401
from py_modules.domains import playback as rpc_playback  # noqa: F401
from py_modules.domains.audio import lifecycle  # noqa: F401
from py_modules.domains.library import (  # noqa: F401
    audio_features as library_audio_features,
)
from py_modules.domains.library import (
    catalog as library_catalog,
)
from py_modules.domains.library import (
    discovery as library_discovery,
)
from py_modules.domains.library import (
    offline as library_offline,
)
from py_modules.domains.library import (
    playlists as library_playlists,
)
from py_modules.domains.library import (
    podcasts as library_podcasts,
)
from py_modules.domains.playback import (  # noqa: F401
    controls as playback_controls,
)
from py_modules.domains.playback import (
    volume,
)
from py_modules.domains.playback.local_player import LocalPlayerManager  # noqa: F401
from py_modules.features import backup, dock, eco, equalizer, soundtrack, spectrum, stats  # noqa: F401
from py_modules.features.bluetooth_profiles import BluetoothProfileManager  # noqa: F401
from py_modules.features.flatpak_installer import FlatpakInstallerService  # noqa: F401
from py_modules.features.ha_emitter import HomeAssistantEmitter  # noqa: F401
from py_modules.features.local_music.metadata import parse_audio_metadata  # noqa: F401
from py_modules.features.local_music.scanner import LocalMusicScanner, is_path_within_roots  # noqa: F401
from py_modules.features.pocket_mode import PocketModeService  # noqa: F401
from py_modules.integrations import cdp as cdp_bridge  # noqa: F401
from py_modules.integrations.mpris import service as mpris  # noqa: F401
from py_modules.integrations.spotify import oauth_server  # noqa: F401
from py_modules.integrations.steam import mode as steamos_mode  # noqa: F401
from py_modules.integrations.steam import system  # noqa: F401

_validate_eq_bands = volume.validate_eq_bands


def _save_settings(settings: dict[str, Any], settings_file: str | None = None) -> None:
    common._save_settings(settings, settings_file or SETTINGS_FILE)


class LibraryRpcMixin:
    """RPC mixin for library domain."""

    @rpc_safe
    async def get_playlists(self, offset: int = 0) -> dict:
        return await library_playlists.get_playlists(self, offset)

    @rpc_safe
    async def get_playlist_tracks(
        self,
        playlist_id: str,
        offset: int = 0,
        fetch_all: bool = False,
        limit: int = 50,
    ) -> dict:
        return await rpc_library.get_playlist_tracks(self, playlist_id, offset, fetch_all, limit)

    @rpc_safe
    async def add_track_to_playlist(self, playlist_id: str, track_uri: str) -> dict:
        return await library_playlists.add_track_to_playlist(self, playlist_id, track_uri)

    async def _sync_native_spotify_folders(self) -> list[dict]:
        return await library_playlists.sync_native_spotify_folders(self)

    @rpc_safe
    async def get_playlist_folders(self) -> dict:
        return await library_playlists.get_playlist_folders(self)

    @rpc_safe
    async def manage_playlist_folder(
        self,
        action: str,
        folder_id: str = "",
        name: str = "",
        playlist_id: str = "",
        folders: list[dict] | None = None,
    ) -> dict:
        return await library_playlists.manage_playlist_folder(self, action, folder_id, name, playlist_id, folders)

    @rpc_safe
    async def set_native_playlist_mix(self, playlist_id: str, enabled: bool = True, play_now: bool = True) -> dict:
        return await library_playlists.set_native_playlist_mix(self, playlist_id, enabled, play_now=play_now)

    @rpc_safe
    async def create_playlist(self, name: str, public: bool = False, description: str = "") -> dict:
        return await library_playlists.create_playlist(self, name, public, description)

    @rpc_safe
    async def update_playlist_details(self, playlist_id: str, name: str, description: str = "") -> dict:
        return await library_playlists.update_playlist_details(self, playlist_id, name, description)

    @rpc_safe
    async def delete_playlist(self, playlist_id: str) -> dict:
        return await library_playlists.delete_playlist(self, playlist_id)

    @rpc_safe
    async def reorder_playlist_tracks(
        self,
        playlist_id: str,
        range_start: int,
        insert_before: int,
        snapshot_id: str = "",
        track_uri: str = "",
    ) -> dict:
        return await library_playlists.reorder_playlist_tracks(
            self,
            playlist_id,
            range_start,
            insert_before,
            snapshot_id=snapshot_id,
            track_uri=track_uri,
        )

    @rpc_safe
    async def remove_track_from_playlist(
        self,
        playlist_id: str,
        track_uri: str,
        position: int | None = None,
        uid: str = "",
    ) -> dict:
        return await library_playlists.remove_track_from_playlist(self, playlist_id, track_uri, position, uid)

    @rpc_safe
    async def get_liked_tracks(self, offset: int = 0, fetch_all: bool = True) -> dict:
        return await library_catalog.get_liked_tracks(self, offset, fetch_all=fetch_all)

    @rpc_safe
    async def get_saved_episodes(self, offset: int = 0) -> dict:
        return await library_podcasts.get_saved_episodes(self, offset)

    @rpc_safe
    async def get_saved_shows(self, offset: int = 0) -> dict:
        return await library_podcasts.get_saved_shows(self, offset)

    @rpc_safe
    async def get_show_episodes(self, show_id: str, offset: int = 0) -> dict:
        return await library_podcasts.get_show_episodes(self, show_id, offset)

    @rpc_safe
    async def get_saved_albums(self, offset: int = 0) -> dict:
        return await library_catalog.get_saved_albums(self, offset)

    @rpc_safe
    async def get_album_tracks(self, album_id: str, offset: int = 0) -> dict:
        return await library_catalog.get_album_tracks(self, album_id, offset)

    @rpc_safe
    async def get_followed_artists(self) -> dict:
        return await library_catalog.get_followed_artists(self)

    @rpc_safe
    async def get_artist_albums(self, artist_id: str, offset: int = 0) -> dict:
        return await library_catalog.get_artist_albums(self, artist_id, offset)

    @rpc_safe
    async def get_artist_top_tracks(self, artist_id: str) -> dict:
        return await library_catalog.get_artist_top_tracks(self, artist_id)

    @rpc_safe
    async def get_artist_info(self, artist_id: str) -> dict:
        return await rpc_library.get_artist_info(self, artist_id)

    @rpc_safe
    async def get_artist_all_tracks(
        self,
        artist_id: str,
        album_offset: int = 0,
        album_limit: int = 10,
    ) -> dict:
        return await rpc_library.get_artist_all_tracks(self, artist_id, album_offset, album_limit)

    @rpc_safe
    async def get_recently_played(self, limit: int = 30) -> dict:
        return await library_catalog.get_recently_played(self, limit)

    @rpc_safe
    async def get_discovery_feed(self, time_range: str = "medium_term", force_refresh: bool = False) -> dict:
        return await library_discovery.get_discovery_feed(
            self,
            time_range=time_range,
            force_refresh=force_refresh,
        )

    @rpc_safe
    async def get_search_browse_categories(self) -> dict:
        return await library_discovery.get_search_browse_categories(self)

    @rpc_safe
    async def get_browse_category_playlists(self, category_id: str, category_name: str = "") -> dict:
        return await library_discovery.get_browse_category_playlists(self, category_id, category_name)

    @rpc_safe
    async def search_spotify(
        self,
        query: str,
        types: str = "track,artist,album,playlist",
        limit: int = 50,
        offset: int = 0,
    ) -> dict:
        return await library_discovery.search_spotify(self, query, types, limit, offset)

    @rpc_safe
    async def get_offline_outbox_state(self) -> dict:
        return library_offline.get_offline_outbox_state()

    @rpc_safe
    async def replay_offline_mutations(self) -> dict:
        return await library_offline.replay_offline_mutations(self)

    @rpc_safe
    async def clear_offline_outbox(self, status: str | None = None) -> dict:
        return library_offline.clear_offline_outbox(status=status)

    @rpc_safe
    async def dismiss_failed_outbox_items(self) -> dict:
        return library_offline.dismiss_failed_outbox_items()

    @rpc_safe
    async def get_image(self, url: str) -> dict:
        return await library_catalog.get_image(url)

    def _get_offline_storage_path(self) -> str:
        return library_offline._get_offline_storage_path(self)

    def _get_offline_min_free_gb(self) -> float:
        return library_offline._get_offline_min_free_gb(self)

    @staticmethod
    def _is_cdp_not_ready_error(res: dict | None) -> bool:
        return library_offline._is_cdp_not_ready_error(res)

    @rpc_safe
    async def toggle_offline_download(self, uri: str, download: bool = True, item_meta: dict | None = None) -> dict:
        return await library_offline.toggle_offline_download(self, uri, download, item_meta)

    async def _get_offline_status(self, uris: list[str] | None = None) -> dict:
        return await library_offline.get_offline_status(self, uris)

    @rpc_safe
    async def get_offline_downloads_list(self) -> dict:
        return await library_offline.get_offline_downloads_list(self)

    @rpc_safe
    async def remove_all_offline_downloads(self) -> dict:
        return await library_offline.remove_all_offline_downloads(self)

    @rpc_safe
    async def set_offline_storage_path(self, path: str) -> dict:
        return await library_offline.set_offline_storage_path(self, path)

    @rpc_safe
    async def set_travel_mode(self, enabled: bool, manual: bool = True, auto_enabled: bool | None = None) -> dict:
        return await library_offline.set_travel_mode(self, enabled, manual=manual, auto_enabled=auto_enabled)

    def _get_local_scanner(self) -> LocalMusicScanner:
        scanner = getattr(self, "_local_scanner", None)
        if scanner is None:
            scanner = LocalMusicScanner(
                storage=getattr(self, "_storage", None),
                extra_dirs=list(self._settings.get("local_music_dirs") or []),
            )
            self._local_scanner = scanner
        else:
            scanner._storage = getattr(self, "_storage", None)
            scanner._extra_dirs = list(self._settings.get("local_music_dirs") or [])
        return scanner

    def _get_local_player(self) -> LocalPlayerManager:
        player = getattr(self, "_local_player", None)
        if player is None:
            player = LocalPlayerManager(self)
            self._local_player = player
            if getattr(self, "_ctx", None) is not None:
                self._ctx.services["local_player"] = player
        return player

    @rpc_safe
    async def scan_local_music(self, force: bool = False) -> dict:
        scanner = self._get_local_scanner()
        extra_dirs = list(self._settings.get("local_music_dirs") or [])
        summary = await _exec(scanner.scan, extra_dirs, bool(force))
        return {"ok": True, **summary}

    @rpc_safe
    async def get_local_library(self, group_by: str = "all", query: str = "") -> dict:
        mode = str(group_by or "all").strip().lower()
        if mode not in ("all", "tracks", "artists", "albums", "folders"):
            mode = "all"
        q = str(query or "").strip().lower()
        scanner = self._get_local_scanner()
        folders = await _exec(scanner.get_configured_roots)
        storage = getattr(self, "_storage", None)
        tracks: list[dict] = []
        if storage is not None and hasattr(storage, "list_local_tracks"):
            raw_tracks = await _exec(storage.list_local_tracks, q)
            if isinstance(raw_tracks, list):
                tracks = raw_tracks

        artists_map: dict[str, dict] = {}
        albums_map: dict[str, dict] = {}
        for t in tracks:
            artist = str(t.get("artist") or "Unknown Artist")
            album = str(t.get("album") or "Unknown Album")
            cover_key = t.get("cover_key")
            artwork_url = f"local-cover://{cover_key}" if cover_key else None
            a_entry = artists_map.setdefault(
                artist,
                {"name": artist, "track_count": 0, "album_count": 0, "albums": set(), "artwork_url": artwork_url},
            )
            a_entry["track_count"] += 1
            a_entry["albums"].add(album)
            alb_key = f"{album}\x00{artist}"
            alb_entry = albums_map.setdefault(
                alb_key,
                {
                    "name": album,
                    "artist": artist,
                    "year": t.get("year"),
                    "track_count": 0,
                    "artwork_url": artwork_url,
                },
            )
            alb_entry["track_count"] += 1

        artists = sorted(
            (
                {
                    "name": v["name"],
                    "track_count": v["track_count"],
                    "album_count": len(v["albums"]),
                    "artwork_url": v["artwork_url"],
                }
                for v in artists_map.values()
            ),
            key=lambda x: x["name"].lower(),
        )
        albums = sorted(albums_map.values(), key=lambda x: x["name"].lower())
        return {
            "ok": True,
            "group_by": mode,
            "tracks": tracks,
            "artists": artists,
            "albums": albums,
            "folders": folders,
        }

    @rpc_safe
    async def play_local_track(self, path: str, queue_paths: list[str] | None = None) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Invalid local file path"}
        clean_path = path.strip()
        if any(ord(ch) < 32 or ord(ch) == 127 for ch in clean_path):
            return {"ok": False, "error": "Invalid characters in local file path"}
        player = self._get_local_player()
        safe_queue = (
            [str(p).strip() for p in queue_paths if isinstance(p, str) and p.strip()]
            if isinstance(queue_paths, list)
            else None
        )
        return await player.play_file(clean_path, queue_paths=safe_queue)

    @rpc_safe
    async def control_local_playback(self, action: str, position_ms: int | None = None) -> dict:
        act = str(action or "").strip().lower()
        player = self._get_local_player()
        if act == "pause":
            return await player.pause()
        if act == "resume":
            return await player.resume()
        if act == "stop":
            return await player.stop()
        if act == "next":
            return await player.next_track()
        if act == "previous":
            return await player.previous_track()
        if act == "seek":
            if position_ms is None or isinstance(position_ms, bool):
                return {"ok": False, "error": "position_ms is required for seek"}
            return await player.seek(int(position_ms))
        return {"ok": False, "error": f"Unknown local playback action: {act}"}

    @rpc_safe
    async def queue_local_track_next(self, path: str) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Invalid local file path"}
        player = self._get_local_player()
        return player.play_next(path.strip())

    @rpc_safe
    async def refresh_local_track_metadata(self, path: str) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Invalid local file path"}
        clean_path = os.path.normpath(os.path.expanduser(path.strip()))
        scanner = self._get_local_scanner()
        from pathlib import Path

        roots = [Path(r["path"]).resolve(strict=False) for r in scanner.get_configured_roots()]
        containing_root = is_path_within_roots(Path(clean_path), roots)
        if containing_root is None:
            return {"ok": False, "error": "Path is outside configured music folders"}

        def _refresh() -> dict:
            if not os.path.isfile(clean_path):
                return {"ok": False, "error": "File not found"}
            st = os.stat(clean_path)
            storage = getattr(self, "_storage", None)
            existing_cover_key: str | None = None
            if storage is not None and hasattr(storage, "list_local_tracks"):
                try:
                    for existing in storage.list_local_tracks() or []:
                        if isinstance(existing, dict) and os.path.normpath(str(existing.get("path") or "")) == clean_path:
                            raw_key = existing.get("cover_key")
                            if isinstance(raw_key, str) and raw_key.strip():
                                existing_cover_key = raw_key.strip()
                            break
                except Exception:
                    existing_cover_key = None

            try:
                meta = parse_audio_metadata(clean_path, containing_root)
            except Exception as exc:
                decky.logger.warning("refresh_local_track_metadata failed for %s: %s", clean_path, exc)
                return {"ok": False, "error": "Failed to parse audio metadata"}
            if meta is None:
                return {"ok": False, "error": "Failed to parse audio metadata"}

            cover_key: str | None = existing_cover_key
            cover_bytes = getattr(meta, "cover_bytes", None)
            cover_mime = getattr(meta, "cover_mime", None)
            if cover_bytes is None or cover_mime is None:
                try:
                    from py_modules.features.local_music.metadata import find_folder_cover

                    folder_cover = find_folder_cover(Path(clean_path), roots)
                    if folder_cover is not None:
                        cover_bytes, cover_mime = folder_cover
                except Exception:
                    pass
            if cover_bytes is not None and cover_mime is not None:
                try:
                    from py_modules.integrations.images.proxy import store_local_cover

                    seed = f"local:{clean_path}:{st.st_size}:{st.st_mtime}"
                    digest = store_local_cover(seed, cover_mime, cover_bytes, storage=storage)
                    if digest:
                        cover_key = str(digest)
                except (OSError, ValueError):
                    cover_key = existing_cover_key

            row = {
                "path": clean_path,
                "root_dir": str(containing_root),
                "size_bytes": st.st_size,
                "mtime": st.st_mtime,
                "title": meta.title,
                "artist": meta.artist,
                "album": meta.album,
                "album_artist": meta.album_artist,
                "track_number": meta.track_number,
                "year": meta.year,
                "duration_ms": meta.duration_ms,
                "format": meta.format,
                "cover_key": cover_key,
                "updated_at": time.time(),
            }
            if storage is not None and hasattr(storage, "upsert_local_tracks"):
                storage.upsert_local_tracks([row])
            return {"ok": True, "track": row}

        return await _exec(_refresh)

    @rpc_safe
    async def add_local_music_folder(self, path: str) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Folder path is required"}
        if any(ord(ch) < 32 or ord(ch) == 127 for ch in path):
            return {"ok": False, "error": "Folder path contains invalid control characters"}
        try:
            normalized = str(resolve_allowed_user_dir(os.path.expanduser(path.strip())))
        except ValueError as exc:
            decky.logger.warning("add_local_music_folder rejected disallowed path: %s", exc)
            return {"ok": False, "error": "Folder path must be an existing directory inside allowed user folders"}
        current = list(self._settings.get("local_music_dirs") or [])
        existing_keys = {os.path.normcase(os.path.normpath(p)) for p in current if isinstance(p, str)}
        if os.path.normcase(normalized) not in existing_keys:
            current.append(normalized)
            self._settings["local_music_dirs"] = current
            _save_settings(self._settings)
        scanner = self._get_local_scanner()
        folders = await _exec(scanner.get_configured_roots, current)
        return {"ok": True, "local_music_dirs": current, "folders": folders}

    @rpc_safe
    async def remove_local_music_folder(self, path: str) -> dict:
        if not isinstance(path, str) or not path.strip():
            return {"ok": False, "error": "Folder path is required"}
        target_key = os.path.normcase(os.path.normpath(os.path.expanduser(path.strip())))
        current = list(self._settings.get("local_music_dirs") or [])
        updated = [
            p
            for p in current
            if isinstance(p, str) and os.path.normcase(os.path.normpath(os.path.expanduser(p.strip()))) != target_key
        ]
        self._settings["local_music_dirs"] = updated
        _save_settings(self._settings)
        scanner = self._get_local_scanner()
        folders = await _exec(scanner.get_configured_roots, updated)
        return {"ok": True, "local_music_dirs": updated, "folders": folders}

    @rpc_safe
    async def scan_playlist_issues(
        self,
        playlist_id: str,
        fuzzy: bool = False,
        keep_policy: str = "oldest",
    ) -> dict:
        try:
            return await library_playlists.scan_playlist_issues(
                self,
                playlist_id,
                fuzzy=bool(fuzzy),
                keep_policy=str(keep_policy or "oldest"),
            )
        except Exception as exc:
            decky.logger.error("scan_playlist_issues failed: %s", exc)
            return {"ok": False, "error": "Failed to scan playlist issues"}

    @rpc_safe
    async def clean_playlist_tracks(
        self,
        playlist_id: str,
        items_to_remove: list,
        snapshot_id: str = "",
    ) -> dict:
        try:
            return await library_playlists.clean_playlist_tracks(
                self,
                playlist_id,
                items_to_remove,
                snapshot_id=str(snapshot_id or ""),
            )
        except Exception as exc:
            decky.logger.error("clean_playlist_tracks failed: %s", exc)
            return {"ok": False, "error": "Failed to clean playlist tracks"}

    @rpc_safe
    async def undo_playlist_clean(self, undo_id: str) -> dict:
        try:
            return await library_playlists.undo_playlist_clean(self, undo_id)
        except Exception as exc:
            decky.logger.error("undo_playlist_clean failed: %s", exc)
            return {"ok": False, "error": "Failed to undo playlist clean"}

    @rpc_safe
    async def get_new_drops(
        self,
        force_refresh: bool = False,
        max_age_s: int = 21600,
        window_days: int = 30,
    ) -> dict:
        try:
            return await library_discovery.get_new_drops(
                self,
                force_refresh=bool(force_refresh),
                max_age_s=int(max_age_s),
                window_days=int(window_days),
            )
        except Exception as exc:
            decky.logger.error("get_new_drops failed: %s", exc)
            return {"ok": False, "error": "Failed to load new drops"}

    @rpc_safe
    async def refresh_new_drops(self, window_days: int = 30) -> dict:
        try:
            return await library_discovery.refresh_new_drops(
                self,
                window_days=int(window_days),
            )
        except Exception as exc:
            decky.logger.error("refresh_new_drops failed: %s", exc)
            return {"ok": False, "error": "Failed to refresh new drops"}

    set_native_mix = set_native_playlist_mix
