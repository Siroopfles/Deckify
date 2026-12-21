"""Unit tests covering py_modules.features.voice.models validation, download, archive, and usage."""

from __future__ import annotations

import hashlib
import io
import os
import tarfile
import tempfile
import urllib.error
from pathlib import Path
from unittest.mock import patch

import pytest

from py_modules.features.voice import models


class _FakeResp:
    def __init__(self, body: bytes, headers: dict[str, str] | None = None) -> None:
        self._stream = io.BytesIO(body)
        self.headers = headers or {}

    def read(self, n: int = -1) -> bytes:
        return self._stream.read(n)

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


def _make_tar_gz(path: Path, entries: list[tuple[str, bytes, str]]) -> None:
    """Create a tar.gz with entries of (name, data, kind='file'|'dir')."""
    with tarfile.open(path, "w:gz") as tar:
        for name, data, kind in entries:
            info = tarfile.TarInfo(name=name)
            if kind == "dir":
                info.type = tarfile.DIRTYPE
                tar.addfile(info)
            else:
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))


def test_url_and_sha256_validation_edges() -> None:
    assert models.validate_model_id("  TINY ") == "tiny"
    with pytest.raises(ValueError):
        models.validate_model_id(123)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        models.validate_model_id("huge")

    assert models._validate_https_url("https://github.com/org/repo").startswith("https://")  # noqa: SLF001
    for bad in (
        123,
        "http://github.com/a",
        "https://evil.example.com/a",
        "https://user:pass@github.com/a",
        "https://github.com:8443/a",
        "https://github.com/a#frag",
    ):
        with pytest.raises(ValueError):
            models._validate_https_url(bad)  # type: ignore[arg-type]  # noqa: SLF001

    assert models.verify_sha256("", "a" * 64) is False
    assert models.verify_sha256("/nonexistent", "bad") is False
    assert models.verify_sha256("/nonexistent", "a" * 64) is False

    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "m.bin"
        p.write_bytes(b"hello")
        digest = hashlib.sha256(b"hello").hexdigest()
        assert models.verify_sha256(str(p), digest.upper()) is True
        assert models.verify_sha256(str(p), "0" * 64) is False


def test_download_and_verify_error_and_success_paths() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        dest = str(Path(tmp) / "out.bin")
        data = b"model-bytes"
        sha = hashlib.sha256(data).hexdigest()

        # max_bytes validation
        with pytest.raises(ValueError):
            models._download_and_verify("https://github.com/x", sha, dest, max_bytes=True)  # type: ignore[arg-type]  # noqa: SLF001

        # Declared Content-Length too large & invalid
        ok, _, err = models._download_and_verify(  # noqa: SLF001
            "https://github.com/x",
            sha,
            dest,
            max_bytes=5,
            opener=lambda _r, timeout=1: _FakeResp(data, {"Content-Length": "100"}),
        )
        assert ok is False and err == "download_too_large"

        ok, _, err = models._download_and_verify(  # noqa: SLF001
            "https://github.com/x",
            sha,
            dest,
            opener=lambda _r, timeout=1: _FakeResp(data, {"Content-Length": "notanint"}),
        )
        assert ok is False and err == "download_failed:BadContentLength"

        # Stream exceeds max_bytes without header
        ok, _, err = models._download_and_verify(  # noqa: SLF001
            "https://github.com/x",
            sha,
            dest,
            max_bytes=3,
            opener=lambda _r, timeout=1: _FakeResp(data),
        )
        assert ok is False and err == "download_too_large"

        # SHA mismatch
        ok, _, err = models._download_and_verify(  # noqa: SLF001
            "https://github.com/x",
            "0" * 64,
            dest,
            opener=lambda _r, timeout=1: _FakeResp(data),
        )
        assert ok is False and err == "sha256_mismatch"

        # Redirect rejected (ValueError) & URLError
        def raise_val(_r, timeout=1):
            raise ValueError("bad redirect")

        ok, _, err = models._download_and_verify("https://github.com/x", sha, dest, opener=raise_val)  # noqa: SLF001
        assert ok is False and err == "download_failed:RedirectRejected"

        def raise_url(_r, timeout=1):
            raise urllib.error.URLError("offline")

        ok, _, err = models._download_and_verify("https://github.com/x", sha, dest, opener=raise_url)  # noqa: SLF001
        assert ok is False and err == "download_failed:URLError"

        # Success (Windows raises EBADF on os.fsync of read-only fd)
        with patch.object(models.os, "fsync"):
            ok, size, err = models._download_and_verify(  # noqa: SLF001
                "https://github.com/x",
                sha,
                dest,
                opener=lambda _r, timeout=1: _FakeResp(data, {"Content-Length": str(len(data))}),
            )
        assert ok is True and size == len(data) and err is None
        assert Path(dest).read_bytes() == data


def test_extract_pinned_archive_validations() -> None:
    prefix = models._PINNED_ARCHIVE_PREFIX  # noqa: SLF001
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)

        # Outside prefix
        t1 = root / "bad1.tar.gz"
        _make_tar_gz(t1, [("other/whisper-cli", b"x", "file")])
        assert models._extract_pinned_archive(str(t1), str(root / "o1")) == "archive_rejected:member_outside_prefix"  # noqa: SLF001

        # Nested member
        t2 = root / "bad2.tar.gz"
        _make_tar_gz(t2, [(f"{prefix}sub/whisper-cli", b"x", "file")])
        assert models._extract_pinned_archive(str(t2), str(root / "o2")) == "archive_rejected:nested_member"  # noqa: SLF001

        # Missing whisper-cli
        t3 = root / "bad3.tar.gz"
        _make_tar_gz(t3, [(f"{prefix}libwhisper.so", b"x", "file")])
        assert models._extract_pinned_archive(str(t3), str(root / "o3")) == "archive_rejected:no_whisper_cli"  # noqa: SLF001

        # Missing libwhisper
        t4 = root / "bad4.tar.gz"
        _make_tar_gz(t4, [(f"{prefix}whisper-cli", b"x", "file")])
        assert models._extract_pinned_archive(str(t4), str(root / "o4")) == "archive_rejected:no_libwhisper"  # noqa: SLF001

        # Missing libggml-cpu backend
        t5 = root / "bad5.tar.gz"
        _make_tar_gz(
            t5,
            [
                (f"{prefix}whisper-cli", b"cli", "file"),
                (f"{prefix}libwhisper.so", b"lib", "file"),
            ],
        )
        assert models._extract_pinned_archive(str(t5), str(root / "o5")) == "archive_rejected:no_ggml_cpu_backend"  # noqa: SLF001

        # Valid archive extracts allowlisted members and skips unrelated file
        t6 = root / "ok.tar.gz"
        _make_tar_gz(
            t6,
            [
                (prefix, b"", "dir"),
                (f"{prefix}whisper-cli", b"cli", "file"),
                (f"{prefix}libwhisper.so.1", b"lib", "file"),
                (f"{prefix}libggml-cpu-x64.so", b"cpu", "file"),
                (f"{prefix}whisper-server", b"skip", "file"),
            ],
        )
        out6 = root / "o6"
        assert models._extract_pinned_archive(str(t6), str(out6)) is None  # noqa: SLF001
        assert (out6 / "whisper-cli").exists()
        assert not (out6 / "whisper-server").exists()


def test_install_binary_usage_and_delete_model() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        with patch.object(models.common, "CACHE_DIR", tmp):
            # Wrong dest path rejected
            assert models.install_binary(dest_path=str(Path(tmp) / "other"))["error"] == "invalid_dest_path"

            # Empty pin fails closed
            with patch.object(models, "PINNED_WHISPER_CLI_SHA256", ""):
                assert models.install_binary()["error"] == "pinned_release_unavailable"

            # Usage & delete on empty directory
            models_dir = str(Path(tmp) / "models")
            usage = models.get_voice_models_usage(models_dir)
            assert usage["files"] == 0 and usage["bytes"] == 0
            assert models.delete_voice_model("bad_id", models_dir)["ok"] is False
            assert models.delete_voice_model("tiny", models_dir)["ok"] is True

            # Install fake model file, check usage and delete
            os.makedirs(models_dir, exist_ok=True)
            tiny_path = models.resolve_model_path("tiny", models_dir)
            Path(tiny_path).write_bytes(b"123456")
            usage2 = models.get_voice_models_usage(models_dir)
            assert usage2["files"] == 1 and usage2["bytes"] == 6
            del_res = models.delete_voice_model("tiny", models_dir)
            assert del_res == {"ok": True, "deleted_bytes": 6, "error": None}
            assert not os.path.exists(tiny_path)
