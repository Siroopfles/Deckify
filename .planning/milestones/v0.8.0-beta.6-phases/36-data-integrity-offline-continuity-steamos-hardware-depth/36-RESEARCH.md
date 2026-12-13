# Phase 36: Data Integrity, Offline Continuity & SteamOS Hardware Depth - Research

**Researched:** 2026-12-06
**Domain:** SQLite offline outbox & write coalescing, battery-aware prefetching, checksummed backup portability, SteamOS mode/display/chord/VDF hardware depth
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Queue user mutations made while offline or in Travel Mode — specifically **likes/unlikes, playlist edits (add/remove tracks), and lyrics offsets** — in a dedicated SQLite outbox table inside `deckify.db` (`py_modules/core/storage.py`). — **Reversibility:** `costly` — adds a persisted SQLite outbox schema and migration in `StorageService`.
- **D-02:** On reconnect (or when Travel Mode is disabled), **prompt the user for confirmation** before replaying the queued mutations (`"X offline changes ready to sync?"`), rather than silently pushing mutations in the background.
- **D-03:** Surface the sync prompt via `bannerBus` / Decky toast with a quick **Sync** action, backed by a dedicated management section in QAM / Settings where pending mutations remain safely stored for manual **Sync Now** or **Clear** if the prompt is dismissed.
- **D-04:** Compact redundant local mutations before replay (e.g., Like followed by Unlike on the same track cancel out) using Last-Write-Wins timestamp ordering, and isolate permanent API failures (HTTP `403`/`404`/`410`, such as a deleted playlist) into a separate failed-items list with user-facing notification so one bad item never blocks the rest of the queue.
- **D-05:** Prefetch Base64 cover art and LRCLIB lyrics for **N+1 upcoming track on battery** and **N+2 upcoming tracks on AC power / Steam Machine**, scheduled strictly at background priority through `TokenBucketScheduler` so user actions and rate limits are never impacted.
- **D-06:** Pause background prefetching automatically when handheld **battery drops below 20%** or when **Eco Mode is active** (unless connected to AC power); keep prefetching enabled on Steam Machine / AC.
- **D-07:** Coalesce frequent SSD writes (listening stats, session bookmarks, playback position, cache metadata) in memory and **batch-flush every 30–60 seconds**, plus immediate flush on **pause, track change, system sleep, and `_unload`**.
- **D-08:** Expose an adjustable **cache-quota slider** in `SettingsTab` (`250 MB` – `1024 MB`, default `500 MB`) backed by `SettingsV2` (`py_modules/contracts/settings.py` + `codegen`), paired with a live disk-usage indicator and a **"Clear Cache"** action. — **Reversibility:** `costly` — adds cache quota setting to `SettingsV2` and generated `SETTINGS_META`/Valibot validators.
- **D-09:** Preserve device-specific hardware fields on the target machine during Steam Deck ↔ Steam Machine imports (PipeWire audio sink names, local cache/offline storage paths, hardware-specific layout flags), while migrating portable preferences (EQ, chords, soundtracks, lyrics offsets, stats, pinned playlists).
- **D-10:** Support both **Merge** (combine soundtracks, offsets, and stats without wiping existing target data) and **Overwrite** (exact restore, preceded by an automatic pre-import safety backup), and show a **clear pre-import preview** (source device, schema version, item counts, and exact diff/impact) before confirming.
- **D-11:** Include explicit schema versioning and a SHA-256 integrity checksum in `backup.py` archives; when a backup fails checksum verification or has a version mismatch, **display a clear warning and offer an explicit "Import Anyway" override** (still applying full value sanitization/clamping and pre-import safety backup). — **Reversibility:** `costly` — defines the versioned `backup.py` export envelope and checksum format.
- **D-12:** Keep all game soundtrack profiles on import even if a game is not currently installed on the target device, and support export/import from both the `backups/` directory and `~/Downloads`.
- **D-13:** Detect **GamepadUI (`gamescope-session`), Desktop Mode (KDE Plasma), and Headless Steam Machine** (no active display / TV powered off via HDMI-CEC); adapt overlay/chords/CDP polling per mode while keeping `librespot`, Spotify Connect, and MPRIS running as a lightweight audio daemon in headless/display-off mode.
- **D-14:** Automatically transition between Handheld layout and `TvSplitView` on Dock/undock or external display resolution changes (`>= 1080p`), provide a **manual layout override toggle** in QAM/Modal, and **preserve active tab, focus index, and playback state** across the transition without flicker.
- **D-15:** Validate controller chords (`src/core/chords.ts`, `py_modules/integrations/steam/input_watch.py`) against known SteamOS system shortcuts, game overlays, and common Decky plugins: **display a clear conflict warning** in `ChordBindingsCard` while still allowing the binding (except hard-reserved critical system combos), and support **both built-in Steam Deck controls and external USB/Bluetooth controllers** in GamepadUI/TV while pausing chords in Desktop Mode (unless user opts in).
- **D-16:** Apply **symmetric hysteresis** in `soundtrack.py` (~3s launch confirmation + ~3–5s exit grace period) so Proton and third-party launchers (EA, Ubisoft, Battle.net) do not cause soundtrack/EQ flapping, and harden `vdf_parser.py` to normalize signed/unsigned 32-bit Non-Steam AppIDs, reload `shortcuts.vdf` on `mtime` change, and fall back to normalized title/exe matching.

### the agent's Discretion
- Exact SQLite outbox table column names, retry backoff schedule for transient errors, and exact cache-quota slider step increments (e.g. `50 MB` or `64 MB` steps) within `250 MB` – `1024 MB` (Note: `36-UI-SPEC.md` specifies `64 MB` steps).
- Exact `TvSplitView` dock/CEC detection signal source (Steam `DisplayMode` / `window.innerWidth` / `xrandr` / DRM connector state) and exact 3–5s hysteresis defaults.

### Deferred Ideas (OUT OF SCOPE)
- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — General historical Steam client / Decky Loader compatibility investigation; outside Phase 36 scope.
- `Monolith decomposition and dead-code inventory` — Already resolved in Phase 31.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| DATA-01 | User mutations made offline or in Travel Mode (likes, playlist edits, lyrics offsets) queue in SQLite and replay idempotently with deterministic conflict resolution on reconnect. | `StorageService` (`py_modules/core/storage.py`) SQLite WAL schema v2 `offline_mutation_outbox` table + LWW compaction + `bannerBus` reconnect prompt + QAM/Settings outbox management + failed-item isolation for `403`/`404`/`410`. |
| DATA-02 | Next-in-queue Base64 cover art and LRCLIB lyrics prefetch deterministically in a battery-aware, rate-limit-safe manner. | `eco.py` extended with sysfs battery `capacity` reader (`< 20%` pause), `TokenBucketScheduler` (`PRIORITY_BACKGROUND`) in `py_modules/integrations/spotify/client.py`, N+1 on battery / N+2 on AC or Steam Machine prefetching via `images/proxy.py` and `domains/playback/lyrics.py`. |
| DATA-04 | `backup.py` exports/imports include schema versioning and SHA-256 checksums for reliable Steam Deck ↔ Steam Machine portability. | `ProfileBackupManager` (`py_modules/features/backup.py`) envelope v2 with canonical SHA-256 checksum, `~/Downloads` export/import path validation, pre-import preview diff RPC, automatic pre-import safety backup, Merge/Overwrite modes preserving local hardware fields, and "Import Anyway" override. |
| DATA-05 | Explicit disk-usage quotas and in-memory write coalescing protect Steam Deck eMMC/NVMe SSD longevity. | `SettingsV2` `cache_quota_mb` (`250`–`1024`, default `500`, step `64`) via `codegen.py`, `StorageService` write-coalescing buffer (30–60s batch flush + immediate flush on pause/track change/`PrepareForSleep`/`_unload`), `evict_cache` wired to dynamic quota, plus `SettingsTab` slider + live usage + "Clear Cache". |
| PLAT-01 | Deckify reliably detects and adapts to GamepadUI (`gamescope-session`), Desktop Mode, and headless Steam Machine environments. | Pure-stdlib environment detector (`gamescope` / `XDG_CURRENT_DESKTOP` / DRM `/sys/class/drm/*/status` + `xrandr`) classifying `gamepadui` / `desktop` / `headless`, adapting overlay/CDP/chords while keeping `librespot`/Connect/MPRIS active in headless mode. |
| PLAT-02 | Global controller chords (`chords.ts`, `input_watch.py`) validate against SteamOS system shortcuts, game overlays, and other Decky plugins to prevent collisions. | Hard-reserved vs soft-conflict registry in `src/core/chords.ts`, non-blocking conflict warning in `ChordBindingsCard.tsx`, `input_watch.py` dual built-in + external USB/BT controller support, and Desktop Mode chord pause with opt-in toggle. |
| PLAT-03 | `soundtrack.py` and `vdf_parser.py` handle Steam AppID changes, non-Steam shortcuts, and rapid game launch/exit transitions without flapping. | Symmetric hysteresis in `SoundtrackManager` (only commit `_active_game_app_id` after launch confirmation ~3s, hold exit grace ~3–5s, cancel conflicting timers), `vdf_parser.py` `mtime`-keyed `shortcuts.vdf` reload, unsigned 32-bit AppID normalization, and normalized title/exe fallback. |
| PLAT-04 | Dock/undock and HDMI-CEC resolution/scaling changes transition `TvSplitView.tsx` vs. handheld layouts instantaneously without flicker. | Unified display/dock detector (`dock_audio_switched` + `window.innerWidth >= 1920` / `matchMedia` / DRM connector state), QAM/Modal manual TV override toggle, and state-preserving `DeckifyExpandedModal` layout switch (active tab, focus index, playback state preserved). |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Steam CEF Content Security Policy:** Steam GamepadUI blocks direct external image URLs (`https://i.scdn.co/`), requiring internal proxying/base64 encoding (`py_modules/integrations/images/proxy.py`).
- **SteamOS GamepadUI Navigation:** Controller focus relies on spatial navigation (`flow-children`, `@decky/ui`); side-by-side button groups MUST use `flow-children="horizontal"` (never `flow-children="row"`).
- **SteamOS Environment:** Runs in `deck` user space (UID 1000) on SteamOS 3.5+; pure-stdlib Python backend only (no compiled C-extensions); `os.environ.pop("LD_LIBRARY_PATH", None)` before launching subprocesses; `sys.modules.get(__name__)` safe (`__name__ == "_"`); never place `py_modules` under `bin/`.
- **PipeWire UI Stream Isolation:** Any PipeWire/PulseAudio sink-input inspection or manipulation must ignore `steamwebhelper` and `Chromium` streams.
- **Rate-Limit Discipline:** Never poll heavy Spotify Web API endpoints continuously; route background prefetch/sync through `TokenBucketScheduler` at `PRIORITY_BACKGROUND`.
- **i18n & UI Contract:** All user-facing copy routes through `useTranslation()` (`src/i18n/`) across all 9 locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`), following `36-UI-SPEC.md` spacing (`56px` fixed row height, `44px` min button height, `--deckify-scale`).
- **Live Verification:** Add modular CDP suite(s) under `scripts/cdp-tests/NN-*.mjs` and bundle via `node scripts/build-cdp-bundle.mjs` for Steam Machine verification.

## Summary

Phase 36 builds directly on the Phase 32–35 foundations: `StorageService` (`py_modules/core/storage.py`), `SettingsV2` + `scripts/codegen.py`, `TokenBucketScheduler` (`py_modules/integrations/spotify/client.py`), `ProfileBackupManager` (`py_modules/features/backup.py`), `PowerGovernor` (`py_modules/features/eco.py`), `SoundtrackManager` (`py_modules/features/soundtrack.py`), `vdf_parser.py`, `chords.ts`/`input_watch.py`, `TvSplitView.tsx`, and `bannerBus.ts`. No new external Python or npm dependencies are needed; all requirements can be implemented with Python's standard library (`sqlite3`, `hashlib`, `os`, `asyncio`) and the existing React/Valibot/@decky/ui frontend stack.

The core architectural work falls into two cohesive tracks:
1. **Data Integrity & Offline Continuity (`DATA-01`, `DATA-02`, `DATA-04`, `DATA-05`):** Bump `deckify.db` from `SCHEMA_VERSION = 1` to `2` to add the `offline_mutation_outbox` table (storing likes/unlikes, playlist add/remove edits, and lyrics offsets with LWW compaction and permanent-failure isolation). Add a write-coalescing buffer in `StorageService` / `StatsTracker` / `SessionBookmarkManager` that batches SSD writes every 30–60s and flushes on pause, track change, `PrepareForSleep`, and `_unload`. Extend `eco.py` to read sysfs battery `capacity` (`< 20%` pause) for N+1/N+2 cover art & lyrics prefetching via `PRIORITY_BACKGROUND`. Upgrade `backup.py` to schema v2 with canonical SHA-256 checksums, `~/Downloads` support, pre-import preview diffs, automatic pre-import safety backups, hardware-field preservation, and "Import Anyway" override. Add `cache_quota_mb` (`250`–`1024`, default `500`, step `64`) to `SettingsV2` + `codegen.py`.
2. **SteamOS Hardware & Platform Depth (`PLAT-01`, `PLAT-02`, `PLAT-03`, `PLAT-04`):** Add a unified SteamOS runtime mode detector (`gamepadui` / `desktop` / `headless`) probing `gamescope` / `XDG_CURRENT_DESKTOP` / `/sys/class/drm/*/status`, keeping `librespot`/Connect/MPRIS alive in headless mode. Upgrade `TvSplitView` auto-switching to combine `dock_audio_switched` with display resolution (`>= 1080p`) and a manual override toggle while preserving active tab and focus index. Add SteamOS/overlay/plugin chord conflict classification (`hard_reserved` vs `soft_conflict`) in `src/core/chords.ts` and `ChordBindingsCard.tsx`, plus Desktop Mode chord pausing in `input_watch.py`. Finally, fix `SoundtrackManager.handle_app_lifecycle` so launch state is only committed after the ~3s confirmation window, and add `mtime`-aware `shortcuts.vdf` reloading and normalized title/exe fallback in `vdf_parser.py`.

**Primary recommendation:** Implement SQLite schema v2 (`offline_mutation_outbox`), `SettingsV2` (`cache_quota_mb`, `desktop_chords_opt_in`, `tv_layout_override`), and `backup.py` v2 checksum/preview first so `codegen.py` and `StorageService` contracts stabilize before wiring frontend cards and SteamOS hardware monitors.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Offline mutation outbox, LWW compaction & replay | API / Backend (`StorageService`, domain RPCs) | Browser / Client (`bannerBus`, QAM/Settings outbox UI) | SQLite WAL persistence, Spotify API replay, and `403`/`404`/`410` isolation belong in Python; UI only prompts and triggers `Sync Now` / `Clear`. |
| Battery-aware N+1 / N+2 prefetching | API / Backend (`eco.py`, `TokenBucketScheduler`, `images/proxy.py`, `lyrics.py`) | — | Sysfs battery `capacity`, `TokenBucketScheduler` `PRIORITY_BACKGROUND`, and disk/memory caches live in Python; frontend receives cached Data URIs/lyrics. |
| SSD write coalescing & cache-quota eviction | Database / Storage (`StorageService`) + API / Backend (`StatsTracker`, `SessionBookmarkManager`) | Browser / Client (`SettingsTab` slider + Clear Cache) | In-memory dirty buffers and SQLite `cache_index` LRU eviction are backend-owned; `SettingsTab` binds to `SettingsV2` via `SETTINGS_META`. |
| Checksummed `backup.py` export/import & preview | API / Backend (`ProfileBackupManager`) | Browser / Client (`BackupManagerCard`, `RestoreBackupConfirmModal`) | File I/O, SHA-256 verification, sanitization, and pre-import safety backups must execute server-side with path-traversal guards. |
| SteamOS mode detection (`gamepadui` / `desktop` / `headless`) | API / Backend (sysfs DRM, process/env probe) | Browser / Client (overlay/chord adaptation) | OS process, `XDG_CURRENT_DESKTOP`, and `/sys/class/drm/*/status` are only readable from UID 1000 Python backend. |
| `TvSplitView` ↔ Handheld layout transitions | Browser / Client (`DeckifyExpandedModal`, `QuickAccessMenu`, `TvSplitView`) | API / Backend (`dock.py` `build_tv_hardware_context`) | React owns layout state, active tab, and focus index preservation; backend supplies dock/HDMI/DRM hardware signals. |
| Chord collision validation & Desktop Mode pause | Browser / Client (`src/core/chords.ts`, `ChordBindingsCard`) | API / Backend (`input_watch.py`) | UI validates and displays conflict warnings; `input_watch.py` reads `/dev/hidraw*` + `/dev/input/event*` and pauses in Desktop Mode. |
| Game launch/exit hysteresis & VDF shortcut matching | API / Backend (`soundtrack.py`, `vdf_parser.py`) | — | App lifecycle debouncing, pre-game playback snapshots, and `shortcuts.vdf` `mtime` parsing are purely backend responsibilities. |

## Standard Stack

### Core (Existing — Zero New External Packages)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Python stdlib (`sqlite3`, `hashlib`, `json`, `os`, `asyncio`, `struct`) | 3.11+ / 3.14 `[VERIFIED: py --version]` | SQLite WAL outbox, SHA-256 backup checksums, sysfs/DRM probes, binary VDF parsing | Pure-stdlib invariant in `REQUIREMENTS.md` (`Out of Scope`: no compiled C-extensions) |
| TypeScript / React | TS `5.9.3`, React `19.x` `[VERIFIED: package.json:46,37]` | QAM/Settings UI, `TvSplitView`, `ChordBindingsCard`, `BackupManagerCard` | Existing Decky frontend stack |
| `@decky/ui` & `@decky/api` | `^4.11.1`, `^1.1.3` `[VERIFIED: package.json:34,51]` | GamepadUI spatial navigation, `ModalRoot`, `SliderField`, `ToggleField`, `callable` | Official SteamOS / Decky UI primitives |
| `valibot` | `^1.5.0` `[VERIFIED: package.json:56]` | Runtime RPC & `SettingsV2` validation generated by `scripts/codegen.py` | Existing contract SSOT pipeline |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@tanstack/react-virtual` | `3.14.32` `[VERIFIED: package.json:52]` | Virtualized list rendering (`56px` fixed row height) | If outbox or backup lists grow large (`36-UI-SPEC.md`) |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| JSON envelope + SHA-256 in `backup.py` | `zipfile` archive | JSON envelope is already established in `py_modules/features/backup.py`, human-inspectable, bounded by `MAX_BACKUP_BYTES` (`10 MB`), and avoids zip-slip attack surface |
| Sysfs `/sys/class/drm/*/status` + env probe | `xrandr` subprocess only | `xrandr` fails in pure Wayland/Gamescope or headless sessions without `DISPLAY`; sysfs DRM connector status works without X11 and without spawning subprocesses |

**Installation:** No new packages required (`pnpm install` already satisfied).

## Architecture Patterns

### System Architecture Diagram (Phase 36 Additions)

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│ SteamOS Hardware & Session Layer                                            │
│  • /sys/class/power_supply/*/capacity   • /sys/class/drm/*/status           │
│  • gamescope / XDG_CURRENT_DESKTOP      • /dev/hidraw* & /dev/input/event*  │
│  • Steam shortcuts.vdf (mtime)          • org.freedesktop.login1 sleep      │
└───────┬──────────────────────────┬───────────────────────────┬──────────────┘
        │                          │                           │
        ▼                          ▼                           ▼
┌───────────────────┐    ┌──────────────────┐       ┌─────────────────────────┐
│ Mode & Power      │    │ VDF & Soundtrack │       │ StorageService (WAL v2) │
│ • eco.py (<20%)   │    │ • symmetric 3-5s │       │ • offline_mutation_outbox│
│ • mode_detector   │    │   hysteresis     │       │ • write-coalescing buf  │
│ • input_watch.py  │    │ • mtime + norm   │       │ • cache_index LRU/quota │
└───────┬───────────┘    └──────────────────┘       └──────────┬──────────────┘
        │                                                      │
        ▼                                                      ▼
┌───────────────────┐    ┌──────────────────┐       ┌─────────────────────────┐
│ Prefetch & Replay │    │ Backup v2        │       │ Frontend (CEF / React)  │
│ • TokenBucket     │    │ • SHA-256 + v2   │       │ • bannerBus Sync Prompt │
│   PRIORITY_BG     │    │ • preview diff   │       │ • SettingsTab Quota     │
│ • N+1 / N+2 queue │    │ • Merge/Overwrite│       │ • BackupManagerCard     │
│ • 403/404/410 iso │    │ • ~/Downloads    │       │ • ChordBindingsCard     │
└───────────────────┘    └──────────────────┘       │ • TvSplitView Auto/Man  │
                                                    └─────────────────────────┘
```

### Pattern 1: SQLite Offline Mutation Outbox (`DATA-01`)
**What:** Persist offline/Travel Mode user mutations in `offline_mutation_outbox` inside `deckify.db` (`SCHEMA_VERSION = 2` in `py_modules/core/storage.py:15`).
**Schema & Compaction:**
- Columns: `id INTEGER PRIMARY KEY AUTOINCREMENT`, `mutation_type TEXT NOT NULL` (`like_track`, `unlike_track`, `playlist_add`, `playlist_remove`, `lyrics_offset`), `resource_key TEXT NOT NULL` (e.g. `track:{id}`, `playlist:{pid}:track:{uri}`, `lyrics:{id}`), `payload_json TEXT NOT NULL`, `created_at REAL NOT NULL`, `status TEXT NOT NULL DEFAULT 'pending'` (`pending`, `failed`), `attempts INTEGER NOT NULL DEFAULT 0`, `last_error TEXT`, `http_status INTEGER`.
- **LWW Compaction:** Before replay (or on enqueue), group pending items by `(resource_key)` ordered by `created_at ASC`:
  - `like_track` followed by `unlike_track` (or vice versa) on the same `track_id` cancel out completely if the net state matches server/initial, or collapse to the latest action (`LWW`).
  - `playlist_add` followed by `playlist_remove` for the same `(playlist_id, track_uri)` cancel out.
  - Multiple `lyrics_offset` updates for the same `track_id` collapse to the latest `offset_ms` (note: `lyrics_offsets` in SQLite is already updated locally immediately so HUD/modal reflects the user's offset offline).
- **Replay & Isolation (`D-02`, `D-03`, `D-04`):**
  - On reconnect (`SessionBookmarkManager` online transition) or Travel Mode disable, emit `offline_outbox_ready` with `{ pending_count }` so frontend surfaces a `bannerBus` prompt (`"{count} offline changes ready to sync?"`, `key: "offline_sync_prompt"`, quick **Sync** action).
  - Never auto-push silently; replay only on explicit user confirmation (`replay_offline_mutations` RPC).
  - On HTTP `403`, `404`, or `410`, mark row `status = 'failed'`, store `http_status` + `last_error`, and continue replaying remaining items. Transient errors (`429`, `5xx`, network timeout) stop or schedule retry with backoff while keeping items `pending`.

### Pattern 2: Battery-Aware Prefetching & Write Coalescing (`DATA-02`, `DATA-05`)
**What:**
1. **Battery Capacity & Prefetching:** Extend `py_modules/features/eco.py:22` (`read_power_supply_state`) or add `read_battery_capacity_pct(sysfs_root)` reading `/sys/class/power_supply/*/capacity` (ignoring `scope == "Device"`). Prefetch worker inspects current queue:
   - On Steam Machine (`not has_battery`) or AC power (`not on_battery`): prefetch **N+1 and N+2** upcoming tracks (Base64 cover art via `images/proxy.py` + lyrics via `domains/playback/lyrics.py`).
   - On battery (`on_battery and capacity >= 20`) and Eco Mode NOT active: prefetch **N+1** only.
   - Pause prefetching if `(on_battery and capacity < 20)` or Eco Mode is active (unless on AC), or Travel Mode / offline is active.
   - All Spotify/LRCLIB/CDN calls run at `PRIORITY_BACKGROUND` through `_SCHEDULER` (`TokenBucketScheduler` in `py_modules/integrations/spotify/client.py:146`) and skip if `is_rate_limit_breaker_open()`.
2. **SSD Write Coalescing & Cache Quota:**
   - `StatsTracker` (`py_modules/features/stats.py:19`) already uses `FLUSH_INTERVAL_S = 30.0`; ensure `SessionBookmarkManager` position updates and `StorageService.touch_cache_entry` metadata updates also coalesce in memory (dirty dict flushed every 30–60s) and flush immediately on `pause`, `track_change`, `PrepareForSleep` (`device.py`), and `Plugin._unload` (`main.py`).
   - Add `cache_quota_mb: Annotated[int, FieldMeta(min=250, max=1024, step=64, ...)] = 500` to `FeaturesSettings` in `py_modules/contracts/settings.py`, run `pnpm run codegen`, and wire `StorageService.evict_cache(max_bytes=cache_quota_mb * 1024 * 1024)` + a `get_cache_usage` / `clear_all_cache` RPC for `SettingsTab`.

### Pattern 3: Portable Checksummed Backups v2 (`DATA-04`)
**What:** Extend `ProfileBackupManager` (`py_modules/features/backup.py:162`):
- **Envelope v2:** Add `"schema_version": 2`, `"source_device": detect_host_hardware_label()`, and `"sha256": "<hex>"` computed over canonical JSON (`json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)`).
- **Hardware Field Preservation (`D-09`):** Add `PRESERVED_LOCAL_SETTING_KEYS` entries for hardware-specific fields on the target machine during import: `dock_target_sink`, `dock_auto_switch_enabled`, `dock_respect_bluetooth`, `dock_pause_on_undock`, `offline_storage_path`, `device_name`, `device_name_customized`, `tv_auto_activate_mode`, `audio_backend` (in addition to existing auth/token keys in `py_modules/features/backup.py:38-45`).
- **Two-Stage Import (`D-10`, `D-11`):**
  1. `preview_profile_backup(source, filename_or_path)` validates path (allowing `BACKUPS_DIR` or `~/Downloads` with `BACKUP_FILENAME_RE` / `.json` + `MAX_BACKUP_BYTES` + `resolve_safe_cache_path`), checks `schema_version` and `sha256`, and returns `{ ok, source_device, schema_version, checksum_valid, version_mismatch, summary, diff }`.
  2. `restore_profile_backup(filename, mode, source="backups", allow_unverified=False)` refuses unverified/mismatched archives unless `allow_unverified=True` ("Import Anyway"), creates an automatic pre-import safety backup (`create_backup(..., tag="pre-import")`) before `replace` (Overwrite) or unverified override, and keeps all `game_audio_profiles` even if not installed locally (`D-12`).

### Pattern 4: SteamOS Mode Detection, `TvSplitView`, Chords & VDF Hysteresis (`PLAT-01`–`PLAT-04`)
- **`PLAT-01` Mode Detector (`py_modules/integrations/steam/system.py` or `mode.py`):**
  - Detect `gamepadui` (`gamescope` process or `XDG_CURRENT_DESKTOP=gamescope` / `GAMESCOPE_WAYLAND_DISPLAY`), `desktop` (`XDG_CURRENT_DESKTOP=KDE` / `plasma`), and `headless` (no connected DRM display in `/sys/class/drm/card*-*/status == "connected"` on Steam Machine / no `DISPLAY` & `WAYLAND_DISPLAY`).
  - Expose `get_steamos_mode` RPC and emit `steamos_mode_changed` so `DeckifyOverlay` pauses rendering in `headless`/`desktop`, `input_watch.py` pauses chords in `desktop` (unless `desktop_chords_opt_in` is true), while `librespot`, Spotify Connect, and MPRIS remain running.
- **`PLAT-04` `TvSplitView` Transitions (`DeckifyExpandedModal.tsx` + `QuickAccessMenu.tsx`):**
  - Combine `status.tv_context?.is_tv_connected`, `dock_audio_switched`, and `window.innerWidth >= 1920` (via `resize` / `matchMedia('(min-width: 1920px)')`) with a `tv_layout_override` (`"auto" | "tv" | "handheld"`) toggle in QAM/Modal.
  - Render `TvSplitView` and Handheld tabs inside a single persistent modal shell without unmounting `DeckifyExpandedModal` state (`mode`, `focusedIndexRef`, `clock`), preserving tab, focus, and playback across transitions (`D-14`).
- **`PLAT-02` Chord Collision Registry (`src/core/chords.ts` + `ChordBindingsCard.tsx` + `input_watch.py`):**
  - Distinguish **hard-reserved** critical combos (e.g., `STEAM` alone, `QAM` alone, `STEAM + B` force-quit, `STEAM + L1` magnifier, `STEAM + R1` screenshot) from **soft-conflict** warnings (SteamOS shortcuts like `STEAM + Up/Down` brightness, `STEAM + X` keyboard, `Shift+Tab` / overlay, common Decky plugins like `QAM + ...`).
  - `validateChordBinding` returns `{ ok: true, normalized, warning?: string, conflictName?: string }` for soft conflicts so `ChordBindingsCard` shows the non-blocking warning from `36-UI-SPEC.md` while allowing save.
  - `input_watch.py` already supports both Valve `hidraw` and `evdev` external USB/Bluetooth controllers; gate chord emission on `steamos_mode != "desktop" or desktop_chords_opt_in`.
- **`PLAT-03` Symmetric Hysteresis & VDF Hardening (`soundtrack.py` + `vdf_parser.py`):**
  - In `SoundtrackManager.handle_app_lifecycle(app_id, running)` (`py_modules/features/soundtrack.py:359-384`), do NOT set `self._active_game_app_id = app_id` or alter playback until `_delayed_launch` completes its ~3s sleep; if an exit arrives before launch confirms, cancel `_launch_task` cleanly with zero state mutation.
  - In `vdf_parser.py:261-311`, cache `shortcuts.vdf` `os.stat(path).st_mtime` so any change to `shortcuts.vdf` invalidates `_games_cache` immediately without waiting 30s, and add normalized title/exe fallback matching in `resolve_app_name` / `get_profile`.

### Anti-Patterns to Avoid
- **Silent background mutation replay:** Violates `D-02`; always prompt the user via `bannerBus` / QAM before replaying offline mutations.
- **Blocking the outbox on `403`/`404`/`410`:** A deleted playlist must be isolated to `failed` so remaining likes/offsets still sync (`D-04`).
- **Unwrapping `TvSplitView` into a separate `ModalRoot`:** Causes flicker and loses active tab / focus index on Dock/HDMI-CEC switches (`D-14`).
- **Using `os.scandir` without `with`:** `py_modules/features/backup.py:287` currently leaks `ScandirIterator` (`ResourceWarning` observed in `test_backup.py`); always use `with os.scandir(...) as it:`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Rate-limited background prefetching | Custom `asyncio.sleep` loops | `TokenBucketScheduler` (`PRIORITY_BACKGROUND`) in `py_modules/integrations/spotify/client.py` | Already enforces `reserved_user_tokens=3`, `Retry-After`, and circuit-breaker pause |
| Atomic file writes & DB quarantine | Manual `open()` / `rename()` | `atomic_write_json` / `quarantine_corrupt_file` (`py_modules/core/atomic_io.py`) | Crash-safe `write-to-temp + fsync + os.replace` already tested |
| Path traversal validation | String `startswith` checks | `resolve_safe_cache_path` (`py_modules/core/paths.py`) | Handles symlinks, `..`, null bytes, and root containment |
| Settings schema & TS validators | Manual TS interfaces | `py_modules/contracts/settings.py` + `pnpm run codegen` | Generates `SETTINGS_META`, Valibot validators, and TS types in sync |
| Toast/banner deduplication | Custom timers | `emitBanner` (`src/core/bannerBus.ts`) | Already implements 4s dedup window and priority ranking |

## Common Pitfalls

### Pitfall 1: Unbounded `offline_mutation_outbox` or Non-Idempotent Playlist Edits
**What goes wrong:** Replaying `playlist_add` twice after a partial network failure duplicates tracks in Spotify playlists.
**Why it happens:** Spotify `POST /playlists/{id}/tracks` is not inherently idempotent if retried without checking or marking each row atomically.
**How to avoid:** Mark each outbox row `in_flight` / delete-on-2xx inside `StorageService` transaction, and for `playlist_add` check if URI was already added or use snapshot/position-safe compaction before replay.
**Warning signs:** Duplicate tracks appearing in playlists after reconnect.

### Pitfall 2: `shortcuts.vdf` Signed vs Unsigned 32-bit AppID Mismatch
**What goes wrong:** Steam Client reports `unAppID` as unsigned 32-bit (`> 2^31`), while `shortcuts.vdf` stores `appid` as signed `int32` (`< 0`).
**Why it happens:** `struct.unpack_from("<i", ...)` in `vdf_parser.py:60` returns negative integers for Non-Steam shortcuts.
**How to avoid:** Always normalize via `int(raw_appid) & 0xFFFFFFFF` (`vdf_parser.py:79`) in both `vdf_parser.py` and `soundtrack.py` profile lookups, and invalidate `_games_cache` when `shortcuts.vdf` `mtime` changes.
**Warning signs:** Non-Steam game profiles not matching when launched from GamepadUI.

### Pitfall 3: ResourceWarning / FD Leaks in `backup.py` & DRM Sysfs Scanning
**What goes wrong:** `os.scandir()` iterators left unclosed trigger `ResourceWarning` and leak FDs over multi-hour sessions.
**Why it happens:** `next((e.path for e in os.scandir(cur) ...), None)` in `backup.py:287` does not close the `ScandirIterator` when `next()` returns early.
**How to avoid:** Always wrap `os.scandir(...)` in `with os.scandir(...) as entries:`.

### Pitfall 4: `StorageService` Write Coalescing Data Loss on Sleep or Unload
**What goes wrong:** Buffered stats or playback positions are lost when Steam Deck suspends or Decky reloads.
**Why it happens:** Relying solely on a 30–60s background timer without hooking `PrepareForSleep` and `_unload`.
**How to avoid:** Wire `flush_all_coalesced()` to `pause`, `track_change`, `PrepareForSleep(True)` in `device.py`, and `Plugin._unload` before `self._close_storage()` (`main.py:539, 587`).

## Code Examples

### Canonical SHA-256 Envelope Verification (`backup.py`)
```python
# Source: Python stdlib hashlib/json pattern matching py_modules/features/backup.py
import hashlib, json

def _compute_backup_sha256(envelope_without_checksum: dict) -> str:
    canonical = json.dumps(
        envelope_without_checksum,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()
```

### Battery Capacity Reader (`eco.py`)
```python
# Source: Extending py_modules/features/eco.py:22-53 pattern
def read_battery_capacity_pct(sysfs_root: str = DEFAULT_SYSFS_POWER_SUPPLY) -> int | None:
    try:
        with os.scandir(sysfs_root) as entries:
            for entry in entries:
                if not entry.is_dir(follow_symlinks=True):
                    continue
                if _read_sysfs_attr(os.path.join(entry.path, "type")) != "Battery":
                    continue
                if _read_sysfs_attr(os.path.join(entry.path, "scope")) == "Device":
                    continue
                raw = _read_sysfs_attr(os.path.join(entry.path, "capacity"))
                if raw.isdigit():
                    return max(0, min(100, int(raw)))
    except OSError:
        pass
    return None
```

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | SteamOS GamepadUI exposes `window.innerWidth >= 1920` when docked to a 1080p/4K TV in `Steam Big Picture Mode` CEF | Architecture Patterns (`PLAT-04`) | If Gamescope scales viewport to 1280x800 even on 1080p TV, DRM connector / `dock_audio_switched` / `xrandr` fallback must remain primary |
| A2 | `~/Downloads` exists or can be safely resolved via `os.path.expanduser("~/Downloads")` on both Steam Deck and Steam Machine | Architecture Patterns (`DATA-04`) | Low risk; `os.path.isdir` guard handles missing directory cleanly |

## Open Questions (RESOLVED)

1. **RESOLVED: Exact SteamOS Gamescope CEF viewport width on 1080p/4K TVs**
   - What we know: `dock.py` `build_tv_hardware_context` detects HDMI/USB sinks and Steam Machine hardware, and `DeckifyExpandedModal.tsx` listens to `dock_audio_switched`.
   - Resolution (`36-06-PLAN.md`): Combine `window.innerWidth >= 1920` / `matchMedia('(min-width: 1920px)')` with backend DRM `/sys/class/drm/*/status` (`is_tv_connected`), `dock_audio_switched`, and `tv_layout_override` so either signal triggers `TvSplitView` reliably without relying solely on Gamescope CEF viewport reporting, and verify on live Steam Machine via `scripts/cdp-tests/17-phase36-hardware.mjs`.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Python (`py`) | Backend unit tests, `codegen.py` | ✓ `[VERIFIED: py --version]` | `3.14.0` | — |
| Node.js (`node`) | Build, Vitest, CDP bundle | ✓ `[VERIFIED: node --version]` | `v25.1.0` | — |
| `pnpm` | Frontend scripts & tests | ✓ `[VERIFIED: pnpm --version]` | `10.28.0` | — |
| SteamOS `/sys/class/drm`, `pactl`, `gamescope` | Live `PLAT-01`–`PLAT-04` hardware verification | ✗ (Windows dev host) | — | Unit-test with mocked sysfs/env/mocks locally; run `scripts/steam-machine-test.ps1` + CDP suite on live Steam Machine |

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest `5.1.0` (frontend) + Python `unittest` (backend, Python `3.14.0`) |
| Config file | `package.json` (`"test": "vitest run"`, `"test:python": "python3 -m unittest discover -s tests -p \"test_*.py\""`) |
| Quick run command | `pnpm test -- <file>` / `py -m unittest tests/<file>.py -q` |
| Full suite command | `pnpm test && py -m unittest discover -s tests -p "test_*.py"` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| DATA-01 | Outbox queue, LWW compaction, `403`/`404`/`410` isolation, prompt & replay | unit + integration | `py -m unittest tests/unit/test_offline_outbox.py -q` | ❌ Wave 0 |
| DATA-02 | Battery `< 20%` / Eco pause, N+1 vs N+2 prefetch via `PRIORITY_BACKGROUND` | unit | `py -m unittest tests/unit/test_prefetch_battery.py -q` | ❌ Wave 0 |
| DATA-04 | Backup v2 SHA-256 checksum, preview diff, Merge/Overwrite, `~/Downloads`, hardware preservation | unit | `py -m unittest tests/test_backup.py -q` | ✅ (extend) |
| DATA-05 | Write coalescing batch flush + sleep/`_unload` flush, `cache_quota_mb` eviction & slider | unit + contract | `py -m unittest tests/unit/test_storage_coalescing.py tests/unit/test_codegen_contracts.py -q` | ❌ Wave 0 / ✅ |
| PLAT-01 | `gamepadui` / `desktop` / `headless` detection & mode adaptation | unit | `py -m unittest tests/unit/test_steamos_mode.py -q` | ❌ Wave 0 |
| PLAT-02 | Hard-reserved vs soft-conflict chord validation, Desktop Mode pause, `ChordBindingsCard` warning | unit | `pnpm test -- src/core/chords.test.ts` + `py -m unittest tests/test_input_watch.py -q` | ❌ Wave 0 / ✅ |
| PLAT-03 | Symmetric launch/exit hysteresis without flapping, `shortcuts.vdf` `mtime` reload & AppID normalization | unit | `py -m unittest tests/test_soundtrack.py tests/test_vdf_parser.py -q` | ✅ (extend) |
| PLAT-04 | `TvSplitView` ↔ Handheld dock/resolution transition preserving tab & focus + CDP check | unit + e2e CDP | `pnpm test -- src/app/modal/TvLayoutTransition.test.tsx` + `scripts/cdp-tests/17-phase36-hardware.mjs` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `py -m unittest <targeted_test> -q` and/or `pnpm test -- <targeted_test>`
- **Per wave merge:** `pnpm run codegen:check && pnpm run typecheck && pnpm run lint && pnpm test && py -m unittest discover -s tests -p "test_*.py"`
- **Phase gate:** Full suite green + `powershell -ExecutionPolicy Bypass -File scripts/steam-machine-test.ps1 -Build` + bundled CDP suite (`node scripts/build-cdp-bundle.mjs`).

### Wave 0 Gaps
- [ ] `tests/unit/test_offline_outbox.py` — covers `DATA-01`
- [ ] `tests/unit/test_prefetch_battery.py` — covers `DATA-02`
- [ ] `tests/unit/test_storage_coalescing.py` — covers `DATA-05`
- [ ] `tests/unit/test_steamos_mode.py` — covers `PLAT-01`
- [ ] `src/core/chords.test.ts` & `src/app/modal/TvLayoutTransition.test.tsx` — covers `PLAT-02` & `PLAT-04`
- [ ] `scripts/cdp-tests/17-phase36-hardware.mjs` — live Steam Machine CDP verification

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | Preserves existing OAuth PKCE tokens in `PRESERVED_LOCAL_SETTING_KEYS` without exporting |
| V3 Session Management | no | Uses existing `StorageService` & `SettingsV2` |
| V4 Access Control | yes | Path-traversal guards (`resolve_safe_cache_path`) for `backups/` and `~/Downloads`; `0o600` file perms |
| V5 Input Validation | yes | Strict `SettingsV2` + `codegen.py` Valibot schemas; `backup.py` clamping/sanitization even on "Import Anyway" |
| V6 Cryptography | yes | `hashlib.sha256` canonical envelope checksum in `backup.py` (never hand-roll crypto) |

### Known Threat Patterns for Stack
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Path traversal via crafted backup filename in `~/Downloads` | Tampering / Info Disclosure | Validate with `BACKUP_FILENAME_RE` / `.json` suffix + `resolve_safe_cache_path` + `MAX_BACKUP_BYTES` (`10 MB`) |
| Tampered or truncated backup archive | Tampering | Verify SHA-256 checksum before import; default focus to **Cancel** on mismatch; create pre-import safety backup |
| Symlink attack on `offline_storage_path` or `shortcuts.vdf` | Elevation / Info Disclosure | Use `follow_symlinks=False` / `O_NOFOLLOW` and `with os.scandir(...)` |

## Sources

### Primary (HIGH confidence)
- `py_modules/core/storage.py:15-702` — `StorageService` SQLite WAL schema v1, `cache_index`, `evict_cache`
- `py_modules/contracts/settings.py:13-350` — `SettingsV2` dataclasses & `FieldMeta`
- `py_modules/features/backup.py:25-442` — `ProfileBackupManager`, `REDACTED_SETTING_KEYS`, `PRESERVED_LOCAL_SETTING_KEYS`
- `py_modules/features/eco.py:9-160` — `PowerGovernor`, `read_power_supply_state`
- `py_modules/features/soundtrack.py:345-420` — `SoundtrackManager.handle_app_lifecycle`
- `py_modules/integrations/steam/vdf_parser.py:17-311` — `compute_non_steam_appid`, `_scan_non_steam_games`, `_games_cache`
- `py_modules/integrations/steam/input_watch.py:21-160` — `hidraw` + `evdev` passive controller watcher
- `py_modules/features/dock.py:569-620` — `build_tv_hardware_context`
- `py_modules/integrations/spotify/client.py:22-206` — `TokenBucketScheduler`, `PRIORITY_BACKGROUND`
- `src/core/chords.ts:11-160` — `GAMEPAD_BUTTON`, `RESERVED_VALVE_TARGET_BUTTONS`, `validateChordBinding`
- `src/app/modal/DeckifyExpandedModal.tsx:1129-1185, 2443-2494` — `TvSplitView` switching
- `36-CONTEXT.md` & `36-UI-SPEC.md` — Locked decisions and UI/copywriting contract

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — 100% pure-stdlib Python + existing `@decky/ui` / `valibot` stack verified in `package.json` and `py_modules/`
- Architecture: HIGH — all integration points directly inspected in the codebase
- Pitfalls: HIGH — verified directly in `backup.py`, `vdf_parser.py`, `soundtrack.py`, and `DeckifyExpandedModal.tsx`

**Research date:** 2026-12-06
**Valid until:** 2027-01-05 (30 days — stable internal architecture)
