"""Unit tests for scripts/generate_licenses.py and license drift checking."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))


SAMPLE_NPM_DATA = {
    "MIT": [
        {
            "name": "valibot",
            "versions": ["1.5.0"],
            "paths": ["C:\\local\\path\\ignored"],
            "license": "MIT",
            "author": "Fabian Hiller",
            "homepage": "https://valibot.dev",
        },
        {
            "name": "react-icons",
            "versions": ["5.5.0"],
            "paths": ["/home/runner/work/ignored"],
            "license": "MIT",
            "author": "Goran Gajic",
            "homepage": "https://github.com/react-icons/react-icons#readme",
        },
    ],
    "LGPL-2.1": [
        {
            "name": "@decky/api",
            "versions": ["1.1.3"],
            "paths": ["/ignored"],
            "license": "LGPL-2.1",
            "author": "SteamDeckHomebrew Team",
            "homepage": "https://github.com/SteamDeckHomebrew/loader-api#readme",
        }
    ],
}

SAMPLE_RUST_DATA = [
    {
        "name": "librespot",
        "version": "0.8.0",
        "authors": "librespot-org",
        "repository": "https://github.com/librespot-org/librespot",
        "license": "MIT",
    },
    {
        "name": "tokio",
        "version": "1.40.0",
        "authors": "Tokio Contributors",
        "repository": "https://github.com/tokio-rs/tokio",
        "license": "MIT",
    },
]


class TestLicenseCheck(unittest.TestCase):
    """Tests for license rendering, Rust crate support, and --check drift detection."""

    def test_deterministic_rendering_excludes_local_paths(self) -> None:
        import generate_licenses

        out1 = generate_licenses.render_third_party_licenses(SAMPLE_NPM_DATA)
        out2 = generate_licenses.render_third_party_licenses(SAMPLE_NPM_DATA)
        self.assertEqual(out1, out2)
        self.assertNotIn("C:\\local\\path\\ignored", out1)
        self.assertNotIn("/home/runner/work/ignored", out1)
        # Sorted order: @decky/api before react-icons before valibot
        idx_decky = out1.index("@decky/api")
        idx_icons = out1.index("react-icons")
        idx_valibot = out1.index("valibot")
        self.assertLess(idx_decky, idx_icons)
        self.assertLess(idx_icons, idx_valibot)

    def test_rust_licenses_appended_when_provided(self) -> None:
        import generate_licenses

        out = generate_licenses.render_third_party_licenses(SAMPLE_NPM_DATA, SAMPLE_RUST_DATA)
        self.assertIn("librespot", out)
        self.assertIn("0.8.0", out)
        self.assertIn("tokio", out)

    def test_notice_contains_deckify_librespot_and_licenses(self) -> None:
        import generate_licenses

        notice = generate_licenses.render_notice(SAMPLE_NPM_DATA)
        self.assertIn("Deckify", notice)
        self.assertIn("GPL-3.0-only", notice)
        self.assertIn("librespot", notice)
        self.assertIn("THIRD_PARTY_LICENSES", notice)

    def test_check_detects_drift_and_passes_when_synced(self) -> None:
        import generate_licenses

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with mock.patch.object(generate_licenses, "run_pnpm_licenses", return_value=SAMPLE_NPM_DATA):
                # Missing files -> drift (exit 1)
                rc_missing = generate_licenses.main(["--repo-root", str(root), "--check"])
                self.assertEqual(rc_missing, 1)

                # Generate files -> exit 0
                rc_gen = generate_licenses.main(["--repo-root", str(root)])
                self.assertEqual(rc_gen, 0)

                # Check matches -> exit 0
                rc_ok = generate_licenses.main(["--repo-root", str(root), "--check"])
                self.assertEqual(rc_ok, 0)

                # Mutate THIRD_PARTY_LICENSES -> drift detected (exit 1)
                (root / "THIRD_PARTY_LICENSES").write_text("drifted\n", encoding="utf-8")
                rc_drift = generate_licenses.main(["--repo-root", str(root), "--check"])
                self.assertEqual(rc_drift, 1)

    def test_rust_licenses_cli_flag(self) -> None:
        import generate_licenses

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rust_json = root / "rust-licenses.json"
            rust_json.write_text(json.dumps(SAMPLE_RUST_DATA), encoding="utf-8")
            with mock.patch.object(generate_licenses, "run_pnpm_licenses", return_value=SAMPLE_NPM_DATA):
                rc = generate_licenses.main(["--repo-root", str(root), "--rust-licenses", str(rust_json)])
                self.assertEqual(rc, 0)
                content = (root / "THIRD_PARTY_LICENSES").read_text(encoding="utf-8")
                self.assertIn("tokio", content)

    def test_committed_files_pass_check(self) -> None:
        result = subprocess.run(
            [sys.executable, str(SCRIPTS_DIR / "generate_licenses.py"), "--check"],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, f"stdout={result.stdout}\nstderr={result.stderr}")


if __name__ == "__main__":
    unittest.main()
