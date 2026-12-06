#!/usr/bin/env python3
"""Decky Plugin Store compliance and manifest validator (REL-01)."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys

SEMVER_RE = re.compile(
    r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"
    r"(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?"
    r"(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$"
)


def check_compliance(root: Path | str, tag: str | None = None) -> tuple[bool, list[str]]:
    """Validate Decky Store manifest, package metadata, lockfile, LICENSE, and clean bin/."""
    repo = Path(root)
    errors: list[str] = []

    # 1. plugin.json
    plugin_json_path = repo / "plugin.json"
    if not plugin_json_path.is_file():
        errors.append("Missing plugin.json")
    else:
        try:
            pj = json.loads(plugin_json_path.read_text(encoding="utf-8"))
        except Exception as exc:
            errors.append(f"Invalid plugin.json: {exc}")
            pj = None
        if isinstance(pj, dict):
            for field in ("name", "author"):
                val = pj.get(field)
                if not isinstance(val, str) or not val.strip():
                    errors.append(f"plugin.json missing non-empty '{field}'")
            if pj.get("api_version") != 1:
                errors.append(f"plugin.json api_version must be 1 (got {pj.get('api_version')!r})")
            pub = pj.get("publish")
            if not isinstance(pub, dict):
                errors.append("plugin.json missing 'publish' object")
            else:
                tags = pub.get("tags")
                if not isinstance(tags, list) or not tags or not all(isinstance(t, str) and t.strip() for t in tags):
                    errors.append("plugin.json publish.tags must be a non-empty list of strings")
                for pfield in ("description", "image"):
                    pval = pub.get(pfield)
                    if not isinstance(pval, str) or not pval.strip():
                        errors.append(f"plugin.json publish.{pfield} must be a non-empty string")
        elif pj is not None:
            errors.append("plugin.json must be a JSON object")

    # 2. package.json
    pkg_json_path = repo / "package.json"
    if not pkg_json_path.is_file():
        errors.append("Missing package.json")
    else:
        try:
            pkg = json.loads(pkg_json_path.read_text(encoding="utf-8"))
        except Exception as exc:
            errors.append(f"Invalid package.json: {exc}")
            pkg = None
        if isinstance(pkg, dict):
            if pkg.get("name") != "deckify":
                errors.append(f"package.json name must be 'deckify' (got {pkg.get('name')!r})")
            ver = pkg.get("version")
            if not isinstance(ver, str) or not SEMVER_RE.match(ver):
                errors.append(f"package.json version must be valid semver (got {ver!r})")
            elif tag:
                expected_ver = tag[1:] if tag.startswith("v") else tag
                if ver != expected_ver:
                    errors.append(f"package.json version '{ver}' does not match tag '{tag}'")
            if pkg.get("license") != "GPL-3.0-only":
                errors.append(f"package.json license must be 'GPL-3.0-only' (got {pkg.get('license')!r})")
        elif pkg is not None:
            errors.append("package.json must be a JSON object")

    # 3. pnpm-lock.yaml
    lock_path = repo / "pnpm-lock.yaml"
    if not lock_path.is_file():
        errors.append("Missing pnpm-lock.yaml")
    else:
        first_line = lock_path.read_text(encoding="utf-8", errors="replace").splitlines()[:1]
        header = first_line[0].strip() if first_line else ""
        if header not in ("lockfileVersion: '9.0'", 'lockfileVersion: "9.0"'):
            errors.append(f"pnpm-lock.yaml must start with lockfileVersion: '9.0' (got {header!r})")

    # 4. LICENSE & bin/py_modules absence
    if not (repo / "LICENSE").is_file():
        errors.append("Missing LICENSE file in repository root")

    if (repo / "bin" / "py_modules").exists():
        errors.append("Forbidden duplicate module tree exists: bin/py_modules/")

    return (len(errors) == 0, errors)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate Decky Plugin Store compliance.")
    parser.add_argument("--check", action="store_true", help="Run compliance checks (default action)")
    parser.add_argument("--tag", default=None, help="Optional release tag (e.g. v0.4.0) to match package.json version")
    parser.add_argument("--root", default=None, help="Repository root path (defaults to script parent)")
    args = parser.parse_args(argv)

    root = Path(args.root) if args.root else Path(__file__).resolve().parent.parent
    ok, errors = check_compliance(root, tag=args.tag)
    if ok:
        print("Decky Store compliance check passed.")
        return 0
    for err in errors:
        print(f"ERROR: {err}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
