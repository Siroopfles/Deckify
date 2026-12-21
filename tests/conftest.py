"""Shared pytest fixtures for Deckify test isolation.

Prevents import-order leakage of stubbed ``decky`` modules across unit,
contract, and E2E suites (AUDIT-03).
"""

from __future__ import annotations

import asyncio
import os
import sys
import tempfile
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

_MISSING = object()
_REAL_ASYNCIO_SLEEP = asyncio.sleep


class FakeClock:
    """Deterministic fake clock for ``time.time``, ``time.monotonic``, ``time.sleep``, and ``asyncio.sleep``.

    Can be used as a pytest fixture (``fake_clock``) or as a context manager inside
    ``unittest.IsolatedAsyncioTestCase`` tests::

        with FakeClock() as clock:
            await clock.sleep(10)
            clock.advance(5)
    """

    def __init__(
        self,
        *,
        start_time: float = 1_700_000_000.0,
        start_monotonic: float = 100.0,
        auto_advance: bool = True,
    ) -> None:
        self.now = float(start_time)
        self.mono = float(start_monotonic)
        self.auto_advance = auto_advance
        self.sleeps: list[float] = []
        self._waiters: list[tuple[float, asyncio.Future[None]]] = []
        self._patches: list[object] = []

    def time(self) -> float:
        return self.now

    def monotonic(self) -> float:
        return self.mono

    def time_sleep(self, delay: float) -> None:
        delta = max(0.0, float(delay))
        self.sleeps.append(delta)
        self.advance(delta)

    async def sleep(self, delay: float) -> None:
        delta = max(0.0, float(delay))
        self.sleeps.append(delta)
        if delta == 0.0:
            await _REAL_ASYNCIO_SLEEP(0)
            return
        if self.auto_advance:
            self.advance(delta)
            await _REAL_ASYNCIO_SLEEP(0)
            return
        loop = asyncio.get_running_loop()
        fut: asyncio.Future[None] = loop.create_future()
        deadline = self.mono + delta
        self._waiters.append((deadline, fut))
        try:
            await fut
        finally:
            self._waiters = [(d, f) for d, f in self._waiters if f is not fut]

    def advance(self, seconds: float) -> None:
        delta = max(0.0, float(seconds))
        self.now += delta
        self.mono += delta
        if not self._waiters:
            return
        remaining: list[tuple[float, asyncio.Future[None]]] = []
        for deadline, fut in self._waiters:
            if deadline <= self.mono:
                if not fut.done():
                    fut.set_result(None)
            else:
                remaining.append((deadline, fut))
        self._waiters = remaining

    def clock_gettime(self, clk_id: int) -> float:
        return self.mono

    def __enter__(self) -> FakeClock:
        self._patches = [
            patch.object(time, "time", side_effect=self.time),
            patch.object(time, "monotonic", side_effect=self.monotonic),
            patch.object(time, "sleep", side_effect=self.time_sleep),
            patch.object(asyncio, "sleep", side_effect=self.sleep),
        ]
        if hasattr(time, "clock_gettime"):
            self._patches.append(patch.object(time, "clock_gettime", side_effect=self.clock_gettime))
        for p in self._patches:
            p.start()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        for p in reversed(self._patches):
            p.stop()
        self._patches.clear()
        for _, fut in self._waiters:
            if not fut.done():
                fut.cancel()
        self._waiters.clear()


@pytest.fixture
def fake_clock(monkeypatch: pytest.MonkeyPatch) -> FakeClock:
    """Provide a manually advanceable FakeClock patching time & asyncio.sleep."""
    clock = FakeClock(auto_advance=False)
    monkeypatch.setattr(time, "time", clock.time)
    monkeypatch.setattr(time, "monotonic", clock.monotonic)
    monkeypatch.setattr(time, "sleep", clock.time_sleep)
    monkeypatch.setattr(asyncio, "sleep", clock.sleep)
    return clock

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
