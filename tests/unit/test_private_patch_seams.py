"""Verification tests for the private-patch ratchet and public seams (TEST-07, TEST-12).

Ensures scripts/check_test_theater.py blocks new unmotivated ._-private patches,
cross-test imports, sys.modules mutations, and assertion-less tests, while
verifying that the shrinking allowlists match actual repository counts.
"""

from __future__ import annotations

import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

from tests.helpers import make_decky_stub

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent


def _load_theater_gate():
    spec = importlib.util.spec_from_file_location(
        "check_test_theater",
        _REPO_ROOT / "scripts" / "check_test_theater.py",
    )
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class TestPrivatePatchSeamRatchet(unittest.TestCase):
    """Contract tests for scripts/check_test_theater.py and public test seams."""

    @classmethod
    def setUpClass(cls):
        cls.gate = _load_theater_gate()

    def test_century_coverage_file_is_removed(self):
        self.assertFalse((_REPO_ROOT / "tests" / "unit" / "test_century_coverage.py").exists())
        self.assertNotIn("tests/unit/test_century_coverage.py", self.gate.ALLOWLIST_PRIVATE_PATCH)

    def test_no_assert_allowlist_is_empty(self):
        self.assertEqual(self.gate.ALLOWLIST_NO_ASSERT, {})

    def test_sys_modules_allowlist_only_retains_deferred_files(self):
        self.assertEqual(
            set(self.gate.ALLOWLIST_SYS_MODULES.keys()),
            {
                "tests/e2e/test_e2e_requirements.py",
                "tests/integration/test_spotify.py",
                "tests/unit/test_discovery.py",
                "tests/unit/test_domain_playback_audio_coverage_38.py",
                "tests/unit/test_soundtrack.py",
                "tests/unit/test_volume.py",
            },
        )

    def test_private_patch_allowlist_is_exact_and_non_inflated(self):
        for rel, allowed in self.gate.ALLOWLIST_PRIVATE_PATCH.items():
            path = _REPO_ROOT / rel
            with self.subTest(file=rel):
                self.assertTrue(path.is_file(), f"Allowlisted file missing: {rel}")
                actual = sum(
                    1
                    for line in path.read_text(encoding="utf-8", errors="replace").splitlines()
                    if self.gate.PRIVATE_PATCH_RE.search(line) and "--" not in line
                )
                self.assertEqual(
                    actual,
                    allowed,
                    f"Allowlist drift in {rel}: actual={actual}, allowed={allowed}",
                )

    def test_gate_blocks_new_unmotivated_private_patch(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            test_dir = root / "tests" / "unit"
            test_dir.mkdir(parents=True)
            (test_dir / "test_sample.py").write_text(
                "from unittest.mock import patch\n"
                "def test_bad():\n"
                '    with patch("pkg.mod." + "_internal"):\n'
                "        assert True\n".replace('"pkg.mod." + "_internal"', '"pkg.mod.' + '_internal"'),
                encoding="utf-8",
            )
            errors = self.gate.run_checks(root, use_allowlist=False)
        self.assertTrue(any("[private-patch]" in e for e in errors), errors)

    def test_gate_allows_motivated_private_patch(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            test_dir = root / "tests" / "unit"
            test_dir.mkdir(parents=True)
            (test_dir / "test_sample.py").write_text(
                'from unittest.mock import patch\n'
                'def test_ok():\n'
                '    with patch("pkg.mod._internal"):  # -- entrypoint seam documented\n'
                '        assert True\n',
                encoding="utf-8",
            )
            errors = self.gate.run_checks(root, use_allowlist=False)
        self.assertEqual(errors, [])

    def test_gate_blocks_sys_modules_mutation_and_cross_test_import(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            test_dir = root / "tests" / "unit"
            test_dir.mkdir(parents=True)
            (test_dir / "test_sample.py").write_text(
                'import sys\n'
                'from test_other import helper\n'
                'sys.modules.setdefault("decky", object())\n'
                'def test_bad():\n'
                '    assert helper is not None\n',
                encoding="utf-8",
            )
            errors = self.gate.run_checks(root, use_allowlist=False)
        self.assertTrue(any("[cross-test-import]" in e for e in errors), errors)
        self.assertTrue(any("[sys-modules]" in e for e in errors), errors)

    def test_gate_blocks_assertionless_test(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            test_dir = root / "tests" / "unit"
            test_dir.mkdir(parents=True)
            (test_dir / "test_sample.py").write_text(
                "def test_empty():\n"
                "    _ = 1 + 1\n",
                encoding="utf-8",
            )
            errors = self.gate.run_checks(root, use_allowlist=False)
        self.assertTrue(any("[no-assert]" in e for e in errors), errors)

    def test_make_decky_stub_is_isolated_without_mutating_sys_modules(self):
        before = sys.modules.get("decky")
        stub = make_decky_stub(DECKY_PLUGIN_VERSION="9.9.9-seam")
        self.assertEqual(stub.DECKY_PLUGIN_VERSION, "9.9.9-seam")
        self.assertTrue(hasattr(stub, "logger"))
        self.assertTrue(hasattr(stub, "emit"))
        self.assertIs(sys.modules.get("decky"), before)
