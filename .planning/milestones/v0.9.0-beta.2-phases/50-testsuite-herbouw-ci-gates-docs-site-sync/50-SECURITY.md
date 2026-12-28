---
phase: "50"
slug: "testsuite-herbouw-ci-gates-docs-site-sync"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 3
block_on: low
created: "2026-12-27"
audited_head: "99ecff4"
---

# Phase 50 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| repo/CI → gates en scripts | Onbetrouwbare wijzigingen kruisen de gate-grens; gates falen hard in plaats van stil groen | Source code, tests, CI workflows, compliance/theater checks, coverage & ESLint ratchets |
| externe packages/tools → repo | Supply-chain invoer alleen gepind en na legitimacy-check waar vereist | npm/pip devDependencies, ShellCheck binary + SHA-256, Playwright, GitHub Actions |
| plugin backend (`_root`) → OS/subprocess/network | UID-1000 privilege-drop, `shell=False` argv-lijsten, redirect-blokkade en tar-extractievalidatie | Process commands, HTTP API responses, Spotify OAuth tokens, tarball archives |
| build-time CI → publieke static site (`site/`) | Statisch dashboard zonder runtime-server of secrets in output | Publieke status/releases/badges (`GITHUB_TOKEN` blijft uitsluitend in CI build) |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation / Evidence | Status |
|-----------|----------|-----------|----------|-------------|-----------------------|--------|
| T-50-01 | Tampering | `package.json`/`pnpm-lock.yaml` | high | mitigate | `package.json:45-64` exact pins (`@testing-library/dom: "10.4.2"`, `@testing-library/react: "16.3.3"`, `jsdom: "31.3.0"`, `playwright: "1.66.1"`); `requirements-dev.txt:2-11` exact `==` pins (`vcrpy==9.4.2`). | closed |
| T-50-02 | Denial of Service | `vitest.config.ts` maxWorkers | medium | mitigate | `vitest.config.ts:13-14` retains `maxWorkers: 1` and `fileParallelism: false`. | closed |
| T-50-03 | Repudiation | `50-BASELINE.md` | low | mitigate | `50-BASELINE.md:3-5,48-50` records date (`2026-12-21`), branch, and baseline measurement commands. | closed |
| T-50-SC | Tampering | npm/pip/cargo installs & CI-tools | high | mitigate | Shared supply-chain register. Human-approved checkpoints in `50-01-SUMMARY.md:84` (jsdom), `50-15-SUMMARY.md:53` (ShellCheck `v0.12.0` + SHA-256), `50-18-SUMMARY.md:51,63` (`playwright@1.66.1`); exact pins in `package.json`, `requirements-dev.txt`, and `.github/workflows/ci.yml:146-147,155`. | closed |
| T-50-04 | Tampering | `scripts/check_test_theater.py` allowlist | medium | mitigate | `scripts/check_test_theater.py:42-160` shrinking-only allowlists with plan refs; exits `0` live. | closed |
| T-50-05 | Repudiation | `50-THEATER-MAPPING.md` | medium | mitigate | `50-THEATER-MAPPING.md:1-60+` maps removals to replacement tests/gates. | closed |
| T-50-06 | Information Disclosure | `tests/fixtures/vcr/python` cassettes | high | mitigate | `tests/fixtures/vcr/__init__.py:53-55` sets `filter_headers`, `filter_post_data_parameters`, and `before_record_response=_scrub_response`; grep across all 6 YAML cassettes shows `REDACTED` only (zero real tokens). | closed |
| T-50-07 | Tampering | `py_modules/integrations/spotify/client.py` | medium | mitigate | `client.py:31-40` `_NoRedirectHandler.redirect_request` returns `None`; `_urlopen_no_redirect` uses `context=_API_SSL_CTX`. | closed |
| T-50-08 | Repudiation | `50-THEATER-MAPPING.md` eindstand | medium | mitigate | `50-THEATER-MAPPING.md` documents all 36 removed grep rules with replacement/gate references. | closed |
| T-50-09 | Denial of Service | `tests/integration/test_e2e_behavior.py` | low | mitigate | `test_e2e_behavior.py:5,451,645` uses `await asyncio.sleep(0)` only; `--check-sleeps` exits `0`. | closed |
| T-50-10 | Tampering | `tests/conftest.py` stub-installatie | medium | mitigate | `tests/conftest.py:153-187` `_isolate_decky_shim` autouse fixture snapshots and restores `sys.modules["decky"]`, `main.decky`, and `decky_shim.decky`. | closed |
| T-50-11 | Repudiation | theater-allowlist (`check_test_theater.py`) | low | mitigate | `scripts/check_test_theater.py:45-160` annotates every remaining entry with plan refs; `ALLOWLIST_SYS_MODULES` reduced to 2 documented entries (`test_discovery.py`, `test_soundtrack.py`). | closed |
| T-50-12 | Denial of Service | `py_modules/features` pollers | medium | mitigate | `tests/conftest.py:23-126` provides `FakeClock`; `check_test_theater.py --check-sleeps` passes with `ALLOWLIST_SLEEPS = {}`. | closed |
| T-50-13 | Tampering | pragma-gebruik in `py_modules/rpc` & `features` | medium | mitigate | `scripts/check_test_theater.py:224-258` enforces `pragma: no cover -- <reason>` and `v8 ignore ... -- <reason>`; `ALLOWLIST_PRAGMA = {}`; exits `0`. | closed |
| T-50-14 | Elevation of Privilege | `main.py` privilege-split | high | mitigate | `plugin.json:4` has `flags: ["_root"]`; `py_modules/core/decky_shim.py:31-32,84,90` and `py_modules/domains/audio/lifecycle.py:468-484` enforce fail-closed UID-1000 drop and `LD_LIBRARY_PATH` stripping. | closed |
| T-50-15 | Tampering | subprocess-paden in integrations | high | mitigate | `scripts/check_decky_compliance.py:183-270` AST-scans `subprocess` (incl. `from subprocess import` and `os.system` aliases), rejects `shell=True` and string commands; exits `0`. | closed |
| T-50-16 | Tampering | pragma- & `exclude_lines`-beleid | high | mitigate | `pyproject.toml:25-33` sets `fail_under = 100` with minimal justified `exclude_lines`; `check_test_theater.py` enforces `-- <reason>` on all pragmas (`ALLOWLIST_PRAGMA = {}`). | closed |
| T-50-17 | Repudiation | SUMMARY pragma-rapport | low | mitigate | `50-08-SUMMARY.md:93-96` logs pragma audit (`4` pragmas at plan 50-08, `ALLOWLIST_PRAGMA = {}`); see Informational Notes for post-50-08 growth to 28 reasoned pragmas. | closed |
| T-50-18 | Tampering | `src/test` `@decky/ui` test-double | medium | mitigate | `src/test/setup.ts:5-12` documents boundary: only `@decky/ui` primitives in `deckyUiMock.tsx` are doubled; React itself is never mocked. | closed |
| T-50-19 | Denial of Service | jsdom suite-duur | low | mitigate | `vitest.config.ts:13-14` keeps `maxWorkers: 1` and `fileParallelism: false`. | closed |
| T-50-20 | Tampering | msw-netwerklaag in tests | medium | mitigate | `src/test/mswServer.ts:96-109` enforces `onUnhandledRequest: "error"` and `onUnhandledFrame: "error"`. | closed |
| T-50-21 | Denial of Service | features-suite duur onder jsdom | low | mitigate | `vitest.config.ts:13-14` keeps `maxWorkers: 1`; suite timing recorded in `50-VERIFICATION.md` (`3m16s`). | closed |
| T-50-22 | Repudiation | parity-baseline na split | medium | mitigate | `50-PARITY-BASELINE.json:1-40` records post-rebuild parity strictly above previous snapshot (Python 1607/1552 cases, Vitest 694/666 cases). | closed |
| T-50-23 | Tampering | `v8 ignore` in settings | medium | mitigate | `scripts/check_test_theater.py:29-30,240-250` enforces `v8 ignore\b.*--\s*\S+` across `.ts/.tsx/.js/.jsx`; exits `0`. | closed |
| T-50-24 | Tampering | `v8 ignore` en coverage-include | high | mitigate | `vitest.config.ts:18-45` includes all 6 `src/` layers + `src/index.tsx` + `src/utils.ts` with `thresholds: 100/100/100/100`; `v8 ignore` gated by `check_test_theater.py`. | closed |
| T-50-25 | Information Disclosure | msw fixtures | low | mitigate | `src/test/mswServer.ts:52-60` scrubs token payloads through `scrubTokenPayload(...)` to `"REDACTED"`; no real tokens/account data. | closed |
| T-50-26 | Elevation of Privilege | `plugin.json` flags `_root` | high | mitigate | `scripts/check_decky_compliance.py:39-47,124-137` enforces `ALLOWED_PLUGIN_FLAGS` (`_root` only with justification); exits `0`. | closed |
| T-50-27 | Tampering | subprocess AST-scan | high | mitigate | `scripts/check_decky_compliance.py:225-261` forbids `shell=True`, non-False `shell=`, string commands, `os.system`, `eval`, `exec`; exits `0`. | closed |
| T-50-28 | Denial of Service | file-size allowlist | low | mitigate | `scripts/check_file_size.py:37-120` hard shrinking allowlist with per-layer budgets; exits `0`. | closed |
| T-50-29 | Tampering | `install.sh` tar-extractie | high | mitigate | `install.sh:41-44,126-150` verifies 64-hex SHA-256 checksum before stopping services/extracting, rejects absolute/traversal/symlink/hardlink/special archive entries, and extracts to `$STAGE_DIR`. | closed |
| T-50-30 | Denial of Service | `uninstall.sh` `rm -rf` | high | mitigate | `uninstall.sh:18-25,46-48,83-96` validates absolute non-root `HOME` without relative segments, verifies non-symlink `plugin.json` marker containing `"name": "Deckify"`, and runs `rm -rf --`. | closed |
| T-50-31 | Elevation of Privilege | `deploy.sh` SSH/SCP input | high | mitigate | `deploy.sh:30-31,66,83-88,131-160` parameterizes `DECK_USER`/`DECK_DIR`, validates `DECK_USER` regex, and quotes remote SSH paths with `printf '%q'`. | closed |
| T-50-32 | Elevation of Privilege | `ci.yml` permissions | high | mitigate | `.github/workflows/ci.yml:12-13` top-level `permissions: contents: read`; `security-events: write` ONLY job-level at `ci.yml:191-193`. | closed |
| T-50-33 | Tampering | ShellCheck & CI-tools pinning | high | mitigate | `.github/workflows/ci.yml:146-147,155` pins ShellCheck `v0.12.0` with SHA-256 `28827970d4166f58329182a0593f506ea54b40e34f18414ff43392baff9dc754` verified via `sha256sum -c -`. | closed |
| T-50-34 | Repudiation | Codacy-uitsluitingen in `.codacy.yml` | medium | mitigate | `.codacy.yml:1-22` excludes only build outputs, caches, generated bindings, and `.planning/`/`.agents/` with inline motivations. | closed |
| T-50-35 | Information Disclosure | `docs/internal/` audit-bestanden | medium | mitigate | `docs/internal/` holds `Deckify Complete Audit Report.md` and `deckify_tech_debt_audit_gsd.md` moved out of public repo root. | closed |
| T-50-36 | Repudiation | `SECURITY.md` `_root`-beschrijving | high | mitigate | `SECURITY.md:48` honestly describes `plugin.json` `flags: ["_root"]` (UID 0 backend, UID 1000 drop, `shell=False`, `LD_LIBRARY_PATH` stripped). | closed |
| T-50-37 | Tampering | `site/index.html` XSS | high | mitigate | `site/index.html:6` sets strict CSP meta (`default-src 'self'; script-src 'self'; ...; object-src 'none'; form-action 'none'`); `site/app.js` uses `textContent` with zero `innerHTML`/inline handlers. | closed |
| T-50-38 | Information Disclosure | dashboard build-time data | medium | mitigate | Zero secrets/tokens found in `site/`; `GITHUB_TOKEN` confined to `.github/workflows/deploy-pages.yml:38,60` and `ci.yml:185` build steps. | closed |
| T-50-39 | Elevation of Privilege | plugin-web-UI afwezigheid | high | mitigate | Zero `HTTPServer`/`http.server`/`ThreadingHTTPServer` in `py_modules/` or `main.py`; static-only dashboard (`site/app.js:339`). | closed |
| T-50-40 | Denial of Service | canary als CI-gate | high | mitigate | `.github/workflows/canary.yml:4-21` is nightly (`schedule` gated behind `vars.CANARY_RUNNER_ENABLED == 'true'`), `workflow_dispatch`, and `continue-on-error: true` (non-blocking). | closed |
| T-50-41 | Tampering | Playwright devDependency | high | mitigate | `package.json:64` pins `"playwright": "1.66.1"` exact; checkpoint recorded in `50-18-SUMMARY.md:51,63`. | closed |
| T-50-42 | Information Disclosure | CDP-screenshots en logs | medium | mitigate | `scripts/steam-machine-smoke.sh` logs no tokens, secrets, or OAuth credentials (verified via grep). | closed |
| T-50-43 | Tampering | coverage- en ESLint-normen | high | mitigate | `pyproject.toml:25` `fail_under = 100`, `scripts/coverage_ratchet.json` 7/7 layers at `100.0`, `vitest.config.ts:34-43` `100/100/100/100`, ESLint `--max-warnings=0`. | closed |
| T-50-44 | Repudiation | eindverificatie in SUMMARY | medium | mitigate | `50-19-SUMMARY.md:47-61` records full gate outcomes (11/11 active CI jobs green). | closed |

*Status: open · closed · open — below low threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above `workflow.security_block_on` (`low`) count toward `threats_open`*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Live Static Gates Executed (HEAD `99ecff4`)

| Gate Command | Result |
|--------------|--------|
| `python3 scripts/check_test_theater.py` | Exit `0` — `Test theater gate (6 checks) PASSED.` |
| `python3 scripts/check_test_theater.py --check-sleeps` | Exit `0` — `Test sleep gate PASSED.` |
| `python3 scripts/check_decky_compliance.py` | Exit `0` — `Decky Store compliance check passed.` |
| `python3 scripts/check_file_size.py` | Exit `0` — `File-size budget check passed.` |

---

## Informational Notes (Non-Blocking)

- **Pragma count delta since 50-08:** `50-08-SUMMARY.md:95` reported `4` `pragma: no cover` comments in `py_modules/` and `main.py` at plan-08 completion. On current HEAD (`99ecff4`), there are `28` `pragma: no cover` lines in `py_modules/` + `main.py`; all `28` carry `-- <reason>` and pass `check_test_theater.py` (`ALLOWLIST_PRAGMA = {}`).
- **Legacy allowlist debt (already shrinking & gated):** `scripts/check_test_theater.py` passes (`EXIT=0`) with documented shrinking allowlists (`ALLOWLIST_REACT_MOCK`: 15, `ALLOWLIST_SYS_MODULES`: 2, `ALLOWLIST_CONSOLE_LOG`: 1, `ALLOWLIST_PRIVATE_PATCH`: 66 files); `scripts/check_decky_compliance.py` keeps `LEGACY_SUBPROCESS_MISSING_SHELL_ALLOWLIST` (6 files where explicit `shell=False` is still missing; `shell=True`/string commands remain forbidden).
- **Ref drift note:** `50-19-SUMMARY.md` cites CI run `51957917236`, `50-VERIFICATION.md` cites `52133084139` on `709b88c`, and current HEAD is `99ecff4`.

---

## Accepted Risks Log

No accepted risks.

---

## Unregistered Flags

None (no `## Threat Flags` entries found in any `50-*-SUMMARY.md`).

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-27 | 45 | 45 | 0 | `gsd-security-auditor` (ASVS L3, `block_on: low`, HEAD `99ecff4`) |

---

## Sign-Off

- [x] All threats have a disposition (`mitigate` / `accept` / `transfer`)
- [x] Accepted risks documented in Accepted Risks Log (none)
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-27
