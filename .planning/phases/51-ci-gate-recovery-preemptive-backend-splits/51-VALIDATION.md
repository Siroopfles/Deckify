---
phase: "51"
slug: "ci-gate-recovery-preemptive-backend-splits"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-29"
---

# Phase 51 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | `pytest` (Python) + `vitest` (TS) + repository static gate scripts |
| **Config file** | `pyproject.toml` (`[tool.pytest.ini_options]`, `[tool.coverage.run]`, `[tool.ruff]`) |
| **Quick run command** | `python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py && python3 scripts/check_test_theater.py && python3 scripts/check_test_parity.py` |
| **Full suite command** | `python3 -m pytest tests/unit/test_check_test_parity.py tests/unit/test_check_coverage_ratchet.py tests/unit/test_domains_library_audio_cov50.py tests/unit/test_settings_rpc_groups_coverage.py tests/unit/test_multi_account_oauth.py tests/unit/test_py_r7_domains_b.py tests/unit/test_py_r7_integrations_b.py tests/unit/test_py_r7_core.py tests/unit/test_py_r8_core_int.py tests/unit/test_core_storage_settings_cov50.py tests/unit/test_rpc_layer_coverage.py` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run relevant static gate + targeted pytest file(s)
- **After every plan wave:** Run `python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py && python3 scripts/check_test_theater.py && python3 scripts/check_test_parity.py` + targeted split tests
- **Before `/gsd-verify-work`:** Full suite must be green + `ruff check .` verified in CI / dev host
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 51-01-01 | 01 | 1 | CI-01 | T-51-02 | Unidirectional `lifecycle.py` -> `spotify_client_lifecycle.py` split preserves symlink/`O_NOFOLLOW`/`0o600`/UID-1000 checks & mocks, zero new SCC cycles | static gate + unit | `python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py && python3 -m pytest tests/unit/test_py_r7_domains_b.py tests/unit/test_domains_library_audio_cov50.py tests/unit/test_rpc_layer_coverage.py` | ✅ | ⬜ pending |
| 51-01-02 | 01 | 1 | CI-01 | T-51-01 | Pure `settings_rpc_validators.py` (`core` -> `contracts`/`core` only) preserves regexes, containment & clamping | static gate + unit | `python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py && python3 -m pytest tests/unit/test_settings_rpc_groups_coverage.py tests/unit/test_core_storage_settings_cov50.py tests/unit/test_py_r7_core.py tests/unit/test_py_r8_core_int.py` | ✅ | ⬜ pending |
| 51-01-03 | 01 | 1 | CI-01 | T-51-03 | `oauth_profiles.py` split preserves token lifecycle lock, cache clearing & mocks | static gate + unit | `python3 scripts/check_file_size.py && python3 scripts/check_import_layering.py && python3 -m pytest tests/unit/test_py_r7_integrations_b.py tests/unit/test_multi_account_oauth.py` | ✅ | ⬜ pending |
| 51-02-01 | 02 | 1 | CI-02 | T-51-04 | Durable parity baseline JSON outside `.planning/phases/` | static gate + unit | `python3 scripts/check_test_parity.py && python3 -m pytest tests/unit/test_check_test_parity.py` | ✅ | ⬜ pending |
| 51-02-02 | 02 | 1 | CI-02, CI-05 | T-51-05 | `resilience_bookmarks.py:290` `E501` wrapped with `# pragma: no cover -- overridden` preserved & `fuzz.test.ts` removed from `ALLOWLIST_CONSOLE_LOG` | static gate | `python3 -m py_compile py_modules/core/resilience_bookmarks.py && python3 scripts/check_test_theater.py` | ✅ | ⬜ pending |
| 51-02-03 | 02 | 1 | CI-05 | — | All 3 stale todos archived from `.planning/todos/pending/` to `.planning/todos/done/` | filesystem check | `test "$(find .planning/todos/pending -maxdepth 1 -name '*.md' | wc -l)" -eq 0` | ✅ | ⬜ pending |
| 51-02-04 | 02 | 1 | CI-02 | — | Blocking human/CI checkpoint: `ruff check --fix . && ruff check .` reports 0 errors | lint (checkpoint) | `ruff check .` | ❌ (CI) | ⬜ pending |
| 51-03-01 | 03 | 2 | CI-03 | T-51-07 | `ci.yml` single `--all --from-json coverage/coverage.json` run (gitignored) | static / yaml | `python3 scripts/check_coverage_ratchet.py --help && python3 -m pytest tests/unit/test_check_coverage_ratchet.py` | ✅ | ⬜ pending |
| 51-03-02 | 03 | 2 | CI-03 | T-51-06, T-51-07 | `release.yml` Node 22 + blocking gates (no `continue-on-error`) + secret-gated SSH canary defaulting to `--verify-only` | static / yaml | `python3 -c "s=open('.github/workflows/release.yml').read(); assert 'node-version: 20' not in s and s.count('node-version: 22')==3"` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

Existing infrastructure covers all phase requirements. `scripts/test_parity_baseline.json` is generated via `python3 scripts/check_test_parity.py --snapshot`.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| `ruff check .` reports 0 errors | CI-02 | `ruff` is not installed in the local Termux environment (`EXIT=127`) | Run `ruff check .` in GitHub Actions CI or a dev host with `ruff` installed and confirm exit 0 with 0 errors. |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
