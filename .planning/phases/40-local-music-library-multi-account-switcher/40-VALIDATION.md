---
phase: "40"
slug: "local-music-library-multi-account-switcher"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-13"
---

# Phase 40 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `pytest` (`asyncio_mode = "auto"`) + `coverage` (`fail_under = 95`); `vitest 5.1.0` + `@vitest/coverage-v8` (`95%` on `src/core/**`, `src/contracts/**`) |
| **Config file** | `pyproject.toml`, `vitest.config.ts` |
| **Quick run command** | `python -m pytest <target_test> -x` / `pnpm exec vitest run <target_test>` |
| **Full suite command** | `pnpm run typecheck; pnpm run lint; pnpm run codegen:check; python -m ruff check py_modules main.py; python -m mypy py_modules/core py_modules/contracts; pnpm run test:coverage; pnpm run build; pnpm run check:bundle` |
| **Estimated runtime** | ~30-60 seconds |

---

## Sampling Rate

- **After every task commit:** Run target `pytest` / `vitest` test file with `-x`
- **After every plan wave:** Run `typecheck`, `lint`, `codegen:check`, `ruff`, `mypy`
- **Before `/gsd-verify-work`:** Full suite + `build` + `check:bundle` + live Steam Machine CDP check (`scripts/cdp-tests/20-phase40-local-multi.mjs`) must be green
- **Max feedback latency:** 60 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 40-01-01 | 01 | 1 | LOCAL-01 | T-40-01 | Pure-stdlib ID3v2/v1 + FLAC parser caps embedded covers at 2 MB and handles corrupt files safely | unit | `python -m pytest tests/unit/test_local_metadata.py -x` | ❌ W0 | ⬜ pending |
| 40-01-02 | 01 | 1 | LOCAL-01 | T-40-02 | Multi-root scanner rejects symlinks resolving outside configured roots | unit | `python -m pytest tests/unit/test_local_scanner.py -x` | ❌ W0 | ⬜ pending |
| 40-02-01 | 02 | 1 | MULTI-01 | T-40-03 | `ProfileManager` writes tokens `0o600`, auto-migrates `tokens.json`, deduplicates by `user_id`, caps at 5 | unit | `python -m pytest tests/unit/test_profiles.py -x` | ❌ W0 | ⬜ pending |
| 40-02-02 | 02 | 1 | MULTI-01 | T-40-04 | SQLite v3 namespaces outbox/stats/offsets/bookmarks by `profile_id`; `privacy.py` & `backup.py` redact all tokens | unit | `python -m pytest tests/unit/test_storage_v3_profiles.py -x` | ❌ W0 | ⬜ pending |
| 40-03-01 | 03 | 2 | LOCAL-01 | T-40-05 | `LocalPlayerManager` strips `LD_LIBRARY_PATH`, respects `steamwebhelper`-safe allowlist, auto-pauses mutually | unit | `python -m pytest tests/unit/test_local_player.py -x` | ❌ W0 | ⬜ pending |
| 40-03-02 | 03 | 2 | MULTI-01 | T-40-06 | `oauth_server` `"add_account"` commits only after `/me`; `loginusers.vdf` 1:1 SteamID64 linking & auto-switch | unit | `python -m pytest tests/unit/test_multi_account_oauth.py -x` | ❌ W0 | ⬜ pending |
| 40-04-01 | 04 | 3 | LOCAL-01, MULTI-01 | T-40-07 | `RPC_SPECS` ↔ `rpcClient.ts` ↔ `main.Plugin` 1:1 contract alignment | contract | `pnpm run codegen:check; python -m pytest tests/contract/test_plugin_api.py -x` | ✅ (extend) | ⬜ pending |
| 40-05-01 | 05 | 4 | LOCAL-01 | — | `LocalMusicTab` empty state, `flow-children="horizontal"` pills, no-autofocus search, Like disabled toast | unit | `pnpm exec vitest run src/features/local/LocalMusicTab.test.tsx` | ❌ W0 | ⬜ pending |
| 40-05-02 | 05 | 4 | MULTI-01 | — | `AccountsCard`, Steam link picker, QAM dropdown, conditional `StorageDashboardCard` breakdown | unit | `pnpm exec vitest run src/features/settings/AccountsCard.test.tsx` | ❌ W0 | ⬜ pending |
| 40-06-01 | 06 | 5 | LOCAL-01, MULTI-01 | — | Isolated CDP verification with `/tmp` MP3/FLAC fixtures (cleaned up) & read-only multi-account check | cdp | `node scripts/build-cdp-bundle.mjs` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_local_metadata.py` — ID3v2/v1, FLAC, Xing/VBR/CBR, 2 MB cover cap stubs
- [ ] `tests/unit/test_local_scanner.py` — multi-root symlink escape & SQLite cache stubs
- [ ] `tests/unit/test_local_player.py` — decoder fallback, `LD_LIBRARY_PATH`, sink allowlist, mutual auto-pause stubs
- [ ] `tests/unit/test_profiles.py` — `0o600` atomic writes, `tokens.json` migration, max-5 cap stubs
- [ ] `tests/unit/test_storage_v3_profiles.py` — SQLite v3 migration, outbox namespacing, backup redaction stubs
- [ ] `tests/unit/test_multi_account_oauth.py` — `"add_account"` commit guard, Steam `loginusers.vdf` linking & auto-switch stubs
- [ ] `src/features/local/LocalMusicTab.test.tsx` — UI component tests
- [ ] `src/features/settings/AccountsCard.test.tsx` — Multi-account & Steam linking UI tests
- [ ] `scripts/cdp-tests/20-phase40-local-multi.mjs` — live Steam Machine CDP verification module

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real audio playback through PipeWire EQ & game-ducking | LOCAL-01 | Requires physical audio output on Steam Machine / Steam Deck | Play a local MP3/FLAC file in GamepadUI, confirm audible output, toggle EQ preset, adjust volume chord |
| Actual Steam user switch auto-switching Spotify profile | MULTI-01 | Requires switching SteamOS accounts interactively | Link 2 Steam accounts to 2 Spotify profiles, switch Steam user, verify Deckify switches profile & shows toast |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
