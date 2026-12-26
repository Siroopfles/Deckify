#!/usr/bin/env python3
"""Decky Plugin Store compliance, manifest, and Hard Platform Invariants validator (REL-01, TEST-09, D-07).

Hard Platform Invariants & UI Rules Matrix (8 PR invariants + 2 UI invariants):
+----+---------------------------------------------+------------------+------------------------------------------------+
| #  | Invariant                                   | Enforced here?   | Gate / Owning Test Reference                   |
+----+---------------------------------------------+------------------+------------------------------------------------+
| 1  | Pure-stdlib Python runtime                  | YES (AST)        | check_python_stdlib_imports() in this script   |
| 2  | UID 1000 (deck) drop + shell=False argv     | YES (AST)        | check_python_subprocess_and_safety()           |
| 3  | Steam CEF CSP Base64 proxy (no i.scdn.co)   | YES (regex)      | check_src_invariants() in this script          |
| 4  | LD_LIBRARY_PATH stripped before spawn       | YES (AST/text)   | check_python_subprocess_and_safety()           |
| 5  | __name__ == "_" safety (sys.modules.get)    | YES (regex)      | check_python_subprocess_and_safety() + layout  |
| 6  | No bin/py_modules/ shadowing tree           | YES (fs check)   | check_compliance() + test_architecture_layout  |
| 7  | steamwebhelper/Chromium PipeWire isolation  | DOC + TEST       | Unit tests in tests/unit/test_volume*.py and   |
|    |                                             |                  | tests/unit/test_cutscene*.py; not AST-provable |
| 8  | Spotify rate-limit discipline               | DOC + TEST       | docs/SPOTIFY_RATE_LIMITS.md and scheduler/     |
|    |                                             |                  | polling unit tests in test_spotify*.py         |
| UI | flow-children="horizontal" (never "row")    | YES (regex)      | check_src_invariants() in this script          |
| UI | pointerEvents: "none" on HUD overlay        | YES (text check) | check_src_invariants() on DeckifyOverlay.tsx   |
+----+---------------------------------------------+------------------+------------------------------------------------+
"""

from __future__ import annotations

import argparse
import ast
import json
import re
import sys
from pathlib import Path

SEMVER_RE = re.compile(
    r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"
    r"(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?"
    r"(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$"
)

# Explicit allowlist for plugin.json "flags" entries (D-07, T-50-26).
# Every entry MUST include a concrete technical justification.
ALLOWED_PLUGIN_FLAGS: dict[str, str] = {
    "_root": (
        "Required on SteamOS so Decky can drop privileges to UID 1000 ('deck') "
        "for PipeWire/pactl audio routing, librespot lifecycle, Flatpak Spotify "
        "management, and systemctl poweroff."
    ),
}

# Shrinking legacy allowlist for subprocess calls that omit an explicit shell=False kwarg.
# Note: shell=True and string commands are NEVER allowlisted and ALWAYS fail.
LEGACY_SUBPROCESS_MISSING_SHELL_ALLOWLIST: dict[str, tuple[int, str]] = {
    "py_modules/domains/audio/engine.py": (
        3,
        "Legacy pactl/deck helper calls; add explicit shell=False when touched.",
    ),
    "py_modules/domains/audio/lifecycle.py": (
        1,
        "Legacy deck helper call; add explicit shell=False when touched.",
    ),
    "py_modules/domains/playback/volume.py": (
        7,
        "Legacy pactl calls; add explicit shell=False when touched.",
    ),
    "py_modules/features/dock.py": (
        2,
        "Legacy pactl calls; add explicit shell=False when touched.",
    ),
    "py_modules/features/equalizer.py": (
        4,
        "Legacy pw-cli/pw-link/deck helper calls; add explicit shell=False when touched.",
    ),
    "py_modules/integrations/mpris/worker_manager.py": (
        2,
        "Legacy pgrep/worker calls; add explicit shell=False when touched.",
    ),
}

# Motivated allowlist for files invoking subprocess without a local UID-1000-drop pattern.
ALLOWED_SUBPROCESS_NO_UID_DROP: dict[str, str] = {
    "py_modules/domains/audio/device.py": (
        "Runs system-level openssl (self-signed cert generation) and systemctl poweroff."
    ),
    "py_modules/integrations/steam/system.py": (
        "Runs system-level systemctl poweroff when sleep/shutdown timer expires."
    ),
    "py_modules/domains/playback/volume.py": ("Delegates PipeWire/pactl invocations via clean-env audio helpers."),
    "py_modules/features/dock.py": ("Delegates PipeWire/pactl invocations via clean-env dock audio helpers."),
}

SUBPROCESS_FUNCS = frozenset({"run", "Popen", "call", "check_output", "check_call"})
UID_DROP_RE = re.compile(
    r"runuser|sudo|setuid|\buser\s*=|preexec_fn|deck_uid|\b1000\b|_as_deck|drop_priv|_build_deck_command"
)
LD_STRIP_RE = re.compile(r"LD_LIBRARY_PATH|clean_env|subprocess_env|strip_ld|_build_deck_command")
SYS_MODULES_INDEX_RE = re.compile(r"sys\.modules\s*\[\s*__name__\s*\]")
SCND_URL_RE = re.compile(r"https?://i\.scdn\.co/")
FLOW_ROW_RE = re.compile(r'flow-children\s*=\s*["\']row["\']')
LINE_COMMENT_RE = re.compile(r"^\s*(?://|/\*|\*|\{/\*)")

EXTRA_LOCAL_IMPORTS = frozenset({"py_modules", "main", "decky", "decky_plugin"})


def _collect_python_files(repo: Path) -> list[Path]:
    files: list[Path] = []
    main_py = repo / "main.py"
    if main_py.is_file():
        files.append(main_py)
    py_mods = repo / "py_modules"
    if py_mods.is_dir():
        files.extend(sorted(py_mods.rglob("*.py")))
    return files


def _local_import_roots(repo: Path) -> set[str]:
    roots = set(EXTRA_LOCAL_IMPORTS)
    py_mods = repo / "py_modules"
    if py_mods.is_dir():
        for entry in py_mods.iterdir():
            if entry.name.startswith("."):
                continue
            roots.add(entry.stem if entry.is_file() else entry.name)
    return roots


def _check_plugin_flags(pj: dict, errors: list[str], allow_flags: dict[str, str]) -> None:
    flags = pj.get("flags")
    if flags is None:
        return
    if not isinstance(flags, list) or not all(isinstance(f, str) and f.strip() for f in flags):
        errors.append(f"plugin.json flags must be a list of non-empty strings (got {flags!r})")
        return
    for flag in flags:
        if flag not in allow_flags:
            errors.append(
                f"plugin.json flag '{flag}' is not in ALLOWED_PLUGIN_FLAGS allowlist "
                "(requires explicit motivation in check_decky_compliance.py)"
            )


def check_python_stdlib_imports(repo: Path, py_files: list[Path]) -> list[str]:
    """Invariant 1: main.py and py_modules/ may only import stdlib or repo-local modules."""
    errors: list[str] = []
    stdlib = sys.stdlib_module_names
    local_roots = _local_import_roots(repo)
    for path in py_files:
        rel = path.relative_to(repo).as_posix()
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=rel)
        except SyntaxError as exc:
            errors.append(f"SyntaxError in {rel}: {exc}")
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    top = alias.name.split(".")[0]
                    if top not in stdlib and top not in local_roots:
                        errors.append(f"Non-stdlib import in {rel}:{node.lineno}: import {alias.name}")
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                top = node.module.split(".")[0]
                if top not in stdlib and top not in local_roots:
                    errors.append(f"Non-stdlib import in {rel}:{node.lineno}: from {node.module}")
    return errors


def _call_name(node: ast.Call) -> str:
    fn = node.func
    if isinstance(fn, ast.Name):
        return fn.id
    if isinstance(fn, ast.Attribute) and isinstance(fn.value, ast.Name):
        return f"{fn.value.id}.{fn.attr}"
    return ""


def _is_string_cmd(expr: ast.expr | None) -> bool:
    if expr is None:
        return False
    if isinstance(expr, ast.Constant) and isinstance(expr.value, str):
        return True
    return isinstance(expr, ast.JoinedStr)


def check_python_subprocess_and_safety(
    repo: Path,
    py_files: list[Path],
    *,
    legacy_missing_shell_allowlist: dict[str, tuple[int, str]] | None = None,
    no_uid_drop_allowlist: dict[str, str] | None = None,
) -> list[str]:
    """Invariants 2, 4, 5 + dangerous calls AST scan over main.py and py_modules/."""
    errors: list[str] = []
    missing_shell_allow = (
        LEGACY_SUBPROCESS_MISSING_SHELL_ALLOWLIST
        if legacy_missing_shell_allowlist is None
        else legacy_missing_shell_allowlist
    )
    uid_allow = ALLOWED_SUBPROCESS_NO_UID_DROP if no_uid_drop_allowlist is None else no_uid_drop_allowlist
    missing_shell_counts: dict[str, int] = {}

    for path in py_files:
        rel = path.relative_to(repo).as_posix()
        src = path.read_text(encoding="utf-8")

        # Invariant 5: __name__ == "_" safety
        for match in SYS_MODULES_INDEX_RE.finditer(src):
            lineno = src[: match.start()].count("\n") + 1
            errors.append(
                f"Forbidden sys.modules[__name__] indexing in {rel}:{lineno}; "
                "use sys.modules.get(__name__) with fallback"
            )

        try:
            tree = ast.parse(src, filename=rel)
        except SyntaxError as exc:
            errors.append(f"SyntaxError in {rel}: {exc}")
            continue

        saw_subprocess = False
        code_lines = [ln for ln in src.splitlines() if not ln.lstrip().startswith("#")]
        code_src = "\n".join(code_lines)
        has_uid_drop = bool(UID_DROP_RE.search(code_src)) or rel in uid_allow
        has_ld_strip = bool(LD_STRIP_RE.search(code_src))

        # Track direct from-imports from subprocess / os so bare calls cannot bypass checks
        from_subprocess: set[str] = set()
        from_os_system: set[str] = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                if node.module == "subprocess":
                    for alias in node.names:
                        if alias.name in SUBPROCESS_FUNCS:
                            from_subprocess.add(alias.asname or alias.name)
                elif node.module == "os":
                    for alias in node.names:
                        if alias.name == "system":
                            from_os_system.add(alias.asname or alias.name)

        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            name = _call_name(node)
            if name in ("os.system", "eval", "exec") or name in from_os_system:
                errors.append(f"Forbidden call '{name}' in {rel}:{node.lineno}")
                continue
            is_subproc = (
                name.startswith("subprocess.") and name.split(".", 1)[1] in SUBPROCESS_FUNCS
            ) or name in from_subprocess
            if is_subproc:
                saw_subprocess = True
                kw = {k.arg: k.value for k in node.keywords if k.arg}

                # Check command argument is not a string literal / f-string
                cmd_expr = node.args[0] if node.args else kw.get("args")
                if _is_string_cmd(cmd_expr):
                    errors.append(f"String command passed to {name} in {rel}:{node.lineno}; use argv list")

                # Check shell keyword
                shell_node = kw.get("shell")
                if shell_node is None:
                    missing_shell_counts[rel] = missing_shell_counts.get(rel, 0) + 1
                    allowed_info = missing_shell_allow.get(rel)
                    if allowed_info is None:
                        errors.append(f"Missing explicit shell=False in {name} at {rel}:{node.lineno}")
                elif not (isinstance(shell_node, ast.Constant) and shell_node.value is False):
                    errors.append(f"Forbidden non-False shell= argument in {name} at {rel}:{node.lineno}")

        if saw_subprocess:
            if not has_uid_drop:
                errors.append(
                    f"Subprocess in {rel} lacks recognized UID-1000-drop pattern "
                    "(user=/preexec_fn/setuid/runuser/sudo -u deck) and is not allowlisted"
                )
            if not has_ld_strip:
                errors.append(
                    f"Subprocess in {rel} lacks recognized LD_LIBRARY_PATH-stripping pattern "
                    "(LD_LIBRARY_PATH/clean_env/subprocess_env/_build_deck_command)"
                )

    # Enforce shrinking ceiling on legacy missing-shell allowlist
    for rel, count in missing_shell_counts.items():
        allowed_info = missing_shell_allow.get(rel)
        if allowed_info is not None and count > allowed_info[0]:
            errors.append(f"Legacy missing shell=False count grew in {rel}: {count} > allowlisted {allowed_info[0]}")

    return errors


def check_src_invariants(repo: Path) -> list[str]:
    """Invariant 3 (CSP no i.scdn.co URLs) + UI invariants (flow-children, pointerEvents)."""
    errors: list[str] = []
    src_dir = repo / "src"
    if not src_dir.is_dir():
        return errors

    for path in sorted(src_dir.rglob("*")):
        if not path.is_file() or path.suffix not in (".ts", ".tsx", ".js", ".jsx"):
            continue
        if ".test." in path.name or ".spec." in path.name or "__tests__" in path.parts:
            continue
        rel = path.relative_to(repo).as_posix()
        for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if LINE_COMMENT_RE.match(line):
                continue
            if SCND_URL_RE.search(line):
                errors.append(f"Direct i.scdn.co URL in {rel}:{lineno}; use backend Base64 image proxy (CSP)")
            if FLOW_ROW_RE.search(line):
                errors.append(f'Forbidden flow-children="row" in {rel}:{lineno}; use flow-children="horizontal"')

    overlay_path = src_dir / "app" / "overlay" / "DeckifyOverlay.tsx"
    if overlay_path.is_file():
        overlay_text = overlay_path.read_text(encoding="utf-8")
        if not re.search(r"""pointerEvents\s*[:=]\s*\{?\s*["']none["']""", overlay_text):
            errors.append('HUD overlay src/app/overlay/DeckifyOverlay.tsx must preserve pointerEvents: "none"')

    return errors


def check_compliance(
    root: Path | str,
    tag: str | None = None,
    *,
    allow_flags: dict[str, str] | None = None,
    legacy_missing_shell_allowlist: dict[str, tuple[int, str]] | None = None,
    no_uid_drop_allowlist: dict[str, str] | None = None,
) -> tuple[bool, list[str]]:
    """Validate Decky Store manifest, package metadata, lockfile, LICENSE, clean bin/, and invariants."""
    repo = Path(root)
    errors: list[str] = []
    flags_allow = ALLOWED_PLUGIN_FLAGS if allow_flags is None else allow_flags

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
            _check_plugin_flags(pj, errors, flags_allow)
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

    # 4. LICENSE & bin/py_modules absence (Invariant 6)
    if not (repo / "LICENSE").is_file():
        errors.append("Missing LICENSE file in repository root")

    if (repo / "bin" / "py_modules").exists():
        errors.append("Forbidden duplicate module tree exists: bin/py_modules/")

    # 5. Python AST & invariant checks (Invariants 1, 2, 4, 5)
    py_files = _collect_python_files(repo)
    errors.extend(check_python_stdlib_imports(repo, py_files))
    errors.extend(
        check_python_subprocess_and_safety(
            repo,
            py_files,
            legacy_missing_shell_allowlist=legacy_missing_shell_allowlist,
            no_uid_drop_allowlist=no_uid_drop_allowlist,
        )
    )

    # 6. src/ CSP & UI invariants (Invariant 3 + flow-children + pointerEvents)
    errors.extend(check_src_invariants(repo))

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
