"""VoiceSearchService orchestrator: ducking, smart EN/NL routing, offline fallback, privacy."""

from __future__ import annotations

import contextlib
import os
import re
from typing import Any

from py_modules.core.async_utils import _maybe_await
from py_modules.core.decky_shim import decky
from py_modules.features.voice.engine import (
    list_mic_sources,
    resolve_stt_engine,
    transcribe_wav,
)
from py_modules.features.voice.intent import parse_voice_intent
from py_modules.features.voice.models import resolve_model_path
from py_modules.features.voice.recorder import VoiceRecorder, temp_voice_wav

CONFIDENT_MATCH_THRESHOLD = 0.6

_NON_ALNUM_RE = re.compile(r"[^\w\s]+")
_WHITESPACE_RE = re.compile(r"\s+")

_PLAYBACK_INTENTS = frozenset({"pause", "resume", "next", "previous", "like"})


def _norm(text: str) -> str:
    cleaned = _NON_ALNUM_RE.sub(" ", str(text or "").lower())
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def score_match(query: str, title: str, artist: str = "") -> float:
    """Compute normalized exact/prefix/token-overlap match score in ``0.0..1.0``."""
    q = _norm(query)
    if not q:
        return 0.0

    t = _norm(title)
    a = _norm(artist)
    combined_ta = f"{t} {a}".strip()
    combined_at = f"{a} {t}".strip()

    if q == t or (a and (q in (combined_ta, combined_at))):
        return 1.0

    if t and (t.startswith(q) or q.startswith(t)):
        shorter = min(len(q), len(t))
        longer = max(len(q), len(t))
        return round(0.85 + 0.10 * (shorter / max(1, longer)), 4)

    if t and q in t:
        return 0.78

    if combined_ta and (combined_ta.startswith(q) or combined_at.startswith(q)):
        return 0.80

    q_tokens = set(q.split())
    cand_tokens = set(combined_ta.split())
    if not q_tokens or not cand_tokens:
        return 0.0

    overlap = len(q_tokens & cand_tokens)
    if overlap == 0:
        return 0.0

    coverage = overlap / len(q_tokens)
    union = len(q_tokens | cand_tokens)
    jaccard = overlap / max(1, union)
    return round(min(0.84, 0.75 * coverage + 0.25 * jaccard), 4)


def _extract_track_fields(item: dict[str, Any]) -> tuple[str, str]:
    title = str(item.get("name") or item.get("title") or "")
    artist = ""
    raw_artist = item.get("artist")
    if isinstance(raw_artist, str):
        artist = raw_artist
    elif isinstance(raw_artist, dict):
        artist = str(raw_artist.get("name") or "")
    else:
        artists = item.get("artists")
        if isinstance(artists, list) and artists:
            first = artists[0]
            if isinstance(first, dict):
                artist = str(first.get("name") or "")
            elif isinstance(first, str):
                artist = first
    return title, artist


def _rank_candidates(query: str, items: list[dict[str, Any]]) -> list[tuple[float, dict[str, Any]]]:
    scored: list[tuple[float, dict[str, Any]]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title, artist = _extract_track_fields(item)
        scored.append((score_match(query, title, artist), item))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return scored


class VoiceSearchService:
    """End-to-end offline voice search orchestrator (D-05..D-13)."""

    def __init__(
        self,
        plugin: Any = None,
        *,
        recorder: Any = None,
        transcriber: Any = None,
        source_lister: Any = None,
        engine_resolver: Any = None,
        model_resolver: Any = None,
        emit_fn: Any = None,
        logger: Any = None,
    ) -> None:
        self.plugin = plugin
        self._recorder = recorder if recorder is not None else VoiceRecorder()
        self._transcriber = transcriber if transcriber is not None else transcribe_wav
        self._source_lister = source_lister if source_lister is not None else list_mic_sources
        self._engine_resolver = engine_resolver if engine_resolver is not None else resolve_stt_engine
        self._model_resolver = model_resolver if model_resolver is not None else resolve_model_path
        self._emit_fn = emit_fn
        self._logger = logger if logger is not None else decky.logger

        self._state: str = "idle"
        self._listening: bool = False
        self._source: str = "ui"
        # Serializes whole sessions (record -> transcribe -> route) so a
        # second start can never race the first (FEAT-18). Set
        # synchronously in start() before any await.
        self._session_active: bool = False

    def _settings(self) -> dict[str, Any]:
        raw = getattr(self.plugin, "_settings", None)
        return raw if isinstance(raw, dict) else {}

    def _get_fader(self) -> Any:
        if self.plugin is None:
            return None
        return getattr(self.plugin, "_volume_fader", None) or getattr(self.plugin, "volume_fader", None)

    def _get_storage(self) -> Any:
        if self.plugin is None:
            return None
        return getattr(self.plugin, "_storage", None) or getattr(self.plugin, "storage", None)

    def _log_meta(self, level: str, **meta: Any) -> None:
        """Log structured metadata only — NEVER audio bytes or raw transcript text."""
        log_fn = getattr(self._logger, level, None)
        if not callable(log_fn):
            return
        safe_keys = ("intent", "action", "source", "duration_ms", "ok", "state", "reason", "fallback", "stop_reason")
        parts = [f"{k}={meta[k]}" for k in safe_keys if k in meta and meta[k] is not None]
        with contextlib.suppress(Exception):
            log_fn("voice_search %s", " ".join(parts) if parts else "event")

    async def _emit(self, event_name: str, payload: dict[str, Any]) -> None:
        emitter = self._emit_fn
        if emitter is None and self.plugin is not None:
            emitter = getattr(self.plugin, "emit", None)
        if emitter is None:
            emitter = getattr(decky, "emit", None)
        if not callable(emitter):
            return
        with contextlib.suppress(Exception):
            await _maybe_await(emitter(event_name, payload))

    async def _emit_state(self, state: str, source: str, **extra: Any) -> None:
        self._state = state
        payload: dict[str, Any] = {"state": state, "source": source}
        for key, val in extra.items():
            if val is not None:
                payload[key] = val
        await self._emit("voice_search_state", payload)

    async def _set_voice_duck(self, active: bool) -> None:
        fader = self._get_fader()
        if fader is None:
            return
        setter = getattr(fader, "set_duck_reason", None)
        if callable(setter):
            with contextlib.suppress(Exception):
                await _maybe_await(setter("voice", bool(active)))

    def _resolve_model(self, settings: dict[str, Any]) -> tuple[str, str, bool]:
        model_id = str(settings.get("voice_search_model") or "base").strip().lower()
        try:
            model_path = str(self._model_resolver(model_id))
        except Exception:
            return model_id, "", False
        installed = bool(model_path and os.path.isfile(model_path))
        return model_id, model_path, installed

    async def get_status(self) -> dict[str, Any]:
        """Return capability and current state snapshot for voice search."""
        settings = self._settings()
        enabled = bool(settings.get("voice_search_enabled", False))
        custom_bin = str(settings.get("voice_search_binary_path") or "")
        language = str(settings.get("voice_search_language") or "auto")
        mic_source = str(settings.get("voice_search_mic_source") or "")

        try:
            engine_info = self._engine_resolver(custom_bin)
        except Exception:
            engine_info = None
        if not isinstance(engine_info, dict):
            engine_info = {"available": False, "engine": None, "binary_path": None}

        model_id, _model_path, model_installed = self._resolve_model(settings)
        try:
            sources = await _maybe_await(self._source_lister())
        except Exception:
            sources = []
        if not isinstance(sources, list):
            sources = []

        reason: str | None = None
        available = True
        if not engine_info.get("available"):
            available = False
            reason = "missing_engine"
        elif not model_installed:
            available = False
            reason = "missing_model"
        elif not sources:
            available = False
            reason = "missing_mic"

        return {
            "enabled": enabled,
            "state": self._state,
            "engine": engine_info.get("engine"),
            "available": available,
            "reason": reason,
            "model": model_id,
            "model_installed": model_installed,
            "language": language,
            "mic_source": mic_source,
            "mic_count": len(sources),
            "sources": sources,
        }

    def stop(self) -> dict[str, Any]:
        """Request immediate stop of any active voice recording."""
        if self._listening or self._session_active:
            self._recorder.request_stop()
            return {"ok": True, "action": "stopping", "state": self._state}
        return {"ok": True, "action": "idle", "state": self._state}

    def _is_travel_mode(self) -> bool:
        settings = self._settings()
        if bool(settings.get("travel_mode", False)):
            return True
        return bool(self.plugin is not None and bool(getattr(self.plugin, "_travel_mode", False)))

    async def _dispatch_playback_intent(self, intent: str) -> dict[str, Any]:
        method_map = {
            "pause": ("pause", "pause_playback"),
            "resume": ("play", "resume_playback"),
            "next": ("next_track", "skip_next"),
            "previous": ("previous_track", "skip_previous"),
            "like": ("toggle_like", "like_current_track"),
        }
        candidates = method_map.get(intent, ())
        if self.plugin is not None:
            for name in candidates:
                fn = getattr(self.plugin, name, None)
                if callable(fn):
                    await _maybe_await(fn())
                    return {"ok": True, "action": intent, "source": "playback"}
        return {"ok": True, "action": intent, "source": "playback"}

    async def _search_local(self, query: str) -> list[dict[str, Any]]:
        storage = self._get_storage()
        if storage is None:
            return []
        lister = getattr(storage, "list_local_tracks", None)
        if not callable(lister):
            return []
        results = await _maybe_await(lister(query))
        return list(results) if isinstance(results, list) else []

    async def _play_local_track(self, track: dict[str, Any]) -> bool:
        if self.plugin is None:
            return False
        fn = getattr(self.plugin, "play_local_track", None)
        if not callable(fn):
            return False
        path = track.get("path")
        res = await _maybe_await(fn(path) if path is not None else fn(track))
        if isinstance(res, dict):
            return bool(res.get("ok", True))
        return True

    async def _search_spotify(self, query: str) -> tuple[bool, list[dict[str, Any]]]:
        if self.plugin is None:
            return False, []
        for name in ("search_tracks", "search_spotify", "search"):
            fn = getattr(self.plugin, name, None)
            if not callable(fn):
                continue
            try:
                res = await _maybe_await(fn(query))
            except Exception:
                return False, []
            if isinstance(res, dict):
                if res.get("ok") is False:
                    return False, []
                items = res.get("tracks") or res.get("results") or res.get("items") or []
                if isinstance(items, dict):
                    items = items.get("items") or []
                return True, list(items) if isinstance(items, list) else []
            if isinstance(res, list):
                return True, res
            return True, []
        return False, []

    async def _play_spotify_uri(self, track: dict[str, Any]) -> bool:
        if self.plugin is None:
            return False
        uri = track.get("uri")
        if not uri:
            return False
        for name in ("play_uri", "play_track"):
            fn = getattr(self.plugin, name, None)
            if not callable(fn):
                continue
            res = await _maybe_await(fn(uri))
            if isinstance(res, dict):
                return bool(res.get("ok", True))
            return True
        return False

    async def _route_query_intent(self, intent: str, query: str) -> dict[str, Any]:
        use_offline = self._is_travel_mode()
        spotify_items: list[dict[str, Any]] = []

        if not use_offline:
            ok, spotify_items = await self._search_spotify(query)
            if not ok:
                use_offline = True

        if not use_offline:
            if intent == "play" and spotify_items:
                ranked = _rank_candidates(query, spotify_items)
                if ranked and ranked[0][0] >= CONFIDENT_MATCH_THRESHOLD:
                    top_track = ranked[0][1]
                    if await self._play_spotify_uri(top_track):
                        return {
                            "ok": True,
                            "action": "played",
                            "track": top_track,
                            "source": "spotify",
                        }
            return {
                "ok": True,
                "action": "search",
                "query": query,
                "results": spotify_items,
                "source": "spotify",
            }

        # Offline / Travel Mode fallback to Phase 40 local_music
        local_items = await self._search_local(query)
        if intent == "play" and local_items:
            ranked_local = _rank_candidates(query, local_items)
            if ranked_local and ranked_local[0][0] >= CONFIDENT_MATCH_THRESHOLD:
                top_local = ranked_local[0][1]
                if await self._play_local_track(top_local):
                    return {
                        "ok": True,
                        "action": "played",
                        "track": top_local,
                        "source": "local",
                        "fallback": True,
                    }
        return {
            "ok": True,
            "action": "search",
            "query": query,
            "results": local_items,
            "source": "local",
            "fallback": True,
        }

    async def start(self, source: str = "ui") -> dict[str, Any]:
        """Start voice capture, or toggle-stop if a session is active.

        The active flag is claimed synchronously before any await, so two
        concurrent starts cannot both spawn a recorder (FEAT-18).
        """
        if self._session_active or self._listening:
            self._recorder.request_stop()
            return {"ok": True, "action": "stopping", "state": self._state}
        self._session_active = True
        try:
            return await self._start_session(source)
        finally:
            self._session_active = False
            self._listening = False

    async def _start_session(self, source: str = "ui") -> dict[str, Any]:
        req_source = str(source or "ui")

        settings = self._settings()
        if not bool(settings.get("voice_search_enabled", False)):
            self._log_meta("info", ok=False, action="disabled", source=req_source)
            return {"ok": False, "error": "Voice search is disabled"}

        custom_bin = str(settings.get("voice_search_binary_path") or "")
        try:
            engine_info = self._engine_resolver(custom_bin)
        except Exception:
            engine_info = None
        if not isinstance(engine_info, dict) or not engine_info.get("available") or not engine_info.get("binary_path"):
            await self._emit_state("idle", req_source, reason="unavailable", error="No STT engine available")
            self._log_meta("warning", ok=False, reason="missing_engine", source=req_source)
            return {"ok": False, "reason": "unavailable", "error": "No offline STT engine found"}

        _model_id, model_path, model_installed = self._resolve_model(settings)
        if not model_installed:
            await self._emit_state("idle", req_source, reason="unavailable", error="No voice model installed")
            self._log_meta("warning", ok=False, reason="missing_model", source=req_source)
            return {"ok": False, "reason": "unavailable", "error": "No voice model installed"}

        try:
            sources = await _maybe_await(self._source_lister())
        except Exception:
            sources = []
        if not isinstance(sources, list) or not sources:
            await self._emit_state("idle", req_source, reason="unavailable", error="No microphone source available")
            self._log_meta("warning", ok=False, reason="missing_mic", source=req_source)
            return {"ok": False, "reason": "unavailable", "error": "No microphone source available"}

        mic_source = str(settings.get("voice_search_mic_source") or "")
        language = str(settings.get("voice_search_language") or "auto")

        self._listening = True
        self._source = req_source
        duration_ms = 0
        stop_reason = ""
        pcm_bytes = b""

        async def _on_level(level: float) -> None:
            await self._emit("voice_search_level", {"level": float(level)})

        try:
            await self._set_voice_duck(True)
            await self._emit_state("listening", req_source)
            rec = await _maybe_await(self._recorder.record(mic_source=mic_source, on_level=_on_level))
            if not isinstance(rec, dict) or not rec.get("ok"):
                err_msg = str((rec or {}).get("error") or "recording_failed")
                await self._emit_state("error", req_source, reason="record_error", error=err_msg)
                self._log_meta("warning", ok=False, action="record_error", source=req_source)
                return {"ok": False, "reason": "record_error", "error": err_msg}
            pcm_bytes = rec.get("pcm") or b""
            duration_ms = int(rec.get("duration_ms") or 0)
            stop_reason = str(rec.get("stop_reason") or "")
        finally:
            self._listening = False
            await self._set_voice_duck(False)

        if not pcm_bytes:
            await self._emit_state("idle", req_source, action="empty")
            self._log_meta(
                "info", ok=True, action="empty", source=req_source, duration_ms=duration_ms, stop_reason=stop_reason
            )
            return {"ok": True, "action": "empty", "source": req_source}

        await self._emit_state("transcribing", req_source)
        try:
            with temp_voice_wav(pcm_bytes) as wav_path:
                tr = await _maybe_await(
                    self._transcriber(
                        engine_info["binary_path"],
                        model_path,
                        wav_path,
                        language=language,
                    )
                )
        except Exception as exc:
            await self._emit_state("error", req_source, reason="transcribe_error", error=type(exc).__name__)
            self._log_meta("warning", ok=False, action="transcribe_error", source=req_source, duration_ms=duration_ms)
            return {"ok": False, "reason": "transcribe_error", "error": type(exc).__name__}

        if not isinstance(tr, dict) or not tr.get("ok"):
            err_code = str((tr or {}).get("error") or "transcription_failed")
            await self._emit_state("error", req_source, reason="transcribe_error", error=err_code)
            self._log_meta("warning", ok=False, action="transcribe_error", source=req_source, duration_ms=duration_ms)
            return {"ok": False, "reason": "transcribe_error", "error": err_code}

        parsed = parse_voice_intent(str(tr.get("text") or ""))
        intent = str(parsed.get("intent") or "unknown")
        query = str(parsed.get("query") or "")

        if intent == "unknown":
            await self._emit_state("idle", req_source, action="unknown")
            self._log_meta(
                "info", ok=True, intent="unknown", action="unknown", source=req_source, duration_ms=duration_ms
            )
            return {"ok": True, "action": "unknown", "source": req_source}

        await self._emit_state("routing", req_source, action=intent)
        if intent in _PLAYBACK_INTENTS:
            result = await self._dispatch_playback_intent(intent)
        else:
            result = await self._route_query_intent(intent, query)

        await self._emit_state(
            "idle",
            req_source,
            action=result.get("action"),
            query=result.get("query"),
            track=result.get("track"),
            results=result.get("results"),
            fallback=result.get("fallback"),
        )
        self._log_meta(
            "info",
            ok=result.get("ok", True),
            intent=intent,
            action=result.get("action"),
            source=result.get("source"),
            duration_ms=duration_ms,
            fallback=result.get("fallback"),
            stop_reason=stop_reason,
        )
        return result
