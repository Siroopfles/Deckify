"""Unit and security boundary tests for py_modules.features.voice."""

from __future__ import annotations

import asyncio
import hashlib
import io
import os
import stat
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.features.voice import (
    WHISPER_MODELS,
    build_sanitized_env,
    build_whisper_cmd,
    delete_voice_model,
    get_voice_models_usage,
    list_mic_sources,
    parse_pactl_sources_short,
    parse_voice_intent,
    resolve_model_path,
    resolve_stt_engine,
    sanitize_transcript,
    transcribe_wav,
    validate_binary_path,
    validate_mic_source,
)
from py_modules.features.voice.models import (
    download_model,
    get_model_dir,
    install_binary,
    validate_model_id,
    verify_sha256,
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


class _FakeHttpResponse(io.BytesIO):
    def __enter__(self) -> _FakeHttpResponse:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()


def test_model_catalog_and_dir_metadata() -> None:
    assert set(WHISPER_MODELS.keys()) == {"tiny", "base", "small"}
    assert WHISPER_MODELS["tiny"]["size_mb"] == 75
    assert WHISPER_MODELS["base"]["size_mb"] == 142
    assert WHISPER_MODELS["small"]["size_mb"] == 466
    assert WHISPER_MODELS["tiny"]["handheld_warning"] is False
    assert WHISPER_MODELS["base"]["handheld_warning"] is False
    assert WHISPER_MODELS["small"]["handheld_warning"] is True
    for meta in WHISPER_MODELS.values():
        assert str(meta["url"]).startswith("https://")
        assert "sha256" in meta
    assert get_model_dir().endswith(os.path.join("voice_models"))


def test_model_validate_id_and_resolve_path(tmp_path: Path) -> None:
    assert validate_model_id("TINY") == "tiny"
    assert resolve_model_path("base", str(tmp_path)) == str(tmp_path / "ggml-base.bin")
    with pytest.raises(ValueError):
        validate_model_id("../etc/passwd")
    with pytest.raises(ValueError):
        validate_model_id("large")


def test_model_verify_sha256(tmp_path: Path) -> None:
    payload = b"ggml-test-model-bytes"
    expected = hashlib.sha256(payload).hexdigest()
    f = tmp_path / "model.bin"
    f.write_bytes(payload)
    assert verify_sha256(str(f), expected.upper()) is True
    assert verify_sha256(str(f), "") is False
    assert verify_sha256(str(f), "0" * 64) is False
    assert verify_sha256(str(tmp_path / "missing.bin"), expected) is False


def test_model_download_verifies_sha256_and_installs_atomically(tmp_path: Path) -> None:
    payload = b"tiny-ggml-binary-content"
    expected = hashlib.sha256(payload).hexdigest()

    def fake_opener(req: object, timeout: float = 120.0) -> _FakeHttpResponse:
        return _FakeHttpResponse(payload)

    res = download_model(
        "tiny",
        models_dir=str(tmp_path),
        url="https://example.invalid/ggml-tiny.bin",
        expected_sha256=expected,
        opener=fake_opener,
    )
    assert res["ok"] is True
    assert res["bytes"] == len(payload)
    dest = tmp_path / "ggml-tiny.bin"
    assert dest.read_bytes() == payload
    assert list(tmp_path.glob(".dl-*")) == []


def test_model_download_rejects_http_and_sha256_mismatch(tmp_path: Path) -> None:
    res_http = download_model(
        "tiny",
        models_dir=str(tmp_path),
        url="http://example.invalid/ggml-tiny.bin",
        expected_sha256="a" * 64,
    )
    assert res_http["ok"] is False

    def fake_opener(req: object, timeout: float = 120.0) -> _FakeHttpResponse:
        return _FakeHttpResponse(b"corrupted-payload")

    res_bad_hash = download_model(
        "tiny",
        models_dir=str(tmp_path),
        url="https://example.invalid/ggml-tiny.bin",
        expected_sha256="b" * 64,
        opener=fake_opener,
    )
    assert res_bad_hash["ok"] is False
    assert res_bad_hash["error"] == "sha256_mismatch"
    assert not (tmp_path / "ggml-tiny.bin").exists()
    assert list(tmp_path.glob(".dl-*")) == []


def test_model_usage_and_safe_delete(tmp_path: Path) -> None:
    tiny_file = tmp_path / "ggml-tiny.bin"
    tiny_file.write_bytes(b"1234567890")

    usage = get_voice_models_usage(str(tmp_path))
    assert usage["bytes"] == 10
    assert usage["files"] == 1
    by_id = {m["id"]: m for m in usage["models"]}
    assert by_id["tiny"]["installed"] is True
    assert by_id["base"]["installed"] is False

    bad_id = delete_voice_model("../escape", str(tmp_path))
    assert bad_id["ok"] is False

    deleted = delete_voice_model("tiny", str(tmp_path))
    assert deleted == {"ok": True, "deleted_bytes": 10, "error": None}
    assert not tiny_file.exists()

    # Symlink escape must be rejected (requires POSIX or Windows symlink privilege)
    if os.name != "nt":
        outside = tmp_path.parent / "outside_voice_model_test.bin"
        outside.write_bytes(b"secret")
        try:
            link = tmp_path / "ggml-base.bin"
            link.symlink_to(outside)
            symlink_res = delete_voice_model("base", str(tmp_path))
            assert symlink_res["ok"] is False
            assert symlink_res["error"] == "symlink_rejected"
            assert outside.exists()
        finally:
            if outside.exists():
                outside.unlink()


def test_security_validate_binary_path_rejects_injection_and_non_exec(tmp_path: Path) -> None:
    non_exec = tmp_path / "not_exec"
    non_exec.write_text("#!/bin/sh\n", encoding="utf-8")
    subdir = tmp_path / "adir"
    subdir.mkdir()

    for bad in (
        "",
        "   ",
        "-rf",
        "--help",
        f"{non_exec};rm -rf /",
        f"{non_exec}&&id",
        f"{non_exec}|cat",
        "bad\x00path",
        *([] if os.name == "nt" else [str(non_exec)]),
        str(subdir),
    ):
        assert validate_binary_path(bad) is None


def test_security_validate_mic_source_rejects_invalid_inputs() -> None:
    for bad in (
        "-source",
        "--default",
        "alsa_output.pci.analog-stereo.monitor",
        "source with spaces",
        "source\twith\ttab",
        "source\x00null",
    ):
        with pytest.raises(ValueError):
            validate_mic_source(bad)


def test_security_whisper_cmd_language_fallback_and_thread_clamp() -> None:
    cmd_low = build_whisper_cmd("/bin/whisper-cli", "/m.bin", "/a.wav", language="xx;rm -rf /", threads=0)
    assert cmd_low[cmd_low.index("-l") + 1] == "auto"
    assert cmd_low[cmd_low.index("-t") + 1] == "1"

    cmd_high = build_whisper_cmd("/bin/whisper-cli", "/m.bin", "/a.wav", language="en", threads=999)
    assert cmd_high[cmd_high.index("-t") + 1] == "8"

    with pytest.raises(ValueError):
        build_whisper_cmd("-evil", "/m.bin", "/a.wav")
    with pytest.raises(ValueError):
        build_whisper_cmd("/bin/whisper-cli", "-m.bin", "/a.wav")
    with pytest.raises(ValueError):
        build_whisper_cmd("/bin/whisper-cli", "/m.bin", "-a.wav")


def test_security_list_mic_sources_strips_ld_library_path() -> None:
    captured_envs: list[dict[str, str]] = []

    async def fake_create_exec(*args: object, **kwargs: object) -> MagicMock:
        captured_envs.append(dict(kwargs.get("env", {})))  # type: ignore[arg-type]
        proc = MagicMock()
        proc.returncode = 0
        proc.communicate = AsyncMock(return_value=(b"", b""))
        return proc

    with (
        patch.dict(os.environ, {"LD_LIBRARY_PATH": "/tmp/bad_lib"}),
        patch("py_modules.features.voice.engine.asyncio.create_subprocess_exec", side_effect=fake_create_exec),
    ):
        asyncio.run(list_mic_sources())

    assert captured_envs
    for env in captured_envs:
        assert "LD_LIBRARY_PATH" not in env


def test_security_transcribe_wav_strips_ld_library_path_and_no_transcript_log() -> None:
    captured_env: dict[str, str] = {}
    secret_phrase = "SUPER_SECRET_USER_TRANSCRIPT"

    async def fake_create_exec(*args: object, **kwargs: object) -> MagicMock:
        captured_env.update(kwargs.get("env", {}))  # type: ignore[arg-type]
        proc = MagicMock()
        proc.returncode = 0
        proc.communicate = AsyncMock(return_value=(f"[00:00:00.000 --> 00:00:01.000] {secret_phrase}\n".encode(), b""))
        return proc

    with (
        patch.dict(os.environ, {"LD_LIBRARY_PATH": "/tmp/bad_lib"}),
        patch("py_modules.features.voice.engine.asyncio.create_subprocess_exec", side_effect=fake_create_exec),
        patch("py_modules.features.voice.engine.decky.logger") as mock_logger,
    ):
        result = asyncio.run(transcribe_wav("/usr/bin/whisper-cli", "/m.bin", "/a.wav", language="en"))

    assert result == {"ok": True, "text": secret_phrase, "error": None}
    assert "LD_LIBRARY_PATH" not in captured_env
    for call in mock_logger.mock_calls:
        assert secret_phrase not in str(call)


def test_security_transcribe_wav_timeout_terminates_then_kills() -> None:
    proc = MagicMock()
    proc.returncode = None
    proc.terminate = MagicMock()
    proc.kill = MagicMock()
    wait_calls = 0

    async def fake_wait() -> int:
        nonlocal wait_calls
        wait_calls += 1
        if wait_calls == 1:
            await asyncio.sleep(5)
        proc.returncode = -9
        return -9

    async def fake_communicate() -> tuple[bytes, bytes]:
        await asyncio.sleep(5)
        return b"", b""

    proc.wait = fake_wait
    proc.communicate = fake_communicate

    async def fake_create_exec(*args: object, **kwargs: object) -> MagicMock:
        return proc

    with (
        patch("py_modules.features.voice.engine.asyncio.create_subprocess_exec", side_effect=fake_create_exec),
        patch("py_modules.features.voice.engine.decky.logger") as mock_logger,
    ):
        result = asyncio.run(transcribe_wav("/usr/bin/whisper-cli", "/m.bin", "/a.wav", timeout_sec=0.05))

    assert result == {"ok": False, "text": "", "error": "transcription_timeout"}
    proc.terminate.assert_called_once()
    proc.kill.assert_called_once()
    assert mock_logger.warning.called


def test_security_install_binary_validation_and_chmod(tmp_path: Path) -> None:
    payload = b"#!/bin/sh\necho whisper\n"
    expected = hashlib.sha256(payload).hexdigest()
    dest = tmp_path / "whisper-cli"

    def fake_opener(req: object, timeout: float = 120.0) -> _FakeHttpResponse:
        return _FakeHttpResponse(payload)

    assert install_binary("http://bad.invalid/bin", expected, str(dest))["ok"] is False
    assert install_binary("https://ok.invalid/bin", "", str(dest))["ok"] is False
    assert install_binary("https://ok.invalid/bin", "not-a-hash", str(dest))["ok"] is False
    assert (
        install_binary("https://ok.invalid/bin", "c" * 64, str(dest), opener=fake_opener)["error"] == "sha256_mismatch"
    )
    assert not dest.exists()

    ok_res = install_binary("https://ok.invalid/bin", expected, str(dest), opener=fake_opener)
    assert ok_res["ok"] is True
    assert dest.read_bytes() == payload
    if os.name != "nt":
        assert bool(dest.stat().st_mode & stat.S_IXUSR)
