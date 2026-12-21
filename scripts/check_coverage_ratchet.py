#!/usr/bin/env python3
"""Per-layer Python coverage ratchet gate for Deckify (Phase 50, TEST-08 / D-02).

Reads per-layer floors from scripts/coverage_ratchet.json and runs pytest-cov
with branch coverage enabled, exiting non-zero if any layer falls below its
configured floor.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = REPO_ROOT / "scripts" / "coverage_ratchet.json"
PYRAMID_PATHS = ("tests/unit", "tests/contract", "tests/integration", "tests/e2e")


def load_ratchet_config(config_path: Path = DEFAULT_CONFIG_PATH) -> dict[str, dict[str, Any]]:
    raw = json.loads(config_path.read_text(encoding="utf-8"))
    layers = raw.get("layers", raw)
    if not isinstance(layers, dict) or not layers:
        raise ValueError(f"Invalid ratchet config in {config_path}: missing non-empty 'layers' mapping")
    normalized: dict[str, dict[str, Any]] = {}
    for name, entry in layers.items():
        if isinstance(entry, dict):
            floor = float(entry["floor"])
            source = str(entry.get("source", f"py_modules/{name}" if name != "main" else "main"))
        else:
            floor = float(entry)
            source = f"py_modules/{name}" if name != "main" else "main"
        normalized[name] = {"floor": floor, "source": source}
    return normalized


def build_pytest_command(source: str, floor: float, extra_args: list[str] | None = None) -> list[str]:
    cmd = [
        sys.executable,
        "-m",
        "pytest",
        *PYRAMID_PATHS,
        f"--cov={source}",
        "--cov-branch",
        f"--cov-fail-under={floor}",
    ]
    if extra_args:
        cmd.extend(extra_args)
    return cmd


def _matches_layer_source(rel_path: str, source: str) -> bool:
    norm = rel_path.replace("\\", "/")
    if source == "main":
        return norm == "main.py"
    prefix = source.rstrip("/") + "/"
    return norm.startswith(prefix)


def compute_layer_percent_from_json(cov_data: dict[str, Any], source: str) -> dict[str, float | int]:
    """Compute statement+branch combined percent (matching coverage.py --cov-branch fail_under)."""
    files = cov_data.get("files", {})
    covered_lines = 0
    num_statements = 0
    covered_branches = 0
    num_branches = 0
    file_count = 0

    for filepath, payload in files.items():
        norm = filepath.replace("\\", "/")
        try:
            rel = str(Path(filepath).resolve().relative_to(REPO_ROOT)).replace("\\", "/")
        except ValueError:
            rel = norm
        if not _matches_layer_source(rel, source):
            continue
        summary = payload.get("summary", {})
        covered_lines += int(summary.get("covered_lines", 0))
        num_statements += int(summary.get("num_statements", 0))
        covered_branches += int(summary.get("covered_branches", 0))
        num_branches += int(summary.get("num_branches", 0))
        file_count += 1

    total_items = num_statements + num_branches
    total_covered = covered_lines + covered_branches
    combined_pct = (100.0 * total_covered / total_items) if total_items > 0 else 100.0
    line_pct = (100.0 * covered_lines / num_statements) if num_statements > 0 else 100.0
    branch_pct = (100.0 * covered_branches / num_branches) if num_branches > 0 else 100.0
    return {
        "files": file_count,
        "covered_lines": covered_lines,
        "num_statements": num_statements,
        "covered_branches": covered_branches,
        "num_branches": num_branches,
        "line_pct": round(line_pct, 2),
        "branch_pct": round(branch_pct, 2),
        "combined_pct": round(combined_pct, 2),
    }


def evaluate_all_from_json(
    cov_data: dict[str, Any],
    layers: dict[str, dict[str, Any]],
) -> tuple[bool, list[str]]:
    all_ok = True
    lines: list[str] = []
    for name, cfg in layers.items():
        metrics = compute_layer_percent_from_json(cov_data, cfg["source"])
        floor = cfg["floor"]
        combined = float(metrics["combined_pct"])
        ok = combined >= floor
        if not ok:
            all_ok = False
        status = "PASS" if ok else "FAIL"
        lines.append(
            f"[{status}] {name:12s}: {combined:6.2f}% combined "
            f"(lines {metrics['line_pct']:6.2f}%, branches {metrics['branch_pct']:6.2f}%, "
            f"files={metrics['files']}) vs floor {floor:.2f}%"
        )
    return all_ok, lines


def run_single_layer(name: str, cfg: dict[str, Any], dry_run: bool = False) -> int:
    cmd = build_pytest_command(cfg["source"], cfg["floor"])
    if dry_run:
        print(" ".join(cmd))
        return 0
    proc = subprocess.run(cmd, cwd=REPO_ROOT, check=False)
    return proc.returncode


def run_all_layers(
    layers: dict[str, dict[str, Any]],
    from_json: Path | None = None,
    dry_run: bool = False,
) -> int:
    if from_json is not None:
        cov_data = json.loads(from_json.read_text(encoding="utf-8"))
        ok, report = evaluate_all_from_json(cov_data, layers)
        for line in report:
            print(line)
        return 0 if ok else 1

    with tempfile.NamedTemporaryFile(suffix=".json", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        cmd = [
            sys.executable,
            "-m",
            "pytest",
            *PYRAMID_PATHS,
            "--cov=py_modules",
            "--cov=main",
            "--cov-branch",
            f"--cov-report=json:{tmp_path}",
            "--no-cov-on-fail",
            "-q",
        ]
        if dry_run:
            print(" ".join(cmd))
            return 0
        proc = subprocess.run(cmd, cwd=REPO_ROOT, check=False)
        if proc.returncode != 0:
            return proc.returncode
        cov_data = json.loads(tmp_path.read_text(encoding="utf-8"))
        ok, report = evaluate_all_from_json(cov_data, layers)
        for line in report:
            print(line)
        return 0 if ok else 1
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Enforce per-layer Python coverage ratchet floors.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--layer", help="Check a single layer (e.g. core, contracts, domains, main).")
    group.add_argument("--all", action="store_true", help="Check all layers in a single pytest-cov run.")
    parser.add_argument(
        "--config",
        type=Path,
        default=DEFAULT_CONFIG_PATH,
        help="Path to coverage_ratchet.json.",
    )
    parser.add_argument(
        "--from-json",
        type=Path,
        default=None,
        help="Evaluate --all against an existing coverage.py JSON report (no pytest run).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print the pytest command that would run and exit 0.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    layers = load_ratchet_config(args.config)
    if args.all:
        return run_all_layers(layers, from_json=args.from_json, dry_run=args.dry_run)
    if args.layer not in layers:
        valid = ", ".join(sorted(layers))
        print(f"ERROR: unknown layer '{args.layer}'. Valid layers: {valid}", file=sys.stderr)
        return 2
    return run_single_layer(args.layer, layers[args.layer], dry_run=args.dry_run)


if __name__ == "__main__":
    raise SystemExit(main())
