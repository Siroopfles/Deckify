---
status: diagnosed
trigger: "Investigate issue: g-27-11-playliststab-focus-highlights - Sort buttons, filter chips, and inline action buttons (like, etc.) in PlaylistsTab show clear controller focus / hover highlights when navigated to"
created: 2026-11-26T20:02:00Z
updated: 2026-11-26T20:03:00Z
audit_acknowledged:
  milestone: v0.7
  at: 2026-12-03
  status: diagnosed
---

## Current Focus
<!-- OVERWRITE on each update - reflects NOW -->

hypothesis: Confirmed root cause across three UI layers in PlaylistsTab, TrackRowItem, and InteractiveRow.
test: Inspected PlaylistsTab.tsx, TrackRowItem.tsx, InteractiveRow.tsx, QueueTab.tsx, and DeckifyExpandedModal.tsx, and verified no CSS/SCSS stylesheets exist in repo.
expecting: N/A (diagnosis complete)
next_action: Return ROOT CAUSE FOUND to caller.

reasoning_checkpoint:
  hypothesis: "Sort buttons & filter chips use <DialogButton> with inline background overrides and no focus/hover state; inline Like and Options (Y) buttons in TrackRowItem (and folder edit/delete icons in PlaylistsTab) are plain <span> elements with onClick instead of focusable InteractiveRow/Focusable components; and InteractiveRow itself lacks mouse/pointer hover state (onMouseEnter/onMouseLeave)."
  confirming_evidence:
    - "src/components/tabs/PlaylistsTab.tsx:322-380 (renderMetaFilterBar) renders overview filter chips, track filter chips, Clear button, and track sort buttons as <DialogButton> with inline background: active ? ... : 'rgba(255,255,255,0.08)' and no onFocus/onBlur/onGamepadFocus/onGamepadBlur, no focusHalo, and no hover state."
    - "src/components/common/TrackRowItem.tsx:166-174 (Like) and 186-194 (Options Y) are plain <span> elements with onClick={(e) => e.stopPropagation(); ...} — not <InteractiveRow> or <Focusable>, so they cannot receive controller focus and have no focusHalo or hover highlight."
    - "src/components/tabs/PlaylistsTab.tsx:572-589 (FolderTreeItem inline Rename/Delete) are also plain <span> elements with onClick."
    - "src/components/common/InteractiveRow.tsx:101-168 tracks focused via onFocus/onBlur/onGamepadFocus/onGamepadBlur for focusHalo, but has no onMouseEnter/onMouseLeave hover state; git ls-files '*.css' '*.scss' returned 0 files."
  falsification_test: "If renderMetaFilterBar used InteractiveRow (or tracked focus/hover + focusHalo) and TrackRowItem Like/Options used InteractiveRow, and InteractiveRow tracked hover, then controller focus and pointer hover highlights would appear."
  fix_rationale: "Addresses the exact missing focusable wrappers and focus/hover visual state in renderMetaFilterBar, TrackRowItem, and InteractiveRow."
  blind_spots: "Note that making Like/Options InteractiveRow inside TrackRowItem creates nested InteractiveRow elements (like Reorder/Remove already are), so TrackRowItem's hasActiveGrab gating should also apply to them (hide or suppress during Grab/Move Mode) to avoid re-introducing Grab/Move focus drift."
  candidate_causes:
    - "code: Missing focusHalo/focus state on DialogButton in renderMetaFilterBar, non-focusable <span> elements for Like/Options in TrackRowItem, and missing hover state in InteractiveRow."
    - "config/environment: SteamOS CEF DialogButton default .gpfocus styling overridden by inline background styles and absence of global plugin CSS."
  and_gate: "yes — two contributing code mechanisms: (1) renderMetaFilterBar uses DialogButton with inline background and no focus/hover handlers, and (2) TrackRowItem Like/Options (and FolderTreeItem edit/delete) use plain <span>s instead of focusable InteractiveRow/Focusable controls, compounded by InteractiveRow lacking pointer hover state."

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected: Sort buttons, filter chips, and inline action buttons (like, etc.) in PlaylistsTab show clear visible focus/hover highlights when selected/navigated with controller
actual: User reported: "Ja alleen zijn ze nog niet selecteer / hoverbaar maar ook like enzo Maar werken wel"
errors: None reported
reproduction: Test 4 in UAT (Phase 27, after gap-closure plan 27-11)
timeline: Discovered during UAT

## Eliminated
<!-- APPEND only - prevents re-investigating -->

## Evidence
<!-- APPEND only - facts discovered -->

- timestamp: 2026-11-26T20:02:20Z
  checked: src/components/tabs/PlaylistsTab.tsx:322-380 (renderMetaFilterBar)
  found: Overview filter chips, track filter chips, Clear button, and track sort buttons are all rendered via <DialogButton> with inline `style={{ ..., background: active ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.08)" }}` and no `onFocus`, `onBlur`, `onGamepadFocus`, `onGamepadBlur`, `focusHalo`, or hover handlers.
  implication: Inline `background` overrides SteamOS GamepadUI's default button focus/hover styling, leaving chips and sort buttons without visible focus/hover highlights even though `onClick` works.

- timestamp: 2026-11-26T20:02:20Z
  checked: src/components/common/TrackRowItem.tsx:166-195 and src/components/tabs/PlaylistsTab.tsx:572-589
  found: TrackRowItem's Like button (lines 166-174) and Options (Y) button (lines 186-194) are plain `<span>` elements with `onClick={(e) => { e.stopPropagation(); ... }}`, not `<InteractiveRow>` or `<Focusable>`. Same for FolderTreeItem's inline Rename/Delete `<span>`s in PlaylistsTab.tsx:572-589.
  implication: Users can click/tap Like and Options (so they "work"), but they cannot be selected/navigated with controller D-Pad and have no focusHalo or hover highlight.

- timestamp: 2026-11-26T20:02:30Z
  checked: src/components/common/InteractiveRow.tsx:101-168 and repository CSS files (`git ls-files "*.css" "*.scss"`)
  found: No CSS/SCSS files exist in the repository. `InteractiveRow` tracks `focused` via `onFocus`/`onBlur`/`onGamepadFocus`/`onGamepadBlur` and renders `focusHalo(showFocus)` + brighter background, but has no `onMouseEnter`/`onMouseLeave` hover state.
  implication: Even `InteractiveRow` buttons (such as Reorder/Remove) only highlight on focus/gamepadFocus and not on mouse/trackpad hover.

## Resolution
<!-- OVERWRITE as understanding evolves -->

root_cause: "AND-gate of three UI styling/focus gaps: (1) `renderMetaFilterBar` in `src/components/tabs/PlaylistsTab.tsx:322-380` renders overview filter chips, track filter chips, Clear, and track sort buttons using `@decky/ui`'s `<DialogButton>` with inline `background` overrides and no `onFocus`/`onBlur`/`onGamepadFocus`/`onGamepadBlur` or `focusHalo()` (overriding SteamOS's default button focus/hover appearance); (2) inline action buttons in `src/components/common/TrackRowItem.tsx:166-174` (Like) and `186-194` (Options (Y)) — as well as folder Rename/Delete in `src/components/tabs/PlaylistsTab.tsx:572-589` — are plain `<span>` elements with `onClick` rather than `<InteractiveRow>`/`<Focusable>`, so they work on click but cannot receive controller focus and show no focus/hover highlight; and (3) `InteractiveRow` (`src/components/common/InteractiveRow.tsx:101-168`) lacks `onMouseEnter`/`onMouseLeave` hover state (and the repo has no CSS `:hover` stylesheets)."
fix: ""
verification: ""
files_changed: []
