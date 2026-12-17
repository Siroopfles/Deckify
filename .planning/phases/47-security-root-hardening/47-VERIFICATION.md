---
phase: 47-security-root-hardening
verified: 2026-12-17T08:09:41Z
status: gaps_found
score: 7/9 must-haves verified
covered_files: [".planning/phases/47-security-root-hardening/47-01-PLAN.md", ".planning/phases/47-security-root-hardening/47-01-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-02-GAP-PLAN.md", ".planning/phases/47-security-root-hardening/47-02-GAP-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-02-PLAN.md", ".planning/phases/47-security-root-hardening/47-02-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-03-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-04-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-05-SUMMARY.md", ".planning/phases/47-security-root-hardening/47-06-PLAN.md", ".planning/phases/47-security-root-hardening/47-06-SUMMARY.md", "install.sh", "py_modules/domains/audio/lifecycle.py", "py_modules/features/voice/models.py", "py_modules/integrations/spotify/oauth_server.py"]
covered_digest: "v4:sha256:35c9fcc7c3193c3543200f8ab2216d8957971ee771ef1050ba0bec470e8eb899"
behavior_unverified: 0
overrides_applied: 0
gaps:
  - truth: "All GitHub Actions are pinned to full commit SHAs, librespot is pinned to a fixed commit/tag with mandatory SHA-256, and the hardcoded CNAME deckify.advinn.co is removed (OPS-03, D-08)"
    status: failed
    reason: "On branch muse/phase-47-verify-47-01 (head dbb83c71) deploy-pages.yml still uses actions/checkout@v4, actions/upload-pages-artifact@v3, actions/deploy-pages@v4 and contains deckify.advinn.co; codacy.yml still uses actions/checkout@v4 and github/codeql-action/upload-sarif@v3; release.yml pins librespot only via mutable tag LIBRESPOT_VERSION v0.8.0 without commit+SHA-256. The fix exists only in the local tree; the snapshot-push was rejected 403 (Muse GitHub App lacks workflows permission). Verified independently via get_file_contents on the branch, not via the tree."
    artifacts:
      - path: ".github/workflows/deploy-pages.yml"
        issue: "Mutable @v3/@v4 tags + deckify.advinn.co CNAME present on branch"
      - path: ".github/workflows/codacy.yml"
        issue: "Mutable @v4/@v3 tags present on branch"
      - path: ".github/workflows/release.yml"
        issue: "librespot pinned by tag v0.8.0 only, no commit + SHA-256 on branch"
    missing:
      - "Grant the Muse GitHub App workflows permission (or commit the three workflow files manually), then push 47-06 task 1 and see test_github_env.py + test_github_skill.py green against branch content"
  - truth: "install_voice_binary downloads exclusively from a pinned official HTTPS release with mandatory non-empty SHA-256 (RPC-02, FEAT-08, D-01)"
    status: partial
    reason: "The fail-closed mechanism is verified in code (py_modules/features/voice/models.py:29-30,341: PINNED_WHISPER_CLI_URL and PINNED_WHISPER_CLI_SHA256 are empty sentinels; install refuses and downloads nothing; zero-arg RPC). But no verifiable official whisper.cpp Linux release asset + SHA-256 could be confirmed, so voice binary install (and model download with empty catalog digests) is unavailable until a pin is filled in. Security goal met, feature goal not."
    artifacts:
      - path: "py_modules/features/voice/models.py"
        issue: "PINNED_WHISPER_CLI_URL / PINNED_WHISPER_CLI_SHA256 intentionally empty fail-closed"
    missing:
      - "Decision by Djes: supply/approve a verifiable official whisper.cpp pin (URL + SHA-256), build/host the binary in a Deckify release, or accept voice-install-unavailable for v0.9.0-beta.2"
  - truth: "Frontend gates (Vitest, typecheck, lint, build) pass for 47-05 and 47-02-GAP frontend changes"
    status: partial
    reason: "Code-level checks verified (CSS.escape in QueueTab, new URL() parsing in JamQrModal, no startsWith('https') bypass left in TvSplitView/pluginRuntime), but Vitest/typecheck/lint/build were never run: the reconstructed tree has no node_modules/pnpm and installs were not allowed. 26 new 47-05 tests plus QAM PendingClientIdResult validation are unproven in a full checkout."
    artifacts:
      - path: "src/features/playback/QueueTab.tsx"
        issue: "CSS.escape present; Vitest/CEF behavior unproven"
    missing:
      - "Run pnpm test, pnpm typecheck, pnpm lint, pnpm build in a full checkout (CI or Antigravity) before merge"
human_verification:
  - test: "Full hardware UAT on Steam Deck / Steam Machine (see Human Verification Required section: OAuth QR + client_id offer/confirm, librespot UID-1000 playback/onevent/sink, offline/SD, voice, local_player/mpv, backup restore, EQ, pocket mode, HA LAN, WoL, flatpak, soundtrack, cutscene, frontend GamepadUI/TV/Jam QR/QueueTab, install.sh, CDP harness, systemctl poweroff)"
    expected: "All listed flows work on device; nothing runs as root that should run as deck (UID 1000)"
    why_human: "Muse cannot test on real SteamOS hardware; runuser/PipeWire/D-Bus/sysfs/CEF behavior is only observable on device"
---

# Phase 47: Security & `_root`-Hardening Verification Report

**Phase Goal:** Harden backend `_root` execution, SSRF/DNS-rebinding, command/path/SQL/CSS injection, symlink protection, OAuth CSRF/XSS, `local_player`, `equalizer`, `voice`, `ha_emitter`, `wol`, `backup`, default-deny `settings_rpc` validation, frontend URL/MIME allowlists, and shell/PowerShell/GitHub Actions supply-chain security (57 items, ROADMAP).
**Verified:** 2026-12-17T08:09:41Z
**Status:** gaps_found
**Re-verification:** No — initial verification
**Branch / head:** `muse/phase-47-verify-47-01` @ `dbb83c71e7426174185ac0866e931fabfc1547e9` (confirmed via `list_commits` before verifying; trial branch, not merged, not shipped)

> Method: fresh-context goal-backward verification per `gsd-verifier`. SUMMARY claims were treated as claims, not evidence: requirement coverage was checked against code (grep/read) and by re-running the combined Python suites. Tree vs branch: the local tree `~/workspace/deckify-verify-47-01/` contains the **unpushed** 47-06 task-1 workflow files (`.github/workflows/*`, `tests/unit/test_github_skill.py`); those were never trusted as branch evidence — workflow state was verified via `get_file_contents` on the branch. Plans 47-03/04/05-PLAN.md are absent from the tree and were fetched via the connector. The fingerprint digest above was computed by `gsd-tools query verification.fingerprint` on the partial tree (hence no 47-03/04/05-PLAN.md in `covered_files`); that is a deviation from a full-checkout fingerprint.

## Goal Achievement

### Observable Truths (decisions D-01..D-09, 47-CONTEXT.md)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| D-01 | Voice binary install pinned to hardcoded official HTTPS release + mandatory non-empty SHA-256, no caller URL | ✗ FAILED (partial) | Mechanism verified: `models.py:29-30` pins empty, `:341` fail-closed refusal, zero-arg `install_voice_binary()` in `ecosystem_mixin.py:173`; 121 voice/contract tests green. But pin is empty — no installable binary. Gap, see frontmatter. |
| D-02 | `local_player` local-only validated audio in allowed folders, no URLs/`ytdl://`, mpv IPC in private `0o700` dir | ✓ VERIFIED | `validate_local_audio_path` (`local_player.py:72`), queue/play_next validated (`:480-486,:668`), `mkdtemp` IPC dir (`:208`), `--no-ytdl` (`:225`), no `shutil.which`; 27 local_player+backup tests green. Hardware mpv playback = UAT. |
| D-03 | Voice engine/recorder fail-closed, absolute binaries, UID 1000, sanitized env, private WAV dir | ✓ VERIFIED | No `shutil.which` in `py_modules/features/voice/`; `/usr/bin/parec` (`recorder.py:18`) via `_build_deck_command` (`recorder.py:177`, `engine.py:248,374`); tests green. Hardware mic = UAT. |
| D-04 | OAuth `/auth` read-only, single-use session nonce, fail-closed state, 5-min idle stop, no LAN DoS; + 47-02-GAP client_id offer-only-while-empty with Deck confirm | ✓ VERIFIED | `OAUTH_IDLE_TIMEOUT_SECONDS = 300` (`oauth_server.py:36`), nonce in QR URL (`:69,:99`), `secrets.compare_digest` for nonce (`:304`) and state (`:439`, fail-closed on missing), pending offer in-memory only; 30 OAuth tests green. Hardware QR flow = UAT. |
| D-05 | HA LAN-only (RFC1918 + `.local`), loopback/link-local/metadata/redirects/proxy always blocked | ✓ VERIFIED | `ha_emitter.py:56` metadata block, redirect-refusing opener (`:190-199`, empty `ProxyHandler`); part of 140 feature tests green. Real HA = UAT. |
| D-06 | librespot always drops to deck UID 1000 via `runuser`, `0o700` onevent dir, fail-closed | ✓ VERIFIED | `lifecycle.py:469-473` `_build_deck_command` drop, absolute runuser candidates + fail-closed raise (`process.py:30-39`), stale-kill cmdline verification (`lifecycle.py:45-65`); 36 audio tests green. On-device UID/PipeWire = UAT (explicitly required by D-06). |
| D-07 | `offline_storage_path` / `add_local_music_folder` canonical containment to `/home/deck` + `/run/media/deck` | ✓ VERIFIED | `resolve_allowed_user_dir` (`paths.py:57`, roots `:8-9`); 42 offline/outbox/audio_features tests green. SD-card = UAT. |
| D-08 | Actions SHA-pinned, librespot tag/commit + SHA-256, CNAME removed | ✗ FAILED | Branch content (connector): `deploy-pages.yml` `@v4/@v3` + `deckify.advinn.co`, `codacy.yml` `@v4/@v3`, `release.yml` librespot `v0.8.0` tag only. Fix exists locally, push blocked 403 (workflows permission). Gap, see frontmatter. |
| D-09 | `install.sh` defaults to latest GitHub Release tag + mandatory SHA-256, optional `--ref` | ✓ VERIFIED | `install.sh:4-7,14-44` release-tag default, `--ref`/`--sha256` validation, fail-closed; `bash -n` OK. Real Deck install = UAT. |

**Score:** 7/9 truths verified (2 failed/partial: D-01 pin empty, D-08 not on branch)

### Requirements Coverage (57 REQ-IDs)

| Plan | Requirements | Status | Evidence |
|------|--------------|--------|----------|
| 47-01 | CORE-04, CORE-05, CORE-07, CORE-09, CONT-05, CONT-08, RPC-06, RPC-07 (8) | ✓ SATISFIED | Re-ran suite: 38 passed (storage/logging/settings/security). Code: `resolve_allowed_user_dir`, default-deny settings, redacted RPC errors per SUMMARY key-files + tests. |
| 47-02 | INT-01, INT-02, INT-03, INT-10, INT-11, INT-14, INT-15, INT-16, INT-17, INT-18, INT-21, INT-22, INT-24, INT-29 (14) | ✓ SATISFIED | OAuth code checks above; 42 passed + 58 subtests (images/vdf/canvas). Known residual: DNS `is_global` TOCTOU under urllib (documented, Rule-4 architectural, not a silent gap). |
| 47-02-GAP | INT-11 (gap closure, already counted) | ✓ SATISFIED | 30 OAuth tests incl. 10 gap tests; pending offer in-memory, masked preview, Deck-confirm only. Frontend gates not run (see gap 3). |
| 47-03 | DOM-01, DOM-02, DOM-03, DOM-04, DOM-10, DOM-11, DOM-13 (7) | ✓ SATISFIED | 36 + 42 = 78 passed. D-06/D-07 code checks above. Hardware UAT open. |
| 47-04 | RPC-02, DOM-16, FEAT-01, FEAT-02, FEAT-04, FEAT-05, FEAT-06, FEAT-07, FEAT-08, FEAT-09, FEAT-10, FEAT-11, FEAT-13, FEAT-16, FEAT-18, FEAT-19 (16) | ⚠️ PARTIAL | 121 + 27 + 140 = 288 passed. RPC-02/FEAT-08 partial: pin empty fail-closed (gap 2). Other 14 satisfied at code/test level; hardware UAT open per feature. |
| 47-05 | FE-CORE-17, APP-03, APP-22, APP-25, FE-FEAT-02, SH-03, SH-04, SH-05 (8) | ⚠️ PRESENT, GATES UNVERIFIED | Code checks: `CSS.escape` (QueueTab), `new URL()` (JamQrModal), no `startsWith('https')` bypass in TvSplitView/pluginRuntime. Vitest/typecheck/lint/build never run (gap 3); GamepadUI UAT open. |
| 47-06 | OPS-03, OPS-04, OPS-05, OPS-06 (4) | ⚠️ PARTIAL | OPS-04/05/06 satisfied on branch (commit `620c9632`; no `eval()`/`new Function()`/`Invoke-Expression` found in harness/deploy; `bash -n` OK). OPS-03 BLOCKED on branch (gap 1). |

Totals: 57 unique REQ-IDs across plans (INT-11 claimed by both 47-02 and 47-02-GAP). Satisfied at code/test level: 46. Partial: RPC-02, FEAT-08 (voice pin). Blocked: OPS-03. Present-but-gate-unverified: 8 frontend IDs. No orphaned phase-47 requirements: plan REQ sets sum to the ROADMAP/CONTEXT 57.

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
| `.github/workflows/deploy-pages.yml`, `codacy.yml` (branch) | Mutable action tags `@v3/@v4`, hardcoded CNAME | 🛑 Blocker (OPS-03/D-08) | Supply-chain goal not met on branch until task-1 push lands |
| `py_modules/features/voice/models.py:29-30` | Empty pin sentinels | ⚠️ Warning (intentional fail-closed) | Voice install unavailable; needs Djes decision, not a silent stub |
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
12. Voice: engine detection, recorder WAV permissions, session start/stop, intent — with an already-present allowed binary (install itself is fail-closed, gap 2).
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
28. After workflows permission: task-1 push, `test_github_env.py` + `test_github_skill.py` green against branch content.
29. Real workflow runs: release tag → verify gates + librespot download/SHA-256 + packaging; deploy-pages without CNAME; codacy scan with SARIF upload.
30. `install.sh` on Deck: default latest release, `--ref <tag>`, deliberately wrong `--sha256` aborts before install.
31. CDP harness on Steam Machine/Deck via `steam-machine-test.sh` and `.ps1` (incl. relative `-OutDir`/`--out-dir`), `steam-cdp-test.ps1 -CommandArgs …` on Windows (PowerShell syntax never checked: no `pwsh` in this environment).

### Gaps Summary

Phase 47 is **not passed** and not shipped. 5 of 6 plans (47-01..47-05) plus 47-02-GAP are complete on the trial branch with independently re-run test evidence (476 passed); 47-06 is partial (task 2 pushed, task 1 blocked). Three gaps block a `passed` verdict, in severity order:

1. **OPS-03 / D-08 (blocker for phase goal):** workflow/librespot pinning + CNAME removal not on the branch — GitHub App lacks `workflows` permission (403). Fix is implemented and locally green; needs Djes to grant permission or commit the three workflow files, then re-push and re-verify. Gap-closure candidate: re-run 47-06 task 1 only.
2. **Voice pin / D-01 (feature gap, security-safe):** empty fail-closed pin means voice binary install is unavailable. Needs a Djes decision (official pin vs self-hosted binary vs accept-unavailable). Gap-closure candidate once decided.
3. **Frontend gates (verification gap):** Vitest/typecheck/lint/build for 47-05 + 47-02-GAP never ran. Must be green in a full checkout before merge; until then the 8 frontend REQ-IDs are present-but-unverified.

Plus the full hardware-UAT list above (31 items) before merge into the GSD branch. STATE.md progress was corrected in the same commit as this report: it claimed `completed_plans: 11/11, percent: 100` while 47-06 is partial; truthful count is 10/11 plans (phase 46: 5/5, phase 47: 5/6 + 02-GAP, 47-06 partial), percent 91.

GSD deviations (honest): Muse is not a supported GSD runtime — no literal `/gsd-*` command or hook ran; verifier role emulated per `gsd-verifier` brief + `gsd_workflow` skill. Verification ran against a partial reconstructed tree + connector reads, not a full checkout; fingerprint digest computed on that partial tree. Per verifier brief the orchestrator normally commits; here the verifier commits docs-only on the trial branch per Djes's trial workflow. No code gaps were fixed by the verifier.

---

_Verified: 2026-12-17T08:09:41Z_
_Verifier: Muse (gsd-verifier, fresh context)_
