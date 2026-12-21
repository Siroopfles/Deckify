"""Unit tests for py_modules.integrations.mpris.worker._run_worker_main."""

from __future__ import annotations

import io
import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.integrations.mpris import worker


@pytest.mark.asyncio
async def test_worker_reports_registration_failure() -> None:
    buf = io.StringIO()
    with (
        patch.object(worker.asyncio, "open_unix_connection", new=AsyncMock(side_effect=OSError("no bus")), create=True),
        patch.object(worker.sys, "stdout", buf),
    ):
        await worker._run_worker_main()  # noqa: SLF001

    lines = [json.loads(line) for line in buf.getvalue().splitlines() if line.strip()]
    assert len(lines) == 1
    assert lines[0]["type"] == "registered"
    assert lines[0]["ok"] is False
    assert "no bus" in lines[0]["error"]


@pytest.mark.asyncio
async def test_worker_registers_processes_state_seeked_and_closes() -> None:
    stdout_buf = io.StringIO()
    commands = [
        "not-json\n",
        json.dumps({"type": "seeked", "position_us": 123456}) + "\n",
        json.dumps(
            {
                "type": "state",
                "position_us": 500000,
                "snapshot": {
                    "PlaybackStatus": ("s", "Playing"),
                    "LoopStatus": ("s", "Track"),
                    "Shuffle": ("b", True),
                    "Volume": ("d", 0.75),
                    "Metadata": ("a{sv}", {"xesam:title": ("s", "Song")}),
                },
                "changed": {
                    "PlaybackStatus": ("s", "Playing"),
                    "Metadata": ("a{sv}", {"xesam:title": ("s", "Song")}),
                },
            }
        )
        + "\n",
        "",
    ]
    stdin_iter = iter(commands)

    fake_session = MagicMock()
    fake_session.register = AsyncMock()
    fake_session.emit_seeked = AsyncMock()
    fake_session.emit_properties_changed = AsyncMock()
    fake_session.update_position_anchor = MagicMock()
    fake_session.close = AsyncMock()

    fake_writer = MagicMock()
    fake_writer.close = MagicMock()

    with (
        patch.object(
            worker.asyncio,
            "open_unix_connection",
            new=AsyncMock(return_value=(MagicMock(), fake_writer)),
            create=True,
        ),
        patch.object(worker, "MprisDbusSession", return_value=fake_session),
        patch.object(worker.sys, "stdout", stdout_buf),
        patch.object(worker.sys, "stdin", SimpleStdin(lambda: next(stdin_iter, ""))),
    ):
        await worker._run_worker_main()  # noqa: SLF001

    lines = [json.loads(line) for line in stdout_buf.getvalue().splitlines() if line.strip()]
    assert lines[0] == {"type": "registered", "ok": True}
    fake_session.register.assert_awaited_once()
    fake_session.emit_seeked.assert_awaited_once_with(123456)
    fake_session.update_position_anchor.assert_called_once_with(500000)
    fake_session.emit_properties_changed.assert_awaited_once()
    fake_session.close.assert_awaited_once()


class SimpleStdin:
    def __init__(self, readline_fn) -> None:
        self._readline_fn = readline_fn

    def readline(self) -> str:
        return self._readline_fn()
