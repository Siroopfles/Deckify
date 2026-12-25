"""Pure-stdlib English and Dutch voice command intent parser."""

from __future__ import annotations

import re
from typing import Any

_WHITESPACE_RE = re.compile(r"\s+")
_EDGE_PUNCT_RE = re.compile(r"^[\s.,!?;:\"'`~()\[\]{}]+|[\s.,!?;:\"'`~()\[\]{}]+$")
_POLITE_FILLERS_RE = re.compile(
    r"^(?:please|alsjeblieft|aub|graag)\s+|\s+(?:please|alsjeblieft|aub|graag)$",
    re.IGNORECASE,
)

_EXACT_INTENTS: tuple[tuple[str, frozenset[str]], ...] = (
    ("pause", frozenset({"pause", "pauze", "pauzeer", "stop"})),
    ("resume", frozenset({"resume", "hervat", "continue", "doorgaan", "ga door"})),
    (
        "next",
        frozenset(
            {
                "next",
                "skip",
                "next track",
                "skip track",
                "volgende",
                "volgende nummer",
                "overslaan",
            }
        ),
    ),
    (
        "previous",
        frozenset(
            {
                "previous",
                "prev",
                "previous track",
                "go back",
                "vorige",
                "vorige nummer",
            }
        ),
    ),
    (
        "like",
        frozenset(
            {
                "like",
                "like this",
                "like track",
                "favorite",
                "favourite",
                "favoriet",
                "vind ik leuk",
            }
        ),
    ),
)

_MAX_TRANSCRIPT_CHARS = 500
_MAX_QUERY_CHARS = 200
_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")

_PLAY_PREFIXES: tuple[str, ...] = ("play ", "speel ")
_SEARCH_PREFIXES: tuple[str, ...] = (
    "search for ",
    "search ",
    "find ",
    "zoek naar ",
    "zoek ",
    "vind ",
)


def _normalize_text(text: str) -> str:
    collapsed = _WHITESPACE_RE.sub(" ", text).strip()
    return _EDGE_PUNCT_RE.sub("", collapsed).strip()


def _strip_fillers(text: str) -> str:
    prev = text
    while True:
        updated = _POLITE_FILLERS_RE.sub("", prev).strip()
        updated = _EDGE_PUNCT_RE.sub("", updated).strip()
        if updated == prev:
            return updated
        prev = updated


def parse_voice_intent(text: str) -> dict[str, Any]:
    """Parse a sanitized voice transcript into a structured EN/NL intent.

    Returns ``{"intent": str, "query": str, "raw_length": int}`` without logging
    or exposing raw transcript text.
    """
    raw = text if isinstance(text, str) else ""
    raw_length = len(raw)
    # Bound untrusted transcript size/control chars before any regex work.
    bounded = _CONTROL_RE.sub(" ", raw[:_MAX_TRANSCRIPT_CHARS])
    cleaned = _normalize_text(bounded)
    if not cleaned:
        return {"intent": "unknown", "query": "", "raw_length": raw_length}

    stripped = _strip_fillers(cleaned)
    if not stripped:
        return {"intent": "unknown", "query": "", "raw_length": raw_length}  # pragma: no cover -- dead

    lower = stripped.lower()

    for intent_name, phrases in _EXACT_INTENTS:
        if lower in phrases:
            return {"intent": intent_name, "query": "", "raw_length": raw_length}

    for prefix in _PLAY_PREFIXES:
        if lower.startswith(prefix):
            query = _strip_fillers(stripped[len(prefix) :])[:_MAX_QUERY_CHARS].strip()
            if query:
                return {"intent": "play", "query": query, "raw_length": raw_length}
            return {"intent": "resume", "query": "", "raw_length": raw_length}  # pragma: no cover -- dead

    for prefix in _SEARCH_PREFIXES:
        if lower.startswith(prefix):
            query = _strip_fillers(stripped[len(prefix) :])[:_MAX_QUERY_CHARS].strip()
            if query:
                return {"intent": "search", "query": query, "raw_length": raw_length}
            return {"intent": "unknown", "query": "", "raw_length": raw_length}  # pragma: no cover -- dead

    return {"intent": "search", "query": stripped[:_MAX_QUERY_CHARS].strip(), "raw_length": raw_length}
