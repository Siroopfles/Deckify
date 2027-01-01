---
phase: "58"
name: "Test Suite Green Recovery & Static Gate Hygiene"
slug: "test-suite-green-recovery-static-gate-hygiene"
created: "2027-01-01"
status: "in_progress"
requirements:
  - TEST-01
  - TEST-02
---

# Phase 58: Test Suite Green Recovery & Static Gate Hygiene — Context

## Goal

Restore 100% green `tests/unit` execution (eliminating all Phase 52/53 test drift, hangs, and `MagicMock` teardown leaks), pass `scripts/check_test_theater.py` and all static Python CI gates, and verify the full `pnpm test` (Vitest) suite.

## Scope & Decisions

### D-01: Update Tests to Match Phase 52/53 Production Behavior
- Do **not** revert Phase 52/53 hardening to satisfy stale mocks.
- Update `CutsceneDetector` tests to mock `asyncio.create_subprocess_exec`, async `stdout.read`, async `wait`, `returncode = None`, and `control_playback("pause"|"play")`.
- Update `factory_reset` test to assert canonical `_token_expires_at`.
- Update `set_pa_volume_percent`, `set_eq_preamp`, `lifecycle_orchestrator`, `release.yml`, and `polling` test mocks to match current production contracts.

### D-02: Eliminate Shared-Session `MagicMock` Logger Leak
- Fix `monkeypatch.setattr(lc.decky.logger, "error", err_log)` in `tests/unit/test_domains_audio_lifecycle_cov.py` so teardown does not delete `.error` on the shared `MagicMock` logger for subsequent tests.

### D-03: Preserve Existing Allowlist Ratchet
- Do **not** inflate `ALLOWLIST_PRIVATE_PATCH` in `scripts/check_test_theater.py`.
- Annotate newly added private patches beyond existing allowlist counts with `# -- <reason>`, and fix `py_modules/core/resilience.py` pragma formatting (`# pragma: no cover -- ...`) and wrap its long docstring.

### D-04: Local Commit Only (No Tag / No Push)
- Commit Phase 58 locally once all gates and Vitest pass.
