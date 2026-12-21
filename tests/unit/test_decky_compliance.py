"""Unit tests for Decky Store compliance and Hard Platform Invariants validator (REL-01, TEST-09)."""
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

    def _write_py_module(self, root: Path, rel: str, code: str) -> None:
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(code, encoding="utf-8")

    def _write_src_file(self, root: Path, rel: str, code: str) -> None:
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(code, encoding="utf-8")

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

    def test_root_flag_without_allowlist_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            ok, errors = check_compliance(root, allow_flags={})
            self.assertFalse(ok)
            self.assertTrue(any("_root" in e and "allowlist" in e for e in errors))

    def test_unknown_flag_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            pj_path = root / "plugin.json"
            pj = json.loads(pj_path.read_text(encoding="utf-8"))
            pj["flags"] = ["_root", "_dangerous"]
            pj_path.write_text(json.dumps(pj), encoding="utf-8")
            ok, errors = check_compliance(root)
            self.assertFalse(ok)
            self.assertTrue(any("_dangerous" in e for e in errors))

    def test_stdlib_only_imports(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            self._write_py_module(root, "py_modules/ok.py", "import json\nimport os\n")
            ok, errors = check_compliance(root)
            self.assertTrue(ok, errors)

            self._write_py_module(root, "py_modules/bad.py", "import requests\n")
            ok, errors = check_compliance(root)
            self.assertFalse(ok)
            self.assertTrue(any("Non-stdlib import" in e and "requests" in e for e in errors))

    def test_subprocess_shell_true_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            self._write_py_module(
                root,
                "py_modules/sub_bad.py",
                "import os, subprocess\n"
                "env = os.environ.copy(); env.pop('LD_LIBRARY_PATH', None)\n"
                "subprocess.run(['echo', 'hi'], shell=True, user=1000, env=env)\n",
            )
            ok, errors = check_compliance(root)
            self.assertFalse(ok)
            self.assertTrue(any("non-False shell=" in e for e in errors))

    def test_subprocess_missing_shell_false_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            self._write_py_module(
                root,
                "py_modules/sub_noshell.py",
                "import os, subprocess\n"
                "env = os.environ.copy(); env.pop('LD_LIBRARY_PATH', None)\n"
                "subprocess.run(['echo', 'hi'], user=1000, env=env)\n",
            )
            ok, errors = check_compliance(root, legacy_missing_shell_allowlist={})
            self.assertFalse(ok)
            self.assertTrue(any("Missing explicit shell=False" in e for e in errors))

    def test_subprocess_string_command_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            self._write_py_module(
                root,
                "py_modules/sub_str.py",
                "import os, subprocess\n"
                "env = os.environ.copy(); env.pop('LD_LIBRARY_PATH', None)\n"
                "subprocess.run('echo hi', shell=False, user=1000, env=env)\n",
            )
            ok, errors = check_compliance(root)
            self.assertFalse(ok)
            self.assertTrue(any("String command" in e for e in errors))

    def test_subprocess_missing_uid_drop_and_ld_strip_fail(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            self._write_py_module(
                root,
                "py_modules/sub_unpriv.py",
                "import subprocess\n"
                "subprocess.run(['echo', 'hi'], shell=False)\n",
            )
            ok, errors = check_compliance(root, no_uid_drop_allowlist={})
            self.assertFalse(ok)
            self.assertTrue(any("UID-1000-drop" in e for e in errors))
            self.assertTrue(any("LD_LIBRARY_PATH" in e for e in errors))

    def test_subprocess_safe_pattern_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            self._write_py_module(
                root,
                "py_modules/sub_safe.py",
                "import os, subprocess\n"
                "env = os.environ.copy()\n"
                "env.pop('LD_LIBRARY_PATH', None)\n"
                "subprocess.run(['runuser', '-u', 'deck', '--', 'pactl', 'info'], shell=False, env=env)\n",
            )
            ok, errors = check_compliance(root)
            self.assertTrue(ok, errors)

    def test_dangerous_calls_fail(self):
        for name, snippet in (
            ("os.system", "import os\nos.system('ls')\n"),
            ("eval", "eval('1+1')\n"),
            ("exec", "exec('x=1')\n"),
        ):
            with self.subTest(call=name):
                with tempfile.TemporaryDirectory() as tmp:
                    root = Path(tmp)
                    self._write_valid_repo(root)
                    self._write_py_module(root, "py_modules/danger.py", snippet)
                    ok, errors = check_compliance(root)
                    self.assertFalse(ok)
                    self.assertTrue(any(f"Forbidden call '{name}'" in e for e in errors), errors)

    def test_sys_modules_indexing_fails_get_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            self._write_py_module(
                root,
                "main.py",
                "import sys\n_m = sys.modules.get(__name__)\n",
            )
            ok, errors = check_compliance(root)
            self.assertTrue(ok, errors)

            self._write_py_module(
                root,
                "main.py",
                "import sys\n_m = sys.modules[__name__]\n",
            )
            ok, errors = check_compliance(root)
            self.assertFalse(ok)
            self.assertTrue(any("sys.modules[__name__]" in e for e in errors))

    def test_src_scdn_url_and_flow_children_and_overlay(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            self._write_src_file(
                root,
                "src/Bad.tsx",
                'const url = "https://i.scdn.co/image/abc";\n'
                'export const C = () => <div flow-children="row">{url}</div>;\n',
            )
            self._write_src_file(
                root,
                "src/app/overlay/DeckifyOverlay.tsx",
                "export const Overlay = () => <div />;\n",
            )
            ok, errors = check_compliance(root)
            self.assertFalse(ok)
            self.assertTrue(any("i.scdn.co" in e for e in errors), errors)
            self.assertTrue(any('flow-children="row"' in e for e in errors), errors)
            self.assertTrue(any("pointerEvents" in e for e in errors), errors)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write_valid_repo(root)
            self._write_src_file(
                root,
                "src/Good.tsx",
                '// NEVER flow-children="row" or https://i.scdn.co/\n'
                'export const C = () => <div flow-children="horizontal" />;\n',
            )
            self._write_src_file(
                root,
                "src/app/overlay/DeckifyOverlay.tsx",
                'export const Overlay = () => <div style={{ pointerEvents: "none" }} />;\n',
            )
            ok, errors = check_compliance(root)
            self.assertTrue(ok, errors)

    def test_cli_exit_codes(self):
        self.assertEqual(main(["--check", "--root", str(REPO_ROOT)]), 0)
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(main(["--check", "--root", tmp]), 1)


if __name__ == "__main__":
    unittest.main()
