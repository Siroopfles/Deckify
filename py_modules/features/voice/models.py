"""GGML Whisper model lifecycle manager with HTTPS + SHA256 verification."""

from __future__ import annotations

import contextlib
import hashlib
import os
import re
import shutil
import ssl
import tarfile
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from typing import Any

from py_modules.core import config as common

_SHA256_HEX_RE = re.compile(r"^[0-9a-fA-F]{64}$")
_CHUNK_SIZE = 65536

# D-01: the voice binary may only ever come from a pinned official HTTPS
# release with a mandatory non-empty SHA-256 verified before chmod 0o755.
# Gap-closure research (2026-12-17, see 47-04-SUMMARY.md): upstream
# ggml-org/whisper.cpp DOES publish an official Linux x86_64 binary since
# the v1.9 line -- whisper-bin-ubuntu-x64.tar.gz (ubuntu-22.04, glibc
# 2.34+, GGML_NATIVE=OFF + CPU-variant dispatch, RUNPATH $ORIGIN). The
# semver tags v1.9.3+ carry no assets; binaries land on the matching
# bNNNN build tags (b5130 == v1.9.4, commit 927cfce3). It is a tarball
# (whisper-cli + libwhisper/libggml*.so), not a bare binary, so
# install_binary() verifies the archive SHA-256 first and then extracts
# an allowlisted member set; nothing is chmodded or placed before the
# digest matches. Upstream publishes no checksums file; release
# artifacts carry GitHub attestations since ggml-org/whisper.cpp#3996
# (merged 2026-08-20). The digest below is the pin recorded for this
# exact asset by edjafarov/kiagent-core commit 09a9c28b; it MUST be
# re-confirmed against the GitHub asset digest / `gh attestation verify
# --repo ggml-org/whisper.cpp` before merge (the 2026-12-17 executor
# could not query GitHub: HTTP 429 hard stop). A wrong digest fails
# closed as sha256_mismatch and installs nothing. Never invent a digest.
PINNED_WHISPER_CLI_URL = (
    "https://github.com/ggml-org/whisper.cpp/releases/download/"
    "b5130/whisper-bin-ubuntu-x64.tar.gz"
)
PINNED_WHISPER_CLI_SHA256 = "53e7fd8b5764edad916b8848dd0af6abb1ff1d3b86c899e79c78652412536c32"
PINNED_WHISPER_CLI_MAX_BYTES = 64 * 1024 * 1024
# Archive layout of the pinned asset: every member lives under this
# prefix; only allowlisted basenames are extracted (whisper-server,
# quantize, bench etc. from build/bin are deliberately not installed).
_PINNED_ARCHIVE_PREFIX = "whisper-bin-ubuntu-x64/"
_PINNED_MEMBER_RE = re.compile(
    r"^(whisper-cli|LICENSE|libwhisper\.so(\.[0-9]+)*"
    r"|libggml(-[a-z0-9-]+)?\.so(\.[0-9]+)*)$"
)
_PINNED_MAX_MEMBERS = 64
_PINNED_MAX_EXTRACTED_BYTES = 128 * 1024 * 1024

# Exact HTTPS hosts a pinned voice download (or a validated redirect hop
# from one) may touch. Anything else is refused before any byte is read.
_ALLOWED_DOWNLOAD_HOSTS = frozenset(
    {
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
        "huggingface.co",
        "cdn-lfs.huggingface.co",
        "cdn-lfs-us-1.huggingface.co",
        "cas-bridge.xethub.hf.co",
    }
)
_MAX_REDIRECTS = 5

# Centralized upstream model metadata. The ggml model files live on
# HuggingFace under ggerganov/whisper.cpp (the repo did not move to the
# ggml-org HF org); URLs are pinned to the immutable revision below
# instead of mutable main. SHA-256 digests are the Hub LFS/Xet hashes
# for that revision, corroborated 2026-12-17 across the official HF
# blob page (tiny) and multiple independent byte-for-byte mirrors
# (cgerdes/whisper.cpp-mirror, Rekody/rekody-models,
# Glimpse-Dictation/*-coreml); see 47-04-SUMMARY.md. download_model
# still rejects an empty digest fail-closed.
_WHISPER_MODEL_REVISION = "5359861c739e955e79d9a303bcbc70fb988958b1"
WHISPER_MODELS: dict[str, dict[str, Any]] = {
    "tiny": {
        "id": "tiny",
        "filename": "ggml-tiny.bin",
        "size_mb": 75,
        "handheld_warning": False,
        "url": (
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/"
            f"{_WHISPER_MODEL_REVISION}/ggml-tiny.bin"
        ),
        "sha256": "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
    },
    "base": {
        "id": "base",
        "filename": "ggml-base.bin",
        "size_mb": 142,
        "handheld_warning": False,
        "url": (
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/"
            f"{_WHISPER_MODEL_REVISION}/ggml-base.bin"
        ),
        "sha256": "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    },
    "small": {
        "id": "small",
        "filename": "ggml-small.bin",
        "size_mb": 466,
        "handheld_warning": True,
        "url": (
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/"
            f"{_WHISPER_MODEL_REVISION}/ggml-small.bin"
        ),
        "sha256": "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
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
    host = (parsed.hostname or "").lower()
    if host not in _ALLOWED_DOWNLOAD_HOSTS:
        raise ValueError("Download host is not an allowlisted official release host")
    if parsed.username or parsed.password:
        raise ValueError("Download URL must not carry credentials")
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("Download URL has an invalid port") from exc
    if port not in (None, 443):
        raise ValueError("Download URL must use the default HTTPS port")
    if parsed.fragment:
        raise ValueError("Download URL must not carry a fragment")
    return cleaned


class _ValidatedRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Follow redirects only to allowlisted HTTPS hosts, bounded hops."""

    max_redirections = _MAX_REDIRECTS

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001, ANN202
        # Raises ValueError for http downgrade / non-allowlisted hosts,
        # which _download_and_verify surfaces as a failed download.
        _validate_https_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _default_opener(req: urllib.request.Request, timeout: float = 120.0) -> Any:
    """Open ``req`` with proxy env ignored and redirects host-validated."""
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        _ValidatedRedirectHandler(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()),
    )
    return opener.open(req, timeout=timeout)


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
    max_bytes: int = PINNED_WHISPER_CLI_MAX_BYTES,
) -> tuple[bool, int, str | None]:
    valid_url = _validate_https_url(url)
    # Empty/unpinned digests are refused here, before any network or chmod.
    valid_hash = _validate_sha256_hex(expected_sha256)
    if isinstance(max_bytes, bool) or not isinstance(max_bytes, int) or max_bytes <= 0:
        raise ValueError("max_bytes must be a positive integer")
    if os.path.islink(dest_path):
        raise ValueError("Destination must not be a symlink")

    dest_dir = os.path.dirname(os.path.abspath(dest_path)) or "."
    os.makedirs(dest_dir, exist_ok=True)
    if os.path.islink(dest_dir):
        raise ValueError("Destination directory must not be a symlink")

    open_fn = opener or _default_opener
    tmp_path: str | None = None
    total_bytes = 0
    try:
        fd, tmp_path = tempfile.mkstemp(prefix=".dl-", dir=dest_dir)
        digest = hashlib.sha256()
        with os.fdopen(fd, "wb") as out_fh:
            req = urllib.request.Request(valid_url, method="GET")  # noqa: S310
            with open_fn(req, timeout=timeout_sec) as resp:
                headers = getattr(resp, "headers", None)
                declared = headers.get("Content-Length") if headers is not None else None
                if declared is not None:
                    try:
                        if int(declared) > max_bytes:
                            return False, 0, "download_too_large"
                    except (TypeError, ValueError):
                        return False, 0, "download_failed:BadContentLength"
                while True:
                    chunk = resp.read(_CHUNK_SIZE)
                    if not chunk:
                        break
                    total_bytes += len(chunk)
                    if total_bytes > max_bytes:
                        with contextlib.suppress(OSError):
                            os.unlink(tmp_path)
                        tmp_path = None
                        return False, 0, "download_too_large"
                    out_fh.write(chunk)
                    digest.update(chunk)

        if digest.hexdigest().lower() != valid_hash:
            with contextlib.suppress(OSError):
                os.unlink(tmp_path)
            return False, 0, "sha256_mismatch"

        with open(tmp_path, "rb") as fh:
            os.fsync(fh.fileno())
        os.chmod(tmp_path, file_mode)
        os.replace(tmp_path, dest_path)
        tmp_path = None
        return True, total_bytes, None
    except ValueError:
        # Redirect to a non-allowlisted host raised inside the opener.
        if tmp_path:
            with contextlib.suppress(OSError):
                os.unlink(tmp_path)
        return False, 0, "download_failed:RedirectRejected"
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
    opener: UrlOpener | None = None,
    timeout_sec: float = 120.0,
) -> dict[str, Any]:
    """Download and SHA256-verify a Whisper GGML model atomically.

    URL and digest come exclusively from the pinned ``WHISPER_MODELS``
    catalog (D-01); callers cannot supply either. An empty pinned digest
    fails closed in ``_download_and_verify`` before any download.
    """
    valid_id = validate_model_id(model_id)
    meta = WHISPER_MODELS[valid_id]
    target_dir = models_dir if models_dir is not None else get_model_dir()
    dest_path = os.path.join(target_dir, str(meta["filename"]))
    model_url = str(meta["url"])
    model_sha256 = str(meta["sha256"])
    # Catalog size plus headroom; a larger body is refused mid-stream.
    max_bytes = int(meta["size_mb"]) * 1024 * 1024 + 16 * 1024 * 1024

    try:
        ok, size_bytes, err = _download_and_verify(
            model_url,
            model_sha256,
            dest_path,
            file_mode=0o644,
            opener=opener,
            timeout_sec=timeout_sec,
            max_bytes=max_bytes,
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


def get_voice_bin_path() -> str:
    """Return the only path the pinned voice binary may be installed to."""
    return os.path.join(str(common.CACHE_DIR), "voice_bin", "whisper-cli")


def _extract_pinned_archive(archive_path: str, out_dir: str) -> str | None:
    """Extract the allowlisted members of the verified pinned tarball.

    Returns None on success or an error string. Pure-stdlib tarfile with
    manual member validation (no extractall): every member must live
    directly under the pinned prefix, only allowlisted basenames are
    written, hardlinks/devices/fifos/nested paths/traversal are refused,
    symlinks may only point at an allowlisted basename extracted from
    the same archive, and total extracted bytes are capped. Files are
    created O_EXCL and chmodded only here, after the archive digest has
    already been verified by the caller.
    """
    try:
        with tarfile.open(archive_path, "r:gz") as tar:
            members = tar.getmembers()
            if len(members) > _PINNED_MAX_MEMBERS:
                return "archive_rejected:too_many_members"
            files: dict[str, tarfile.TarInfo] = {}
            links: dict[str, str] = {}
            for member in members:
                name = member.name
                if member.isdir() and name.rstrip("/") == _PINNED_ARCHIVE_PREFIX.rstrip("/"):
                    continue
                if not name.startswith(_PINNED_ARCHIVE_PREFIX):
                    return "archive_rejected:member_outside_prefix"
                base = name[len(_PINNED_ARCHIVE_PREFIX) :]
                if not base or "/" in base or base in (".", ".."):
                    return "archive_rejected:nested_member"
                if not _PINNED_MEMBER_RE.match(base):
                    # Other build/bin payloads (whisper-server, quantize,
                    # libparakeet.so symlinks, ...) are not installed; skip
                    # regular files and symlinks only.
                    if member.isfile() or member.issym():
                        continue
                    return "archive_rejected:non_regular_member"
                if base in files or base in links:
                    return "archive_rejected:duplicate_member"
                if member.isfile():
                    if member.size < 0 or member.size > PINNED_WHISPER_CLI_MAX_BYTES:
                        return "archive_rejected:member_too_large"
                    files[base] = member
                elif member.issym():
                    target = member.linkname
                    if "/" in target or not _PINNED_MEMBER_RE.match(target):
                        return "archive_rejected:symlink_target"
                    links[base] = target
                else:
                    return "archive_rejected:non_regular_member"
            # A usable install needs the CLI, libwhisper and a ggml CPU
            # backend variant; anything less fails closed, not half-broken.
            if "whisper-cli" not in files:
                return "archive_rejected:no_whisper_cli"
            if not any(n.startswith("libwhisper.so") for n in files):
                return "archive_rejected:no_libwhisper"
            if not any(n.startswith("libggml-cpu") for n in files):
                return "archive_rejected:no_ggml_cpu_backend"
            for start in links:
                cur = links[start]
                seen = {start}
                while cur in links:
                    if cur in seen:
                        return "archive_rejected:symlink_target_missing"
                    seen.add(cur)
                    cur = links[cur]
                if cur not in files:
                    return "archive_rejected:symlink_target_missing"
            os.makedirs(out_dir, exist_ok=False)
            total = 0
            for base, member in files.items():
                src = tar.extractfile(member)
                if src is None:
                    return "archive_rejected:unreadable_member"
                dest = os.path.join(out_dir, base)
                fd = os.open(dest, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
                written = 0
                with os.fdopen(fd, "wb") as out_fh, src:
                    while True:
                        chunk = src.read(_CHUNK_SIZE)
                        if not chunk:
                            break
                        written += len(chunk)
                        total += len(chunk)
                        if written > PINNED_WHISPER_CLI_MAX_BYTES or total > _PINNED_MAX_EXTRACTED_BYTES:
                            return "archive_rejected:extracted_too_large"
                        out_fh.write(chunk)
                    out_fh.flush()
                    os.fsync(out_fh.fileno())
                if written != member.size:
                    return "archive_rejected:member_size_mismatch"
                os.chmod(dest, 0o644 if base == "LICENSE" else 0o755)
            for base, target in links.items():
                os.symlink(target, os.path.join(out_dir, base))
    except (tarfile.TarError, EOFError, OSError) as exc:
        return f"archive_rejected:{type(exc).__name__}"
    return None


def install_binary(
    dest_path: str | None = None,
    opener: UrlOpener | None = None,
    timeout_sec: float = 120.0,
) -> dict[str, Any]:
    """Install the pinned official whisper-cli release (D-01).

    Takes no caller-supplied URL or digest: the download is pinned to
    ``PINNED_WHISPER_CLI_URL`` / ``PINNED_WHISPER_CLI_SHA256`` and the
    destination to ``CACHE_DIR/voice_bin/whisper-cli``. An empty pin
    fails closed with ``pinned_release_unavailable`` and downloads
    nothing. The pinned asset is a tarball: its SHA-256 is verified
    before any extraction, allowlisted members (whisper-cli + ggml
    shared libraries, RUNPATH $ORIGIN) are extracted into a staging
    directory, and the staging directory is swapped into place as
    ``voice_bin`` only on full success, so a failed install never
    replaces a working binary.
    """
    pinned_dest = get_voice_bin_path()
    if dest_path is not None and os.path.abspath(str(dest_path)) != os.path.abspath(pinned_dest):
        return {"ok": False, "path": None, "bytes": 0, "error": "invalid_dest_path"}
    if not PINNED_WHISPER_CLI_URL or not PINNED_WHISPER_CLI_SHA256:
        return {"ok": False, "path": None, "bytes": 0, "error": "pinned_release_unavailable"}

    voice_bin_dir = os.path.dirname(pinned_dest)
    cache_dir = os.path.dirname(voice_bin_dir)
    if os.path.islink(voice_bin_dir) or (os.path.exists(voice_bin_dir) and not os.path.isdir(voice_bin_dir)):
        return {"ok": False, "path": None, "bytes": 0, "error": "invalid_dest_path"}
    try:
        os.makedirs(cache_dir, exist_ok=True)
        if os.path.islink(cache_dir):
            return {"ok": False, "path": None, "bytes": 0, "error": "invalid_dest_path"}
        staging = tempfile.mkdtemp(prefix=".voice-bin-staging-", dir=cache_dir)
    except OSError as exc:
        return {"ok": False, "path": None, "bytes": 0, "error": f"install_failed:{type(exc).__name__}"}

    try:
        archive_path = os.path.join(staging, "whisper-bin-ubuntu-x64.tar.gz")
        try:
            ok, size_bytes, err = _download_and_verify(
                PINNED_WHISPER_CLI_URL,
                PINNED_WHISPER_CLI_SHA256,
                archive_path,
                file_mode=0o600,
                opener=opener,
                timeout_sec=timeout_sec,
                max_bytes=PINNED_WHISPER_CLI_MAX_BYTES,
            )
        except ValueError as exc:
            return {"ok": False, "path": None, "bytes": 0, "error": str(exc)}
        if not ok:
            return {"ok": False, "path": None, "bytes": 0, "error": err}

        staged_bin = os.path.join(staging, "voice_bin")
        extract_err = _extract_pinned_archive(archive_path, staged_bin)
        if extract_err is not None:
            return {"ok": False, "path": None, "bytes": 0, "error": extract_err}

        # Swap staging into place; keep the previous install until the
        # new one is fully in position, roll back on failure.
        old_bin = os.path.join(staging, "voice_bin.old")
        moved_old = False
        try:
            if os.path.isdir(voice_bin_dir):
                os.replace(voice_bin_dir, old_bin)
                moved_old = True
            os.replace(staged_bin, voice_bin_dir)
        except OSError as exc:
            if moved_old and not os.path.exists(voice_bin_dir):
                with contextlib.suppress(OSError):
                    os.replace(old_bin, voice_bin_dir)
            return {"ok": False, "path": None, "bytes": 0, "error": f"install_failed:{type(exc).__name__}"}
        return {"ok": True, "path": pinned_dest, "bytes": size_bytes, "error": None}
    finally:
        shutil.rmtree(staging, ignore_errors=True)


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
