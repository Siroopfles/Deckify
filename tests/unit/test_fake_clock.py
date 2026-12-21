"""Unit tests for the shared FakeClock fixture and context manager (TEST-10)."""

from __future__ import annotations

import asyncio
import time

import pytest

from conftest import FakeClock


def test_fake_clock_fixture_advances_time_and_monotonic(fake_clock: FakeClock) -> None:
    t0 = time.time()
    m0 = time.monotonic()
    fake_clock.advance(12.5)
    assert time.time() == pytest.approx(t0 + 12.5)
    assert time.monotonic() == pytest.approx(m0 + 12.5)


def test_fake_clock_time_sleep_records_and_advances(fake_clock: FakeClock) -> None:
    m0 = time.monotonic()
    patched_sleep = getattr(time, "sleep")
    patched_sleep(3.25)
    assert fake_clock.sleeps == [3.25]
    assert time.monotonic() == pytest.approx(m0 + 3.25)


@pytest.mark.asyncio
async def test_fake_clock_asyncio_sleep_waits_for_advance(fake_clock: FakeClock) -> None:
    done = False
    patched_async_sleep = getattr(asyncio, "sleep")

    async def waiter() -> None:
        nonlocal done
        await patched_async_sleep(5.0)
        done = True

    task = asyncio.create_task(waiter())
    await asyncio.sleep(0)
    assert not done

    fake_clock.advance(4.9)
    await asyncio.sleep(0)
    assert not done

    fake_clock.advance(0.1)
    await task
    assert done
    assert 5.0 in fake_clock.sleeps


@pytest.mark.asyncio
async def test_fake_clock_context_manager_auto_advance() -> None:
    with FakeClock(start_time=100.0, start_monotonic=10.0, auto_advance=True) as clock:
        assert time.time() == 100.0
        assert time.monotonic() == 10.0
        patched_async_sleep = getattr(asyncio, "sleep")
        await patched_async_sleep(2.5)
        assert clock.sleeps == [2.5]
        assert time.time() == 102.5
        assert time.monotonic() == 12.5


@pytest.mark.asyncio
async def test_fake_clock_context_manager_cancels_pending_waiters_on_exit() -> None:
    loop = asyncio.get_running_loop()
    with FakeClock(auto_advance=False) as clock:
        patched_async_sleep = getattr(asyncio, "sleep")
        task = loop.create_task(patched_async_sleep(60.0))
        await asyncio.sleep(0)
        assert not task.done()
        assert 60.0 in clock.sleeps
    await asyncio.sleep(0)
    assert task.cancelled()
