---
status: diagnosed
trigger: "Investigate issue: deckify-css-tokens-and-legend-b-hint — QAM and Expanded Modal have empty --deckify-* CSS tokens, #deckify-semantic-styles is null in Steam Big Picture Mode, and ActionLegendBar is missing the 'B' hint."
created: 2026-12-06T19:14:36Z
updated: 2026-12-06T19:14:36Z
audit_acknowledged:
  milestone: v0.8.0-beta.6
  at: 2026-12-13
  status: diagnosed
---

## Current Focus

hypothesis: Confirmed both root causes via direct code inspection.
test: Completed code inspection of src/core/styles.ts, src/core/themeBus.ts, src/app/qam/QuickAccessMenu.tsx, src/app/modal/DeckifyExpandedModal.tsx, and scripts/cdp-tests/16-phase35-frontend-ux.mjs.
expecting: Ready to return diagnosis (goal: find_root_cause_only).
next_action: Send ROOT CAUSE FOUND report to parent agent.

## Symptoms

expected: Deploy naar de Steam Machine en voer de CDP-verificatie uit. QAM en Expanded Modal hebben gedefinieerde --deckify-* CSS tokens (--deckify-bg, --deckify-surface, --deckify-text, --deckify-accent, --deckify-focus-ring, --deckify-scale) en ActionLegendBar toont A/B/LB/RB-hints.
actual: 16-phase35-frontend-ux faalde in steam-cdp-verify.mjs: qamTokens en modalTokens (--deckify-bg, --deckify-surface, --deckify-text, --deckify-accent, --deckify-focus-ring, --deckify-scale) zijn leeg (''), document.getElementById("deckify-semantic-styles") was null in Steam Big Picture Mode, en ActionLegendBar mist de 'B'-hint (foundBar: true, hasA: true, hasB: false, hasLB: true, hasRB: true).
errors: None reported
reproduction: Test 1 in UAT (scripts/cdp-tests/16-phase35-frontend-ux.mjs)
timeline: Discovered during UAT

## Eliminated

## Evidence

- timestamp: 2026-12-06T19:15:00Z
  checked: scripts/cdp-tests/16-phase35-frontend-ux.mjs (lines 6-62) and scripts/steam-cdp-verify.mjs (lines 18-27)
  found: CDP verification connects to three separate Steam CEF pages: SharedJSContext (ctx.shared), QuickAccess_uid2 (ctx.qam), and Steam Big Picture Mode (ctx.bpm). Test 1 evaluates getComputedStyle(document.documentElement) in ctx.qam and ctx.bpm, and checks [data-testid="deckify-action-legend-bar"] on the "Liked Songs" tab in ctx.bpm for A, B, LB, RB.
  implication: CSS tokens must be present on :root (document.documentElement) of QuickAccess_uid2 and Steam Big Picture Mode, not only SharedJSContext or inner React divs.

- timestamp: 2026-12-06T19:16:00Z
  checked: src/core/styles.ts (lines 3-48) and src/core/themeBus.ts (lines 26-61)
  found: DECKIFY_STYLE_ELEMENT_ID is "deckify-semantic-tokens". ensureDeckifyStyles() uses global document.head and document.getElementById() with no target Document parameter, and is only called from themeBus.ts (which runs in SharedJSContext). applyCssVariables() in themeBus.ts sets --deckify-accent and --deckify-focus-ring only on global document.documentElement.style (SharedJSContext).
  implication: Neither QuickAccess_uid2 nor Steam Big Picture Mode ever receives <style id="deckify-semantic-tokens"> in its document.head or --deckify-* variables on its document.documentElement.

- timestamp: 2026-12-06T19:16:30Z
  checked: src/app/qam/QuickAccessMenu.tsx (line 929), src/app/modal/DeckifyExpandedModal.tsx (lines 2395-2400), and search for ownerDocument across src/
  found: Zero occurrences of ownerDocument in src/. QuickAccessMenu and DeckifyExpandedModal only spread getSemanticThemeVars() and getThemeCssVars() onto inner <div> elements, not onto ownerDocument.documentElement or ownerDocument.head.
  implication: Child components inside the React tree see inline CSS variables on those inner divs (e.g. TvSplitView in Test 5), while getComputedStyle(document.documentElement) in ctx.qam and ctx.bpm returns '' for all --deckify-* tokens.

- timestamp: 2026-12-06T19:17:00Z
  checked: src/app/modal/DeckifyExpandedModal.tsx (lines 2345-2374)
  found: legendItems only includes { button: "B", label: ... } in the isGrabbing branch and the mode === "devices" || mode === "engine" branch. In the default/list branch (used for "liked", playlists, albums, search, etc.) and in mode === "now_playing", the B button hint is omitted.
  implication: On "Liked Songs" (tested by 16-phase35-frontend-ux.mjs), ActionLegendBar renders A, X, Y, L2, R2, LB, RB without B (hasB: false).

## Resolution

root_cause: "1) Multi-window CEF document mismatch: ensureDeckifyStyles() (src/core/styles.ts) and applyCssVariables() (src/core/themeBus.ts) only target the global SharedJSContext document/documentElement and are never invoked with el.ownerDocument for the separate QuickAccess_uid2 (QAM) and Steam Big Picture Mode (Modal) CEF windows, while QuickAccessMenu and DeckifyExpandedModal only apply getSemanticThemeVars()/getThemeCssVars() to inner <div>s rather than :root/ownerDocument. 2) Missing B hint in legendItems: DeckifyExpandedModal.tsx (lines 2345-2374) omits { button: 'B', label: t('legends.back') } from the default/list branch (and now_playing branch) of legendItems, so ActionLegendBar on 'Liked Songs' renders A/X/Y/L2/R2/LB/RB without B."
fix:
verification:
files_changed: []
