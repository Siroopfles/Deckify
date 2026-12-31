---
phase: "54"
name: "Frontend Core Consolidation, Controller UX & Modal Fixes"
slug: "frontend-core-consolidation-controller-ux-modal-fixes"
created: "2026-12-31"
status: "discussed"
requirements:
  - UX-01
  - UX-02
  - UX-03
  - UX-04
  - UX-05
  - UX-06
---

# Phase 54: Frontend Core Consolidation, Controller UX & Modal Fixes — Context

## Goal

All UI surfaces share one authoritative status/event store, cover-art fetches never poison sibling callers, controller cancel/focus isolation works deterministically across every modal and overlay, and input/slider paths stay responsive.

## Locked Decisions

### D-01: Single ref-counted `statusSync.ts` + Decky event bridge (`UX-04`)
- Consolidate the 3 competing `get_status` poll loops (`DeckifyOverlayWrapper`, `QuickAccessMenu`, `usePlaybackStatus`) onto `src/core/stores/` via a single ref-counted `statusSync.ts` module + Decky event bridge.
- Event-driven updates (`playback_status_changed`, `settings_changed`, etc.) are primary.
- Fallback poll runs adaptively: **2s while playing**, **5s when idle/paused**, **paused when `document.hidden` is true or ref-count is 0**.
- All async callbacks/listeners must guard against unmounted components via `mountedRef`.
- Verified with real React (RTL) reactivity tests.

### D-02: Imperative `useVgpOnCancel`, overlay cancel/trigger isolation, and `inertProps` (`UX-01`, `UX-02`)
- Replace all 10 broken JSX `vgp_oncancel` props across 8 files with the imperative `useVgpOnCancel` hook.
- Use LIFO stack / `stopPropagation()` semantics so pressing B/Circle always closes only the topmost active overlay.
- Ensure `handleModalCancelEvent` and trigger suppression cover all top-level overlays: `folderPickerCollection`, `showOnboarding`, `playlistPickerOpen`, `showAddToPlaylistModal`, `jamModalOpen`, and `pendingEngineSwitchDownload`.
- Apply React-18-safe `inertProps(blocked)` to the main modal layout when any overlay is open.
- `FolderPickerModal` must receive initial focus when opened and restore focus to the trigger element on close.

### D-03: `SteamMenuPositionPickerModal` (`UX-02`)
- Extract `SteamMenuPositionPickerModal` wrapped in `<ModalRoot>` with **3 explicit `flow-children="horizontal"` rows**.
- Selecting a position button applies it **immediately and closes the modal automatically** (no extra Save/Confirm button required).

### D-04: `imagePipeline.ts` shared fetch isolation & cache preservation (`UX-03`)
- Aborting the first caller of a shared `imgPending` cover-art fetch must **not** reject sibling callers awaiting the same URL.
- Closing the modal must **not** wipe the global `imgMemoryCache`.

### D-05: Trigger navigation throttling, slider coalescing & clean error formatting (`UX-05`)
- `useTriggerNavigation.ts` **pauses rAF polling when idle or when `document.hidden` is true**.
- EQ and preamp sliders apply optimistic local updates immediately and coalesce trailing RPC writes with a **~120ms delay** using a consistent 4-part sync signature.
- `NowPlayingTab` validates canvas URLs via `isValidCanvasUrl` and triggers `enterPocketMode` at most once per entry.
- `modalDrilldowns.ts` adds sequence/unmount guards and `try/catch`, displaying short translated error toasts (never raw `"[object Object]"`).

### D-06: `LatencyCalibrationModal`, focus halo, `EpisodeRow` & 9-locale i18n (`UX-06`)
- `LatencyCalibrationModal` (`42-UAT` bug) auto-focuses on open, supports full controller navigation, and plays **audible synthetic click bursts via Web Audio API** (no extra bundle/audio asset files or backend subprocess required).
- `VolumeBar` renders a visible, high-contrast focus halo.
- `EpisodeRow` removes nested focusables for clean D-pad traversal.
- Migrate all hardcoded English QAM/modal strings in scope to `useTranslation()` across **all 9 locales directly in Phase 54**.

## Out of Scope / Deferred

- Visual design-token migration, QAM 2-row layout revamp, CSS Loader styling, and bundle-size inline-style cleanup belong to **Phase 56** (`UI-01`..`UI-06`).
- Context jump chips, NetEase karaoke/translation lyrics UX, and Podcast Chapters belong to **Phase 55**.
- Non-blocking cleanup noted in Phase 53 verification: stale `baseline = 150.0` line in `py_modules/core/lifecycle_orchestrator.py:209` (clamped to `100.0` by `VolumeFader.fade_to()`).
