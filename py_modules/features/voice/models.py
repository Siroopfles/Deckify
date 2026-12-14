"""GGML Whisper model lifecycle manager with HTTPS + SHA256 verification."""

from __future__ import annotations

import contextlib
import hashlib
import os
import re
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from typing import Any

from py_modules.core import config as common

_SHA256_HEX_RE = re.compile(r"^[0-9a-fA-F]{64}$")
_CHUNK_SIZE = 65536

# Centralized upstream release metadata (ggml-org/whisper.cpp on HuggingFace).
# SHA256 digests are intentionally left empty until verified/pinned against the
# exact upstream release artifacts; download_model rejects empty digests.
WHISPER_MODELS: dict[str, dict[str, Any]] = {
    "tiny": {
        "id": "tiny",
        "filename": "ggml-tiny.bin",
        "size_mb": 75,
        "handheld_warning": False,
        "url": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",
        "sha256": "",
    },
    "base": {
        "id": "base",
        "filename": "ggml-base.bin",
        "size_mb": 142,
        "handheld_warning": False,
        "url": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
        "sha256": "",
    },
    "small": {
        "id": "small",
        "filename": "ggml-small.bin",
        "size_mb": 466,
        "handheld_warning": True,
        "url": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
        "sha256": "",
    },
}

UrlOpener = Callable[..., Any]


def get_model_dir() -> str:
    """Return the Deckify cache directory for downloaded Whisper GGML models."""
    return os.path.join(str(common.CACHE_DIR), "voice_models")


def validate_model_id(model_id: str) -> str:
    """Validate that ``model_id`` is one of the allowed GGML model identifiers."""
    if not isinstance(model_id, str):
        raise ValueError(f"Invalid model_id: {model_id!r}")
    normalized = model_id.strip().lower()
    if normalized not in WHISPER_MODELS:
        raise ValueError(f"Unsupported voice model_id: {model_id!r}")
    return normalized


def _validate_https_url(url: str) -> str:
    if not isinstance(url, str):
        raise ValueError("URL must be a string")
    cleaned = url.strip()
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme.lower() != "https" or not parsed.netloc:
        raise ValueError("Only valid https:// URLs are permitted")
    return cleaned


def _validate_sha256_hex(expected_hex: str) -> str:
    if not isinstance(expected_hex, str):
        raise ValueError("SHA256 digest must be a string")
    cleaned = expected_hex.strip().lower()
    if not _SHA256_HEX_RE.match(cleaned):
        raise ValueError("Expected SHA256 digest must be a 64-character hex string")
    return cleaned


def _is_strictly_within(base_dir: str, candidate_path: str) -> bool:
    base_real = os.path.realpath(base_dir)
    cand_real = os.path.realpath(candidate_path)
    try:
        common_path = os.path.commonpath([base_real, cand_real])
    except ValueError:
        return False
    return common_path == base_real and cand_real != base_real


def resolve_model_path(model_id: str, models_dir: str | None = None) -> str:
    """Return the expected filesystem path for ``model_id`` inside ``models_dir``."""
    valid_id = validate_model_id(model_id)
    target_dir = models_dir if models_dir is not None else get_model_dir()
    return os.path.join(target_dir, str(WHISPER_MODELS[valid_id]["filename"]))


def verify_sha256(path: str, expected_hex: str) -> bool:
    """Stream-hash ``path`` with SHA256 and compare case-insensitively to ``expected_hex``."""
    try:
        expected = _validate_sha256_hex(expected_hex)
    except ValueError:
        return False
    if not path or not os.path.isfile(path):
        return False
    digest = hashlib.sha256()
    try:
        with open(path, "rb") as fh:
            while True:
                chunk = fh.read(_CHUNK_SIZE)
                if not chunk:
                    break
                digest.update(chunk)
    except OSError:
        return False
    return digest.hexdigest().lower() == expected


def _download_and_verify(
    url: str,
    expected_sha256: str,
    dest_path: str,
    *,
    file_mode: int = 0o644,
    opener: UrlOpener | None = None,
    timeout_sec: float = 120.0,
) -> tuple[bool, int, str | None]:
    valid_url = _validate_https_url(url)
    valid_hash = _validate_sha256_hex(expected_sha256)

    dest_dir = os.path.dirname(os.path.abspath(dest_path)) or "."
    os.makedirs(dest_dir, exist_ok=True)

    open_fn = opener or urllib.request.urlopen
    tmp_path: str | None = None
    total_bytes = 0
    try:
        fd, tmp_path = tempfile.mkstemp(prefix=".dl-", dir=dest_dir)
        digest = hashlib.sha256()
        with os.fdopen(fd, "wb") as out_fh:
            req = urllib.request.Request(valid_url, method="GET")  # noqa: S310
            with open_fn(req, timeout=timeout_sec) as resp:
                while True:
                    chunk = resp.read(_CHUNK_SIZE)
                    if not chunk:
                        break
                    out_fh.write(chunk)
                    digest.update(chunk)
                    total_bytes += len(chunk)

        if digest.hexdigest().lower() != valid_hash:
            with contextlib.suppress(OSError):
                os.unlink(tmp_path)
            return False, 0, "sha256_mismatch"

        os.chmod(tmp_path, file_mode)
        os.replace(tmp_path, dest_path)
        tmp_path = None
        return True, total_bytes, None
    except (urllib.error.URLError, OSError, TimeoutError) as exc:
        if tmp_path:
            with contextlib.suppress(OSError):
                os.unlink(tmp_path)
        return False, 0, f"download_failed:{type(exc).__name__}"
    except Exception:
        if tmp_path:
            with contextlib.suppress(OSError):
                os.unlink(tmp_path)
        raise


def download_model(
    model_id: str,
    models_dir: str | None = None,
    url: str | None = None,
    expected_sha256: str | None = None,
    opener: UrlOpener | None = None,
    timeout_sec: float = 120.0,
) -> dict[str, Any]:
    """Download and SHA256-verify a Whisper GGML model atomically."""
    valid_id = validate_model_id(model_id)
    meta = WHISPER_MODELS[valid_id]
    target_dir = models_dir if models_dir is not None else get_model_dir()
    dest_path = os.path.join(target_dir, str(meta["filename"]))
    model_url = str(meta["url"] if url is None else url)
    model_sha256 = str(meta["sha256"] if expected_sha256 is None else expected_sha256)

    try:
        ok, size_bytes, err = _download_and_verify(
            model_url,
            model_sha256,
            dest_path,
            file_mode=0o644,
            opener=opener,
            timeout_sec=timeout_sec,
        )
    except ValueError as exc:
        return {
            "ok": False,
            "model_id": valid_id,
            "path": None,
            "bytes": 0,
            "error": str(exc),
        }

    return {
        "ok": ok,
        "model_id": valid_id,
        "path": dest_path if ok else None,
        "bytes": size_bytes if ok else 0,
        "error": err,
    }


def install_binary(
    url: str,
    expected_sha256: str,
    dest_path: str,
    opener: UrlOpener | None = None,
    timeout_sec: float = 120.0,
) -> dict[str, Any]:
    """Download, SHA256-verify, chmod ``0o755``, and atomically install a binary."""
    if not isinstance(dest_path, str):
        return {"ok": False, "path": None, "bytes": 0, "error": "invalid_dest_path"}
    cleaned_dest = dest_path.strip()
    if not cleaned_dest or "\x00" in cleaned_dest or cleaned_dest.startswith("-"):
        return {"ok": False, "path": None, "bytes": 0, "error": "invalid_dest_path"}

    try:
        ok, size_bytes, err = _download_and_verify(
            url,
            expected_sha256,
            cleaned_dest,
            file_mode=0o755,
            opener=opener,
            timeout_sec=timeout_sec,
        )
    except ValueError as exc:
        return {"ok": False, "path": None, "bytes": 0, "error": str(exc)}

    return {
        "ok": ok,
        "path": cleaned_dest if ok else None,
        "bytes": size_bytes if ok else 0,
        "error": err,
    }


def get_voice_models_usage(models_dir: str | None = None) -> dict[str, Any]:
    """Return disk usage and per-model installation status for ``models_dir``."""
    target_dir = models_dir if models_dir is not None else get_model_dir()
    total_bytes = 0
    total_files = 0
    models_status: list[dict[str, Any]] = []

    for model_id, meta in WHISPER_MODELS.items():
        path = os.path.join(target_dir, str(meta["filename"]))
        installed = False
        file_bytes = 0
        if os.path.isfile(path) and not os.path.islink(path) and _is_strictly_within(target_dir, path):
            try:
                file_bytes = int(os.path.getsize(path))
                installed = True
                total_bytes += file_bytes
                total_files += 1
            except OSError:
                installed = False
                file_bytes = 0
        models_status.append(
            {
                "id": model_id,
                "filename": meta["filename"],
                "size_mb": meta["size_mb"],
                "handheld_warning": bool(meta["handheld_warning"]),
                "installed": installed,
                "bytes": file_bytes,
                "path": path if installed else None,
            }
        )

    return {
        "bytes": total_bytes,
        "files": total_files,
        "path": target_dir,
        "models": models_status,
    }


def delete_voice_model(model_id: str, models_dir: str | None = None) -> dict[str, Any]:
    """Safely delete an installed GGML model inside ``models_dir``."""
    try:
        valid_id = validate_model_id(model_id)
    except ValueError as exc:
        return {"ok": False, "deleted_bytes": 0, "error": str(exc)}

    target_dir = models_dir if models_dir is not None else get_model_dir()
    candidate = os.path.join(target_dir, str(WHISPER_MODELS[valid_id]["filename"]))

    if os.path.islink(candidate):
        return {"ok": False, "deleted_bytes": 0, "error": "symlink_rejected"}

    if not os.path.exists(candidate):
        return {"ok": True, "deleted_bytes": 0, "error": None}

    if not _is_strictly_within(target_dir, candidate):
        return {"ok": False, "deleted_bytes": 0, "error": "path_outside_models_dir"}

    if not os.path.isfile(candidate):
        return {"ok": False, "deleted_bytes": 0, "error": "not_a_regular_file"}

    try:
        deleted_bytes = int(os.path.getsize(candidate))
        os.unlink(candidate)
        return {"ok": True, "deleted_bytes": deleted_bytes, "error": None}
    except OSError as exc:
        return {"ok": False, "deleted_bytes": 0, "error": f"delete_failed:{type(exc).__name__}"}
