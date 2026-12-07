"""Shared offline VCR cassette helper with automatic token scrubbing (TEST-04, D-02)."""

from __future__ import annotations

import json
from typing import Any

try:
    import vcr

    HAS_VCR = True
except ImportError:  # pragma: no cover - allows unittest discovery without vcrpy
    vcr = None  # type: ignore[assignment]
    HAS_VCR = False

SCRUB_KEYS = ("access_token", "refresh_token", "client_secret")


def _scrub_json_value(value: Any) -> Any:
    if isinstance(value, dict):
        return {
            k: ("REDACTED" if k in SCRUB_KEYS else _scrub_json_value(v))
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [_scrub_json_value(item) for item in value]
    return value


def _scrub_response(response: dict) -> dict:
    """Scrub sensitive OAuth token fields from recorded JSON response bodies."""
    headers = response.get("headers")
    if isinstance(headers, dict):
        for hdr in list(headers.keys()):
            if hdr.lower() in ("authorization", "set-cookie"):
                headers[hdr] = ["REDACTED"]

    body = response.get("body", {}).get("string")
    if isinstance(body, (bytes, str)):
        try:
            text = body.decode("utf-8") if isinstance(body, bytes) else body
            data = json.loads(text)
            scrubbed = _scrub_json_value(data)
            encoded = json.dumps(scrubbed)
            response["body"]["string"] = (
                encoded.encode("utf-8") if isinstance(body, bytes) else encoded
            )
        except Exception:
            pass
    return response


if HAS_VCR:
    deckify_vcr = vcr.VCR(
        cassette_library_dir="tests/fixtures/vcr/python",
        record_mode="none",
        filter_headers=[("authorization", "Bearer REDACTED"), ("cookie", "REDACTED")],
        filter_post_data_parameters=["client_secret", "refresh_token", "code"],
        before_record_response=_scrub_response,
    )
else:  # pragma: no cover
    deckify_vcr = None
