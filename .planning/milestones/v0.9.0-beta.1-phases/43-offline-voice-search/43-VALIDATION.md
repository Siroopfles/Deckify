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
| 43-01-01 | 01 | 1 | VOICE-01 | T-43-01 | Allow-list validation for `language`/`mic_source`, `LD_LIBRARY_PATH` stripped, `exec` list form, EN/NL intent parser | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "engine or source or whisper or intent" -x` | ❌ W0 | ⬜ pending |
| 43-01-02 | 01 | 1 | VOICE-01 | T-43-02 | HTTPS + SHA256 digest verification before `os.replace` for `tiny`/`base`/`small` models & optional binary install | unit | `python3 -m pytest tests/unit/test_voice_search.py -k "model" -x` | ❌ W0 | ⬜ pending |
| 43-01-03 | 01 | 1 | VOICE-01 | T-43-03 | Security boundary & negative tests (path injection, `.monitor`, unknown language, SHA256 mismatch, `LD_LIBRARY_PATH`) | unit | `python3 -m pytest tests/unit/test_voice_search.py -x` | ❌ W0 | ⬜ pending |
| 43-02-01 | 02 | 1 | VOICE-01 | T-43-04 | Unbound-by-default `voice_search` controller chord (`[]`) + canonical English `voiceSearch.*` keys | unit | `pnpm exec vitest run src/core/chords.test.ts` | ✅ (extend) | ⬜ pending |
| 43-02-02 | 02 | 1 | VOICE-01 | — | Translations in `de`, `es`, `fr`, `nl` contain all `voiceSearch.*` keys | unit | `node -e "const fs=require('fs'); for(const l of ['de','es','fr','nl']){const s=fs.readFileSync('src/i18n/locales/'+l+'.ts','utf8'); if(!s.includes('voiceSearch.unavailable')||!s.includes('voiceSearch.modelSmallWarning')) process.exit(1);} console.log('ok')"` | ✅ (extend) | ⬜ pending |
| 43-02-03 | 02 | 1 | VOICE-01 | — | All 9 locales (`de`, `en`, `es`, `fr`, `ja`, `ko`, `nl`, `pt-BR`, `zh-CN`) pass `TranslationKey` parity | unit | `pnpm exec vitest run src/i18n/i18n.test.ts` | ✅ (auto-checks) | ⬜ pending |
| 43-03-01 | 03 | 2 | VOICE-01 | T-43-05 | `0o600` temp WAV creation & unconditional `os.unlink()` in `finally`, `<100ms` `parec` shutdown, silence & 8s timeout | unit | `python3 -m pytest tests/unit/test_voice_search_service.py -k "recorder or privacy" -x` | ❌ W0 | ⬜ pending |
| 43-03-02 | 03 | 2 | VOICE-01 | T-43-07 | Opt-in gate, `"voice"` ducking set/restore, smart routing, offline Phase 40 `local_music` fallback | unit | `python3 -m pytest tests/unit/test_voice_search_service.py -k "service or fallback" -x` | ❌ W0 | ⬜ pending |
| 43-03-03 | 03 | 2 | VOICE-01 | T-43-06 | Zero raw transcript logging & `async export_diagnostics_zip` exclusion of `voice_models`/`.wav` | unit | `python3 -m pytest tests/unit/test_voice_search_service.py -x` | ❌ W0 | ⬜ pending |
| 43-04-01 | 04 | 2 | VOICE-01 | T-43-08 | `SettingsV2` & `DEFAULT_SETTINGS` default `voice_search_enabled: False` + `voice_models` storage bucket | unit | `python3 -c "from py_modules.core.config import DEFAULT_SETTINGS; assert DEFAULT_SETTINGS['voice_search_enabled'] is False; assert DEFAULT_SETTINGS['voice_search_model'] == 'base'; assert DEFAULT_SETTINGS['voice_search_language'] == 'auto'; print('ok')"` | ✅ (in-place) | ⬜ pending |
| 43-04-02 | 04 | 2 | VOICE-01 | T-43-09 | 7 Phase 43 RPCs aligned 1:1 across `RPC_SPECS`, `main.Plugin`, and `src/core/rpcClient.ts` (`codegen:check`) | contract | `pnpm run codegen:check` | ✅ (in-place) | ⬜ pending |
| 43-04-03 | 04 | 2 | VOICE-01 | — | Full RPC contract alignment verified in `tests/contract/test_plugin_api.py` | contract | `pnpm run codegen:check && python3 -m pytest tests/contract/test_plugin_api.py -x` | ✅ (extend) | ⬜ pending |
| 43-05-01 | 05 | 3 | VOICE-01 | T-43-10 | `SearchTab` mic button/status bar/dimmed fallback + `QuickAccessMenu` button & `SilentBanner` chord handler (`pointerEvents: "none"`) | unit | `pnpm exec vitest run src/features/library/SearchTab.test.tsx` | ✅ (extend) | ⬜ pending |
| 43-05-02 | 05 | 3 | VOICE-01 | — | `ControlsChordsCategory` setup card + `StorageDashboardCard` `voice_models` row, zero `flow-children="row"` | unit | `pnpm exec vitest run src/features/settings/SettingsTab.test.tsx` | ✅ (extend) | ⬜ pending |
| 43-05-03 | 05 | 3 | VOICE-01 | — | Read-only CDP module `23-phase43-voice-search.mjs` + full verification gate | CDP | `pnpm run cdp:bundle && python3 -m pytest tests/unit tests/contract -q && pnpm exec vitest run && pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm run build && pnpm run check:bundle` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/unit/test_voice_search.py` — pure-stdlib backend tests for `engine`, `models`, `intent`, and security validation (mocking `pactl`, `whisper-cli`, and download opener).
- [ ] `tests/unit/test_voice_search_service.py` — unit tests for `recorder` (`0o600` temp WAV, silence auto-stop, 8s timeout, `<100ms` kill), `service` (`"voice"` ducking, smart routing, Phase 40 `local_music` fallback), zero transcript logging, and `export_diagnostics_zip` exclusion.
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
