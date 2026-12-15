---
phase: 41-playlist-studio-discovery-lyrics-podcasts
plan: 03
status: complete
subsystem: contracts-rpc-i18n
tags: [contracts, codegen, rpc, settings-v2, i18n, locales]
dependency_graph:
  requires:
    - sqlite-schema-v4
    - playlist-cleaner-backend
    - smart-shuffle-backend
    - audio-features-waterfall
    - new-drops-incremental-scanner
    - podcast-description-forwarding
    - netease-klyric-tlyric-cache
  provides:
    - phase-41-rpc-specs
    - phase-41-settings-v2
    - phase-41-ts-codegen-contracts
    - phase-41-plugin-rpc-delegates
    - phase-41-rpc-client-wrappers
    - phase-41-9-locale-i18n-keys
  affects:
    - py_modules/contracts/rpc.py
    - py_modules/contracts/settings.py
    - py_modules/contracts/library.py
    - py_modules/contracts/playback.py
    - main.py
    - src/core/rpcClient.ts
    - src/i18n/locales/*.ts
requirements:
  - LIB-01
  - LIB-02
  - LIB-03
  - LIB-04
  - LIB-05
tech_stack:
  added: []
  patterns:
    - declarative-rpc-specs-with-1to1-plugin-and-ts-parity
    - defensive-rpc-safe-delegation
    - 9-locale-translation-key-parity
files_modified:
  - py_modules/contracts/rpc.py
  - py_modules/contracts/settings.py
  - py_modules/contracts/library.py
  - py_modules/contracts/playback.py
  - contracts/library.schema.json
  - contracts/playback.schema.json
  - contracts/settings.schema.json
  - src/contracts/rpc.ts
  - src/contracts/settingsMeta.ts
  - src/contracts/validators.ts
  - main.py
  - src/core/rpcClient.ts
  - tests/contract/test_plugin_api.py
  - src/i18n/locales/en.ts
  - src/i18n/locales/nl.ts
  - src/i18n/locales/de.ts
  - src/i18n/locales/fr.ts
  - src/i18n/locales/es.ts
  - src/i18n/locales/ja.ts
  - src/i18n/locales/zh-CN.ts
  - src/i18n/locales/ko.ts
  - src/i18n/locales/pt-BR.ts
decisions:
  - "Placed all 5 Phase 41 SettingsV2 fields (lyrics_karaoke_enabled, lyrics_translation_enabled, audio_features_badges_enabled, audio_features_key_format, audio_features_external_fallback) in OverlaySettings to align with AppearanceHudCategory."
  - "Committed Task 1 (contracts + codegen) and Task 2 (main.Plugin + rpcClient.ts + contract tests) together in one atomic commit because the pre-commit hook enforces 1:1 parity via tests/contract/test_plugin_api.py."
metrics:
  duration: "~8m"
  completed: "2026-12-13"
commits: 2
plan_head_before: "1ffde4c5ae2bb56232f430ab3fa92953f87e5d68"
plan_head_after: "088047c6d0f74c4ae7e2fb7a5af002efcb95e051"
actuals:
  tasks: 3
  commits: 2
requirements_completed:
  - LIB-01
  - LIB-02
  - LIB-03
  - LIB-04
  - LIB-05
---

# Phase 41 Plan 03: Contracts, Codegen, RPC Wiring & 9-Locale i18n Summary

Extended Python contracts (`RPC_SPECS`, `SettingsV2`, `SyncedLine`, `TrackMeta`), regenerated all TypeScript and JSON Schema contract artifacts via `pnpm run codegen`, wired all 7 Phase 41 RPCs 1:1 on `main.Plugin` and `src/core/rpcClient.ts`, and added all 68 Phase 41 i18n keys across all 9 locales so parallel Wave 4 UI plans (41-04 and 41-05) have zero missing types, RPCs, or translation keys.

## Tasks Completed

| Task | Description | Commit | Key Files |
|------|-------------|--------|-----------|
| 1 & 2 | Extend `RPC_SPECS`, `SettingsV2`, `library.py`, `playback.py` + `codegen` + wire 7 RPCs on `main.Plugin` and `src/core/rpcClient.ts` + contract tests | `9d6a1bb` | `py_modules/contracts/*.py`, `contracts/*.schema.json`, `src/contracts/*.ts`, `main.py`, `src/core/rpcClient.ts`, `tests/contract/test_plugin_api.py` |
| 3 | Add all Phase 41 i18n keys across all 9 locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) | `088047c` | `src/i18n/locales/*.ts` |

## What Was Built

### Python Contracts & Codegen
- **`py_modules/contracts/settings.py` (`OverlaySettings`):** Added `lyrics_karaoke_enabled: bool = True`, `lyrics_translation_enabled: bool = False`, `audio_features_badges_enabled: bool = True`, `audio_features_key_format: Literal["standard", "camelot"] = "standard"`, and `audio_features_external_fallback: bool = False`.
- **`py_modules/contracts/playback.py` (`TrackMeta`):** Added optional `description: str | None = None` for local podcast chapter parsing (`LIB-05`).
- **`py_modules/contracts/library.py` (`SyncedLine`):** Added optional `translation: str | None = None` and `words: list[dict[str, Any]] | None = None` for NetEase `tlyric`/`klyric` (`LIB-05`).
- **`py_modules/contracts/rpc.py` (`RPC_SPECS`):** Added entries for all 7 Phase 41 RPCs:
  - `scan_playlist_issues`
  - `clean_playlist_tracks`
  - `undo_playlist_clean`
  - `get_audio_features`
  - `smart_shuffle_playlist`
  - `get_new_drops`
  - `refresh_new_drops`
- Regenerated 9 contract files with `pnpm run codegen` and verified 0 drifted files via `pnpm run codegen:check` (`contracts/library.schema.json`, `contracts/playback.schema.json`, `contracts/settings.schema.json`, `src/contracts/rpc.ts`, `src/contracts/settingsMeta.ts`, `src/contracts/validators.ts` updated).

### RPC Wiring & Contract Tests
- **`main.py` (`Plugin`):** Imported `audio_features as library_audio_features` and added all 7 `@rpc_safe` async delegate methods matching `RPC_SPECS` 1:1 with defensive `try/except` returning `{"ok": False, "error": str(exc)}` on unexpected errors.
- **`src/core/rpcClient.ts`:** Added typed async `invokeOk(...)` wrappers (`scanPlaylistIssues`, `cleanPlaylistTracks`, `undoPlaylistClean`, `getAudioFeatures`, `smartShufflePlaylist`, `getNewDrops`, `refreshNewDrops`).
- **`tests/contract/test_plugin_api.py`:** Added `test_phase41_rpcs_registered_and_delegate` (verifies `RPC_SPECS` + `main.Plugin` registration, happy-path delegation, and error-path `{ok: False}` handling) and `test_status_exposes_phase41_settings_defaults`.

### 9-Locale i18n Keys
- Added all 7 Phase 41 namespaces from `41-UI-SPEC.md` Section 7 (`playlistCleaner.*`, `playlistFilter.*`, `audioFeatures.*`, `smartShuffle.*`, `newDrops.*`, `chapters.*`, `lyrics.*`) across all 9 locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) with all `{{placeholder}}` tokens preserved verbatim.

## Verification

- `pnpm run codegen:check` — **Contract check passed (0 drifted files).**
- `py -m ruff check py_modules/contracts/rpc.py py_modules/contracts/settings.py py_modules/contracts/library.py py_modules/contracts/playback.py main.py tests/contract/test_plugin_api.py` — **All checks passed!**
- `py -m pytest tests/contract/test_plugin_api.py -x` — **38 passed**
- `pnpm exec vitest run src/i18n/i18n.test.ts` — **5 passed**
- `pnpm exec tsc --noEmit` — **0 errors**
- Pre-commit hooks on `9d6a1bb`: `gitleaks`, `bandit`, `codegen:check`, `eslint`, `typecheck`, `vitest` (**59 files, 616 passed**), `rollup` build (**12.4s**), `pytest` (**997 passed, 11 skipped, 0 failed**)
- Pre-commit hooks on `088047c`: `gitleaks`, `eslint`, `typecheck`, `vitest` (**59 files, 616 passed**), `rollup` build (**12s**)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Committed Tasks 1 and 2 together to satisfy pre-commit RPC parity gate**
- **Found during:** Task 1 commit (`task-49`)
- **Issue:** Pre-commit runs `tests/contract/test_plugin_api.py`, which enforces that every key in `RPC_SPECS` is already exposed on `main.Plugin`. Committing Task 1 before Task 2 intentionally fails that parity check.
- **Fix:** Wired `main.Plugin`, `src/core/rpcClient.ts`, and contract tests (Task 2) and committed Tasks 1 and 2 together as `9d6a1bb`.
- **Commit:** `9d6a1bb`

## Known Stubs

None.

## Self-Check: PASSED

- `py_modules/contracts/rpc.py`, `settings.py`, `library.py`, `playback.py`: updated and committed (`9d6a1bb`)
- Generated contracts (`contracts/*.schema.json`, `src/contracts/*.ts`): updated and committed (`9d6a1bb`)
- `main.py`, `src/core/rpcClient.ts`, `tests/contract/test_plugin_api.py`: updated and committed (`9d6a1bb`)
- `src/i18n/locales/{en,nl,de,fr,es,ja,zh-CN,ko,pt-BR}.ts`: updated and committed (`088047c`)
- Unrelated Phase 40 working-tree files, `STATE.md`, and `ROADMAP.md` left untouched.
