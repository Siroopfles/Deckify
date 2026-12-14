"""Unit and security boundary tests for py_modules.features.voice."""

from __future__ import annotations

import asyncio
import os
import stat
from pathlib import Path
from unittest.mock import patch

import pytest

from py_modules.features.voice import (
    build_sanitized_env,
    build_whisper_cmd,
    list_mic_sources,
    parse_pactl_sources_short,
    parse_voice_intent,
    resolve_stt_engine,
    sanitize_transcript,
    validate_binary_path,
    validate_mic_source,
)


def _make_executable(path: Path) -> Path:
    path.write_text("#!/bin/sh\necho ok\n", encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return path


def test_engine_resolution_prefers_whisper_on_path(tmp_path: Path) -> None:
    custom_bin = _make_executable(tmp_path / "custom-whisper")

    def fake_which(name: str) -> str | None:
        return "/usr/bin/whisper-cli" if name == "whisper-cli" else None

    with patch("py_modules.features.voice.engine.shutil.which", side_effect=fake_which):
        result = resolve_stt_engine(str(custom_bin))

    assert result == {
        "available": True,
        "engine": "whisper",
        "binary_path": "/usr/bin/whisper-cli",
        "source": "path",
    }


def test_engine_resolution_uses_validated_custom_path(tmp_path: Path) -> None:
    custom_bin = _make_executable(tmp_path / "whisper-cli")

    with patch("py_modules.features.voice.engine.shutil.which", return_value=None):
        result = resolve_stt_engine(str(custom_bin))

    assert result["available"] is True
    assert result["engine"] == "whisper"
    assert result["source"] == "custom"
    assert result["binary_path"] == os.path.realpath(str(custom_bin))


@pytest.mark.parametrize(
    ("fallback_bin", "expected_engine"),
    [
        ("vosk-transcriber", "vosk"),
        ("sherpa-onnx-offline", "sherpa_onnx"),
    ],
)
def test_engine_resolution_fallback_binaries(fallback_bin: str, expected_engine: str) -> None:
    def fake_which(name: str) -> str | None:
        return f"/usr/local/bin/{name}" if name == fallback_bin else None

    with patch("py_modules.features.voice.engine.shutil.which", side_effect=fake_which):
        result = resolve_stt_engine("")

    assert result == {
        "available": True,
        "engine": expected_engine,
        "binary_path": f"/usr/local/bin/{fallback_bin}",
        "source": "fallback",
    }


def test_engine_resolution_unavailable_when_none_found() -> None:
    with patch("py_modules.features.voice.engine.shutil.which", return_value=None):
        result = resolve_stt_engine("")

    assert result == {
        "available": False,
        "engine": None,
        "binary_path": None,
        "source": None,
    }


def test_engine_validate_binary_path_accepts_executable(tmp_path: Path) -> None:
    exe = _make_executable(tmp_path / "whisper-cli")
    assert validate_binary_path(str(exe)) == os.path.realpath(str(exe))


def test_source_parse_pactl_excludes_monitors_and_marks_default() -> None:
    sample_output = "\n".join(
        [
            "42\talsa_output.pci-0000_04_00.5.analog-stereo.monitor\tPipeWire\ts32le 2ch 48000Hz\tIDLE",
            "43\talsa_input.pci-0000_04_00.5.analog-stereo\tPipeWire\ts16le 2ch 48000Hz\tRUNNING",
            "55\talsa_input.usb-Sony_Headset-00.mono-fallback\tPipeWire\ts16le 1ch 16000Hz\tSUSPENDED",
        ]
    )
    sources = parse_pactl_sources_short(sample_output, default_source="alsa_input.usb-Sony_Headset-00.mono-fallback")
    assert len(sources) == 2
    assert all(not s["name"].endswith(".monitor") for s in sources)
    assert sources[0]["name"] == "alsa_input.pci-0000_04_00.5.analog-stereo"
    assert sources[0]["is_default"] is False
    assert sources[1]["name"] == "alsa_input.usb-Sony_Headset-00.mono-fallback"
    assert sources[1]["is_default"] is True


def test_source_list_mic_sources_handles_missing_pactl() -> None:
    async def missing_runner(cmd: list[str], timeout_sec: float) -> tuple[int, bytes, bytes]:
        raise FileNotFoundError("pactl")

    assert asyncio.run(list_mic_sources(runner=missing_runner)) == []


def test_whisper_build_cmd_validates_and_clamps() -> None:
    cmd = build_whisper_cmd("/usr/bin/whisper-cli", "/cache/ggml-base.bin", "/tmp/a.wav", language="NL", threads=32)
    assert cmd == [
        "/usr/bin/whisper-cli",
        "-m",
        "/cache/ggml-base.bin",
        "-f",
        "/tmp/a.wav",
        "-l",
        "nl",
        "-nt",
        "-np",
        "-t",
        "8",
    ]


def test_whisper_sanitize_transcript_strips_hallucinations() -> None:
    raw = "\x1b[32m[00:00:00.000 --> 00:00:02.000]\x1b[0m  [BLANK_AUDIO] Play   Synthwave (silence) [Music]\n"
    assert sanitize_transcript(raw) == "Play Synthwave"
    assert sanitize_transcript("[BLANK_AUDIO] (silence)") == ""


def test_env_build_sanitized_env_strips_ld_library_path() -> None:
    env = build_sanitized_env({"LD_LIBRARY_PATH": "/tmp/evil", "PATH": "/usr/bin"})
    assert "LD_LIBRARY_PATH" not in env
    assert env["PATH"] == "/usr/bin"


def test_source_validate_mic_source_default_and_valid() -> None:
    assert validate_mic_source("") == ""
    assert validate_mic_source("  ") == ""
    assert validate_mic_source("alsa_input.pci-0000.analog-stereo") == "alsa_input.pci-0000.analog-stereo"


@pytest.mark.parametrize(
    ("text", "expected_intent", "expected_query"),
    [
        ("pause", "pause", ""),
        ("Pauze!", "pause", ""),
        ("pauzeer", "pause", ""),
        ("stop", "pause", ""),
        ("resume", "resume", ""),
        ("hervat", "resume", ""),
        ("ga door", "resume", ""),
        ("next", "next", ""),
        ("skip track", "next", ""),
        ("volgende nummer", "next", ""),
        ("overslaan", "next", ""),
        ("previous", "previous", ""),
        ("go back", "previous", ""),
        ("vorige", "previous", ""),
        ("like this", "like", ""),
        ("favourite", "like", ""),
        ("favoriet", "like", ""),
        ("vind ik leuk", "like", ""),
        ("Play Synthwave please", "play", "Synthwave"),
        ("Speel Queen alsjeblieft!", "play", "Queen"),
        ("search for Daft Punk", "search", "Daft Punk"),
        ("zoek naar Ambient", "search", "Ambient"),
        ("vind Radiohead", "search", "Radiohead"),
        ("Daft Punk", "search", "Daft Punk"),
        ("", "unknown", ""),
        ("   ...  ", "unknown", ""),
    ],
)
def test_intent_parser_en_and_nl(text: str, expected_intent: str, expected_query: str) -> None:
    result = parse_voice_intent(text)
    assert result["intent"] == expected_intent
    assert result["query"] == expected_query
    assert result["raw_length"] == len(text)
