"""Unit tests for battery-aware N+1 / N+2 cover art and lyrics prefetching (DATA-02)."""

import os
import tempfile
import unittest
from unittest.mock import MagicMock

from py_modules.domains.playback.prefetch import (
    PrefetchCoordinator,
    compute_prefetch_depth,
)
from py_modules.features.eco import read_battery_capacity_pct
from py_modules.integrations.spotify.client import PRIORITY_BACKGROUND


def _write_sysfs_entry(root: str, name: str, attrs: dict[str, str]) -> None:
    entry_dir = os.path.join(root, name)
    os.makedirs(entry_dir, exist_ok=True)
    for key, val in attrs.items():
        with open(os.path.join(entry_dir, key), "w", encoding="utf-8") as f:
            f.write(val)


class TestBatteryCapacityReader(unittest.TestCase):
    def test_missing_sysfs_returns_none(self) -> None:
        self.assertIsNone(read_battery_capacity_pct("/nonexistent/sysfs/power_supply"))

    def test_ignores_device_scope_and_non_battery(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            _write_sysfs_entry(tmp, "AC", {"type": "Mains", "online": "1"})
            _write_sysfs_entry(
                tmp,
                "hid-controller",
                {"type": "Battery", "scope": "Device", "capacity": "10"},
            )
            self.assertIsNone(read_battery_capacity_pct(tmp))

    def test_reads_and_clamps_system_battery_capacity(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            _write_sysfs_entry(
                tmp,
                "BAT1",
                {"type": "Battery", "status": "Discharging", "capacity": "19"},
            )
            self.assertEqual(read_battery_capacity_pct(tmp), 19)

        with tempfile.TemporaryDirectory() as tmp:
            _write_sysfs_entry(
                tmp,
                "BAT1",
                {"type": "Battery", "status": "Charging", "capacity": "120"},
            )
            self.assertEqual(read_battery_capacity_pct(tmp), 100)


class TestComputePrefetchDepth(unittest.TestCase):
    def test_boundary_conditions(self) -> None:
        # Battery < 20% pauses prefetching
        self.assertEqual(
            compute_prefetch_depth(
                has_battery=True,
                on_battery=True,
                capacity_pct=19,
                eco_active=False,
                is_offline=False,
            ),
            0,
        )
        # Battery == 20% prefetches N+1
        self.assertEqual(
            compute_prefetch_depth(
                has_battery=True,
                on_battery=True,
                capacity_pct=20,
                eco_active=False,
                is_offline=False,
            ),
            1,
        )
        # AC power prefetches N+2
        self.assertEqual(
            compute_prefetch_depth(
                has_battery=True,
                on_battery=False,
                capacity_pct=15,
                eco_active=False,
                is_offline=False,
            ),
            2,
        )
        # Steam Machine (no battery) prefetches N+2
        self.assertEqual(
            compute_prefetch_depth(
                has_battery=False,
                on_battery=False,
                capacity_pct=None,
                eco_active=False,
                is_offline=False,
            ),
            2,
        )
        # Eco active on battery pauses prefetching
        self.assertEqual(
            compute_prefetch_depth(
                has_battery=True,
                on_battery=True,
                capacity_pct=85,
                eco_active=True,
                is_offline=False,
            ),
            0,
        )
        # Eco active on AC still prefetches N+2
        self.assertEqual(
            compute_prefetch_depth(
                has_battery=True,
                on_battery=False,
                capacity_pct=85,
                eco_active=True,
                is_offline=False,
            ),
            2,
        )
        # Offline / Travel Mode pauses prefetching
        self.assertEqual(
            compute_prefetch_depth(
                has_battery=False,
                on_battery=False,
                capacity_pct=None,
                eco_active=False,
                is_offline=True,
            ),
            0,
        )


class TestPrefetchCoordinator(unittest.TestCase):
    def _sample_tracks(self) -> list[dict]:
        return [
            {
                "id": "track-1",
                "name": "Track One",
                "artist": "Artist A",
                "duration_ms": 180000,
                "artwork_url": "https://i.scdn.co/image/abc1",
            },
            {
                "id": "track-2",
                "name": "Track Two",
                "artist": "Artist B",
                "duration_ms": 210000,
                "artwork_url": "https://i.scdn.co/image/abc2",
            },
            {
                "id": "track-3",
                "name": "Track Three",
                "artist": "Artist C",
                "duration_ms": 240000,
                "artwork_url": "https://i.scdn.co/image/abc3",
            },
        ]

    def test_skips_when_rate_limit_breaker_open(self) -> None:
        scheduler = MagicMock()
        scheduler.acquire.return_value = True
        fetch_image = MagicMock()
        fetch_lyrics = MagicMock()

        coord = PrefetchCoordinator(
            scheduler=scheduler,
            fetch_image=fetch_image,
            fetch_lyrics=fetch_lyrics,
            is_breaker_open=lambda: True,
        )
        result = coord.prefetch_upcoming(
            self._sample_tracks(),
            has_battery=False,
            on_battery=False,
            capacity_pct=None,
            eco_active=False,
            is_offline=False,
        )
        self.assertEqual(result["depth"], 0)
        self.assertEqual(result["prefetched"], 0)
        scheduler.acquire.assert_not_called()
        fetch_image.assert_not_called()
        fetch_lyrics.assert_not_called()

    def test_battery_n_plus_1_uses_priority_background(self) -> None:
        scheduler = MagicMock()
        scheduler.acquire.return_value = True
        fetch_image = MagicMock()
        fetch_lyrics = MagicMock()

        coord = PrefetchCoordinator(
            scheduler=scheduler,
            fetch_image=fetch_image,
            fetch_lyrics=fetch_lyrics,
            is_breaker_open=lambda: False,
        )
        result = coord.prefetch_upcoming(
            self._sample_tracks(),
            has_battery=True,
            on_battery=True,
            capacity_pct=50,
            eco_active=False,
            is_offline=False,
        )
        self.assertEqual(result["depth"], 1)
        self.assertEqual(result["prefetched"], 1)
        fetch_image.assert_called_once_with("https://i.scdn.co/image/abc1")
        fetch_lyrics.assert_called_once_with("Track One", "Artist A", 180, 0, "track-1")
        for call in scheduler.acquire.call_args_list:
            self.assertEqual(call.kwargs.get("priority", call.args[0] if call.args else None), PRIORITY_BACKGROUND)

    def test_ac_power_n_plus_2_uses_priority_background(self) -> None:
        scheduler = MagicMock()
        scheduler.acquire.return_value = True
        fetch_image = MagicMock()
        fetch_lyrics = MagicMock()

        coord = PrefetchCoordinator(
            scheduler=scheduler,
            fetch_image=fetch_image,
            fetch_lyrics=fetch_lyrics,
            is_breaker_open=lambda: False,
        )
        result = coord.prefetch_upcoming(
            self._sample_tracks(),
            has_battery=True,
            on_battery=False,
            capacity_pct=15,
            eco_active=True,
            is_offline=False,
        )
        self.assertEqual(result["depth"], 2)
        self.assertEqual(result["prefetched"], 2)
        self.assertEqual(fetch_image.call_count, 2)
        self.assertEqual(fetch_lyrics.call_count, 2)
        for call in scheduler.acquire.call_args_list:
            self.assertEqual(call.kwargs.get("priority", call.args[0] if call.args else None), PRIORITY_BACKGROUND)

    def test_low_battery_pauses_prefetching(self) -> None:
        scheduler = MagicMock()
        fetch_image = MagicMock()
        fetch_lyrics = MagicMock()

        coord = PrefetchCoordinator(
            scheduler=scheduler,
            fetch_image=fetch_image,
            fetch_lyrics=fetch_lyrics,
            is_breaker_open=lambda: False,
        )
        result = coord.prefetch_upcoming(
            self._sample_tracks(),
            has_battery=True,
            on_battery=True,
            capacity_pct=19,
            eco_active=False,
            is_offline=False,
        )
        self.assertEqual(result["depth"], 0)
        self.assertEqual(result["prefetched"], 0)
        fetch_image.assert_not_called()
        fetch_lyrics.assert_not_called()


if __name__ == "__main__":
    unittest.main()
