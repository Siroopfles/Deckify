"""Central structured rotating logging with secret redaction and correlation IDs."""
from __future__ import annotations

import contextlib
import logging
import os
import re
import uuid
from contextvars import ContextVar
from logging.handlers import RotatingFileHandler
from typing import Any

correlation_id_var: ContextVar[str] = ContextVar("correlation_id", default="-")

_REDACTED = "[REDACTED]"

_SECRET_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    # OAuth query parameters (e.g. ?code=...&code_verifier=...)
    (
        re.compile(
            r"([?&](?:code|code_verifier|access_token|refresh_token|client_secret|spotify_client_id|ha_webhook_token|ha_mqtt_password)=)([^&\s\"']+)",
            re.IGNORECASE,
        ),
        rf"\1{_REDACTED}",
    ),
    # Authorization: Bearer <token>
    (
        re.compile(r"\bBearer\s+[A-Za-z0-9._~+/=-]+", re.IGNORECASE),
        f"Bearer {_REDACTED}",
    ),
    # JSON / key-value secret fields
    (
        re.compile(
            r"([\"']?(?:access_token|refresh_token|code_verifier|client_secret|spotify_client_id|ha_webhook_token|ha_mqtt_username|ha_mqtt_password|password)[\"']?\s*[:=]\s*[\"']?)([^\"'\s&,}\]]+)",
            re.IGNORECASE,
        ),
        rf"\1{_REDACTED}",
    ),
)

_LOG_FORMAT = "%(asctime)s %(levelname)s [%(correlation_id)s] %(name)s: %(message)s"


def new_correlation_id() -> str:
    """Return a short 8-character hex correlation ID for an RPC or task."""
    return uuid.uuid4().hex[:8]


def redact_text(text: str) -> str:
    """Scrub OAuth tokens, Bearer headers, client IDs, and PKCE verifiers from text."""
    if not isinstance(text, str) or not text:
        return text
    result = text
    for pattern, replacement in _SECRET_PATTERNS:
        result = pattern.sub(replacement, result)
    return result


class CorrelationIdFilter(logging.Filter):
    """Attach the active correlation_id ContextVar to every LogRecord."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.correlation_id = correlation_id_var.get()
        return True


class RedactingFilter(logging.Filter):
    """Format %-style args and redact secrets before a LogRecord hits disk."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            msg = record.getMessage()
        except Exception:
            msg = str(record.msg)
        record.msg = redact_text(msg)
        record.args = ()
        if record.exc_text:
            record.exc_text = redact_text(record.exc_text)
        return True


class RedactingFormatter(logging.Formatter):
    """Formatter that also redacts secrets in formatted exception tracebacks."""

    def format(self, record: logging.LogRecord) -> str:
        formatted = super().format(record)
        return redact_text(formatted)


class SecureRotatingFileHandler(RotatingFileHandler):
    """RotatingFileHandler that enforces 0o600 permissions on every new/rotated log file."""

    def _open(self) -> Any:
        stream = super()._open()
        with contextlib.suppress(OSError):
            os.chmod(self.baseFilename, 0o600)
        return stream

    def doRollover(self) -> None:
        super().doRollover()
        with contextlib.suppress(OSError):
            os.chmod(self.baseFilename, 0o600)


def setup_logging(
    log_dir: str,
    max_bytes: int = 5 * 1024 * 1024,
    backup_count: int = 3,
    logger_name: str | None = "deckify",
) -> RotatingFileHandler:
    """Configure a SecureRotatingFileHandler with CorrelationIdFilter, RedactingFilter, and RedactingFormatter."""
    os.makedirs(log_dir, mode=0o700, exist_ok=True)
    log_path = os.path.join(log_dir, "deckify.log")

    handler = SecureRotatingFileHandler(
        log_path,
        maxBytes=max_bytes,
        backupCount=backup_count,
        encoding="utf-8",
    )
    with contextlib.suppress(OSError):
        os.chmod(log_path, 0o600)

    handler.setFormatter(RedactingFormatter(_LOG_FORMAT))
    handler.addFilter(CorrelationIdFilter())
    handler.addFilter(RedactingFilter())

    if logger_name:
        target_logger = logging.getLogger(logger_name)
        if target_logger.level == logging.NOTSET:
            target_logger.setLevel(logging.INFO)
        target_logger.addHandler(handler)

    return handler
