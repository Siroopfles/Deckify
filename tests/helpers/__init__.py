"""Shared test helper utilities (NOT a pytest test module).

Centralizes reusable fake/stub factories so test modules import only
production code and ``tests.helpers``, never other ``test_*`` modules (TEST-12).
Note: ``sys.modules['decky']`` installation lives exclusively in
``tests/conftest.py``.
"""

from __future__ import annotations

import tempfile
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock


def make_decky_stub(**overrides) -> SimpleNamespace:
    """Return a fresh Decky-compatible stub namespace without mutating ``sys.modules``."""
    defaults = {
        "DECKY_PLUGIN_SETTINGS_DIR": tempfile.gettempdir(),
        "DECKY_PLUGIN_DIR": tempfile.gettempdir(),
        "DECKY_PLUGIN_RUNTIME_DIR": tempfile.gettempdir(),
        "DECKY_PLUGIN_LOG_DIR": tempfile.gettempdir(),
        "DECKY_PLUGIN_VERSION": "0.8.0-test",
        "logger": MagicMock(),
        "emit": AsyncMock(),
    }
    defaults.update(overrides)
    return SimpleNamespace(**defaults)
