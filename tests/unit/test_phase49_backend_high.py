"""Unit regressions for Phase 49 Plan 03 backend HIGH fixes (INT-12..28, DOM-08..20)."""

import asyncio
import json
import math
import os
import tempfile
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch


class TestPhase49BackendHighInt(unittest.TestCase):
    def test_int_12_13_singleflight_deepcopy_and_epoch_invalidation(self):
        from py_modules.integrations.spotify import client as sp

        sp._reset_rate_limit_breaker()
        call_count = 0

        class _FakeResp:
            status = 200

            def __init__(self, payload: dict):
                self._raw = json.dumps(payload).encode("utf-8")

            def read(self, _n: int = -1) -> bytes:
                return self._raw

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

        def _fake_open(req, timeout=10):
            nonlocal call_count
            call_count += 1
            if req.get_method() == "GET":
                return _FakeResp({"items": [{"id": "track-1"}]})
            return _FakeResp({"ok": True})

        with patch.object(sp, "_urlopen_no_redirect", side_effect=_fake_open):
            first = sp._spotify_api_request("me/player", "tok-a", "GET")
            first["items"].append({"id": "mutated"})
            second = sp._spotify_api_request("me/player", "tok-a", "GET")
            self.assertEqual(len(second["items"]), 1)
            self.assertEqual(call_count, 1)

            # Mutation bumps epoch and clears cache.
            sp._spotify_api_request("me/player/pause", "tok-a", "PUT")
            third = sp._spotify_api_request("me/player", "tok-a", "GET")
            self.assertEqual(len(third["items"]), 1)
            self.assertEqual(call_count, 3)

    def test_int_12_inflight_error_is_cloned_per_thread(self):
        from py_modules.integrations.spotify import client as sp

        orig = sp.SpotifyRateLimitError("limited", retry_after=7.5)
        cloned = sp._clone_inflight_error(orig)
        self.assertIsNot(orig, cloned)
        self.assertIsInstance(cloned, sp.SpotifyRateLimitError)
        self.assertEqual(cloned.retry_after, 7.5)

    def test_int_19_triton_0x42_no_duplicate_button_ids(self):
        from py_modules.integrations.steam import input_watch as iw

        ids = list(iw.TRITON_0X42_B0_BITS.values())
        self.assertEqual(len(ids), len(set(ids)), "TRITON_0X42_B0_BITS must not duplicate button IDs")
        # Legacy rear paddle positions remain distinct (R4=25, R5=26, L4=23, L5=24)
        self.assertEqual(iw.TRITON_0X42_B0_BITS[7], 25)
        self.assertEqual(iw.TRITON_0X42_B0_BITS[8], 26)
        self.assertEqual(iw.TRITON_0X42_B0_BITS[17], 23)
        self.assertEqual(iw.TRITON_0X42_B0_BITS[18], 24)
        self.assertNotIn(15, iw.TRITON_0X42_B0_BITS)
        self.assertNotIn(16, iw.TRITON_0X42_B0_BITS)

    def test_int_20_mode_detector_cached(self):
        from py_modules.integrations.steam import input_watch as iw

        calls = 0

        def _detect():
            nonlocal calls
            calls += 1
            return "gamepadui"

        watcher = iw.ControllerInputWatcher(on_button_event=lambda *_a: None, mode_detector=_detect)
        self.assertTrue(watcher.is_emission_allowed())
        self.assertTrue(watcher.is_emission_allowed())
        self.assertEqual(calls, 1)

    def test_int_23_vdf_lexer_comments_and_escapes(self):
        from py_modules.integrations.steam import vdf_parser as vp

        text = """
        // header comment with "quotes" and {braces}
        "libraryfolders"
        {
            "0" // inline comment
            {
                "path" "C:\\\\Steam\\nLibrary"
                "label" "He said \\"hi\\""
            }
        }
        """
        parsed = vp.parse_text_vdf(text)
        lf = parsed["libraryfolders"]["0"]
        self.assertEqual(lf["path"], "C:\\Steam\nLibrary")
        self.assertEqual(lf["label"], 'He said "hi"')

    def test_int_25_wait_for_cdp_ready_does_not_trip_breaker(self):
        from py_modules.core.circuit_breaker import get_breaker
        from py_modules.integrations.cdp import client as cdp_client

        breaker = get_breaker("steam_cdp")
        breaker.reset()

        calls = 0

        def _failing_eval(_expr, port=0, timeout=0):
            nonlocal calls
            calls += 1
            raise RuntimeError("connection refused")

        res = cdp_client.wait_for_cdp_ready(timeout=0.05, poll_interval=0.01, eval_fn=_failing_eval)
        self.assertFalse(res["ok"])
        self.assertGreaterEqual(calls, 1)
        self.assertFalse(breaker.is_open())

    def test_int_26_offline_remove_preserves_cache_on_error(self):
        from py_modules.integrations.cdp import offline as cdp_offline

        with tempfile.TemporaryDirectory() as tmp:
            cache_file = os.path.join(tmp, "offline.json")
            with open(cache_file, "w", encoding="utf-8") as f:
                json.dump({"spotify:playlist:abc": {"uri": "spotify:playlist:abc", "offline_state": "downloaded"}}, f)

            res = cdp_offline.cdp_remove_all_offline_downloads(
                cache_file=cache_file,
                eval_fn=lambda *_a, **_k: {"ok": False, "error": "boom"},
            )
            self.assertFalse(res["ok"])
            with open(cache_file, encoding="utf-8") as f:
                kept = json.load(f)
            self.assertIn("spotify:playlist:abc", kept)

    def test_int_26_offline_status_unknown_availability_is_not_downloaded(self):
        from py_modules.integrations.cdp import offline as cdp_offline

        with tempfile.TemporaryDirectory() as tmp:
            cache_file = os.path.join(tmp, "offline.json")
            res = cdp_offline.cdp_get_offline_status(
                cache_file=cache_file,
                eval_fn=lambda *_a, **_k: {"ok": True, "items": [{"uri": "spotify:playlist:xyz"}]},
            )
            self.assertTrue(res["ok"])
            self.assertEqual(res["items"]["spotify:playlist:xyz"]["offline_state"], "not_downloaded")
            self.assertEqual(res["items"]["spotify:playlist:xyz"]["progress"], 0)

    def test_int_27_save_discovery_mixes_cache_thread_safe(self):
        from py_modules.integrations.cdp import cache as cdp_cache

        with tempfile.TemporaryDirectory() as tmp:
            cache_file = os.path.join(tmp, "discovery.json")
            errors: list[Exception] = []

            def _writer(i: int):
                try:
                    for j in range(5):
                        cdp_cache.save_discovery_mixes_cache({"i": i, "j": j}, cache_file=cache_file)
                except Exception as exc:
                    errors.append(exc)

            threads = [threading.Thread(target=_writer, args=(idx,)) for idx in range(4)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
            self.assertEqual(errors, [])
            loaded = cdp_cache.load_discovery_mixes_cache(cache_file=cache_file)
            self.assertIn("i", loaded)


class TestPhase49BackendHighDom(unittest.IsolatedAsyncioTestCase):
    def test_dom_08_parse_busctl_multiline_prepare_for_sleep(self):
        from py_modules.core import resilience

        sample = """
        ‣ Type=signal  Endian=l  Flags=1  Version=1 Cookie=42
          Sender=:1.0  Path=/org/freedesktop/login1  Interface=org.freedesktop.login1.Manager  Member=PrepareForSleep
          MESSAGE "b" {
                  BOOLEAN true;
          };
        ‣ Type=signal  Endian=l  Flags=1  Version=1 Cookie=43
          Sender=:1.0  Path=/org/freedesktop/login1  Interface=org.freedesktop.login1.Manager  Member=PrepareForSleep
          MESSAGE "b" {
                  BOOLEAN false;
          };
        """
        self.assertEqual(resilience.parse_busctl_prepare_for_sleep(sample), [True, False])
        self.assertGreater(resilience.boottime_now(), 0.0)

    async def test_dom_14_library_rejects_path_injection_ids(self):
        from py_modules.domains.library import catalog, playlists, playlists_crud

        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
        for bad_id in ("../me", "abc/def", "abc?foo=bar", "abc#frag", "", None):
            r_alb = await catalog.get_album_tracks(plugin, bad_id)  # type: ignore[arg-type]
            self.assertFalse(r_alb["ok"])
            r_art = await catalog.get_artist_albums(plugin, bad_id)  # type: ignore[arg-type]
            self.assertFalse(r_art["ok"])
            r_art_info = await catalog.get_artist_info(plugin, bad_id)  # type: ignore[arg-type]
            self.assertFalse(r_art_info["ok"])
            r_art_all = await catalog.get_artist_all_tracks(plugin, bad_id)  # type: ignore[arg-type]
            self.assertFalse(r_art_all["ok"])
            r_pl = await playlists.get_playlist_tracks(plugin, bad_id)  # type: ignore[arg-type]
            self.assertFalse(r_pl["ok"])
            r_add = await playlists_crud.add_track_to_playlist(plugin, bad_id, "spotify:track:1")  # type: ignore[arg-type]
            self.assertFalse(r_add["ok"])
            r_upd = await playlists_crud.update_playlist_details(plugin, bad_id, "Name")  # type: ignore[arg-type]
            self.assertFalse(r_upd["ok"])
            r_del = await playlists_crud.delete_playlist(plugin, bad_id)  # type: ignore[arg-type]
            self.assertFalse(r_del["ok"])
            r_reord = await playlists_crud.reorder_playlist_tracks(plugin, bad_id, 0, 1)  # type: ignore[arg-type]
            self.assertFalse(r_reord["ok"])
            r_rem = await playlists_crud.remove_track_from_playlist(plugin, bad_id, "spotify:track:1")  # type: ignore[arg-type]
            self.assertFalse(r_rem["ok"])

    async def test_dom_15_discovery_cache_profile_isolation(self):
        from py_modules.domains.library import discovery, discovery_releases

        disk = {
            "version": 2,
            "profiles": {
                "user-a": {"mixes": [{"uri": "spotify:playlist:secret-a"}]},
                "user-b": {"mixes": [{"uri": "spotify:playlist:secret-b"}]},
            },
        }
        a_entry = discovery._read_profile_discovery_cache(disk, "user-a")
        b_entry = discovery._read_profile_discovery_cache(disk, "user-b")
        c_entry = discovery._read_profile_discovery_cache(disk, "user-c")
        self.assertEqual(a_entry["mixes"][0]["uri"], "spotify:playlist:secret-a")
        self.assertEqual(b_entry["mixes"][0]["uri"], "spotify:playlist:secret-b")
        self.assertEqual(c_entry, {})

        # Verify get_discovery_feed partitions in-memory _DISCOVERY_CACHE by profile key
        discovery_releases._DISCOVERY_CACHE.clear()
        plugin_a = SimpleNamespace(
            _ensure_token=AsyncMock(return_value="tok-a"), _current_user_id="user-a", _settings={}
        )
        plugin_b = SimpleNamespace(
            _ensure_token=AsyncMock(return_value="tok-b"), _current_user_id="user-b", _settings={}
        )
        with (
            patch.object(
                discovery_releases,
                "_fetch_made_for_you_section",
                new=AsyncMock(side_effect=[{"made_for_you": [{"id": "a"}]}, {"made_for_you": [{"id": "b"}]}]),
            ),
            patch.object(discovery_releases, "_fetch_top_tracks_section", new=AsyncMock(return_value=([], False))),
            patch.object(discovery_releases, "_fetch_top_artists_section", new=AsyncMock(return_value=([], False))),
            patch.object(discovery_releases, "_fetch_new_releases_section", new=AsyncMock(return_value=[])),
        ):
            res_a = await discovery_releases.get_discovery_feed(plugin_a)
            res_b = await discovery_releases.get_discovery_feed(plugin_b)
        self.assertEqual(res_a["made_for_you"][0]["id"], "a")
        self.assertEqual(res_b["made_for_you"][0]["id"], "b")
        self.assertIn("made_for_you:user-a:librespot", discovery_releases._DISCOVERY_CACHE)
        self.assertIn("made_for_you:user-b:librespot", discovery_releases._DISCOVERY_CACHE)

    async def test_dom_18_poll_api_loop_survives_exception(self):
        from py_modules.domains.playback import polling

        calls = 0

        async def _poll():
            nonlocal calls
            calls += 1
            if calls == 1:
                raise RuntimeError("transient glitch")
            raise asyncio.CancelledError()

        plugin = SimpleNamespace(
            _poll_wake_event=asyncio.Event(),
            _poll_playback=_poll,
            _event_server=SimpleNamespace(get_poll_interval=lambda _p: 0.01),
        )

        async def _fake_wait_for(coro, timeout=None):
            coro.close()
            return None

        with patch("py_modules.domains.playback.polling.asyncio.wait_for", side_effect=_fake_wait_for):
            await polling._poll_api_loop(plugin)
        self.assertEqual(calls, 2)

    async def test_dom_19_radio_and_queue_handle_rate_limit(self):
        from py_modules.domains.playback import queue, radio
        from py_modules.integrations.spotify.client import SpotifyRateLimitError

        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"))
        with patch.object(
            queue,
            "_exec",
            new=AsyncMock(side_effect=SpotifyRateLimitError("429", retry_after=5.0)),
        ):
            res_q = await queue.add_to_queue(plugin, "spotify:track:123")
        self.assertFalse(res_q["ok"])
        self.assertTrue(res_q.get("rate_limited"))

        radio._reset_radio_cache()
        with patch.object(
            radio,
            "_tier2_recommendations",
            new=AsyncMock(side_effect=SpotifyRateLimitError("429", retry_after=5.0)),
        ):
            res_r = await radio.start_radio(plugin, "track", "12345")
        self.assertFalse(res_r["ok"])
        self.assertTrue(res_r.get("rate_limited"))

    async def test_dom_20_volume_hard_100_cap_and_nonfinite_guard(self):
        from py_modules.domains.playback import volume

        plugin = SimpleNamespace(_ensure_token=AsyncMock(return_value="tok"), _pa_volume_boosted=True, _settings={})
        for bad_val in (math.nan, math.inf, -math.inf, True):
            res = await volume.set_volume(plugin, bad_val)  # type: ignore[arg-type]
            self.assertFalse(res["ok"])

        captured_cmds: list[list[str]] = []

        async def _fake_exec(fn, timeout=2):
            return fn()

        def _fake_run(cmd, **_kwargs):
            captured_cmds.append(list(cmd))
            return SimpleNamespace(returncode=0, stdout="", stderr="")

        fader = volume.VolumeFader(plugin)
        self.assertLessEqual(fader._compute_target_sink_volume(), 100.0)
        self.assertEqual(volume._compute_boost_target(None), 100.0)

        with (
            patch.object(volume, "_exec", side_effect=_fake_exec),
            patch.object(volume.subprocess, "run", side_effect=_fake_run),
            patch.object(volume, "_build_deck_command", side_effect=lambda c: (c, {})),
        ):
            self.assertFalse(await fader._apply_sink_volume("42", math.nan))
            self.assertFalse(await fader._apply_sink_volume("42", math.inf))
            self.assertTrue(await fader._apply_sink_volume("42", 150.0))
            self.assertEqual(captured_cmds[-1][-1], "100%")
            self.assertTrue(await fader._apply_sink_volume("42", -10.0))
            self.assertEqual(captured_cmds[-1][-1], "0%")

        # Verify set_pa_volume_percent strips LD_LIBRARY_PATH, passes timeout=, and ignores steamwebhelper/Chromium
        pa_calls: list[tuple[list[str], dict]] = []
        sink_list_stdout = (
            "Sink Input #7\n"
            "\tProperties:\n"
            '\t\tapplication.process.binary = "steamwebhelper"\n'
            '\t\tapplication.process.id = "9999"\n'
            "Sink Input #12\n"
            "\tProperties:\n"
            '\t\tapplication.name = "librespot"\n'
            '\t\tapplication.process.id = "9999"\n'
        )

        def _fake_pa_run(cmd, **kwargs):
            pa_calls.append((list(cmd), dict(kwargs)))
            out = sink_list_stdout if "list" in cmd else ""
            return SimpleNamespace(returncode=0, stdout=out, stderr="")

        pa_plugin = SimpleNamespace(_process=SimpleNamespace(pid=9999))
        with (
            patch.dict(volume.os.environ, {"LD_LIBRARY_PATH": "/bad/decky/lib"}, clear=False),
            patch.object(volume, "_exec", side_effect=_fake_exec),
            patch.object(volume.subprocess, "run", side_effect=_fake_pa_run),
        ):
            self.assertTrue(await volume.set_pa_volume_percent(pa_plugin, 150))
        self.assertEqual(len(pa_calls), 2)
        self.assertNotIn("LD_LIBRARY_PATH", pa_calls[0][1]["env"])
        self.assertIsNotNone(pa_calls[0][1].get("timeout"))
        self.assertNotIn("LD_LIBRARY_PATH", pa_calls[1][1]["env"])
        self.assertIsNotNone(pa_calls[1][1].get("timeout"))
        self.assertEqual(pa_calls[1][0][-2:], ["12", "100%"])


if __name__ == "__main__":
    unittest.main()
