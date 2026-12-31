"""TaskGroup-backed async task supervision and process-group teardown (RESIL-04)."""

from __future__ import annotations

import asyncio
import contextlib
import inspect
import os
import signal
import subprocess  # nosec B404 - used for TimeoutExpired exception handling
from collections.abc import Callable, Coroutine
from typing import Any

from py_modules.core.decky_shim import decky


def _is_process_exited(proc: Any) -> bool:
    """Return True if a subprocess.Popen or asyncio.subprocess.Process has already exited."""
    if proc is None:
        return True
    rc = getattr(proc, "returncode", None)
    if rc is not None:
        return True
    poll_fn = getattr(proc, "poll", None)
    if callable(poll_fn):
        return poll_fn() is not None
    return False


def _send_group_signal(proc: Any, sig: int) -> bool:
    """Send signal to the child's process group on POSIX when it is a session/group leader."""
    if os.name != "posix" or not hasattr(os, "killpg") or not hasattr(os, "getpgid"):
        return False
    pid = getattr(proc, "pid", None)
    if not isinstance(pid, int) or pid <= 0:
        return False
    try:
        pgid = os.getpgid(pid)
        if pgid == pid:
            os.killpg(pgid, sig)
            return True
    except (ProcessLookupError, PermissionError, OSError) as exc:
        decky.logger.debug(
            "Failed to send group signal %s to pid %s: %s",
            sig,
            pid,
            exc,
        )
    return False


async def _wait_process(proc: Any, timeout: float) -> None:
    """Await process exit for both asyncio.subprocess.Process and subprocess.Popen."""
    wait_fn = getattr(proc, "wait", None)
    if not callable(wait_fn):
        return
    if inspect.iscoroutinefunction(wait_fn):
        await asyncio.wait_for(wait_fn(), timeout=timeout)
        return
    loop = asyncio.get_running_loop()
    await asyncio.wait_for(loop.run_in_executor(None, wait_fn), timeout=timeout)


async def terminate_process_tree(proc: Any, timeout: float = 3.0) -> None:
    """Terminate a child process and its process group (SIGTERM -> wait -> SIGKILL)."""
    if _is_process_exited(proc):
        return

    sigterm = getattr(signal, "SIGTERM", 15)
    sigkill = getattr(signal, "SIGKILL", sigterm)

    sent_group = _send_group_signal(proc, sigterm)
    if not sent_group:
        term_fn = getattr(proc, "terminate", None)
        if callable(term_fn):
            with contextlib.suppress(ProcessLookupError, OSError):
                term_fn()

    try:
        await _wait_process(proc, timeout)
        return
    except (TimeoutError, subprocess.TimeoutExpired):
        pass

    sent_kill_group = _send_group_signal(proc, sigkill)
    if not sent_kill_group:
        kill_fn = getattr(proc, "kill", None)
        if callable(kill_fn):
            with contextlib.suppress(ProcessLookupError, OSError):
                kill_fn()

    with contextlib.suppress(asyncio.TimeoutError, TimeoutError, ProcessLookupError, OSError):
        await _wait_process(proc, min(timeout, 2.0))


class TaskSupervisor:
    """Supervises background asyncio tasks via asyncio.TaskGroup and tracks child processes."""

    def __init__(self) -> None:
        self._tg: asyncio.TaskGroup | None = None
        self._runner_task: asyncio.Task[Any] | None = None
        self._stop_event: asyncio.Event | None = None
        self._ready_event: asyncio.Event | None = None
        self._running: bool = False
        self._shutting_down: bool = False
        self._tasks: dict[str, asyncio.Task[Any]] = {}
        self._processes: dict[int, Any] = {}
        self._pending: list[tuple[str, Callable[[], Coroutine[Any, Any, Any]], bool, float, float]] = []

    @property
    def is_running(self) -> bool:
        return self._running

    @property
    def tracked_task_names(self) -> list[str]:
        return [name for name, task in self._tasks.items() if not task.done()]

    @property
    def tracked_process_count(self) -> int:
        return len(self._processes)

    async def start(self) -> None:
        """Start the underlying asyncio.TaskGroup runner."""
        if self._running and self._runner_task is not None and not self._runner_task.done():
            return
        self._shutting_down = False
        self._stop_event = asyncio.Event()
        self._ready_event = asyncio.Event()
        self._running = True
        self._runner_task = asyncio.create_task(self._run_group(), name="TaskSupervisor:runner")
        await self._ready_event.wait()

    async def _run_group(self) -> None:
        if self._stop_event is None or self._ready_event is None:
            raise RuntimeError("TaskSupervisor events must be initialized before _run_group")
        try:
            async with asyncio.TaskGroup() as tg:
                self._tg = tg
                for args in self._pending:
                    self._schedule_in_group(*args)
                self._pending.clear()
                self._ready_event.set()
                await self._stop_event.wait()
        finally:
            self._tg = None
            self._running = False
            self._ready_event.set()

    def _schedule_in_group(
        self,
        name: str,
        coro_factory: Callable[[], Coroutine[Any, Any, Any]],
        restart: bool,
        base_backoff_s: float,
        max_backoff_s: float,
    ) -> asyncio.Task[Any]:
        if self._tg is None:
            raise RuntimeError("TaskSupervisor TaskGroup is not active")
        existing = self._tasks.get(name)
        if existing is not None and not existing.done():
            existing.cancel()

        async def _quarantined_runner() -> Any:
            attempt = 0
            while not self._shutting_down:
                try:
                    coro = coro_factory() if callable(coro_factory) else coro_factory
                    return await coro
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    attempt += 1
                    decky.logger.warning(
                        "Supervised task %r raised unhandled %s (attempt %d): %s",
                        name,
                        type(exc).__name__,
                        attempt,
                        exc,
                    )
                    if not restart or self._shutting_down:
                        return None
                    delay = min(max_backoff_s, base_backoff_s * (2 ** min(attempt - 1, 10)))
                    await asyncio.sleep(delay)
            return None

        task = self._tg.create_task(_quarantined_runner(), name=name)
        self._tasks[name] = task

        def _cleanup(done_task: asyncio.Task[Any]) -> None:
            if self._tasks.get(name) is done_task:
                self._tasks.pop(name, None)

        task.add_done_callback(_cleanup)
        return task

    def spawn(
        self,
        name: str,
        coro_factory: Callable[[], Coroutine[Any, Any, Any]],
        *,
        restart: bool = False,
        base_backoff_s: float = 1.0,
        max_backoff_s: float = 30.0,
    ) -> asyncio.Task[Any] | None:
        """Spawn a quarantined task inside the TaskGroup."""
        if self._shutting_down:
            return None
        if self._tg is not None:
            return self._schedule_in_group(name, coro_factory, restart, base_backoff_s, max_backoff_s)
        self._pending.append((name, coro_factory, restart, base_backoff_s, max_backoff_s))
        return None

    def cancel_task(self, name: str) -> bool:
        """Cancel a named supervised task if active."""
        task = self._tasks.pop(name, None)
        if task is not None and not task.done():
            task.cancel()
            return True
        return False

    def register_process(self, proc: Any) -> Any:
        """Track a child process for guaranteed process-group cleanup on shutdown."""
        if proc is not None:
            self._processes[id(proc)] = proc
        return proc

    def unregister_process(self, proc: Any) -> None:
        """Remove a child process from tracking."""
        if proc is not None:
            self._processes.pop(id(proc), None)

    async def shutdown(self, timeout: float = 5.0) -> None:
        """Cancel all supervised tasks, terminate registered processes, and await TaskGroup exit."""
        self._shutting_down = True
        self._running = False
        self._pending.clear()

        for task in list(self._tasks.values()):
            if not task.done():
                task.cancel()

        procs = list(self._processes.values())
        self._processes.clear()
        if procs:
            proc_timeout = min(timeout, 3.0)
            await asyncio.gather(
                *(terminate_process_tree(p, timeout=proc_timeout) for p in procs),
                return_exceptions=True,
            )

        if self._stop_event is not None:
            self._stop_event.set()

        runner = self._runner_task
        if runner is not None and not runner.done():
            try:
                await asyncio.wait_for(runner, timeout=timeout)
            except TimeoutError:
                runner.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await runner

        self._tasks.clear()
        self._tg = None
        self._runner_task = None
        self._stop_event = None
        self._ready_event = None
        self._shutting_down = False


def _resolve_supervisor(target: Any) -> TaskSupervisor | None:
    """Resolve a TaskSupervisor from an AppContext, Plugin, subsystem, or TaskSupervisor."""
    if target is None:
        return None
    if isinstance(target, TaskSupervisor):
        return target
    sup = getattr(target, "supervisor", None)
    if isinstance(sup, TaskSupervisor):
        return sup
    sup = getattr(target, "_supervisor", None)
    if isinstance(sup, TaskSupervisor):
        return sup
    ctx = getattr(target, "_ctx", None)
    if ctx is not None:
        sup = getattr(ctx, "supervisor", None)
        if isinstance(sup, TaskSupervisor):
            return sup
    for attr in ("_plugin", "plugin"):
        plugin = getattr(target, attr, None)
        if plugin is None:
            continue
        sup = getattr(plugin, "_supervisor", None)
        if isinstance(sup, TaskSupervisor):
            return sup
        p_ctx = getattr(plugin, "_ctx", None)
        if p_ctx is not None:
            sup = getattr(p_ctx, "supervisor", None)
            if isinstance(sup, TaskSupervisor):
                return sup
    return None


def register_supervised_process(target: Any, proc: Any) -> Any:
    """Register a child process with the resolved TaskSupervisor if available."""
    sup = _resolve_supervisor(target)
    if sup is not None and proc is not None:
        return sup.register_process(proc)
    return proc


def unregister_supervised_process(target: Any, proc: Any) -> None:
    """Unregister a child process from the resolved TaskSupervisor if available."""
    sup = _resolve_supervisor(target)
    if sup is not None and proc is not None:
        sup.unregister_process(proc)


def spawn_supervised(
    target: Any,
    name: str,
    coro_factory: Callable[[], Coroutine[Any, Any, Any]],
    *,
    restart: bool = False,
    base_backoff_s: float = 1.0,
    max_backoff_s: float = 30.0,
    loop: asyncio.AbstractEventLoop | None = None,
) -> asyncio.Task[Any] | None:
    """Spawn a task via TaskSupervisor when attached, with fallback for standalone unit tests.

    Always accepts a zero-arg coroutine factory so TaskSupervisor can retry/quarantine cleanly.
    """
    sup = _resolve_supervisor(target)
    if sup is not None:
        return sup.spawn(
            name,
            coro_factory,
            restart=restart,
            base_backoff_s=base_backoff_s,
            max_backoff_s=max_backoff_s,
        )
    coro = coro_factory()
    if loop is not None:
        return loop.create_task(coro, name=name)
    return asyncio.create_task(coro, name=name)
