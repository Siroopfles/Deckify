# Phase 53: Backend Silent Breakages & Audio/PipeWire Hardening - Research

**Researched:** 2026-12-31
**Domain:** Python backend (pure-stdlib, asyncio, PipeWire/PulseAudio, subprocess supervision, SQLite, CircuitBreaker)
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** `resolve_game_sink_input_ids` slaat `Corked: yes`-streams over en monitort de eerste actieve uncorked game-stream; als die stream corked of verdwijnt, herselecteert de monitor-loop de volgende actieve stream.
- **D-02:** `CutsceneDetector` start en stopt live mid-game zodra `cutscene_auto_pause_enabled` wijzigt, zonder geforceerde auto-resume bij stoppen/game-exit.
- **D-03:** `notify_manual_playback_change` wist `_paused_by_cutscene` uitsluitend bij expliciete handmatige pause/play-acties (UI/RPC/chord), nooit bij de eigen pause van `CutsceneDetector`.
- **D-04:** `CutsceneDetector` draait asynchroon via `asyncio.create_subprocess_exec` (`start_new_session=True`) met procesgroep-opruiming via `os.killpg` en pauzeert/hervat via `control_playback("pause"|"play")`.
- **D-05:** `TaskSupervisor._resolve_supervisor()` herkent zowel `_plugin` als `plugin`; alle langlevende child-processen (`librespot`, `spotify_client`, `kwin_wayland`, `equalizer`, `cutscene`, `mpris-proxy`) registreren via `register_supervised_process()`. Teardown stuurt eerst `SIGTERM` naar de procesgroep (korte wacht) en daarna `SIGKILL`, en logt fouten als `getpgid`/`killpg` faalt. — **Reversibility:** costly — raakt lifecycle-beheer van 6 backend-subprocessen.
- **D-06:** `LibrespotEventServer` dwingt altijd `0o600` + `_chown_deck_socket()` af na bind én bij elke watchdog-herstart; als `chown` faalt wordt dit fail-closed gelogd.
- **D-07:** `set_pa_volume_percent()` gebruikt de gecentraliseerde allowlist + `_build_deck_command`; `VolumeFader` gebruikt overal een consistente `100%`-baseline (gebaseerd op het huidige systeem-/sink-volume als cap) waarmee de oude ~67% `effective_volume`-bug verdwijnt.
- **D-08:** `set_eq_preamp` draait onder `_lock` en past uitsluitend de preamp aan met behoud van de actieve banden (precedentie: `game > BT > globaal`). `clear_preview()` herstelt het actieve BT-profiel boven globaal. — **Reversibility:** costly — legt de band-/profielprecedentie vast tussen `EqualizerManager`, `GameEqModal` en `BluetoothProfileManager`.
- **D-09:** `BluetoothProfileManager`-RPC's lezen `_active_prefix` (in plaats van `_active_bt_prefix`) en geven bij validatiefouten `{ ok: false, error }` terug.
- **D-10:** `DockAudioSwitcher`-watchdog blijft altijd actief voor sink-loss auto-pause en BT-profielen, maar voert sink auto-switch alleen uit wanneer `dock_auto_switch_enabled` waar is.
- **D-11:** `EqualizerManager` routeert `spotify_client` bij elke start of herstart (van `spotify_client` of EQ) automatisch terug naar `deckify_eq_sink`, met een korte retry als de sink nog aan het spawnen is.
- **D-12:** Alle 22 ontbrekende `DEFAULT_SETTINGS`-keys krijgen strikte type-, bereik- en enum-validators in `py_modules/core/settings_rpc_validators.py`, bewaakt door een blocking completeness contract-test tegen `DEFAULT_SETTINGS`.
- **D-13:** NetEase krijgt een eigen geïsoleerde `CircuitBreaker("netease_api")` met aparte open/cooldown-state zodat NetEase-fouten `spotify_api` nooit beïnvloeden.
- **D-14:** Synchrone SQLite-/disk-operaties en DMI-reads worden verplaatst naar `asyncio.to_thread`, met caching voor statische DMI-waarden (zoals `has_acp5x`). `podcasts.py` en `catalog.py` vangen `SpotifyRateLimitError` schoon af binnen Dev Mode-limieten, en PipeWire sink-name regexes worden gelijkgetrokken tussen `engine.py` en `equalizer_config.py`.

### the agent's Discretion
- Exacte korte wachttijden voor `SIGTERM -> SIGKILL` binnen `TaskSupervisor` (binnen het bestaande shutdown-budget) en retry-backoff voor `deckify_eq_sink` routing.
- Exacte faaldrempel en cooldown-duur van `CircuitBreaker("netease_api")`.
- Indeling en naamgeving van de nieuwe completeness contract-test in `tests/`.

### Deferred Ideas (OUT OF SCOPE)
- Handmatige custom preamp-UI-override in `SettingsTab` (`999.2` UI-gedeelte) — buiten Phase 53 backend-scope.
- Frontend-consolidatie, controller UX, `useVgpOnCancel` en modal-isolatie — blijft in **Phase 54**.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AUDIO-01 | All 22 missing `DEFAULT_SETTINGS` keys have strict validators in `settings_rpc_validators.py` (guarded by a completeness contract test) | Exact diff against `DEFAULT_SETTINGS` found **24** unvalidated keys (includes `scopes_version` added in Phase 52 and `device_name_customized`); exact types/ranges/enums from `py_modules/contracts/settings.py` documented below. |
| AUDIO-02 | `CutsceneDetector` pauses/resumes via `control_playback("pause"|"play")`, respects manual pause, toggles live mid-game, filters `Corked: yes`, uses async `create_subprocess_exec` + `start_new_session=True` + `os.killpg` | All 5 defects verified in `py_modules/features/cutscene.py` and `py_modules/domains/playback/controls.py`. |
| AUDIO-03 | `TaskSupervisor._resolve_supervisor()` recognizes `_plugin` and `plugin`; all 6 long-lived child processes register via `register_supervised_process()` | `_resolve_supervisor()` only checks `_plugin` (`supervisor.py:279`); `register_supervised_process()` helper does not exist yet; 3 of 6 spawns lack `start_new_session=True`. |
| AUDIO-04 | `LibrespotEventServer` restores UID-1000 `deck` ownership (`0o600` + `_chown_deck_socket()`); `set_pa_volume_percent()` uses centralized allowlist + `_build_deck_command`; `VolumeFader` uses consistent `100%` baseline | All 3 defects verified in `resilience.py`, `volume.py`, and `volume_fader.py`. |
| AUDIO-05 | `EqualizerManager` routes `spotify_client` into `deckify_eq_sink` on start/restart, acquires `_lock` in `set_eq_preamp` preserving active game/BT bands, and restores BT profiles after `clear_preview()` | Verified in `equalizer.py`, `audio_mixin.py`, and `spotify_client_lifecycle.py`. |
| AUDIO-06 | `BluetoothProfileManager` RPCs read `_active_prefix` and propagate validation errors as `{ ok: false, error }`; `DockAudioSwitcher` watchdog stays active for sink-loss/BT | Verified in `audio_mixin.py:140,147-164` and `dock.py`. |
| AUDIO-08 | Sync SQLite/disk/DMI ops off the event loop; `podcasts.py`/`catalog.py` handle `SpotifyRateLimitError`; NetEase `CircuitBreaker("netease_api")`; matching sink-name regexes | Verified in `controls_liked.py`, `podcasts.py`, `catalog.py`, `lyrics_client.py`, `circuit_breaker.py`, `engine.py`, `equalizer_config.py`. |
</phase_requirements>

## Summary

Direct codebase inspection verified every defect targeted by Phase 53 — and uncovered **three subtle findings** the planner must account for up front:

1. **Settings validator gap is 24 keys (not 22):** Running an exact diff between `DEFAULT_SETTINGS` (132 keys) and the validators in `py_modules/core/settings_rpc_validators.py` + `py_modules/core/settings_rpc_groups.py` (108 handled) revealed **24** unhandled keys, because `scopes_version` was added in Phase 52 (`AUTH-01`). All 24 keys must be validated (or explicitly blocked in `_validate_setting_key` if internal-only, such as `scopes_version` / `device_name_customized`) so the completeness contract test passes against 100% of `DEFAULT_SETTINGS`.
2. **File-size cap awareness:** Three files are already near the 800-line cap enforced by `scripts/check_file_size.py`: `py_modules/integrations/spotify/lyrics_client.py` (**774L**), `py_modules/features/equalizer.py` (**703L**), and `py_modules/domains/audio/engine.py` (**703L**). Edits to `lyrics_client.py` (adding `CircuitBreaker("netease_api")`) must be minimal (~10 lines) so it stays under 800L without needing a split.
3. **`register_supervised_process()` helper does not exist yet:** `TaskSupervisor` in `py_modules/core/supervisor.py` has instance methods `register_process(proc)` / `unregister_process(proc)` (`supervisor.py:216-225`), but no module-level `register_supervised_process(target, proc)` wrapper mirroring `spawn_supervised()`. Adding this helper avoids duplicating `_resolve_supervisor()` checks across 6 spawn sites.

**Primary recommendation:** Organize Phase 53 into clean, parallelizable backend waves: (1) core contracts/supervision/validators (`settings_rpc_validators.py`, `supervisor.py`, `circuit_breaker.py`), (2) `CutsceneDetector` + `LibrespotEventServer` + `VolumeFader`, (3) `EqualizerManager` + `BluetoothProfileManager` + `DockAudioSwitcher` + `spotify_client_lifecycle.py` + `audio_mixin.py`, and (4) event-loop offloading, `SpotifyRateLimitError`, NetEase breaker, sink-name regex alignment, and the blocking completeness contract test.

## Project Constraints (from GEMINI.md)

- **Pure-stdlib Python:** No new external runtime Python dependencies (`requirements`/PyPI).
- **UID 1000 `deck` privilege split:** Drop to `deck` (UID 1000) via `_build_deck_command()` (`LD_LIBRARY_PATH` stripped, `shell=False`) for all PulseAudio/PipeWire/subprocess commands.
- **PipeWire UI stream isolation:** Always exclude `steamwebhelper` and `Chromium` streams from sink-input inspection/manipulation.
- **Decky sandbox safety:** `main.py` runs with `__name__ == "_"`; always use `sys.modules.get(...)` instead of `sys.modules[__name__]`.
- **Rate-limit discipline:** Catch and handle `SpotifyRateLimitError` gracefully; consult `docs/SPOTIFY_RATE_LIMITS.md` before changing Spotify API call patterns.
- **File-size & import-layering gates:** Keep all modified files `<= 800` lines (`scripts/check_file_size.py`) with zero new Tarjan SCC cycles (`scripts/check_import_layering.py`).

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Settings validation (`AUDIO-01`) | API / Backend (`core/settings_rpc_validators.py`) | — | Strict single-source validation gate before persisting to `SettingsV2` |
| Cutscene peak detection (`AUDIO-02`) | API / Backend (`features/cutscene.py`) | OS / PipeWire (`pactl`, `parec`) | Long-lived async child process with UID-1000 privilege drop |
| Task & process-group supervision (`AUDIO-03`) | API / Backend (`core/supervisor.py`) | OS / POSIX (`os.killpg`) | Central lifecycle tracking prevents orphaned subprocesses across reloads |
| Event socket & volume fader (`AUDIO-04`) | API / Backend (`core/resilience.py`, `domains/playback/volume*.py`) | OS / PipeWire (`pactl`) | `0o600` + UID-1000 `deck` socket ownership and 100%-baseline volume math |
| EQ, BT profiles & dock routing (`AUDIO-05`, `AUDIO-06`) | API / Backend (`features/equalizer.py`, `features/bluetooth_profiles.py`, `features/dock.py`, `rpc/audio_mixin.py`) | OS / PipeWire (`pw-cli`, `pactl`) | Serialized `_lock` state transitions with `game > BT > global` precedence |
| Event-loop offloading & breaker isolation (`AUDIO-08`) | API / Backend (`domains/library/*.py`, `integrations/spotify/lyrics_client.py`, `core/circuit_breaker.py`) | Storage (SQLite WAL) / sysfs DMI | Prevents event-loop stalls and isolates external NetEase failures from Spotify API |

## Standard Stack

No external packages are installed in Phase 53. Pure Python 3.11+ stdlib (`asyncio`, `os`, `re`, `signal`, `subprocess`, `threading`, `math`, `struct`) only. `[VERIFIED: GEMINI.md:274]`

## Architecture Patterns

### 1. Missing `DEFAULT_SETTINGS` Keys (`AUDIO-01`)

Exact diff verified by Python introspection against `py_modules/core/config.py:DEFAULT_SETTINGS` (132 keys) vs `py_modules/core/settings_rpc_validators.py` + `py_modules/core/settings_rpc_groups.py` (108 handled) `[VERIFIED: py_modules/contracts/settings.py:48-415]`:

**Booleans (9 keys):**
| Key | Default | Validator |
|-----|---------|-----------|
| `audio_features_badges_enabled` | `True` | `_STRICT_BOOL_SETTING_KEYS` |
| `audio_features_external_fallback` | `False` | `_STRICT_BOOL_SETTING_KEYS` |
| `auto_mute_on_overlay` | `False` | `_STRICT_BOOL_SETTING_KEYS` |
| `auto_pause_on_sink_loss` | `True` | `_STRICT_BOOL_SETTING_KEYS` |
| `cutscene_auto_pause_enabled` | `False` | `_STRICT_BOOL_SETTING_KEYS` |
| `device_name_customized` | `False` | `_STRICT_BOOL_SETTING_KEYS` (or block as internal-only) |
| `lyrics_karaoke_enabled` | `True` | `_STRICT_BOOL_SETTING_KEYS` |
| `lyrics_translation_enabled` | `False` | `_STRICT_BOOL_SETTING_KEYS` |
| `onboarding_completed` | `False` | `_STRICT_BOOL_SETTING_KEYS` |

**Enums (6 keys — exact values verbatim from `py_modules/contracts/settings.py`):**
| Key | Allowed Values | Default |
|-----|---------------|---------|
| `audio_features_key_format` | `("standard", "camelot")` | `"standard"` |
| `auto_mute_action` | `("fade_mute", "pause")` | `"fade_mute"` |
| `cutscene_action` | `("pause", "duck")` | `"pause"` |
| `eq_preamp_mode` | `("auto", "manual")` | `"auto"` |
| `normalisation_gain_type` | `("track", "album", "auto")` | `"track"` |
| `ui_language` | `("auto", "en", "nl", "de", "fr", "es", "ja", "zh-CN", "ko", "pt-BR")` | `"auto"` |

Note: `ui_language` has mixed-case values (`"zh-CN"`, `"pt-BR"`). Do **not** `.lower()` it before matching against the allowed set in `_STRICT_ENUM_SETTINGS`! Either add a case-sensitive path or normalize explicitly (e.g., canonical lowercase map → exact value).

**Integers (5 keys — exact bounds verbatim from `py_modules/contracts/settings.py`):**
| Key | Range | Reject Bool | Default |
|-----|-------|-------------|---------|
| `audio_latency_offset_ms` | `-500..500` | `True` | `0` |
| `cutscene_duck_pct` | `50..95` | `True` | `85` |
| `cutscene_hold_ms` | `500..5000` | `True` | `1500` |
| `cutscene_resume_ms` | `1000..10000` | `True` | `2500` |
| `scopes_version` | `0..1000` (or block as internal-only in `_validate_setting_key`) | `True` | `0` |

**Floats (2 keys — exact bounds verbatim from `py_modules/contracts/settings.py`):**
| Key | Range | Default |
|-----|-------|---------|
| `cutscene_threshold_db` | `-48.0..-6.0` | `-22.0` |
| `eq_preamp_db` | `-12.0..6.0` | `0.0` |

**Dicts (2 keys):**
| Key | Validation | Default |
|-----|------------|---------|
| `bluetooth_audio_profiles` | Must be `dict`; validate keys via `normalize_bt_sink_prefix` or strict string check and values are `dict` | `{}` |
| `sink_latency_offsets` | Must be `dict`; keys non-empty strings without control chars (matching `_SINK_KEY_RE` pattern), values finite int clamped `-500..500` (reject `bool`) | `{}` |

### 2. `CutsceneDetector` Async & Multi-Stream Fixes (`AUDIO-02`)

Verified defects in `py_modules/features/cutscene.py`:
- `resolve_game_sink_input_ids()` (`cutscene.py:67-120`) does **not** filter out blocks containing `Corked: yes`. Add a case-insensitive check (e.g. `re.search(r"^\s*Corked:\s*yes\b", block, re.MULTILINE | re.IGNORECASE)`) and skip corked streams `[VERIFIED: py_modules/features/cutscene.py:67-120]`.
- `_monitor_loop()` (`cutscene.py:306-380`) uses synchronous `subprocess.Popen` + `asyncio.to_thread(proc.stdout.read, WINDOW_BYTES)` instead of `asyncio.create_subprocess_exec(*cmd, env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL, start_new_session=True)` with `await proc.stdout.readexactly(...)` / `read(WINDOW_BYTES)` `[VERIFIED: py_modules/features/cutscene.py:323-339]`.
- `_terminate_proc()` (`cutscene.py:224-245`) calls `proc.terminate()`/`proc.kill()` instead of `os.killpg(os.getpgid(pid), ...)` (or delegating to `supervisor.terminate_process_tree(proc, timeout=0.05)`) `[VERIFIED: py_modules/features/cutscene.py:232-245]`.
- `_call_plugin_pause()` / `_call_plugin_resume()` (`cutscene.py:390-405`) look up `("pause_playback", "pause")` / `("resume_playback", "play", "resume")` instead of `control_playback("pause"|"play")` `[VERIFIED: py_modules/features/cutscene.py:390-405]`.
- `CutsceneDetector` self-pauses must **not** clear `_paused_by_cutscene` when `control_playback` calls `notify_manual_playback_change()`. Since `Plugin.control_playback(self, action: str, device_id: str = "")` is an RPC contract (`playback_mixin.py:48`), keep its signature unchanged and track a context flag on `CutsceneDetector` (e.g. `self._in_cutscene_action = True` inside a `try/finally` around `control_playback`) checked by `notify_manual_playback_change()` `[VERIFIED: py_modules/domains/playback/controls.py:126-195]`.
- Mid-game toggle wiring: in `py_modules/core/settings_rpc_groups.py:_apply_setting_side_effects()`, add a branch for `key == "cutscene_auto_pause_enabled"` that calls `cutscene_detector.stop()` when `False` and `cutscene_detector.start(game_running=True)` when `True` and a game is currently active (`getattr(getattr(self, "_soundtrack_manager", None), "_active_game_app_id", None) is not None`).

### 3. `TaskSupervisor` & Process-Group Registration (`AUDIO-03`)

Verified defects in `py_modules/core/supervisor.py`:
- `_resolve_supervisor(target)` (`supervisor.py:265-289`) checks `getattr(target, "_plugin", None)` but **not** `getattr(target, "plugin", None)`. Subsystems like `CutsceneDetector` (`self.plugin = plugin`) and `EqualizerManager` (`self.plugin = plugin`) silently bypass `TaskSupervisor` `[VERIFIED: py_modules/core/supervisor.py:279-289]`.
- `_send_group_signal()` (`supervisor.py:30-44`) silently swallows `(ProcessLookupError, PermissionError, OSError)` with `pass`. Log a debug/warning message when `getpgid`/`killpg` fails `[VERIFIED: py_modules/core/supervisor.py:36-44]`.
- Add module-level helper `register_supervised_process(target: Any, proc: Any) -> Any` and `unregister_supervised_process(target: Any, proc: Any) -> None` in `supervisor.py`.
- All 6 long-lived child process spawn sites to register + ensure `start_new_session=True`:
  1. `librespot`: `py_modules/domains/audio/lifecycle.py:274-281` (has `start_new_session=True`, missing registration)
  2. `kwin_wayland`: `py_modules/domains/audio/spotify_client_lifecycle.py:267-272` (**missing** `start_new_session=True` & registration)
  3. `spotify_client`: `py_modules/domains/audio/spotify_client_lifecycle.py:299-304` (**missing** `start_new_session=True` & registration)
  4. `equalizer`: `py_modules/features/equalizer.py:347-353` (has `start_new_session=True`, missing registration)
  5. `cutscene`: `py_modules/features/cutscene.py:323-330` (has `start_new_session=True`, missing registration; convert to `asyncio.create_subprocess_exec`)
  6. `mpris-proxy`: `py_modules/integrations/mpris/worker_manager.py:352` (**missing** `start_new_session=True` & registration)

### 4. Socket Ownership & `VolumeFader` 100%-Baseline (`AUDIO-04`)

- `LibrespotEventServer.start()` (`py_modules/core/resilience.py:135-141`) calls `os.chmod(self.sock_path, 0o600)` after `start_unix`, but does **not** call `_chown_deck_socket()`. Add `_chown_deck_socket(self.sock_path)` (fail-closed warning log if `os.chown` fails under UID 0) and invoke it on every `start()` (which also runs on watchdog restart) `[VERIFIED: py_modules/core/resilience.py:135-141]`.
- `set_pa_volume_percent()` (`py_modules/domains/playback/volume.py:86-152`) currently calls raw `subprocess.run([pactl, ...])` without `_build_deck_command()` or the centralized `resolve_spotify_sink_input_ids()` allowlist from `engine.py`. Refactor to use `_build_deck_command(["pactl", "list", "sink-inputs"])`, `resolve_spotify_sink_input_ids()`, and `_build_deck_command(["pactl", "set-sink-input-volume", ...])` `[VERIFIED: py_modules/domains/playback/volume.py:100-149]`.
- `VolumeFader` (`py_modules/domains/playback/volume_fader.py`): The ~67% `effective_volume` bug happens because `_current_sink_volume` is capped at `100.0` (e.g. `_apply_sink_volume` clamps `0..100`), while `VolumeFader.__init__` (`line 40`), `effective_volume` (`line 60`), and `_emit_state()` (`line 331`) still divide by `baseline = 150.0 if getattr(self.plugin, "_pa_volume_boosted", False) else 100.0` → `100.0 / 150.0 = 66.7%`! Set `baseline = 100.0` consistently in all 3 places (matching `_compute_target_sink_volume` at `line 125` and `_compute_boost_target` in `volume.py:157`) `[VERIFIED: py_modules/domains/playback/volume_fader.py:40,60,331]`.

### 5. EQ, Preamp `_lock`, BT Profiles & `DockAudioSwitcher` (`AUDIO-05`, `AUDIO-06`)

- `set_eq_preamp()` in `py_modules/rpc/audio_mixin.py:102-123` calls `eq_mgr._apply_pw_cli_params(bands)` **without** acquiring `eq_mgr._lock`, and resolves bands from `settings.get("eq_preset")` / `settings.get("eq_custom_bands")` instead of preserving the active game/BT bands! Fix by adding an async method on `EqualizerManager` (e.g. `apply_preamp(mode, db)`) that acquires `async with self._lock:` and re-applies `self._active_bands` (or resolves using `game > BT > global` precedence) `[VERIFIED: py_modules/rpc/audio_mixin.py:114-119]`.
- `clear_preview()` in `py_modules/features/equalizer.py:514-529` checks `self.has_ephemeral_override` and then falls back straight to `global_preset`, skipping BT profiles! Insert the BT profile check (`if self._bt_profile_bands is not None or self._bt_profile_preset is not None:`) matching `clear_ephemeral_override()` (`equalizer.py:482-484`) `[VERIFIED: py_modules/features/equalizer.py:482-484,522-529]`.
- `spotify_client_lifecycle.py:start_spotify_client()` does **not** notify `eq_mgr` when `spotify_client` starts/restarts (unlike `start_librespot()` at `lifecycle.py:293-297`). Call `eq_mgr.on_librespot_started()` (with a brief retry while the sink spawns) on `spotify_client` start/restart so audio routes into `deckify_eq_sink` `[VERIFIED: py_modules/domains/audio/spotify_client_lifecycle.py:310-333]`.
- `audio_mixin.py:140` reads `getattr(mgr, "_active_bt_prefix", None)` while `BluetoothProfileManager.__init__` (`bluetooth_profiles.py:99`) defines `self._active_prefix` `[VERIFIED: py_modules/rpc/audio_mixin.py:140]`.
- `audio_mixin.py:144-164` (`save_bt_audio_profile`, `save_current_bt_device_profile`) catches `ValueError`, but `mgr.save_profile()` and `mgr.save_current_device_as_profile()` **return** `{"ok": False, "error": "..."}` instead of raising! Check `if isinstance(saved, dict) and saved.get("ok") is False: return saved` `[VERIFIED: py_modules/rpc/audio_mixin.py:147-163]`.
- `DockAudioSwitcher.evaluate_now()` (`dock.py:570-573`) already runs `_handle_sink_transitions()` before checking `dock_auto_switch_enabled`. Verify `start()` is invoked unconditionally during startup regardless of `dock_auto_switch_enabled` so sink-loss auto-pause and BT profile switching stay active.

### 6. Event-Loop Offloading, Rate Limits, NetEase Breaker & Regexes (`AUDIO-08`)

- **DMI caching & offloading:** `detect_host_hardware_label()` (`py_modules/domains/playback/controls_liked.py:345`) reads `/sys/devices/virtual/dmi/id/{product_name,board_name}` and `/sys/class/power_supply` synchronously on every `get_devices()` call (`controls.py:570`). Cache the static DMI result (when using default `dmi_root`/`sysfs_root`) and call via `await asyncio.to_thread(detect_host_hardware_label)` in async callers.
- **Sync SQLite on event loop:** Move remaining direct `storage.*` calls in async handlers (`py_modules/domains/library/playlists_cleaner.py`, `py_modules/rpc/library_mixin.py:413,473`, `py_modules/domains/playback/controls.py:167`, `py_modules/domains/playback/polling.py:617`) to `asyncio.to_thread` / `_exec`.
- **`SpotifyRateLimitError`:** `get_show_episodes()` (`podcasts.py:214`), `get_album_tracks()` (`catalog.py:173`), and `get_artist_albums()` (`catalog.py:259`) catch generic `Exception` without a dedicated `except SpotifyRateLimitError:` returning `{"ok": False, "error": str(e), "rate_limited": True}` (unlike sibling functions in the same files) `[VERIFIED: py_modules/domains/library/podcasts.py:214]`.
- **NetEase `CircuitBreaker`:** Add `"netease_api": CircuitBreaker("netease_api")` to `_BREAKERS` in `py_modules/core/circuit_breaker.py:171-175`, and guard `_impl__fetch_netease_lyrics()` (`py_modules/integrations/spotify/lyrics_client.py:496`) with `get_breaker("netease_api")` (`allow_request()`, `record_success()`, `record_failure()`). Keep edits concise since `lyrics_client.py` is **774/800 lines** `[VERIFIED: py_modules/core/circuit_breaker.py:171-175]`.
- **PipeWire sink-name regex mismatch:**
  - `py_modules/features/equalizer_config.py:16`: `_SINK_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")` (rejects `:`, `@`, `/`, `+`, `=` — Wait: `@DEFAULT_SINK@` is special-cased in `_is_valid_sink_name`, but real PipeWire sink names can contain `:` or `=` or `-`!)
  - `py_modules/domains/audio/engine.py:63`: `_SINK_NAME_RE = re.compile(r"^[A-Za-z0-9._:@/+=-]+$")` (no length cap, allows leading `.`/`_`/`:`/`@`).
  - Unify both onto a single shared safe regex (e.g., `^[A-Za-z0-9@][A-Za-z0-9._:@/+=-]{0,127}$` rejecting leading `-`, quotes, braces, newlines, and whitespace) exported from one module and imported by the other.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Process-group SIGTERM→SIGKILL | Custom `proc.terminate()`/`wait()` loops in each feature | `supervisor.terminate_process_tree()` | Already handles POSIX `getpgid`/`killpg`, both Popen and asyncio Process, and bounded timeouts |
| Sink-input filtering | Inline `for line in stdout.splitlines():` parsing in `volume.py` | `engine.resolve_spotify_sink_input_ids()` | Prevents muting `steamwebhelper` / `Chromium` UI audio in `module-stream-restore` |
| External API circuit breaking | Ad-hoc boolean cooldown flags | `circuit_breaker.get_breaker("netease_api")` | Thread-safe 3-state breaker with jittered exponential backoff and snapshot reporting |

## Common Pitfalls

### Pitfall 1: Breaking `control_playback` RPC signature when tagging CutsceneDetector calls
**What goes wrong:** Adding a new parameter to `Plugin.control_playback` breaks `RPC_SPECS` / `codegen` parity.
**How to avoid:** Keep `control_playback(plugin, action, device_id="")` unchanged; guard `CutsceneDetector`'s own pause/play call with an internal flag (`self._in_cutscene_action`).

### Pitfall 2: Lowercasing `ui_language` in `_STRICT_ENUM_SETTINGS`
**What goes wrong:** `_normalize_enum_and_collection_setting` runs `val = str(value).strip().lower()`, which breaks `"zh-CN"` and `"pt-BR"`.
**How to avoid:** Validate `ui_language` with exact case matching (or a lowercase→canonical map) against `("auto", "en", "nl", "de", "fr", "es", "ja", "zh-CN", "ko", "pt-BR")`.

### Pitfall 3: Exceeding the 800-line file-size cap on `lyrics_client.py`
**What goes wrong:** `lyrics_client.py` is currently **774 lines** — adding verbose breaker logging pushes it past 800L and fails `scripts/check_file_size.py`.
**How to avoid:** Keep the `get_breaker("netease_api")` guard compact (~10 lines) or extract `_impl__fetch_netease_lyrics` only if needed.

### Pitfall 4: `DEFAULT_SETTINGS` count mismatch (24 vs 22)
**What goes wrong:** A completeness contract test written for "22 keys" fails on `scopes_version` (added in Phase 52) or `device_name_customized`.
**How to avoid:** Drive the completeness contract test dynamically from `set(DEFAULT_SETTINGS.keys())`, ensuring every key is either validated by `_normalize_setting()` or explicitly rejected as internal-only in `_validate_setting_key()`.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Python 3 | Backend tests & scripts | ✓ | 3.13.13 | — |
| pytest | Unit & contract tests | ✓ | 9.2.0 | — |
| ruff | Lint check | ✓ | 0.17.7 | — |
| `pactl` / `parec` | Live PipeWire audio | ✗ (Termux dev env) | — | Mocked in pytest; verify live on Steam Machine in Phase 57 |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | pytest 9.2.0 (stdlib `unittest` + pytest) |
| Config file | `pyproject.toml` |
| Quick run command | `python3 -m pytest <test_file> -x` |
| Full suite command | `python3 -m pytest tests/` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AUDIO-01 | All 24 missing `DEFAULT_SETTINGS` keys validated; completeness contract test | contract | `python3 -m pytest tests/contract/test_settings_validators_complete.py -x` | ❌ Wave 0 |
| AUDIO-02 | `CutsceneDetector` async `create_subprocess_exec`, `Corked: yes` filter, `control_playback`, manual pause respect, live toggle, `os.killpg` | unit | `python3 -m pytest tests/unit/test_cutscene_detector.py tests/unit/test_cutscene_coverage.py -x` | ✅ (extend) |
| AUDIO-03 | `_resolve_supervisor()` recognizes `_plugin` & `plugin`; `register_supervised_process()` called for all 6 children | unit | `python3 -m pytest tests/unit/test_supervisor.py tests/unit/test_task_supervisor.py -x` | ✅ (extend) |
| AUDIO-04 | `LibrespotEventServer` `0o600` + `_chown_deck_socket()`; `set_pa_volume_percent()` allowlist + `_build_deck_command`; `VolumeFader` 100%-baseline | unit | `python3 -m pytest tests/unit/test_resilience.py tests/unit/test_volume.py -x` | ✅ (extend) |
| AUDIO-05 | `EqualizerManager` `spotify_client` routing, `set_eq_preamp` `_lock` + active bands, `clear_preview()` BT restore | unit | `python3 -m pytest tests/unit/test_equalizer.py tests/unit/test_equalizer_extra.py -x` | ✅ (extend) |
| AUDIO-06 | BT RPCs `_active_prefix` & `{ ok: false, error }` propagation; `DockAudioSwitcher` watchdog active when auto-switch disabled | unit | `python3 -m pytest tests/unit/test_bluetooth_profiles.py tests/unit/test_dock_watchdog.py -x` | ✅ (extend) |
| AUDIO-08 | DMI cache/offload, `SpotifyRateLimitError` in `podcasts.py`/`catalog.py`, `CircuitBreaker("netease_api")`, unified `_SINK_NAME_RE` | unit | `python3 -m pytest tests/unit/test_chapters_netease_lyrics.py tests/unit/test_podcast_suite.py -x` | ✅ (extend) |

### Sampling Rate
- **Per task commit:** `python3 -m pytest <affected_test_files> -x && python3 scripts/check_file_size.py`
- **Per wave merge:** `python3 -m pytest tests/ && ruff check py_modules/ tests/ && python3 scripts/check_import_layering.py`
- **Phase gate:** Full suite green before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `tests/contract/test_settings_validators_complete.py` — blocking completeness contract test asserting every key in `DEFAULT_SETTINGS` is either accepted with valid values by `_normalize_setting()` or explicitly listed as internal-only in `_validate_setting_key()`.

## Security Domain

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V4 Access Control | yes | `LibrespotEventServer` socket `0o600` + fail-closed UID-1000 `deck` `_chown_deck_socket()` |
| V5 Input Validation | yes | Strict validators for all `DEFAULT_SETTINGS` keys (`AUDIO-01`) and unified `_SINK_NAME_RE` rejecting leading `-`/quotes/newlines |
| V12 Files / Subprocess | yes | `shell=False`, `_build_deck_command()` with `LD_LIBRARY_PATH` stripped, `start_new_session=True` + `os.killpg` reaping |

## Sources

### Primary (HIGH confidence)
- Direct codebase reads this session: `settings_rpc_validators.py`, `settings_rpc_groups.py`, `settings_rpc.py`, `contracts/settings.py`, `cutscene.py`, `supervisor.py`, `resilience.py`, `resilience_events.py`, `volume.py`, `volume_fader.py`, `equalizer.py`, `equalizer_config.py`, `engine.py`, `bluetooth_profiles.py`, `audio_mixin.py`, `dock.py`, `podcasts.py`, `catalog.py`, `circuit_breaker.py`, `lyrics_client.py`, `lifecycle.py`, `spotify_client_lifecycle.py`, `worker_manager.py`, `controls.py`, `controls_liked.py`.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — pure stdlib Python verified against `GEMINI.md` and source files.
- Architecture: HIGH — every defect verified directly with exact file paths and line numbers.
- Pitfalls: HIGH — 24 vs 22 missing keys, `ui_language` case sensitivity, `lyrics_client.py` 774/800L cap, and `control_playback` RPC signature invariance all verified directly.

**Research date:** 2026-12-31
**Valid until:** 2027-01-30
