"""Unit tests for per-layer file-size budget gate (TEST-09, D-07)."""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO_ROOT))

from scripts.check_file_size import (  # noqa: E402
    ALLOWLIST,
    LAYER_BUDGETS,
    check_file_sizes,
    classify_layer,
    main,
    validate_allowlist_shrink,
)


class TestCheckFileSize(unittest.TestCase):
    def _write_lines(self, root: Path, rel: str, count: int) -> None:
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("\n".join(f"x_{i} = {i}" for i in range(count)) + "\n", encoding="utf-8")

    def test_real_repo_passes(self):
        ok, errors = check_file_sizes(REPO_ROOT)
        self.assertTrue(ok, f"Unexpected file-size errors: {errors}")

    def test_classify_layer_separates_prod_and_test(self):
        self.assertEqual(classify_layer("main.py"), "py:main")
        self.assertEqual(classify_layer("py_modules/core/foo.py"), "py:core")
        self.assertEqual(classify_layer("tests/unit/test_foo.py"), "py:test")
        self.assertEqual(classify_layer("src/features/a/Tab.tsx"), "ts:features")
        self.assertEqual(classify_layer("src/features/a/Tab.test.tsx"), "ts:test")
        self.assertEqual(classify_layer("src/index.tsx"), "ts:root")

    def test_file_exceeding_budget_without_allowlist_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_lines(root, "py_modules/core/big.py", LAYER_BUDGETS["py:core"] + 1)
            ok, errors = check_file_sizes(root, allowlist={})
            self.assertFalse(ok)
            self.assertTrue(any("exceeds layer budget" in e and "big.py" in e for e in errors))

    def test_allowlisted_file_within_ceiling_passes_and_above_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_lines(root, "py_modules/core/legacy.py", 900)
            ok, errors = check_file_sizes(
                root,
                allowlist={"py_modules/core/legacy.py": (900, "Legacy module.")},
            )
            self.assertTrue(ok, errors)

            self._write_lines(root, "py_modules/core/legacy.py", 901)
            ok, errors = check_file_sizes(
                root,
                allowlist={"py_modules/core/legacy.py": (900, "Legacy module.")},
            )
            self.assertFalse(ok)
            self.assertTrue(any("grew above allowlist ceiling" in e for e in errors))

    def test_allowlist_shrink_enforced(self):
        prev = {"a.py": (1000, "Legacy."), "b.py": (900, "Legacy.")}
        # Shrinking and removing entries pass
        self.assertEqual(
            validate_allowlist_shrink(prev, {"a.py": (950, "Shrunk.")}),
            [],
        )
        # Growing ceiling fails
        grow_errs = validate_allowlist_shrink(prev, {"a.py": (1001, "Grew.")})
        self.assertTrue(any("ceiling grew" in e for e in grow_errs))
        # Adding new entry fails
        new_errs = validate_allowlist_shrink(prev, {"a.py": (1000, "Ok."), "c.py": (850, "New.")})
        self.assertTrue(any("new entry" in e for e in new_errs))
        # Missing motivation fails
        mot_errs = validate_allowlist_shrink(prev, {"a.py": (950, "")})
        self.assertTrue(any("missing motivation" in e for e in mot_errs))

    def test_allowlist_entries_all_motivated(self):
        for rel, (ceiling, reason) in ALLOWLIST.items():
            self.assertGreater(ceiling, 0, rel)
            self.assertTrue(reason.strip(), f"Empty motivation for {rel}")

    def test_cli_exit_code(self):
        self.assertEqual(main(["--root", str(REPO_ROOT)]), 0)


if __name__ == "__main__":
    unittest.main()
