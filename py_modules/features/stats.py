"""Monotonic wall-clock listening analytics for Deck Wrapped (Phase 30)."""
from __future__ import annotations

import copy
import json
import os
import re
import threading
import time
from datetime import datetime, timedelta

from py_modules.core.atomic_io import atomic_write_json
from py_modules.core.decky_shim import decky
from py_modules.core.storage import StorageService, get_active_storage

STATS_FILE = os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "listening_stats.json")
MAX_TICK_DELTA_MS = 60_000
PLAY_COUNT_THRESHOLD_MS = 10_000
FLUSH_INTERVAL_S = 30.0
_DATE_KEY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_SPOKEN_MEDIA_TYPES = frozenset({"episode", "chapter", "audiobook"})


def _empty_day_bucket() -> dict:
    return {
        "music_ms": 0,
        "podcast_ms": 0,
        "music_tracks": {},
        "music_artists": {},
        "podcast_episodes": {},
        "podcast_shows": {},
        "games": {},
    }


def _safe_nonneg_int(val, default: int = 0) -> int:
    if isinstance(val, bool):
        return default
    try:
        return max(0, int(val))
    except (TypeError, ValueError, OverflowError):
        return default


def _safe_str(val, default: str = "", max_len: int = 300) -> str:
    if not isinstance(val, str):
        return default
    return val.strip()[:max_len]


def _is_spoken_media(meta: dict, track_id: str) -> bool:
    media_type = _safe_str(meta.get("media_type"), "").lower()
    uri = _safe_str(meta.get("uri"), "")
    return (
        media_type in _SPOKEN_MEDIA_TYPES
        or uri.startswith(("spotify:episode:", "spotify:chapter:"))
        or track_id.startswith(("spotify:episode:", "spotify:chapter:"))
    )


def _merge_entity_bucket(target: dict, key: str, incoming: dict, fields: tuple[str, ...]) -> None:
    ms = _safe_nonneg_int(incoming.get("ms", 0))
    play_count = _safe_nonneg_int(incoming.get("play_count", 0))
    last_played = _safe_str(incoming.get("last_played_at", ""), max_len=64)
    if key not in target:
        entry = {f: _safe_str(incoming.get(f, "")) for f in fields}
        entry["ms"] = ms
        entry["play_count"] = play_count
        entry["last_played_at"] = last_played
        target[key] = entry
        return
    cur = target[key]
    cur["ms"] = _safe_nonneg_int(cur.get("ms", 0)) + ms
    cur["play_count"] = _safe_nonneg_int(cur.get("play_count", 0)) + play_count
    if last_played > str(cur.get("last_played_at") or ""):
        cur["last_played_at"] = last_played
    for f in fields:
        if not cur.get(f) and incoming.get(f):
            cur[f] = _safe_str(incoming.get(f, ""))


def _sanitize_entity_map(raw, fields: tuple[str, ...]) -> dict:
    if not isinstance(raw, dict):
        return {}
    out: dict = {}
    for k, v in raw.items():
        key = _safe_str(k)
        if not key or not isinstance(v, dict):
            continue
        _merge_entity_bucket(out, key, v, fields)
    return out


def _sanitize_day_bucket(raw) -> dict:
    bucket = _empty_day_bucket()
    if not isinstance(raw, dict):
        return bucket
    bucket["music_ms"] = _safe_nonneg_int(raw.get("music_ms", 0))
    bucket["podcast_ms"] = _safe_nonneg_int(raw.get("podcast_ms", 0))
    bucket["music_tracks"] = _sanitize_entity_map(
        raw.get("music_tracks"), ("id", "name", "artist", "artist_id", "album", "image_url", "uri")
    )
    bucket["music_artists"] = _sanitize_entity_map(
        raw.get("music_artists"), ("id", "name", "image_url")
    )
    bucket["podcast_episodes"] = _sanitize_entity_map(
        raw.get("podcast_episodes"), ("id", "name", "show_name", "show_id", "image_url", "uri")
    )
    bucket["podcast_shows"] = _sanitize_entity_map(
        raw.get("podcast_shows"), ("id", "name", "image_url")
    )
    raw_games = raw.get("games")
    if isinstance(raw_games, dict):
        for gk, gv in raw_games.items():
            gkey = _safe_str(gk, max_len=32)
            if not gkey or not isinstance(gv, dict):
                continue
            app_id = _safe_nonneg_int(gv.get("app_id", 0))
            if gkey == "0":
                app_id = 0
                gname = "SteamOS / No Game"
            else:
                gname = _safe_str(gv.get("name", "")) or f"App {gkey}"
            tracks = _sanitize_entity_map(
                gv.get("tracks"), ("id", "name", "artist", "image_url", "uri")
            )
            for tk, tv in tracks.items():
                tv["is_spoken"] = bool((gv.get("tracks") or {}).get(tk, {}).get("is_spoken", False))
            bucket["games"][gkey] = {
                "app_id": app_id,
                "name": gname,
                "total_ms": _safe_nonneg_int(gv.get("total_ms", 0)),
                "tracks": tracks,
            }
    return bucket


def _sanitize_stats_payload(raw) -> dict:
    if not isinstance(raw, dict):
        return {"version": 1, "days": {}}
    raw_days = raw.get("days")
    if not isinstance(raw_days, dict):
        return {"version": 1, "days": {}}
    days: dict[str, dict] = {}
    for day_key, day_val in raw_days.items():
        if isinstance(day_key, str) and _DATE_KEY_RE.fullmatch(day_key):
            days[day_key] = _sanitize_day_bucket(day_val)
    return {"version": 1, "days": days}


def _merge_day_buckets(target: dict, incoming: dict) -> None:
    target["music_ms"] = _safe_nonneg_int(target.get("music_ms", 0)) + _safe_nonneg_int(
        incoming.get("music_ms", 0)
    )
    target["podcast_ms"] = _safe_nonneg_int(target.get("podcast_ms", 0)) + _safe_nonneg_int(
        incoming.get("podcast_ms", 0)
    )
    for map_key, fields in (
        ("music_tracks", ("id", "name", "artist", "artist_id", "album", "image_url", "uri")),
        ("music_artists", ("id", "name", "image_url")),
        ("podcast_episodes", ("id", "name", "show_name", "show_id", "image_url", "uri")),
        ("podcast_shows", ("id", "name", "image_url")),
    ):
        dest_map = target.setdefault(map_key, {})
        for k, v in (incoming.get(map_key) or {}).items():
            if isinstance(v, dict):
                _merge_entity_bucket(dest_map, k, v, fields)

    dest_games = target.setdefault("games", {})
    for gkey, gval in (incoming.get("games") or {}).items():
        if not isinstance(gval, dict):
            continue
        if gkey not in dest_games:
            dest_games[gkey] = copy.deepcopy(gval)
            continue
        cur_g = dest_games[gkey]
        cur_g["total_ms"] = _safe_nonneg_int(cur_g.get("total_ms", 0)) + _safe_nonneg_int(
            gval.get("total_ms", 0)
        )
        if not cur_g.get("name") and gval.get("name"):
            cur_g["name"] = gval["name"]
        cur_tracks = cur_g.setdefault("tracks", {})
        for tk, tv in (gval.get("tracks") or {}).items():
            if isinstance(tv, dict):
                _merge_entity_bucket(cur_tracks, tk, tv, ("id", "name", "artist", "image_url", "uri"))
                if tv.get("is_spoken"):
                    cur_tracks[tk]["is_spoken"] = True


class StatsTracker:
    """Thread-safe monotonic listening stats accumulator with SQLite WAL or atomic JSON persistence."""

    def __init__(self, stats_file: str | None = None, storage: StorageService | None = None):
        self._stats_file = stats_file or STATS_FILE
        self._storage = (
            storage
            if storage is not None
            else (get_active_storage() if stats_file is None and self._stats_file == STATS_FILE else None)
        )
        self._lock = threading.Lock()
        self._last_tick_mono: float | None = None
        self._last_track_key: str | None = None
        self._session_track_key: str | None = None
        self._session_accumulated_ms: int = 0
        self._session_play_counted: bool = False
        self._dirty: bool = False
        self._last_flush_mono: float = time.monotonic()
        self._read_failed: bool = False
        self._data: dict = self._load_unlocked()

    def _backup_corrupt_file(self) -> None:
        if not self._stats_file or not os.path.isfile(self._stats_file):
            return
        backup_path = f"{self._stats_file}.corrupt"
        try:
            if not os.path.exists(backup_path):
                os.replace(self._stats_file, backup_path)
            else:
                ts_backup = f"{self._stats_file}.corrupt.{int(time.time())}"
                os.replace(self._stats_file, ts_backup)
            decky.logger.warning(f"Backed up unreadable stats file to {backup_path}")
        except OSError as exc:
            decky.logger.warning(f"Failed to back up corrupt stats file: {exc}")

    def _load_unlocked(self) -> dict:
        if self._storage is not None:
            try:
                return _sanitize_stats_payload(self._storage.get_stats_payload())
            except Exception as exc:
                self._read_failed = True
                decky.logger.warning(f"Failed to load stats from storage; preserving persisted data: {exc}")
                return {"version": 1, "days": {}}
        if not self._stats_file or not os.path.isfile(self._stats_file):
            return {"version": 1, "days": {}}
        try:
            with open(self._stats_file, encoding="utf-8") as f:
                raw = json.load(f)
            return _sanitize_stats_payload(raw)
        except Exception as exc:
            self._read_failed = True
            decky.logger.warning(f"Failed to parse stats JSON; refusing overwrite: {exc}")
            self._backup_corrupt_file()
            return {"version": 1, "days": {}}

    def _save_unlocked(self) -> None:
        if self._read_failed:
            decky.logger.debug("Skipping stats save because initial read failed")
            return
        if self._storage is not None:
            self._storage.save_stats_payload(self._data)
            self._dirty = False
            self._last_flush_mono = time.monotonic()
            return
        atomic_write_json(self._stats_file, self._data, mode=0o600, indent=2)
        self._dirty = False
        self._last_flush_mono = time.monotonic()

    def _bump_entity(
        self,
        bucket_map: dict,
        key: str,
        defaults: dict,
        delta_ms: int,
        count_increment: int,
        now_iso: str,
    ) -> None:
        if key not in bucket_map:
            entry = dict(defaults)
            entry["ms"] = 0
            entry["play_count"] = 0
            entry["last_played_at"] = now_iso
            bucket_map[key] = entry
        entry = bucket_map[key]
        entry["ms"] = _safe_nonneg_int(entry.get("ms", 0)) + delta_ms
        if count_increment:
            entry["play_count"] = _safe_nonneg_int(entry.get("play_count", 0)) + count_increment
        entry["last_played_at"] = now_iso
        for k, v in defaults.items():
            if v and not entry.get(k):
                entry[k] = v

    def _accumulate_unlocked(
        self,
        delta_ms: int,
        track_id: str,
        meta: dict,
        active_game_app_id: int | None,
        game_name: str,
        count_increment: int,
    ) -> None:
        today = datetime.now().strftime("%Y-%m-%d")
        now_iso = datetime.now().isoformat(timespec="seconds")
        days = self._data.setdefault("days", {})
        day = days.get(today)
        if not isinstance(day, dict):
            day = _empty_day_bucket()
            days[today] = day

        is_spoken = _is_spoken_media(meta, track_id)
        name = _safe_str(meta.get("name"), "Unknown") or "Unknown"
        artist = _safe_str(meta.get("artist"), "Unknown") or "Unknown"
        artist_id = _safe_str(meta.get("artist_id"), "")
        album = _safe_str(meta.get("album"), "")
        image_url = _safe_str(meta.get("artwork_url") or meta.get("image_url"), "", max_len=500)
        uri = _safe_str(meta.get("uri"), "") or f"spotify:{'episode' if is_spoken else 'track'}:{track_id}"

        if is_spoken:
            day["podcast_ms"] = _safe_nonneg_int(day.get("podcast_ms", 0)) + delta_ms
            show_name = _safe_str(meta.get("show_name") or artist, "Unknown Show") or "Unknown Show"
            show_id = _safe_str(meta.get("show_id"), "")
            show_key = show_id or show_name
            self._bump_entity(
                day.setdefault("podcast_episodes", {}),
                track_id,
                {
                    "id": track_id,
                    "name": name,
                    "show_name": show_name,
                    "show_id": show_id,
                    "image_url": image_url,
                    "uri": uri,
                },
                delta_ms,
                count_increment,
                now_iso,
            )
            self._bump_entity(
                day.setdefault("podcast_shows", {}),
                show_key,
                {"id": show_id, "name": show_name, "image_url": image_url},
                delta_ms,
                count_increment,
                now_iso,
            )
        else:
            day["music_ms"] = _safe_nonneg_int(day.get("music_ms", 0)) + delta_ms
            artist_key = artist_id or artist
            self._bump_entity(
                day.setdefault("music_tracks", {}),
                track_id,
                {
                    "id": track_id,
                    "name": name,
                    "artist": artist,
                    "artist_id": artist_id,
                    "album": album,
                    "image_url": image_url,
                    "uri": uri,
                },
                delta_ms,
                count_increment,
                now_iso,
            )
            self._bump_entity(
                day.setdefault("music_artists", {}),
                artist_key,
                {"id": artist_id, "name": artist, "image_url": image_url},
                delta_ms,
                count_increment,
                now_iso,
            )

        if isinstance(active_game_app_id, int) and not isinstance(active_game_app_id, bool) and active_game_app_id > 0:
            game_key = str(active_game_app_id)
            app_id_int = active_game_app_id
            resolved_game_name = _safe_str(game_name) or f"App {active_game_app_id}"
        else:
            game_key = "0"
            app_id_int = 0
            resolved_game_name = "SteamOS / No Game"

        games = day.setdefault("games", {})
        if game_key not in games:
            games[game_key] = {
                "app_id": app_id_int,
                "name": resolved_game_name,
                "total_ms": 0,
                "tracks": {},
            }
        game_entry = games[game_key]
        game_entry["total_ms"] = _safe_nonneg_int(game_entry.get("total_ms", 0)) + delta_ms
        if game_key != "0" and isinstance(game_name, str) and game_name.strip():
            game_entry["name"] = game_name.strip()
        self._bump_entity(
            game_entry.setdefault("tracks", {}),
            track_id,
            {
                "id": track_id,
                "name": name,
                "artist": artist,
                "image_url": image_url,
                "uri": uri,
                "is_spoken": is_spoken,
            },
            delta_ms,
            count_increment,
            now_iso,
        )

    def record_tick(
        self,
        *,
        is_playing: bool,
        track_id: str,
        track_meta: dict | None,
        active_game_app_id: int | None,
        game_name: str | None = "",
        enabled: bool = True,
    ) -> None:
        with self._lock:
            if not enabled or not is_playing or not track_id:
                self._last_tick_mono = None
                self._last_track_key = None
                if not enabled or not track_id:
                    self._session_track_key = None
                    self._session_accumulated_ms = 0
                    self._session_play_counted = False
                if self._dirty:
                    self._save_unlocked()
                return

            now = time.monotonic()
            if self._session_track_key != track_id:
                self._session_track_key = track_id
                self._session_accumulated_ms = 0
                self._session_play_counted = False

            if self._last_tick_mono is not None and self._last_track_key == track_id:
                delta_ms = max(0, min(int((now - self._last_tick_mono) * 1000), MAX_TICK_DELTA_MS))
                if delta_ms > 0:
                    self._session_accumulated_ms += delta_ms
                    count_inc = 0
                    if (
                        not self._session_play_counted
                        and self._session_accumulated_ms >= PLAY_COUNT_THRESHOLD_MS
                    ):
                        self._session_play_counted = True
                        count_inc = 1
                    self._accumulate_unlocked(
                        delta_ms,
                        track_id,
                        track_meta or {},
                        active_game_app_id,
                        game_name or "",
                        count_inc,
                    )
                    self._dirty = True

            self._last_tick_mono = now
            self._last_track_key = track_id
            if self._dirty and (now - self._last_flush_mono) >= FLUSH_INTERVAL_S:
                self._save_unlocked()

    def on_playback_stopped(self) -> None:
        with self._lock:
            self._last_tick_mono = None
            self._last_track_key = None
            self._session_track_key = None
            self._session_accumulated_ms = 0
            self._session_play_counted = False
            if self._dirty:
                self._save_unlocked()

    def flush(self, reason: str = "manual") -> None:
        with self._lock:
            if self._dirty:
                self._save_unlocked()
        if self._storage is not None and reason in (
            "pause",
            "track_change",
            "sleep",
            "unload",
            "close",
        ):
            self._storage.flush_all_coalesced(reason=reason)

    def get_stats(self, time_range: str = "all_time", game_catalog: dict | None = None) -> dict:
        if time_range not in ("week", "month", "all_time"):
            time_range = "all_time"

        today = datetime.now().date()
        cutoff: str | None = None
        if time_range == "week":
            cutoff = (today - timedelta(days=6)).strftime("%Y-%m-%d")
        elif time_range == "month":
            cutoff = (today - timedelta(days=29)).strftime("%Y-%m-%d")

        with self._lock:
            days = self._data.get("days") or {}
            agg = _empty_day_bucket()
            matched_days = 0
            for day_key, day_val in days.items():
                if cutoff is not None and day_key < cutoff:
                    continue
                if isinstance(day_val, dict):
                    _merge_day_buckets(agg, day_val)
                    matched_days += 1

        def _sorted_entities(entity_map: dict, limit: int = 20) -> list[dict]:
            items = list(entity_map.values())
            items.sort(
                key=lambda x: (_safe_nonneg_int(x.get("ms", 0)), _safe_nonneg_int(x.get("play_count", 0))),
                reverse=True,
            )
            return items[:limit]

        catalog = game_catalog if isinstance(game_catalog, dict) else {}
        pairings: list[dict] = []
        for gkey, gval in (agg.get("games") or {}).items():
            if not isinstance(gval, dict):
                continue
            top_game_tracks = _sorted_entities(gval.get("tracks") or {}, limit=5)
            if gkey == "0":
                app_id = 0
                name = "SteamOS / No Game"
                icon_url = ""
            else:
                app_id = _safe_nonneg_int(gval.get("app_id", gkey))
                cat_entry = catalog.get(gkey) or {}
                name = _safe_str(cat_entry.get("name")) or _safe_str(gval.get("name")) or f"App {gkey}"
                icon_url = _safe_str(cat_entry.get("icon_url"), "", max_len=100_000)
            pairings.append({
                "app_id": app_id,
                "name": name,
                "icon_url": icon_url,
                "total_ms": _safe_nonneg_int(gval.get("total_ms", 0)),
                "top_tracks": top_game_tracks,
            })
        pairings.sort(key=lambda x: x["total_ms"], reverse=True)

        music_ms = _safe_nonneg_int(agg.get("music_ms", 0))
        podcast_ms = _safe_nonneg_int(agg.get("podcast_ms", 0))
        return {
            "ok": True,
            "time_range": time_range,
            "total_ms": music_ms + podcast_ms,
            "music_ms": music_ms,
            "podcast_ms": podcast_ms,
            "top_tracks": _sorted_entities(agg.get("music_tracks") or {}),
            "top_artists": _sorted_entities(agg.get("music_artists") or {}),
            "top_episodes": _sorted_entities(agg.get("podcast_episodes") or {}),
            "top_shows": _sorted_entities(agg.get("podcast_shows") or {}),
            "game_pairings": pairings[:20],
            "days_tracked": matched_days,
        }

    def reset(self) -> dict:
        with self._lock:
            self._read_failed = False
            self._data = {"version": 1, "days": {}}
            self._last_tick_mono = None
            self._last_track_key = None
            self._session_track_key = None
            self._session_accumulated_ms = 0
            self._session_play_counted = False
            self._save_unlocked()
        return {"ok": True}

    def export_data(self) -> dict:
        with self._lock:
            return copy.deepcopy(self._data)

    def import_data(self, payload: dict, mode: str = "replace") -> None:
        if mode not in ("replace", "merge"):
            raise ValueError("mode must be 'replace' or 'merge'")
        sanitized = _sanitize_stats_payload(payload)
        with self._lock:
            if mode == "replace":
                self._data = sanitized
            else:
                days = self._data.setdefault("days", {})
                for day_key, day_val in sanitized["days"].items():
                    if day_key not in days:
                        days[day_key] = copy.deepcopy(day_val)
                    else:
                        _merge_day_buckets(days[day_key], day_val)
            self._save_unlocked()
