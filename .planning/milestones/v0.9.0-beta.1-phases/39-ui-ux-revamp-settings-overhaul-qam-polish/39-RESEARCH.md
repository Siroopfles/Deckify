# Phase 39: UI/UX Revamp, Settings Overhaul & QAM Polish - Research

**Researched:** 2026-12-13
**Domain:** React 19 / `@decky/ui` GamepadUI Frontend, Python 3.11+ Decky RPC Backend, Steam CEF CSP & Controller Navigation
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Use **category pills at the top** showing **one category at a time** (controller/D-pad friendly, avoids long vertical scroll).
- **D-02:** Start from the 6 base categories: `General`, `Playback & Engine`, `Audio & DSP`, `Appearance & HUD`, `Controls & Chords`, and `System & Storage`. The planner/executor may add or refine categories based on the actual cards currently inside `src/features/settings/SettingsTab.tsx`.
- **D-03:** **Live search searches across all categories simultaneously** — typing ignores the active pill and renders matching cards/settings with a subtle category label above each match.
- **D-04:** Remember the last selected category pill **in-memory per session** (resets to `General` after a full restart).
- **D-05:** Support **L1/R1 (LB/RB)** switching between category pills *in addition to* D-pad left/right on the pills, **only after explicitly checking for conflicts** with `DeckifyExpandedModal` top-level tab navigation. If L1/R1 conflicts with main tabs, resolve cleanly without breaking existing tab switching.
- **D-06:** **Decompose `src/features/settings/SettingsTab.tsx`** (~2,293 lines) into per-category components under `src/features/settings/` plus a shared search/metadata registry. — **Reversibility:** costly — splits a heavily referenced component and its tests across multiple files.
- **D-07:** **No autofocus on the search field** — only open the Steam Deck On-Screen Keyboard (OSK) when the user explicitly presses `A` on the search bar, and show a `Clear` (`X`) button next to the input whenever text is present.
- **D-08:** Use **direct per-cache `Clear` buttons with toast feedback**, and guard **`Clear All`** and **`Offline / Spotify Client Cache`** with a **confirmation modal**.
- **D-09:** Render an **extended graphical usage view** (visual breakdown bar + per-cache size/file rows) **plus free disk space on `/home/deck`** (via `os.statvfs`).
- **D-10:** Show 4 storage categories: **Image cache**, **Lyrics (`.lrc`) cache**, **Spotify client/engine cache** (`librespot`/`spotifyd` audio cache), and a **read-only Offline Downloads summary** linking to the Offline section.
- **D-11:** **Calculate directory sizes lazily** only when the `System & Storage` category is opened, plus a manual **Refresh** button (zero startup/background overhead).
- **D-12:** Auto-show on first run (**no `onboarding_completed` flag AND not logged in**), and provide a **`Run Setup Wizard`** button in `Settings > General` to re-launch it at any time.
- **D-13:** **4-step wizard flow**:
  1. Language & Theme (`en`/`nl` etc. + `Dynamic Album Glow`)
  2. Spotify Login (QR / OAuth)
  3. Playback Engine (`librespot` vs `spotifyd`)
  4. Audio Defaults (volume, bitrate, ducking toggle) + Done summary
- **D-14:** Users may always **skip** (`"Skip for now"`), which immediately persists `onboarding_completed = true` so it does not nag again; re-run remains available in `Settings > General`.
- **D-15:** Render the wizard inside the **Expanded Modal** as a centered wizard card with a step indicator (plenty of room for QR code, theme preview, and controller focus).
- **D-16:** Pressing `Y` (`onSecondary` in `src/core/steamMenu.tsx`) opens a **compact picker/dropdown with positions `1–9`** so the user can jump directly to any position, persisted in `DECKIFY_MENU_POSITION` (`localStorage`).
- **D-17:** Add a **`"Move to Folder..."`** button in `CollectionActionModal` that opens a compact picker listing existing folders, **`"Root (No Folder)"`**, and a **`"+ New Folder"`** option, wired to the existing `manage_playlist_folder` backend logic.
- **D-18:** Perform a **visual refresh of `QuickAccessMenu.tsx`** keeping all existing controls: tighter spacing, more consistent section cards, crisper transport buttons, and compact pinned playlist pills inspired by native Decky / Steamcord hierarchy.
- **D-19:** Investigate the `2026-11-21` Decky Loader breakage todo live on the Steam Machine (read-only SSH/logs), document root cause/fix, close the todo, **and add a compact read-only Decky Loader / CEF health status row** inside `System & Storage`.
- **D-20:** Add all new Phase 39 user-facing strings to **all 9 supported locales** (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) via the typed `TranslationKey` system so i18n contract checks stay 100% green.

### the agent's Discretion
- Exact grouping of minor individual setting fields across the 6+ categories in `SettingsTab` (D-02).
- Exact L1/R1 conflict resolution after inspecting `DeckifyExpandedModal` tab bindings (D-05).
- Specific spacing, typography, and border-radius values for the QAM visual refresh using existing semantic CSS tokens (`--deckify-accent`, etc.).

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| UI-01 | Categorized, searchable `SettingsTab` overhaul with clear grouping, live search filtering, and zero controller focus traps. | Full inventory of `src/features/settings/SettingsTab.tsx` (2,293 lines) mapped to 6 categories; confirmed L1/R1 conflict with `DeckifyExpandedModal.tsx:368-369` and confirmed L2/R2 are free on `"engine"` mode. |
| UI-02 | Cache & Storage dashboard showing disk usage for image cache, lyrics `.lrc` cache, and Spotify client cache with targeted Clear Cache actions. | Verified exact cache paths (`IMAGE_CACHE_DIR`, `LYRICS_CACHE_DIR`, `SPOTIFY_CLIENT_CACHE_DIR`), existing `get_disk_free_bytes()` (`os.statvfs` + Windows fallback), `StorageService.clear_all_cache()`, and `clear_lyrics_cache()`. |
| UI-03 | First-Run Onboarding Wizard guiding new users through authentication, engine choice, and audio defaults. | Identified `DeckifyExpandedModal.tsx:3081-3106` (`renderDeckifyModalBundle` / `renderBundleOverlays`) as the exact centered overlay mount point and `scripts/codegen.py` for regenerating `src/contracts/settingsMeta.ts` after adding `onboarding_completed`. |
| UI-04 | Wire Steam Menu `Y`-button live position switch (`onSecondary` in `src/core/steamMenu.tsx` / `src/index.tsx`, positions 1–9 persisted in `localStorage`). | Confirmed `src/core/steamMenu.tsx:129-134` already supports `onSecondary?: () => void`, while `src/index.tsx:187-193` does not pass it yet. |
| UI-05 | Add `"Move to Folder..."` UI in `PlaylistsTab` / `CollectionActionModal` wired to existing `manage_playlist_folder` backend logic. | Verified exact backend signature in `py_modules/domains/library/playlists.py:528-602` supporting `save`, `create`, `rename`, `delete`, `add_playlist`, `remove_playlist` and `rpcClient.managePlaylistFolder`. |
| UI-06 | Phase 999.1 QAM UX/styling polish + investigate Decky Loader breakage after Steam update (`2026-11-21`). | Verified QAM semantic CSS tokens (`--deckify-accent`, `--deckify-accent-rgb`, `focusHalo`) in `src/app/qam/QuickAccessMenu.tsx` (1,808 lines) and documented the read-only live Steam Machine investigation + compact health row in `System & Storage`. |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Steam CEF CSP**: Never render direct external image URLs (`https://i.scdn.co/`); always use `DeckifyImage` / Base64 proxy.
- **GamepadUI Spatial Navigation**: Horizontal pill/button rows MUST use `flow-children="horizontal"` (never `"row"`).
- **Process Environment Isolation**: Always strip `LD_LIBRARY_PATH` before launching subprocesses in Python backend.
- **Decky Sandbox**: Never use `sys.modules[__name__]` directly (`__name__ == "_"`); use `sys.modules.get(__name__)` with fallback.
- **PipeWire Isolation**: Never touch `steamwebhelper` / `Chromium` sink-inputs.
- **RPC Discipline**: Zero raw `callable()` calls outside `src/core/rpcClient.ts`. Keep `rpcClient.ts <-> RPC_SPECS <-> main.Plugin` 1:1 aligned (`tests/contract/test_plugin_api.py`).
- **Thresholds**: Do NOT relax `vitest.config.ts` (95% on `src/core/**`, `src/contracts/**`), `pytest --cov-fail-under=95`, `ruff`, `mypy strict`, or `1.50 MB` bundle budget.
- **Live Verification**: UI checks on the Steam Machine MUST use `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` with a new `scripts/cdp-tests/NN-<feature>.mjs` module.

## Summary

Phase 39 is a pure internal refactor + UI/UX polish phase using **zero new external packages** (all capabilities are built with the existing React 19, `@decky/ui`, `react-icons`, `qrcode.react`, `valibot`, and Python 3.11+ pure-stdlib stack). Every major hook point requested in `39-CONTEXT.md` already exists in the codebase: `steamMenu.tsx` already accepts `onSecondary`, `py_modules/core/config.py` already implements `get_disk_free_bytes()` with `os.statvfs`, `py_modules/domains/library/playlists.py` already implements `manage_playlist_folder` with `add_playlist` / `remove_playlist` / `create`, and `src/i18n/` enforces 100% key parity across all 9 locales via `src/i18n/i18n.test.ts`.

The single most important architectural discovery is the **confirmed L1/R1 (LB/RB) conflict** in `src/app/modal/DeckifyExpandedModal.tsx:368-369`, where `handleGamepadAction` unconditionally binds `L1` and `R1` to `ctx.cycleMode(-1)` / `ctx.cycleMode(1)` (and the button legend displays `LB: Prev Tab` / `RB: Next Tab`). Meanwhile, `LIST_TRIGGER_MODES` (`lines 247-249`) **excludes** `"engine"` (Settings), which means **L2/R2** are completely free inside `SettingsTab` — making D-pad Left/Right on category pills + L2/R2 quick category switching the cleanest zero-conflict resolution (while keeping L1/R1 reserved for top-level modal tabs).

**Primary recommendation:** Decompose `SettingsTab.tsx` into 6 focused category modules under `src/features/settings/` driven by a shared metadata/search registry, add **one** lazy read-only backend RPC for storage usage (`get_storage_usage`) plus **one** for targeted image/client cache clearing (reusing `clear_all_cache` / `clear_lyrics_cache` / `get_disk_free_bytes`), add `get_decky_health` (read-only) for the `System & Storage` health row, wire `onSecondary` in `src/index.tsx`, add the folder picker inside `CollectionActionModal`, and mount the 4-step Onboarding Wizard inside `DeckifyExpandedModal`'s `renderBundleOverlays`.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| SettingsTab categories, pills & live cross-category search (`UI-01`) | Browser / Client (`src/features/settings/`) | — | Pure UI state and metadata filtering over already-loaded `status.settings` and `SETTINGS_META`. |
| Cache & Storage dashboard UI (`UI-02`) | Browser / Client (`SystemStorageCategory.tsx`) | API / Backend (`py_modules/core/storage.py`, `settings_rpc.py`) | Lazy RPC on category open; backend owns filesystem scanning and `os.statvfs`. |
| Targeted cache clearing (`UI-02`) | API / Backend (`main.py`, `storage.py`, `spotify/client.py`) | Browser / Client (confirmation modal & toasts) | Filesystem unlinking must stay behind `resolve_safe_cache_path` in Python. |
| First-Run Onboarding Wizard (`UI-03`) | Browser / Client (`src/features/onboarding/`) | API / Backend (`onboarding_completed` setting in `SettingsV2`) | Centered card inside `DeckifyExpandedModal`; persists flag via existing `rpcClient.setSetting`. |
| Steam Menu `Y`-button position picker (`UI-04`) | Browser / Client (`src/core/steamMenu.tsx`, `src/index.tsx`) | — | Reads/writes `DECKIFY_MENU_POSITION` in `localStorage` and triggers menu re-injection. |
| `"Move to Folder..."` picker (`UI-05`) | Browser / Client (`CollectionActionModal.tsx`, `PlaylistsTab.tsx`) | API / Backend (`manage_playlist_folder`) | UI calls existing `rpcClient.managePlaylistFolder` and reloads folders via `loadFolders()`. |
| QAM visual refresh & Decky/CEF health row (`UI-06`) | Browser / Client (`QuickAccessMenu.tsx`, `SystemStorageCategory.tsx`) | API / Backend (read-only health RPC) | Styling uses semantic CSS tokens; backend reads Decky/plugin/CEF status safely without mutating host state. |

## Deep Codebase Findings

### 1. `src/features/settings/SettingsTab.tsx` Inventory & Decomposition (`UI-01`, D-01..D-07)

`src/features/settings/SettingsTab.tsx` is **2,293 lines** `[VERIFIED: src/features/settings/SettingsTab.tsx:2203-2293]`. It currently renders all cards sequentially inside a single `<div style={{ maxWidth: 640 }}>` with no categories or search.

#### Mapping Existing Cards to the 6 Base Categories (D-02)

| Category | Existing Cards / Functions in `SettingsTab.tsx` (lines) | Existing Extracted Components |
|----------|--------------------------------------------------------|-------------------------------|
| **General** | `renderUiLanguageCard` (`1791`), `renderSteamMenuPositionCard` (`2028`), `renderStatsSettingsCard` (`1926`), + new **`Run Setup Wizard`** button (D-12) | — |
| **Playback & Engine** | `renderPlaybackEngineCard` (`1233`), `renderAudiophileFeaturesCard` (`1344`), `renderNormalisationDetails` (`1303`), `CrossfadeSettingRow` (`971`), `renderSleepTimerSettingsCard` (`1669`), `renderMprisSettingsCard` (`1635`) | — |
| **Audio & DSP** | `renderEqualizerSettingsCard` (`1402`), `renderEqualizerOverrideBanner` (`1376`), `renderAudioSinksCard` (`1440`), `renderDockAudioCard` (`1511`), `renderAudioDuckingSettingsCard` (`1748`) | `EqBandFaders` (used inside EQ card) |
| **Appearance & HUD** | `renderAccentThemeCard` (`100`), `renderEcoModeCard` (`194`), `TvSettingsCard` (`309`), `renderOverlayHudSettingsCard` (`1815`) | — |
| **Controls & Chords** | `renderNotificationsChordsCard` (`1880`), `renderControllerNavCard` (`1971`) | `ChordBindingsCard.tsx` |
| **System & Storage** | `OfflineTravelSection` (`895`, incl. `renderOfflineStorageCard` `837`, `renderOfflineSyncQueueCard` `689`, `renderOfflineDownloadsList` `650`, `renderOfflineTravelModeCard` `608`), `renderResilienceSettingsCard` (`1588`), `renderModulesAdvancedCard` (`1989`), `renderDevDeprecationBanner` (`1187`), + new **Cache & Storage Dashboard** (D-08..D-11) & **Decky Loader / CEF Health Row** (D-19) | `BackupManagerCard.tsx`, `PrivacyDiagnosticsCard.tsx` |

#### Key Existing Tests & Mocks
- `src/features/settings/SettingsTab.test.tsx` (2,423 lines) mocks `@decky/api` (`callable`, `addEventListener`, `removeEventListener`) and `@decky/ui` (`DialogButton`, `DropdownItem`, `Focusable`, `SliderField`, `TextField`, etc.) `[VERIFIED: src/features/settings/SettingsTab.test.tsx:1-90]`.
- `src/features/settings/ChordBindingsCard.test.tsx` tests `ChordBindingsCard.tsx` independently.
- **Note for planner (D-06):** Keep `export const SettingsTab` and `export const BulkDeleteConfirmModal` / `OfflineTravelSection` / `CrossfadeSettingRow` re-exported from `src/features/settings/SettingsTab.tsx` so existing imports across `DeckifyExpandedModal.tsx` and `SettingsTab.test.tsx` do not break.

#### Search & Keyboard UX (D-03, D-04, D-07)
- Active category pill state: **module-level variable** (e.g., `let lastSelectedCategory: SettingsCategoryId = "general";`) so it remembers the selected category **in-memory per session** and resets to `"general"` on full restart (D-04).
- Search input: **no `autoFocus`**. Clicking/pressing `A` on the `@decky/ui` `TextField` opens Steam Deck OSK; render a compact `Clear` (`X`) `DialogButton` next to it whenever `searchQuery.trim().length > 0` (D-07).
- Live search registry: array of `{ id, category, titleKey, keywords[], matches(query), render(ctx) }` entries so typing ignores the active pill and renders matching cards with a subtle category badge above each match (D-03).

---

### 2. `DeckifyExpandedModal.tsx` L1/R1 Conflict & Onboarding Mount (`UI-01`, `UI-03`, D-05, D-15)

#### Confirmed L1/R1 (LB/RB) Conflict (D-05)
From `[VERIFIED: src/app/modal/DeckifyExpandedModal.tsx:363-373]`:
```ts
function handleGamepadAction(
  action: string,
  e: { preventDefault?: () => void; stopPropagation?: () => void } | undefined,
  ctx: GamepadActionCtx,
): void {
  if (action === "L1") { ctx.cycleMode(-1); return; }
  if (action === "R1") { ctx.cycleMode(1); return; }
  if (action === "X" || action === "Y") {
    dispatchXYGamepadAction(action, e, ctx);
  }
}
```
And the modal legend displays `{ button: "LB", label: t("legends.prevTab") }` and `{ button: "RB", label: t("legends.nextTab") }` `[VERIFIED: src/app/modal/DeckifyExpandedModal.tsx:474-494]`.

Conversely, `LIST_TRIGGER_MODES` explicitly excludes `"engine"` (Settings) `[VERIFIED: src/app/modal/DeckifyExpandedModal.tsx:247-249]`:
```ts
const LIST_TRIGGER_MODES: ViewMode[] = [
  "playlists", "liked", "albums", "artists", "recent", "episodes", "search", "queue", "soundtracks",
];
```
**Recommended resolution:**
1. Keep **L1/R1 (LB/RB)** bound to top-level modal tab switching (`cycleMode`) so existing navigation and legends stay 100% intact.
2. Inside `SettingsTab`, support **D-pad Left/Right** on the `flow-children="horizontal"` category pill bar **plus L2/R2** (which are completely unused on `"engine"` mode) to cycle category pills from anywhere inside Settings without focus traps. Optionally update the legend for `"engine"` mode to show `LT/RT: Category`.

#### Onboarding Wizard Mount Point (D-12..D-15)
- `renderDeckifyModalBundle` (`[VERIFIED: src/app/modal/DeckifyExpandedModal.tsx:3081-3106]`) computes `blocked` and renders `...renderBundleOverlays(b)` on top of `renderModalMainLayout(...)`.
- Add `showOnboarding` state (auto-opened when `!status?.settings?.onboarding_completed && !isAuthenticated`, or when triggered via `Settings > General > Run Setup Wizard`).
- Include `showOnboarding` in `blocked` so underlying tabs cannot steal D-pad focus while the centered wizard card is visible.
- `SettingsTab` is mounted at line `2339`: `if (mode === "engine") return <SettingsTab {...props.engine} />;` `[VERIFIED: src/app/modal/DeckifyExpandedModal.tsx:2339]`. Pass an `onLaunchOnboarding?: () => void` prop to `SettingsTab`.

---

### 3. Cache Paths, `os.statvfs`, and RPC Registration (`UI-02`, D-08..D-11)

#### Verified Cache Paths
- **Image cache**: `IMAGE_CACHE_DIR = os.path.join(CACHE_DIR, "images")` where `CACHE_DIR = os.path.join(decky.DECKY_PLUGIN_RUNTIME_DIR, "cache")` `[VERIFIED: py_modules/integrations/images/proxy.py:15]`, `[VERIFIED: py_modules/core/config.py:68]`. (Note: 50 MB LRU cap `MAX_IMAGE_CACHE_BYTES = 50 * 1024 * 1024` at line 16.)
- **Lyrics `.lrc` cache**: `LYRICS_CACHE_DIR = os.path.join(DECK_HOME, ".cache", "deckify", "lyrics")` `[VERIFIED: py_modules/integrations/spotify/client.py:21]`. Cleared by `_clear_lyrics_cache()` which unlinks `.lrc` and legacy `.json` files `[VERIFIED: py_modules/integrations/spotify/client.py:528-540]`.
- **Spotify client / offline cache**: `SPOTIFY_CLIENT_CACHE_DIR = os.path.join(DECK_HOME, ".var", "app", SPOTIFY_FLATPAK_ID, "cache", "spotify")` `[VERIFIED: py_modules/core/config.py:86]`. Also configurable via `offline_storage_path` setting (`line 194`).
- **`librespot` cache**: `[ASSUMED]` No explicit `--cache` flag was found in the excerpt checked in `py_modules/domains/audio/engine.py`; planner should check `librespot` launch args in `py_modules/domains/audio/engine.py` (or `CACHE_DIR/librespot`) when summing the Spotify client/engine cache row.
- **Disk free space helper (reuse!)**: `get_disk_free_bytes(path: str) -> int` already exists in `[VERIFIED: py_modules/core/config.py:833-844]`:
```python
def get_disk_free_bytes(path: str) -> int:
    target = os.path.abspath(os.path.expanduser(str(path or SPOTIFY_CLIENT_CACHE_DIR)))
    while target and not os.path.exists(target):
        parent = os.path.dirname(target)
        if parent == target:
            break
        target = parent
    if hasattr(os, "statvfs"):
        st = os.statvfs(target)
        return int(st.f_bavail) * int(st.f_frsize)
    return int(shutil.disk_usage(target).free)
```

#### Existing Cache RPCs & New RPC Registration Workflow
Already registered in `py_modules/contracts/rpc.py`, `main.py`, and `src/core/rpcClient.ts`:
- `clear_lyrics_cache` (`py_modules/contracts/rpc.py:353`, `main.py:1294`, `src/core/rpcClient.ts:688`)
- `clear_all_cache` (`py_modules/contracts/rpc.py:366`, `main.py:1207`, `src/core/rpcClient.ts:743`) — calls `storage.clear_all_cache()` (`py_modules/core/storage.py:721-741`).

New RPCs needed for Phase 39 (keep 1:1 parity across `RPC_SPECS`, `main.Plugin`, `rpcClient.ts`, and run `npm run codegen` if contract models change):
1. `get_storage_usage() -> dict` — lazy directory scan returning `{ ok, image_cache: { bytes, files, path }, lyrics_cache: { bytes, files, path }, spotify_cache: { bytes, files, path }, offline_summary: { count, bytes }, disk: { free_bytes, total_bytes, path } }`.
2. `clear_image_cache() -> dict` — removes files inside `IMAGE_CACHE_DIR` (using `resolve_safe_cache_path`) and deletes image rows from `cache_index` in `StorageService`.
3. `clear_spotify_cache() -> dict` — guarded by UI confirmation modal; clears safe cache contents inside the resolved Spotify client/engine cache dir.
4. `get_decky_health() -> dict` — read-only status snapshot (`decky_version` / plugin runtime / CEF CDP port `9229` reachable boolean) for the `System & Storage` health row (D-19).

**Contract codegen**: `scripts/codegen.py` generates `src/contracts/settingsMeta.ts` `[VERIFIED: scripts/codegen.py:358]`. When adding `onboarding_completed: bool = False` to `py_modules/contracts/settings.py` (and `public_keys` in `py_modules/core/settings_rpc.py:86-170`), run `npm run codegen` and verify with `npm run codegen:check`.

---

### 4. Steam Menu `Y`-Button Live Position Switch (`UI-04`, D-16)

- `src/core/steamMenu.tsx:4-11` already defines `onSecondary?: () => void` on `SteamMenuEntry`, and lines `129-134` already pass it to the Steam Menu element `[VERIFIED: src/core/steamMenu.tsx:129-134]`:
```ts
        ...(entry.onSecondary
          ? {
              onSecondaryActionDescription: "Change Position",
              onSecondaryButton: entry.onSecondary,
            }
          : {}),
```
- `getMenuPosition()` (`src/core/steamMenu.tsx:78-86`) reads and clamps `localStorage.getItem("DECKIFY_MENU_POSITION")` to `1–9` (default `3`).
- `src/index.tsx:187-193` currently calls `registerSteamMenu({ id: "deckify", label: "Spotify", route: "/deckify", icon: ..., order: readInitialMenuOrder() })` **without** `onSecondary` `[VERIFIED: src/index.tsx:187-193]`.
- **Implementation detail**: Pass `onSecondary` in `src/index.tsx` to open a compact `@decky/ui` `showModal(...)` picker displaying positions `1–9` (highlighting the current position). On selection, persist `localStorage.setItem("DECKIFY_MENU_POSITION", String(pos))`, notify the user with a toast, and trigger a re-render/refresh of the menu entry if needed (note: `injectMenuItems` reads `getMenuPosition()` dynamically on each menu render, so calling `Navigation.CloseSideMenus?.()` or updating `s.entries` + forcing re-inject updates position immediately). Also check `src/core/steamMenu.tsx:131` so the `onSecondaryActionDescription` label uses i18n or remains crisp.

---

### 5. `"Move to Folder..."` UI (`UI-05`, D-17)

#### Existing Backend Contract
`manage_playlist_folder` in `[VERIFIED: py_modules/domains/library/playlists.py:528-602]`:
```python
async def manage_playlist_folder(
    plugin,
    action: str,
    folder_id: str = "",
    name: str = "",
    playlist_id: str = "",
    folders: list | None = None,
) -> dict:
```
Supported `action` values: `"save"`, `"create"`, `"rename"`, `"delete"`, `"add_playlist"`, `"remove_playlist"`. Returns `{"ok": True, "folders": native_tree + current}`. Note that custom folders are persisted in `plugin._settings["playlist_folders"]` and native Spotify folders (`source in ("spotify", "spotify_client")`) are filtered out of mutations (`line 540`) — so the picker should clearly disable or hide read-only native Spotify folders when moving playlists.

#### Frontend Wiring
- `rpcClient.managePlaylistFolder(action, folderId, name, playlistId)` is already implemented at `[VERIFIED: src/core/rpcClient.ts:420-426]`.
- `DeckifyExpandedModal.tsx:1062-1080` already has `useModalFolderAndPinHandlers` calling `rpcClient.managePlaylistFolder` and refreshing via `loadFolders()`.
- `src/shared/components/CollectionActionModal.tsx:26-40` exposes `CollectionActionModalProps`; add an optional `onMoveToFolder?: (collection: CollectionActionItem) => void` prop, rendered only when `collection.type === "playlist"`.
- Moving a playlist from folder A to folder B (using existing actions with zero backend changes):
  1. If currently in custom folder A: call `managePlaylistFolder("remove_playlist", A.id, "", playlistId)`.
  2. If target is custom folder B: call `managePlaylistFolder("add_playlist", B.id, "", playlistId)`.
  3. If target is `"Root (No Folder)"`: skip step 2.
  4. If target is `"+ New Folder"`: prompt for folder name and call `managePlaylistFolder("create", "", name, playlistId)` (note line 562 already accepts `playlist_id` on `"create"`!).
  5. Call `loadFolders()` to refresh state.

---

### 6. QAM Visual Refresh & Decky Loader Breakage Investigation (`UI-06`, D-18, D-19)

- `src/app/qam/QuickAccessMenu.tsx` (1,808 lines) uses `@decky/ui` `PanelSection` / `PanelSectionRow`, `focusHalo`, and semantic CSS variables `--deckify-accent` and `--deckify-accent-rgb` `[VERIFIED: src/app/qam/QuickAccessMenu.tsx:1-120,189-198,567-592,650,728-729]`. Keep all existing controls and CSS variables intact while tightening spacing, unifying section card surfaces, sharpening transport buttons, and refining pinned playlist pills.
- **2026-11-21 Todo**: `.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md` tracks a blocker where a Steam update broke Decky Loader entirely. During Phase 39 execution, run **read-only** SSH checks (`powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -VerifyOnly -RemoteCmd "..."` checking `systemctl status plugin_loader`, `journalctl -u plugin_loader -n 100 --no-pager`, Decky Loader version, and CEF port `9229`), document root cause/fix, close the todo, and surface the compact read-only Decky/CEF health status row inside `System & Storage`.

---

### 7. Internationalization (`src/i18n/`, D-20)

- Supported locales (`9` total): `en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR` `[VERIFIED: src/i18n/types.ts:3-12]`, `[VERIFIED: src/i18n/index.ts:27-37]`.
- `TranslationDictionary` and `TranslationKey` are derived directly from `src/i18n/locales/en.ts` via mapped types `[VERIFIED: src/i18n/types.ts:16-28]`.
- `src/i18n/i18n.test.ts:73-99` asserts **100% leaf key parity and non-empty strings** across all 9 locales against `en` `[VERIFIED: src/i18n/i18n.test.ts:73-99]`. Any new key added to `en.ts` MUST be added to all 8 other locale files in the same task/wave or `vitest` will fail.

---

### 8. Standard Stack & Package Legitimacy Audit

No new external npm or PyPI packages are required for Phase 39. All work uses existing project dependencies from `package.json`:
- React 19.x, `@decky/ui` `^4.11.1`, `@decky/api` `^1.1.3`, `react-icons` `^5.5.0`, `qrcode.react` `^4.2.0`, `valibot` `^1.5.0`, TypeScript `^5.9.3`, Rollup `^4.69.3`, Vitest `^5.1.0`, ESLint `^10.16.0`.
- Python 3.11+ standard library (`os`, `shutil`, `pathlib`, `json`, `urllib`, `asyncio`).

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### System Architecture Diagram

```text
DeckifyExpandedModal (L1/R1 = Top-Level Modal Tabs, blocked when overlay/wizard active)
  ├── [mode === "engine"] → SettingsTab (shell, session category memory)
  │     ├── Search Bar (no autoFocus; Clear [X] when non-empty; searches ALL categories)
  │     ├── Category Pills (flow-children="horizontal"; D-pad L/R + L2/R2)
  │     │     ├── GeneralCategory (+ "Run Setup Wizard")
  │     │     ├── PlaybackEngineCategory
  │     │     ├── AudioDspCategory
  │     │     ├── AppearanceHudCategory
  │     │     ├── ControlsChordsCategory
  │     │     └── SystemStorageCategory (+ lazy StorageDashboard + DeckyHealthRow)
  │     └── Search Results View (flat list with category label per match)
  │
  ├── [renderBundleOverlays]
  │     ├── OnboardingWizard (4 steps: Language/Theme → Login → Engine → Audio/Done; Skip persists onboarding_completed)
  │     └── CollectionActionModal ("Move to Folder..." → FolderPicker: existing custom folders | Root | + New Folder)
  │
  └── Backend RPCs (via src/core/rpcClient.ts → RPC_SPECS → main.Plugin @rpc_safe)
        ├── get_storage_usage (lazy scan + os.statvfs via get_disk_free_bytes)
        ├── clear_image_cache / clear_lyrics_cache / clear_spotify_cache / clear_all_cache
        ├── manage_playlist_folder (existing)
        └── get_decky_health (read-only)

Steam Menu (src/core/steamMenu.tsx + src/index.tsx)
  └── onSecondary (Y button) → Position Picker (1–9) → localStorage["DECKIFY_MENU_POSITION"]

QuickAccessMenu (src/app/qam/QuickAccessMenu.tsx)
  └── Visual polish using --deckify-accent / --deckify-accent-rgb / focusHalo (all controls preserved)
```

### Recommended Project Structure for Phase 39
```text
src/features/settings/
├── SettingsTab.tsx                  # Thin shell: header, search bar, category pills, session state, re-exports
├── settingsRegistry.ts              # Shared category IDs, metadata & search matching helpers
├── GeneralCategory.tsx
├── PlaybackEngineCategory.tsx
├── AudioDspCategory.tsx
├── AppearanceHudCategory.tsx
├── ControlsChordsCategory.tsx
├── SystemStorageCategory.tsx        # Hosts Offline/Backup/Privacy/Resilience/Modules + new Storage & Decky Health cards
├── StorageDashboardCard.tsx         # Visual breakdown bar, 4 rows, free disk, lazy load + Refresh, guarded Clear buttons
├── DeckyHealthRow.tsx               # Compact read-only Decky Loader / CEF health status row
├── BackupManagerCard.tsx            # (existing)
├── ChordBindingsCard.tsx            # (existing)
└── PrivacyDiagnosticsCard.tsx       # (existing)

src/features/onboarding/
└── OnboardingWizardModal.tsx        # 4-step centered wizard card (Language/Theme, Login, Engine, Audio + Done)

src/shared/components/
├── CollectionActionModal.tsx        # Add "Move to Folder..." button
└── FolderPickerModal.tsx            # Compact folder picker (existing custom folders, Root, + New Folder)

scripts/cdp-tests/
└── 19-phase39-ui-revamp.mjs         # Live Steam Machine CDP verification module for Phase 39
```

### Anti-Patterns to Avoid
- **Stealing L1/R1 inside `SettingsTab`**: Breaks `DeckifyExpandedModal` top-level tab switching (`cycleMode`). Use D-pad L/R on pills + L2/R2 instead.
- **Using `flow-children="row"`**: Causes vertical focus jumps on SteamOS GamepadUI. Always use `flow-children="horizontal"`.
- **Auto-focusing the search input**: Pops the Steam Deck OSK unexpectedly whenever the user enters Settings.
- **Scanning cache directories at plugin startup**: Violates D-11; only call `get_storage_usage` when `System & Storage` mounts or user clicks `Refresh`.
- **Calling `callable()` outside `src/core/rpcClient.ts`**: Breaks RPC contract governance.
- **Mutating native Spotify folders (`source in ("spotify", "spotify_client")`)**: Backend silently filters them out of mutations; guard in the folder picker UI.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Disk free space calculation | Custom `df` subprocess parser | `get_disk_free_bytes()` in `py_modules/core/config.py:833` | Already handles `os.statvfs`, missing leaf dirs, and Windows `shutil.disk_usage` fallback. |
| Safe cache file unlinking | Raw `os.remove(os.path.join(...))` | `resolve_safe_cache_path()` in `py_modules/core/paths.py` | Prevents path traversal while preserving symlinked cache roots. |
| Lyrics `.lrc` cache clearing | Duplicate directory walk | `_clear_lyrics_cache()` / `clear_lyrics_cache()` | Already clears both in-memory `_LYRICS_CACHE` and on-disk `.lrc`/`.json` files under `_CACHE_LOCK`. |
| Playlist folder persistence | New JSON store or RPC | `manage_playlist_folder` (`add_playlist`, `remove_playlist`, `create`) | Already atomically persists to `settings["playlist_folders"]` and returns merged folder list. |
| Translation key checking | Manual locale diffing | `TranslationKey` + `src/i18n/i18n.test.ts` | Guarantees 100% key parity across all 9 locales automatically. |

## Common Pitfalls

### Pitfall 1: L1/R1 Conflict in `DeckifyExpandedModal`
- **What goes wrong:** Binding L1/R1 inside `SettingsTab` causes either double-navigation (tab AND category change) or breaks leaving Settings via LB/RB.
- **How to avoid:** Keep L1/R1 exclusively for `cycleMode(-1/1)`. Use D-pad Left/Right on pills and L2/R2 (unused in `"engine"` mode) for category cycling.

### Pitfall 2: SettingsTab Decomposition Breaking Tests
- **What goes wrong:** `src/features/settings/SettingsTab.test.tsx` (2,423 lines) imports `SettingsTab` (and possibly `BulkDeleteConfirmModal` / `OfflineTravelSection` / `CrossfadeSettingRow`). Moving them without re-exporting breaks imports and existing mocks.
- **How to avoid:** Keep `SettingsTab.tsx` exporting the same public symbols and verify `SettingsTab.test.tsx` passes after decomposition.

### Pitfall 3: Codegen Drift After Adding `onboarding_completed`
- **What goes wrong:** Adding `onboarding_completed` to `py_modules/contracts/settings.py` without running `npm run codegen` fails `npm run codegen:check` and `tests/unit/test_codegen_contracts.py`.
- **How to avoid:** Run `npm run codegen` and include updated `src/contracts/settingsMeta.ts` (and `py_modules/core/settings_rpc.py` `public_keys`).

### Pitfall 4: Incomplete Locale Updates
- **What goes wrong:** Adding keys only to `en.ts` / `nl.ts` immediately fails TypeScript typecheck and `src/i18n/i18n.test.ts`.
- **How to avoid:** Update all 9 locale files in `src/i18n/locales/` in the same task.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `librespot` cache directory location wasn't verified inside `py_modules/domains/audio/engine.py` in this read pass (check `--cache` flag or default path during planning/execution). | Deep Codebase Findings §3 | The Spotify client/engine cache row might only count Flatpak Spotify cache until the exact `librespot` cache path is confirmed. |
| A2 | Live SSH access to the Steam Machine for the `2026-11-21` Decky Loader todo investigation was not executed during this read-only research pass. | Deep Codebase Findings §6 | Root cause/fix of the `2026-11-21` breakage must be gathered during Phase 39 execution via read-only SSH. |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Frontend Framework | Vitest `5.1.0` (`vitest.config.ts`, `environment: "node"`, 95% coverage threshold on `src/core/**` and `src/contracts/**`) |
| Backend Framework | pytest (`pyproject.toml`, `asyncio_mode = "auto"`, `--cov-fail-under=95`) |
| Linting / Typecheck | ESLint `10.16.0` (`npm run lint`), TypeScript `5.9.3` (`npm run typecheck`), Ruff, mypy strict (`py_modules.contracts.*`, `py_modules.core.*`) |
| Contract / Bundle Gates | `npm run codegen:check`, `npm run build`, `npm run check:bundle` (1.50 MB max), `npm run cdp:bundle` |
| Quick Frontend Run | `pnpm vitest run src/features/settings/ src/i18n/i18n.test.ts src/app/modal/DeckifyExpandedModal.tabs.test.tsx` |
| Quick Backend Run | `python -m pytest tests/contract/test_plugin_api.py tests/unit/test_codegen_contracts.py tests/unit/test_cache_bounds.py` |
| Full Suite | `npm run test:all` (or `pnpm test` + `python -m pytest tests`) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| UI-01 | Categorized pills, cross-category live search, session memory, zero focus traps, L2/R2 category cycling | unit | `pnpm vitest run src/features/settings/SettingsTab.test.tsx` | ✅ (extend) |
| UI-02 | Lazy `get_storage_usage`, `os.statvfs` free disk, `clear_image_cache`, guarded `Clear All` & `Spotify Cache` | unit + contract | `python -m pytest tests/contract/test_plugin_api.py tests/unit/test_storage_dashboard.py` | ❌ Wave 0 (`test_storage_dashboard.py`) |
| UI-03 | 4-step Onboarding Wizard auto-show rule, Skip persists `onboarding_completed`, re-launch from `Settings > General` | unit | `pnpm vitest run src/features/onboarding/OnboardingWizardModal.test.tsx` | ❌ Wave 0 |
| UI-04 | `onSecondary` wired in `src/index.tsx`, 1–9 picker persists `DECKIFY_MENU_POSITION` | unit | `pnpm vitest run src/core/steamMenu.test.ts` | ❌ Wave 0 / check existing |
| UI-05 | `"Move to Folder..."` calls `managePlaylistFolder` (`remove_playlist`/`add_playlist`/`create`) & refreshes | unit | `pnpm vitest run src/shared/components/CollectionActionModal.test.tsx` | ❌ Wave 0 / check existing |
| UI-06 | QAM visual polish renders all controls with semantic tokens; `get_decky_health` read-only row; live CDP | unit + live CDP | `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` | ❌ Wave 0 (`scripts/cdp-tests/19-phase39-ui-revamp.mjs`) |
| i18n (D-20) | 100% key parity across all 9 locales | contract | `pnpm vitest run src/i18n/i18n.test.ts` | ✅ |

### Sampling Rate
- **Per task commit:** Relevant Vitest / pytest file + `npm run lint` + `npm run typecheck`
- **Per wave merge:** `pnpm test`, `npm run codegen:check`, `npm run build`, `npm run check:bundle`
- **Phase gate:** Full frontend + backend suites green + live Steam Machine CDP bundle (`scripts/cdp-tests/19-phase39-ui-revamp.mjs`)

### Wave 0 Gaps
- [ ] `tests/unit/test_storage_dashboard.py` — covers `get_storage_usage`, `clear_image_cache`, `clear_spotify_cache`, `get_decky_health`
- [ ] `src/features/onboarding/OnboardingWizardModal.test.tsx` — covers UI-03 wizard steps & skip persistence
- [ ] `scripts/cdp-tests/19-phase39-ui-revamp.mjs` — live Steam Machine CDP verification for Settings categories/search, Storage dashboard, QAM polish, and Decky health row

## Security Domain

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V5 Input Validation | yes | Validate folder names/IDs in `manage_playlist_folder`; validate `DECKIFY_MENU_POSITION` clamped to `1–9`; validate RPC specs via `py_modules/contracts/rpc.py`. |
| V12 File & Resource Handling | yes | All cache deletion/scanning MUST pass through `resolve_safe_cache_path()` (`py_modules/core/paths.py`) so symlinked or tampered paths cannot escape cache roots. |
| V14 Config / Read-Only Diagnostics | yes | `get_decky_health` is strictly read-only and never leaks tokens/auth headers or runs destructive host commands. |

## Sources

### Primary (HIGH confidence)
- `src/features/settings/SettingsTab.tsx` (2,293 lines) — full function/section inventory
- `src/app/modal/DeckifyExpandedModal.tsx` — lines 245–380, 474–494, 2339, 3075–3130
- `src/core/steamMenu.tsx` — lines 1–243
- `src/index.tsx` — lines 1–221
- `src/shared/components/CollectionActionModal.tsx` — lines 1–245
- `py_modules/domains/library/playlists.py` — lines 1–100, 528–625
- `py_modules/core/config.py` — lines 68, 86, 194, 825–859
- `py_modules/core/storage.py` — lines 715–765
- `py_modules/integrations/images/proxy.py` — line 15–16
- `py_modules/integrations/spotify/client.py` — lines 21, 528–540
- `src/i18n/index.ts`, `src/i18n/types.ts`, `src/i18n/i18n.test.ts`
- `package.json`, `vitest.config.ts`, `pyproject.toml`, `scripts/codegen.py`

## Metadata

**Confidence breakdown:**
- Standard Stack: HIGH — zero new dependencies; verified against `package.json` and `pyproject.toml`.
- Architecture: HIGH — every integration point, conflict (`L1/R1`), and existing backend helper read directly from source.
- Pitfalls: HIGH — grounded in exact line references and contract tests.

**Research date:** 2026-12-13
**Valid until:** 2027-01-12
