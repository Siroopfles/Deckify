---
phase: "47"
slug: "security-root-hardening"
status: draft
nyquist_compliant: false
wave_0_complete: true
created: "2026-12-15"
---

# Phase 47 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest (108 files in `tests/`), Vitest (67 files in `src/`), ESLint 10, Rollup |
| **Config file** | `pyproject.toml`, `vitest.config.ts`, `eslint.config.js` |
| **Quick run command** | `py -m pytest tests/unit/test_security_hardening.py -x` |
| **Full suite command** | `py -m pytest; pnpm test; pnpm lint; pnpm build` |
| **Estimated runtime** | ~90 seconds |

---

## Sampling Rate

- **After every task commit:** Targeted `py -m pytest <test_file> -x` or `pnpm test -- <test_file>`
- **After every plan wave:** `py -m pytest`, `pnpm test`, `pnpm lint`, `pnpm build`
- **Before `/gsd-verify-work`:** Full suite green + live Steam Machine check (`scripts/steam-machine-test.ps1 -Build`)
- **Max feedback latency:** 90 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 47-01-01 | 01 | 1 | CORE-04, CORE-05, CORE-07 | T-47-01 | `_allowed_cache_roots` excludes `settings_dir`; `decky.logger` redacts secrets; `PRAGMA` rejects invalid identifiers | unit | `py -m pytest tests/unit/test_storage_service.py tests/unit/test_logging_redaction.py -x` | ✅ | ✅ green (2026-12-16, 38 target tests passed on muse/phase-47-verify-47-01) |
| 47-01-02 | 01 | 1 | CORE-09, CONT-05, CONT-08, RPC-06, RPC-07 | T-47-02 | Default-deny 36-key settings validation; `bool`/`NaN` rejected; `tv_soundbar` preserved; canonical `/home/deck`+`/run/media/deck` music folder check; no raw `str(e)` leaks | unit | `py -m pytest tests/unit/test_settings_v2_migration.py tests/unit/test_security_hardening.py -x` | ✅ | ✅ green (2026-12-16, 38 target tests passed on muse/phase-47-verify-47-01) |
| 47-02-01 | 02 | 1 | INT-01, INT-02, INT-03, INT-10, INT-11, INT-29 | T-47-03 | Fail-closed OAuth state/nonce, read-only `/auth`, escaped HTML, unified token lock, no LAN DoS, proper headers | unit | `py -m pytest tests/unit/test_multi_account_oauth.py -x` | ✅ | ✅ green (2026-12-16, 20 passed on muse/phase-47-verify-47-01) |
| 47-02-02 | 02 | 1 | INT-14, INT-15, INT-16, INT-17, INT-18, INT-21, INT-22, INT-24 | T-47-04 | Bounded reads, no auth-forwarding redirects, SSL ctx, atomic image cache, DNS/IP `is_global`, `/usr/bin/systemctl`, `vdf_parser` `O_NOFOLLOW`, canvas backslash guard | unit | `py -m pytest tests/unit/test_images.py tests/unit/test_vdf_parser.py tests/unit/test_cdp_canvas.py -x` | ✅ | ✅ green (2026-12-16, 42 passed + 58 subtests on muse/phase-47-verify-47-01) |
| 47-02-GAP | 02-gap | 1 | INT-11 | T-47-G1..G7 | Mobile client_id offer only while empty + session nonce, in-memory pending (300s), Deck-confirm via Decky RPC only, existing client_id never overwritten, masked preview, strict 32-hex | unit | `py -m pytest tests/unit/test_multi_account_oauth.py -x` | ✅ | ✅ green (2026-12-17, 30 passed incl. 10 new gap tests on muse/phase-47-verify-47-01; frontend codegen/parse only, no pnpm in tree) |
| 47-05-01 | 05 | 1 | FE-CORE-17, APP-03, APP-22, APP-25 | T-47-05 | Exact `new URL()` host & raster MIME allowlists; quoted/validated CSS `url(...)`; `scdn.co` canvas allowlist | unit | `pnpm test -- src/core/pluginRuntime.test.tsx src/app/tv/TvSplitView.test.tsx src/app/overlay/DeckifyOverlay.test.tsx src/app/overlay/SilentBanner.test.tsx` | ✅ | ✅ green (2026-12-17, Bun parse + 16/16 validator cases on muse/phase-47-verify-47-01; Vitest green 2026-12-17 full gates 730/730, fixes 19807566) |
| 47-05-02 | 05 | 1 | FE-FEAT-02, SH-03, SH-04, SH-05 | T-47-06 | `CSS.escape` on `data-row-key`; strict `DeckifyImage` / `imagePipeline` checks; validated `<QRCodeSVG>` `join_url` | unit | `pnpm test -- src/features/playback/QueueTab.test.tsx src/shared/components/DeckifyImage.test.ts src/shared/components/JamQrModal.test.tsx src/shared/components/imagePipeline.test.ts` | ✅ | ✅ green (2026-12-17, Bun parse + 15/15 logic cases on muse/phase-47-verify-47-01; Vitest green 2026-12-17 full gates 730/730, fixes 19807566) |
| 47-06-01 | 06 | 1 | OPS-03 | T-47-07 | Full 40-char SHAs for GitHub Actions, pinned `librespot` + SHA-256, removed `deckify.advinn.co` CNAME, security gates in `release.yml` | static | `py -m pytest tests/unit/test_github_env.py tests/unit/test_github_skill.py -x` | ✅ | ✅ green (2026-12-17: landed cad1b5e3 via fine-grained PAT, github tests 20/20; CI runs = UAT) |
| 47-06-02 | 06 | 1 | OPS-04, OPS-05, OPS-06 | T-47-08 | Safe SSH/SCP in `deploy.sh`, no `Invoke-Expression`, release-tag+SHA-256 `install.sh`, no `eval()`/`new Function()` in CDP harness | static | `bash -n deploy.sh install.sh scripts/steam-machine-test.sh` | ✅ | ✅ green (2026-12-17, commit 620c9632; bash -n OK, pytest 20 passed locally, node --check bundle/21 OK, --verify-only PASS; PowerShell/hardware/CI UAT open) |
| 47-03-01 | 03 | 2 | DOM-01, DOM-02, DOM-10, DOM-11 | T-47-09 | Safe PID kills (`>1` + cmdline), `librespot` `runuser` UID 1000 fail-closed drop, absolute binary paths, `0o600` SSL key, narrow sink PID match | unit | `py -m pytest tests/unit/test_domain_playback_audio_coverage_38.py -x` | ✅ | ✅ green (2026-12-17, 36 passed on muse/phase-47-verify-47-01, commit 9e7383f6; hardware UID-1000/onevent/sink UAT open, see 47-03-SUMMARY.md) |
| 47-03-02 | 03 | 2 | DOM-03, DOM-04, DOM-13 | T-47-10 | Canonical `/home/deck`+`/run/media/deck` `offline_storage_path`, outbox unknown-type preservation + quoted IDs, `audio_features` redirect/cache guards | unit | `py -m pytest tests/unit/test_offline_downloads.py tests/unit/test_offline_outbox.py tests/unit/test_audio_features.py -x` | ✅ | ✅ green (2026-12-17, 42 passed = 24+9+9 on muse/phase-47-verify-47-01, commit ef0c337e; offline/SD-card hardware UAT open, see 47-03-SUMMARY.md) |
| 47-04-01 | 04 | 2 | RPC-02, FEAT-08, FEAT-09, FEAT-18 | T-47-11 | Hardcoded official voice releases + mandatory SHA-256, updated `install_voice_binary` contract/TS caller, UID 1000 fail-closed voice exec, `0o700` WAV dir | unit | `py -m pytest tests/unit/test_voice_search.py tests/unit/test_voice_search_service.py tests/contract/test_plugin_api.py -x` | ✅ | ✅ green (2026-12-17, 121 passed on muse/phase-47-verify-47-01, commit 07a9c66c; voice binary pin closed 2026-12-17: whisper.cpp b5130 SHA-256 re-confirmed vs GitHub asset digest, pushed 14266c62, voice/contract suites 122 passed; hardware voice UAT open, see 47-04-SUMMARY.md) |
| 47-04-02 | 04 | 2 | DOM-16, FEAT-01, FEAT-02, FEAT-10, FEAT-19 | T-47-12 | `local_player` local-only + `0o700` IPC socket; `backup.py` symlink-safe atomic restore, `ha_webhook_url` redaction & redacted-key preservation | unit | `py -m pytest tests/unit/test_local_player.py tests/unit/test_backup.py -x` | ✅ | ✅ green (2026-12-17, 27 passed on muse/phase-47-verify-47-01, commit 54afdfee; local_player/mpv + backup-restore hardware UAT open, see 47-04-SUMMARY.md) |
| 47-04-03 | 04 | 2 | FEAT-04, FEAT-05, FEAT-06, FEAT-07, FEAT-11, FEAT-13, FEAT-16 | T-47-13 | `cutscene` UID 1000, `equalizer` safe kill + pipe deadlock fix, `pocket_mode` sysfs `O_NOFOLLOW`, `ha_emitter` LAN-allow/metadata-block, `safe_mode` rollback, `wol`/`flatpak`/`soundtrack` guards | unit | `py -m pytest tests/unit/test_cutscene_detector.py tests/unit/test_equalizer.py tests/unit/test_pocket_mode.py tests/unit/test_ha_emitter.py tests/unit/test_wol.py tests/unit/test_safe_mode.py -x` | ✅ | ✅ green (2026-12-17, 140 passed on muse/phase-47-verify-47-01, commit 85c169fe; EQ/pocket/HA/WoL/flatpak/soundtrack/cutscene hardware UAT open, see 47-04-SUMMARY.md) |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

Existing infrastructure covers all phase requirements. (108 pytest files and 67 Vitest files already exist; only new targeted assertions inside existing test files are needed.)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| `librespot` runs as `deck` (UID 1000) with working PipeWire audio & D-Bus | DOM-02 (D-06) | Requires real SteamOS `runuser`/PipeWire/D-Bus session | Run `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build` and verify `ps -eo uid,user,args | grep librespot` shows UID 1000 `deck` |
| `pocket_mode.py` backlight dimming works through real `/sys/class/backlight` kernel symlink | FEAT-06 | Requires real SteamOS sysfs layout | Verify `pocket_mode` enter/exit logs and backlight brightness change on Steam Machine |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 90s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending hardware UAT + Djes merge decision. All per-task rows above are green at code/test level (2026-12-17); frontmatter `status: draft` / `nyquist_compliant: false` intentionally retained until UAT sign-off, matching the phase-46 convention — not flipped without UAT evidence. Coverage thresholds remain red by design (Python ~91.6%, Vitest ~92.6% vs 95%, phase 49/50).
