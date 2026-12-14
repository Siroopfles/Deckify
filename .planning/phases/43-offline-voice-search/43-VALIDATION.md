---
phase: "43"
slug: "offline-voice-search"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-14"
---

# Phase 43 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `pytest` (Python unit + contract) & `vitest` (TypeScript/React) |
| **Config file** | `pyproject.toml`, `vitest.config.ts` |
| **Quick run command** | `python3 -m pytest tests/unit/test_voice_search.py -x` |
| **Full suite command** | `python3 -m pytest tests/unit tests/contract -q && pnpm exec vitest run && pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm run build && pnpm run check:bundle` |
| **Estimated runtime** | ~45 seconds |

---

## Sampling Rate

- **After every task commit:** Targeted `pytest` or `vitest` file for the edited module
- **After every plan wave:** `python3 -m pytest tests/unit tests/contract -q && pnpm exec vitest run && pnpm run codegen:check`
- **Before `/gsd-verify-work`:** Full suite must be green (no relaxed thresholds)
- **Max feedback latency:** 60 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 43-01-01 | 01 | 1 | VOICE-01 | T-43-01 | Allow-list validation for `model_id`/`language`/`mic_source`, `LD_LIBRARY_PATH` stripped, `exec` list form | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "engine or source or whisper" -x` | ❌ W0 | ⬜ pending |
| 43-01-02 | 01 | 1 | VOICE-01 | T-43-02 | HTTPS + SHA256 digest verification before `os.replace` for model/binary downloads | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "model" -x` | ❌ W0 | ⬜ pending |
| 43-01-03 | 01 | 1 | VOICE-01 | — | Pure-stdlib EN/NL intent parser (`play`/`speel`, `search`/`zoek`, `pause`/`pauze`, `resume`/`hervat`, `next`/`skip`/`volgende`, `previous`/`vorige`, `like`/`favoriet`) | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "intent" -x` | ❌ W0 | ⬜ pending |
| 43-02-01 | 02 | 1 | VOICE-01 | T-43-03 | `0o600` temp WAV creation & unconditional `os.unlink()` in `finally`, `<100ms` `parec` shutdown | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "recorder or privacy" -x` | ❌ W0 | ⬜ pending |
| 43-02-02 | 02 | 2 | VOICE-01 | T-43-04 | `"voice"` ducking set/restore, smart routing, offline Phase 40 fallback, no raw transcript logging or Diagnostics Zip leakage | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "service or fallback or diagnostics" -x` | ❌ W0 | ⬜ pending |
| 43-03-01 | 03 | 2 | VOICE-01 | — | 1:1 RPC contract alignment (`RPC_SPECS` ↔ `main.Plugin` ↔ `rpcClient.ts`) | contract | `pnpm run codegen:check && python3 -m pytest tests/contract/test_plugin_api.py -x` | ✅ (extend) | ⬜ pending |
| 43-03-02 | 03 | 2 | VOICE-01 | — | `voice_search` chord (unbound default), `SearchTab` mic states, QAM button, Settings setup card, `StorageDashboardCard` row | unit | `pnpm exec vitest run src/core/chords.test.ts src/features/library/SearchTab.test.tsx src/features/settings/SettingsTab.test.tsx` | ✅ (extend) | ⬜ pending |
| 43-04-01 | 04 | 3 | VOICE-01 | — | All 9 locales contain every `voiceSearch.*` key, zero `flow-children="row"` | unit | `pnpm exec vitest run src/i18n/i18n.test.ts` | ✅ (auto-checks) | ⬜ pending |
| 43-04-02 | 04 | 3 | VOICE-01 | — | Read-only CDP module `23-phase43-voice-search.mjs` + full verification gate | CDP | `pnpm run cdp:bundle && python3 -m pytest tests/unit tests/contract -q && pnpm exec vitest run && pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm run build && pnpm run check:bundle` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_voice_search.py` — pure-stdlib backend tests for `engine`, `models`, `recorder`, `intent`, and `service` (mocking `parec`, `pactl`, `whisper-cli`, `VolumeFader`, `StorageService`).
- [ ] `scripts/cdp-tests/23-phase43-voice-search.mjs` — read-only CDP verification module checking idle/unavailable mic state, Voice Search Settings card, `StorageDashboardCard`, and zero `flow-children="row"`.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live Steam Deck microphone push-to-talk transcription with `whisper-cli` | VOICE-01 | Requires physical microphone and installed `whisper-cli` + GGML model on handheld hardware | Enable Voice Search in Settings, tap mic in `SearchTab` or trigger chord, say `"Play Synthwave"` / `"Speel Queen"`, confirm ducking during capture, auto-stop on silence, and playback/search routing. |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
