"""Unit tests for UID 1000 Spotify Flatpak installer (ECO-06)."""

from __future__ import annotations

import os
import subprocess
from types import SimpleNamespace
from unittest.mock import patch

from py_modules.core.config import SPOTIFY_FLATPAK_ID
from py_modules.features.flatpak_installer import (
    FLATHUB_REMOTE_NAME,
    FLATHUB_REMOTE_URL,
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
            patch("py_modules.core.process.os.geteuid", return_value=1000),
        ):
            argv, env = build_flatpak_install_cmd()

        assert argv == [
            "flatpak",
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
            patch("py_modules.core.process.os.geteuid", return_value=0),
            patch("py_modules.core.process.DECK_USER", "deck"),
        ):
            argv, env = build_flatpak_install_cmd()

        assert argv[:5] == ["runuser", "-u", "deck", "--", "env"]
        assert argv[-6:] == [
            "flatpak",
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
            patch("py_modules.core.process.os.geteuid", return_value=0),
            patch("py_modules.core.process.DECK_USER", "deck"),
        ):
            argv, env = build_flathub_remote_add_cmd()

        assert argv[:5] == ["runuser", "-u", "deck", "--", "env"]
        assert argv[-6:] == [
            "flatpak",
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

        with patch("py_modules.core.process.os.geteuid", return_value=1000):
            result = detect_spotify_flatpak(run_cmd=fake_run)

        assert result == {
            "installed": True,
            "scope": "user",
            "app_id": SPOTIFY_FLATPAK_ID,
            "flatpak_available": True,
        }
        assert len(calls) == 1
        assert calls[0][0] == ["flatpak", "info", "--user", SPOTIFY_FLATPAK_ID]
        assert calls[0][2] == 5

    def test_detect_spotify_flatpak_system_scope_fallback(self) -> None:
        calls: list[list[str]] = []

        def fake_run(argv: list[str], *, env: dict[str, str], timeout: int) -> SimpleNamespace:
            calls.append(argv)
            if "--user" in argv:
                return _proc(1, stderr="error: not installed")
            return _proc(0, stdout="com.spotify.Client\n")

        with patch("py_modules.core.process.os.geteuid", return_value=1000):
            result = detect_spotify_flatpak(run_cmd=fake_run)

        assert result == {
            "installed": True,
            "scope": "system",
            "app_id": SPOTIFY_FLATPAK_ID,
            "flatpak_available": True,
        }
        assert calls == [
            ["flatpak", "info", "--user", SPOTIFY_FLATPAK_ID],
            ["flatpak", "info", "--system", SPOTIFY_FLATPAK_ID],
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
            assert argv[-4:] == ["flatpak", "remotes", "--user", "--columns=name"]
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
