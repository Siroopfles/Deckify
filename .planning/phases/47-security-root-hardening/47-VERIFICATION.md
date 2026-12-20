---
phase: 47-security-root-hardening
verified: 2026-12-17T08:22:59Z
reverified: 2026-12-17 (final gap-closure: workflows landed via Djes fine-grained PAT cad1b5e3, voice digest confirmed vs GitHub asset digest + pushed 14266c62, TOCTOU/ruff pushed c9b90fe9/ebfea0dd, frontend gates green + fixes pushed 19807566)
status: human_needed
score: 9/9 must-haves verified (code/test level; hardware UAT open)
covered_files: [".planning/phases/47-security-root-hardening/47-01-PLAN.md", ".planning/phases/47-security-root-hardening/47-01-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-02-GAP-PLAN.md", ".planning/phases/47-security-root-hardening/47-02-GAP-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-02-PLAN.md", ".planning/phases/47-security-root-hardening/47-02-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-03-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-04-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-05-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-06-PLAN.md", ".planning/phases/47-security-root-hardening/47-06-SUMMARY.md", "install.sh", "py_modules/domains/audio/lifecycle.py", "py_modules/features/voice/models.py", "py_modules/integrations/spotify/oauth_server.py"]
covered_digest: "v4:sha256:35c9fcc7c3193c3543200f8ab2216d8957971ee771ef1050ba0bec470e8eb899"
behavior_unverified: 0
overrides_applied: 0
gaps: []
human_verification:
  - test: "Full hardware UAT on Steam Deck / Steam Machine (see Human Verification Required section: OAuth QR + client_id offer/confirm, librespot UID-1000 playback/onevent/sink, offline/SD, voice, local_player/mpv, backup restore, EQ, pocket mode, HA LAN, WoL, flatpak, soundtrack, cutscene, frontend GamepadUI/TV/Jam QR/QueueTab, install.sh, CDP harness, systemctl poweroff)"
    expected: "All listed flows work on device; nothing runs as root that should run as deck (UID 1000)"
    why_human: "Muse cannot test on real SteamOS hardware; runuser/PipeWire/D-Bus/sysfs/CEF behavior is only observable on device"
---

# Phase 47: Security & `_root`-Hardening Verification Report

**Phase Goal:** Harden backend `_root` execution, SSRF/DNS-rebinding, command/path/SQL/CSS injection, symlink protection, OAuth CSRF/XSS, `local_player`, `equalizer`, `voice`, `ha_emitter`, `wol`, `backup`, default-deny `settings_rpc` validation, frontend URL/MIME allowlists, and shell/PowerShell/GitHub Actions supply-chain security (57 items, ROADMAP).
**Verified:** 2026-12-17T08:09:41Z (initial), final gap-closure 2026-12-17, metadata synced 2026-12-20
**Status:** human_needed — 9/9 must-haves verified at code/test level, 57/57 REQ satisfied, gaps: []; hardware UAT open (31 items below)
**Re-verification:** Yes — gap-closure re-verification 2026-12-17 plus final gap-closure section at the end, which supersedes the initial gaps_found pass. Historical sections below are kept as evidence trail and marked where superseded.
**Branch / head:** `muse/phase-47-verify-47-01`, reviewed head `3574a66c` (Antigravity independent review 2026-12-20: merge with minor fixes after hardware UAT, no blockers/majors; minors fixed in follow-up commits). Trial branch, not merged, not shipped.

> Method: fresh-context goal-backward verification per `gsd-verifier`. SUMMARY claims were treated as claims, not evidence: requirement coverage was checked against code (grep/read) and by re-running the combined Python suites. Tree vs branch: the local tree `~/workspace/deckify-verify-47-01/` contains the **unpushed** 47-06 task-1 workflow files (`.github/workflows/*`, `tests/unit/test_github_skill.py`); those were never trusted as branch evidence — workflow state was verified via `get_file_contents` on the branch. Plans 47-03/04/05-PLAN.md are absent from the tree and were fetched via the connector. The fingerprint digest above was computed by `gsd-tools query verification.fingerprint` on the partial tree (hence no 47-03/04/05-PLAN.md in `covered_files`); that is a deviation from a full-checkout fingerprint.

## Goal Achievement

### Observable Truths (decisions D-01..D-09, 47-CONTEXT.md)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| D-01 | Voice binary install pinned to hardcoded official HTTPS release + mandatory non-empty SHA-256, no caller URL | ✓ VERIFIED | Final: whisper.cpp b5130 pin + SHA-256 re-confirmed exact match vs GitHub release asset digest, pushed `14266c62`; safe extraction (prefix/basename allowlist, no extractall); voice/contract suites 122 passed. Initial empty-pin state superseded. Hardware voice UAT open. |
| D-02 | `local_player` local-only validated audio in allowed folders, no URLs/`ytdl://`, mpv IPC in private `0o700` dir | ✓ VERIFIED | `validate_local_audio_path` (`local_player.py:72`), queue/play_next validated (`:480-486,:668`), `mkdtemp` IPC dir (`:208`), `--no-ytdl` (`:225`), no `shutil.which`; 27 local_player+backup tests green. Hardware mpv playback = UAT. |
| D-03 | Voice engine/recorder fail-closed, absolute binaries, UID 1000, sanitized env, private WAV dir | ✓ VERIFIED | No `shutil.which` in `py_modules/features/voice/`; `/usr/bin/parec` (`recorder.py:18`) via `_build_deck_command` (`recorder.py:177`, `engine.py:248,374`); tests green. Hardware mic = UAT. |
| D-04 | OAuth `/auth` read-only, single-use session nonce, fail-closed state, 5-min idle stop, no LAN DoS; + 47-02-GAP client_id offer-only-while-empty with Deck confirm | ✓ VERIFIED | `OAUTH_IDLE_TIMEOUT_SECONDS = 300` (`oauth_server.py:36`), nonce in QR URL (`:69,:99`), `secrets.compare_digest` for nonce (`:304`) and state (`:439`, fail-closed on missing), pending offer in-memory only; 30 OAuth tests green. Hardware QR flow = UAT. |
| D-05 | HA LAN-only (RFC1918 + `.local`), loopback/link-local/metadata/redirects/proxy always blocked | ✓ VERIFIED | `ha_emitter.py:56` metadata block, redirect-refusing opener (`:190-199`, empty `ProxyHandler`); part of 140 feature tests green. Real HA = UAT. |
| D-06 | librespot always drops to deck UID 1000 via `runuser`, `0o700` onevent dir, fail-closed | ✓ VERIFIED | `lifecycle.py:469-473` `_build_deck_command` drop, absolute runuser candidates + fail-closed raise (`process.py:30-39`), stale-kill cmdline verification (`lifecycle.py:45-65`); 36 audio tests green. On-device UID/PipeWire = UAT (explicitly required by D-06). |
| D-07 | `offline_storage_path` / `add_local_music_folder` canonical containment to `/home/deck` + `/run/media/deck` | ✓ VERIFIED | `resolve_allowed_user_dir` (`paths.py:57`, roots `:8-9`); 42 offline/outbox/audio_features tests green. SD-card = UAT. |
| D-08 | Actions SHA-pinned, librespot tag/commit + SHA-256, CNAME removed | ✓ VERIFIED | Final: workflows + `test_github_skill.py` landed `cad1b5e3` via Djes fine-grained PAT; every `uses:` pinned to 40-char SHA, librespot commit + tarball SHA-256 checked before extraction, no `deckify.advinn.co`. Initial not-on-branch state superseded. Real workflow runs = UAT/CI. |
| D-09 | `install.sh` defaults to latest GitHub Release tag + mandatory SHA-256, optional `--ref` | ✓ VERIFIED | `install.sh:4-7,14-44` release-tag default, `--ref`/`--sha256` validation, fail-closed; `bash -n` OK. Real Deck install = UAT. |

**Score:** 9/9 truths verified at code/test level (initial pass was 7/9; D-01 and D-08 closed in final gap-closure, see end section)

### Requirements Coverage (57 REQ-IDs)

| Plan | Requirements | Status | Evidence |
|------|--------------|--------|----------|
| 47-01 | CORE-04, CORE-05, CORE-07, CORE-09, CONT-05, CONT-08, RPC-06, RPC-07 (8) | ✓ SATISFIED | Re-ran suite: 38 passed (storage/logging/settings/security). Code: `resolve_allowed_user_dir`, default-deny settings, redacted RPC errors per SUMMARY key-files + tests. |
| 47-02 | INT-01, INT-02, INT-03, INT-10, INT-11, INT-14, INT-15, INT-16, INT-17, INT-18, INT-21, INT-22, INT-24, INT-29 (14) | ✓ SATISFIED | OAuth code checks above; 42 passed + 58 subtests (images/vdf/canvas). Known residual: DNS `is_global` TOCTOU under urllib (documented, Rule-4 architectural, not a silent gap). |
| 47-02-GAP | INT-11 (gap closure, already counted) | ✓ SATISFIED | 30 OAuth tests incl. 10 gap tests; pending offer in-memory, masked preview, Deck-confirm only. Frontend gates not run (see gap 3). |
| 47-03 | DOM-01, DOM-02, DOM-03, DOM-04, DOM-10, DOM-11, DOM-13 (7) | ✓ SATISFIED | 36 + 42 = 78 passed. D-06/D-07 code checks above. Hardware UAT open. |
| 47-04 | RPC-02, DOM-16, FEAT-01, FEAT-02, FEAT-04, FEAT-05, FEAT-06, FEAT-07, FEAT-08, FEAT-09, FEAT-10, FEAT-11, FEAT-13, FEAT-16, FEAT-18, FEAT-19 (16) | ✓ SATISFIED | 288 passed in initial pass; RPC-02/FEAT-08 closed by digest-confirmed voice pin `14266c62` (122 voice/contract tests). Hardware UAT open per feature. |
| 47-05 | FE-CORE-17, APP-03, APP-22, APP-25, FE-FEAT-02, SH-03, SH-04, SH-05 (8) | ✓ SATISFIED | Code checks plus final frontend gates green (Vitest 730/730, typecheck/lint/build/codegen pass, fixes `19807566`). GamepadUI UAT open. |
| 47-06 | OPS-03, OPS-04, OPS-05, OPS-06 (4) | ✓ SATISFIED | OPS-04/05/06 commit `620c9632`; OPS-03 closed by workflows landing `cad1b5e3` via PAT. Real workflow runs = UAT/CI. |

Totals: 57 unique REQ-IDs across plans (INT-11 claimed by both 47-02 and 47-02-GAP). Final: 57/57 satisfied at code/test level (initial pass: 46 satisfied, 2 partial, 1 blocked, 8 gate-unverified — all closed in final gap-closure). No orphaned phase-47 requirements: plan REQ sets sum to the ROADMAP/CONTEXT 57. Coverage thresholds remain red by design (Python ~91.6%, Vitest ~92.6% vs 95%) and were not lowered.

### Behavioral Spot-Checks (re-run by verifier, `.venv` pytest, tree = branch except 47-06 task-1 files)

| Suite | Command scope | Result |
|-------|---------------|--------|
| 47-01 | test_storage_service + test_logging_redaction + test_settings_v2_migration + test_security_hardening | **38 passed** |
| 47-02 + GAP | test_multi_account_oauth | **30 passed** |
| 47-02 | test_images + test_vdf_parser + test_cdp_canvas | **42 passed, 58 subtests passed** |
| 47-03 | test_domain_playback_audio_coverage_38 | **36 passed** |
| 47-03 | test_offline_downloads + test_offline_outbox + test_audio_features | **42 passed** (78 total) |
| 47-04 | test_voice_search + test_voice_search_service + contract/test_plugin_api | **121 passed** |
| 47-04 | test_local_player + test_backup | **27 passed** |
| 47-04 | test_cutscene_detector + test_equalizer + test_pocket_mode + test_ha_emitter + test_wol + test_safe_mode | **140 passed** (288 total) |
| 47-06 | test_github_env + test_github_skill | **20 passed locally — tree only.** These read `.github/workflows/*` from disk; the tree holds the unpushed pinned workflows. Against branch content `test_github_env.py` is red by design (mutable tags + CNAME, proven via connector fetch above). Not counted as branch evidence. |
| 47-06 | `bash -n deploy.sh install.sh scripts/steam-machine-test.sh` | OK |

Combined Python evidence re-run: **476 passed** (+58 subtests), exactly matching executor claims. Frontend Vitest/typecheck/lint/build: **not run** (no `node_modules`/pnpm in tree) — gap 3. Full Python suite / CI: not run (partial tree; `ci.yml` triggers toward `main` only, so no CI evidence exists for this branch).

### Anti-Patterns Found

| File | Pattern | Severity | Impact |
|------|---------|----------|--------|
| `.github/workflows/*` (initial pass, superseded) | Mutable action tags `@v3/@v4`, hardcoded CNAME | ✓ Resolved | Pinned workflows landed `cad1b5e3`; no mutable tags or CNAME remain |
| `py_modules/features/voice/models.py` (initial pass, superseded) | Empty pin sentinels | ✓ Resolved | Digest-confirmed whisper.cpp b5130 pin pushed `14266c62`; wrong digest still fails closed |
| Phase-touched backend files scanned | No `TBD/FIXME/XXX` debt markers, no `shell=True` (only a docstring mention in flatpak_installer), no `shutil.which` in voice/local_player | ℹ️ Info | Clean; `XXXXXX` hit in install.sh is an mktemp template, not a marker |

Pre-existing ruff findings noted in SUMMARYs (47-01: 7; 47-02: 2× I001; 47-04: equalizer/flatpak/ha_emitter) were left untouched by executors; suitable for phase 50 hygiene, not phase-47 blockers.

### Human Verification Required

Consolidated from all SUMMARYs + VALIDATION.md manual-only rows. Nothing below has been tested on hardware.

**OAuth / client_id (47-02, 47-02-GAP)**
1. Real QR OAuth login over LAN with nonce URL (phone browser, self-signed cert flow); client_id pre-configuration UX.
2. Empty client_id: scan QR → mobile form → QAM banner within ~3s → controller focus on Confirm/Reject → confirm → Continue on phone → Spotify login completes.
3. Reject and expiry paths: QR disappears in QAM, new QR works, phone sees 403 page. Existing client_id: landing shows Continue only, no input field.
4. Image proxy covers in GamepadUI; Canvas playback; `/usr/bin/systemctl poweroff` on SteamOS.

**Audio / librespot / offline (47-03, VALIDATION manual rows)**
5. librespot playback starts; `ps -eo uid,user,args | grep librespot` shows UID 1000 `deck` (`steam-machine-test.ps1 -Build`).
6. Audio/PipeWire/D-Bus as deck: sound, volume-boost/sink-routing (exact sink-identity vs real `pactl list sink-inputs`), EQ-output routing.
7. Onevent: emitter connects to socket in private `onevent/` subdir, track-change events arrive, no fallback polling from a broken socket.
8. Credential cache: existing Spotify login survives the drop (no re-login prompt); cache dir `0o700` deck-owned.
9. Offline downloads to `/home/deck/...` and SD card under `/run/media/deck/...`; out-of-root path refused cleanly in UI; Flatpak filesystem override applied.
10. Spotify client backend: kwin/flatpak absolute paths still start official client; CDP against `ws://127.0.0.1`.
11. SSL: cert/key generation or existing `0o600` key does not break local HTTPS server.

**Features (47-04)**
12. Voice: pinned binary install on device (digest check + extraction), engine detection, recorder WAV permissions, session start/stop, intent.
13. local_player/mpv: local audio from Music/SD plays, IPC socket in `0o700` dir connects as deck, queue/play_next, URL paths refused cleanly.
14. Backup: real create/restore (replace + merge), HA webhook/token preserved, Downloads path correct.
15. Equalizer: PipeWire filter-chain starts as deck, preset switch + flat teardown, system pipewire untouched, BT profile preserved.
16. Pocket mode: real sysfs backlight dim/restore on Deck (kernel symlink path), brightnessctl fallback.
17. HA: webhook + MQTT to real LAN Home Assistant (RFC1918/`.local`); loopback/metadata/redirect blocked; proxy env ignored.
18. WoL: magic packet + ping-check to LAN host.
19. Flatpak installer: real install + cancel without orphan processes.
20. Soundtrack: app-lifecycle launch/exit without stale races on Deck/Machine.
21. Cutscene: parec/pactl as deck during game, ducking works.

**Frontend (47-05, GamepadUI)**
22. Modal ambient glow still appears (cached proxy cover); controller focus/spatial navigation unchanged.
23. TV-mode Canvas video plays for real `canvaz.scdn.co` URLs; overlay (compact + tv-corner) shows cover/canvas, non-interactive (`pointerEvents: "none"`).
24. Jam QR on device: real `spotify.link` join-URL renders and scans; Jam modal focus-restore unchanged.
25. QueueTab: deleting a row restores focus to neighbour row (CSS.escape selector in CEF); grab/move unchanged.
26. Fast scrolling long lists: covers load without stale artwork or queue blockade (cancellation).
27. Local-music covers (`local-cover://`) and Steam game covers still load.

**Scripts / CI (47-06)**
28. `test_github_env.py` + `test_github_skill.py` green against branch content in CI (workflows landed `cad1b5e3`).
29. Real workflow runs: release tag → verify gates + librespot download/SHA-256 + packaging; deploy-pages without CNAME; codacy scan with SARIF upload.
30. `install.sh` on Deck: default latest release, `--ref <tag>`, deliberately wrong `--sha256` aborts before install.
31. CDP harness on Steam Machine/Deck via `steam-machine-test.sh` and `.ps1` (incl. relative `-OutDir`/`--out-dir`), `steam-cdp-test.ps1 -CommandArgs …` on Windows (PowerShell syntax never checked: no `pwsh` in this environment).

### Gaps Summary (initial pass — superseded by Final gap-closure at the end)

> Historical: the three gaps below were all closed on 2026-12-17 (see "Final gap-closure" at the end of this file). Current status is `human_needed`: code-complete, 31-item hardware UAT and Djes merge decision open. Phase 47 is not shipped until UAT passes and Djes merges.

At the initial pass, phase 47 was **not passed** and not shipped. 5 of 6 plans (47-01..47-05) plus 47-02-GAP are complete on the trial branch with independently re-run test evidence (476 passed); 47-06 is partial (task 2 pushed, task 1 blocked). Three gaps block a `passed` verdict, in severity order:

1. **OPS-03 / D-08 (blocker for phase goal):** workflow/librespot pinning + CNAME removal not on the branch — GitHub App lacks `workflows` permission (403). Fix is implemented and locally green; needs Djes to grant permission or commit the three workflow files, then re-push and re-verify. Gap-closure candidate: re-run 47-06 task 1 only.
2. **Voice pin / D-01 (feature gap, security-safe):** empty fail-closed pin means voice binary install is unavailable. Needs a Djes decision (official pin vs self-hosted binary vs accept-unavailable). Gap-closure candidate once decided.
3. **Frontend gates (verification gap):** Vitest/typecheck/lint/build for 47-05 + 47-02-GAP never ran. Must be green in a full checkout before merge; until then the 8 frontend REQ-IDs are present-but-unverified.

Plus the full hardware-UAT list above (31 items) before merge into the GSD branch. STATE.md progress was corrected in the same commit as this report: it claimed `completed_plans: 11/11, percent: 100` while 47-06 is partial; truthful count is 10/11 plans (phase 46: 5/5, phase 47: 5/6 + 02-GAP, 47-06 partial), percent 91.

GSD deviations (honest): Muse is not a supported GSD runtime — no literal `/gsd-*` command or hook ran; verifier role emulated per `gsd-verifier` brief + `gsd_workflow` skill. Verification ran against a partial reconstructed tree + connector reads, not a full checkout; fingerprint digest computed on that partial tree. Per verifier brief the orchestrator normally commits; here the verifier commits docs-only on the trial branch per Djes's trial workflow. No code gaps were fixed by the verifier.

### Gap-Closure Re-Verification (2026-12-17, local only — historical, superseded by Final gap-closure below)

Context: Djes asked to fix all problems ("alle problemen oplossen"). GitHub returned HTTP 429 during this work — hard stop: no further GitHub requests, nothing pushed. Parent pushes later in a new task. This re-verification checked executor claims against code/tree and re-ran a core suite in the tree `.venv`; it did not trust SUMMARYs as evidence.

**Per-gap status**

1. **Frontend gates — BLOCKED (429), still gate-unverified.** Evidence file `~/workspace/deckify-frontend-gates-evidence.md`: 57 files fetched + size/SHA-verified, 122 files total in `~/workspace/deckify-frontend-gates/` (re-verifier counted 122), 125 manifest files + root configs (incl. `pnpm-lock.yaml`, tsconfig/vitest/eslint/rollup configs) still missing. `python3 scripts/codegen.py --check` re-run by re-verifier: `Contract check passed (0 drifted files)`, exit 0. Vitest/typecheck/lint/build NOT run — no gate result claimed. The 8 frontend REQ-IDs remain gate-unverified. Resume: fetch missing files sequentially / max 1–2 workers (list in `deckify-frontend-gates-missing.json`, plus `py_modules/assets/` for i18n test), verify size/SHA, install pnpm, `pnpm install --frozen-lockfile`, run test/typecheck/lint/build/codegen:check.
2. **Voice pin (D-01, RPC-02/FEAT-08) — locally resolved, unpushed, digest re-confirmation mandatory.** Code check: `models.py:43-47` pins `https://github.com/ggml-org/whisper.cpp/releases/download/b5130/whisper-bin-ubuntu-x64.tar.gz` + non-empty SHA-256; `_extract_pinned_archive` (from `:367`) does manual member validation (prefix + basename allowlist, no extractall), model catalog digests filled with HF-revision-pinned URLs. Caveat stands: digest provenance is a third-party pin; re-confirmation via GitHub asset digest / `gh attestation verify --repo ggml-org/whisper.cpp` is mandatory before push/merge. Wrong digest fails closed (`sha256_mismatch`, nothing installed).
3. **Workflows (OPS-03/D-08) — locally verified, structurally unpushable by Muse, formally open.** `~/workspace/deckify-47-06-workflows/` contains the three workflow files + `test_github_skill.py` + README; re-verifier confirmed byte-identical to the tree copies, every `uses:` is `@<40-hex>` with version comment, no `deckify.advinn.co` in any workflow, librespot commit + tarball SHA-256 with `sha256sum -c -` before extraction in `release.yml`. The Muse GitHub App does not request the `workflows` permission (Djes screenshot of `github.com/settings/installations`: only metadata read + code/issues/PRs write) — an app-permission limit, not a code problem and not a setting Djes can enable. Djes commits the four files himself; OPS-03 stays formally open until that lands on the branch.
4. **Small issues — locally resolved, unpushed.** Ruff I001 in `proxy.py`/`client.py` fixed (re-verifier: `ruff check` on both files, all checks passed). DNS TOCTOU closed by connection pinning in `proxy.py`: `_PinnedHTTPSConnection` (`:119`) resolves+validates every answer `is_global`, connects to the validated IP literal, TLS `server_hostname=self.host` (`:164`) keeps SNI/cert verification on the allowlisted hostname, proxy env ignored (`ProxyHandler({})`, `:389-393`), CONNECT tunnels refused. Pre-existing, unrelated: `test_token_refresh` 1 failure independent of these changes; 12 I001 findings elsewhere repo-wide remain (phase-50 hygiene).

**Re-verifier's own test evidence (tree `.venv`, 2026-12-17)**

| Suite | Result |
|-------|--------|
| test_images | **23 passed**, 29 subtests (incl. 6 new DNS-pinning tests) |
| test_voice_search + test_voice_search_service + contract/test_plugin_api | **122 passed** |
| test_github_env + test_github_skill | **20 passed** (against local pinned workflows — tree evidence, not branch evidence) |
| test_images + test_vdf_parser + test_cdp_canvas + test_multi_account_oauth (47-02 suite) | **78 passed**, 58 subtests |
| codegen:check | 0 drift, exit 0 |
| ruff check proxy.py + client.py | clean |

**Coverage recount (57 REQ-IDs)**

- On the branch (what is actually landed): **46 satisfied, 2 partial (RPC-02, FEAT-08 — pin still empty there), 1 blocked (OPS-03), 8 gate-unverified (frontend)** — unchanged from initial verification, because nothing was pushed.
- In the local tree, conditional: voice pin + TOCTOU + I001 are resolved in code, so RPC-02/FEAT-08 move to locally-satisfied *pending digest re-confirmation + push* (48 satisfied / 0 partial / 1 blocked / 8 gate-unverified locally). They are not counted as satisfied on the branch until pushed and digest-confirmed.
- Decision score stays **7/9 verified on branch** (D-01 and D-08 not landed); locally both are code-complete pending the steps below.
- Status therefore remains **gaps_found**: frontend gates, OPS-03 manual commit, and digest re-confirmation are open. Hardware-UAT list above is unchanged and intact.

**Remaining steps, in order (once GitHub is allowed again)**

1. Re-confirm voice digest against GitHub asset digest / attestation; correct pin if needed.
2. Push voice + proxy/TOCTOU + ruff commits atomically (with Muse attribution in commit bodies) to `muse/phase-47-verify-47-01`.
3. Resume frontend gates per evidence file; fix only within 47-05/47-02-GAP scope; push + docs commit.
4. Djes manually commits the four workflow files from `~/workspace/deckify-47-06-workflows/`; verify github tests green against branch content + workflow runs.
5. Final re-verification, then hardware UAT, then merge decision (Djes) — no merge before that.

GSD deviation (honest): Muse is not a supported GSD runtime — no literal `/gsd-*` command or hook ran; verifier role emulated per `gsd-verifier` brief + `gsd_workflow` skill. This re-verification was local-only against the reconstructed tree + prepared folders (no GitHub reads due to 429), so branch state beyond the previously confirmed head `9aef556d` is unverified in this pass. No code was fixed by the verifier; only this report and STATE.md were updated locally, unpushed.

---

_Verified: 2026-12-17T08:09:41Z (initial); gap-closure re-verified 2026-12-17 local-only_
_Verifier: Muse (gsd-verifier, fresh context)_


## Final gap-closure (2026-12-17, supersedes gaps above)

All three gaps closed on `muse/phase-47-verify-47-01`:

1. **OPS-03/D-08 — closed.** Djes connected a fine-grained PAT (Deckify only,
   contents+workflows write, 30 days); workflows + `test_github_skill.py`
   landed in `cad1b5e3`. The Muse GitHub App still does not request the
   workflows permission; feedback filed with the Muse team.
2. **Voice pin D-01/RPC-02/FEAT-08 — closed.** Pinned SHA-256 re-confirmed
   exact match against the GitHub release asset `digest` field for
   ggml-org/whisper.cpp b5130 `whisper-bin-ubuntu-x64.tar.gz`
   (9,793,438 bytes); pushed in `14266c62`. Voice/contract suites 122 passed.
3. **Frontend gates — closed.** Full tree reconstructed (267 files, SHA/size
   verified), pnpm 9.15.9 `--frozen-lockfile`: test 67/67 files 730/730,
   typecheck pass, lint 0 errors (127 pre-existing warnings), build pass,
   codegen:check 0 drift. In-scope test/lint fixes pushed in `19807566`.
4. **Small issues — closed.** DNS TOCTOU connection-pinning + ruff I001
   pushed in `c9b90fe9`/`ebfea0dd` (test_images 23, 47-02 suite 78 passed).

Coverage final: **57/57 REQ-IDs satisfied at code/test level**, decisions
D-01..D-09 9/9 verified in code. Remaining: 31-item hardware UAT on Steam
Deck/Machine (human_verification above), real workflow runs in CI, and
Djes's review/merge decision. Known pre-existing: `test_token_refresh`
1 failure unrelated to phase 47; 127 lint warnings; 12 ruff I001 elsewhere
(phase-50 hygiene). Status `human_needed` = code-complete, awaiting UAT.

## Trial-branch attribution note (2026-12-20)

Commit `231a1f4a` (`docs(47-01): verify plan 01 green, fix
inf/local_music_dirs/PATH gaps, add summary`, the first commit on this
trial branch) was made before the commit-attribution agreement with Djes
(2026-12-16). It therefore lacks the "Executed with Muse on Djes'
request (trial branch)" body line that all 41 subsequent trial-branch
commits carry, and it mixes the 47-01 code fixes with docs, breaking the
atomic code-vs-docs convention. Authorship shows as Siroopfles because of
the connector identity route; the work was executed by Muse.

History was intentionally not rewritten: whether to squash/split
`231a1f4a` before merging is Djes's decision. This note exists so the
merge decision is informed either way. Flagged by the Antigravity
independent review of 2026-12-20 (minor finding 3).
