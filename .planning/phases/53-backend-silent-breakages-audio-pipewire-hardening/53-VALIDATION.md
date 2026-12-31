---
phase: "53"
slug: "backend-silent-breakages-audio-pipewire-hardening"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-31"
---

# Phase 53 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pytest 9.2.0 (stdlib `unittest` + pytest) |
| **Config file** | `pyproject.toml` |
| **Quick run command** | `python3 -m pytest <test_file> -x` |
| **Full suite command** | `python3 -m pytest tests/` |
| **Estimated runtime** | ~45 seconds |

---

## Sampling Rate

- **After every task commit:** Run `python3 -m pytest <affected_test_files> -x && python3 scripts/check_file_size.py`
- **After every plan wave:** Run `python3 -m pytest tests/ && ruff check py_modules/ tests/ && python3 scripts/check_import_layering.py`
- **Before `/gsd-verify-work`:** Full suite must be green
- **Max feedback latency:** 60 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 53-01-01 | 01 | 1 | AUDIO-01 | T-53-01 | Strict validation of all 24 missing `DEFAULT_SETTINGS` keys (preserving mixed-case `ui_language`) | contract | `python3 -m pytest tests/contract/test_settings_validators_complete.py -x` | ❌ W0 | ⬜ pending |
| 53-02-01 | 02 | 1 | AUDIO-03 | T-53-02 | `_resolve_supervisor()` checks `_plugin` & `plugin`; `register_supervised_process()` + `getpgid`/`killpg` error logging | unit | `python3 -m pytest tests/unit/test_supervisor.py tests/unit/test_task_supervisor.py -x` | ✅ (extend) | ⬜ pending |
| 53-02-02 | 02 | 1 | AUDIO-04 | T-53-03 | `LibrespotEventServer` `0o600` + fail-closed `_chown_deck_socket()` on bind & watchdog restart | unit | `python3 -m pytest tests/unit/test_resilience.py -x` | ✅ (extend) | ⬜ pending |
| 53-02-03 | 02 | 1 | AUDIO-04 | T-53-04 | `set_pa_volume_percent()` allowlist + `_build_deck_command`; `VolumeFader` 100%-baseline (`volume_fader.py:40,60,331`) | unit | `python3 -m pytest tests/unit/test_volume.py -x` | ✅ (extend) | ⬜ pending |
| 53-03-01 | 03 | 1 | AUDIO-08 | T-53-05 | Isolated `CircuitBreaker("netease_api")` + `SpotifyRateLimitError` in `podcasts.py`/`catalog.py` | unit | `python3 -m pytest tests/unit/test_chapters_netease_lyrics.py tests/unit/test_podcast_suite.py -x` | ✅ (extend) | ⬜ pending |
| 53-03-02 | 03 | 1 | AUDIO-08 | T-53-06 | DMI caching in `controls_liked.py` & unified `_SINK_NAME_RE` across `engine.py` and `equalizer_config.py` | unit | `python3 -m pytest tests/unit/test_equalizer_extra.py -x` | ✅ (extend) | ⬜ pending |
| 53-04-01 | 04 | 2 | AUDIO-02 | T-53-07 | Async `create_subprocess_exec`, `Corked: yes` filter + stream reselection, `control_playback`, manual pause respect, live toggle, `os.killpg` | unit | `python3 -m pytest tests/unit/test_cutscene_detector.py tests/unit/test_cutscene_coverage.py -x` | ✅ (extend) | ⬜ pending |
| 53-04-02 | 04 | 2 | AUDIO-03, AUDIO-08 | T-53-07 | `register_supervised_process()` for `librespot`/`mpris-proxy` (`start_new_session=True`), sync storage/DMI offload in `controls.py` | unit | `python3 -m pytest tests/unit/test_supervisor.py tests/unit/test_cutscene_detector.py -x` | ✅ (extend) | ⬜ pending |
| 53-05-01 | 05 | 2 | AUDIO-03, AUDIO-05 | T-53-08 | `EqualizerManager.apply_preamp()` under `_lock` preserving active bands (`game > BT > global`), `clear_preview()` BT restore, `spotify_client` EQ routing, `kwin_wayland`/`spotify_client`/`equalizer` supervision | unit | `python3 -m pytest tests/unit/test_equalizer.py tests/unit/test_equalizer_extra.py -x` | ✅ (extend) | ⬜ pending |
| 53-05-02 | 05 | 2 | AUDIO-06, AUDIO-08 | T-53-09 | BT RPCs `_active_prefix` & `{ ok: false, error }` propagation; `DockAudioSwitcher` watchdog active when auto-switch disabled; sync `storage.*` offload | unit | `python3 -m pytest tests/unit/test_bluetooth_profiles.py tests/unit/test_dock_watchdog.py -x` | ✅ (extend) | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/contract/test_settings_validators_complete.py` — blocking completeness contract test asserting every key in `DEFAULT_SETTINGS` is either accepted with valid values by `_normalize_setting()` or explicitly listed as internal-only in `_validate_setting_key()`.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live PipeWire multi-stream `Corked: yes/no` behavior against Proton/Wwise/FMOD | AUDIO-02 | No live PipeWire/games in Termux dev environment | Verify on Steam Machine in Phase 57 (`CI-06`) |
| Live `deck:deck 0o600` event socket & zero orphan PIDs after restart | AUDIO-03, AUDIO-04 | Requires real Decky root/UID-1000 split | Verify via SSH on Steam Machine in Phase 57 (`CI-06`) |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
