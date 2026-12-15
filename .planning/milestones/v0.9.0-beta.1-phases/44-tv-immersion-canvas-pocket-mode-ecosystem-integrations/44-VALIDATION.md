---
phase: "44"
slug: "tv-immersion-canvas-pocket-mode-ecosystem-integrations"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-14"
---

# Phase 44 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest (`pyproject.toml`, `asyncio_mode = "auto"`) + Vitest `^5.1.0` (`package.json`) |
| **Config file** | `pyproject.toml`, `vitest.config.ts` |
| **Quick run command** | `pnpm exec vitest run <file>` / `python3 -m pytest <file> -x` |
| **Full suite command** | `python3 -m pytest tests/unit tests/contract -q && pnpm exec vitest run && pnpm run codegen:check` |
| **Estimated runtime** | ~45 seconds |

---

## Sampling Rate

- **After every task commit:** Run targeted `pytest` or `vitest run <file>` for changed module
- **After every plan wave:** Run `python3 -m pytest tests/unit tests/contract -q && pnpm exec vitest run && pnpm run codegen:check`
- **Before `/gsd-verify-work`:** Full suite must be green + `pnpm run build && pnpm run check:bundle && pnpm run cdp:bundle`
- **Max feedback latency:** 60 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 44-01-01 | 01 | 1 | ECO-02 | T-44-01 | Only `https://` Canvas URLs accepted; static album art fallback on error/Eco-Mode | unit | `python3 -m pytest tests/unit/test_cdp_canvas.py -x` | ❌ W0 | ⬜ pending |
| 44-01-02 | 01 | 1 | ECO-03 | T-44-02 | Dynamic sysfs backlight scan + `brightnessctl` fallback; atomic restore snapshot on crash/restart | unit | `python3 -m pytest tests/unit/test_pocket_mode.py -x` | ❌ W0 | ⬜ pending |
| 44-02-01 | 02 | 1 | ECO-04 | T-44-03 | Strict MAC regex & broadcast IP validation; no `shell=True` | unit | `python3 -m pytest tests/unit/test_wol.py -x` | ❌ W0 | ⬜ pending |
| 44-02-02 | 02 | 1 | ECO-05 | T-44-04 | RFC1918/localhost default guard; `0o600` `ha_secrets.json`; redaction from logs & Diagnostics Zip | unit | `python3 -m pytest tests/unit/test_ha_emitter.py -x` | ❌ W0 | ⬜ pending |
| 44-03-01 | 03 | 1 | ECO-06 | T-44-05 | `_build_deck_command` runs as UID 1000 `deck` with `LD_LIBRARY_PATH` stripped; clean cancel/kill | unit | `python3 -m pytest tests/unit/test_flatpak_installer.py -x` | ❌ W0 | ⬜ pending |
| 44-04-01 | 04 | 2 | ECO-01..06 | — | 1:1 `RPC_SPECS`, `main.Plugin`, `rpcClient.ts`, `SettingsV2`, `CHORD_ACTION_IDS`, and 9-locale i18n parity | contract | `pnpm run codegen:check && python3 -m pytest tests/contract/test_plugin_api.py -x && pnpm exec vitest run src/i18n/i18n.test.ts` | ✅ | ⬜ pending |
| 44-05-01 | 05 | 3 | ECO-01, ECO-02, ECO-03 | — | `DeckifyOverlay` `tv-corner` & Canvas fallback, `TvSplitView` Canvas, `PocketModeOverlay` 2s hold-to-unlock | unit | `pnpm exec vitest run src/app/overlay/DeckifyOverlay.test.tsx src/app/tv/TvSplitView.test.tsx src/app/overlay/PocketModeOverlay.test.tsx` | Extend / ❌ W0 | ⬜ pending |
| 44-06-01 | 06 | 3 | ECO-04, ECO-05, ECO-06 | — | `DevicesTab` WoL controls, Settings cards, Onboarding Wizard Flatpak installer, read-only CDP test | unit + CDP | `pnpm run cdp:bundle && pnpm exec vitest run src/features/playback/DevicesTab.test.tsx src/features/settings/SettingsTab.test.tsx` | Extend / ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_cdp_canvas.py` — covers `ECO-02`
- [ ] `tests/unit/test_pocket_mode.py` — covers `ECO-03`
- [ ] `tests/unit/test_wol.py` — covers `ECO-04`
- [ ] `tests/unit/test_ha_emitter.py` — covers `ECO-05`
- [ ] `tests/unit/test_flatpak_installer.py` — covers `ECO-06`
- [ ] `scripts/cdp-tests/24-phase44-eco.mjs` — read-only Phase 44 CDP verification (`D-17`)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live Spotify Canvas CDP `:9229` selector extraction | ECO-02 | Requires live Spotify Desktop Flatpak with active Canvas track | Enable Canvas in Settings on Steam Machine, play a Canvas-enabled track, verify video loops in `NowPlayingTab`/`TvSplitView` and falls back cleanly on error |
| Physical backlight dim/restore on Steam Deck/Machine | ECO-03 | Hardware sysfs node varies across devices | Enter Pocket Mode from QAM, verify screen dims and inputs lock while volume/skip chords work, hold unlock 2s to restore exact prior brightness |
| Real Home Assistant Webhook/MQTT broker receipt | ECO-05 | Requires user's LAN Home Assistant instance | Configure local HA URL or MQTT broker in Settings, press Test Emit, verify payload arrives and zero secrets appear in Diagnostics Zip |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
