---
phase: 40-local-music-library-multi-account-switcher
verified: 2026-12-13T18:05:00Z
status: passed
score: 7/7 must-haves verified
behavior_unverified: 0
overrides_applied: 0
---

# Phase 40: Local Music Library & Multi-Account Switcher Verification Report

**Phase Goal:** Deliver Local Music Library (`LOCAL-01`), Multi-Account Switcher (`MULTI-01`), 9-locale i18n (`D-26`), isolated CDP verification module (`D-27`), and 1:1 Steam user linking (`D-28`).
**Verified:** 2026-12-13T18:05:00Z
**Status:** passed
**Re-verification:** No — initial verification
**Branch:** `gsd/phase-40-local-music-library-multi-account-switcher`

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
| - | ----- | ------ | -------- |
| 1 | `LOCAL-01`: Pure-stdlib MP3/FLAC parser, symlink-safe scanner, and CSP-safe `local-cover://` Base64 proxy | ✓ VERIFIED | `py_modules/features/local_music/metadata.py` (`MAX_LOCAL_COVER_BYTES = 2 * 1024 * 1024`, lines 12, 157, 169, 179, 188, 298, 570, 673); `py_modules/features/local_music/scanner.py` (`os.walk(root, followlinks=False)` + `is_path_within_roots`, lines 142–162); `py_modules/integrations/images/proxy.py` (`LOCAL_COVER_PREFIX = "local-cover://"`, `_HEX64_RE`, `store_local_cover()`, `_read_local_cover()`, `get_image()`, lines 21–23, 106–197). Zero `file://` or `i.scdn.co` leaks in `LocalMusicTab.tsx` or `AccountsCard.tsx` (all covers route via `DeckifyImage`). |
| 2 | `LOCAL-01`: `LocalPlayerManager` with `steamwebhelper`/`Chromium` PipeWire isolation, `LD_LIBRARY_PATH` stripping, FSM priority 4, mutual auto-pause, and local Like guard | ✓ VERIFIED | `py_modules/domains/playback/local_player.py` (`DECODER_PRIORITY`, `LOCAL_APP_NAME = "deckify_local_player"`, `LOCAL_PULSE_PROP`, `env.pop("LD_LIBRARY_PATH", None)`, lines 24–26, 104–108); `py_modules/domains/audio/engine.py` (`_is_denied_ui_stream` excludes `steamwebhelper`/`Chromium`, lines 75–96, 225–229; `"deckify_local_player"` added to `_SPOTIFY_SINK_ALLOWLIST`, line 178); `py_modules/domains/playback/fsm.py` (`"local_player": 4`, lines 30, 39, 223); `py_modules/domains/playback/controls.py` (`pause_if_active()` lines 111–115, 576–580; Like guard `"Not available for local files"` lines 320–322); `py_modules/domains/playback/polling.py` (early return when local player active/playing, lines 52–55). |
| 3 | `MULTI-01`: Profile isolation, legacy `tokens.json` migration, max-5 cap, backup/Factory Reset redaction, and no raw tokens in `get_profiles()` | ✓ VERIFIED | `py_modules/core/profiles.py` (`MAX_PROFILES = 5`, line 22; `list_profiles()` explicitly constructs allowlisted metadata dict with zero token fields, lines 408–435; `upsert_profile()` dedup + cap, lines 477–525); `main.py` (`_strip_profile_secrets()` filters `access_token`, `refresh_token`, `token_expires_at`, lines 1477–1485; `get_profiles()` calls `_strip_profile_secrets(pm.list_profiles())`, lines 1675–1683); `py_modules/features/backup.py` (`"profiles"` & `"active_profile_id"` in `REDACTED_SETTING_KEYS`, lines 43–44); `py_modules/core/privacy.py` (counts & deletes `profiles.json`, `tokens.json.migrated.bak`, `profiles/`, lines 42–43, 99–115, 238–248, 271–276). |
| 4 | `MULTI-01`: Atomic `"add_account"` OAuth commit, locked profile switching without killing `librespot`, and conditional `StorageDashboardCard` per-profile breakdown | ✓ VERIFIED | `py_modules/integrations/spotify/oauth_server.py` (`purpose in ("login", "add_account")`, line 43; scoped `_oauth_client_id`, lines 155, 321–322; deferred commit lines 166–241; `switch_active_profile()` under `asyncio.Lock`, lines 455–545); `src/features/settings/StorageDashboardCard.tsx` (renders `data-testid="storage-profile-breakdown"` strictly when `profiles_breakdown.length >= 2`, lines 291–312). |
| 5 | `D-28`: 1:1 Steam user linking via read-only `loginusers.vdf` and auto-switch | ✓ VERIFIED | `py_modules/core/profiles.py` (`discover_steam_users()` read-only `O_NOFOLLOW` + 8 MB cap, lines 142–152; `link_steam_user()` strict 1:1 move semantics clearing any prior owner, lines 643–691; `find_profile_by_steam_id()`, lines 693–702); `py_modules/integrations/spotify/oauth_server.py` (`handle_active_steam_user()`, lines 557–560); `main.py` (`get_steam_users`, `link_profile_to_steam_user`, `notify_active_steam_user`, lines 1752–1789); `src/app/qam/QuickAccessMenu.tsx` (`QamProfileSwitcher` calls `notifyActiveSteamUser`, lines 1815, 1838, 1940). |
| 6 | `D-26`: All Phase 40 i18n keys present across all 9 locales & `flow-children="horizontal"` invariant in new UI | ✓ VERIFIED | All 9 locales (`de.ts`, `en.ts`, `es.ts`, `fr.ts`, `ja.ts`, `ko.ts`, `nl.ts`, `pt-BR.ts`, `zh-CN.ts`) contain `storageDashboard.byAccountTitle` (lines 207–210), `localMusic: {` (lines 265–272), and `accounts: {` (lines 304–311). Zero `flow-children="row"` occurrences across `LocalMusicTab.tsx`, `AccountsCard.tsx`, `GeneralCategory.tsx`, `StorageDashboardCard.tsx`, and `QuickAccessMenu.tsx`; horizontal groups use `flow-children="horizontal"`. |
| 7 | `D-27`: Isolated read-only CDP verification module present and bundled | ✓ VERIFIED | `scripts/cdp-tests/20-phase40-local-multi.mjs` exists (236 lines, exports `name = "20-phase40-local-multi"` and `async function run(ctx)`, strictly read-only for real tokens/profiles with `/tmp/deckify-phase40-cdp` fixture hook cleanup). Bundled in `scripts/steam-cdp-verify.mjs` (4 matches starting at line 1629: `id: "20-phase40-local-multi"`). |

**Score:** 7/7 truths verified

### Key Invariant Spot-Checks

| Invariant | Status | Exact Evidence |
| --------- | ------ | -------------- |
| `steamwebhelper`/`Chromium` isolation in `local_player.py` & `engine.py` | ✓ PASS | `local_player.py:25-26,106-107` strips `LD_LIBRARY_PATH` and sets `PULSE_PROP=media.role=music application.name=deckify_local_player`; `engine.py:75-96,178,225-229` denies `steamwebhelper`/`Chromium` first and allowlists `deckify_local_player`. |
| No raw access tokens returned by `get_profiles()` | ✓ PASS | `profiles.py:419-433` builds explicit metadata-only dicts (no token fields); `main.py:1477-1485,1675-1683` additionally strips `access_token`, `refresh_token`, and `token_expires_at` via `_strip_profile_secrets()`. |
| CSP-safe `local-cover://` proxy (no `file://` or `i.scdn.co` leaks) | ✓ PASS | `proxy.py:21-23,142-197` validates 64-hex SHA-256 digests and serves `data:{content_type};base64,{b64}`; `LocalMusicTab.tsx:120-121,300,893,1345,1386,1427` and `AccountsCard.tsx:412` route all imagery through `DeckifyImage`. Zero `file://` or `i.scdn.co` references in any Phase 40 UI component. (Pre-existing legacy `get_cached_image_file_uri()` at `proxy.py:259` is unrelated to `local-cover://`.) |
| `flow-children="horizontal"` (no `flow-children="row"`) | ✓ PASS | Verified via `Select-String` across `LocalMusicTab.tsx`, `AccountsCard.tsx`, `GeneralCategory.tsx`, `StorageDashboardCard.tsx`, and `QuickAccessMenu.tsx`: 0 matches for `flow-children="row"`. |
| All 9 locales have new Phase 40 keys | ✓ PASS | `de`, `en`, `es`, `fr`, `ja`, `ko`, `nl`, `pt-BR`, and `zh-CN` all confirmed containing `localMusic`, `accounts`, and `byAccountTitle`. |
| `scripts/cdp-tests/20-phase40-local-multi.mjs` present & bundled | ✓ PASS | File exists and appears in `scripts/steam-cdp-verify.mjs` at line 1629 (`id: "20-phase40-local-multi"`). |
| Debt-marker scan (`TBD`/`FIXME`/`XXX`) | ✓ PASS | 0 matches across `metadata.py`, `scanner.py`, `local_player.py`, `profiles.py`, `LocalMusicTab.tsx`, and `AccountsCard.tsx`. |

### Anti-Patterns Found

None in Phase 40 scope.

### Notes for Live Deployment

- Automated test/lint/build/coverage/codegen results documented in `40-04-SUMMARY.md` through `40-06-SUMMARY.md` confirm green builds (616/616 Vitest at 95.15% stmt / 96.12% func / 96.66% line coverage, `check:bundle` PASS, `codegen:check` PASS, `ruff` PASS, `mypy --platform linux` PASS).
- One pre-existing Phase 39 test (`tests/e2e/test_e2e_requirements.py::TestTier4RealWorldScenarios::test_ducking_settings_tab_card_ui`) was noted out of scope in `40-06-SUMMARY.md`.
- Recommended when deploying to the living-room Steam Machine: run the bundled CDP suite (`scripts/steam-cdp-verify.mjs` including `20-phase40-local-multi`) and verify live PipeWire playback with `mpv`/`ffplay` on SteamOS.

---

_Verified: 2026-12-13T18:05:00Z_
_Verifier: the agent (gsd-verifier)_
