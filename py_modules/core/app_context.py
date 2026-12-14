"""Explicit Dependency Injection container replacing legacy global module lookups."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
import sys
from typing import Any

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec_impl


@dataclass
class AppContext:
    """Explicit dependency container passed from Plugin composition root to subsystems.

    Standard ``services`` keys registered at startup:
    - ``storage``: Unified SQLite WAL ``StorageService`` instance.
    - ``playback_fsm``: Backend-authoritative ``PlaybackStateMachine`` instance.
    - ``deprecations``: Session-deduplicated ``DeprecationRegistry`` instance.
    - ``sleep_timer``: ``SleepTimerManager`` instance.
    """

    settings: dict[str, Any] = field(default_factory=dict)
    save_settings: Callable[[dict[str, Any]], None] | None = None
    exec_fn: Callable[..., Awaitable[Any]] = _exec_impl
    logger: Any = field(default_factory=lambda: decky.logger)
    emit: Callable[..., Awaitable[Any]] = field(default_factory=lambda: decky.emit)
    feature_registry: Any = None
    services: dict[str, Any] = field(default_factory=dict)
    plugin: Any = None

    @property
    def storage(self) -> Any:
        """Convenience accessor for the registered StorageService."""
        return self.services.get("storage")

    @property
    def playback_fsm(self) -> Any:
        """Convenience accessor for the registered PlaybackStateMachine."""
        return self.services.get("playback_fsm")

    @property
    def deprecations(self) -> Any:
        """Convenience accessor for the registered DeprecationRegistry."""
        return self.services.get("deprecations")

    @property
    def supervisor(self) -> Any:
        """Convenience accessor for the registered TaskSupervisor."""
        sup = self.services.get("supervisor")
        if sup is not None:
            return sup
        return getattr(self.plugin, "_supervisor", None) if self.plugin is not None else None

    def get_service(self, name: str, default: Any = None) -> Any:
        """Retrieve a registered domain or feature service by name."""
        return self.services.get(name, default)

    def persist_settings(self) -> None:
        """Persist current settings dict via the injected save_settings callback."""
        if callable(self.save_settings):
            self.save_settings(self.settings)


def resolve_plugin_ctx(plugin_or_ctx: Any) -> tuple[Any, AppContext | None]:
    """Accept either a Plugin instance or an AppContext and return (plugin, ctx)."""
    if isinstance(plugin_or_ctx, AppContext):
        return plugin_or_ctx.plugin, plugin_or_ctx
    return plugin_or_ctx, getattr(plugin_or_ctx, "_ctx", None)


def resolve_dep(name: str, default: Any, plugin_or_ctx: Any = None) -> Any:
    """Resolve a runtime dependency via AppContext DI first, then legacy main module fallback.

    Checks (in order):
    1. ``ctx.services[name]`` or attribute ``name`` on ``ctx`` (when available)
    2. Legacy ``sys.modules.get("main")`` attribute ``name`` (supports existing unit test mocks)
    3. ``default``
    """
    if plugin_or_ctx is not None:
        _, ctx = resolve_plugin_ctx(plugin_or_ctx)
        if ctx is not None:
            if name in ctx.services:
                return ctx.services[name]
            if hasattr(ctx, name):
                val = getattr(ctx, name)
                if val is not None:
                    return val
    mod = sys.modules.get("main")
    if mod is not None and hasattr(mod, name):
        return getattr(mod, name)
    return default


def is_feature_enabled(ctx: AppContext | None, feature_id: str) -> bool:
    """Return True unless an attached FeatureRegistry explicitly disables/quarantines feature_id."""
    reg = getattr(ctx, "feature_registry", None) if ctx is not None else None
    if reg is None:
        return True
    try:
        return bool(reg.is_enabled(feature_id))
    except Exception:
        return True

