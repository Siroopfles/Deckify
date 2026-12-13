# Phase 32 — UI Review

**Audited:** 2026-12-03
**Baseline:** `32-UI-SPEC.md`
**Screenshots:** not captured (no dev server on localhost:3000, 5173 or 8080 — code-only audit)

---

## Pillar Scores

| Pillar | Score | Key Finding |
|--------|-------|-------------|
| 1. Copywriting | 2/4 | `PlaybackStatusPill` labels match, but dev deprecation banner copy diverges from `UI-SPEC.md` and `Playback Idle` empty state is missing |
| 2. Visuals | 3/4 | Non-blocking pill + `flow-children="horizontal"` layout preserved, but interactive `Retry Connection` button is 22px tall (< 44px minimum) |
| 3. Color | 3/4 | Semantic `#FFD54F` / `#FF4444` roles and restrained accent usage match contract with minor rgba border/bg token drift |
| 4. Typography | 2/4 | `11px` sub-scale text in `PlaybackStatusPill`, `fontWeight: 800` in `SettingsTab`, and `12px` banner text deviate from declared 4-role scale |
| 5. Spacing | 2/4 | Off-scale non-4px values (`2px`, `6px`, `10px`, `14px`) used in `PlaybackStatusPill` and `SettingsTab` dev deprecation banner |
| 6. Experience Design | 3/4 | `seq`/`boot_id` FSM sync, 1.8s intent protection, and non-blocking degraded pill work cleanly, but `SETTINGS_META` wiring is incomplete |

**Overall: 15/24**

---

## Top 3 Priority Fixes

1. **Complete `SETTINGS_META` binding in `QuickAccessMenu.tsx` and `SettingsTab.tsx`** — Hardcoded slider bounds and dropdown options can drift from backend `SettingsV2` validation/clamping — Import `SETTINGS_META` in `src/app/qam/QuickAccessMenu.tsx` (e.g., `overlay.overlay_position` options at line 725) and replace the remaining hardcoded `min`/`max`/`step` props in `src/features/settings/SettingsTab.tsx` (lines 2230–2828, including `auto_ducking_volume`, `duck_fade_down_duration`, `duck_fade_up_duration`) with `getSettingMeta(...)` lookups.
2. **Enforce 44px minimum target height and 4px spacing/12px typography floor on `PlaybackStatusPill`** — The `22px` `Retry Connection` button and `11px` compact text violate GamepadUI touch/controller ergonomics and the `32-UI-SPEC.md` type/spacing scales — Update `src/components/common/PlaybackStatusPill.tsx` so `DeckifyPillButton` has `minHeight: 44` (or `minHeight: 36` if compact QAM constraints require, with `fontSize: 12`), bump `fontSize` from `11` to `12` with `lineHeight: 1.5`, and replace `gap: 6` / `padding: "2px 8px"` / `"4px 10px"` with 4px-scale values (`gap: 8`, `padding: "4px 8px"`).
3. **Align `SettingsTab` dev-mode deprecation banner copy, typography, and spacing with `32-UI-SPEC.md`** — Divergent banner copy (`Deprecated Settings Keys (N)`) and `12px` / `10px 14px` styling break the Copywriting, Typography, and Spacing contracts — Update `src/features/settings/SettingsTab.tsx:1242-1264` to use the contract title/body (`Dev Notice: {count} deprecated v1 setting key(s) or legacy API alias(es) used this session. Check Decky logs for migration details.`), `16px`/`700` heading and `14px`/`400` body, and `padding: "12px 16px"` with `rgba(255, 193, 7, 0.35)` border.

---

## Detailed Findings

### Pillar 1: Copywriting (2/4)
- **Pass:** `PlaybackStatusPill.tsx:18-35,102,112` uses exact contract labels `"Reconnecting…"`, `"Offline"`, `"Playback Error"`, and `"Retry Connection"`.
- **WARNING (`SettingsTab.tsx:1255-1262`):** Dev deprecation banner renders `Deprecated Settings Keys (${deprecationWarnings.length})` and raw `key → replacement` lines instead of the `32-UI-SPEC.md` contract copy: `Dev Notice: {count} deprecated v1 setting key(s) or legacy API alias(es) used this session. Check Decky logs for migration details.`
- **WARNING (`QuickAccessMenu.tsx`, `DeckifyExpandedModal.tsx`):** Contract empty-state copy (`Playback Idle` / `Start playing on Spotify or pick a pinned playlist below to begin.`) is not implemented in either surface.
- **WARNING (`PlaybackStatusPill.tsx:55-58`):** When `reason` is present in `error` state, label formats as `Playback Error: ${reason.trim()}` rather than the contract's `Playback error: {reason}. Check your Spotify connection or press Retry Connection.`

### Pillar 2: Visuals (3/4)
- **Pass:** `PlaybackStatusPill.tsx:60-84` pairs `FaExclamationTriangle`, `FaWifi`, and `FaSyncAlt` with text labels inside `Focusable flow-children="horizontal"`, and `DeckifyPillButton` includes `aria-label="Retry Connection"`.
- **Pass:** `DeckifyExpandedModal.tsx:2298-2318` and `QuickAccessMenu.tsx:803-812` mount `PlaybackStatusPill` without any blocking overlay or `inert` attribute, keeping all modal tabs navigable.
- **WARNING (`PlaybackStatusPill.tsx:100-110`):** Interactive `DeckifyPillButton` uses `minHeight: 22`, violating the `32-UI-SPEC.md` `44px` minimum height requirement for interactive focusable buttons (the `24px` exception applies only to non-interactive status pills).
- **WARNING (`PlaybackStatusPill.tsx:86`):** Truncated text relies on HTML `title={displayLabel}`, which is inaccessible to GamepadUI controller users.

### Pillar 3: Color (3/4)
- **Pass:** Accent color (`var(--deckify-accent, #1DB954)`) is not overused in Phase 32 components; degraded pills and the dev deprecation banner use semantic warning (`#FFD54F`) and error (`#FF4444`) tokens.
- **WARNING (`PlaybackStatusPill.tsx:21-22,27-28,33-34` & `SettingsTab.tsx:1249-1250`):** Border and background tokens use `rgba(255, 213, 79, 0.45)` / `0.12` and `rgba(255, 68, 68, 0.45)` instead of the contract's `rgba(255, 193, 7, 0.35)` / `0.14` and `rgba(255, 68, 68, 0.40)`.

### Pillar 4: Typography (2/4)
- **WARNING (`PlaybackStatusPill.tsx:88-90,107`):** Compact pill label and `Retry Connection` button both use `fontSize: 11`, below the `12px` Label minimum in `32-UI-SPEC.md`, and `lineHeight: 1.2` instead of `1.5`.
- **WARNING (`SettingsTab.tsx:1240`):** Section `h2` uses `fontWeight: 800`, outside the declared `700` (Bold) Display weight.
- **WARNING (`SettingsTab.tsx:1252,1255`):** Dev deprecation banner uses `fontSize: 12` for both title and body instead of Heading (`16px`, `700`) and Body (`14px`, `400`).

### Pillar 5: Spacing (2/4)
- **WARNING (`PlaybackStatusPill.tsx:68,70,106`):** Uses off-scale values `gap: 6`, `padding: "2px 8px"` (compact pill and Retry button), and `padding: "4px 10px"` (default pill) instead of multiples of 4 (`4px`, `8px`, `16px`).
- **WARNING (`SettingsTab.tsx:1247`):** Dev deprecation banner uses `padding: "10px 14px"` instead of the contract's `"12px 16px"`.
- **Pass (`DeckifyExpandedModal.tsx:2309-2310`):** Header pill bar uses `gap: 8` and `marginBottom: 8` (`sm`).

### Pillar 6: Experience Design (3/4)
- **Pass (`usePlaybackStatus.ts:24-36,233-282` & `usePlaybackClock.ts:15`):** Enforces monotonic `seq` / `boot_id` ordering (`shouldAcceptSeq`), `1800ms` (`DEFAULT_INTENT_PROTECTION_MS`) user-intent protection window with silent timeout rollback, and `toaster.toast` only on explicit seek RPC failure.
- **WARNING (`QuickAccessMenu.tsx` & `SettingsTab.tsx:2230-2828`):** `QuickAccessMenu.tsx` has zero `SETTINGS_META` imports/usages (e.g., `Overlay Position` options at line 725 are hardcoded), and `SettingsTab.tsx` retains 8+ sliders with hardcoded `min`/`max`/`step` instead of reading from `SETTINGS_META`.
- **WARNING (`QuickAccessMenu.tsx:808`):** `PlaybackStatusPill` `onRetry` calls `handleToggleEngine(true)` (restarting `librespot`), which is inappropriate when `audio_backend === "spotify_client"` or `fsmState === "offline"` due to network loss; `DeckifyExpandedModal.tsx:2317` uses `refreshStatus`.

---

## Files Audited
- `src/components/common/PlaybackStatusPill.tsx`
- `src/hooks/usePlaybackStatus.ts`
- `src/hooks/usePlaybackClock.ts`
- `src/app/qam/QuickAccessMenu.tsx`
- `src/app/modal/DeckifyExpandedModal.tsx`
- `src/features/settings/SettingsTab.tsx`
- `src/contracts/settingsMeta.ts`
- `scripts/cdp-tests/15-phase32-contracts-fsm.mjs`
