# Phase 39: UI/UX Revamp, Settings Overhaul & QAM Polish - Context

**Gathered:** 2026-12-13
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver the Phase 39 UI/UX overhaul inside Deckify (`UI-01`..`UI-06`):
- Categorized, searchable `SettingsTab` decomposed into maintainable per-category modules with zero controller focus traps
- Cache & Storage dashboard showing disk usage and targeted cleanup actions
- First-Run Onboarding Wizard in the Expanded Modal
- Steam Menu `Y`-button live position switch (1–9 picker persisted in `localStorage`)
- `"Move to Folder..."` UI inside `CollectionActionModal` / `PlaylistsTab` wired to existing backend folder logic
- Phase 999.1 QAM UX/styling polish + Decky Loader Steam-update investigation (`2026-11-21`) with a compact read-only health row in `System & Storage`

New capabilities such as Local Music (`LOCAL-01`), Multi-Account (`MULTI-01`), Playlist Cleaner (`LIB-01`), or Equalizer 2.0 (`DSP-01`) remain in later phases.

</domain>

<decisions>
## Implementation Decisions

### SettingsTab Navigation & Search (`UI-01`)
- **D-01:** Use **category pills at the top** showing **one category at a time** (controller/D-pad friendly, avoids long vertical scroll).
- **D-02:** Start from the 6 base categories: `General`, `Playback & Engine`, `Audio & DSP`, `Appearance & HUD`, `Controls & Chords`, and `System & Storage`. The planner/executor may add or refine categories based on the actual cards currently inside `src/features/settings/SettingsTab.tsx`.
- **D-03:** **Live search searches across all categories simultaneously** — typing ignores the active pill and renders matching cards/settings with a subtle category label above each match.
- **D-04:** Remember the last selected category pill **in-memory per session** (resets to `General` after a full restart).
- **D-05:** Support **L1/R1 (LB/RB)** switching between category pills *in addition to* D-pad left/right on the pills, **only after explicitly checking for conflicts** with `DeckifyExpandedModal` top-level tab navigation. If L1/R1 conflicts with main tabs, resolve cleanly without breaking existing tab switching.
- **D-06:** **Decompose `src/features/settings/SettingsTab.tsx`** (~2,293 lines) into per-category components under `src/features/settings/` plus a shared search/metadata registry. — **Reversibility:** costly — splits a heavily referenced component and its tests across multiple files.
- **D-07:** **No autofocus on the search field** — only open the Steam Deck On-Screen Keyboard (OSK) when the user explicitly presses `A` on the search bar, and show a `Clear` (`X`) button next to the input whenever text is present.

### Cache & Storage Dashboard (`UI-02`)
- **D-08:** Use **direct per-cache `Clear` buttons with toast feedback**, and guard **`Clear All`** and **`Offline / Spotify Client Cache`** with a **confirmation modal**.
- **D-09:** Render an **extended graphical usage view** (visual breakdown bar + per-cache size/file rows) **plus free disk space on `/home/deck`** (via `os.statvfs`).
- **D-10:** Show 4 storage categories: **Image cache**, **Lyrics (`.lrc`) cache**, **Spotify client/engine cache** (`librespot`/`spotifyd` audio cache), and a **read-only Offline Downloads summary** linking to the Offline section.
- **D-11:** **Calculate directory sizes lazily** only when the `System & Storage` category is opened, plus a manual **Refresh** button (zero startup/background overhead).

### First-Run Onboarding Wizard (`UI-03`)
- **D-12:** Auto-show on first run (**no `onboarding_completed` flag AND not logged in**), and provide a **`Run Setup Wizard`** button in `Settings > General` to re-launch it at any time.
- **D-13:** **4-step wizard flow**:
  1. Language & Theme (`en`/`nl` etc. + `Dynamic Album Glow`)
  2. Spotify Login (QR / OAuth)
  3. Playback Engine (`librespot` vs `spotifyd`)
  4. Audio Defaults (volume, bitrate, ducking toggle) + Done summary
- **D-14:** Users may always **skip** (`"Skip for now"`), which immediately persists `onboarding_completed = true` so it does not nag again; re-run remains available in `Settings > General`.
- **D-15:** Render the wizard inside the **Expanded Modal** as a centered wizard card with a step indicator (plenty of room for QR code, theme preview, and controller focus).

### Steam Menu `Y`-Switch (`UI-04`)
- **D-16:** Pressing `Y` (`onSecondary` in `src/core/steamMenu.tsx`) opens a **compact picker/dropdown with positions `1–9`** so the user can jump directly to any position, persisted in `DECKIFY_MENU_POSITION` (`localStorage`).

### Move to Folder UI (`UI-05`)
- **D-17:** Add a **`"Move to Folder..."`** button in `CollectionActionModal` that opens a compact picker listing existing folders, **`"Root (No Folder)"`**, and a **`"+ New Folder"`** option, wired to the existing `manage_playlist_folder` backend logic.

### QAM Polish & Decky Loader Steam-Update Investigation (`UI-06`)
- **D-18:** Perform a **visual refresh of `QuickAccessMenu.tsx`** keeping all existing controls: tighter spacing, more consistent section cards, crisper transport buttons, and compact pinned playlist pills inspired by native Decky / Steamcord hierarchy.
- **D-19:** Investigate the `2026-11-21` Decky Loader breakage todo live on the Steam Machine (read-only SSH/logs), document root cause/fix, close the todo, **and add a compact read-only Decky Loader / CEF health status row** inside `System & Storage`.

### Internationalization (i18n)
- **D-20:** Add all new Phase 39 user-facing strings to **all 9 supported locales** (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`) via the typed `TranslationKey` system so i18n contract checks stay 100% green.

### the agent's Discretion
- Exact grouping of minor individual setting fields across the 6+ categories in `SettingsTab` (D-02).
- Exact L1/R1 conflict resolution after inspecting `DeckifyExpandedModal` tab bindings (D-05).
- Specific spacing, typography, and border-radius values for the QAM visual refresh using existing semantic CSS tokens (`--deckify-accent`, etc.).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase Requirements & Roadmap
- `.planning/ROADMAP.md` — Phase 39 scope (`UI-01`..`UI-06`) and Phase 999.1 follow-up context
- `.planning/REQUIREMENTS.md` — Traceability and definitions for `UI-01`..`UI-06`

### Deferred Todos & Follow-ups
- `.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md` — Decky Loader Steam-update investigation (`UI-06`)

### Project Constraints & Standards
- `GEMINI.md` — Hard platform invariants (Steam CEF CSP Base64 proxy, `flow-children="horizontal"`, `LD_LIBRARY_PATH` stripping, `steamwebhelper` isolation, live Steam Machine CDP verification rules)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/features/settings/SettingsTab.tsx` (2,293 lines) — Current settings monolith, already bound to `SETTINGS_META`, `useTranslation()`, `BackupManagerCard`, `PrivacyDiagnosticsCard`, `ChordBindingsCard`, and `EqBandFaders`.
- `src/core/steamMenu.tsx` — Already supports `onSecondary?: () => void` on `SteamMenuEntry` and reads/clamps `DECKIFY_MENU_POSITION` (1–9) from `localStorage`.
- `src/app/qam/QuickAccessMenu.tsx` (1,808 lines) — Current QAM sidebar implementation with `PanelSection`, `DeckifyImage`, `PlaybackStatusPill`, and `focusHalo`.
- `src/shared/components/CollectionActionModal.tsx` — Existing modal with Play/Pin/Offline/Edit/Delete actions and `useModalFocusRestore`.
- `py_modules/core/storage.py` — `StorageService` with `cache_quota_mb` (250–1024 MB clamping).
- `src/i18n/` — Typed `TranslationKey` / `TranslationDictionary` across 9 locales.

### Established Patterns
- All horizontal button/pill groups MUST use `flow-children="horizontal"` (never `"row"`).
- All frontend RPC calls go through `src/core/rpcClient.ts` (zero raw `callable()` sites outside `rpcClient.ts`).
- Theme styling MUST use semantic CSS variables (`--deckify-accent`, `--deckify-accent-rgb`, `--deckify-focus-ring`) so CSS Loader themes remain intact.
- Live Steam Machine UI checks MUST use the modular CDP bundle (`node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` with a new `scripts/cdp-tests/NN-<feature>.mjs` module).

### Integration Points
- `src/index.tsx` — Where `SteamMenuEntry` is registered with `onSecondary`.
- `src/features/library/PlaylistsTab.tsx` — Hosts playlist browsing and opens `CollectionActionModal`.
- `src/contracts/settingsMeta.ts` & `py_modules/contracts/settings.py` — Persistent setting metadata (e.g. `onboarding_completed`).
- `py_modules/core/settings_rpc.py` & `main.py` — Backend RPC endpoints for lazy storage inspection, cache clearing, and read-only Decky/CEF health status.

</code_context>

<specifics>
## Specific Ideas

- QAM visual polish draws inspiration from native Decky Loader / Steamcord visual hierarchy while preserving all existing playback controls and pinned playlist pills.
- Onboarding wizard includes a dedicated Language & Theme step up front so new users immediately see Deckify in their preferred language and accent theme.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 39-UI/UX Revamp, Settings Overhaul & QAM Polish*
*Context gathered: 2026-12-13*
