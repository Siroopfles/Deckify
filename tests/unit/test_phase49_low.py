"""Phase 49 Wave 5 LOW regression tests (RPC-08..10, INT-38..41, DOM-31..37, FEAT-28..30)."""

from __future__ import annotations

import asyncio
import importlib
import inspect
import pathlib
from unittest.mock import MagicMock

from py_modules.domains.playback.fsm import PlaybackStateMachine
from py_modules.domains.playback.local_player import LocalPlayerManager
from py_modules.features.local_music.metadata import _decode_id3_text, _parse_id3v2_frames
from py_modules.features.local_music.scanner import _normalize_cached_index
from py_modules.features.romanize import align_romalrc_to_lines
from py_modules.integrations.cdp import canvas as cdp_canvas
from py_modules.rpc.audio_mixin import AudioRpcMixin
from py_modules.rpc.settings_mixin import SettingsRpcMixin


class _DummyAudioPlugin(AudioRpcMixin):
    def __init__(self) -> None:
        self._settings: dict = {}
        self._bt_profile_manager = MagicMock()
        self._bt_profile_manager.resolve_effective_latency_offset_ms.return_value = 0


class _DummySettingsPlugin(SettingsRpcMixin):
    def __init__(self, storage=None) -> None:
        self._settings: dict = {"cache_quota_mb": 250}
        self._storage = storage


def test_rpc_09_set_sink_latency_offset_validates_sink_key_and_non_finite(monkeypatch) -> None:
    monkeypatch.setattr("py_modules.rpc.audio_mixin._save_settings", lambda s: None)
    plugin = _DummyAudioPlugin()

    res_bad_key = asyncio.run(plugin.set_sink_latency_offset("sink;rm -rf /", 10))
    assert res_bad_key["ok"] is False

    res_inf = asyncio.run(plugin.set_sink_latency_offset("alsa_output.pci", float("inf")))
    assert res_inf["ok"] is False

    res_nan = asyncio.run(plugin.set_sink_latency_offset("alsa_output.pci", float("nan")))
    assert res_nan["ok"] is False

    res_bool = asyncio.run(plugin.set_sink_latency_offset("alsa_output.pci", True))
    assert res_bool["ok"] is False

    res_ok = asyncio.run(plugin.set_sink_latency_offset("alsa_output.pci-0000:04:00.5", 999))
    assert res_ok["ok"] is True
    assert res_ok["offset_ms"] == 500


def test_rpc_08_settings_mixin_offloads_blocking_io() -> None:
    src = inspect.getsource(SettingsRpcMixin)
    assert "asyncio.to_thread(storage.get_cache_usage" in src
    assert "asyncio.to_thread(storage.clear_all_cache" in src
    assert "asyncio.to_thread(pm.remove_profile" in src
    assert "asyncio.to_thread(pm.rename_profile" in src
    assert "asyncio.to_thread(pm.link_steam_user" in src
    assert "asyncio.to_thread(_read_locale_file" in src

    storage = MagicMock()
    storage.get_cache_usage.return_value = {"used_bytes": 100, "quota_mb": 250}
    plugin = _DummySettingsPlugin(storage=storage)
    res = asyncio.run(plugin.get_cache_usage())
    assert res["ok"] is True
    assert res["used_bytes"] == 100


def test_rpc_10_no_unused_noqa_boilerplate_in_mixins() -> None:
    mixin_dir = pathlib.Path("py_modules/rpc")
    for name in (
        "settings_mixin.py",
        "audio_mixin.py",
        "library_mixin.py",
        "playback_mixin.py",
        "ecosystem_mixin.py",
    ):
        text = (mixin_dir / name).read_text(encoding="utf-8")
        assert "# noqa: F401" not in text, f"Leftover # noqa: F401 boilerplate in {name}"


def test_int_38_steam_init_exports_mode() -> None:
    steam_pkg = importlib.import_module("py_modules.integrations.steam")
    assert hasattr(steam_pkg, "mode")
    assert "mode" in steam_pkg.__all__


def test_int_39_resolve_registry_avoids_queue_shift() -> None:
    client_src = pathlib.Path("py_modules/integrations/cdp/client.py").read_text(encoding="utf-8")
    assert "queue.shift()" not in client_src
    assert "queue[head++]" in client_src


def test_int_40_canvas_negative_caching() -> None:
    cdp_canvas.clear_canvas_cache()
    calls = 0

    def fake_eval(_js, **_kwargs):
        nonlocal calls
        calls += 1
        return {"ok": True, "canvas_url": ""}

    uri = "spotify:track:1234567890abcdef"
    r1 = cdp_canvas.get_track_canvas_url(uri, enabled=True, eval_fn=fake_eval)
    r2 = cdp_canvas.get_track_canvas_url(uri, enabled=True, eval_fn=fake_eval)
    assert r1["fallback"] is True and r1["reason"] == "unavailable"
    assert r2["fallback"] is True and r2["reason"] == "unavailable"
    assert calls == 1


def test_int_41_fully_played_checks_consistent() -> None:
    disc_src = (
        pathlib.Path("py_modules/integrations/cdp/discovery.py").read_text(encoding="utf-8")
        + pathlib.Path("py_modules/integrations/cdp/discovery_dom.py").read_text(encoding="utf-8")
    )
    lib_src = pathlib.Path("py_modules/integrations/cdp/library.py").read_text(encoding="utf-8")
    for src in (disc_src, lib_src):
        assert "ep.playedState?.state === 'PLAYED'" in src
        assert "ep.playedState?.state === 'COMPLETED'" in src
        assert "ep.resume_point?.fully_played" in src


def test_dom_31_fsm_isolates_nested_track_and_bumps_seq_on_device_name() -> None:
    fsm = PlaybackStateMachine()
    track = {"id": "t1", "artists": [{"name": "A"}]}
    fsm.apply_event("onevent", state="playing", track=track)
    seq_after_track = fsm.seq

    # Mutating caller input or snapshot must not mutate internal FSM state
    track["artists"].append({"name": "MUTATED"})
    snap = fsm.snapshot()
    assert snap["track"]["artists"] == [{"name": "A"}]
    snap["track"]["artists"].append({"name": "SNAP_MUTATED"})
    assert fsm.snapshot()["track"]["artists"] == [{"name": "A"}]

    fsm.apply_event("onevent", device_name="SteamDeck")
    assert fsm.seq > seq_after_track


def test_dom_32_local_player_metadata_lookup_bounded() -> None:
    lp = LocalPlayerManager(plugin=MagicMock())
    assert lp._max_metadata_lookup == 512
    assert hasattr(lp._metadata_lookup, "move_to_end")


def test_feat_28_normalize_cached_index_handles_none() -> None:
    assert _normalize_cached_index(None) == {}
    assert _normalize_cached_index({"a.mp3": {"size_bytes": None, "mtime": None}}) == {
        "a.mp3": (-1, -1.0)
    }


def test_feat_29_align_romalrc_preserves_extra_keys() -> None:
    lines = [{"time_ms": 1000, "text": "Hello", "custom_flag": True}]
    out = align_romalrc_to_lines(lines)
    assert len(out) == 1
    assert out[0]["custom_flag"] is True
    assert out[0]["romanized"] is None


def test_feat_30_id3_utf16_bom_stripped_and_empty_frames_ignored() -> None:
    # UTF-16LE BOM + "Song" + null + BOM + "Two"
    payload = b"\x01" + "Song\x00\ufeffTwo".encode("utf-16")
    assert _decode_id3_text(payload) == "Song, Two"

    # Empty TIT2 frame should not insert empty "title" key
    empty_tit2 = b"TIT2" + (1).to_bytes(4, "big") + b"\x00\x00" + b"\x03"
    fields, _ = _parse_id3v2_frames(empty_tit2, major_version=3, header_flags=0)
    assert "title" not in fields


def test_feat_30_cjk_tables_lf_line_endings() -> None:
    raw = pathlib.Path("py_modules/features/cjk_tables.py").read_bytes()
    assert b"\r\n" not in raw
