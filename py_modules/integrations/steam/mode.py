"""Pure-stdlib SteamOS runtime mode detector (GamepadUI / Desktop / Headless)."""

import contextlib
import os
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from py_modules.features.eco import read_power_supply_state

DEFAULT_DRM_ROOT = "/sys/class/drm"
VALID_STEAMOS_MODES = frozenset({"gamepadui", "desktop", "headless"})
_MAX_SYSFS_BYTES = 128
_UNSET = object()


@dataclass(frozen=True)
class SteamOSModeSnapshot:
    """Point-in-time SteamOS mode and runtime adaptation snapshot."""

    mode: str
    drm_connected: bool | None
    has_battery: bool | None
    overlay_active: bool
    cdp_polling_active: bool
    chords_default_active: bool
    audio_daemon_active: bool = True


def _read_sysfs_status(status_path: str) -> str:
    """Read a sysfs connector status attribute without following symlinks."""
    if os.path.islink(status_path):
        return ""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(status_path, flags)
    except OSError:
        return ""
    try:
        with os.fdopen(fd, "r", encoding="utf-8", errors="replace") as f:
            fd = -1
            return f.read(_MAX_SYSFS_BYTES).strip().lower()
    except OSError:
        return ""
    finally:
        if fd >= 0:
            with contextlib.suppress(OSError):
                os.close(fd)


def probe_drm_connected(drm_root: str = DEFAULT_DRM_ROOT) -> bool | None:
    """Probe DRM connectors under ``drm_root`` for any ``connected`` display.

    Returns ``True`` if at least one connector reports ``connected``, ``False`` if
    connectors were found and none are connected, or ``None`` if ``drm_root``
    is unavailable or contains no connector entries.
    """
    found_connector = False
    try:
        with os.scandir(drm_root) as entries:
            for entry in entries:
                if not entry.name.startswith("card") or "-" not in entry.name:
                    continue
                status_path = os.path.join(entry.path, "status")
                status = _read_sysfs_status(status_path)
                if not status:
                    continue
                found_connector = True
                if status == "connected":
                    return True
    except OSError:
        return None
    return False if found_connector else None


def _resolve_has_battery(has_battery: bool | None) -> bool | None:
    if has_battery is not None:
        return bool(has_battery)
    try:
        detected, _ = read_power_supply_state()
        return detected
    except Exception:
        return None


def detect_steamos_mode(
    env: Mapping[str, str] | None = None,
    drm_root: str = DEFAULT_DRM_ROOT,
    has_battery: bool | None = None,
    *,
    drm_connected: Any = _UNSET,
) -> str:
    """Classify the current SteamOS runtime into ``gamepadui``, ``desktop``, or ``headless``."""
    env_map = os.environ if env is None else env
    resolved_drm = probe_drm_connected(drm_root) if drm_connected is _UNSET else drm_connected
    battery_present = _resolve_has_battery(has_battery)

    if resolved_drm is False and battery_present is False:
        return "headless"

    xdg_desktop = str(env_map.get("XDG_CURRENT_DESKTOP", "") or "").strip().lower()
    gamescope_display = str(env_map.get("GAMESCOPE_WAYLAND_DISPLAY", "") or "").strip()
    wayland_display = str(env_map.get("WAYLAND_DISPLAY", "") or "").strip()
    x11_display = str(env_map.get("DISPLAY", "") or "").strip()

    if not any((xdg_desktop, gamescope_display, wayland_display, x11_display)):
        return "headless"

    if "gamescope" in xdg_desktop or gamescope_display:
        return "gamepadui"

    if xdg_desktop:
        return "desktop"

    if wayland_display or x11_display:
        return "desktop"

    return "headless"  # pragma: no cover -- unreachable after env var checks


def get_mode_adaptation(mode: str) -> dict:
    """Return runtime adaptation flags for a SteamOS mode (D-13)."""
    normalized = mode if mode in VALID_STEAMOS_MODES else "headless"
    if normalized == "gamepadui":
        return {
            "mode": "gamepadui",
            "overlay_active": True,
            "cdp_polling_active": True,
            "chords_default_active": True,
            "audio_daemon_active": True,
        }
    return {
        "mode": normalized,
        "overlay_active": False,
        "cdp_polling_active": False,
        "chords_default_active": False,
        "audio_daemon_active": True,
    }


class SteamOSModeDetector:
    """Stateful helper wrapping pure-stdlib SteamOS mode detection and adaptation."""

    def __init__(self, drm_root: str = DEFAULT_DRM_ROOT, has_battery: bool | None = None):
        self._drm_root = drm_root
        self._has_battery = has_battery
        self._last_mode: str | None = None

    def detect(self, env: Mapping[str, str] | None = None) -> str:
        mode = detect_steamos_mode(
            env=env,
            drm_root=self._drm_root,
            has_battery=self._has_battery,
        )
        self._last_mode = mode
        return mode

    def get_adaptation(
        self,
        mode: str | None = None,
        env: Mapping[str, str] | None = None,
    ) -> dict:
        resolved = mode if mode is not None else self.detect(env=env)
        return get_mode_adaptation(resolved)

    def snapshot(self, env: Mapping[str, str] | None = None) -> SteamOSModeSnapshot:
        drm_connected = probe_drm_connected(self._drm_root)
        battery_present = _resolve_has_battery(self._has_battery)
        mode = detect_steamos_mode(
            env=env,
            drm_root=self._drm_root,
            has_battery=battery_present,
            drm_connected=drm_connected,
        )
        self._last_mode = mode
        adaptation = get_mode_adaptation(mode)
        return SteamOSModeSnapshot(
            mode=adaptation["mode"],
            drm_connected=drm_connected,
            has_battery=battery_present,
            overlay_active=adaptation["overlay_active"],
            cdp_polling_active=adaptation["cdp_polling_active"],
            chords_default_active=adaptation["chords_default_active"],
            audio_daemon_active=adaptation["audio_daemon_active"],
        )
