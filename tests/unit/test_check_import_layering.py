"""Unit tests for Python AST import-layering and cycle gate (TEST-09, D-07)."""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO_ROOT))

from scripts.check_import_layering import (  # noqa: E402
    LEGACY_CYCLE_ALLOWLIST,
    LEGACY_UPWARD_ALLOWLIST,
    check_import_layering,
    main,
)


class TestCheckImportLayering(unittest.TestCase):
    def _write(self, root: Path, rel: str, code: str) -> None:
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(code, encoding="utf-8")

    def test_real_repo_passes(self):
        ok, errors = check_import_layering(REPO_ROOT)
        self.assertTrue(ok, f"Unexpected import-layering errors: {errors}")

    def test_valid_downward_imports_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write(root, "py_modules/contracts/models.py", "X = 1\n")
            self._write(root, "py_modules/core/cfg.py", "from py_modules.contracts.models import X\n")
            self._write(root, "py_modules/domains/p.py", "from py_modules.core.cfg import X\n")
            self._write(root, "py_modules/rpc/api.py", "from py_modules.domains.p import X\n")
            self._write(root, "main.py", "from py_modules.rpc.api import X\n")
            ok, errors = check_import_layering(root, upward_allowlist={}, cycle_allowlist={})
            self.assertTrue(ok, errors)

    def test_new_upward_import_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write(root, "py_modules/contracts/models.py", "from py_modules.core.cfg import X\n")
            self._write(root, "py_modules/core/cfg.py", "X = 1\n")
            ok, errors = check_import_layering(root, upward_allowlist={}, cycle_allowlist={})
            self.assertFalse(ok)
            self.assertTrue(any("Upward import violation" in e and "contracts" in e for e in errors), errors)

    def test_new_file_cycle_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write(root, "py_modules/features/a.py", "from py_modules.features.b import B\nA = 1\n")
            self._write(root, "py_modules/features/b.py", "from py_modules.features.a import A\nB = 2\n")
            ok, errors = check_import_layering(root, upward_allowlist={}, cycle_allowlist={})
            self.assertFalse(ok)
            self.assertTrue(any("import cycle detected" in e for e in errors), errors)

    def test_allowlisted_cycle_subset_passes_but_expansion_fails(self):
        allowed = {
            frozenset({
                "py_modules/features/a.py",
                "py_modules/features/b.py",
                "py_modules/features/c.py",
            }): "Legacy.",
        }
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write(root, "py_modules/features/a.py", "from py_modules.features.b import B\nA = 1\n")
            self._write(root, "py_modules/features/b.py", "from py_modules.features.a import A\nB = 2\n")
            ok, errors = check_import_layering(root, upward_allowlist={}, cycle_allowlist=allowed)
            self.assertTrue(ok, errors)

            # Adding d.py expands the SCC beyond the allowlisted set -> fails
            self._write(root, "py_modules/features/b.py", "from py_modules.features.d import D\nB = 2\n")
            self._write(root, "py_modules/features/d.py", "from py_modules.features.a import A\nD = 3\n")
            ok, errors = check_import_layering(root, upward_allowlist={}, cycle_allowlist=allowed)
            self.assertFalse(ok)
            self.assertTrue(any("import cycle detected" in e for e in errors), errors)

    def test_all_allowlist_entries_motivated(self):
        for key, reason in LEGACY_UPWARD_ALLOWLIST.items():
            self.assertTrue(reason.strip(), f"Missing motivation for {key}")
        for scc, reason in LEGACY_CYCLE_ALLOWLIST.items():
            self.assertGreater(len(scc), 1)
            self.assertTrue(reason.strip(), f"Missing motivation for {scc}")

    def test_cli_exit_code(self):
        self.assertEqual(main(["--root", str(REPO_ROOT)]), 0)


if __name__ == "__main__":
    unittest.main()
