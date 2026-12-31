"""Unit tests for TaskSupervisor integration, AppContext.supervisor, and spawn_supervised."""

from __future__ import annotations

import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from py_modules.core.app_context import AppContext
from py_modules.core.supervisor import (
    TaskSupervisor,
    _resolve_supervisor,
    register_supervised_process,
    spawn_supervised,
    unregister_supervised_process,
)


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

    def test_resolve_supervisor_checks_plugin_and_underscore_plugin(self) -> None:
        sup_under = TaskSupervisor()
        sub_under = SimpleNamespace(_plugin=SimpleNamespace(_supervisor=sup_under))
        self.assertIs(_resolve_supervisor(sub_under), sup_under)

        sup_public = TaskSupervisor()
        sub_public = SimpleNamespace(plugin=SimpleNamespace(_supervisor=sup_public))
        self.assertIs(_resolve_supervisor(sub_public), sup_public)

        sup_public_ctx = TaskSupervisor()
        sub_public_ctx = SimpleNamespace(plugin=SimpleNamespace(_ctx=SimpleNamespace(supervisor=sup_public_ctx)))
        self.assertIs(_resolve_supervisor(sub_public_ctx), sup_public_ctx)

        self.assertIsNone(_resolve_supervisor(SimpleNamespace(plugin=SimpleNamespace())))

    def test_register_and_unregister_supervised_process_helpers(self) -> None:
        sup = TaskSupervisor()
        subsystem = SimpleNamespace(plugin=SimpleNamespace(_supervisor=sup))
        proc = SimpleNamespace(pid=4242)

        returned = register_supervised_process(subsystem, proc)
        self.assertIs(returned, proc)
        self.assertEqual(sup.tracked_process_count, 1)

        unregister_supervised_process(subsystem, proc)
        self.assertEqual(sup.tracked_process_count, 0)

        # Safe no-op when no supervisor or proc is None
        standalone_proc = SimpleNamespace(pid=5151)
        self.assertIs(register_supervised_process(SimpleNamespace(), standalone_proc), standalone_proc)
        unregister_supervised_process(SimpleNamespace(), standalone_proc)
        self.assertIsNone(register_supervised_process(subsystem, None))
        unregister_supervised_process(subsystem, None)


if __name__ == "__main__":
    unittest.main()
