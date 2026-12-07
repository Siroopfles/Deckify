#!/usr/bin/env python3
"""Pure-stdlib 24-hour Steam Machine soak metrics evaluator (TEST-02, D-12).

Enforces D-12 stability thresholds on sampled soak telemetry:
1. Monotonic RSS/heap growth after warm-up < 10%
2. Open FD/handle delta <= +5
3. Uncaught TaskSupervisor crashes == 0
4. Disk/SQLite cache size <= configured_quota_bytes
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any

MAX_RSS_GROWTH_PCT = 10.0
MAX_FD_DELTA = 5
MAX_SUPERVISOR_CRASHES = 0
DEFAULT_CACHE_QUOTA_BYTES = 500 * 1024 * 1024  # 500 MB


def evaluate_soak_metrics(payload: dict[str, Any]) -> tuple[bool, list[str], dict[str, Any]]:
    """Evaluate soak metrics JSON against D-12 pass criteria."""
    errors: list[str] = []
    samples = payload.get("samples", [])
    if not isinstance(samples, list) or len(samples) < 2:
        return (False, ["At least 2 soak samples (post-warmup baseline and final) are required."], {})

    warmup_idx = int(payload.get("warmup_samples", 1))
    if warmup_idx < 0 or warmup_idx >= len(samples) - 1:
        warmup_idx = 0

    baseline = samples[warmup_idx]
    final = samples[-1]

    baseline_rss = float(baseline.get("rss_kb", 0))
    final_rss = float(final.get("rss_kb", 0))
    if baseline_rss <= 0:
        errors.append(f"Invalid baseline rss_kb: {baseline_rss}")
        rss_growth_pct = 0.0
    else:
        rss_growth_pct = ((final_rss - baseline_rss) / baseline_rss) * 100.0
        if rss_growth_pct >= MAX_RSS_GROWTH_PCT:
            errors.append(
                f"RSS growth {rss_growth_pct:.2f}% >= {MAX_RSS_GROWTH_PCT:.1f}% "
                f"(baseline={baseline_rss:.0f} KB, final={final_rss:.0f} KB)"
            )

    baseline_fds = int(baseline.get("open_fds", 0))
    max_fds = max(int(s.get("open_fds", baseline_fds)) for s in samples[warmup_idx:])
    fd_delta = max_fds - baseline_fds
    if fd_delta > MAX_FD_DELTA:
        errors.append(f"Open FD delta +{fd_delta} > +{MAX_FD_DELTA} (baseline={baseline_fds}, max={max_fds})")

    crashes = int(payload.get("task_supervisor_crashes", final.get("task_supervisor_crashes", 0)))
    if crashes > MAX_SUPERVISOR_CRASHES:
        errors.append(f"Uncaught TaskSupervisor crashes={crashes} > {MAX_SUPERVISOR_CRASHES}")

    quota_bytes = int(payload.get("configured_quota_bytes", DEFAULT_CACHE_QUOTA_BYTES))
    max_cache_bytes = max(int(s.get("cache_bytes", 0)) for s in samples)
    if max_cache_bytes > quota_bytes:
        errors.append(
            f"SQLite/cache size {max_cache_bytes} bytes > configured_quota_bytes {quota_bytes}"
        )

    summary = {
        "samples_evaluated": len(samples),
        "rss_growth_pct": round(rss_growth_pct, 2),
        "fd_delta": fd_delta,
        "task_supervisor_crashes": crashes,
        "max_cache_bytes": max_cache_bytes,
        "configured_quota_bytes": quota_bytes,
    }
    return (len(errors) == 0, errors, summary)


def _run_self_test() -> int:
    passing_sample = {
        "warmup_samples": 1,
        "configured_quota_bytes": 500 * 1024 * 1024,
        "task_supervisor_crashes": 0,
        "samples": [
            {"ts": 0, "rss_kb": 120000, "open_fds": 42, "cache_bytes": 10 * 1024 * 1024},
            {"ts": 3600, "rss_kb": 128000, "open_fds": 44, "cache_bytes": 15 * 1024 * 1024},
            {"ts": 86400, "rss_kb": 131000, "open_fds": 45, "cache_bytes": 22 * 1024 * 1024},
        ],
    }
    ok_pass, errs_pass, summary = evaluate_soak_metrics(passing_sample)
    if not ok_pass or errs_pass:
        print(f"ERROR: self-test passing sample unexpectedly failed: {errs_pass}", file=sys.stderr)
        return 1

    failing_sample = {
        "warmup_samples": 1,
        "configured_quota_bytes": 1000,
        "task_supervisor_crashes": 2,
        "samples": [
            {"ts": 0, "rss_kb": 100000, "open_fds": 40, "cache_bytes": 500},
            {"ts": 3600, "rss_kb": 100000, "open_fds": 40, "cache_bytes": 500},
            {"ts": 86400, "rss_kb": 125000, "open_fds": 50, "cache_bytes": 2000},
        ],
    }
    ok_fail, errs_fail, _ = evaluate_soak_metrics(failing_sample)
    if ok_fail or len(errs_fail) < 4:
        print(f"ERROR: self-test failing sample did not catch all 4 criteria: {errs_fail}", file=sys.stderr)
        return 1

    print(f"Soak evaluator self-test passed: {json.dumps(summary)}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Evaluate Deckify 24-hour soak test metrics (D-12).")
    parser.add_argument("--input", type=Path, help="Path to collected soak metrics JSON")
    parser.add_argument(
        "--check-sample",
        action="store_true",
        help="Run built-in passing/failing threshold self-test",
    )
    args = parser.parse_args(argv)

    if args.check_sample:
        return _run_self_test()

    if not args.input:
        parser.error("Either --input <metrics.json> or --check-sample is required.")

    if not args.input.is_file():
        print(f"ERROR: Metrics file not found: {args.input}", file=sys.stderr)
        return 1

    try:
        payload = json.loads(args.input.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: Failed to read metrics JSON: {exc}", file=sys.stderr)
        return 1

    ok, errors, summary = evaluate_soak_metrics(payload)
    if ok:
        print(f"SOAK PASS: {json.dumps(summary)}")
        return 0

    for err in errors:
        print(f"SOAK FAIL: {err}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
