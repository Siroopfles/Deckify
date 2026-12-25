"""Diagnostic-gated Safe Mode recovery runner and snapshot state machine."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import re
import socket
from collections import deque
from collections.abc import Callable, Iterable
from typing import Any

from py_modules.contracts.features import OPTIONAL_FEATURE_IDS
from py_modules.core import privacy
from py_modules.core.decky_shim import DECK_HOME, decky
from py_modules.core.logging import redact_text

DEFAULT_LOG_TAIL_LINES: int = 200
CDP_DEFAULT_PORT: int = 9229
_MAX_EVIDENCE_LINES: int = 10
_PIPEWIRE_FEATURES: tuple[str, ...] = ("equalizer", "spectrum", "dock")
_ERROR_LINE_MARKERS: tuple[str, ...] = ("error", "traceback", "quarantined")

FEATURE_LOG_KEYWORDS: dict[str, tuple[str, ...]] = {
    "cdp_bridge": ("cdp_bridge", "cdp bridge", "cdp", "9229", "devtools"),
    "spectrum": ("spectrum", "visualizer", "cava", "fft"),
    "eco": ("eco_mode", "eco-mode", "battery eco", "handheld eco", "eco"),
    "soundtrack": ("soundtrack",),
    "mpris": ("mpris", "dbus", "d-bus", "org.mpris"),
    "equalizer": ("equalizer", "filter-chain", "10-band"),
    "dock": ("dock", "audio-switching", "audio switch", "docked"),
    "romanize": ("romanize", "romanization", "cjk", "hiragana", "katakana", "hangul"),
    "stats": ("stats", "listening_stats", "deck wrapped"),
    "backup": ("backup", "layout_profile"),
    "input_chords": ("input_chords", "controller chord", "chord"),
    "sleep_timer": ("sleep_timer", "sleep timer"),
}

_FEATURE_KEYWORD_PATTERNS: dict[str, re.Pattern[str]] = {
    fid: re.compile(
        r"|".join(rf"\b{re.escape(kw)}\b" for kw in keywords),
        re.IGNORECASE,
    )
    for fid, keywords in FEATURE_LOG_KEYWORDS.items()
}


def _get_settings(plugin: Any) -> dict[str, Any]:
    if plugin is None:
        return {}
    raw = getattr(plugin, "_settings", None)
    if isinstance(raw, dict):
        return raw
    ctx = getattr(plugin, "_ctx", None)
    ctx_settings = getattr(ctx, "settings", None) if ctx is not None else None
    if isinstance(ctx_settings, dict):
        return ctx_settings
    return {}


def _get_feature_registry(plugin: Any) -> Any:
    if plugin is None:
        return None
    return getattr(plugin, "_feature_registry", None)


def _persist_settings(plugin: Any) -> None:
    if plugin is None:
        return
    persist = getattr(plugin, "_persist_settings", None)
    if callable(persist):
        persist()
        return
    ctx = getattr(plugin, "_ctx", None)
    ctx_persist = getattr(ctx, "persist_settings", None) if ctx is not None else None
    if callable(ctx_persist):
        ctx_persist()


def _ordered_unique_features(items: Iterable[str]) -> list[str]:
    selected = set(items)
    return [fid for fid in OPTIONAL_FEATURE_IDS if fid in selected]


def _read_enabled_map(registry: Any) -> dict[str, bool]:
    if registry is None:
        return {}
    get_statuses = getattr(registry, "get_statuses", None)
    if not callable(get_statuses):
        return {}
    try:
        statuses = get_statuses()
    except Exception:
        return {}
    if not isinstance(statuses, list):
        return {}
    enabled_map: dict[str, bool] = {}
    for entry in statuses:
        if not isinstance(entry, dict):
            continue
        fid = entry.get("feature_id")
        if fid in OPTIONAL_FEATURE_IDS:
            enabled_map[str(fid)] = bool(entry.get("enabled", False))
    return enabled_map


def _build_kill_switch_snapshot(settings: dict[str, Any]) -> dict[str, bool]:
    raw_switches = settings.get("feature_kill_switches")
    snapshot: dict[str, bool] = {}
    for fid in OPTIONAL_FEATURE_IDS:
        if isinstance(raw_switches, dict):
            val = raw_switches.get(fid, True)
            snapshot[fid] = bool(val) if isinstance(val, bool) else True
        else:
            snapshot[fid] = True
    return snapshot


def _extract_snapshot(settings: dict[str, Any]) -> dict[str, bool] | None:
    raw = settings.get("safe_mode_snapshot")
    if raw is None or not isinstance(raw, dict):
        return None
    result: dict[str, bool] = {}
    for fid in OPTIONAL_FEATURE_IDS:
        if fid in raw and isinstance(raw[fid], bool):
            result[fid] = raw[fid]
    return result


def _resolve_settings_path(plugin: Any, settings_path: str | None) -> str:
    if settings_path:
        return settings_path
    plugin_path = getattr(plugin, "_settings_path", None) if plugin is not None else None
    if isinstance(plugin_path, str) and plugin_path:
        return plugin_path
    settings_dir = getattr(decky, "DECKY_PLUGIN_SETTINGS_DIR", None) or os.path.join(
        DECK_HOME, "homebrew", "settings", "Deckify"
    )
    return os.path.join(str(settings_dir), "settings.json")


def _resolve_log_path(log_path: str | None, log_dir: str | None) -> str:
    if log_path:
        return log_path
    if log_dir:
        return os.path.join(log_dir, "deckify.log")
    resolved_dir = getattr(decky, "DECKY_PLUGIN_LOG_DIR", None) or os.path.join(
        DECK_HOME, "homebrew", "logs", "Deckify"
    )
    return os.path.join(str(resolved_dir), "deckify.log")


def _default_probe_cdp(cdp_port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", cdp_port), timeout=0.3):
            return True
    except OSError:
        return False


def _read_log_tail(path: str, max_lines: int) -> list[str]:
    if max_lines <= 0 or not path or os.path.islink(path):
        return []
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(fd, encoding="utf-8", errors="replace") as fh:
            return [line.rstrip("\r\n") for line in deque(fh, maxlen=max_lines)]
    except OSError:
        return []


def _check_feature_registry(registry: Any) -> tuple[dict[str, Any], list[str]]:
    if registry is None:
        return (
            {
                "id": "feature_registry",
                "name": "Feature Registry",
                "ok": True,
                "status": "ok",
                "detail": "Feature registry not initialized.",
                "affected_features": [],
                "evidence": [],
            },
            [],
        )
    try:
        statuses = registry.get_statuses()
    except Exception as exc:
        return (
            {
                "id": "feature_registry",
                "name": "Feature Registry",
                "ok": False,
                "status": "fail",
                "detail": redact_text(f"Failed to read FeatureRegistry statuses: {exc}"),
                "affected_features": [],
                "evidence": [],
            },
            [],
        )

    failing: list[str] = []
    evidence: list[str] = []
    for entry in statuses:
        if not isinstance(entry, dict):
            continue
        fid = entry.get("feature_id")
        if fid not in OPTIONAL_FEATURE_IDS:
            continue
        quarantined = bool(entry.get("quarantined", False))
        last_error_raw = entry.get("last_error")
        last_error = last_error_raw.strip() if isinstance(last_error_raw, str) else ""
        if quarantined or last_error:
            failing.append(str(fid))
            state = "quarantined" if quarantined else "error"
            detail_msg = redact_text(last_error) if last_error else "no details"
            evidence.append(f"{fid} ({state}): {detail_msg}")

    ordered_failing = _ordered_unique_features(failing)
    if ordered_failing:
        return (
            {
                "id": "feature_registry",
                "name": "Feature Registry",
                "ok": False,
                "status": "fail",
                "detail": f"Detected {len(ordered_failing)} failing or quarantined module(s).",
                "affected_features": ordered_failing,
                "evidence": evidence[:_MAX_EVIDENCE_LINES],
            },
            ordered_failing,
        )
    return (
        {
            "id": "feature_registry",
            "name": "Feature Registry",
            "ok": True,
            "status": "ok",
            "detail": "All registered modules are healthy.",
            "affected_features": [],
            "evidence": [],
        },
        [],
    )


def _check_cdp(
    cdp_port: int,
    enabled_map: dict[str, bool],
    probe_cdp_fn: Callable[[int], bool] | None,
) -> tuple[dict[str, Any], list[str]]:
    probe = probe_cdp_fn or _default_probe_cdp
    reachable = False
    error_detail = ""
    try:
        reachable = bool(probe(cdp_port))
    except Exception as exc:
        reachable = False
        error_detail = redact_text(str(exc))

    if reachable:
        return (
            {
                "id": "cdp_bridge",
                "name": f"Steam CEF CDP (127.0.0.1:{cdp_port})",
                "ok": True,
                "status": "ok",
                "detail": f"CDP port {cdp_port} is reachable.",
                "affected_features": [],
                "evidence": [],
            },
            [],
        )

    affected = ["cdp_bridge"] if enabled_map.get("cdp_bridge", False) else []
    detail = f"CDP port {cdp_port} is unreachable."
    if error_detail:
        detail = f"{detail} ({error_detail})"
    return (
        {
            "id": "cdp_bridge",
            "name": f"Steam CEF CDP (127.0.0.1:{cdp_port})",
            "ok": False,
            "status": "warn",
            "detail": detail,
            "affected_features": affected,
            "evidence": [],
        },
        affected,
    )


def _check_pipewire(
    enabled_map: dict[str, bool],
    pactl_fn: Callable[[], str] | None,
) -> tuple[dict[str, Any], list[str]]:
    collector = pactl_fn or privacy._collect_pactl_info_sync
    info = ""
    error_detail = ""
    try:
        raw_info = collector()
        info = redact_text(raw_info.strip()) if isinstance(raw_info, str) else ""
    except Exception as exc:
        info = ""
        error_detail = redact_text(str(exc))

    if info:
        first_line = info.splitlines()[0][:120]
        return (
            {
                "id": "pipewire",
                "name": "PipeWire / PulseAudio",
                "ok": True,
                "status": "ok",
                "detail": "PipeWire audio daemon responded.",
                "affected_features": [],
                "evidence": [first_line],
            },
            [],
        )

    affected = [fid for fid in _PIPEWIRE_FEATURES if enabled_map.get(fid, False)]
    detail = "PipeWire / pactl info returned empty or failed."
    if error_detail:
        detail = f"{detail} ({error_detail})"
    return (
        {
            "id": "pipewire",
            "name": "PipeWire / PulseAudio",
            "ok": False,
            "status": "fail",
            "detail": detail,
            "affected_features": affected,
            "evidence": [],
        },
        affected,
    )


def _check_storage_integrity(plugin: Any, settings_path: str | None) -> dict[str, Any]:
    issues: list[str] = []
    evidence: list[str] = []

    storage = getattr(plugin, "_storage", None) if plugin is not None else None
    if storage is None:
        evidence.append("SQLite storage not initialized.")
    else:
        lock = getattr(storage, "_lock", None)
        try:
            ctx_mgr = lock if lock is not None else contextlib.nullcontext()
            with ctx_mgr:
                require_conn = getattr(storage, "_require_conn", None)
                conn = require_conn() if callable(require_conn) else getattr(storage, "_conn", None)
                if conn is None:
                    issues.append("SQLite connection unavailable.")
                else:
                    row = conn.execute("PRAGMA quick_check(1)").fetchone()
                    result = str(row[0]).lower() if row is not None else ""
                    if result != "ok":
                        issues.append(f"SQLite quick_check failed: {result or 'empty'}")
                        evidence.append(redact_text(f"PRAGMA quick_check(1) -> {result or 'empty'}"))
        except Exception as exc:
            msg = redact_text(f"SQLite integrity check error: {exc}")
            issues.append(msg)
            evidence.append(msg)

    resolved_settings_path = _resolve_settings_path(plugin, settings_path)
    if os.path.islink(resolved_settings_path):
        issues.append("settings.json must not be a symlink.")
        evidence.append("settings.json is a symlink (refused).")
    elif os.path.isfile(resolved_settings_path):
        try:
            fd = os.open(resolved_settings_path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
            with os.fdopen(fd, encoding="utf-8") as fh:
                parsed = json.load(fh)
            if not isinstance(parsed, dict):
                issues.append("settings.json root value is not a JSON object.")
                evidence.append("settings.json parsed as non-dict JSON.")
        except (json.JSONDecodeError, OSError) as exc:
            msg = redact_text(f"settings.json parse error: {exc}")
            issues.append(msg)
            evidence.append(msg)
    else:
        evidence.append("settings.json not present yet.")

    if issues:
        return {
            "id": "storage_integrity",
            "name": "SQLite & Settings Integrity",
            "ok": False,
            "status": "fail",
            "detail": "; ".join(issues),
            "affected_features": [],
            "evidence": evidence[:_MAX_EVIDENCE_LINES],
        }
    return {
        "id": "storage_integrity",
        "name": "SQLite & Settings Integrity",
        "ok": True,
        "status": "ok",
        "detail": "Storage and settings.json passed integrity checks.",
        "affected_features": [],
        "evidence": evidence[:_MAX_EVIDENCE_LINES],
    }


def _check_error_log(
    log_tail_lines: int,
    log_path: str | None,
    log_dir: str | None,
) -> tuple[dict[str, Any], list[str]]:
    resolved_log_path = _resolve_log_path(log_path, log_dir)
    lines = _read_log_tail(resolved_log_path, max(0, log_tail_lines))
    if not lines:
        return (
            {
                "id": "error_log",
                "name": f"Recent Error Log (last {log_tail_lines} lines)",
                "ok": True,
                "status": "ok",
                "detail": "No recent error entries found.",
                "affected_features": [],
                "evidence": [],
            },
            [],
        )

    matched_features: list[str] = []
    evidence: list[str] = []
    for raw_line in lines:
        safe_line = redact_text(raw_line)
        lowered = safe_line.lower()
        if not any(marker in lowered for marker in _ERROR_LINE_MARKERS):
            continue
        line_hits = [
            fid
            for fid in OPTIONAL_FEATURE_IDS
            if _FEATURE_KEYWORD_PATTERNS[fid].search(safe_line)
        ]
        if line_hits:
            matched_features.extend(line_hits)
            if len(evidence) < _MAX_EVIDENCE_LINES:
                evidence.append(safe_line[:240])

    ordered_hits = _ordered_unique_features(matched_features)
    if ordered_hits:
        return (
            {
                "id": "error_log",
                "name": f"Recent Error Log (last {log_tail_lines} lines)",
                "ok": False,
                "status": "warn",
                "detail": f"Found error log entries referencing {len(ordered_hits)} module(s).",
                "affected_features": ordered_hits,
                "evidence": evidence,
            },
            ordered_hits,
        )
    return (
        {
            "id": "error_log",
            "name": f"Recent Error Log (last {log_tail_lines} lines)",
            "ok": True,
            "status": "ok",
            "detail": f"Scanned {len(lines)} log line(s); no module errors matched.",
            "affected_features": [],
            "evidence": [],
        },
        [],
    )


def run_diagnostics(
    plugin: Any,
    *,
    cdp_port: int = CDP_DEFAULT_PORT,
    log_tail_lines: int = DEFAULT_LOG_TAIL_LINES,
    probe_cdp_fn: Callable[[int], bool] | None = None,
    pactl_fn: Callable[[], str] | None = None,
    settings_path: str | None = None,
    log_path: str | None = None,
    log_dir: str | None = None,
) -> dict[str, Any]:
    """Run 5 read-only diagnostic checks without mutating settings or disabling modules."""
    settings = _get_settings(plugin)
    registry = _get_feature_registry(plugin)
    enabled_map = _read_enabled_map(registry)

    registry_check, registry_failing = _check_feature_registry(registry)
    cdp_check, cdp_failing = _check_cdp(cdp_port, enabled_map, probe_cdp_fn)
    pipewire_check, pipewire_failing = _check_pipewire(enabled_map, pactl_fn)
    storage_check = _check_storage_integrity(plugin, settings_path)
    log_check, log_failing = _check_error_log(log_tail_lines, log_path, log_dir)

    checks = [registry_check, cdp_check, pipewire_check, storage_check, log_check]
    failing_features = _ordered_unique_features(
        [*registry_failing, *cdp_failing, *pipewire_failing, *log_failing]
    )
    all_checks_ok = all(bool(check["ok"]) for check in checks)
    snapshot = _extract_snapshot(settings)

    return {
        "ok": True,
        "healthy": len(failing_features) == 0 and all_checks_ok,
        "checks": checks,
        "failing_features": failing_features,
        "safe_mode_active": bool(settings.get("safe_mode_active", False)),
        "has_snapshot": snapshot is not None,
        "snapshot_features": snapshot if snapshot is not None else {},
    }


def get_safe_mode_status(plugin: Any) -> dict[str, Any]:
    """Return lightweight read-only Safe Mode status without running diagnostic probes."""
    settings = _get_settings(plugin)
    registry = _get_feature_registry(plugin)
    snapshot = _extract_snapshot(settings)

    quarantined_features: list[str] = []
    if registry is not None:
        get_statuses = getattr(registry, "get_statuses", None)
        if callable(get_statuses):
            try:
                raw_statuses = get_statuses()
                if isinstance(raw_statuses, list):
                    quarantined_features = _ordered_unique_features(
                        str(entry["feature_id"])
                        for entry in raw_statuses
                        if isinstance(entry, dict)
                        and entry.get("feature_id") in OPTIONAL_FEATURE_IDS
                        and bool(entry.get("quarantined", False))
                    )
            except Exception:
                quarantined_features = []

    return {
        "ok": True,
        "safe_mode_active": bool(settings.get("safe_mode_active", False)),
        "has_snapshot": snapshot is not None,
        "snapshot_features": snapshot if snapshot is not None else {},
        "quarantined_features": quarantined_features,
    }


async def activate_safe_mode(
    plugin: Any,
    feature_ids: list[str],
    *,
    allow_override: bool = False,
    diagnostics: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Disable confirmed optional subsystems while preserving the pre-Safe-Mode snapshot."""
    if not isinstance(feature_ids, list) or not feature_ids:
        return {"ok": False, "error": "No feature IDs provided."}

    invalid = [
        fid
        for fid in feature_ids
        if not isinstance(fid, str) or fid not in OPTIONAL_FEATURE_IDS
    ]
    if invalid:
        return {
            "ok": False,
            "error": f"Invalid feature ID(s): {', '.join(str(x) for x in invalid)}",
        }

    ordered_ids = _ordered_unique_features(feature_ids)
    # Diagnostics do blocking disk/socket I/O: keep them off the event loop.
    report = diagnostics if diagnostics is not None else await asyncio.to_thread(run_diagnostics, plugin)
    failing_features = report.get("failing_features", []) if isinstance(report, dict) else []

    if not failing_features and not allow_override:
        return {
            "ok": False,
            "blocked": True,
            "reason": "healthy_no_override",
            "failing_features": [],
        }

    settings = _get_settings(plugin)
    if settings.get("safe_mode_snapshot") is None:
        settings["safe_mode_snapshot"] = _build_kill_switch_snapshot(settings)

    settings["safe_mode_active"] = True
    await asyncio.to_thread(_persist_settings, plugin)

    registry = _get_feature_registry(plugin)
    disabled: list[str] = []
    try:
        if registry is not None:  # pragma: no branch -- try body only raises when registry non-None
            for fid in ordered_ids:
                await registry.set_enabled(fid, False)
                disabled.append(fid)
    except Exception as exc:
        # Roll back: re-enable what was disabled, exit Safe Mode, never
        # leave the user stuck with a half-applied snapshot (FEAT-11).
        snapshot_now = _extract_snapshot(settings) or {}
        if registry is not None:  # pragma: no branch -- try body only raises when registry non-None
            for fid in disabled:
                with contextlib.suppress(Exception):
                    await registry.set_enabled(fid, bool(snapshot_now.get(fid, True)))
        settings["safe_mode_snapshot"] = None
        settings["safe_mode_active"] = False
        with contextlib.suppress(Exception):
            await asyncio.to_thread(_persist_settings, plugin)
        return {
            "ok": False,
            "safe_mode_active": False,
            "error": f"Safe Mode activation rolled back: {type(exc).__name__}",
            "disabled_features": [],
            "has_snapshot": False,
            "snapshot_features": {},
        }

    snapshot = _extract_snapshot(settings) or {}
    return {
        "ok": True,
        "safe_mode_active": True,
        "disabled_features": ordered_ids,
        "has_snapshot": True,
        "snapshot_features": dict(snapshot),
    }


async def restore_safe_mode_snapshot(plugin: Any) -> dict[str, Any]:
    """Restore the pre-Safe-Mode snapshot and always exit Safe Mode.

    A failing feature restore is reported but never leaves Safe Mode
    stuck active with its snapshot consumed (FEAT-11).
    """
    settings = _get_settings(plugin)
    snapshot = _extract_snapshot(settings)

    if not snapshot:
        settings["safe_mode_snapshot"] = None
        settings["safe_mode_active"] = False
        await asyncio.to_thread(_persist_settings, plugin)
        return {
            "ok": True,
            "restored": False,
            "restored_features": [],
            "safe_mode_active": False,
        }

    registry = _get_feature_registry(plugin)
    restored_features: list[str] = []
    failed_features: list[str] = []
    try:
        for fid in OPTIONAL_FEATURE_IDS:
            if fid not in snapshot:
                continue
            try:
                if registry is not None:  # pragma: no branch -- try body only raises when registry non-None
                    await registry.set_enabled(fid, bool(snapshot[fid]))
                restored_features.append(fid)
            except Exception:
                failed_features.append(fid)
    finally:
        settings["safe_mode_snapshot"] = None
        settings["safe_mode_active"] = False
        with contextlib.suppress(Exception):
            await asyncio.to_thread(_persist_settings, plugin)

    return {
        "ok": not failed_features,
        "restored": not failed_features,
        "restored_features": restored_features,
        "failed_features": failed_features,
        "safe_mode_active": False,
    }
