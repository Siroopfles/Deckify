---
status: awaiting_human_verify
trigger: "Investigate and fix the live Steam Machine UI bugs discovered in Phase 41 live verification: (1) QAM layout clipping/overflow bugs, (2) False Session expired / Reconnecting banner + Spotify API retry storm (get_devices & set_shuffle(False) hammering every ~1.5s), (3) Dark rectangle peeking above/below DeckifyExpandedModal."
created: 2026-12-13T19:44:45Z
updated: 2026-12-13T19:48:00Z
---

## Current Focus

```yaml
reasoning_checkpoint:
  hypothesis: "Three independent root causes produce the observed live Steam Machine bugs: (1) In QuickAccessMenu.tsx, ButtonItem defaults to layout='inline' (two-column right-aligned), the QamAuthAndAlerts inner div lacks width:100%, and QamPinnedStrip uses overflowX:auto without minWidth:0/flexWrap:wrap, causing right-edge clipping; (2) On live Steam Machine, profiles.json has scopes_version=0 while CURRENT_SCOPES_VERSION=8 (valid tokens exist), causing oauth_server.get_auth_status() to return needs_reauth=True and QamAuthAndAlerts to display misleading 'Session expired. Scan QR to reconnect:' copy; polling.py emits fsm state='reconnecting' reason='rate_limited' on open circuit breaker while PlaybackStatusPill ignores reason for reconnecting and still shows 'Retry Connection'; mpris/service.py dispatches set_shuffle(shuf) unconditionally even when _shuffle_state already matches (echo loop), and controls.py logs expected SpotifyRateLimitError cooldowns as ERROR; (3) DeckifyExpandedModal uses position:relative with marginLeft:calc((100% - 96vw)/2) inside Steam's ModalRoot/DialogContent wrapper, allowing Steam's darker DialogContent container to peek above/below the 84vh shell."
  confirming_evidence:
    - "phase36-qam.png directly shows Show Login QR Code right-aligned in 3 wrapped lines overflowing QAM padding, Controls & Settings shifted right and clipped, and the 3rd pinned pill clipped off the right edge."
    - "Live Steam Machine profiles.json has scopes_version: 0 and settings.json omits scopes_version entirely, while oauth_server.py:78-79 computes needs_reauth = saved_version < CURRENT_SCOPES_VERSION (8)."
    - "Live log 2026-12-13 20.37.33.log shows get_devices failed followed 0.93s later by set_shuffle(False) failed repeatedly during the 60s circuit breaker window; py_modules/integrations/mpris/service.py:872-876 is the only backend caller that invokes set_shuffle(False) and does so without checking current _shuffle_state."
    - "phase35-modal.png, phase39-settings-storage.png, and phase41-studio.png show Steam's narrower dark DialogContent rectangle centered behind the top/bottom edge of DeckifyExpandedModal."
    - "DeckifyExpandedModal.tsx:504-508 defines FULL_BLEED with width: 96vw and marginLeft: calc((100% - 96vw) / 2) and position: relative on line 2607."
  falsification_test: "If adding layout='below' + width:100% + flexWrap:'wrap' in QAM still clips pills/buttons, or if switching DeckifyExpandedModal shell to a fixed centered viewport overlay still reveals a dark rectangle above/below it, the respective hypothesis is wrong."
  fix_rationale: "Addresses each root cause directly: native Decky layout='below' and wrapping container for QAM; accurate reauth wording, rate-limit-aware PlaybackStatusPill (no Retry button during cooldown), MPRIS Shuffle/LoopStatus no-op guards, and debug-level logging for expected circuit-breaker cooldowns; and fixed viewport centering overlay for DeckifyExpandedModal inside ModalRoot."
  blind_spots: "Live Steam Machine verification via SSH/CDP after deploy is not part of this subagent run unless requested; unit tests + typecheck + lint + build + check:bundle verify locally."
  candidate_causes:
    - "code: QAM ButtonItem missing layout='below', QamPinnedStrip overflowX:auto, DeckifyExpandedModal position:relative breakout, MPRIS unguarded set_shuffle, PlaybackStatusPill ignoring rate_limited reason"
    - "data: Live Steam Machine profiles.json has scopes_version=0 (< CURRENT_SCOPES_VERSION=8) from a pre-v8 OAuth token"
    - "environment: Steam GamepadUI DialogContent dark backdrop/padding and GamepadUI QAM flex column sizing"
  and_gate: "yes — false 'Session expired' requires both data (scopes_version=0 with valid tokens) AND code (QamAuthAndAlerts unconditionally labeling needsReauth as 'Session expired')."
```

hypothesis: Ready to apply minimal targeted fixes across QuickAccessMenu.tsx, PlaybackStatusPill.tsx, DeckifyExpandedModal.tsx, mpris/service.py, and playback/controls.py.
test: Apply edits and run targeted Vitest/pytest + typecheck + lint + build + check:bundle.
expecting: All tests, typecheck, lint, build, and bundle checks pass cleanly.
next_action: Edit QuickAccessMenu.tsx, PlaybackStatusPill.tsx, DeckifyExpandedModal.tsx, py_modules/integrations/mpris/service.py, and py_modules/domains/playback/controls.py.

## Symptoms

expected:
1. QAM sidebar fits all pinned playlists, buttons (`Show Login QR Code`, `Controls & ...`, `+ Add Account`) cleanly within QAM padding without clipping or horizontal overflow.
2. When logged in with a valid token, transient/rate-limit errors do not falsely show `"Session expired. Scan QR to reconnect:"` or trigger a `"Reconnecting..."` retry storm; `get_devices` and `set_shuffle(False)` are not polled every ~1.5s.
3. `DeckifyExpandedModal` renders cleanly without a dark rectangle peeking above/below it.

actual:
1. In `phase36-qam.png`: Pinned playlists row clips 3rd pill (`Vibes`) off right edge; `Show Login QR Code` button is right-aligned and overflows past QAM padding; `Controls & ...` button at bottom is clipped/shifted right; check `+ Add Account` placement.
2. Live log showed `get_devices failed: Rate limit circuit breaker open (59.9s remaining)` and `set_shuffle(False) failed: Rate limit circuit breaker open (59.0s remaining)` repeating every ~1.5s for 60s; UI showed false `"Session expired. Scan QR to reconnect:"` and yellow `"Reconnecting... [Retry Connection]"` banner.
3. In `phase41-studio.png` and `phase35-modal.png`: dark rectangle peeking above/below `DeckifyExpandedModal`.

errors:
- `get_devices failed: Rate limit circuit breaker open (59.9s remaining)`
- `set_shuffle(False) failed: Rate limit circuit breaker open (59.0s remaining)`
- UI text: `"Session expired. Scan QR to reconnect:"`, `"Reconnecting... [Retry Connection]"`

reproduction: Live Steam Machine Phase 41 verification (screenshots in `test-results/cdp/`).
started: Observed during Phase 41 live verification.

## Eliminated

## Evidence

## Resolution

root_cause: |
  1. QAM layout clipping (phase36-qam.png): ButtonItem in QuickAccessMenu.tsx omitted layout="below" (defaulting to Steam's two-column "inline" layout, pushing Show Login QR Code and Controls & Settings to the right edge), QamAuthAndAlerts inner div lacked width: 100%, and QamPinnedStrip used overflowX: "auto" without maxWidth/minWidth/flexWrap: "wrap", clipping the 3rd pinned pill off the right edge.
  2. False "Session expired" & "Reconnecting..." + retry storm: Live Steam Machine profiles.json has scopes_version=0 (< CURRENT_SCOPES_VERSION=8) with valid tokens, so oauth_server.get_auth_status() returns needs_reauth=True and QamAuthAndAlerts misleadingly showed "Session expired. Scan QR to reconnect:". During the HTTP 429 cooldown, polling.py emitted state="reconnecting", reason="rate_limited", while PlaybackStatusPill ignored reason for reconnecting and kept showing "Retry Connection" (hammering the open breaker). py_modules/integrations/mpris/service.py dispatched set_shuffle(shuf) and set_repeat() unconditionally even when the plugin state already matched, and py_modules/domains/playback/controls.py logged expected SpotifyRateLimitError cooldowns as ERROR spam.
  3. Dark rectangle behind DeckifyExpandedModal (phase35-modal.png, phase39-settings-storage.png, phase41-studio.png): FULL_BLEED broke horizontally out of Steam's ModalRoot/DialogContent using negative marginLeft while keeping position: relative, leaving Steam's narrower dark DialogContent box peeking above/below the 84vh shell.
fix: |
  - src/app/qam/QuickAccessMenu.tsx: Added layout="below" to label-less ButtonItem controls (Show Login QR Code, Resume Bookmark, Bind current music to game, Open Deckify, Controls & Settings); gave QamAuthAndAlerts wrapper width: 100% + accurate wording when authenticated && needsReauth ("Spotify permissions updated. Scan QR to reconnect:"); wrapped QamPinnedStrip pills with flexWrap: "wrap", maxWidth: "100%", minWidth: 0, boxSizing: "border-box" (keeping flow-children="horizontal"); omitted Retry Connection on QamStatusBanner when rate_limited; added width: 100% on single-profile + Add Account button.
  - src/shared/components/PlaybackStatusPill.tsx: Display "Rate limited — pausing…" when state === "reconnecting" && reason === "rate_limited".
  - src/app/modal/DeckifyExpandedModal.tsx: Wrapped deckify-modal-shell inside a fixed inset-0 centered overlay container with rgba(0,0,0,0.55) backdrop inside ModalRootAny; simplified FULL_BLEED to width: 96vw, maxWidth: 96vw, boxSizing: border-box.
  - py_modules/integrations/mpris/service.py: Added no-op guards for Shuffle and LoopStatus D-Bus set_property calls when target matches current plugin state.
  - py_modules/domains/playback/controls.py: Logged SpotifyRateLimitError in set_shuffle and get_devices at debug level instead of error spam.
verification: Targeted Vitest (58/58 passed), Python MPRIS tests (13/13 passed), Python playback FSM tests (8/8 passed), tsc --noEmit (0 errors), ESLint on modified files (0 errors, 10 pre-existing warnings), pnpm run build (dist created in 12s), pnpm run check:bundle (PASSED 1.561 MB <= 1.75 MB).
files_changed:
  - src/app/qam/QuickAccessMenu.tsx
  - src/app/qam/QuickAccessMenu.test.tsx
  - src/shared/components/PlaybackStatusPill.tsx
  - src/shared/components/PlaybackStatusPill.test.tsx
  - src/app/modal/DeckifyExpandedModal.tsx
  - py_modules/integrations/mpris/service.py
  - py_modules/domains/playback/controls.py
