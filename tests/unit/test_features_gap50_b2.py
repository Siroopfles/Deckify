"""Phase 50 gap-closure tests for voice recorder, engine, intent, and service."""

from __future__ import annotations

import asyncio
import os
import wave
from pathlib import Path
from typing import Any

import pytest

from py_modules.features.voice import engine, intent, recorder, service


class _FakeStdout:
    def __init__(self, chunks: list[bytes]) -> None:
        self._chunks = list(chunks)

    async def read(self, _n: int = -1) -> bytes:
        if not self._chunks:
            return b""
        return self._chunks.pop(0)


class _FakeProc:
    def __init__(
        self,
        stdout: Any = None,
        returncode: int | None = None,
        comm_result: tuple[bytes, bytes] = (b"", b""),
        hang_wait: bool = False,
        term_err: Exception | None = None,
    ) -> None:
        self.stdout = stdout
        self.returncode = returncode
        self._comm_result = comm_result
        self._hang_wait = hang_wait
        self._term_err = term_err
        self.terminated = False
        self.killed = False

    def terminate(self) -> None:
        self.terminated = True
        if self._term_err is not None:
            raise self._term_err
        if not self._hang_wait:
            self.returncode = -15

    def kill(self) -> None:
        self.killed = True
        self.returncode = -9

    async def wait(self) -> int:
        if self._hang_wait and not self.killed:
            await asyncio.sleep(0)
            raise TimeoutError("still running")
        return int(self.returncode or 0)

    async def communicate(self) -> tuple[bytes, bytes]:
        return self._comm_result


# ---------------------------------------------------------------------------
# recorder.py
# ---------------------------------------------------------------------------


def test_recorder_chown_to_deck_when_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    target = tmp_path / "sample.wav"
    target.write_bytes(b"x")
    chowned: list[tuple[str, int, int]] = []
    monkeypatch.setattr(os, "geteuid", lambda: 0)
    monkeypatch.setattr(os, "chown", lambda p, u, g: chowned.append((str(p), u, g)))
    recorder._chown_to_deck(str(target))
    assert chowned == [(str(target), recorder._DECK_UID, recorder._DECK_UID)]


def test_recorder_write_temp_wav_cleans_up_on_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    wav_dir = tmp_path / "deckify-voice-fail"
    wav_dir.mkdir()
    monkeypatch.setattr(recorder.tempfile, "mkdtemp", lambda prefix="": str(wav_dir))

    def _boom(*_args: Any, **_kwargs: Any) -> Any:
        raise OSError("open failed")

    monkeypatch.setattr(os, "open", _boom)
    with pytest.raises(OSError, match="open failed"):
        recorder.write_temp_wav_0600(b"\x00\x00")
    assert not wav_dir.exists()


def test_recorder_write_temp_wav_closes_fd_on_fchmod_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    wav_dir = tmp_path / "deckify-voice-fchmod"
    wav_dir.mkdir()
    monkeypatch.setattr(recorder.tempfile, "mkdtemp", lambda prefix="": str(wav_dir))
    closed: list[int] = []
    real_close = os.close

    def _track_close(fd: int) -> None:
        closed.append(fd)
        real_close(fd)

    monkeypatch.setattr(os, "close", _track_close)
    monkeypatch.setattr(os, "fchmod", lambda _fd, _mode: (_ for _ in ()).throw(OSError("nope")))
    with pytest.raises(OSError, match="nope"):
        recorder.write_temp_wav_0600(b"\x00\x00")
    assert closed


def test_recorder_write_temp_wav_and_safe_unlink(tmp_path: Path) -> None:
    path = recorder.write_temp_wav_0600(b"\x00\x00" * 10)
    try:
        with wave.open(path, "rb") as wf:
            assert wf.getnchannels() == recorder.CHANNELS
            assert wf.getframerate() == recorder.SAMPLE_RATE
    finally:
        recorder.safe_unlink(path)
    assert not os.path.exists(path)
    # Also safe when already deleted / None
    recorder.safe_unlink(None)
    recorder.safe_unlink(str(tmp_path / "regular.wav"))


def test_recorder_terminate_proc_edges() -> None:
    async def _run() -> None:
        rec = recorder.VoiceRecorder()
        await rec._terminate_proc(None)
        await rec._terminate_proc(_FakeProc(returncode=0))

        p_err = _FakeProc(term_err=ProcessLookupError("gone"))
        await rec._terminate_proc(p_err)
        assert p_err.terminated is True

        p_hang = _FakeProc(hang_wait=True)
        await rec._terminate_proc(p_hang)
        assert p_hang.killed is True

    asyncio.run(_run())


def test_recorder_record_error_paths(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _run() -> None:
        # Invalid mic source
        rec = recorder.VoiceRecorder()
        res = await rec.record(mic_source="-bad")
        assert res["ok"] is False and res["stop_reason"] == "error"

        # Privilege drop unavailable
        monkeypatch.setattr(
            recorder,
            "_build_deck_command",
            lambda _cmd: (_ for _ in ()).throw(RuntimeError("no drop")),
        )
        res = await rec.record()
        assert res["error"] == "privilege_drop_unavailable"
        monkeypatch.setattr(recorder, "_build_deck_command", lambda cmd: (cmd, {}))

        # FileNotFoundError
        async def _fnf(*_a: Any, **_kw: Any) -> Any:
            raise FileNotFoundError("no parec")

        res = await recorder.VoiceRecorder(proc_factory=_fnf).record()
        assert res["error"] == "parec_not_found"

        # OSError
        async def _oserr(*_a: Any, **_kw: Any) -> Any:
            raise OSError("spawn boom")

        res = await recorder.VoiceRecorder(proc_factory=_oserr).record()
        assert res["error"] == "parec_spawn_error:OSError"

        # stdout is None
        async def _no_stdout(*_a: Any, **_kw: Any) -> Any:
            return _FakeProc(stdout=None)

        res = await recorder.VoiceRecorder(proc_factory=_no_stdout).record()
        assert res["error"] == "parec_no_stdout"

        # Immediate manual stop before loop body
        async def _ok_proc(*_a: Any, **_kw: Any) -> Any:
            rec_manual.request_stop()
            return _FakeProc(stdout=_FakeStdout([b"\x01\x02" * 100]))

        rec_manual = recorder.VoiceRecorder(proc_factory=_ok_proc)
        res = await rec_manual.record(max_sec=0.5)
        assert res["ok"] is True and res["stop_reason"] == "manual"

        # Timeout by chunk truncation to max_bytes
        big_chunk = b"\x00\x00" * 5000

        async def _big_proc(*_a: Any, **_kw: Any) -> Any:
            return _FakeProc(stdout=_FakeStdout([big_chunk]))

        res = await recorder.VoiceRecorder(proc_factory=_big_proc).record(max_sec=0.05)
        assert res["ok"] is True and res["stop_reason"] == "timeout"

    asyncio.run(_run())


def test_recorder_record_cancellation_and_level_callback(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _run() -> None:
        monkeypatch.setattr(recorder, "_build_deck_command", lambda cmd: (cmd, {}))
        levels: list[float] = []

        async def _on_level(lvl: float) -> None:
            levels.append(lvl)

        loud = b"\x00\x40" * 1600

        async def _proc(*_a: Any, **_kw: Any) -> Any:
            return _FakeProc(stdout=_FakeStdout([loud, b""]))

        res = await recorder.VoiceRecorder(proc_factory=_proc).record(
            on_level=_on_level,
            max_sec=0.5,
        )
        assert res["ok"] is True
        assert res["speech_detected"] is True
        assert res["stop_reason"] == "silence"
        assert levels

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# engine.py
# ---------------------------------------------------------------------------


def test_engine_validate_binary_and_resolve_fallbacks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert engine.validate_binary_path(123) is None  # type: ignore[arg-type]
    assert engine.validate_binary_path("whisper-cli;rm") is None

    fake_bin_dir = tmp_path / "bin"
    fake_bin_dir.mkdir()
    fake_cli = fake_bin_dir / "whisper-cli"
    fake_cli.write_text("#!/bin/sh\n", encoding="utf-8")
    fake_cli.chmod(0o755)
    monkeypatch.setattr(engine, "_SYSTEM_BIN_DIRS", (str(fake_bin_dir),))
    monkeypatch.setattr(engine.common, "CACHE_DIR", tmp_path / "empty_cache")

    res = engine.resolve_stt_engine()
    assert res["available"] is True and res["source"] == "system"

    # Non-executable file fails validate_binary_path
    non_exec = fake_bin_dir / "vosk-transcriber"
    non_exec.write_text("x", encoding="utf-8")
    non_exec.chmod(0o644)
    assert engine.validate_binary_path(str(non_exec)) is None

    # Fallback binary
    fake_cli.unlink()
    non_exec.chmod(0o755)
    res = engine.resolve_stt_engine()
    assert res["available"] is True and res["engine"] == "vosk" and res["source"] == "fallback"


def test_engine_parse_pactl_and_list_mic_sources(monkeypatch: pytest.MonkeyPatch) -> None:
    out = "\n".join(
        [
            "",
            "only_one_col",
            "0\talsa_input.mic\tPipeWire\ts16le\tRUNNING",
            "1\talsa_output.monitor\tPipeWire\ts16le\tIDLE",
            "2  space_input",
        ]
    )
    parsed = engine.parse_pactl_sources_short(out, default_source="alsa_input.mic")
    assert len(parsed) == 2
    assert parsed[0]["is_default"] is True
    assert parsed[1]["name"] == "space_input"

    async def _run() -> None:
        async def _fail_os(_cmd: list[str], _t: float) -> tuple[int, bytes, bytes]:
            raise OSError("fail")

        assert await engine.list_mic_sources(runner=_fail_os) == []

        async def _fail_rt(_cmd: list[str], _t: float) -> tuple[int, bytes, bytes]:
            raise RuntimeError("fail")

        assert await engine.list_mic_sources(runner=_fail_rt) == []

        async def _def_fail(cmd: list[str], _t: float) -> tuple[int, bytes, bytes]:
            if "get-default-source" in cmd:
                raise RuntimeError("boom")
            return 0, b"0\tmic1\n", b""

        sources = await engine.list_mic_sources(runner=_def_fail)
        assert len(sources) == 1 and sources[0]["is_default"] is False

    asyncio.run(_run())


def test_engine_default_exec_capture_and_terminate(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _run() -> None:
        monkeypatch.setattr(engine, "_build_deck_command", lambda cmd: (cmd, {}))
        fake = _FakeProc(comm_result=(b"ok", b"err"), returncode=0)

        async def _create(*_a: Any, **_kw: Any) -> Any:
            return fake

        monkeypatch.setattr(asyncio, "create_subprocess_exec", _create)
        rc, out, err = await engine._default_exec_capture(["/usr/bin/pactl"], 1.0)
        assert (rc, out, err) == (0, b"ok", b"err")

        await engine._terminate_async_proc(None)
        p_err = _FakeProc(term_err=OSError("gone"))
        await engine._terminate_async_proc(p_err)
        assert p_err.terminated is True

        p_hang = _FakeProc(hang_wait=True)
        await engine._terminate_async_proc(p_hang)
        assert p_hang.killed is True

    asyncio.run(_run())


def test_engine_build_cmd_and_transcribe_errors(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with pytest.raises(ValueError, match="must be a string"):
        engine.build_whisper_cmd(123, "/m", "/w")  # type: ignore[arg-type]
    with pytest.raises(ValueError, match="non-empty"):
        engine.build_whisper_cmd("", "/m", "/w")
    with pytest.raises(ValueError, match="must not start with"):
        engine.build_whisper_cmd("-bad", "/m", "/w")
    cmd = engine.build_whisper_cmd("/usr/bin/whisper-cli", "/m", "/w", language="xx", threads="bad")  # type: ignore[arg-type]
    assert "-l" in cmd and "auto" in cmd and "4" in cmd
    assert engine.sanitize_transcript("") == ""

    async def _run() -> None:
        res = await engine.transcribe_wav("-bad", "/m", "/w")
        assert res["ok"] is False

        res = await engine.transcribe_wav("/tmp/evil", "/m", "/w")
        assert res["error"] == "binary_not_allowed"

        monkeypatch.setattr(
            engine,
            "_build_deck_command",
            lambda _c: (_ for _ in ()).throw(ValueError("no drop")),
        )
        res = await engine.transcribe_wav("/usr/bin/whisper-cli", "/m", "/w")
        assert res["error"] == "privilege_drop_unavailable"
        monkeypatch.setattr(engine, "_build_deck_command", lambda c: (c, {}))

        async def _fnf(*_a: Any, **_kw: Any) -> Any:
            raise FileNotFoundError("missing")

        monkeypatch.setattr(asyncio, "create_subprocess_exec", _fnf)
        assert (await engine.transcribe_wav("/usr/bin/whisper-cli", "/m", "/w"))["error"] == "binary_not_found"

        async def _oserr(*_a: Any, **_kw: Any) -> Any:
            raise OSError("boom")

        monkeypatch.setattr(asyncio, "create_subprocess_exec", _oserr)
        assert (await engine.transcribe_wav("/usr/bin/whisper-cli", "/m", "/w"))["error"] == "subprocess_error"

        async def _timeout(*_a: Any, **_kw: Any) -> Any:
            raise TimeoutError("slow")

        monkeypatch.setattr(asyncio, "create_subprocess_exec", _timeout)
        assert (await engine.transcribe_wav("/usr/bin/whisper-cli", "/m", "/w"))["error"] == "transcription_timeout"

        async def _nonzero(*_a: Any, **_kw: Any) -> Any:
            return _FakeProc(returncode=2, comm_result=(b"", b"fail"))

        monkeypatch.setattr(asyncio, "create_subprocess_exec", _nonzero)
        assert (await engine.transcribe_wav("/usr/bin/whisper-cli", "/m", "/w"))["error"] == "exit_2"

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# intent.py
# ---------------------------------------------------------------------------


def test_intent_empty_after_fillers_and_prefix_only() -> None:
    # _POLITE_FILLERS_RE requires surrounding whitespace, so standalone "please"
    # is preserved rather than stripped to empty.
    assert intent.parse_voice_intent("please")["intent"] == "search"
    assert intent.parse_voice_intent("please play song")["intent"] == "play"
    assert intent.parse_voice_intent("please play song")["query"] == "song"
    assert intent.parse_voice_intent("zoek naar please")["intent"] == "search"


# ---------------------------------------------------------------------------
# service.py
# ---------------------------------------------------------------------------


def test_service_score_match_and_extract_track_fields() -> None:
    assert service.score_match("!!!", "Song") == 0.0
    assert service.score_match("love", "My Love Song") == 0.78
    assert service.score_match("queen bohem", "Bohemian", "Queen") == 0.80
    assert service.score_match("xyz", "") == 0.0

    assert service._extract_track_fields({"name": "T", "artist": {"name": "A"}}) == ("T", "A")
    assert service._extract_track_fields({"title": "T", "artists": [{"name": "A1"}]}) == ("T", "A1")
    assert service._extract_track_fields({"title": "T", "artists": ["StrA"]}) == ("T", "StrA")
    assert service._extract_track_fields({"title": "T", "artists": [123]}) == ("T", "")


def test_service_helpers_status_and_routing(tmp_path: Path) -> None:
    model_file = tmp_path / "ggml-base.bin"
    model_file.write_bytes(b"model")

    class _Plugin:
        def __init__(self) -> None:
            self._settings: dict[str, Any] = {
                "voice_search_enabled": True,
                "voice_search_model": "base",
            }
            self._storage = None
            self._volume_fader = None
            self._travel_mode = False

        async def search_tracks(self, _q: str) -> Any:
            return {"ok": True, "items": {"items": [{"name": "Song", "uri": "sp:1"}]}}

        async def play_uri(self, _uri: str) -> bool:
            return True

        async def play_local_track(self, _path: str) -> bool:
            return True

    plugin = _Plugin()
    svc = service.VoiceSearchService(
        plugin=plugin,
        engine_resolver=lambda _b: (_ for _ in ()).throw(RuntimeError("boom")),
        model_resolver=lambda _m: str(model_file),
        source_lister=lambda: (_ for _ in ()).throw(RuntimeError("no mics")),
    )

    async def _run() -> None:
        # _log_meta with non-callable logger attribute
        svc._logger = object()
        svc._log_meta("info", ok=True)

        # _emit with no callable emitter
        svc._emit_fn = None
        await svc._emit("evt", {"a": 1})

        # get_status when engine_resolver & source_lister raise
        status = await svc.get_status()
        assert status["available"] is False and status["reason"] == "missing_engine"

        # _search_local with no storage / non-list
        assert await svc._search_local("q") == []

        class _BadStorage:
            def list_local_tracks(self, _q: str) -> str:
                return "not-a-list"

        plugin._storage = _BadStorage()
        assert await svc._search_local("q") == []

        # _play_local_track returning non-dict
        assert await svc._play_local_track({"path": "/tmp/a.mp3"}) is True
        assert await service.VoiceSearchService(plugin=None)._play_local_track({"path": "/a"}) is False

        # _search_spotify nested items dict
        ok, items = await svc._search_spotify("Song")
        assert ok is True and len(items) == 1

        # _play_spotify_uri missing uri and non-dict return
        assert await svc._play_spotify_uri({"name": "no uri"}) is False
        assert await svc._play_spotify_uri({"uri": "sp:1"}) is True
        assert await service.VoiceSearchService(plugin=None)._play_spotify_uri({"uri": "sp:1"}) is False

        # _search_spotify returning list and non-list/non-dict
        plugin.search_tracks = lambda _q: [{"name": "ListSong"}]  # type: ignore[method-assign]
        assert await svc._search_spotify("q") == (True, [{"name": "ListSong"}])

        plugin.search_tracks = lambda _q: "weird"  # type: ignore[method-assign]
        assert await svc._search_spotify("q") == (True, [])

        # _search_spotify raising
        plugin.search_tracks = lambda _q: (_ for _ in ()).throw(RuntimeError("api"))  # type: ignore[method-assign]
        assert await svc._search_spotify("q") == (False, [])

        # _search_spotify returning ok=False
        plugin.search_tracks = lambda _q: {"ok": False}  # type: ignore[method-assign]
        assert await svc._search_spotify("q") == (False, [])

        # _dispatch_playback_intent with no plugin
        res = await service.VoiceSearchService(plugin=None)._dispatch_playback_intent("pause")
        assert res["ok"] is True and res["action"] == "pause"

    asyncio.run(_run())
