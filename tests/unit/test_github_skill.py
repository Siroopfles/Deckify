"""Unit tests validating the github-workflow project skill and GEMINI.md registration (GH-01..GH-04)."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SKILL_PATH = REPO_ROOT / ".agents" / "skills" / "github-workflow" / "SKILL.md"
GEMINI_PATH = REPO_ROOT / "GEMINI.md"
FRONTMATTER_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*\n", re.DOTALL)


class TestGitHubSkill(unittest.TestCase):
    """Validate .agents/skills/github-workflow/SKILL.md structure, safety rules, and GEMINI.md registration."""

    def test_skill_exists_with_valid_frontmatter(self) -> None:
        self.assertTrue(SKILL_PATH.is_file(), f"Missing skill file: {SKILL_PATH}")
        content = SKILL_PATH.read_text(encoding="utf-8")
        match = FRONTMATTER_RE.match(content)
        self.assertIsNotNone(match, "SKILL.md must begin with YAML frontmatter delimited by ---")
        frontmatter = match.group(1)
        self.assertRegex(
            frontmatter, r"(?m)^name:\s*github-workflow\s*$", "Frontmatter must declare name: github-workflow"
        )
        desc_match = re.search(r"^description:\s*(.+)$", frontmatter, re.MULTILINE)
        self.assertIsNotNone(desc_match, "Frontmatter must declare a description")
        self.assertGreater(len(desc_match.group(1).strip()), 10, "Frontmatter description must be non-empty")

    def test_fork_first_safety_rules_documented(self) -> None:
        content = SKILL_PATH.read_text(encoding="utf-8")
        for token in (
            "Siroopfles/Deckify",
            "adv-inn/Deckify",
            "origin",
            "upstream",
            "git remote -v",
            "-R Siroopfles/Deckify",
            "gh repo set-default",
            "git fetch upstream",
        ):
            self.assertIn(token, content, f"Missing fork-first safety guidance: {token}")
        self.assertRegex(
            content,
            r"(?i)never\s+push\s+to\s+`?upstream`?",
            "Skill must explicitly prohibit pushing to upstream without user instruction",
        )

    def test_end_to_end_github_workflow_sections(self) -> None:
        content = SKILL_PATH.read_text(encoding="utf-8")
        required_tokens = (
            "--no-verify",
            ".github/PULL_REQUEST_TEMPLATE.md",
            "8 Hard Platform Invariants",
            "Zero Feature Loss",
            ".github/workflows/ci.yml",
            "bandit",
            "semgrep",
            "gitleaks",
            "pip-audit",
            "pnpm audit",
            "check_decky_compliance",
            "generate_licenses",
            ".github/ISSUE_TEMPLATE/",
            "SECURITY.md",
            "release.yml",
            "git-cliff",
            "[skip ci]",
            "SHA256SUMS.txt",
            "SLSA",
            "THIRD_PARTY_LICENSES",
            "NOTICE",
            "docs/branch-protection.md",
            "SARIF",
            "dependabot",
            "npm",
            "pip",
            "github-actions",
        )
        for token in required_tokens:
            self.assertIn(token, content, f"SKILL.md missing required workflow reference: {token}")

    def test_gemini_md_registers_github_workflow_skill(self) -> None:
        self.assertTrue(GEMINI_PATH.is_file(), "GEMINI.md must exist")
        gemini = GEMINI_PATH.read_text(encoding="utf-8")
        skills_match = re.search(
            r"<!-- GSD:skills-start[^>]*-->(.*?)<!-- GSD:skills-end -->",
            gemini,
            re.DOTALL,
        )
        self.assertIsNotNone(skills_match, "GEMINI.md must contain GSD:skills-start/end block")
        skills_block = skills_match.group(1)
        self.assertIn("github-workflow", skills_block)
        self.assertIn(".agents/skills/github-workflow/SKILL.md", skills_block)

    def test_workflows_sha_pinned_no_upstream_cname_librespot_verified(self) -> None:
        # OPS-03 / D-08 static assertions mirrored from test_github_env.py.
        workflows = sorted((REPO_ROOT / ".github/workflows").glob("*.yml"))
        self.assertGreaterEqual(len(workflows), 4)
        for wf in workflows:
            for ref in re.findall(r"^\s*-?\s*uses:\s*(\S+)", wf.read_text(encoding="utf-8"), re.MULTILINE):
                if ref.startswith("./"):
                    continue
                self.assertRegex(ref, r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+@[0-9a-f]{40}$", f"{wf.name}: {ref}")
        pages = (REPO_ROOT / ".github/workflows/deploy-pages.yml").read_text(encoding="utf-8")
        self.assertNotIn("deckify.advinn.co", pages)
        release = (REPO_ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
        self.assertIn("sha256sum -c -", release)
        self.assertRegex(release, r'LIBRESPOT_COMMIT:\s*"[0-9a-f]{40}"')


if __name__ == "__main__":
    unittest.main()
