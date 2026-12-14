"""OLED Pocket Mode backlight controller with atomic crash-safe restore snapshot."""

from __future__ import annotations

import json
import os
import subprocess
from datetime import UTC, datetime
from typing import Any

from py_modules.core.atomic_io import atomic_write_json
from py_modules.core.decky_shim import decky
from py_modules.core.process import _build_deck_command

SNAPSHOT_FILENAME = "pocket_mode_snapshot.json"
DEFAULT_BACKLIGHT_ROOT = "/sys/class/backlight"
DEFAULT_DIM_RATIO = 0.02


class PocketModeService:
    """Manages system backlight dimming and crash-resilient restore snapshots for Pocket Mode."""

    def __init__(
        self,
        snapshot_path: str | None = None,
        backlight_root: str = DEFAULT_BACKLIGHT_ROOT,
        run_cmd=None,
    ) -> None:
        self._snapshot_path = snapshot_path or os.path.join(
            decky.DECKY_PLUGIN_RUNTIME_DIR, SNAPSHOT_FILENAME
        )
        self._backlight_root = backlight_root
        self._run_cmd = run_cmd or subprocess.run

    def _is_within_backlight_root(self, candidate: str) -> bool:
        """Return True iff realpath(candidate) resides strictly inside realpath(backlight_root)."""
        try:
            root_real = os.path.realpath(self._backlight_root)
            cand_real = os.path.realpath(candidate)
            return os.path.commonpath([root_real, cand_real]) == root_real and cand_real != root_real
        except (OSError, ValueError):
            return False

    def _read_sysfs_int(self, path: str) -> int | None:
        try:
            with open(path, encoding="utf-8") as f:
                raw = f.read().strip()
            return int(raw)
        except (OSError, ValueError):
            return None

    def _write_sysfs_int(self, path: str, value: int) -> bool:
        if not self._is_within_backlight_root(os.path.dirname(path)):
            decky.logger.warning("Refusing backlight write outside root: %s", path)
            return False
        if not self._is_within_backlight_root(path):
            decky.logger.warning("Refusing symlink-escaped backlight write: %s", path)
            return False
        try:
            with open(path, "w", encoding="utf-8") as f:
                f.write(f"{max(0, int(value))}\n")
            return True
        except OSError:
            return False

    def _set_brightness_via_brightnessctl(self, value: int) -> bool:
        target = str(max(0, int(value)))
        try:
            cmd, env = _build_deck_command(["brightnessctl", "set", target])
            env.pop("LD_LIBRARY_PATH", None)
            proc = self._run_cmd(
                cmd,
                env=env,
                timeout=3,
                check=False,
                capture_output=True,
            )
            return bool(getattr(proc, "returncode", 1) == 0)
        except (OSError, ValueError, subprocess.TimeoutExpired):
            return False

    def _apply_brightness(self, backlight_dir: str | None, value: int) -> bool:
        if backlight_dir is not None:
            if not self._is_within_backlight_root(backlight_dir):
                decky.logger.warning("Rejected backlight_dir outside root: %s", backlight_dir)
                return False
            if self._write_sysfs_int(os.path.join(backlight_dir, "brightness"), value):
                return True
        return self._set_brightness_via_brightnessctl(value)

    def detect_backlight_dir(self) -> str | None:
        """Scan backlight_root for the first entry with readable integer brightness & max_brightness > 0."""
        try:
            with os.scandir(self._backlight_root) as entries:
                for entry in entries:
                    try:
                        if not entry.is_dir(follow_symlinks=True):
                            continue
                        if not self._is_within_backlight_root(entry.path):
                            continue
                        cur = self._read_sysfs_int(os.path.join(entry.path, "brightness"))
                        mx = self._read_sysfs_int(os.path.join(entry.path, "max_brightness"))
                        if cur is not None and mx is not None and mx > 0:
                            return entry.path
                    except OSError:
                        continue
        except OSError:
            return None
        return None

    def _load_snapshot(self) -> dict[str, Any] | None:
        try:
            with open(self._snapshot_path, encoding="utf-8") as f:
                data = json.load(f)
            return data if isinstance(data, dict) else None
        except (OSError, ValueError):
            return None

    def _save_snapshot(self, snapshot: dict[str, Any]) -> None:
        atomic_write_json(self._snapshot_path, snapshot, mode=0o600)

    def _compute_target_brightness(self, max_brightness: int | None, dim_percent: float) -> int | None:
        if max_brightness is None or max_brightness <= 0:
            return None
        try:
            pct = float(dim_percent)
        except (TypeError, ValueError):
            pct = DEFAULT_DIM_RATIO * 100.0
        if pct <= 0:
            return 0
        ratio = min(1.0, pct / 100.0)
        return max(1, min(max_brightness, int(max_brightness * ratio)))

    def enter(
        self,
        is_game_running: bool = False,
        is_docked: bool = False,
        auto_triggered: bool = False,
        dim_percent: float = DEFAULT_DIM_RATIO * 100.0,
    ) -> dict[str, Any]:
        """Persist pre-dim snapshot atomically and lower system backlight brightness."""
        if auto_triggered and (is_game_running or is_docked):
            return {
                "ok": False,
                "active": False,
                "reason": "blocked_game_or_docked",
            }

        existing = self._load_snapshot()
        if existing is not None and existing.get("active") is True:
            return {
                "ok": True,
                "active": True,
                "previous_brightness": existing.get("previous_brightness"),
                "target_brightness": existing.get("target_brightness"),
                "backlight_controlled": bool(existing.get("backlight_controlled")),
            }

        backlight_dir = self.detect_backlight_dir()
        previous_brightness: int | None = None
        max_brightness: int | None = None
        if backlight_dir is not None:
            previous_brightness = self._read_sysfs_int(os.path.join(backlight_dir, "brightness"))
            max_brightness = self._read_sysfs_int(os.path.join(backlight_dir, "max_brightness"))

        target_brightness = self._compute_target_brightness(max_brightness, dim_percent)

        # Write atomic 0o600 restore snapshot BEFORE lowering brightness.
        snapshot: dict[str, Any] = {
            "active": True,
            "backlight_dir": backlight_dir,
            "previous_brightness": previous_brightness,
            "max_brightness": max_brightness,
            "target_brightness": target_brightness,
            "backlight_controlled": False,
            "saved_at": datetime.now(UTC).isoformat(),
        }
        self._save_snapshot(snapshot)

        controlled = False
        if backlight_dir is not None and target_brightness is not None:
            controlled = self._apply_brightness(backlight_dir, target_brightness)
            if controlled:
                snapshot["backlight_controlled"] = True
                self._save_snapshot(snapshot)

        return {
            "ok": True,
            "active": True,
            "previous_brightness": previous_brightness,
            "target_brightness": target_brightness,
            "backlight_controlled": controlled,
        }

    def exit(self) -> dict[str, Any]:
        """Restore previous backlight brightness from snapshot and mark Pocket Mode inactive."""
        snapshot = self._load_snapshot()
        if snapshot is None or snapshot.get("active") is not True:
            return {
                "ok": True,
                "active": False,
                "restored": False,
                "previous_brightness": None,
            }

        prev = snapshot.get("previous_brightness")
        bdir = snapshot.get("backlight_dir")
        was_controlled = bool(snapshot.get("backlight_controlled"))

        restored = False
        if was_controlled and isinstance(prev, int) and not isinstance(prev, bool):
            valid_bdir = bdir if isinstance(bdir, str) else None
            if valid_bdir is not None and not self._is_within_backlight_root(valid_bdir):
                decky.logger.warning(
                    "Pocket Mode snapshot contained invalid backlight_dir outside root: %s",
                    valid_bdir,
                )
            else:
                restored = self._apply_brightness(valid_bdir, prev)

        snapshot["active"] = False
        snapshot["backlight_controlled"] = False
        self._save_snapshot(snapshot)

        return {
            "ok": True,
            "active": False,
            "restored": restored,
            "previous_brightness": prev if isinstance(prev, int) and not isinstance(prev, bool) else None,
        }

    def restore_if_stale(self) -> dict[str, Any]:
        """Recover previous backlight brightness if a stale active snapshot survived a crash/restart."""
        snapshot = self._load_snapshot()
        if snapshot is None or snapshot.get("active") is not True:
            return {
                "ok": True,
                "restored": False,
                "previous_brightness": None,
            }

        res = self.exit()
        decky.logger.info(
            "Pocket Mode crash recovery restored=%s previous_brightness=%s",
            res.get("restored"),
            res.get("previous_brightness"),
        )
        return {
            "ok": True,
            "restored": bool(res.get("restored")),
            "previous_brightness": res.get("previous_brightness"),
        }

    def get_status(self) -> dict[str, Any]:
        """Return current Pocket Mode backlight state."""
        snapshot = self._load_snapshot()
        if snapshot is None:
            return {
                "ok": True,
                "active": False,
                "backlight_controlled": False,
                "previous_brightness": None,
                "backlight_dir": None,
            }
        return {
            "ok": True,
            "active": bool(snapshot.get("active")),
            "backlight_controlled": bool(snapshot.get("backlight_controlled")),
            "previous_brightness": snapshot.get("previous_brightness"),
            "backlight_dir": snapshot.get("backlight_dir"),
        }
