#!/usr/bin/env python3
"""Zero-dependency micro-benchmark suite for Deckify (ENG-02, D-11)."""
from __future__ import annotations

import argparse
import json
import os
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

DEFAULT_CEILINGS_MS: dict[str, float] = {
    "main_startup_ms": 4000.0,
    "rpc_dispatch_ms": 20.0,
    "image_proxy_ms": 50.0,
    "js_bundle_parse_ms": 250.0,
}


def _bench_main_startup(root: Path) -> float:
    """Measure cold Python import of `main` and `Plugin()` instantiation in ms."""
    env = dict(os.environ)
    env["PYTHONPATH"] = str(root)
    code = (
        "import time; "
        "t0 = time.perf_counter(); "
        "import main; main.Plugin(); "
        "print((time.perf_counter() - t0) * 1000.0)"
    )
    proc = subprocess.run(
        [sys.executable, "-c", code],
        cwd=root,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    return round(float(proc.stdout.strip().splitlines()[-1]), 3)


def _bench_rpc_dispatch(root: Path, iterations: int = 200) -> float:
    """Measure median per-call PlaybackStateMachine.snapshot() dispatch latency in ms."""
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    from py_modules.domains.playback.fsm import PlaybackStateMachine

    fsm = PlaybackStateMachine(audio_backend="librespot")
    fsm.apply_event(
        source="onevent",
        state="playing",
        track={"id": "spotify:track:bench123", "name": "Bench Track"},
        position_ms=12000,
        duration_ms=180000,
    )
    samples: list[float] = []
    for _ in range(iterations):
        t0 = time.perf_counter()
        _ = fsm.snapshot()
        samples.append((time.perf_counter() - t0) * 1000.0)
    return round(statistics.median(samples), 4)


def _bench_image_proxy(root: Path, iterations: int = 200) -> float:
    """Measure median cached `images.proxy.get_image()` latency (ms per 64KB PNG)."""
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    from py_modules.integrations.images import proxy

    payload = b"\x89PNG\r\n\x1a\n" + (b"\x42" * (64 * 1024 - 8))
    original_cache_dir = proxy.IMAGE_CACHE_DIR
    with tempfile.TemporaryDirectory(prefix="deckify-bench-img-") as tmp_dir:
        proxy.IMAGE_CACHE_DIR = tmp_dir
        try:
            digest = proxy.store_local_cover("bench:cover:64kb", "image/png", payload)
            url = f"{proxy.LOCAL_COVER_PREFIX}{digest}"
            # Verify real proxy output before timing loop.
            probe = proxy.get_image(url)
            if not probe or not probe.startswith("data:image/png;base64,"):
                raise RuntimeError("image proxy benchmark probe did not return a PNG data URI")
            samples: list[float] = []
            for _ in range(iterations):
                t0 = time.perf_counter()
                result = proxy.get_image(url)
                samples.append((time.perf_counter() - t0) * 1000.0)
                if result is None:
                    raise RuntimeError("image proxy benchmark call returned None")
            return round(statistics.median(samples), 4)
        finally:
            proxy.IMAGE_CACHE_DIR = original_cache_dir


def _bench_js_bundle_parse(root: Path) -> float:
    """Measure `new vm.SourceTextModule(dist/index.js)` parse time in ms via Node."""
    bundle_path = root / "dist" / "index.js"
    if not bundle_path.is_file():
        raise FileNotFoundError(
            f"Required JS bundle not found: {bundle_path}. "
            "Run `pnpm run build` before running bench_suite.py."
        )
    node_code = (
        "import fs from 'fs'; "
        "import vm from 'vm'; "
        "import { performance } from 'perf_hooks'; "
        "const src = fs.readFileSync(process.argv[1], 'utf8'); "
        "const t0 = performance.now(); "
        "new vm.SourceTextModule(src); "
        "console.log((performance.now() - t0).toFixed(3));"
    )
    proc = subprocess.run(
        ["node", "--experimental-vm-modules", "--no-warnings", "-e", node_code, str(bundle_path)],
        cwd=root,
        capture_output=True,
        text=True,
        check=True,
    )
    return round(float(proc.stdout.strip().splitlines()[-1]), 3)


def run_benchmarks(root: Path) -> tuple[dict[str, float], set[str]]:
    """Run all 4 micro-benchmarks and return (metrics_dict, skipped_keys)."""
    metrics: dict[str, float] = {
        "main_startup_ms": _bench_main_startup(root),
        "rpc_dispatch_ms": _bench_rpc_dispatch(root),
        "image_proxy_ms": _bench_image_proxy(root),
        "js_bundle_parse_ms": _bench_js_bundle_parse(root),
    }
    return metrics, set()


def evaluate_results(
    metrics: dict[str, float],
    skipped: set[str],
    baseline: dict[str, float] | None,
    ceilings: dict[str, float],
    max_regression: float,
) -> tuple[bool, list[dict[str, str]]]:
    """Evaluate metrics against absolute ceilings and relative baseline regression."""
    all_ok = True
    rows: list[dict[str, str]] = []

    for name, value in metrics.items():
        ceiling = ceilings.get(name, float("inf"))
        base_val = baseline.get(name) if baseline else None
        if name in skipped:
            rows.append(
                {
                    "metric": name,
                    "current": "skipped",
                    "baseline": f"{base_val:.3f} ms" if base_val is not None else "-",
                    "delta": "-",
                    "ceiling": f"<= {ceiling:.1f} ms",
                    "status": "SKIPPED",
                }
            )
            continue

        ceiling_ok = value <= ceiling
        reg_ok = True
        delta_str = "-"
        if base_val is not None and base_val > 0:
            ratio = (value - base_val) / base_val
            delta_str = f"{ratio * 100.0:+.1f}%"
            # Apply a 0.5 ms noise floor for sub-millisecond benchmarks on shared runners
            allowed = max(base_val * (1.0 + max_regression), base_val + 0.5)
            reg_ok = value <= allowed

        ok = ceiling_ok and reg_ok
        if not ok:
            all_ok = False
        status = "PASS" if ok else "FAIL"
        rows.append(
            {
                "metric": name,
                "current": f"{value:.3f} ms",
                "baseline": f"{base_val:.3f} ms" if base_val is not None else "-",
                "delta": delta_str,
                "ceiling": f"<= {ceiling:.1f} ms",
                "status": status,
            }
        )

    return all_ok, rows


def format_markdown(rows: list[dict[str, str]], max_regression: float) -> str:
    """Format benchmark results as a GitHub Step Summary Markdown table."""
    lines = [
        "### Deckify Micro-Benchmarks",
        "",
        f"Regression threshold: `<= {max_regression * 100:.0f}%` vs baseline.",
        "",
        "| Metric | Current | Baseline | Delta | Ceiling | Status |",
        "| --- | ---: | ---: | ---: | ---: | :---: |",
    ]
    for r in rows:
        lines.append(
            f"| `{r['metric']}` | {r['current']} | {r['baseline']} | "
            f"{r['delta']} | {r['ceiling']} | {r['status']} |"
        )
    lines.append("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run Deckify CI micro-benchmarks.")
    parser.add_argument(
        "--baseline",
        default="scripts/bench_baseline.json",
        help="Path to baseline JSON file (default: scripts/bench_baseline.json)",
    )
    parser.add_argument(
        "--max-regression",
        type=float,
        default=0.20,
        help="Maximum allowed relative regression ratio (default: 0.20 = 20%%)",
    )
    parser.add_argument(
        "--markdown-out",
        default=None,
        help="Optional file path to write Markdown summary table",
    )
    parser.add_argument(
        "--update-baseline",
        action="store_true",
        help="Measure current environment and write baseline JSON",
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Check current benchmarks against baseline and ceilings (default)",
    )
    parser.add_argument("--root", default=None, help="Repository root path")
    args = parser.parse_args(argv)

    root = Path(args.root) if args.root else Path(__file__).resolve().parent.parent
    baseline_path = Path(args.baseline)
    if not baseline_path.is_absolute():
        baseline_path = root / baseline_path

    metrics, skipped = run_benchmarks(root)

    if args.update_baseline:
        payload = {
            "metrics": metrics,
            "ceilings_ms": DEFAULT_CEILINGS_MS,
        }
        baseline_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        print(f"Updated benchmark baseline at {baseline_path}: {json.dumps(metrics)}")
        return 0

    baseline_metrics: dict[str, float] | None = None
    ceilings = dict(DEFAULT_CEILINGS_MS)
    if baseline_path.is_file():
        raw = json.loads(baseline_path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            baseline_metrics = raw.get("metrics") if isinstance(raw.get("metrics"), dict) else None
            if isinstance(raw.get("ceilings_ms"), dict):
                ceilings.update({k: float(v) for k, v in raw["ceilings_ms"].items()})

    ok, rows = evaluate_results(
        metrics=metrics,
        skipped=skipped,
        baseline=baseline_metrics,
        ceilings=ceilings,
        max_regression=args.max_regression,
    )
    md = format_markdown(rows, max_regression=args.max_regression)
    print(md)

    if args.markdown_out:
        out_path = Path(args.markdown_out)
        if not out_path.is_absolute():
            out_path = root / out_path
        out_path.write_text(md, encoding="utf-8")

    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
