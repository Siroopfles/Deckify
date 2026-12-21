"""Unit tests for scripts/check_test_parity.py (OPS-12)."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = str(ROOT / "scripts")
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

import check_test_parity as parity  # noqa: E402


class TestCheckTestParity(unittest.TestCase):
    def test_default_baseline_points_to_phase_50(self) -> None:
        self.assertIn(
            "50-testsuite-herbouw-ci-gates-docs-site-sync/50-PARITY-BASELINE.json",
            parity.DEFAULT_BASELINE,
        )
        self.assertNotIn("37-verification-pyramid", parity.DEFAULT_BASELINE)

    def test_skips_and_todos_are_excluded_from_vitest_counts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            ts_file = root / "src" / "sample.test.tsx"
            ts_file.parent.mkdir(parents=True)
            ts_file.write_text(
                "\n".join(
                    [
                        'it("counts real test", () => { expect(1).toBe(1); });',
                        'test("counts concurrent", () => { expect(2).toBe(2); });',
                        'it.concurrent("counts concurrent dot", () => { expect(3).toBe(3); });',
                        'it.skip("ignored skip", () => { expect(0).toBe(1); });',
                        'test.skip("ignored test skip", () => { expect(0).toBe(1); });',
                        'it.todo("ignored todo");',
                        'test.todo("ignored test todo");',
                        'test.skip.each([1, 2])("ignored skip each", () => { expect(0).toBe(1); });',
                        'it.each([1, 2])("counts each", () => { expect(4).toBe(4); });',
                    ]
                ),
                encoding="utf-8",
            )
            counts = parity.collect_counts(root)
            self.assertEqual(counts["vitest"]["files"], 1)
            self.assertEqual(counts["vitest"]["test_cases"], 4)
            # All expect() calls in the file are still parsed.
            self.assertEqual(counts["vitest"]["assertions"], 7)

    def test_tests_dir_tsx_files_are_included_in_vitest_scope(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src_test = root / "src" / "a.test.ts"
            src_test.parent.mkdir(parents=True)
            src_test.write_text('it("a", () => { expect(true).toBe(true); });\n', encoding="utf-8")

            py_dir_tsx = root / "tests" / "unit" / "featureKillSwitches.test.tsx"
            py_dir_tsx.parent.mkdir(parents=True)
            py_dir_tsx.write_text(
                'it("kill switch", () => { expect(1).toBe(1); expect(2).toBe(2); });\n',
                encoding="utf-8",
            )

            counts = parity.collect_counts(root)
            self.assertEqual(counts["vitest"]["files"], 2)
            self.assertEqual(counts["vitest"]["test_cases"], 2)
            self.assertEqual(counts["vitest"]["assertions"], 3)

    def test_baseline_snapshot_and_check(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            py_file = root / "tests" / "unit" / "test_example.py"
            py_file.parent.mkdir(parents=True)
            py_file.write_text(
                "def test_one():\n    assert 1 == 1\n\ndef test_two():\n    assert 2 == 2\n",
                encoding="utf-8",
            )
            ts_file = root / "src" / "example.test.ts"
            ts_file.parent.mkdir(parents=True)
            ts_file.write_text('it("ok", () => { expect(1).toBe(1); });\n', encoding="utf-8")

            baseline = root / "baseline.json"
            rc_snap = parity.main(["--root", str(root), "--baseline", str(baseline), "--snapshot"])
            self.assertEqual(rc_snap, 0)
            self.assertTrue(baseline.is_file())
            data = json.loads(baseline.read_text(encoding="utf-8"))
            self.assertEqual(data["python"]["test_cases"], 2)
            self.assertEqual(data["vitest"]["test_cases"], 1)

            rc_ok = parity.main(["--root", str(root), "--baseline", str(baseline), "--check"])
            self.assertEqual(rc_ok, 0)

            # Drop one Python test case -> check must fail.
            py_file.write_text("def test_one():\n    assert 1 == 1\n", encoding="utf-8")
            rc_fail = parity.main(["--root", str(root), "--baseline", str(baseline), "--check"])
            self.assertEqual(rc_fail, 1)

    def test_missing_baseline_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rc = parity.main(
                ["--root", str(root), "--baseline", str(root / "missing.json"), "--check"]
            )
            self.assertEqual(rc, 1)


if __name__ == "__main__":
    unittest.main()
