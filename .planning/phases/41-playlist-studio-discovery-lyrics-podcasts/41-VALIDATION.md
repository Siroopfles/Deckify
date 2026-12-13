---
phase: 41
slug: playlist-studio-discovery-lyrics-podcasts
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-12-13
---

# Phase 41 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Python Framework** | `pytest` + `pytest-asyncio` (`asyncio_mode = "auto"`) |
| **Python Config** | `pyproject.toml` (`fail_under = 95`, `ruff`, `mypy strict` on `py_modules.contracts.*` & `py_modules.core.*`) |
| **Python Quick Run** | `python -m pytest tests/unit tests/contract -q` |
| **TS Framework** | `vitest` 5.1.0 (`environment: "node"`) |
| **TS Config** | `vitest.config.ts` (95% threshold on `src/core/**` and `src/contracts/**`) |
| **TS Quick Run** | `pnpm exec vitest run` |
| **Build & Lint Gate** | `pnpm run codegen:check; pnpm run typecheck; pnpm run lint; pnpm run build; pnpm run check:bundle` |
| **CDP Suite Build** | `node scripts/build-cdp-bundle.mjs` |
| **Estimated runtime** | ~45 seconds (full unit + contract + typecheck) |

---

## Sampling Rate

- **After every task commit:** Run the targeted `pytest` or `vitest` test file for that task.
- **After every plan wave:** Run `python -m pytest tests/unit tests/contract -q; pnpm exec vitest run`.
- **Before `/gsd-verify-work`:** Full suite green + `codegen:check` + `typecheck` + `lint` + `build` + `check:bundle` + CDP bundle built.
- **Max feedback latency:** 60 seconds.

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 41-01-T1 | 01 | 1 | `LIB-01..05` | T-41-01 | Parameterized SQL (`?`) and `profile_id` isolation across all 4 new v4 tables | unit (Py) | `python -m pytest tests/unit/test_storage_v4.py -x` | ❌ W0 | ⬜ pending |
| 41-01-T2 | 01 | 1 | `LIB-01` | T-41-02 | Validated `playlist_id`/`undo_id`, ≤100-item batch delete, dead tracks unchecked by default, one-time SQLite undo restore | unit (Py) | `python -m pytest tests/unit/test_playlist_cleaner.py -x` | ❌ W0 | ⬜ pending |
| 41-02-T1 | 02 | 2 | `LIB-03` | T-41-03 | Constant `https://` ReccoBeats URL (`timeout=5`), gated by `audio_features_external_fallback` (default `False`), graceful 403 hide | unit (Py) | `python -m pytest tests/unit/test_audio_features.py -x` | ❌ W0 | ⬜ pending |
| 41-02-T2 | 02 | 2 | `LIB-04` | T-41-04 | 24h `profile_id` exclusion + oldest-first fallback; New Drops cursor pagination with 6h SQLite cache & `TokenBucketScheduler` priority | unit (Py) | `python -m pytest tests/unit/test_smart_shuffle_new_drops.py -x` | ❌ W0 | ⬜ pending |
| 41-02-T3 | 02 | 2 | `LIB-05` | T-41-05 | Zero-API regex chapter parsing (`MM:SS`, `H:MM:SS`) & NetEase `klyric`/`tlyric` extraction + `.lrc` cache round-trip | unit (Py) | `python -m pytest tests/unit/test_chapters_netease_lyrics.py -x` | ❌ W0 | ⬜ pending |
| 41-03-T1 | 03 | 3 | `LIB-01..05` | T-41-06 | Typed `RPC_SPECS` + `SettingsV2` + `codegen:check` + `test_plugin_api.py` parity | contract | `pnpm run codegen:check; python -m pytest tests/contract/test_plugin_api.py -x` | ✅ existing | ⬜ pending |
| 41-04-T1 | 04 | 4 | `LIB-01..05` | — | 9-locale i18n parity & `TranslationKey` completeness | unit (TS) | `pnpm exec vitest run src/i18n/i18n.test.ts` | ✅ existing | ⬜ pending |
| 41-04-T2 | 04 | 4 | `LIB-02` | T-41-07 | Client-side search/sort/filter, reset search on switch, preserve sort per session | unit (TS) | `pnpm exec vitest run src/features/library/TrackFilterSortBar.test.ts` | ❌ W0 | ⬜ pending |
| 41-06-T1 | 06 | 5 | `LIB-01..05` | T-41-09 | Live Steam Machine modular CDP suite (read-only on real library; `LIB-01` strictly on dedicated test playlist) | CDP e2e | `node scripts/build-cdp-bundle.mjs` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_storage_v4.py` — SQLite v3→v4 migration & CRUD for 4 new tables
- [ ] `tests/unit/test_playlist_cleaner.py` — `LIB-01` scan/clean/undo unit tests
- [ ] `tests/unit/test_audio_features.py` — `LIB-03` waterfall, ReccoBeats `href` parsing, Camelot mapping
- [ ] `tests/unit/test_smart_shuffle_new_drops.py` — `LIB-04` Smart Shuffle + New Drops pagination & caching
- [ ] `tests/unit/test_chapters_netease_lyrics.py` — `LIB-05` `klyric`/`tlyric` parsing & `.lrc` cache round-trip
- [ ] `src/features/library/TrackFilterSortBar.test.ts` — `LIB-02` sort/filter/session-memory logic
- [ ] `scripts/cdp-tests/21-phase41-studio.mjs` — `D-20` modular CDP verification suite

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| `LIB-01` real playlist mutation & Undo toast | `LIB-01` | Mutates Spotify playlist via live account (D-05 safety rule) | Create a dedicated test playlist (never a user playlist), add 1 duplicate track, open Cleaner, confirm removal, verify Undo toast restores it. |
| Controller focus & OSK on Steam Deck / TV | `LIB-02..05` | Physical D-pad / OSK feel in GamepadUI | Verify inline search does not autofocus OSK, `flow-children="horizontal"` rows navigate left/right, L2/R2 ±15s podcast skip unchanged. |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify commands
- [ ] Sampling rate continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all missing test files
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter once all Wave 0 tests exist

**Approval:** pending
