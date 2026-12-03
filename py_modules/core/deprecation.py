"""Deduplicated session-scoped deprecation warning registry (ENG-04)."""

from dataclasses import dataclass
import threading
from typing import Any

from py_modules.core.decky_shim import decky

_UNSET = object()


@dataclass
class DeprecationWarningEntry:
    """Structured record for a single deprecated key/alias warning."""

    category: str
    key: str
    replacement: str
    remove_in: str
    message: str
    count: int = 1

    def to_dict(self) -> dict[str, Any]:
        """Serialize entry for diagnostics or dev-mode deprecation banner display."""
        return {
            "category": self.category,
            "key": self.key,
            "replacement": self.replacement,
            "remove_in": self.remove_in,
            "message": self.message,
            "count": self.count,
        }


class DeprecationRegistry:
    """Thread-safe registry emitting at most one warning per (category, key) per session."""

    def __init__(self, logger: Any = _UNSET) -> None:
        self._lock = threading.Lock()
        self._entries: dict[tuple[str, str], DeprecationWarningEntry] = {}
        self._logger = getattr(decky, "logger", None) if logger is _UNSET else logger

    def set_logger(self, logger: Any) -> None:
        """Update the target logger instance used for warning emission."""
        with self._lock:
            self._logger = logger

    def warn_once(
        self,
        category: str,
        key: str,
        replacement: str,
        remove_in: str = "v1.0.0",
        logger: Any = _UNSET,
    ) -> bool:
        """Log a structured deprecation warning once per (category, key). Returns True if emitted."""
        cat_str = str(category)
        key_str = str(key)
        rep_str = str(replacement)
        rem_str = str(remove_in)
        message = (
            f"[DEPRECATION] [{cat_str}] '{key_str}' is deprecated "
            f"(use '{rep_str}'; scheduled for removal in {rem_str})."
        )
        ident = (cat_str, key_str)

        with self._lock:
            existing = self._entries.get(ident)
            if existing is not None:
                existing.count += 1
                return False
            self._entries[ident] = DeprecationWarningEntry(
                category=cat_str,
                key=key_str,
                replacement=rep_str,
                remove_in=rem_str,
                message=message,
                count=1,
            )
            target_logger = self._logger if logger is _UNSET else logger

        if target_logger is not None:
            warn_fn = getattr(target_logger, "warning", None)
            if callable(warn_fn):
                try:
                    warn_fn(message)
                except Exception:
                    pass
        return True

    def get_summary(self) -> dict[str, Any]:
        """Return structured counts and entries for diagnostics/dev-mode banners."""
        with self._lock:
            entries = [entry.to_dict() for entry in self._entries.values()]
            total_count = sum(entry.count for entry in self._entries.values())
        return {
            "unique_count": len(entries),
            "total_count": total_count,
            "entries": entries,
        }

    def clear(self) -> None:
        """Reset recorded deprecation entries."""
        with self._lock:
            self._entries.clear()

    def count(self) -> int:
        """Return the number of unique (category, key) deprecations recorded."""
        with self._lock:
            return len(self._entries)
