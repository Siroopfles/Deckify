"""Shared async utility helpers for Deckify backend modules."""

import inspect
from typing import Any


async def _maybe_await(val: Any) -> Any:
    """Await ``val`` if it is awaitable, otherwise return it directly."""
    if inspect.isawaitable(val):
        return await val
    return val


maybe_await = _maybe_await

__all__ = ["_maybe_await", "maybe_await"]
