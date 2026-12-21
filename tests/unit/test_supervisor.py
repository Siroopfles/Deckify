"""Unit tests for TaskSupervisor integration, AppContext.supervisor, and spawn_supervised."""

from __future__ import annotations

import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from py_modules.core.app_context import AppContext
from py_modules.core.supervisor import TaskSupervisor, spawn_supervised


class TestSupervisorIntegration(unittest.IsolatedAsyncioTestCase):
    def test_app_context_supervisor_resolution(self) -> None:
        empty_ctx = AppContext()
        self.assertIsNone(empty_ctx.supervisor)

        sup_from_plugin = TaskSupervisor()
        plugin_ctx = AppContext(plugin=SimpleNamespace(_supervisor=sup_from_plugin))
        self.assertIs(plugin_ctx.supervisor, sup_from_plugin)

        sup_from_service = TaskSupervisor()
        svc_ctx = AppContext(
            plugin=SimpleNamespace(_supervisor=sup_from_plugin),
            services={"supervisor": sup_from_service},
        )
        self.assertIs(svc_ctx.supervisor, sup_from_service)

    async def test_spawn_supervised_tracks_and_cancels_on_shutdown(self) -> None:
        sup = TaskSupervisor()
        await sup.start()
        ctx = AppContext(services={"supervisor": sup})
        started = asyncio.Event()
        cancelled = asyncio.Event()

        async def _worker() -> None:
            started.set()
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                cancelled.set()
                raise

        task = spawn_supervised(ctx, "long_worker", _worker)
        self.assertIsNotNone(task)
        await asyncio.wait_for(started.wait(), timeout=2.0)
        self.assertIn("long_worker", sup.tracked_task_names)

        await sup.shutdown(timeout=2.0)
        self.assertTrue(cancelled.is_set())
        self.assertEqual(sup.tracked_task_names, [])

    async def test_spawn_supervised_isolates_and_logs_exceptions(self) -> None:
        sup = TaskSupervisor()
        await sup.start()
        plugin = SimpleNamespace(_supervisor=sup)
        sibling_finished = asyncio.Event()

        async def _boom() -> None:
            raise RuntimeError("boom in supervised task")

        async def _healthy() -> None:
            await asyncio.sleep(0)
            sibling_finished.set()

        with patch("py_modules.core.supervisor.decky.logger.warning") as mock_warn:
            bad_task = spawn_supervised(plugin, "failing_worker", _boom)
            good_task = spawn_supervised(plugin, "healthy_worker", _healthy)
            self.assertIsNotNone(bad_task)
            self.assertIsNotNone(good_task)
            await asyncio.wait_for(sibling_finished.wait(), timeout=2.0)
            await bad_task

        self.assertTrue(mock_warn.called)
        await sup.shutdown(timeout=2.0)

    async def test_spawn_supervised_resolves_through_subsystem_plugin(self) -> None:
        sup = TaskSupervisor()
        await sup.start()
        done = asyncio.Event()
        subsystem = SimpleNamespace(_plugin=SimpleNamespace(_supervisor=sup))

        async def _job() -> None:
            done.set()

        task = spawn_supervised(subsystem, "sub_job", _job)
        await asyncio.wait_for(done.wait(), timeout=2.0)
        self.assertTrue(done.is_set())
        self.assertIsNotNone(task)
        await sup.shutdown(timeout=2.0)

    async def test_spawn_supervised_fallback_without_supervisor(self) -> None:
        done = asyncio.Event()

        async def _standalone() -> None:
            done.set()

        task = spawn_supervised(SimpleNamespace(), "standalone_job", _standalone)
        self.assertIsNotNone(task)
        await asyncio.wait_for(done.wait(), timeout=2.0)


if __name__ == "__main__":
    unittest.main()
