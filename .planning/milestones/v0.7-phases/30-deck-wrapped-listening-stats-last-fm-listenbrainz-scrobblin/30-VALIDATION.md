---
phase: "30"
slug: "deck-wrapped-listening-stats-last-fm-listenbrainz-scrobblin"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-02"
---

# Phase 30 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Python `unittest` (stdlib) + Vitest `5.1.0` |
| **Config file** | `package.json` (Vitest) / `tests/` (unittest) |
| **Quick run command** | `py -3 -m unittest tests/test_stats.py tests/test_backup.py` |
| **Full suite command** | `py -3 -m unittest discover -s tests -p "test_*.py" && pnpm test -- --run && pnpm run typecheck && pnpm run lint` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run quick run command for modified module (`py -3 -m unittest tests/test_stats.py tests/test_backup.py` or `pnpm test -- --run <test_file>`)
- **After every plan wave:** Run `py -3 -m unittest discover -s tests -p "test_*.py" && pnpm test -- --run && pnpm run typecheck && pnpm run lint`
- **Before `/gsd-verify-work`:** Full suite must be green + live Steam Machine verification (`scripts/steam-machine-test.ps1 -Build` + CDP suite)
- **Max feedback latency:** 20 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 30-01-01 | 01 | 1 | STATS-01 | — | Monotonic wall-clock tracking, seek immunity, 60s clamp, music/podcast separation, game pairing | unit | `py -3 -m unittest tests/test_stats.py` | ✅ | ✅ green |
| 30-01-02 | 01 | 1 | STATS-02 | T-30-01, T-30-02, T-30-03 | `0o600` backup files, regex+realpath traversal guard, strict secret redaction, sanitizer clamping | unit | `py -3 -m unittest tests/test_backup.py` | ✅ | ✅ green |
| 30-02-01 | 02 | 2 | STATS-01 | — | `StatsTab.tsx` Week/Month/All Time pills, separated Music/Podcasts, SteamOS / No Game, Reset modal (Cancel focus) | unit | `pnpm test -- --run src/components/tabs/StatsTab.test.tsx` | ✅ | ✅ green |
| 30-02-02 | 02 | 2 | STATS-01 | — | `Sidebar.tsx` includes `"Deck Wrapped"` (`"stats"`) under Library | unit | `pnpm test -- --run src/components/common/Sidebar.test.tsx` | ✅ | ✅ green |
| 30-03-01 | 03 | 2 | STATS-02 | — | `BackupManagerCard` / `SettingsTab` Create, Restore (Replace vs Merge, Cancel focus), Delete, `stats_tracking_enabled` toggle | unit | `pnpm test -- --run src/components/tabs/SettingsTab.test.tsx` | ✅ | ✅ green |
| 30-03-02 | 03 | 3 | STATS-01, STATS-02 | — | Live Steam Machine GamepadUI verification (tabs D-pad focus + Deck Wrapped & Backup Manager UI/RPCs) | CDP E2E | `node scripts/build-cdp-bundle.mjs` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `tests/test_stats.py` — `STATS-01` backend monotonic tracking, daily bucketing, game pairings, opt-out, reset
- [x] `tests/test_backup.py` — `STATS-02` export secret redaction, path traversal guard, Replace/Merge restore, sanitizers, `offline_storage_path` fallback
- [x] `src/components/tabs/StatsTab.test.tsx` — `STATS-01` UI rendering, time-window filters, interactive callbacks, reset confirmation modal
- [x] `scripts/cdp-tests/11-stats-and-backup.mjs` — live Steam Machine CDP verification module for Deck Wrapped & Backup Manager

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Visual polish of Deck Wrapped & Backup Manager on 10-foot TV / Steam Deck screen | STATS-01, STATS-02 | Visual layout & controller feel | Open Deckify in SteamOS GamepadUI, navigate to Library → Deck Wrapped and Settings → Profile Backup, verify D-pad navigation and Cancel-initial-focus on confirmation modals |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 20s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** verified (2026-12-02)
