"""Unit tests for Decky Store compliance validator (REL-01)."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO_ROOT))

from scripts.check_decky_compliance import check_compliance, main  # noqa: E402


class TestDeckyCompliance(unittest.TestCase):
    def _write_valid_repo(self, root: Path) -> None:
        (root / "plugin.json").write_text(
            json.dumps({
                "name": "Deckify",
                "author": "Siroopfles",
                "flags": ["_root"],
                "api_version": 1,
                "publish": {
                    "tags": ["spotify", "music"],
                    "description": "A Spotify music manager for Steam Deck.",
                    "image": "https://example.com/logo.png",
                },
            }),
            encoding="utf-8",
        )
        (root / "package.json").write_text(
            json.dumps({
                "name": "deckify",
                "version": "0.4.0",
                "license": "GPL-3.0-only",
            }),
            encoding="utf-8",
        )
        (root / "pnpm-lock.yaml").write_text("lockfileVersion: '9.0'\n", encoding="utf-8")
        (root / "LICENSE").write_text("GNU GENERAL PUBLIC LICENSE\n", encoding="utf-8")

    def test_real_repo_passes(self):
        ok, errors = check_compliance(REPO_ROOT)
        self.assertTrue(ok, f"Unexpected compliance errors: {errors}")
        self.assertEqual(errors, [])

    def test_tag_matching(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            ok, errors = check_compliance(root, tag="v0.4.0")
            self.assertTrue(ok, errors)
            ok_bad, errors_bad = check_compliance(root, tag="v9.9.9")
            self.assertFalse(ok_bad)
            self.assertTrue(any("does not match tag" in e for e in errors_bad))

    def test_missing_license_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            (root / "LICENSE").unlink()
            ok, errors = check_compliance(root)
            self.assertFalse(ok)
            self.assertTrue(any("LICENSE" in e for e in errors))

    def test_bin_py_modules_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            os.makedirs(root / "bin" / "py_modules", exist_ok=True)
            ok, errors = check_compliance(root)
            self.assertFalse(ok)
            self.assertTrue(any("bin/py_modules" in e for e in errors))

    def test_cli_exit_codes(self):
        self.assertEqual(main(["--check", "--root", str(REPO_ROOT)]), 0)
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(main(["--check", "--root", tmp]), 1)


if __name__ == "__main__":
    unittest.main()
