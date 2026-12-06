# Phase 36: Data Integrity, Offline Continuity & SteamOS Hardware Depth - Context

**Gathered:** 2026-12-06
**Status:** Ready for planning

<domain>
## Phase Boundary

Harden offline Travel Mode mutation replay via SQLite, battery-aware N+1/N+2 cover art and lyrics prefetching, checksummed schema-versioned `backup.py` portability (Steam Deck ↔ Steam Machine), SSD wear-leveling quotas and write coalescing, and SteamOS hardware/mode depth (`GamepadUI` / `Desktop Mode` / headless Steam Machine detection, `TvSplitView` Dock/HDMI-CEC transitions, controller chord collision validation, and `soundtrack.py` / `vdf_parser.py` launch/exit hysteresis) (`DATA-01`, `DATA-02`, `DATA-04`, `DATA-05`, `PLAT-01`, `PLAT-02`, `PLAT-03`, `PLAT-04`).

</domain>

<decisions>
## Implementation Decisions

### Offline Mutation Queue & Conflict Resolution (`DATA-01`)
- **D-01:** Queue user mutations made while offline or in Travel Mode — specifically **likes/unlikes, playlist edits (add/remove tracks), and lyrics offsets** — in a dedicated SQLite outbox table inside `deckify.db` (`py_modules/core/storage.py`). — **Reversibility:** `costly` — adds a persisted SQLite outbox schema and migration in `StorageService`.
- **D-02:** On reconnect (or when Travel Mode is disabled), **prompt the user for confirmation** before replaying the queued mutations (`"X offline changes ready to sync?"`), rather than silently pushing mutations in the background.
- **D-03:** Surface the sync prompt via `bannerBus` / Decky toast with a quick **Sync** action, backed by a dedicated management section in QAM / Settings where pending mutations remain safely stored for manual **Sync Now** or **Clear** if the prompt is dismissed.
- **D-04:** Compact redundant local mutations before replay (e.g., Like followed by Unlike on the same track cancel out) using Last-Write-Wins timestamp ordering, and isolate permanent API failures (HTTP `403`/`404`/`410`, such as a deleted playlist) into a separate failed-items list with user-facing notification so one bad item never blocks the rest of the queue.

### Battery-Aware Prefetching & SSD Wear-Leveling (`DATA-02`, `DATA-05`)
- **D-05:** Prefetch Base64 cover art and LRCLIB lyrics for **N+1 upcoming track on battery** and **N+2 upcoming tracks on AC power / Steam Machine**, scheduled strictly at background priority through `TokenBucketScheduler` so user actions and rate limits are never impacted.
- **D-06:** Pause background prefetching automatically when handheld **battery drops below 20%** or when **Eco Mode is active** (unless connected to AC power); keep prefetching enabled on Steam Machine / AC.
- **D-07:** Coalesce frequent SSD writes (listening stats, session bookmarks, playback position, cache metadata) in memory and **batch-flush every 30–60 seconds**, plus immediate flush on **pause, track change, system sleep, and `_unload`**.
- **D-08:** Expose an adjustable **cache-quota slider** in `SettingsTab` (`250 MB` – `1024 MB`, default `500 MB`) backed by `SettingsV2` (`py_modules/contracts/settings.py` + `codegen`), paired with a live disk-usage indicator and a **"Clear Cache"** action. — **Reversibility:** `costly` — adds cache quota setting to `SettingsV2` and generated `SETTINGS_META`/Valibot validators.

### Portable Checksummed Backups (`DATA-04`)
- **D-09:** Preserve device-specific hardware fields on the target machine during Steam Deck ↔ Steam Machine imports (PipeWire audio sink names, local cache/offline storage paths, hardware-specific layout flags), while migrating portable preferences (EQ, chords, soundtracks, lyrics offsets, stats, pinned playlists).
- **D-10:** Support both **Merge** (combine soundtracks, offsets, and stats without wiping existing target data) and **Overwrite** (exact restore, preceded by an automatic pre-import safety backup), and show a **clear pre-import preview** (source device, schema version, item counts, and exact diff/impact) before confirming.
- **D-11:** Include explicit schema versioning and a SHA-256 integrity checksum in `backup.py` archives; when a backup fails checksum verification or has a version mismatch, **display a clear warning and offer an explicit "Import Anyway" override** (still applying full value sanitization/clamping and pre-import safety backup). — **Reversibility:** `costly` — defines the versioned `backup.py` export envelope and checksum format.
- **D-12:** Keep all game soundtrack profiles on import even if a game is not currently installed on the target device, and support export/import from both the `backups/` directory and `~/Downloads`.

### SteamOS Modes, `TvSplitView`, Chords & Game Hysteresis (`PLAT-01`, `PLAT-02`, `PLAT-03`, `PLAT-04`)
- **D-13:** Detect **GamepadUI (`gamescope-session`), Desktop Mode (KDE Plasma), and Headless Steam Machine** (no active display / TV powered off via HDMI-CEC); adapt overlay/chords/CDP polling per mode while keeping `librespot`, Spotify Connect, and MPRIS running as a lightweight audio daemon in headless/display-off mode.
- **D-14:** Automatically transition between Handheld layout and `TvSplitView` on Dock/undock or external display resolution changes (`>= 1080p`), provide a **manual layout override toggle** in QAM/Modal, and **preserve active tab, focus index, and playback state** across the transition without flicker.
- **D-15:** Validate controller chords (`src/core/chords.ts`, `py_modules/integrations/steam/input_watch.py`) against known SteamOS system shortcuts, game overlays, and common Decky plugins: **display a clear conflict warning** in `ChordBindingsCard` while still allowing the binding (except hard-reserved critical system combos), and support **both built-in Steam Deck controls and external USB/Bluetooth controllers** in GamepadUI/TV while pausing chords in Desktop Mode (unless user opts in).
- **D-16:** Apply **symmetric hysteresis** in `soundtrack.py` (~3s launch confirmation + ~3–5s exit grace period) so Proton and third-party launchers (EA, Ubisoft, Battle.net) do not cause soundtrack/EQ flapping, and harden `vdf_parser.py` to normalize signed/unsigned 32-bit Non-Steam AppIDs, reload `shortcuts.vdf` on `mtime` change, and fall back to normalized title/exe matching.

### Agent's Discretion
- Exact SQLite outbox table column names, retry backoff schedule for transient errors, and exact cache-quota slider step increments (e.g. `50 MB` or `64 MB` steps) within `250 MB` – `1024 MB`.
- Exact `TvSplitView` dock/CEC detection signal source (Steam `DisplayMode` / `window.innerWidth` / `xrandr` / DRM connector state) and exact 3–5s hysteresis defaults.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project & Requirements
- `.planning/ROADMAP.md` — Phase 36 goal, requirements (`DATA-01`, `DATA-02`, `DATA-04`, `DATA-05`, `PLAT-01`–`PLAT-04`), and success criteria
- `.planning/REQUIREMENTS.md` — Full `v0.2-beta` requirements, Zero-Feature-Loss invariant, and pure-stdlib Python constraint
- `.planning/codebase/ARCHITECTURE.md` — System layers, 8 Hard Platform Invariants, and SteamOS UID 1000 / CEF CSP constraints
- `.planning/codebase/INTEGRATIONS.md` — PipeWire, `librespot`, Steam VDF, `/dev/hidraw*` / `/dev/input/event*`, and LRCLIB integrations

### Existing Contracts, Storage & Platform Modules
- `py_modules/core/storage.py` — Unified SQLite WAL `StorageService` (`deckify.db`, `DEFAULT_TOTAL_CACHE_BYTES`, `DEFAULT_IMAGE_CACHE_BYTES`, `DEFAULT_CACHE_TTL_SECONDS`)
- `py_modules/contracts/settings.py` & `scripts/codegen.py` — `SettingsV2` schema and `SETTINGS_META`/Valibot codegen
- `py_modules/domains/library/offline.py` — Travel Mode, offline downloads metadata, and disk guardrails
- `py_modules/features/backup.py` — Existing secret-redacted backup/restore implementation (`MAX_BACKUP_BYTES`, `REDACTED_SETTING_KEYS`)
- `py_modules/features/eco.py` — Existing battery/Eco Mode detection helpers
- `py_modules/features/soundtrack.py` & `py_modules/integrations/steam/vdf_parser.py` — Game soundtrack lifecycle and VDF/Non-Steam AppID parser
- `py_modules/integrations/steam/input_watch.py` & `src/core/chords.ts` — Controller chord listener and `RESERVED_VALVE_TARGET_BUTTONS`
- `src/app/tv/TvSplitView.tsx` & `src/app/modal/DeckifyExpandedModal.tsx` — TV and Handheld UI layouts
- `src/i18n/locales/*.ts` — Typed 9-locale `useTranslation()` dictionaries (from Phase 35)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `py_modules/core/storage.py`: `StorageService` already manages SQLite WAL (`deckify.db`) with corruption quarantine and LRU/TTL eviction — natural home for the offline mutation outbox and write-coalescing buffer.
- `py_modules/core/atomic_io.py`: Crash-safe `write-to-temp + fsync + os.replace` helpers already established in Phase 32.
- `py_modules/features/eco.py`: Existing battery/AC/Eco status helpers reusable for battery-aware N+1/N+2 prefetching (`DATA-02`).
- `py_modules/features/backup.py`: Existing secret-redaction and sanitization helpers (`_clamp_eq_bands`, `_sanitize_lyrics_offsets`) ready to be extended with schema versioning, SHA-256 checksums, preview diffing, and Merge/Overwrite modes.
- `src/core/chords.ts`: Already defines `GAMEPAD_BUTTON` indices and `RESERVED_VALVE_TARGET_BUTTONS`.
- `src/core/bannerBus.ts`: Already supports `~4s` deduplication and priority banners (Phase 35) for surfacing offline sync confirmation prompts.

### Established Patterns
- Pure-stdlib Python backend (zero compiled C-extensions); `SettingsV2` changes go through `py_modules/contracts/settings.py` + `pnpm run codegen`.
- All new UI labels, tooltips, and settings descriptions use `useTranslation()` across all 9 locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`).
- `TokenBucketScheduler` (`py_modules/integrations/spotify/`) prioritizes `PRIORITY_USER` over background prefetch/sync calls.

### Integration Points
- `py_modules/core/storage.py`, `py_modules/domains/library/offline.py`, `py_modules/domains/playback/lyrics_offsets.py` — Offline mutation queuing and replay.
- `py_modules/integrations/images/proxy.py`, `py_modules/domains/playback/lyrics.py` — Next-in-queue prefetching.
- `src/features/settings/BackupManagerCard.tsx`, `src/features/settings/ChordBindingsCard.tsx`, `src/features/settings/SettingsTab.tsx` — Backup preview/import UI, chord conflict warnings, and cache-quota slider.
- `src/app/tv/TvSplitView.tsx`, `src/app/modal/DeckifyExpandedModal.tsx`, `src/app/qam/QuickAccessMenu.tsx` — Dock/HDMI-CEC layout transitions and manual TV override.

</code_context>

<specifics>
## Specific Ideas

- **Backup Import Preview:** Before applying a Merge or Overwrite import, show the user a concise preview of what will change (source device, schema version, soundtrack/offset/stats counts).
- **Cache Quota Slider:** Users on 64 GB eMMC Steam Decks vs. 1 TB NVMe / Steam Machines should be able to adjust the cache quota directly via a slider (`250 MB` – `1024 MB`) in `SettingsTab`, not just hidden constants.

</specifics>

<deferred>
## Deferred Ideas

### Reviewed Todos (not folded)
- `Investigate Decky Loader breakage after Steam update` (`.planning/todos/pending/2026-11-21-investigate-decky-loader-breakage-after-steam-update.md`) — General historical Steam client / Decky Loader compatibility investigation; outside Phase 36 scope.
- `Monolith decomposition and dead-code inventory` — Already resolved in Phase 31.

</deferred>

---

*Phase: 36-data-integrity-offline-continuity-steamos-hardware-depth*
*Context gathered: 2026-12-06*
