---
status: diagnosed
trigger: "Diagnose UAT gap G-37-2 for Phase 37 (live Steam Machine CDP failures in 05-tv-split-view, 07-phase19-22-uat, and DockAudioSwitcher.on_tv_mode_changed RPC error)"
created: 2026-12-07T17:52:00Z
updated: 2026-12-07T17:54:00Z
audit_acknowledged:
  milestone: v0.8.0-beta.6
  at: 2026-12-13
  status: diagnosed
---

## Current Focus

hypothesis: Confirmed — 4 distinct root causes across backend DockAudioSwitcher/set_tv_mode_active, DevicesTab badge styling, DeckifyExpandedModal/tab scrollWidth overflow, and conditional/selector behavior in CDP suites
test: Static source and commit inspection completed across main.py, py_modules/features/dock.py, py_modules/features/spectrum.py, py_modules/core/settings_rpc.py, DeckifyExpandedModal.tsx, NowPlayingTab.tsx, DevicesTab.tsx, SoundtracksTab.tsx, 05-tv-split-view.mjs, 07-phase19-22-uat.mjs, and _bootstrap.mjs
expecting: Diagnosis ready for gap closure planning
next_action: Return structured diagnosis to caller (goal: find_root_cause_only)

## Symptoms
<!-- Written during gathering, then IMMUTABLE -->

expected:
- 05-tv-split-view passes tvBtnFocus (hasFocusHalo: true) and spectrumLiveCheck (playingNonIdle > 0 when playing)
- 07-phase19-22-uat passes soundtracks (noHorizontalOverflow: true, hasEditGameEq: true) and devices (noHorizontalOverflow: true, badgesNowrap: true)
- set_tv_mode_active RPC succeeds without AttributeError

actual:
1. 05-tv-split-view: tvBtnFocus: {"id":"now-playing-tv-mode-btn","found":true,"hasFocusHalo":false,"hasVisualFocus":true}; spectrumLiveCheck: {"tested":true,"alreadyPlaying":true,"playingNonIdle":0,"pausedNonIdle":0}
2. 07-phase19-22-uat: soundtracks: {"noHorizontalOverflow":false,"compactButtonsNotStretched":true,"autoButtonCount":5,"hasEditGameEq":false,"focusRetained":true,"activeTag":"BUTTON"}; devices: {"noHorizontalOverflow":false,"hasEllipsisTruncation":true,"hasMinWidthZero":true,"badgeCount":1,"badgesNowrap":false,"detectedHardwareLabel":"Steam Machine","atMostOneLocalCard":true,"localCardCount":0,"focusRetained":true,"activeTag":"BUTTON"}
3. Live log: RPC set_tv_mode_active failed [RPC_ERROR]: 'DockAudioSwitcher' object has no attribute 'on_tv_mode_changed'

errors:
- RPC set_tv_mode_active failed [RPC_ERROR]: 'DockAudioSwitcher' object has no attribute 'on_tv_mode_changed'

reproduction: Run CDP suites 05-tv-split-view and 07-phase19-22-uat and toggle TV mode on live Steam Machine (deck@192.168.178.208)

started: Observed after 37-07 and 37-08

## Eliminated

- hypothesis: "05-tv-split-view failed on tvBtnFocus.hasFocusHalo === false"
  evidence: "scripts/cdp-tests/05-tv-split-view.mjs:78-80 only asserts tvBtnFocus.found && tvBtnFocus.hasVisualFocus (requireScale defaults to false). hasFocusHalo in _bootstrap.mjs:359 checks for boxShadow.includes('2px') && transform.includes('1.02') used by TvSplitView pill buttons, whereas now-playing-tv-mode-btn is a @decky/ui DialogButton in NowPlayingTab.tsx:658-665 using Steam's .gpfocus styling."
  timestamp: 2026-12-07T17:53:00Z

## Evidence

- timestamp: 2026-12-07T17:52:30Z
  checked: "main.py:670-676, py_modules/features/dock.py:137-220, py_modules/features/spectrum.py:161-193, py_modules/core/settings_rpc.py:255-260"
  found: "main.py:673 calls `await self._dock_switcher.on_tv_mode_changed(self._tv_mode_active)` before line 675 `await self._spectrum_analyzer.set_tv_open(self._tv_mode_active)`. DockAudioSwitcher in py_modules/features/dock.py has no `on_tv_mode_changed` method. Also py_modules/core/settings_rpc.py:255-260 has a shadowed/stale `set_tv_mode_active`."
  implication: "Calling set_tv_mode_active(True) when TvSplitView mounts (DeckifyExpandedModal.tsx:1220) raises AttributeError on line 673, aborts before line 675, and leaves SpectrumAnalyzer._tv_open = False so _capture_loop() never starts and all 16 spectrum-bar elements stay at IDLE_SCALE (scaleY(0.04)) — directly causing both the RPC_ERROR and spectrumLiveCheck.playingNonIdle: 0."

- timestamp: 2026-12-07T17:53:10Z
  checked: "src/features/playback/DevicesTab.tsx:132-134, 159-175, 294-304 and scripts/cdp-tests/07-phase19-22-uat.mjs:82-91"
  found: "DevicesTab.tsx:133 renders `<span style={{ color: statusColor, fontWeight: 600 }}>{engineStatus}</span>` inside LocalDeckStatusCard without `whiteSpace: 'nowrap'`. When engineStatus is 'Active', 07-phase19-22-uat.mjs:82-85 matches `txt === 'Active'` (`badgeCount: 1`) and fails `badgesNowrap`."
  implication: "Adding `whiteSpace: 'nowrap'` to the Fixed Volume heading in 37-08 (commit 5ab2f65) missed the LocalDeckStatusCard `engineStatus` span at DevicesTab.tsx:133 (and RemoteVolumeSection wrapper divs at 159-175 when a fixed-volume device is selected)."

- timestamp: 2026-12-07T17:53:30Z
  checked: "src/app/modal/DeckifyExpandedModal.tsx:2581-2613, commit 5ab2f65, and scripts/cdp-tests/07-phase19-22-uat.mjs:10-16, 63-69, 146"
  found: "37-08 (commit 5ab2f65) added `overflowX: 'hidden'` to `content-pane-focusable` (DeckifyExpandedModal.tsx:2610), leaving `content-pane` (line 2581) without overflow containment. More fundamentally, CSS `overflow-x: hidden` only clips visually and does NOT reduce `element.scrollWidth`, so `pane.scrollWidth <= pane.clientWidth + 2` in 07-phase19-22-uat.mjs remains false whenever any descendant inside SoundtracksTab or DevicesTab has layout width exceeding `clientWidth` (whereas SettingsTab on line 146 only checks `document.documentElement.scrollWidth <= window.innerWidth + 2`)."
  implication: "Both `soundtracks` and `devices` fail `noHorizontalOverflow` because `pane.scrollWidth > pane.clientWidth + 2` is still true despite `overflowX: 'hidden'`."

- timestamp: 2026-12-07T17:53:45Z
  checked: "src/features/soundtracks/SoundtracksTab.tsx:487-509 and scripts/cdp-tests/07-phase19-22-uat.mjs:27-29, 150-159"
  found: "`Edit Game EQ` DialogButton in SoundtracksTab.tsx:487 only renders when an expanded game profile has `profile.eq_preset === 'custom'`. On the live Steam Machine no expanded profile uses `'custom'` (default is `'global'`). Note `07-phase19-22-uat.mjs` does not gate `ok` on `hasEditGameEq`."
  implication: "`hasEditGameEq: false` is expected data-dependent state unless the test or fixture expands a profile with `eq_preset === 'custom'`."

## Resolution

root_cause: |
  1. **Missing `DockAudioSwitcher.on_tv_mode_changed` (causes BOTH the RPC error and `05-tv-split-view` `spectrumLiveCheck.playingNonIdle: 0`):** `main.py:673` calls `await self._dock_switcher.on_tv_mode_changed(self._tv_mode_active)` before `await self._spectrum_analyzer.set_tv_open(self._tv_mode_active)` (`main.py:675`), but `DockAudioSwitcher` (`py_modules/features/dock.py:137`) has no `on_tv_mode_changed` method. The resulting `AttributeError` aborts `set_tv_mode_active` before `_spectrum_analyzer.set_tv_open(True)` is called, so `SpectrumAnalyzer` never starts `_capture_loop()` and all 16 bars stay at `scaleY(0.04)`. (Note: `tvBtnFocus.hasFocusHalo: false` in `05-tv-split-view` is informational and does not fail `05-tv-split-view.mjs:78-80`, which only requires `hasVisualFocus`.)
  2. **Missing `whiteSpace: "nowrap"` on `LocalDeckStatusCard` `engineStatus` span (`07-phase19-22-uat` `devices.badgesNowrap: false`):** `DevicesTab.tsx:133` renders `{engineStatus}` (`"Active"`) in a `<span>` without `whiteSpace: "nowrap"`, matching `badgeEls` (`badgeCount: 1`) in `07-phase19-22-uat.mjs:82-91`.
  3. **Horizontal `scrollWidth` overflow in `SoundtracksTab` and `DevicesTab` (`07-phase19-22-uat` `noHorizontalOverflow: false`):** `37-08` added `overflowX: "hidden"` only to `content-pane-focusable` (`DeckifyExpandedModal.tsx:2610`), not `content-pane` (`line 2581`), and `overflow-x: hidden` does not reduce `scrollWidth` in CSSOM, so `pane.scrollWidth <= pane.clientWidth + 2` in `07-phase19-22-uat.mjs:16,69` still fails when child controls inside `SoundtracksTab`/`DevicesTab` exceed `clientWidth`.
  4. **Conditional `Edit Game EQ` rendering (`07-phase19-22-uat` `soundtracks.hasEditGameEq: false`):** `SoundtracksTab.tsx:487` only renders `"Edit Game EQ"` when an expanded game profile has `eq_preset === "custom"`, which is absent on the live Steam Machine (non-gating telemetry in `07-phase19-22-uat.mjs`).

fix: ""
verification: ""
files_changed: []
