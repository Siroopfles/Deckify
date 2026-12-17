"""Unit tests for UID 1000 Spotify Flatpak installer (ECO-06)."""

from __future__ import annotations

import asyncio
import os
import subprocess
from types import SimpleNamespace
from unittest.mock import patch

from py_modules.core.config import SPOTIFY_FLATPAK_ID
from py_modules.features.flatpak_installer import (
    FLATHUB_REMOTE_NAME,
    FLATHUB_REMOTE_URL,
    FLATPAK_PROGRESS_EVENT,
    MAX_ERROR_LEN,
    FlatpakInstallerService,
    build_flathub_remote_add_cmd,
    build_flatpak_install_cmd,
    check_flathub_remote,
    detect_spotify_flatpak,
    parse_flatpak_progress_line,
)


def _proc(returncode: int = 0, stdout: str = "", stderr: str = "") -> SimpleNamespace:
    return SimpleNamespace(returncode=returncode, stdout=stdout, stderr=stderr)


class TestCommandBuilders:
    def test_build_flatpak_install_cmd_non_root_strips_ld_library_path(self) -> None:
        with (
            patch.dict(os.environ, {"LD_LIBRARY_PATH": "/opt/decky/lib"}, clear=False),
            patch("py_modules.core.process.os.geteuid", return_value=1000, create=True),
        ):
            argv, env = build_flatpak_install_cmd()

        assert argv == [
            "/usr/bin/flatpak",
            "install",
            "--user",
            "-y",
            FLATHUB_REMOTE_NAME,
            SPOTIFY_FLATPAK_ID,
        ]
        assert SPOTIFY_FLATPAK_ID == "com.spotify.Client"
        assert "sudo" not in argv
        assert "LD_LIBRARY_PATH" not in env

    def test_build_flatpak_install_cmd_root_uses_runuser_deck(self) -> None:
        with (
            patch.dict(os.environ, {"LD_LIBRARY_PATH": "/opt/decky/lib"}, clear=False),
            patch("py_modules.core.process.os.geteuid", return_value=0, create=True),
            patch("py_modules.core.process.DECK_USER", "deck"),
        ):
            argv, env = build_flatpak_install_cmd()

        assert [os.path.basename(argv[0]), *argv[1:4], os.path.basename(argv[4])] == [
            "runuser",
            "-u",
            "deck",
            "--",
            "env",
        ]
        assert argv[-6:] == [
            "/usr/bin/flatpak",
            "install",
            "--user",
            "-y",
            "flathub",
            "com.spotify.Client",
        ]
        assert "sudo" not in argv
        assert "LD_LIBRARY_PATH" not in env
        assert not any(part.startswith("LD_LIBRARY_PATH=") for part in argv)

    def test_build_flathub_remote_add_cmd_uses_official_url(self) -> None:
        with (
            patch("py_modules.core.process.os.geteuid", return_value=0, create=True),
            patch("py_modules.core.process.DECK_USER", "deck"),
        ):
            argv, env = build_flathub_remote_add_cmd()

        assert [os.path.basename(argv[0]), *argv[1:4], os.path.basename(argv[4])] == [
            "runuser",
            "-u",
            "deck",
            "--",
            "env",
        ]
        assert argv[-6:] == [
            "/usr/bin/flatpak",
            "remote-add",
            "--user",
            "--if-not-exists",
            "flathub",
            FLATHUB_REMOTE_URL,
        ]
        assert FLATHUB_REMOTE_URL == "https://dl.flathub.org/repo/flathub.flatpakrepo"
        assert "sudo" not in argv
        assert "LD_LIBRARY_PATH" not in env


class TestDetectionAndRemoteCheck:
    def test_detect_spotify_flatpak_user_scope(self) -> None:
        calls: list[tuple[list[str], dict[str, str], int]] = []

        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            calls.append((argv, env, timeout))
            if "--user" in argv:
                return _proc(0, stdout="com.spotify.Client\n")
            return _proc(1)

        with patch("py_modules.core.process.os.geteuid", return_value=1000, create=True):
            result = detect_spotify_flatpak(run_cmd=fake_run)

        assert result == {
            "installed": True,
            "scope": "user",
            "app_id": SPOTIFY_FLATPAK_ID,
            "flatpak_available": True,
        }
        assert len(calls) == 1
        assert calls[0][0] == ["/usr/bin/flatpak", "info", "--user", SPOTIFY_FLATPAK_ID]
        assert calls[0][2] == 5

    def test_detect_spotify_flatpak_system_scope_fallback(self) -> None:
        calls: list[list[str]] = []

        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            calls.append(argv)
            if "--user" in argv:
                return _proc(1, stderr="error: not installed")
            return _proc(0, stdout="com.spotify.Client\n")

        with patch("py_modules.core.process.os.geteuid", return_value=1000, create=True):
            result = detect_spotify_flatpak(run_cmd=fake_run)

        assert result == {
            "installed": True,
            "scope": "system",
            "app_id": SPOTIFY_FLATPAK_ID,
            "flatpak_available": True,
        }
        assert calls == [
            ["/usr/bin/flatpak", "info", "--user", SPOTIFY_FLATPAK_ID],
            ["/usr/bin/flatpak", "info", "--system", SPOTIFY_FLATPAK_ID],
        ]

    def test_detect_spotify_flatpak_not_installed(self) -> None:
        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            return _proc(1)

        result = detect_spotify_flatpak(run_cmd=fake_run)
        assert result == {
            "installed": False,
            "scope": "none",
            "app_id": SPOTIFY_FLATPAK_ID,
            "flatpak_available": True,
        }

    def test_detect_spotify_flatpak_missing_binary_is_graceful(self) -> None:
        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            raise FileNotFoundError("flatpak")

        result = detect_spotify_flatpak(run_cmd=fake_run)
        assert result == {
            "installed": False,
            "scope": "none",
            "app_id": SPOTIFY_FLATPAK_ID,
            "flatpak_available": False,
        }

    def test_detect_spotify_flatpak_timeout_is_graceful(self) -> None:
        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            raise subprocess.TimeoutExpired(cmd=argv, timeout=timeout)

        result = detect_spotify_flatpak(run_cmd=fake_run)
        assert result == {
            "installed": False,
            "scope": "none",
            "app_id": SPOTIFY_FLATPAK_ID,
            "flatpak_available": True,
        }

    def test_check_flathub_remote_present(self) -> None:
        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            assert argv[-4:] == ["/usr/bin/flatpak", "remotes", "--user", "--columns=name"]
            assert timeout == 5
            return _proc(0, stdout="flathub\nother\n")

        assert check_flathub_remote(run_cmd=fake_run) is True

    def test_check_flathub_remote_absent(self) -> None:
        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            return _proc(0, stdout="fedora\n")

        assert check_flathub_remote(run_cmd=fake_run) is False

    def test_check_flathub_remote_missing_binary(self) -> None:
        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            raise OSError("missing")

        assert check_flathub_remote(run_cmd=fake_run) is False


class TestProgressParser:
    def test_parse_installing_percent(self) -> None:
        assert parse_flatpak_progress_line("Installing… 42%") == {
            "step": "Installing",
            "percent": 42,
            "speed": None,
        }

    def test_parse_installing_runtime_with_speed(self) -> None:
        line = "Installing runtime/org.freedesktop.Platform/x86_64/23.08… 15%  2.4 MB/s"
        assert parse_flatpak_progress_line(line) == {
            "step": "Installing",
            "percent": 15,
            "speed": "2.4 MB/s",
        }

    def test_parse_percent_and_speed_only(self) -> None:
        assert parse_flatpak_progress_line("100%  12.1 MB/s") == {
            "step": None,
            "percent": 100,
            "speed": "12.1 MB/s",
        }

    def test_parse_downloading_step_only(self) -> None:
        assert parse_flatpak_progress_line("Downloading…") == {
            "step": "Downloading",
            "percent": None,
            "speed": None,
        }

    def test_parse_clamps_percent_above_100(self) -> None:
        parsed = parse_flatpak_progress_line("Updating… 150%")
        assert parsed == {"step": "Updating", "percent": 100, "speed": None}

    def test_parse_handles_carriage_return_chunks(self) -> None:
        parsed = parse_flatpak_progress_line("Installing… 10%\rInstalling… 65%  5.0 MB/s")
        assert parsed == {"step": "Installing", "percent": 65, "speed": "5.0 MB/s"}

    def test_parse_ignores_non_progress_noise(self) -> None:
        assert parse_flatpak_progress_line("") is None
        assert parse_flatpak_progress_line("   ") is None
        assert parse_flatpak_progress_line("Required runtime for com.spotify.Client/x86_64/stable") is None
        assert parse_flatpak_progress_line("Installation complete.") is None

    def test_parse_looking_for_matches(self) -> None:
        assert parse_flatpak_progress_line("Looking for matches…") == {
            "step": "Looking for matches",
            "percent": None,
            "speed": None,
        }


class _FakeStdout:
    def __init__(self, chunks: list[bytes]) -> None:
        self._chunks = list(chunks)

    async def read(self, _n: int = 1024) -> bytes:
        await asyncio.sleep(0)
        if not self._chunks:
            return b""
        return self._chunks.pop(0)


class _FakeProcess:
    def __init__(self, chunks: list[bytes], returncode: int = 0) -> None:
        self.stdout = _FakeStdout(chunks)
        self._returncode = returncode
        self.returncode: int | None = None
        self.terminated = False
        self.killed = False

    def terminate(self) -> None:
        self.terminated = True
        self.returncode = -15

    def kill(self) -> None:
        self.killed = True
        self.returncode = -9

    async def wait(self) -> int:
        if self.returncode is None:
            self.returncode = self._returncode
        return self.returncode


class _HangingProcess:
    def __init__(self, *, ignore_terminate: bool = False) -> None:
        self.ignore_terminate = ignore_terminate
        self.terminated = False
        self.killed = False
        self.returncode: int | None = None
        self._done = asyncio.Event()
        self.stdout = self._HangingStdout(self._done)

    class _HangingStdout:
        def __init__(self, done: asyncio.Event) -> None:
            self._done = done

        async def read(self, _n: int = 1024) -> bytes:
            await self._done.wait()
            return b""

    def terminate(self) -> None:
        self.terminated = True
        if not self.ignore_terminate:
            self.returncode = -15
            self._done.set()

    def kill(self) -> None:
        self.killed = True
        self.returncode = -9
        self._done.set()

    async def wait(self) -> int:
        await self._done.wait()
        return int(self.returncode if self.returncode is not None else -9)


class TestFlatpakInstallerService:
    def test_get_status_refresh_updates_detection(self) -> None:
        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            if "info" in argv and "--user" in argv:
                return _proc(0, stdout=f"{SPOTIFY_FLATPAK_ID}\n")
            return _proc(1)

        svc = FlatpakInstallerService(run_cmd=fake_run)
        status = svc.get_status(refresh=True)
        assert status["installed"] is True
        assert status["scope"] == "user"
        assert status["flatpak_available"] is True
        assert status["state"] == "idle"
        assert status["running"] is False

    def test_happy_path_adds_flathub_throttles_progress_and_rechecks(self) -> None:
        async def _scenario() -> None:
            events: list[tuple[str, dict[str, object]]] = []
            spawned_argvs: list[tuple[str, ...]] = []
            detect_calls = 0
            fake_clock_values = iter([0.0, 0.1, 0.2, 0.21, 0.30, 0.35, 0.60, 0.70, 0.80])

            def fake_clock() -> float:
                return next(fake_clock_values, 1.0)

            def fake_emit(event: str, payload: dict[str, object]) -> None:
                events.append((event, dict(payload)))

            def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
                nonlocal detect_calls
                if "remotes" in argv:
                    return _proc(0, stdout="fedora\n")  # flathub missing initially
                if "info" in argv and "--user" in argv:
                    detect_calls += 1
                    return _proc(0, stdout=f"{SPOTIFY_FLATPAK_ID}\n")
                return _proc(1)

            async def fake_exec(
                *argv: str, env: dict[str, str], stdout: int, stderr: int, **_kwargs: object
            ) -> _FakeProcess:
                spawned_argvs.append(argv)
                assert "LD_LIBRARY_PATH" not in env
                assert "sudo" not in argv
                if "remote-add" in argv:
                    return _FakeProcess([b"Added flathub\n"], returncode=0)
                return _FakeProcess(
                    [
                        b"Looking for matches...\rInstalling... 10% 1.2 MB/s\n",
                        b"Installing... 25% 2.0 MB/s\n",
                        b"Installing... 50% 3.5 MB/s\n",
                        b"Installing... 100% 5.0 MB/s\n",
                    ],
                    returncode=0,
                )

            svc = FlatpakInstallerService(
                emit_fn=fake_emit,
                subprocess_exec=fake_exec,
                run_cmd=fake_run,
                min_emit_interval_sec=0.25,
                clock=fake_clock,
            )

            start = await svc.start_install()
            assert start == {"ok": True, "state": "installing"}
            assert svc._task is not None
            await svc._task

            assert len(spawned_argvs) == 2
            assert "remote-add" in spawned_argvs[0]
            assert "install" in spawned_argvs[1]
            assert detect_calls == 1

            assert all(name == FLATPAK_PROGRESS_EVENT for name, _ in events)
            states = [payload["state"] for _, payload in events]
            assert states[0] == "checking"
            assert "installing" in states
            assert states[-1] == "completed"

            final_payload = events[-1][1]
            assert final_payload["installed"] is True
            assert final_payload["scope"] == "user"
            assert final_payload["percent"] == 100

            # Progress emits during installing should be throttled (fewer than all 5 parsed lines).
            installing_emits = [p for _, p in events if p["state"] == "installing"]
            assert len(installing_emits) < 5

        asyncio.run(_scenario())

    def test_single_flight_rejects_concurrent_start(self) -> None:
        async def _scenario() -> None:
            hang = _HangingProcess()
            started = asyncio.Event()

            def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
                if "remotes" in argv:
                    return _proc(0, stdout="flathub\n")
                return _proc(1)

            async def fake_exec(
                *argv: str, env: dict[str, str], stdout: int, stderr: int, **_kwargs: object
            ) -> _HangingProcess:
                started.set()
                return hang

            svc = FlatpakInstallerService(
                emit_fn=lambda *_: None,
                subprocess_exec=fake_exec,
                run_cmd=fake_run,
            )

            first = await svc.start_install()
            assert first == {"ok": True, "state": "installing"}
            second = await svc.start_install()
            assert second["ok"] is False
            assert second["reason"] == "already_running"

            await asyncio.wait_for(started.wait(), timeout=1.0)
            await asyncio.sleep(0)

            cancel = await svc.cancel_install()
            assert cancel == {"ok": True, "state": "cancelled"}
            assert hang.terminated is True
            assert hang.killed is False

        asyncio.run(_scenario())

    def test_cancel_install_falls_back_to_kill_on_timeout(self) -> None:
        async def _scenario() -> None:
            events: list[dict[str, object]] = []
            hang = _HangingProcess(ignore_terminate=True)
            started = asyncio.Event()

            def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
                if "remotes" in argv:
                    return _proc(0, stdout="flathub\n")
                return _proc(1)

            async def fake_exec(
                *argv: str, env: dict[str, str], stdout: int, stderr: int, **_kwargs: object
            ) -> _HangingProcess:
                started.set()
                return hang

            svc = FlatpakInstallerService(
                emit_fn=lambda _ev, payload: events.append(dict(payload)),
                subprocess_exec=fake_exec,
                run_cmd=fake_run,
                cancel_timeout_sec=0.05,
            )

            await svc.start_install()
            await asyncio.wait_for(started.wait(), timeout=1.0)
            await asyncio.sleep(0)

            res = await svc.cancel_install()
            assert res == {"ok": True, "state": "cancelled"}
            assert hang.terminated is True
            assert hang.killed is True
            assert events[-1]["state"] == "cancelled"

        asyncio.run(_scenario())

    def test_cancel_when_not_running(self) -> None:
        async def _scenario() -> None:
            svc = FlatpakInstallerService(emit_fn=lambda *_: None)
            res = await svc.cancel_install()
            assert res == {"ok": False, "reason": "not_running", "state": "idle"}

        asyncio.run(_scenario())

    def test_nonzero_exit_emits_bounded_error(self) -> None:
        async def _scenario() -> None:
            events: list[dict[str, object]] = []
            long_error = "error: " + ("X" * 400)

            def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
                if "remotes" in argv:
                    return _proc(0, stdout="flathub\n")
                return _proc(1)

            async def fake_exec(
                *argv: str, env: dict[str, str], stdout: int, stderr: int, **_kwargs: object
            ) -> _FakeProcess:
                return _FakeProcess([f"{long_error}\n".encode()], returncode=1)

            svc = FlatpakInstallerService(
                emit_fn=lambda _ev, payload: events.append(dict(payload)),
                subprocess_exec=fake_exec,
                run_cmd=fake_run,
            )

            await svc.start_install()
            assert svc._task is not None
            await svc._task

            final_payload = events[-1]
            assert final_payload["state"] == "error"
            err = str(final_payload["error"])
            assert len(err) <= MAX_ERROR_LEN
            assert err.endswith("...")

        asyncio.run(_scenario())

    def test_missing_flatpak_binary_during_install(self) -> None:
        async def _scenario() -> None:
            events: list[dict[str, object]] = []

            def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
                if "remotes" in argv:
                    return _proc(0, stdout="flathub\n")
                return _proc(1)

            async def fake_exec(
                *argv: str, env: dict[str, str], stdout: int, stderr: int, **_kwargs: object
            ) -> _FakeProcess:
                raise FileNotFoundError("flatpak not found")

            svc = FlatpakInstallerService(
                emit_fn=lambda _ev, payload: events.append(dict(payload)),
                subprocess_exec=fake_exec,
                run_cmd=fake_run,
            )

            await svc.start_install()
            assert svc._task is not None
            await svc._task

            assert events[-1]["state"] == "error"
            assert events[-1]["flatpak_available"] is False

        asyncio.run(_scenario())
