#!/usr/bin/env python3
"""Test-case and assertion parity gate for test pyramid refactoring (TEST-01, D-03)."""
from __future__ import annotations

import argparse
import ast
import json
import re
import sys
from pathlib import Path

DEFAULT_BASELINE = (
    ".planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/"
    "50-PARITY-BASELINE.json"
)

VITEST_TEST_RE = re.compile(
    r"\b(?:it|test)\s*(?:\.\s*(?:only|concurrent|sequential|each\s*\([^)]*\)))?\s*\("
)
VITEST_SKIP_RE = re.compile(
    r"\b(?:it|test)\s*\.\s*(?:skip|todo)(?:\s*\.\s*each\s*\([^)]*\))?\s*\("
)
VITEST_EXPECT_RE = re.compile(r"\bexpect\s*\(")
PY_TEST_DEF_RE = re.compile(r"^\s*(?:async\s+)?def\s+test_", re.MULTILINE)
PY_ASSERT_RE = re.compile(
    r"(?:\bassert\b|\bself\.assert[A-Za-z0-9_]*\s*\(|\bpytest\.raises\s*\(|\bassertRaises\s*\()"
)


def _count_python_file(path: Path) -> tuple[int, int]:
    text = path.read_text(encoding="utf-8", errors="replace")
    try:
        tree = ast.parse(text, filename=str(path))
    except SyntaxError:
        return len(PY_TEST_DEF_RE.findall(text)), len(PY_ASSERT_RE.findall(text))

    test_cases = 0
    assertions = 0
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name.startswith("test_"):
            test_cases += 1
        elif isinstance(node, ast.Assert):
            assertions += 1
        elif isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Attribute) and (func.attr.startswith("assert") or func.attr == "raises"):
                assertions += 1
    return test_cases, assertions


def _count_vitest_file(path: Path) -> tuple[int, int]:
    text = path.read_text(encoding="utf-8", errors="replace")
    # Exclude it.skip / test.skip / it.todo / test.todo (including .each variants).
    stripped = VITEST_SKIP_RE.sub("", text)
    return len(VITEST_TEST_RE.findall(stripped)), len(VITEST_EXPECT_RE.findall(text))


def collect_counts(root: Path) -> dict[str, dict[str, int]]:
    tests_dir = root / "tests"
    py_files = (
        sorted(
            p for p in tests_dir.rglob("*.py")
            if p.is_file() and (p.name.startswith("test_") or p.name.endswith("_test.py"))
        )
        if tests_dir.is_dir()
        else []
    )
    py_cases = 0
    py_asserts = 0
    for pf in py_files:
        c, a = _count_python_file(pf)
        py_cases += c
        py_asserts += a

    ts_file_set: set[Path] = set()
    for base in (root / "src", tests_dir):
        if base.is_dir():
            for p in base.rglob("*.test.*"):
                if p.is_file() and p.suffix in {".ts", ".tsx", ".js", ".jsx"}:
                    ts_file_set.add(p)
    ts_files = sorted(ts_file_set)
    ts_cases = 0
    ts_asserts = 0
    for tf in ts_files:
        c, a = _count_vitest_file(tf)
        ts_cases += c
        ts_asserts += a

    return {
        "python": {"files": len(py_files), "test_cases": py_cases, "assertions": py_asserts},
        "vitest": {"files": len(ts_files), "test_cases": ts_cases, "assertions": ts_asserts},
        "total": {
            "files": len(py_files) + len(ts_files),
            "test_cases": py_cases + ts_cases,
            "assertions": py_asserts + ts_asserts,
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify test-case and assertion parity across splits.")
    parser.add_argument("--snapshot", action="store_true", help="Write baseline snapshot JSON")
    parser.add_argument("--check", action="store_true", help="Compare current counts against baseline (default)")
    parser.add_argument("--baseline", default=DEFAULT_BASELINE, help="Path to baseline JSON")
    parser.add_argument("--root", default=None, help="Repository root path")
    args = parser.parse_args(argv)

    root = Path(args.root).resolve() if args.root else Path(__file__).resolve().parent.parent
    baseline_path = Path(args.baseline)
    if not baseline_path.is_absolute():
        baseline_path = root / baseline_path

    counts = collect_counts(root)

    if args.snapshot:
        baseline_path.parent.mkdir(parents=True, exist_ok=True)
        baseline_path.write_text(json.dumps(counts, indent=2) + "\n", encoding="utf-8")
        print(f"Snapshot written to {baseline_path}: {json.dumps(counts)}")
        return 0

    if not baseline_path.is_file():
        print(f"ERROR: Baseline file not found: {baseline_path} (run with --snapshot first)", file=sys.stderr)
        return 1

    baseline = json.loads(baseline_path.read_text(encoding="utf-8"))
    errors: list[str] = []
    for suite in ("python", "vitest"):
        cur = counts[suite]
        base = baseline[suite]
        if cur["test_cases"] < base["test_cases"]:
            errors.append(
                f"{suite}: test_cases dropped from {base['test_cases']} to {cur['test_cases']}"
            )
        if cur["assertions"] < base["assertions"]:
            errors.append(
                f"{suite}: assertions dropped from {base['assertions']} to {cur['assertions']}"
            )

    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    print(
        "Test parity check PASSED: "
        f"python=({counts['python']['test_cases']}/{baseline['python']['test_cases']} cases, "
        f"{counts['python']['assertions']}/{baseline['python']['assertions']} assertions), "
        f"vitest=({counts['vitest']['test_cases']}/{baseline['vitest']['test_cases']} cases, "
        f"{counts['vitest']['assertions']}/{baseline['vitest']['assertions']} assertions)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
