"""Unit tests for TaskSupervisor and process-group teardown (RESIL-04)."""

from __future__ import annotations

import asyncio
import os
import subprocess
import sys
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from py_modules.core.process import spawn_deck_subprocess_env
from py_modules.core.supervisor import TaskSupervisor, _send_group_signal, terminate_process_tree


class TestTaskSupervisor(unittest.IsolatedAsyncioTestCase):
    async def test_exception_quarantine_and_bounded_restart_without_cancelling_siblings(self) -> None:
        supervisor = TaskSupervisor()
        await supervisor.start()

        flaky_attempts = 0
        flaky_recovered = asyncio.Event()
        sibling_ticks = 0
        sibling_done = asyncio.Event()

        async def flaky_task() -> None:
            nonlocal flaky_attempts
            flaky_attempts += 1
            if flaky_attempts < 3:
                raise RuntimeError(f"boom #{flaky_attempts}")
            flaky_recovered.set()
            await asyncio.Event().wait()

        async def healthy_sibling() -> None:
            nonlocal sibling_ticks
            for _ in range(5):
                sibling_ticks += 1
                await asyncio.sleep(0)
            sibling_done.set()
            await asyncio.Event().wait()

        with patch("py_modules.core.supervisor.decky.logger") as mock_logger:
            supervisor.spawn("flaky", flaky_task, restart=True, base_backoff_s=0.01, max_backoff_s=0.02)
            supervisor.spawn("sibling", healthy_sibling, restart=False)

            await asyncio.wait_for(flaky_recovered.wait(), timeout=2.0)
            await asyncio.wait_for(sibling_done.wait(), timeout=2.0)

            self.assertEqual(flaky_attempts, 3)
            self.assertEqual(sibling_ticks, 5)
            self.assertGreaterEqual(mock_logger.warning.call_count, 2)

        await supervisor.shutdown(timeout=2.0)
        self.assertEqual(supervisor.tracked_task_names, [])

    async def test_cancelled_error_propagates_and_shutdown_leaves_zero_pending_tasks(self) -> None:
        supervisor = TaskSupervisor()
        await supervisor.start()

        cancelled_observed = False
        started = asyncio.Event()

        async def long_worker() -> None:
            nonlocal cancelled_observed
            started.set()
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                cancelled_observed = True
                raise

        task = supervisor.spawn("worker", long_worker, restart=True, base_backoff_s=0.01)
        self.assertIsNotNone(task)
        await asyncio.wait_for(started.wait(), timeout=1.0)

        await supervisor.shutdown(timeout=2.0)

        self.assertTrue(cancelled_observed)
        self.assertTrue(task.cancelled() or task.done())
        self.assertFalse(supervisor.is_running)
        self.assertEqual(supervisor.tracked_task_names, [])

    async def test_registered_processes_terminated_via_process_tree_on_shutdown(self) -> None:
        supervisor = TaskSupervisor()
        await supervisor.start()

        # 1. Real subprocess that blocks on stdin until terminated/killed
        real_proc = await asyncio.create_subprocess_exec(
            sys.executable,
            "-c",
            "import sys; sys.stdin.read()",
            stdin=asyncio.subprocess.PIPE,
            start_new_session=(os.name == "posix"),
        )
        supervisor.register_process(real_proc)

        # 2. Stubbed stubborn Popen that ignores SIGTERM -> escalates to SIGKILL
        stub_proc = MagicMock(spec=subprocess.Popen)
        stub_proc.pid = 999999
        stub_proc.poll.return_value = None
        stub_proc.returncode = None
        wait_calls = 0
        release_wait = threading.Event()

        def fake_wait() -> int:
            nonlocal wait_calls
            wait_calls += 1
            if wait_calls == 1:
                release_wait.wait(timeout=0.2)
            stub_proc.returncode = -9
            stub_proc.poll.return_value = -9
            return -9

        stub_proc.kill.side_effect = release_wait.set

        stub_proc.wait.side_effect = fake_wait
        supervisor.register_process(stub_proc)
        self.assertEqual(supervisor.tracked_process_count, 2)

        await supervisor.shutdown(timeout=2.0)

        self.assertEqual(supervisor.tracked_process_count, 0)
        self.assertIsNotNone(real_proc.returncode)
        stub_proc.terminate.assert_called_once()

    async def test_terminate_process_tree_escalates_to_sigkill_on_timeout(self) -> None:
        stub_proc = MagicMock(spec=subprocess.Popen)
        stub_proc.pid = 999999
        stub_proc.poll.return_value = None
        stub_proc.returncode = None
        wait_calls = 0
        release_wait = threading.Event()

        def fake_wait() -> int:
            nonlocal wait_calls
            wait_calls += 1
            if wait_calls == 1:
                release_wait.wait(timeout=0.25)
            stub_proc.returncode = -9
            stub_proc.poll.return_value = -9
            return -9

        stub_proc.kill.side_effect = release_wait.set
        stub_proc.wait.side_effect = fake_wait
        await terminate_process_tree(stub_proc, timeout=0.05)
        stub_proc.terminate.assert_called_once()
        stub_proc.kill.assert_called_once()

    async def test_terminate_process_tree_noop_for_none_or_exited(self) -> None:
        await terminate_process_tree(None)
        exited = MagicMock()
        exited.returncode = 0
        await terminate_process_tree(exited)
        exited.terminate.assert_not_called()

    def test_spawn_deck_subprocess_env_strips_ld_library_path(self) -> None:
        with patch.dict(os.environ, {"LD_LIBRARY_PATH": "/tmp/decky-libs"}, clear=False):
            env = spawn_deck_subprocess_env({"CUSTOM_KEY": "ok"})
        self.assertNotIn("LD_LIBRARY_PATH", env)
        self.assertEqual(env["CUSTOM_KEY"], "ok")

    def test_send_group_signal_logs_getpgid_and_killpg_failures(self) -> None:
        proc = SimpleNamespace(pid=12345)
        with (
            patch("py_modules.core.supervisor.os.getpgid", side_effect=ProcessLookupError("no such process")),
            patch("py_modules.core.supervisor.decky.logger.debug") as mock_debug,
        ):
            self.assertFalse(_send_group_signal(proc, 15))
            mock_debug.assert_called_once()
            args = mock_debug.call_args[0]
            self.assertEqual(args[1], 15)
            self.assertEqual(args[2], 12345)
            self.assertIsInstance(args[3], ProcessLookupError)

        with (
            patch("py_modules.core.supervisor.os.getpgid", return_value=12345),
            patch("py_modules.core.supervisor.os.killpg", side_effect=PermissionError("denied")),
            patch("py_modules.core.supervisor.decky.logger.debug") as mock_debug,
        ):
            self.assertFalse(_send_group_signal(proc, 9))
            mock_debug.assert_called_once()
            args = mock_debug.call_args[0]
            self.assertEqual(args[1], 9)
            self.assertEqual(args[2], 12345)
            self.assertIsInstance(args[3], PermissionError)


if __name__ == "__main__":
    unittest.main()
