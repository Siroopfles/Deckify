"""Battery-aware N+1 / N+2 cover art and LRCLIB lyrics prefetching (DATA-02, D-05, D-06)."""
from __future__ import annotations

import threading
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

from py_modules.core.decky_shim import decky
from py_modules.features.eco import (
    DEFAULT_SYSFS_POWER_SUPPLY,
    read_battery_capacity_pct,
    read_power_supply_state,
)
from py_modules.integrations.images.proxy import _fetch_spotify_image
from py_modules.integrations.spotify.client import (
    _SCHEDULER,
    PRIORITY_BACKGROUND,
    _fetch_lyrics_sync,
    is_rate_limit_breaker_open,
)

LOW_BATTERY_PAUSE_PCT = 20
_MAX_PREFETCHED_CACHE = 64


def compute_prefetch_depth(
    *,
    has_battery: bool,
    on_battery: bool,
    capacity_pct: int | None,
    eco_active: bool,
    is_offline: bool,
) -> int:
    """Compute how many upcoming tracks (0, 1, or 2) to prefetch based on power state.

    - Offline / Travel Mode -> 0
    - No battery (Steam Machine) or on AC power -> 2 (N+1, N+2)
    - On battery with Eco Mode active -> 0
    - On battery with capacity < 20% -> 0
    - On battery with capacity >= 20% (or unknown) -> 1 (N+1)
    """
    if is_offline:
        return 0
    if not has_battery or not on_battery:
        return 2
    if eco_active:
        return 0
    if capacity_pct is not None and capacity_pct < LOW_BATTERY_PAUSE_PCT:
        return 0
    return 1


def _extract_track_fields(track: dict[str, Any]) -> tuple[str, str, str, int, str]:
    track_id = str(track.get("id") or "").strip()
    name = str(track.get("name") or "").strip()
    artist = str(track.get("artist") or "").strip()
    if not artist and isinstance(track.get("artists"), list) and track["artists"]:
        first_artist = track["artists"][0]
        if isinstance(first_artist, dict):
            artist = str(first_artist.get("name") or "").strip()
        elif isinstance(first_artist, str):
            artist = first_artist.strip()
    duration_sec = 0
    if track.get("duration_sec") is not None:
        try:
            duration_sec = max(0, int(track["duration_sec"]))
        except (TypeError, ValueError):
            duration_sec = 0
    elif track.get("duration_ms") is not None:
        try:
            duration_sec = max(0, int(track["duration_ms"]) // 1000)
        except (TypeError, ValueError):
            duration_sec = 0

    image_url = str(track.get("artwork_url") or track.get("image_url") or "").strip()
    if not image_url and isinstance(track.get("album"), dict):
        images = track["album"].get("images")
        if isinstance(images, list) and images and isinstance(images[0], dict):
            image_url = str(images[0].get("url") or "").strip()

    return track_id, name, artist, duration_sec, image_url


class PrefetchCoordinator:
    """Schedules background-priority cover art and lyrics prefetching for upcoming tracks."""

    def __init__(
        self,
        *,
        scheduler: Any = None,
        fetch_image: Callable[[str], Any] | None = None,
        fetch_lyrics: Callable[[str, str, int, int, str], Any] | None = None,
        is_breaker_open: Callable[[], bool] | None = None,
        sysfs_root: str = DEFAULT_SYSFS_POWER_SUPPLY,
    ) -> None:
        self._scheduler = scheduler if scheduler is not None else _SCHEDULER
        self._fetch_image = fetch_image if fetch_image is not None else _fetch_spotify_image
        self._fetch_lyrics = fetch_lyrics if fetch_lyrics is not None else _fetch_lyrics_sync
        self._is_breaker_open = (
            is_breaker_open if is_breaker_open is not None else is_rate_limit_breaker_open
        )
        self._sysfs_root = sysfs_root
        self._lock = threading.Lock()
        self._seen: OrderedDict[str, bool] = OrderedDict()

    def _mark_seen(self, key: str) -> bool:
        """Return True if key was already seen; otherwise record it."""
        with self._lock:
            if key in self._seen:
                self._seen.move_to_end(key)
                return True
            self._seen[key] = True
            while len(self._seen) > _MAX_PREFETCHED_CACHE:
                self._seen.popitem(last=False)
            return False

    def clear_seen(self) -> None:
        with self._lock:
            self._seen.clear()

    def prefetch_upcoming(
        self,
        queue_tracks: list[dict[str, Any]] | None,
        *,
        has_battery: bool | None = None,
        on_battery: bool | None = None,
        capacity_pct: int | None = None,
        eco_active: bool = False,
        is_offline: bool = False,
    ) -> dict[str, Any]:
        """Prefetch cover art and lyrics for N+1 (battery) or N+2 (AC/Steam Machine) tracks."""
        if self._is_breaker_open():
            return {"depth": 0, "prefetched": 0, "skipped_reason": "rate_limit_breaker_open"}

        if has_battery is None or on_battery is None:
            detected_has, detected_on = read_power_supply_state(self._sysfs_root)
            if has_battery is None:
                has_battery = detected_has
            if on_battery is None:
                on_battery = detected_on

        if capacity_pct is None and has_battery:
            capacity_pct = read_battery_capacity_pct(self._sysfs_root)

        depth = compute_prefetch_depth(
            has_battery=bool(has_battery),
            on_battery=bool(on_battery),
            capacity_pct=capacity_pct,
            eco_active=bool(eco_active),
            is_offline=bool(is_offline),
        )
        if depth <= 0 or not queue_tracks:
            return {"depth": depth, "prefetched": 0}

        prefetched = 0
        for raw_track in queue_tracks[:depth]:
            if not isinstance(raw_track, dict):
                continue
            if self._is_breaker_open():
                break

            track_id, name, artist, duration_sec, image_url = _extract_track_fields(raw_track)
            did_work = False

            if image_url:
                img_key = f"img:{image_url}"
                if not self._mark_seen(img_key) and self._scheduler.acquire(
                    priority=PRIORITY_BACKGROUND, timeout=0.2
                ):
                    try:
                        self._fetch_image(image_url)
                        did_work = True
                    except Exception as exc:
                        decky.logger.debug("Prefetch image failed for %s: %s", image_url, exc)

            if name and artist:
                lyr_key = f"lyr:{track_id or name}:{artist}"
                if not self._mark_seen(lyr_key) and self._scheduler.acquire(
                    priority=PRIORITY_BACKGROUND, timeout=0.2
                ):
                    try:
                        self._fetch_lyrics(name, artist, duration_sec, 0, track_id)
                        did_work = True
                    except Exception as exc:
                        decky.logger.debug("Prefetch lyrics failed for %s: %s", name, exc)

            if did_work:
                prefetched += 1

        return {"depth": depth, "prefetched": prefetched}
