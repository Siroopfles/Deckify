#!/usr/bin/env python3
"""Per-layer file-size budget gate with shrinking legacy allowlist (TEST-09, D-07).

Production and test layers have separate explicit line budgets. Existing
god-files are pinned at their measured line count as a hard ceiling. The
allowlist may ONLY shrink (lower ceilings or removed entries); growing a
ceiling or adding a new file above budget fails the gate.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# Per-layer maximum line budgets (production and test layers kept separate).
LAYER_BUDGETS: dict[str, int] = {
    "py:main": 800,
    "py:contracts": 800,
    "py:core": 800,
    "py:domains": 800,
    "py:features": 800,
    "py:integrations": 800,
    "py:rpc": 800,
    "py:other": 400,
    "py:test": 800,
    "ts:contracts": 800,
    "ts:core": 800,
    "ts:app": 800,
    "ts:features": 800,
    "ts:shared": 800,
    "ts:i18n": 800,
    "ts:root": 600,
    "ts:test": 800,
}

# Measured baseline allowlist (2026-12-21, after 50-01/50-02/50-09).
# Every entry maps repo-relative POSIX path -> (ceiling_lines, motivation).
# Ratchet rule: ceilings may ONLY decrease; remove entries once <= layer budget.
ALLOWLIST: dict[str, tuple[int, str]] = {
    "py_modules/core/resilience.py": (1279, "Legacy py:core file above 800-line budget; shrink when touched."),
    "py_modules/core/config.py": (818, "Legacy py:core file above 800-line budget; shrink when touched."),
    "py_modules/core/settings_rpc.py": (803, "Legacy py:core file above 800-line budget; shrink when touched."),
    "py_modules/domains/playback/controls.py": (
        1031,
        "Legacy py:domains file above 800-line budget; shrink when touched.",
    ),
    "py_modules/domains/playback/volume.py": (
        872,
        "Legacy py:domains file above 800-line budget; shrink when touched.",
    ),
    "py_modules/domains/playback/local_player.py": (
        831,
        "Legacy py:domains file above 800-line budget; shrink when touched.",
    ),
    "py_modules/features/backup.py": (954, "Legacy py:features file above 800-line budget; shrink when touched."),
    "py_modules/features/equalizer.py": (930, "Legacy py:features file above 800-line budget; shrink when touched."),
    "py_modules/features/soundtrack.py": (831, "Legacy py:features file above 800-line budget; shrink when touched."),
    "py_modules/integrations/cdp/discovery.py": (
        1286,
        "Legacy py:integrations file above 800-line budget; shrink when touched.",
    ),
    "py_modules/integrations/cdp/player.py": (
        1035,
        "Legacy py:integrations file above 800-line budget; shrink when touched.",
    ),
    "py_modules/integrations/spotify/oauth_server.py": (
        979,
        "Legacy py:integrations file above 800-line budget; shrink when touched.",
    ),
    "tests/unit/test_domain_playback_audio_coverage_38.py": (
        2024,
        "Legacy py:test file above 800-line budget; shrink when touched.",
    ),
    "tests/e2e/test_e2e_requirements.py": (1939, "Legacy py:test file above 800-line budget; shrink when touched."),
    "tests/unit/test_discovery.py": (1600, "Legacy py:test file above 800-line budget; shrink when touched."),
    "tests/unit/test_domain_library_coverage_38.py": (
        1546,
        "Legacy py:test file above 800-line budget; shrink when touched.",
    ),
    "tests/unit/test_soundtrack.py": (1341, "Legacy py:test file above 800-line budget; shrink when touched."),
    "tests/unit/test_equalizer.py": (1084, "Legacy py:test file above 800-line budget; shrink when touched."),
    "tests/contract/test_plugin_api.py": (1015, "Legacy py:test file above 800-line budget; shrink when touched."),
    "tests/unit/test_core_coverage_38.py": (955, "Legacy py:test file above 800-line budget; shrink when touched."),
    "tests/unit/test_dock.py": (918, "Legacy py:test file above 800-line budget; shrink when touched."),
    "tests/integration/test_cdp_bridge.py": (844, "Legacy py:test file above 800-line budget; shrink when touched."),
    "tests/unit/test_phase25_radio_search.py": (818, "Legacy py:test file above 800-line budget; shrink when touched."),
    "src/app/overlay/DeckifyOverlay.tsx": (831, "Legacy ts:app file above 800-line budget; shrink when touched."),
    "src/contracts/settingsMeta.ts": (979, "Legacy ts:contracts file above 800-line budget; shrink when touched."),
    "src/contracts/types.ts": (829, "Legacy ts:contracts file above 800-line budget; shrink when touched."),
    "src/core/pluginRuntime.tsx": (945, "Legacy ts:core file above 800-line budget; shrink when touched."),
    "src/features/library/SearchTab.tsx": (1236, "Legacy ts:features file above 800-line budget; shrink when touched."),
    "src/features/settings/BackupManagerCard.tsx": (
        1063,
        "Legacy ts:features file above 800-line budget; shrink when touched.",
    ),
    "src/features/local/LocalMusicTab.tsx": (
        1005,
        "Legacy ts:features file above 800-line budget; shrink when touched.",
    ),
    "src/features/library/DiscoveryTab.tsx": (
        984,
        "Legacy ts:features file above 800-line budget; shrink when touched.",
    ),
    "src/features/library/PlaylistsTab.tsx": (
        953,
        "Legacy ts:features file above 800-line budget; shrink when touched.",
    ),
    "src/features/playback/DevicesTab.tsx": (
        890,
        "Legacy ts:features file above 800-line budget; shrink when touched.",
    ),
    "src/features/stats/StatsTab.tsx": (815, "Legacy ts:features file above 800-line budget; shrink when touched."),
    "src/features/library/PlaylistCleanerModal.tsx": (
        802,
        "Legacy ts:features file above 800-line budget; shrink when touched.",
    ),
    "src/features/settings/SettingsTab.test.tsx": (
        3246,
        "Legacy ts:test file above 800-line budget; shrink when touched.",
    ),
    "src/core/pluginRuntime.test.tsx": (1884, "Legacy ts:test file above 800-line budget; shrink when touched."),
    "src/features/library/SearchTab.test.tsx": (
        1457,
        "Legacy ts:test file above 800-line budget; shrink when touched.",
    ),
    "src/features/soundtracks/SoundtracksTab.test.tsx": (
        1448,
        "Legacy ts:test file above 800-line budget; shrink when touched.",
    ),
    "src/features/library/PlaylistsTab.test.tsx": (
        828,
        "Legacy ts:test file above 800-line budget; shrink when touched.",
    ),
    "src/app/overlay/DeckifyOverlay.test.tsx": (812, "Legacy ts:test file above 800-line budget; shrink when touched."),
}

SOURCE_SUFFIXES = frozenset({".py", ".ts", ".tsx", ".js", ".jsx"})


def classify_layer(rel_path: str) -> str | None:
    """Return the logical layer key for a repo-relative POSIX path, or None if ignored."""
    if rel_path == "main.py":
        return "py:main"
    if rel_path.startswith("py_modules/"):
        parts = rel_path.split("/")
        return f"py:{parts[1]}" if len(parts) > 2 else "py:other"
    if rel_path.startswith("src/"):
        parts = rel_path.split("/")
        name = parts[-1]
        if ".test." in name or ".spec." in name or "__tests__" in parts:
            return "ts:test"
        return f"ts:{parts[1]}" if len(parts) > 2 else "ts:root"
    if rel_path.startswith("tests/"):
        return "py:test"
    return None


def count_lines(path: Path) -> int:
    return len(path.read_text(encoding="utf-8", errors="replace").splitlines())


def iter_tracked_files(repo: Path) -> list[Path]:
    files: list[Path] = []
    main_py = repo / "main.py"
    if main_py.is_file():
        files.append(main_py)
    for base in ("py_modules", "src", "tests"):
        base_dir = repo / base
        if not base_dir.is_dir():
            continue
        for path in sorted(base_dir.rglob("*")):
            if not path.is_file() or path.suffix not in SOURCE_SUFFIXES:
                continue
            if "__pycache__" in path.parts:
                continue
            files.append(path)
    return files


def validate_allowlist_shrink(
    previous: dict[str, tuple[int, str]],
    current: dict[str, tuple[int, str]],
) -> list[str]:
    """Ensure allowlist entries never grow in ceiling and no new entries are added."""
    errors: list[str] = []
    for rel, (ceiling, reason) in current.items():
        if not reason or not reason.strip():
            errors.append(f"Allowlist entry '{rel}' is missing motivation")
        if rel not in previous:
            errors.append(f"Allowlist regression: new entry '{rel}' ({ceiling} lines) is not allowed")
        elif ceiling > previous[rel][0]:
            errors.append(f"Allowlist regression: '{rel}' ceiling grew from {previous[rel][0]} to {ceiling}")
    return errors


def check_file_sizes(
    root: Path | str,
    *,
    budgets: dict[str, int] | None = None,
    allowlist: dict[str, tuple[int, str]] | None = None,
) -> tuple[bool, list[str]]:
    """Validate all source and test files against per-layer budgets and shrinking allowlist."""
    repo = Path(root)
    active_budgets = LAYER_BUDGETS if budgets is None else budgets
    active_allow = ALLOWLIST if allowlist is None else allowlist
    errors: list[str] = []

    for rel, (ceiling, reason) in active_allow.items():
        if not isinstance(ceiling, int) or ceiling <= 0:
            errors.append(f"Invalid allowlist ceiling for '{rel}': {ceiling!r}")
        if not isinstance(reason, str) or not reason.strip():
            errors.append(f"Allowlist entry '{rel}' must include a non-empty motivation")

    for path in iter_tracked_files(repo):
        rel = path.relative_to(repo).as_posix()
        layer = classify_layer(rel)
        if layer is None:
            continue
        budget = active_budgets.get(layer, 800)
        lines = count_lines(path)
        entry = active_allow.get(rel)
        if entry is not None:
            ceiling = entry[0]
            if lines > ceiling:
                errors.append(
                    f"File size grew above allowlist ceiling: {rel} ({layer}) has {lines} lines > ceiling {ceiling}"
                )
        elif lines > budget:
            errors.append(f"File size exceeds layer budget: {rel} ({layer}) has {lines} lines > budget {budget}")

    return (len(errors) == 0, errors)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate per-layer file-size budgets.")
    parser.add_argument("--root", default=None, help="Repository root path (defaults to script parent)")
    args = parser.parse_args(argv)

    root = Path(args.root) if args.root else Path(__file__).resolve().parent.parent
    ok, errors = check_file_sizes(root)
    if ok:
        print("File-size budget check passed.")
        return 0
    for err in errors:
        print(f"ERROR: {err}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
