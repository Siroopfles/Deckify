#!/usr/bin/env python3
"""Unified mutation testing gate runner for Python (mutmut) and TypeScript (Stryker)."""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

EXPECTED_MUTMUT_BASENAMES = {
    "fsm.py",
    "auth.py",
    "resilience.py",
    "vdf_parser.py",
    "lyrics.py",
}


def validate_config(root: Path, min_score: float = 80.0) -> tuple[bool, list[str]]:
    """Validate pyproject.toml [tool.mutmut] and stryker.config.json against gate requirements."""
    errors: list[str] = []

    pyproject_path = root / "pyproject.toml"
    if not pyproject_path.is_file():
        errors.append("Missing pyproject.toml")
    else:
        try:
            data = tomllib.loads(pyproject_path.read_text(encoding="utf-8"))
        except Exception as exc:
            errors.append(f"Invalid pyproject.toml: {exc}")
            data = {}
        mutmut_cfg = data.get("tool", {}).get("mutmut", {})
        paths = mutmut_cfg.get("paths_to_mutate", [])
        if not isinstance(paths, list) or not paths:
            errors.append("pyproject.toml [tool.mutmut] missing non-empty paths_to_mutate")
        else:
            found_basenames: set[str] = set()
            for rel in paths:
                p = root / str(rel)
                if not p.is_file():
                    errors.append(f"mutmut target does not exist: {rel}")
                else:
                    found_basenames.add(p.name)
            missing_expected = EXPECTED_MUTMUT_BASENAMES - found_basenames
            if missing_expected:
                errors.append(
                    "pyproject.toml [tool.mutmut] missing expected core modules: "
                    + ", ".join(sorted(missing_expected))
                )

    stryker_path = root / "stryker.config.json"
    if not stryker_path.is_file():
        errors.append("Missing stryker.config.json")
    else:
        try:
            stryker_cfg = json.loads(stryker_path.read_text(encoding="utf-8"))
        except Exception as exc:
            errors.append(f"Invalid stryker.config.json: {exc}")
            stryker_cfg = {}
        if isinstance(stryker_cfg, dict):
            mutate = stryker_cfg.get("mutate", [])
            if not isinstance(mutate, list) or not mutate:
                errors.append("stryker.config.json missing non-empty 'mutate' array")
            else:
                for rel in mutate:
                    if not (root / str(rel)).is_file():
                        errors.append(f"Stryker target does not exist: {rel}")
            thresholds = stryker_cfg.get("thresholds", {})
            brk = thresholds.get("break") if isinstance(thresholds, dict) else None
            if not isinstance(brk, (int, float)) or float(brk) < min_score:
                errors.append(
                    f"stryker.config.json thresholds.break must be >= {min_score} (got {brk!r})"
                )
        else:
            errors.append("stryker.config.json must be a JSON object")

    return (len(errors) == 0, errors)


def _resolve_command(name: str, fallback: list[str] | None = None) -> list[str]:
    """Resolve a CLI executable safely across POSIX and Windows."""
    resolved = shutil.which(name)
    if resolved:
        return [resolved]
    if sys.platform == "win32":
        resolved_cmd = shutil.which(f"{name}.cmd")
        if resolved_cmd:
            return [resolved_cmd]
    if fallback is not None:
        return fallback
    raise FileNotFoundError(f"Required command not found on PATH: {name}")


def parse_mutmut_score(output: str) -> float | None:
    """Parse mutation score percentage from `mutmut results` output.

    Does NOT count timeouts as killed mutants.
    """
    killed = 0
    survived = 0
    timeout = 0
    suspicious = 0
    skipped = 0

    for line in output.splitlines():
        low = line.lower().strip()
        if not low:
            continue

        # Summary count patterns (mutmut v2/v3)
        for pattern, bucket in (
            (r"(\d+)\s+killed|killed\s*[:=]\s*(\d+)", "killed"),
            (r"(\d+)\s+survived|survived\s*[:=]\s*(\d+)", "survived"),
            (r"(\d+)\s+timeout|timeout\s*[:=]\s*(\d+)", "timeout"),
            (r"(\d+)\s+suspicious|suspicious\s*[:=]\s*(\d+)", "suspicious"),
            (r"(\d+)\s+skipped|skipped\s*[:=]\s*(\d+)", "skipped"),
        ):
            m = re.search(pattern, low)
            if m:
                val = int(m.group(1) or m.group(2))
                if bucket == "killed":
                    killed += val
                elif bucket == "survived":
                    survived += val
                elif bucket == "timeout":
                    timeout += val
                elif bucket == "suspicious":
                    suspicious += val
                elif bucket == "skipped":
                    skipped += val

    # Per-mutant status lines (e.g. `mod.fn__mutmut_1: killed`)
    if killed == 0 and survived == 0 and timeout == 0 and suspicious == 0:
        for line in output.splitlines():
            low = line.lower().strip()
            if re.search(r":\s*killed$", low):
                killed += 1
            elif re.search(r":\s*survived$", low):
                survived += 1
            elif re.search(r":\s*timeout$", low):
                timeout += 1
            elif re.search(r":\s*suspicious$", low):
                suspicious += 1
            elif re.search(r":\s*skipped$", low):
                skipped += 1

    # Exclude skipped; timeouts and suspicious count in denominator, NOT as killed.
    total = killed + survived + timeout + suspicious
    if total == 0:
        return None
    return (killed / total) * 100.0


def run_gates(root: Path, min_score: float) -> int:
    """Execute mutmut and Stryker mutation gates and enforce min_score."""
    ok, errors = validate_config(root, min_score=min_score)
    if not ok:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    mutmut_cmd = _resolve_command("mutmut", fallback=[sys.executable, "-m", "mutmut"])
    pnpm_cmd = _resolve_command("pnpm")

    print("[mutation] Running Python mutmut...")
    mut_run = subprocess.run([*mutmut_cmd, "run"], cwd=root, check=False)
    if mut_run.returncode not in (0, 2):
        print(f"ERROR: mutmut run failed with exit code {mut_run.returncode}", file=sys.stderr)
        return 1

    mut_res = subprocess.run(
        [*mutmut_cmd, "results"],
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
    )
    print(mut_res.stdout)
    if mut_res.stderr:
        print(mut_res.stderr, file=sys.stderr)

    score = parse_mutmut_score(mut_res.stdout)
    if score is None:
        print("ERROR: Could not parse mutmut mutation score from `mutmut results`.", file=sys.stderr)
        return 1
    print(f"[mutation] Python mutmut score: {score:.1f}% (min: {min_score:.1f}%)")
    if score < min_score:
        print(
            f"ERROR: Python mutation score {score:.1f}% is below {min_score:.1f}%",
            file=sys.stderr,
        )
        return 1

    print("[mutation] Running TypeScript Stryker...")
    stryker_run = subprocess.run([*pnpm_cmd, "exec", "stryker", "run"], cwd=root, check=False)
    if stryker_run.returncode != 0:
        print(
            f"ERROR: Stryker mutation gate failed with exit code {stryker_run.returncode}",
            file=sys.stderr,
        )
        return 1

    print("[mutation] All mutation gates passed.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run or validate Deckify mutation testing gates.")
    parser.add_argument(
        "--check-config",
        action="store_true",
        help="Validate mutmut and Stryker configuration without running full mutation suites",
    )
    parser.add_argument(
        "--min-score",
        type=float,
        default=80.0,
        help="Minimum required mutation score percentage (default: 80.0)",
    )
    parser.add_argument("--root", default=None, help="Repository root path (defaults to script parent)")
    args = parser.parse_args(argv)

    root = Path(args.root) if args.root else Path(__file__).resolve().parent.parent
    if args.check_config:
        ok, errors = validate_config(root, min_score=args.min_score)
        if ok:
            print(
                f"Mutation gate config check passed (min_score={args.min_score:.1f}%)."
            )
            return 0
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    return run_gates(root, min_score=args.min_score)


if __name__ == "__main__":
    raise SystemExit(main())
