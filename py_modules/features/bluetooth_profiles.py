"""Bluetooth per-device audio profiles with automatic connect/disconnect switching (DSP-02)."""

import contextlib
import inspect
import math
import re
from typing import Any

from py_modules.core.config import _save_settings, decky
from py_modules.features.equalizer import (
    EQ_PRESETS,
    EQ_SINK_NAME,
    clamp_eq_bands,
    clamp_preamp_db,
)

_BT_PREFIX_RE = re.compile(r"^(bluez_output\.[0-9A-Fa-f]{2}(?:_[0-9A-Fa-f]{2}){5})(?:\.|$)")

MAX_PROFILE_NAME_LEN = 80
LATENCY_MIN_MS = -500
LATENCY_MAX_MS = 500


async def _maybe_await(val: Any) -> Any:
    if inspect.isawaitable(val):
        return await val
    return val


def _sanitize_opt_int(val: Any, low: int, high: int) -> int | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        parsed = float(val)
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(parsed):
        return None
    return max(low, min(high, int(round(parsed))))


def normalize_bt_sink_prefix(sink_name: str | None) -> str | None:
    """Normalize a BlueZ sink name to `bluez_output.AA_BB_CC_DD_EE_FF`, or None if invalid."""
    if not isinstance(sink_name, str):
        return None
    cleaned = sink_name.strip()
    if not cleaned:
        return None
    match = _BT_PREFIX_RE.match(cleaned)
    if not match:
        return None
    raw_prefix = match.group(1)
    mac = raw_prefix.split(".", 1)[1].upper()
    return f"bluez_output.{mac}"


def sanitize_bt_profile(profile: dict[str, Any], prefix: str) -> dict[str, Any]:
    """Validate and clamp a Bluetooth audio profile dictionary."""
    norm_prefix = normalize_bt_sink_prefix(prefix)
    if norm_prefix is None:
        raise ValueError(f"Invalid Bluetooth sink prefix: {prefix!r}")
    data = profile if isinstance(profile, dict) else {}

    raw_name = data.get("name")
    name = raw_name.strip()[:MAX_PROFILE_NAME_LEN] if isinstance(raw_name, str) and raw_name.strip() else norm_prefix

    raw_preset = data.get("eq_preset")
    eq_preset: str | None = None
    if isinstance(raw_preset, str):
        cand = raw_preset.strip().lower()
        if cand in EQ_PRESETS:
            eq_preset = cand

    raw_bands = data.get("eq_bands")
    eq_bands: list[float] | None = clamp_eq_bands(raw_bands) if isinstance(raw_bands, (list, tuple)) else None

    raw_mode = data.get("preamp_mode")
    preamp_mode: str | None = raw_mode if raw_mode in ("auto", "manual") else None

    raw_preamp = data.get("preamp_db")
    preamp_db: float | None = clamp_preamp_db(raw_preamp) if raw_preamp is not None and not isinstance(raw_preamp, bool) else None

    target_volume = _sanitize_opt_int(data.get("target_volume"), 0, 100)
    latency_offset_ms = _sanitize_opt_int(data.get("latency_offset_ms"), LATENCY_MIN_MS, LATENCY_MAX_MS)

    return {
        "name": name,
        "eq_preset": eq_preset,
        "eq_bands": eq_bands,
        "preamp_mode": preamp_mode,
        "preamp_db": preamp_db,
        "target_volume": target_volume,
        "latency_offset_ms": latency_offset_ms,
    }


class BluetoothProfileManager:
    """Manages per-device Bluetooth audio profiles and automatic connect/disconnect switching."""

    def __init__(self, plugin: Any) -> None:
        self.plugin = plugin
        self._active_prefix: str | None = None
        self._saved_baseline: dict[str, Any] | None = None
        self._active_latency_offset_ms: int | None = None

    @property
    def _settings(self) -> dict[str, Any]:
        settings = getattr(self.plugin, "_settings", None)
        if not isinstance(settings, dict):
            settings = {}
            self.plugin._settings = settings
        return settings

    def _persist(self) -> None:
        saver = getattr(self.plugin, "_save_settings", None)
        if callable(saver):
            saver(self._settings)
        else:
            _save_settings(self._settings)

    def get_profiles(self) -> dict[str, dict[str, Any]]:
        """Return a copy of all saved Bluetooth audio profiles."""
        raw = self._settings.get("bluetooth_audio_profiles")
        if not isinstance(raw, dict):
            raw = {}
            self._settings["bluetooth_audio_profiles"] = raw
        return {k: dict(v) for k, v in raw.items() if isinstance(k, str) and isinstance(v, dict)}

    def save_profile(self, sink_or_prefix: str, profile_data: dict[str, Any]) -> dict[str, Any]:
        """Create or update a Bluetooth audio profile keyed by normalized MAC prefix."""
        prefix = normalize_bt_sink_prefix(sink_or_prefix)
        if prefix is None:
            return {"ok": False, "error": "Invalid Bluetooth sink prefix"}
        if not isinstance(profile_data, dict):
            return {"ok": False, "error": "profile_data must be a dict"}
        sanitized = sanitize_bt_profile(profile_data, prefix)
        store = self._settings.get("bluetooth_audio_profiles")
        if not isinstance(store, dict):
            store = {}
            self._settings["bluetooth_audio_profiles"] = store
        store[prefix] = sanitized
        self._persist()
        return {"ok": True, "prefix": prefix, "profile": dict(sanitized)}

    def delete_profile(self, prefix: str) -> dict[str, Any]:
        """Delete a saved Bluetooth audio profile."""
        norm_prefix = normalize_bt_sink_prefix(prefix)
        if norm_prefix is None:
            return {"ok": False, "error": "Invalid Bluetooth sink prefix"}
        store = self._settings.get("bluetooth_audio_profiles")
        removed = False
        if isinstance(store, dict):
            removed = store.pop(norm_prefix, None) is not None
            if removed:
                self._persist()
        return {"ok": True, "prefix": norm_prefix, "removed": removed}

    def save_current_device_as_profile(self, sink_name: str, display_name: str = "") -> dict[str, Any]:
        """1-click snapshot of current EQ, preamp, volume, and latency offset for a BT device."""
        prefix = normalize_bt_sink_prefix(sink_name)
        if prefix is None:
            return {"ok": False, "error": "Invalid Bluetooth sink name"}

        settings = self._settings
        eq_preset = settings.get("eq_preset", "flat")
        if not isinstance(eq_preset, str) or eq_preset not in EQ_PRESETS:
            eq_preset = "flat"
        raw_bands = settings.get("eq_custom_bands")
        eq_bands = clamp_eq_bands(raw_bands) if isinstance(raw_bands, (list, tuple)) else None
        raw_mode = settings.get("eq_preamp_mode", "auto")
        preamp_mode = raw_mode if raw_mode in ("auto", "manual") else "auto"
        preamp_db = clamp_preamp_db(settings.get("eq_preamp_db", 0.0))
        poll_vol = getattr(self.plugin, "_poll_volume", None)
        target_volume = _sanitize_opt_int(poll_vol, 0, 100)
        latency_offset_ms = self.resolve_effective_latency_offset_ms(sink_name)

        name = display_name.strip() if isinstance(display_name, str) and display_name.strip() else prefix
        return self.save_profile(
            prefix,
            {
                "name": name,
                "eq_preset": eq_preset,
                "eq_bands": eq_bands,
                "preamp_mode": preamp_mode,
                "preamp_db": preamp_db,
                "target_volume": target_volume,
                "latency_offset_ms": latency_offset_ms,
            },
        )

    def _resolve_active_bt_prefix(self, sinks: list[dict[str, Any]], default_sink: str | None) -> str | None:
        """Resolve the currently active Bluetooth sink prefix from default sink or sink list."""
        def_prefix = normalize_bt_sink_prefix(default_sink)
        if def_prefix is not None:
            return def_prefix

        if not default_sink or default_sink == EQ_SINK_NAME:
            eq_mgr = getattr(self.plugin, "_equalizer_manager", None)
            hw_sink = getattr(eq_mgr, "_target_hardware_sink", None) if eq_mgr is not None else None
            hw_prefix = normalize_bt_sink_prefix(hw_sink)
            if hw_prefix is not None:
                return hw_prefix
            plugin_sink = getattr(self.plugin, "_active_audio_sink", None)
            plugin_prefix = normalize_bt_sink_prefix(plugin_sink)
            if plugin_prefix is not None:
                return plugin_prefix
            for sink in sinks or []:
                if isinstance(sink, dict):
                    s_prefix = normalize_bt_sink_prefix(sink.get("name"))
                    if s_prefix is not None:
                        return s_prefix
        return None

    async def _apply_volume(self, target_volume: int) -> None:
        setter = getattr(self.plugin, "set_volume", None)
        if callable(setter):
            with contextlib.suppress(Exception):
                await _maybe_await(setter(target_volume))
        else:
            self.plugin._poll_volume = target_volume

    async def _restore_baseline(self) -> None:
        prev_prefix = self._active_prefix
        if prev_prefix is None:
            return

        profiles = self.get_profiles()
        prev_name = profiles.get(prev_prefix, {}).get("name", prev_prefix)
        baseline = self._saved_baseline or {}

        eq_mgr = getattr(self.plugin, "_equalizer_manager", None)
        if eq_mgr is not None and hasattr(eq_mgr, "clear_bt_profile_override"):
            with contextlib.suppress(Exception):
                await _maybe_await(eq_mgr.clear_bt_profile_override())

        base_vol = baseline.get("volume")
        if base_vol is not None:
            await self._apply_volume(base_vol)

        if "latency_offset_ms" in baseline and baseline["latency_offset_ms"] is not None:
            self._settings["audio_latency_offset_ms"] = baseline["latency_offset_ms"]

        self._active_latency_offset_ms = None
        self._active_prefix = None
        self._saved_baseline = None

        with contextlib.suppress(Exception):
            await decky.emit(
                "bt_audio_profile_switched",
                {"action": "restored", "prefix": prev_prefix, "name": prev_name},
            )

    async def on_sink_state_changed(self, sinks: list[dict[str, Any]], default_sink: str | None) -> None:
        """React to sink hotplug/default transitions by applying or restoring BT profiles."""
        active_prefix = self._resolve_active_bt_prefix(sinks, default_sink)
        profiles = self.get_profiles()
        matched_profile = profiles.get(active_prefix) if active_prefix is not None else None

        if active_prefix is not None and matched_profile is not None:
            # Codec switch (e.g. A2DP <-> HFP) on the same BT device: keep existing session & baseline.
            if self._active_prefix == active_prefix:
                return

            # Snapshot baseline ONCE per BT session.
            if self._saved_baseline is None:
                settings = self._settings
                self._saved_baseline = {
                    "volume": _sanitize_opt_int(getattr(self.plugin, "_poll_volume", None), 0, 100),
                    "latency_offset_ms": _sanitize_opt_int(
                        settings.get("audio_latency_offset_ms", 0), LATENCY_MIN_MS, LATENCY_MAX_MS
                    ),
                    "eq_preset": settings.get("eq_preset", "flat"),
                    "eq_custom_bands": list(settings["eq_custom_bands"])
                    if isinstance(settings.get("eq_custom_bands"), list)
                    else None,
                    "eq_preamp_mode": settings.get("eq_preamp_mode", "auto"),
                    "eq_preamp_db": settings.get("eq_preamp_db", 0.0),
                }

            self._active_prefix = active_prefix

            eq_mgr = getattr(self.plugin, "_equalizer_manager", None)
            if eq_mgr is not None and hasattr(eq_mgr, "set_bt_profile_override"):
                with contextlib.suppress(Exception):
                    await _maybe_await(
                        eq_mgr.set_bt_profile_override(
                            matched_profile.get("eq_preset"),
                            matched_profile.get("eq_bands"),
                            matched_profile.get("preamp_mode"),
                            matched_profile.get("preamp_db"),
                        )
                    )

            target_vol = _sanitize_opt_int(matched_profile.get("target_volume"), 0, 100)
            if target_vol is not None:
                await self._apply_volume(target_vol)

            self._active_latency_offset_ms = _sanitize_opt_int(
                matched_profile.get("latency_offset_ms"), LATENCY_MIN_MS, LATENCY_MAX_MS
            )

            with contextlib.suppress(Exception):
                await decky.emit(
                    "bt_audio_profile_switched",
                    {
                        "action": "applied",
                        "prefix": active_prefix,
                        "name": matched_profile.get("name", active_prefix),
                    },
                )
            return

        if self._active_prefix is not None:
            await self._restore_baseline()

    def resolve_effective_latency_offset_ms(self, sink_name: str | None = None) -> int:
        """Resolve latency offset priority: active BT > per-sink map > global > 0."""
        if self._active_latency_offset_ms is not None:
            return self._active_latency_offset_ms

        settings = self._settings
        sink_map = settings.get("sink_latency_offsets")
        if isinstance(sink_map, dict) and sink_name:
            prefix = normalize_bt_sink_prefix(sink_name)
            if prefix is not None and prefix in sink_map:
                val = _sanitize_opt_int(sink_map.get(prefix), LATENCY_MIN_MS, LATENCY_MAX_MS)
                if val is not None:
                    return val
            if sink_name in sink_map:
                val = _sanitize_opt_int(sink_map.get(sink_name), LATENCY_MIN_MS, LATENCY_MAX_MS)
                if val is not None:
                    return val

        global_val = _sanitize_opt_int(settings.get("audio_latency_offset_ms", 0), LATENCY_MIN_MS, LATENCY_MAX_MS)
        return global_val if global_val is not None else 0
