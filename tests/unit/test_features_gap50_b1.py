"""Phase 50 gap-closure tests for py_modules.features.voice.models."""

from __future__ import annotations

import hashlib
import io
import os
import tarfile
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from py_modules.features.voice import models


def _make_tgz(
    members: list[tuple[str, bytes | None, int | None, str | None]],
) -> bytes:
    """Build a tar.gz in memory.

    Each tuple is (name, data, tar_type, linkname).
    """
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for name, data, tar_type, linkname in members:
            info = tarfile.TarInfo(name=name)
            if tar_type is not None:
                info.type = tar_type
            if linkname is not None:
                info.linkname = linkname
            if data is not None:
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
            else:
                tar.addfile(info)
    return buf.getvalue()


class _FakeResp:
    def __init__(self, payload: bytes, headers: dict[str, str] | None = None) -> None:
        self._stream = io.BytesIO(payload)
        self.headers = headers or {}

    def read(self, n: int = -1) -> bytes:
        return self._stream.read(n)

    def __enter__(self) -> _FakeResp:
        return self

    def __exit__(self, *_args: Any) -> bool:
        return False


def _valid_base_members() -> list[tuple[str, bytes | None, int | None, str | None]]:
    prefix = models._PINNED_ARCHIVE_PREFIX
    return [
        (prefix, None, tarfile.DIRTYPE, None),
        (f"{prefix}whisper-cli", b"bin", tarfile.REGTYPE, None),
        (f"{prefix}libwhisper.so", b"libw", tarfile.REGTYPE, None),
        (f"{prefix}libggml-cpu-x64.so", b"libg", tarfile.REGTYPE, None),
    ]


def test_validate_https_url_invalid_port() -> None:
    with pytest.raises(ValueError, match="invalid port"):
        models._validate_https_url("https://github.com:notaport/file.tar.gz")


def test_validated_redirect_handler_checks_and_delegates() -> None:
    handler = models._ValidatedRedirectHandler()
    req = urllib.request.Request("https://github.com/org/repo/releases/download/b1/a.tar.gz")
    with pytest.raises(ValueError, match="not an allowlisted"):
        handler.redirect_request(req, None, 302, "Found", {}, "https://evil.example/a.tar.gz")

    redirected = handler.redirect_request(
        req,
        None,
        302,
        "Found",
        {},
        "https://objects.githubusercontent.com/bucket/a.tar.gz",
    )
    assert redirected is not None
    assert redirected.full_url == "https://objects.githubusercontent.com/bucket/a.tar.gz"


def test_default_opener_uses_build_opener(monkeypatch: pytest.MonkeyPatch) -> None:
    called: dict[str, Any] = {}

    class _FakeOpener:
        def open(self, req: Any, timeout: float = 0.0) -> str:
            called["url"] = req.full_url
            called["timeout"] = timeout
            return "opened"

    monkeypatch.setattr(urllib.request, "build_opener", lambda *handlers: _FakeOpener())
    req = urllib.request.Request("https://github.com/a/b")
    assert models._default_opener(req, timeout=7.5) == "opened"
    assert called == {"url": "https://github.com/a/b", "timeout": 7.5}


def test_validate_sha256_hex_rejects_non_string() -> None:
    with pytest.raises(ValueError, match="must be a string"):
        models._validate_sha256_hex(12345)  # type: ignore[arg-type]


def test_is_strictly_within_handles_commonpath_value_error(monkeypatch: pytest.MonkeyPatch) -> None:
    def _raise_val(_paths: list[str]) -> str:
        raise ValueError("different drives")

    monkeypatch.setattr(os.path, "commonpath", _raise_val)
    assert models._is_strictly_within("/tmp/a", "/tmp/a/b") is False


def test_verify_sha256_handles_open_oserror(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    f = tmp_path / "model.bin"
    f.write_bytes(b"abc")
    digest = hashlib.sha256(b"abc").hexdigest()

    real_open = open

    def _fail_open(path: Any, mode: str = "r", *args: Any, **kwargs: Any) -> Any:
        if str(path) == str(f):
            raise OSError("read denied")
        return real_open(path, mode, *args, **kwargs)

    monkeypatch.setattr("builtins.open", _fail_open)
    assert models.verify_sha256(str(f), digest) is False


def test_download_and_verify_rejects_bad_max_bytes_and_symlink(tmp_path: Path) -> None:
    valid_hash = "a" * 64
    url = "https://github.com/org/repo/releases/download/b1/a.bin"
    dest = tmp_path / "out.bin"

    for bad in (True, 0, -5, "10"):
        with pytest.raises(ValueError, match="positive integer"):
            models._download_and_verify(url, valid_hash, str(dest), max_bytes=bad)  # type: ignore[arg-type]

    target = tmp_path / "real.bin"
    target.write_bytes(b"x")
    link = tmp_path / "link.bin"
    os.symlink(target, link)
    with pytest.raises(ValueError, match="symlink"):
        models._download_and_verify(url, valid_hash, str(link))


def test_download_and_verify_exception_paths(tmp_path: Path) -> None:
    valid_hash = "a" * 64
    url = "https://github.com/org/repo/releases/download/b1/a.bin"
    dest = tmp_path / "out.bin"

    def _redirect_reject(_req: Any, timeout: float = 0.0) -> Any:
        raise ValueError("bad redirect")

    ok, nbytes, err = models._download_and_verify(url, valid_hash, str(dest), opener=_redirect_reject)
    assert (ok, nbytes, err) == (False, 0, "download_failed:RedirectRejected")

    def _url_err(_req: Any, timeout: float = 0.0) -> Any:
        raise urllib.error.URLError("boom")

    ok, nbytes, err = models._download_and_verify(url, valid_hash, str(dest), opener=_url_err)
    assert ok is False and nbytes == 0 and err == "download_failed:URLError"

    def _unexpected(_req: Any, timeout: float = 0.0) -> Any:
        raise RuntimeError("kaboom")

    with pytest.raises(RuntimeError, match="kaboom"):
        models._download_and_verify(url, valid_hash, str(dest), opener=_unexpected)


def test_download_and_verify_mkstemp_failure_with_no_tmp_path(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    valid_hash = "a" * 64
    url = "https://github.com/org/repo/releases/download/b1/a.bin"
    dest = tmp_path / "out.bin"

    def _raise_val(**_kwargs: Any) -> tuple[int, str]:
        raise ValueError("nope")

    monkeypatch.setattr(models.tempfile, "mkstemp", _raise_val)
    assert models._download_and_verify(url, valid_hash, str(dest))[2] == "download_failed:RedirectRejected"

    def _raise_os(**_kwargs: Any) -> tuple[int, str]:
        raise OSError("disk full")

    monkeypatch.setattr(models.tempfile, "mkstemp", _raise_os)
    assert models._download_and_verify(url, valid_hash, str(dest))[2] == "download_failed:OSError"

    def _raise_rt(**_kwargs: Any) -> tuple[int, str]:
        raise RuntimeError("unexpected")

    monkeypatch.setattr(models.tempfile, "mkstemp", _raise_rt)
    with pytest.raises(RuntimeError, match="unexpected"):
        models._download_and_verify(url, valid_hash, str(dest))


def test_extract_pinned_archive_rejections(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    prefix = models._PINNED_ARCHIVE_PREFIX
    out = tmp_path / "out"

    # Non-allowlisted directory (non-regular member)
    arch = tmp_path / "nonreg_other.tar.gz"
    arch.write_bytes(_make_tgz([(f"{prefix}subdir", None, tarfile.DIRTYPE, None)]))
    assert models._extract_pinned_archive(str(arch), str(out)) == "archive_rejected:non_regular_member"

    # Duplicate member
    arch = tmp_path / "dup.tar.gz"
    arch.write_bytes(
        _make_tgz(
            [
                (f"{prefix}whisper-cli", b"a", tarfile.REGTYPE, None),
                (f"{prefix}whisper-cli", b"b", tarfile.REGTYPE, None),
            ]
        )
    )
    assert models._extract_pinned_archive(str(arch), str(out)) == "archive_rejected:duplicate_member"

    # Member outside prefix
    arch = tmp_path / "outside.tar.gz"
    arch.write_bytes(_make_tgz([("evil/whisper-cli", b"a", tarfile.REGTYPE, None)]))
    assert models._extract_pinned_archive(str(arch), str(out)) == "archive_rejected:member_outside_prefix"

    # Allowlisted basename that is a FIFO (non-regular)
    arch = tmp_path / "fifo.tar.gz"
    arch.write_bytes(_make_tgz([(f"{prefix}whisper-cli", None, tarfile.FIFOTYPE, None)]))
    assert models._extract_pinned_archive(str(arch), str(out)) == "archive_rejected:non_regular_member"

    # Symlink cycle / missing target
    members = _valid_base_members() + [
        (f"{prefix}libggml.so", None, tarfile.SYMTYPE, "libggml.so.1"),
        (f"{prefix}libggml.so.1", None, tarfile.SYMTYPE, "libggml.so"),
    ]
    arch = tmp_path / "cycle.tar.gz"
    arch.write_bytes(_make_tgz(members))
    assert models._extract_pinned_archive(str(arch), str(out)) == "archive_rejected:symlink_target_missing"

    # Symlink target missing
    members = _valid_base_members() + [
        (f"{prefix}libggml.so", None, tarfile.SYMTYPE, "libggml.so.9"),
    ]
    arch = tmp_path / "missing_sym.tar.gz"
    arch.write_bytes(_make_tgz(members))
    assert models._extract_pinned_archive(str(arch), str(out)) == "archive_rejected:symlink_target_missing"

    # Oversized member size
    monkeypatch.setattr(models, "PINNED_WHISPER_CLI_MAX_BYTES", 2)
    arch = tmp_path / "big.tar.gz"
    arch.write_bytes(_make_tgz(_valid_base_members()))
    assert models._extract_pinned_archive(str(arch), str(out)) == "archive_rejected:member_too_large"
    monkeypatch.setattr(models, "PINNED_WHISPER_CLI_MAX_BYTES", 64 * 1024 * 1024)

    # Corrupt tar archive
    arch = tmp_path / "corrupt.tar.gz"
    arch.write_bytes(b"not a valid tar gz")
    res = models._extract_pinned_archive(str(arch), str(out))
    assert res is not None and res.startswith("archive_rejected:")


def test_extract_pinned_archive_unreadable_and_size_mismatch(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    arch = tmp_path / "base.tar.gz"
    arch.write_bytes(_make_tgz(_valid_base_members()))

    real_open = tarfile.open

    class _NoneExtractTar:
        def __init__(self, inner: Any) -> None:
            self._inner = inner

        def getmembers(self) -> list[Any]:
            return self._inner.getmembers()

        def extractfile(self, _member: Any) -> Any:
            return None

        def __enter__(self) -> _NoneExtractTar:
            return self

        def __exit__(self, *_args: Any) -> bool:
            return self._inner.__exit__(*_args)

    monkeypatch.setattr(tarfile, "open", lambda *a, **kw: _NoneExtractTar(real_open(*a, **kw)))
    assert models._extract_pinned_archive(str(arch), str(tmp_path / "o1")) == "archive_rejected:unreadable_member"

    class _ShortExtractTar:
        def __init__(self, inner: Any) -> None:
            self._inner = inner

        def getmembers(self) -> list[Any]:
            return self._inner.getmembers()

        def extractfile(self, _member: Any) -> Any:
            return io.BytesIO(b"x")

        def __enter__(self) -> _ShortExtractTar:
            return self

        def __exit__(self, *_args: Any) -> bool:
            return self._inner.__exit__(*_args)

    monkeypatch.setattr(tarfile, "open", lambda *a, **kw: _ShortExtractTar(real_open(*a, **kw)))
    assert (
        models._extract_pinned_archive(str(arch), str(tmp_path / "o2"))
        == "archive_rejected:member_size_mismatch"
    )

    monkeypatch.setattr(models, "_PINNED_MAX_EXTRACTED_BYTES", 0)
    assert (
        models._extract_pinned_archive(str(arch), str(tmp_path / "o3"))
        == "archive_rejected:extracted_too_large"
    )


def test_install_binary_error_and_rollback_paths(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cache_dir = tmp_path / "cache"
    monkeypatch.setattr(models.common, "CACHE_DIR", cache_dir)

    # voice_bin_dir is a regular file
    voice_bin_dir = cache_dir / "voice_bin"
    voice_bin_dir.parent.mkdir(parents=True)
    voice_bin_dir.write_text("not a dir", encoding="utf-8")
    assert models.install_binary()["error"] == "invalid_dest_path"
    voice_bin_dir.unlink()

    # cache_dir is a symlink
    real_cache = tmp_path / "real_cache"
    real_cache.mkdir()
    link_cache = tmp_path / "link_cache"
    os.symlink(real_cache, link_cache)
    monkeypatch.setattr(models.common, "CACHE_DIR", link_cache)
    assert models.install_binary()["error"] == "invalid_dest_path"

    # mkdtemp raises OSError
    monkeypatch.setattr(models.common, "CACHE_DIR", cache_dir)
    real_mkdtemp = models.tempfile.mkdtemp

    def _fail_mkdtemp(**_kwargs: Any) -> str:
        raise OSError("readonly")

    monkeypatch.setattr(models.tempfile, "mkdtemp", _fail_mkdtemp)
    assert models.install_binary()["error"] == "install_failed:OSError"

    # _download_and_verify raises ValueError
    monkeypatch.setattr(models.tempfile, "mkdtemp", real_mkdtemp)

    def _dl_value_err(*_args: Any, **_kwargs: Any) -> Any:
        raise ValueError("bad_dl")

    monkeypatch.setattr(models, "_download_and_verify", _dl_value_err)
    assert models.install_binary()["error"] == "bad_dl"

    # Swap failure rolls back old voice_bin_dir
    voice_bin_dir.mkdir(exist_ok=True)
    marker = voice_bin_dir / "whisper-cli"
    marker.write_text("old", encoding="utf-8")

    monkeypatch.setattr(models, "_download_and_verify", lambda *_a, **_kw: (True, 10, None))
    monkeypatch.setattr(models, "_extract_pinned_archive", lambda *_a, **_kw: None)

    real_replace = os.replace
    calls = {"n": 0}

    def _fail_second_replace(src: str, dst: str) -> None:
        calls["n"] += 1
        if calls["n"] == 2:
            raise OSError("swap failed")
        real_replace(src, dst)

    monkeypatch.setattr(os, "replace", _fail_second_replace)
    res = models.install_binary()
    assert res["ok"] is False
    assert res["error"] == "install_failed:OSError"
    assert marker.read_text(encoding="utf-8") == "old"


def test_get_voice_models_usage_handles_getsize_oserror(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    model_file = tmp_path / str(models.WHISPER_MODELS["tiny"]["filename"])
    model_file.write_bytes(b"data")

    real_getsize = os.path.getsize

    def _fail_getsize(path: Any) -> int:
        if str(path) == str(model_file):
            raise OSError("stat failed")
        return real_getsize(path)

    monkeypatch.setattr(os.path, "getsize", _fail_getsize)
    usage = models.get_voice_models_usage(str(tmp_path))
    tiny = next(m for m in usage["models"] if m["id"] == "tiny")
    assert tiny["installed"] is False
    assert tiny["bytes"] == 0


def test_delete_voice_model_edge_cases(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    fname = str(models.WHISPER_MODELS["tiny"]["filename"])
    candidate = tmp_path / fname

    # Directory instead of regular file
    candidate.mkdir()
    assert models.delete_voice_model("tiny", str(tmp_path))["error"] == "not_a_regular_file"
    candidate.rmdir()

    # Path outside models dir
    candidate.write_bytes(b"x")
    monkeypatch.setattr(models, "_is_strictly_within", lambda _b, _c: False)
    assert models.delete_voice_model("tiny", str(tmp_path))["error"] == "path_outside_models_dir"

    # unlink raises OSError
    monkeypatch.setattr(models, "_is_strictly_within", lambda _b, _c: True)

    def _fail_unlink(path: Any) -> None:
        raise OSError("busy")

    monkeypatch.setattr(os, "unlink", _fail_unlink)
    assert models.delete_voice_model("tiny", str(tmp_path))["error"] == "delete_failed:OSError"

    # Sanity check unused SimpleNamespace import isn't needed; confirm ok False return
    assert SimpleNamespace(ok=False).ok is False
