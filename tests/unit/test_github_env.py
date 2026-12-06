"""Unit tests validating GitHub community health, workflows, SHA pins, and fork targeting (GH-01..GH-04)."""

from __future__ import annotations

from pathlib import Path
import re
import unittest

REPO_ROOT = Path(__file__).resolve().parents[2]
SHA_PIN_RE = re.compile(r"uses:\s*([A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+)@([0-9a-f]{40})\b")
ANY_USES_RE = re.compile(r"^\s*-?\s*uses:\s*(\S+)", re.MULTILINE)


class TestGitHubEnvironment(unittest.TestCase):
    """Validate GH-01..GH-04 files, SHA-pinned actions, release automation, and fork targeting."""

    def test_gh01_gh02_community_and_template_files_exist(self) -> None:
        required_files = [
            "CONTRIBUTING.md",
            "SECURITY.md",
            "CODE_OF_CONDUCT.md",
            "SUPPORT.md",
            ".github/CODEOWNERS",
            ".github/ISSUE_TEMPLATE/bug_report.yml",
            ".github/ISSUE_TEMPLATE/feature_request.yml",
            ".github/ISSUE_TEMPLATE/config.yml",
            ".github/PULL_REQUEST_TEMPLATE.md",
            ".github/dependabot.yml",
            "cliff.toml",
            "docs/branch-protection.md",
            ".github/workflows/ci.yml",
            ".github/workflows/release.yml",
        ]
        for rel in required_files:
            path = REPO_ROOT / rel
            self.assertTrue(path.is_file(), f"Missing required GitHub environment file: {rel}")
            self.assertGreater(path.stat().st_size, 0, f"File must not be empty: {rel}")

    def test_codeowners_targets_siroopfles(self) -> None:
        txt = (REPO_ROOT / ".github/CODEOWNERS").read_text(encoding="utf-8")
        self.assertIn("@Siroopfles", txt)

    def test_ci_workflow_gates_and_permissions(self) -> None:
        txt = (REPO_ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        self.assertIn("security-events: write", txt)
        for token in (
            "gitleaks",
            "bandit",
            "semgrep",
            "upload-sarif",
            "pnpm audit",
            "pip-audit",
            "check_decky_compliance.py --check",
            "generate_licenses.py --check",
        ):
            self.assertIn(token, txt, f"ci.yml missing required gate: {token}")

    def test_release_workflow_features(self) -> None:
        txt = (REPO_ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
        for token in (
            "id-token: write",
            "attestations: write",
            "contents: write",
            "check_decky_compliance.py --check",
            "cargo license",
            "THIRD_PARTY_LICENSES",
            "NOTICE",
            "git-cliff",
            "[skip ci]",
            "SHA256SUMS.txt",
            "actions/attest-build-provenance",
        ):
            self.assertIn(token, txt, f"release.yml missing required feature: {token}")

    def test_all_workflow_actions_are_sha_pinned(self) -> None:
        for wf in (".github/workflows/ci.yml", ".github/workflows/release.yml"):
            txt = (REPO_ROOT / wf).read_text(encoding="utf-8")
            uses_matches = ANY_USES_RE.findall(txt)
            self.assertGreater(len(uses_matches), 0, f"No uses: entries found in {wf}")
            for ref in uses_matches:
                if ref.startswith("./"):
                    continue
                self.assertRegex(
                    ref,
                    r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+@[0-9a-f]{40}$",
                    f"Action in {wf} is not pinned to a 40-char commit SHA: {ref}",
                )
            self.assertGreater(len(SHA_PIN_RE.findall(txt)), 0)

    def test_fork_targeting_siroopfles_never_upstream(self) -> None:
        for rel in (
            "cliff.toml",
            "docs/branch-protection.md",
            ".github/workflows/ci.yml",
            ".github/workflows/release.yml",
        ):
            txt = (REPO_ROOT / rel).read_text(encoding="utf-8")
            self.assertNotIn("adv-inn/Deckify", txt, f"{rel} must not reference upstream adv-inn/Deckify")
        self.assertIn("Siroopfles/Deckify", (REPO_ROOT / "cliff.toml").read_text(encoding="utf-8"))
        bp = (REPO_ROOT / "docs/branch-protection.md").read_text(encoding="utf-8")
        self.assertIn("Siroopfles/Deckify", bp)
        self.assertIn("CHANGELOG.md", bp)
        self.assertIn("bypass", bp.lower())

    def test_release_workflow_artifact_paths_handle_v4_prefix_stripping(self) -> None:
        txt = (REPO_ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
        self.assertNotIn("cp artifacts/frontend/dist/index.js", txt)
        self.assertNotIn("cp artifacts/librespot/target/release/librespot", txt)
        self.assertIn("find artifacts/frontend", txt)
        self.assertIn("find artifacts/librespot", txt)
        self.assertIn('-name "index.js"', txt)
        self.assertIn('-name "librespot"', txt)
        self.assertIn('-name "librespot-licenses.json"', txt)

    def test_release_workflow_changelog_commit_detects_untracked(self) -> None:
        txt = (REPO_ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
        self.assertNotIn("git diff --quiet -- CHANGELOG.md", txt)
        self.assertIn("git status --porcelain -- CHANGELOG.md", txt)


if __name__ == "__main__":
    unittest.main()
