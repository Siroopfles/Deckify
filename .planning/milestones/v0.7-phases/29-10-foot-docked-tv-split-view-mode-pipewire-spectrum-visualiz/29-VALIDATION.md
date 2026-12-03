---
phase: "29"
slug: "10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-01"
---

# Phase 29 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest `5.1.0` (frontend) + Python `unittest` (backend) |
| **Config file** | `package.json` (`scripts.test`, `scripts.test:python`) |
| **Quick run command** | `pnpm test -- --run src/components/TvSplitView.test.tsx && py -3 -m unittest tests.test_spectrum` |
| **Full suite command** | `pnpm test -- --run && py -3 -m unittest discover -s tests -p "test_*.py"` |
| **Estimated runtime** | ~18 seconds |

---

## Sampling Rate

- **After every task commit:** Run `pnpm test -- --run src/components/TvSplitView.test.tsx` and/or `py -3 -m unittest tests.test_spectrum`
- **After every plan wave:** Run `pnpm test -- --run && py -3 -m unittest discover -s tests -p "test_*.py"`
- **Before `/gsd-verify-work`:** Full suite must be green + `pnpm run typecheck` + `pnpm run lint` + `pnpm run build`
- **Max feedback latency:** 20 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 29-01-01 | 01 | 1 | TV-02 | T-29-01 | `sink_input_id.isdigit()` + `create_subprocess_exec` (no shell); strict `resolve_spotify_sink_input_ids()` allowlist | unit | `py -3 -m unittest tests.test_spectrum` | ✅ | ✅ green |
| 29-01-02 | 01 | 1 | TV-01 | T-29-02 | `tv_auto_activate_mode` & `tv_visualizer_style` allowlist validation in `set_setting` | unit | `py -3 -m unittest tests.test_spectrum` | ✅ | ✅ green |
| 29-02-01 | 02 | 2 | TV-01, TV-02 | — | `TvSplitView` 50/50 split, 16-band `scaleY` bars, Jam QR, Burn-in Guard, `B` exit | unit | `pnpm test -- --run src/components/TvSplitView.test.tsx` | ✅ | ✅ green |
| 29-02-02 | 02 | 2 | TV-01, TV-02 | — | `TvSplitView` visual states & `<DeckifyImage />` CSP-safe artwork + JSX text nodes | unit | `pnpm test -- --run src/components/TvSplitView.test.tsx` | ✅ | ✅ green |
| 29-03-01 | 03 | 3 | TV-01, TV-02 | T-29-07, T-29-08 | `NowPlayingTab`, `SettingsTab`, `DeckifyExpandedModal` wiring + hook-slot preservation | unit | `pnpm test -- --run src/components/DeckifyExpandedModal.test.tsx src/components/tabs/NowPlayingTab.test.tsx src/components/tabs/SettingsTab.test.tsx` | ✅ | ✅ green |
| 29-03-02 | 03 | 3 | TV-01, TV-02 | — | Full Phase 29 regression (Python + Vitest) | unit | `py -3 -m unittest tests.test_spectrum && pnpm test -- --run src/components/TvSplitView.test.tsx src/components/DeckifyExpandedModal.test.tsx src/components/tabs/NowPlayingTab.test.tsx src/components/tabs/SettingsTab.test.tsx` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `tests/test_spectrum.py` — stubs for `SpectrumAnalyzer`, `compute_16_bands`, `<100ms` `parec` teardown, Eco-Mode/pause/remote gating, and `tv_*` settings/hardware context
- [x] `src/components/TvSplitView.test.tsx` — stubs for `TV-01` split layout, lyrics/Up Next fallback, Jam QR, Burn-in Guard, `TV-02` 16-band `scaleY` bars, styles, remote/Eco-Mode pills

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Visual 10-foot legibility & dynamic glow aesthetic on TV | TV-01 | Visual perception at living-room distance cannot be asserted by unit tests | Deploy to Steam Machine (`scripts/steam-machine-test.ps1 -Build`), open Deckify -> Now Playing -> TV Mode, verify 50/50 split, glow, and 10-foot lyrics |
| Live PipeWire `parec --monitor-stream` audio reactivity | TV-02 | Requires live Spotify audio stream in PipeWire on SteamOS | Play a track on Steam Machine `librespot`, open TV Mode, verify 16-band bars animate at ~15 Hz and stop when paused or exited |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 20s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** verified 2026-12-02

## Validation Audit 2026-12-02

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |
