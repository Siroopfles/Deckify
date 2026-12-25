"""UID 1000 D-Bus MPRIS --worker subprocess entrypoint."""

import asyncio
import contextlib
import json
import os
import sys
import threading
from pathlib import Path
from typing import Any

# Ensure plugin root is on sys.path when invoked as `--worker` subprocess (3 levels up)
_PLUGIN_ROOT = str(Path(__file__).resolve().parents[3])
if _PLUGIN_ROOT not in sys.path:
    sys.path.insert(0, _PLUGIN_ROOT)

from py_modules.core.config import DBUS_SESSION_BUS_ADDRESS  # noqa: E402
from py_modules.integrations.mpris.service import (  # noqa: E402
    MprisDbusSession,
    _parse_unix_bus_socket,
)


async def _run_worker_main() -> None:
    """UID 1000 D-Bus worker loop exchanging JSON lines over stdin/stdout."""
    addr = os.environ.get("DBUS_SESSION_BUS_ADDRESS", DBUS_SESSION_BUS_ADDRESS)
    sock_path = _parse_unix_bus_socket(addr) or "/run/user/1000/bus"

    loop = asyncio.get_running_loop()
    stdout_lock = threading.Lock()

    def _write_line_sync(payload: dict[str, Any]) -> None:
        try:
            line = json.dumps(payload) + "\n"
            with stdout_lock:
                sys.stdout.write(line)
                sys.stdout.flush()
        except (BrokenPipeError, OSError):
            pass

    async def _write_line(payload: dict[str, Any]) -> None:
        # Offload stdout write/flush off the event loop so a full pipe never stalls D-Bus I/O (INT-37).
        await loop.run_in_executor(None, _write_line_sync, payload)

    async def _on_cmd(cmd: dict[str, Any]) -> None:
        await _write_line(cmd)

    session: MprisDbusSession | None = None
    writer: asyncio.StreamWriter | None = None
    try:
        reader, writer = await asyncio.open_unix_connection(sock_path)
        session = MprisDbusSession(reader, writer, on_command=_on_cmd)
        await session.register()
        await _write_line({"type": "registered", "ok": True})
    except Exception as e:
        if session is not None:
            await session.close()
        elif writer is not None:
            with contextlib.suppress(Exception):
                writer.close()
        await _write_line({"type": "registered", "ok": False, "error": str(e)})
        return

    try:
        while True:
            line = await loop.run_in_executor(None, sys.stdin.readline)
            if not line:
                break
            try:
                msg = json.loads(line.strip())
            except Exception:
                continue
            mtype = msg.get("type")
            if mtype == "seeked":
                await session.emit_seeked(int(msg.get("position_us", 0)))
            elif mtype == "state":
                snap = msg.get("snapshot") or {}
                if "PlaybackStatus" in snap:
                    session._playback_status = str(snap["PlaybackStatus"][1])
                if "LoopStatus" in snap:
                    session._loop_status = str(snap["LoopStatus"][1])
                if "Shuffle" in snap:
                    session._shuffle = bool(snap["Shuffle"][1])
                if "Volume" in snap:
                    session._volume = float(snap["Volume"][1])
                if "Metadata" in snap:
                    raw_meta = snap["Metadata"][1]
                    session._metadata = {k: (v[0], v[1]) for k, v in raw_meta.items()}
                session.update_position_anchor(int(msg.get("position_us", 0)))
                raw_changed = msg.get("changed") or {}
                if raw_changed:
                    changed_props = {
                        k: (
                            v[0],
                            {mk: (mv[0], mv[1]) for mk, mv in v[1].items()} if v[0] == "a{sv}" else v[1],
                        )
                        for k, v in raw_changed.items()
                    }
                    await session.emit_properties_changed(changed_props)
    finally:
        await session.close()


if __name__ == "__main__" and "--worker" in sys.argv:  # pragma: no cover -- subprocess --worker CLI entrypoint
    asyncio.run(_run_worker_main())
