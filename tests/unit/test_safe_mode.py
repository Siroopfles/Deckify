"""Unit tests for diagnostic-gated Safe Mode recovery and snapshot state machine."""

from __future__ import annotations

import json
import os
import sqlite3
import tempfile
import threading
import unittest
from typing import Any
from unittest.mock import MagicMock

from py_modules.contracts.features import OPTIONAL_FEATURE_IDS
from py_modules.core.app_context import AppContext
from py_modules.core.feature_registry import FeatureRegistry
from py_modules.features.safe_mode import (
    DEFAULT_LOG_TAIL_LINES,
    activate_safe_mode,
    get_safe_mode_status,
    restore_safe_mode_snapshot,
    run_diagnostics,
)


class _FakeStorage:
    def __init__(self, result: str = "ok", *, raise_error: Exception | None = None) -> None:
        self._lock = threading.RLock()
        self._result = result
        self._raise_error = raise_error

    def _require_conn(self) -> Any:
        if self._raise_error is not None:
            raise self._raise_error
        conn = MagicMock()
        cursor = MagicMock()
        cursor.fetchone.return_value = (self._result,)
        conn.execute.return_value = cursor
        return conn


class _FakePlugin:
    def __init__(self, settings: dict[str, Any] | None = None) -> None:
        self._settings: dict[str, Any] = settings if settings is not None else {}
        self.persist_calls = 0
        self.emitted: list[tuple[str, Any]] = []
        self._ctx = AppContext(
            settings=self._settings,
            save_settings=lambda _s: self._persist_settings(),
            emit=self._emit,
            logger=MagicMock(),
        )
        self._feature_registry = FeatureRegistry(self._ctx)
        self._ctx.feature_registry = self._feature_registry
        self._storage: Any = _FakeStorage("ok")
        self._settings_path: str | None = None

    async def _emit(self, event: str, payload: Any) -> None:
        self.emitted.append((event, payload))

    def _persist_settings(self) -> None:
        self.persist_calls += 1


class TestSafeModeDiagnostics(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.settings_path = os.path.join(self._tmp.name, "settings.json")
        self.log_path = os.path.join(self._tmp.name, "deckify.log")
        with open(self.settings_path, "w", encoding="utf-8") as fh:
            json.dump({"feature_kill_switches": {}}, fh)
        with open(self.log_path, "w", encoding="utf-8") as fh:
            fh.write("2026-12-14 INFO deckify: startup complete\n")

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_healthy_diagnostics_and_read_only(self) -> None:
        plugin = _FakePlugin({"feature_kill_switches": {"cdp_bridge": True, "spectrum": True}})
        plugin._settings_path = self.settings_path

        report = run_diagnostics(
            plugin,
            probe_cdp_fn=lambda _port: True,
            pactl_fn=lambda: "Server Name: PulseAudio (on PipeWire 1.2.7)",
            settings_path=self.settings_path,
            log_path=self.log_path,
        )

        self.assertTrue(report["ok"])
        self.assertTrue(report["healthy"])
        self.assertEqual(report["failing_features"], [])
        self.assertEqual(len(report["checks"]), 5)
        self.assertTrue(all(check["ok"] for check in report["checks"]))
        self.assertFalse(report["safe_mode_active"])
        self.assertFalse(report["has_snapshot"])
        self.assertEqual(report["snapshot_features"], {})
        self.assertEqual(plugin.persist_calls, 0)
        self.assertTrue(plugin._feature_registry.is_enabled("cdp_bridge"))
        self.assertTrue(plugin._feature_registry.is_enabled("spectrum"))

    def test_feature_registry_quarantined_and_last_error_redacted(self) -> None:
        plugin = _FakePlugin()
        entry = plugin._feature_registry._entries["mpris"]
        entry.quarantined = True
        entry.last_error = "D-Bus auth failed with Bearer super-secret-token-123"
        entry2 = plugin._feature_registry._entries["stats"]
        entry2.last_error = "SQLite timeout on access_token=tok_xyz_999"

        report = run_diagnostics(
            plugin,
            probe_cdp_fn=lambda _port: True,
            pactl_fn=lambda: "Server Name: PipeWire",
            settings_path=self.settings_path,
            log_path=self.log_path,
        )

        self.assertFalse(report["healthy"])
        self.assertEqual(report["failing_features"], ["mpris", "stats"])
        reg_check = next(c for c in report["checks"] if c["id"] == "feature_registry")
        self.assertFalse(reg_check["ok"])
        self.assertEqual(reg_check["status"], "fail")
        joined = "\n".join(reg_check["evidence"])
        self.assertNotIn("super-secret-token-123", joined)
        self.assertNotIn("tok_xyz_999", joined)
        self.assertIn("[REDACTED]", joined)

    def test_cdp_unreachable_links_only_when_enabled(self) -> None:
        plugin_enabled = _FakePlugin({"feature_kill_switches": {"cdp_bridge": True}})
        report_enabled = run_diagnostics(
            plugin_enabled,
            probe_cdp_fn=lambda _port: False,
            pactl_fn=lambda: "Server Name: PipeWire",
            settings_path=self.settings_path,
            log_path=self.log_path,
        )
        self.assertFalse(report_enabled["healthy"])
        self.assertEqual(report_enabled["failing_features"], ["cdp_bridge"])
        cdp_check = next(c for c in report_enabled["checks"] if c["id"] == "cdp_bridge")
        self.assertFalse(cdp_check["ok"])
        self.assertEqual(cdp_check["affected_features"], ["cdp_bridge"])

        plugin_disabled = _FakePlugin({"feature_kill_switches": {"cdp_bridge": False}})
        report_disabled = run_diagnostics(
            plugin_disabled,
            probe_cdp_fn=lambda _port: False,
            pactl_fn=lambda: "Server Name: PipeWire",
            settings_path=self.settings_path,
            log_path=self.log_path,
        )
        self.assertEqual(report_disabled["failing_features"], [])
        cdp_check_dis = next(c for c in report_disabled["checks"] if c["id"] == "cdp_bridge")
        self.assertFalse(cdp_check_dis["ok"])
        self.assertEqual(cdp_check_dis["affected_features"], [])

    def test_pipewire_failure_links_only_enabled_audio_features(self) -> None:
        plugin = _FakePlugin(
            {
                "feature_kill_switches": {
                    "equalizer": True,
                    "spectrum": False,
                    "dock": True,
                }
            }
        )
        report = run_diagnostics(
            plugin,
            probe_cdp_fn=lambda _port: True,
            pactl_fn=lambda: "",
            settings_path=self.settings_path,
            log_path=self.log_path,
        )
        self.assertFalse(report["healthy"])
        self.assertEqual(report["failing_features"], ["equalizer", "dock"])
        pw_check = next(c for c in report["checks"] if c["id"] == "pipewire")
        self.assertFalse(pw_check["ok"])
        self.assertEqual(pw_check["affected_features"], ["equalizer", "dock"])

    def test_storage_and_settings_integrity_checks(self) -> None:
        plugin = _FakePlugin()
        plugin._storage = _FakeStorage("row 1 missing from index")
        with open(self.settings_path, "w", encoding="utf-8") as fh:
            fh.write("{not valid json")

        report = run_diagnostics(
            plugin,
            probe_cdp_fn=lambda _port: True,
            pactl_fn=lambda: "Server Name: PipeWire",
            settings_path=self.settings_path,
            log_path=self.log_path,
        )
        self.assertFalse(report["healthy"])
        st_check = next(c for c in report["checks"] if c["id"] == "storage_integrity")
        self.assertFalse(st_check["ok"])
        self.assertIn("quick_check", st_check["detail"])
        self.assertIn("settings.json", st_check["detail"])

        plugin._storage = _FakeStorage(raise_error=sqlite3.DatabaseError("corrupt db"))
        with open(self.settings_path, "w", encoding="utf-8") as fh:
            json.dump(["not", "a", "dict"], fh)
        report2 = run_diagnostics(
            plugin,
            probe_cdp_fn=lambda _port: True,
            pactl_fn=lambda: "Server Name: PipeWire",
            settings_path=self.settings_path,
            log_path=self.log_path,
        )
        st_check2 = next(c for c in report2["checks"] if c["id"] == "storage_integrity")
        self.assertFalse(st_check2["ok"])
        self.assertIn("corrupt db", st_check2["detail"])
        self.assertIn("not a JSON object", st_check2["detail"])

        plugin._storage = None
        missing_settings = os.path.join(self._tmp.name, "missing_settings.json")
        report3 = run_diagnostics(
            plugin,
            probe_cdp_fn=lambda _port: True,
            pactl_fn=lambda: "Server Name: PipeWire",
            settings_path=missing_settings,
            log_path=self.log_path,
        )
        st_check3 = next(c for c in report3["checks"] if c["id"] == "storage_integrity")
        self.assertTrue(st_check3["ok"])

    def test_log_tail_scan_redacts_secrets_and_avoids_false_positives(self) -> None:
        plugin = _FakePlugin()
        with open(self.log_path, "w", encoding="utf-8") as fh:
            # Older error outside the 200-line tail should be ignored
            fh.write("2026-12-14 ERROR deckify: romanize failed long ago\n")
            for i in range(DEFAULT_LOG_TAIL_LINES):
                fh.write(f"2026-12-14 INFO deckify: heartbeat {i}\n")
            # Line containing 'decode' (has substring 'eco') should NOT trigger 'eco'
            fh.write("2026-12-14 ERROR deckify: failed to decode payload\n")
            # Real error with secret token
            fh.write(
                "2026-12-14 ERROR deckify: equalizer crash Authorization: Bearer SECRET_BEARER_TOKEN_42\n"
            )
            fh.write("2026-12-14 WARNING deckify: sleep_timer quarantined refresh_token=REFRESH_SECRET_99\n")

        report = run_diagnostics(
            plugin,
            probe_cdp_fn=lambda _port: True,
            pactl_fn=lambda: "Server Name: PipeWire",
            settings_path=self.settings_path,
            log_path=self.log_path,
        )

        self.assertFalse(report["healthy"])
        self.assertEqual(report["failing_features"], ["equalizer", "sleep_timer"])
        self.assertNotIn("romanize", report["failing_features"])
        self.assertNotIn("eco", report["failing_features"])
        log_check = next(c for c in report["checks"] if c["id"] == "error_log")
        self.assertFalse(log_check["ok"])
        evidence_text = "\n".join(log_check["evidence"])
        self.assertNotIn("SECRET_BEARER_TOKEN_42", evidence_text)
        self.assertNotIn("REFRESH_SECRET_99", evidence_text)
        self.assertIn("[REDACTED]", evidence_text)


class TestSafeModeStateMachine(unittest.IsolatedAsyncioTestCase):
    def _healthy_diag(self) -> dict[str, Any]:
        return {"ok": True, "healthy": True, "failing_features": [], "checks": []}

    def _failing_diag(self, features: list[str]) -> dict[str, Any]:
        return {"ok": True, "healthy": False, "failing_features": features, "checks": []}

    async def test_rejects_invalid_and_empty_feature_ids(self) -> None:
        plugin = _FakePlugin()
        res_empty = await activate_safe_mode(plugin, [], diagnostics=self._failing_diag(["mpris"]))
        self.assertFalse(res_empty["ok"])
        res_invalid = await activate_safe_mode(
            plugin,
            ["mpris", "not_a_real_module"],
            diagnostics=self._failing_diag(["mpris"]),
        )
        self.assertFalse(res_invalid["ok"])
        self.assertIn("not_a_real_module", res_invalid["error"])
        self.assertEqual(plugin.persist_calls, 0)
        self.assertIsNone(plugin._settings.get("safe_mode_snapshot"))

    async def test_blocks_healthy_disable_without_override(self) -> None:
        plugin = _FakePlugin({"feature_kill_switches": {"spectrum": True}})
        res = await activate_safe_mode(
            plugin,
            ["spectrum"],
            allow_override=False,
            diagnostics=self._healthy_diag(),
        )
        self.assertFalse(res["ok"])
        self.assertTrue(res["blocked"])
        self.assertEqual(res["reason"], "healthy_no_override")
        self.assertEqual(plugin.persist_calls, 0)
        self.assertTrue(plugin._feature_registry.is_enabled("spectrum"))
        self.assertFalse(plugin._settings.get("safe_mode_active", False))

    async def test_override_allows_disabling_when_healthy(self) -> None:
        plugin = _FakePlugin({"feature_kill_switches": {"spectrum": True, "eco": False}})
        res = await activate_safe_mode(
            plugin,
            ["spectrum"],
            allow_override=True,
            diagnostics=self._healthy_diag(),
        )
        self.assertTrue(res["ok"])
        self.assertTrue(res["safe_mode_active"])
        self.assertEqual(res["disabled_features"], ["spectrum"])
        self.assertFalse(plugin._feature_registry.is_enabled("spectrum"))
        self.assertTrue(res["snapshot_features"]["spectrum"])
        self.assertFalse(res["snapshot_features"]["eco"])

    async def test_snapshot_idempotency_across_repeated_activations(self) -> None:
        initial_switches = {fid: True for fid in OPTIONAL_FEATURE_IDS}
        initial_switches["romanize"] = False
        plugin = _FakePlugin({"feature_kill_switches": dict(initial_switches)})

        first = await activate_safe_mode(
            plugin,
            ["cdp_bridge"],
            diagnostics=self._failing_diag(["cdp_bridge"]),
        )
        self.assertTrue(first["ok"])
        self.assertTrue(plugin._settings["safe_mode_snapshot"]["cdp_bridge"])
        self.assertFalse(plugin._settings["safe_mode_snapshot"]["romanize"])
        self.assertFalse(plugin._feature_registry.is_enabled("cdp_bridge"))

        # Second activation must NOT overwrite original snapshot
        second = await activate_safe_mode(
            plugin,
            ["spectrum"],
            diagnostics=self._failing_diag(["spectrum"]),
        )
        self.assertTrue(second["ok"])
        self.assertTrue(plugin._settings["safe_mode_snapshot"]["cdp_bridge"])
        self.assertTrue(plugin._settings["safe_mode_snapshot"]["spectrum"])
        self.assertFalse(plugin._settings["safe_mode_snapshot"]["romanize"])
        self.assertFalse(plugin._feature_registry.is_enabled("spectrum"))

        # Restore restores BOTH cdp_bridge and spectrum while keeping romanize False
        restored = await restore_safe_mode_snapshot(plugin)
        self.assertTrue(restored["ok"])
        self.assertTrue(restored["restored"])
        self.assertFalse(restored["safe_mode_active"])
        self.assertIsNone(plugin._settings["safe_mode_snapshot"])
        self.assertFalse(plugin._settings["safe_mode_active"])
        self.assertTrue(plugin._feature_registry.is_enabled("cdp_bridge"))
        self.assertTrue(plugin._feature_registry.is_enabled("spectrum"))
        self.assertFalse(plugin._feature_registry.is_enabled("romanize"))

    async def test_restore_without_snapshot_is_idempotent(self) -> None:
        plugin = _FakePlugin({"safe_mode_active": True, "safe_mode_snapshot": None})
        res = await restore_safe_mode_snapshot(plugin)
        self.assertTrue(res["ok"])
        self.assertFalse(res["restored"])
        self.assertFalse(res["safe_mode_active"])
        self.assertFalse(plugin._settings["safe_mode_active"])

    async def test_get_safe_mode_status(self) -> None:
        plugin = _FakePlugin(
            {
                "safe_mode_active": True,
                "safe_mode_snapshot": {"cdp_bridge": True, "dock": False},
            }
        )
        plugin._feature_registry._entries["mpris"].quarantined = True

        status = get_safe_mode_status(plugin)
        self.assertTrue(status["ok"])
        self.assertTrue(status["safe_mode_active"])
        self.assertTrue(status["has_snapshot"])
        self.assertEqual(status["snapshot_features"], {"cdp_bridge": True, "dock": False})
        self.assertEqual(status["quarantined_features"], ["mpris"])

    async def test_restore_failure_never_leaves_safe_mode_stuck(self) -> None:
        plugin = _FakePlugin(
            {
                "safe_mode_active": True,
                "safe_mode_snapshot": {"cdp_bridge": True, "spectrum": True},
                "feature_kill_switches": {"cdp_bridge": False, "spectrum": False},
            }
        )
        orig_set = plugin._feature_registry.set_enabled

        async def flaky_set(feature_id, enabled):
            if feature_id == "cdp_bridge":
                raise RuntimeError("registry boom")
            return await orig_set(feature_id, enabled)

        plugin._feature_registry.set_enabled = flaky_set
        res = await restore_safe_mode_snapshot(plugin)
        self.assertFalse(res["ok"])  # partial restore is reported, not hidden
        self.assertFalse(res["safe_mode_active"])
        self.assertEqual(res["failed_features"], ["cdp_bridge"])
        self.assertFalse(plugin._settings["safe_mode_active"])
        self.assertIsNone(plugin._settings["safe_mode_snapshot"])
        self.assertTrue(plugin._feature_registry.is_enabled("spectrum"))

    async def test_activate_rolls_back_when_disable_fails(self) -> None:
        plugin = _FakePlugin({"feature_kill_switches": {"spectrum": True, "eco": True}})
        orig_set = plugin._feature_registry.set_enabled

        async def flaky_set(feature_id, enabled):
            if feature_id == "eco" and not enabled:
                raise RuntimeError("disable boom")
            return await orig_set(feature_id, enabled)

        plugin._feature_registry.set_enabled = flaky_set
        res = await activate_safe_mode(
            plugin,
            ["spectrum", "eco"],
            allow_override=True,
            diagnostics=self._healthy_diag(),
        )
        self.assertFalse(res["ok"])
        self.assertFalse(plugin._settings.get("safe_mode_active", False))
        self.assertIsNone(plugin._settings.get("safe_mode_snapshot"))
        self.assertTrue(plugin._feature_registry.is_enabled("spectrum"))


if __name__ == "__main__":
    unittest.main()
