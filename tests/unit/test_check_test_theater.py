"""Unit tests for scripts/check_test_theater.py (TEST-04/06/07/10/12/13)."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = str(ROOT / "scripts")
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

import check_test_theater as theater  # noqa: E402


class TestCheckTestTheater(unittest.TestCase):
    def test_clean_repo_passes_all_checks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "py_modules").mkdir()
            (root / "py_modules" / "ok.py").write_text(
                "x = 1  # pragma: no cover -- SteamOS-only branch\n",
                encoding="utf-8",
            )
            (root / "src").mkdir()
            (root / "src" / "ok.ts").write_text(
                "export const y = 1; /* v8 ignore next -- CEF-only fallback */\n",
                encoding="utf-8",
            )
            (root / "src" / "ok.test.tsx").write_text(
                'import { render } from "@testing-library/react";\n'
                'it("works", () => { expect(render).toBeTruthy(); });\n',
                encoding="utf-8",
            )
            (root / "tests").mkdir()
            (root / "tests" / "test_ok.py").write_text(
                "import asyncio\n"
                "from unittest.mock import patch\n"
                "def test_ok():\n"
                "    with patch('mod._internal') as m:  # -- seam required for legacy glue\n"
                "        assert m is not None\n"
                "async def test_yield():\n"
                "    await asyncio.sleep(0)\n"
                "    assert True\n",
                encoding="utf-8",
            )
            self.assertEqual(theater.main(["--root", str(root), "--no-allowlist"]), 0)
            self.assertEqual(
                theater.main(["--root", str(root), "--no-allowlist", "--check-sleeps"]), 0
            )

    def test_pragma_without_reason_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "py_modules").mkdir()
            (root / "py_modules" / "bad.py").write_text(
                "x = 1  # pragma: no cover\n",
                encoding="utf-8",
            )
            errors = theater.check_pragmas(root, {})
            self.assertEqual(len(errors), 1)
            self.assertIn("pragma-reason", errors[0])

    def test_manual_react_mock_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "src").mkdir()
            (root / "src" / "bad.test.tsx").write_text(
                'vi.mock("react", () => ({ useState: () => [0, () => {}] }));\n',
                encoding="utf-8",
            )
            errors = theater.check_react_mocks(root, {})
            self.assertEqual(len(errors), 1)
            self.assertIn("react-mock", errors[0])

    def test_cross_test_import_and_sys_modules_mutation_fail(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "tests").mkdir()
            (root / "tests" / "test_bad.py").write_text(
                "import sys\n"
                "from test_other import helper\n"
                "sys.modules['decky'] = object()\n"
                "def test_x():\n"
                "    assert helper is not None\n",
                encoding="utf-8",
            )
            errors = theater.check_cross_imports_and_sys_modules(root, {})
            self.assertTrue(any("cross-test-import" in e for e in errors))
            self.assertTrue(any("sys-modules" in e for e in errors))

    def test_console_log_in_test_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "src").mkdir()
            (root / "src" / "fuzz.test.ts").write_text(
                "console.log('debug');\n",
                encoding="utf-8",
            )
            errors = theater.check_console_logs(root, {})
            self.assertEqual(len(errors), 1)
            self.assertIn("console-log", errors[0])

    def test_private_patch_without_reason_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "tests").mkdir()
            target = "pkg.mod._" + "secret"
            (root / "tests" / "test_priv.py").write_text(
                "from unittest.mock import patch\n"
                "def test_p():\n"
                f"    with patch('{target}', return_value=1):\n"
                "        assert True\n",
                encoding="utf-8",
            )
            errors = theater.check_private_patches(root, {})
            self.assertEqual(len(errors), 1)
            self.assertIn("private-patch", errors[0])

    def test_no_assert_test_function_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "tests").mkdir()
            (root / "tests" / "test_empty.py").write_text(
                "def test_nothing():\n"
                "    x = 1 + 1\n"
                "    _ = x\n",
                encoding="utf-8",
            )
            errors = theater.check_no_assert(root, {})
            self.assertEqual(len(errors), 1)
            self.assertIn("no-assert", errors[0])

    def test_real_sleep_outside_allowlist_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "tests").mkdir()
            sleep_call = "time." + "sleep(0.05)"
            (root / "tests" / "test_slow.py").write_text(
                "import time\n"
                "def test_s():\n"
                f"    {sleep_call}\n"
                "    assert True\n",
                encoding="utf-8",
            )
            errors = theater.check_sleeps(root, {})
            self.assertEqual(len(errors), 1)
            self.assertIn("real-sleep", errors[0])
            self.assertEqual(
                theater.main(["--root", str(root), "--no-allowlist", "--check-sleeps"]), 1
            )


if __name__ == "__main__":
    unittest.main()
