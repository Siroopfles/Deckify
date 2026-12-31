---
phase: 53-backend-silent-breakages-audio-pipewire-hardening
verified: 2026-12-31T10:29:00Z
status: passed
score: 7/7 requirements verified
behavior_unverified: 0
overrides_applied: 0
gaps: []
---

# Phase 53: Backend Silent Breakages & Audio/PipeWire Hardening Verification Report

**Phase Goal:** Settings persistence, cutscene auto-pause, daemon supervision, UID-1000 socket permissions, PipeWire EQ/BT routing, and backend rate-limit/event-loop hygiene operate reliably without silent failures or orphaned processes.
**Verified:** 2026-12-31T10:29:00Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (Requirements Matrix)

| # | Requirement | Status | Evidence |
| - | ----------- | ------ | -------- |
| 1 | **AUDIO-01**: All previously missing `DEFAULT_SETTINGS` keys have strict validators in `settings_rpc_validators.py` guarded by a completeness contract test | ✓ VERIFIED | `py_modules/core/settings_rpc_validators.py` defines `_STRICT_BOOL_SETTING_KEYS`, `_INT_CLAMP_SETTINGS`, `_FLOAT_RANGE_SETTINGS`, `_CASE_SENSITIVE_ENUM_SETTINGS`, `_STRICT_ENUM_SETTINGS`, `_SINK_KEY_RE`, and collection handlers for `bluetooth_audio_profiles` and `sink_latency_offsets`. `tests/contract/test_settings_validators_complete.py` passed (41/41). |
| 2 | **AUDIO-02**: `CutsceneDetector` pauses/resumes via `control_playback("pause"\|"play")`, respects manual pause (`notify_manual_playback_change`), toggles live mid-game, filters `Corked: yes`, and runs async with `start_new_session=True` + `os.killpg` teardown | ✓ VERIFIED | `py_modules/features/cutscene.py` has `_CORKED_YES_RE`, `asyncio.create_subprocess_exec(..., start_new_session=True)`, `terminate_process_tree(proc, timeout=0.05)` / `_send_group_signal`, `_in_cutscene_action` re-entrancy guard around `control_playback`, and `notify_manual_playback_change`. `py_modules/core/settings_rpc_groups.py:277` wires live `cutscene_auto_pause_enabled` toggle. `py_modules/domains/playback/controls.py:165-177` gates manual change notifications on `not _in_cutscene_action`. Tests passed (`test_cutscene_detector.py` 22/22, `test_cutscene_coverage.py` 5/5). |
| 3 | **AUDIO-03**: `TaskSupervisor._resolve_supervisor()` recognizes both `_plugin` and `plugin`, and all 6 long-lived child processes register via `register_supervised_process()` | ✓ VERIFIED | `py_modules/core/supervisor.py` checks `("_plugin", "plugin")` in `_resolve_supervisor()`, logs group-signal errors in `_send_group_signal()`, and exports `register_supervised_process()` / `unregister_supervised_process()`. Registrations confirmed across all 6 processes: `librespot` (`lifecycle.py:283`), `kwin_wayland` (`spotify_client_lifecycle.py:280`), `spotify_client` (`spotify_client_lifecycle.py:317`), `equalizer` (`equalizer.py:363`), `cutscene` (`cutscene.py:352`), and `mpris-proxy` (`worker_manager.py:362`). Tests passed (`test_supervisor.py` 7/7, `test_task_supervisor.py` 7/7). |
| 4 | **AUDIO-04**: `LibrespotEventServer` enforces `0o600` + `_chown_deck_socket()` on start/restart; `set_pa_volume_percent()` uses centralized allowlist + `_build_deck_command`; `VolumeFader` uses consistent `100%` baseline | ✓ VERIFIED | `py_modules/core/resilience.py:161-162` calls `os.chmod(self.sock_path, 0o600)` and `_chown_deck_socket(self.sock_path)` on `start()`. `py_modules/domains/playback/volume.py:104-123` uses `_build_deck_command()` and `resolve_spotify_sink_input_ids()`. `py_modules/domains/playback/volume_fader.py` uses `100.0` at `__init__` (line 40), `effective_volume` (line 61/125), and `_emit_state` (line 342). Tests passed (`test_resilience.py` 21/21, `test_volume.py` 74/74). |
| 5 | **AUDIO-05**: `EqualizerManager` routes `spotify_client` into `deckify_eq_sink` on start/restart, locks `apply_preamp` / `set_eq_preamp` preserving active game/BT bands, and restores BT profiles after `clear_preview()` | ✓ VERIFIED | `py_modules/features/equalizer.py` acquires `self._lock` in `apply_preamp()` (line 434) with `game > BT > global` precedence and restores BT overrides in `clear_preview()` (lines 574-576). `py_modules/domains/audio/spotify_client_lifecycle.py:335-344` calls `eq_mgr.on_librespot_started()` with a 3-attempt retry (0.3s backoff). Tests passed (`test_equalizer.py` 37/37, `test_equalizer_extra.py` 6/6). |
| 6 | **AUDIO-06**: `BluetoothProfileManager` RPCs read `_active_prefix` and propagate errors as `{ ok: false, error }`; `DockAudioSwitcher` watchdog stays active unconditionally for sink-loss auto-pause and BT profiles | ✓ VERIFIED | `py_modules/rpc/audio_mixin.py:137` reads `getattr(mgr, "_active_prefix", None)`, delegates `set_eq_preamp` to `eq_mgr.apply_preamp()`, and returns `{"ok": False, "error": ...}` on validation failures. `py_modules/core/lifecycle_orchestrator.py:238-243` restarts `_dock_switcher` whenever `_monitor_task.done()` regardless of `dock_auto_switch_enabled`. Tests passed (`test_bluetooth_profiles.py` 9/9, `test_dock_watchdog.py` 4/4). |
| 7 | **AUDIO-08**: Sync SQLite/disk and DMI reads offloaded off the event loop; `podcasts.py`/`catalog.py` handle `SpotifyRateLimitError`; NetEase isolated `CircuitBreaker`; unified `_SINK_NAME_RE` across `engine.py` and `equalizer_config.py` | ✓ VERIFIED | `py_modules/core/circuit_breaker.py:174,194` registers isolated `CircuitBreaker("netease_api")` + `get_netease_breaker()`; `lyrics_client.py:497` uses it. `podcasts.py` and `catalog.py` catch `SpotifyRateLimitError` returning `{"ok": False, "error": ..., "rate_limited": True}`. `controls_liked.py:345-358` caches default DMI lookup via `_cached_host_hardware_label`; `controls.py:181,187,579` and `playlists_cleaner.py` offload via `asyncio.to_thread`; `polling.py` offloads `storage.*` via `_exec`. `equalizer_config.py:9` imports `_SINK_NAME_RE` directly from `engine.py:62`. Tests passed (`test_chapters_netease_lyrics.py` 4/4, `test_podcast_suite.py` 11/11, `test_core_storage_cleaner_cov.py` 4/4, `test_domains_playlists_cleaner_cov.py` 6/6, `test_playlist_cleaner.py` 14/14). |

**Score:** 7/7 requirements verified (0 present, behavior-unverified)

### Consolidated Verification Runs

| Check | Command | Result | Status |
| ----- | ------- | ------ | ------ |
| Consolidated Phase 53 pytest suite (16 files) | `python3 -m pytest tests/contract/test_settings_validators_complete.py tests/unit/test_supervisor.py tests/unit/test_task_supervisor.py tests/unit/test_resilience.py tests/unit/test_volume.py tests/unit/test_chapters_netease_lyrics.py tests/unit/test_podcast_suite.py tests/unit/test_cutscene_detector.py tests/unit/test_cutscene_coverage.py tests/unit/test_equalizer.py tests/unit/test_equalizer_extra.py tests/unit/test_bluetooth_profiles.py tests/unit/test_dock_watchdog.py tests/unit/test_core_storage_cleaner_cov.py tests/unit/test_domains_playlists_cleaner_cov.py tests/unit/test_playlist_cleaner.py -x` | `272 passed in 26.42s` | ✓ PASS |
| File-size budget | `python3 scripts/check_file_size.py` | `File-size budget check passed.` | ✓ PASS |
| Import layering | `python3 scripts/check_import_layering.py` | `Import-layering check passed.` | ✓ PASS |
| Working tree status | `git status -s` | Only `M .planning/STATE.md` and `M .planning/state.json` (orchestrator-managed; no dirty source files) | ✓ PASS |

### Minor Findings / Info

| File | Line | Pattern | Severity | Impact |
| ---- | ---- | ------- | -------- | ------ |
| `py_modules/core/lifecycle_orchestrator.py` | 209 | `baseline = 150.0 if getattr(plugin, "_pa_volume_boosted", False) else 100.0` | ℹ️ Info | Stale reference to `_pa_volume_boosted` in stale-game-override recovery path. Harmless at runtime because `VolumeFader.fade_to()` clamps `raw_pct` to `[0.0, 100.0]` (`volume_fader.py:100`). Can be cleaned up opportunistically in a later phase. |

### Human Verification Required

None for automated backend phase verification. Live Steam Machine hardware/CDP checks (socket ownership `deck:deck 0o600`, zero orphan PIDs) are scheduled in Phase 57 (`CI-06`).

### Gaps Summary

No blocking gaps found. All 7 Phase 53 requirements (`AUDIO-01` through `AUDIO-06`, `AUDIO-08`) are implemented, wired, and covered by passing tests.

---

_Verified: 2026-12-31T10:29:00Z_
_Verifier: gsd-verifier_
