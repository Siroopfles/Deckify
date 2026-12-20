"""Runtime kill-switch registry and fail-open session quarantine for optional subsystems."""

import asyncio
import contextlib
import inspect
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from py_modules.contracts.features import (
    FEATURE_LABELS,
    OPTIONAL_FEATURE_IDS,
    FeatureStatus,
)
from py_modules.core.app_context import AppContext
from py_modules.core.decky_shim import decky
from py_modules.core.supervisor import spawn_supervised


@dataclass
class FeatureEntry:
    """Registered optional subsystem lifecycle hooks and runtime state."""

    feature_id: str
    label: str
    start_fn: Callable[[], Any] | None = None
    stop_fn: Callable[[], Any] | None = None
    running: bool = False
    quarantined: bool = False
    last_error: str | None = None
    notified_fault: bool = False


class FeatureRegistry:
    """Manages optional subsystem kill-switches, live start/stop, and session quarantine."""

    def __init__(self, ctx: AppContext) -> None:
        self._ctx = ctx
        self._entries: dict[str, FeatureEntry] = {
            fid: FeatureEntry(feature_id=fid, label=FEATURE_LABELS[fid])
            for fid in OPTIONAL_FEATURE_IDS
        }

    def register(
        self,
        feature_id: str,
        start_fn: Callable[[], Any] | None = None,
        stop_fn: Callable[[], Any] | None = None,
    ) -> None:
        """Register lifecycle start/stop hooks for a known optional subsystem."""
        if feature_id not in OPTIONAL_FEATURE_IDS:
            raise ValueError(f"Unknown feature_id: {feature_id}")
        entry = self._entries[feature_id]
        entry.start_fn = start_fn
        entry.stop_fn = stop_fn

    def is_enabled(self, feature_id: str) -> bool:
        """Return True iff feature_id is known, enabled in settings, and not quarantined."""
        if feature_id not in OPTIONAL_FEATURE_IDS:
            return False
        entry = self._entries[feature_id]
        if entry.quarantined:
            return False
        switches = self._ctx.settings.get("feature_kill_switches")
        if not isinstance(switches, dict):
            return True
        val = switches.get(feature_id, True)
        return bool(val) if isinstance(val, bool) else True

    async def _invoke_hook(self, fn: Callable[[], Any]) -> Any:
        res = fn()
        if inspect.isawaitable(res):
            return await res
        return res

    async def _emit_fault(self, feature_id: str, error_text: str) -> None:
        entry = self._entries[feature_id]
        if entry.notified_fault:
            return
        entry.notified_fault = True
        try:
            res = self._ctx.emit(
                "feature_quarantined",
                {
                    "feature_id": feature_id,
                    "label": entry.label,
                    "last_error": error_text,
                },
            )
            if inspect.isawaitable(res):
                await res
        except Exception as _exc:
            decky.logger.debug(f'[feature_registry:91] suppressed error: {_exc}')

    def _mark_quarantined(self, feature_id: str, exc: BaseException) -> str:
        entry = self._entries[feature_id]
        error_text = str(exc).strip() or exc.__class__.__name__
        entry.quarantined = True
        entry.running = False
        entry.last_error = error_text
        with contextlib.suppress(Exception):
            self._ctx.logger.error(
                "Feature '%s' quarantined for session due to error: %s",
                feature_id,
                error_text,
            )
        return error_text

    async def _quarantine_async(self, feature_id: str, exc: BaseException) -> None:
        error_text = self._mark_quarantined(feature_id, exc)
        await self._emit_fault(feature_id, error_text)

    def _quarantine_sync(self, feature_id: str, exc: BaseException) -> None:
        error_text = self._mark_quarantined(feature_id, exc)
        entry = self._entries[feature_id]
        if not entry.notified_fault:
            try:
                loop = asyncio.get_running_loop()
                spawn_supervised(
                    self._ctx,
                    f"feature_fault:{feature_id}",
                    lambda: self._emit_fault(feature_id, error_text),
                    loop=loop,
                )
            except RuntimeError:
                entry.notified_fault = True

    async def start_all(self) -> None:
        """Start all enabled, non-quarantined subsystems in isolated try/except boundaries."""
        for fid in OPTIONAL_FEATURE_IDS:
            entry = self._entries[fid]
            if not self.is_enabled(fid):
                continue
            if entry.start_fn is None or entry.running:
                continue
            try:
                await self._invoke_hook(entry.start_fn)
                entry.running = True
            except Exception as e:
                await self._quarantine_async(fid, e)

    async def stop_all(self) -> None:
        """Stop all running subsystems in reverse registration order."""
        for fid in reversed(OPTIONAL_FEATURE_IDS):
            entry = self._entries[fid]
            if not entry.running:
                continue
            if entry.stop_fn is not None:
                try:
                    await self._invoke_hook(entry.stop_fn)
                except Exception as e:
                    with contextlib.suppress(Exception):
                        self._ctx.logger.error("Error stopping feature '%s': %s", fid, e)
            entry.running = False

    async def set_enabled(self, feature_id: str, enabled: bool) -> dict[str, Any]:
        """Toggle a subsystem kill-switch live at runtime and persist to settings."""
        if feature_id not in OPTIONAL_FEATURE_IDS:
            return {"ok": False, "error": f"Unknown feature: {feature_id}"}

        enabled_bool = bool(enabled)
        switches = self._ctx.settings.get("feature_kill_switches")
        switches = {fid: True for fid in OPTIONAL_FEATURE_IDS} if not isinstance(switches, dict) else dict(switches)
        for fid in OPTIONAL_FEATURE_IDS:
            if fid not in switches or not isinstance(switches[fid], bool):
                switches[fid] = True
        switches[feature_id] = enabled_bool
        self._ctx.settings["feature_kill_switches"] = switches

        try:
            self._ctx.persist_settings()
        except Exception as e:
            with contextlib.suppress(Exception):
                self._ctx.logger.error("Failed to persist feature_kill_switches: %s", e)
            return {"ok": False, "error": str(e)}

        entry = self._entries[feature_id]
        if enabled_bool:
            if not entry.quarantined and entry.start_fn is not None and not entry.running:
                try:
                    await self._invoke_hook(entry.start_fn)
                    entry.running = True
                except Exception as e:
                    await self._quarantine_async(feature_id, e)
        else:
            if entry.stop_fn is not None and entry.running:
                try:
                    await self._invoke_hook(entry.stop_fn)
                    entry.running = False
                except Exception as e:
                    await self._quarantine_async(feature_id, e)
            else:
                entry.running = False

        return {
            "ok": True,
            "feature": self._build_status(feature_id).to_dict(),
            "statuses": self.get_statuses(),
        }

    def run_guarded(
        self,
        feature_id: str,
        fn: Callable[..., Any],
        *args: Any,
        default: Any = None,
        **kwargs: Any,
    ) -> Any:
        """Execute a synchronous feature callback inside a fail-open quarantine boundary."""
        if not self.is_enabled(feature_id):
            return default
        try:
            return fn(*args, **kwargs)
        except Exception as e:
            self._quarantine_sync(feature_id, e)
            return default

    async def run_guarded_async(
        self,
        feature_id: str,
        fn: Callable[..., Any],
        *args: Any,
        default: Any = None,
        **kwargs: Any,
    ) -> Any:
        """Execute an async feature callback inside a fail-open quarantine boundary."""
        if not self.is_enabled(feature_id):
            return default
        try:
            res = fn(*args, **kwargs)
            if inspect.isawaitable(res):
                return await res
            return res
        except Exception as e:
            await self._quarantine_async(feature_id, e)
            return default

    def _build_status(self, feature_id: str) -> FeatureStatus:
        entry = self._entries[feature_id]
        return FeatureStatus(
            feature_id=entry.feature_id,
            label=entry.label,
            enabled=self.is_enabled(feature_id),
            running=entry.running,
            quarantined=entry.quarantined,
            last_error=entry.last_error,
        )

    def get_statuses(self) -> list[dict[str, Any]]:
        """Return ordered status dicts for all 12 registered optional subsystems."""
        return [self._build_status(fid).to_dict() for fid in OPTIONAL_FEATURE_IDS]
