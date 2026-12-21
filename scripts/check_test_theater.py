#!/usr/bin/env python3
"""Static AST/grep gate blocking new test theater (TEST-04, TEST-06, TEST-07, TEST-10, TEST-12, TEST-13).

Enforces seven checks:
  1. pragma-reason: ``pragma: no cover`` / ``v8 ignore`` must carry ``-- <reason>`` on the same line.
  2. react-mock: manual ``vi.mock("react", ...)`` in test files is forbidden (D-03).
  3. cross-test-import & sys-modules: no ``from test_* import`` / ``import test_*`` and no
     ``sys.modules`` mutations outside ``tests/conftest.py`` (TEST-12).
  4. console-log: no ``console.log(...)`` calls in test files (TEST-13).
  5. private-patch: no ``patch`` / ``patch.object`` on ``._private`` attributes without ``-- <reason>`` (TEST-07).
  6. no-assert: every Python ``test_*`` function must contain at least one assertion (AST, TEST-04/06).
  7. real-sleeps (``--check-sleeps``): no non-zero ``time.sleep`` / ``asyncio.sleep`` in tests (TEST-10).

Existing debt lives in shrinking-only allowlists below, each mapped in
``.planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-THEATER-MAPPING.md``.
New violations fail immediately with non-zero exit code.
"""

from __future__ import annotations

import argparse
import ast
import re
import sys
from pathlib import Path

PRAGMA_PY_RE = re.compile(r"pragma:\s*no\s*cover")
PRAGMA_PY_REASON_RE = re.compile(r"pragma:\s*no\s*cover\s*--\s*\S+")
PRAGMA_TS_RE = re.compile(r"v8\s+ignore\b")
PRAGMA_TS_REASON_RE = re.compile(r"v8\s+ignore\b.*--\s*\S+")
REACT_MOCK_RE = re.compile(r"""vi\.mock\s*\(\s*["']react["']""")
CROSS_TEST_IMPORT_RE = re.compile(r"^\s*(?:from\s+test_\w+\s+import|import\s+test_\w+)")
CONSOLE_LOG_RE = re.compile(r"\bconsole\.log\s*\(")
PRIVATE_PATCH_RE = re.compile(
    r"""\bpatch(?:\.object)?\s*\([^)]*["'][^"']*\._[A-Za-z0-9_]+|patch\.object\([^,]+,\s*["']_[A-Za-z0-9_]+"""
)
SLEEP_RE = re.compile(r"\b(?:time\.sleep|asyncio\.sleep)\s*\(([^)]*)\)")

# ---------------------------------------------------------------------------
# Shrinking-only allowlists (T-50-04)
# See .planning/phases/50-testsuite-herbouw-ci-gates-docs-site-sync/50-THEATER-MAPPING.md
# ---------------------------------------------------------------------------

# Check 1: pragma: no cover / v8 ignore without `-- <reason>` (plans 50-06, 50-07, 50-08)
ALLOWLIST_PRAGMA: dict[str, int] = {
    "main.py": 1,  # plan 50-07
    "py_modules/core/config.py": 2,  # plan 50-08
    "py_modules/domains/audio/lifecycle.py": 1,  # plan 50-08
    "py_modules/features/wol.py": 1,  # plan 50-06
}

# Check 2: manual vi.mock("react", ...) (plans 50-09, 50-10, 50-11)
ALLOWLIST_REACT_MOCK: dict[str, int] = {
    "src/app/modal/DeckifyExpandedModal.tabs.test.tsx": 1,  # plan 50-09
    "src/app/modal/DeckifyExpandedModal.test.tsx": 1,  # plan 50-09
    "src/app/modal/TvLayoutTransition.test.tsx": 1,  # plan 50-09
    "src/app/overlay/DeckifyOverlay.test.tsx": 1,  # plan 50-09
    "src/app/overlay/DeckifyOverlayWrapper.test.tsx": 1,  # plan 50-09
    "src/app/overlay/PocketModeOverlay.test.tsx": 1,  # plan 50-09
    "src/app/overlay/SilentBanner.test.tsx": 1,  # plan 50-09
    "src/app/qam/QuickAccessMenu.test.tsx": 1,  # plan 50-09
    "src/app/tv/TvSplitView.test.tsx": 1,  # plan 50-09
    "src/core/pluginRuntime.test.tsx": 1,  # plan 50-09
    "src/core/rpcClient.test.ts": 1,  # plan 50-09
    "src/core/steamMenu.test.ts": 1,  # plan 50-09
    "src/core/steamMenu.test.tsx": 1,  # plan 50-09
    "src/core/stores/storeFactory.test.ts": 1,  # plan 50-09
    "src/core/stores/stores.test.ts": 1,  # plan 50-09
    "src/core/themeBus.test.ts": 1,  # plan 50-09
    "src/features/library/AlbumsTab.test.tsx": 1,  # plan 50-10
    "src/features/library/ArtistsTab.test.tsx": 1,  # plan 50-10
    "src/features/library/DiscoveryTab.test.tsx": 1,  # plan 50-10
    "src/features/library/PlaylistCleanerModal.test.tsx": 1,  # plan 50-10
    "src/features/library/PlaylistPickerModal.test.tsx": 1,  # plan 50-10
    "src/features/library/PlaylistsTab.test.tsx": 1,  # plan 50-10
    "src/features/library/PodcastsTab.test.tsx": 1,  # plan 50-10
    "src/features/library/SearchTab.test.tsx": 1,  # plan 50-10
    "src/features/library/TrackFilterSortBar.test.ts": 1,  # plan 50-10
    "src/features/local/LocalMusicTab.test.tsx": 1,  # plan 50-10
    "src/features/onboarding/OnboardingWizardModal.test.tsx": 1,  # plan 50-10
    "src/features/playback/DevicesTab.test.tsx": 1,  # plan 50-10
    "src/features/playback/LyricsTab.test.tsx": 1,  # plan 50-10
    "src/features/playback/NowPlayingTab.test.tsx": 1,  # plan 50-10
    "src/features/playback/QueueTab.test.tsx": 1,  # plan 50-10
    "src/features/settings/AccountsCard.test.tsx": 1,  # plan 50-11
    "src/features/settings/ChordBindingsCard.test.tsx": 1,  # plan 50-11
    "src/features/settings/LatencyCalibrationModal.test.tsx": 1,  # plan 50-11
    "src/features/settings/SettingsTab.test.tsx": 1,  # plan 50-11
    "src/features/soundtracks/GameEqModal.test.tsx": 1,  # plan 50-10
    "src/features/soundtracks/SoundtracksTab.test.tsx": 1,  # plan 50-10
    "src/features/stats/StatsTab.test.tsx": 1,  # plan 50-10
    "src/i18n/i18n.test.ts": 1,  # plan 50-09
    "src/i18n/index.test.ts": 1,  # plan 50-09
    "src/phase49AppFeaturesHigh.test.ts": 1,  # plan 50-09
    "src/phase49CoreSharedHigh.test.ts": 1,  # plan 50-09
    "src/phase49Critical.test.ts": 1,  # plan 50-09
    "src/phase49FrontendMedium.test.ts": 1,  # plan 50-09
    "src/phase49Low.test.ts": 1,  # plan 50-09
    "src/shared/components/CollectionActionModal.test.tsx": 1,  # plan 50-09
    "src/shared/components/DeckifyErrorBoundary.test.tsx": 1,  # plan 50-09
    "src/shared/components/DeckifyImage.test.ts": 1,  # plan 50-09
    "src/shared/components/InteractiveRow.test.tsx": 1,  # plan 50-09
    "src/shared/components/JamQrModal.test.tsx": 1,  # plan 50-09
    "src/shared/components/Sidebar.test.tsx": 1,  # plan 50-09
    "src/shared/components/TrackActionModal.test.tsx": 1,  # plan 50-09
    "src/shared/components/VirtualList.test.tsx": 1,  # plan 50-09
    "src/shared/hooks/usePlaybackClock.test.ts": 1,  # plan 50-09
    "src/shared/utils/accentTheme.test.ts": 1,  # plan 50-09
    "tests/unit/featureKillSwitches.test.tsx": 1,  # plan 50-09
}

# Check 3: sys.modules mutations outside tests/conftest.py (plans 50-04, 50-05)
ALLOWLIST_SYS_MODULES: dict[str, int] = {
    "tests/e2e/test_e2e_requirements.py": 1,  # plan 50-04
    "tests/integration/test_spotify.py": 1,  # plan 50-05 / 50-07
    "tests/unit/test_app_context.py": 1,  # plan 50-05
    "tests/unit/test_backup.py": 1,  # plan 50-05
    "tests/unit/test_connect_hub.py": 1,  # plan 50-05
    "tests/unit/test_core_coverage_38.py": 1,  # plan 50-05
    "tests/unit/test_discovery.py": 1,  # plan 50-05
    "tests/unit/test_domain_playback_audio_coverage_38.py": 1,  # plan 50-05
    "tests/unit/test_lyrics_2.py": 1,  # plan 50-05
    "tests/unit/test_pinned_playlists.py": 1,  # plan 50-05
    "tests/unit/test_py_modules.py": 1,  # plan 50-05
    "tests/unit/test_rate_limiter_scheduler.py": 1,  # plan 50-05
    "tests/unit/test_soundtrack.py": 1,  # plan 50-05
    "tests/unit/test_stats.py": 1,  # plan 50-05
    "tests/unit/test_token_refresh.py": 1,  # plan 50-05
    "tests/unit/test_vdf_parser.py": 1,  # plan 50-05
    "tests/unit/test_volume.py": 1,  # plan 50-05
}

# Check 4: console.log in test files (plan 50-04)
ALLOWLIST_CONSOLE_LOG: dict[str, int] = {
    "src/core/fuzz.test.ts": 1,  # plan 50-04
}

# Check 5: patch / patch.object on ._private without `-- <reason>` (plans 50-04..50-08)
ALLOWLIST_PRIVATE_PATCH: dict[str, int] = {
    "tests/contract/test_chord_settings.py": 4,  # plan 50-08
    "tests/contract/test_plugin_api.py": 14,  # plan 50-08
    "tests/e2e/test_e2e_requirements.py": 34,  # plan 50-04
    "tests/integration/test_cdp_bridge.py": 4,  # plan 50-07
    "tests/integration/test_input_watch.py": 10,  # plan 50-07
    "tests/integration/test_mpris.py": 3,  # plan 50-07
    "tests/integration/test_oauth_socket_e2e.py": 2,  # plan 50-07
    "tests/integration/test_spotify.py": 5,  # plan 50-07
    "tests/unit/test_audio_features.py": 10,  # plan 50-08
    "tests/unit/test_cache_bounds.py": 2,  # plan 50-08
    "tests/unit/test_cdp_browse_dom_fallback.py": 4,  # plan 50-07
    "tests/unit/test_century_coverage.py": 8,  # plan 50-05
    "tests/unit/test_chapters_netease_lyrics.py": 1,  # plan 50-07
    "tests/unit/test_connect_hub.py": 7,  # plan 50-08
    "tests/unit/test_core_coverage_38.py": 5,  # plan 50-05 / 50-08
    "tests/unit/test_crossfade.py": 3,  # plan 50-08
    "tests/unit/test_device_and_engine.py": 8,  # plan 50-08
    "tests/unit/test_device_name.py": 3,  # plan 50-08
    "tests/unit/test_discovery.py": 45,  # plan 50-08
    "tests/unit/test_dock.py": 30,  # plan 50-06
    "tests/unit/test_domain_library_coverage_38.py": 163,  # plan 50-05 / 50-08
    "tests/unit/test_domain_playback_audio_coverage_38.py": 153,  # plan 50-05 / 50-08
    "tests/unit/test_eco.py": 4,  # plan 50-06
    "tests/unit/test_equalizer.py": 57,  # plan 50-06
    "tests/unit/test_features.py": 12,  # plan 50-05 / 50-06
    "tests/unit/test_final_coverage.py": 8,  # plan 50-07
    "tests/unit/test_ha_emitter.py": 2,  # plan 50-06
    "tests/unit/test_images.py": 2,  # plan 50-07
    "tests/unit/test_local_player.py": 4,  # plan 50-08
    "tests/unit/test_lyrics_2.py": 11,  # plan 50-07
    "tests/unit/test_multi_account_oauth.py": 22,  # plan 50-07
    "tests/unit/test_offline_downloads.py": 2,  # plan 50-08
    "tests/unit/test_offline_outbox.py": 2,  # plan 50-08
    "tests/unit/test_phase13.py": 3,  # plan 50-08
    "tests/unit/test_phase25_radio_search.py": 17,  # plan 50-08
    "tests/unit/test_phase49_backend_high.py": 7,  # plan 50-08
    "tests/unit/test_phase49_core_int_medium.py": 3,  # plan 50-08
    "tests/unit/test_phase49_critical_backend.py": 3,  # plan 50-08
    "tests/unit/test_phase49_dom_feat_medium.py": 7,  # plan 50-08
    "tests/unit/test_pinned_playlists.py": 2,  # plan 50-08
    "tests/unit/test_playback_fsm.py": 1,  # plan 50-08
    "tests/unit/test_playlist_cleaner.py": 14,  # plan 50-08
    "tests/unit/test_playlist_management.py": 11,  # plan 50-08
    "tests/unit/test_plugin_advanced.py": 3,  # plan 50-07
    "tests/unit/test_plugin_corner_cases.py": 3,  # plan 50-07
    "tests/unit/test_plugin_error_matrix.py": 3,  # plan 50-07
    "tests/unit/test_plugin_full_coverage.py": 7,  # plan 50-07
    "tests/unit/test_plugin_lifecycle.py": 26,  # plan 50-07
    "tests/unit/test_pocket_mode.py": 1,  # plan 50-06
    "tests/unit/test_podcast_suite.py": 10,  # plan 50-08
    "tests/unit/test_privacy_reset.py": 2,  # plan 50-08
    "tests/unit/test_py_modules.py": 19,  # plan 50-07
    "tests/unit/test_queue_studio.py": 14,  # plan 50-08
    "tests/unit/test_radio_waterfall.py": 4,  # plan 50-08
    "tests/unit/test_rate_limiter_scheduler.py": 3,  # plan 50-07
    "tests/unit/test_resilience.py": 2,  # plan 50-08
    "tests/unit/test_security_hardening.py": 6,  # plan 50-08
    "tests/unit/test_settings_v2_migration.py": 4,  # plan 50-08
    "tests/unit/test_smart_shuffle_new_drops.py": 3,  # plan 50-08
    "tests/unit/test_soundtrack.py": 20,  # plan 50-06
    "tests/unit/test_spectrum.py": 4,  # plan 50-06
    "tests/unit/test_storage_dashboard.py": 4,  # plan 50-06
    "tests/unit/test_token_refresh.py": 2,  # plan 50-07
    "tests/unit/test_travel_mode.py": 2,  # plan 50-06
    "tests/unit/test_vdf_parser.py": 7,  # plan 50-07
    "tests/unit/test_voice_search.py": 1,  # plan 50-06
    "tests/unit/test_volume.py": 9,  # plan 50-08
    "tests/unit/test_wol.py": 1,  # plan 50-06
}

# Check 6: Python test functions without assert/raises (plan 50-05)
ALLOWLIST_NO_ASSERT: dict[str, set[str]] = {
    "tests/unit/test_core_coverage_38.py": {"test_wait_process_no_wait_fn"},
    "tests/unit/test_device_and_engine.py": {"test_suspend_resume_monitor_loop_busctl_missing"},
    "tests/unit/test_images.py": {"test_spotify_cdn_domains", "test_steam_cdn_domains_are_allowed"},
    "tests/unit/test_py_modules.py": {"test_validate_image_url_accepts_valid_hosts"},
    "tests/unit/test_supervisor.py": {"test_spawn_supervised_resolves_through_subsystem_plugin"},
    "tests/unit/test_voice_search_service.py": {"test_recorder_safe_unlink_ignores_missing"},
}

# Check 7: non-zero time.sleep / asyncio.sleep in tests (plans 50-04, 50-06, 50-07, 50-08)
ALLOWLIST_SLEEPS: dict[str, int] = {
    "tests/e2e/test_e2e_requirements.py": 6,  # plan 50-04
    "tests/integration/test_chaos_resilience.py": 1,  # plan 50-08
    "tests/integration/test_mpris.py": 2,  # plan 50-07
    "tests/integration/test_spotify.py": 1,  # plan 50-07
    "tests/unit/test_core_coverage_38.py": 8,  # plan 50-08
    "tests/unit/test_cutscene_detector.py": 1,  # plan 50-06
    "tests/unit/test_device_and_engine.py": 2,  # plan 50-08
    "tests/unit/test_dock.py": 1,  # plan 50-06
    "tests/unit/test_equalizer.py": 8,  # plan 50-06
    "tests/unit/test_features.py": 3,  # plan 50-06
    "tests/unit/test_final_coverage.py": 2,  # plan 50-07
    "tests/unit/test_ha_emitter.py": 1,  # plan 50-06
    "tests/unit/test_multi_account_oauth.py": 3,  # plan 50-07
    "tests/unit/test_phase49_core_int_medium.py": 1,  # plan 50-08
    "tests/unit/test_phase49_features_high.py": 2,  # plan 50-06
    "tests/unit/test_py_modules.py": 1,  # plan 50-07
    "tests/unit/test_rate_limiter_scheduler.py": 3,  # plan 50-07
    "tests/unit/test_resilience.py": 4,  # plan 50-08
    "tests/unit/test_security_hardening.py": 1,  # plan 50-08
    "tests/unit/test_soundtrack.py": 2,  # plan 50-06
    "tests/unit/test_spectrum.py": 5,  # plan 50-06
    "tests/unit/test_supervisor.py": 2,  # plan 50-08
    "tests/unit/test_task_supervisor.py": 7,  # plan 50-08
    "tests/unit/test_voice_search.py": 2,  # plan 50-06
    "tests/unit/test_voice_search_service.py": 4,  # plan 50-06
    "tests/unit/test_volume.py": 2,  # plan 50-08
}


def _rel(path: Path, root: Path) -> str:
    return path.relative_to(root).as_posix()


def _iter_ts_test_files(root: Path) -> list[Path]:
    found: set[Path] = set()
    for base in (root / "src", root / "tests"):
        if base.is_dir():
            for p in base.rglob("*.test.*"):
                if p.is_file() and p.suffix in {".ts", ".tsx", ".js", ".jsx"}:
                    found.add(p)
    return sorted(found)


def _iter_py_test_files(root: Path) -> list[Path]:
    tests_dir = root / "tests"
    if not tests_dir.is_dir():
        return []
    return sorted(p for p in tests_dir.rglob("*.py") if p.is_file())


def _function_has_assert(node: ast.FunctionDef | ast.AsyncFunctionDef) -> bool:
    for child in ast.walk(node):
        if isinstance(child, ast.Assert):
            return True
        if isinstance(child, ast.Call):
            func = child.func
            if isinstance(func, ast.Attribute) and (
                func.attr.startswith("assert") or func.attr in {"raises", "fail"}
            ):
                return True
            if isinstance(func, ast.Name) and func.id in {"pytest_raises", "raises"}:
                return True
    return False


def check_pragmas(root: Path, allowlist: dict[str, int]) -> list[str]:
    counts: dict[str, int] = {}
    py_targets: list[Path] = []
    if (root / "py_modules").is_dir():
        py_targets.extend(sorted((root / "py_modules").rglob("*.py")))
    if (root / "main.py").is_file():
        py_targets.append(root / "main.py")
    for p in py_targets:
        cnt = sum(
            1
            for line in p.read_text(encoding="utf-8", errors="replace").splitlines()
            if PRAGMA_PY_RE.search(line) and not PRAGMA_PY_REASON_RE.search(line)
        )
        if cnt:
            counts[_rel(p, root)] = cnt

    if (root / "src").is_dir():
        for p in sorted((root / "src").rglob("*.ts*")):
            if not p.is_file():
                continue
            cnt = sum(
                1
                for line in p.read_text(encoding="utf-8", errors="replace").splitlines()
                if PRAGMA_TS_RE.search(line) and not PRAGMA_TS_REASON_RE.search(line)
            )
            if cnt:
                counts[_rel(p, root)] = cnt

    errors: list[str] = []
    for rel, cnt in sorted(counts.items()):
        allowed = allowlist.get(rel, 0)
        if cnt > allowed:
            errors.append(
                f"[pragma-reason] {rel}: {cnt} pragma(s) without '-- <reason>' (allowed: {allowed})"
            )
    return errors


def check_react_mocks(root: Path, allowlist: dict[str, int]) -> list[str]:
    errors: list[str] = []
    for p in _iter_ts_test_files(root):
        rel = _rel(p, root)
        cnt = sum(
            1
            for line in p.read_text(encoding="utf-8", errors="replace").splitlines()
            if REACT_MOCK_RE.search(line)
        )
        allowed = allowlist.get(rel, 0)
        if cnt > allowed:
            errors.append(
                f"[react-mock] {rel}: {cnt} manual react mock(s) (allowed: {allowed})"
            )
    return errors


def check_cross_imports_and_sys_modules(root: Path, allowlist_sys: dict[str, int]) -> list[str]:
    errors: list[str] = []
    for p in _iter_py_test_files(root):
        if p.name == "conftest.py":
            continue
        rel = _rel(p, root)
        text = p.read_text(encoding="utf-8", errors="replace")
        for i, line in enumerate(text.splitlines(), 1):
            if CROSS_TEST_IMPORT_RE.match(line):
                errors.append(f"[cross-test-import] {rel}:{i}: {line.strip()}")

        try:
            tree = ast.parse(text, filename=rel)
        except SyntaxError:
            continue
        cnt = 0
        for node in ast.walk(tree):
            if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Attribute):
                if (
                    isinstance(node.value.value, ast.Name)
                    and node.value.value.id == "sys"
                    and node.value.attr == "modules"
                    and isinstance(node.ctx, ast.Store)
                ):
                    cnt += 1
            elif isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
                if (
                    isinstance(node.func.value, ast.Attribute)
                    and isinstance(node.func.value.value, ast.Name)
                    and node.func.value.value.id == "sys"
                    and node.func.value.attr == "modules"
                    and node.func.attr in {"setdefault", "pop", "update"}
                ):
                    cnt += 1
        allowed = allowlist_sys.get(rel, 0)
        if cnt > allowed:
            errors.append(
                f"[sys-modules] {rel}: {cnt} sys.modules mutation(s) outside conftest.py (allowed: {allowed})"
            )
    return errors


def check_console_logs(root: Path, allowlist: dict[str, int]) -> list[str]:
    errors: list[str] = []
    for p in _iter_ts_test_files(root):
        rel = _rel(p, root)
        cnt = sum(
            1
            for line in p.read_text(encoding="utf-8", errors="replace").splitlines()
            if CONSOLE_LOG_RE.search(line)
        )
        allowed = allowlist.get(rel, 0)
        if cnt > allowed:
            errors.append(
                f"[console-log] {rel}: {cnt} console.log() call(s) in test file (allowed: {allowed})"
            )
    return errors


def check_private_patches(root: Path, allowlist: dict[str, int]) -> list[str]:
    errors: list[str] = []
    for p in _iter_py_test_files(root):
        rel = _rel(p, root)
        cnt = sum(
            1
            for line in p.read_text(encoding="utf-8", errors="replace").splitlines()
            if PRIVATE_PATCH_RE.search(line) and "--" not in line
        )
        allowed = allowlist.get(rel, 0)
        if cnt > allowed:
            errors.append(
                f"[private-patch] {rel}: {cnt} private ._ patch(es) without '-- <reason>' (allowed: {allowed})"
            )
    return errors


def check_no_assert(root: Path, allowlist: dict[str, set[str]]) -> list[str]:
    errors: list[str] = []
    for p in _iter_py_test_files(root):
        rel = _rel(p, root)
        text = p.read_text(encoding="utf-8", errors="replace")
        try:
            tree = ast.parse(text, filename=rel)
        except SyntaxError:
            continue
        allowed = allowlist.get(rel, set())
        for node in ast.walk(tree):
            if (
                isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
                and node.name.startswith("test_")
                and not _function_has_assert(node)
                and node.name not in allowed
            ):
                errors.append(
                    f"[no-assert] {rel}:{node.lineno}: test function '{node.name}' has no assertion"
                )
    return errors


def check_sleeps(root: Path, allowlist: dict[str, int]) -> list[str]:
    errors: list[str] = []
    for p in _iter_py_test_files(root):
        rel = _rel(p, root)
        cnt = 0
        for line in p.read_text(encoding="utf-8", errors="replace").splitlines():
            m = SLEEP_RE.search(line)
            if m and m.group(1).strip() not in {"0", "0.0"}:
                cnt += 1
        allowed = allowlist.get(rel, 0)
        if cnt > allowed:
            errors.append(
                f"[real-sleep] {rel}: {cnt} non-zero sleep call(s) (allowed: {allowed})"
            )
    return errors


def run_checks(
    root: Path,
    *,
    only_sleeps: bool = False,
    use_allowlist: bool = True,
) -> list[str]:
    if only_sleeps:
        return check_sleeps(root, ALLOWLIST_SLEEPS if use_allowlist else {})
    errors: list[str] = []
    errors.extend(check_pragmas(root, ALLOWLIST_PRAGMA if use_allowlist else {}))
    errors.extend(check_react_mocks(root, ALLOWLIST_REACT_MOCK if use_allowlist else {}))
    errors.extend(
        check_cross_imports_and_sys_modules(root, ALLOWLIST_SYS_MODULES if use_allowlist else {})
    )
    errors.extend(check_console_logs(root, ALLOWLIST_CONSOLE_LOG if use_allowlist else {}))
    errors.extend(check_private_patches(root, ALLOWLIST_PRIVATE_PATCH if use_allowlist else {}))
    errors.extend(check_no_assert(root, ALLOWLIST_NO_ASSERT if use_allowlist else {}))
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Deckify test-theater AST/grep gate.")
    parser.add_argument("--root", default=None, help="Repository root path")
    parser.add_argument(
        "--check-sleeps",
        action="store_true",
        help="Run the real-sleep gate (TEST-10) against the shrinking sleep allowlist",
    )
    parser.add_argument(
        "--no-allowlist",
        action="store_true",
        help="Disable allowlists (strict zero-debt mode, useful for fixtures)",
    )
    args = parser.parse_args(argv)

    root = Path(args.root).resolve() if args.root else Path(__file__).resolve().parent.parent
    errors = run_checks(
        root,
        only_sleeps=args.check_sleeps,
        use_allowlist=not args.no_allowlist,
    )
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    label = "sleep gate" if args.check_sleeps else "theater gate (6 checks)"
    print(f"Test {label} PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
