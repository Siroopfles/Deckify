"""Targeted offline unit tests for py_modules/core coverage gaps (Phase 38-04).

Covers uncovered branches across:
- py_modules/core/supervisor.py
- py_modules/core/feature_registry.py
- py_modules/core/privacy.py
- py_modules/core/config.py
- py_modules/core/storage.py
- py_modules/core/settings_rpc.py
- py_modules/core/resilience.py

All subprocess, socket, PipeWire, and filesystem operations are isolated via
mocks and temporary directories. No live network or host daemon access occurs.
"""

from __future__ import annotations

import asyncio
import json
import os
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

sys.modules.setdefault(
    "decky",
    SimpleNamespace(
        DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_LOG_DIR=tempfile.gettempdir(),
        DECKY_PLUGIN_VERSION="0.8.0-test",
        logger=MagicMock(),
        emit=AsyncMock(),
    ),
)

from py_modules.core import (  # noqa: E402
    config,
    privacy,
    resilience,
    settings_rpc,
    storage,
    supervisor,
)
from py_modules.core import db as db_mod  # noqa: E402
from py_modules.core.app_context import AppContext  # noqa: E402
from py_modules.core.feature_registry import FeatureRegistry  # noqa: E402


class TestSupervisorCoverage(unittest.IsolatedAsyncioTestCase):
    """Covers uncovered branches in py_modules/core/supervisor.py."""

    def test_send_group_signal_posix_paths(self) -> None:
        proc = SimpleNamespace(pid=4242)
        fake_os = SimpleNamespace(
            name="posix",
            getpgid=MagicMock(return_value=4242),
            killpg=MagicMock(),
        )
        with patch.object(supervisor, "os", fake_os):
            self.assertTrue(supervisor._send_group_signal(proc, signal.SIGTERM))
            fake_os.killpg.assert_called_once_with(4242, signal.SIGTERM)

            # Invalid pid
            self.assertFalse(supervisor._send_group_signal(SimpleNamespace(pid=0), signal.SIGTERM))
            self.assertFalse(supervisor._send_group_signal(SimpleNamespace(pid="bad"), signal.SIGTERM))

            # Not group leader
            fake_os.getpgid.return_value = 999
            self.assertFalse(supervisor._send_group_signal(proc, signal.SIGTERM))

            # OSError / ProcessLookupError swallowed
            fake_os.getpgid.side_effect = ProcessLookupError("gone")
            self.assertFalse(supervisor._send_group_signal(proc, signal.SIGTERM))

    async def test_wait_process_no_wait_fn(self) -> None:
        await supervisor._wait_process(SimpleNamespace(), 1.0)

    async def test_supervisor_lifecycle_and_edge_cases(self) -> None:
        sup = supervisor.TaskSupervisor()
        await sup.start()
        # Second start while already running is a no-op
        await sup.start()

        # _run_group guard when events are unset
        uninit = supervisor.TaskSupervisor()
        with self.assertRaises(RuntimeError):
            await uninit._run_group()

        # _schedule_in_group guard when TaskGroup inactive
        with self.assertRaises(RuntimeError):
            uninit._schedule_in_group("t", lambda: asyncio.sleep(0), False, 0.01, 0.05)

        # Spawn and replace an existing running task with the same name
        started = asyncio.Event()

        async def _long() -> None:
            started.set()
            await asyncio.sleep(10)

        t1 = sup.spawn("worker", _long)
        assert t1 is not None
        await started.wait()
        t2 = sup.spawn("worker", lambda: asyncio.sleep(0.01))
        assert t2 is not None
        await asyncio.sleep(0.03)
        self.assertTrue(t1.cancelled())

        # Failing task with restart=False returns None without crashing group
        async def _boom() -> None:
            raise ValueError("boom once")

        t_boom = sup.spawn("boom", _boom, restart=False)
        assert t_boom is not None
        await t_boom

        # Failing task with restart=True sleeps with backoff and retries
        calls = 0

        async def _flaky() -> str:
            nonlocal calls
            calls += 1
            if calls == 1:
                raise RuntimeError("transient")
            return "ok"

        t_flaky = sup.spawn("flaky", _flaky, restart=True, base_backoff_s=0.01, max_backoff_s=0.05)
        assert t_flaky is not None
        res = await t_flaky
        self.assertEqual(res, "ok")
        self.assertEqual(calls, 2)

        # cancel_task returns False for missing task, True for active
        self.assertFalse(sup.cancel_task("nonexistent"))
        t_c = sup.spawn("cancellable", lambda: asyncio.sleep(10))
        assert t_c is not None
        self.assertTrue(sup.cancel_task("cancellable"))

        # register / unregister process
        dummy_proc = SimpleNamespace(returncode=0)
        sup.register_process(dummy_proc)
        self.assertEqual(sup.tracked_process_count, 1)
        sup.unregister_process(dummy_proc)
        self.assertEqual(sup.tracked_process_count, 0)

        # Spawn returns None after shutdown
        await sup.shutdown(timeout=0.5)
        self.assertIsNone(sup.spawn("after", lambda: asyncio.sleep(0)))

    async def test_supervisor_shutdown_runner_timeout(self) -> None:
        sup = supervisor.TaskSupervisor()
        await sup.start()

        async def _stuck() -> None:
            await asyncio.sleep(10)

        sup._runner_task = asyncio.create_task(_stuck())
        await sup.shutdown(timeout=0.02)
        self.assertFalse(sup.is_running)


class TestFeatureRegistryCoverage(unittest.IsolatedAsyncioTestCase):
    """Covers uncovered branches in py_modules/core/feature_registry.py."""

    def _make_registry(self, settings: dict | None = None) -> tuple[FeatureRegistry, AppContext]:
        ctx = AppContext(
            settings=settings if settings is not None else {},
            logger=MagicMock(),
            emit=AsyncMock(),
            save_settings=MagicMock(),
        )
        return FeatureRegistry(ctx), ctx

    async def test_unknown_feature_and_emit_failure(self) -> None:
        reg, ctx = self._make_registry()
        self.assertFalse(reg.is_enabled("not_a_real_feature"))
        res = await reg.set_enabled("not_a_real_feature", True)
        self.assertFalse(res["ok"])

        # _emit_fault swallows emit errors and only notifies once
        ctx.emit.side_effect = RuntimeError("emit failed")
        await reg._emit_fault("mpris", "err1")
        await reg._emit_fault("mpris", "err2")
        self.assertEqual(ctx.emit.call_count, 1)

    async def test_quarantine_sync_no_loop_and_with_loop(self) -> None:
        reg, _ = self._make_registry()
        # With running loop
        reg._quarantine_sync("mpris", RuntimeError("sync boom"))
        await asyncio.sleep(0.01)
        self.assertTrue(reg._entries["mpris"].quarantined)

        # Without running loop
        with patch("py_modules.core.feature_registry.asyncio.get_running_loop", side_effect=RuntimeError("no loop")):
            reg._quarantine_sync("dock", RuntimeError("no loop boom"))
        self.assertTrue(reg._entries["dock"].quarantined)
        self.assertTrue(reg._entries["dock"].notified_fault)

    async def test_start_stop_set_enabled_and_guarded_errors(self) -> None:
        reg, ctx = self._make_registry({"feature_kill_switches": {"mpris": "invalid"}})
        reg.register("mpris", start_fn=MagicMock(), stop_fn=MagicMock(side_effect=RuntimeError("stop fail")))
        reg.register("dock", start_fn=MagicMock(side_effect=RuntimeError("start fail")), stop_fn=MagicMock())

        # Start all: mpris starts, dock quarantines
        await reg.start_all()
        self.assertTrue(reg._entries["mpris"].running)
        self.assertTrue(reg._entries["dock"].quarantined)

        # Disabled feature skipped in start_all
        await reg.set_enabled("equalizer", False)
        reg.register("equalizer", start_fn=MagicMock(), stop_fn=MagicMock())
        await reg.start_all()
        self.assertFalse(reg._entries["equalizer"].running)

        # Stopping mpris hits stop_fn error handler cleanly
        await reg.stop_all()
        self.assertFalse(reg._entries["mpris"].running)

        # save_settings failure on set_enabled returns ok=False
        ctx.save_settings.side_effect = OSError("disk full")  # type: ignore[union-attr]
        err_res = await reg.set_enabled("mpris", False)
        self.assertFalse(err_res["ok"])
        ctx.save_settings.side_effect = None  # type: ignore[union-attr]

        # set_enabled(True) failing start_fn quarantines
        reg.register("soundtrack", start_fn=MagicMock(side_effect=RuntimeError("s fail")))
        await reg.set_enabled("soundtrack", True)
        self.assertTrue(reg._entries["soundtrack"].quarantined)

        # set_enabled(False) failing stop_fn quarantines
        reg._entries["mpris"].running = True
        await reg.set_enabled("mpris", False)
        self.assertTrue(reg._entries["mpris"].quarantined)

        # set_enabled(False) when not running sets running=False directly
        res_off = await reg.set_enabled("equalizer", False)
        self.assertTrue(res_off["ok"])

        # run_guarded_async: disabled returns default, non-awaitable works, exception quarantines
        self.assertEqual(
            await reg.run_guarded_async("equalizer", lambda: "x", default="def"),
            "def",
        )
        self.assertEqual(
            await reg.run_guarded_async("cdp_bridge", lambda: 123, default=0),
            123,
        )

        async def _async_fail() -> None:
            raise RuntimeError("guarded async fail")

        self.assertEqual(
            await reg.run_guarded_async("cdp_bridge", _async_fail, default="fallback"),
            "fallback",
        )
        self.assertTrue(reg._entries["cdp_bridge"].quarantined)


class TestPrivacyCoverage(unittest.IsolatedAsyncioTestCase):
    """Covers uncovered branches in py_modules/core/privacy.py."""

    def test_size_and_safe_unlink_helpers(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            missing_dir = os.path.join(tmp, "nope")
            self.assertEqual(privacy._dir_size(missing_dir), 0)
            with patch("py_modules.core.privacy.os.path.getsize", side_effect=OSError("denied")):
                f = os.path.join(tmp, "a.bin")
                Path(f).write_bytes(b"abc")
                self.assertEqual(privacy._file_size(f), 0)
            with patch("py_modules.core.privacy.os.walk", side_effect=OSError("walk fail")):
                self.assertEqual(privacy._dir_size(tmp), 0)

            cleared: list[str] = []
            privacy._safe_unlink("", cleared)
            privacy._safe_unlink(os.sep, cleared)
            privacy._clear_directory_contents("", cleared)
            privacy._clear_directory_contents(missing_dir, cleared)
            self.assertEqual(cleared, [])

            sub = os.path.join(tmp, "sub")
            os.makedirs(sub)
            Path(os.path.join(sub, "f.txt")).write_text("hi", encoding="utf-8")
            privacy._clear_directory_contents(tmp, cleared)
            self.assertIn(sub, cleared)

    async def test_factory_reset_error_tolerance_and_backups_wipe(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cfg = os.path.join(tmp, "cfg")
            cache = os.path.join(tmp, "cache")
            backups = os.path.join(tmp, "backups")
            os.makedirs(cfg)
            os.makedirs(cache)
            os.makedirs(backups)
            Path(os.path.join(cfg, "tokens.json")).write_text("{}", encoding="utf-8")
            Path(os.path.join(backups, "b.json")).write_text("{}", encoding="utf-8")

            bad_task = MagicMock()
            bad_task.done.return_value = False
            bad_task.cancel.side_effect = RuntimeError("cancel fail")
            bad_storage = MagicMock()
            bad_storage.close.side_effect = RuntimeError("close fail")
            plugin = SimpleNamespace(
                _stop_librespot=AsyncMock(side_effect=RuntimeError("stop fail")),
                _poll_task=bad_task,
                _api_poll_task=None,
                _close_storage=MagicMock(side_effect=RuntimeError("close_storage fail")),
                _storage=bad_storage,
                _settings={},
                _tokens={"access_token": "secret"},
            )
            privacy.set_active_storage(bad_storage)
            res = await privacy.factory_reset(
                plugin,
                preserve_backups=False,
                paths={
                    "config_dir": cfg,
                    "cache_dir": cache,
                    "db_path": os.path.join(cfg, "deckify.db"),
                    "backups_dir": backups,
                },
            )
            self.assertTrue(res["ok"])
            self.assertFalse(res["preserved_backups"])
            self.assertFalse(os.path.exists(backups))

    def test_os_release_version_pactl_and_logs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            os_rel = os.path.join(tmp, "os-release")
            Path(os_rel).write_text('# comment\n\nNAME="SteamOS"\nBADLINE\nVERSION_ID=3.7\n', encoding="utf-8")
            with patch("py_modules.core.privacy.os.path.isfile", return_value=True):
                with patch("builtins.open", unittest.mock.mock_open(read_data='NAME="SteamOS"\n# c\nVERSION_ID=3.7\n')):
                    info = privacy._read_os_release()
                    self.assertEqual(info.get("NAME"), "SteamOS")
                with patch("builtins.open", side_effect=OSError("boom")):
                    self.assertEqual(privacy._read_os_release(), {})

            # _read_plugin_version fallback on error
            with patch("builtins.open", side_effect=OSError("unreadable")):
                self.assertIsInstance(privacy._read_plugin_version(), str)

            # _collect_pactl_info_sync failure path
            with patch("py_modules.core.privacy.subprocess.run", side_effect=OSError("no pactl")):
                self.assertEqual(privacy._collect_pactl_info_sync(), "")

            # _collect_redacted_logs handles listdir OSError and read OSError
            with patch("py_modules.core.privacy.os.listdir", side_effect=OSError("denied")):
                entries = privacy._collect_redacted_logs(tmp)
                self.assertIn("logs/deckify.log", entries)

            log_file = os.path.join(tmp, "deckify.log")
            Path(log_file).write_text("Bearer secret123\n", encoding="utf-8")
            with patch("builtins.open", side_effect=OSError("read err")):
                entries = privacy._collect_redacted_logs(tmp)
                self.assertEqual(entries["logs/deckify.log"], "")

            self.assertEqual(privacy._sanitize_settings_for_diagnostics("not-a-dict"), {})

    async def test_export_diagnostics_zip_handles_exec_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            plugin = SimpleNamespace(_settings={"audio_backend": "librespot"}, _access_token=None)
            with patch("py_modules.core.privacy._exec", AsyncMock(side_effect=RuntimeError("exec boom"))):
                res = await privacy.export_diagnostics_zip(plugin, output_dir=tmp, log_dir=tmp)
            self.assertTrue(res["ok"])
            self.assertTrue(os.path.isfile(res["path"]))


class TestConfigCoverage(unittest.TestCase):
    """Covers uncovered branches in py_modules/core/config.py."""

    def test_tokens_corrupt_and_oserror(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tfile = os.path.join(tmp, "tokens.json")
            # Non-dict JSON quarantined
            Path(tfile).write_text("[1, 2, 3]", encoding="utf-8")
            self.assertEqual(config.load_tokens(tfile), {})
            # Corrupt JSON quarantined
            Path(tfile).write_text("{bad json", encoding="utf-8")
            self.assertEqual(config.load_tokens(tfile), {})
            # OSError returns {}
            Path(tfile).write_text("{}", encoding="utf-8")
            with patch("builtins.open", side_effect=OSError("io fail")):
                self.assertEqual(config.load_tokens(tfile), {})

    def test_clamp_with_field_meta_variants(self) -> None:
        # String options: exact, case-insensitive, invalid -> default
        with patch.dict(
            config.SETTINGS_FIELD_META,
            {
                ("d", "str_opt"): SimpleNamespace(options=("alpha", "Beta"), min=None, max=None),
                ("d", "flt_opt"): SimpleNamespace(options=(1.0, 2.5), min=None, max=None),
                ("d", "int_rng"): SimpleNamespace(options=None, min=1, max=10),
                ("d", "flt_rng"): SimpleNamespace(options=None, min=0.5, max=5.0),
            },
        ):
            self.assertEqual(config._clamp_with_field_meta("d", "str_opt", "alpha", "alpha"), "alpha")
            self.assertEqual(config._clamp_with_field_meta("d", "str_opt", "beta", "alpha"), "Beta")
            self.assertEqual(config._clamp_with_field_meta("d", "str_opt", "gamma", "alpha"), "alpha")

            self.assertEqual(config._clamp_with_field_meta("d", "flt_opt", True, 1.0), 1.0)
            self.assertEqual(config._clamp_with_field_meta("d", "flt_opt", "bad", 1.0), 1.0)
            self.assertEqual(config._clamp_with_field_meta("d", "flt_opt", float("nan"), 1.0), 1.0)
            self.assertEqual(config._clamp_with_field_meta("d", "flt_opt", 2.5, 1.0), 2.5)
            self.assertEqual(config._clamp_with_field_meta("d", "flt_opt", 9.9, 1.0), 1.0)

            self.assertEqual(config._clamp_with_field_meta("d", "int_rng", True, 5), 5)
            self.assertEqual(config._clamp_with_field_meta("d", "int_rng", "bad", 5), 5)
            self.assertEqual(config._clamp_with_field_meta("d", "int_rng", 99, 5), 10)
            self.assertEqual(config._clamp_with_field_meta("d", "int_rng", -5, 5), 1)

            self.assertEqual(config._clamp_with_field_meta("d", "flt_rng", "bad", 2.0), 2.0)
            self.assertEqual(config._clamp_with_field_meta("d", "flt_rng", float("inf"), 2.0), 2.0)
            self.assertEqual(config._clamp_with_field_meta("d", "flt_rng", 0.1, 2.0), 0.5)
            self.assertEqual(config._clamp_with_field_meta("d", "flt_rng", 99.0, 2.0), 5.0)

    def test_sanitize_flat_settings_invalid_values(self) -> None:
        raw = {
            "crossfade_seconds": "nope",
            "soundtrack_default_playlist": 123,
            "overlay_enabled": 1,
            "overlay_position": "center",
            "overlay_autohide": 0,
            "overlay_show_progress": 1,
            "eq_custom_bands": "not-a-list",
            "auto_ducking": 1,
            "duck_fade_down_duration": "bad",
            "duck_fade_up_duration": "bad",
            "ducking_mode": "weird",
            "ducking_proportional_pct": "bad",
            "voice_ducking_enabled": 0,
            "voice_ducking_volume": "bad",
            "voice_ducking_hold_delay": "bad",
            "resilience_bookmark_expiry_hours": True,
            "silent_banner_enabled": 0,
            "silent_banner_position": 42,
        }
        res = config._sanitize_flat_settings(raw)
        self.assertEqual(res["crossfade_seconds"], 0)
        self.assertEqual(res["soundtrack_default_playlist"], "")
        self.assertEqual(res["overlay_position"], "top-right")
        self.assertEqual(res["eq_custom_bands"], [0.0] * 10)
        self.assertEqual(res["ducking_mode"], "proportional")
        self.assertEqual(res["resilience_bookmark_expiry_hours"], 12)
        self.assertFalse(res["silent_banner_enabled"])
        self.assertEqual(res["silent_banner_position"], "top-right")

        # Crossfade bool & NaN eq band
        res2 = config._sanitize_flat_settings({"crossfade_seconds": True, "eq_custom_bands": [float("nan")]})
        self.assertEqual(res2["crossfade_seconds"], 0)
        self.assertEqual(res2["eq_custom_bands"][0], 0.0)

    def test_load_settings_v2_corrupt_bak_and_resolve_keys(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            sfile = os.path.join(tmp, "settings.json")
            bak = f"{sfile}.v1.bak"
            # Corrupt settings with valid v1 backup
            Path(sfile).write_text("{corrupt", encoding="utf-8")
            Path(bak).write_text(json.dumps({"audio_backend": "librespot"}), encoding="utf-8")
            v2 = config.load_settings_v2(sfile)
            self.assertEqual(v2["schema_version"], 2)

            # Corrupt settings with corrupt backup falls back to default
            Path(sfile).write_text("{corrupt2", encoding="utf-8")
            Path(bak).write_text("{also bad", encoding="utf-8")
            v2_def = config.load_settings_v2(sfile)
            self.assertEqual(v2_def["schema_version"], 2)

            # Non-dict JSON quarantined
            Path(sfile).write_text("[]", encoding="utf-8")
            v2_arr = config.load_settings_v2(sfile)
            self.assertEqual(v2_arr["schema_version"], 2)

            # v2 with accidentally embedded token keys strips them
            v2_with_tok = config.flat_to_v2(dict(config.DEFAULT_SETTINGS))
            v2_with_tok["access_token"] = "tok"
            Path(sfile).write_text(json.dumps(v2_with_tok), encoding="utf-8")
            loaded = config.load_settings_v2(sfile)
            self.assertNotIn("access_token", loaded)

            # OSError fallback
            with patch("builtins.open", side_effect=OSError("boom")):
                self.assertEqual(config.load_settings_v2(sfile)["schema_version"], 2)

        # resolve/get/set setting key helpers
        self.assertIsNone(config.resolve_setting_key("nope.field"))
        self.assertEqual(config.get_setting_value({"x": 1}, "unknown_key", "def"), "def")
        self.assertEqual(config.get_setting_value({"audio_backend": "librespot"}, "audio_backend"), "librespot")
        ok, _, err = config.set_setting_value({}, "totally_unknown", 1)
        self.assertFalse(ok)
        self.assertIsNotNone(err)
        ok2, val2, err2 = config.set_setting_value({}, "audio_backend", "librespot")
        self.assertTrue(ok2)
        self.assertEqual(val2, "librespot")
        self.assertIsNone(err2)

        # _save_settings_impl extracts tokens
        with tempfile.TemporaryDirectory() as tmp:
            sfile = os.path.join(tmp, "settings.json")
            config._save_settings_impl({"audio_backend": "librespot", "access_token": "abc"}, sfile)
            self.assertEqual(config.load_tokens(os.path.join(tmp, "tokens.json")).get("access_token"), "abc")

        # clamp_offline_min_free_gb non-finite
        self.assertEqual(config.clamp_offline_min_free_gb(float("inf")), 3.0)
        self.assertEqual(config.clamp_offline_min_free_gb(float("nan")), 3.0)
        self.assertEqual(config.clamp_offline_min_free_gb(100), 50.0)


class TestStorageCoverage(unittest.TestCase):
    """Covers uncovered branches in py_modules/core/storage.py."""

    def test_storage_validation_and_corrupt_migration_paths(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = os.path.join(tmp, "test.db")
            svc = storage.StorageService(db_path=db_path)
            svc.initialize()

            # Unsupported pragma
            with self.assertRaises(ValueError):
                svc.execute_pragma("drop_table")

            # Lyrics offset validation
            self.assertEqual(svc.get_lyrics_offset(""), 0)
            with self.assertRaises(ValueError):
                svc.set_lyrics_offset("   ", 100)

            # Corrupt stats JSON skipped gracefully
            conn = svc._require_conn()
            with conn:
                conn.execute(
                    "INSERT INTO listening_stats_daily (date_key, music_ms, podcast_ms, payload_json, updated_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    ("2026-01-01", 0, 0, "{bad", time.time()),
                )
            self.assertEqual(svc.get_stats_payload()["days"], {})
            svc.save_stats_payload({"days": "not-a-dict"})  # type: ignore[arg-type]

            # Corrupt session bookmark JSON returns None
            with conn:
                conn.execute(
                    "INSERT INTO session_bookmarks (profile_id, payload_json, updated_at) VALUES ('default', ?, ?)",
                    ("{bad", time.time()),
                )
            self.assertIsNone(svc.get_session_bookmark())
            svc.save_session_bookmark({"track_id": "t1"})
            self.assertEqual(svc.get_session_bookmark()["track_id"], "t1")
            svc.clear_session_bookmark()
            self.assertIsNone(svc.get_session_bookmark())

            # Queue metadata validation + corrupt JSON
            self.assertIsNone(svc.get_queue_metadata(""))
            with self.assertRaises(ValueError):
                svc.set_queue_metadata("  ", {"a": 1})
            svc.set_queue_metadata("k1", {"a": 1})
            svc.delete_queue_metadata("")
            svc.delete_queue_metadata("k1")
            with conn:
                conn.execute(
                    "INSERT INTO queue_metadata (key, payload_json, updated_at) VALUES (?, ?, ?)",
                    ("corrupt", "{bad", time.time()),
                )
            self.assertIsNone(svc.get_queue_metadata("corrupt"))

            # queue_coalesced_write validation errors
            with self.assertRaises(ValueError):
                svc.queue_coalesced_write("bookmark", payload="not-a-dict")
            with self.assertRaises(ValueError):
                svc.queue_coalesced_write("cache_touch", "", "img")
            with self.assertRaises(ValueError):
                svc.queue_coalesced_write("queue_metadata", " ", {})
            with self.assertRaises(ValueError):
                svc.queue_coalesced_write("unknown_kind")

            # _is_safe_cache_file rejects None, symlinks, outside root
            self.assertIsNone(svc._is_safe_cache_file(None))
            self.assertIsNone(svc._is_safe_cache_file(os.path.join(os.sep, "etc", "passwd")))

            # evict_cache with category and ttl_seconds=None
            svc.touch_cache_entry("c1", "images", None, 100, ttl_seconds=0)
            ev1 = svc.evict_cache(max_bytes=10, category="images", ttl_seconds=None)
            self.assertIn("evicted_expired", ev1)
            ev2 = svc.evict_cache(max_bytes=None, category="images", cache_quota_mb=250)
            self.assertIn("evicted_lru", ev2)

            # _row_to_outbox_dict handles corrupt and non-dict payloads
            bad_row = {
                "id": 1,
                "mutation_type": "like",
                "resource_key": "t1",
                "payload_json": "[1,2]",
                "created_at": 1.0,
                "status": "pending",
                "attempts": 0,
                "last_error": None,
                "http_status": None,
            }
            self.assertEqual(svc._row_to_outbox_dict(bad_row)["payload"], {})  # type: ignore[arg-type]
            bad_row["payload_json"] = "{bad"
            self.assertEqual(svc._row_to_outbox_dict(bad_row)["payload"], {})  # type: ignore[arg-type]

            # migrate_legacy_json: missing dir + non-dict files quarantined
            self.assertEqual(svc.migrate_legacy_json("")["listening_stats.json"], "skipped")
            leg = os.path.join(tmp, "legacy")
            os.makedirs(leg)
            Path(os.path.join(leg, "listening_stats.json")).write_text("[]", encoding="utf-8")
            Path(os.path.join(leg, "lyrics_offsets.json")).write_text("[]", encoding="utf-8")
            Path(os.path.join(leg, "session_bookmark.json")).write_text("[]", encoding="utf-8")
            mig = svc.migrate_legacy_json(leg)
            self.assertEqual(mig["listening_stats.json"], "quarantined")
            self.assertEqual(mig["lyrics_offsets.json"], "quarantined")
            self.assertEqual(mig["session_bookmark.json"], "quarantined")

            svc.close()

    def test_storage_initialize_recovers_from_migration_error(self) -> None:
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            db_path = os.path.join(tmp, "mig.db")
            svc = storage.StorageService(db_path=db_path, auto_initialize=False)
            self.assertEqual(svc.db_path, os.path.abspath(db_path))
            calls = 0
            orig_apply = db_mod.apply_migrations

            def _fail_once(conn: sqlite3.Connection) -> None:
                nonlocal calls
                calls += 1
                if calls == 1:
                    raise sqlite3.DatabaseError("schema boom")
                orig_apply(conn)

            with (
                patch.object(db_mod, "apply_migrations", side_effect=_fail_once),
                patch.object(svc._db, "quarantine_db_files") as mock_q,
            ):
                svc.initialize()
            self.assertEqual(calls, 2)
            mock_q.assert_called_once()
            svc.close()


class TestSettingsRpcCoverage(unittest.IsolatedAsyncioTestCase):
    """Covers uncovered validation and backup branches in py_modules/core/settings_rpc.py."""

    def _make_plugin(self) -> SimpleNamespace:
        return SimpleNamespace(
            _settings=dict(config.DEFAULT_SETTINGS),
            _storage=MagicMock(),
            _input_watcher=MagicMock(),
            _bookmark_manager=MagicMock(),
            _equalizer_manager=MagicMock(apply_preset=AsyncMock()),
            _soundtrack_manager=None,
            _dock_switcher=MagicMock(on_settings_changed=AsyncMock()),
            _mpris_bridge=MagicMock(on_settings_changed=AsyncMock()),
            _power_governor=MagicMock(evaluate_now=AsyncMock()),
            _spectrum_analyzer=MagicMock(evaluate_state=AsyncMock()),
            _stats_tracker=None,
            _backup_manager=None,
            _apply_equalizer_preset=AsyncMock(return_value={"ok": False, "error": "eq fail"}),
            _public_settings_payload=MagicMock(return_value={"ok": True}),
        )

    async def test_set_setting_validation_matrix(self) -> None:
        plugin = self._make_plugin()
        with patch.object(settings_rpc, "_save_settings"):
            # desktop_chords_opt_in notifies watcher
            r = await settings_rpc.set_setting(plugin, "desktop_chords_opt_in", True)
            self.assertTrue(r["ok"])
            plugin._input_watcher.set_desktop_opt_in.assert_called_once_with(True)

            # Invalid enum/type branches
            for key, bad_val in [
                ("romanize_display_style", 123),
                ("romanize_display_style", "invalid"),
                ("tv_auto_activate_mode", 123),
                ("tv_auto_activate_mode", "invalid"),
                ("tv_layout_override", 123),
                ("tv_layout_override", "invalid"),
                ("cache_quota_mb", True),
                ("cache_quota_mb", "notint"),
                ("tv_visualizer_style", 123),
                ("tv_visualizer_style", "invalid"),
                ("ducking_proportional_pct", "bad"),
                ("voice_ducking_volume", "bad"),
                ("auto_ducking_volume", "bad"),
                ("eq_preset", "flat"),  # returns eq fail from mock
                ("game_audio_profiles", "not-a-dict"),
                ("pinned_playlists", "not-a-list"),
                ("pinned_playlists", [{}, {}, {}, {}, {}]),
            ]:
                res = await settings_rpc.set_setting(plugin, key, bad_val)
                self.assertFalse(res["ok"], f"Expected failure for {key}={bad_val!r}")

            # Valid cache_quota_mb calls storage (and swallows storage errors)
            plugin._storage.set_cache_quota_mb.side_effect = RuntimeError("storage err")
            self.assertTrue((await settings_rpc.set_setting(plugin, "cache_quota_mb", 500))["ok"])

            # Valid travel_mode flags
            self.assertTrue((await settings_rpc.set_setting(plugin, "travel_mode_auto_enabled", False))["ok"])
            self.assertTrue((await settings_rpc.set_setting(plugin, "travel_mode_show_when_online", True))["ok"])
            self.assertTrue((await settings_rpc.set_setting(plugin, "offline_min_free_gb", 5.0))["ok"])

    async def test_stats_and_backup_rpcs_uninitialized_and_errors(self) -> None:
        plugin = self._make_plugin()
        # Uninitialized managers
        self.assertFalse((await settings_rpc.get_listening_stats(plugin))["ok"])
        self.assertFalse((await settings_rpc.reset_listening_stats(plugin))["ok"])
        self.assertFalse((await settings_rpc.create_profile_backup(plugin))["ok"])
        self.assertFalse((await settings_rpc.list_profile_backups(plugin))["ok"])
        self.assertFalse((await settings_rpc.preview_profile_backup(plugin, "a.json"))["ok"])
        self.assertFalse((await settings_rpc.restore_profile_backup(plugin, "a.json"))["ok"])
        self.assertFalse((await settings_rpc.delete_profile_backup(plugin, "a.json"))["ok"])

        # Exceptions from _exec
        plugin._stats_tracker = MagicMock()
        plugin._backup_manager = MagicMock()
        boom_exec = AsyncMock(side_effect=RuntimeError("exec boom"))
        with patch.object(
            settings_rpc,
            "_m",
            side_effect=lambda name, default: boom_exec if name == "_exec" else default,
        ):
            self.assertFalse((await settings_rpc.get_listening_stats(plugin))["ok"])
            self.assertFalse((await settings_rpc.reset_listening_stats(plugin))["ok"])
            self.assertFalse((await settings_rpc.create_profile_backup(plugin))["ok"])
            self.assertFalse((await settings_rpc.list_profile_backups(plugin))["ok"])
            self.assertFalse((await settings_rpc.preview_profile_backup(plugin, "a.json"))["ok"])
            self.assertFalse((await settings_rpc.restore_profile_backup(plugin, "a.json"))["ok"])
            self.assertFalse((await settings_rpc.delete_profile_backup(plugin, "a.json"))["ok"])

        # Successful restore_profile_backup re-syncs managers
        restore_payload = {
            "ok": True,
            "settings": dict(config.DEFAULT_SETTINGS),
            "lyrics_offsets": {},
            "mode": "replace",
        }
        ok_exec = AsyncMock(return_value=restore_payload)
        save_mock = MagicMock()
        def _ok_resolver(name: str, default: object) -> object:
            if name == "_exec":
                return ok_exec
            if name == "_save_settings":
                return save_mock
            return default

        with patch.object(settings_rpc, "_m", side_effect=_ok_resolver):
            res = await settings_rpc.restore_profile_backup(plugin, "a.json", mode="overwrite")
            self.assertTrue(res["ok"])
            self.assertEqual(res["mode"], "replace")
            await asyncio.sleep(0.01)


class TestResilienceCoverage(unittest.IsolatedAsyncioTestCase):
    """Covers uncovered branches in py_modules/core/resilience.py."""

    def test_clamping_and_onevent_parser_edge_cases(self) -> None:
        self.assertIsNone(resilience._clamp_non_negative_int("   "))
        self.assertIsNone(resilience._clamp_non_negative_int("abc"))
        self.assertEqual(resilience._clamp_non_negative_int("42"), 42)
        self.assertIsNone(resilience._clamp_volume_int("   "))
        self.assertIsNone(resilience._clamp_volume_int("abc"))
        self.assertEqual(resilience._clamp_volume_int("-5"), 0)
        self.assertEqual(resilience._clamp_volume_int("32768"), 50)
        self.assertEqual(resilience._clamp_volume_int("99999"), 100)

        # Non-str/bytes input
        self.assertIsNone(resilience.parse_onevent_payload(12345))  # type: ignore[arg-type]
        # HTTP LF-LF separator
        parsed = resilience.parse_onevent_payload("POST /ev HTTP/1.1\n\nPLAYER_EVENT=playing\nTRACK_ID=abc123")
        assert parsed is not None
        self.assertEqual(parsed["event"], "playing")
        # Empty / invalid JSON / non-dict JSON / unknown event
        self.assertIsNone(resilience.parse_onevent_payload("   "))
        self.assertIsNone(resilience.parse_onevent_payload("[1, 2, 3]"))
        self.assertIsNone(resilience.parse_onevent_payload("{bad json"))
        self.assertIsNone(resilience.parse_onevent_payload("PLAYER_EVENT=unknown_evt"))

        # track_changed defaults position_ms to 0, parses old_track_id
        ev = resilience.parse_onevent_payload(
            json.dumps({"PLAYER_EVENT": "track_changed", "TRACK_ID": "t1", "OLD_TRACK_ID": "t0"})
        )
        assert ev is not None
        self.assertEqual(ev["position_ms"], 0)
        self.assertEqual(ev["old_track_id"], "t0")

    async def test_event_server_start_stop_and_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            sock = os.path.join(tmp, "onevent.sock")
            plugin = SimpleNamespace(
                _settings={"audio_backend": "librespot"},
                _poll_play_state=None,
                _poll_track_id=None,
                _poll_wake_event=asyncio.Event(),
                _bookmark_manager=SimpleNamespace(on_onevent=AsyncMock(side_effect=RuntimeError("bm err"))),
                _mpris_bridge=SimpleNamespace(on_onevent=AsyncMock(side_effect=RuntimeError("mpris err"))),
                _poll_playback=AsyncMock(side_effect=RuntimeError("poll err")),
                _is_librespot_running=MagicMock(return_value=True),
            )
            srv = resilience.LibrespotEventServer(plugin, sock_path=sock, debounce_s=0.01)

            # No start_unix_server available (Windows)
            with patch.object(asyncio, "start_unix_server", None, create=True):
                self.assertFalse(await srv.start())
                self.assertTrue(srv._unhealthy)

            # start_unix_server raises OSError
            with patch.object(asyncio, "start_unix_server", AsyncMock(side_effect=OSError("bind err")), create=True):
                self.assertFalse(await srv.start())

            # stop handles server.close error and unlinks socket file
            Path(sock).write_text("", encoding="utf-8")
            bad_server = MagicMock()
            bad_server.close.side_effect = RuntimeError("close fail")
            srv._server = bad_server
            await srv.stop()
            self.assertFalse(os.path.exists(sock))

            # process_payload with track_changed and no track_id triggers signature debounce
            res_ev = await srv.process_payload("PLAYER_EVENT=track_changed\nPOSITION_MS=10")
            assert res_ev is not None
            await asyncio.sleep(0.05)

            # _handle_client reads payload and closes writer
            reader = AsyncMock()
            reader.read.return_value = b"POST / HTTP/1.1\r\n\r\nPLAYER_EVENT=paused"
            writer = MagicMock()
            writer.drain = AsyncMock()
            writer.wait_closed = AsyncMock()
            await srv._handle_client(reader, writer)
            writer.close.assert_called_once()

    async def test_bookmark_manager_network_and_recovery_branches(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            bm_file = os.path.join(tmp, "bookmark.json")
            plugin = SimpleNamespace(
                _settings={
                    "audio_backend": "librespot",
                    "resilience_auto_resume": True,
                    "resilience_bookmark_expiry_hours": "bad",
                    "resilience_toast_enabled": True,
                },
                _access_token="tok",
                _active_device={"name": "Living Room Phone"},
                _is_librespot_running=MagicMock(return_value=False),
                _last_event={"event": "stopped"},
                _poll_playback=AsyncMock(),
                get_devices=AsyncMock(return_value={"devices": "not-a-list"}),
                _ensure_token=AsyncMock(return_value="tok"),
                _kill_librespot=AsyncMock(),
                start_librespot=AsyncMock(),
            )
            mgr = resilience.SessionBookmarkManager(
                plugin,
                bookmark_file=bm_file,
                cooldown_s=0.0,
                wifi_grace_s=0.0,
                wake_grace_s=0.0,
                on_travel_mode_changed=lambda _s: asyncio.sleep(0),
            )
            mgr.set_manual_travel_mode(False)
            mgr._bookmark = {
                "track_uri": "spotify:track:abc",
                "context_uri": "spotify:playlist:pl1",
                "position_ms": 5000,
                "was_playing": True,
                "track_name": "Song",
                "artist": "Artist",
                "saved_at": time.time(),
            }
            # on_onevent triggers bookmark write on session_disconnected
            await mgr.on_onevent({"event": "session_disconnected"})
            self.assertTrue(os.path.exists(bm_file))

            # on_poll_network_result triggers auto travel mode + recovery
            await mgr.on_poll_network_result(False)
            self.assertTrue(mgr.travel_mode_enabled)

            with (
                patch("py_modules.core.resilience._exec", AsyncMock(return_value=True)),
                patch.object(
                    resilience.rpc_playback,
                    "play_tracks",
                    AsyncMock(return_value={"ok": False, "error": "no"}),
                ),
            ):
                plugin._active_device = None
                rec = await mgr.on_poll_network_result(True)
                assert rec is not None
                self.assertFalse(rec["ok"])

            # restore_held_bookmark when empty
            mgr._held_bookmark = None
            mgr._bookmark = None
            if os.path.exists(bm_file):
                os.unlink(bm_file)
            self.assertFalse((await mgr.restore_held_bookmark())["ok"])

            # restore_held_bookmark play_tracks failure
            mgr._held_bookmark = {
                "track_uri": "spotify:track:xyz",
                "context_uri": "",
                "position_ms": 0,
            }
            with patch.object(
                resilience.rpc_playback, "play_tracks", AsyncMock(return_value={"ok": False, "error": "fail"})
            ):
                self.assertFalse((await mgr.restore_held_bookmark())["ok"])

            # _fetch_current_player returns None on exception
            with patch("py_modules.core.resilience._exec", AsyncMock(side_effect=RuntimeError("api err"))):
                self.assertIsNone(await mgr._fetch_current_player("tok"))
            self.assertIsNone(await mgr._fetch_current_player(None))

            # _wait_for_local_device handles exception
            plugin.get_devices = AsyncMock(side_effect=RuntimeError("dev err"))
            await mgr._wait_for_local_device()

            # _restart_active_backend handles spotify_client
            plugin._settings["audio_backend"] = "spotify_client"
            plugin._spotify_client_process = SimpleNamespace(poll=lambda: None)
            plugin._kill_spotify_client = AsyncMock()
            plugin.start_spotify_client = AsyncMock()
            await mgr._restart_active_backend("wifi")
            plugin._kill_spotify_client.assert_awaited_once()

    def test_is_pid_alive_and_cleanup_stale_runtime_files(self) -> None:
        with patch("py_modules.core.resilience.os.kill", return_value=None):
            self.assertTrue(resilience.is_pid_alive(1234))
        with patch("py_modules.core.resilience.os.kill", side_effect=PermissionError("perm")):
            self.assertTrue(resilience.is_pid_alive(1234))
        self.assertFalse(resilience.is_pid_alive(0))

        with tempfile.TemporaryDirectory() as tmp:
            tmp_file = os.path.join(tmp, "leftover.tmp")
            pid_file = os.path.join(tmp, "dead.pid")
            Path(tmp_file).write_text("x", encoding="utf-8")
            Path(pid_file).write_text("99999999", encoding="utf-8")
            with patch("py_modules.core.resilience.is_pid_alive", return_value=False):
                removed = resilience.cleanup_stale_runtime_files(tmp, pid_files=["", "missing.pid"])
            self.assertIn(tmp_file, removed)
            self.assertIn(pid_file, removed)
            self.assertFalse(os.path.exists(tmp_file))
            self.assertFalse(os.path.exists(pid_file))

            # Ignore OSError on unlink
            tmp_file2 = os.path.join(tmp, "locked.tmp")
            pid_file2 = os.path.join(tmp, "locked.pid")
            Path(tmp_file2).write_text("x", encoding="utf-8")
            Path(pid_file2).write_text("99999999", encoding="utf-8")
            with (
                patch("py_modules.core.resilience.os.unlink", side_effect=OSError("busy")),
                patch("py_modules.core.resilience.is_pid_alive", return_value=False),
            ):
                removed2 = resilience.cleanup_stale_runtime_files(tmp)
            self.assertEqual(removed2, [])

            # scandir OSError handled
            with patch("py_modules.core.resilience.os.scandir", side_effect=OSError("denied")):
                self.assertEqual(resilience.cleanup_stale_runtime_files(tmp), [])

            # Keep reference to subprocess to avoid unused import warnings if needed
            self.assertIsNotNone(subprocess.TimeoutExpired)
