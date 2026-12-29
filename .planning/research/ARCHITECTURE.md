# Architecture Research: Deckify v0.9.0-beta.3 Integration

**Domain:** SteamOS GamepadUI Decky Loader plugin (Python async backend + React/TypeScript CEF frontend + PipeWire audio)
**Researched:** 2026-12-29
**Confidence:** HIGH (every file path, line count, layer rule, and symbol verified directly against the Deckify repository)

## Standard Architecture

### System Overview

Deckify enforces strict one-way dependency layering across both runtimes, plus a hard **800-line per-file budget** (600L for `src/*.ts(x)` root files) enforced by [`scripts/check_file_size.py`](file:///C:/Users/djdje/Deckify/scripts/check_file_size.py), [`scripts/check_import_layering.py`](file:///C:/Users/djdje/Deckify/scripts/check_import_layering.py), and [`eslint.config.js`](file:///C:/Users/djdje/Deckify/eslint.config.js).

```text
┌───────────────────────────────────────────────────────────────────────────┐
│  FRONTEND (SteamOS GamepadUI CEF — React 19 / @decky/ui / Valibot)        │
│  Layer order: app ──► features ──► core / contracts / shared / i18n       │
├───────────────────────────────────────────────────────────────────────────┤
│  app/                                                                     │
│  ┌────────────────────┐ ┌────────────────────┐ ┌───────────────────────┐  │
│  │ DeckifyExpanded    │ │ QuickAccessMenu    │ │ DeckifyOverlayWrapper │  │
│  │ Modal + Overlays   │ │ + QamQrLoginPanel  │ │ + SilentBanner        │  │
│  │ (inert={blocked})  │ │ (no 3s poll loop)  │ │ (no 4s poll loop)     │  │
│  └─────────┬──────────┘ └─────────┬──────────┘ └──────────┬────────────┘  │
│            └──────────────────────┼───────────────────────┘               │
│                                   ▼                                       │
│  core/stores/ (ACTIVATED — single status sync owner + event bridge)       │
│  ┌─────────────────┐ ┌────────────────┐ ┌───────────────┐ ┌────────────┐  │
│  │ playbackStore   │ │ authStore      │ │ settingsStore │ │ modalNav   │  │
│  │ (1 poll owner)  │ │ (oauth/expired)│ │ (SettingsV2)  │ │ Store      │  │
│  └────────┬────────┘ └───────┬────────┘ └───────┬───────┘ └─────┬──────┘  │
│           │                  │                  │               │         │
│  shared/  ▼                  ▼                  ▼               ▼         │
│  ┌─────────────────┐ ┌────────────────┐ ┌───────────────┐ ┌────────────┐  │
│  │ theme/ [NEW]    │ │ components/    │ │ hooks/        │ │ utils/     │  │
│  │ base tokens     │ │ OAuthQrModal   │ │ useVgpOnCancel│ │ accentTheme│  │
│  │ under themeBus  │ │ [NEW]          │ │ [NEW]         │ │ (dynamic)  │  │
│  └─────────────────┘ └────────────────┘ └───────────────┘ └────────────┘  │
└────────────────────────────────────┬──────────────────────────────────────┘
                                     │ @decky/api RPC + decky.emit() push
                                     │ (oauth_complete, auth_expired,
                                     │  librespot_event, track_metadata,
                                     │  settings_changed, profiles_changed)
┌────────────────────────────────────▼──────────────────────────────────────┐
│  BACKEND (Python 3.11+ — Decky Loader UID 0 dropping to deck UID 1000)    │
│  Layer order: contracts(0) ─► core(1) ─► domains/features/integrations(2) │
│               ─► rpc(3) ─► main(4)   [NO NEW Tarjan SCC CYCLES]           │
├───────────────────────────────────────────────────────────────────────────┤
│  rpc/ (3)          audio_mixin.py  │  settings_mixin.py  │ playback_mixin │
│                    (thin delegators, zero business logic)                 │
├───────────────────────────────────────────────────────────────────────────┤
│  integrations/ (2) spotify/oauth_server.py [SPLIT]                        │
│                    spotify/oauth_profiles.py [NEW] (one-way import)       │
│                    spotify/auth.py (token lock)                           │
│  domains/ (2)      audio/lifecycle.py [SPLIT] (librespot only)            │
│                    audio/spotify_client_lifecycle.py [NEW] (one-way)      │
│  features/ (2)     cutscene, equalizer, soundtrack, bluetooth, voice      │
│                    (self.plugin fixed via _resolve_supervisor)            │
├───────────────────────────────────────────────────────────────────────────┤
│  core/ (1)         supervisor.py (plugin lookup + register_process)       │
│                    profiles.py (clear_tokens + per-profile client_id)     │
│                    settings_rpc_groups.py [SPLIT]                         │
│                    settings_rpc_validators.py [NEW] (+22 validators)      │
├───────────────────────────────────────────────────────────────────────────┤
│  contracts/ (0)    settings.py (SettingsV2 SSOT -> scripts/codegen.py)    │
│                    rpc.py (StatusResponseSchema, AuthStatus, etc.)        │
└───────────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Layer / Implementation |
|-----------|----------------|------------------------|
| `py_modules/contracts/settings.py` | Single source of truth for `SettingsV2` (add `scopes_version`) feeding `scripts/codegen.py` | Python `contracts` (rank 0) |
| `py_modules/core/settings_rpc_validators.py` **[NEW]** | Pure validation constants, regex helpers, and all 22 missing `DEFAULT_SETTINGS` normalizers | Python `core` (rank 1) |
| `py_modules/core/settings_rpc_groups.py` **[MOD/SPLIT]** | Orchestrates `_normalize_setting`, side effects (`equalizer`/`dock`/`mpris`/`eco`), and safe-mode RPCs | Python `core` (rank 1, legacy allowlist shrinks/unchanged) |
| `py_modules/core/profiles.py` **[MOD]** | Multi-account registry (`profiles.json`, `0o600` `tokens.json`), new `clear_tokens()`, per-profile `spotify_client_id` & `scopes_version`, deduped `backfill_me_metadata()` | Python `core` (rank 1) |
| `py_modules/core/supervisor.py` **[MOD]** | `TaskSupervisor` lookup for both `_plugin` and `plugin`, plus `register_supervised_process()` / `unregister_supervised_process()` and `runuser` process-group reaping | Python `core` (rank 1) |
| `py_modules/domains/audio/spotify_client_lifecycle.py` **[NEW]** | Official Spotify Flatpak + virtual `kwin_wayland` spawn/CDP sync/kill (`start_new_session=True`, `register_process`) | Python `domains` (rank 2) |
| `py_modules/domains/audio/lifecycle.py` **[MOD/SPLIT]** | `librespot` spawn/PID verification/monitor/kill + re-exports Spotify client lifecycle functions | Python `domains` (rank 2) |
| `py_modules/integrations/spotify/oauth_profiles.py` **[NEW]** | Profile switch lock, `switch_active_profile`, `handle_active_steam_user`, login-time profile sync, and `backfill_me_metadata` helper | Python `integrations` (rank 2) |
| `py_modules/integrations/spotify/oauth_server.py` **[MOD/SPLIT]** | PKCE HTTPS server, pending `client_id` offer/confirm/reject, `get_auth_status`, `logout_spotify` calling `clear_tokens()`, `_ensure_token`, re-exports from `oauth_profiles.py` | Python `integrations` (rank 2) |
| `src/shared/theme/` **[NEW]** | Pure design-token constants (spacing, typography, radii, elevation, surface tiers, motion, focus halos) and base CSS generator referencing `:root` custom properties | TS `shared` |
| `src/core/styles.ts` **[MOD]** | Singleton `<style id="deckify-semantic-tokens">` injector consuming `src/shared/theme/` base CSS (fixes `--deckify-surface-hover` collision) | TS `core` |
| `src/core/themeBus.ts` **[MOD]** | Runtime multi-document CSS custom property override bus (`registerThemeDocument`) layering dynamic album-art accent and eco motion state above base tokens | TS `core` |
| `src/core/stores/` **[MOD]** | Activated `useSyncExternalStore` stores (`playbackStore`, `authStore`, `settingsStore`, `modalNavStore`) + new `statusSync.ts` single poll/event driver | TS `core` |
| `src/shared/components/OAuthQrModal.tsx` **[NEW]** | Shared QR modal with `isSafeQrLandingUrl`, `pending_client_id` polling/confirm/reject, `oauth_complete` auto-close, and `useVgpOnCancel` | TS `shared` |
| `src/shared/hooks/useVgpOnCancel.ts` **[NEW]** | Systemic DOM `addEventListener("vgp_oncancel", ...)` hook with `preventDefault`/`stopPropagation`/`stopImmediatePropagation` and stable ref | TS `shared` |
| `src/app/modal/SteamMenuPositionPickerModal.tsx` **[NEW]** | Extracted from `src/index.tsx` using `<ModalRoot>`, 3 explicit `flow-children="horizontal"` rows (no CSS `grid`), and `useVgpOnCancel` | TS `app` |

## Recommended Project Structure

Only files **new**, **split**, or **modified** for `v0.9.0-beta.3` are marked below (existing untouched modules omitted).

```text
py_modules/
├── contracts/
│   ├── settings.py                          # [MOD] Add scopes_version to SettingsV2 + codegen
│   └── rpc.py                               # [MOD] Add has_acp5x, effective_latency_offset_ms (paired w/ audio/overlay)
├── core/
│   ├── default_settings_gen.py              # [GEN] Regenerated via scripts/codegen.py
│   ├── profiles.py                          # [MOD] Add clear_tokens(); verify per-profile client_id & backfill_me_metadata
│   ├── settings_rpc_validators.py           # [NEW] Pure validators + 22 missing DEFAULT_SETTINGS keys (~280L)
│   ├── settings_rpc_groups.py               # [SPLIT] Keep orchestration/side-effects/safe-mode (~550L)
│   └── supervisor.py                        # [MOD] Fix .plugin lookup + register/unregister_supervised_process helpers (~360L)
├── domains/audio/
│   ├── spotify_client_lifecycle.py          # [NEW] Official Spotify Client + virtual KWin lifecycle (~280L)
│   └── lifecycle.py                         # [SPLIT] librespot lifecycle + re-exports (~540L)
├── features/
│   ├── cutscene.py                          # [MOD] Uses fixed .plugin supervisor + register_process + asyncio subprocess
│   └── equalizer.py                         # [MOD] Uses fixed .plugin supervisor + register_process
├── integrations/
│   ├── mpris/worker_manager.py              # [MOD] register_process for spawned mpris-proxy child
│   └── spotify/
│       ├── oauth_profiles.py                # [NEW] switch_active_profile, login sync, backfill_me_metadata (~240L)
│       └── oauth_server.py                  # [SPLIT] OAuth HTTPS server + logout clear_tokens + re-exports (~580L)
└── rpc/
    ├── audio_mixin.py                       # [UNTOUCHED] Imports lifecycle.* re-exports seamlessly
    └── settings_mixin.py                    # [UNTOUCHED] Imports oauth_server.* re-exports seamlessly

src/
├── contracts/
│   ├── settingsMeta.ts                      # [GEN] Regenerated via scripts/codegen.py (allowlisted)
│   ├── types.ts                             # [GEN] Regenerated via scripts/codegen.py (allowlisted)
│   └── validators.ts                        # [GEN] Regenerated via scripts/codegen.py
├── shared/
│   ├── theme/                               # [NEW] Design-token SSOT (layered beneath themeBus & CSS Loader)
│   │   ├── tokens.ts                        # [NEW] Spacing, type scale, radii, elevation, glass/surface, motion
│   │   ├── css.ts                           # [NEW] Base :root CSS vars + utility classes (no !important)
│   │   └── index.ts                         # [NEW] Barrel exports
│   ├── components/
│   │   └── OAuthQrModal.tsx                 # [NEW] Shared QR modal + isSafeQrLandingUrl + pending_client_id
│   └── hooks/
│       ├── useVgpOnCancel.ts                # [NEW] Systemic DOM vgp_oncancel listener hook
│       └── usePlaybackStatus.ts             # [MOD] Thin adapter over playbackStore + statusSync (no 1.5s interval)
├── core/
│   ├── styles.ts                            # [MOD] Consumes shared/theme/css.ts; fixes --deckify-surface-hover
│   ├── themeBus.ts                          # [MOD] Preserves dynamic accent override + CSS Loader priority
│   ├── pluginRuntime.tsx                    # [MOD] Subscribes oauth_complete/auth_expired -> authStore; starts statusSync
│   └── stores/
│       ├── authStore.ts                     # [MOD] Add needsReauth, pendingClientId fields
│       ├── playbackStore.ts                 # [MOD] Align seq/boot_id gating + optimistic intent protection
│       ├── statusSync.ts                    # [NEW] Single ref-counted poll owner + Decky event bridge (~220L)
│       └── index.ts                         # [MOD] Export statusSync helpers
├── features/
│   ├── local/
│   │   ├── LocalMusicTab.tsx                # [MOD] Replace JSX vgp_oncancel prop with useVgpOnCancel
│   │   └── LocalTrackList.tsx               # [MOD] Replace 2 JSX vgp_oncancel props with useVgpOnCancel
│   ├── onboarding/
│   │   └── OnboardingWizardModal.tsx        # [MOD] Use OAuthQrModal + useVgpOnCancel + fix accent_theme enum
│   ├── settings/
│   │   ├── AccountsCard.tsx                 # [MOD] Replace private OAuthQrModal + JSX vgp_oncancel prop
│   │   ├── BackupConfirmModals.tsx          # [MOD] Replace 2 JSX vgp_oncancel props with useVgpOnCancel
│   │   ├── PrivacyDiagnosticsCard.tsx       # [MOD] Replace JSX vgp_oncancel prop with useVgpOnCancel
│   │   ├── settingsSystemCards.tsx          # [MOD] Replace JSX vgp_oncancel prop with useVgpOnCancel
│   │   └── StorageDashboardCard.tsx         # [MOD] Replace JSX vgp_oncancel prop with useVgpOnCancel
│   └── stats/
│       └── StatsResetModal.tsx              # [MOD] Replace JSX vgp_oncancel prop with useVgpOnCancel
├── app/
│   ├── modal/
│   │   ├── modalCoreHooks.ts                # [MOD] Reuse useVgpOnCancel or keep aligned; verify trigger suppression
│   │   ├── modalInputHandlers.ts            # [MOD] Cover all top-level overlays in handleModalCancelEvent
│   │   ├── modalOverlays.tsx                # [MOD] Apply inert={blocked} consistently across all stacked panes
│   │   └── SteamMenuPositionPickerModal.tsx # [NEW] <ModalRoot> + 3 explicit horizontal rows + useVgpOnCancel
│   ├── overlay/
│   │   └── DeckifyOverlayWrapper.tsx        # [MOD] Read from playbackStore/statusSync (remove 4s setInterval)
│   └── qam/
│       ├── QuickAccessMenu.tsx              # [MOD] Read from playbackStore/authStore (remove 3s setInterval)
│       └── QamQrLoginPanel.tsx              # [MOD] Consume shared OAuthQrModal (keep QR UX parity)
└── index.tsx                                # [MOD] Import SteamMenuPositionPickerModal; wire auth/status lifecycle
```

### Structure Rationale

- **Why `src/shared/theme/` instead of `src/core/theme/`:** `eslint.config.js` permits `core -> shared` (already used by `themeBus.ts` importing `accentTheme.ts`) and forbids `shared -> features/app`. Putting pure tokens in `src/shared/theme/` lets `shared/components/*`, `features/*`, `app/*`, and `core/styles.ts` all consume tokens with zero circular imports and zero coupling to the runtime `themeBus` side-effect layer.
- **Why `src/shared/components/OAuthQrModal.tsx`:** Currently `AccountsCard.tsx` (in `features/settings/`) duplicates a weaker private `OAuthQrModal` while `isSafeQrLandingUrl` lives inside `app/qam/QuickAccessMenu.tsx`. ESLint forbids `features -> app`, so `shared/components/` is the only legal layer reachable by QAM (`app`), Onboarding (`features`), and AccountsCard (`features`).
- **Why `src/shared/hooks/useVgpOnCancel.ts`:** Reached by both `features/*` (8 files with broken JSX `vgp_oncancel` props + 5 files with duplicated listeners) and `app/*` (`SteamMenuPositionPickerModal`, `modalCoreHooks`).
- **Why `statusSync.ts` inside `src/core/stores/`:** Keeps all `get_status` polling, `seq`/`boot_id` monotonicity, optimistic intent protection, and `decky` event-push fan-in in `core`, so `app/overlay/`, `app/qam/`, and `shared/hooks/usePlaybackStatus.ts` all subscribe via `useSyncExternalStore` without violating layering.
- **Why one-way backend splits:** Every split moves cohesive code to a sibling file imported *only* by the original file (never back), guaranteeing zero new Tarjan SCC cycles in `scripts/check_import_layering.py`.

### 800-Line Budget & Import-Layering Verification Matrix

Exact line counts measured with `splitlines()` (matching `scripts/check_file_size.py`):

| File | Current | Status | Split / Target | Post-Change Est. | Layer / Cycle Check |
|------|--------:|--------|----------------|-----------------:|---------------------|
| `py_modules/domains/audio/lifecycle.py` | **804** | **FAIL (>800)** | Split out `spotify_client_lifecycle.py` | ~540 + ~280 | `domains` (rank 2), one-way `lifecycle -> spotify_client_lifecycle`, no cycle |
| `py_modules/integrations/spotify/oauth_server.py` | **798** | **CRITICAL (2L left)** | Split out `oauth_profiles.py` | ~580 + ~240 | `integrations` (rank 2), one-way `oauth_server -> oauth_profiles`, no cycle |
| `py_modules/core/settings_rpc_groups.py` | **760** | **CRITICAL (40L left)** | Split out `settings_rpc_validators.py` (+22 validators) | ~550 + ~280 | `core` (rank 1), `settings_rpc_validators` has ZERO upward imports |
| `py_modules/core/profiles.py` | 703 | Watch (97L left) | Add `clear_tokens()` (~25L) | ~728 | `core` (rank 1), unchanged imports |
| `py_modules/core/supervisor.py` | 322 | OK | Fix `.plugin` + process helpers (~40L) | ~362 | `core` (rank 1), unchanged imports |
| `src/core/stores/*` (6 prod files) | 490 (435 non-empty) | OK (dead code) | Activate + add `statusSync.ts` (~220L) | ~710 total across 7 files | `core`, imports only `contracts` + `@decky/api` + `core/rpcClient` |
| `src/app/overlay/DeckifyOverlay.tsx` | **791** | **Watch (9L left)** | Do not add theme/karaoke bulk inline; extract helpers if touched | <=791 | `app` |
| `src/features/settings/settingsAudioCards.tsx` | **785** | **Watch (15L left)** | Preemptive split target before visual revamp if expanded | <=785 | `features` |
| `src/app/modal/modalOverlays.tsx` | **755** | **Watch (45L left)** | Keep `inert={blocked}` edits tight; extract overlay pane helpers if >780 | <=770 | `app` |
| `py_modules/core/settings_rpc.py` | **758** | Watch (42L left) | No new code needed if validators live in `settings_rpc_validators.py` | 758 | `core` |
| `src/core/pluginRuntime.tsx` | 715 | Watch (85L left) | Add `oauth_complete`/`auth_expired` subscriptions + `statusSync` start (~25L) | ~740 | `core` |

**Note on `scripts/check_import_layering.py`:** `LEGACY_UPWARD_ALLOWLIST` (15 entries) contains `py_modules/core/settings_rpc_groups.py -> (features, integrations)`. Because `settings_rpc_validators.py` stays pure (importing only `contracts`, `core.config`, `core.paths`, and stdlib), it introduces **zero** new allowlist entries.

## Architectural Patterns

### Pattern 1: Single-Source-of-Truth Auth Across `SettingsV2`, `ProfileManager`, and `OAuthQrModal`

**What:** Eliminate split-brain auth state across `settings.json`, `profiles.json`, `tokens.json`, and 3 duplicate QR login UIs.
**Verified gaps found in codebase:**
1. `scopes_version` is missing from `py_modules/contracts/settings.py` (currently `False`), so `SettingsV2` codegen omits it even though `oauth_server.py:116,479` reads/writes it.
2. `oauth_server.py:_complete_oauth_callback` updates `ProfileManager` only on `purpose == "add_account"` (L436); the `purpose == "login"` branch (L469-486) writes only to `self._settings` and never calls `pm.upsert_profile(...)`.
3. `ProfileManager` (`py_modules/core/profiles.py`) has no `clear_tokens()` method; `_logout_spotify_locked()` (`oauth_server.py:207-220`) pops keys from `self._settings` but leaves profile `tokens.json` stale on disk.
4. `switch_active_profile()` (`oauth_server.py:736-741`) only overwrites `settings["spotify_client_id"]` when non-empty, leaving the previous profile's Client ID leaking into the next profile.
5. `backfill_me_metadata()` (`profiles.py:592`) is defined but has **zero** callers in `py_modules/`.
6. `AccountsCard.tsx` defines a private `OAuthQrModal` lacking `isSafeQrLandingUrl`, `pending_client_id` confirm/reject, and `oauth_complete` handling; `isSafeQrLandingUrl` is trapped in `src/app/qam/QuickAccessMenu.tsx`.

**Integration rule:**
- Declare `scopes_version: int = 0` in `py_modules/contracts/settings.py` and re-run `scripts/codegen.py`.
- Add `ProfileManager.clear_tokens(profile_id: str | None = None)` removing token fields atomically (`0o600`).
- In `oauth_profiles.py`, implement `sync_login_profile(plugin, token_data, client_id, scopes_version)` (called for `purpose == "login"`) and `backfill_active_profile_me(plugin)` (single-flight deduplicated by in-flight flag/lock, skipping if `spotify_user_id` is already populated unless empty).
- In `switch_active_profile()`, always restore per-profile `spotify_client_id` (falling back to `""` only if neither `target_tokens` nor `target_public` has one, never retaining the outgoing profile's ID).
- In `src/shared/components/OAuthQrModal.tsx`, export both `isSafeQrLandingUrl` and `<OAuthQrModal>` (re-export `isSafeQrLandingUrl` from `QuickAccessMenu.tsx` if needed for test compatibility until `src/phase49FrontendMedium.test.ts` is updated).

### Pattern 2: Consolidated Store + Backend Event Push (3 Poll Loops -> 1)

**What:** Activate the currently unused `src/core/stores/` (0 external imports today; 490 total / 435 non-empty lines) and replace all 3 independent `get_status` `setInterval` loops:
- `src/app/overlay/DeckifyOverlayWrapper.tsx:292` (4000 ms)
- `src/app/qam/QuickAccessMenu.tsx:292` (3000 ms)
- `src/shared/hooks/usePlaybackStatus.ts:299` (1500 ms)

**Design (`src/core/stores/statusSync.ts`):**
- Reference-counted lifecycle: `acquireStatusSync(consumer: "modal" | "qam" | "overlay")` increments a consumer set and picks the fastest active cadence (`modal` = 1500 ms, `qam` = 3000 ms, `overlay` = 4000 ms — paused when `document.hidden` or eco sleep is active). Releasing a consumer steps down or stops the timer cleanly.
- Single global `decky` event listener set owned by `statusSync` / `pluginRuntime`:
  - `librespot_event` -> updates `playbackStore` immediately (`isPlaying`, `progressMs`, `durationMs`, `volumePercent`) and schedules a debounced status reconciliation only when track identity changes.
  - `track_metadata` -> updates `playbackStore.currentTrack`, `durationMs`, `isLiked`.
  - `settings_changed` -> patches `settingsStore`.
  - `oauth_complete` -> calls `markAuthenticated(...)` on `authStore` and triggers immediate `refreshStatusNow()`.
  - `auth_expired` -> calls `markUnauthenticated("auth_expired")` on `authStore`.
  - `profiles_changed` -> refreshes `authStore` + invalidates per-profile status state.
- Preserves existing `seq`/`boot_id` monotonicity (`shouldAcceptSeq`) and `usePlaybackStatus()`'s optimistic intent-protection window (`beginOptimisticIntent`) so seek/play toggles never rubberband.

```typescript
// src/core/stores/statusSync.ts (pattern sketch)
export type StatusConsumer = "modal" | "qam" | "overlay";
const CADENCE_MS: Record<StatusConsumer, number> = {
  modal: 1500,
  qam: 3000,
  overlay: 4000,
};

export function acquireStatusSync(consumer: StatusConsumer): () => void {
  // Adds consumer token, ensures Decky event bridge is mounted,
  // adjusts single setInterval to min(active CADENCE_MS), runs initial fetch if stale.
  // Returns idempotent release() that steps down or tears down timer + listeners at 0.
}
```

**Trade-off:** Using a single ref-counted `statusSync` module instead of keeping per-component polling cuts idle background RPC traffic by ~60–70% and prevents stale/conflicting status snapshots between QAM, Modal, and Overlay while keeping `usePlaybackStatus()`'s public return signature compatible with existing callers and tests.

### Pattern 3: Systemic `vgp_oncancel` DOM Hook & Modal-Stack `inert` Isolation

**What:** React silently ignores custom lowercase event props like `{...({ vgp_oncancel: fn })}`. The codebase currently has **10 broken JSX `vgp_oncancel` prop sites across 8 files** (`LocalMusicTab.tsx:631`, `LocalTrackList.tsx:80,239`, `AccountsCard.tsx:98`, `BackupConfirmModals.tsx:381,450`, `PrivacyDiagnosticsCard.tsx:93`, `settingsSystemCards.tsx:94`, `StorageDashboardCard.tsx:82`, `StatsResetModal.tsx:76`), while `SteamMenuPositionPickerModal` (`src/index.tsx:70`) lacks `<ModalRoot>` and places a 3×3 CSS `grid` inside `<Focusable flow-children="horizontal">`, breaking spatial D-pad navigation.

```typescript
// src/shared/hooks/useVgpOnCancel.ts
import { useEffect, useRef, type RefObject } from "react";

export function useVgpOnCancel(
  ref: RefObject<HTMLElement | null>,
  onCancel: () => void,
  enabled = true,
): void {
  const cbRef = useRef(onCancel);
  cbRef.current = onCancel;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const handler = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      (e as { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.();
      cbRef.current();
    };
    el.addEventListener("vgp_oncancel", handler, false);
    return () => el.removeEventListener("vgp_oncancel", handler, false);
  }, [ref, enabled]);
}
```

**Modal stack rules:**
1. Every sub-modal container attaches `useVgpOnCancel(modalRef, onClose)` and stops propagation so pressing `B` pops **one** modal instead of dismissing the entire `DeckifyExpandedModal`.
2. `modalOverlays.tsx` applies `inert={blocked}` (plus `tabIndex={blocked ? -1 : undefined}` and `pointerEvents: blocked ? "none" : "auto"`) to every occluded background layer — not just `renderTvSplitSection` (currently the only site using `inert={blocked}`, L121).
3. `handleModalCancelEvent` (`modalInputHandlers.ts:269`) and trigger suppression (`useModalTriggerWiring`) check a single derived `isOverlayBlocking` boolean covering all top-level overlays (Jam QR, engine switch download, CRUD modals, Track/Collection action modals, `OAuthQrModal`, confirm modals).
4. `SteamMenuPositionPickerModal` moves to `src/app/modal/SteamMenuPositionPickerModal.tsx`, wraps content in `<ModalRoot>`, renders 3 explicit `<Focusable flow-children="horizontal">` rows inside `<Focusable flow-children="column">` (never CSS `grid` for D-pad focus), and uses `useVgpOnCancel`.

### Pattern 4: Safe One-Way Backend Splits (Zero New Cycles)

Exact split boundaries honoring existing repo naming conventions (`settings_rpc_storage.py`, `oauth_html.py`):

1. **`py_modules/domains/audio/lifecycle.py` (804L -> ~540L) + `spotify_client_lifecycle.py` (~280L):**
   - Move to `spotify_client_lifecycle.py`: `_KWIN_BIN`, `_FLATPAK_BIN`, `_wait_proc_nonblocking`, `_write_spotify_client_prefs`, `_sync_spotify_client_quality_cdp`, `_sync_spotify_client_crossfade_cdp`, `start_spotify_client`, `stop_spotify_client`, `_kill_stale_kwin_spotify`, `_kill_spotify_client`.
   - Keep in `lifecycle.py`: `_is_verified_librespot_pid`, private dir helpers, `start_librespot`, `stop_librespot`, `_kill_librespot`, `_kill_stale_librespot`, `_write_pid`, `_clear_pid`, `_monitor_process`.
   - `lifecycle.py` imports and re-exports moved symbols so `py_modules/rpc/audio_mixin.py` requires **zero** edits.
   - `spotify_client_lifecycle.py` never imports from `lifecycle.py` (calls `self._stop_monitor()` / `self._kill_librespot()` via `self`).
2. **`py_modules/core/settings_rpc_groups.py` (760L -> ~550L) + `settings_rpc_validators.py` (~280L):**
   - Move to `settings_rpc_validators.py`: pure key sets (`_BOOL_SETTING_KEYS`, `_STRICT_BOOL_SETTING_KEYS`, `_INT_CLAMP_SETTINGS`, `_FLOAT_DURATION_KEYS`, `_FLOAT_RANGE_SETTINGS`, `_STRICT_ENUM_SETTINGS`), regex/validation helpers, and **all 22 missing `DEFAULT_SETTINGS` keys**:
     - Audio features: `audio_features_badges_enabled`, `audio_features_external_fallback`, `audio_features_key_format`
     - Latency: `audio_latency_offset_ms`, `sink_latency_offsets`
     - Auto-mute / sink loss: `auto_mute_action`, `auto_mute_on_overlay`, `auto_pause_on_sink_loss`
     - Bluetooth: `bluetooth_audio_profiles`
     - Cutscene: `cutscene_action`, `cutscene_auto_pause_enabled`, `cutscene_duck_pct`, `cutscene_hold_ms`, `cutscene_resume_ms`, `cutscene_threshold_db`
     - EQ preamp: `eq_preamp_db`, `eq_preamp_mode`
     - Lyrics: `lyrics_karaoke_enabled`, `lyrics_translation_enabled`
     - Normalisation / onboarding / i18n: `normalisation_gain_type`, `onboarding_completed`, `ui_language`
   - Keep in `settings_rpc_groups.py`: `_normalize_setting` dispatcher, side-effect triggers (`equalizer`, `dock`, `mpris`, `eco`, `spectrum`), and safe-mode RPCs.
3. **`py_modules/integrations/spotify/oauth_server.py` (798L -> ~580L) + `oauth_profiles.py` (~240L):**
   - Move to `oauth_profiles.py`: `_update_active_profile_tokens`, `_get_profile_switch_lock`, `switch_active_profile`, `handle_active_steam_user`, plus new `sync_login_profile` and `backfill_active_profile_me`.
   - Keep in `oauth_server.py`: `start_oauth`, `get_auth_status`, pending `client_id` RPCs, `logout_spotify`, HTTP connection/callback handlers, `_ensure_token`, and re-exports of `switch_active_profile` and `handle_active_steam_user` so `py_modules/rpc/settings_mixin.py` requires **zero** edits.
   - Shared lock `_get_token_lifecycle_lock` stays in `py_modules/integrations/spotify/auth.py` (rank 2, one-way).

### Pattern 5: `TaskSupervisor` `.plugin` Lookup & `runuser` Process-Group Reaping

**Verified bugs:**
- `py_modules/core/supervisor.py:282` checks only `getattr(target, "_plugin", None)`. **7 classes across 6 files** store `self.plugin = plugin` instead: `VolumeFader`, `VoiceActivityDetector` (`volume_fader.py`), `BluetoothProfileManager` (`bluetooth_profiles.py`), `CutsceneDetector` (`cutscene.py`), `EqualizerManager` (`equalizer.py`), `SoundtrackManager` (`soundtrack.py`), and `VoiceService` (`voice/service.py`). All of them silently fall back to bare `asyncio.create_task()`, escaping `TaskSupervisor` quarantine and shutdown cancellation.
- `register_process()` (`supervisor.py:216`) has **zero** callers anywhere outside `supervisor.py`.
- `start_spotify_client()` spawns `kwin_wayland` (`lifecycle.py:324`) and `flatpak run ... spotify` (`lifecycle.py:359`) without `start_new_session=True`. Without `start_new_session=True`, `os.getpgid(pid) != pid`, so `terminate_process_tree()` cannot `os.killpg()` the `runuser` child tree, leaving orphaned audio/display processes on reload.

**Fix:**
1. In `_resolve_supervisor()`, check both `"_plugin"` and `"plugin"` attributes (including each object's `_supervisor` and `_ctx.supervisor`).
2. Add `register_supervised_process(target, proc)` and `unregister_supervised_process(target, proc)` helpers in `supervisor.py` (mirroring `spawn_supervised()`).
3. Pass `start_new_session=True` on all long-lived `runuser` subprocess spawns (`kwin_wayland`, `spotify_client`, `librespot`, `equalizer` filter-chain, `cutscene` `parec`, `mpris-proxy`), register immediately, unregister on exit, and reap via `terminate_process_tree(proc)` in `_kill_librespot()` / `_kill_spotify_client()` while retaining `_is_verified_librespot_pid()` for stale PID-file cleanup.

### Pattern 6: Layered Design-Token Architecture Beneath Dynamic Accent & CSS Loader

**Cascade order (lowest to highest priority):**
1. **SteamOS native `--gp*` variables** (provided by GamepadUI CEF).
2. **`src/shared/theme/css.ts` via `src/core/styles.ts`** (`<style id="deckify-semantic-tokens">`): defines base layout/surface/spacing/radius/typography/elevation/motion tokens (`--deckify-space-*`, `--deckify-radius-*`, `--deckify-text-*`, `--deckify-surface-1..3`, `--deckify-border-subtle`, `--deckify-shadow-*`, `--deckify-ease-*`). Uses **no `!important`** and fixes the `styles.ts:8` `--deckify-surface-hover: var(--gpSystemLightGrey, ...)` collision so `themeBus.ts` doesn't need its inline workaround.
3. **CSS Loader user themes** (SteamOS Decky CSS Loader): inject stylesheets overriding `:root` `--deckify-*` or `.deckify-*` utility classes cleanly because base tokens are low-specificity `:root` rules and components avoid inline hard-coded hex colors.
4. **Dynamic album-art accent override (`src/core/themeBus.ts`)**: updates only `--deckify-accent`, `--deckify-accent-rgb`, `--deckify-accent-transition`, and `--deckify-focus-ring` across all registered CEF `Document` objects (`registerThemeDocument`). Eco mode sets `--deckify-accent-transition: none`.

## Data Flow

### Auth & Profile Persistence Flow

```text
User scans QR in OAuthQrModal (shared, QAM/Onboarding/AccountsCard)
    │  validates landing_url via isSafeQrLandingUrl()
    ▼
Phone POST /pending-client-id (in-memory nonce-bound) ──► Deck RPC confirm_pending_client_id
    │                                                           │
    ▼                                                           ▼
Spotify PKCE /callback ──► oauth_server._complete_oauth_callback()
    │  purpose="login":       sync_login_profile() -> ProfileManager.upsert_profile()
    │                         + persist spotify_client_id + scopes_version (SettingsV2)
    │                         + atomic 0o600 tokens.json + settings.json
    │  purpose="add_account": existing upsert_profile(make_active=False)
    ▼
decky.emit("oauth_complete") / decky.emit("profiles_changed")
    ▼
pluginRuntime.tsx ──► authStore.markAuthenticated() + statusSync.refreshNow()
    ▼
OAuthQrModal auto-closes across whichever host opened it (QAM / Onboarding / AccountsCard)

Logout:
  logout_spotify() ──► ProfileManager.clear_tokens(active_id)
                   ──► clear settings.json tokens + spotify_client_id
                   ──► authStore.markUnauthenticated()
```

### Playback Status & Event-Push Flow (Consolidated)

```text
Backend (librespot --onevent / polling / FSM / settings / auth)
    │  decky.emit("librespot_event" | "track_metadata" | "settings_changed"
    │             | "oauth_complete" | "auth_expired" | "profiles_changed")
    ▼
src/core/stores/statusSync.ts (SINGLE event bridge + min-cadence get_status timer)
    ├── modal open  ──► 1500ms  ┐
    ├── QAM open    ──► 3000ms  ├── single setInterval = min(active cadences)
    └── overlay on  ──► 4000ms  ┘   (paused on document.hidden / eco sleep)
    │
    ▼  (seq / boot_id monotonic merge + optimistic intent guard)
playbackStore / authStore / settingsStore  (useSyncExternalStore)
    ├── usePlaybackStatus()         (adapter for DeckifyExpandedModal)
    ├── QuickAccessMenu             (selector subscription)
    └── DeckifyOverlayWrapper       (selector subscription)
```

### Modal Cancel & `inert` Isolation Flow

```text
Gamepad B press ──► SteamOS fires DOM "vgp_oncancel" on focused element
    ▼
useVgpOnCancel (innermost active sub-modal)
    ├── preventDefault() + stopPropagation() + stopImmediatePropagation()
    └── pops ONE modal layer ──► background panes revert inert={false}
```

### Dependency-Ordered Build Sequence

| Order | Workstream | Files Touched | Why This Order |
|------:|------------|---------------|----------------|
| **1** | **CI/Gate Unblock & Preemptive Splits** | `lifecycle.py` -> `spotify_client_lifecycle.py`; `settings_rpc_groups.py` -> `settings_rpc_validators.py`; `oauth_server.py` -> `oauth_profiles.py` | Unblocks `check_file_size.py` (currently failing at 804L) and creates headroom in `oauth_server.py` (798L) and `settings_rpc_groups.py` (760L) before adding any code |
| **2** | **Contracts & SSOT Codegen** | `py_modules/contracts/settings.py` (`scopes_version`), `py_modules/contracts/rpc.py` (`has_acp5x`, `effective_latency_offset_ms`), run `scripts/codegen.py` | Regenerates `default_settings_gen.py`, `src/contracts/types.ts`, `settingsMeta.ts`, `validators.ts` so both backend and frontend build on identical schemas |
| **3** | **Backend Core Hardening** | `supervisor.py` (`.plugin` + `register_supervised_process`), `profiles.py` (`clear_tokens`), `settings_rpc_validators.py` (+22 validators), `lifecycle.py` / `spotify_client_lifecycle.py` (`start_new_session=True` + `register_process` + `killpg`), `cutscene.py`, `equalizer.py`, `mpris/worker_manager.py` | Fixes silent task/process leakage and missing validators before auth/status changes rely on them |
| **4** | **Auth SSOT Backend** | `oauth_profiles.py` (`sync_login_profile`, `backfill_active_profile_me`, `spotify_client_id` restore), `oauth_server.py` (`logout_spotify` -> `clear_tokens`) | Backend auth truth must exist before frontend `authStore` and `OAuthQrModal` consume it |
| **5** | **Frontend Foundation (`shared/` + `core/`)** | `src/shared/theme/*`, `src/shared/hooks/useVgpOnCancel.ts`, `src/shared/components/OAuthQrModal.tsx`, `src/core/styles.ts`, `src/core/themeBus.ts`, `src/core/stores/statusSync.ts`, `src/core/pluginRuntime.tsx` | All `shared` primitives precede `features`/`app` consumers (respects ESLint `app -> features -> core/shared`) |
| **6** | **Frontend Consumers & Modal Fixes** | Migrate `usePlaybackStatus`, `QuickAccessMenu`, `DeckifyOverlayWrapper` off 3 poll loops; migrate `QamQrLoginPanel`, `OnboardingWizardModal`, `AccountsCard` to `OAuthQrModal` (fix Onboarding `accent_theme`); replace 10 JSX `vgp_oncancel` props; add `inert={blocked}` in `modalOverlays.tsx`; extract `SteamMenuPositionPickerModal` | Consumes Step 5 primitives with zero circular deps |
| **7** | **Full-App Visual Revamp** | Apply `src/shared/theme/` tokens across QAM, Sidebar, Now Playing, Library, Lyrics, TV Split-View, Settings, Modals, Overlay (watch 800L on `DeckifyOverlay.tsx` & `settingsAudioCards.tsx`) | Safe once base tokens, `themeBus`, and modal primitives are stable; preserves dynamic accent & CSS Loader overrides |
| **8** | **Verification & Live Canary** | `check_file_size.py`, `check_import_layering.py`, `scripts/codegen.py --check`, ESLint, Vitest, pytest, `node scripts/build-cdp-bundle.mjs` + Steam Machine CDP verification | Validates all 6 integrations together on live SteamOS GamepadUI |

## Scaling Considerations

Deckify is a single-user local SteamOS plugin; scaling bottlenecks are **CPU/GPU frame-pacing, Spotify Web API 429 limits, and Steam CEF memory**, not multi-tenant traffic.

| Concern | Current Bottleneck | v0.9.0-beta.3 Adjustment |
|---------|--------------------|--------------------------|
| `get_status` RPC polling | 3 independent loops (1.5s + 3s + 4s = ~1.25 req/s overlapping) | Single ref-counted `statusSync` (`min` cadence) + instant event-push updates |
| Event-loop blocking | Sync SQLite/subprocess calls | Keep `lifecycle.py` / `cutscene.py` async subprocess + off-loop DB writes |
| Subprocess orphans on reload | `runuser` spawned without `start_new_session=True` or `register_process()` | Session-leader spawning + `TaskSupervisor` process-group reaping |
| Multi-document CSS overrides | Redundant inline `--deckify-surface-hover` patches | Clean `:root` base tokens in `shared/theme/css.ts`; `themeBus` only updates accent/motion vars on signature change |

## Anti-Patterns

### Anti-Pattern 1: JSX `vgp_oncancel` Props
**What people do:** `<Focusable {...({ vgp_oncancel: onClose } as Record<string, unknown>)}>`
**Why it's wrong:** React does not attach DOM listeners for unknown lowercase custom event names; the handler never fires and `B` dismisses the parent modal instead.
**Do this instead:** Use `useVgpOnCancel(containerRef, onClose)` backed by `el.addEventListener("vgp_oncancel", ...)`.

### Anti-Pattern 2: CSS `grid` Inside SteamOS `<Focusable flow-children="horizontal">`
**What people do:** `display: "grid", gridTemplateColumns: "repeat(3, 1fr)"` inside a single `flow-children="horizontal"` container (as in `SteamMenuPositionPickerModal`).
**Why it's wrong:** GamepadUI's spatial D-pad navigator expects explicit row/column `flow-children` containers; grid cells cause erratic vertical focus jumps.
**Do this instead:** Nest 3 explicit `<Focusable flow-children="horizontal">` row containers inside a `<Focusable flow-children="column">` inside `<ModalRoot>`.

### Anti-Pattern 3: Importing Across Layer Boundaries to Reuse Helpers
**What people do:** Importing `isSafeQrLandingUrl` from `app/qam/QuickAccessMenu.tsx` inside `features/settings/AccountsCard.tsx`, or moving `settings_rpc_groups.py` side effects into a new `core` file with extra `features`/`integrations` imports.
**Why it's wrong:** Fails ESLint `no-restricted-imports` and `scripts/check_import_layering.py` (allowlist may only shrink).
**Do this instead:** Promote shared UI/utils to `src/shared/`, keep new backend validator files pure (rank 0–1 deps only), and split files strictly one-way to prevent new SCC cycles.

### Anti-Pattern 4: Hard-Coded Hex or `!important` Over Theme Tokens
**What people do:** Setting inline `style={{ background: "#1c1c1c" }}` or `!important` rules in `<style>` during the UI revamp.
**Why it's wrong:** Breaks SteamOS Decky CSS Loader user themes and dynamic album-art accent propagation across `QuickAccess_uid2` and Big Picture Mode documents.
**Do this instead:** Reference `var(--deckify-*, fallback)` tokens from `src/shared/theme/` and keep dynamic overrides restricted to `themeBus.ts`.

### Anti-Pattern 5: Growing Already-Near-Budget Files Before Splitting
**What people do:** Adding the 22 validators directly to `settings_rpc_groups.py` (760L) or login-profile sync to `oauth_server.py` (798L).
**Why it's wrong:** Immediately trips `scripts/check_file_size.py` (>800L hard CI failure) and blocks unrelated PRs.
**Do this instead:** Execute the 3 one-way backend splits in Step 1 before feature edits.

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| Spotify OAuth 2.0 PKCE | Local HTTPS server (`oauth_server.py`) with nonce-bound LAN QR + Deck-confirmed `pending_client_id` | Never persist `client_id` over LAN HTTP; persist per-profile `spotify_client_id` and `scopes_version` atomically with `0o600` |
| `librespot` / Official Spotify Flatpak | Spawned via `runuser -u deck -- env ...` with `LD_LIBRARY_PATH` stripped | Must use `start_new_session=True` + `register_supervised_process()` so `os.killpg` reaps child trees cleanly |
| SteamOS Decky CSS Loader | Cascade over `<style id="deckify-semantic-tokens">` `:root` custom properties | Zero `!important` in base tokens; `themeBus` sets `--deckify-accent*` per registered CEF `Document` |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| `src/app` + `src/features` ↔ `src/core/stores` | `useSyncExternalStore` hooks + `acquireStatusSync()` | Replaces 3 independent `setInterval` poll loops; single owner for Decky event push |
| `src/features` ↔ `src/shared` | Direct imports (`OAuthQrModal`, `useVgpOnCancel`, `theme/`) | ESLint-enforced one-way boundary |
| `src/core` ↔ `src/shared` | `styles.ts` -> `shared/theme/css.ts`; `themeBus.ts` -> `shared/utils/accentTheme.ts` | Legal under `eslint.config.js` |
| `py_modules/rpc` ↔ `lifecycle` / `oauth_server` | Direct calls via re-exports | `audio_mixin.py` and `settings_mixin.py` need zero import changes after splits |
| `py_modules/features/*` ↔ `core/supervisor.py` | `spawn_supervised()` + `register_supervised_process()` | Fixed `_resolve_supervisor()` checks both `_plugin` and `plugin` |
| `py_modules/contracts/settings.py` ↔ TS/Py generated files | `scripts/codegen.py` | Adding `scopes_version` here updates `default_settings_gen.py`, `types.ts`, `settingsMeta.ts`, `validators.ts` |

## Sources

- Repository gates: [`scripts/check_file_size.py`](file:///C:/Users/djdje/Deckify/scripts/check_file_size.py), [`scripts/check_import_layering.py`](file:///C:/Users/djdje/Deckify/scripts/check_import_layering.py), [`eslint.config.js`](file:///C:/Users/djdje/Deckify/eslint.config.js)
- Backend core & splits: [`py_modules/core/supervisor.py`](file:///C:/Users/djdje/Deckify/py_modules/core/supervisor.py), [`py_modules/core/lifecycle_orchestrator.py`](file:///C:/Users/djdje/Deckify/py_modules/core/lifecycle_orchestrator.py), [`py_modules/core/profiles.py`](file:///C:/Users/djdje/Deckify/py_modules/core/profiles.py), [`py_modules/core/settings_rpc_groups.py`](file:///C:/Users/djdje/Deckify/py_modules/core/settings_rpc_groups.py), [`py_modules/core/default_settings_gen.py`](file:///C:/Users/djdje/Deckify/py_modules/core/default_settings_gen.py), [`py_modules/contracts/settings.py`](file:///C:/Users/djdje/Deckify/py_modules/contracts/settings.py), [`py_modules/domains/audio/lifecycle.py`](file:///C:/Users/djdje/Deckify/py_modules/domains/audio/lifecycle.py), [`py_modules/integrations/spotify/oauth_server.py`](file:///C:/Users/djdje/Deckify/py_modules/integrations/spotify/oauth_server.py)
- Frontend stores, polling, modals & theme: [`src/core/stores/index.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/index.ts), [`src/core/stores/storeFactory.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/storeFactory.ts), [`src/core/stores/playbackStore.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/playbackStore.ts), [`src/core/stores/authStore.ts`](file:///C:/Users/djdje/Deckify/src/core/stores/authStore.ts), [`src/core/styles.ts`](file:///C:/Users/djdje/Deckify/src/core/styles.ts), [`src/core/themeBus.ts`](file:///C:/Users/djdje/Deckify/src/core/themeBus.ts), [`src/shared/utils/accentTheme.ts`](file:///C:/Users/djdje/Deckify/src/shared/utils/accentTheme.ts), [`src/app/overlay/DeckifyOverlayWrapper.tsx`](file:///C:/Users/djdje/Deckify/src/app/overlay/DeckifyOverlayWrapper.tsx), [`src/app/qam/QuickAccessMenu.tsx`](file:///C:/Users/djdje/Deckify/src/app/qam/QuickAccessMenu.tsx), [`src/app/qam/QamQrLoginPanel.tsx`](file:///C:/Users/djdje/Deckify/src/app/qam/QamQrLoginPanel.tsx), [`src/shared/hooks/usePlaybackStatus.ts`](file:///C:/Users/djdje/Deckify/src/shared/hooks/usePlaybackStatus.ts), [`src/app/modal/modalOverlays.tsx`](file:///C:/Users/djdje/Deckify/src/app/modal/modalOverlays.tsx), [`src/app/modal/modalInputHandlers.ts`](file:///C:/Users/djdje/Deckify/src/app/modal/modalInputHandlers.ts), [`src/app/modal/modalCoreHooks.ts`](file:///C:/Users/djdje/Deckify/src/app/modal/modalCoreHooks.ts), [`src/features/settings/AccountsCard.tsx`](file:///C:/Users/djdje/Deckify/src/features/settings/AccountsCard.tsx), [`src/index.tsx`](file:///C:/Users/djdje/Deckify/src/index.tsx)

---
*Architecture research for: Deckify v0.9.0-beta.3*
*Researched: 2026-12-29*
