"""Shared pytest fixtures for Deckify test isolation.

Prevents import-order leakage of stubbed ``decky`` modules across unit,
contract, and E2E suites (AUDIT-03).
"""

from __future__ import annotations

import os
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

_MISSING = object()

# Repo root on sys.path so unit tests can `import main` directly (the
# decky stub below is installed before any test module imports it).
# This replaces the old pattern of importing `main` through
# test_token_refresh, which only resolved during full-suite collection
# and broke per-file runs with ModuleNotFoundError.
_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

# Ensure a stub ``decky`` module exists before any unit test imports
# ``py_modules.core.decky_shim`` so ``main.decky`` and ``decky_shim.decky``
# share the same object regardless of pytest collection order.
if "decky" not in sys.modules:
    sys.modules["decky"] = SimpleNamespace(
        DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_LOG_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_VERSION="0.8.0-test",
        logger=MagicMock(),
        emit=AsyncMock(),
    )


@pytest.fixture(autouse=True)
def _isolate_decky_shim():
    """Snapshot and restore ``sys.modules['decky']``, ``main.decky``, and ``decky_shim.decky``."""
    prev_decky = sys.modules.get("decky", _MISSING)
    main_mod = sys.modules.get("main")
    prev_main_decky = (
        getattr(main_mod, "decky", _MISSING) if main_mod is not None else _MISSING
    )
    shim_mod = sys.modules.get("py_modules.core.decky_shim")
    prev_shim_decky = (
        getattr(shim_mod, "decky", _MISSING) if shim_mod is not None else _MISSING
    )
    try:
        yield
    finally:
        if prev_decky is _MISSING:
            sys.modules.pop("decky", None)
        else:
            sys.modules["decky"] = prev_decky

        current_main = sys.modules.get("main")
        if main_mod is not None and current_main is main_mod:
            if prev_main_decky is _MISSING:
                if hasattr(main_mod, "decky"):
                    delattr(main_mod, "decky")
            else:
                main_mod.decky = prev_main_decky

        current_shim = sys.modules.get("py_modules.core.decky_shim")
        if shim_mod is not None and current_shim is shim_mod:
            if prev_shim_decky is _MISSING:
                if hasattr(shim_mod, "decky"):
                    delattr(shim_mod, "decky")
            else:
                shim_mod.decky = prev_shim_decky
