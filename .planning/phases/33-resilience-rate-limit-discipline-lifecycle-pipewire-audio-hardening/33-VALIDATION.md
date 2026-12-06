---
phase: "33"
slug: "resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening"
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-03"
---

# Phase 33 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `unittest` (Python 3.14.0 stdlib) + `vitest` 5.1.0 (`pnpm test`) |
| **Config file** | `package.json` (`test`, `test:python`, `typecheck`, `lint`, `codegen:check`) |
| **Quick run command** | `py -m unittest tests/test_resilience.py` / `pnpm test -- src/core/rpcClient.test.ts` |
| **Full suite command** | `py -m unittest discover -s tests -p "test_*.py"` and `pnpm test` and `pnpm typecheck` and `pnpm lint` and `pnpm codegen:check` |
| **Estimated runtime** | ~25 seconds |

---

## Sampling Rate

- **After every task commit:** Relevant Python `unittest` file(s) + `pnpm test -- <file>` + `pnpm typecheck`
- **After every plan wave:** `py -m unittest discover -s tests -p "test_*.py"`, `pnpm test`, `pnpm lint`, `pnpm codegen:check`
- **Before `/gsd-verify-work`:** Full suite green + Steam Machine live verification (`scripts/steam-machine-test.ps1 -Build` + `scripts/steam-cdp-verify.mjs`)
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 33-01-01 | 01 | 1 | RESIL-01 | T-33-01 | Uniform `{ ok, data, error }` envelope, no stack/token leak | unit | `py -m unittest tests/unit/test_resilience_phase33.py` | ✅ | ✅ green |
| 33-02-01 | 02 | 1 | RESIL-02 | T-33-02 | Token-bucket priority queue preempts background calls & pauses polling on 429 | unit | `py -m unittest tests/unit/test_rate_limiter_scheduler.py` | ✅ | ✅ green |
| 33-03-01 | 03 | 2 | RESIL-03 | — | Frontend coalescing + `AbortController` silent abort | unit | `pnpm test -- src/core/coalesce.test.ts src/hooks/usePlaybackClock.test.ts` | ✅ | ✅ green |
| 33-04-01 | 04 | 1 | RESIL-04 | T-33-03 | `TaskSupervisor` (`TaskGroup`) deterministic `_unload` teardown & zero zombies | unit | `py -m unittest tests/unit/test_task_supervisor.py` | ✅ | ✅ green |
| 33-05-01 | 05 | 2 | RESIL-05 | T-33-04 | Watchdogs recover corrupt config/cache, stale lockfiles, crashed `librespot` | unit | `py -m unittest tests/test_resilience.py tests/test_plugin_lifecycle.py` | ✅ | ✅ green |
| 33-06-01 | 06 | 2 | AUDIO-01, PLAT-05 | T-33-05 | `pactl subscribe` hot-plug, `steamwebhelper`/`Chromium` deny-list, auto-pause on sink loss | unit | `py -m unittest tests/test_dock.py tests/test_device_and_engine.py tests/unit/test_settings_v2_migration.py` | ✅ | ✅ green |
| 33-07-01 | 07 | 2 | AUDIO-02, AUDIO-03 | — | ReplayGain `"track"` default, 10-band EQ/crossfade, passive Connect handoff | unit + UI | `py -m unittest tests/test_equalizer.py tests/test_crossfade.py tests/test_connect_hub.py` & `pnpm test -- src/components/common/PlaybackStatusPill.test.tsx` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `tests/unit/test_resilience_phase33.py` — covers `RESIL-01` (uniform envelope + 3-domain circuit breakers)
- [x] `tests/unit/test_rate_limiter_scheduler.py` — covers `RESIL-02` (priority preemption + `Retry-After` polling pause)
- [x] `tests/unit/test_task_supervisor.py` — covers `RESIL-04` (`TaskGroup` teardown + subprocess cleanup)
- [x] `src/core/coalesce.test.ts` — covers `RESIL-03` (trailing coalescer + `AbortController` silent abort)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live Dock/HDMI/BT hot-plug & Steam UI click sound preservation | AUDIO-01, PLAT-05 | Requires physical SteamOS PipeWire sinks & audio hardware | Deploy to Steam Machine, toggle BT/HDMI sink during playback, verify auto-pause and Steam UI sounds remain audible |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 30s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** approved

## Validation Audit 2026-12-06

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |
