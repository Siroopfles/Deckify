"""Explicit Dependency Injection container replacing legacy global module lookups."""

from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec_impl


@dataclass
class AppContext:
    """Explicit dependency container passed from Plugin composition root to subsystems."""

    settings: dict[str, Any] = field(default_factory=dict)
    save_settings: Callable[[dict[str, Any]], None] | None = None
    exec_fn: Callable[..., Awaitable[Any]] = _exec_impl
    logger: Any = field(default_factory=lambda: decky.logger)
    emit: Callable[..., Awaitable[Any]] = field(default_factory=lambda: decky.emit)
    feature_registry: Any = None
    services: dict[str, Any] = field(default_factory=dict)
    plugin: Any = None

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


def is_feature_enabled(ctx: AppContext | None, feature_id: str) -> bool:
    """Return True unless an attached FeatureRegistry explicitly disables/quarantines feature_id."""
    reg = getattr(ctx, "feature_registry", None) if ctx is not None else None
    if reg is None:
        return True
    try:
        return bool(reg.is_enabled(feature_id))
    except Exception:
        return True

