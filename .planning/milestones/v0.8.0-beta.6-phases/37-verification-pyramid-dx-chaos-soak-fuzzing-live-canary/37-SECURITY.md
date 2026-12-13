---
phase: "37"
slug: "verification-pyramid-dx-chaos-soak-fuzzing-live-canary"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 3
created: "2026-12-07"
---

# Phase 37 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| npm / PyPI registry → Developer/CI | Third-party dev packages installed into `node_modules` and CI Python venv | Package tarballs, lockfiles, dev dependencies |
| Developer workstation → Steam Machine (SSH) | `scripts/dev-watch.mjs`, `scripts/steam-soak-test.sh`, and `scripts/steam-machine-test.*` sync files and run read-only status checks over SSH | Built JS/Python plugin artifacts, `settings.json` snapshot, read-only health commands |
| Recorded HTTP cassettes → Git repository | Cassettes stored in `tests/fixtures/vcr/` must never contain real OAuth tokens | Scrubbed Spotify/LRCLIB HTTP fixtures |
| Offline test runner → External network | Tests must never make live HTTP calls to Spotify or LRCLIB | Local VCR/MSW fixture traffic only |
| Untrusted API / VDF / LRC / CDP payloads → Parsers | Fuzzing exercises arbitrary malformed inputs against Python & TS parsers | Arbitrary strings, binary/JSON/VDF/LRC payloads |
| Long-running `plugin_loader` process → SteamOS resources | 24h soak monitors RSS, open FDs, and SQLite cache bounds | Process metrics and SQLite cache storage |
| CI workflow runner → Third-party GitHub Actions | Workflows execute on untrusted PRs and tag pushes | Source code, test/mutation/benchmark artifacts |
| Canary runner → Live Steam Machine (SSH + CDP) | Automated script deploys, snapshots/restores `settings.json`, and drives Steam CEF CDP | `settings.json`, CDP DOM queries, redacted logs in `artifacts/canary/` |
| Settings JSON → `StorageService` | User-configured `cache_quota_mb` integer enters SQLite quota calculation | Numeric quota configuration (`250..1024` MB) |
| Steam CEF DOM ↔ CDP verifier | `scripts/steam-cdp-verify.mjs` evaluates read-only/reversible UI selectors inside Steam GamepadUI CEF | DOM selectors, keyboard Escape cleanup |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-37-01 | Tampering | `requirements-dev.txt`, `package.json` | high | mitigate | `requirements-dev.txt:1-10`, `package.json:35-57`, `.github/workflows/ci.yml:168-177` (`pnpm audit --prod --audit-level=high`, `pip-audit -r requirements-dev.txt`), `37-01-SUMMARY.md:80` | closed |
| T-37-02 | Tampering | `scripts/dev-watch.mjs` | medium | mitigate | `scripts/dev-watch.mjs:47-88` (`isAllowedSyncPath` strict allowlist + `.env`/`tokens.json` exclusion, `BatchMode=yes`, `ConnectTimeout=5`, `execFileAsync`) | closed |
| T-37-03 | Information Disclosure | `.gitignore` | low | mitigate | `.gitignore:80` (`artifacts/`) | closed |
| T-37-04 | Information Disclosure | `tests/fixtures/vcr/__init__.py`, `tests/fixtures/vcr/python/*.yaml` | critical | mitigate | `tests/fixtures/vcr/__init__.py:16-60` (`filter_headers`, `filter_post_data_parameters`, `_scrub_response`), `tests/fixtures/vcr/python/spotify_playback_state.yaml:7-30`, `.husky/pre-commit:18-23`, `.github/workflows/ci.yml:101-110` | closed |
| T-37-05 | Tampering | `tests/fixtures/vcr/__init__.py`, `src/test/mswServer.ts` | medium | mitigate | `tests/fixtures/vcr/__init__.py:56` (`record_mode="none"`), `src/test/mswServer.ts:103-106` (`onUnhandledFrame: "error"`, `onUnhandledRequest: "error"`) | closed |
| T-37-06 | Repudiation | `scripts/check_test_parity.py` | medium | mitigate | `scripts/check_test_parity.py:54-120`, `.github/workflows/ci.yml:94` | closed |
| T-37-07 | Denial of Service | `vdf_parser.py`, `romanize.py`, `lyrics.py`, Valibot contracts | high | mitigate | `tests/unit/test_fuzz_parsers.py:145-240`, `src/core/fuzz.test.ts:44-175`, `tests/integration/test_chaos_resilience.py:61-167`, `.github/workflows/ci.yml:68,98,251-252` | closed |
| T-37-08 | Denial of Service | `scripts/soak_test.py`, `scripts/steam-soak-test.sh` | medium | mitigate | `scripts/soak_test.py:19-77`, `scripts/steam-soak-test.sh:82-150` | closed |
| T-37-09 | Tampering | `stryker.config.json`, `scripts/run_mutation_gates.py` | medium | mitigate | `stryker.config.json:5-14`, `pyproject.toml:52-60`, `scripts/run_mutation_gates.py:22-161`, `.github/workflows/ci.yml:253-254`, `.github/workflows/release.yml:34` | closed |
| T-37-10 | Denial of Service | `scripts/bench_suite.py`, `.github/workflows/ci.yml` | low | mitigate | `scripts/bench_suite.py:15-169`, `.github/workflows/ci.yml:224` | closed |
| T-37-11 | Tampering | `scripts/steam-machine-test.sh`, `scripts/steam-machine-test.ps1` | high | mitigate | `scripts/steam-machine-test.sh:67-68,96-168`, `scripts/steam-machine-test.ps1:76-77,85-127,202-230` (`BatchMode=yes`, `ConnectTimeout=5`, `settings.json` snapshot/restore in `trap EXIT`/`finally`, `plugin_loader` active check before CDP tunnel, tunnel closed on exit) | closed |
| T-37-12 | Information Disclosure | `artifacts/canary/<timestamp>/` | medium | mitigate | `.gitignore:80` (`artifacts/`), `main.py:330` (`setup_logging`), `py_modules/core/logging.py:65,130` (`RedactingFilter`) | closed |
| T-37-13 | Denial of Service | `py_modules/core/storage.py` | medium | mitigate | `py_modules/core/storage.py:19-21,63-77,678-679` (`_clamp_quota_mb` clamping `250..1024` MB in `StorageService.__init__`) | closed |
| T-37-14 | Tampering | `scripts/steam-soak-test.sh`, `scripts/steam-machine-test.*` | low | mitigate | `scripts/steam-soak-test.sh:82,99-114` (`BatchMode=yes`, `ConnectTimeout=5`, fixed `pgrep` patterns in single-quoted heredoc `<<'REMOTE_EOF'`), `scripts/steam-machine-test.sh:67-68`, `scripts/steam-machine-test.ps1:76-77` | closed |
| T-37-15 | Tampering | `scripts/cdp-tests/*.mjs`, `scripts/steam-cdp-verify.mjs` | low | mitigate | `scripts/cdp-tests/18-compat-selectors.mjs:14-116`, `scripts/cdp-tests/03-search-and-options.mjs:29`, `scripts/cdp-tests/05-tv-split-view.mjs:33` (`Escape` cleanup), `scripts/build-cdp-bundle.mjs:1-80` | closed |
| T-37-16 | Denial of Service | `src/app/modal/DeckifyExpandedModal.tsx` | low | mitigate | `src/app/modal/DeckifyExpandedModal.tsx:2601-2612` (`minWidth: 0`, `overflowX: "hidden"`) | closed |
| T-37-SC | Tampering | npm/pip installs (Plans 01, 07, 08) | high | mitigate | `37-01-SUMMARY.md:80` (`[SUS]` checkpoint approved), `37-07-SUMMARY.md:17-28` & `37-08-SUMMARY.md:22-23` (no npm/pip packages added in Plans 07/08) | closed |

*Status: open · closed · open — below low threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

No accepted risks.

*Accepted risks do not resurface in future audit runs.*

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-07 | 17 | 17 | 0 | gsd-security-auditor (ASVS L3) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-07
