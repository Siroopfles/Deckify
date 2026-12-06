"""Unit tests validating SAST and secret-scanning configuration files."""

from __future__ import annotations

import tomllib
import unittest
from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]


class TestSastConfigs(unittest.TestCase):
    """Validate .gitleaks.toml, .bandit.yaml, and .semgrep.yml."""

    def test_gitleaks_toml_valid_and_extends_default(self) -> None:
        gitleaks_path = REPO_ROOT / ".gitleaks.toml"
        self.assertTrue(gitleaks_path.is_file(), ".gitleaks.toml must exist")
        data = tomllib.loads(gitleaks_path.read_text(encoding="utf-8"))
        self.assertTrue(data.get("extend", {}).get("useDefault"), "gitleaks must extend default rules")
        allowlist = data.get("allowlist", {})
        paths = allowlist.get("paths", [])
        self.assertIsInstance(paths, list)
        self.assertTrue(any("tests" in p for p in paths), "tests/ fixtures should be allowlisted")
        self.assertTrue(any("pnpm-lock" in p for p in paths), "pnpm-lock.yaml should be allowlisted")

    def test_bandit_yaml_valid_and_keeps_b602_enabled(self) -> None:
        bandit_path = REPO_ROOT / ".bandit.yaml"
        self.assertTrue(bandit_path.is_file(), ".bandit.yaml must exist")
        data = yaml.safe_load(bandit_path.read_text(encoding="utf-8"))
        self.assertIsInstance(data, dict)
        exclude_dirs = data.get("exclude_dirs", [])
        for expected in ("tests", ".planning", "node_modules", "dist"):
            self.assertIn(expected, exclude_dirs)
        skips = data.get("skips", [])
        self.assertEqual(skips, [], "B602/B104 etc. must NOT be globally skipped")

    def test_semgrep_yml_valid_and_has_required_rules(self) -> None:
        semgrep_path = REPO_ROOT / ".semgrep.yml"
        self.assertTrue(semgrep_path.is_file(), ".semgrep.yml must exist")
        data = yaml.safe_load(semgrep_path.read_text(encoding="utf-8"))
        self.assertIsInstance(data, dict)
        rules = data.get("rules", [])
        self.assertIsInstance(rules, list)
        self.assertGreaterEqual(len(rules), 2)
        rule_ids = {r.get("id") for r in rules}
        self.assertTrue(any("shell" in (rid or "") for rid in rule_ids))
        self.assertTrue(any("inner-html" in (rid or "") or "dangerously" in (rid or "") for rid in rule_ids))
        for rule in rules:
            self.assertEqual(rule.get("severity"), "ERROR")
            self.assertTrue(rule.get("message"))
            self.assertTrue(rule.get("languages"))

    def test_pre_commit_has_graceful_gitleaks_and_bandit_checks(self) -> None:
        hook_path = REPO_ROOT / ".husky" / "pre-commit"
        self.assertTrue(hook_path.is_file(), ".husky/pre-commit must exist")
        content = hook_path.read_text(encoding="utf-8")
        self.assertIn("command -v gitleaks", content)
        self.assertIn("gitleaks protect --staged --config .gitleaks.toml", content)
        self.assertIn("WARNING: gitleaks not installed locally", content)
        self.assertIn("command -v bandit", content)
        self.assertIn("bandit -q -c .bandit.yaml", content)
        self.assertIn("WARNING: bandit not installed locally", content)
        self.assertIn("HAS_CONTRACTS", content)
        self.assertIn("HAS_FRONTEND", content)
        self.assertIn("HAS_PYTHON", content)


if __name__ == "__main__":
    unittest.main()
