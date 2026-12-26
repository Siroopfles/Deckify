#!/usr/bin/env python3
"""Python AST import-layering and cycle gate with measured shrinking baseline (TEST-09, D-07).

Intended dependency direction (verified against tests/unit/test_architecture_layout.py):
    contracts (0) -> core (1) -> domains / features / integrations (2) -> rpc (3) -> main (4)

Higher-rank modules may import lower-rank or equal-rank modules. Lower-rank modules
MUST NOT import higher-rank modules. File-level import cycles (Tarjan SCCs with
size > 1) are also forbidden outside the measured shrinking legacy baseline.

Note: TypeScript ESLint `no-restricted-imports` layering rules are intentionally
deferred to plan 50-15 to avoid racing with ESLint cap reductions in wave 2.
"""
from __future__ import annotations

import argparse
import ast
import sys
from collections import defaultdict
from pathlib import Path

LAYER_RANK: dict[str, int] = {
    "contracts": 0,
    "core": 1,
    "domains": 2,
    "features": 2,
    "integrations": 2,
    "rpc": 3,
    "main": 4,
}

# Measured upward layer-violation baseline (2026-12-21): 15 unique (file, src_layer, tgt_layer) pairs.
# Ratchet rule: this allowlist may ONLY shrink (remove entries as orchestrators move to rpc/main).
LEGACY_UPWARD_ALLOWLIST: dict[tuple[str, str, str], str] = {
    ("py_modules/core/lifecycle_orchestrator.py", "core", "domains"): (
        "Legacy lifecycle orchestrator imports playback domain directly; move orchestration up in future refactor."
    ),
    ("py_modules/core/lifecycle_orchestrator.py", "core", "features"): (
        "Legacy lifecycle orchestrator imports local_music scanner directly."
    ),
    ("py_modules/core/privacy.py", "core", "domains"): (
        "Legacy privacy/factory_reset helper touches playback FSM directly."
    ),
    ("py_modules/core/privacy.py", "core", "features"): (
        "Legacy privacy/diagnostics helper touches backup feature directly."
    ),
    ("py_modules/core/profiles.py", "core", "integrations"): (
        "Legacy profiles helper reads Steam VDF parser integration directly."
    ),
    ("py_modules/core/resilience.py", "core", "domains"): (
        "Legacy resilience watchdog references playback domain directly."
    ),
    ("py_modules/core/resilience.py", "core", "features"): (
        "Legacy resilience watchdog references sleep_timer feature directly."
    ),
    ("py_modules/core/resilience.py", "core", "integrations"): (
        "Legacy resilience watchdog references Spotify client integration directly."
    ),
    ("py_modules/core/settings_rpc.py", "core", "domains"): (
        "Legacy settings_rpc bridge dispatches playback domain updates directly."
    ),
    ("py_modules/core/settings_rpc.py", "core", "features"): (
        "Legacy settings_rpc bridge dispatches feature updates directly."
    ),
    ("py_modules/core/settings_rpc.py", "core", "integrations"): (
        "Legacy settings_rpc bridge dispatches MPRIS/Spotify integrations directly."
    ),
    ("py_modules/core/settings_rpc_groups.py", "core", "features"): (
        "Legacy settings_rpc_groups dispatches feature settings directly."
    ),
    ("py_modules/core/settings_rpc_groups.py", "core", "integrations"): (
        "Legacy settings_rpc_groups dispatches MPRIS integration settings directly."
    ),
    ("py_modules/core/subsystems.py", "core", "features"): (
        "Legacy subsystems registry wires feature controllers directly."
    ),
    ("py_modules/core/subsystems.py", "core", "integrations"): (
        "Legacy subsystems registry wires MPRIS/Spotify integrations directly."
    ),
}

# Measured file-level circular SCC baseline (2026-12-21): 7 legacy cycles.
# Any new SCC or any member added to an existing SCC fails the gate.
LEGACY_CYCLE_ALLOWLIST: dict[frozenset[str], str] = {
    frozenset({
        "py_modules/core/storage.py",
        "py_modules/core/storage_cache.py",
        "py_modules/core/storage_schema.py",
    }): "Legacy storage split; keep cohesive or break via protocols.",
    frozenset({
        "py_modules/domains/audio/engine.py",
        "py_modules/integrations/cdp/__init__.py",
        "py_modules/integrations/cdp/client.py",
        "py_modules/integrations/cdp/discovery.py",
        "py_modules/integrations/cdp/library.py",
        "py_modules/integrations/cdp/offline.py",
        "py_modules/integrations/cdp/player.py",
    }): "Legacy CDP package & audio engine cycle.",
    frozenset({
        "py_modules/integrations/spotify/client.py",
        "py_modules/integrations/spotify/lyrics_client.py",
    }): "Legacy Spotify client & lyrics helper mutual import.",
    frozenset({
        "py_modules/domains/library/discovery.py",
        "py_modules/domains/library/discovery_mixes.py",
        "py_modules/domains/library/discovery_releases.py",
    }): "Legacy discovery submodule split.",
    frozenset({
        "py_modules/domains/library/playlists.py",
        "py_modules/domains/library/playlists_cleaner.py",
        "py_modules/domains/library/playlists_crud.py",
    }): "Legacy playlists submodule split.",
    frozenset({
        "py_modules/domains/playback/__init__.py",
        "py_modules/domains/playback/controls.py",
        "py_modules/domains/playback/local_player.py",
        "py_modules/domains/playback/lyrics.py",
        "py_modules/domains/playback/prefetch.py",
        "py_modules/domains/playback/queue.py",
        "py_modules/domains/playback/radio.py",
        "py_modules/domains/playback/volume.py",
        "py_modules/features/dock.py",
        "py_modules/features/eco.py",
    }): "Legacy playback package & dock/eco cycle.",
    frozenset({
        "py_modules/integrations/mpris/service.py",
        "py_modules/integrations/mpris/worker_manager.py",
    }): "Legacy MPRIS service & worker_manager mutual import.",
}


def _collect_python_files(repo: Path) -> list[Path]:
    files: list[Path] = []
    main_py = repo / "main.py"
    if main_py.is_file():
        files.append(main_py)
    py_mods = repo / "py_modules"
    if py_mods.is_dir():
        files.extend(sorted(py_mods.rglob("*.py")))
    return files


def _module_name_for(rel: str) -> str:
    if rel == "main.py":
        return "main"
    mod = rel[:-3].replace("/", ".")
    if mod.endswith(".__init__"):
        mod = mod[:-9]
    return mod


def _layer_of_file(rel: str) -> str | None:
    if rel == "main.py":
        return "main"
    if rel.startswith("py_modules/"):
        parts = rel.split("/")
        if len(parts) > 2 and parts[1] in LAYER_RANK:
            return parts[1]
    return None


def _layer_of_import(mod: str, src_rel: str, level: int) -> str | None:
    if level > 0:
        parts = src_rel.split("/")[:-level]
        full = ".".join(parts + ([mod] if mod else []))
    else:
        full = mod
    toks = full.split(".")
    if toks[0] == "py_modules" and len(toks) > 1 and toks[1] in LAYER_RANK:
        return toks[1]
    if toks[0] in LAYER_RANK:
        return toks[0]
    return None


def _find_sccs(file_edges: dict[str, set[str]]) -> list[frozenset[str]]:
    """Return all strongly connected components of size > 1 (Tarjan's algorithm)."""
    index_counter = 0
    stack: list[str] = []
    on_stack: set[str] = set()
    index: dict[str, int] = {}
    lowlink: dict[str, int] = {}
    sccs: list[frozenset[str]] = []

    nodes = sorted(set(file_edges) | {t for ts in file_edges.values() for t in ts})

    def strongconnect(v: str) -> None:
        nonlocal index_counter
        index[v] = lowlink[v] = index_counter
        index_counter += 1
        stack.append(v)
        on_stack.add(v)
        for w in sorted(file_edges.get(v, ())):
            if w not in index:
                strongconnect(w)
                lowlink[v] = min(lowlink[v], lowlink[w])
            elif w in on_stack:
                lowlink[v] = min(lowlink[v], index[w])
        if lowlink[v] == index[v]:
            scc: list[str] = []
            while True:
                w = stack.pop()
                on_stack.remove(w)
                scc.append(w)
                if w == v:
                    break
            if len(scc) > 1:
                sccs.append(frozenset(scc))

    for v in nodes:
        if v not in index:
            strongconnect(v)
    return sccs


def check_import_layering(
    root: Path | str,
    *,
    upward_allowlist: dict[tuple[str, str, str], str] | None = None,
    cycle_allowlist: dict[frozenset[str], str] | None = None,
) -> tuple[bool, list[str]]:
    """Validate Python AST import direction and forbid new file-level cycles."""
    repo = Path(root)
    up_allow = LEGACY_UPWARD_ALLOWLIST if upward_allowlist is None else upward_allowlist
    cyc_allow = LEGACY_CYCLE_ALLOWLIST if cycle_allowlist is None else cycle_allowlist
    errors: list[str] = []

    py_files = _collect_python_files(repo)
    mod_to_file = {
        _module_name_for(p.relative_to(repo).as_posix()): p.relative_to(repo).as_posix()
        for p in py_files
    }
    file_edges: dict[str, set[str]] = defaultdict(set)
    seen_upward: set[tuple[str, str, str]] = set()

    for path in py_files:
        rel = path.relative_to(repo).as_posix()
        src_layer = _layer_of_file(rel)
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=rel)
        except SyntaxError as exc:
            errors.append(f"SyntaxError in {rel}: {exc}")
            continue

        for node in ast.walk(tree):
            import_targets: list[tuple[str, int, str]] = []
            file_candidates: list[str] = []
            if isinstance(node, ast.Import):
                for alias in node.names:
                    file_candidates.append(alias.name)
                    tgt = _layer_of_import(alias.name, rel, 0)
                    if tgt:
                        import_targets.append((tgt, node.lineno, alias.name))
            elif isinstance(node, ast.ImportFrom):
                if node.level > 0:
                    base_parts = rel.split("/")[:-node.level]
                    full = ".".join(base_parts + ([node.module] if node.module else []))
                    file_candidates.append(full)
                    for alias in node.names:
                        if alias.name != "*":
                            file_candidates.append(f"{full}.{alias.name}" if full else alias.name)
                elif node.module:
                    file_candidates.append(node.module)
                    for alias in node.names:
                        if alias.name != "*":
                            file_candidates.append(f"{node.module}.{alias.name}")
                tgt = _layer_of_import(node.module or "", rel, node.level)
                if tgt:
                    import_targets.append((tgt, node.lineno, node.module or "."))
                for alias in node.names:
                    if alias.name == "*":
                        continue
                    sub_mod = f"{node.module}.{alias.name}" if node.module else alias.name
                    sub_tgt = _layer_of_import(sub_mod, rel, node.level)
                    if sub_tgt and (sub_tgt != tgt):
                        import_targets.append((sub_tgt, node.lineno, sub_mod))

            for cand in file_candidates:
                target_file = mod_to_file.get(cand)
                if target_file and target_file != rel:
                    file_edges[rel].add(target_file)

            if src_layer is None:
                continue
            for tgt_layer, lineno, mod_name in import_targets:
                if LAYER_RANK[tgt_layer] > LAYER_RANK[src_layer]:
                    key = (rel, src_layer, tgt_layer)
                    if key not in up_allow and key not in seen_upward:
                        seen_upward.add(key)
                        errors.append(
                            f"Upward import violation: {rel}:{lineno} ({src_layer}, rank {LAYER_RANK[src_layer]}) "
                            f"imports '{mod_name}' ({tgt_layer}, rank {LAYER_RANK[tgt_layer]})"
                        )

    allowed_scc_sets = list(cyc_allow.keys())
    for scc in _find_sccs(file_edges):
        # Allow exact match or strict subset of an existing legacy SCC (shrinking only).
        if not any(scc <= allowed for allowed in allowed_scc_sets):
            members = ", ".join(sorted(scc))
            errors.append(f"New or expanded import cycle detected ({len(scc)} files): [{members}]")

    return (len(errors) == 0, errors)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate Python AST import layering and cycles.")
    parser.add_argument("--root", default=None, help="Repository root path (defaults to script parent)")
    args = parser.parse_args(argv)

    root = Path(args.root) if args.root else Path(__file__).resolve().parent.parent
    ok, errors = check_import_layering(root)
    if ok:
        print("Import-layering check passed.")
        return 0
    for err in errors:
        print(f"ERROR: {err}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
