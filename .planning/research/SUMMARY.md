# Project Research Summary

**Project:** Deckify v0.9.0-beta.3 — Auth Persistence, Deep Audit Fixes & Full-App UI/UX Revamp
**Domain:** SteamOS GamepadUI / 10-foot TV / controller-first Spotify Decky Loader plugin (Python async `_root` daemon + React/TypeScript CEF frontend + PipeWire audio)
**Researched:** 2026-12-29
**Confidence:** HIGH (all architectural findings, line counts, live bugs, package versions, and gate failures verified directly against the repository; external SteamOS CSS Loader internals and React 18/PipeWire semantics cross-checked)

## Executive Summary

Deckify `v0.9.0-beta.3` is not a greenfield build — it is a high-precision stabilization, contract-alignment, and full-app UI/UX revamp of a mature SteamOS Decky Loader plugin operating under unusually tight engineering constraints. The production codebase already enforces **100.0% combined/branch coverage** (including Vitest `perFile: true`), strict one-way import layering, an **800-line per-file ceiling** (already breached by `lifecycle.py` at 804 lines), a `v.strictObject` Valibot SSOT codegen pipeline, and a hard **`1.75 MB` bundle cap** with only **`60.94 KB` (`62,400` bytes)** of headroom remaining (`dist/index.js` is `1,772,608` / `1,835,008` bytes). Consequently, experts approaching this milestone add **zero new runtime dependencies**, split oversized backend files *before* editing them, activate already-written internal infrastructure (`src/core/stores/`), and migrate repeated inline TSX style objects onto shared semantic CSS utility classes so the UI revamp *reclaims* bundle bytes instead of blowing the cap.

The research uncovered concrete, live defects that must drive roadmap order rather than jumping straight to visual polish. On the backend, `check_file_size.py` fails on `lifecycle.py` (804L), `check_test_parity.py` fails against an archived baseline path, `ruff` reports 9 errors, `ci.yml` executes the full pytest pyramid 8× in one job, `release.yml` drifts on Node 20 vs 22, `settings_rpc_groups.py` (760L) lacks 22 `DEFAULT_SETTINGS` validators, `TaskSupervisor._resolve_supervisor()` misses 7 classes storing `self.plugin` (no underscore), `LibrespotEventServer` recreates its `0o600` socket as `root:root` without `chown` to UID 1000 after watchdog restarts, and `runuser`-spawned children escape process-group reaping (`register_process()` has zero callers). On the auth side, `settings.json`, `profiles.json`, and `tokens.json` suffer split-brain risks (`scopes_version` absent from `SettingsV2` codegen, `purpose="login"` skips `ProfileManager` sync, no `clear_tokens()` on logout, outgoing `spotify_client_id` leaks on profile switch, and 3 divergent QR login UIs). On the frontend, 3 competing `get_status` poll loops duplicate RPC traffic while `src/core/stores/` sits unused, 10 JSX `vgp_oncancel` prop spreads across 8 files silently fail under React, `SteamMenuPositionPickerModal` lacks `<ModalRoot>` and wraps a 3×3 CSS grid in `flow-children="horizontal"`, `imagePipeline.ts` poisons shared cover-art promises when the first caller aborts, `--deckify-surface-hover` collides with SteamOS `--gpSystemLightGrey`, `--deckify-focus-ring` is double-wrapped into invalid CSS in two places, and `DeckifyOverlay` runs a GPU blur pass behind an opaque background.

The key risk strategy is strict dependency sequencing paired with continuous live SteamOS verification. First unblock CI gates and perform three clean one-way backend splits (`spotify_client_lifecycle.py`, `settings_rpc_validators.py`, `oauth_profiles.py`); next establish SSOT contract parity via `scripts/codegen.py` and fix auth persistence with a single shared `OAuthQrModal`; harden audio/PipeWire/supervisor internals; consolidate frontend stores, modal cancel/focus primitives, and `imagePipeline` abort isolation; ship the remaining P1/P2 user features (Context Jump, NetEase `klyric`/`tlyric`, Podcast Chapters); apply the cohesive visual token revamp across all surfaces while tracking `dist/index.js`; and close with live Steam Machine CDP verification (because `deckyUiMock.tsx` and jsdom cannot catch real GamepadUI spatial-navigation, CSS Loader, or root `runuser` socket bugs).

## Key Findings

### Recommended Stack

**Net new runtime dependencies: `0`.** See [STACK.md](file:///C:/Users/djdje/Deckify/.planning/research/STACK.md) for full details and compatibility notes.

**Core zero-dependency technologies & patterns:**
- **Native CSS Custom Properties + Singleton `<style>` Sheet** (`src/shared/theme/` → `src/core/styles.ts` + `src/core/themeBus.ts`): Zero runtime overhead, propagates across multi-window CEF documents (`QuickAccess_uid2`, Big Picture Mode) via `registerThemeDocument(doc)`, stays compatible with Decky CSS Loader `--gp*` fallbacks, and *reclaims* ~10–30 KB in `dist/index.js` when replacing repeated inline style objects.
- **React `useSyncExternalStore` + Existing Store Factory** (`src/core/stores/storeFactory.ts`): Already implemented and tested (0 KB added) with shallow-equality bailout and selector caching to avoid React 18 `Object.is` infinite loops; currently dead code in production while 3 duplicate `get_status` poll loops run concurrently.
- **Python `asyncio.create_subprocess_exec` + `start_new_session=True` + `os.killpg`** (Python 3.11+ stdlib): Mirrors existing `spectrum.py`/`dock.py` patterns, eliminates blocking `subprocess.Popen` + `asyncio.to_thread(stdout.read)` thread starvation in `CutsceneDetector`, parses PipeWire `Corked: yes/no` stream state, and guarantees `<100ms` process-group teardown for root-spawned `runuser` child trees.
- **Pure-Stdlib Dataclass SSOT → Valibot `1.5.0` Codegen** (`scripts/codegen.py`, `sideEffects: false`): Keeps Python↔TS parity enforced via `pnpm run codegen:check`. Note that `StatusResponseSchema` and all `*SettingsSchema` emit `v.strictObject`, so any undeclared key returned by Python fails runtime RPC validation immediately.
- **Existing `qrcode.react ^4.2.0` + `react-icons ^5.5.0` (subpath imports only)**: Reuse `qrcode.react` inside the single shared `OAuthQrModal`; avoid barrel imports, CSS-in-JS (Emotion/styled-components), Tailwind, Zustand, or C-extension Python packages.

**Critical version & runtime gotchas:**
- `react@18.3.1` runtime global paired with `@types/react@19.3.3` dev types: use a safe helper for HTML `inert` (`inert={blocked ? "" : undefined}` rather than assuming React 19 boolean semantics) and remember `pluginRuntime.test.tsx:215` stubs `useSyncExternalStore` statically.
- Hard bundle ceiling: `dist/index.js` is `1,772,608` / `1,835,008` bytes (**`60.94 KB` free**).

### Expected Features

See [FEATURES.md](file:///C:/Users/djdje/Deckify/.planning/research/FEATURES.md) for the complete matrix, dependency graph, and competitor analysis.

**Must have (table stakes for `v0.9.0-beta.3`):**
- **Cohesive 10-foot & handheld visual design** — Unified semantic tokens, tabular numerals (`tabular-nums`), legible typography, WCAG-verified focus halos, CSS Loader compatibility, Eco-Mode motion suspension, and QAM/modal 9-locale i18n completion.
- **Deterministic controller & modal UX** — Imperative `vgp_oncancel` back-stack closure on 9 sub-modals + 4 top-level overlays, `inert` background locking, `<ModalRoot>` + 3 horizontal rows for `SteamMenuPositionPickerModal`, and `LatencyCalibrationModal` focus/click fixes.
- **Context Jump** — Clickable Artist, Album, and Active Playlist/Show chips in Now Playing & Sidebar mini-player reusing existing detail views + `navigationHistoryRef` backstack, safely disabled when URI is absent and strictly on-demand (zero speculative Spotify prefetch).
- **NetEase `klyric` karaoke & `tlyric` translation end-to-end** — Schema wiring, smooth active-line/word highlight on the *source* line only (line-level fade for translation/romanization), and `DeckifyOverlay` `get_lyrics` duration-seconds fix with discrete `setTimeout` scheduling.
- **Podcast Chapters upgrade** — Strict timestamp parsing rejecting false positives + HTML tag/entity stripping on `html_description`, live `useClockPosition` active highlight, calculated durations, and controller-accessible Prev/Next chapter skip (3s restart-current convention).
- **Cutscene audio-peak ducking / auto-pause hardening** — `Corked: yes` multi-stream filtering, `steamwebhelper`/Deckify/EQ/`parec` exclusion, `control_playback` binding, strict manual-pause respect, `asyncio.create_subprocess_exec`, live mid-game settings hook, and missing `DEFAULT_SETTINGS` validators.
- **Multi-account OAuth QR & zero-relogin persistence** — Shared `OAuthQrModal` (`isSafeQrLandingUrl`, `pending_client_id`, countdown/retry), `scopes_version` persistence, `ProfileManager` sync on `purpose="login"`, per-profile `spotify_client_id`, `clear_tokens()` on logout/wipe, deduplicated `backfill_me_metadata()`, zero-flash auth hydration, and `oauth_complete`/`auth_expired` push listeners.

**Should have (high-value P2 differentiators in `beta.3` if cleanly scoped):**
- **Optional cached NetEase enrichment** when LRCLIB returns synced lyrics without karaoke/translation (gated behind user setting, duration sanity check, circuit breaker, `.lrc` disk cache tags; skipped in Travel Mode).
- **Episode-list chapter preview badges** in `PodcastsTab` (parsed locally from already-fetched descriptions — zero extra Spotify API calls).
- **Subtle Cutscene active-state indicator** in HUD/QAM.

**Defer (v1.x+ / explicit anti-features):**
- TTML / `x-bg` background vocals, duet split layout, Podcasting 2.0 external RSS chapter artwork, adaptive translation font-size slider.
- **Never build:** word-level karaoke fill on translated lines, continuous rAF/60 FPS ticker in `DeckifyOverlay`, `dangerouslySetInnerHTML` on podcast `html_description`, global `L2`/`R2` chapter skipping during gameplay, Spotify Web API volume stepping for cutscene ducking, forced auto-resume on game exit, or widespread `backdrop-filter: blur()`.

### Architecture Approach

Deckify enforces strict one-way layering across both runtimes — frontend `app -> features -> core / contracts / shared / i18n` (ESLint `no-restricted-imports`) and backend `contracts(0) -> core(1) -> domains/features/integrations(2) -> rpc(3) -> main(4)` (`scripts/check_import_layering.py`, zero new Tarjan SCC cycles) — plus the shrinking-only 800-line per-file cap (`scripts/check_file_size.py`). See [ARCHITECTURE.md](file:///C:/Users/djdje/Deckify/.planning/research/ARCHITECTURE.md).

**Major architectural components & changes:**
1. **One-way backend splits (CI unblock & headroom):** Split `lifecycle.py` (804L) → `spotify_client_lifecycle.py` (~280L); `settings_rpc_groups.py` (760L) → pure `settings_rpc_validators.py` (~280L, adding all 22 missing validators with zero upward imports); `oauth_server.py` (798L) → `oauth_profiles.py` (~240L). Original files re-export moved symbols so `rpc/audio_mixin.py` and `rpc/settings_mixin.py` need zero edits.
2. **Backend core hardening & auth SSOT:** Fix `TaskSupervisor._resolve_supervisor()` to check both `_plugin` and `plugin`, add `register_supervised_process()`/`unregister_supervised_process()`, add `ProfileManager.clear_tokens()`, sync `purpose="login"` and per-profile `spotify_client_id`, and extract shared `_chown_deck_socket()` for UID-1000 socket ownership.
3. **Consolidated frontend state (`src/core/stores/statusSync.ts`):** Single reference-counted `get_status` poller (`min` cadence of active consumers: modal 1500ms, QAM 3000ms, overlay 4000ms; paused when hidden/eco) plus single Decky push-event bridge (`librespot_event`, `track_metadata`, `settings_changed`, `oauth_complete`, `auth_expired`, `profiles_changed`), replacing the 3 independent `setInterval` loops.
4. **Shared UI/navigation primitives (`src/shared/`):** `src/shared/theme/` (pure base design tokens layered beneath `themeBus.ts` and CSS Loader without `!important`), `src/shared/components/OAuthQrModal.tsx` (relocating `isSafeQrLandingUrl` out of `app/qam/` so `features/` can legally import it), and `src/shared/hooks/useVgpOnCancel.ts` (replacing 10 broken JSX `vgp_oncancel` props).
5. **Modal isolation & picker extraction:** Extract `src/app/modal/SteamMenuPositionPickerModal.tsx` (`<ModalRoot>`, 3 explicit `flow-children="horizontal"` rows inside `flow-children="column"`), apply `inert` consistently in `modalOverlays.tsx`, and unify `isOverlayBlocking` in `modalInputHandlers.ts`.

### Critical Pitfalls

See [PITFALLS.md](file:///C:/Users/djdje/Deckify/.planning/research/PITFALLS.md) for all 11 pitfalls, warning signs, and recovery steps.

1. **800L ceilings, 100% coverage ratchets & broken/divergent CI gates** (`lifecycle.py` already failing at 804L; `oauth_server.py` 798L; `DeckifyOverlay.tsx` 791L; `settingsAudioCards.tsx` 785L; `check_test_parity.py` broken on archived baseline; 9 `ruff` errors; 8× pytest in `ci.yml`; Node 20 vs 22 + unreachable SSH in `release.yml`; `60.94 KB` bundle headroom) — Split near-cap files *before* editing, emit coverage JSON once (`--all --from-json`), keep new helpers lean to hit 100% `perFile` branch coverage, and track `pnpm run check:bundle` after every frontend phase.
2. **`v.strictObject` Valibot drift & `SettingsV2`/`ProfileManager` auth split-brain** — 29 schemas emit `v.strictObject`; always edit `py_modules/contracts/` first with backward-compatible optional defaults, run `pnpm run codegen`, keep `TOKEN_KEYS` out of `settings.json`, establish one authoritative sync path on `purpose="login"` / switch / logout, and test v1/v2 upgrade fixtures.
3. **Root `runuser` orphans & `LibrespotEventServer` `root:root` `0o600` socket after watchdog restart** — Reuse `_chown_deck_socket()` (`0o600` + `DECK_UID`) in `resilience.py:124-140`, spawn long-lived `runuser` children with `start_new_session=True`, cache `pgid = proc.pid`, register with `TaskSupervisor`, and verify `steamwebhelper`/`Chromium` stays excluded via centralized deny-list.
4. **`@decky/ui` v5 `ModalRoot` / `vgp_oncancel` / `inert` & `imagePipeline.ts` abort poisoning** — Standardize on imperative `useVgpOnCancel` + `inertProps(blocked)`, fix `SteamMenuPositionPickerModal` grid rows, and decouple `imgPending` in `imagePipeline.ts:294-319` from the first caller's `AbortSignal`.
5. **CSS Loader collisions, invalid double-wrapped focus rings, HSL accent contrast & CEF GPU/battery traps** — Fix `--deckify-surface-hover` (`styles.ts:8` → `rgba(255, 255, 255, 0.12)`), fix `solid var(--deckify-focus-ring)` (`index.tsx:115`, `QamPinnedQueueSection.tsx:89`), enforce real WCAG relative luminance (`>= 4.5:1` text / `>= 3.0:1` UI) in `accentTheme.ts`, assert computed `pointer-events: none` on every node in `DeckifyOverlay`, remove redundant `backdrop-filter: blur(12px)` over opaque `#0E141B`, and idle-throttle `useTriggerNavigation.ts` rAF polling.

## Implications for Roadmap

Based on verified dependency order, file-size limits, coverage ratchets, and architectural layering, a **7-phase roadmap** minimizes rework and keeps CI green continuously:

### Phase 1: CI Gate Recovery & Preemptive Backend Splits
**Rationale:** CI gates are currently red or dangerously tight before a single feature line is written (`lifecycle.py` 804L, `check_test_parity.py` missing baseline, 9 `ruff` errors, `oauth_server.py` 798L, `settings_rpc_groups.py` 760L). Unblocking and splitting first prevents every subsequent phase from hitting hard size/CI failures or introducing new SCC cycles.
**Delivers:** Three one-way backend splits (`spotify_client_lifecycle.py`, `settings_rpc_validators.py`, `oauth_profiles.py`) with re-exports leaving `rpc/` untouched; durable `check_test_parity.py` baseline path; 0 `ruff` errors; single-pass `ci.yml` coverage (`--all --from-json`); aligned `release.yml` (Node 22 + missing gates + gated SSH step).
**Addresses:** Engineering foundation enabling all `v0.9.0-beta.3` phases.
**Avoids:** Pitfall 9 (800L ceilings & allowlist rule), Pitfall 10 (broken parity/ruff/8× pytest/`release.yml` drift).

### Phase 2: Contracts, Auth Persistence & Shared `OAuthQrModal`
**Rationale:** `v.strictObject` schemas block any new RPC keys until regenerated, and auth persistence (zero-relogin deploy/reload) is both the highest-trust P1 bug and a prerequisite for multi-account UI work.
**Delivers:** Updated `py_modules/contracts/` (`scopes_version`, `has_acp5x`, `effective_latency_offset_ms`, `context_name`, `klyric`/`tlyric`) regenerated via `scripts/codegen.py`; `ProfileManager.clear_tokens()`; `sync_login_profile()` for `purpose="login"`; clean per-profile `spotify_client_id` restore; deduplicated `backfill_me_metadata()`; `authStore` wired to `oauth_complete`/`auth_expired` events; zero-flash hydration; shared `src/shared/components/OAuthQrModal.tsx` (`isSafeQrLandingUrl`, `pending_client_id`) adopted by `QamQrLoginPanel`, `OnboardingWizardModal` (fixing `accent_theme` enum), and `AccountsCard`; v1/v2 upgrade & logout fixture tests.
**Uses:** Pure-stdlib dataclass SSOT → Valibot `1.5.0` codegen, `qrcode.react ^4.2.0`, `src/core/stores/authStore.ts`.
**Implements:** Pattern 1 (Single-Source-of-Truth Auth).
**Addresses:** Area 6 — Multi-Account OAuth QR & Zero-Relogin Persistence.
**Avoids:** Pitfall 5 (`v.strictObject` drift & `SettingsV2`/`ProfileManager` split-brain), unvalidated QR URL & stale `tokens.json` security mistakes.

### Phase 3: Backend Silent Breakages & Audio/PipeWire Hardening
**Rationale:** Fixes silent runtime failures in daemon supervision, PipeWire stream isolation, socket permissions, and cutscene detection before frontend features depend on them.
**Delivers:** All 22 missing `DEFAULT_SETTINGS` validators in `settings_rpc_validators.py` + completeness contract test; `TaskSupervisor._resolve_supervisor()` checking both `_plugin` and `plugin` + `register_supervised_process()`; shared `_chown_deck_socket()` (`0o600` + `DECK_UID`) in `LibrespotEventServer`; `start_new_session=True` + cached `pgid` + `<100ms` `os.killpg` teardown for `librespot`, `spotify_client`, `kwin_wayland`, `equalizer`, `cutscene`, and `mpris-proxy`; async `CutsceneDetector` (`asyncio.create_subprocess_exec`, `Corked: yes` multi-stream filter, `control_playback` binding, manual-pause respect, live settings hook); centralized `steamwebhelper`/`Chromium` deny-list + `EqualizerManager` `_lock`.
**Uses:** `asyncio.create_subprocess_exec`, `start_new_session=True`, `os.killpg`, `Corked: yes/no` `pactl` parsing.
**Implements:** Pattern 5 (`TaskSupervisor` `.plugin` lookup & `runuser` process-group reaping).
**Addresses:** Area 5 — Cutscene Audio-Peak Ducking / Auto-Pause UX.
**Avoids:** Pitfall 6 (missing validators, `CutsceneDetector`, `.plugin` blindness), Pitfall 7 (`runuser` orphans & root socket `EACCES`), Pitfall 8 (`steamwebhelper` mute & EQ/BT races).

### Phase 4: Frontend Core Consolidation, Controller UX & Modal Fixes
**Rationale:** Activates existing `src/core/stores/` (eliminating 3 competing poll loops), establishes `src/shared/hooks/useVgpOnCancel.ts` and `src/shared/theme/` before the UI revamp, and resolves systemic focus/cancel/image bugs cleanly.
**Delivers:** `src/core/stores/statusSync.ts` single ref-counted poll owner + Decky event bridge feeding `playbackStore`/`authStore`/`settingsStore` (with `usePlaybackStatus` kept as a thin adapter); `imagePipeline.ts` first-caller abort isolation; `useTriggerNavigation.ts` idle rAF throttle + coalesced EQ slider RPCs; `useVgpOnCancel` replacing all 10 broken JSX `vgp_oncancel` props across 8 files + covering 4 top-level overlays; `inertProps(blocked)` helper across `modalOverlays.tsx`; extracted `SteamMenuPositionPickerModal.tsx` (`<ModalRoot>` + 3 explicit horizontal rows); `LatencyCalibrationModal` focus/click fix.
**Uses:** React 18 `useSyncExternalStore`, `src/core/stores/storeFactory.ts`, imperative DOM `vgp_oncancel` listener, `inertProps()` React 18 helper.
**Implements:** Pattern 2 (Consolidated Store + Event Push), Pattern 3 (Systemic `vgp_oncancel` & `inert` Isolation).
**Addresses:** Table-stakes controller navigation, modal trapping, and cross-surface state consistency.
**Avoids:** Pitfall 1 (`@decky/ui` v5 modal/cancel/grid regressions), Pitfall 11 (abort poisoning & duplicate polls), Pitfall 4 (rAF/EQ RPC storms).

### Phase 5: Playback & Content Features (Context Jump, NetEase Karaoke/Translation, Podcast Chapters)
**Rationale:** All three user-facing playback/content features consume Phase 2's regenerated contracts and Phase 4's consolidated `playbackStore` / `useClockPosition` / modal primitives. Grouping them keeps visual polish in Phase 6 clean with zero feature churn.
**Delivers:** Dual-surface Context Jump chips (Now Playing + Sidebar mini-player, reusing `navigationHistoryRef`, disabled when URI absent, on-demand cached fetch); NetEase `klyric` word-level karaoke & `tlyric` translation end-to-end (`LyricsTab`, `TvSplitView`, `DeckifyOverlay` seconds fix + discrete `setTimeout` translation, plus opt-in cached LRCLIB enrichment gated by circuit breaker & duration sanity check); strict Podcast Chapter parser (`html_description` HTML strip, bounds check, `>= 2` chapters), live active highlight, calculated durations, 3s-smart Prev/Next skip, and zero-API episode-list preview badges.
**Uses:** `usePlaybackStore`, `useClockPosition`, existing `.lrc` disk cache tags (`[deckify-klyric]`/`[deckify-tlyric]`), existing `overlayLyricTimer.ts`.
**Addresses:** Areas 2, 3, and 4 (Context Jump, NetEase Karaoke/Translation, Podcast Chapters — P1 + clean P2 items).
**Avoids:** Anti-features (word-level fill on translations, rAF in `DeckifyOverlay`, `dangerouslySetInnerHTML`, speculative Spotify prefetching, unconditional NetEase calls).

### Phase 6: Full-App UI/UX Visual Revamp & Design-System Migration
**Rationale:** Restyling *after* features, modals, and tokens stabilize avoids double work and lets repeated inline TSX styles migrate onto `.deckify-*` utility classes to reclaim `dist/index.js` headroom.
**Delivers:** `src/shared/theme/` token SSOT + expanded `src/core/styles.ts` (fixing `--deckify-surface-hover` / `--gpSystemLightGrey` collision and both double-wrapped `--deckify-focus-ring` sites); real WCAG relative luminance enforcement (`>= 4.5:1` text / `>= 3.0:1` UI) in `accentTheme.ts`; `themeBus.ts` `useSyncExternalStore` cleanup + multi-document registration audit; `DeckifyOverlay` computed `pointer-events: none` test + removal of redundant opaque `backdrop-filter: blur(12px)`; cohesive visual revamp across QAM `999.1`, Sidebar, Now Playing, Library tabs, Lyrics, TV Split-View, Settings, Modals, and Overlay (splitting `DeckifyOverlay.tsx` 791L / `settingsAudioCards.tsx` 785L preemptively if expanded); tabular numerals; 9-locale i18n completion; `pnpm run check:bundle` verified `<= 1.75 MB`.
**Uses:** Native CSS custom properties, `--gp*` fallbacks, `.deckify-*` utility classes, `registerThemeDocument(doc)`.
**Implements:** Pattern 6 (Layered Design-Token Architecture beneath dynamic accent & CSS Loader).
**Addresses:** Area 1 (Cohesive 10-Foot & Handheld Visual Design, i18n, Eco-Mode animation suspension).
**Avoids:** Pitfall 2 (CSS Loader collisions & broken focus rings), Pitfall 3 (accent contrast & overlay passthrough), Pitfall 4 (blur/GPU/battery regressions), Pitfall 9 (800L caps & 100% per-file coverage).

### Phase 7: Release Hygiene, Version Sync & Live Steam Machine CDP Verification
**Rationale:** Unit mocks (`deckyUiMock.tsx`, jsdom) cannot validate real SteamOS GamepadUI spatial navigation, CSS Loader cascades, Gamescope overlay passthrough, PipeWire corked streams, or root `runuser` socket ownership.
**Delivers:** Synced versions (`package.json` `0.9.0-beta.3`, `pyproject.toml` `0.9.0b3`, `pnpm run check:docs`); full green CI gate sweep (`check_file_size.py`, `check_import_layering.py`, `check_test_parity.py`, `ruff`, `codegen:check`, `check:bundle`, 100% pytest/Vitest); new `scripts/cdp-tests/NN-*.mjs` modules bundled via `node scripts/build-cdp-bundle.mjs` verifying sub-modal `B` backstack, 3×3 picker grid navigation, computed focus rings, `--deckify-surface-hover`, overlay `pointer-events: none`, live `stat` of `LibrespotEventServer` socket (`deck:deck 600`), zero orphan `librespot`/`parec` processes, real Cutscene detection sanity, and deploy/reload auth persistence.
**Addresses:** Hardware UAT readiness and `v0.9.0-beta.3` release quality bar.
**Avoids:** Every item in PITFALLS.md's "Looks Done But Isn't" checklist.

### Phase Ordering Rationale

- **Splits before edits (Phase 1 → 2/3):** `lifecycle.py` (804L), `oauth_server.py` (798L), and `settings_rpc_groups.py` (760L) cannot accept new logic without breaching `check_file_size.py`.
- **Contracts before consumers (Phase 2 → 3/4/5):** `v.strictObject` fails closed on undeclared keys, so `codegen` must precede Python and TS payload changes.
- **Core primitives before UI revamp (Phase 4 → 5 → 6):** Building `statusSync.ts`, `useVgpOnCancel`, and `src/shared/theme/` once prevents editing 15+ UI files twice and respects ESLint's `app -> features -> core/shared` dependency direction.
- **Visual revamp last before device verification (Phase 6 → 7):** Moving repeated inline styles to CSS classes late lets all new components (`OAuthQrModal`, Context Jump, Chapters, Karaoke) share the exact same classes and gives an accurate final `check:bundle` reading.

### Research Flags

Phases likely needing deeper research/inspection during planning:
- **Phase 2 (Contracts & Auth Persistence):** Inspect exact authoritative precedence between `SettingsV2` and `ProfileManager` for `spotify_client_id` & `scopes_version`, and verify exact backend key names for `klyric`/`tlyric` RPC payloads (`lyrics_client.py`) before freezing `py_modules/contracts/` dataclasses.
- **Phase 3 (Audio/PipeWire & Cutscene):** Verify exact PipeWire `pactl list sink-inputs` multi-stream behavior on real Proton/Wwise/FMOD games on the Steam Machine if test fixtures lack real `Corked: yes/no` examples; inspect whether `EqualizerManager` already holds a single `_lock` around all routing paths.
- **Phase 6 (Full-App Visual Revamp):** Audit `dist/index.js` module/size breakdown (Rollup analyzer or bundle stats) before editing to confirm exact bytes saved by inline-style → CSS-class migration, and verify CSS Loader user-theme behavior against live SteamOS `--gp*` computed values.

Phases with standard, well-documented patterns (skip `--research-phase` if desired):
- **Phase 1 (CI Gates & Splits):** Exact files, line counts, split boundaries, and CI flags are already mapped in `ARCHITECTURE.md` and `PITFALLS.md`.
- **Phase 4 (Frontend Core Consolidation & Modal Fixes):** Exact hook/store/modal implementations are already specified (`src/core/stores/` already exists).
- **Phase 7 (Release Hygiene & Live CDP):** Existing `scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` workflow is established.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | All package versions, bundle byte counts, store files, subprocess patterns, and Valibot `1.5.0` codegen behavior verified directly in repo. Minor MEDIUM sub-area: Valve's undocumented internal `--gp*` CSS Loader tokens (mitigated via hex fallbacks). |
| Features | HIGH | Verified against Deckify codebase gaps (`cutscene.py`, `lyrics_client.py`, `NowPlayingControlsLeaf.tsx`, `AccountsCard.tsx`, `OnboardingWizardModal.tsx`), `docs/SPOTIFY_RATE_LIMITS.md`, and mature console/audio UX standards. |
| Architecture | HIGH | Every file path, exact `splitlines()` count, ESLint boundary, Tarjan SCC allowlist rule, `.plugin` lookup mismatch, and `vgp_oncancel` site verified directly in repository. |
| Pitfalls | HIGH | Live defects directly observed via repo inspection and gate execution (`lifecycle.py` 804L, `check_test_parity.py` exit 1, 9 `ruff` errors, `styles.ts:8` collision, double-wrapped focus rings, `resilience.py` missing `chown`, `imagePipeline.ts:295` abort poisoning). |

**Overall confidence:** HIGH

### Gaps to Address

- **React 18 runtime vs React 19 types mismatch (`inert` attribute):** `STACK.md` verified `react@18.3.1` runtime global with `@types/react@19.3.3` dev types, whereas `ARCHITECTURE.md` sketches React 19 boolean `inert={blocked}`. **Action in Phase 4:** Write a single `inertProps(blocked)` helper emitting `inert=""` / `undefined` (safe for React 18) and confirm live in SteamOS CEF that D-pad focus and pointer clicks are actually blocked.
- **Exact `klyric` / `tlyric` backend payload shape & `scopes_version` contract location:** `STACK.md` notes `scopes_version` could live in `FeaturesSettings` or `PlaybackSettings`, and `klyric`/`tlyric` field names (`klyric`/`tlyric` vs `klyric_raw`/`tlyric_raw`) must match `lyrics_client.py` output verbatim. `PITFALLS.md` additionally flags split-brain risk because `scopes_version` already lives in `profiles.py`. **Action in Phase 2:** Inspect `lyrics_client.py` and `oauth_server.py` to pick one canonical placement before running `scripts/codegen.py`.
- **`pluginRuntime.test.tsx:215` static `useSyncExternalStore` mock:** Tests using that stub will not re-render on store mutations. **Action in Phase 4:** Write live reactivity tests for `statusSync` / `playbackStore` / `authStore` using real React (RTL) rather than the static mock.
- **Real hardware validation of `DeckifyOverlay` blur, `accentTheme` contrast & Proton `Corked: yes` streams:** Synthetic jsdom/Vitest cannot validate Gamescope frame pacing, SteamOS OLED/LCD luminance, or real game audio sink-inputs. **Action in Phase 7:** Validate explicitly on the living-room Steam Machine via `scripts/steam-machine-test.ps1` + bundled CDP suite + read-only `pactl`/`stat`/`ps` checks.
- **Exact Rollup bundle savings from inline-style → CSS-class migration:** `STACK.md` estimates ~10–30 KB reclaimed, which is sufficient for the `60.94 KB` budget only if new UI stays disciplined. **Action in Phase 6:** Run `pnpm run check:bundle` after each surface revamp sub-task and trim/deduplicate early if `dist/index.js` approaches `1.72 MB`.

## Sources

### Primary (HIGH confidence — Repository Verified)
- `package.json`, `pyproject.toml`, `plugin.json`, `rollup.config.js`, `vitest.config.ts`, `eslint.config.js`
- `scripts/check-bundle-budget.mjs` (`dist/index.js` = `1,772,608` / `1,835,008` bytes), `scripts/check_file_size.py`, `scripts/check_import_layering.py`, `scripts/check_test_parity.py`, `scripts/check_coverage_ratchet.py`, `scripts/coverage_ratchet.json`, `scripts/codegen.py`
- `.github/workflows/ci.yml` & `.github/workflows/release.yml`
- `py_modules/contracts/{settings,playback,library,rpc}.py`, `src/contracts/validators.ts` (29 `v.strictObject` schemas)
- `py_modules/core/{config,profiles,supervisor,resilience,lifecycle_orchestrator,settings_rpc_groups,settings_rpc,logging}.py`
- `py_modules/domains/audio/{lifecycle,engine}.py`, `py_modules/features/{cutscene,spectrum,equalizer,soundtrack}.py`, `py_modules/integrations/spotify/{oauth_server,lyrics_client}.py`
- `src/core/{styles,themeBus,pluginRuntime}.ts(x)`, `src/core/stores/{index,storeFactory,playbackStore,settingsStore,authStore,modalNavStore}.ts`
- `src/shared/utils/accentTheme.ts`, `src/shared/components/imagePipeline.ts`, `src/shared/hooks/{usePlaybackStatus,useTriggerNavigation}.ts`
- `src/app/{qam/QuickAccessMenu,qam/QamQrLoginPanel,qam/QamPinnedQueueSection,overlay/DeckifyOverlay,overlay/DeckifyOverlayWrapper,modal/modalOverlays,modal/modalInputHandlers,modal/modalCoreHooks}.ts(x)`, `src/index.tsx`
- `src/features/{settings/AccountsCard,onboarding/OnboardingWizardModal,playback/NowPlayingControlsLeaf,settings/settingsAudioCards}.ts(x)` + 8 JSX `vgp_oncancel` files
- `docs/SPOTIFY_RATE_LIMITS.md` & `.planning/PROJECT.md`

### Secondary (MEDIUM confidence — External Standards & Platform Docs)
- React 18 `useSyncExternalStore` snapshot stability & `Object.is` semantics (`react.dev`)
- PipeWire / `pipewire-pulse` `pactl list sink-inputs` `Corked: yes/no` semantics & WirePlumber ducking caveats (`archlinux.org`)
- Python 3.11+ `asyncio.create_subprocess_exec` + `start_new_session=True` + `os.killpg` guidance over `preexec_fn`
- Decky Loader CSS Loader `--gp*` custom property conventions (subject to Valve SteamOS updates — mitigated with fallbacks)
- Industry 10-foot / TV / controller music UX patterns: Spotify TV/PS5, Apple Music tvOS/Sing, AMLL/BetterLyrics dual-line hierarchy, Pocket Casts/Overcast/AntennaPod chapters, RFC 8628 QR OAuth device flows

---
*Research completed: 2026-12-29*
*Ready for roadmap: yes*
