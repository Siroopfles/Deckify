---
phase: "42"
slug: "audio-dsp-2-0-bluetooth-profiles-smart-ducking"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-14"
---

# Phase 42 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 8.x (`python3 -m pytest`) + Vitest 5.1.0 (`pnpm exec vitest run`) |
| **Config file** | `pyproject.toml`, `vitest.config.ts` |
| **Quick run command** | `python3 -m pytest tests/unit/test_equalizer.py -x` |
| **Full suite command** | `python3 -m pytest tests/unit tests/contract -q && pnpm exec vitest run && pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm run build && pnpm run check:bundle && pnpm run cdp:bundle` |
| **Estimated runtime** | ~45 seconds |

---

## Sampling Rate

- **After every task commit:** Run targeted `python3 -m pytest tests/unit/test_<module>.py -x` or `pnpm exec vitest run <file>`
- **After every plan wave:** Run `pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm run build && pnpm run check:bundle`
- **Before `/gsd-verify-work`:** Full suite must be green + `scripts/cdp-tests/22-phase42-audio-dsp.mjs` bundled
- **Max feedback latency:** 45 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 42-01-01 | 01 | 1 | DSP-01 | T-42-01 | Preamp clamped `-12.0..+6.0 dB`; soft clip warning without hard clamp; `tv_soundbar` curve valid | unit | `python3 -m pytest tests/unit/test_equalizer.py -x` | ✅ (extend) | ⬜ pending |
| 42-01-02 | 01 | 1 | DSP-02 | T-42-02 | BT MAC normalized via `_BT_PREFIX_RE`; profile CRUD + baseline restore + game>BT priority | unit | `python3 -m pytest tests/unit/test_bluetooth_profiles.py -x` | ❌ W0 | ⬜ pending |
| 42-02-01 | 02 | 1 | DSP-03 | T-42-03 | `_duck_reasons` excludes `steamwebhelper`; QAM/Expanded Modal suppresses auto-mute | unit | `python3 -m pytest tests/unit/test_overlay_automute.py -x` | ❌ W0 | ⬜ pending |
| 42-02-02 | 02 | 1 | DSP-04 | T-42-04 | `parec` strips `LD_LIBRARY_PATH`, excludes `steamwebhelper`/`Chromium`/`librespot`, tears down `<100ms` | unit | `python3 -m pytest tests/unit/test_cutscene_detector.py -x` | ❌ W0 | ⬜ pending |
| 42-03-01 | 03 | 2 | ALL | T-42-01 | `RPC_SPECS`, `SettingsV2.audio`, `main.Plugin`, and `src/core/rpcClient.ts` 1:1 aligned | contract | `pnpm run codegen:check && python3 -m pytest tests/contract -x` | ✅ | ⬜ pending |
| 42-04-01 | 04 | 2 | DSP-01 | — | Settings preamp toggle/slider, clip badge, `Deck Speakers` hidden on non-`acp5x` | unit | `pnpm exec vitest run src/features/settings/SettingsTab.test.tsx` | ✅ (extend) | ⬜ pending |
| 42-04-02 | 04 | 2 | DSP-05 | — | Latency offset sign/clamping in `DeckifyOverlay` & `LyricsTab`, tap-timing calculation, BT profile fallback | unit | `pnpm exec vitest run src/features/settings/LatencyCalibrationModal.test.tsx` | ❌ W0 | ⬜ pending |
| 42-05-01 | 05 | 3 | ALL | — | Modular read-only CDP test bundled + full build/lint/typecheck/bundle gates green | build / cdp | `pnpm run typecheck && pnpm run lint && pnpm run build && pnpm run check:bundle && pnpm run cdp:bundle` | ❌ W0 (`22-phase42-audio-dsp.mjs`) | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_bluetooth_profiles.py` — stubs for `DSP-02`
- [ ] `tests/unit/test_overlay_automute.py` — stubs for `DSP-03`
- [ ] `tests/unit/test_cutscene_detector.py` — stubs for `DSP-04`
- [ ] `src/features/settings/LatencyCalibrationModal.test.tsx` — stubs for `DSP-05`
- [ ] `scripts/cdp-tests/22-phase42-audio-dsp.mjs` — read-only Phase 42 CDP verification (`D-21`)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real Bluetooth headset A2DP/HFP reconnect auto-switch + toast | DSP-02 | Requires physical BT headset pairing on SteamOS | Pair headset, save 1-click profile, disconnect/reconnect, verify EQ/volume/latency apply & restore |
| Audible click-test tone sync in SteamOS GamepadUI CEF | DSP-05 | Requires speaker/BT acoustic perception | Open Latency Calibration modal from Audio & DSP, tap `A` on pulse/click, save offset, verify synced lyrics |
| Live game cutscene auto-pause with real PipeWire game stream | DSP-04 | Requires active Steam game audio stream | Enable DSP-04, launch game, play loud cutscene > hold window, verify pause/duck & quiet auto-resume |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 45s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
